using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using NAudio.Wave;
using Whisper.net;
using Whisper.net.LibraryLoader;

namespace EnglishDesktop.Services;

public sealed class TranscriptGeneratorService
{
    static TranscriptGeneratorService()
    {
        // Prefer Vulkan GPU first, with automatic fallback to CUDA / CPU
        RuntimeOptions.RuntimeLibraryOrder =
        [
            RuntimeLibrary.Vulkan,
            RuntimeLibrary.Cuda,
            RuntimeLibrary.Cpu,
            RuntimeLibrary.CpuNoAvx
        ];
    }

    private static WhisperFactory? _sharedFactory;
    private static readonly object _factoryLock = new();

    private static WhisperFactory GetSharedFactory()
    {
        if (_sharedFactory is not null) return _sharedFactory;
        lock (_factoryLock)
        {
            _sharedFactory ??= WhisperFactory.FromPath(GlobalModelPath);
            return _sharedFactory;
        }
    }

    public const string ModelFileName = "ggml-large-v3-turbo-q5_0.bin";
    public const string ModelDownloadUrl = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin";

    private static readonly HttpClient DownloadHttp = new()
    {
        Timeout = TimeSpan.FromHours(2)
    };

    private const string EnglishPrompt =
        "Clear natural English speech with accurate punctuation, contractions, idioms, phrasal verbs, " +
        "and everyday conversational vocabulary.";

    public static string GlobalModelsDir =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".cache", "whisper-models");

    public static string GlobalModelPath => Path.Combine(GlobalModelsDir, ModelFileName);

    public static string TranscriptsCacheDir
    {
        get
        {
            var dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "EnglishDesktop",
                "transcripts");
            Directory.CreateDirectory(dir);
            return dir;
        }
    }

    public string? GetCachedVtt(string lectureId, string? portableWorkspaceRoot = null)
    {
        var safeId = SanitizeFileId(lectureId);
        if (!string.IsNullOrWhiteSpace(portableWorkspaceRoot))
        {
            var userDataVtt = Path.Combine(portableWorkspaceRoot, "UserData", "transcripts", $"{safeId}.vtt");
            if (File.Exists(userDataVtt))
            {
                return File.ReadAllText(userDataVtt, Encoding.UTF8);
            }
            var legacyPortable = Path.Combine(portableWorkspaceRoot, "transcripts", $"{safeId}.vtt");
            if (File.Exists(legacyPortable))
            {
                return File.ReadAllText(legacyPortable, Encoding.UTF8);
            }
        }

        var path = Path.Combine(TranscriptsCacheDir, $"{safeId}.vtt");
        return File.Exists(path) ? File.ReadAllText(path, Encoding.UTF8) : null;
    }

    public bool IsModelReady() => File.Exists(GlobalModelPath) && new FileInfo(GlobalModelPath).Length > 500_000_000;

    /// <summary>
    /// Downloads the Whisper large-v3-turbo-q5_0 model (~547 MB) into a .part file with HTTP Range resume support,
    /// verifies full size, and atomically moves it to GlobalModelPath.
    /// </summary>
    public async Task<(bool Ok, string Message)> DownloadModelAsync(
        Action<double, double, double, string> onProgress,
        CancellationToken ct = default)
    {
        if (IsModelReady())
        {
            onProgress(100, 547, 547, "Whisper model is already ready!");
            return (true, "Whisper model is already installed.");
        }

        Directory.CreateDirectory(GlobalModelsDir);
        var partPath = GlobalModelPath + ".part";
        long existingBytes = File.Exists(partPath) ? new FileInfo(partPath).Length : 0;

        using var req = new HttpRequestMessage(HttpMethod.Get, ModelDownloadUrl);
        if (existingBytes > 0)
        {
            req.Headers.Range = new RangeHeaderValue(existingBytes, null);
        }

        onProgress(0, existingBytes / 1_048_576.0, 547, existingBytes > 0 ? "Resuming Whisper model download..." : "Connecting to Hugging Face...");

        using var res = await DownloadHttp.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
        if (res.StatusCode == System.Net.HttpStatusCode.RequestedRangeNotSatisfiable)
        {
            // Existing .part is invalid/overflowed; restart clean
            try { File.Delete(partPath); } catch { }
            existingBytes = 0;
            using var freshRes = await DownloadHttp.GetAsync(ModelDownloadUrl, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
            freshRes.EnsureSuccessStatusCode();
            return await StreamToPartAndFinalizeAsync(freshRes, partPath, 0, onProgress, ct).ConfigureAwait(false);
        }

        res.EnsureSuccessStatusCode();
        bool isPartial = res.StatusCode == System.Net.HttpStatusCode.PartialContent;
        if (!isPartial && existingBytes > 0)
        {
            existingBytes = 0;
        }

        return await StreamToPartAndFinalizeAsync(res, partPath, existingBytes, onProgress, ct).ConfigureAwait(false);
    }

    private static async Task<(bool Ok, string Message)> StreamToPartAndFinalizeAsync(
        HttpResponseMessage res,
        string partPath,
        long existingBytes,
        Action<double, double, double, string> onProgress,
        CancellationToken ct)
    {
        long? contentLen = res.Content.Headers.ContentLength;
        long totalBytes = contentLen.HasValue ? existingBytes + contentLen.Value : 574_000_000;
        double totalMb = Math.Round(totalBytes / 1_048_576.0, 1);

        var fileMode = existingBytes > 0 ? FileMode.Append : FileMode.Create;
        await using (var remoteStream = await res.Content.ReadAsStreamAsync(ct).ConfigureAwait(false))
        await using (var fs = new FileStream(partPath, fileMode, FileAccess.Write, FileShare.None, 131072, useAsync: true))
        {
            var buffer = new byte[131072];
            long downloaded = existingBytes;
            var lastEmit = Environment.TickCount64;

            int read;
            while ((read = await remoteStream.ReadAsync(buffer, ct).ConfigureAwait(false)) > 0)
            {
                await fs.WriteAsync(buffer.AsMemory(0, read), ct).ConfigureAwait(false);
                downloaded += read;

                var now = Environment.TickCount64;
                if (now - lastEmit >= 250 || downloaded >= totalBytes)
                {
                    lastEmit = now;
                    double dlMb = Math.Round(downloaded / 1_048_576.0, 1);
                    double pct = totalBytes > 0 ? Math.Min(99.5, Math.Round(downloaded * 100.0 / totalBytes, 1)) : 0;
                    onProgress(pct, dlMb, totalMb, $"Downloading Whisper model... {dlMb:F1} / {totalMb:F1} MB");
                }
            }
        }

        var finalLen = new FileInfo(partPath).Length;
        if (finalLen < 500_000_000 || (contentLen.HasValue && finalLen < totalBytes))
        {
            return (false, $"Download incomplete ({finalLen / 1_048_576.0:F1} MB). Click Download to resume.");
        }

        File.Move(partPath, GlobalModelPath, overwrite: true);
        onProgress(100, totalMb, totalMb, "Whisper model ready!");
        return (true, "Whisper model downloaded and ready!");
    }

    public async Task<string> GenerateVttAsync(
        string lectureId,
        string videoFilePath,
        Action<string, int> onProgress,
        string? portableWorkspaceRoot = null,
        CancellationToken ct = default)
    {
        if (!File.Exists(videoFilePath))
        {
            throw new FileNotFoundException("Video file not found.", videoFilePath);
        }

        if (!IsModelReady())
        {
            throw new FileNotFoundException(
                $"Global Whisper model not found at {GlobalModelPath}.");
        }

        onProgress("Extracting 16kHz mono audio from video...", 8);

        var safeId = SanitizeFileId(lectureId);
        var tempWav = Path.Combine(Path.GetTempPath(), $"english_whisper_{safeId}_{Guid.NewGuid():N}.wav");
        try
        {
            double totalDurationSec = await Task.Run(() => ExtractWav16kMono(videoFilePath, tempWav), ct);

            onProgress("Loading Whisper large-v3-turbo on GPU (English)...", 18);

            var factory = GetSharedFactory();
            using var processor = factory.CreateBuilder()
                .WithLanguage("en")
                .WithPrompt(EnglishPrompt)
                .WithNoContext()
                .WithTemperature(0.0f)
                .WithTemperatureInc(0.2f)
                .WithEntropyThreshold(2.4f)
                .WithNoSpeechThreshold(0.6f)
                .WithThreads(Math.Max(2, Environment.ProcessorCount - 2))
                .Build();

            var sb = new StringBuilder();
            sb.AppendLine("WEBVTT");
            sb.AppendLine();

            await using var wavStream = File.OpenRead(tempWav);
            int segmentIndex = 0;
            string? lastSegmentText = null;
            int consecutiveRepeatCount = 0;

            await foreach (var segment in processor.ProcessAsync(wavStream))
            {
                if (ct.IsCancellationRequested)
                {
                    throw new OperationCanceledException(ct);
                }

                var text = (segment.Text ?? string.Empty).Trim();
                if (string.IsNullOrWhiteSpace(text)) continue;

                if (string.Equals(text, lastSegmentText, StringComparison.OrdinalIgnoreCase))
                {
                    consecutiveRepeatCount++;
                    if (consecutiveRepeatCount >= 1) continue;
                }
                else
                {
                    lastSegmentText = text;
                    consecutiveRepeatCount = 0;
                }

                segmentIndex++;
                sb.AppendLine($"{FormatVttTime(segment.Start)} --> {FormatVttTime(segment.End)}");
                sb.AppendLine(text);
                sb.AppendLine();

                if (totalDurationSec > 1)
                {
                    var pct = (int)Math.Clamp(20 + (segment.End.TotalSeconds / totalDurationSec) * 78, 20, 98);
                    onProgress($"Transcribing... ({FormatShortTime(segment.End)} / {FormatShortTime(TimeSpan.FromSeconds(totalDurationSec))})", pct);
                }
            }

            var vtt = sb.ToString();

            if (!string.IsNullOrWhiteSpace(portableWorkspaceRoot))
            {
                var portableDir = Path.Combine(portableWorkspaceRoot, "UserData", "transcripts");
                Directory.CreateDirectory(portableDir);
                await File.WriteAllTextAsync(Path.Combine(portableDir, $"{safeId}.vtt"), vtt, Encoding.UTF8, ct);
            }
            else
            {
                var cachePath = Path.Combine(TranscriptsCacheDir, $"{safeId}.vtt");
                await File.WriteAllTextAsync(cachePath, vtt, Encoding.UTF8, ct);
            }

            onProgress($"Done! Generated {segmentIndex} English transcript segments.", 100);
            return vtt;
        }
        finally
        {
            try
            {
                if (File.Exists(tempWav)) File.Delete(tempWav);
            }
            catch
            {
                // ignore cleanup errors
            }
        }
    }

    public static string SanitizeFileId(string raw)
    {
        var chars = (raw ?? "lesson")
            .Select(c => char.IsLetterOrDigit(c) || c == '_' || c == '-' ? c : '_')
            .ToArray();
        var clean = new string(chars).Trim('_');
        return string.IsNullOrWhiteSpace(clean) ? "lesson" : clean;
    }

    private static double ExtractWav16kMono(string inputVideoPath, string outputWavPath)
    {
        using var reader = new MediaFoundationReader(inputVideoPath);
        double durationSec = reader.TotalTime.TotalSeconds;
        var outFormat = new WaveFormat(16000, 16, 1);
        using var resampler = new MediaFoundationResampler(reader, outFormat)
        {
            ResamplerQuality = 60
        };
        WaveFileWriter.CreateWaveFile(outputWavPath, resampler);
        return durationSec;
    }

    private static string FormatVttTime(TimeSpan ts)
    {
        return $"{(int)ts.TotalHours:00}:{ts.Minutes:00}:{ts.Seconds:00}.{ts.Milliseconds:000}";
    }

    private static string FormatShortTime(TimeSpan ts)
    {
        return ts.TotalHours >= 1
            ? $"{(int)ts.TotalHours}:{ts.Minutes:00}:{ts.Seconds:00}"
            : $"{ts.Minutes:00}:{ts.Seconds:00}";
    }
}

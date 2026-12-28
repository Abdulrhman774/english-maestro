using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace EnglishDesktop.Services;

/// <summary>
/// High-quality offline Neural TTS powered by Piper (ONNX) with dedicated US &amp; UK English voices.
/// Caches synthesized .wav clips inside &lt;WorkspaceRoot&gt;/UserData/audio/ for instant replay.
/// </summary>
public sealed class OfflineTtsService
{
    public const string UsModelName = "en_US-lessac-medium.onnx";
    public const string UkModelName = "en_GB-alba-medium.onnx";

    public static string BundledModelsDir =>
        Path.Combine(AppContext.BaseDirectory, "tools", "tts-models");

    public static string CacheModelsDir =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".cache", "tts-models");

    public static string ModelsDir
    {
        get
        {
            var bundledPiper = Path.Combine(BundledModelsDir, "piper", "piper.exe");
            if (File.Exists(bundledPiper)) return BundledModelsDir;
            return CacheModelsDir;
        }
    }

    public static string PiperExePath => Path.Combine(ModelsDir, "piper", "piper.exe");

    public bool IsReady(string accent = "us")
    {
        if (!File.Exists(PiperExePath)) return false;
        var model = GetModelPath(accent);
        return File.Exists(model) && File.Exists(model + ".json");
    }

    public bool IsAnyVoiceReady() => IsReady("us") || IsReady("uk");

    private static string GetModelPath(string accent)
    {
        var isUk = string.Equals(accent, "uk", StringComparison.OrdinalIgnoreCase) ||
                   string.Equals(accent, "gb", StringComparison.OrdinalIgnoreCase);
        return Path.Combine(ModelsDir, isUk ? UkModelName : UsModelName);
    }

    /// <summary>
    /// Synthesizes text to a cached WAV file in UserData/audio/ and returns its relative path
    /// (e.g. "UserData/audio/us_norm_abc12345.wav"), or empty string if Piper is unavailable.
    /// </summary>
    public async Task<string> SynthesizeToRelativePathAsync(
        string text,
        string accent,
        bool slow,
        string userDataDir,
        CancellationToken ct = default)
    {
        var cleanText = (text ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(cleanText)) return string.Empty;

        var normAccent = string.Equals(accent, "uk", StringComparison.OrdinalIgnoreCase) ? "uk" : "us";
        if (!IsReady(normAccent))
        {
            // Fallback to the other accent if only one is downloaded
            normAccent = normAccent == "uk" ? "us" : "uk";
            if (!IsReady(normAccent)) return string.Empty;
        }

        var audioDir = Path.Combine(userDataDir, "audio");
        Directory.CreateDirectory(audioDir);

        var speedTag = slow ? "slow" : "norm";
        var hash = Convert.ToHexString(
            SHA256.HashData(Encoding.UTF8.GetBytes($"{normAccent}|{speedTag}|{cleanText.ToLowerInvariant()}")))[..12].ToLowerInvariant();
        var fileName = $"{normAccent}_{speedTag}_{hash}.wav";
        var outPath = Path.Combine(audioDir, fileName);

        if (File.Exists(outPath) && new FileInfo(outPath).Length > 1000)
        {
            return $"UserData/audio/{fileName}";
        }

        var modelPath = GetModelPath(normAccent);
        var lengthScale = slow ? "1.30" : "1.00";
        var tmpPath = outPath + ".tmp.wav";

        var psi = new ProcessStartInfo
        {
            FileName = PiperExePath,
            Arguments = $"--model \"{modelPath}\" --length_scale {lengthScale} --output_file \"{tmpPath}\"",
            WorkingDirectory = Path.GetDirectoryName(PiperExePath)!,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardInputEncoding = Encoding.UTF8
        };

        using var proc = Process.Start(psi);
        if (proc is null) return string.Empty;

        await proc.StandardInput.WriteLineAsync(cleanText);
        proc.StandardInput.Close();

        await proc.WaitForExitAsync(ct);

        if (proc.ExitCode == 0 && File.Exists(tmpPath) && new FileInfo(tmpPath).Length > 100)
        {
            File.Move(tmpPath, outPath, overwrite: true);
            return $"UserData/audio/{fileName}";
        }

        try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch { }
        return string.Empty;
    }
}

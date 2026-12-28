using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace EnglishDesktop.Services;

public sealed record YouTubeDownloadProgress(
    string PlaylistName,
    int VideosDone,
    int VideosTotal,
    int TranscriptsDone,
    double Percent,
    string SizeLabel,
    string SpeedLabel,
    string EtaLabel,
    string Line
);

/// <summary>
/// Downloads YouTube Playlists or single videos directly into &lt;WorkspaceRoot&gt;/videos/&lt;PlaylistName&gt;/
/// along with synced English .vtt transcripts (manual or auto-generated) whenever available on YouTube.
/// Reports rich structured progress (videos count, transcripts count, file size, speed, ETA).
/// </summary>
public sealed partial class YouTubeDownloaderService
{
    public static string BundledYtDlpPath =>
        Path.Combine(AppContext.BaseDirectory, "tools", "yt-dlp", "yt-dlp.exe");

    public static string BundledFfmpegDir =>
        Path.Combine(AppContext.BaseDirectory, "tools", "ffmpeg");

    public static string CachedYtDlpPath =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".cache", "yt-dlp", "yt-dlp.exe");

    public string? ResolveYtDlp()
    {
        if (File.Exists(BundledYtDlpPath)) return BundledYtDlpPath;
        if (File.Exists(CachedYtDlpPath)) return CachedYtDlpPath;

        var paths = (Environment.GetEnvironmentVariable("PATH") ?? string.Empty)
            .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries);
        foreach (var dir in paths)
        {
            try
            {
                var p = Path.Combine(dir.Trim().Trim('"'), "yt-dlp.exe");
                if (File.Exists(p)) return p;
            }
            catch { }
        }
        return null;
    }

    public string? ResolveFfmpegDir()
    {
        if (File.Exists(Path.Combine(BundledFfmpegDir, "ffmpeg.exe"))) return BundledFfmpegDir;

        var paths = (Environment.GetEnvironmentVariable("PATH") ?? string.Empty)
            .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries);
        foreach (var dir in paths)
        {
            try
            {
                var cleanDir = dir.Trim().Trim('"');
                if (File.Exists(Path.Combine(cleanDir, "ffmpeg.exe"))) return cleanDir;
            }
            catch { }
        }
        return null;
    }

    public bool IsReady() => ResolveYtDlp() is not null;
    public bool IsFfmpegReady() => ResolveFfmpegDir() is not null;

    public async Task<(bool Ok, string FolderRelPath, string Summary)> DownloadPlaylistAsync(
        string url,
        string playlistName,
        string workspaceRoot,
        Action<YouTubeDownloadProgress> onProgress,
        CancellationToken ct = default,
        bool isSingleVideo = false)
    {
        var ytDlp = ResolveYtDlp();
        if (ytDlp is null)
        {
            return (false, string.Empty, "yt-dlp.exe not found in ~/.cache/yt-dlp/ or PATH.");
        }

        if (string.IsNullOrWhiteSpace(url))
        {
            return (false, string.Empty, "Please enter a valid YouTube playlist or video URL.");
        }

        var displayPlaylist = isSingleVideo
            ? (string.IsNullOrWhiteSpace(playlistName) ? "General" : playlistName.Trim())
            : (string.IsNullOrWhiteSpace(playlistName) ? "YouTube Playlist" : playlistName.Trim());
        var safeFolder = SanitizeFolderName(displayPlaylist);

        var destDir = isSingleVideo
            ? Path.Combine(workspaceRoot, "courses", "Singles", safeFolder)
            : Path.Combine(workspaceRoot, "courses", safeFolder);
        var transcriptDestDir = isSingleVideo
            ? Path.Combine(workspaceRoot, "transcripts", "Singles", safeFolder)
            : Path.Combine(workspaceRoot, "transcripts", safeFolder);
        Directory.CreateDirectory(destDir);
        Directory.CreateDirectory(transcriptDestDir);

        var outTemplate = isSingleVideo
            ? Path.Combine(destDir, "%(title).110s.%(ext)s")
            : Path.Combine(destDir, "%(playlist_index|01)02d - %(title).100s.%(ext)s");

        var psi = new ProcessStartInfo
        {
            FileName = ytDlp,
            WorkingDirectory = destDir,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };

        var args = new List<string>
        {
            isSingleVideo ? "--no-playlist" : "--yes-playlist",
            "--ignore-errors",
            "--no-overwrites",
            "-f", "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[ext=mp4]/best",
            "--merge-output-format", "mp4",
            "--write-subs",
            "--write-auto-subs",
            "--sub-langs", "en,en-US,en-GB,en-orig",
            "--sub-format", "vtt",
            "--convert-subs", "vtt",
            "--newline",
            "-o", outTemplate
        };
        var ffmpegDir = ResolveFfmpegDir();
        if (!string.IsNullOrWhiteSpace(ffmpegDir))
        {
            args.Add("--ffmpeg-location");
            args.Add(ffmpegDir);
        }
        args.Add(url.Trim());
        foreach (var a in args) psi.ArgumentList.Add(a);

        int videosTotal = isSingleVideo ? 1 : 0;
        int videosDone = 0;
        int transcriptsDone = 0;
        double currentPct = 0;
        string sizeLabel = "";
        string speedLabel = "";
        string etaLabel = "";

        var beforeVids = Directory.EnumerateFiles(destDir, "*.mp4", SearchOption.TopDirectoryOnly).Count();
        var beforeSubs = Directory.EnumerateFiles(transcriptDestDir, "*.vtt", SearchOption.TopDirectoryOnly).Count();

        void Emit(string line)
        {
            if (!isSingleVideo)
            {
                try
                {
                    var diskVids = Directory.EnumerateFiles(destDir, "*.mp4", SearchOption.TopDirectoryOnly).Count();
                    var diskSubs = Directory.EnumerateFiles(destDir, "*.vtt", SearchOption.TopDirectoryOnly).Count();
                    if (diskVids > videosDone) videosDone = diskVids;
                    if (diskSubs > transcriptsDone) transcriptsDone = diskSubs;
                }
                catch { }
            }

            onProgress(new YouTubeDownloadProgress(
                isSingleVideo ? $"Singles / {displayPlaylist}" : displayPlaylist,
                videosDone,
                videosTotal,
                transcriptsDone,
                currentPct,
                sizeLabel,
                speedLabel,
                etaLabel,
                line));
        }

        Emit(isSingleVideo
            ? $"Preparing single video download into courses/Singles/{safeFolder}..."
            : $"Preparing download into courses/{safeFolder}...");

        using var proc = Process.Start(psi);
        if (proc is null)
        {
            return (false, string.Empty, "Failed to start yt-dlp process.");
        }

        using var reg = ct.Register(() =>
        {
            try { if (!proc.HasExited) proc.Kill(entireProcessTree: true); } catch { }
        });

        var readOut = Task.Run(async () =>
        {
            string? line;
            while ((line = await proc.StandardOutput.ReadLineAsync(ct).ConfigureAwait(false)) is not null)
            {
                var trimmed = line.Trim();
                if (string.IsNullOrWhiteSpace(trimmed)) continue;

                var itemMatch = ItemOfRegex().Match(trimmed);
                if (itemMatch.Success)
                {
                    int curIdx = int.Parse(itemMatch.Groups[1].Value);
                    videosTotal = int.Parse(itemMatch.Groups[2].Value);
                    videosDone = Math.Max(videosDone, curIdx - 1);
                    currentPct = 0;
                    Emit($"Downloading item {curIdx} of {videosTotal}...");
                    continue;
                }

                var dlMatch = DownloadLineRegex().Match(trimmed);
                if (dlMatch.Success)
                {
                    double.TryParse(dlMatch.Groups[1].Value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out currentPct);
                    sizeLabel = dlMatch.Groups[2].Value.Trim();
                    speedLabel = dlMatch.Groups[3].Value.Trim();
                    etaLabel = dlMatch.Groups[4].Value.Trim();
                    Emit(trimmed);
                    continue;
                }

                if (trimmed.Contains("Writing video subtitles", StringComparison.OrdinalIgnoreCase) ||
                    trimmed.Contains("Writing automatic subtitles", StringComparison.OrdinalIgnoreCase))
                {
                    transcriptsDone++;
                    Emit("Saved YouTube .vtt transcript...");
                    continue;
                }

                if (trimmed.Contains("has already been downloaded", StringComparison.OrdinalIgnoreCase) ||
                    trimmed.Contains("Merging formats into", StringComparison.OrdinalIgnoreCase))
                {
                    Emit(trimmed);
                }
            }
        }, ct);

        var readErr = Task.Run(async () =>
        {
            string? line;
            while ((line = await proc.StandardError.ReadLineAsync(ct).ConfigureAwait(false)) is not null)
            {
                if (!string.IsNullOrWhiteSpace(line) && !line.Contains("WARNING:", StringComparison.OrdinalIgnoreCase))
                {
                    Emit(line.Trim());
                }
            }
        }, ct);

        await proc.WaitForExitAsync(ct).ConfigureAwait(false);
        try { await Task.WhenAll(readOut, readErr).ConfigureAwait(false); } catch { }

        NormalizeAndMoveSubtitles(destDir, transcriptDestDir);

        var videoCount = Directory.EnumerateFiles(destDir, "*.mp4", SearchOption.TopDirectoryOnly).Count();
        var subCount = Directory.EnumerateFiles(transcriptDestDir, "*.vtt", SearchOption.TopDirectoryOnly).Count();

        if (isSingleVideo)
        {
            var addedVids = Math.Max(0, videoCount - beforeVids);
            var addedSubs = Math.Max(0, subCount - beforeSubs);
            if (addedVids == 0 && proc.ExitCode != 0)
            {
                return (false, string.Empty, "Single video download failed — check the YouTube URL or internet connection.");
            }
            var singleSummary = addedSubs > 0
                ? $"Saved to Singles / {displayPlaylist} with synced .vtt transcript!"
                : $"Saved to Singles / {displayPlaylist} (ready for local Whisper if needed).";
            return (true, $"courses/Singles/{safeFolder}", singleSummary);
        }

        if (videoCount == 0 && proc.ExitCode != 0)
        {
            return (false, string.Empty, "Download failed — check the YouTube URL or internet connection.");
        }

        var missingSubs = Math.Max(0, videoCount - subCount);
        var summary = missingSubs > 0
            ? $"Done! {videoCount} video(s) · {subCount} synced .vtt transcript(s) ({missingSubs} ready for local Whisper)"
            : $"Done! {videoCount} video(s) + {subCount} synced .vtt transcript(s)!";

        return (true, $"courses/{safeFolder}", summary);
    }

    private static void NormalizeAndMoveSubtitles(string mediaDir, string transcriptDir)
    {
        Directory.CreateDirectory(transcriptDir);
        foreach (var vtt in Directory.EnumerateFiles(mediaDir, "*.vtt", SearchOption.TopDirectoryOnly))
        {
            var fileName = Path.GetFileName(vtt);
            var cleanName = fileName;
            foreach (var suffix in new[] { ".en-orig.vtt", ".en-US.vtt", ".en-GB.vtt", ".en.vtt" })
            {
                if (fileName.EndsWith(suffix, StringComparison.OrdinalIgnoreCase))
                {
                    cleanName = fileName[..^suffix.Length] + ".vtt";
                    break;
                }
            }

            var target = Path.Combine(transcriptDir, cleanName);
            try
            {
                if (File.Exists(target))
                {
                    File.Delete(vtt);
                }
                else
                {
                    File.Move(vtt, target);
                }
            }
            catch { }
        }
    }

    private static string SanitizeFolderName(string raw)
    {
        var invalid = Path.GetInvalidFileNameChars();
        var clean = new string(raw.Trim().Select(c => invalid.Contains(c) ? '_' : c).ToArray());
        return string.IsNullOrWhiteSpace(clean) ? "YouTube Playlist" : clean;
    }

    [GeneratedRegex(@"Downloading item\s+(\d+)\s+of\s+(\d+)", RegexOptions.IgnoreCase)]
    private static partial Regex ItemOfRegex();

    [GeneratedRegex(@"\[download\]\s+([\d.]+)%\s+of\s+~?(\S+)\s+at\s+(\S+)\s+ETA\s+(\S+)", RegexOptions.IgnoreCase)]
    private static partial Regex DownloadLineRegex();
}

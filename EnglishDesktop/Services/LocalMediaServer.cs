using System.IO;
using System.Net;
using System.Net.Sockets;

namespace EnglishDesktop.Services;

/// <summary>
/// Lightweight loopback HTTP media server with full HTTP 206 Partial Content (Range)
/// support so HTML5 &lt;video&gt; streams and seeks videos reliably regardless of '#', '?' or spaces in paths.
/// </summary>
public sealed class LocalMediaServer : IDisposable
{
    private readonly HttpListener _listener = new();
    private readonly CancellationTokenSource _cts = new();
    private readonly Dictionary<string, string> _externalRoots = new(StringComparer.OrdinalIgnoreCase);
    private string? _rootFolder;
    private string? _courseRootFolder;

    public int Port { get; }
    public string BaseQueryUrl => $"http://127.0.0.1:{Port}/media?p=";
    public string CourseQueryUrl => $"http://127.0.0.1:{Port}/course?p=";
    public string ExternalQueryUrl(string key) => $"http://127.0.0.1:{Port}/ext?k={Uri.EscapeDataString(key)}&p=";

    public void SetExternalRoots(IEnumerable<(string Key, string FolderPath)> roots)
    {
        lock (_externalRoots)
        {
            _externalRoots.Clear();
            foreach (var (k, path) in roots)
            {
                if (!string.IsNullOrWhiteSpace(k) && !string.IsNullOrWhiteSpace(path) && Directory.Exists(path))
                {
                    _externalRoots[k] = Path.GetFullPath(path);
                }
            }
        }
    }

    public LocalMediaServer()
    {
        Port = FindFreePort();
        _listener.Prefixes.Add($"http://127.0.0.1:{Port}/");
        _listener.Start();
        _ = Task.Run(() => AcceptLoopAsync(_cts.Token));
    }

    public void SetRootFolder(string folderPath)
    {
        _rootFolder = Path.GetFullPath(folderPath);
    }

    public void SetCourseRootFolder(string? folderPath)
    {
        _courseRootFolder = string.IsNullOrWhiteSpace(folderPath) ? null : Path.GetFullPath(folderPath);
    }

    private static int FindFreePort()
    {
        using var tcp = new TcpListener(IPAddress.Loopback, 0);
        tcp.Start();
        return ((IPEndPoint)tcp.LocalEndpoint).Port;
    }

    private async Task AcceptLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            HttpListenerContext ctx;
            try
            {
                ctx = await _listener.GetContextAsync();
            }
            catch
            {
                break;
            }

            _ = Task.Run(() => HandleRequestAsync(ctx, ct), ct);
        }
    }

    private async Task HandleRequestAsync(HttpListenerContext ctx, CancellationToken ct)
    {
        var req = ctx.Request;
        var res = ctx.Response;

        try
        {
            res.Headers["Access-Control-Allow-Origin"] = "*";
            res.Headers["Access-Control-Allow-Headers"] = "Range";
            res.Headers["Access-Control-Expose-Headers"] = "Content-Range, Accept-Ranges, Content-Length";

            if (req.HttpMethod == "OPTIONS")
            {
                res.StatusCode = 204;
                res.Close();
                return;
            }

            var relPath = req.QueryString["p"];
            var absPath = req.Url?.AbsolutePath ?? "";
            string? baseRoot;
            if (absPath.Equals("/ext", StringComparison.OrdinalIgnoreCase))
            {
                var key = req.QueryString["k"] ?? "";
                lock (_externalRoots)
                {
                    _externalRoots.TryGetValue(key, out baseRoot);
                }
            }
            else if (absPath.Equals("/course", StringComparison.OrdinalIgnoreCase))
            {
                baseRoot = _courseRootFolder;
            }
            else
            {
                baseRoot = _rootFolder ?? _courseRootFolder;
            }

            if (string.IsNullOrWhiteSpace(baseRoot) || string.IsNullOrWhiteSpace(relPath))
            {
                res.StatusCode = 404;
                res.Close();
                return;
            }

            var safeRel = relPath.Replace('/', Path.DirectorySeparatorChar).TrimStart(Path.DirectorySeparatorChar);
            var fullPath = Path.GetFullPath(Path.Combine(baseRoot, safeRel));

            var rootWithSep = baseRoot.EndsWith(Path.DirectorySeparatorChar)
                ? baseRoot
                : baseRoot + Path.DirectorySeparatorChar;
            if (!fullPath.StartsWith(rootWithSep, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
            {
                res.StatusCode = 404;
                res.Close();
                return;
            }

            var ext = Path.GetExtension(fullPath).ToLowerInvariant();
            res.ContentType = ext switch
            {
                ".mp4" => "video/mp4",
                ".webm" => "video/webm",
                ".mkv" => "video/x-matroska",
                ".mov" => "video/quicktime",
                ".mp3" => "audio/mpeg",
                ".wav" => "audio/wav",
                ".m4a" => "audio/mp4",
                ".ogg" => "audio/ogg",
                ".flac" => "audio/flac",
                ".pdf" => "application/pdf",
                ".png" => "image/png",
                ".jpg" or ".jpeg" => "image/jpeg",
                ".webp" => "image/webp",
                ".gif" => "image/gif",
                ".vtt" => "text/vtt; charset=utf-8",
                ".srt" or ".txt" => "text/plain; charset=utf-8",
                _ => "application/octet-stream"
            };
            res.Headers["Accept-Ranges"] = "bytes";

            var fileInfo = new FileInfo(fullPath);
            long totalLen = fileInfo.Length;
            long start = 0;
            long end = totalLen - 1;

            var rangeHeader = req.Headers["Range"];
            if (!string.IsNullOrEmpty(rangeHeader) && rangeHeader.StartsWith("bytes=", StringComparison.OrdinalIgnoreCase))
            {
                var parts = rangeHeader["bytes=".Length..].Split('-');
                if (long.TryParse(parts[0], out var parsedStart))
                {
                    start = parsedStart;
                }
                if (parts.Length > 1 && long.TryParse(parts[1], out var parsedEnd))
                {
                    end = Math.Min(parsedEnd, totalLen - 1);
                }

                if (start < 0 || start >= totalLen || start > end)
                {
                    res.StatusCode = 416;
                    res.Headers["Content-Range"] = $"bytes */{totalLen}";
                    res.Close();
                    return;
                }

                res.StatusCode = 206;
                res.Headers["Content-Range"] = $"bytes {start}-{end}/{totalLen}";
            }
            else
            {
                res.StatusCode = 200;
            }

            long lengthToSend = end - start + 1;
            res.KeepAlive = false;
            res.ContentLength64 = lengthToSend;

            await using var fs = new FileStream(fullPath, FileMode.Open, FileAccess.Read, FileShare.Read, 65536, useAsync: true);
            fs.Seek(start, SeekOrigin.Begin);

            var buffer = new byte[65536];
            long remaining = lengthToSend;
            while (remaining > 0 && !ct.IsCancellationRequested)
            {
                int toRead = (int)Math.Min(buffer.Length, remaining);
                int read = await fs.ReadAsync(buffer.AsMemory(0, toRead), ct);
                if (read <= 0) break;
                try
                {
                    await res.OutputStream.WriteAsync(buffer.AsMemory(0, read), ct);
                }
                catch
                {
                    break;
                }
                remaining -= read;
            }

            try { res.OutputStream.Close(); } catch { }
        }
        catch
        {
            try { res.Abort(); } catch { }
        }
    }

    public void Dispose()
    {
        _cts.Cancel();
        try { _listener.Stop(); } catch { }
        try { _listener.Close(); } catch { }
        _cts.Dispose();
    }
}

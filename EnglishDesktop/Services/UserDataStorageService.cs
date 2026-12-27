using System.IO;
using System.Text;

namespace EnglishDesktop.Services;

/// <summary>
/// Persists all user data (state, vocabulary vault, notes, pomodoro, images, transcripts)
/// directly inside &lt;WorkspaceRoot&gt;/UserData/ on disk instead of browser localStorage.
/// </summary>
public sealed class UserDataStorageService
{
    private string _userDataDir;

    public string UserDataDir => _userDataDir;
    public string ImagesDir => Path.Combine(_userDataDir, "images");
    public string FilesDir => Path.Combine(_userDataDir, "files");
    public string TranscriptsDir => Path.Combine(_userDataDir, "transcripts");

    public UserDataStorageService(string? workspaceRoot)
    {
        _userDataDir = ResolveDir(workspaceRoot);
        EnsureFolders();
    }

    public void UpdateWorkspaceRoot(string? workspaceRoot)
    {
        _userDataDir = ResolveDir(workspaceRoot);
        EnsureFolders();
    }

    private static string ResolveDir(string? workspaceRoot)
    {
        if (!string.IsNullOrWhiteSpace(workspaceRoot) && Directory.Exists(workspaceRoot))
        {
            return Path.Combine(workspaceRoot, "UserData");
        }
        return Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "EnglishDesktop",
            "UserData");
    }

    private void EnsureFolders()
    {
        Directory.CreateDirectory(_userDataDir);
        Directory.CreateDirectory(ImagesDir);
        Directory.CreateDirectory(FilesDir);
        Directory.CreateDirectory(TranscriptsDir);
    }

    public string SaveResourceDataUrl(string dataUrl, string fileName)
    {
        try
        {
            EnsureFolders();
            var commaIdx = dataUrl.IndexOf(',');
            if (commaIdx < 0) return string.Empty;
            var bytes = Convert.FromBase64String(dataUrl[(commaIdx + 1)..]);

            var safe = Path.GetFileName(fileName ?? "file");
            foreach (var c in Path.GetInvalidFileNameChars())
            {
                safe = safe.Replace(c, '_');
            }
            if (string.IsNullOrWhiteSpace(safe)) safe = "file";

            var unique = $"{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}_{safe}";
            File.WriteAllBytes(Path.Combine(FilesDir, unique), bytes);
            return $"UserData/files/{unique}";
        }
        catch
        {
            return string.Empty;
        }
    }

    public bool DeleteResourceFile(string relativePath)
    {
        try
        {
            var name = Path.GetFileName(relativePath ?? string.Empty);
            if (string.IsNullOrWhiteSpace(name)) return false;
            var full = Path.Combine(FilesDir, name);
            if (File.Exists(full)) File.Delete(full);
            return true;
        }
        catch
        {
            return false;
        }
    }

    public string ReadJsonFile(string name)
    {
        var safe = SanitizeName(name);
        var path = Path.Combine(_userDataDir, safe);
        return File.Exists(path) ? File.ReadAllText(path, Encoding.UTF8) : string.Empty;
    }

    public bool WriteJsonFile(string name, string content)
    {
        try
        {
            EnsureFolders();
            var safe = SanitizeName(name);
            var path = Path.Combine(_userDataDir, safe);
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, content ?? string.Empty, Encoding.UTF8);
            File.Move(tmp, path, overwrite: true);
            return true;
        }
        catch
        {
            return false;
        }
    }

    public string SaveImageDataUrl(string dataUrl, string? lectureId)
    {
        EnsureFolders();
        var commaIdx = dataUrl.IndexOf(',');
        if (commaIdx < 0) return string.Empty;

        var header = dataUrl[..commaIdx].ToLowerInvariant();
        var base64 = dataUrl[(commaIdx + 1)..];
        var ext = header.Contains("png") ? ".png" : header.Contains("webp") ? ".webp" : ".jpg";

        var bytes = Convert.FromBase64String(base64);
        var prefix = string.IsNullOrWhiteSpace(lectureId) ? "note" : SanitizePrefix(lectureId);
        var rawName = $"{prefix}_{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}_{Guid.NewGuid():N}";
        var fileName = rawName[..Math.Min(rawName.Length, 44)] + ext;
        var fullPath = Path.Combine(ImagesDir, fileName);
        File.WriteAllBytes(fullPath, bytes);
        return $"UserData/images/{fileName}";
    }

    private static string SanitizePrefix(string raw)
    {
        var chars = raw.Where(c => char.IsLetterOrDigit(c) || c == '_' || c == '-').Take(20).ToArray();
        return chars.Length > 0 ? new string(chars) : "note";
    }

    private static string SanitizeName(string name)
    {
        var justFile = Path.GetFileName(name);
        if (string.IsNullOrWhiteSpace(justFile)) return "data.json";
        return justFile;
    }
}

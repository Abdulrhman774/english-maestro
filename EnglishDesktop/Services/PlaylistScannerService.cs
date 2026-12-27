using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using UglyToad.PdfPig;

namespace EnglishDesktop.Services;

public sealed record DiscoveredLesson(
    string Id,
    int GlobalIndex,
    string Title,
    string MediaKind, // "video" | "audio"
    string ExpectedFilename,
    string ExpectedRelativePath,
    string? ExternalRootKey, // null for workspace root, or "ext_xxxx" for linked external course folder
    string? TranscriptRelativePath,
    string TranscriptKind, // "synced" (.vtt/.srt) | "plain" (.txt/.pdf) | "none"
    string PlaylistId,
    string PlaylistTitle
);

public sealed record DiscoveredPlaylist(
    string Id,
    int Index,
    string Title,
    string CourseId,
    string CourseTitle,
    string CollectionKind, // "course" | "audio" | "free"
    string FolderRelativePath,
    List<DiscoveredLesson> Lessons
);

public sealed record TranscriptSearchHit(
    string LectureId,
    string LectureTitle,
    string PlaylistTitle,
    double StartSeconds,
    string Sentence,
    bool IsSynced
);

/// <summary>
/// Auto-discovers all English courses/playlists and matches their transcripts (.vtt, .srt, .txt)
/// directly from the workspace folder without any manual JSON configuration.
/// </summary>
public sealed partial class PlaylistScannerService
{
    private static readonly EnumerationOptions SafeTopOptions = new()
    {
        IgnoreInaccessible = true,
        RecurseSubdirectories = false,
        AttributesToSkip = FileAttributes.System | FileAttributes.ReparsePoint
    };

    private static readonly EnumerationOptions SafeRecursiveOptions = new()
    {
        IgnoreInaccessible = true,
        RecurseSubdirectories = true,
        AttributesToSkip = FileAttributes.System | FileAttributes.ReparsePoint
    };

    private static readonly HashSet<string> VideoExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".mp4", ".mkv", ".webm", ".mov", ".m4v"
    };

    private static readonly HashSet<string> AudioExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".mp3", ".m4a", ".wav", ".ogg", ".flac"
    };

    private static bool IsMediaFile(string path)
    {
        var ext = Path.GetExtension(path);
        return VideoExtensions.Contains(ext) || AudioExtensions.Contains(ext);
    }

    private static bool IsAudioFile(string path) => AudioExtensions.Contains(Path.GetExtension(path));

    private static readonly HashSet<string> TranscriptExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".vtt", ".srt", ".txt", ".pdf"
    };

    private static readonly HashSet<string> IgnoredDirNames = new(StringComparer.OrdinalIgnoreCase)
    {
        "EnglishDesktop", "english-player", "docs",
        "UserData", "node_modules", ".git", ".vs", ".vscode", ".angular", "bin", "obj", "dist", "publish"
    };

    public List<DiscoveredPlaylist> ScanWorkspace(
        string workspaceRoot,
        IEnumerable<(string Key, string FolderPath)>? externalFolders = null)
    {
        var playlists = new List<DiscoveredPlaylist>();
        if (string.IsNullOrWhiteSpace(workspaceRoot) || !Directory.Exists(workspaceRoot))
        {
            return playlists;
        }

        var transcriptIndex = BuildTranscriptIndex(workspaceRoot);
        var playlistDirs = new List<(string CourseTitle, string PlaylistTitle, string CollectionKind, string DirPath, string ScanRoot, string? ExternalKey, bool TopOnly)>();

        void DiscoverFromContainer(string containerDir, string containerType, string scanRoot, string? extKey)
        {
            if (!Directory.Exists(containerDir)) return;

            if (containerType is "videos" or "audio")
            {
                var directMedia = GetMediaInDir(containerDir, SearchOption.TopDirectoryOnly);
                if (directMedia.Count > 0)
                {
                    var isAud = containerType == "audio" || directMedia.All(IsAudioFile);
                    playlistDirs.Add((
                        isAud ? "Audio Library" : "Free Videos",
                        isAud ? "Audio Recordings" : "Free Videos",
                        isAud ? "audio" : "free",
                        containerDir,
                        scanRoot,
                        extKey,
                        true));
                }
            }

            foreach (var topDir in Directory.EnumerateDirectories(containerDir, "*", SafeTopOptions).OrderBy(Path.GetFileName, NaturalStringComparer.Instance))
            {
                var name = Path.GetFileName(topDir);
                if (IgnoredDirNames.Contains(name)) continue;
                if (containerType == "root" &&
                    (string.Equals(name, "courses", StringComparison.OrdinalIgnoreCase) ||
                     string.Equals(name, "videos", StringComparison.OrdinalIgnoreCase) ||
                     string.Equals(name, "audio", StringComparison.OrdinalIgnoreCase) ||
                     string.Equals(name, "podcasts", StringComparison.OrdinalIgnoreCase) ||
                     string.Equals(name, "records", StringComparison.OrdinalIgnoreCase) ||
                     string.Equals(name, "transcripts", StringComparison.OrdinalIgnoreCase)))
                {
                    continue;
                }

                var directMedia = GetMediaInDir(topDir, SearchOption.TopDirectoryOnly);
                var subDirsWithMedia = Directory.EnumerateDirectories(topDir, "*", SafeTopOptions)
                    .Where(sub => !IgnoredDirNames.Contains(Path.GetFileName(sub)))
                    .Where(sub => GetMediaInDir(sub, SearchOption.AllDirectories).Count > 0)
                    .OrderBy(Path.GetFileName, NaturalStringComparer.Instance)
                    .ToList();

                if (subDirsWithMedia.Count > 0)
                {
                    var isSinglesRoot = string.Equals(name, "Singles", StringComparison.OrdinalIgnoreCase);
                    var courseTitle = isSinglesRoot ? "Singles" : CleanCourseTitle(name);
                    if (directMedia.Count > 0)
                    {
                        var kind = isSinglesRoot ? "singles" : InferCollectionKind(name, directMedia, containerType);
                        playlistDirs.Add((courseTitle, isSinglesRoot ? "General" : CleanPlaylistTitle(name), kind, topDir, scanRoot, extKey, true));
                    }
                    foreach (var sub in subDirsWithMedia)
                    {
                        var subMedia = GetMediaInDir(sub, SearchOption.AllDirectories);
                        var kind = isSinglesRoot ? "singles" : InferCollectionKind(Path.GetFileName(sub), subMedia, containerType);
                        playlistDirs.Add((courseTitle, isSinglesRoot ? Path.GetFileName(sub) : CleanPlaylistTitle(Path.GetFileName(sub)), kind, sub, scanRoot, extKey, false));
                    }
                }
                else if (directMedia.Count > 0)
                {
                    var isSinglesRoot = string.Equals(name, "Singles", StringComparison.OrdinalIgnoreCase);
                    var playlistTitle = isSinglesRoot ? "General" : CleanPlaylistTitle(name);
                    var kind = isSinglesRoot ? "singles" : InferCollectionKind(name, directMedia, containerType);
                    var courseTitle = isSinglesRoot ? "Singles" : (kind == "course" ? InferCourseTitle(playlistTitle) : playlistTitle);
                    playlistDirs.Add((courseTitle, playlistTitle, kind, topDir, scanRoot, extKey, true));
                }
            }
        }

        DiscoverFromContainer(Path.Combine(workspaceRoot, "courses"), "courses", workspaceRoot, null);
        DiscoverFromContainer(Path.Combine(workspaceRoot, "videos"), "videos", workspaceRoot, null);
        DiscoverFromContainer(Path.Combine(workspaceRoot, "audio"), "audio", workspaceRoot, null);
        DiscoverFromContainer(Path.Combine(workspaceRoot, "podcasts"), "audio", workspaceRoot, null);
        DiscoverFromContainer(Path.Combine(workspaceRoot, "records"), "audio", workspaceRoot, null);
        DiscoverFromContainer(workspaceRoot, "root", workspaceRoot, null);

        // Scan any user-linked external course folders (zero-copy!)
        if (externalFolders is not null)
        {
            foreach (var (extKey, extPath) in externalFolders)
            {
                if (string.IsNullOrWhiteSpace(extPath) || !Directory.Exists(extPath)) continue;
                var courseFolderName = CleanCourseTitle(Path.GetFileName(extPath.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)));
                var directMedia = GetMediaInDir(extPath, SearchOption.TopDirectoryOnly);
                var subDirs = Directory.EnumerateDirectories(extPath, "*", SafeTopOptions)
                    .Where(sub => !IgnoredDirNames.Contains(Path.GetFileName(sub)))
                    .Where(sub => GetMediaInDir(sub, SearchOption.AllDirectories).Count > 0)
                    .OrderBy(Path.GetFileName, NaturalStringComparer.Instance)
                    .ToList();

                if (subDirs.Count > 0)
                {
                    if (directMedia.Count > 0)
                    {
                        playlistDirs.Add((courseFolderName, courseFolderName, "course", extPath, extPath, extKey, true));
                    }
                    foreach (var sub in subDirs)
                    {
                        playlistDirs.Add((courseFolderName, CleanPlaylistTitle(Path.GetFileName(sub)), "course", sub, extPath, extKey, false));
                    }
                }
                else if (directMedia.Count > 0)
                {
                    playlistDirs.Add((courseFolderName, courseFolderName, "course", extPath, extPath, extKey, true));
                }
            }
        }

        int globalIdx = 1;
        int playlistIdx = 1;

        foreach (var (courseTitle, displayTitle, collectionKind, dirPath, scanRoot, extKey, topOnly) in playlistDirs)
        {
            var relDir = Path.GetRelativePath(scanRoot, dirPath).Replace('\\', '/');
            if (relDir == ".") relDir = string.Empty;
            var playlistSlug = Slugify(string.IsNullOrEmpty(extKey) ? relDir : $"{extKey}_{relDir}");
            var playlistId = $"pl_{playlistSlug}";
            var courseId = $"course_{Slugify(courseTitle)}";

            var mediaFiles = GetMediaInDir(dirPath, topOnly ? SearchOption.TopDirectoryOnly : SearchOption.AllDirectories);
            if (mediaFiles.Count == 0) continue;

            var lessons = new List<DiscoveredLesson>();
            foreach (var mediaPath in mediaFiles)
            {
                var relMedia = Path.GetRelativePath(scanRoot, mediaPath).Replace('\\', '/');
                var fileName = Path.GetFileName(mediaPath);
                var baseName = Path.GetFileNameWithoutExtension(mediaPath);
                var lessonId = BuildStableLessonId(playlistSlug, baseName);
                var title = CleanLessonTitle(baseName);
                var mediaKind = IsAudioFile(mediaPath) ? "audio" : "video";

                var (transcriptRel, transcriptKind) = ResolveTranscript(
                    workspaceRoot,
                    scanRoot,
                    mediaPath,
                    lessonId,
                    baseName,
                    extKey is null ? transcriptIndex : null);

                lessons.Add(new DiscoveredLesson(
                    Id: lessonId,
                    GlobalIndex: globalIdx++,
                    Title: title,
                    MediaKind: mediaKind,
                    ExpectedFilename: fileName,
                    ExpectedRelativePath: relMedia,
                    ExternalRootKey: extKey,
                    TranscriptRelativePath: transcriptRel,
                    TranscriptKind: transcriptKind,
                    PlaylistId: playlistId,
                    PlaylistTitle: displayTitle
                ));
            }

            playlists.Add(new DiscoveredPlaylist(
                Id: playlistId,
                Index: playlistIdx++,
                Title: displayTitle,
                CourseId: courseId,
                CourseTitle: courseTitle,
                CollectionKind: collectionKind,
                FolderRelativePath: relDir,
                Lessons: lessons
            ));
        }

        return playlists;
    }

    public List<TranscriptSearchHit> SearchAcrossTranscripts(string workspaceRoot, string query, int maxResults = 60)
    {
        var results = new List<TranscriptSearchHit>();
        if (string.IsNullOrWhiteSpace(query) || query.Trim().Length < 2)
        {
            return results;
        }

        var needle = query.Trim();
        var playlists = ScanWorkspace(workspaceRoot);
        var pattern = new Regex($@"\b{Regex.Escape(needle)}\b", RegexOptions.IgnoreCase);

        foreach (var pl in playlists)
        {
            foreach (var lesson in pl.Lessons)
            {
                if (string.IsNullOrWhiteSpace(lesson.TranscriptRelativePath)) continue;
                var fullPath = Path.Combine(workspaceRoot, lesson.TranscriptRelativePath.Replace('/', Path.DirectorySeparatorChar));
                if (!File.Exists(fullPath)) continue;

                try
                {
                    var raw = File.ReadAllText(fullPath, Encoding.UTF8);
                    if (lesson.TranscriptKind == "synced")
                    {
                        foreach (var (startSec, text) in ExtractVttOrSrtCues(raw))
                        {
                            if (pattern.IsMatch(text))
                            {
                                results.Add(new TranscriptSearchHit(
                                    lesson.Id, lesson.Title, pl.Title, startSec, text, true));
                                if (results.Count >= maxResults) return results;
                            }
                        }
                    }
                    else
                    {
                        var cleaned = DeduplicateRollingPlainText(raw);
                        var sentences = SplitIntoSentences(cleaned);
                        foreach (var sentence in sentences)
                        {
                            if (pattern.IsMatch(sentence))
                            {
                                results.Add(new TranscriptSearchHit(
                                    lesson.Id, lesson.Title, pl.Title, 0, sentence, false));
                                if (results.Count >= maxResults) return results;
                            }
                        }
                    }
                }
                catch
                {
                    // skip unreadable file
                }
            }
        }

        return results;
    }

    public static string ReadAndNormalizeTranscript(string fullPath)
    {
        var ext = Path.GetExtension(fullPath).ToLowerInvariant();
        if (ext == ".pdf")
        {
            return ExtractTextFromPdf(fullPath);
        }
        var raw = File.ReadAllText(fullPath, Encoding.UTF8);
        if (ext is ".vtt" or ".srt")
        {
            return raw;
        }
        return DeduplicateRollingPlainText(raw);
    }

    private static string ExtractTextFromPdf(string pdfPath)
    {
        try
        {
            var sb = new StringBuilder();
            using var doc = PdfDocument.Open(pdfPath);
            foreach (var page in doc.GetPages())
            {
                var words = page.GetWords().Select(w => w.Text).Where(t => !string.IsNullOrWhiteSpace(t)).ToList();
                if (words.Count == 0) continue;
                var current = new List<string>();
                foreach (var w in words)
                {
                    current.Add(w);
                    bool endSent = w.EndsWith('.') || w.EndsWith('?') || w.EndsWith('!');
                    if ((endSent && current.Count >= 6) || current.Count >= 22)
                    {
                        sb.AppendLine(string.Join(" ", current));
                        current.Clear();
                    }
                }
                if (current.Count > 0) sb.AppendLine(string.Join(" ", current));
            }
            return sb.ToString().Trim();
        }
        catch
        {
            return string.Empty;
        }
    }

    /// <summary>
    /// Cleans YouTube auto-caption rolling .txt files where consecutive lines repeat overlapping phrases.
    /// </summary>
    public static string DeduplicateRollingPlainText(string raw)
    {
        var lines = raw.Replace("\r\n", "\n").Replace("\r", "\n")
            .Split('\n', StringSplitOptions.RemoveEmptyEntries)
            .Select(l => l.Trim())
            .Where(l => !string.IsNullOrWhiteSpace(l))
            .ToList();

        if (lines.Count == 0) return string.Empty;

        // Detect if file has heavy rolling overlap (like YouTube auto-captions)
        int overlapHits = 0;
        for (int i = 1; i < Math.Min(lines.Count, 30); i++)
        {
            if (lines[i].Equals(lines[i - 1], StringComparison.OrdinalIgnoreCase) ||
                lines[i].StartsWith(lines[i - 1], StringComparison.OrdinalIgnoreCase) ||
                lines[i - 1].EndsWith(lines[i], StringComparison.OrdinalIgnoreCase) ||
                FindWordOverlap(lines[i - 1], lines[i]) >= 2)
            {
                overlapHits++;
            }
        }

        if (overlapHits < 3)
        {
            return string.Join("\n", lines);
        }

        var mergedWords = new List<string>();
        foreach (var line in lines)
        {
            var words = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (words.Length == 0) continue;

            if (mergedWords.Count == 0)
            {
                mergedWords.AddRange(words);
                continue;
            }

            // Find longest suffix of mergedWords matching prefix of words (up to 16 words)
            int maxCheck = Math.Min(16, Math.Min(mergedWords.Count, words.Length));
            int overlap = 0;
            for (int k = maxCheck; k >= 1; k--)
            {
                bool match = true;
                for (int j = 0; j < k; j++)
                {
                    if (!string.Equals(mergedWords[mergedWords.Count - k + j], words[j], StringComparison.OrdinalIgnoreCase))
                    {
                        match = false;
                        break;
                    }
                }
                if (match)
                {
                    overlap = k;
                    break;
                }
            }

            for (int i = overlap; i < words.Length; i++)
            {
                mergedWords.Add(words[i]);
            }
        }

        var fullText = string.Join(" ", mergedWords);
        // Chunk into readable ~18-24 word lines so the transcript panel is easy to read & click
        var chunks = new List<string>();
        var allWords = fullText.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var current = new List<string>();
        foreach (var w in allWords)
        {
            current.Add(w);
            bool endsSentence = w.EndsWith('.') || w.EndsWith('?') || w.EndsWith('!');
            if ((endsSentence && current.Count >= 8) || current.Count >= 22)
            {
                chunks.Add(string.Join(" ", current));
                current.Clear();
            }
        }
        if (current.Count > 0)
        {
            chunks.Add(string.Join(" ", current));
        }

        return string.Join("\n", chunks);
    }

    private static int FindWordOverlap(string prev, string next)
    {
        var a = prev.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var b = next.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        int maxCheck = Math.Min(12, Math.Min(a.Length, b.Length));
        for (int k = maxCheck; k >= 1; k--)
        {
            bool ok = true;
            for (int j = 0; j < k; j++)
            {
                if (!string.Equals(a[a.Length - k + j], b[j], StringComparison.OrdinalIgnoreCase))
                {
                    ok = false;
                    break;
                }
            }
            if (ok) return k;
        }
        return 0;
    }

    private static List<string> SplitIntoSentences(string text)
    {
        return text.Split('\n', StringSplitOptions.RemoveEmptyEntries)
            .Select(s => s.Trim())
            .Where(s => s.Length > 2)
            .ToList();
    }

    private static IEnumerable<(double StartSeconds, string Text)> ExtractVttOrSrtCues(string raw)
    {
        var normalized = raw.Replace("\r\n", "\n").Replace("\r", "\n");
        var blocks = normalized.Split("\n\n", StringSplitOptions.RemoveEmptyEntries);
        var timeRx = TimeCueRegex();

        foreach (var block in blocks)
        {
            var lines = block.Split('\n').Select(l => l.Trim()).Where(l => l.Length > 0).ToArray();
            int timeIdx = Array.FindIndex(lines, l => timeRx.IsMatch(l));
            if (timeIdx < 0) continue;

            var m = timeRx.Match(lines[timeIdx]);
            double h = m.Groups[1].Success ? double.Parse(m.Groups[1].Value) : 0;
            double min = double.Parse(m.Groups[2].Value);
            double sec = double.Parse(m.Groups[3].Value);
            double ms = double.Parse(m.Groups[4].Value);
            double start = h * 3600 + min * 60 + sec + ms / 1000.0;

            var text = string.Join(" ", lines.Skip(timeIdx + 1));
            text = HtmlTagRegex().Replace(text, "").Trim();
            if (!string.IsNullOrWhiteSpace(text))
            {
                yield return (start, text);
            }
        }
    }

    private sealed class TranscriptIndex
    {
        public Dictionary<string, string> ByExactNormalizedKey { get; } = new(StringComparer.OrdinalIgnoreCase);
        public Dictionary<string, string> ByNumberAndTitleKey { get; } = new(StringComparer.OrdinalIgnoreCase);
        public Dictionary<string, string> ByTitleOnlyKey { get; } = new(StringComparer.OrdinalIgnoreCase);
    }

    private static TranscriptIndex BuildTranscriptIndex(string workspaceRoot)
    {
        var index = new TranscriptIndex();
        var candidateFiles = new List<(string FullPath, int Priority)>();

        // Priority 1: transcripts/ folder
        var transcriptsRoot = Path.Combine(workspaceRoot, "transcripts");
        if (Directory.Exists(transcriptsRoot))
        {
            foreach (var f in Directory.EnumerateFiles(transcriptsRoot, "*.*", SafeRecursiveOptions))
            {
                var ext = Path.GetExtension(f).ToLowerInvariant();
                if (!TranscriptExtensions.Contains(ext)) continue;
                int p = ext == ".vtt" ? 1 : ext == ".srt" ? 2 : 3;
                candidateFiles.Add((f, p));
            }
        }

        // Priority 2: any other non-ignored top-level folder that holds .vtt/.srt/.txt (e.g., Learning-English-A1)
        foreach (var topDir in Directory.EnumerateDirectories(workspaceRoot, "*", SafeTopOptions))
        {
            var name = Path.GetFileName(topDir);
            if (IgnoredDirNames.Contains(name)) continue;
            if (string.Equals(name, "transcripts", StringComparison.OrdinalIgnoreCase)) continue;

            foreach (var f in Directory.EnumerateFiles(topDir, "*.*", SafeRecursiveOptions))
            {
                var ext = Path.GetExtension(f).ToLowerInvariant();
                if (!TranscriptExtensions.Contains(ext)) continue;
                // Ignore aggregated "Complete_Transcript" files
                if (Path.GetFileNameWithoutExtension(f).Contains("Complete_Transcript", StringComparison.OrdinalIgnoreCase)) continue;
                int p = ext == ".vtt" ? 4 : ext == ".srt" ? 5 : 6;
                candidateFiles.Add((f, p));
            }
        }

        foreach (var (fullPath, _) in candidateFiles.OrderBy(c => c.Priority))
        {
            var rel = Path.GetRelativePath(workspaceRoot, fullPath).Replace('\\', '/');
            var baseName = Path.GetFileNameWithoutExtension(fullPath);

            var exactKey = NormalizeMatchKey(baseName);
            index.ByExactNormalizedKey.TryAdd(exactKey, rel);

            var (num, titleKey) = SplitNumberAndTitleKey(baseName);
            if (!string.IsNullOrEmpty(num) && !string.IsNullOrEmpty(titleKey))
            {
                index.ByNumberAndTitleKey.TryAdd($"{num}|{titleKey}", rel);
            }
            if (!string.IsNullOrEmpty(titleKey))
            {
                index.ByTitleOnlyKey.TryAdd(titleKey, rel);
            }
        }

        return index;
    }

    private static (string? RelPath, string Kind) ResolveTranscript(
        string workspaceRoot,
        string scanRoot,
        string mediaFullPath,
        string lessonId,
        string mediaBaseName,
        TranscriptIndex? index)
    {
        // 1. UserData/transcripts/<lessonId>.vtt (Whisper generated or user cached — highest priority!)
        var safeId = TranscriptGeneratorService.SanitizeFileId(lessonId);
        var userVtt = Path.Combine(workspaceRoot, "UserData", "transcripts", $"{safeId}.vtt");
        if (File.Exists(userVtt))
        {
            return ($"UserData/transcripts/{safeId}.vtt", "synced");
        }

        // 2. Mirrored course/section folder inside workspace transcripts/<Course>/<Section>/
        var mediaDir = Path.GetDirectoryName(mediaFullPath)!;
        if (string.Equals(workspaceRoot, scanRoot, StringComparison.OrdinalIgnoreCase))
        {
            var relMediaDir = Path.GetRelativePath(workspaceRoot, mediaDir).Replace('\\', '/');
            var strippedRelDir = relMediaDir;
            foreach (var prefix in new[] { "courses/", "videos/", "audio/", "podcasts/", "records/" })
            {
                if (strippedRelDir.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                {
                    strippedRelDir = strippedRelDir[prefix.Length..];
                    break;
                }
            }

            if (!string.IsNullOrWhiteSpace(strippedRelDir) && strippedRelDir != ".")
            {
                var mirroredTranscriptDir = Path.Combine(
                    workspaceRoot,
                    "transcripts",
                    strippedRelDir.Replace('/', Path.DirectorySeparatorChar));

                if (Directory.Exists(mirroredTranscriptDir))
                {
                    foreach (var ext in new[] { ".vtt", ".srt", ".txt", ".pdf" })
                    {
                        var mirroredExact = Path.Combine(mirroredTranscriptDir, mediaBaseName + ext);
                        if (File.Exists(mirroredExact))
                        {
                            var rel = Path.GetRelativePath(workspaceRoot, mirroredExact).Replace('\\', '/');
                            return (rel, ext is ".vtt" or ".srt" ? "synced" : "plain");
                        }
                    }

                    var mirroredDocs = Directory.EnumerateFiles(mirroredTranscriptDir, "*.*", SafeTopOptions)
                        .Where(f => TranscriptExtensions.Contains(Path.GetExtension(f)))
                        .ToList();
                    if (mirroredDocs.Count > 0)
                    {
                        var smartMirrored = FindSmartSiblingTranscript(mediaBaseName, mirroredDocs);
                        if (smartMirrored is not null)
                        {
                            var ext = Path.GetExtension(smartMirrored).ToLowerInvariant();
                            var rel = Path.GetRelativePath(workspaceRoot, smartMirrored).Replace('\\', '/');
                            return (rel, ext is ".vtt" or ".srt" ? "synced" : "plain");
                        }
                    }
                }
            }
        }

        // 3. Exact sibling .vtt / .srt / .txt / .pdf next to the media file
        foreach (var ext in new[] { ".vtt", ".srt", ".txt", ".pdf" })
        {
            var sibling = Path.Combine(mediaDir, mediaBaseName + ext);
            if (File.Exists(sibling))
            {
                var rel = Path.GetRelativePath(scanRoot, sibling).Replace('\\', '/');
                return (rel, ext is ".vtt" or ".srt" ? "synced" : "plain");
            }
        }

        // 4. Smart semantic sibling matching inside the same section folder
        //    Handles patterns like: 1_Intro_MAIN.mp3 <-> Intro Main Text.pdf,
        //    2_Intro_VOCAB.mp3 <-> Intro Vocab/Vocabulary Text.pdf,
        //    3_Intro_MINI_STORY.mp3 <-> Intro MS Text.pdf
        var siblingDocs = Directory.EnumerateFiles(mediaDir, "*.*", SafeTopOptions)
            .Where(f => TranscriptExtensions.Contains(Path.GetExtension(f)))
            .ToList();
        if (siblingDocs.Count > 0)
        {
            var smartMatch = FindSmartSiblingTranscript(mediaBaseName, siblingDocs);
            if (smartMatch is not null)
            {
                var ext = Path.GetExtension(smartMatch).ToLowerInvariant();
                var rel = Path.GetRelativePath(scanRoot, smartMatch).Replace('\\', '/');
                return (rel, ext is ".vtt" or ".srt" ? "synced" : "plain");
            }
        }

        if (index is null) return (null, "none");

        // 4. Global transcript index matching (handles 03 vs 003, _ vs ？, etc.)
        var exactKey = NormalizeMatchKey(mediaBaseName);
        if (index.ByExactNormalizedKey.TryGetValue(exactKey, out var relExact))
        {
            var ext = Path.GetExtension(relExact).ToLowerInvariant();
            return (relExact, ext is ".vtt" or ".srt" ? "synced" : "plain");
        }

        var (num, titleKey) = SplitNumberAndTitleKey(mediaBaseName);
        if (!string.IsNullOrEmpty(num) && !string.IsNullOrEmpty(titleKey) &&
            index.ByNumberAndTitleKey.TryGetValue($"{num}|{titleKey}", out var relNumTitle))
        {
            var ext = Path.GetExtension(relNumTitle).ToLowerInvariant();
            return (relNumTitle, ext is ".vtt" or ".srt" ? "synced" : "plain");
        }

        if (!string.IsNullOrEmpty(titleKey) && index.ByTitleOnlyKey.TryGetValue(titleKey, out var relTitle))
        {
            var ext = Path.GetExtension(relTitle).ToLowerInvariant();
            return (relTitle, ext is ".vtt" or ".srt" ? "synced" : "plain");
        }

        return (null, "none");
    }

    private static string? FindSmartSiblingTranscript(string mediaBaseName, List<string> siblingDocs)
    {
        var lower = mediaBaseName.ToLowerInvariant();

        // Detect role tag in media filename
        bool isMiniStory = lower.Contains("mini_story") || lower.Contains("ministory") || lower.Contains("mini story") || Regex.IsMatch(lower, @"\bms\b");
        bool isVocab = lower.Contains("vocab");
        bool isMain = lower.Contains("main") || (!isMiniStory && !isVocab && lower.StartsWith("1_"));

        foreach (var doc in siblingDocs)
        {
            var d = Path.GetFileNameWithoutExtension(doc).ToLowerInvariant();
            if (isMiniStory && (d.Contains("ms text") || d.Contains("mini story") || d.Contains("mini_story") || Regex.IsMatch(d, @"\bms\b")))
            {
                return doc;
            }
            if (isVocab && (d.Contains("vocab") || d.Contains("vocabulary")))
            {
                return doc;
            }
            if (isMain && d.Contains("main"))
            {
                return doc;
            }
        }

        // Fallback for numbered files like 2_Thought_Mastery.mp3 -> Vocab Text.pdf if 2_ has no "vocab" word in name
        if (lower.StartsWith("2_"))
        {
            var vocabDoc = siblingDocs.FirstOrDefault(f => Path.GetFileNameWithoutExtension(f).Contains("vocab", StringComparison.OrdinalIgnoreCase));
            if (vocabDoc is not null) return vocabDoc;
        }

        return null;
    }

    private static List<string> GetMediaInDir(string dir, SearchOption option)
    {
        var opts = option == SearchOption.AllDirectories ? SafeRecursiveOptions : SafeTopOptions;
        return Directory.EnumerateFiles(dir, "*.*", opts)
            .Where(IsMediaFile)
            .OrderBy(f => Path.GetFileName(f), NaturalStringComparer.Instance)
            .ToList();
    }

    private static string InferCollectionKind(string folderName, List<string> mediaFiles, string containerType)
    {
        if (containerType == "audio" || (mediaFiles.Count > 0 && mediaFiles.All(IsAudioFile)))
        {
            return "audio";
        }
        var lower = folderName.ToLowerInvariant();
        if (lower.Contains("free") || lower.Contains("standalone") || lower.Contains("general") || lower.Contains("random") || lower.Contains("misc"))
        {
            return "free";
        }
        return "course";
    }

    public static string ComputeLessonIdForRelativeMediaPath(string mediaRelativePath)
    {
        var norm = (mediaRelativePath ?? string.Empty).Replace('\\', '/').TrimStart('/');
        var lastSlash = norm.LastIndexOf('/');
        var relDir = lastSlash > 0 ? norm[..lastSlash] : string.Empty;
        var baseName = Path.GetFileNameWithoutExtension(norm);
        var slug = Slugify(relDir);
        return BuildStableLessonId(slug, baseName);
    }

    private static string BuildStableLessonId(string playlistSlug, string videoBaseName)
    {
        var input = $"{playlistSlug}::{videoBaseName.ToLowerInvariant()}";
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(input)))[..8].ToLowerInvariant();
        var (num, _) = SplitNumberAndTitleKey(videoBaseName);
        var shortPl = playlistSlug.Length > 14 ? playlistSlug[..14] : playlistSlug;
        return string.IsNullOrEmpty(num) ? $"{shortPl}_{hash}" : $"{shortPl}_{num}_{hash}";
    }

    private static string CleanPlaylistTitle(string folderName)
    {
        return folderName.Replace(" - Transcript", "", StringComparison.OrdinalIgnoreCase).Trim();
    }

    private static string CleanCourseTitle(string folderName)
    {
        var cleaned = CleanPlaylistTitle(folderName);
        var m = CefrLevelRegex().Match(cleaned);
        if (m.Success && cleaned.Length <= 12)
        {
            return $"Course {m.Groups[1].Value.ToUpperInvariant()}";
        }
        return cleaned;
    }

    private static string InferCourseTitle(string playlistTitle)
    {
        var m = CefrLevelRegex().Match(playlistTitle);
        if (m.Success)
        {
            return $"Course {m.Groups[1].Value.ToUpperInvariant()}";
        }
        return playlistTitle;
    }

    private static string CleanLessonTitle(string baseName)
    {
        // Keep leading number nicely formatted and clean trailing underscores used for '?'
        var cleaned = baseName.Trim();
        if (cleaned.EndsWith('_')) cleaned = cleaned.TrimEnd('_') + "?";
        return cleaned;
    }

    private static string Slugify(string raw)
    {
        var sb = new StringBuilder();
        foreach (var c in raw.ToLowerInvariant())
        {
            if (char.IsLetterOrDigit(c)) sb.Append(c);
            else if (sb.Length > 0 && sb[^1] != '_') sb.Append('_');
        }
        return sb.ToString().Trim('_');
    }

    private static string NormalizeMatchKey(string baseName)
    {
        var sb = new StringBuilder();
        foreach (var c in baseName.ToLowerInvariant())
        {
            if (char.IsLetterOrDigit(c)) sb.Append(c);
        }
        return sb.ToString();
    }

    private static (string Number, string TitleKey) SplitNumberAndTitleKey(string baseName)
    {
        var m = LeadingNumberRegex().Match(baseName.Trim());
        if (!m.Success)
        {
            return (string.Empty, NormalizeMatchKey(baseName));
        }
        var num = int.Parse(m.Groups[1].Value).ToString(); // strips leading zeros: "003" -> "3", "03" -> "3"
        var rest = m.Groups[2].Value;
        return (num, NormalizeMatchKey(rest));
    }

    [GeneratedRegex(@"^(\d+)\s*[-._)\s]+(.+)$")]
    private static partial Regex LeadingNumberRegex();

    [GeneratedRegex(@"(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})")]
    private static partial Regex TimeCueRegex();

    [GeneratedRegex(@"<[^>]+>")]
    private static partial Regex HtmlTagRegex();

    [GeneratedRegex(@"\b(A1|A2|B1|B2|C1|C2)\b", RegexOptions.IgnoreCase)]
    private static partial Regex CefrLevelRegex();
}

internal sealed class NaturalStringComparer : IComparer<string?>
{
    public static readonly NaturalStringComparer Instance = new();

    public int Compare(string? x, string? y)
    {
        if (ReferenceEquals(x, y)) return 0;
        if (x is null) return -1;
        if (y is null) return 1;

        int ix = 0, iy = 0;
        while (ix < x.Length && iy < y.Length)
        {
            if (char.IsDigit(x[ix]) && char.IsDigit(y[iy]))
            {
                int sx = ix, sy = iy;
                while (ix < x.Length && char.IsDigit(x[ix])) ix++;
                while (iy < y.Length && char.IsDigit(y[iy])) iy++;

                var nx = x[sx..ix].TrimStart('0');
                var ny = y[sy..iy].TrimStart('0');
                if (nx.Length != ny.Length) return nx.Length.CompareTo(ny.Length);
                int cmp = string.CompareOrdinal(nx, ny);
                if (cmp != 0) return cmp;
            }
            else
            {
                int cmp = char.ToLowerInvariant(x[ix]).CompareTo(char.ToLowerInvariant(y[iy]));
                if (cmp != 0) return cmp;
                ix++;
                iy++;
            }
        }
        return (x.Length - ix).CompareTo(y.Length - iy);
    }
}

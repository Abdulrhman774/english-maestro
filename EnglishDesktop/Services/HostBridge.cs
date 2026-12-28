using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace EnglishDesktop.Services;

[ClassInterface(ClassInterfaceType.AutoDual)]
[ComVisible(true)]
public sealed class HostBridge
{
    private readonly Window _owner;
    private readonly CoreWebView2 _coreWebView;
    private readonly string _settingsPath;
    private readonly TranscriptGeneratorService _transcriptGen = new();
    private readonly PlaylistScannerService _scanner = new();
    private readonly OfflineTtsService _tts = new();
    private readonly GeminiService _gemini = new();
    private readonly YouTubeDownloaderService _ytDownloader = new();
    private readonly LocalMediaServer _mediaServer = new();
    private readonly UserDataStorageService _userData;
    private string? _workspaceRoot;
    private CancellationTokenSource? _activeTranscriptCts;
    private CancellationTokenSource? _activeYoutubeCts;
    private CancellationTokenSource? _activeWhisperDownloadCts;

    private sealed class LinkedFolderEntry
    {
        public string Key { get; set; } = string.Empty;
        public string Path { get; set; } = string.Empty;
    }

    private sealed class DesktopSettings
    {
        public string? WorkspaceRootPath { get; set; }
        public List<LinkedFolderEntry> LinkedFolders { get; set; } = [];
    }

    public HostBridge(Window owner, CoreWebView2 coreWebView)
    {
        _owner = owner;
        _coreWebView = coreWebView;
        var appDataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "EnglishDesktop");
        Directory.CreateDirectory(appDataDir);
        _settingsPath = Path.Combine(appDataDir, "settings.json");

        var loadedSettings = LoadSettings();
        var detectedRoot = DetectPortableWorkspaceRoot();
        _workspaceRoot = detectedRoot ?? loadedSettings.WorkspaceRootPath;
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            // Fresh installation on a new PC: create a clean workspace in Documents\EnglishMaestro
            _workspaceRoot = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                "EnglishMaestro");
            Directory.CreateDirectory(Path.Combine(_workspaceRoot, "courses", "Singles", "General"));
            Directory.CreateDirectory(Path.Combine(_workspaceRoot, "transcripts", "Singles", "General"));
            loadedSettings.WorkspaceRootPath = _workspaceRoot;
            SaveSettings(loadedSettings);
        }
        else if (!string.IsNullOrWhiteSpace(detectedRoot) && string.IsNullOrWhiteSpace(loadedSettings.WorkspaceRootPath))
        {
            loadedSettings.WorkspaceRootPath = detectedRoot;
            SaveSettings(loadedSettings);
        }
        if (!string.IsNullOrWhiteSpace(_workspaceRoot) && Directory.Exists(_workspaceRoot))
        {
            _mediaServer.SetRootFolder(_workspaceRoot);
            _mediaServer.SetCourseRootFolder(_workspaceRoot);
        }
        _userData = new UserDataStorageService(_workspaceRoot);
    }

    public bool IsDesktop() => true;

    public string GetWorkspaceRoot() => _workspaceRoot ?? string.Empty;

    public string OpenWorkspaceFolder() =>
        string.IsNullOrWhiteSpace(_workspaceRoot) ? "No workspace folder." : OpenInApp(_workspaceRoot, "explorer");

    public string SwitchWorkspaceFolder()
    {
        string? selectedFolder = null;
        _owner.Dispatcher.Invoke(() =>
        {
            var dialog = new OpenFolderDialog
            {
                Title = "Select Library & Resources Folder (courses / transcripts / UserData)",
                Multiselect = false
            };
            if (dialog.ShowDialog(_owner) == true)
            {
                selectedFolder = dialog.FolderName;
            }
        });

        if (string.IsNullOrWhiteSpace(selectedFolder))
        {
            return JsonSerializer.Serialize(new { ok = false, cancelled = true, message = "" });
        }

        try
        {
            var targetFull = Path.GetFullPath(selectedFolder).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            Directory.CreateDirectory(Path.Combine(targetFull, "courses", "Singles", "General"));
            Directory.CreateDirectory(Path.Combine(targetFull, "transcripts", "Singles", "General"));
            Directory.CreateDirectory(Path.Combine(targetFull, "UserData"));

            ApplyWorkspaceRoot(targetFull);
            return JsonSerializer.Serialize(new { ok = true, cancelled = false, workspaceRoot = targetFull, message = $"Switched Library folder to {targetFull}" });
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { ok = false, cancelled = false, message = ex.Message });
        }
    }

    public string StartMoveWorkspaceFolder(bool deleteSourceAfterMove)
    {
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return "Current workspace folder not found.";
        }

        string? selectedFolder = null;
        _owner.Dispatcher.Invoke(() =>
        {
            var dialog = new OpenFolderDialog
            {
                Title = "Select Destination Folder / Drive to Move Your Library",
                Multiselect = false
            };
            if (dialog.ShowDialog(_owner) == true)
            {
                selectedFolder = dialog.FolderName;
            }
        });

        if (string.IsNullOrWhiteSpace(selectedFolder))
        {
            return "CANCELLED";
        }

        var oldRoot = Path.GetFullPath(_workspaceRoot).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        var newRoot = Path.GetFullPath(selectedFolder).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);

        if (string.Equals(oldRoot, newRoot, StringComparison.OrdinalIgnoreCase))
        {
            return "Destination folder is the same as the current Library folder.";
        }

        if (newRoot.StartsWith(oldRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
        {
            return "Destination folder cannot be inside the current Library folder.";
        }

        // Stop any active background tasks that may hold file handles
        try { _activeTranscriptCts?.Cancel(); } catch { }
        try { _activeYoutubeCts?.Cancel(); } catch { }

        _ = Task.Run(() =>
        {
            try
            {
                string[] foldersToMove = ["courses", "transcripts", "UserData"];
                var filePairs = new List<(string Src, string Dst, string DisplayName)>();

                foreach (var sub in foldersToMove)
                {
                    var srcDir = Path.Combine(oldRoot, sub);
                    if (!Directory.Exists(srcDir)) continue;
                    foreach (var file in Directory.EnumerateFiles(srcDir, "*.*", SearchOption.AllDirectories))
                    {
                        var rel = Path.GetRelativePath(oldRoot, file);
                        var dst = Path.Combine(newRoot, rel);
                        filePairs.Add((file, dst, Path.GetFileName(file)));
                    }
                }

                Directory.CreateDirectory(Path.Combine(newRoot, "courses", "Singles", "General"));
                Directory.CreateDirectory(Path.Combine(newRoot, "transcripts", "Singles", "General"));
                Directory.CreateDirectory(Path.Combine(newRoot, "UserData"));

                int total = filePairs.Count;
                int done = 0;

                foreach (var (src, dst, name) in filePairs)
                {
                    var dstDir = Path.GetDirectoryName(dst);
                    if (!string.IsNullOrEmpty(dstDir)) Directory.CreateDirectory(dstDir);

                    var srcLen = new FileInfo(src).Length;
                    if (!File.Exists(dst) || new FileInfo(dst).Length != srcLen)
                    {
                        File.Copy(src, dst, overwrite: true);
                    }

                    // Verify copied file size
                    if (!File.Exists(dst) || new FileInfo(dst).Length != srcLen)
                    {
                        throw new IOException($"Verification failed for copied file: {name}");
                    }

                    done++;
                    double pct = total > 0 ? Math.Round(done * 100.0 / total, 1) : 100;
                    PostMessage(new
                    {
                        type = "workspace_move_progress",
                        done,
                        total,
                        percent = pct,
                        currentFile = name
                    });
                }

                // Switch active workspace root to the new location first
                ApplyWorkspaceRoot(newRoot);

                bool deletedOld = false;
                if (deleteSourceAfterMove)
                {
                    foreach (var sub in foldersToMove)
                    {
                        var srcDir = Path.Combine(oldRoot, sub);
                        if (!Directory.Exists(srcDir)) continue;
                        try
                        {
                            Directory.Delete(srcDir, recursive: true);
                            deletedOld = true;
                        }
                        catch
                        {
                            // If any single file is locked by Explorer/antivirus, leave silently without failing move
                        }
                    }
                }

                PostMessage(new
                {
                    type = "workspace_move_done",
                    ok = true,
                    newRoot,
                    movedFiles = done,
                    deletedOld,
                    message = $"Library moved to {newRoot} ({done} files)."
                });
            }
            catch (Exception ex)
            {
                PostMessage(new
                {
                    type = "workspace_move_done",
                    ok = false,
                    newRoot = string.Empty,
                    movedFiles = 0,
                    deletedOld = false,
                    message = ex.Message
                });
            }
        });

        return "STARTED";
    }

    private void ApplyWorkspaceRoot(string newRoot)
    {
        _workspaceRoot = newRoot;
        _mediaServer.SetRootFolder(newRoot);
        _mediaServer.SetCourseRootFolder(newRoot);
        _userData.UpdateWorkspaceRoot(newRoot);

        var settings = LoadSettings();
        settings.WorkspaceRootPath = newRoot;
        SaveSettings(settings);
    }

    public string GetUserDataPath() => _userData.UserDataDir;

    public string OpenUserDataFolder() => OpenInApp(_userData.UserDataDir, "explorer");

    public string ReadUserData(string fileName) => _userData.ReadJsonFile(fileName);

    public bool WriteUserData(string fileName, string content) => _userData.WriteJsonFile(fileName, content);

    public string SaveResourceFile(string dataUrl, string fileName) => _userData.SaveResourceDataUrl(dataUrl, fileName);

    public bool DeleteResourceFile(string relativePath) => _userData.DeleteResourceFile(relativePath);

    public string SaveNoteImage(string dataUrl, string lectureId)
    {
        var relPath = _userData.SaveImageDataUrl(dataUrl, lectureId);
        if (string.IsNullOrEmpty(relPath)) return string.Empty;
        return $"{_mediaServer.CourseQueryUrl}{Uri.EscapeDataString(relPath)}";
    }

    internal void Shutdown()
    {
        try { _activeTranscriptCts?.Cancel(); } catch { }
        try { _activeYoutubeCts?.Cancel(); } catch { }
        try { _activeWhisperDownloadCts?.Cancel(); } catch { }
        try { _mediaServer.Dispose(); } catch { }
    }

    public string GetComponentsStatus()
    {
        return JsonSerializer.Serialize(new
        {
            whisperReady = _transcriptGen.IsModelReady(),
            whisperModelName = TranscriptGeneratorService.ModelFileName,
            agyInstalled = _gemini.IsAgyInstalled(),
            ytDlpReady = _ytDownloader.IsReady(),
            ffmpegReady = _ytDownloader.IsFfmpegReady(),
            ttsUsReady = _tts.IsReady("us"),
            ttsUkReady = _tts.IsReady("uk")
        });
    }

    public string StartCheckAgyStatus()
    {
        _ = Task.Run(async () =>
        {
            var (status, detail) = await _gemini.CheckAgyStatusAsync();
            PostMessage(new { type = "agy_status", status, detail });
        });
        return "STARTED";
    }

    public string StartInstallAgy()
    {
        _ = Task.Run(async () =>
        {
            var (ok, message) = await _gemini.InstallAgyAsync(line =>
            {
                PostMessage(new { type = "agy_install_progress", line });
            });
            var (status, detail) = ok ? await _gemini.CheckAgyStatusAsync() : ("not_installed", message);
            PostMessage(new { type = "agy_install_done", ok, message, status, detail });
        });
        return "STARTED";
    }

    public string LaunchAgyLogin()
    {
        var (ok, message) = _gemini.LaunchAgyLogin();
        return JsonSerializer.Serialize(new { ok, message });
    }

    public string StartDownloadWhisperModel()
    {
        if (_transcriptGen.IsModelReady())
        {
            PostMessage(new { type = "whisper_download_done", ok = true, message = "Whisper model is already ready!" });
            return "ALREADY_READY";
        }

        _activeWhisperDownloadCts?.Cancel();
        _activeWhisperDownloadCts = new CancellationTokenSource();
        var ct = _activeWhisperDownloadCts.Token;

        _ = Task.Run(async () =>
        {
            try
            {
                var (ok, message) = await _transcriptGen.DownloadModelAsync((pct, dlMb, totalMb, status) =>
                {
                    if (!ct.IsCancellationRequested)
                    {
                        PostMessage(new
                        {
                            type = "whisper_download_progress",
                            percent = pct,
                            downloadedMb = dlMb,
                            totalMb,
                            status
                        });
                    }
                }, ct);

                PostMessage(new { type = "whisper_download_done", ok, message });
            }
            catch (OperationCanceledException)
            {
                PostMessage(new { type = "whisper_download_done", ok = false, message = "Download paused — click Download again anytime to resume." });
            }
            catch (Exception ex)
            {
                PostMessage(new { type = "whisper_download_done", ok = false, message = ex.Message });
            }
        });

        return "STARTED";
    }

    public void CancelDownloadWhisperModel()
    {
        _activeWhisperDownloadCts?.Cancel();
    }

    public string GetLinkedFolders()
    {
        var settings = LoadSettings();
        var list = settings.LinkedFolders
            .Where(f => !string.IsNullOrWhiteSpace(f.Path) && Directory.Exists(f.Path))
            .Select(f => new
            {
                key = f.Key,
                name = Path.GetFileName(f.Path.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)),
                path = f.Path
            })
            .ToArray();
        return JsonSerializer.Serialize(list);
    }

    public string AddLinkedCourseFolder()
    {
        string? selectedFolder = null;
        _owner.Dispatcher.Invoke(() =>
        {
            var dialog = new OpenFolderDialog
            {
                Title = "Select a Course Folder to Import (Copies into Workspace)",
                Multiselect = false
            };
            if (dialog.ShowDialog(_owner) == true)
            {
                selectedFolder = dialog.FolderName;
            }
        });

        if (string.IsNullOrWhiteSpace(selectedFolder) || !Directory.Exists(selectedFolder))
        {
            return string.Empty;
        }

        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return string.Empty;
        }

        var sourceFull = Path.GetFullPath(selectedFolder).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        var folderName = Path.GetFileName(sourceFull);
        var invalidChars = Path.GetInvalidFileNameChars();
        var safeFolderName = new string(folderName.Select(c => invalidChars.Contains(c) ? '_' : c).ToArray()).Trim();
        if (string.IsNullOrWhiteSpace(safeFolderName)) safeFolderName = "Imported Course";

        var coursesDestRoot = Path.Combine(_workspaceRoot, "courses", safeFolderName);
        var transcriptsDestRoot = Path.Combine(_workspaceRoot, "transcripts", safeFolderName);

        var mediaExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".mp4", ".mkv", ".webm", ".mov", ".m4v", ".mp3", ".m4a", ".wav", ".ogg", ".flac"
        };
        var transcriptExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".vtt", ".srt", ".txt", ".pdf"
        };

        foreach (var file in Directory.EnumerateFiles(sourceFull, "*.*", SearchOption.AllDirectories))
        {
            var ext = Path.GetExtension(file);
            string? targetRoot = null;
            if (mediaExts.Contains(ext))
            {
                targetRoot = coursesDestRoot;
            }
            else if (transcriptExts.Contains(ext))
            {
                targetRoot = transcriptsDestRoot;
            }
            else
            {
                continue;
            }

            var rel = Path.GetRelativePath(sourceFull, file);
            var destPath = Path.Combine(targetRoot, rel);
            if (string.Equals(Path.GetFullPath(file), Path.GetFullPath(destPath), StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            var destDir = Path.GetDirectoryName(destPath);
            if (!string.IsNullOrEmpty(destDir))
            {
                Directory.CreateDirectory(destDir);
            }

            // Copy if missing or file size changed
            if (!File.Exists(destPath) || new FileInfo(destPath).Length != new FileInfo(file).Length)
            {
                File.Copy(file, destPath, overwrite: true);
            }
        }

        // Remove any legacy external pointer for this same folder so it doesn't appear twice
        var settings = LoadSettings();
        if (settings.LinkedFolders.RemoveAll(f => string.Equals(f.Path.TrimEnd('\\', '/'), sourceFull, StringComparison.OrdinalIgnoreCase)) > 0)
        {
            SaveSettings(settings);
        }

        return ScanWorkspace();
    }

    public string RemoveLinkedCourseFolder(string key)
    {
        var settings = LoadSettings();
        settings.LinkedFolders.RemoveAll(f => string.Equals(f.Key, key, StringComparison.OrdinalIgnoreCase));
        SaveSettings(settings);
        return ScanWorkspace();
    }

    /// <summary>
    /// Auto-discovers all playlists, videos, audio tracks, and matched transcripts inside the workspace root
    /// plus any zero-copy linked external course folders.
    /// </summary>
    public string ScanWorkspace()
    {
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return string.Empty;
        }

        _mediaServer.SetRootFolder(_workspaceRoot);
        _mediaServer.SetCourseRootFolder(_workspaceRoot);

        var settings = LoadSettings();
        var validExternals = settings.LinkedFolders
            .Where(f => !string.IsNullOrWhiteSpace(f.Key) && !string.IsNullOrWhiteSpace(f.Path) && Directory.Exists(f.Path))
            .Select(f => (f.Key, f.Path))
            .ToList();
        _mediaServer.SetExternalRoots(validExternals);

        var externalBaseUrls = validExternals.ToDictionary(
            e => e.Key,
            e => _mediaServer.ExternalQueryUrl(e.Key));

        var playlists = _scanner.ScanWorkspace(_workspaceRoot, validExternals);
        var payload = new
        {
            workspaceName = Path.GetFileName(_workspaceRoot.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)),
            workspaceRoot = _workspaceRoot,
            mediaBaseUrl = _mediaServer.BaseQueryUrl,
            courseBaseUrl = _mediaServer.CourseQueryUrl,
            externalBaseUrls,
            playlists = playlists.Select(p => new
            {
                id = p.Id,
                index = p.Index,
                title = p.Title,
                courseId = p.CourseId,
                courseTitle = p.CourseTitle,
                collectionKind = p.CollectionKind,
                folderRelativePath = p.FolderRelativePath,
                lessons = p.Lessons.Select(l => new
                {
                    id = l.Id,
                    globalIndex = l.GlobalIndex,
                    title = l.Title,
                    mediaKind = l.MediaKind,
                    expectedFilename = l.ExpectedFilename,
                    expectedRelativePath = l.ExpectedRelativePath,
                    externalRootKey = l.ExternalRootKey,
                    transcriptRelativePath = l.TranscriptRelativePath is not null && l.ExternalRootKey is not null && !l.TranscriptRelativePath.StartsWith("UserData/", StringComparison.OrdinalIgnoreCase)
                        ? $"{l.ExternalRootKey}::{l.TranscriptRelativePath}"
                        : l.TranscriptRelativePath,
                    transcriptKind = l.TranscriptKind,
                    playlistId = l.PlaylistId,
                    playlistTitle = l.PlaylistTitle
                })
            })
        };

        return JsonSerializer.Serialize(payload);
    }

    /// <summary>
    /// Reads and normalizes (.vtt / .srt / .txt / .pdf) a transcript file by relative path
    /// (supports both workspace-relative paths and external linked folders via "ext_xxxx::relPath").
    /// </summary>
    public string ReadTranscriptFile(string relativePath)
    {
        if (string.IsNullOrWhiteSpace(relativePath))
        {
            return string.Empty;
        }

        try
        {
            string? baseRoot = _workspaceRoot;
            string rel = relativePath;

            var sepIdx = relativePath.IndexOf("::", StringComparison.Ordinal);
            if (sepIdx > 0)
            {
                var key = relativePath[..sepIdx];
                rel = relativePath[(sepIdx + 2)..];
                var settings = LoadSettings();
                baseRoot = settings.LinkedFolders
                    .FirstOrDefault(f => string.Equals(f.Key, key, StringComparison.OrdinalIgnoreCase))?.Path;
            }

            if (string.IsNullOrWhiteSpace(baseRoot) || !Directory.Exists(baseRoot))
            {
                return string.Empty;
            }

            var rootFull = Path.GetFullPath(baseRoot);
            var safeRel = rel.Replace('/', Path.DirectorySeparatorChar).TrimStart(Path.DirectorySeparatorChar);
            var fullPath = Path.GetFullPath(Path.Combine(rootFull, safeRel));
            var rootWithSep = rootFull.EndsWith(Path.DirectorySeparatorChar) ? rootFull : rootFull + Path.DirectorySeparatorChar;
            if (!fullPath.StartsWith(rootWithSep, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
            {
                return string.Empty;
            }
            return PlaylistScannerService.ReadAndNormalizeTranscript(fullPath);
        }
        catch
        {
            return string.Empty;
        }
    }

    /// <summary>
    /// Searches a word or phrase across all transcripts in all playlists ("Appears in X Videos").
    /// </summary>
    public string SearchAcrossTranscripts(string query)
    {
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return "[]";
        }
        var hits = _scanner.SearchAcrossTranscripts(_workspaceRoot, query, 60);
        return JsonSerializer.Serialize(hits.Select(h => new
        {
            lectureId = h.LectureId,
            lectureTitle = h.LectureTitle,
            playlistTitle = h.PlaylistTitle,
            startSeconds = h.StartSeconds,
            sentence = h.Sentence,
            isSynced = h.IsSynced
        }));
    }

    public string PickVideosFolder()
    {
        string? selectedFolder = null;
        _owner.Dispatcher.Invoke(() =>
        {
            var dialog = new OpenFolderDialog
            {
                Title = "Select your English Studio Workspace Folder",
                Multiselect = false
            };
            if (dialog.ShowDialog(_owner) == true)
            {
                selectedFolder = dialog.FolderName;
            }
        });

        if (string.IsNullOrWhiteSpace(selectedFolder) || !Directory.Exists(selectedFolder))
        {
            return string.Empty;
        }

        _workspaceRoot = selectedFolder;
        _userData.UpdateWorkspaceRoot(_workspaceRoot);
        SaveSettings(new DesktopSettings { WorkspaceRootPath = selectedFolder });
        return ScanWorkspace();
    }

    public string GetSavedVideosFolder() => ScanWorkspace();

    public bool IsWhisperModelReady() => _transcriptGen.IsModelReady();

    public bool IsNeuralTtsReady() => _tts.IsAnyVoiceReady();

    // ==================== GEMINI AI BRIDGE ====================

    public string GetAiConfig()
    {
        var cfg = _gemini.LoadConfig();
        var agyInstalled = _gemini.IsAgyInstalled();
        return JsonSerializer.Serialize(new
        {
            provider = cfg.Provider,
            agyInstalled,
            hasKey = !string.IsNullOrWhiteSpace(cfg.ApiKey),
            isReady = cfg.Provider == "agy" ? agyInstalled : !string.IsNullOrWhiteSpace(cfg.ApiKey),
            maskedKey = MaskKey(cfg.ApiKey),
            model = cfg.Model,
            autoFillVocab = cfg.AutoFillVocab
        });
    }

    public bool SaveAiConfig(string provider, string apiKey, string model, bool autoFillVocab)
    {
        try
        {
            var existing = _gemini.LoadConfig();
            var finalKey = string.IsNullOrWhiteSpace(apiKey) ? existing.ApiKey : apiKey.Trim();
            _gemini.SaveConfig(provider, finalKey, model, autoFillVocab);
            return true;
        }
        catch
        {
            return false;
        }
    }

    public bool ClearAiKey()
    {
        try
        {
            var existing = _gemini.LoadConfig();
            _gemini.SaveConfig(existing.Provider, string.Empty, existing.Model, existing.AutoFillVocab);
            return true;
        }
        catch
        {
            return false;
        }
    }

    // ==================== YOUTUBE PLAYLIST DOWNLOADER ====================

    public bool IsYouTubeDownloaderReady() => _ytDownloader.IsReady();

    public string StartYouTubeDownload(string url, string playlistName)
    {
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return "Workspace folder not found.";
        }
        if (!_ytDownloader.IsReady())
        {
            return "yt-dlp.exe is not installed yet.";
        }

        _activeYoutubeCts?.Cancel();
        _activeYoutubeCts = new CancellationTokenSource();
        var ct = _activeYoutubeCts.Token;

        _ = Task.Run(async () =>
        {
            try
            {
                var (ok, folderRel, summary) = await _ytDownloader.DownloadPlaylistAsync(
                    url,
                    playlistName,
                    _workspaceRoot,
                    prog =>
                    {
                        if (!ct.IsCancellationRequested)
                        {
                            PostMessage(new
                            {
                                type = "youtube_progress",
                                playlistName = prog.PlaylistName,
                                videosDone = prog.VideosDone,
                                videosTotal = prog.VideosTotal,
                                transcriptsDone = prog.TranscriptsDone,
                                percent = prog.Percent,
                                sizeLabel = prog.SizeLabel,
                                speedLabel = prog.SpeedLabel,
                                etaLabel = prog.EtaLabel,
                                line = prog.Line
                            });
                        }
                    },
                    ct);

                PostMessage(new { type = "youtube_done", ok, folderRel, summary });
            }
            catch (OperationCanceledException)
            {
                PostMessage(new { type = "youtube_done", ok = false, folderRel = "", summary = "Download cancelled." });
            }
            catch (Exception ex)
            {
                PostMessage(new { type = "youtube_done", ok = false, folderRel = "", summary = ex.Message });
            }
        });

        return "STARTED";
    }

    public string StartYouTubeSingleDownload(string url, string categoryName)
    {
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return "Workspace folder not found.";
        }
        if (!_ytDownloader.IsReady())
        {
            return "yt-dlp.exe is not installed yet.";
        }

        _activeYoutubeCts?.Cancel();
        _activeYoutubeCts = new CancellationTokenSource();
        var ct = _activeYoutubeCts.Token;

        _ = Task.Run(async () =>
        {
            try
            {
                var (ok, folderRel, summary) = await _ytDownloader.DownloadPlaylistAsync(
                    url,
                    string.IsNullOrWhiteSpace(categoryName) ? "General" : categoryName.Trim(),
                    _workspaceRoot,
                    prog =>
                    {
                        if (!ct.IsCancellationRequested)
                        {
                            PostMessage(new
                            {
                                type = "youtube_progress",
                                playlistName = prog.PlaylistName,
                                videosDone = prog.VideosDone,
                                videosTotal = prog.VideosTotal,
                                transcriptsDone = prog.TranscriptsDone,
                                percent = prog.Percent,
                                sizeLabel = prog.SizeLabel,
                                speedLabel = prog.SpeedLabel,
                                etaLabel = prog.EtaLabel,
                                line = prog.Line
                            });
                        }
                    },
                    ct,
                    isSingleVideo: true);

                PostMessage(new { type = "youtube_done", ok, folderRel, summary, isSingle = true });
            }
            catch (OperationCanceledException)
            {
                PostMessage(new { type = "youtube_done", ok = false, folderRel = "", summary = "Download cancelled.", isSingle = true });
            }
            catch (Exception ex)
            {
                PostMessage(new { type = "youtube_done", ok = false, folderRel = "", summary = ex.Message, isSingle = true });
            }
        });

        return "STARTED";
    }

    public string GetSinglesCategories()
    {
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return "[]";
        }

        var singlesCoursesRoot = Path.Combine(_workspaceRoot, "courses", "Singles");
        var singlesTranscriptsRoot = Path.Combine(_workspaceRoot, "transcripts", "Singles");
        Directory.CreateDirectory(Path.Combine(singlesCoursesRoot, "General"));
        Directory.CreateDirectory(Path.Combine(singlesTranscriptsRoot, "General"));

        var names = Directory.EnumerateDirectories(singlesCoursesRoot)
            .Select(Path.GetFileName)
            .Where(n => !string.IsNullOrWhiteSpace(n))
            .OrderBy(n => n, StringComparer.OrdinalIgnoreCase)
            .ToArray();

        return JsonSerializer.Serialize(names);
    }

    public string CreateSinglesCategory(string categoryName)
    {
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return "[]";
        }

        var safe = SanitizeSingleSegment(categoryName);
        if (string.IsNullOrWhiteSpace(safe)) return GetSinglesCategories();

        Directory.CreateDirectory(Path.Combine(_workspaceRoot, "courses", "Singles", safe));
        Directory.CreateDirectory(Path.Combine(_workspaceRoot, "transcripts", "Singles", safe));
        return GetSinglesCategories();
    }

    public string RenameSinglesCategory(string oldName, string newName)
    {
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return string.Empty;
        }

        var safeOld = SanitizeSingleSegment(oldName);
        var safeNew = SanitizeSingleSegment(newName);
        if (string.IsNullOrWhiteSpace(safeOld) || string.IsNullOrWhiteSpace(safeNew) ||
            string.Equals(safeOld, safeNew, StringComparison.OrdinalIgnoreCase))
        {
            return string.Empty;
        }

        var oldMediaDir = Path.Combine(_workspaceRoot, "courses", "Singles", safeOld);
        var newMediaDir = Path.Combine(_workspaceRoot, "courses", "Singles", safeNew);
        if (Directory.Exists(oldMediaDir) && !Directory.Exists(newMediaDir))
        {
            Directory.Move(oldMediaDir, newMediaDir);
        }

        var oldTransDir = Path.Combine(_workspaceRoot, "transcripts", "Singles", safeOld);
        var newTransDir = Path.Combine(_workspaceRoot, "transcripts", "Singles", safeNew);
        if (Directory.Exists(oldTransDir) && !Directory.Exists(newTransDir))
        {
            Directory.Move(oldTransDir, newTransDir);
        }

        return ScanWorkspace();
    }

    public string ImportSingleFilesToCategory(string categoryName)
    {
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return string.Empty;
        }

        string[]? selectedFiles = null;
        _owner.Dispatcher.Invoke(() =>
        {
            var dialog = new OpenFileDialog
            {
                Title = "Select Video, Audio, or Transcript Files to Import into Singles",
                Multiselect = true,
                Filter = "Media & Transcripts|*.mp4;*.mkv;*.webm;*.mov;*.m4v;*.mp3;*.m4a;*.wav;*.ogg;*.flac;*.vtt;*.srt;*.txt;*.pdf|All Files|*.*"
            };
            if (dialog.ShowDialog(_owner) == true)
            {
                selectedFiles = dialog.FileNames;
            }
        });

        if (selectedFiles is null || selectedFiles.Length == 0)
        {
            return string.Empty;
        }

        var safeCat = SanitizeSingleSegment(string.IsNullOrWhiteSpace(categoryName) ? "General" : categoryName);
        var mediaDest = Path.Combine(_workspaceRoot, "courses", "Singles", safeCat);
        var transDest = Path.Combine(_workspaceRoot, "transcripts", "Singles", safeCat);
        Directory.CreateDirectory(mediaDest);
        Directory.CreateDirectory(transDest);

        var mediaExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".mp4", ".mkv", ".webm", ".mov", ".m4v", ".mp3", ".m4a", ".wav", ".ogg", ".flac"
        };
        var transExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".vtt", ".srt", ".txt", ".pdf"
        };

        foreach (var file in selectedFiles)
        {
            if (!File.Exists(file)) continue;
            var ext = Path.GetExtension(file);
            var name = Path.GetFileName(file);
            string? target = null;
            if (mediaExts.Contains(ext)) target = Path.Combine(mediaDest, name);
            else if (transExts.Contains(ext)) target = Path.Combine(transDest, name);
            if (target is null) continue;

            if (!string.Equals(Path.GetFullPath(file), Path.GetFullPath(target), StringComparison.OrdinalIgnoreCase))
            {
                File.Copy(file, target, overwrite: true);
            }
        }

        return ScanWorkspace();
    }

    public string MoveSingleVideoToCategory(string mediaRelativePath, string transcriptRelativePath, string targetCategoryName)
    {
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return string.Empty;
        }

        var safeCat = SanitizeSingleSegment(string.IsNullOrWhiteSpace(targetCategoryName) ? "General" : targetCategoryName);
        var mediaDestDir = Path.Combine(_workspaceRoot, "courses", "Singles", safeCat);
        var transDestDir = Path.Combine(_workspaceRoot, "transcripts", "Singles", safeCat);
        Directory.CreateDirectory(mediaDestDir);
        Directory.CreateDirectory(transDestDir);

        string? movedFileName = null;
        string? newRelMediaPath = null;

        if (!string.IsNullOrWhiteSpace(mediaRelativePath))
        {
            var srcMedia = Path.Combine(_workspaceRoot, mediaRelativePath.Replace('/', Path.DirectorySeparatorChar));
            if (File.Exists(srcMedia))
            {
                movedFileName = Path.GetFileName(srcMedia);
                var dstMedia = Path.Combine(mediaDestDir, movedFileName);
                newRelMediaPath = $"courses/Singles/{safeCat}/{movedFileName}";

                if (!string.Equals(Path.GetFullPath(srcMedia), Path.GetFullPath(dstMedia), StringComparison.OrdinalIgnoreCase))
                {
                    File.Move(srcMedia, dstMedia, overwrite: true);

                    // Migrate any Whisper-synced .vtt in UserData/transcripts/ so user doesn't lose sync!
                    try
                    {
                        var oldId = PlaylistScannerService.ComputeLessonIdForRelativeMediaPath(mediaRelativePath);
                        var newId = PlaylistScannerService.ComputeLessonIdForRelativeMediaPath(newRelMediaPath);
                        var oldSafe = TranscriptGeneratorService.SanitizeFileId(oldId);
                        var newSafe = TranscriptGeneratorService.SanitizeFileId(newId);
                        var oldWhisperVtt = Path.Combine(_userData.TranscriptsDir, $"{oldSafe}.vtt");
                        var newWhisperVtt = Path.Combine(_userData.TranscriptsDir, $"{newSafe}.vtt");
                        if (File.Exists(oldWhisperVtt) && !string.Equals(oldWhisperVtt, newWhisperVtt, StringComparison.OrdinalIgnoreCase))
                        {
                            File.Move(oldWhisperVtt, newWhisperVtt, overwrite: true);
                        }
                    }
                    catch { }
                }

                // Also move any matching transcript file sitting in the old transcripts/Singles/<oldCat>/ folder
                var oldBaseName = Path.GetFileNameWithoutExtension(movedFileName);
                var oldRelDir = Path.GetDirectoryName(mediaRelativePath.Replace('/', Path.DirectorySeparatorChar)) ?? string.Empty;
                var strippedOld = oldRelDir.Replace('\\', '/');
                if (strippedOld.StartsWith("courses/", StringComparison.OrdinalIgnoreCase))
                {
                    strippedOld = strippedOld["courses/".Length..];
                }
                var oldTransDir = Path.Combine(_workspaceRoot, "transcripts", strippedOld.Replace('/', Path.DirectorySeparatorChar));
                if (Directory.Exists(oldTransDir))
                {
                    foreach (var ext in new[] { ".vtt", ".srt", ".txt", ".pdf" })
                    {
                        var candidate = Path.Combine(oldTransDir, oldBaseName + ext);
                        if (File.Exists(candidate))
                        {
                            var dst = Path.Combine(transDestDir, Path.GetFileName(candidate));
                            if (!string.Equals(Path.GetFullPath(candidate), Path.GetFullPath(dst), StringComparison.OrdinalIgnoreCase))
                            {
                                File.Move(candidate, dst, overwrite: true);
                            }
                        }
                    }
                }
            }
        }

        if (!string.IsNullOrWhiteSpace(transcriptRelativePath) &&
            !transcriptRelativePath.StartsWith("UserData/", StringComparison.OrdinalIgnoreCase))
        {
            var srcTrans = Path.Combine(_workspaceRoot, transcriptRelativePath.Replace('/', Path.DirectorySeparatorChar));
            if (File.Exists(srcTrans))
            {
                var dstTrans = Path.Combine(transDestDir, Path.GetFileName(srcTrans));
                if (!string.Equals(Path.GetFullPath(srcTrans), Path.GetFullPath(dstTrans), StringComparison.OrdinalIgnoreCase))
                {
                    File.Move(srcTrans, dstTrans, overwrite: true);
                }
            }
        }

        return ScanWorkspace();
    }

    public string DeleteSingleVideo(string mediaRelativePath, string transcriptRelativePath)
    {
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return string.Empty;
        }

        if (!string.IsNullOrWhiteSpace(mediaRelativePath))
        {
            var srcMedia = Path.Combine(_workspaceRoot, mediaRelativePath.Replace('/', Path.DirectorySeparatorChar));
            if (File.Exists(srcMedia))
            {
                var fileName = Path.GetFileName(srcMedia);
                var baseName = Path.GetFileNameWithoutExtension(fileName);
                try { File.Delete(srcMedia); } catch { }

                // Delete Whisper-synced .vtt if present
                try
                {
                    var oldId = PlaylistScannerService.ComputeLessonIdForRelativeMediaPath(mediaRelativePath);
                    var safeId = TranscriptGeneratorService.SanitizeFileId(oldId);
                    var whisperVtt = Path.Combine(_userData.TranscriptsDir, $"{safeId}.vtt");
                    if (File.Exists(whisperVtt)) File.Delete(whisperVtt);
                }
                catch { }

                // Delete matching transcript in transcripts/Singles/<cat>/
                try
                {
                    var oldRelDir = Path.GetDirectoryName(mediaRelativePath.Replace('/', Path.DirectorySeparatorChar)) ?? string.Empty;
                    var stripped = oldRelDir.Replace('\\', '/');
                    if (stripped.StartsWith("courses/", StringComparison.OrdinalIgnoreCase))
                    {
                        stripped = stripped["courses/".Length..];
                    }
                    var oldTransDir = Path.Combine(_workspaceRoot, "transcripts", stripped.Replace('/', Path.DirectorySeparatorChar));
                    if (Directory.Exists(oldTransDir))
                    {
                        foreach (var ext in new[] { ".vtt", ".srt", ".txt", ".pdf" })
                        {
                            var cand = Path.Combine(oldTransDir, baseName + ext);
                            if (File.Exists(cand)) File.Delete(cand);
                        }
                    }
                }
                catch { }
            }
        }

        if (!string.IsNullOrWhiteSpace(transcriptRelativePath) &&
            !transcriptRelativePath.StartsWith("UserData/", StringComparison.OrdinalIgnoreCase))
        {
            try
            {
                var srcTrans = Path.Combine(_workspaceRoot, transcriptRelativePath.Replace('/', Path.DirectorySeparatorChar));
                if (File.Exists(srcTrans)) File.Delete(srcTrans);
            }
            catch { }
        }

        return ScanWorkspace();
    }

    private static string SanitizeSingleSegment(string raw)
    {
        var invalid = Path.GetInvalidFileNameChars();
        var clean = new string((raw ?? string.Empty).Trim().Select(c => invalid.Contains(c) ? '_' : c).ToArray());
        return clean.Trim('.', ' ');
    }

    public void CancelYouTubeDownload()
    {
        _activeYoutubeCts?.Cancel();
    }

    public string StartListGeminiModels(string requestId, string apiKeyOverride)
    {
        _ = Task.Run(async () =>
        {
            try
            {
                var (ok, models, error) = await _gemini.ListAvailableModelsAsync(apiKeyOverride);
                PostMessage(new
                {
                    type = "gemini_models_response",
                    requestId,
                    ok,
                    models,
                    error
                });
            }
            catch (Exception ex)
            {
                PostMessage(new
                {
                    type = "gemini_models_response",
                    requestId,
                    ok = false,
                    models = Array.Empty<string>(),
                    error = ex.Message
                });
            }
        });
        return "STARTED";
    }

    public string StartAskGemini(string requestId, string prompt, bool expectJson)
    {
        _ = Task.Run(async () =>
        {
            try
            {
                var (ok, text, error) = await _gemini.GenerateTextAsync(prompt, expectJson);
                PostMessage(new
                {
                    type = "gemini_response",
                    requestId,
                    ok,
                    text,
                    error
                });
            }
            catch (Exception ex)
            {
                PostMessage(new
                {
                    type = "gemini_response",
                    requestId,
                    ok = false,
                    text = string.Empty,
                    error = ex.Message
                });
            }
        });
        return "STARTED";
    }

    private static string MaskKey(string key)
    {
        if (string.IsNullOrWhiteSpace(key)) return string.Empty;
        if (key.Length <= 8) return "••••••••";
        return $"{key[..4]}••••••••{key[^4..]}";
    }

    /// <summary>
    /// Synthesizes English speech offline using Piper Neural TTS (US/UK) and returns a playable local HTTP URL.
    /// </summary>
    public string SpeakOffline(string text, string accent, bool slow)
    {
        try
        {
            // Run on thread-pool to avoid WPF SynchronizationContext deadlock!
            var rel = Task.Run(() => _tts.SynthesizeToRelativePathAsync(text, accent, slow, _userData.UserDataDir))
                .GetAwaiter()
                .GetResult();
            if (string.IsNullOrEmpty(rel)) return string.Empty;
            return $"{_mediaServer.CourseQueryUrl}{Uri.EscapeDataString(rel)}";
        }
        catch
        {
            return string.Empty;
        }
    }

    public string GetCachedTranscript(string lectureId)
    {
        return _transcriptGen.GetCachedVtt(lectureId, _workspaceRoot) ?? string.Empty;
    }

    public string StartGenerateTranscript(string lectureId, string expectedRelativePath)
    {
        if (string.IsNullOrWhiteSpace(_workspaceRoot) || !Directory.Exists(_workspaceRoot))
        {
            return "Workspace folder not found.";
        }

        var videoPath = ResolveVideoPath(_workspaceRoot, expectedRelativePath, LoadSettings().LinkedFolders);
        if (videoPath is null)
        {
            return $"Video file not found: {expectedRelativePath}";
        }

        _activeTranscriptCts?.Cancel();
        _activeTranscriptCts = new CancellationTokenSource();
        var ct = _activeTranscriptCts.Token;

        _ = Task.Run(async () =>
        {
            try
            {
                var vtt = await _transcriptGen.GenerateVttAsync(
                    lectureId,
                    videoPath,
                    (status, percent) =>
                    {
                        if (!ct.IsCancellationRequested)
                        {
                            PostMessage(new
                            {
                                type = "transcript_progress",
                                lectureId,
                                status,
                                percent
                            });
                        }
                    },
                    _workspaceRoot,
                    ct);

                if (!ct.IsCancellationRequested)
                {
                    // Also save a clean copy directly into transcripts/<Course>/<Section>/<VideoName>.vtt
                    // so moving or renaming categories ALWAYS keeps the synced .vtt attached!
                    try
                    {
                        var normRel = (expectedRelativePath ?? string.Empty).Replace('\\', '/').TrimStart('/');
                        if (normRel.StartsWith("courses/", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(vtt))
                        {
                            var stripped = normRel["courses/".Length..];
                            var relDir = Path.GetDirectoryName(stripped.Replace('/', Path.DirectorySeparatorChar)) ?? string.Empty;
                            var baseName = Path.GetFileNameWithoutExtension(stripped);
                            var targetDir = Path.Combine(_workspaceRoot, "transcripts", relDir);
                            Directory.CreateDirectory(targetDir);
                            File.WriteAllText(Path.Combine(targetDir, $"{baseName}.vtt"), vtt, System.Text.Encoding.UTF8);
                        }
                    }
                    catch { }

                    PostMessage(new
                    {
                        type = "transcript_done",
                        lectureId,
                        vtt
                    });
                }
            }
            catch (OperationCanceledException)
            {
                PostMessage(new { type = "transcript_error", lectureId, error = "Cancelled." });
            }
            catch (Exception ex)
            {
                PostMessage(new { type = "transcript_error", lectureId, error = ex.Message });
            }
        });

        return "STARTED";
    }

    public void CancelGenerateTranscript()
    {
        _activeTranscriptCts?.Cancel();
    }

    public string OpenRelativePath(string relativePath, string app)
    {
        if (string.IsNullOrWhiteSpace(relativePath)) return "Missing relative path";

        var normalizedRel = relativePath.Replace('/', Path.DirectorySeparatorChar).TrimStart(Path.DirectorySeparatorChar);
        string? root = normalizedRel.StartsWith("UserData" + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
            ? Path.GetDirectoryName(_userData.UserDataDir.TrimEnd(Path.DirectorySeparatorChar))
            : _workspaceRoot;

        if (string.IsNullOrWhiteSpace(root)) return "Workspace folder not found.";

        var rootFull = Path.GetFullPath(root);
        var fullPath = Path.GetFullPath(Path.Combine(rootFull, normalizedRel));
        var rootWithSep = rootFull.EndsWith(Path.DirectorySeparatorChar) ? rootFull : rootFull + Path.DirectorySeparatorChar;
        if (!fullPath.StartsWith(rootWithSep, StringComparison.OrdinalIgnoreCase)) return "Invalid path";
        if (!File.Exists(fullPath) && !Directory.Exists(fullPath)) return $"Path not found: {relativePath}";

        return OpenInApp(fullPath, app);
    }

    public string OpenInApp(string targetPath, string app)
    {
        if (string.IsNullOrWhiteSpace(targetPath)) return "Missing path";
        try
        {
            var normalizedApp = (app ?? "default").Trim().ToLowerInvariant();
            if (normalizedApp == "explorer")
            {
                Process.Start(new ProcessStartInfo("explorer.exe", $"\"{targetPath}\"") { UseShellExecute = true });
                return "Opened in Explorer";
            }
            Process.Start(new ProcessStartInfo(targetPath) { UseShellExecute = true });
            return "Opened";
        }
        catch (Exception ex)
        {
            return $"Failed to open: {ex.Message}";
        }
    }

    private void PostMessage(object payload)
    {
        var json = JsonSerializer.Serialize(payload);
        _owner.Dispatcher.BeginInvoke(() =>
        {
            try
            {
                _coreWebView.PostWebMessageAsJson(json);
            }
            catch
            {
                // ignore if window closing
            }
        });
    }

    private static string? ResolveVideoPath(string root, string expectedRelativePath, List<LinkedFolderEntry> linked)
    {
        if (string.IsNullOrWhiteSpace(expectedRelativePath)) return null;
        var norm = expectedRelativePath.Replace('/', Path.DirectorySeparatorChar);
        var direct = Path.Combine(root, norm);
        if (File.Exists(direct)) return direct;

        foreach (var f in linked)
        {
            if (string.IsNullOrWhiteSpace(f.Path) || !Directory.Exists(f.Path)) continue;
            var extDirect = Path.Combine(f.Path, norm);
            if (File.Exists(extDirect)) return extDirect;
        }

        var justName = Path.GetFileName(expectedRelativePath);
        var found = Directory.EnumerateFiles(root, justName, SearchOption.AllDirectories).FirstOrDefault();
        if (found is not null) return found;

        foreach (var f in linked)
        {
            if (string.IsNullOrWhiteSpace(f.Path) || !Directory.Exists(f.Path)) continue;
            var extFound = Directory.EnumerateFiles(f.Path, justName, SearchOption.AllDirectories).FirstOrDefault();
            if (extFound is not null) return extFound;
        }
        return null;
    }

    private static string? DetectPortableWorkspaceRoot()
    {
        // Only treat a parent folder as a portable workspace if it explicitly belongs to English Maestro
        // (NEVER match on generic Windows folders like C:\Users\<User>\Videos!).
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        for (var i = 0; i < 6 && dir is not null; i++, dir = dir.Parent)
        {
            bool isDevWorkspace = Directory.Exists(Path.Combine(dir.FullName, "EnglishDesktop")) &&
                                  Directory.Exists(Path.Combine(dir.FullName, "english-player"));
            bool isPortableWorkspace = Directory.Exists(Path.Combine(dir.FullName, "courses")) &&
                                       Directory.Exists(Path.Combine(dir.FullName, "UserData"));
            if (isDevWorkspace || isPortableWorkspace)
            {
                return dir.FullName;
            }
        }
        return null;
    }

    private DesktopSettings LoadSettings()
    {
        try
        {
            if (File.Exists(_settingsPath))
            {
                var json = File.ReadAllText(_settingsPath);
                return JsonSerializer.Deserialize<DesktopSettings>(json) ?? new DesktopSettings();
            }
        }
        catch
        {
            // ignore corrupted settings
        }
        return new DesktopSettings();
    }

    private void SaveSettings(DesktopSettings settings)
    {
        try
        {
            File.WriteAllText(_settingsPath, JsonSerializer.Serialize(settings, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch
        {
            // ignore
        }
    }
}

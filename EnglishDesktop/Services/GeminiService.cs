using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Text.Json;

namespace EnglishDesktop.Services;

public sealed class GeminiConfig
{
    /// <summary>"agy" (Antigravity CLI with Google AI Pro — default, zero API key) or "api" (REST API Key).</summary>
    public string Provider { get; set; } = "agy";
    public string ApiKey { get; set; } = string.Empty;
    public string Model { get; set; } = "auto";
    public bool AutoFillVocab { get; set; } = true;
}

/// <summary>
/// AI Coach backend supporting:
/// 1) Local Antigravity CLI (`agy -p ...`) authenticated via Google AI Pro account (Primary — zero API key, no 20 req/day limit)
/// 2) Optional Gemini REST API Key fallback
/// </summary>
public sealed class GeminiService
{
    private static readonly HttpClient Http = new()
    {
        Timeout = TimeSpan.FromSeconds(120)
    };

    private readonly string _configPath;

    public GeminiService()
    {
        var dir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "EnglishDesktop");
        Directory.CreateDirectory(dir);
        _configPath = Path.Combine(dir, "ai-settings.json");
    }

    public GeminiConfig LoadConfig()
    {
        try
        {
            if (File.Exists(_configPath))
            {
                var json = File.ReadAllText(_configPath, Encoding.UTF8);
                var cfg = JsonSerializer.Deserialize<GeminiConfig>(json);
                if (cfg is not null)
                {
                    if (string.IsNullOrWhiteSpace(cfg.Provider) || cfg.Provider == "cli")
                    {
                        cfg.Provider = "agy";
                    }
                    if (string.IsNullOrWhiteSpace(cfg.Model)) cfg.Model = "auto";
                    return cfg;
                }
            }
        }
        catch
        {
            // ignore corrupted file
        }
        return new GeminiConfig();
    }

    public void SaveConfig(string provider, string apiKey, string model, bool autoFillVocab)
    {
        var normProvider = string.Equals(provider, "api", StringComparison.OrdinalIgnoreCase) ? "api" : "agy";
        var cfg = new GeminiConfig
        {
            Provider = normProvider,
            ApiKey = (apiKey ?? string.Empty).Trim(),
            Model = string.IsNullOrWhiteSpace(model) ? "auto" : model.Trim(),
            AutoFillVocab = autoFillVocab
        };
        File.WriteAllText(
            _configPath,
            JsonSerializer.Serialize(cfg, new JsonSerializerOptions { WriteIndented = true }),
            Encoding.UTF8);
    }

    public bool IsAgyInstalled() => ResolveAgyPath() is not null;

    /// <summary>
    /// Checks 3-state Antigravity CLI status: "not_installed" | "not_logged_in" | "ready".
    /// Uses `agy models` (fast, zero-quota-cost) to verify active Google sign-in.
    /// </summary>
    public async Task<(string Status, string Detail)> CheckAgyStatusAsync(CancellationToken ct = default)
    {
        var agyExe = ResolveAgyPath();
        if (agyExe is null)
        {
            return ("not_installed", "Antigravity CLI (agy) is not installed yet.");
        }

        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = agyExe,
                WorkingDirectory = Path.GetTempPath(),
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };
            psi.ArgumentList.Add("models");

            using var proc = Process.Start(psi);
            if (proc is null) return ("not_logged_in", "Could not start agy.");

            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(TimeSpan.FromSeconds(12));

            var outTask = proc.StandardOutput.ReadToEndAsync(timeoutCts.Token);
            var errTask = proc.StandardError.ReadToEndAsync(timeoutCts.Token);
            await proc.WaitForExitAsync(timeoutCts.Token).ConfigureAwait(false);

            var stdout = await outTask.ConfigureAwait(false);
            var stderr = await errTask.ConfigureAwait(false);

            if (stdout.Contains("gemini-", StringComparison.OrdinalIgnoreCase))
            {
                return ("ready", "Antigravity CLI is installed and signed in.");
            }

            var errMsg = string.IsNullOrWhiteSpace(stderr) ? "Sign in required — run 'agy login'." : stderr.Trim();
            return ("not_logged_in", errMsg);
        }
        catch
        {
            return ("not_logged_in", "Sign in required — click Sign In with Google.");
        }
    }

    public async Task<(bool Ok, string Message)> InstallAgyAsync(Action<string> onProgress, CancellationToken ct = default)
    {
        try
        {
            onProgress("Downloading & installing Antigravity CLI (agy)...");
            var psi = new ProcessStartInfo
            {
                FileName = "powershell.exe",
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };
            psi.ArgumentList.Add("-NoProfile");
            psi.ArgumentList.Add("-ExecutionPolicy");
            psi.ArgumentList.Add("Bypass");
            psi.ArgumentList.Add("-Command");
            psi.ArgumentList.Add("irm https://antigravity.google/cli/install.ps1 | iex");

            using var proc = Process.Start(psi);
            if (proc is null) return (false, "Could not start PowerShell installer.");

            using var reg = ct.Register(() => { try { if (!proc.HasExited) proc.Kill(true); } catch { } });
            var outTask = proc.StandardOutput.ReadToEndAsync(ct);
            var errTask = proc.StandardError.ReadToEndAsync(ct);
            await proc.WaitForExitAsync(ct).ConfigureAwait(false);
            var stdout = await outTask.ConfigureAwait(false);
            var stderr = await errTask.ConfigureAwait(false);

            if (ResolveAgyPath() is not null)
            {
                return (true, "Antigravity CLI installed! Now click 'Sign In with Google'.");
            }
            var detail = !string.IsNullOrWhiteSpace(stderr) ? stderr.Trim() : stdout.Trim();
            return (false, string.IsNullOrWhiteSpace(detail) ? "Installation failed." : detail);
        }
        catch (Exception ex)
        {
            return (false, ex.Message);
        }
    }

    public (bool Ok, string Message) LaunchAgyLogin()
    {
        var agyExe = ResolveAgyPath();
        if (agyExe is null)
        {
            return (false, "Antigravity CLI is not installed yet.");
        }

        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = "powershell.exe",
                Arguments = $"-NoProfile -NoExit -Command \"Write-Host 'Sign in to Google in the browser window that opens...' -ForegroundColor Cyan; & '{agyExe}' login; Write-Host ''; Write-Host 'Done! You can close this window and return to English Maestro.' -ForegroundColor Green\"",
                UseShellExecute = true,
                CreateNoWindow = false
            };
            Process.Start(psi);
            return (true, "Opened Google sign-in terminal.");
        }
        catch (Exception ex)
        {
            return (false, ex.Message);
        }
    }

    public bool IsConfigured()
    {
        var cfg = LoadConfig();
        if (cfg.Provider == "agy") return IsAgyInstalled();
        return !string.IsNullOrWhiteSpace(cfg.ApiKey);
    }

    public async Task<(bool Ok, string Text, string Error)> GenerateTextAsync(
        string prompt,
        bool expectJson = false,
        CancellationToken ct = default)
    {
        var cfg = LoadConfig();
        if (string.Equals(cfg.Provider, "agy", StringComparison.OrdinalIgnoreCase))
        {
            return await GenerateWithAgyAsync(prompt, cfg.Model, expectJson, ct).ConfigureAwait(false);
        }
        return await GenerateWithRestApiAsync(prompt, cfg, expectJson, ct).ConfigureAwait(false);
    }

    private async Task<(bool Ok, string Text, string Error)> GenerateWithAgyAsync(
        string prompt,
        string model,
        bool expectJson,
        CancellationToken ct)
    {
        var agyExe = ResolveAgyPath();
        if (agyExe is null)
        {
            return (false, string.Empty,
                "Antigravity CLI ('agy') is not installed. Run 'irm https://antigravity.google/cli/install.ps1 | iex' in PowerShell, then run 'agy' once to sign in with your Google AI Pro account.");
        }

        var finalPrompt = expectJson
            ? $"{prompt}\n\nIMPORTANT: Return ONLY raw valid JSON with no extra text or markdown commentary."
            : prompt;

        var psi = new ProcessStartInfo
        {
            FileName = agyExe,
            WorkingDirectory = Path.GetTempPath(),
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardInputEncoding = new UTF8Encoding(false),
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };

        // Always pipe prompt via UTF-8 stdin (no -p flag!) — verified with agy 1.6.4:
        // supports arbitrarily long prompts (15k+ chars) with zero Windows shell quoting or argv-length issues.
        psi.ArgumentList.Add("--disable-slash-commands");
        psi.ArgumentList.Add("--print-timeout");
        psi.ArgumentList.Add("115s");

        if (!string.IsNullOrWhiteSpace(model) &&
            !string.Equals(model, "auto", StringComparison.OrdinalIgnoreCase) &&
            !string.Equals(model, "default", StringComparison.OrdinalIgnoreCase))
        {
            psi.ArgumentList.Add("--model");
            psi.ArgumentList.Add(model.Trim());
        }

        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeoutCts.CancelAfter(TimeSpan.FromSeconds(120));

        try
        {
            using var proc = Process.Start(psi);
            if (proc is null)
            {
                return (false, string.Empty, "Failed to launch local Antigravity CLI ('agy').");
            }

            using var killReg = timeoutCts.Token.Register(() =>
            {
                try { if (!proc.HasExited) proc.Kill(entireProcessTree: true); } catch { }
            });

            await proc.StandardInput.WriteAsync(finalPrompt).ConfigureAwait(false);
            proc.StandardInput.Close();

            var stdoutTask = proc.StandardOutput.ReadToEndAsync(timeoutCts.Token);
            var stderrTask = proc.StandardError.ReadToEndAsync(timeoutCts.Token);

            await proc.WaitForExitAsync(timeoutCts.Token).ConfigureAwait(false);
            var stdout = (await stdoutTask.ConfigureAwait(false)).Trim();
            var stderr = (await stderrTask.ConfigureAwait(false)).Trim();

            if (proc.ExitCode != 0)
            {
                var combined = string.IsNullOrWhiteSpace(stderr) ? stdout : stderr;
                if (combined.Contains("login", StringComparison.OrdinalIgnoreCase) ||
                    combined.Contains("auth", StringComparison.OrdinalIgnoreCase) ||
                    combined.Contains("sign in", StringComparison.OrdinalIgnoreCase) ||
                    combined.Contains("unauthenticated", StringComparison.OrdinalIgnoreCase))
                {
                    return (false, string.Empty,
                        "Antigravity CLI ('agy') is not signed in yet. Open PowerShell, run 'agy', and sign in with your Google AI Pro account.");
                }
                return (false, string.Empty, $"agy CLI error: {TruncateError(combined)}");
            }

            if (string.IsNullOrWhiteSpace(stdout))
            {
                return (false, string.Empty, string.IsNullOrWhiteSpace(stderr)
                    ? "Antigravity CLI returned an empty response."
                    : $"agy CLI stderr: {TruncateError(stderr)}");
            }

            return (true, stdout, string.Empty);
        }
        catch (OperationCanceledException)
        {
            return (false, string.Empty, "Antigravity CLI ('agy') timed out after 120s. Please try again.");
        }
        catch (Exception ex)
        {
            return (false, string.Empty, $"Antigravity CLI failed: {ex.Message}");
        }
    }

    private static string? ResolveAgyPath()
    {
        var onPath = FindOnPath("agy.exe", "agy.cmd", "agy.bat");
        if (onPath is not null) return onPath;

        var userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string[] candidates =
        [
            Path.Combine(localAppData, "agy", "bin", "agy.exe"),
            Path.Combine(userProfile, ".antigravity", "bin", "agy.exe"),
            Path.Combine(userProfile, ".local", "bin", "agy.exe"),
            Path.Combine(localAppData, "Programs", "Antigravity", "agy.exe"),
            Path.Combine(localAppData, "Antigravity", "bin", "agy.exe"),
            Path.Combine(localAppData, "Antigravity", "agy.exe"),
            Path.Combine(localAppData, "Google", "Antigravity", "agy.exe"),
            Path.Combine(userProfile, ".gemini", "antigravity", "bin", "agy.exe")
        ];
        return candidates.FirstOrDefault(File.Exists);
    }

    private static string? FindOnPath(params string[] names)
    {
        var paths = (Environment.GetEnvironmentVariable("PATH") ?? string.Empty)
            .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries);
        foreach (var dir in paths)
        {
            foreach (var name in names)
            {
                try
                {
                    var p = Path.Combine(dir.Trim().Trim('"'), name);
                    if (File.Exists(p)) return p;
                }
                catch { }
            }
        }
        return null;
    }

    private static string TruncateError(string raw)
    {
        var clean = raw.Replace("\r", " ").Replace("\n", " ").Trim();
        return clean.Length > 260 ? clean[..260] + "..." : clean;
    }

    private async Task<(bool Ok, string Text, string Error)> GenerateWithRestApiAsync(
        string prompt,
        GeminiConfig cfg,
        bool expectJson,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(cfg.ApiKey))
        {
            return (false, string.Empty, "Gemini API key is not configured. Switch to Antigravity CLI (agy) or add your API Key in Dashboard.");
        }

        var modelName = string.IsNullOrWhiteSpace(cfg.Model) || cfg.Model == "auto"
            ? "gemini-3.5-flash-lite"
            : cfg.Model;
        var url = $"https://generativelanguage.googleapis.com/v1beta/models/{Uri.EscapeDataString(modelName)}:generateContent?key={Uri.EscapeDataString(cfg.ApiKey)}";

        object payload = expectJson
            ? new
            {
                contents = new[] { new { role = "user", parts = new[] { new { text = prompt } } } },
                generationConfig = new { temperature = 0.25, responseMimeType = "application/json" }
            }
            : new
            {
                contents = new[] { new { role = "user", parts = new[] { new { text = prompt } } } },
                generationConfig = new { temperature = 0.4 }
            };

        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json")
            };
            using var res = await Http.SendAsync(req, ct).ConfigureAwait(false);
            var body = await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false);

            if (!res.IsSuccessStatusCode)
            {
                var errMsg = ExtractApiError(body) ?? $"HTTP {(int)res.StatusCode}";
                return (false, string.Empty, errMsg);
            }

            using var doc = JsonDocument.Parse(body);
            if (doc.RootElement.TryGetProperty("candidates", out var candidates) &&
                candidates.GetArrayLength() > 0)
            {
                var first = candidates[0];
                if (first.TryGetProperty("content", out var content) &&
                    content.TryGetProperty("parts", out var parts) &&
                    parts.GetArrayLength() > 0)
                {
                    var sb = new StringBuilder();
                    foreach (var p in parts.EnumerateArray())
                    {
                        if (p.TryGetProperty("text", out var t)) sb.Append(t.GetString());
                    }
                    return (true, sb.ToString().Trim(), string.Empty);
                }
            }

            return (false, string.Empty, "Gemini returned an empty response.");
        }
        catch (TaskCanceledException)
        {
            return (false, string.Empty, "Request timed out. Please try again.");
        }
        catch (Exception ex)
        {
            return (false, string.Empty, ex.Message);
        }
    }

    public async Task<(bool Ok, List<string> Models, string Error)> ListAvailableModelsAsync(
        string? apiKeyOverride = null,
        CancellationToken ct = default)
    {
        var key = !string.IsNullOrWhiteSpace(apiKeyOverride) ? apiKeyOverride.Trim() : LoadConfig().ApiKey;
        if (string.IsNullOrWhiteSpace(key))
        {
            return (false, [], "Please enter your Gemini API Key first.");
        }

        var url = $"https://generativelanguage.googleapis.com/v1beta/models?key={Uri.EscapeDataString(key)}&pageSize=100";
        try
        {
            using var res = await Http.GetAsync(url, ct).ConfigureAwait(false);
            var body = await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
            if (!res.IsSuccessStatusCode)
            {
                return (false, [], ExtractApiError(body) ?? $"HTTP {(int)res.StatusCode}");
            }

            var models = new List<string>();
            using var doc = JsonDocument.Parse(body);
            if (doc.RootElement.TryGetProperty("models", out var arr))
            {
                foreach (var m in arr.EnumerateArray())
                {
                    var name = m.TryGetProperty("name", out var n) ? n.GetString() ?? "" : "";
                    if (!name.StartsWith("models/gemini", StringComparison.OrdinalIgnoreCase)) continue;
                    bool supportsGen = false;
                    if (m.TryGetProperty("supportedGenerationMethods", out var methods))
                    {
                        foreach (var meth in methods.EnumerateArray())
                        {
                            if (string.Equals(meth.GetString(), "generateContent", StringComparison.OrdinalIgnoreCase))
                            {
                                supportsGen = true;
                                break;
                            }
                        }
                    }
                    if (supportsGen) models.Add(name["models/".Length..]);
                }
            }
            return (true, models, string.Empty);
        }
        catch (Exception ex)
        {
            return (false, [], ex.Message);
        }
    }

    private static string? ExtractApiError(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.TryGetProperty("error", out var err) &&
                err.TryGetProperty("message", out var msg))
            {
                return msg.GetString();
            }
        }
        catch { }
        return null;
    }
}

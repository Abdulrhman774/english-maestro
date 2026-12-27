<div align="center">

<img src="docs/logo.png" alt="English Maestro Logo" width="110" />

# English Maestro

**Offline-First Windows Desktop Studio for Mastering English Listening, Shadowing, Vocabulary & AI Coaching**

<a href="https://github.com/Abdulrhman774/english-maestro/releases/latest"><img src="docs/badges/release.svg" alt="Release v1.0.0" /></a>
<a href="https://github.com/Abdulrhman774/english-maestro/releases/latest"><img src="docs/badges/windows.svg" alt="Windows x64" /></a>
<a href="#-architecture"><img src="docs/badges/dotnet.svg" alt=".NET 9 WPF + WebView2" /></a>
<a href="#-architecture"><img src="docs/badges/angular.svg" alt="Angular 22 Standalone UI" /></a>
<a href="#3-offline-whisper-transcription-gpu--cpu-sync"><img src="docs/badges/whisper.svg" alt="Whisper GPU / CPU Offline" /></a>
<a href="#4-offline-neural-us--uk-pronunciation-piper-tts"><img src="docs/badges/piper.svg" alt="Piper TTS US / UK Neural" /></a>

<br />

**[⬇️ Download EnglishMaestro-Setup-1.0.0.exe](https://github.com/Abdulrhman774/english-maestro/releases/latest)** · **[⚠️ Required Packages (Read First)](#-prerequisites--required-packages-install-these-first)** · **[📸 Screenshots](#-visual-tour)** · **[⌨️ Shortcuts](#-keyboard-shortcuts)**

<br />

<img src="docs/screenshots/02-player-transcript.jpg" alt="English Maestro Player & Live Transcript" width="100%" />

</div>

---

## ⚠️ Prerequisites & Required Packages (Install These FIRST!)

> **Important for Fresh Windows PCs:** Install the packages below **before** launching English Maestro so every feature (playback, YouTube downloads, offline Whisper transcription, offline US/UK neural voices, and AI Coach) works seamlessly out of the box.

### 1. Core Windows Runtime *(Mandatory to launch the app)*
```powershell
# .NET 9 Desktop Runtime (Windows x64)
winget install Microsoft.DotNet.DesktopRuntime.9

# Microsoft Edge WebView2 Runtime (already pre-installed on Windows 11; required on Windows 10)
winget install Microsoft.EdgeWebView2Runtime
```
> Manual downloads: [.NET 9 Desktop Runtime (x64)](https://dotnet.microsoft.com/en-us/download/dotnet/9.0) · [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)

---

### 2. YouTube Downloader (`FFmpeg` + `yt-dlp`)
Required to download YouTube playlists & single videos (`720p MP4` + synced English `.vtt` subtitles) and to decode audio for Whisper:
```powershell
# 1. Install FFmpeg
winget install Gyan.FFmpeg

# 2. Download yt-dlp.exe into ~/.cache/yt-dlp/yt-dlp.exe
New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.cache\yt-dlp" | Out-Null
Invoke-WebRequest -Uri "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe" -OutFile "$env:USERPROFILE\.cache\yt-dlp\yt-dlp.exe"
```

---

### 3. Offline Whisper Transcription (GPU / CPU Sync)
Required to generate word-accurate `.vtt` timestamps locally for any video or MP3 that lacks synced subtitles (~574 MB; automatically uses Vulkan GPU acceleration with CPU fallback):
```powershell
New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.cache\whisper-models" | Out-Null
Invoke-WebRequest -Uri "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin" -OutFile "$env:USERPROFILE\.cache\whisper-models\ggml-large-v3-turbo-q5_0.bin"
```

---

### 4. Offline Neural US & UK Pronunciation (Piper TTS)
Required for instant offline US (`lessac`) and UK (`alba`) neural pronunciation across Vocabulary, AI Coach, and Shadowing drills:
```powershell
$ttsDir = "$env:USERPROFILE\.cache\tts-models"
New-Item -ItemType Directory -Force -Path $ttsDir | Out-Null

# 1. Download & extract Piper Windows binary
Invoke-WebRequest -Uri "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip" -OutFile "$ttsDir\piper.zip"
Expand-Archive -Path "$ttsDir\piper.zip" -DestinationPath $ttsDir -Force
Remove-Item "$ttsDir\piper.zip"

# 2. Download US Neural Voice (en_US-lessac-medium)
Invoke-WebRequest -Uri "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx" -OutFile "$ttsDir\en_US-lessac-medium.onnx"
Invoke-WebRequest -Uri "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json" -OutFile "$ttsDir\en_US-lessac-medium.onnx.json"

# 3. Download UK Neural Voice (en_GB-alba-medium)
Invoke-WebRequest -Uri "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alba/medium/en_GB-alba-medium.onnx" -OutFile "$ttsDir\en_GB-alba-medium.onnx"
Invoke-WebRequest -Uri "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alba/medium/en_GB-alba-medium.onnx.json" -OutFile "$ttsDir\en_GB-alba-medium.onnx.json"
```

---

### 5. AI Coach Engine *(Choose Option A or Option B)*
- **Option A — Antigravity CLI (`agy`) *(Recommended — Google AI Pro, zero API quota limits)*:**
  ```powershell
  irm https://antigravity.google/cli/install.ps1 | iex
  agy   # Run once to sign in with your Google account
  ```
- **Option B — Gemini API Key:**
  Get a key from [Google AI Studio](https://aistudio.google.com/apikey), then open **English Maestro → ⚙️ Settings → Configure AI**, switch to **Gemini REST API Key**, paste your key, and save.

---

### 6. Install & Launch English Maestro
1. Download **[`EnglishMaestro-Setup-1.0.0.exe`](https://github.com/Abdulrhman774/english-maestro/releases/latest)** and run the installer.
2. On a fresh PC, English Maestro automatically creates your portable workspace at `Documents\EnglishMaestro\` with `courses/`, `transcripts/`, and `UserData/`.

---

## 📸 Visual Tour

### 📚 Unified Library & Daily Progress Dashboard
Auto-discovers video playlists, audio/MP3 courses, and your dedicated **Singles & Quick Videos** library alongside daily listening goals, vocabulary count, mastery progress, and study streak.

<img src="docs/screenshots/01-library-home.png" alt="Unified Library & Courses Dashboard" width="100%" />

---

### ✨ AI English Coach (Background Generation + Auto-Save)
Extracts high-value **Vocabulary & Idioms**, **Key Everyday Sentences** (Casual · Fluent · Native-like), **Grammar Breakdown**, and **Pronunciation & Shadowing** drills — with one-click **US / UK Neural Audio** and slow playback on every word and sentence. Runs in the background even when you switch tabs and auto-saves permanently per lesson.

<img src="docs/screenshots/03-ai-coach.jpg" alt="AI English Coach with US/UK Neural TTS" width="100%" />

---

### 📖 Full-Screen Vocabulary Bank & Flashcards
Build a personal vocabulary vault directly from transcripts or AI Coach. Every entry includes **US / UK neural audio**, slow playback, original video timestamp jump, **AI Fill**, cross-video search (**Appears in X Videos**), Flashcards review, and **Anki `.tsv` / `.csv` export**.

<img src="docs/screenshots/04-vocab-bank.jpg" alt="Vocabulary Bank with US/UK Audio and Anki Export" width="100%" />

---

### 🎬 Singles & Quick Videos (Custom Categories & Flexible Ordering)
Download standalone YouTube clips (`--no-playlist`) or import individual local videos/MP3s into your own custom categories. Pin categories (`📌`), reorder cards (`◀ ▶`), rename folders, and move single or bulk videos between categories (`⇄ Move`) while keeping transcripts and Whisper sync intact.

<img src="docs/screenshots/05-singles-categories.png" alt="Singles & Quick Videos Custom Categories" width="100%" />

---

## ✨ Full Feature Highlights

| Area | Capabilities |
| :--- | :--- |
| **Listening & Shadowing Player** | Clickable floating captions (`CC`), Repeat Current Sentence (`R`), Auto-Pause (`A`), A-B Loop, `0.5x–2.0x` playback speed, 3-step lesson tracker (`Listen → Vocab → Shadow`), and dedicated Audio Studio mode for `.mp3` lessons. |
| **Smart Course & Transcript Organization** | Clean separation into `courses/<Course>/` and `transcripts/<Course>/`. Supports `.mp4`, `.mkv`, `.webm`, `.mp3`, `.m4a`, `.wav`, `.vtt`, `.srt`, `.txt`, and `.pdf` (via PdfPig) with automatic semantic matching. |
| **Offline Whisper Sync** | One-click **Sync This Lesson** or **Sync Whole Course** in the background using local Whisper `large-v3-turbo` (Vulkan GPU → CPU fallback), saving clean `.vtt` files directly into `transcripts/`. |
| **YouTube Downloader (`yt-dlp`)** | Auto-detects **Full Playlist** vs **Single Video**, downloads `720p MP4` + English `.vtt` subtitles, and shows a floating live progress pill across all views. |
| **Notion-Style Notes & Pomodoro** | Rich block editor (tables, callouts, timestamps, images, page lock, 30-day trash) + Tomato Dial Pomodoro timer + 6 color themes (`Cyber Violet`, `Midnight Indigo`, `Obsidian Gold`, `Emerald Night`, `Crimson White`, `Clean Light`). |
| **100% Portable `UserData/`** | All progress, vocabulary, notes, AI Coach results, images, and cached audio live on disk under `UserData/` with one-click JSON Backup & Restore. |

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :---: | :--- |
| `Space` | Play / Pause video or audio |
| `C` | Toggle floating clickable captions (`CC`) |
| `R` | Repeat current sentence |
| `A` | Toggle Auto-Pause after each sentence |
| `←` / `→` | Seek backward / forward 5 seconds |
| `Ctrl + K` | Open Global Search (Notes & Lessons) |
| `F11` | Toggle Fullscreen window |

---

## 🏗️ Architecture

```mermaid
flowchart LR
  UI["Angular 22 UI (WebView2)"] <-->|COM HostBridge & PostWebMessage| Host[".NET 9 WPF Desktop Host"]
  Host --> Media["LocalMediaServer (HTTP 206 Range Streaming)"]
  Host --> Scanner["PlaylistScannerService (courses/ + transcripts/)"]
  Host --> Whisper["Whisper.net (Vulkan GPU / CPU)"]
  Host --> Piper["Piper Neural TTS (US / UK)"]
  Host --> YtDlp["yt-dlp + FFmpeg Downloader"]
  Host --> AI["AI Coach (Antigravity CLI / Gemini REST)"]
  Host --> Data["Portable UserData/ (JSON + Assets)"]
```

### Workspace Layout
```text
English/
├── EnglishDesktop/          # .NET 9 WPF + WebView2 host, services, Inno Setup script
├── english-player/          # Angular 22 standalone frontend
├── docs/                    # Logo & README screenshots
├── courses/                 # (local, gitignored) Courses & Singles/<Category>/
├── transcripts/             # (local, gitignored) Mirrored transcripts per course/category
└── UserData/                # (local, gitignored) Portable progress, vocab, notes, AI Coach
```

---

## 🛠️ Building from Source (Developers)

Additional developer tools:
- **.NET 9 SDK:** `winget install Microsoft.DotNet.SDK.9`
- **Node.js 20+ LTS:** `winget install OpenJS.NodeJS.LTS`
- **Inno Setup 6:** `winget install JRSoftware.InnoSetup`

```powershell
# 1. Install Angular dependencies
cd english-player
npm install
cd ..

# 2. Build Angular production bundle + Publish .NET Release + Compile Setup.exe
powershell -ExecutionPolicy Bypass -File .\EnglishDesktop\build-release.ps1
```

The compiled installer is generated at `EnglishDesktop\dist-installer\EnglishMaestro-Setup-1.0.0.exe`.

---

## 📄 License

This project is licensed under the [MIT License](LICENSE) — © 2026 Abdel Rahman Azmy.


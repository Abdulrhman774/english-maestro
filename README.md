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

**[⬇️ Download EnglishMaestro-Setup-1.0.0.exe](https://github.com/Abdulrhman774/english-maestro/releases/latest)** · **[🚀 Quick Install](#-quick-install-zero-manual-setup)** · **[📸 Screenshots](#-visual-tour)** · **[⌨️ Shortcuts](#-keyboard-shortcuts)**

<br />

<img src="docs/screenshots/02-player-transcript.jpg" alt="English Maestro Player & Live Transcript" width="100%" />

</div>

---

## 🚀 Quick Install (Zero Manual Setup!)

> **Everything core is built right into the installer** — no PowerShell commands, no `.NET` download, no manual `FFmpeg`/`Piper` setup!

1. **Download & Run [`EnglishMaestro-Setup-1.0.0.exe`](https://github.com/Abdulrhman774/english-maestro/releases/latest)**
   - **Built-In (Works Immediately Offline):** `.NET 9 Runtime`, `WebView2 Check`, `yt-dlp`, `FFmpeg`, and **Piper Neural TTS** (US `lessac` + UK `alba` voices).
   - During setup, choose where you want your **Library & Resources Folder** (`courses/`, `transcripts/`, `UserData/`) on any drive (you can also switch or move it anytime from **⚙️ Settings**).
2. **Optional On-Demand Features (1-Click Inside the App):**
   - **⚡ Whisper Offline Sync (~547 MB):** The first time you click **Sync This Lesson** (or open **Settings → Components**), click **Download Whisper** — downloads once with live progress and Resume support.
   - **✨ AI English Coach:** The first time you open **AI Coach** (or **Settings → Components**), click **Install Antigravity CLI (`agy`)** + **Sign In with Google** (opens your browser for official Google OAuth once), or switch to a free **Gemini API Key** from Google AI Studio.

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


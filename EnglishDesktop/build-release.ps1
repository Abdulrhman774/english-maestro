# Build & Publish Self-Contained English Maestro for Windows Setup (Inno Setup 6)
# Bundles: .NET 9 Runtime + WebView2 check + yt-dlp + FFmpeg + Piper Neural TTS (US & UK)
# On-demand inside app: Whisper Model (~547 MB) & Antigravity CLI (agy)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

Stop-Process -Name 'EnglishDesktop' -Force -ErrorAction SilentlyContinue

Write-Host "1/5 Building Angular production bundle..." -ForegroundColor Cyan
Push-Location (Join-Path $root 'english-player')
npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Angular build failed with exit code $LASTEXITCODE" }
Pop-Location

Write-Host "2/5 Publishing Self-Contained English Maestro (win-x64 Release)..." -ForegroundColor Cyan
Push-Location $PSScriptRoot
$publishDir = Join-Path $PSScriptRoot 'publish'
if (Test-Path $publishDir) {
    Remove-Item -Recurse -Force $publishDir
}

dotnet publish -c Release -r win-x64 --self-contained true -o $publishDir
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "dotnet publish failed with exit code $LASTEXITCODE" }

# Remove unused non-win-x64 runtimes to keep installer lean
foreach ($unused in @(
    (Join-Path $publishDir 'runtimes\vulkan\linux-x64'),
    (Join-Path $publishDir 'runtimes\win-arm64'),
    (Join-Path $publishDir 'runtimes\win-x86')
)) {
    if (Test-Path $unused) { Remove-Item -Recurse -Force $unused }
}

$wwwrootDir = Join-Path $publishDir 'wwwroot'
New-Item -ItemType Directory -Force -Path $wwwrootDir | Out-Null
Copy-Item -Recurse -Force (Join-Path $root 'english-player\dist\english-player\browser\*') $wwwrootDir

$assetsDir = Join-Path $publishDir 'Assets'
New-Item -ItemType Directory -Force -Path $assetsDir | Out-Null
Copy-Item -Force (Join-Path $PSScriptRoot 'Assets\app.ico') (Join-Path $assetsDir 'app.ico')

Write-Host "3/5 Bundling offline tools (yt-dlp, FFmpeg, Piper TTS + US/UK voices)..." -ForegroundColor Cyan
$toolsDir = Join-Path $publishDir 'tools'

# 3a. yt-dlp.exe
$ytSrc = Join-Path $env:USERPROFILE '.cache\yt-dlp\yt-dlp.exe'
if (-not (Test-Path $ytSrc)) { throw "yt-dlp.exe not found at $ytSrc" }
$ytDstDir = Join-Path $toolsDir 'yt-dlp'
New-Item -ItemType Directory -Force -Path $ytDstDir | Out-Null
Copy-Item -Force $ytSrc (Join-Path $ytDstDir 'yt-dlp.exe')

# 3b. ffmpeg.exe (resolve real target if WinGet symlink!)
$ffCmd = Get-Command ffmpeg -ErrorAction SilentlyContinue
if (-not $ffCmd) { throw "ffmpeg.exe not found in PATH" }
$ffItem = Get-Item $ffCmd.Source
$ffRealPath = if ($ffItem.Target) {
    if ($ffItem.Target -is [array]) { $ffItem.Target[0] } else { $ffItem.Target }
} else {
    $ffItem.FullName
}
if (-not (Test-Path $ffRealPath) -or (Get-Item $ffRealPath).Length -lt 10MB) {
    throw "Resolved ffmpeg.exe looks invalid: $ffRealPath"
}
$ffDstDir = Join-Path $toolsDir 'ffmpeg'
New-Item -ItemType Directory -Force -Path $ffDstDir | Out-Null
Copy-Item -Force $ffRealPath (Join-Path $ffDstDir 'ffmpeg.exe')
Write-Host ("  Bundled ffmpeg.exe ({0:N1} MB)" -f ((Get-Item $ffRealPath).Length / 1MB)) -ForegroundColor Gray

# 3c. Piper TTS binary folder + US & UK voice models (including patched UK JSON!)
$ttsSrcDir = Join-Path $env:USERPROFILE '.cache\tts-models'
$ttsDstDir = Join-Path $toolsDir 'tts-models'
New-Item -ItemType Directory -Force -Path $ttsDstDir | Out-Null
Copy-Item -Recurse -Force (Join-Path $ttsSrcDir 'piper') (Join-Path $ttsDstDir 'piper')
foreach ($voiceFile in @(
    'en_US-lessac-medium.onnx',
    'en_US-lessac-medium.onnx.json',
    'en_GB-alba-medium.onnx',
    'en_GB-alba-medium.onnx.json'
)) {
    $src = Join-Path $ttsSrcDir $voiceFile
    if (-not (Test-Path $src)) { throw "Missing Piper voice file: $src" }
    Copy-Item -Force $src (Join-Path $ttsDstDir $voiceFile)
}
Write-Host "  Bundled Piper TTS + US (lessac) & UK (alba) voices" -ForegroundColor Gray

# 4. Ensure WebView2 Evergreen Bootstrapper (~1.7 MB) is present for Inno Setup
Write-Host "4/5 Checking WebView2 Evergreen Bootstrapper..." -ForegroundColor Cyan
$wv2Path = Join-Path $PSScriptRoot 'installer\WebView2Bootstrapper.exe'
if (-not (Test-Path $wv2Path) -or (Get-Item $wv2Path).Length -lt 500KB) {
    Write-Host "  Downloading MicrosoftEdgeWebview2Setup.exe..." -ForegroundColor Gray
    & curl.exe -L --fail -o $wv2Path "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
    if ($LASTEXITCODE -ne 0) { throw "Failed to download WebView2 bootstrapper" }
}

$iscc = @(
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($iscc) {
    Write-Host "5/5 Compiling English Maestro Setup Installer with Inno Setup..." -ForegroundColor Green
    & $iscc (Join-Path $PSScriptRoot 'installer\EnglishMaestro.iss')
    if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Inno Setup compilation failed with exit code $LASTEXITCODE" }
    Write-Host "DONE! All-in-one Installer ready in EnglishDesktop\dist-installer\" -ForegroundColor Green
} else {
    Write-Host "5/5 Publish ready in EnglishDesktop\publish\ (Install Inno Setup 6 to compile Setup.exe)" -ForegroundColor Yellow
}
Pop-Location

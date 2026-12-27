# Build & Publish English Maestro for Windows Setup (Inno Setup 6)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

# Ensure no running instance locks output files
Stop-Process -Name 'EnglishDesktop' -Force -ErrorAction SilentlyContinue

Write-Host "1/3 Building Angular production bundle..." -ForegroundColor Cyan
Push-Location (Join-Path $root 'english-player')
npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Angular build failed with exit code $LASTEXITCODE" }
Pop-Location

Write-Host "2/3 Publishing English Maestro (win-x64 Release)..." -ForegroundColor Cyan
Push-Location $PSScriptRoot
$publishDir = Join-Path $PSScriptRoot 'publish'
if (Test-Path $publishDir) {
    Remove-Item -Recurse -Force $publishDir
}

dotnet publish -c Release -r win-x64 --self-contained false -o $publishDir
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "dotnet publish failed with exit code $LASTEXITCODE" }

$wwwrootDir = Join-Path $publishDir 'wwwroot'
New-Item -ItemType Directory -Force -Path $wwwrootDir | Out-Null
Copy-Item -Recurse -Force (Join-Path $root 'english-player\dist\english-player\browser\*') $wwwrootDir

$assetsDir = Join-Path $publishDir 'Assets'
New-Item -ItemType Directory -Force -Path $assetsDir | Out-Null
Copy-Item -Force (Join-Path $PSScriptRoot 'Assets\app.ico') (Join-Path $assetsDir 'app.ico')

$iscc = @(
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($iscc) {
    Write-Host "3/3 Compiling English Maestro Setup Installer with Inno Setup..." -ForegroundColor Green
    & $iscc (Join-Path $PSScriptRoot 'installer\EnglishMaestro.iss')
    if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Inno Setup compilation failed with exit code $LASTEXITCODE" }
    Write-Host "DONE! Installer ready in EnglishDesktop\dist-installer\" -ForegroundColor Green
} else {
    Write-Host "3/3 Publish ready in EnglishDesktop\publish\ (Install Inno Setup 6 to compile installer\EnglishMaestro.iss into Setup.exe)" -ForegroundColor Yellow
}
Pop-Location

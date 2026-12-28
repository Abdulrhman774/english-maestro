; Inno Setup Script for English Maestro Desktop (All-in-One Self-Contained Installer)
; Compile with Inno Setup 6 (ISCC.exe) after running build-release.ps1

#define MyAppName "English Maestro"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "English Maestro"
#define MyAppExeName "EnglishDesktop.exe"

[Setup]
AppId={{B7F2D941-6A8C-4E15-9D33-4F81A2C7E509}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\EnglishMaestro
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
OutputDir=..\dist-installer
OutputBaseFilename=EnglishMaestro-Setup-{#MyAppVersion}
SetupIconFile=..\Assets\app.ico
UninstallDisplayIcon={app}\Assets\app.ico
WizardImageFile=..\Assets\wizard-banner.bmp
WizardSmallImageFile=..\Assets\wizard-small.bmp
WizardImageFileDynamicDark=..\Assets\wizard-banner.bmp
WizardSmallImageFileDynamicDark=..\Assets\wizard-small.bmp
WizardImageStretch=yes
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern dynamic
PrivilegesRequired=lowest

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\publish\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "WebView2Bootstrapper.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Check: NeedsWebView2Install

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\Assets\app.ico"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon; IconFilename: "{app}\Assets\app.ico"

[Run]
Filename: "{tmp}\WebView2Bootstrapper.exe"; Parameters: "/silent /install"; StatusMsg: "Installing Microsoft Edge WebView2 Runtime..."; Flags: waituntilterminated; Check: NeedsWebView2Install
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[Code]
var
  LibraryDirPage: TInputDirWizardPage;

function NeedsWebView2Install(): Boolean;
var
  Version: String;
begin
  Result := True;
  if RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0') then
  begin
    Result := False;
    Exit;
  end;
  if RegQueryStringValue(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0') then
  begin
    Result := False;
    Exit;
  end;
end;

function JsonEscapePath(const S: String): String;
var
  I: Integer;
  Ch: Char;
begin
  Result := '';
  for I := 1 to Length(S) do
  begin
    Ch := S[I];
    if Ch = '\' then
      Result := Result + '\\'
    else if Ch = '"' then
      Result := Result + '\"'
    else
      Result := Result + Ch;
  end;
end;

function ReadExistingWorkspaceRoot(): String;
var
  SettingsFile, RawText, Key, Rest: String;
  AnsiText: AnsiString;
  P, Q: Integer;
begin
  Result := '';
  SettingsFile := ExpandConstant('{localappdata}\EnglishDesktop\settings.json');
  if not FileExists(SettingsFile) then Exit;
  if not LoadStringFromFile(SettingsFile, AnsiText) then Exit;
  RawText := String(AnsiText);
  Key := '"WorkspaceRootPath"';
  P := Pos(Key, RawText);
  if P = 0 then Exit;
  Rest := Copy(RawText, P + Length(Key), Length(RawText));
  P := Pos(':', Rest);
  if P = 0 then Exit;
  Rest := Trim(Copy(Rest, P + 1, Length(Rest)));
  if (Length(Rest) < 2) or (Rest[1] <> '"') then Exit;
  Rest := Copy(Rest, 2, Length(Rest));
  Q := Pos('"', Rest);
  if Q = 0 then Exit;
  Result := Copy(Rest, 1, Q - 1);
  StringChangeEx(Result, '\\', '\', True);
end;

procedure InitializeWizard;
var
  ExistingRoot: String;
begin
  LibraryDirPage := CreateInputDirPage(
    wpSelectDir,
    'Choose Your Library & Resources Folder',
    'Where should English Maestro store your courses, transcripts, and study data?',
    'Your courses/, transcripts/, and UserData/ folders will live here — separate from the app installation so you can use any drive (e.g. D:\EnglishMaestro). You can also switch or move this folder anytime from Settings.',
    False,
    'EnglishMaestro'
  );
  LibraryDirPage.Add('Library & Resources Folder:');

  ExistingRoot := ReadExistingWorkspaceRoot();
  if (ExistingRoot <> '') and DirExists(ExistingRoot) then
    LibraryDirPage.Values[0] := ExistingRoot
  else
    LibraryDirPage.Values[0] := ExpandConstant('{userdocs}\EnglishMaestro');
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  LibDir, AppDataDir, SettingsFile, JsonContent: String;
begin
  if CurStep = ssPostInstall then
  begin
    LibDir := RemoveBackslashUnlessRoot(Trim(LibraryDirPage.Values[0]));
    if LibDir = '' then
      LibDir := ExpandConstant('{userdocs}\EnglishMaestro');

    ForceDirectories(LibDir + '\courses\Singles\General');
    ForceDirectories(LibDir + '\transcripts\Singles\General');
    ForceDirectories(LibDir + '\UserData');

    AppDataDir := ExpandConstant('{localappdata}\EnglishDesktop');
    ForceDirectories(AppDataDir);
    SettingsFile := AppDataDir + '\settings.json';

    JsonContent := '{' + #13#10 +
      '  "WorkspaceRootPath": "' + JsonEscapePath(LibDir) + '",' + #13#10 +
      '  "LinkedFolders": []' + #13#10 +
      '}' + #13#10;
    SaveStringToFile(SettingsFile, AnsiString(JsonContent), False);
  end;
end;

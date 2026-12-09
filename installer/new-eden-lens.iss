#define MyAppName "New Eden Lens"
#define MyAppVersion "0.8.9"
#define MyAppPublisher "New Eden Lens"
#define MyAppURL "https://new-eden-lens.com"
#define MyAppExeName "New Eden Lens.exe"

[Setup]
AppId={{C9B4E3F2-6A1D-4D7E-9B0A-4F8C1D2E3A06}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} v{#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
AppCopyright=Copyright (C) 2026 {#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppName}
DisableDirPage=no
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
OutputDir=..\dist
OutputBaseFilename=NewEdenLens-Setup-{#MyAppVersion}
SetupIconFile=..\resources\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
WizardImageFile=wizard-sidebar.bmp
WizardSmallImageFile=wizard-small.bmp
WizardResizable=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Messages]
WelcomeLabel1=Welcome to {#MyAppName} v{#MyAppVersion}
WelcomeLabel2=This will install {#MyAppName} v{#MyAppVersion} on your computer.%n%nA local-first desktop omni-tool for EVE Online — Market, Fitting, Industry, Mining, PI, Tactical Map, and Intel in one window.%n%nClick Next to continue.
FinishedHeadingLabel=Completing {#MyAppName} v{#MyAppVersion} Setup
FinishedLabel={#MyAppName} v{#MyAppVersion} has been installed on your computer. Click Finish to launch or exit Setup.

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\dist\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[Code]
procedure DrawSidebarVersion(BitmapCtrl: TBitmapImage);
var
  VerText: string;
  TW: Integer;
begin
  VerText := 'v{#MyAppVersion}';
  BitmapCtrl.Bitmap.Canvas.Font.Name := 'Segoe UI';
  BitmapCtrl.Bitmap.Canvas.Font.Size := 10;
  BitmapCtrl.Bitmap.Canvas.Font.Style := [fsBold];
  BitmapCtrl.Bitmap.Canvas.Font.Color := $F8BD38;
  BitmapCtrl.Bitmap.Canvas.Brush.Style := bsClear;
  TW := BitmapCtrl.Bitmap.Canvas.TextWidth(VerText);
  BitmapCtrl.Bitmap.Canvas.TextOut((BitmapCtrl.Bitmap.Width - TW) div 2, 208, VerText);
end;

procedure InitializeWizard();
begin
  DrawSidebarVersion(WizardForm.WizardBitmapImage);
  DrawSidebarVersion(WizardForm.WizardBitmapImage2);
end;


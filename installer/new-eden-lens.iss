#define MyAppName "New Eden Lens"
#define MyAppVersion "0.9.2"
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
PrivilegesRequired=admin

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
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent runasoriginaluser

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
  BitmapCtrl.Bitmap.Canvas.TextOut((BitmapCtrl.Bitmap.Width - TW) div 2, 56, VerText);
end;

procedure InitializeWizard();
begin
  WizardForm.Color := $0020120B;
  WizardForm.WelcomePage.Color := $0020120B;
  WizardForm.InnerPage.Color := $0020120B;
  WizardForm.FinishedPage.Color := $0020120B;
  WizardForm.MainPanel.Color := $002B1A11;

  WizardForm.WelcomeLabel1.Font.Color := $00F1F5F9;
  WizardForm.WelcomeLabel2.Font.Color := $00CBD5E1;
  WizardForm.PageNameLabel.Font.Color := $00F1F5F9;
  WizardForm.PageDescriptionLabel.Font.Color := $00CBD5E1;
  WizardForm.FinishedHeadingLabel.Font.Color := $00F1F5F9;
  WizardForm.FinishedLabel.Font.Color := $00CBD5E1;
  WizardForm.SelectDirLabel.Font.Color := $00CBD5E1;
  WizardForm.SelectDirBrowseLabel.Font.Color := $00CBD5E1;
  WizardForm.DiskSpaceLabel.Font.Color := $00CBD5E1;
  WizardForm.ReadyLabel.Font.Color := $00CBD5E1;
  WizardForm.SelectTasksLabel.Font.Color := $00CBD5E1;
  WizardForm.StatusLabel.Font.Color := $00CBD5E1;
  WizardForm.FilenameLabel.Font.Color := $0094A3B8;
  WizardForm.TasksList.Color := $0020120B;
  WizardForm.TasksList.Font.Color := $00F1F5F9;
  WizardForm.RunList.Color := $0020120B;
  WizardForm.RunList.Font.Color := $00F1F5F9;

  DrawSidebarVersion(WizardForm.WizardBitmapImage);
  DrawSidebarVersion(WizardForm.WizardBitmapImage2);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  UserDataDir: string;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    UserDataDir := ExpandConstant('{userappdata}\new-eden-lens');
    if not DirExists(UserDataDir) then
      UserDataDir := ExpandConstant('{userappdata}\New Eden Lens');
    if DirExists(UserDataDir) then
    begin
      if MsgBox('Do you also want to remove your local New Eden Lens data (registered characters, settings, database, and cache)?' + #13#10#13#10 +
                'Click Yes to delete all local data, or No to keep it for future installs.',
                mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      begin
        DelTree(UserDataDir, True, True, True);
      end;
    end;
  end;
end;


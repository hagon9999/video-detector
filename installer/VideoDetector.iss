; Trinh cai dat Windows cho Video Detector (khong can quyen Admin, khong can Python)
; Can cai Inno Setup (https://jrsoftware.org/isinfo.php) va chay build_exe.bat truoc khi Compile.

#define MyAppName "Video Detector"
#define MyAppVersion "2.14.6"
#define MyExtId "ffbehocfjcheimgoiabdlbdoklnmbbic"
#define MyHostName "com.videodetector.host"

[Setup]
AppId={{8F6E2C41-5C3A-4D89-B2E0-7D4C9A1E3B21}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
DefaultDirName={localappdata}\VideoDetector
DefaultGroupName={#MyAppName}
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
OutputDir=output
OutputBaseFilename=VideoDetectorSetup-v{#MyAppVersion}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "dist\VideoDetectorHost.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\extension\*"; DestDir: "{app}\extension"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\HUONG-DAN-CAI-DAT.txt"; DestDir: "{app}"; Flags: ignoreversion isreadme

[Registry]
; Chrome
Root: HKCU; Subkey: "Software\Google\Chrome\NativeMessagingHosts\{#MyHostName}"; ValueType: string; ValueData: "{app}\{#MyHostName}.json"; Flags: uninsdeletekey
; Edge
Root: HKCU; Subkey: "Software\Microsoft\Edge\NativeMessagingHosts\{#MyHostName}"; ValueType: string; ValueData: "{app}\{#MyHostName}.json"; Flags: uninsdeletekey
; Brave
Root: HKCU; Subkey: "Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\{#MyHostName}"; ValueType: string; ValueData: "{app}\{#MyHostName}.json"; Flags: uninsdeletekey

[Icons]
Name: "{group}\Huong dan cai dat"; Filename: "{app}\HUONG-DAN-CAI-DAT.txt"
Name: "{group}\Mo thu muc extension"; Filename: "{app}\extension"
Name: "{group}\Go cai dat Video Detector"; Filename: "{uninstallexe}"

[Code]
procedure CurStepChanged(CurStep: TSetupStep);
var
  ExePath, JsonPath, JsonText: string;
begin
  if CurStep = ssPostInstall then
  begin
    ExePath := ExpandConstant('{app}\VideoDetectorHost.exe');
    StringChangeEx(ExePath, '\', '\\', True);
    JsonPath := ExpandConstant('{app}\{#MyHostName}.json');
    JsonText :=
      '{' + #13#10 +
      '  "name": "{#MyHostName}",' + #13#10 +
      '  "description": "Video Detector - native download helper",' + #13#10 +
      '  "path": "' + ExePath + '",' + #13#10 +
      '  "type": "stdio",' + #13#10 +
      '  "allowed_origins": ["chrome-extension://{#MyExtId}/"]' + #13#10 +
      '}';
    SaveStringToFile(JsonPath, JsonText, False);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  JsonPath: string;
begin
  if CurUninstallStep = usUninstall then
  begin
    JsonPath := ExpandConstant('{app}\{#MyHostName}.json');
    if FileExists(JsonPath) then DeleteFile(JsonPath);
  end;
end;

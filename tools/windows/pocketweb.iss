[Setup]
AppId={{F56F19AA-7EA9-4B44-AD94-391E3A361869}
AppName=PocketWeb
AppVersion={#AppVersion}
AppPublisher=PocketWeb contributors
AppPublisherURL=https://github.com/hymandot/pocketweb
AppSupportURL=https://github.com/hymandot/pocketweb/issues
DefaultDirName={localappdata}\Programs\PocketWeb
DefaultGroupName=PocketWeb
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
SetupIconFile=pocketweb.ico
UninstallDisplayIcon={app}\pocketweb.ico
OutputBaseFilename=pocketweb_{#AppVersion}_windows_x64_setup
RestartApplications=no
Compression=lzma2
SolidCompression=yes

[Files]
Source: "{#PayloadDir}\pocketweb.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#PayloadDir}\licenses\*"; DestDir: "{app}\licenses"; Flags: ignoreversion recursesubdirs
Source: "pocketweb.ico"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\PocketWeb"; Filename: "{app}\pocketweb.exe"; Parameters: "--open"; WorkingDir: "{app}"; IconFilename: "{app}\pocketweb.ico"; Flags: runminimized

[Run]
Filename: "{app}\pocketweb.exe"; Parameters: "--open"; Description: "Open PocketWeb"; Flags: postinstall nowait runminimized skipifsilent

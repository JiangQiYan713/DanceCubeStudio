; Windows installer. Build with installer/build.sh, which passes REPO_URL and OUTPUT.
Unicode True
RequestExecutionLevel user
!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!ifndef REPO_URL
  !define REPO_URL "https://github.com/JiangQiYan713/DanceCubeStudio"
!endif
!ifndef OUTPUT
  !define OUTPUT "DanceCube-Studio-setup.exe"
!endif
; One version for everything: the VERSION file in the repository root.
!searchparse /file "../VERSION" "" VERSION_MAJOR "." VERSION_MINOR "." VERSION_PATCH
!define VERSION "${VERSION_MAJOR}.${VERSION_MINOR}.${VERSION_PATCH}"

Name "DanceCube Studio ${VERSION}"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\DanceCubeStudio"
SetCompressor /SOLID lzma
ShowInstDetails show
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "DanceCube Studio Installer"
VIAddVersionKey /LANG=2052 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=2052 "FileVersion" "${VERSION}.0"
VIAddVersionKey /LANG=2052 "FileDescription" "DanceCube Studio 本地安装器"
VIAddVersionKey /LANG=2052 "LegalCopyright" "DanceCube Studio"

Var Port
Var PortField

!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "DanceCube Studio ${VERSION} 本地部署"
!define MUI_WELCOMEPAGE_TEXT "依次选择空文件夹与本地端口，安装器会从 GitHub 下载网站并在本机运行，无需管理员权限。$\r$\n$\r$\n歌曲、登录与编辑缓存保存在浏览器，不会上传。$\r$\n$\r$\n卸载：关闭启动器后，直接删除整个安装目录。$\r$\n$\r$\n安装器未签名。请确保可以访问 GitHub。"
!insertmacro MUI_PAGE_WELCOME
!define MUI_DIRECTORYPAGE_TEXT_TOP "请选择一个空文件夹（不存在会自动创建）。"
!insertmacro MUI_PAGE_DIRECTORY
Page custom PortPage PortPageLeave
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TEXT "安装完成。以后双击安装目录中的 Start-DanceCube.bat 启动，保持启动器窗口打开即可使用。$\r$\n$\r$\n卸载方法见安装目录内的“卸载说明.txt”。"
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "启动 DanceCube Studio"
!define MUI_FINISHPAGE_RUN_FUNCTION Launch
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "SimpChinese"

Function .onInit
  StrCpy $Port "8964"
FunctionEnd

Function PortPage
  !insertmacro MUI_HEADER_TEXT "本地端口" "网站只在这台电脑上打开"
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 36u "网站地址为 http://localhost:端口/。端口可填 1024–65535，一般保持 8964。浏览器按端口分别保存歌曲和设置，以后更换端口前请先导出。"
  Pop $0
  ${NSD_CreateNumber} 0 42u 60u 14u "$Port"
  Pop $PortField
  nsDialogs::Show
FunctionEnd

Function PortPageLeave
  ${NSD_GetText} $PortField $Port
  ${If} $Port < 1024
  ${OrIf} $Port > 65535
    MessageBox MB_OK|MB_ICONEXCLAMATION "端口应为 1024–65535 的整数。"
    Abort
  ${EndIf}
FunctionEnd

Function Launch
  ExecShell "open" "$INSTDIR\Start-DanceCube.bat"
FunctionEnd

Section "Local deployment"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\studio"
  File "Bootstrap-Studio.ps1"
  File "Launch-Studio.ps1"
  File "Setup-Studio.ps1"
  File "launcher.html"
  File "../VERSION"
  ; Setup-Studio.ps1 wants an empty folder, so the log lives in the user's temporary folder.
  SetOutPath "$TEMP"
  StrCpy $1 "$TEMP\DanceCubeStudio-install.log"
  Delete "$1"
  DetailPrint "正在检查网络并下载网站，请稍候…"
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\studio\Bootstrap-Studio.ps1" -Repository "${REPO_URL}" -InstallDirectory "$INSTDIR" -Port "$Port" -LogPath "$1"'
  Pop $0
  ${If} $0 != "0"
    MessageBox MB_OK|MB_ICONEXCLAMATION "安装未完成，已有文件没有被覆盖。$\r$\n$\r$\n原因请查看安装日志：$\r$\n$1"
    SetErrorLevel 1
    Abort "安装未完成，日志：$1"
  ${EndIf}
SectionEnd

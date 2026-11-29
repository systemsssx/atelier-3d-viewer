Unicode True
RequestExecutionLevel admin

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"

!define APP_NAME "LogoView · III"
!define APP_SHORT "LogoView III"
!define APP_CN_NAME "观物 3D"
!define APP_EXE "LogoView.exe"
!define APP_VERSION "1.1.0"
!define APP_PUBLISHER "Logo Suite"
!define PROG_ID "LogoView.Model"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\LogoView"

Name "${APP_NAME}"
OutFile "..\dist\LogoView-Setup-1.1.0-x64.exe"
InstallDir "$PROGRAMFILES64\LogoView"
InstallDirRegKey HKLM "${UNINST_KEY}" "InstallLocation"
BrandingText "LogoView · III (观物 3D) v${APP_VERSION}"
SetCompressor /SOLID lzma

!define MUI_ICON "..\assets\icon.ico"
!define MUI_UNICON "..\assets\icon.ico"
!define MUI_ABORTWARNING

Function LaunchLogoViewUser
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\${APP_EXE}"'
FunctionEnd

!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "立即启动 LogoView · III"
!define MUI_FINISHPAGE_RUN_FUNCTION "LaunchLogoViewUser"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

!macro RegisterModelExt EXT
  WriteRegStr HKLM "Software\Classes\${EXT}\OpenWithProgids" "${PROG_ID}" ""
  ReadRegStr $R0 HKLM "Software\Classes\${EXT}" ""
  ${If} $R0 == ""
    WriteRegStr HKLM "Software\Classes\${EXT}" "" "${PROG_ID}"
  ${EndIf}

  WriteRegStr HKLM "Software\Classes\${EXT}\shell\LogoViewPreview" "" "使用 LogoView · III 预览模型"
  WriteRegStr HKLM "Software\Classes\${EXT}\shell\LogoViewPreview" "Icon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKLM "Software\Classes\${EXT}\shell\LogoViewPreview\command" "" '"$INSTDIR\${APP_EXE}" "%1"'

  WriteRegStr HKLM "Software\Classes\SystemFileAssociations\${EXT}\shell\LogoViewPreview" "" "使用 LogoView · III 预览模型"
  WriteRegStr HKLM "Software\Classes\SystemFileAssociations\${EXT}\shell\LogoViewPreview" "Icon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKLM "Software\Classes\SystemFileAssociations\${EXT}\shell\LogoViewPreview\command" "" '"$INSTDIR\${APP_EXE}" "%1"'
!macroend

!macro UnregisterModelExt EXT
  DeleteRegValue HKLM "Software\Classes\${EXT}\OpenWithProgids" "${PROG_ID}"
  DeleteRegKey /ifempty HKLM "Software\Classes\${EXT}\OpenWithProgids"
  DeleteRegKey HKLM "Software\Classes\${EXT}\shell\LogoViewPreview"
  DeleteRegKey /ifempty HKLM "Software\Classes\${EXT}\shell"
  DeleteRegKey HKLM "Software\Classes\SystemFileAssociations\${EXT}\shell\LogoViewPreview"
  DeleteRegKey /ifempty HKLM "Software\Classes\SystemFileAssociations\${EXT}\shell"
  DeleteRegKey /ifempty HKLM "Software\Classes\SystemFileAssociations\${EXT}"

  ReadRegStr $R0 HKLM "Software\Classes\${EXT}" ""
  ${If} $R0 == "${PROG_ID}"
    DeleteRegValue HKLM "Software\Classes\${EXT}" ""
  ${EndIf}
  DeleteRegKey /ifempty HKLM "Software\Classes\${EXT}"
!macroend

Section "Install" SecMain
  SetRegView 64
  SetShellVarContext all

  nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /IM "${APP_EXE}"'
  Pop $0
  Pop $1
  nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /IM "Atelier3D.exe"'
  Pop $0
  Pop $1
  Sleep 250

  SetOutPath "$INSTDIR"
  File /r "..\_stage_app\*.*"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ; 创建桌面与开始菜单快捷方式
  CreateShortCut "$DESKTOP\${APP_SHORT}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateDirectory "$SMPROGRAMS\LogoView"
  CreateShortCut "$SMPROGRAMS\LogoView\${APP_SHORT}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateShortCut "$SMPROGRAMS\LogoView\卸载 LogoView.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\Uninstall.exe" 0

  ; 写入应用路径与卸载信息
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APP_EXE}" "" "$INSTDIR\${APP_EXE}"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APP_EXE}" "Path" "$INSTDIR"

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayName" "${APP_NAME} (${APP_CN_NAME})"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKLM "${UNINST_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKLM "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKLM "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKLM "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINST_KEY}" "NoRepair" 1
  WriteRegDWORD HKLM "${UNINST_KEY}" "EstimatedSize" $0

  ; 注册统一 ProgID
  WriteRegStr HKLM "Software\Classes\${PROG_ID}" "" "LogoView · III 三维模型文件"
  WriteRegStr HKLM "Software\Classes\${PROG_ID}" "FriendlyTypeName" "LogoView · III 三维模型文件"
  WriteRegStr HKLM "Software\Classes\${PROG_ID}\DefaultIcon" "" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKLM "Software\Classes\${PROG_ID}\shell" "" "open"
  WriteRegStr HKLM "Software\Classes\${PROG_ID}\shell\open" "" "使用 LogoView · III 打开"
  WriteRegStr HKLM "Software\Classes\${PROG_ID}\shell\open\command" "" '"$INSTDIR\${APP_EXE}" "%1"'

  ; 注册 9 种主流 3D 格式关联与右键菜单
  !insertmacro RegisterModelExt ".stl"
  !insertmacro RegisterModelExt ".obj"
  !insertmacro RegisterModelExt ".3mf"
  !insertmacro RegisterModelExt ".glb"
  !insertmacro RegisterModelExt ".gltf"
  !insertmacro RegisterModelExt ".ply"
  !insertmacro RegisterModelExt ".fbx"
  !insertmacro RegisterModelExt ".dae"
  !insertmacro RegisterModelExt ".off"

  System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
SectionEnd

Section "Uninstall"
  SetRegView 64
  SetShellVarContext all

  nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /IM "${APP_EXE}"'
  Pop $0
  Pop $1
  Sleep 250

  !insertmacro UnregisterModelExt ".stl"
  !insertmacro UnregisterModelExt ".obj"
  !insertmacro UnregisterModelExt ".3mf"
  !insertmacro UnregisterModelExt ".glb"
  !insertmacro UnregisterModelExt ".gltf"
  !insertmacro UnregisterModelExt ".ply"
  !insertmacro UnregisterModelExt ".fbx"
  !insertmacro UnregisterModelExt ".dae"
  !insertmacro UnregisterModelExt ".off"

  DeleteRegKey HKLM "Software\Classes\${PROG_ID}"
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APP_EXE}"
  DeleteRegKey HKLM "${UNINST_KEY}"

  Delete "$DESKTOP\${APP_SHORT}.lnk"
  Delete "$SMPROGRAMS\LogoView\${APP_SHORT}.lnk"
  Delete "$SMPROGRAMS\LogoView\卸载 LogoView.lnk"
  RMDir "$SMPROGRAMS\LogoView"

  RMDir /r "$INSTDIR"

  System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
SectionEnd

Unicode true
RequestExecutionLevel user
ManifestDPIAware true
Name "Framebox"
OutFile "${OUTPUT}"
BrandingText "Framebox ${VERSION}"
AllowSkipFiles off
SetDateSave off
!define SOURCE "..\..\dist\Framebox-win32-x64"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Framebox"

!ifdef STAGE
  ; Only the smoke test build uses these paths. It never registers in Windows.
  SetCompress off
  !define TARGET "${STAGE}\Framebox-win32-x64"
  !define STARTLINK "${STAGE}\Start Menu.lnk"
  !define DESKTOPLINK "${STAGE}\Desktop.lnk"
!else
  SetCompressor /SOLID zlib
  !define TARGET "$LOCALAPPDATA\Framebox\Framebox-win32-x64"
  !define STARTLINK "$SMPROGRAMS\Framebox.lnk"
  !define DESKTOPLINK "$DESKTOP\Framebox.lnk"
!endif

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Framebox"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}.0"
VIAddVersionKey "FileDescription" "Framebox Setup for Windows x64"
VIAddVersionKey "LegalCopyright" "Framebox contributors"

!include "MUI2.nsh"
!include "x64.nsh"
!include "..\..\artifacts\installer\payload.nsh"
!define MUI_ICON "..\..\framebox.ico"
!define MUI_UNICON "..\..\framebox.ico"
!define MUI_ABORTWARNING
!define MUI_COMPONENTSPAGE_NODESC
!define MUI_PAGE_HEADER_TEXT "Install Framebox"
!define MUI_PAGE_HEADER_SUBTEXT "Windows x64  |  Version ${VERSION}"
!define MUI_COMPONENTSPAGE_TEXT_TOP "Setup will install or update Framebox for your Windows account. Close Framebox before continuing. Your videos and settings will stay in place."
!define MUI_COMPONENTSPAGE_TEXT_COMPLIST "Choose shortcuts"
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "Framebox is ready"
!define MUI_FINISHPAGE_TEXT "Open the Start menu and search for Framebox.$\r$\n$\r$\nYour recordings are saved under Framebox in your Videos folder."
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Remove Framebox from this account? Your videos and settings will stay in place."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  SetShellVarContext current
  ${Unless} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "Framebox requires 64-bit Windows." /SD IDOK
    Abort
  ${EndUnless}
  SetRegView 64
  StrCpy $INSTDIR "${TARGET}"
FunctionEnd

Function un.onInit
  SetShellVarContext current
  SetRegView 64
  ${If} $INSTDIR != "${TARGET}"
    MessageBox MB_OK|MB_ICONSTOP "Run the uninstaller from the installed Framebox folder." /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

; Check the old executable before changing any files. Never kill an active
; recording or replace part of an app while it is running.
!macro RequireClosed
  check:
    IfFileExists "$INSTDIR\Framebox.exe" 0 done
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\Framebox.exe", i 0x40000000, i 0, p 0, i 3, i 128, p 0) p.r0'
    ${If} $0 == -1
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Close Framebox and click Retry to continue." /SD IDCANCEL IDRETRY check
      Abort
    ${EndIf}
    System::Call 'kernel32::CloseHandle(p r0)'
  done:
!macroend

Section "Framebox and Start menu shortcut" Core
  SectionIn RO
  !insertmacro RequireClosed
  !insertmacro InstallFiles
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "${STARTLINK}" "$INSTDIR\Framebox.exe"
  !ifndef STAGE
    WriteRegStr HKCU "${REGKEY}" "DisplayName" "Framebox"
    WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\Framebox.exe,0"
    WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${REGKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
    WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
    SectionGetSize ${Core} $0
    WriteRegDWORD HKCU "${REGKEY}" "EstimatedSize" $0
  !endif
SectionEnd

Section /o "Desktop shortcut"
  CreateShortcut "${DESKTOPLINK}" "$INSTDIR\Framebox.exe"
  !ifndef STAGE
    WriteRegDWORD HKCU "${REGKEY}" "DesktopShortcut" 1
  !endif
SectionEnd

Section "Uninstall"
  !insertmacro RequireClosed
  Delete "${STARTLINK}"
  !ifndef STAGE
    ReadRegDWORD $0 HKCU "${REGKEY}" "DesktopShortcut"
    ${If} $0 == 1
      Delete "${DESKTOPLINK}"
    ${EndIf}
    DeleteRegKey HKCU "${REGKEY}"
  !endif
  !insertmacro RemoveFiles
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd

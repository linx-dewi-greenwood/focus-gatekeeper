; 一事一毕 · 安装包（给朋友用：不需要管理员权限，不需要 Node.js）
; 由 build/make-setup.js 调用：makensis -DVERSION=x.y.z build/setup.nsi
Unicode true
!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!define APP      "一事一毕"
!define EXE      "FocusHub.exe"
!define UNKEY    "Software\Microsoft\Windows\CurrentVersion\Uninstall\YiShiYiBi"
!define HOST     "NativeMessagingHosts\com.focus_gatekeeper.hub"

Name "${APP}"
OutFile "..\dist\YiShiYiBi-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\YiShiYiBi"
RequestExecutionLevel user
SetCompressor /SOLID lzma
Icon "icon.ico"
UninstallIcon "icon.ico"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "${APP}"
VIAddVersionKey /LANG=2052 "FileDescription" "${APP} 安装程序"
VIAddVersionKey /LANG=2052 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=2052 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=2052 "LegalCopyright" "MIT License"

!include "MUI2.nsh"
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEPAGE_TITLE "安装 ${APP}"
!define MUI_WELCOMEPAGE_TEXT "我会一直盯着你的......一直。$\r$\n$\r$\n切记不要刷手机。$\r$\n$\r$\n安装只需要几秒，不需要管理员权限。装好后会自动打开，并一步步带你装上浏览器扩展。"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "现在打开一事一毕"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Section "Install"
  ; 升级时先关掉正在运行的中控，否则文件替换不了
  nsExec::Exec 'taskkill /IM ${EXE} /F'
  Sleep 800
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources"
  File /r "..\dist\win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  CreateShortcut "$DESKTOP\${APP}.lnk" "$INSTDIR\${EXE}"
  CreateShortcut "$SMPROGRAMS\${APP}.lnk" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "一事一毕"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM ${EXE} /F'
  Sleep 800
  ; 浏览器的原生消息登记（中控启动时写的）、开机自启
  DeleteRegKey HKCU "Software\Google\Chrome\${HOST}"
  DeleteRegKey HKCU "Software\Microsoft\Edge\${HOST}"
  DeleteRegKey HKCU "Software\Chromium\${HOST}"
  DeleteRegKey HKCU "Software\BraveSoftware\Brave-Browser\${HOST}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "YiShiYiBi"
  Delete "$DESKTOP\${APP}.lnk"
  Delete "$SMPROGRAMS\${APP}.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNKEY}"
  ; 使用记录（%APPDATA%\一事一毕中控）保留，重新安装后还在
SectionEnd

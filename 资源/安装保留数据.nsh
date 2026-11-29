; 安装目录默认使用中文产品名，不再沿用 ASCII 包名 xiaom-desktop。
; 同时把安装信息写到一个稳定的新注册表键，避免旧版本的 InstallLocation
; 把安装模式页的默认目录强行改回旧路径；旧版本卸载仍按旧 UNINSTALL 键识别。
!ifdef INSTALL_REGISTRY_KEY
  !undef INSTALL_REGISTRY_KEY
!endif
!define INSTALL_REGISTRY_KEY "Software\ShenShi"

!ifndef BUILD_UNINSTALLER
  !ifdef APP_FILENAME
    !undef APP_FILENAME
  !endif
  !define APP_FILENAME "神识"
!endif

!ifndef BUILD_UNINSTALLER
Var /GLOBAL XM_OLD_INSTALL_DIR

; 全新安装时注册表为空，electron-builder 默认的 per-user 目录探测会调用
; SHGetKnownFolderPath，在本机 NSIS 下触发 0xC0000005。安装前先写入中文默认目录，
; 让初始化走注册表分支，避开该崩溃点；有旧安装时保持原路径不变。
!macro preInit
  ReadRegStr $R0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $R0 == ""
    WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$LOCALAPPDATA\Programs\神识"
  ${EndIf}
!macroend

; Remember the previous installation path before electron-builder removes the old version.
!macro customInit
  ; 后台执行器也是 神识.exe，不先结束会锁住安装目录里的 exe，导致覆盖安装失败。
  nsExec::ExecToLog 'taskkill /F /IM 神识.exe'
  Sleep 800
  StrCpy $XM_OLD_INSTALL_DIR ""
  ReadRegStr $R0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $R0 == ""
    ReadRegStr $R0 HKCU "Software\8d3800ab-e8a3-578a-bdf9-eec6303c8c95" InstallLocation
  ${EndIf}
  StrCpy $XM_OLD_INSTALL_DIR "$R0"
  ; 安装模式页稍后还会重设 $INSTDIR；这里先给出中文默认值。
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\神识"
  ; 静默安装（/S）不会经过安装模式页和目录页：
  ; 有旧安装时覆盖旧目录，避免自动更新装出第二份；
  ; 显式传入 /D=... 时仍以调用方指定目录为准。
  ${If} ${Silent}
    ${StdUtils.GetParameter} $R1 "D" ""
    ${If} $R1 != ""
      StrCpy $INSTDIR "$R1"
    ${ElseIf} $XM_OLD_INSTALL_DIR != ""
      StrCpy $INSTDIR "$XM_OLD_INSTALL_DIR"
    ${EndIf}
  ${EndIf}
!macroend

; If the user chooses a different install directory, carry the old local data over
; before the new app starts, so an upgrade never looks like a fresh empty install.
!macro customInstall
  ${If} $XM_OLD_INSTALL_DIR != ""
  ${AndIf} $XM_OLD_INSTALL_DIR != $INSTDIR
  ${AndIf} ${FileExists} "$XM_OLD_INSTALL_DIR\设置\*.*"
    CreateDirectory "$INSTDIR\设置"
    nsExec::ExecToLog 'xcopy /E /I /H /Y "$XM_OLD_INSTALL_DIR\设置" "$INSTDIR\设置"'
    Pop $0
    ${If} $0 != "0"
      MessageBox MB_ICONSTOP "旧版数据迁移失败，已停止安装以保护数据。原数据仍在：$XM_OLD_INSTALL_DIR\设置"
      Abort
    ${EndIf}
  ${EndIf}

  ${If} $XM_OLD_INSTALL_DIR != ""
  ${AndIf} $XM_OLD_INSTALL_DIR != $INSTDIR
  ${AndIf} ${FileExists} "$XM_OLD_INSTALL_DIR\数据位置.json"
    CopyFiles /SILENT "$XM_OLD_INSTALL_DIR\数据位置.json" "$INSTDIR\数据位置.json"
    ${IfNot} ${FileExists} "$INSTDIR\数据位置.json"
      MessageBox MB_ICONSTOP "数据位置文件迁移失败，已停止安装以保护数据。原文件仍在：$XM_OLD_INSTALL_DIR\数据位置.json"
      Abort
    ${EndIf}
  ${EndIf}
!macroend
!endif

!macro customRemoveFiles
  ; 卸载/覆盖前先结束前台与常驻后台的 神识.exe，释放安装目录文件句柄。
  nsExec::ExecToLog 'taskkill /F /IM 神识.exe'
  Sleep 800
  ; Keep the unified data folder and the data-location file during uninstall/update.
  ; Only use $R0-$R2: customRemoveFiles is also compiled into the installer, and extra
  ; registers can break the installer's own state.
  StrCpy $R0 "$INSTDIR\设置"
  StrCpy $R1 "$INSTDIR\..\小M数据保留"
  StrCpy $R2 "$INSTDIR\数据位置.json"

  ; An existing staging folder may be the only copy left after an interrupted uninstall.
  ; Never delete it; stop so the user can recover it manually.
  IfFileExists "$R1\*.*" 0 stagingReady
    MessageBox MB_ICONSTOP "发现上次未恢复的神识数据保留目录：$R1。为避免覆盖数据，已停止卸载，请先手动处理该目录。"
    Abort
  stagingReady:
  CreateDirectory "$R1"

  IfFileExists "$R0\*.*" 0 noData
    ClearErrors
    Rename "$R0" "$R1\设置"
    IfErrors 0 dataMoved
      nsExec::ExecToLog 'xcopy /E /I /H /Y "$R0" "$R1\设置"'
      Pop $0
      StrCmp $0 "0" 0 copyFailed
      RMDir /r "$R0"
      Goto dataMoved
    copyFailed:
      MessageBox MB_ICONSTOP "神识 数据复制失败，已停止卸载以保护数据。请关闭占用文件的程序后重试。"
      Abort
  dataMoved:
  noData:

  IfFileExists "$R2" 0 noLocator
    CopyFiles /SILENT "$R2" "$R1\数据位置.json"
    IfFileExists "$R1\数据位置.json" 0 locatorFailed
    Delete "$R2"
    Goto noLocator
  locatorFailed:
    MessageBox MB_ICONSTOP "神识 数据位置文件复制失败，已停止卸载以保护数据。"
    Abort
  noLocator:

  RMDir /r $INSTDIR
  CreateDirectory $INSTDIR

  IfFileExists "$R1\设置\*.*" 0 noRestoreData
    ClearErrors
    Rename "$R1\设置" "$INSTDIR\设置"
    IfErrors 0 dataRestored
      nsExec::ExecToLog 'xcopy /E /I /H /Y "$R1\设置" "$INSTDIR\设置"'
      Pop $0
      StrCmp $0 "0" 0 restoreFailed
      IfFileExists "$INSTDIR\设置\*.*" 0 restoreFailed
      RMDir /r "$R1\设置"
  dataRestored:
    Goto restoreLocator
  restoreFailed:
    MessageBox MB_ICONSTOP "神识 数据恢复失败，数据仍保留在 $R1，请手动恢复。"
  noRestoreData:
  restoreLocator:

  IfFileExists "$R1\数据位置.json" 0 cleanupStaging
    CopyFiles /SILENT "$R1\数据位置.json" "$INSTDIR\数据位置.json"
  cleanupStaging:
  ; If data still remains in staging, restore failed: keep it.
  IfFileExists "$R1\设置\*.*" 0 removeStaging
    Goto keepStaging
  removeStaging:
    Delete "$R1\数据位置.json"
    RMDir /r "$R1"
  keepStaging:
!macroend

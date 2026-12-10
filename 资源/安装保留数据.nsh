; 安装目录默认使用中文产品名，不再沿用 ASCII 包名 xiaom-desktop。
; 同时把安装信息写到一个稳定的新注册表键，避免旧版本的 InstallLocation
; 把安装模式页的默认目录强行改回旧路径；旧版本卸载仍按旧 UNINSTALL 键识别。
!ifdef INSTALL_REGISTRY_KEY
  !undef INSTALL_REGISTRY_KEY
!endif
!define INSTALL_REGISTRY_KEY "Software\ShenShi"

; 迁移目录时不能用 xcopy 递归跟随 junction（例如
; 设置\数据\进化\源码副本\当前\node_modules 指向源码目录），否则会复制整个
; node_modules，甚至因重解析点循环而中止安装。robocopy /XJ 会跳过 junction，
; 并且返回码 0-7 都表示成功（8 及以上才是失败）。
!macro XM_CopyTree XM_SOURCE XM_DEST XM_ERROR
  nsExec::ExecToLog '"$SYSDIR\robocopy.exe" "${XM_SOURCE}" "${XM_DEST}" /E /XJ /R:1 /W:1 /NFL /NDL /NJH /NJS /NP'
  Pop $0
  ${If} $0 >= 8
    MessageBox MB_ICONSTOP "${XM_ERROR}"
    Abort
  ${EndIf}
!macroend

; 升级迁移旧数据时，单个文件被占用不应让整个安装失败。
; 先复制到临时目录，失败就丢弃临时副本并保留旧数据；新安装使用空设置启动，
; 不把半份数据库当成可用数据。
!macro XM_CopyTreeBestEffort XM_SOURCE XM_DEST XM_ERROR
  nsExec::ExecToLog '"$SYSDIR\robocopy.exe" "${XM_SOURCE}" "${XM_DEST}" /E /XJ /R:0 /W:0 /NFL /NDL /NJH /NJS /NP'
  Pop $0
  ${If} $0 >= 8
    DetailPrint "${XM_ERROR}"
  ${EndIf}
!macroend

!ifndef BUILD_UNINSTALLER
  !ifdef APP_FILENAME
    !undef APP_FILENAME
  !endif
  !define APP_FILENAME "神识"
!endif

; 卸载器与覆盖安装共用 customRemoveFiles；默认保留数据，只有用户在卸载器里明确选择“是”才删除
; 只在卸载器编译时声明：安装器不会插入这段逻辑，声明在安装器里会触发“变量未使用”警告。
!ifdef BUILD_UNINSTALLER
  Var /GLOBAL XM_DELETE_USER_DATA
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
  ; /T 连同网关、Python、语音等子进程一起结束，避免 resources 下的文件被占用。
  nsExec::ExecToLog 'taskkill /F /T /IM 神识.exe'
  nsExec::ExecToLog 'taskkill /F /T /IM xiaom-gateway.exe'
  nsExec::ExecToLog 'taskkill /F /T /IM llama-server.exe'
  nsExec::ExecToLog 'taskkill /F /T /IM whisper-cli.exe'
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
  ; 把真实安装目录写回稳定注册表键。preInit 只写默认目录，用户改到别处或
  ; 静默安装用 /D= 指定目录后，下一次覆盖安装必须能读回同一个路径。
  WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$INSTDIR"

  ${If} $XM_OLD_INSTALL_DIR != ""
  ${AndIf} $XM_OLD_INSTALL_DIR != $INSTDIR
  ${AndIf} ${FileExists} "$XM_OLD_INSTALL_DIR\设置\*.*"
    ; 缓存是可重建数据，升级跨目录迁移时不复制 Chromium 缓存，避免大目录拖慢安装或文件占用导致失败
    RMDir /r "$XM_OLD_INSTALL_DIR\设置\缓存"
    StrCpy $R3 "$INSTDIR\设置.迁移中"
    RMDir /r "$R3"
    CreateDirectory "$R3"
    !insertmacro XM_CopyTreeBestEffort "$XM_OLD_INSTALL_DIR\设置" "$R3" "旧版数据迁移未完成，安装继续；旧数据仍保留：$XM_OLD_INSTALL_DIR\设置"
    ${If} $0 >= 8
      RMDir /r "$R3"
      DetailPrint "旧数据迁移失败，已丢弃临时副本；新安装将使用空设置。旧数据仍在：$XM_OLD_INSTALL_DIR\设置"
    ${Else}
      RMDir /r "$INSTDIR\设置"
      Rename "$R3" "$INSTDIR\设置"
    ${EndIf}
  ${EndIf}

  ${If} $XM_OLD_INSTALL_DIR != ""
  ${AndIf} $XM_OLD_INSTALL_DIR != $INSTDIR
  ${AndIf} ${FileExists} "$XM_OLD_INSTALL_DIR\数据位置.json"
    CopyFiles /SILENT "$XM_OLD_INSTALL_DIR\数据位置.json" "$INSTDIR\数据位置.json"
    ${IfNot} ${FileExists} "$INSTDIR\数据位置.json"
      DetailPrint "数据位置文件迁移失败，安装继续；原文件仍在：$XM_OLD_INSTALL_DIR\数据位置.json"
    ${EndIf}
  ${EndIf}

  ; 安装包内置的是应用根本身，自治入口由启动器接管。
  ; electron-builder 已创建默认快捷方式，这里覆盖为启动器，保证首次安装也走
  ; “校验指针 → 启动 → 观察期 → 自动回滚”链路，而不是绕过发布层直接开 app。
  ${If} ${FileExists} "$INSTDIR\发布包\自治\神识启动器.exe"
    StrCpy $appExe "$INSTDIR\发布包\自治\神识启动器.exe"
    StrCpy $launchLink "$INSTDIR\发布包\自治\神识启动器.exe"
    ${If} $newStartMenuLink != ""
      CreateShortCut "$newStartMenuLink" "$INSTDIR\发布包\自治\神识启动器.exe" "" "$INSTDIR\发布包\自治\神识启动器.exe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
    ${EndIf}
    ${IfNot} ${isNoDesktopShortcut}
      CreateShortCut "$newDesktopLink" "$INSTDIR\发布包\自治\神识启动器.exe" "" "$INSTDIR\发布包\自治\神识启动器.exe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
    ${EndIf}
  ${EndIf}
  ; 能走到这里说明安装主体与快捷方式已完成；静默安装时 nsExec 的返回码
  ; 会被 NSIS 当成安装器退出码，显式归零，避免 CI 把成功安装判成失败。
  SetErrorLevel 0
!macroend
!endif

; 只在真正卸载时询问；覆盖安装/静默卸载保持默认保留数据，避免更新时误删。
; 自定义数据位置（安装目录外的数据根）不会被 NSIS 自动删除，提示里明确告知用户。
!macro customUnInstall
  StrCpy $XM_DELETE_USER_DATA "0"
  ${IfNot} ${isUpdated}
  ${AndIfNot} ${Silent}
    MessageBox MB_YESNOCANCEL|MB_ICONQUESTION "卸载神识前，是否同时删除用户数据？$\r$\n$\r$\n选择「是」：删除软件目录内的设置、对话、知识库、索引与缓存，以及系统用户目录下的旧缓存。$\r$\n选择「否」：保留用户数据，方便以后重装恢复。$\r$\n选择「取消」：退出卸载。$\r$\n$\r$\n如果你曾把数据位置改到其他文件夹，那个文件夹不会被自动删除，请卸载后手动处理。" IDYES xmDeleteUserData IDNO xmKeepUserData
    Abort
  xmDeleteUserData:
    StrCpy $XM_DELETE_USER_DATA "1"
    Goto xmUninstallChoiceDone
  xmKeepUserData:
    StrCpy $XM_DELETE_USER_DATA "0"
  xmUninstallChoiceDone:
  ${EndIf}
!macroend

!macro customRemoveFiles
  ; 卸载/覆盖前先结束前台与常驻后台的 神识.exe，释放安装目录文件句柄。
  ; 网关、Python 与本地模型运行时是独立进程，只杀 神识.exe 会留下它们锁住 resources。
  nsExec::ExecToLog 'taskkill /F /T /IM 神识.exe'
  nsExec::ExecToLog 'taskkill /F /T /IM xiaom-gateway.exe'
  nsExec::ExecToLog 'taskkill /F /T /IM llama-server.exe'
  nsExec::ExecToLog 'taskkill /F /T /IM whisper-cli.exe'
  Sleep 800

  ; 用户在卸载器里明确选择删除用户数据：直接清理，不再走 staging 保留流程。
  ; 安装目录外的自定义数据根不在这里处理，卸载提示已告知用户手动删除。
  ${If} $XM_DELETE_USER_DATA == "1"
    RMDir /r "$INSTDIR\设置"
    RMDir /r "$INSTDIR\知识库"
    Delete "$INSTDIR\数据位置.json"
    RMDir /r "$APPDATA\神识"
    ; Electron 实际 userData 目录取 package.json 的 name（xiaom-desktop），
    ; 旧版/改名前的缓存也可能落在中文目录，两处都清，避免“删了还有残留”。
    RMDir /r "$APPDATA\xiaom-desktop"
    RMDir /r "$INSTDIR"
    CreateDirectory "$INSTDIR"
    Goto xmRemoveDone
  ${EndIf}

  ; Keep the unified data folder and the data-location file during uninstall/update.
  ; Only use $R0-$R2: customRemoveFiles is also compiled into the installer, and extra
  ; registers can break the installer's own state.
  StrCpy $R0 "$INSTDIR\设置"
  StrCpy $R1 "$INSTDIR\..\小M数据保留"
  StrCpy $R2 "$INSTDIR\数据位置.json"

  ; 缓存可重建；先删掉安装目录内的 Chromium 缓存，避免升级/卸载时因文件占用卡住数据目录搬迁
  RMDir /r "$R0\缓存"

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
      !insertmacro XM_CopyTree "$R0" "$R1\设置" "神识 数据复制失败，已停止卸载以保护数据。请关闭占用文件的程序后重试。"
      RMDir /r "$R0"
      Goto dataMoved
  dataMoved:
  noData:

  ; 默认知识库现在位于安装目录\知识库；覆盖安装/保留数据卸载时必须一起搬走，
  ; 否则下面的 RMDir /r $INSTDIR 会把知识库文档直接删掉。
  StrCpy $R0 "$INSTDIR\知识库"
  IfFileExists "$R0\*.*" 0 noKnowledge
    ClearErrors
    Rename "$R0" "$R1\知识库"
    IfErrors 0 knowledgeMoved
      !insertmacro XM_CopyTree "$R0" "$R1\知识库" "神识 知识库数据复制失败，已停止卸载以保护数据。请关闭占用文件的程序后重试。"
      RMDir /r "$R0"
      Goto knowledgeMoved
  knowledgeMoved:
  noKnowledge:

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
      !insertmacro XM_CopyTree "$R1\设置" "$INSTDIR\设置" "神识 数据恢复失败，数据仍保留在 $R1，请手动恢复。"
      IfFileExists "$INSTDIR\设置\*.*" 0 restoreFailed
      RMDir /r "$R1\设置"
  dataRestored:
    Goto restoreKnowledge
  restoreFailed:
    MessageBox MB_ICONSTOP "神识 数据恢复失败，数据仍保留在 $R1，请手动恢复。"
  noRestoreData:
  restoreKnowledge:
    IfFileExists "$R1\知识库\*.*" 0 noRestoreKnowledge
      ClearErrors
      Rename "$R1\知识库" "$INSTDIR\知识库"
      IfErrors 0 knowledgeRestored
        !insertmacro XM_CopyTree "$R1\知识库" "$INSTDIR\知识库" "神识 知识库恢复失败，数据仍保留在 $R1，请手动恢复。"
        IfFileExists "$INSTDIR\知识库\*.*" 0 knowledgeRestoreFailed
        RMDir /r "$R1\知识库"
    knowledgeRestored:
      Goto restoreLocator
    knowledgeRestoreFailed:
      MessageBox MB_ICONSTOP "神识 知识库恢复失败，数据仍保留在 $R1，请手动恢复。"
  noRestoreKnowledge:
  restoreLocator:

  IfFileExists "$R1\数据位置.json" 0 cleanupStaging
    CopyFiles /SILENT "$R1\数据位置.json" "$INSTDIR\数据位置.json"
  cleanupStaging:
  ; If data still remains in staging, restore failed: keep it.
  IfFileExists "$R1\设置\*.*" 0 checkKnowledgeStaging
    Goto keepStaging
  checkKnowledgeStaging:
  IfFileExists "$R1\知识库\*.*" 0 removeStaging
    Goto keepStaging
  removeStaging:
    Delete "$R1\数据位置.json"
    RMDir /r "$R1"
  keepStaging:
  xmRemoveDone:
!macroend

; 安装目录默认使用中文产品名，不再沿用 ASCII 包名 xiaom-desktop。
; 同时把安装信息写到一个稳定的新注册表键，避免旧版本的 InstallLocation
; 把安装模式页的默认目录强行改回旧路径；旧版本卸载仍按旧 UNINSTALL 键识别。
!ifdef INSTALL_REGISTRY_KEY
  !undef INSTALL_REGISTRY_KEY
!endif
!define INSTALL_REGISTRY_KEY "Software\ShenShi"
; 卸载后安装信息会被清掉，保留数据目录另存一个稳定键，供默认目录重装时找回。
!define PRESERVE_REG_KEY "Software\ShenShiPreserve"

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

; 卸载器与覆盖安装共用 customRemoveFiles；默认保留数据，只有用户明确选择删除才清理
; 只在卸载器编译时声明：安装器不会插入这段逻辑，声明在安装器里会触发“变量未使用”警告。
!ifdef BUILD_UNINSTALLER
  Var /GLOBAL XM_DELETE_USER_DATA

  ; 在 un.onInit 阶段、进度页出现之前询问，避免 MessageBox 被“正在解除安装”
  ; 页面盖住，用户只看到一个永远不动的进度条。
  !macro customUnInit
    StrCpy $XM_DELETE_USER_DATA "0"
    ${IfNot} ${isUpdated}
    ${AndIfNot} ${Silent}
      MessageBox MB_YESNOCANCEL|MB_ICONQUESTION|MB_TOPMOST|MB_SETFOREGROUND "卸载神识前，是否同时删除用户数据？$\r$\n$\r$\n选择「是」：删除软件目录内的设置、对话、知识库、索引与缓存，以及系统用户目录下的旧缓存。$\r$\n选择「否」（推荐）：把设置和知识库备份到安装目录旁边的“神识数据保留”文件夹，安装目录会被彻底删除；重新安装时自动恢复。$\r$\n选择「取消」：退出卸载。$\r$\n$\r$\n如果你曾把数据位置改到其他文件夹，那个文件夹不会被自动删除，请卸载后手动处理。" IDYES xmDeleteUserData IDNO xmKeepUserData
      Abort
    xmDeleteUserData:
      StrCpy $XM_DELETE_USER_DATA "1"
      Goto xmUninstallChoiceDone
    xmKeepUserData:
      StrCpy $XM_DELETE_USER_DATA "0"
    xmUninstallChoiceDone:
    ${EndIf}
  !macroend
!endif

!ifndef BUILD_UNINSTALLER
Var /GLOBAL XM_OLD_INSTALL_DIR
Var /GLOBAL XM_PRESERVE_DIR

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
  ; 上一次“保留数据卸载”留下的目录可能不在本次安装目录旁边（例如卸载后
  ; 默认装到 LOCALAPPDATA），用稳定键找回，避免用户重装后看到空数据。
  StrCpy $XM_PRESERVE_DIR ""
  ReadRegStr $R0 HKCU "${PRESERVE_REG_KEY}" "DataDir"
  StrCpy $XM_PRESERVE_DIR "$R0"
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

  ; 上次“保留数据卸载”会把数据放在安装目录旁边的“神识数据保留”。全新安装到
  ; 同一位置时恢复；如果安装目录已经有设置（覆盖安装/用户已有数据），绝不覆盖。
  StrCpy $R4 "$INSTDIR\..\神识数据保留"
  ${If} $XM_PRESERVE_DIR != ""
  ${AndIf} ${FileExists} "$XM_PRESERVE_DIR\设置\*.*"
    StrCpy $R4 "$XM_PRESERVE_DIR"
  ${EndIf}
  ${If} ${FileExists} "$R4\设置\*.*"
  ${AndIfNot} ${FileExists} "$INSTDIR\设置\*.*"
    ClearErrors
    Rename "$R4\设置" "$INSTDIR\设置"
    IfErrors 0 dataRestored
      !insertmacro XM_CopyTreeBestEffort "$R4\设置" "$INSTDIR\设置" "保留数据恢复未完成，安装继续；备份仍在：$R4\设置"
      ${If} $0 < 8
        RMDir /r "$R4\设置"
      ${EndIf}
  dataRestored:
  ${EndIf}
  ${If} ${FileExists} "$R4\知识库\*.*"
  ${AndIfNot} ${FileExists} "$INSTDIR\知识库\*.*"
    ClearErrors
    Rename "$R4\知识库" "$INSTDIR\知识库"
    IfErrors 0 knowledgeRestored
      !insertmacro XM_CopyTreeBestEffort "$R4\知识库" "$INSTDIR\知识库" "保留知识库恢复未完成，安装继续；备份仍在：$R4\知识库"
      ${If} $0 < 8
        RMDir /r "$R4\知识库"
      ${EndIf}
  knowledgeRestored:
  ${EndIf}
  ${If} ${FileExists} "$R4\数据位置.json"
  ${AndIfNot} ${FileExists} "$INSTDIR\数据位置.json"
    CopyFiles /SILENT "$R4\数据位置.json" "$INSTDIR\数据位置.json"
    ${If} ${FileExists} "$INSTDIR\数据位置.json"
      Delete "$R4\数据位置.json"
    ${EndIf}
  ${EndIf}
  RMDir "$R4"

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
      CreateShortCut "$newStartMenuLink" "$INSTDIR\发布包\自治\神识启动器.exe" "" "$INSTDIR\神识.exe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
    ${EndIf}
    ${IfNot} ${isNoDesktopShortcut}
      CreateShortCut "$newDesktopLink" "$INSTDIR\发布包\自治\神识启动器.exe" "" "$INSTDIR\神识.exe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
    ${EndIf}
  ${EndIf}
  ; 能走到这里说明安装主体与快捷方式已完成；静默安装时 nsExec 的返回码
  ; 会被 NSIS 当成安装器退出码，显式归零，避免 CI 把成功安装判成失败。
  SetErrorLevel 0
!macroend
!endif

; customUnInit 已在进度页之前完成询问并写入 XM_DELETE_USER_DATA，
; 这里不再弹第二个 MessageBox（覆盖安装/静默卸载默认保留数据）。
!macro customUnInstall
!macroend

; 结束安装目录内的所有进程。只按映像名杀会漏掉 python/node，也可能误杀
; 用户自己的同名进程，所以先用 taskkill 结束已知主进程，再按可执行文件路径
; 清理安装目录内的残留子进程。
!macro XM_KillInstalledProcesses
  nsExec::ExecToLog 'taskkill /F /T /IM 神识.exe'
  nsExec::ExecToLog 'taskkill /F /T /IM xiaom-gateway.exe'
  nsExec::ExecToLog 'taskkill /F /T /IM llama-server.exe'
  nsExec::ExecToLog 'taskkill /F /T /IM whisper-cli.exe'
  nsExec::ExecToLog "powershell -NoProfile -ExecutionPolicy Bypass -Command \"Get-Process -ErrorAction SilentlyContinue | Where-Object { $$_.Path -like '$INSTDIR*' } | Stop-Process -Force -ErrorAction SilentlyContinue\""
  Sleep 1200
  ; 第一次结束时可能还有子进程在退出，再补一刀并短暂等待。
  nsExec::ExecToLog 'taskkill /F /T /IM 神识.exe'
  nsExec::ExecToLog 'taskkill /F /T /IM xiaom-gateway.exe'
  Sleep 600
!macroend

; 普通目录删除：cmd 的 rd /s /q 避免 NSIS RMDir /r 走 Shell 删除时弹出
; 回收站进度、被占用文件卡在 99% 或留下半截目录。
!macro XM_RemoveTree XM_PATH
  nsExec::ExecToLog 'cmd /c rd /s /q "${XM_PATH}"'
  Sleep 300
  ${If} ${FileExists} "${XM_PATH}\*.*"
    Sleep 1200
    nsExec::ExecToLog 'cmd /c rd /s /q "${XM_PATH}"'
  ${EndIf}
!macroend

; 带 AppContainer ACL 的数据目录删除：Chromium 的 设置\缓存\Cache\Cache_Data
; 等目录会被渲染进程加上专有 ACL，普通 rd 会 Access denied。先 takeown 并
; 给当前用户显式授予完全控制（不能用 icacls /reset，实测会把目录 ACL 清空），
; 再删除。只对 设置/知识库 使用，不要对安装根目录用。
!macro XM_RemoveDataTree XM_PATH
  ${If} ${FileExists} "${XM_PATH}\*.*"
    nsExec::ExecToLog 'cmd /c rd /s /q "${XM_PATH}"'
    Sleep 300
    ${If} ${FileExists} "${XM_PATH}\*.*"
      nsExec::ExecToLog 'takeown /f "${XM_PATH}" /r /d y'
      nsExec::ExecToLog 'cmd /c icacls "${XM_PATH}" /grant "%USERNAME%:(OI)(CI)F" /t /c /q'
      nsExec::ExecToLog 'cmd /c rd /s /q "${XM_PATH}"'
      Sleep 800
    ${EndIf}
  ${EndIf}
!macroend

!macro customRemoveFiles
  ; 覆盖安装时不要把数据搬到备份目录：旧版卸载器若因文件占用/权限导致
  ; robocopy 返回 8，会直接 Abort，把整个更新卡死在“数据备份失败”。
  ; 更新场景保留安装目录，由新安装器直接覆盖文件，数据原地保留。
  ${If} ${isUpdated}
    Goto xmRemoveDone
  ${EndIf}

  ; un.onInit 会 SetOutPath $INSTDIR，当前目录会锁住安装目录根，导致
  ; rd 删完文件却无法删除空目录。先切到 TEMP 再删。
  SetOutPath "$TEMP"
  !insertmacro XM_KillInstalledProcesses

  ; 用户在卸载器里明确选择删除用户数据：直接清理，不再走备份流程。
  ; 安装目录外的自定义数据根不在这里处理，卸载提示已告知用户手动删除。
  ${If} $XM_DELETE_USER_DATA == "1"
    ; 先单独清理数据目录：设置\缓存 下有 AppContainer ACL，需要 takeown。
    !insertmacro XM_RemoveDataTree "$INSTDIR\设置"
    !insertmacro XM_RemoveDataTree "$INSTDIR\知识库"
    !insertmacro XM_RemoveTree "$INSTDIR"
    ; 旧版本/上一次卸载可能留下的数据备份也一并清掉，避免重装时又被恢复回来。
    !insertmacro XM_RemoveDataTree "$LOCALAPPDATA\神识数据保留"
    !insertmacro XM_RemoveDataTree "$INSTDIR\..\神识数据保留"
    DeleteRegKey HKCU "${PRESERVE_REG_KEY}"
    !insertmacro XM_RemoveDataTree "$APPDATA\神识"
    ; Electron 实际 userData 目录取 package.json 的 name（xiaom-desktop），
    ; 旧版/改名前的缓存也可能落在中文目录，两处都清，避免“删了还有残留”。
    !insertmacro XM_RemoveDataTree "$APPDATA\xiaom-desktop"
    ${If} ${FileExists} "$INSTDIR\*.*"
      MessageBox MB_ICONSTOP "神识 安装目录删除未完成，仍有文件被占用或被权限保护。请重启电脑后重新运行卸载程序。"
      Abort
    ${EndIf}
    Goto xmRemoveDone
  ${EndIf}

  ; 保留数据卸载：把 设置/知识库 移到安装目录旁边的固定备份目录，再彻底删除
  ; 安装目录。同一分区内用 Rename 移动，速度是瞬间的，也不会像 robocopy
  ; 那样因 Chromium 缓存里的长路径/占用文件返回 8 而把卸载卡死。
  StrCpy $R1 "$INSTDIR\..\神识数据保留"
  CreateDirectory "$R1"

  ${If} ${FileExists} "$R1\设置\*.*"
    MessageBox MB_ICONSTOP "发现上次保留的数据：$R1\设置。为避免覆盖，已停止卸载，请先手动处理该目录。"
    Abort
  ${EndIf}
  ${If} ${FileExists} "$R1\知识库\*.*"
    MessageBox MB_ICONSTOP "发现上次保留的知识库：$R1\知识库。为避免覆盖，已停止卸载，请先手动处理该目录。"
    Abort
  ${EndIf}

  ${If} ${FileExists} "$INSTDIR\设置\*.*"
    ClearErrors
    Rename "$INSTDIR\设置" "$R1\设置"
    IfErrors 0 dataMoved
      ; 刚退出的子进程可能还握着句柄，结束一次后再重试。
      !insertmacro XM_KillInstalledProcesses
      ClearErrors
      Rename "$INSTDIR\设置" "$R1\设置"
      IfErrors 0 dataMoved
        MessageBox MB_ICONSTOP "神识 数据移动失败，已停止卸载以保护数据。请关闭占用文件的程序后重试。"
        Abort
  dataMoved:
  ${EndIf}

  ${If} ${FileExists} "$INSTDIR\知识库\*.*"
    ClearErrors
    Rename "$INSTDIR\知识库" "$R1\知识库"
    IfErrors 0 knowledgeMoved
      !insertmacro XM_KillInstalledProcesses
      ClearErrors
      Rename "$INSTDIR\知识库" "$R1\知识库"
      IfErrors 0 knowledgeMoved
        MessageBox MB_ICONSTOP "神识 知识库移动失败，已停止卸载以保护数据。请关闭占用文件的程序后重试。"
        Abort
  knowledgeMoved:
  ${EndIf}

  ${If} ${FileExists} "$INSTDIR\数据位置.json"
    CopyFiles /SILENT "$INSTDIR\数据位置.json" "$R1\数据位置.json"
    ${IfNot} ${FileExists} "$R1\数据位置.json"
      MessageBox MB_ICONSTOP "神识 数据位置文件备份失败，已停止卸载以保护数据。"
      Abort
    ${EndIf}
  ${EndIf}

  ; 记录保留目录，卸载器随后会删掉安装信息；默认目录重装时靠这个键找回。
  WriteRegStr HKCU "${PRESERVE_REG_KEY}" "DataDir" "$R1"

  ; 删除安装目录本身。若仍有文件被占用，rd 会失败；再结束一次进程后重试，
  ; 仍失败就明确报错，避免卸载器“显示完成但软件还在”。
  !insertmacro XM_RemoveTree "$INSTDIR"
  ${If} ${FileExists} "$INSTDIR\神识.exe"
    !insertmacro XM_KillInstalledProcesses
    !insertmacro XM_RemoveTree "$INSTDIR"
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\神识.exe"
    MessageBox MB_ICONSTOP "神识 安装目录仍有文件被占用，卸载未完成。请重启电脑后重新运行卸载程序。"
    Abort
  ${EndIf}

  xmRemoveDone:
!macroend

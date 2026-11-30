import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, Menu, nativeTheme, shell, Tray, globalShortcut, Notification } from 'electron'
import { 初始化数据库, 关闭数据库 } from './数据层/数据库'
import { 准备数据根 } from './数据层/数据根'
import { 确保模型库 } from './数据层/模型配置仓库'
import { 收尾遗留任务 } from './数据层/任务仓库'
import { 初始化炼神任务 } from './数据层/炼神仓库'
import { 启动炼神调度, 停止炼神调度 } from './任务/炼神调度'
import { 启动连接器调度, 停止连接器调度 } from './连接器/服务'
import { 自动备份数据 } from './数据层/导出'
import { 注册IPC, 应用开放爪设置 } from './ipc'
import { 本地模型根目录, 同步仓库模型 } from './本地模型/管理器'
import { 读取设置 } from './数据层/设置仓库'
import { 启动自有网关, 停止自有网关 } from './自有网关/管理'
import { 绑定主窗口 } from './事件总线'
import { 打开设置窗口 } from './设置窗口'
import { 显示快速窗, 注册快速窗Ipc } from './快速窗'
import { 启动提醒调度, 停止提醒调度 } from './提醒/提醒调度'
import { 确保技能目录 } from './技能/技能库'
import { 启动进化调度, 停止进化调度, 启动检查更新 } from './进化/调度器'
import { 执行心跳 } from './进化/进化引擎'
import { 同步原生主题 } from './界面/原生主题'
import { 安装崩溃日志, 写崩溃日志 } from './诊断/诊断'
import { 修复后台心跳路径 } from './进化/后台心跳'
import { 转中文错误 } from '../共享/中文错误'
import { 启动时自动接入 } from './推理后端/索引'
import { 设置启动状态 } from './启动状态'
import { 启动模型保活, 停止模型保活 } from './本地模型/保活'
import { 读取接入向导快照 } from './本地模型/接入向导'
import { 停止兼容服务 as 停止推理兼容服务 } from './推理后端/服务'
import { 收尾遗留定时任务, 取定时任务, 定时列表 } from './定时/定时仓库'
import { 执行定时任务 } from './定时/定时执行器'
import { 启动定时调度 } from './定时/定时执行器'
import { 同步全部后台任务, 同步单条后台任务 } from './定时/Windows计划任务'
import { 确保常驻执行器 } from './定时/常驻执行器'
import { 启动炼神情报调度 } from './任务/炼神情报引擎'

const 是否开发 = !app.isPackaged
const 仅后台心跳 = process.argv.includes('--heartbeat-only')
const 后台守护 = process.argv.includes('--executor-daemon')
const 开机拉活 = process.argv.includes('--executor-launch')
if (后台守护) app.disableHardwareAcceleration()
const 后台任务id = (() => {
  const 位置 = process.argv.indexOf('--run-task')
  return 位置 >= 0 ? String(process.argv[位置 + 1] || '').trim() : ''
})()
const 仅后台任务 = Boolean(后台任务id)
let 主窗口: BrowserWindow | null = null
let 托盘: Tray | null = null
let 正在退出 = false
let 已提示托盘 = false
let 界面已就绪 = false
let 停止定时调度: (() => void) | null = null
let 停止情报调度: (() => void) | null = null

function 图标路径(): string {
  return path.join(app.getAppPath(), '资源', '图标.png')
}

/** 开发模式下只允许停留在 Vite 服务的同源地址，不能用 startsWith 放过 localhost.evil.com */
function 同源地址(甲: string, 乙: string): boolean {
  try {
    return new URL(甲).origin === new URL(乙).origin
  } catch {
    return false
  }
}

/** 从托盘恢复主窗口；窗口被真正销毁时重新创建 */
function 显示主窗口(): void {
  if (!主窗口 || 主窗口.isDestroyed()) {
    创建窗口()
    return
  }
  if (主窗口.isMinimized()) 主窗口.restore()
  主窗口.show()
  主窗口.focus()
}

/** 呼出主窗口并打开设置抽屉（OpenClaw 的 Ctrl+Alt+; 行为） */
function 打开设置界面(): void {
  显示主窗口()
  setTimeout(() => 打开设置窗口({ 页: '通用' }), 120)
}

/** 全局热键/托盘用：窗口已可见则隐藏，否则呼出并聚焦 */
function 切换主窗口(): void {
  if (!主窗口 || 主窗口.isDestroyed()) {
    创建窗口()
    return
  }
  if (主窗口.isVisible() && 主窗口.isFocused()) {
    主窗口.hide()
    return
  }
  显示主窗口()
}

/** 注册全局呼出热键；重复注册前先清空，避免热键残留 */
function 注册全局热键(): void {
  globalShortcut.unregisterAll()
  let 开启 = true
  try {
    开启 = Boolean(读取设置().开放爪.常规.全局热键)
  } catch {
    // 设置还未建库时保持默认呼出能力
  }
  if (!开启) return
  const 注册 = globalShortcut.register('Ctrl+Alt+Space', () => 切换主窗口())
  if (!注册) 写崩溃日志('全局热键注册失败', 'Ctrl+Alt+Space 可能被其他程序占用')
  // OpenClaw 兼容快捷键：语音入口和设置入口
  globalShortcut.register('Ctrl+Alt+Shift+V', () => {
    显示主窗口()
    const 窗口 = 主窗口
    if (!窗口 || 窗口.isDestroyed()) return
    setTimeout(() => {
      if (窗口.isDestroyed()) return
      void 窗口.webContents
        .executeJavaScript("window.dispatchEvent(new Event('神识:语音快捷键')); true", true)
        .catch(() => {})
    }, 320)
  })
  globalShortcut.register('Ctrl+Alt+;', () => 打开设置界面())
}

function 创建托盘(): void {
  if (托盘) return
  try {
    托盘 = new Tray(图标路径())
  } catch (错误) {
    写崩溃日志('托盘创建失败', 错误 instanceof Error ? 错误.message : String(错误))
    return
  }
  托盘.setToolTip('神识 · 本地 AI 助手')
  托盘.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开神识', click: 显示主窗口 },
      { label: '快速提问', click: 显示快速窗 },
      { label: '显示 / 隐藏（Ctrl+Alt+Space）', click: 切换主窗口 },
      { type: 'separator' },
      {
        label: '退出神识',
        click: () => {
          正在退出 = true
          app.quit()
        }
      }
    ])
  )
  托盘.on('click', 显示主窗口)
  托盘.on('double-click', 显示主窗口)
}

function 创建窗口(): void {
  界面已就绪 = false
  const 窗口 = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    show: false,
    title: '神识',
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: true,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    icon: 图标路径(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
      webSecurity: true
    }
  })
  窗口.setMenuBarVisibility(false)

  // 权限按设置页真实放行：麦克风、摄像头、位置、屏幕捕获、通知、剪贴板都与 OpenClaw 同构开关联动
  窗口.webContents.session.setPermissionRequestHandler((_内容, 权限, 回调, 详情) => {
    const 权限名: string = 权限
    const 设置 = 读取设置().开放爪
    const 细节 = (详情 ?? {}) as { mediaTypes?: string[] }
    if (权限名 === 'media') {
      const 类型 = 细节.mediaTypes ?? []
      const 要视频 = 类型.includes('video')
      const 要音频 = 类型.includes('audio')
      if (要视频) return 回调(Boolean(设置.权限.摄像头))
      if (要音频) return 回调(Boolean(设置.权限.麦克风))
      return 回调(Boolean(设置.权限.摄像头))
    }
    if (权限名 === 'geolocation') return 回调(Boolean(设置.权限.位置))
    if (权限名 === 'notifications') return 回调(Boolean(设置.常规.显示通知))
    if (权限名 === 'display-capture') return 回调(Boolean(设置.权限.屏幕捕获))
    if (权限名 === 'clipboard-read' || 权限名 === 'clipboard-sanitized-write') {
      return 回调(设置.沙盒.剪贴板 !== '禁止')
    }
    if (权限名 === 'fullscreen' || 权限名 === 'pointerLock') return 回调(true)
    return 回调(false)
  })
  窗口.webContents.session.setPermissionCheckHandler((_内容, 权限, _来源, 详情) => {
    const 权限名: string = 权限
    const 设置 = 读取设置().开放爪
    const 细节 = (详情 ?? {}) as { mediaType?: string }
    if (权限名 === 'media') {
      if (细节.mediaType === 'video') return Boolean(设置.权限.摄像头)
      if (细节.mediaType === 'audio') {
        return Boolean(设置.权限.麦克风)
      }
      return Boolean(设置.权限.摄像头)
    }
    if (权限名 === 'geolocation') return Boolean(设置.权限.位置)
    if (权限名 === 'notifications') return Boolean(设置.常规.显示通知)
    if (权限名 === 'display-capture') return Boolean(设置.权限.屏幕捕获)
    if (权限名 === 'clipboard-read' || 权限名 === 'clipboard-sanitized-write') {
      return 设置.沙盒.剪贴板 !== '禁止'
    }
    if (权限名 === 'fullscreen' || 权限名 === 'pointerLock') return true
    return false
  })
  窗口.webContents.on('will-attach-webview', (事件) => 事件.preventDefault())

  主窗口 = 窗口
  绑定主窗口(窗口)

  窗口.once('ready-to-show', () => {
    界面已就绪 = true
    窗口.show()
  })

  // 外链一律交给系统浏览器，避免在应用内打开未知页面
  窗口.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  窗口.webContents.on('will-navigate', (事件, url) => {
    // 只允许停留在应用自己的页面：开发模式限定为 Vite 地址，打包后限定为入口 index.html
    const 允许地址 = 是否开发 ? 进程地址() : pathToFileURL(path.join(app.getAppPath(), 'dist-renderer', 'index.html')).href
    const 允许停留 = 是否开发
      ? 同源地址(url, 允许地址)
      : url === 允许地址 || url.startsWith(`${允许地址}?`) || url.startsWith(`${允许地址}#`)
    if (允许停留) return
    事件.preventDefault()
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  })

  // 点窗口右上角关闭时不退出进程，只隐藏到系统托盘；托盘菜单「退出神识」或 app.quit 才真正退出。
  窗口.on('close', (事件) => {
    if (正在退出) return
    事件.preventDefault()
    窗口.hide()
    创建托盘()
    if (!已提示托盘 && process.platform === 'win32') {
      已提示托盘 = true
      try {
        托盘?.displayBalloon({ title: '神识 仍在后台运行', content: '需要时点系统托盘图标即可恢复窗口。' })
      } catch {
        // 部分系统不支持气泡通知，忽略即可
      }
    }
  })

  窗口.on('closed', () => {
    主窗口 = null
  })

  窗口.webContents.on('render-process-gone', (_事件, 详情) => {
    写崩溃日志('界面进程退出', `${详情.reason}（exitCode ${详情.exitCode}）`, { 窗口: String(窗口.id) })
    if (窗口.isDestroyed()) return
    void dialog.showMessageBox(窗口, {
      type: 'error',
      title: '界面进程异常',
      message: '界面进程已退出，可重新加载窗口恢复。',
      buttons: ['重新加载', '关闭']
    }).then((结果) => {
      if (结果.response === 0 && !窗口.isDestroyed()) 窗口.reload()
    })
  })

  const 开发地址 = process.env.VITE_DEV_SERVER_URL
  if (是否开发 && 开发地址) {
    void 窗口.loadURL(开发地址)
  } else {
    void 窗口.loadFile(path.join(app.getAppPath(), 'dist-renderer', 'index.html'))
  }
}

function 进程地址(): string {
  return process.env.VITE_DEV_SERVER_URL ?? 'file://'
}

const 单实例锁 = 后台守护 || 开机拉活 ? true : app.requestSingleInstanceLock()
if (!单实例锁) {
  app.quit()
} else {
  if (仅后台心跳 || 仅后台任务) {
    // 无窗口任务拿到锁后立刻释放，避免用户在任务运行的几十秒内打不开前台窗口。
    // 释放后若前台程序启动，SQLite 的 WAL 与忙等待会处理两边短暂的并发写入；
    // 前台调度看到 last_status=运行中 会跳过同一条任务。
    app.releaseSingleInstanceLock()
  }
  if (!后台守护) app.on('second-instance', () => {
    // 首次启动还没注册 IPC / 建数据库时，第二次启动不能抢先创建窗口
    if (!界面已就绪) return
    if (!主窗口) {
      创建窗口()
      return
    }
    显示主窗口()
  })

  app.whenReady().then(async () => {
    try {
      准备数据根()
      初始化数据库()
      确保模型库()
      if (!开机拉活 && !后台守护 && !仅后台任务) 收尾遗留任务()
      if (!仅后台心跳 && !仅后台任务 && !后台守护 && !开机拉活) 收尾遗留定时任务()
      初始化炼神任务()
      确保技能目录()
      安装崩溃日志()
      修复后台心跳路径()
    } catch (错误) {
      const 信息 = 转中文错误(错误)
      if (!仅后台心跳 && !仅后台任务 && !后台守护) dialog.showErrorBox('神识 启动失败', 信息)
      app.quit()
      return
    }

    // 首次启动就建好统一根目录；目录不可写不阻断主程序，设置页会给出错误并由用户改目录。
    try {
      本地模型根目录()
    } catch (错误) {
      写崩溃日志('创建本地模型目录失败', 错误 instanceof Error ? 错误.message : String(错误))
    }

    if (仅后台心跳) {      // 计划任务专用：不开窗口，跑一轮心跳就退出。若主程序已在前台运行，单实例锁会让本次直接退出。
      void 执行心跳('定时')
        .catch((错误) => 写崩溃日志('后台心跳失败', 错误 instanceof Error ? 错误.message : String(错误)))
        .finally(() => {
          关闭数据库()
          app.quit()
        })
      return
    }

    if (开机拉活) {
      // 登录时由 Windows 拉起：本进程只负责把轻量常驻执行器唤起来，然后立刻退出，不建窗口、不进托盘。
      const 结果 = await 确保常驻执行器()
      写崩溃日志('开机拉起常驻执行器', 结果.message)
      关闭数据库()
      app.quit()
      return
    }

    if (后台守护) {
      // 兼容旧的开机项参数：不再常驻完整 Chromium，只把轻量 Node 执行器唤起来就退出。
      const 结果 = await 确保常驻执行器()
      写崩溃日志('后台守护转轻量执行器', 结果.message)
      关闭数据库()
      app.quit()
      return
    }

    if (仅后台任务) {
      // 独立后台执行器：Windows 计划任务按单条任务的下次时间唤起本进程。
      // 这里不创建窗口，跑完这一条就把系统里的下一次登记刷新好，然后退出。
      写崩溃日志('后台任务启动', `id=${后台任务id} exe=${process.execPath}`)
      void (async () => {
        let 成功 = false
        let 已续登 = false
        try {
          const 网关 = await 启动自有网关().catch((错误) => {
            写崩溃日志('定时任务启动网关失败', 错误 instanceof Error ? 错误.message : String(错误))
            return { running: false, error: String(错误) }
          })
          if (!网关.running) 写崩溃日志('定时任务无网关', '网关未运行，按直连模型继续')
          写崩溃日志('后台任务执行', `id=${后台任务id} 网关=${网关.running ? 'running' : 'off'}`)
          const 结果 = await 执行定时任务(后台任务id, { 来源: '后台' })
          成功 = 结果.ok
          // 应用关闭时只有后台进程存在，这里补一条系统通知，任务失败/完成用户能立刻看见
          try {
            if (Notification.isSupported()) {
              const 任务 = 取定时任务(后台任务id)
              new Notification({
                title: `神识定时 · ${任务?.标题 || '任务'}${成功 ? '已完成' : '失败'}`,
                body: String(结果.message || '').replace(/\s+/g, ' ').slice(0, 220),
                silent: 成功
              }).show()
            }
          } catch (错误) {
            写崩溃日志('定时任务通知失败', 错误 instanceof Error ? 错误.message : String(错误))
          }
          const 续登 = await 同步单条后台任务(后台任务id)
          已续登 = 续登.ok
        } catch (错误) {
          写崩溃日志('后台定时任务失败', 错误 instanceof Error ? 错误.message : String(错误))
        } finally {
          // 即使执行/通知/续登抛出，也要把下一次系统任务补上；否则应用关闭时循环任务会断链。
          if (!已续登) {
            try {
              await 同步单条后台任务(后台任务id)
            } catch (错误) {
              写崩溃日志('后台任务续登失败', 错误 instanceof Error ? 错误.message : String(错误))
            }
          }
          try {
            await 停止自有网关()
          } catch {
            // 退出阶段停止网关失败不阻断
          }
          关闭数据库()
          app.exit(成功 ? 0 : 1)
        }
      })()
      return
    }

    注册IPC()
    Menu.setApplicationMenu(null)
    同步原生主题()
    nativeTheme.on('updated', () => 同步原生主题())
    创建窗口()
    设置启动状态('模型库同步', '主窗口已打开，正在同步仓库模型')
    // 模型库同步与网关拉起都放到窗口之后：首屏先可用，慢步骤在后台推进并把真实状态写进设置页
    void (async () => {
      let 同步错误 = ''
      try {
        await 同步仓库模型()
      } catch (错误) {
        同步错误 = 错误 instanceof Error ? 错误.message : String(错误)
        写崩溃日志('自动登记本地模型失败', 同步错误)
      }
      设置启动状态(
        '网关启动',
        同步错误 ? '模型库同步未完成，继续拉起自有网关' : '模型库同步完成，正在拉起自有网关',
        同步错误
      )
      let 网关错误 = ''
      try {
        const 状态 = await 启动自有网关()
        if (!状态.running) {
          网关错误 = 状态.error || '网关未运行'
          写崩溃日志('神识 自有网关启动失败', 网关错误)
        }
      } catch (错误) {
        网关错误 = 错误 instanceof Error ? 错误.message : String(错误)
        写崩溃日志('神识 自有网关启动异常', 网关错误)
      }
      const 错误 = [同步错误, 网关错误].filter(Boolean).join('；')
      设置启动状态(
        错误 ? '部分失败' : '就绪',
        错误 ? '主窗口可用；模型库或网关仍有失败，可在设置里查看并重试' : '主窗口、模型库与自有网关已就绪',
        错误
      )
      启动模型保活()
      void 启动时自动接入().catch((错误) => 写崩溃日志('推理后端自动接入失败', 错误 instanceof Error ? 错误.message : String(错误)))
      // 提前探测一次硬件与云端候选，模型接入向导打开时直接复用缓存，避免首屏等 llama --list-devices / 云端探测
      setTimeout(() => {
        try {
          void 读取接入向导快照(false)
            .catch((错误) => 写崩溃日志('预热门控快照失败', 错误 instanceof Error ? 错误.message : String(错误)))
        } catch {
          // 设置尚未准备好时忽略；向导打开会自行探测
        }
      }, 1500)
    })()
    创建托盘()
    注册全局热键()
    ;(app as unknown as NodeJS.EventEmitter).on('开放爪:重设热键', 注册全局热键)
    注册快速窗Ipc()
    启动提醒调度()
    启动炼神调度()
    启动进化调度()
    启动连接器调度()
    停止定时调度 = 启动定时调度()
    停止情报调度 = 启动炼神情报调度()
    setTimeout(() => {
      void 同步全部后台任务()
        .then((结果) => {
          if (!结果.ok && 结果.失败.length > 0) {
            写崩溃日志('定时任务登记未全部成功', 结果.失败.join('\n'))
          }
        })
        .catch((错误) => 写崩溃日志('同步定时任务失败', 错误 instanceof Error ? 错误.message : String(错误)))
    }, 2500)
    void 启动检查更新()

    // 每天首次启动在后台留一份快照，放到系统用户数据目录，部署或清理安装目录都带不走。
    setTimeout(() => {
      try {
        自动备份数据()
      } catch (错误) {
        写崩溃日志('启动自动备份失败', 错误 instanceof Error ? 错误.message : String(错误))
      }
    }, 30000)

    // 本地运行时：由保活调度按「常驻保留」和当前硬件按需加载，不再拉起外部 llama-server
    try {
      const 设置 = 读取设置()
      应用开放爪设置(设置)
    } catch (错误) {
      写崩溃日志('读取本地运行时设置失败', 错误 instanceof Error ? 错误.message : String(错误))
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) 创建窗口()
      else 显示主窗口()
    })
  })
}

app.on('window-all-closed', () => {
  // 主窗口关闭时已隐藏到托盘；只有显式退出才结束进程
  if (正在退出 && process.platform !== 'darwin') app.quit()
})

let 退出清理已开始 = false
let 退出清理已完成 = false

async function 执行退出清理(): Promise<void> {
  globalShortcut.unregisterAll()
  停止提醒调度()
  停止炼神调度()
  停止进化调度()
  停止定时调度?.()
  停止情报调度?.()
  await 停止自有网关()
  await 停止推理兼容服务()
  关闭数据库()
  托盘?.destroy()
  托盘 = null
}

app.on('before-quit', (事件) => {
  停止模型保活()
  停止连接器调度()
  正在退出 = true
  if (退出清理已完成) return
  事件.preventDefault()
  if (退出清理已开始) return
  退出清理已开始 = true
  void 执行退出清理()
    .catch((错误) => 写崩溃日志('退出清理失败', 错误 instanceof Error ? 错误.message : String(错误)))
    .finally(() => {
      退出清理已完成 = true
      app.quit()
    })
})

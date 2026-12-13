/**
 * 主窗口、托盘与全局热键。
 *
 * main.ts 只保留进程生命周期；窗口创建、权限、导航、托盘和热键集中在这里，
 * 避免启动流程和界面细节继续堆在一个文件里。
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, Menu, nativeTheme, screen, shell, Tray, globalShortcut } from 'electron'
import { 打开设置窗口 } from '../设置窗口'
import { 显示快速窗 } from '../快速窗'
import { 初始化快捷键 } from '../界面/快捷键'
import { 标记透明窗口 } from '../界面/原生主题'
import { 写崩溃日志 } from '../诊断/诊断'
import { 取能力 } from '../内核/能力'
import { 绑定主窗口 } from '../基础/事件总线'

const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '内核')

let 主窗口: BrowserWindow | null = null
let 托盘: Tray | null = null
let 界面已就绪 = false
let 已提示托盘 = false
let 正在退出 = false

// 开发模式以 VITE_DEV_SERVER_URL 是否存在为准：electron 在本工程结构下 isPackaged 会误报 true
const 是否开发 = !!process.env.VITE_DEV_SERVER_URL

export function 界面是否就绪(): boolean {
  return 界面已就绪
}

export function 设正在退出(值: boolean): void {
  正在退出 = 值
}

export function 销毁托盘(): void {
  托盘?.destroy()
  托盘 = null
}

function 图标路径(): string {
  return path.join(app.getAppPath(), '资源', '神识标识.png')
}

/** 开发模式下只允许停留在 Vite 服务的同源地址，不能用 startsWith 放过 localhost.evil.com */
function 同源地址(甲: string, 乙: string): boolean {
  try {
    return new URL(甲).origin === new URL(乙).origin
  } catch {
    return false
  }
}

function 进程地址(): string {
  return process.env.VITE_DEV_SERVER_URL ?? 'file://'
}

/** 从托盘恢复主窗口；窗口被真正销毁时重新创建 */
export function 显示主窗口(): void {
  if (!主窗口 || 主窗口.isDestroyed()) {
    创建主窗口()
    return
  }
  if (主窗口.isMinimized()) 主窗口.restore()
  主窗口.show()
  主窗口.focus()
}

/** 呼出主窗口并打开设置抽屉（Ctrl+Alt+; 行为） */
function 打开设置界面(): void {
  显示主窗口()
  setTimeout(() => 打开设置窗口({ 页: '通用' }), 120)
}

/** 全局热键/托盘用：窗口已可见则隐藏，否则呼出并聚焦 */
function 切换主窗口(): void {
  if (!主窗口 || 主窗口.isDestroyed()) {
    创建主窗口()
    return
  }
  if (主窗口.isVisible() && 主窗口.isFocused()) {
    主窗口.hide()
    return
  }
  显示主窗口()
}

function 显示并派发语音事件(): void {
  显示主窗口()
  const 窗口 = 主窗口
  if (!窗口 || 窗口.isDestroyed()) return
  setTimeout(() => {
    if (窗口.isDestroyed()) return
    void 窗口.webContents
      .executeJavaScript("window.dispatchEvent(new Event('神识:语音快捷键')); true", true)
      .catch(() => {})
  }, 320)
}

/** 注册全局呼出热键；重复注册前先清空，避免热键残留 */
export function 注册全局热键(): void {
  初始化快捷键({
    切换主窗口: () => 切换主窗口(),
    语音输入: () => 显示并派发语音事件(),
    打开设置: () => 打开设置界面(),
    快速提问: () => 显示快速窗()
  })
}

export function 创建托盘(): void {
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

export function 创建主窗口(): void {
  界面已就绪 = false
  const 工作区 = screen.getPrimaryDisplay().workAreaSize
  const 默认宽 = Math.min(1280, Math.max(760, 工作区.width - 60))
  const 默认高 = Math.min(860, Math.max(640, 工作区.height - 60))
  let 用Mica = false
  try {
    用Mica = Boolean(读取设置().Mica效果) && process.platform === 'win32'
  } catch {
    用Mica = false
  }
  // Windows 11 的原生圆角已经能裁切无边框窗口；继续用透明窗口会把文字降级成
  // 灰度抗锯齿，13px 中文字会明显发虚。Win10 仍保留透明窗做 CSS 圆角。
  const 系统构建号 = process.platform === 'win32' ? Number(process.getSystemVersion().split('.')[2] || 0) : 0
  const 用透明窗 = !用Mica && !(process.platform === 'win32' && 系统构建号 >= 22000)
  const 深色底 = 读取设置().主题 === '深色' || (读取设置().主题 === '跟随系统' && nativeTheme.shouldUseDarkColors)
  const 窗口 = new BrowserWindow({
    width: 默认宽,
    height: 默认高,
    minWidth: 430,
    minHeight: 640,
    show: false,
    title: '神识',
    frame: false,
    // Mica 和 Win11 不透明窗都能拿到清晰的子像素文字；Win10 才用透明窗做 CSS 圆角
    transparent: 用透明窗,
    backgroundColor: 用Mica || !用透明窗 ? (深色底 ? '#16181d' : '#ffffff') : '#00000000',
    backgroundMaterial: 用Mica ? 'mica' : 'none',
    hasShadow: false,
    autoHideMenuBar: true,
    icon: 图标路径(),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webviewTag: true,
      spellcheck: false,
      webSecurity: true,
      // 传音由渲染层用 WebAudio 播放，不能等用户手势才允许启动
      autoplayPolicy: 'no-user-gesture-required'
    }
  })
  if (用透明窗) 标记透明窗口(窗口)
  窗口.setMenuBarVisibility(false)

  // 只放行界面确实需要的权限：语音输入、剪贴板读写。
  // 其他权限（通知、定位、摄像头外设、串流等）默认拒绝，避免主界面被网页内容借用。
  const 允许界面权限 = new Set(['media', 'clipboard-read', 'clipboard-sanitized-write'])
  窗口.webContents.session.setPermissionRequestHandler((_内容, 权限, 回调) => {
    回调(允许界面权限.has(权限))
  })
  窗口.webContents.session.setPermissionCheckHandler((_内容, 权限) => 允许界面权限.has(权限))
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

/** 退出时释放托盘与全局热键 */
export function 释放界面资源(): void {
  globalShortcut.unregisterAll()
  销毁托盘()
}

export { 准备会话缓存目录 } from './会话缓存'

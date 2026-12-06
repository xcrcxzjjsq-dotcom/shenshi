import path from 'node:path'
import { app, BrowserWindow, ipcMain, screen, shell } from 'electron'
import { 是页面浮窗窗口 } from './页面浮窗'
import { 注册通道 } from './注册/基础'

let 浮窗: BrowserWindow | null = null
let 当前会话id = ''
let 置顶 = true
let 退出中 = false

app.on('before-quit', () => {
  退出中 = true
})

function 浮窗地址(会话id: string): { url?: string; 文件?: string; query?: Record<string, string> } {
  if (process.env.VITE_DEV_SERVER_URL) {
    const 地址 = new URL(process.env.VITE_DEV_SERVER_URL)
    地址.searchParams.set('浮窗', '1')
    地址.searchParams.set('会话', 会话id)
    return { url: 地址.toString() }
  }
  return { 文件: path.join(app.getAppPath(), 'dist-renderer', 'index.html'), query: { 浮窗: '1', 会话: 会话id } }
}

function 创建浮窗(会话id: string): BrowserWindow {
  const 工作区 = screen.getPrimaryDisplay().workAreaSize
  const 宽 = Math.min(440, Math.max(340, 工作区.width - 80))
  const 高 = Math.min(640, Math.max(460, 工作区.height - 120))
  const 新建 = new BrowserWindow({
    width: 宽,
    height: 高,
    minWidth: 320,
    minHeight: 420,
    x: Math.max(0, 工作区.width - 宽 - 28),
    y: Math.max(0, Math.round((工作区.height - 高) / 2)),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: true,
    resizable: true,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: 置顶,
    skipTaskbar: false,
    show: false,
    title: '神识 · 对话浮窗',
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
  新建.setMenuBarVisibility(false)
  新建.setAlwaysOnTop(置顶, 'floating')
  新建.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  新建.webContents.on('will-navigate', (事件, url) => {
    if (url === 新建.webContents.getURL() || url.startsWith(新建.webContents.getURL().split('?')[0])) return
    事件.preventDefault()
  })
  新建.once('ready-to-show', () => {
    新建.show()
    新建.focus()
  })
  新建.on('close', (事件) => {
    if (退出中) return
    事件.preventDefault()
    新建.hide()
  })
  新建.on('closed', () => {
    浮窗 = null
  })
  const 地址 = 浮窗地址(会话id)
  if (地址.url) void 新建.loadURL(地址.url)
  else if (地址.文件) void 新建.loadFile(地址.文件, { query: 地址.query })
  当前会话id = 会话id
  浮窗 = 新建
  return 新建
}

export function 打开浮窗(会话id输入: unknown): { ok: boolean; message: string; 会话id: string } {
  const 会话id = String(会话id输入 ?? '').trim().slice(0, 120)
  if (!会话id) return { ok: false, message: '浮窗需要当前会话', 会话id: '' }
  if (浮窗 && !浮窗.isDestroyed()) {
    if (当前会话id !== 会话id) {
      当前会话id = 会话id
      const 地址 = 浮窗地址(会话id)
      if (地址.url) void 浮窗.loadURL(地址.url)
      else if (地址.文件) void 浮窗.loadFile(地址.文件, { query: 地址.query })
    }
    浮窗.setAlwaysOnTop(置顶, 'floating')
    浮窗.show()
    浮窗.focus()
    return { ok: true, message: '浮窗已打开', 会话id }
  }
  try {
    创建浮窗(会话id)
    return { ok: true, message: '浮窗已创建', 会话id }
  } catch (错误) {
    return { ok: false, message: `浮窗创建失败：${错误 instanceof Error ? 错误.message : String(错误)}`, 会话id }
  }
}

export function 切换浮窗会话(会话id输入: unknown): { ok: boolean; message: string } {
  const 会话id = String(会话id输入 ?? '').trim().slice(0, 120)
  if (!会话id) return { ok: false, message: '会话标识为空' }
  if (!浮窗 || 浮窗.isDestroyed()) return { ok: false, message: '浮窗未打开' }
  当前会话id = 会话id
  const 地址 = 浮窗地址(会话id)
  if (地址.url) void 浮窗.loadURL(地址.url)
  else if (地址.文件) void 浮窗.loadFile(地址.文件, { query: 地址.query })
  return { ok: true, message: '浮窗已切换会话' }
}

export function 关闭浮窗(hideOnly = true): { ok: boolean; message: string } {
  if (!浮窗 || 浮窗.isDestroyed()) return { ok: true, message: '浮窗已关闭' }
  if (hideOnly) 浮窗.hide()
  else 浮窗.close()
  return { ok: true, message: hideOnly ? '浮窗已隐藏，对话进度保留' : '浮窗已关闭' }
}

export function 浮窗状态(): { 打开: boolean; 会话id: string; 置顶: boolean } {
  const 打开 = Boolean(浮窗 && !浮窗.isDestroyed() && 浮窗.isVisible())
  return { 打开, 会话id: 当前会话id, 置顶 }
}

export function 注册浮窗Ipc(): void {
  // 浮窗加载的是 dist-renderer/index.html + query，和主窗口同源，来源校验能过，
  // 所以这些通道统一走命令总线，不再单独 ipcMain.handle
  注册通道('浮窗:打开', (_事件, 会话id: unknown) => 打开浮窗(会话id))
  注册通道('浮窗:切换', (_事件, 会话id: unknown) => 切换浮窗会话(会话id))
  注册通道('浮窗:关闭', () => 关闭浮窗(true))
  注册通道('浮窗:最小化', () => {
    if (浮窗 && !浮窗.isDestroyed()) 浮窗.minimize()
    return { ok: true, message: '浮窗已最小化' }
  })
  注册通道('浮窗:置顶', (_事件, 值: unknown) => {
    置顶 = Boolean(值)
    if (浮窗 && !浮窗.isDestroyed()) 浮窗.setAlwaysOnTop(置顶, 'floating')
    return { ok: true, 置顶, message: 置顶 ? '浮窗已置顶' : '已取消置顶' }
  })
  注册通道('浮窗:状态', () => 浮窗状态())
  注册通道('浮窗:打开主窗口', () => {
    const 主 = BrowserWindow.getAllWindows().find((项) => 项 !== 浮窗 && !项.isDestroyed() && !是页面浮窗窗口(项))
    if (!主) return { ok: false, message: '主窗口未打开' }
    if (主.isMinimized()) 主.restore()
    主.show()
    主.focus()
    return { ok: true, message: '已打开主窗口' }
  })
}

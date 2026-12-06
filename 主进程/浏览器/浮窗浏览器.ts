import { BrowserWindow, WebContentsView, ipcMain } from 'electron'
import { 网页会话 } from './内置浏览器'

/**
 * 浮窗专用浏览器：给「浏览器」页面浮窗单独开一份网页视图。
 * 不能复用内置浏览器那份全局视图——把同一个 WebContentsView 在两个窗口之间搬来搬去，
 * Electron 原生的合成器会持续泄漏，主进程内存能一路涨到几个 G。
 * 这里一窗一视图，从不迁移，浮窗关了就整份销毁。
 */
export type 浮窗网页状态 = {
  地址: string
  标题: string
  可后退: boolean
  可前进: boolean
  加载中: boolean
  错误: string
}

export type 浮窗浏览器操作 = {
  边界?: { x: number; y: number; width: number; height: number }
  动作?: '去' | '后退' | '前进' | '刷新' | '停止'
  地址?: string
}

const 视图表 = new Map<number, WebContentsView>()

function 取视图(窗口: BrowserWindow): WebContentsView | null {
  const 视图 = 视图表.get(窗口.id)
  if (!视图) return null
  if (视图.webContents.isDestroyed()) {
    视图表.delete(窗口.id)
    return null
  }
  return 视图
}

function 规范化(输入?: string): string {
  const 原文 = String(输入 ?? '').trim()
  if (!原文) return 'https://cn.bing.com'
  if (/^(https?|file|about):/i.test(原文)) return 原文
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(原文)) return `https://${原文}`
  return `https://cn.bing.com/search?q=${encodeURIComponent(原文)}`
}

function 应用边界(
  视图: WebContentsView,
  窗口: BrowserWindow,
  边界: { x: number; y: number; width: number; height: number }
): void {
  const [宽, 高] = 窗口.getContentSize()
  const x = Math.max(0, Math.min(Math.round(Number(边界.x) || 0), Math.max(0, 宽 - 1)))
  const y = Math.max(0, Math.min(Math.round(Number(边界.y) || 0), Math.max(0, 高 - 1)))
  const 宽值 = Math.max(1, Math.min(Math.round(Number(边界.width) || 1), 宽 - x))
  const 高值 = Math.max(1, Math.min(Math.round(Number(边界.height) || 1), 高 - y))
  const 旧 = 视图.getBounds()
  if (旧.x === x && 旧.y === y && 旧.width === 宽值 && 旧.height === 高值) return
  视图.setBounds({ x, y, width: 宽值, height: 高值 })
}

function 读状态(视图: WebContentsView | null): 浮窗网页状态 {
  if (!视图) {
    return { 地址: '', 标题: '', 可后退: false, 可前进: false, 加载中: false, 错误: '浮窗浏览器还没准备好' }
  }
  const 页 = 视图.webContents
  let 可后退 = false
  let 可前进 = false
  try {
    可后退 = 页.navigationHistory.canGoBack()
    可前进 = 页.navigationHistory.canGoForward()
  } catch {
    // 页面已销毁
  }
  return {
    地址: 页.getURL(),
    标题: 页.getTitle() || '新页面',
    可后退,
    可前进,
    加载中: 页.isLoading(),
    错误: ''
  }
}

export function 创建浮窗浏览器(窗口: BrowserWindow, 地址?: string): void {
  if (取视图(窗口)) return
  const 视图 = new WebContentsView({
    webPreferences: {
      session: 网页会话(),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
      webSecurity: true
    }
  })
  视图.setBackgroundColor('#ffffff')
  视图.setVisible(false)
  窗口.contentView.addChildView(视图)
  视图表.set(窗口.id, 视图)
  视图.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void 视图.webContents.loadURL(url).catch(() => {})
    return { action: 'deny' }
  })
  void 视图.webContents.loadURL(规范化(地址)).catch(() => {})
}

export function 销毁浮窗浏览器(窗口: BrowserWindow): void {
  const 视图 = 视图表.get(窗口.id)
  视图表.delete(窗口.id)
  if (!视图) return
  try {
    窗口.contentView.removeChildView(视图)
  } catch {
    // 窗口已销毁
  }
  try {
    视图.webContents.close()
  } catch {
    // 已销毁
  }
}

export function 操作浮窗浏览器(窗口: BrowserWindow, 参数: 浮窗浏览器操作): 浮窗网页状态 {
  const 视图 = 取视图(窗口)
  if (!视图) return 读状态(null)
  if (参数.边界) {
    应用边界(视图, 窗口, 参数.边界)
    if (!视图.getVisible()) 视图.setVisible(true)
  }
  const 页 = 视图.webContents
  if (参数.动作 === '去' && 参数.地址 !== undefined) {
    const 目标 = 规范化(参数.地址)
    if (目标 && 目标 !== 页.getURL()) void 页.loadURL(目标).catch(() => {})
  } else if (参数.动作 === '后退') {
    try {
      if (页.navigationHistory.canGoBack()) 页.navigationHistory.goBack()
    } catch {
      // 页面已销毁
    }
  } else if (参数.动作 === '前进') {
    try {
      if (页.navigationHistory.canGoForward()) 页.navigationHistory.goForward()
    } catch {
      // 页面已销毁
    }
  } else if (参数.动作 === '刷新') {
    页.reload()
  } else if (参数.动作 === '停止') {
    页.stop()
  }
  return 读状态(视图)
}

export function 注册浮窗浏览器Ipc(): void {
  // 唯一保留原生 handle 的通道：调用方是浮窗浏览器自身加载的外部网页，
  // 天然过不了「只信应用页面」的来源校验。安全性由作用域保证——
  // 它只能操作发起调用的那个窗口自己的浏览器视图，不能跨窗口。
  ipcMain.handle('浮窗浏览器:操作', (事件, 参数: 浮窗浏览器操作) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender)
    if (!窗口) return 读状态(null)
    return 操作浮窗浏览器(窗口, 参数 || {})
  })
}

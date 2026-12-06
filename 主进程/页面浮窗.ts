import path from 'node:path'
import { app, BrowserWindow, ipcMain, screen, shell } from 'electron'
import { 处置浏览器宿主, 读取内置浏览器状态, 网页会话 } from './浏览器/内置浏览器'
import { 注册浮窗浏览器Ipc } from './浏览器/浮窗浏览器'
import { 注册通道 } from './注册/基础'

/**
 * 页面浮窗：把某个主页面（知识、任务、能力市场、运行记录、编码、浏览器）单独弹成一个窗口。
 * 和会话浮窗不同，这里关掉就是真的关闭，不做常驻；同名页面只会有一个窗口，再点就聚焦已开的那个。
 */
const 可浮页面: Record<string, { 标题: string; 宽: number; 高: number }> = {
  知识: { 标题: '神识 · 知识', 宽: 1120, 高: 820 },
  炼神: { 标题: '神识 · 任务', 宽: 1120, 高: 820 },
  能力: { 标题: '神识 · 能力市场', 宽: 1180, 高: 840 },
  工作台: { 标题: '神识 · 运行记录', 宽: 1120, 高: 820 },
  编码: { 标题: '神识 · 编码', 宽: 1180, 高: 840 }
}

const 窗口表 = new Map<string, BrowserWindow>()

function 浮窗地址(页面: string): { url?: string; 文件?: string; query?: Record<string, string> } {
  if (process.env.VITE_DEV_SERVER_URL) {
    const 地址 = new URL(process.env.VITE_DEV_SERVER_URL)
    地址.searchParams.set('页浮窗', '1')
    地址.searchParams.set('面', 页面)
    return { url: 地址.toString() }
  }
  return { 文件: path.join(app.getAppPath(), 'dist-renderer', 'index.html'), query: { 页浮窗: '1', 面: 页面 } }
}

function 创建窗口(页面: string, 配置: { 标题: string; 宽: number; 高: number }): BrowserWindow {
  const 工作区 = screen.getPrimaryDisplay().workAreaSize
  const 宽 = Math.min(配置.宽, Math.max(720, 工作区.width - 80))
  const 高 = Math.min(配置.高, Math.max(520, 工作区.height - 80))
  const 是浏览器 = 页面 === '浏览器'
  const 新建 = new BrowserWindow({
    width: 宽,
    height: 高,
    minWidth: 640,
    minHeight: 480,
    x: Math.max(0, Math.round((工作区.width - 宽) / 2)),
    y: Math.max(0, Math.round((工作区.height - 高) / 2)),
    frame: false,
    // 浏览器浮窗里挂的是原生网页视图，透明窗口会让合成器每帧重建离屏缓冲，
    // 主进程内存会一路涨到几个 G，所以这一页用不透明白底窗口
    transparent: !是浏览器,
    backgroundColor: 是浏览器 ? '#FFFFFF' : '#00000000',
    hasShadow: true,
    resizable: true,
    minimizable: true,
    maximizable: true,
    fullscreenable: false,
    show: false,
    title: 配置.标题,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webviewTag: 页面 === '浏览器',
      spellcheck: false,
      webSecurity: true
    }
  })
  新建.setMenuBarVisibility(false)
  新建.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  新建.webContents.on('will-navigate', (事件, url) => {
    const 自身 = 新建.webContents.getURL()
    if (url === 自身 || url.startsWith(自身.split('?')[0])) return
    事件.preventDefault()
  })
  新建.once('ready-to-show', () => {
    新建.show()
    新建.focus()
  })
  新建.on('closed', () => {
    if (窗口表.get(页面) === 新建) 窗口表.delete(页面)
    // 浏览器视图是主进程的，窗口关了要把它从死宿主上摘下来
    处置浏览器宿主(新建)
  })
  const 地址 = 浮窗地址(页面)
  if (地址.url) void 新建.loadURL(地址.url)
  else if (地址.文件) void 新建.loadFile(地址.文件, { query: 地址.query })
  // 浏览器浮窗用渲染层 <webview> 嵌网页，不开原生 WebContentsView：
  // 同一个 WebContentsView 挂到第二个窗口，Chromium 原生合成器会持续吃内存，能把主进程撑到几 G
  窗口表.set(页面, 新建)
  return 新建
}

/**
 * 浏览器不放进普通页面浮窗：那类窗口在 React 页面里再叠加一层原生网页视图（WebContentsView / webview），
 * 本机实测 Chromium 原生合成器会持续分配内存，主进程 rss 16 秒涨 1.4G、峰值到 6.5G，整机卡死。
 * 这里改成开一个真正的独立浏览窗口：窗口自己加载网页，进程隔离，内存稳定；
 * 地址栏、多标签、书签等留在主窗的浏览器标签里用。
 */
function 打开独立浏览窗口(): { ok: boolean; message: string } {
  const 已有 = 窗口表.get('浏览器')
  if (已有 && !已有.isDestroyed()) {
    if (已有.isMinimized()) 已有.restore()
    已有.show()
    已有.focus()
    return { ok: true, message: '浏览器窗口已经开着，已切到前面' }
  }
  let 地址 = 'https://cn.bing.com'
  try {
    const 状态 = 读取内置浏览器状态()
    // 只接 http(s)：主窗里可能还留着已删掉的本地测试页，加载失败会开出一个白窗
    if (状态.地址 && /^https?:\/\//i.test(状态.地址)) 地址 = 状态.地址
  } catch {
    // 主窗还没开浏览器标签就用首页
  }
  const 窗口 = new BrowserWindow({
    width: 1180,
    height: 840,
    minWidth: 640,
    minHeight: 480,
    title: '神识 · 浏览器',
    backgroundColor: '#FFFFFF',
    autoHideMenuBar: true,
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
  窗口.setMenuBarVisibility(false)
  窗口.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void 窗口.loadURL(url).catch(() => undefined)
    return { action: 'deny' }
  })
  窗口.loadURL(地址).catch(() => {
    void 窗口.loadURL('https://cn.bing.com').catch(() => undefined)
  })
  窗口.on('closed', () => {
    if (窗口表.get('浏览器') === 窗口) 窗口表.delete('浏览器')
  })
  窗口表.set('浏览器', 窗口)
  return { ok: true, message: '已在独立窗口打开浏览器' }
}

export function 打开页面浮窗(页面输入: unknown): { ok: boolean; message: string } {
  const 页面 = String(页面输入 ?? '').trim()
  if (页面 === '浏览器') return 打开独立浏览窗口()
  const 配置 = 可浮页面[页面]
  if (!配置) return { ok: false, message: '这个页面还不支持独立浮窗' }
  const 已有 = 窗口表.get(页面)
  if (已有 && !已有.isDestroyed()) {
    if (已有.isMinimized()) 已有.restore()
    已有.show()
    已有.focus()
    return { ok: true, message: '浮窗已经开着，已切到前面' }
  }
  创建窗口(页面, 配置)
  return { ok: true, message: `已在独立窗口打开${页面}` }
}

/** 给会话浮窗判断「主窗口」时排除这些页面浮窗 */
export function 是页面浮窗窗口(窗口: BrowserWindow): boolean {
  for (const 项 of 窗口表.values()) {
    if (项 === 窗口) return true
  }
  return false
}

export function 注册页面浮窗Ipc(): void {
  注册通道('浮窗:页面', (_事件, 页面: unknown) => 打开页面浮窗(页面))
  注册浮窗浏览器Ipc()
}

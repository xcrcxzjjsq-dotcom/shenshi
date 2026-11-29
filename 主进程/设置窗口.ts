import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, shell } from 'electron'

let 设置窗口: BrowserWindow | null = null
let 已加载 = false
let 待定位: { 页?: string; 模型id?: string } | null = null

function 图标路径(): string {
  return path.join(app.getAppPath(), '资源', '图标.png')
}

function 开发地址(): string {
  return String(process.env.VITE_DEV_SERVER_URL || '').trim()
}

function 同源地址(甲: string, 乙: string): boolean {
  try {
    return new URL(甲).origin === new URL(乙).origin
  } catch {
    return false
  }
}

function 发送定位(): void {
  if (!设置窗口 || 设置窗口.isDestroyed() || !已加载 || !待定位) return
  try {
    设置窗口.webContents.send('设置窗口:定位', 待定位)
  } catch {
    // 窗口正在重建时可能发送失败，等下一次 did-finish-load 再补发
  }
}

/** 打开（或聚焦）唯一的设置窗口。重复点击只聚焦，不会创建多个。 */
export function 打开设置窗口(选项?: { 页?: string; 模型id?: string }): void {
  const 指定页 = String(选项?.页 || '').trim()
  const 指定模型 = String(选项?.模型id || '').trim()
  if (设置窗口 && !设置窗口.isDestroyed()) {
    if (设置窗口.isMinimized()) 设置窗口.restore()
    设置窗口.show()
    设置窗口.focus()
    // 没有指定页/模型时只聚焦，保留用户上次停留的页面
    if (指定页 || 指定模型) {
      待定位 = { 页: 指定页 || '通用', 模型id: 指定模型 }
      发送定位()
    }
    return
  }
  待定位 = { 页: 指定页 || '通用', 模型id: 指定模型 }
  创建设置窗口(待定位)
}

function 创建设置窗口(选项: { 页?: string; 模型id?: string }): void {
  已加载 = false
  const 窗口 = new BrowserWindow({
    width: 980,
    height: 720,
    minWidth: 780,
    minHeight: 560,
    show: false,
    title: '设置 · 神识',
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
  设置窗口 = 窗口

  窗口.once('ready-to-show', () => {
    if (窗口.isDestroyed()) return
    窗口.show()
    窗口.focus()
  })

  窗口.webContents.on('did-finish-load', () => {
    已加载 = true
    发送定位()
  })

  窗口.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  窗口.webContents.on('will-navigate', (事件, url) => {
    const 允许地址 = 开发地址() || pathToFileURL(path.join(app.getAppPath(), 'dist-renderer', 'index.html')).href
    const 允许停留 = 开发地址()
      ? 同源地址(url, 允许地址)
      : url === 允许地址 || url.startsWith(`${允许地址}?`) || url.startsWith(`${允许地址}#`)
    if (允许停留) return
    事件.preventDefault()
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  })

  窗口.on('closed', () => {
    设置窗口 = null
    已加载 = false
  })

  const 参数 = { 设置: '1', 页: String(选项.页 || '通用'), 模型id: String(选项.模型id || '') }
  const 地址 = 开发地址()
  if (地址) {
    const 开发 = new URL(地址)
    开发.searchParams.set('设置', '1')
    开发.searchParams.set('页', 参数.页)
    if (参数.模型id) 开发.searchParams.set('模型id', 参数.模型id)
    void 窗口.loadURL(开发.toString())
  } else {
    void 窗口.loadFile(path.join(app.getAppPath(), 'dist-renderer', 'index.html'), { query: 参数 })
  }
}

/** 设置写入后广播给主窗口与设置窗口自身，让它们重新读取设置 */
export function 广播设置变更(): void {
  for (const 窗口 of BrowserWindow.getAllWindows()) {
    if (窗口.isDestroyed()) continue
    try {
      窗口.webContents.send('设置窗口:变更')
    } catch {
      // 个别窗口正在销毁，跳过即可
    }
  }
}

export function 是否设置窗口(窗口: BrowserWindow): boolean {
  return Boolean(设置窗口 && !设置窗口.isDestroyed() && 设置窗口.id === 窗口.id)
}

import { BrowserWindow, WebContentsView, session, shell, type Session } from 'electron'
import type { 浏览器边界, 内置网页正文, 内置网页状态 } from '../../共享/类型'

let 宿主窗口: BrowserWindow | null = null
let 网页视图: WebContentsView | null = null
let 独立会话: Session | null = null
let 当前错误 = ''

function 空白状态(): 内置网页状态 {
  return { 地址: '', 标题: '', 加载中: false, 可后退: false, 可前进: false, 错误: 当前错误 }
}

function 网页会话(): Session {
  if (独立会话) return 独立会话
  独立会话 = session.fromPartition('persist:神识内置浏览器')
  // 内置网页不继承桌面应用的摄像头、麦克风、定位等权限，一律拒绝。
  独立会话.setPermissionRequestHandler((_内容, _权限, 回调) => 回调(false))
  独立会话.setPermissionCheckHandler(() => false)
  return 独立会话
}

function 中文加载错误(错误码: number, 描述: string): string {
  if (错误码 === -106) return '网络未连接，请检查本机网络'
  if (错误码 === -105) return '域名无法解析，请检查网址或网络代理'
  if (错误码 === -102) return '目标服务器拒绝连接'
  if (错误码 === -118 || 错误码 === -7) return '连接超时，请稍后重试'
  if (错误码 === -200 || 错误码 === -201 || 错误码 === -202) return '网站证书校验失败，已停止加载'
  if (错误码 === -501) return '网站证书无效，已停止加载'
  if (错误码 === -312) return '该端口被浏览器安全策略阻止，请换用其他端口'
  if (错误码 === -10 || 错误码 === -11) return '不支持访问该地址'
  return `网页加载失败（错误码 ${错误码}）`
}

function 规范地址(输入: string): string {
  const 原文 = String(输入 ?? '').trim()
  if (!原文) return 'https://cn.bing.com'
  if (/^https?:\/\//i.test(原文)) {
    let 对象: URL
    try {
      对象 = new URL(原文)
    } catch {
      throw new Error('网页地址格式不正确')
    }
    if (对象.protocol !== 'http:' && 对象.protocol !== 'https:') throw new Error('只支持 http 或 https 网页地址')
    return 对象.href
  }
  if (/^[\w.-]+\.\w{2,}(?::\d+)?(?:\/.*)?$/.test(原文) || /^localhost(?::\d+)?(?:\/.*)?$/i.test(原文)) {
    return `${/^localhost/i.test(原文) ? 'http' : 'https'}://${原文}`
  }
  return `https://cn.bing.com/search?q=${encodeURIComponent(原文)}`
}

function 清理视图(): void {
  if (!网页视图) return
  const 视图 = 网页视图
  网页视图 = null
  try {
    宿主窗口?.contentView.removeChildView(视图)
  } catch {
    // 窗口销毁过程中移除失败无需处理
  }
  try {
    视图.webContents.close()
  } catch {
    // 已销毁
  }
  宿主窗口 = null
}

function 绑定事件(视图: WebContentsView): void {
  const 内容 = 视图.webContents
  内容.on('did-start-loading', () => {
    当前错误 = ''
    视图.setVisible(true)
  })
  内容.on('did-stop-loading', () => {
    // 状态由渲染进程轮询读取，这里不需要额外推送
  })
  内容.on('did-fail-load', (_事件, 错误码, 描述, _地址, 主框架) => {
    if (!主框架 || 错误码 === -3) return
    当前错误 = 中文加载错误(错误码, 描述)
    视图.setVisible(false)
  })
  内容.on('did-navigate', () => {
    当前错误 = ''
  })
  内容.on('did-navigate-in-page', () => {
    当前错误 = ''
  })
  内容.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void 内容.loadURL(url)
    return { action: 'deny' }
  })
}

function 确保视图(窗口: BrowserWindow, 边界?: 浏览器边界): WebContentsView {
  if (网页视图 && 宿主窗口 === 窗口 && !网页视图.webContents.isDestroyed()) return 网页视图
  清理视图()
  宿主窗口 = 窗口
  const 视图 = new WebContentsView({
    webPreferences: {
      session: 网页会话(),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false
    }
  })
  视图.setBackgroundColor('#ffffff')
  视图.setBorderRadius(10)
  网页视图 = 视图
  绑定事件(视图)
  窗口.contentView.addChildView(视图)
  if (边界) 应用边界(视图, 窗口, 边界)
  return 视图
}

function 应用边界(视图: WebContentsView, 窗口: BrowserWindow, 边界: 浏览器边界): void {
  const [宽, 高] = 窗口.getContentSize()
  const x = Math.max(0, Math.round(Number(边界.x) || 0))
  const y = Math.max(0, Math.round(Number(边界.y) || 0))
  const width = Math.max(1, Math.min(Math.round(Number(边界.width) || 1), 宽 - x))
  const height = Math.max(1, Math.min(Math.round(Number(边界.height) || 1), 高 - y))
  视图.setBounds({ x, y, width, height })
}

export function 打开内置浏览器(窗口: BrowserWindow, 地址?: string, 边界?: 浏览器边界): 内置网页状态 {
  const 目标 = 规范地址(地址 ?? '')
  const 视图 = 确保视图(窗口, 边界)
  视图.setVisible(true)
  当前错误 = ''
  void 视图.webContents.loadURL(目标).catch(() => {
    if (!当前错误) 当前错误 = '网页加载失败，请检查网址或网络'
  })
  return 读取内置浏览器状态()
}

export function 设置内置浏览器边界(窗口: BrowserWindow, 边界: 浏览器边界): void {
  if (!网页视图 || 宿主窗口 !== 窗口) return
  应用边界(网页视图, 窗口, 边界)
  if (!当前错误) 网页视图.setVisible(true)
}

export function 读取内置浏览器状态(): 内置网页状态 {
  if (!网页视图 || 网页视图.webContents.isDestroyed()) return 空白状态()
  const 内容 = 网页视图.webContents
  return {
    地址: 内容.getURL(),
    标题: 内容.getTitle() || '新标签页',
    加载中: 内容.isLoading(),
    可后退: 内容.navigationHistory.canGoBack(),
    可前进: 内容.navigationHistory.canGoForward(),
    错误: 当前错误
  }
}

export function 内置浏览器后退(): void {
  if (!网页视图 || !网页视图.webContents.navigationHistory.canGoBack()) return
  网页视图.webContents.navigationHistory.goBack()
}

export function 内置浏览器前进(): void {
  if (!网页视图 || !网页视图.webContents.navigationHistory.canGoForward()) return
  网页视图.webContents.navigationHistory.goForward()
}

export function 刷新内置浏览器(): void {
  网页视图?.webContents.reload()
}

export function 停止内置浏览器(): void {
  网页视图?.webContents.stop()
}

export function 关闭内置浏览器(): void {
  清理视图()
  当前错误 = ''
}

export async function 提取内置网页正文(): Promise<内置网页正文> {
  if (!网页视图 || 网页视图.webContents.isDestroyed()) throw new Error('内置浏览器尚未打开')
  const 结果 = (await 网页视图.webContents.executeJavaScript(
    `(() => {
      const 正文 = (document.body?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim()
      return { 标题: document.title || '', 地址: location.href, 正文: 正文.slice(0, 12000) }
    })()`,
    true
  )) as { 标题?: string; 地址?: string; 正文?: string }
  return {
    标题: String(结果?.标题 ?? '').trim() || '未命名页面',
    地址: String(结果?.地址 ?? '').trim(),
    正文: String(结果?.正文 ?? '').trim()
  }
}

export async function 在内置浏览器外打开(): Promise<void> {
  const 地址 = 网页视图?.webContents.getURL() ?? ''
  if (!/^https?:\/\//i.test(地址)) throw new Error('当前没有可打开的网页地址')
  await shell.openExternal(地址)
}

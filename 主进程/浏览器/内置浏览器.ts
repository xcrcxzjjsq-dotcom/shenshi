import { app, BrowserWindow, WebContentsView, dialog, session, shell, type DownloadItem, type NavigationEntry, type Session, type WebFrameMain, type OnBeforeRequestListenerDetails, type OnBeforeSendHeadersListenerDetails, type OnCompletedListenerDetails, type OnErrorOccurredListenerDetails, type OnBeforeRedirectListenerDetails } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { request as http请求 } from 'node:http'
import { request as https请求 } from 'node:https'
import { 默认下载目录, 数据目录 } from '../基础/路径'
import { 广播全部 } from '../基础/事件总线'
import type {
  浏览器下载项,
  浏览器权限询问,
  浏览器记录,
  浏览器边界,
  浏览器权限项,
  内置网页正文,
  内置网页状态,
  浏览器标签,
  浏览器控制台项,
  浏览器元素信息,
  浏览器网络项,
  浏览器本地服务
} from '../../共享/类型'

/** 后台标签释放渲染进程后保留的恢复凭据 */
interface 挂起快照 {
  地址: string
  标题: string
  导航条目: NavigationEntry[] | null
  导航索引: number
  滚动: { x: number; y: number }
  缩放: number
}

interface 标签项 {
  id: string
  视图: WebContentsView
  错误: string
  加载中: boolean
  /** 固定标签：关闭其他时保留 */
  固定: boolean
  /** 网页音频静音 */
  静音: boolean
  /** 标签分组 id 与显示名 */
  分组: string
  分组名: string
  /** 当前标签的阅读模式开关 */
  阅读模式: boolean
  /** 最近一次截图，data URL；不放进轮询状态，避免每 800ms 传大图 */
  缩略图: string
  /** 非空表示该标签已释放渲染进程，点回时按快照重建 */
  挂起: 挂起快照 | null
  /** 唤醒后等页面加载完成再恢复的滚动位置 */
  待恢复滚动: { x: number; y: number } | null
}

interface 存储结构 {
  历史: 浏览器记录[]
  书签: 浏览器记录[]
  权限: Record<string, string[]>
  /** 用户自定义的下载目录；空时用“下载/神识下载” */
  下载目录?: string
}

let 宿主窗口: BrowserWindow | null = null
let 标签们: 标签项[] = []
let 活动id = ''
let 独立会话: Session | null = null
let 当前边界: 浏览器边界 | null = null
let 待授权队列: Array<(浏览器权限询问 & { 键: string; 标签id: string; 回调: (允许: boolean) => void })> = []
let 下载们: 浏览器下载项[] = []
let 下载对象 = new Map<string, DownloadItem>()
const 下载导航 = new Set<number>()
const 下载中地址 = new Set<string>()
let 最近下载时刻 = 0
let 查找状态 = { 关键词: '', 当前: 0, 总数: 0 }
let 存储: 存储结构 | null = null

/** 后台标签 15 分钟没有回到前台就释放渲染进程；点击标签时再重建。自检可注入更短时长，默认不变。 */
const 自动挂起毫秒 = Math.max(1000, Number(process.env.XIAOM_BROWSER_SUSPEND_MS) || 15 * 60 * 1000)
const 挂起定时器 = new Map<string, NodeJS.Timeout>()
const 状态监听者 = new Set<(状态: 内置网页状态) => void>()
let 状态广播计时: NodeJS.Timeout | null = null
const 控制台监听者 = new Set<(消息们: 浏览器控制台项[]) => void>()
const 控制台项们: 浏览器控制台项[] = []
let 控制台广播计时: NodeJS.Timeout | null = null
const 控制台上限 = 500
const 网络监听者 = new Set<(项们: 浏览器网络项[]) => void>()
const 网络项们: 浏览器网络项[] = []
const 网络请求表 = new Map<number, 浏览器网络项>()
let 网络广播计时: NodeJS.Timeout | null = null
const 网络上限 = 500

/** 订阅浏览器控制台；合并短时间内的多条日志，避免逐条刷 IPC */
export function 订阅浏览器控制台(回调: (消息们: 浏览器控制台项[]) => void): () => void {
  控制台监听者.add(回调)
  return () => {
    控制台监听者.delete(回调)
  }
}

export function 读取浏览器控制台(): 浏览器控制台项[] {
  return 控制台项们.slice()
}

export function 清空浏览器控制台(): void {
  控制台项们.length = 0
  安排控制台广播()
}

function 安排控制台广播(): void {
  if (控制台广播计时) return
  控制台广播计时 = setTimeout(() => {
    控制台广播计时 = null
    const 快照 = 读取浏览器控制台()
    for (const 监听 of [...控制台监听者]) {
      try {
        监听(快照)
      } catch {
        // 单个订阅者异常不能影响其它窗口
      }
    }
  }, 60)
}

function 记入控制台(标签id: string, 详情: { level?: number | string; message?: string; sourceUrl?: string; sourceId?: string; lineNumber?: number }): void {
  const 原文 = String(详情.message ?? '').trim()
  if (!原文) return
  // Electron 自己的安全提示不是页面日志，混进控制台会淹没真正的页面输出
  if (原文.startsWith('Electron Security Warning')) return
  const 原始级 = 详情.level
  const 级别: 浏览器控制台项['级别'] =
    原始级 === 'error' ? 'error'
      : 原始级 === 'warning' ? 'warning'
        : 原始级 === 'info' ? 'info'
          : 原始级 === 'debug' ? 'verbose'
            : Number(原始级) >= 3 ? 'error'
              : Number(原始级) === 2 ? 'warning'
                : Number(原始级) === 1 ? 'info'
                  : 'verbose'
  控制台项们.push({
    id: randomUUID(),
    标签id,
    级别,
    内容: 原文.slice(0, 4000),
    来源: String(详情.sourceUrl || 详情.sourceId || ''),
    行: Math.max(0, Number(详情.lineNumber) || 0),
    时间: Date.now()
  })
  if (控制台项们.length > 控制台上限) 控制台项们.splice(0, 控制台项们.length - 控制台上限)
  安排控制台广播()
}

/** 订阅浏览器网络请求；与状态、控制台一样由主进程合并推送，界面不轮询 */
export function 订阅浏览器网络(回调: (项们: 浏览器网络项[]) => void): () => void {
  网络监听者.add(回调)
  return () => {
    网络监听者.delete(回调)
  }
}

export function 读取浏览器网络(): 浏览器网络项[] {
  return 网络项们.slice()
}

export function 清空浏览器网络(): void {
  网络项们.length = 0
  网络请求表.clear()
  安排网络广播()
}

function 安排网络广播(): void {
  if (网络广播计时) return
  网络广播计时 = setTimeout(() => {
    网络广播计时 = null
    const 快照 = 读取浏览器网络()
    for (const 监听 of [...网络监听者]) {
      try {
        监听(快照)
      } catch {
        // 单个订阅者异常不能影响其它窗口
      }
    }
  }, 80)
}

function 网络类型名(类型: string): string {
  const 表: Record<string, string> = {
    mainFrame: '文档',
    subFrame: '子框架',
    stylesheet: '样式',
    script: '脚本',
    image: '图片',
    font: '字体',
    object: '对象',
    xhr: 'XHR',
    fetch: 'Fetch',
    ping: 'Ping',
    cspReport: 'CSP',
    media: '媒体',
    webSocket: 'WebSocket',
    other: '其它'
  }
  return 表[类型] || 类型 || '其它'
}

function 网络域名(地址: string): string {
  try {
    return new URL(地址).host
  } catch {
    return ''
  }
}

function 清理网络头(头: Record<string, string | string[]> | undefined): Array<{ 名称: string; 值: string }> {
  if (!头) return []
  const 敏感 = /^(cookie|set-cookie|authorization|proxy-authorization|x-api-key|api-key|token)$/i
  return Object.entries(头)
    .slice(0, 40)
    .map(([名称, 值]) => ({
      名称: String(名称).slice(0, 80),
      值: 敏感.test(String(名称)) ? '已隐藏' : String(Array.isArray(值) ? 值.join(', ') : 值).slice(0, 300)
    }))
}

function 标签由网络内容(内容id?: number): 标签项 | null {
  const id = Number(内容id)
  if (!id) return null
  return 标签们.find((项) => {
    try {
      return !项.视图.webContents.isDestroyed() && 项.视图.webContents.id === id
    } catch {
      return false
    }
  }) || null
}

function 标签标题(项: 标签项 | null): string {
  if (!项) return ''
  if (项.挂起) return 项.挂起.标题
  try {
    return 项.视图.webContents.getTitle() || 项.视图.webContents.getURL() || ''
  } catch {
    return ''
  }
}

function 网络项开始(详情: OnBeforeRequestListenerDetails): void {
  const 标签 = 标签由网络内容(详情.webContentsId)
  const 项: 浏览器网络项 = {
    id: randomUUID(),
    标签id: 标签?.id || 活动id,
    标签标题: 标签标题(标签),
    方法: String(详情.method || 'GET').toUpperCase(),
    地址: String(详情.url || ''),
    域名: 网络域名(String(详情.url || '')),
    类型: 网络类型名(String(详情.resourceType || 'other')),
    状态: '进行中',
    状态码: 0,
    状态文本: '',
    开始时间: Date.now(),
    耗时: 0,
    错误: '',
    请求头: [],
    响应头: []
  }
  网络项们.push(项)
  网络请求表.set(详情.id, 项)
  if (网络项们.length > 网络上限) {
    const 旧 = 网络项们.splice(0, 网络项们.length - 网络上限)
    for (const [请求id, 请求项] of 网络请求表) {
      if (旧.some((项) => 项.id === 请求项.id)) 网络请求表.delete(请求id)
    }
  }
  安排网络广播()
}

function 网络项请求头(详情: OnBeforeSendHeadersListenerDetails): void {
  const 项 = 网络请求表.get(详情.id)
  if (!项) return
  项.请求头 = 清理网络头(详情.requestHeaders)
  安排网络广播()
}

function 网络项完成(详情: OnCompletedListenerDetails): void {
  const 项 = 网络请求表.get(详情.id)
  if (!项) return
  const 状态码 = Math.max(0, Number(详情.statusCode) || 0)
  项.状态码 = 状态码
  项.状态文本 = String(详情.statusLine || '').slice(0, 160)
  项.响应头 = 清理网络头(详情.responseHeaders)
  项.耗时 = Math.max(0, Date.now() - 项.开始时间)
  const 完成错误 = String(详情.error || '').trim()
  项.错误 = 完成错误 && 完成错误 !== 'net::OK' ? 完成错误.slice(0, 500) : ''
  项.状态 = 项.错误 || 状态码 >= 400 ? '失败' : '成功'
  网络请求表.delete(详情.id)
  安排网络广播()
}

function 网络项失败(详情: OnErrorOccurredListenerDetails): void {
  const 项 = 网络请求表.get(详情.id)
  if (!项) return
  项.状态 = '失败'
  项.状态码 = 0
  项.状态文本 = ''
  项.错误 = String(详情.error || '请求失败').slice(0, 500)
  项.耗时 = Math.max(0, Date.now() - 项.开始时间)
  网络请求表.delete(详情.id)
  安排网络广播()
}

function 网络项重定向(详情: OnBeforeRedirectListenerDetails): void {
  const 项 = 网络请求表.get(详情.id)
  if (!项) return
  项.状态 = '重定向'
  项.状态码 = Math.max(0, Number(详情.statusCode) || 0)
  项.重定向至 = String(详情.redirectURL || '')
  安排网络广播()
}

function 清理标签网络(标签id: string): void {
  if (!标签id) return
  for (let 序 = 网络项们.length - 1; 序 >= 0; 序 -= 1) {
    if (网络项们[序].标签id === 标签id) 网络项们.splice(序, 1)
  }
  for (const [请求id, 项] of 网络请求表) {
    if (项.标签id === 标签id) 网络请求表.delete(请求id)
  }
  安排网络广播()
}

/** 订阅浏览器状态变化；主进程推送完整状态，界面不再轮询 */
export function 订阅内置浏览器状态(回调: (状态: 内置网页状态) => void): () => void {
  状态监听者.add(回调)
  return () => {
    状态监听者.delete(回调)
  }
}

/** 合并短时间内的多次变化，避免加载过程中每个事件都传一遍完整状态 */
function 安排状态广播(): void {
  if (状态广播计时) return
  状态广播计时 = setTimeout(() => {
    状态广播计时 = null
    let 状态: 内置网页状态
    try {
      状态 = 读取内置浏览器状态()
    } catch {
      广播全部('运行时:变化', { 键: '浏览器', 时间: Date.now() })
      return
    }
    广播全部('运行时:变化', { 键: '浏览器', 时间: Date.now(), 浏览器: 状态 })
    if (状态监听者.size === 0) return
    for (const 回调 of [...状态监听者]) {
      try {
        回调(状态)
      } catch {
        // 单个订阅者出错不影响其余界面
      }
    }
  }, 40)
}

function 取消挂起定时器(id: string): void {
  const 计时 = 挂起定时器.get(id)
  if (计时) clearTimeout(计时)
  挂起定时器.delete(id)
}

function 安排挂起(项: 标签项): void {
  取消挂起定时器(项.id)
  // 固定标签是用户的常驻页面，不参与自动挂起；仍可手动挂起释放内存。
  if (项.id === 活动id || 项.挂起 || 项.固定) return
  挂起定时器.set(
    项.id,
    setTimeout(() => {
      挂起定时器.delete(项.id)
      void 挂起标签(项.id).catch(() => undefined)
    }, 自动挂起毫秒)
  )
}

function 取消全部挂起定时器(): void {
  for (const 计时 of 挂起定时器.values()) clearTimeout(计时)
  挂起定时器.clear()
}

const 权限中文: Record<string, string> = {
  media: '摄像头/麦克风',
  geolocation: '定位',
  notifications: '通知',
  midi: 'MIDI 设备',
  midiSysex: 'MIDI 系统独占',
  'midi-sysex': 'MIDI 系统独占',
  clipboardRead: '读取剪贴板',
  clipboardSanitizedWrite: '写入剪贴板',
  'clipboard-read': '读取剪贴板',
  'clipboard-sanitized-write': '写入剪贴板',
  fullscreen: '全屏',
  openExternal: '打开外部应用',
  pointerLock: '锁定鼠标',
  displayCapture: '屏幕录制',
  'display-capture': '屏幕录制',
  idleDetection: '空闲检测',
  'idle-detection': '空闲检测',
  speakerSelection: '选择扬声器',
  'speaker-selection': '选择扬声器',
  storageAccess: '跨站存储',
  'storage-access': '跨站存储',
  'top-level-storage-access': '顶层跨站存储',
  'window-management': '窗口管理',
  mediaKeySystem: '受保护内容',
  'media-key-system': '受保护内容'
}

function 权限名称(权限: string): string {
  return 权限中文[权限] || String(权限 || '未知权限')
}

function 数据文件(): string {
  const 目录 = join(数据目录(), '浏览器')
  if (!existsSync(目录)) mkdirSync(目录, { recursive: true })
  const 文件 = join(目录, '数据.json')
  // 旧版浏览器历史/书签在 userData\浏览器；首次启动时复制到软件数据目录，不删旧文件
  const 旧文件 = join(app.getPath('userData'), '浏览器', '数据.json')
  if (!existsSync(文件) && existsSync(旧文件)) {
    try {
      copyFileSync(旧文件, 文件)
    } catch {
      // 复制失败就按空存储启动，不阻断浏览
    }
  }
  return 文件
}

function 读存储(): 存储结构 {
  if (存储) return 存储
  const 空: 存储结构 = { 历史: [], 书签: [], 权限: {} }
  try {
    const 文件 = 数据文件()
    if (!existsSync(文件)) {
      存储 = 空
      return 存储
    }
    const 原文 = JSON.parse(readFileSync(文件, 'utf8')) as Partial<存储结构>
    存储 = {
      历史: Array.isArray(原文.历史) ? 原文.历史.filter((项) => typeof 项?.地址 === 'string').slice(0, 5000) : [],
      书签: Array.isArray(原文.书签) ? 原文.书签.filter((项) => typeof 项?.地址 === 'string').slice(0, 1000) : [],
      权限: 原文.权限 && typeof 原文.权限 === 'object' ? 原文.权限 : {},
      下载目录: typeof 原文.下载目录 === 'string' && 原文.下载目录.trim() ? 原文.下载目录 : undefined
    }
  } catch {
    存储 = 空
  }
  return 存储
}

function 写存储(): void {
  if (!存储) return
  try {
    writeFileSync(数据文件(), JSON.stringify(存储, null, 2), 'utf8')
  } catch {
    // 浏览器数据写盘失败不阻断浏览
  }
}

function 下载目录(): string {
  const 自定义 = 读存储().下载目录
  if (自定义 && isAbsolute(自定义)) return 自定义
  return 默认下载目录()
}

function 确保目录(目录: string): string {
  if (!existsSync(目录)) mkdirSync(目录, { recursive: true })
  return 目录
}

function 来源(地址: string): string {
  try {
    const 对象 = new URL(地址)
    return `${对象.protocol}//${对象.host}`
  } catch {
    return ''
  }
}

function 已允许(来源地址: string, 权限: string): boolean {
  const 站 = 来源(来源地址)
  return Boolean(站 && 读存储().权限[站]?.includes(权限))
}

function 记入历史(地址: string, 标题: string): void {
  if (!/^(https?|file):\/\//i.test(地址)) return
  const 库 = 读存储()
  const 上一条 = 库.历史[0]
  if (上一条 && 上一条.地址 === 地址 && 上一条.标题 === (标题 || '未命名页面')) return
  库.历史.unshift({ id: randomUUID(), 地址, 标题: 标题 || '未命名页面', 时间: Date.now() })
  if (库.历史.length > 5000) 库.历史.length = 5000
  写存储()
}

function 空白状态(): 内置网页状态 {
  return {
    地址: '',
    标题: '',
    加载中: false,
    可后退: false,
    可前进: false,
    错误: '',
    标签们: [],
    活动标签: '',
    缩放: 1,
    查找: { ...查找状态 },
    下载们: [...下载们].slice(0, 20),
    待授权: 待授权队列[0] ? { id: 待授权队列[0].id, 来源: 待授权队列[0].来源, 权限: 待授权队列[0].权限 } : null
  }
}

export function 网页会话(): Session {
  if (独立会话) return 独立会话
  独立会话 = session.fromPartition('persist:神识内置浏览器')
  独立会话.setPermissionRequestHandler((内容, 权限, 回调, 详情) => {
    const 地址 = String(详情?.requestingUrl || 内容?.getURL() || '')
    if (已允许(地址, 权限)) {
      回调(true)
      return
    }
    const 请求: 浏览器权限询问 & { 键: string; 标签id: string; 回调: (允许: boolean) => void } = {
      id: randomUUID(),
      来源: 来源(地址) || '未知站点',
      权限: 权限名称(权限),
      键: String(权限 || ''),
      标签id: 标签们.find((项) => 项.视图.webContents === 内容)?.id || 活动id,
      回调
    }
    // 单槽会静默拒绝并发请求：改为队列，前一个答复后依次发起确认
    待授权队列.push(请求)
    安排状态广播()
  })
  独立会话.setPermissionCheckHandler((_内容, 权限, 来源地址) => 已允许(String(来源地址 || ''), 权限))

  // 只做旁观记录，不修改请求；请求头和响应头会在界面里隐藏 Cookie/Authorization 等敏感字段。
  const 网络 = 独立会话.webRequest
  const 网络过滤 = { urls: ['*://*/*'] }
  网络.onBeforeRequest(网络过滤, (详情, 回调) => {
    网络项开始(详情)
    回调({})
  })
  网络.onBeforeSendHeaders(网络过滤, (详情, 回调) => {
    网络项请求头(详情)
    回调({ requestHeaders: 详情.requestHeaders })
  })
  网络.onBeforeRedirect(网络过滤, (详情) => 网络项重定向(详情))
  网络.onCompleted(网络过滤, (详情) => 网络项完成(详情))
  网络.onErrorOccurred(网络过滤, (详情) => 网络项失败(详情))

  独立会话.on('will-download', async (_事件, 项, 来源内容) => {
    const id = randomUUID()
    const 来源id = Number(来源内容?.id)
    if (来源id) 下载导航.add(来源id)
    const 目录 = 确保目录(下载目录())
    const 原名 = basename(String(项.getFilename() || '下载文件')).replace(/[\\/:*?"<>|]/g, '_')
    const 下载地址 = String(项.getURL() || '')
    下载中地址.add(下载地址)
    最近下载时刻 = Date.now()
    const 清下载误报 = () => {
      const 来源标签 =
        标签们.find((标签项) => 来源id && 标签项.视图.webContents.id === 来源id) ||
        标签们.find((标签项) => 标签项.id === 活动id)
      if (来源标签 && 来源标签.错误 === '网页加载失败，请检查网址或网络') 来源标签.错误 = ''
    }
    清下载误报()
    setTimeout(清下载误报, 600)
    setTimeout(清下载误报, 1600)
    let 目标 = join(目录, 原名)
    if (existsSync(目标)) 目标 = join(目录, `${Date.now()}_${原名}`)

    // 网页不能静默把文件落到本机：先暂停下载，问过用户再写盘
    项.pause()
    let 同意 = false
    try {
      const 确认 = await dialog.showMessageBox({
        type: 'question',
        title: '下载文件',
        message: `允许下载「${原名}」吗？`,
        detail: `来源：${下载地址}\n保存到：${目标}`,
        buttons: ['下载', '取消'],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      })
      同意 = 确认.response === 0
    } catch {
      同意 = false
    }
    if (!同意) {
      项.cancel()
      if (来源id) 下载导航.delete(来源id)
      下载中地址.delete(下载地址)
      安排状态广播()
      return
    }
    项.setSavePath(目标)
    项.resume()

    const 记录: 浏览器下载项 = {
      id,
      文件名: 原名,
      地址: 下载地址,
      状态: '下载中',
      已收字节: 0,
      总字节: Math.max(0, Number(项.getTotalBytes()) || 0),
      保存路径: 目标
    }
    下载们.unshift(记录)
    下载对象.set(id, 项)
    安排状态广播()
    const 更新 = () => {
      const 位置 = 下载们.findIndex((项2) => 项2.id === id)
      if (位置 < 0) return
      下载们[位置] = {
        ...下载们[位置],
        已收字节: Math.max(0, Number(项.getReceivedBytes()) || 0),
        总字节: Math.max(0, Number(项.getTotalBytes()) || 0)
      }
      安排状态广播()
    }
    项.on('updated', 更新)
    项.once('done', (_事件2, 状态) => {
      const 位置 = 下载们.findIndex((项2) => 项2.id === id)
      if (位置 >= 0) {
        下载们[位置] = {
          ...下载们[位置],
          已收字节: Math.max(0, Number(项.getReceivedBytes()) || 0),
          状态: 状态 === 'completed' ? '已完成' : 状态 === 'cancelled' ? '已取消' : '失败',
          错误: 状态 === 'completed' || 状态 === 'cancelled' ? undefined : '下载未完成'
        }
      }
      下载对象.delete(id)
      if (来源id) 下载导航.delete(来源id)
      下载中地址.delete(下载地址)
      安排状态广播()
    })
  })
  return 独立会话
}

function 导航被取消(错误: unknown): boolean {
  const 文本 = 错误 instanceof Error ? 错误.message : String(错误 || '')
  return /ERR_ABORTED|ERR_BLOCKED_BY_CLIENT|ERR_BLOCKED_BY_RESPONSE|\(-3\)/i.test(文本)
}

function 是下载导航(地址: string): boolean {
  return Boolean(地址) && 下载中地址.has(地址)
}

function 刚触发下载(): boolean {
  return 最近下载时刻 > 0 && Date.now() - 最近下载时刻 < 8000
}

function 中文加载错误(错误码: number): string {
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

function 规范数据地址(原文: string): string {
  const 逗号 = 原文.indexOf(',')
  if (逗号 < 0) throw new Error('data: 地址格式不正确')
  let 头 = 原文.slice(0, 逗号)
  const 数据 = 原文.slice(逗号 + 1)
  if (/^data:(text\/html|text\/plain)(;|,)?/i.test(头) && !/;charset=/i.test(头) && !/;base64(;|$)/i.test(头)) {
    头 += ';charset=utf-8'
  }
  const 编码 = /;base64(;|$)/i.test(头) ? 数据 : 数据.replace(/[^\x00-\x7F]+/g, (字符) => encodeURIComponent(字符))
  return `${头},${编码}`
}

function 规范地址(输入: string): string {
  const 原文 = String(输入 ?? '').trim()
  if (!原文) return 'https://cn.bing.com'
  if (/^about:/i.test(原文)) {
    if (!/^about:(blank|srcdoc|newtab)(?:[#?].*)?$/i.test(原文)) throw new Error('只支持 about:blank 这类空白页地址')
    return 原文
  }
  if (/^data:/i.test(原文)) {
    if (!/^data:(text\/html|text\/plain|image\/[a-z0-9.+-]+)(;[^,]*)?,/i.test(原文)) {
      throw new Error('只支持文本或图片类型的 data: 地址')
    }
    return 规范数据地址(原文)
  }
  if (/^file:/i.test(原文)) {
    let 对象: URL
    try {
      对象 = new URL(原文)
    } catch {
      throw new Error('本地文件地址格式不正确')
    }
    return 对象.href
  }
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
  if (isAbsolute(原文) || /^[a-z]:[\\/]/i.test(原文) || /^\\\\[^\\]+\\/i.test(原文)) return pathToFileURL(原文).href
  if (/^[\w.-]+\.\w{2,}(?::\d+)?(?:\/.*)?$/.test(原文) || /^localhost(?::\d+)?(?:\/.*)?$/i.test(原文)) {
    return `${/^localhost/i.test(原文) ? 'http' : 'https'}://${原文}`
  }
  return `https://cn.bing.com/search?q=${encodeURIComponent(原文)}`
}

function 活动标签(): 标签项 | null {
  return 标签们.find((项) => 项.id === 活动id) || null
}

function 隐藏全部(): void {
  for (const 项 of 标签们) {
    try {
      项.视图.setVisible(false)
    } catch {
      // 已销毁
    }
  }
}

function 应用边界(视图: WebContentsView, 窗口: BrowserWindow, 边界: 浏览器边界): void {
  const [宽, 高] = 窗口.getContentSize()
  const x = Math.max(0, Math.round(Number(边界.x) || 0))
  const y = Math.max(0, Math.round(Number(边界.y) || 0))
  const width = Math.max(1, Math.min(Math.round(Number(边界.width) || 1), 宽 - x))
  const height = Math.max(1, Math.min(Math.round(Number(边界.height) || 1), 高 - y))
  // 尺寸没变就不要再 setBounds：浮窗里 ResizeObserver 和原生视图重排会互相触发，
  // 每帧重建一次 surface 会把主进程内存冲到几个 G
  const 旧 = 视图.getBounds()
  if (旧.x === x && 旧.y === y && 旧.width === width && 旧.height === height) return
  视图.setBounds({ x, y, width, height })
}

function 绑定事件(项: 标签项): void {
  const 内容 = 项.视图.webContents
  内容.on('did-start-loading', () => {
    项.加载中 = true
    项.错误 = ''
    // 新页面不继承上一页的阅读模式样式
    项.阅读模式 = false
    查找状态 = { 关键词: '', 当前: 0, 总数: 0 }
    安排状态广播()
  })
  内容.on('console-message', (第一个, 等级, 消息, 行, 来源) => {
    const 事件参数 = (第一个 as { params?: { level?: number | string; message?: string; sourceUrl?: string; sourceId?: string; lineNumber?: number }; message?: string }) 
    if (事件参数?.params && typeof 事件参数.params.message === 'string') {
      记入控制台(项.id, 事件参数.params)
    } else if (typeof 事件参数?.message === 'string') {
      记入控制台(项.id, 事件参数)
    } else {
      记入控制台(项.id, { level: 等级, message: 消息, sourceUrl: 来源, lineNumber: 行 })
    }
  })
  内容.on('did-stop-loading', () => {
    项.加载中 = false
    安排状态广播()
  })
  内容.on('did-fail-load', (_事件, 错误码, _描述, _地址, 主框架) => {
    if (!主框架 || 错误码 === -3) return
    if (下载导航.has(内容.id) || 是下载导航(String(_地址 || '')) || 刚触发下载()) {
      项.错误 = ''
      项.加载中 = false
      安排状态广播()
      return
    }
    项.错误 = 中文加载错误(错误码)
    项.视图.setVisible(false)
    安排状态广播()
  })
  内容.on('did-navigate', (_事件, 地址) => {
    项.错误 = ''
    if (项.id === 活动id) 记入历史(地址, 内容.getTitle())
    安排状态广播()
  })
  内容.on('did-navigate-in-page', (_事件, 地址, 主框架) => {
    项.错误 = ''
    if (主框架 && 项.id === 活动id) 记入历史(地址, 内容.getTitle())
    安排状态广播()
  })
  内容.on('page-title-updated', (_事件, 标题) => {
    if (项.id === 活动id) 记入历史(内容.getURL(), 标题)
    安排状态广播()
  })
  内容.on('found-in-page', (_事件, 结果) => {
    查找状态 = {
      ...查找状态,
      当前: Math.max(0, Number(结果?.activeMatchOrdinal) || 0),
      总数: Math.max(0, Number(结果?.matches) || 0)
    }
    安排状态广播()
  })
  内容.on('did-finish-load', () => {
    // 唤醒后的滚动位置只能等页面真正加载完再恢复；阅读模式样式也要重放
    if (项.阅读模式) void 重放阅读模式(内容).catch(() => undefined)
    const 滚动 = 项.待恢复滚动
    if (滚动) {
      项.待恢复滚动 = null
      void 内容
        .executeJavaScript(`window.scrollTo(${Math.max(0, Math.round(滚动.x))}, ${Math.max(0, Math.round(滚动.y))})`, true)
        .catch(() => undefined)
    }
    安排状态广播()
  })
  内容.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      try {
        void 新建标签(宿主窗口, url, 当前边界 ?? undefined)
      } catch (错误) {
        // 宿主窗口已销毁等同步异常不能穿透 Electron 事件处理器
        console.warn('打开新标签失败：', 错误)
      }
    }
    return { action: 'deny' }
  })
}

function 创建网页视图(): WebContentsView {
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
  return 视图
}

function 创建标签(窗口: BrowserWindow, 地址: string, 边界?: 浏览器边界): 标签项 {
  宿主窗口 = 窗口
  if (边界) 当前边界 = 边界
  const 视图 = 创建网页视图()
  const 旧活动 = 活动标签()
  const 项: 标签项 = {
    id: randomUUID(),
    视图,
    错误: '',
    加载中: true,
    固定: false,
    静音: false,
    分组: '',
    分组名: '',
    阅读模式: false,
    缩略图: '',
    挂起: null,
    待恢复滚动: null
  }
  标签们.push(项)
  活动id = 项.id
  绑定事件(项)
  窗口.contentView.addChildView(视图)
  隐藏全部()
  视图.setVisible(true)
  if (当前边界) 应用边界(视图, 窗口, 当前边界)
  if (旧活动 && 旧活动.id !== 项.id) 安排挂起(旧活动)
  取消挂起定时器(项.id)
  void 视图.webContents.loadURL(地址).catch((错误) => {
    if (导航被取消(错误) || 下载导航.has(项.视图.webContents.id) || 是下载导航(地址) || 刚触发下载()) return
    if (!项.错误) 项.错误 = '网页加载失败，请检查网址或网络'
    安排状态广播()
  })
  安排状态广播()
  return 项
}

function 清理标签(项: 标签项): void {
  取消挂起定时器(项.id)
  清理标签网络(项.id)
  const 位置 = 标签们.findIndex((标签) => 标签.id === 项.id)
  if (位置 >= 0) 标签们.splice(位置, 1)
  // 该标签触发的下载导航标记随标签一起清理，避免 webContents.id 复用误判
  try {
    下载导航.delete(项.视图.webContents.id)
  } catch {
    // webContents 已销毁
  }
  try {
    宿主窗口?.contentView.removeChildView(项.视图)
  } catch {
    // 窗口销毁过程中移除失败无需处理
  }
  try {
    项.视图.webContents.close({ waitForBeforeUnload: false })
  } catch {
    // 已销毁
  }
}

export function 打开内置浏览器(窗口: BrowserWindow, 地址?: string, 边界?: 浏览器边界): 内置网页状态 {
  const 目标 = 规范地址(地址 ?? '')
  const 现有 = 活动标签()
  if (!现有) {
    const 新项 = 创建标签(窗口, 目标, 边界)
    活动id = 新项.id
  } else {
    const 旧宿主 = 宿主窗口
    if (边界) 当前边界 = 边界
    // 已经挂在这个窗口上：只按边界校正可见性，不再 add/remove 视图。
    // 反复迁移会让两个窗口互相抢焦点、主进程内存一路涨到几个 G。
    if (旧宿主 === 窗口) {
      if (当前边界) 应用边界(现有.视图, 窗口, 当前边界)
      let 现址 = ''
      try {
        现址 = 现有.视图.webContents.getURL()
      } catch {
        现址 = ''
      }
      // 地址栏再次前往时要真正导航；同址（忽略末尾斜杠）只校正边界，保留滚动位置。
      if (目标 && 目标.replace(/\/+$/, '') !== 现址.replace(/\/+$/, '')) {
        现有.错误 = ''
        查找状态 = { 关键词: '', 当前: 0, 总数: 0 }
        void 现有.视图.webContents.loadURL(目标).catch((错误) => {
          if (导航被取消(错误) || 下载导航.has(现有.视图.webContents.id) || 是下载导航(目标) || 刚触发下载()) return
          if (!现有.错误) 现有.错误 = '网页加载失败，请检查网址或网络'
        })
      }
      现有.视图.setVisible(!现有.错误)
      安排状态广播()
      return 读取内置浏览器状态()
    }
    if (旧宿主 && !旧宿主.isDestroyed()) {
      try {
        旧宿主.contentView.removeChildView(现有.视图)
      } catch {
        // 旧窗口销毁中，忽略
      }
    }
    宿主窗口 = 窗口
    窗口.contentView.addChildView(现有.视图)
    现有.视图.setVisible(true)
    现有.错误 = ''
    查找状态 = { 关键词: '', 当前: 0, 总数: 0 }
    // 同址复用（例如浮窗关掉后主窗把视图接回来）不重新加载，避免白屏和丢滚动位置
    let 现址 = ''
    try {
      现址 = 现有.视图.webContents.getURL()
    } catch {
      现址 = ''
    }
    if (目标 && 目标 !== 现址) void 现有.视图.webContents.loadURL(目标).catch((错误) => {
      if (导航被取消(错误) || 下载导航.has(现有.视图.webContents.id) || 是下载导航(目标) || 刚触发下载()) return
      if (!现有.错误) 现有.错误 = '网页加载失败，请检查网址或网络'
      安排状态广播()
    })
  }
  安排状态广播()
  return 读取内置浏览器状态()
}

export async function 新建标签(窗口: BrowserWindow | null, 地址?: string, 边界?: 浏览器边界): Promise<内置网页状态> {
  if (!窗口) throw new Error('浏览器宿主窗口不可用')
  const 目标 = 规范地址(地址 ?? '')
  const 项 = 创建标签(窗口, 目标, 边界)
  活动id = 项.id
  return 读取内置浏览器状态()
}

export async function 切换标签(id: string): Promise<内置网页状态> {
  const 目标 = 标签们.find((项) => 项.id === id)
  if (!目标) throw new Error('标签页不存在')
  const 旧活动 = 活动标签()
  if (旧活动 && 旧活动.id !== 目标.id) void 取消选择元素()
  活动id = 目标.id
  if (旧活动 && 旧活动.id !== 目标.id) 安排挂起(旧活动)
  取消挂起定时器(目标.id)
  if (目标.挂起) {
    await 唤醒标签(目标.id)
  } else {
    隐藏全部()
    目标.视图.setVisible(!目标.错误)
    if (宿主窗口 && 当前边界) 应用边界(目标.视图, 宿主窗口, 当前边界)
  }
  安排状态广播()
  return 读取内置浏览器状态()
}

export async function 关闭标签(id?: string): Promise<内置网页状态> {
  const 项 = 标签们.find((标签) => 标签.id === (id || 活动id))
  if (!项) return 读取内置浏览器状态()
  if (待授权队列.some((询问) => 询问.标签id === 项.id)) {
    for (const 询问 of 待授权队列) {
      if (询问.标签id !== 项.id) continue
      try {
        询问.回调(false)
      } catch {
        // 页面已销毁
      }
    }
    待授权队列 = 待授权队列.filter((询问) => 询问.标签id !== 项.id)
  }
  const 位置 = 标签们.findIndex((标签) => 标签.id === 项.id)
  清理标签(项)
  if (标签们.length === 0) {
    活动id = ''
    安排状态广播()
    return 读取内置浏览器状态()
  }
  const 下一个 = 标签们[Math.min(位置, 标签们.length - 1)]
  活动id = 下一个.id
  取消挂起定时器(下一个.id)
  if (下一个.挂起) {
    await 唤醒标签(下一个.id)
  } else {
    隐藏全部()
    下一个.视图.setVisible(!下一个.错误)
    if (宿主窗口 && 当前边界) 应用边界(下一个.视图, 宿主窗口, 当前边界)
  }
  安排状态广播()
  return 读取内置浏览器状态()
}

/** 关闭除指定标签以外的其他标签；固定标签默认保留，避免误关长期挂着的页面 */
export async function 关闭其他标签(id: string): Promise<内置网页状态> {
  const 保留 = 标签们.find((项) => 项.id === id)
  if (!保留) return 读取内置浏览器状态()
  for (const 项 of [...标签们]) {
    if (项.id === id || 项.固定) continue
    if (待授权队列.some((询问) => 询问.标签id === 项.id)) {
      for (const 询问 of 待授权队列) {
        if (询问.标签id !== 项.id) continue
        try {
          询问.回调(false)
        } catch {
          // 页面已销毁
        }
      }
      待授权队列 = 待授权队列.filter((询问) => 询问.标签id !== 项.id)
    }
    清理标签(项)
  }
  活动id = 保留.id
  取消挂起定时器(保留.id)
  if (保留.挂起) {
    await 唤醒标签(保留.id)
  } else {
    隐藏全部()
    保留.视图.setVisible(!保留.错误)
    if (宿主窗口 && 当前边界) 应用边界(保留.视图, 宿主窗口, 当前边界)
  }
  安排状态广播()
  return 读取内置浏览器状态()
}

/**
 * 释放后台标签的渲染进程。先把地址、标题、前进后退记录、缩放和滚动位置存进快照，
 * 再销毁 WebContentsView；点回该标签时由 唤醒标签() 重建。
 */
export async function 挂起标签(id: string): Promise<内置网页状态> {
  const 项 = 标签们.find((标签) => 标签.id === String(id))
  if (!项) throw new Error('标签页不存在')
  if (项.id === 活动id) throw new Error('当前标签正在显示，切换到其他标签后才能挂起')
  if (项.挂起) return 读取内置浏览器状态()
  if (待授权队列.some((询问) => 询问.标签id === 项.id)) throw new Error('标签正在等待站点权限，暂不能挂起')

  const 内容 = 项.视图.webContents
  let 快照: 挂起快照 = {
    地址: '',
    标题: '新标签页',
    导航条目: null,
    导航索引: -1,
    滚动: { x: 0, y: 0 },
    缩放: 1
  }
  if (!内容.isDestroyed()) {
    let 滚动 = { x: 0, y: 0 }
    try {
      const 值 = (await 内容.executeJavaScript('({x: window.scrollX || 0, y: window.scrollY || 0})', true)) as {
        x?: number
        y?: number
      }
      滚动 = { x: Math.max(0, Number(值?.x) || 0), y: Math.max(0, Number(值?.y) || 0) }
    } catch {
      // 页面禁止脚本或正在卸载时保留默认位置
    }
    let 导航条目: NavigationEntry[] | null = null
    let 导航索引 = -1
    try {
      导航条目 = 内容.navigationHistory.getAllEntries()
      导航索引 = 内容.navigationHistory.getActiveIndex()
    } catch {
      // 某些瞬时页面没有可恢复的导航栈
    }
    快照 = {
      地址: 内容.getURL(),
      标题: 内容.getTitle() || '新标签页',
      导航条目,
      导航索引,
      滚动,
      缩放: Number(内容.getZoomFactor()) || 1
    }
  }

  取消挂起定时器(项.id)
  try {
    项.视图.setVisible(false)
    宿主窗口?.contentView.removeChildView(项.视图)
  } catch {
    // 宿主窗口已销毁
  }
  项.挂起 = 快照
  项.加载中 = false
  try {
    内容.close({ waitForBeforeUnload: false })
  } catch {
    // 已销毁
  }
  安排状态广播()
  return 读取内置浏览器状态()
}

/** 重建被挂起标签的 WebContentsView，并恢复地址、导航栈、缩放与滚动位置 */
export async function 唤醒标签(id: string): Promise<内置网页状态> {
  const 项 = 标签们.find((标签) => 标签.id === String(id))
  if (!项) throw new Error('标签页不存在')
  const 快照 = 项.挂起
  if (!快照) return 读取内置浏览器状态()
  const 窗口 = 宿主窗口
  if (!窗口 || 窗口.isDestroyed()) throw new Error('浏览器宿主窗口不可用，暂时无法唤醒标签')

  const 视图 = 创建网页视图()
  项.视图 = 视图
  项.挂起 = null
  项.错误 = ''
  项.加载中 = true
  项.待恢复滚动 = 快照.滚动
  绑定事件(项)
  窗口.contentView.addChildView(视图)
  隐藏全部()
  视图.setVisible(true)
  if (当前边界) 应用边界(视图, 窗口, 当前边界)
  try {
    视图.webContents.setZoomFactor(快照.缩放 || 1)
    if (项.静音) 视图.webContents.setAudioMuted(true)
  } catch {
    // 页面尚未就绪
  }

  const 内容 = 视图.webContents
  const 回退加载 = () => {
    if (!快照.地址) return
    void 内容.loadURL(快照.地址).catch((错误) => {
      if (导航被取消(错误)) return
      项.加载中 = false
      if (!项.错误) 项.错误 = '网页恢复失败，请检查网址或网络'
      安排状态广播()
    })
  }
  if (快照.导航条目 && 快照.导航条目.length > 0) {
    void 内容.navigationHistory
      .restore({ entries: 快照.导航条目, index: Math.max(0, 快照.导航索引) })
      .catch(() => 回退加载())
  } else {
    回退加载()
  }
  安排状态广播()
  return 读取内置浏览器状态()
}

/** 浏览器原生视图诊断：确认视图是否真的挂在宿主窗口上、是否可见、边界是否正确 */
export function 浏览器视图诊断(): {
  宿主: boolean
  活动标签: string
  可见: boolean
  已挂载: boolean
  边界: { x: number; y: number; width: number; height: number } | null
  挂起: boolean
} {
  const 项 = 活动标签()
  const 视图 = 项?.视图
  let 已挂载 = false
  try {
    已挂载 = Boolean(项 && 宿主窗口 && 宿主窗口.contentView.children.includes(项.视图))
  } catch {
    已挂载 = false
  }
  return {
    宿主: Boolean(宿主窗口 && !宿主窗口.isDestroyed()),
    活动标签: 项?.id || '',
    可见: Boolean(视图 && !项?.挂起 && 视图.getVisible()),
    已挂载,
    边界: 视图 ? 视图.getBounds() : null,
    挂起: Boolean(项?.挂起)
  }
}

export function 移动标签(id: string, 目标序: number): 内置网页状态 {
  const 从 = 标签们.findIndex((项) => 项.id === id)
  if (从 < 0) throw new Error('标签页不存在')
  const 到 = Math.max(0, Math.min(标签们.length - 1, Math.round(Number(目标序) || 0)))
  if (从 === 到) return 读取内置浏览器状态()
  const [项] = 标签们.splice(从, 1)
  标签们.splice(到, 0, 项)
  安排状态广播()
  return 读取内置浏览器状态()
}

export function 设置标签(id: string, 选项: { 固定?: boolean; 静音?: boolean; 分组?: string; 分组名?: string }): 内置网页状态 {
  const 项 = 标签们.find((标签) => 标签.id === id)
  if (!项) throw new Error('标签页不存在')
  if (typeof 选项.固定 === 'boolean') {
    项.固定 = 选项.固定
    if (项.固定) 取消挂起定时器(项.id)
    else if (项.id !== 活动id) 安排挂起(项)
  }
  if (typeof 选项.静音 === 'boolean') {
    项.静音 = 选项.静音
    if (!项.挂起) {
      try {
        项.视图.webContents.setAudioMuted(选项.静音)
      } catch {
        // 页面已销毁
      }
    }
  }
  if (typeof 选项.分组 === 'string') {
    项.分组 = 选项.分组.trim()
    if (!项.分组) 项.分组名 = ''
  }
  if (typeof 选项.分组名 === 'string') {
    项.分组名 = 选项.分组名.trim()
    // 同一分组的标签共用名称，后改的覆盖先前的
    if (项.分组) {
      for (const 标签 of 标签们) {
        if (标签.分组 === 项.分组) 标签.分组名 = 项.分组名
      }
    }
  }
  安排状态广播()
  return 读取内置浏览器状态()
}

/** 抓一张 160×90 的缩略图；隐藏标签不主动抓，保留上一次的画面 */
async function 抓标签缩略图(项: 标签项): Promise<void> {
  if (项.挂起 || 项.视图.webContents.isDestroyed() || 项.id !== 活动id || 项.错误) return
  try {
    const 图 = await 项.视图.webContents.capturePage()
    if (图.isEmpty()) return
    const 小图 = 图.resize({ width: 160, height: 90, quality: 'good' })
    项.缩略图 = `data:image/jpeg;base64,${小图.toJPEG(68).toString('base64')}`
  } catch {
    // 页面切换或窗口销毁时截图失败不影响浏览
  }
}

/** 兼容不同 Electron 版本的可见性读取：WebContentsView 没有公开 getVisible 时按活动标签判断 */
function 标签可见(项: 标签项): boolean {
  return 项.id === 活动id && !项.错误 && !项.挂起
}

export async function 捕获活动标签缩略图(): Promise<Record<string, string>> {
  const 项 = 活动标签()
  if (项 && 标签可见(项)) await 抓标签缩略图(项)
  const 结果: Record<string, string> = {}
  for (const 标签 of 标签们) {
    if (标签.缩略图) 结果[标签.id] = 标签.缩略图
  }
  return 结果
}

const 阅读模式样式 = `
html.__shenshi_reader body { background: #fbfbfa !important; }
html.__shenshi_reader nav, html.__shenshi_reader footer, html.__shenshi_reader header,
html.__shenshi_reader aside, html.__shenshi_reader .ad, html.__shenshi_reader .ads,
html.__shenshi_reader .advertisement, html.__shenshi_reader .sidebar, html.__shenshi_reader .comment,
html.__shenshi_reader .comments, html.__shenshi_reader .related, html.__shenshi_reader .recommend,
html.__shenshi_reader .popup, html.__shenshi_reader .modal, html.__shenshi_reader .cookie-banner,
html.__shenshi_reader .newsletter, html.__shenshi_reader iframe[src*="ads"],
html.__shenshi_reader script[src*="ads"] { display: none !important; }
html.__shenshi_reader article, html.__shenshi_reader main, html.__shenshi_reader [role="main"] {
  max-width: 720px !important; margin: 0 auto !important; padding: 40px 20px !important;
  font-size: 18px !important; line-height: 1.8 !important; color: #252525 !important;
}
html.__shenshi_reader article img, html.__shenshi_reader main img { max-width: 100% !important; height: auto !important; }
`

export async function 切换阅读模式(开启: boolean): Promise<内置网页状态> {
  const 项 = 活动标签()
  if (!项 || 项.挂起) throw new Error('内置浏览器尚未打开')
  await 重放阅读模式(项.视图.webContents, Boolean(开启))
  项.阅读模式 = Boolean(开启)
  安排状态广播()
  return 读取内置浏览器状态()
}

async function 重放阅读模式(内容: import('electron').WebContents, 开启 = true): Promise<void> {
  const 脚本 = `(() => {
    const 旧 = document.getElementById('__shenshi_reader_style')
    if (${开启 ? 'true' : 'false'}) {
      if (!旧) {
        const 样式 = document.createElement('style')
        样式.id = '__shenshi_reader_style'
        样式.textContent = ${JSON.stringify(阅读模式样式)}
        document.head.appendChild(样式)
      }
      document.documentElement.classList.add('__shenshi_reader')
    } else {
      if (旧) 旧.remove()
      document.documentElement.classList.remove('__shenshi_reader')
    }
    return true
  })()`
  await 内容.executeJavaScript(脚本)
}

export function 设置内置浏览器可见(可见: boolean, 窗口?: BrowserWindow): void {
  // 主窗和浮窗都可能喊「切走了」，只有当前宿主窗口有资格改可见性
  if (窗口 && 宿主窗口 && 窗口 !== 宿主窗口) return
  if (!可见) {
    隐藏全部()
    安排状态广播()
    return
  }
  const 项 = 活动标签()
  if (!项 || 项.挂起 || 项.视图.webContents.isDestroyed()) return
  if (!项.错误) 项.视图.setVisible(true)
  安排状态广播()
}

/** 宿主窗口被关掉时调用：把视图藏起来并解除宿主，避免后续按死窗口算边界 */
export function 处置浏览器宿主(窗口: BrowserWindow): void {
  if (宿主窗口 !== 窗口) return
  隐藏全部()
  // 窗口正在销毁，把视图从它的 contentView 上摘下来，别让视图挂在死窗口上
  for (const 项 of 标签们) {
    try {
      窗口.contentView.removeChildView(项.视图)
    } catch {
      // 窗口已销毁或视图已移除
    }
  }
  宿主窗口 = null
  安排状态广播()
}

export function 设置内置浏览器边界(窗口: BrowserWindow, 边界: 浏览器边界): void {
  if (宿主窗口 !== 窗口) return
  当前边界 = 边界
  const 项 = 活动标签()
  if (!项 || 项.挂起) return
  应用边界(项.视图, 窗口, 边界)
  if (!项.错误) 项.视图.setVisible(true)
  安排状态广播()
}

function 公开标签(标签: 标签项): 浏览器标签 {
  if (标签.挂起) {
    const 快照 = 标签.挂起
    return {
      id: 标签.id,
      地址: 快照.地址,
      标题: 快照.标题 || '新标签页',
      加载中: false,
      错误: 标签.错误,
      固定: 标签.固定,
      静音: 标签.静音,
      分组: 标签.分组,
      分组名: 标签.分组名,
      阅读模式: 标签.阅读模式,
      挂起: true
    }
  }
  const 内容 = 标签.视图.webContents
  if (内容.isDestroyed()) {
    return {
      id: 标签.id,
      地址: '',
      标题: '新标签页',
      加载中: false,
      错误: 标签.错误,
      固定: 标签.固定,
      静音: 标签.静音,
      分组: 标签.分组,
      分组名: 标签.分组名,
      阅读模式: 标签.阅读模式,
      挂起: true
    }
  }
  return {
    id: 标签.id,
    地址: 内容.getURL(),
    标题: 内容.getTitle() || '新标签页',
    加载中: 标签.加载中,
    错误: 标签.错误,
    固定: 标签.固定,
    静音: 标签.静音,
    分组: 标签.分组,
    分组名: 标签.分组名,
    阅读模式: 标签.阅读模式
  }
}

export function 读取内置浏览器状态(): 内置网页状态 {
  const 项 = 活动标签()
  if (!项 || 项.挂起 || 项.视图.webContents.isDestroyed()) {
    return {
      ...空白状态(),
      地址: 项?.挂起?.地址 || '',
      标题: 项?.挂起?.标题 || '',
      标签们: 标签们.map(公开标签)
    }
  }
  const 内容 = 项.视图.webContents
  return {
    地址: 内容.getURL(),
    标题: 内容.getTitle() || '新标签页',
    加载中: 项.加载中,
    可后退: 内容.navigationHistory.canGoBack(),
    可前进: 内容.navigationHistory.canGoForward(),
    错误: 项.错误,
    标签们: 标签们.map(公开标签),
    活动标签: 项.id,
    缩放: Number(内容.getZoomFactor()) || 1,
    查找: { ...查找状态 },
    下载们: [...下载们].slice(0, 20),
    待授权: 待授权队列[0] ? { id: 待授权队列[0].id, 来源: 待授权队列[0].来源, 权限: 待授权队列[0].权限 } : null
  }
}

export function 内置浏览器后退(): void {
  const 项 = 活动标签()
  if (!项 || !项.视图.webContents.navigationHistory.canGoBack()) return
  项.视图.webContents.navigationHistory.goBack()
}

export function 内置浏览器前进(): void {
  const 项 = 活动标签()
  if (!项 || !项.视图.webContents.navigationHistory.canGoForward()) return
  项.视图.webContents.navigationHistory.goForward()
}

export function 刷新内置浏览器(): void {
  活动标签()?.视图.webContents.reload()
}

export function 停止内置浏览器(): void {
  活动标签()?.视图.webContents.stop()
}

export function 关闭内置浏览器(): void {
  取消全部挂起定时器()
  for (const 项 of [...标签们]) 清理标签(项)
  标签们 = []
  活动id = ''
  当前边界 = null
  查找状态 = { 关键词: '', 当前: 0, 总数: 0 }
  清空浏览器网络()
  for (const 询问 of 待授权队列) {
    try {
      询问.回调(false)
    } catch {
      // 页面已销毁
    }
  }
  待授权队列 = []
  下载们 = []
  下载对象.clear()
  安排状态广播()
}

export async function 查找内置网页(关键词: string): Promise<内置网页状态> {
  const 项 = 活动标签()
  if (!项) throw new Error('内置浏览器尚未打开')
  const 词 = String(关键词 ?? '')
  if (!词.trim()) {
    try {
      await 项.视图.webContents.executeJavaScript(
        "(()=>{window.__shenshiFind=null;try{CSS.highlights.delete('shenshi-find')}catch{};return true})()"
      )
    } catch {
      // 页面已销毁或禁止脚本时只清空本地状态
    }
    查找状态 = { 关键词: '', 当前: 0, 总数: 0 }
    安排状态广播()
    return 读取内置浏览器状态()
  }
  const 翻下一个 = 查找状态.关键词 === 词 && 查找状态.总数 > 0
  const 脚本 = `(() => {
    const term = ${JSON.stringify(词)};
    try {
      const body = document.body;
      if (!body) return { total: 0, active: 0 };
      let state = window.__shenshiFind;
      if (!state || state.term !== term) {
        try { CSS.highlights.delete('shenshi-find'); } catch {}
        const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        const ranges = [];
        let node = null;
        while ((node = walker.nextNode()) && ranges.length < 5000) {
          const text = node.nodeValue || '';
          if (!text.trim()) continue;
          const tag = node.parentElement ? node.parentElement.tagName : '';
          if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'INPUT') continue;
          const lower = text.toLocaleLowerCase();
          const target = term.toLocaleLowerCase();
          let pos = 0;
          while ((pos = lower.indexOf(target, pos)) >= 0) {
            const range = document.createRange();
            range.setStart(node, pos);
            range.setEnd(node, Math.min(node.nodeValue.length, pos + term.length));
            ranges.push(range);
            pos += Math.max(1, term.length);
          }
        }
        state = { term, ranges, index: 0 };
        window.__shenshiFind = state;
        try {
          CSS.highlights.set('shenshi-find', new Highlight(...ranges.slice(0, 2000)));
          if (!document.getElementById('shenshi-find-style')) {
            const style = document.createElement('style');
            style.id = 'shenshi-find-style';
            style.textContent = '::highlight(shenshi-find){background:rgba(255,196,0,.55);color:inherit;}';
            document.head ? document.head.appendChild(style) : document.documentElement.appendChild(style);
          }
        } catch {}
      } else if (${翻下一个 ? 'true' : 'false'} && state.ranges.length) {
        state.index = (state.index + 1) % state.ranges.length;
      } else {
        state.index = 0;
      }
      const range = state.ranges[state.index];
      if (range) {
        const el = range.startContainer.parentElement;
        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', inline: 'nearest' });
      }
      return { total: state.ranges.length, active: state.ranges.length ? state.index + 1 : 0 };
    } catch (e) {
      return { total: 0, active: 0, error: String(e) };
    }
  })()`
  try {
    const 结果 = (await 项.视图.webContents.executeJavaScript(脚本, true)) as {
      总数?: number
      当前?: number
      total?: number
      active?: number
    }
    查找状态 = {
      关键词: 词,
      当前: Math.max(0, Number(结果?.active ?? 结果?.当前) || 0),
      总数: Math.max(0, Number(结果?.total ?? 结果?.总数) || 0)
    }
  } catch (错误) {
    查找状态 = { 关键词: 词, 当前: 0, 总数: 0 }
    throw new Error(`查找失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
  安排状态广播()
  return 读取内置浏览器状态()
}

export function 停止查找内置网页(): void {
  活动标签()?.视图.webContents.stopFindInPage('clearSelection')
  查找状态 = { 关键词: '', 当前: 0, 总数: 0 }
  安排状态广播()
}

export function 设置内置网页缩放(倍数: number): 内置网页状态 {
  const 项 = 活动标签()
  if (!项 || 项.挂起) throw new Error('内置浏览器尚未打开')
  const 值 = Math.min(3, Math.max(0.25, Number(倍数) || 1))
  项.视图.webContents.setZoomFactor(值)
  安排状态广播()
  return 读取内置浏览器状态()
}

export async function 打印内置网页(): Promise<void> {
  const 项 = 活动标签()
  if (!项) throw new Error('内置浏览器尚未打开')
  await new Promise<void>((完成, 失败) => {
    项.视图.webContents.print({ silent: false, printBackground: true }, (成功, 原因) => {
      if (成功) 完成()
      else if (String(原因 || '').includes('cancel')) 完成()
      else 失败(new Error(原因 ? `打印失败：${原因}` : '打印失败'))
    })
  })
}

export async function 导出内置网页PDF(): Promise<string> {
  const 项 = 活动标签()
  if (!项) throw new Error('内置浏览器尚未打开')
  const 目录 = 确保目录(下载目录())
  const 标题 = String(项.视图.webContents.getTitle() || '网页')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || '网页'
  const 时间 = new Date()
  const 标记 = [
    时间.getFullYear(),
    String(时间.getMonth() + 1).padStart(2, '0'),
    String(时间.getDate()).padStart(2, '0'),
    '-',
    String(时间.getHours()).padStart(2, '0'),
    String(时间.getMinutes()).padStart(2, '0'),
    String(时间.getSeconds()).padStart(2, '0')
  ].join('')
  let 文件 = join(目录, `${标记}-${标题}.pdf`)
  if (existsSync(文件)) 文件 = join(目录, `${标记}-${Date.now()}-${标题}.pdf`)
  const 数据 = await 项.视图.webContents.printToPDF({ printBackground: true, pageSize: 'A4' })
  writeFileSync(文件, 数据)
  return 文件
}

export function 读取浏览历史(): 浏览器记录[] {
  return [...读存储().历史]
}

export function 清空浏览历史(): void {
  读存储().历史 = []
  写存储()
}

export function 读取书签(): 浏览器记录[] {
  return [...读存储().书签]
}

export function 添加书签(): 浏览器记录[] {
  const 项 = 活动标签()
  if (!项) throw new Error('内置浏览器尚未打开')
  const 地址 = 项.视图.webContents.getURL()
  const 可收藏 =
    /^(https?|file):\/\//i.test(地址) ||
    (/^data:(text\/html|text\/plain|image\/[a-z0-9.+-]+)(;[^,]*)?,/i.test(地址) && 地址.length <= 4096)
  if (!可收藏) throw new Error('当前页面不能收藏')
  const 库 = 读存储()
  if (!库.书签.some((书) => 书.地址 === 地址)) {
    库.书签.unshift({
      id: randomUUID(),
      地址,
      标题: 项.视图.webContents.getTitle() || '未命名页面',
      时间: Date.now()
    })
    if (库.书签.length > 1000) 库.书签.length = 1000
    写存储()
  }
  return [...库.书签]
}

export function 删除书签(id: string): 浏览器记录[] {
  const 库 = 读存储()
  库.书签 = 库.书签.filter((书) => 书.id !== id)
  写存储()
  return [...库.书签]
}

export function 读取浏览器权限(): 浏览器权限项[] {
  const 库 = 读存储().权限
  const 列表: 浏览器权限项[] = []
  for (const [站点, 键们] of Object.entries(库)) {
    if (!Array.isArray(键们)) continue
    for (const 键 of 键们) {
      if (!键) continue
      列表.push({ 来源: 站点, 键, 名称: 权限名称(键) })
    }
  }
  return 列表.sort((甲, 乙) => 甲.来源.localeCompare(乙.来源) || 甲.名称.localeCompare(乙.名称))
}

export function 撤销浏览器权限(来源地址: string, 键?: string): 浏览器权限项[] {
  const 站 = String(来源地址 || '').trim()
  if (!站) throw new Error('缺少要撤销的站点')
  const 库 = 读存储()
   if (键) {
    库.权限[站] = (库.权限[站] || []).filter((项) => 项 !== 键)
    if (!库.权限[站].length) delete 库.权限[站]
  } else {
    delete 库.权限[站]
  }
  写存储()
  return 读取浏览器权限()
}

export function 读取浏览器下载目录(): string {
  return 下载目录()
}

const 预览候选端口 = [3000, 3001, 4173, 4200, 4321, 5000, 5173, 5174, 5500, 6006, 7000, 8000, 8080, 8081, 8888, 9000, 19000, 19001, 19002, 19003, 19004, 19005, 19006, 19007, 19008, 19009, 19010]

/** 探测本机常用 HTTP 端口；只访问 127.0.0.1/localhost，不接收外部地址，避免变成 SSRF。 */
function 探测一个本地服务(主机: string, 端口: number): Promise<浏览器本地服务 | null> {
  return new Promise((完成) => {
    let 已结束 = false
    const 收尾 = (值: 浏览器本地服务 | null) => {
      if (已结束) return
      已结束 = true
      完成(值)
    }
    const 请求 = (端口 === 443 ? https请求 : http请求)(
      {
        host: 主机,
        port: 端口,
        path: '/',
        method: 'GET',
        timeout: 650,
        headers: { Accept: 'text/html,application/xhtml+xml' }
      },
      (响应) => {
        let 正文 = ''
        let 长度 = 0
        响应.setEncoding('utf8')
        响应.on('data', (块: string) => {
          if (长度 >= 24576) return
          正文 += 块.slice(0, 24576 - 长度)
          长度 = 正文.length
        })
        响应.on('end', () => {
          const 状态码 = Number(响应.statusCode) || 0
          if (状态码 < 100 || 状态码 > 599) return 收尾(null)
          const 标题匹配 = 正文.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
          const 标题 = String(标题匹配?.[1] || '')
            .replace(/<[^>]+>/g, '')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 120)
          const 头文本 = Object.entries(响应.headers)
            .map(([键, 值]) => `${键}: ${Array.isArray(值) ? 值.join(',') : String(值 ?? '')}`)
            .join('\n')
            .toLowerCase()
          const 正文小写 = 正文.slice(0, 20000).toLowerCase()
          const 服务 =
            头文本.includes('x-powered-by: next.js') || 正文小写.includes('__next_data__') ? 'Next.js'
              : 正文小写.includes('/@vite/client') || 正文小写.includes('vite') ? 'Vite'
                : 头文本.includes('x-powered-by: express') ? 'Express'
                  : 正文小写.includes('webpack') ? 'Webpack'
                    : '静态 HTTP'
          收尾({
            地址: `http://${主机}:${端口}/`,
            标题: 标题 || `本机服务 :${端口}`,
            状态码,
            服务
          })
        })
      }
    )
    请求.on('timeout', () => {
      请求.destroy()
      收尾(null)
    })
    请求.on('error', () => 收尾(null))
    请求.end()
  })
}

/** 并行但限流地探测本机常用端口；返回真实拿到 HTTP 响应的服务。 */
export async function 探测本地服务(): Promise<浏览器本地服务[]> {
  const 结果 = new Map<number, 浏览器本地服务>()
  const 并发 = 4
  for (let 起点 = 0; 起点 < 预览候选端口.length; 起点 += 并发) {
    const 批 = 预览候选端口.slice(起点, 起点 + 并发)
    await Promise.all(
      批.map(async (端口) => {
        for (const 主机 of ['127.0.0.1', 'localhost']) {
          const 服务 = await 探测一个本地服务(主机, 端口)
          if (服务) {
            结果.set(端口, 服务)
            return
          }
        }
      })
    )
  }
  return [...结果.values()].sort((甲, 乙) => {
    const 甲端口 = Number(new URL(甲.地址).port) || 80
    const 乙端口 = Number(new URL(乙.地址).port) || 80
    return 甲端口 - 乙端口
  })
}

export async function 选择浏览器下载目录(): Promise<string> {
  const 当前 = 下载目录()
  const 选项 = {
    title: '选择浏览器下载保存目录',
    defaultPath: 当前,
    properties: ['openDirectory', 'createDirectory'] as const
  }
  const 结果 = 宿主窗口 && !宿主窗口.isDestroyed()
    ? await dialog.showOpenDialog(宿主窗口, { ...选项, properties: [...选项.properties] })
    : await dialog.showOpenDialog({ ...选项, properties: [...选项.properties] })
  if (结果.canceled || !结果.filePaths[0]) return 当前
  const 目录 = 确保目录(结果.filePaths[0])
  读存储().下载目录 = 目录
  写存储()
  return 目录
}

export function 答复浏览器权限(允许: boolean, 记住: boolean): void {
  const 请求 = 待授权队列.shift()
  if (!请求) return
  if (允许 && 记住 && 请求.键) {
    const 库 = 读存储()
    const 权限 = 库.权限[请求.来源] || []
    if (!权限.includes(请求.键)) 权限.push(请求.键)
    库.权限[请求.来源] = 权限
    写存储()
  }
  try {
    请求.回调(Boolean(允许))
  } catch {
    // 页面在询问期间已销毁
  }
  安排状态广播()
}

export function 取消浏览器下载(id: string): void {
  const 项 = 下载对象.get(String(id))
  if (!项) return
  try {
    项.cancel()
  } catch {
    // 下载已结束
  }
}

export function 打开下载位置(id: string): void {
  const 记录 = 下载们.find((项) => 项.id === String(id))
  if (!记录) throw new Error('下载记录不存在')
  if (!existsSync(记录.保存路径)) throw new Error('下载文件已不存在')
  shell.showItemInFolder(记录.保存路径)
}

export async function 打开下载文件(id: string): Promise<void> {
  const 记录 = 下载们.find((项) => 项.id === String(id))
  if (!记录) throw new Error('下载记录不存在')
  if (记录.状态 !== '已完成') throw new Error('下载尚未完成')
  if (!existsSync(记录.保存路径)) throw new Error('下载文件已不存在')
  const 确认 = await dialog.showMessageBox({
    type: 'question',
    title: '打开下载文件',
    message: `要打开「${记录.文件名}」吗？`,
    detail: `文件：${记录.保存路径}\n来源：${记录.地址}\n\n下载文件可能包含可执行内容，请确认来源可信。`,
    buttons: ['打开', '取消'],
    defaultId: 1,
    cancelId: 1,
    noLink: true
  })
  if (确认.response !== 0) return
  const 原因 = await shell.openPath(记录.保存路径)
  if (原因) throw new Error(`打开下载文件失败：${原因}`)
}

export function 清空浏览器下载(): void {
  for (const 记录 of [...下载们]) {
    const 项 = 下载对象.get(记录.id)
    if (项) {
      try {
        项.cancel()
      } catch {
        // 已结束
      }
    }
  }
  下载对象.clear()
  下载们 = []
  安排状态广播()
}

export async function 提取内置网页正文(): Promise<内置网页正文> {
  const 项 = 活动标签()
  if (!项 || 项.视图.webContents.isDestroyed()) throw new Error('内置浏览器尚未打开')
  const 结果 = (await 项.视图.webContents.executeJavaScript(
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
  const 地址 = 活动标签()?.视图.webContents.getURL() ?? ''
  if (!/^https?:\/\//i.test(地址)) throw new Error('当前没有可打开的网页地址')
  await shell.openExternal(地址)
}

const 选择元素脚本 = String.raw`(() => new Promise((resolve) => {
  const 旧 = window.__shenshiElementPicker
  if (旧 && typeof 旧.cancel === 'function') {
    try { 旧.cancel() } catch (错误) {}
  }
  const 层 = document.createElement('div')
  层.setAttribute('data-shenshi-picker', 'overlay')
  层.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;cursor:crosshair;background:rgba(18,20,24,.045);'
  const 框 = document.createElement('div')
  框.style.cssText = 'position:fixed;z-index:2147483648;pointer-events:none;border:1px solid rgba(20,20,24,.72);background:rgba(255,255,255,.12);border-radius:2px;box-shadow:0 0 0 1px rgba(255,255,255,.72),0 2px 8px rgba(0,0,0,.12);transition:all 40ms linear;'
  const 签 = document.createElement('div')
  签.style.cssText = 'position:fixed;z-index:2147483649;pointer-events:none;max-width:min(420px,calc(100vw - 24px));padding:4px 7px;border-radius:4px;background:rgba(26,27,31,.92);color:#fff;font:11px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 8px rgba(0,0,0,.2);'
  let 当前 = null
  let 已结束 = false
  const 原光标 = document.body ? document.body.style.cursor : ''
  const 清理 = () => {
    if (已结束) return
    已结束 = true
    document.removeEventListener('pointermove', 移动, true)
    document.removeEventListener('click', 点击, true)
    document.removeEventListener('keydown', 按键, true)
    window.removeEventListener('scroll', 重算, true)
    window.removeEventListener('resize', 重算, true)
    层.remove()
    框.remove()
    签.remove()
    if (document.body) document.body.style.cursor = 原光标
    try { delete window.__shenshiElementPicker } catch (错误) { window.__shenshiElementPicker = undefined }
  }
  const 取消 = () => {
    清理()
    resolve(null)
  }
  const 描述 = (元素) => {
    if (!元素) return ''
    const 标 = 元素.tagName ? 元素.tagName.toLowerCase() : ''
    const id = 元素.id ? '#' + 元素.id : ''
    const 类 = 元素.classList && 元素.classList.length ? '.' + Array.from(元素.classList).slice(0, 2).join('.') : ''
    return 标 + id + 类
  }
  const 选择器 = (元素) => {
    if (!元素 || 元素.nodeType !== 1) return ''
    if (元素.id) {
      const 单 = '#' + CSS.escape(元素.id)
      try { if (document.querySelector(单) === 元素) return 单 } catch (错误) {}
    }
    let 段 = []
    let 节点 = 元素
    while (节点 && 节点.nodeType === 1 && 节点 !== document.documentElement) {
      let 名 = 节点.tagName.toLowerCase()
      const 父 = 节点.parentElement
      if (父) {
        const 同类 = Array.from(父.children).filter((项) => 项.tagName === 节点.tagName)
        if (同类.length > 1) 名 += ':nth-of-type(' + (同类.indexOf(节点) + 1) + ')'
      }
      段.unshift(名)
      try {
        const 试 = 段.join(' > ')
        if (document.querySelectorAll(试).length === 1) return 试
      } catch (错误) {}
      节点 = 父
    }
    return 段.join(' > ')
  }
  const 重算 = () => {
    if (!当前) return
    const 矩形 = 当前.getBoundingClientRect()
    框.style.left = Math.round(矩形.left) + 'px'
    框.style.top = Math.round(矩形.top) + 'px'
    框.style.width = Math.max(1, Math.round(矩形.width)) + 'px'
    框.style.height = Math.max(1, Math.round(矩形.height)) + 'px'
    const 顶 = Math.max(6, Math.round(矩形.top) - 26)
    签.style.left = Math.max(6, Math.round(矩形.left)) + 'px'
    签.style.top = 顶 + 'px'
    签.textContent = 描述(当前) + (矩形.width > 1 ? '  ' + Math.round(矩形.width) + '×' + Math.round(矩形.height) : '')
  }
  const 移动 = (事件) => {
    const 元素 = document.elementFromPoint(事件.clientX, 事件.clientY)
    if (!元素 || 元素 === 层 || 元素 === 框 || 元素 === 签) return
    当前 = 元素
    重算()
  }
  const 点击 = (事件) => {
    事件.preventDefault()
    事件.stopPropagation()
    事件.stopImmediatePropagation()
    const 元素 = 当前 || document.elementFromPoint(事件.clientX, 事件.clientY)
    if (!元素) { 取消(); return }
    const 矩形 = 元素.getBoundingClientRect()
     const 结果 = {
      选择器: 选择器(元素),
      标签: String(元素.tagName || '').toLowerCase(),
      文本: String(元素.innerText || 元素.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 240),
      地址: location.href,
      属性: Array.from(元素.attributes || []).slice(0, 24).map((项) => ({ 名称: 项.name, 值: String(项.value || '').slice(0, 300) })),
      边界: { x: Math.round(矩形.left), y: Math.round(矩形.top), width: Math.round(矩形.width), height: Math.round(矩形.height) },
      HTML: String(元素.outerHTML || '').slice(0, 1600)
    }
    清理()
    resolve(结果)
  }
  const 按键 = (事件) => {
    if (事件.key === 'Escape') {
      事件.preventDefault()
      事件.stopPropagation()
      取消()
    }
  }
  window.__shenshiElementPicker = { cancel: 取消 }
  document.documentElement.appendChild(层)
  document.documentElement.appendChild(框)
  document.documentElement.appendChild(签)
  document.addEventListener('pointermove', 移动, true)
  document.addEventListener('click', 点击, true)
  document.addEventListener('keydown', 按键, true)
  window.addEventListener('scroll', 重算, true)
  window.addEventListener('resize', 重算, true)
  document.body.style.cursor = 'crosshair'
}))()`

function 活动标签框架(项: 标签项): WebFrameMain[] {
  try {
    const 主框架 = 项.视图.webContents.mainFrame
    const 框架们 = 主框架.framesInSubtree || []
    return 框架们.includes(主框架) ? 框架们 : [主框架, ...框架们]
  } catch {
    return []
  }
}

export async function 开始选择元素(): Promise<浏览器元素信息 | null> {
  const 项 = 活动标签()
  if (!项 || 项.视图.webContents.isDestroyed()) throw new Error('内置浏览器尚未打开')
  const 框架们 = 活动标签框架(项)
  if (!框架们.length) throw new Error('当前页面没有可检查的框架')
  await 取消选择元素()
  const 任务们 = 框架们.map(async (框架) => {
    const 结果 = (await 框架.executeJavaScript(选择元素脚本, true)) as 浏览器元素信息 | null
    if (结果 && 框架 !== 项.视图.webContents.mainFrame) {
      结果.框架 = 框架.url || 框架.origin || 'iframe'
    }
    return 结果
  })
  try {
    // 任意一个框架先完成选择即结束；注入失败的跨域框架会被 Promise.any 忽略
    return await Promise.any(任务们)
  } catch {
    return null
  } finally {
    // 选中或取消后，收掉其它框架里还挂着的选择浮层
    await 取消选择元素()
  }
}

export async function 取消选择元素(): Promise<void> {
  const 项 = 活动标签()
  if (!项 || 项.视图.webContents.isDestroyed()) return
  const 框架们 = 活动标签框架(项)
  await Promise.allSettled(
    框架们.map((框架) =>
      框架.executeJavaScript(
        "window.__shenshiElementPicker && window.__shenshiElementPicker.cancel ? window.__shenshiElementPicker.cancel() : undefined",
        true
      )
    )
  )
}

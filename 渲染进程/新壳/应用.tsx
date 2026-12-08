/**
 * 神识 · 新壳
 *
 * 左侧导航：会话、阵法（工作台）、内阁、任务、知识库、编码、浏览器；设置统一在右侧抽屉打开。
 * 对话主界面已拆到「对话面.tsx」，这里只保留壳层：导航、设置抽屉、全局搜索、
 * 任务队列、主题与窗口控制。
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { 桥 } from '../接口/桥接'
import { 提示 } from '../组件/提示框'
import { 错误文本 } from './反馈'
import { 载入占位 } from './状态块'
import { 对话面 } from './对话面'
import type { 任务页 } from './工作台'
import type { 能力页签 } from './能力面'
import type { 知识库页签 } from './知识库页'
import { 全局搜索, type 全局搜索动作, type 全局搜索目标 } from './全局搜索'
import { 任务通知提示 } from './任务通知提示'
import { 安装空白拖窗 } from './空白拖窗'
import { 灵宠工具 } from './灵宠工具'
import { use全局队列 } from './队列状态'
import { 播放提示音 } from './音频'
import { 本地键 } from './壳工具'
import { 忽略全局键 } from './按键范围'
import { 请求新建会话, 取快速发送器, 设快速待发文本 } from './快速通道'
import { 取导航显示名 } from './导航显示名'
import type { 界面主题 } from '../../共享/类型'

/**
 * 面页按需装载：对话面是主入口，保持同步；其余面页首次切到才拉取代码并挂载。
 * 这比“全部 import + 全部常驻 DOM”少解析大量首屏用不到的页面代码，
 * 已挂载的面页仍会保留，切走再切回不会丢滚动位置和内部状态。
 */
const 悬赏面 = lazy(() => import('./悬赏页').then((模块) => ({ default: 模块.悬赏面 })))
const 工作台面 = lazy(() => import('./工作台').then((模块) => ({ default: 模块.工作台面 })))
const 能力面 = lazy(() => import('./资源页').then((模块) => ({ default: 模块.能力面 })))
const 知识库面 = lazy(() => import('./知识库页').then((模块) => ({ default: 模块.知识库面 })))
const 编码面 = lazy(() => import('./编码').then((模块) => ({ default: 模块.编码面 })))
const 浏览面 = lazy(() => import('./浏览页').then((模块) => ({ default: 模块.浏览面 })))
const 进化页 = lazy(() => import('./进化页').then((模块) => ({ default: 模块.进化页 })))
/** 设置抽屉只在第一次打开时装载；全局搜索索引已拆到轻量模块，不再把设置页拖进首屏 */
const 设置窗口 = lazy(() => import('./设置窗口').then((模块) => ({ default: 模块.设置窗口 })))


type 面 = '对话' | '工作台' | '能力' | '任务域' | '知识库' | '编码' | '浏览器' | '进化'
/** 标签栏里的一格：要么是页面，要么是「会话」——会话格显示当前对话标题，跟页面标签一样能拖动换位 */
type 标签键 = 面 | '会话'

const 导航全部 = ['对话', '工作台', '能力', '任务域', '知识库', '编码', '浏览器', '进化']
/** 工作区栏：页面入口从左侧轨道移到输入区下方，轨道只保留「对话」 */
const 页面坞项: 面[] = ['工作台', '能力', '任务域', '知识库', '编码', '浏览器', '进化']
/** 底部工作区栏固定入口：对话是主页，结果和设置也必须始终可达 */
const 工作区全部 = ['对话', ...页面坞项, '结果', '设置'] as const
type 工作区键 = (typeof 工作区全部)[number]
const 导航可隐藏 = ['知识库', '编码', '浏览器', '进化']

function 读本地(键: string): string {
  try {
    return window.localStorage.getItem(键) || ''
  } catch {
    return ''
  }
}

function 写本地(键: string, 值: string): void {
  try {
    if (值) window.localStorage.setItem(键, 值)
    else window.localStorage.removeItem(键)
  } catch {
    // 隐私模式或磁盘写满时不影响主流程
  }
}

/** 自验证窗口用 ?页=进化 直接落到目标页；正常启动没有这个参数，仍读上次页面。 */
function 取查询面(): 面 | '' {
  try {
    const 值 = new URLSearchParams(window.location.search).get('页') || ''
    return 导航全部.includes(值) ? (值 as 面) : ''
  } catch {
    return ''
  }
}

function 导航图形({ 名 }: { 名: string }) {
  const 图形 =
    名 === '对话' ? <path d="M21 11.5a8.4 8.4 0 0 1-9.3 8.3c-1.1 0-2.1-.2-3-.5L3 21l1.7-5.1A8.4 8.4 0 1 1 21 11.5z" /> :
    名 === '工作台' ? <><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M7 8h10M7 12h6M7 16h8" /></> :
    名 === '能力' ? <><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></> :
    名 === '任务域' ? <><path d="M12 3c2.2 2.8 4 4.6 4 7.2a4 4 0 0 1-8 0c0-2.6 1.8-4.4 4-7.2Z" /><path d="M7 20h10" /></> :
    名 === '任务队列' ? <><path d="M4 7h16M4 12h10M4 17h7" /><path d="M17 14v6M14 17h6" /></> :
    名 === '知识库' ? <><ellipse cx="12" cy="5.5" rx="7" ry="3" /><path d="M5 5.5v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6M5 11.5v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" /></> :
    名 === '编码' ? <path d="M8 9l-4 3 4 3M16 9l4 3-4 3M14 5l-4 14" /> :
    名 === '结果' ? <><path d="M4 5h16M4 11h10M4 17h7" /><path d="m15 15 2 2 4-4" /></> :
    名 === '设置' ? <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></> :
    名 === '浏览器' ? <><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4c2.5 2.4 2.5 13.6 0 16M12 4c-2.5 2.4-2.5 13.6 0 16" /></> :
    名 === '进化' ? <><path d="M12 3v5M12 16v5M4.5 7.5l3.5 3.5M16 13l3.5 3.5M4.5 16.5l3.5-3.5M16 11l3.5-3.5" /><circle cx="12" cy="12" r="2.5" /></> :
    名 === '专注' ? <><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" /><circle cx="12" cy="12" r="3" /></> :
    <circle cx="12" cy="12" r="8" />
  return (
    <svg className="x-导航图形" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {图形}
    </svg>
  )
}

export function 新壳应用() {
  const 查询面 = 取查询面()
  const [面, 设面] = useState<面>(() => {
    if (查询面) return 查询面
    const 值 = 读本地(本地键.面)
    if (值 === '知识') return '知识库'
    return 值 === '工作台' || 值 === '能力' || 值 === '任务域' || 值 === '知识库' || 值 === '编码' || 值 === '浏览器' || 值 === '进化' ? 值 : '对话'
  })
  /**
   * 已经打开过的面页。首次切到某个面页才挂载它，之后一直保留，
   * 既把首屏不需要的页面代码/组件树延后，又保持切走再切回的状态。
   */
  const [已挂载面, 设已挂载面] = useState<Set<面>>(() => new Set<面>([面]))
  useEffect(() => {
    设已挂载面((旧) => {
      if (旧.has(面)) return 旧
      const 新 = new Set(旧)
      新.add(面)
      return 新
    })
  }, [面])
  /** 顶栏标签页：像浏览器一样，点导航就在标签栏新开一格，关掉才消失；「神识」常驻不可关 */
  const [标签列, 设标签列] = useState<标签键[]>(() => {
    const 存 = Array.from(
      new Set(
        读本地(本地键.标签列)
          .split('|')
          .map((项) => (项 === '知识' ? '知识库' : 项))
          .filter((项) => 导航全部.includes(项) || 项 === '会话')
      )
    ) as 标签键[]
    const 初次面 = (查询面 || 读本地(本地键.面)) === '知识' ? '知识库' : 查询面 || 读本地(本地键.面)
    if (导航全部.includes(初次面) && !存.includes(初次面 as 面)) 存.push(初次面 as 面)
    if (!存.includes('对话')) 存.unshift('对话')
    if (!存.includes('会话')) 存.push('会话')
    return 存.length ? 存 : ['对话', '会话']
  })
  const [模型刷新键, 设模型刷新键] = useState(0)
  /** 拖动标签换位置：拖的是哪一格、当前悬停在哪一格（「会话」格也能拖） */
  const [拖标签, 设拖标签] = useState<标签键 | ''>('')
  const [拖过标签, 设拖过标签] = useState<标签键 | ''>('')
  /** 页面标签右键菜单：关闭 / 置顶 / 浮窗 */
  const [标签菜单, 设标签菜单] = useState<{ 键: 面; x: number; y: number } | null>(null)
  const [初会话, 设初会话] = useState(() => 读本地(本地键.会话))
  const [设置开, 设设置开] = useState(false)
  const 设置开前焦点 = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (设置开) return
    const 目标 = 设置开前焦点.current
    if (!目标) return
    设置开前焦点.current = null
    const 帧 = window.requestAnimationFrame(() => {
      if (目标.isConnected) 目标.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(帧)
  }, [设置开])
  const [搜索开, 设搜索开] = useState(false)
  const [设置页, 设设置页] = useState('通用')
  const [设置模型id, 设设置模型id] = useState('')
  const [设置键, 设设置键] = useState(0)
  const [能力页签, 设能力页签] = useState<能力页签>('功法')
  const [能力定位, 设能力定位] = useState<{ 词: string; 键: number } | null>(null)
  const [任务定位, 设任务定位] = useState<{ 页: 任务页; 词?: string; 键: number } | undefined>(() => {
    try {
      const 页 = new URLSearchParams(window.location.search).get('任务页') || ''
      return 页 === '技能' ? { 页, 键: Date.now() } : undefined
    } catch {
      return undefined
    }
  })
  const [知识库定位, 设知识库定位] = useState<{ 页签?: 知识库页签; 词?: string; 键: number } | null>(null)
  const [编码定位, 设编码定位] = useState<{ 路径: string; 键: number }>()
  const [队列, 刷新队列] = use全局队列()
  const [队列开, 设队列开] = useState(false)
  const [会话标题, 设会话标题] = useState<Record<string, string>>({})
  const [系统深色, 设系统深色] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
  const [自动朗读, 设自动朗读] = useState(false)
  const [导航设置开, 设导航设置开] = useState(false)
  const [导航位置, 设导航位置] = useState({ x: 214, y: 52 })
  const 导航设置框 = useRef<HTMLDivElement | null>(null)
  const [拖动键, 设拖动键] = useState<string | null>(null)
  const [拖过, 设拖过] = useState<{ 键: string; 后: boolean } | null>(null)
  const [隐藏导航, 设隐藏导航] = useState<string[]>(() => {
    try {
      const 值 = JSON.parse(读本地(本地键.隐藏导航) || '[]')
      return Array.isArray(值) ? 值.filter((项) => typeof 项 === 'string') : []
    } catch {
      return []
    }
  })
  const [导航顺序, 设导航顺序] = useState<string[]>(() => {
    try {
      const 原文 = 读本地(本地键.导航顺序) || '[]'
      const 值 = JSON.parse(原文)
      const 有效 = Array.isArray(值) ? Array.from(new Set(值.filter((项) => typeof 项 === 'string' && 导航全部.includes(项)))) : []
      if (!有效.length) return [...导航全部]
      if (!有效.includes('任务域')) {
        const 内阁位 = 有效.indexOf('能力')
        有效.splice(内阁位 >= 0 ? 内阁位 + 1 : Math.min(3, 有效.length), 0, '任务域')
      }
      return [...有效, ...导航全部.filter((项) => !有效.includes(项))]
    } catch {
      return [...导航全部]
    }
  })
  /** 底部工作区栏顺序：长按图标拖动后写入，隐藏项也永远回到栏里，避免入口消失 */
  const [工作区顺序, 设工作区顺序] = useState<string[]>(() => {
    try {
      const 原文 = 读本地(本地键.工作区顺序) || '[]'
      const 值 = JSON.parse(原文)
      const 有效 = Array.isArray(值)
        ? Array.from(new Set(值.filter((项): 项 is string => typeof 项 === 'string' && (工作区全部 as readonly string[]).includes(项))))
        : []
      return [...有效, ...工作区全部.filter((项) => !有效.includes(项))]
    } catch {
      return [...工作区全部]
    }
  })
  const [拖动坞键, 设拖动坞键] = useState<string | null>(null)
  const 坞拖计时 = useRef<number | null>(null)
  const 坞抑制点击 = useRef(false)
  const [导航收起, 设导航收起] = useState(() => 读本地(本地键.导航收起) === '1')
  const [专注模式, 设专注模式] = useState(() => 读本地(本地键.专注) === '1')
  /** 导航宽度：右侧拉手可调，最窄 60（只剩图标），拉宽到 97 以上才出现文字，记住上次 */
  const [导航宽, 设导航宽] = useState(() => {
    // 页面入口已移到下方工作区栏，左侧轨道固定为图标窄轨
    return 76
  })
  const 导航宽引用 = useRef(导航宽)
  /** 窄轨：宽度只够放图标（不比 160 更宽时文字会被截成「能力…」，直接切成图标列）。收起 = 整块隐藏 */
  const 导航窄 = 导航收起 || 导航宽 < 160
  /** 外侧工作区宽度：左（神识列表）240–560、右（结果）320–720，拖手可调并记住 */
  const [外侧自定宽, 设外侧自定宽] = useState(() => {
    const 左值 = Number(读本地(本地键.外侧左宽))
    const 右值 = Number(读本地(本地键.外侧右宽))
    return {
      左: Number.isFinite(左值) && 左值 >= 240 ? Math.min(560, Math.round(左值)) : 292,
      右: Number.isFinite(右值) && 右值 >= 320 ? Math.min(720, Math.round(右值)) : 420
    }
  })
  const 外侧自定宽引用 = useRef(外侧自定宽)
  const 外侧实际宽引用 = useRef({ 左: 0, 右: 0 })
  const [神识展开, 设神识展开] = useState(false)
  const [神识列表宿主, 设神识列表宿主] = useState<HTMLDivElement | null>(null)
  const [结果区宿主, 设结果区宿主] = useState<HTMLDivElement | null>(null)
  const [结果展开, 设结果展开] = useState(false)
  const [外侧宽, 设外侧宽] = useState({ 左: 0, 右: 0 })
  const [顶栏对话宿主, 设顶栏对话宿主] = useState<HTMLDivElement | null>(null)
  const [程序焦点, 设程序焦点] = useState(() => document.hasFocus())
  const [窗口菜单位, 设窗口菜单位] = useState<{ x: number; y: number } | null>(null)
  const [窗口最大化, 设窗口最大化] = useState(false)

  useEffect(() => {
    写本地(本地键.面, 面)
  }, [面])
  useEffect(() => {
    // 面可能被别处（快速提问、打开会话）直接切走，标签列要跟上；新标签插在「会话」格左边
    设标签列((旧) => {
      if (旧.includes(面)) return 旧
      const 位 = 旧.indexOf('会话')
      const 新 = [...旧]
      新.splice(位 < 0 ? 新.length : 位, 0, 面)
      return 新
    })
  }, [面])
  useEffect(() => {
    // 必须跟随标签列本身，而不是在切面时读取旧闭包；否则快速切换/关闭时可能把旧顺序写回本地
    写本地(本地键.标签列, 标签列.join('|'))
  }, [标签列])
  useEffect(() => {
    // 浏览器标签页切走、设置/队列等浮层打开时把原生网页层藏起来，
    // 否则 WebContentsView 会盖在设置窗口和弹层上面。
    const 可见 = 面 === '浏览器' && !设置开 && !队列开 && !导航设置开 && !搜索开
    void window.神识.浏览器.设可见(可见).catch(() => undefined)
  }, [面, 设置开, 队列开, 导航设置开, 搜索开])
  useEffect(() => {
    if (!标签菜单) return
    const 点外 = (事件: PointerEvent) => {
      const 目标 = 事件.target instanceof HTMLElement ? 事件.target : null
      if (目标?.closest('.x-标签菜单')) return
      设标签菜单(null)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设标签菜单(null)
    }
    // 窗口失焦（点到别的窗口或桌面）时也收起来，避免菜单挂在最上层
    const 失焦 = () => 设标签菜单(null)
    window.addEventListener('pointerdown', 点外)
    window.addEventListener('keydown', 按键)
    window.addEventListener('blur', 失焦)
    return () => {
      window.removeEventListener('pointerdown', 点外)
      window.removeEventListener('keydown', 按键)
      window.removeEventListener('blur', 失焦)
    }
  }, [标签菜单])
  useEffect(() => {
    if (!窗口菜单位) return
    const 点外 = (事件: PointerEvent) => {
      const 目标 = 事件.target instanceof Element ? 事件.target : null
      if (目标?.closest('.x-窗口控制板')) return
      设窗口菜单位(null)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设窗口菜单位(null)
    }
    const 失焦 = () => 设窗口菜单位(null)
    window.addEventListener('pointerdown', 点外)
    window.addEventListener('keydown', 按键)
    window.addEventListener('blur', 失焦)
    return () => {
      window.removeEventListener('pointerdown', 点外)
      window.removeEventListener('keydown', 按键)
      window.removeEventListener('blur', 失焦)
    }
  }, [窗口菜单位])
  useEffect(() => {
    写本地(本地键.导航收起, 导航收起 ? '1' : '0')
  }, [导航收起])
  useEffect(() => {
    写本地(本地键.专注, 专注模式 ? '1' : '0')
    document.documentElement.dataset.专注 = 专注模式 ? '是' : '否'
  }, [专注模式])
  useEffect(() => {
    写本地(本地键.隐藏导航, JSON.stringify(隐藏导航))
  }, [隐藏导航])
  useEffect(() => {
    写本地(本地键.导航顺序, JSON.stringify(导航顺序))
  }, [导航顺序])
  useEffect(() => {
    写本地(本地键.工作区顺序, JSON.stringify(工作区顺序))
  }, [工作区顺序])
  useEffect(() => {
    导航宽引用.current = 导航宽
    // 左轨已移除：所有页面入口、对话和设置都收进底部工作区栏，主内容占满整窗
    document.documentElement.style.setProperty('--x-导航宽', '0px')
    document.documentElement.style.setProperty('--x-导航实宽', '0px')
  }, [导航宽, 导航收起])
  useEffect(() => {
    外侧自定宽引用.current = 外侧自定宽
  }, [外侧自定宽])
  useEffect(() => {
    const 对话可见 = 面 === '对话'
    // 左侧会话列表是窗口内抽屉，不再扩窗
    const 抽屉 = 对话可见 && 神识展开 ? 外侧自定宽引用.current.左 : 0
    // 结果工作区改为窗口内右栏：只收缩壳层，不调用 BrowserWindow.setBounds，避免切页/开关面板时窗口忽大忽小
    const 右 = 对话可见 && 结果展开
      ? Math.min(720, Math.max(320, Math.round(外侧自定宽引用.current.右)))
      : 0
    document.documentElement.style.setProperty('--x-抽屉宽', `${抽屉}px`)
    document.documentElement.style.setProperty('--x-外侧左', `${抽屉}px`)
    document.documentElement.style.setProperty('--x-外侧右', `${右}px`)
    设外侧宽({ 左: 抽屉, 右 })
    外侧实际宽引用.current = { 左: 抽屉, 右 }
  }, [面, 神识展开, 结果展开])
  useEffect(() => {
    if (初会话) 写本地(本地键.会话, 初会话)
  }, [初会话])

  useEffect(() => {
    const 聚焦 = () => 设程序焦点(true)
    const 失焦 = () => 设程序焦点(false)
    window.addEventListener('focus', 聚焦)
    window.addEventListener('blur', 失焦)
    return () => {
      window.removeEventListener('focus', 聚焦)
      window.removeEventListener('blur', 失焦)
    }
  }, [])
  useEffect(() => 安装空白拖窗({ on空白右键: (位置) => 设窗口菜单位(位置) }), [])
  useEffect(() => {
    const 按键 = (事件: KeyboardEvent) => {
      if (忽略全局键(事件)) return
      const 目标 = 事件.target instanceof Element ? 事件.target : null
      if (目标?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (!(事件.key === 'ContextMenu' || (事件.shiftKey && 事件.key === 'F10'))) return
      事件.preventDefault()
      设窗口菜单位({ x: Math.max(8, window.innerWidth - 146), y: 28 })
    }
    window.addEventListener('keydown', 按键)
    return () => window.removeEventListener('keydown', 按键)
  }, [])
  useEffect(() => 桥.事件.通知声音((声音) => 播放提示音(声音)), [])

  useEffect(() => {
    const 媒体 = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!媒体) return
    const 变 = (事件: MediaQueryListEvent) => 设系统深色(事件.matches)
    媒体.addEventListener('change', 变)
    return () => 媒体.removeEventListener('change', 变)
  }, [])

  useEffect(() => {
    let 有效 = true
    const 更新 = () => {
      void 桥.系统.窗口控制.是否最大化()
        .then((是) => {
          if (有效) {
            document.documentElement.dataset.最大化 = 是 ? '是' : '否'
            设窗口最大化(Boolean(是))
          }
        })
        .catch(() => {})
    }
    更新()
    window.addEventListener('resize', 更新)
    return () => {
      有效 = false
      window.removeEventListener('resize', 更新)
    }
  }, [])

  useEffect(() => {
    let 卸载 = false
    const 应用主题 = async () => {
      try {
        const 设置 = await 桥.设置.读取()
        if (卸载) return
        const 主题名 = String(设置.主题)
        const 实际 = 主题名 === '深色' ? '深色' : 主题名 === '浅色' ? '浅色' : 系统深色 ? '深色' : '浅色'
        document.documentElement.dataset.主题 = 实际
        delete document.documentElement.dataset.皮肤
        delete document.documentElement.dataset.动态主题
        // 四项外观开关与主题一起落到根节点，所有面板用同一套 data 属性
        document.documentElement.dataset.圆角 = 设置.界面圆角 === false ? '关' : '开'
        document.documentElement.dataset.动画 = 设置.界面动画 === false ? '关' : '开'
        document.documentElement.dataset.阴影 = 设置.界面阴影 ? '开' : '关'
        document.documentElement.dataset.mica = 设置.Mica效果 ? '开' : '关'
        document.documentElement.style.colorScheme = 实际 === '深色' ? 'dark' : 'light'
        document.documentElement.style.setProperty('--x-窗体底', 实际 === '深色' ? '#16181d' : '#ffffff')
        const 缩放 = 设置.界面字号 === '小' ? 0.9 : 设置.界面字号 === '大' ? 1.1 : 1
        document.body.style.zoom = String(缩放)
        document.body.style.setProperty('--x-反缩放', String(1 / 缩放))
        const 爪 = (设置 as { 自有网关?: { 语音?: { 朗读响应?: boolean } } }).自有网关
        设自动朗读(Boolean(爪?.语音?.朗读响应))
        void 桥.系统.设置标题栏主题(实际 === '深色').catch(() => {})
      } catch {
        // 设置读取失败时保持当前主题
      }
    }
    void 应用主题()
    const 停 = 桥.设置窗口.在变更(() => {
      void 应用主题()
      设模型刷新键((旧) => 旧 + 1)
    })
    return () => {
      卸载 = true
      停()
    }
  }, [系统深色])

  useEffect(() => {
    const 停开 = 桥.设置窗口.在打开((选项) => {
      const 页 = String(选项?.页 || (选项?.模型id ? '模型' : ''))
      if (页 === '专家团' || 页 === '连接器' || 页 === '能力中心' || 页 === '技能' || 页 === '专家个性' || 页 === '专家' || 页 === '插件') {
        设设置开(false)
        设能力页签(
          页 === '连接器' ? '连接器' : 页 === '技能' ? '功法' : 页 === '插件' ? '法宝' : 页 === '专家个性' || 页 === '专家' || 页 === '专家团' ? '客卿' : '功法'
        )
        切面('能力')
        return
      }
      记设置前焦点()
      设设置页(页)
      设设置模型id(String(选项?.模型id || ''))
      设设置键((旧) => 旧 + 1)
      设设置开(true)
    })
    const 停关 = 桥.设置窗口.在关闭(() => {
      设设置开(false)
      设模型刷新键((旧) => 旧 + 1)
    })
    return () => {
      停开()
      停关()
    }
  }, [])

  useEffect(() => {
    const 停 = 桥.事件.快速提问((文本) => {
      const 内容 = String(文本 ?? '').trim()
      if (!内容) return
      const 发送 = 取快速发送器()
      if (发送) {
        void 发送({ 文本: 内容, 附件: [] })
        return
      }
      设快速待发文本(内容)
      切面('对话')
    })
    return () => {
      停()
    }
  }, [])

  useEffect(() => {
    const 停 = 桥.事件.打开会话(({ 会话id }) => {
      if (!会话id) return
      设初会话(会话id)
      切面('对话')
    })
    return () => {
      停()
    }
  }, [])

  // 队列对象每次进度更新都会变；只按“会话 id 集合”变化重新拉标题，避免高频重复请求
  const 队列会话键 = [...new Set([...队列.运行中, ...队列.排队.map((项) => 项.conversationId)].filter(Boolean))]
    .sort()
    .join('|')

  useEffect(() => {
    if (!队列会话键) return
    const 队列id = 队列会话键.split('|')
    let 卸载 = false
    void 桥.会话.列表()
      .then((列表) => {
        if (卸载) return
        const 表: Record<string, string> = {}
        for (const 项 of 列表) if (队列id.includes(项.id)) 表[项.id] = 项.title || '未命名对话'
        设会话标题(表)
      })
      .catch(() => {})
    return () => {
      卸载 = true
    }
  }, [队列会话键])

  useEffect(() => {
    if (!导航设置开) return
    const 框 = 导航设置框.current
    if (!框) return
    const 矩形 = 框.getBoundingClientRect()
    const 超右 = 矩形.right - (window.innerWidth - 8)
    const 超下 = 矩形.bottom - (window.innerHeight - 8)
    if (超右 <= 0 && 超下 <= 0) return
    const 比例 = 框.offsetWidth > 0 ? 矩形.width / 框.offsetWidth : 1
    设导航位置((旧) => ({ x: 旧.x - Math.max(0, 超右) / 比例, y: 旧.y - Math.max(0, 超下) / 比例 }))
  }, [导航设置开, 导航位置.x, 导航位置.y])

  useEffect(() => {
    if (!导航设置开) return
    const 点外 = (事件: PointerEvent) => {
      if (!(事件.target as Element | null)?.closest?.('.x-导航设置')) 设导航设置开(false)
    }
    const 按键 = (事件: KeyboardEvent) => {
      // 有确认框/弹层在上面时，Esc 归上层，不能把底下的导航面板也一起关掉
      if (忽略全局键(事件)) return
      if (事件.key === 'Escape') 设导航设置开(false)
    }
    document.addEventListener('pointerdown', 点外, true)
    window.addEventListener('keydown', 按键)
    return () => {
      document.removeEventListener('pointerdown', 点外, true)
      window.removeEventListener('keydown', 按键)
    }
  }, [导航设置开])

  useEffect(() => {
    const 参数 = new URLSearchParams(window.location.search)
    if (参数.get('设置') !== '1') return
    const 模型id = 参数.get('模型id') || ''
    if (模型id) {
      打开设置(模型id)
      return
    }
    const 页 = 参数.get('页') || '通用'
    if (页 === '专家团' || 页 === '连接器' || 页 === '能力中心' || 页 === '技能' || 页 === '专家个性' || 页 === '专家' || 页 === '插件') {
      设能力页签(
        页 === '连接器' ? '连接器' : 页 === '技能' ? '功法' : 页 === '插件' ? '法宝' : 页 === '专家个性' || 页 === '专家' || 页 === '专家团' ? '客卿' : '功法'
      )
      切面('能力')
      return
    }
    打开设置页(页)
    // 仅在首次挂载时处理深链
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const 切面 = (目标: 面) => {
    document.documentElement.style.setProperty('--x-滚动', '0')
    设标签列((旧) => {
      if (旧.includes(目标)) return 旧
      // 新开的标签插在「会话」格左边，会话格默认守住最右
      const 位 = 旧.indexOf('会话')
      const 新 = [...旧]
      新.splice(位 < 0 ? 新.length : 位, 0, 目标)
      return 新
    })
    设面(目标)
  }

  /** 工作区栏/导轨切页：统一收掉遮挡浮层，工作台带上运行记录定位 */
  const 切换页面 = (目标: 面) => {
    if (设置开) {
      设设置开(false)
      设模型刷新键((旧) => 旧 + 1)
    }
    设队列开(false)
    设神识展开(false)
    设结果展开(false)
    if (目标 === '工作台') 设任务定位({ 页: '运行记录', 键: Date.now() })
    切面(目标)
  }

  /** 底部工作区栏的对话入口：先回对话；已经在对话时再点一次，展开会话列表 */
  const 切换对话 = () => {
    设队列开(false)
    设结果展开(false)
    if (面 === '对话') {
      设神识展开((旧) => !旧)
      return
    }
    切面('对话')
  }

  /** 底部工作区栏的页面入口：再点当前页就收回对话主页，其他页照常切换 */
  const 点工作区 = (目标: 面) => {
    if (面 === 目标) {
      切换页面('对话')
      return
    }
    切换页面(目标)
  }

  /** 结果区从右侧外扩：不在对话页时先回主页，再展开结果；再点收回 */
  const 切换结果 = () => {
    设队列开(false)
    if (面 !== '对话') {
      切面('对话')
      设神识展开(false)
      设结果展开(true)
      return
    }
    const 开 = !结果展开
    设结果展开(开)
    if (开) 设神识展开(false)
  }

  /** 拖后点击保护：长按排序松手时不要误触发页面切换 */
  const 拖后点击 = (事件: { preventDefault: () => void; stopPropagation: () => void }): boolean => {
    if (!坞抑制点击.current) return false
    事件.preventDefault()
    事件.stopPropagation()
    坞抑制点击.current = false
    return true
  }

  /** 长按图标 380ms 后进入拖动，指针跨过相邻图标即重排并持久化 */
  const 开始坞长按 = (事件: ReactPointerEvent<HTMLButtonElement>, 键: string) => {
    if (事件.button !== 0) return
    坞抑制点击.current = false
    if (坞拖计时.current !== null) window.clearTimeout(坞拖计时.current)
    const 起X = 事件.clientX
    const 起Y = 事件.clientY
    let 拖动中 = false
    let 清理: () => void = () => {}
    const 动 = (移动事件: PointerEvent) => {
      if (!拖动中) {
        if (Math.hypot(移动事件.clientX - 起X, 移动事件.clientY - 起Y) > 6) 清理()
        return
      }
      const 钮们 = Array.from(document.querySelectorAll<HTMLElement>('.x-页面坞钮[data-坞键]'))
      const 指到 = 钮们.find((钮) => {
        const 框 = 钮.getBoundingClientRect()
        return 移动事件.clientX >= 框.left && 移动事件.clientX <= 框.right
      })
      const 到 = 指到?.dataset.坞键
      if (!到 || 到 === 键) return
      设工作区顺序((旧) => {
        const 从位 = 旧.indexOf(键)
        const 到位 = 旧.indexOf(到)
        if (从位 < 0 || 到位 < 0 || 从位 === 到位) return 旧
        const 新 = [...旧]
        新.splice(从位, 1)
        新.splice(到位, 0, 键)
        return 新
      })
    }
    const 松 = () => {
      清理()
      if (拖动中) {
        坞抑制点击.current = true
        设拖动坞键(null)
        window.setTimeout(() => {
          坞抑制点击.current = false
        }, 0)
      }
    }
    清理 = () => {
      if (坞拖计时.current !== null) {
        window.clearTimeout(坞拖计时.current)
        坞拖计时.current = null
      }
      window.removeEventListener('pointermove', 动)
      window.removeEventListener('pointerup', 松)
      window.removeEventListener('pointercancel', 松)
    }
    坞拖计时.current = window.setTimeout(() => {
      拖动中 = true
      设拖动坞键(键)
      坞抑制点击.current = true
    }, 380)
    window.addEventListener('pointermove', 动)
    window.addEventListener('pointerup', 松)
    window.addEventListener('pointercancel', 松)
  }

  /** 拖动标签换位置：把源标签插到目标标签当前所在的位置，「会话」格也能拖 */
  const 移动标签 = (源: 标签键, 到: 标签键) => {
    if (源 === 到) return
    设标签列((旧) => {
      if (!旧.includes(源) || !旧.includes(到)) return 旧
      const 剩 = 旧.filter((项) => 项 !== 源)
      const 目标位 = 剩.indexOf(到)
      剩.splice(目标位, 0, 源)
      return 剩
    })
  }

  /** 置顶：把这一格挪到标签栏最前 */
  const 置顶标签 = (目标: 面) => {
    设标签列((旧) => {
      const 位 = 旧.indexOf(目标)
      if (位 <= 0) return 旧
      const 新 = [...旧]
      新.splice(位, 1)
      新.unshift(目标)
      return 新
    })
  }

  /** 浮窗：对话走会话浮窗，其它页面开一个独立的页面浮窗 */
  const 浮窗标签 = (目标: 面) => {
    if (目标 === '对话') {
      if (!初会话) {
        提示('当前还没有会话，先在对话页发一条消息再浮窗')
        return
      }
      void 桥.浮窗
        .打开(初会话)
        .then((结果) => {
          if (!结果.ok) 提示(结果.message)
        })
        .catch((错误) => 提示(`打开浮窗失败：${错误文本(错误)}`))
      return
    }
    void 桥.浮窗
      .页面(目标)
      .then((结果) => {
        if (!结果.ok) {
          提示(结果.message)
          return
        }
        // 浏览器这类原生网页层全进程只有一份，浮窗接管后主窗必须让开，
        // 否则两个窗口会反复抢同一个视图，主进程内存会暴涨
        if (目标 === '浏览器' && 面 === '浏览器') 切面('对话')
      })
      .catch((错误) => 提示(`打开浮窗失败：${错误文本(错误)}`))
  }

  /** 关标签：关的正好是当前页就退到左邻（跳过「会话」格）；「神识」和「会话」常驻不可关 */
  const 关标签 = (目标: 标签键) => {
    if (目标 === '对话' || 目标 === '会话') return
    const 位 = 标签列.indexOf(目标)
    const 剩 = 标签列.filter((项) => 项 !== 目标)
    设标签列(剩)
    if (面 === 目标) {
      const 前 = 剩.slice(0, Math.max(0, 位)).filter((项): 项 is 面 => 项 !== '会话')
      const 后 = 剩.slice(Math.max(0, 位)).filter((项): 项 is 面 => 项 !== '会话')
      设面(前.length ? 前[前.length - 1] : (后[0] || '对话'))
    }
  }

  const 记设置前焦点 = () => {
    const 焦点 = document.activeElement
    if (焦点 instanceof HTMLElement && !焦点.closest('.x-设置抽屉')) 设置开前焦点.current = 焦点
  }

  const 打开设置 = (模型id?: string) => {
    记设置前焦点()
    设设置页(模型id ? '模型' : '')
    设设置模型id(模型id || '')
    设设置键((旧) => 旧 + 1)
    // 设置与右侧工作区互斥：同时开会把聊天区压到不可读
    设结果展开(false)
    设神识展开(false)
    设设置开(true)
  }

  const 打开设置页 = (页: string) => {
    记设置前焦点()
    设设置页(页)
    设设置模型id('')
    设设置键((旧) => 旧 + 1)
    设结果展开(false)
    设神识展开(false)
    设设置开(true)
  }

  /** 让设置页或资源页滚动到包含关键词的那一行并短暂高亮 */
  const 定位文字 = (词: string, 剩余重试 = 8) => {
    const 目标 = 词.trim()
    if (!目标) return
    const 候选 = Array.from(document.querySelectorAll<HTMLElement>('.x-设置窗 *, .x-资源页 *')).filter(
      (节点) => !节点.closest('.x-全局搜索') && 节点.children.length === 0 && (节点.textContent || '').trim().includes(目标)
    )
    if (!候选.length) {
      // 目标页可能还在异步加载（如设置页读配置），短间隔重试直到行渲染出来
      if (剩余重试 > 0) window.setTimeout(() => 定位文字(词, 剩余重试 - 1), 180)
      return
    }
    const 最近 = 候选.sort((甲, 乙) => (甲.textContent || '').length - (乙.textContent || '').length)[0]
    const 行 = 最近.closest<HTMLElement>('button, article, .x-设置行, .x-设置卡, .x-资源卡, .x-连接器行, li') || 最近
    行.scrollIntoView({ block: 'center', behavior: 'smooth' })
    行.classList.add('x-定位高亮')
    window.setTimeout(() => 行.classList.remove('x-定位高亮'), 1800)
  }

  /** 命令面板里可直接执行的动作 */
  const 执行命令 = async (动作: 全局搜索动作) => {
    if (动作 === '新建会话') {
      if (!请求新建会话()) 切面('对话')
      提示('已新建会话', '成')
      return
    }
    if (动作 === '切换模型') {
      打开设置('模型')
      return
    }
    if (动作 === '打开设置') {
      打开设置页('通用')
      return
    }
    if (动作 === '打开快捷键') {
      打开设置页('快捷键')
      return
    }
  }

  const 打开全局目标 = (目标: 全局搜索目标) => {
    if (目标.类 === '页面') {
      切面(目标.页)
      if (目标.词) window.setTimeout(() => 定位文字(目标.词!), 300)
      return
    }
    if (目标.类 === '任务域') {
      切面('任务域')
      if (目标.词) window.setTimeout(() => 定位文字(目标.词!), 300)
      return
    }
    if (目标.类 === '工作台') {
      // 自动化已从阵法移到左侧神识面板，搜索命中时打开浮层卡片
      if (目标.页 === '定时') {
        切面('对话')
        window.setTimeout(() => window.dispatchEvent(new Event('神识:打开自动化')), 260)
        return
      }
      设任务定位({ 页: 目标.页, 词: 目标.词, 键: Date.now() })
      切面('工作台')
      return
    }
    if (目标.类 === '能力') {
      设能力页签(目标.页签)
      if (目标.词) 设能力定位({ 词: 目标.词, 键: Date.now() })
      切面('能力')
      return
    }
    if (目标.类 === '知识库') {
      设知识库定位({ 页签: 目标.页签 || '文档', 词: 目标.词, 键: Date.now() })
      切面('知识库')
      return
    }
    if (目标.类 === '设置') {
      if (目标.模型id) 打开设置(目标.模型id)
      else 打开设置页(目标.页)
      if (目标.词) window.setTimeout(() => 定位文字(目标.词!), 320)
      return
    }
    if (目标.类 === '会话') {
      设初会话(目标.id)
      切面('对话')
      return
    }
    if (目标.类 === '编码') {
      设编码定位({ 路径: 目标.文件, 键: Date.now() })
      切面('编码')
      return
    }
    void 执行命令(目标.动作)
  }

  const 打开会话 = (id: string) => {
    设初会话(id)
    切面('对话')
  }

  const 显示工作台 = (页: 任务页, 词?: string) => {
    设任务定位({ 页, 词, 键: Date.now() })
    切面('工作台')
  }

  const 执行窗口命令 = (命令: '最小化' | '最大化' | '关闭') => {
    设窗口菜单位(null)
    if (命令 === '最小化') {
      void 桥.系统.窗口控制.最小化().catch(() => undefined)
      return
    }
    if (命令 === '关闭') {
      void 桥.系统.窗口控制.关闭().catch(() => undefined)
      return
    }
    void 桥.系统.窗口控制
      .切换最大化()
      .then((是) => {
        设窗口最大化(Boolean(是))
        document.documentElement.dataset.最大化 = 是 ? '是' : '否'
      })
      .catch(() => undefined)
  }

  /** 导航右侧拉手：拖动改宽度，松手记住。整块收起时从左边缘拖出，先落到图标窄轨再跟手变宽 */
  const 拉导航宽 = (事件: ReactPointerEvent<HTMLDivElement>) => {
    if (事件.button !== 0) return
    事件.preventDefault()
    const 从藏拉 = 导航收起
    if (从藏拉) {
      导航宽引用.current = 60
      设导航宽(60)
      设导航收起(false)
    }
    const 起X = 从藏拉 ? 0 : 事件.clientX
    const 起宽 = 从藏拉 ? 0 : 导航宽引用.current
    document.documentElement.dataset.拉宽 = '是'
    const 动 = (动事件: PointerEvent) => {
      设导航宽(Math.min(460, Math.max(60, 起宽 + 动事件.clientX - 起X)))
    }
    const 松 = () => {
      写本地(本地键.导航宽, String(Math.round(导航宽引用.current)))
      delete document.documentElement.dataset.拉宽
      window.removeEventListener('pointermove', 动)
      window.removeEventListener('pointerup', 松)
      document.body.style.cursor = ''
    }
    document.body.style.cursor = 'col-resize'
    window.addEventListener('pointermove', 动)
    window.addEventListener('pointerup', 松, { once: true })
  }

  /** 结果工作区左沿拉手：窗口右沿固定，只在窗口内调整右栏宽度 */
  const 拉结果宽 = (事件: ReactPointerEvent<HTMLDivElement>) => {
    if (事件.button !== 0) return
    事件.preventDefault()
    const 起X = 事件.clientX
    const 起宽 = 外侧宽.右 || 外侧自定宽引用.current.右
    let 目标 = 起宽
    let 帧 = 0
    const 取宽 = () => Math.min(720, Math.max(320, Math.round(目标)))
    document.documentElement.dataset.拉宽 = '是'
    const 应用 = () => {
      帧 = 0
      const 右 = 取宽()
      设外侧宽({ 左: 0, 右 })
      外侧实际宽引用.current = { 左: 0, 右 }
      document.documentElement.style.setProperty('--x-外侧右', `${右}px`)
    }
    const 动 = (动事件: PointerEvent) => {
      目标 = 起宽 + 起X - 动事件.clientX
      if (!帧) 帧 = window.requestAnimationFrame(应用)
    }
    const 松 = () => {
      if (帧) window.cancelAnimationFrame(帧)
      const 右 = 取宽()
      设外侧宽({ 左: 0, 右 })
      设外侧自定宽((旧) => ({ ...旧, 右 }))
      外侧自定宽引用.current = { ...外侧自定宽引用.current, 右 }
      外侧实际宽引用.current = { 左: 0, 右 }
      document.documentElement.style.setProperty('--x-外侧右', `${右}px`)
      写本地(本地键.外侧右宽, String(右))
      delete document.documentElement.dataset.拉宽
      window.removeEventListener('pointermove', 动)
      window.removeEventListener('pointerup', 松)
      document.body.style.cursor = ''
    }
    document.body.style.cursor = 'col-resize'
    window.addEventListener('pointermove', 动)
    window.addEventListener('pointerup', 松, { once: true })
  }

  /** 神识列表右沿拉手：向右拉宽面板，聊天与窗口向左让位 */
  const 拉神识宽 = (事件: ReactPointerEvent<HTMLDivElement>) => {
    if (事件.button !== 0) return
    事件.preventDefault()
    const 起X = 事件.clientX
    const 起宽 = 外侧自定宽引用.current.左
    let 目标 = 起宽
    let 帧 = 0
    // 抽屉在窗口内，只改本地宽度，对话区至少留 320
    const 上限 = () => Math.min(560, Math.max(240, window.innerWidth - (导航收起 ? 0 : 导航宽引用.current) - 320))
    document.documentElement.dataset.拉宽 = '是'
    const 应用 = () => {
      帧 = 0
      const 宽 = `${Math.round(目标)}px`
      document.documentElement.style.setProperty('--x-抽屉宽', 宽)
      document.documentElement.style.setProperty('--x-外侧左', 宽)
    }
    const 动 = (动事件: PointerEvent) => {
      目标 = Math.min(上限(), Math.max(240, 起宽 + 动事件.clientX - 起X))
      if (!帧) 帧 = window.requestAnimationFrame(应用)
    }
    const 松 = () => {
      if (帧) window.cancelAnimationFrame(帧)
      设外侧自定宽((旧) => ({ ...旧, 左: Math.round(目标) }))
      外侧自定宽引用.current = { ...外侧自定宽引用.current, 左: Math.round(目标) }
      const 宽 = `${Math.round(目标)}px`
      document.documentElement.style.setProperty('--x-抽屉宽', 宽)
      document.documentElement.style.setProperty('--x-外侧左', 宽)
      写本地(本地键.外侧左宽, String(Math.round(目标)))
      delete document.documentElement.dataset.拉宽
      window.removeEventListener('pointermove', 动)
      window.removeEventListener('pointerup', 松)
      document.body.style.cursor = ''
    }
    document.body.style.cursor = 'col-resize'
    window.addEventListener('pointermove', 动)
    window.addEventListener('pointerup', 松, { once: true })
  }

  const 神识外侧开 = 神识展开 && 面 === '对话'
  const 结果外侧开 = 结果展开 && 面 === '对话'
  const 页面坞开 = !设置开 && !队列开 && !导航设置开 && !搜索开 && !专注模式

  // 工作区栏高度按实际渲染值回写，页面与结果区据此避让，窗口高度变化时同步更新
  useEffect(() => {
    if (!页面坞开) return
    const 节点 = document.querySelector<HTMLElement>('.x-页面坞内')
    if (!节点) return
    const 更 = () => {
      const 高 = Math.round(节点.getBoundingClientRect().height)
      if (高 > 0) document.documentElement.style.setProperty('--x-坞高', `${高}px`)
    }
    更()
    const 观察 = new ResizeObserver(更)
    观察.observe(节点)
    return () => 观察.disconnect()
  }, [页面坞开, 面, 结果展开, 神识展开])

  return (
    <>
      {神识外侧开 ? (
        <aside className="x-外侧面板 x-神识外侧 x-神识抽屉" aria-label="神识列表">
          <div
            className="x-神识外侧拉手"
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整神识列表宽度"
            onPointerDown={拉神识宽}
          />
          <div className="x-神识导航挂载" ref={设神识列表宿主} />
        </aside>
      ) : null}
      <div
        className="x-壳"
        data-面={面}
        data-导航收={导航收起 ? '是' : '否'}
        data-导航窄={导航窄 ? '是' : '否'}
        data-专注={专注模式 ? '是' : '否'}
        data-页面坞="是"
        data-页面坞开={页面坞开 ? '是' : '否'}
        data-程序焦点={程序焦点 ? '是' : '否'}
        data-外左={神识外侧开 ? '是' : '否'}
        data-外右={结果外侧开 && 外侧宽.右 > 0 ? '是' : '否'}
      >
      {/* 无边框窗口不常驻标题栏和窗口按钮；顶部拖拽带与任意空白处右键可呼出窗口控制 */}
      <div className="x-拖拽带" aria-hidden="true" />
      {专注模式 ? (
        <button
          type="button"
          className="x-专注退出"
          onClick={() => 设专注模式(false)}
          title="退出专注模式"
        >
          <导航图形 名="专注" />
          <span>退出专注</span>
        </button>
      ) : null}
      {/* 导航整块收起后没有可抓的边，在窗口最左留一条 5px 热区，向右拖即可把导航拉出来 */}
      {导航收起 ? (
        <div
          className="x-轨拉手-藏"
          role="separator"
          aria-orientation="vertical"
          aria-label="从边缘拖出导航"
          title="向右拖动展开导航"
          onPointerDown={拉导航宽}
        />
      ) : null}

      <aside
        className="x-轨"
        onContextMenu={(事件) => {
          if ((事件.target as Element).closest('input, textarea')) return
          事件.preventDefault()
          设导航位置({ x: Math.max(8, Math.min(事件.clientX, window.innerWidth - 300)), y: Math.max(34, Math.min(事件.clientY, window.innerHeight - 612)) })
          设导航设置开(true)
        }}
      >
        {!导航收起 && 导航宽 >= 120 ? (
          <div
            className="x-轨拉手"
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整导航宽度"
            onPointerDown={拉导航宽}
          />
        ) : null}
        <div className="x-品牌" aria-hidden="true">
          <span className="x-品牌徽">神</span>
          <span className="x-品牌文">
            <strong>神识</strong>
            <small>本地智能体 · 单用户</small>
          </span>
        </div>
        <div className="x-轨头行">
          <全局搜索 on打开={打开全局目标} 紧凑={导航窄} on展开={() => 设导航收起(false)} on开变化={设搜索开} />
        </div>
        <nav className="x-导航" aria-label="会话导航" title="右键可自定义工作区栏">
          {导航顺序
            .filter((项) => 项 === '对话' && !隐藏导航.includes(项))
            .map((项) => (
              <div key={项} className="x-导航项" data-面={项}>
                <button
                  type="button"
                  className="x-导航按钮"
                  data-面={项}
                  title={取导航显示名(项)}
                  aria-label={取导航显示名(项)}
                  data-选={面 === 项 ? '是' : '否'}
                  aria-current={面 === 项 ? 'page' : undefined}
                  aria-expanded={项 === '对话' ? 神识展开 : undefined}
                  onClick={() => {
                    // L10：设置浮层打开时点击侧边栏导航，先关闭浮层再切面
                    if (设置开) {
                      设设置开(false)
                      设模型刷新键((旧) => 旧 + 1)
                    }
                    if (项 === '对话') {
                      if (面 === '对话' && !导航窄) 设神识展开((旧) => !旧)
                      else 设神识展开(true)
                      // 工作区栏接管页面入口后，左轨固定为图标窄轨，点对话不再把轨道撑宽
                      if (导航收起) 设导航收起(false)
                    }
                    if (项 === '工作台') 设任务定位({ 页: '运行记录', 键: Date.now() })
                    切面(项 as 面)
                  }}
                >
                  <导航图形 名={项} />
                  <span className="x-导航名">{取导航显示名(项)}</span>
                </button>
              </div>
            ))}
        </nav>
        <div className="x-轨脚">
          <div className="x-轨脚行">
            <button
              type="button"
              className="x-导航按钮 x-专注入口"
              data-开={专注模式 ? '是' : '否'}
              onClick={() => {
                if (!专注模式) {
                  设队列开(false)
                  设搜索开(false)
                  设导航设置开(false)
                  设结果展开(false)
                }
                设专注模式((旧) => !旧)
              }}
              title={专注模式 ? '退出专注模式' : '专注模式：一键收起侧栏和底部工作区栏'}
              aria-pressed={专注模式}
            >
              <导航图形 名="专注" />
              <span className="x-导航名">专注</span>
            </button>
            <button type="button" className="x-导航按钮 x-设置入口" onClick={() => 打开设置()} title="设置">
              <导航图形 名="设置" />
              <span className="x-导航名">设置</span>
            </button>
          </div>
        </div>
      </aside>

      {导航设置开 ? (
        <div className="x-导航设置" role="dialog" aria-label="自定义工作区栏" ref={导航设置框} style={{ left: 导航位置.x, top: 导航位置.y }}>
          <div className="x-导航设置头">
            <strong>自定义工作区栏</strong>
            <button type="button" className="x-图标钮 x-导航设置关" aria-label="关闭自定义工作区栏" onClick={() => 设导航设置开(false)}>
              ×
            </button>
          </div>
          <div className="x-导航设置节">工作区页面</div>
          <p className="x-小字">拖动右侧六点手柄调整底部工作区栏顺序；勾选控制知识库、编码、浏览器、进化是否显示。</p>
          <div className="x-导航设置列">
            {导航顺序.map((项, 序) => {
              const 可隐藏 = 导航可隐藏.includes(项)
              return (
                <div
                  key={项}
                  className="x-导航设置行"
                  data-拖动={拖动键 === 项 ? '是' : '否'}
                  data-拖过={拖过?.键 === 项 ? '是' : '否'}
                  data-后={拖过?.键 === 项 && 拖过.后 ? '是' : '否'}
                  draggable
                  onDragStart={(事件) => {
                    设拖动键(项)
                    设拖过(null)
                    事件.dataTransfer.effectAllowed = 'move'
                    事件.dataTransfer.setData('text/plain', 项)
                  }}
                  onDragOver={(事件) => {
                    if (!拖动键 || 拖动键 === 项) return
                    事件.preventDefault()
                    事件.dataTransfer.dropEffect = 'move'
                    const 矩形 = 事件.currentTarget.getBoundingClientRect()
                    设拖过({ 键: 项, 后: 事件.clientY > 矩形.top + 矩形.height / 2 })
                  }}
                  onDragLeave={(事件) => {
                    if (!事件.currentTarget.contains(事件.relatedTarget as Node)) 设拖过((旧) => (旧?.键 === 项 ? null : 旧))
                  }}
                  onDrop={(事件) => {
                    事件.preventDefault()
                    if (!拖动键 || 拖动键 === 项) return
                    const 矩形 = 事件.currentTarget.getBoundingClientRect()
                    const 后 = 事件.clientY > 矩形.top + 矩形.height / 2
                    设导航顺序((旧) => {
                      const 从 = 旧.indexOf(拖动键)
                      const 到 = 旧.indexOf(项)
                      if (从 < 0 || 到 < 0 || 从 === 到) return 旧
                      const 余 = 旧.filter((值) => 值 !== 拖动键)
                      let 位 = 余.indexOf(项)
                      if (后) 位 += 1
                      余.splice(位, 0, 拖动键)
                      return 余
                    })
                    设拖动键(null)
                    设拖过(null)
                  }}
                  onDragEnd={() => {
                    设拖动键(null)
                    设拖过(null)
                  }}
                >
                  <span className="x-导航设置号">{String(序 + 1).padStart(2, '0')}</span>
                  <label className="x-导航设置主">
                    <input
                      type="checkbox"
                      checked={可隐藏 ? !隐藏导航.includes(项) : true}
                      disabled={!可隐藏}
                      aria-label={`${取导航显示名(项)}${可隐藏 ? '显示' : '固定显示'}`}
                      onChange={(事件) => {
                        const 勾选 = 事件.target.checked
                        设隐藏导航((旧) => (勾选 ? 旧.filter((值) => 值 !== 项) : Array.from(new Set([...旧, 项]))))

                        if (!勾选 && 面 === 项) 切面('对话')
                      }}
                    />
                    <span>
                      <strong>{取导航显示名(项)}</strong>
                      <span className="x-导航设置副">{可隐藏 ? '可隐藏' : '固定显示'}</span>
                    </span>
                  </label>
                  <button
                    type="button"
                    className="x-导航拖动柄"
                    title="拖动排序；聚焦后也可用上下方向键移动"
                    aria-label={`拖动${取导航显示名(项)}排序`}
                    onKeyDown={(事件) => {
                      if (事件.key !== 'ArrowUp' && 事件.key !== 'ArrowDown') return
                      事件.preventDefault()
                      const 步 = 事件.key === 'ArrowUp' ? -1 : 1
                      设导航顺序((旧) => {
                        const 位 = 旧.indexOf(项)
                        const 目标 = 位 + 步
                        if (位 < 0 || 目标 < 0 || 目标 >= 旧.length) return 旧
                        const 新 = [...旧]
                        ;[新[位], 新[目标]] = [新[目标], 新[位]]
                        return 新
                      })
                    }}
                  >
                    ⠿
                  </button>
                </div>
              )
            })}
          </div>
          <div className="x-导航设置脚">
            <span className="x-导航设置提示">右键导航区域可再次打开</span>
            <button
              type="button"
              className="x-导航设置重置"
              onClick={() => {
                设隐藏导航([])
                设导航顺序([...导航全部])
              }}
            >
              恢复默认
            </button>
          </div>
        </div>
      ) : null}

      {队列开 ? (
        <div className="x-队列面板" role="dialog" aria-label="任务队列">
          <div className="x-队列面板头">
            <div>
              <div className="x-队列面板题">任务队列</div>
              <div className="x-队列面板副">
                运行 {队列.运行中.length}/{队列.并发上限} · 排队 {队列.排队.length}/{队列.排队上限} · 排队项重启后自动恢复
              </div>
            </div>
            <button type="button" className="x-队列面板关" aria-label="关闭任务队列" onClick={() => 设队列开(false)}>
              ×
            </button>
          </div>
          <div className="x-队列面板体">
            {队列.运行中.length === 0 && 队列.排队.length === 0 ? <div className="x-队列空">当前没有运行或排队中的任务。</div> : null}
            {队列.运行中.length > 0 ? (
              <div className="x-队列段">
                <div className="x-队列段题">运行中</div>
                {队列.运行中.map((id) => (
                  <button
                    key={`运行_${id}`}
                    type="button"
                    className="x-队列行 x-队列主"
                    onClick={() => {
                      设初会话(id)
                      切面('对话')
                      设队列开(false)
                    }}
                  >
                    <span className="x-队列点" data-态="运行" />
                    <span className="x-队列名">{会话标题[id] || '未命名对话'}</span>
                    <span className="x-队列态">运行中</span>
                  </button>
                ))}
              </div>
            ) : null}
            {队列.排队.length > 0 ? (
              <div className="x-队列段">
                <div className="x-队列段题">等待运行</div>
                {队列.排队.map((项, 序) => (
                  <div className="x-队列行" key={`排队_${项.conversationId}`}>
                    <button
                      type="button"
                      className="x-队列主"
                      onClick={() => {
                        设初会话(项.conversationId)
                        切面('对话')
                        设队列开(false)
                      }}
                    >
                      <span className="x-队列号">{序 + 1}</span>
                      <span className="x-队列名">{会话标题[项.conversationId] || '未命名对话'}</span>
                      <span className="x-队列摘要">{项.文本 || '空消息'}</span>
                    </button>
                    <button
                      type="button"
                      className="x-队列叉"
                      onClick={() => {
                        void 桥.队列.取消(项.conversationId).then((结果) => {
                          if (!结果.ok) void 桥.队列.状态().then(刷新队列).catch(() => {})
                        }).catch(() => {})
                      }}
                    >
                      取消
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {标签列.filter((项): 项 is 面 => 项 !== '会话' && (项 === 面 || 已挂载面.has(项))).map((项) => (
        <div key={项} className="x-面页" data-面={项} data-选={面 === 项 ? '是' : '否'}>
          <Suspense fallback={<载入占位 标题="正在载入页面…" 说明="首次打开这个页面会稍慢一点。" />}>
          {项 === '对话' ? (
            <对话面
              on去设置模型={(id) => 打开设置(id)}
              on去设置页={打开设置页}
              模型刷新键={模型刷新键}
              初会话={初会话}
              自动朗读={自动朗读}
              on去任务页={() => 显示工作台('运行记录')}
              on打开收件箱={() => 显示工作台('消息')}
              on当前会话={(id) => {
                if (id && id !== 初会话) 设初会话(id)
              }}
              神识展开={神识展开}
              神识列表宿主={神识列表宿主}
              结果区宿主={结果区宿主}
              on结果展开={设结果展开}
              导航收起={导航收起}
              on切换导航={() => 设导航收起((旧) => !旧)}
              on关闭会话抽屉={() => 设神识展开(false)}
              顶栏对话宿主={顶栏对话宿主}
              任务队列数={队列.运行中.length + 队列.排队.length}
              任务队列开={队列开}
              on打开任务队列={() => 设队列开((旧) => !旧)}
            />
          ) : 项 === '工作台' ? (
            <工作台面
              定位={任务定位}
              on定位消费={() => 设任务定位(undefined)}
              on打开会话={打开会话}
            />
          ) : 项 === '任务域' ? (
            <悬赏面 on打开会话={打开会话} />
          ) : 项 === '能力' ? (
            <能力面 on打开会话={打开会话} 初始页签={能力页签} 初始搜索={能力定位?.词} 搜索键={能力定位?.键} />
          ) : 项 === '知识库' ? (
            <知识库面
              on去设置页={打开设置页}
              on打开会话={打开会话}
              初始搜索={知识库定位?.词}
              搜索键={知识库定位?.键}
              初始页签={知识库定位?.页签}
              页签键={知识库定位?.键}
            />
          ) : 项 === '浏览器' ? (
            <浏览面 on关闭={() => 关标签('浏览器')} 激活={项 === 面 && !设置开 && !队列开 && !导航设置开 && !搜索开} 遮罩开={设置开 || 队列开 || 导航设置开 || 搜索开} on浮窗={() => 浮窗标签('浏览器')} />
          ) : 项 === '进化' ? (
            <进化页 />
          ) : (
            <编码面 定位文件={编码定位} />
          )}
          </Suspense>
        </div>
      ))}

      {页面坞开 ? (
        <nav
          className="x-页面坞"
          aria-label="工作区页面"
          onContextMenu={(事件) => 事件.preventDefault()}
        >
          <div className="x-页面坞内">
            {工作区顺序.map((键) => {
              const 是结果 = 键 === '结果'
              const 是设置 = 键 === '设置'
              const 选中 = 是结果 ? 结果外侧开 : 是设置 ? false : 键 === '对话' ? 面 === '对话' : 面 === 键
              const 提示 =
                键 === '对话' ? (面 === '对话' ? '对话（再次点击查看会话）' : '回到对话主页') :
                是结果 ? '结果工作区（点击展开/收回）' :
                是设置 ? '设置' :
                `${面 === 键 ? '收回并回到对话主页' : '切换到'}${取导航显示名(键)}`
              return (
                <button
                  key={键}
                  type="button"
                  className="x-页面坞钮"
                  data-面={键}
                  data-坞键={键}
                  data-选={选中 ? '是' : '否'}
                  data-拖={拖动坞键 === 键 ? '是' : '否'}
                  aria-current={选中 && !是结果 && !是设置 ? 'page' : undefined}
                  aria-pressed={是结果 ? 结果外侧开 : undefined}
                  title={提示}
                  aria-label={取导航显示名(键)}
                  onPointerDown={(事件) => 开始坞长按(事件, 键)}
                  onClick={(事件) => {
                    if (拖后点击(事件)) return
                    if (键 === '对话') 切换对话()
                    else if (是结果) 切换结果()
                    else if (是设置) 打开设置()
                    else 点工作区(键 as 面)
                  }}
                >
                  <导航图形 名={键} />
                  <span className="x-页面坞名">{取导航显示名(键)}</span>
                </button>
              )
            })}
            <灵宠工具 />
          </div>
        </nav>
      ) : null}

      {设置开 ? (
        <Suspense fallback={<div className="x-设置抽屉"><载入占位 标题="正在打开设置" 紧凑 /></div>}>
          <设置窗口
            key={设置键}
            初始页={设置页}
            初始模型id={设置模型id}
            on关闭={() => {
              设设置开(false)
              设模型刷新键((旧) => 旧 + 1)
            }}
          />
        </Suspense>
      ) : null}

      <任务通知提示
        on查看={(id) => {
          显示工作台('运行记录', id)
        }}
      />
      {结果外侧开 && 外侧宽.右 > 0 ? (
        <aside className="x-外侧面板 x-结果外侧" aria-label="结果工作区">
          <div
            className="x-结果外侧拉手"
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整结果工作区宽度"
            onPointerDown={拉结果宽}
          />
          <div className="x-结果外侧挂载" ref={设结果区宿主} />
        </aside>
      ) : null}
      </div>
      {/* 焦点外框盖在整窗最上层，左右外侧面板展开时一起包住 */}
      <div className="x-窗口外框" data-焦点={程序焦点 ? '是' : '否'} aria-hidden="true" />
      {标签菜单 ? createPortal(
        <div
          className="x-标签菜单"
          role="menu"
          aria-label={`${取导航显示名(标签菜单.键)} 标签操作`}
          style={{
            left: Math.max(8, Math.min(标签菜单.x, window.innerWidth - 168)),
            top: Math.max(8, Math.min(标签菜单.y, window.innerHeight - 136))
          }}
        >
          <button
            type="button"
            role="menuitem"
            className="x-标签菜单项"
            disabled={标签菜单.键 === '对话'}
            title={标签菜单.键 === '对话' ? '「神识」是主页，不能关闭' : '关闭这个标签'}
            onClick={() => {
              关标签(标签菜单.键)
              设标签菜单(null)
            }}
          >
            关闭标签
          </button>
          <button
            type="button"
            role="menuitem"
            className="x-标签菜单项"
            onClick={() => {
              置顶标签(标签菜单.键)
              设标签菜单(null)
            }}
          >
            置顶
          </button>
          <button
            type="button"
            role="menuitem"
            className="x-标签菜单项"
            onClick={() => {
              浮窗标签(标签菜单.键)
              设标签菜单(null)
            }}
          >
            浮窗
          </button>
        </div>,
        document.body
      ) : null}
      {窗口菜单位 ? createPortal(
        <div
          className="x-窗口控制板"
          role="menu"
          aria-label="窗口控制"
          onContextMenu={(事件) => 事件.preventDefault()}
          style={{
            left: Math.max(8, Math.min(窗口菜单位.x, window.innerWidth - 138)),
            top: Math.max(8, Math.min(窗口菜单位.y, window.innerHeight - 46))
          }}
        >
          <button
            type="button"
            role="menuitem"
            className="x-窗口控制钮"
            aria-label="最小化"
            title="最小化"
            onClick={() => 执行窗口命令('最小化')}
          >
            <span className="x-窗口控制图 x-窗口控制图-最小化" aria-hidden="true" />
          </button>
          <button
            type="button"
            role="menuitem"
            className="x-窗口控制钮"
            aria-label={窗口最大化 ? '还原' : '最大化'}
            title={窗口最大化 ? '还原' : '最大化'}
            onClick={() => 执行窗口命令('最大化')}
          >
            <span
              className={`x-窗口控制图 ${窗口最大化 ? 'x-窗口控制图-还原' : 'x-窗口控制图-最大化'}`}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            role="menuitem"
            className="x-窗口控制钮"
            aria-label="关闭"
            title="关闭"
            onClick={() => 执行窗口命令('关闭')}
          >
            <span className="x-窗口控制图 x-窗口控制图-关闭" aria-hidden="true" />
          </button>
        </div>,
        document.body
      ) : null}
    </>
  )
}

export default 新壳应用

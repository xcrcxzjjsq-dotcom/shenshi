/**
 * 神识 · 新壳
 *
 * 左侧导航：会话、阵法（工作台）、内阁、任务、知识库、编码、浏览器；设置统一在右侧抽屉打开。
 * 对话主界面已拆到「对话面.tsx」，这里只保留壳层：导航、设置抽屉、全局搜索、
 * 任务队列、主题与窗口控制。
 */
import { lazy, memo, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import { 提示 } from '../组件/提示框'
import { 错误文本 } from './反馈'
import { 载入占位 } from './状态块'
import { 对话面 } from './对话面'
import type { 任务页 } from './工作台'
import type { 能力页签 } from './能力面'
import type { Agents页签 } from './Agents页'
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
const Agent页 = lazy(() => import('./Agent页').then((模块) => ({ default: 模块.Agent页 })))
const Agents页 = lazy(() => import('./Agents页').then((模块) => ({ default: 模块.Agents页 })))
const 能力面 = lazy(() => import('./资源页').then((模块) => ({ default: 模块.能力面 })))
const 知识库面 = lazy(() => import('./知识库页').then((模块) => ({ default: 模块.知识库面 })))
const 编码面 = lazy(() => import('./编码').then((模块) => ({ default: 模块.编码面 })))
const 浏览面 = lazy(() => import('./浏览页').then((模块) => ({ default: 模块.浏览面 })))
const 进化页 = lazy(() => import('./进化页').then((模块) => ({ default: 模块.进化页 })))
/** 与主进程 页面浮窗.ts 的可浮页面保持一致；对话走会话浮窗，不在此列 */
const 可浮页面 = new Set<string>(['知识库', '任务域', '能力', '工作台', '编码', '浏览器'])
/** 设置抽屉只在第一次打开时装载；全局搜索索引已拆到轻量模块，不再把设置页拖进首屏 */
const 设置窗口 = lazy(() => import('./设置窗口').then((模块) => ({ default: 模块.设置窗口 })))

/** 收侧栏时给聊天主区留出的最小可读宽度；所有拉手都按同一口径收口 */
const 聊天最小宽 = 520

// 对话面持有整棵消息树和 Markdown 渲染，壳层每次开合侧栏、切浮层都不应该带着它重渲染。
// 只比较真正影响会话内容的输入；回调由对话面内部按需调用，壳层状态变化不需要替换整棵树。
const 对话面稳定 = memo(对话面, (前, 后) => (
  前.模型刷新键 === 后.模型刷新键 &&
  前.初会话 === 后.初会话 &&
  前.自动朗读 === 后.自动朗读 &&
  前.神识展开 === 后.神识展开 &&
  前.神识列表宿主 === 后.神识列表宿主 &&
  前.结果区宿主 === 后.结果区宿主 &&
  前.导航收起 === 后.导航收起 &&
  前.顶栏对话宿主 === 后.顶栏对话宿主 &&
  前.任务队列数 === 后.任务队列数 &&
  前.任务队列开 === 后.任务队列开
))


type 面 = '对话' | 'Agent' | 'Agents' | '工作台' | '能力' | '任务域' | '知识库' | '编码' | '浏览器' | '进化'
/** 标签栏里的一格：要么是页面，要么是「会话」——会话格显示当前对话标题，跟页面标签一样能拖动换位 */
type 标签键 = 面 | '会话'

const 导航全部 = ['对话', 'Agent', 'Agents', '能力', '任务域', '知识库', '工作台', '进化']
/** 工作区栏：页面入口从左侧轨道移到输入区下方，轨道只保留「对话」 */
const 页面坞项: 面[] = ['Agent', 'Agents', '能力', '任务域', '知识库']
/** 底部工作区栏固定入口：对话是主页；工具是右下角浮钮，设置保留 */
const 工作区全部 = ['对话', ...页面坞项, '结果', '设置'] as const
type 工作区键 = (typeof 工作区全部)[number]
/** 底栏里不属于页面的固定入口；工具改为右下角浮钮，底栏只留灵宠 */
const 底栏特殊项 = ['灵宠'] as const
type 底栏特殊键 = (typeof 底栏特殊项)[number]
const 全部底栏键: readonly string[] = [...工作区全部, ...底栏特殊项]
/** 底部栏默认只放高频工作区，其余从「更多」里按需固定 */
const 默认工作区显示: 工作区键[] = ['对话', 'Agents', '任务域', '知识库', '设置']
const 默认底栏显示: string[] = [...默认工作区显示, ...底栏特殊项]
const 导航可隐藏 = ['知识库', 'Agent', 'Agents', '工作台', '进化']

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

/** 设置关闭再开时回到上次路径；首次没有缓存仍落到云模型，保持旧入口习惯。 */
function 上次设置页(): string {
  try {
    return window.localStorage.getItem('x-设置页-W11') || '云模型'
  } catch {
    return '云模型'
  }
}

function 导航图形({ 名 }: { 名: string }) {
  const 图形 =
    名 === '对话' ? <path d="M21 11.5a8.4 8.4 0 0 1-9.3 8.3c-1.1 0-2.1-.2-3-.5L3 21l1.7-5.1A8.4 8.4 0 1 1 21 11.5z" /> :
    名 === 'Agent' ? <><path d="M14.7 5.8a4.2 4.2 0 0 0-5.5 5.5L4 16.5 7.5 20l5.2-5.2a4.2 4.2 0 0 0 5.5-5.5l-2.9 2.9-2.6-2.6 2.9-2.9Z" /></> :
    名 === 'Agents' ? <><circle cx="6" cy="6" r="2.2" /><circle cx="18" cy="6" r="2.2" /><circle cx="12" cy="18" r="2.2" /><path d="M8.2 6h7.6M7.2 8l3.5 8M16.8 8l-3.5 8" /></> :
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

function 工具图形() {
  return (
    <svg className="x-工具图形" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="3.5" width="7.2" height="7.2" rx="2" />
      <rect x="13.3" y="3.5" width="7.2" height="7.2" rx="2" />
      <rect x="3.5" y="13.3" width="7.2" height="7.2" rx="2" />
      <rect x="13.3" y="13.3" width="7.2" height="7.2" rx="2" />
    </svg>
  )
}

export function 新壳应用() {
  const 查询面 = 取查询面()
  const [面, 设面] = useState<面>(() => {
    if (查询面) return 查询面
    const 值 = 读本地(本地键.面)
    if (值 === '知识') return '知识库'
    return 值 === '工作台' || 值 === 'Agent' || 值 === 'Agents' || 值 === '能力' || 值 === '任务域' || 值 === '知识库' || 值 === '进化' ? 值 : '对话'
  })
  /**
   * 已经打开过的面页。首次切到某个面页才挂载它，之后一直保留，
   * 既把首屏不需要的页面代码/组件树延后，又保持切走再切回的状态。
   * 「对话」必须随壳一起挂载：左栏会话列表宿主常驻，冷启动直接进
   * Agent/知识库时也要有列表可切，不能等用户先点一次对话。
   */
  const [已挂载面, 设已挂载面] = useState<Set<面>>(() => new Set<面>(['对话', 面]))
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
  const [初会话, 设初会话] = useState(() => 读本地(本地键.会话))
  const [设置开, 设设置开] = useState(false)
  const 设置开前焦点 = useRef<HTMLElement | null>(null)
  const 设置开前焦点选择器 = useRef('')
  useEffect(() => {
    if (设置开) return
    const 目标 = 设置开前焦点.current
    const 选择器 = 设置开前焦点选择器.current
    if (!目标 && !选择器) return
    设置开前焦点.current = null
    设置开前焦点选择器.current = ''
    const 帧 = window.requestAnimationFrame(() => {
      const 实际 = 目标?.isConnected
        ? 目标
        : (选择器 ? document.querySelector<HTMLElement>(选择器) : null)
      实际?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(帧)
  }, [设置开])
  const [搜索开, 设搜索开] = useState(false)
  const [设置页, 设设置页] = useState('通用')
  const [设置模型id, 设设置模型id] = useState('')
  const [设置键, 设设置键] = useState(0)
  const [能力页签, 设能力页签] = useState<能力页签>('功法')
  const [能力定位, 设能力定位] = useState<{ 词: string; 键: number } | null>(null)
  const [Agents定位, 设Agents定位] = useState<{ 页签: Agents页签; 词?: string; 键: number } | null>(null)
  const [任务定位, 设任务定位] = useState<{ 页: 任务页; 词?: string; 运行id?: string; 键: number } | undefined>(() => {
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
      if (!有效.includes('Agent')) {
        const 对话位 = 有效.indexOf('对话')
        有效.splice(对话位 >= 0 ? 对话位 + 1 : 0, 0, 'Agent')
      }
      if (!有效.includes('Agents')) {
        const Agent位 = 有效.indexOf('Agent')
        有效.splice(Agent位 >= 0 ? Agent位 + 1 : 0, 0, 'Agents')
      }
      if (!有效.includes('任务域')) {
        const 内阁位 = 有效.indexOf('能力')
        有效.splice(内阁位 >= 0 ? 内阁位 + 1 : Math.min(3, 有效.length), 0, '任务域')
      }
      return [...有效, ...导航全部.filter((项) => !有效.includes(项))]
    } catch {
      return [...导航全部]
    }
  })
  /** 底部工作区栏：页面入口与灵宠共用顺序，顺序可拖动；对话始终保留 */
  const [工作区显示, 设工作区显示] = useState<string[]>(() => {
    try {
      const 原文 = 读本地(本地键.工作区显示)
      if (!原文) return [...默认底栏显示]
      const 值 = JSON.parse(原文)
      const 有效 = Array.isArray(值)
        ? Array.from(new Set(值.filter((项): 项 is string => typeof 项 === 'string' && 项 !== '结果' && 全部底栏键.includes(项))))
        : []
      if (!有效.length) return [...默认底栏显示]
      if (!有效.includes('对话')) 有效.unshift('对话')
      if (!有效.includes('Agents')) {
        const 对话位 = 有效.indexOf('对话')
        有效.splice(对话位 >= 0 ? 对话位 + 1 : 0, 0, 'Agents')
      }
      底栏特殊项.forEach((项) => {
        if (!有效.includes(项)) 有效.push(项)
      })
      return 有效
    } catch {
      return [...默认底栏显示]
    }
  })
  const [更多开, 设更多开] = useState(false)
  const [更多位置, 设更多位置] = useState({ left: 0, bottom: 0 })
  const [拖动坞键, 设拖动坞键] = useState<string | null>(null)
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
      右: Number.isFinite(右值) && 右值 >= 360 ? Math.min(760, Math.round(右值)) : 340
    }
  })
  const 外侧自定宽引用 = useRef(外侧自定宽)
  const 外侧实际宽引用 = useRef({ 左: 0, 右: 0 })
  const [神识展开, 设神识展开] = useState(() => window.innerWidth > 760)
  const [神识列表宿主, 设神识列表宿主] = useState<HTMLDivElement | null>(null)
  const [结果区宿主, 设结果区宿主] = useState<HTMLDivElement | null>(null)
  const [结果展开, 设结果展开] = useState(false)
  const [结果区浏览器开, 设结果区浏览器开] = useState(false)
  const [外侧宽, 设外侧宽] = useState({ 左: 0, 右: 0 })
  const [结果区已装载, 设结果区已装载] = useState(false)
  const [结果区已隐藏, 设结果区已隐藏] = useState(true)
  const 结果最后宽 = useRef(0)
  const 结果坞钮 = useRef<HTMLButtonElement | null>(null)
  const 对话坞钮 = useRef<HTMLButtonElement | null>(null)
  const 左栏开钮 = useRef<HTMLButtonElement | null>(null)
  const 结果曾开 = useRef(false)
  const 神识曾开 = useRef(false)
  const [顶栏对话宿主, 设顶栏对话宿主] = useState<HTMLDivElement | null>(null)
  const [程序焦点, 设程序焦点] = useState(() => document.hasFocus())
  const [窗口最大化, 设窗口最大化] = useState(false)
  const [窗口宽, 设窗口宽] = useState(() => window.innerWidth)
  /** 左栏在 760 以下改为覆盖式抽屉；宽屏始终占 260，不再挤压成图标轨。 */
  const 左栏窄 = 窗口宽 <= 760
  const 左栏显 = !左栏窄 || 神识展开
  const 左栏窄开 = 左栏窄 && 神识展开
  const 左栏宽 = 左栏窄 ? 0 : 260

  useEffect(() => {
    // 工具面板的 portal 挂载点在对话页里；从任务/知识库页首次打开面板时，
    // 必须把常驻的对话页一并挂上，否则右栏会出现空壳。
    if (!结果展开) return
    设已挂载面((旧) => (旧.has('对话') ? 旧 : new Set([...旧, '对话'])))
  }, [结果展开])

  const 左栏曾窄 = useRef(左栏窄)
  useEffect(() => {
    // 宽屏左栏常驻；第一次进入 760 以下时默认收起，避免窄窗一打开就盖住对话。
    if (左栏窄 && !左栏曾窄.current) 设神识展开(false)
    if (!左栏窄) 设神识展开(true)
    左栏曾窄.current = 左栏窄
  }, [左栏窄])

  const 上次窗口宽 = useRef(窗口宽)
  useEffect(() => {
    // 430 级窄窗左右都已是全屏覆盖，从宽窗缩下来时先收左栏，让右栏保持唯一焦点。
    if (窗口宽 <= 520 && 上次窗口宽.current > 520) 设神识展开(false)
    上次窗口宽.current = 窗口宽
  }, [窗口宽])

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
    // 浏览器标签页、或对话右栏内嵌浏览器在前台时显示原生网页层；
    // 设置/队列等浮层打开时必须藏起来，否则 WebContentsView 会盖在弹层上面。
    const 可见 = ((面 === '浏览器') || (结果展开 && 结果区浏览器开)) && !设置开 && !队列开 && !导航设置开 && !搜索开
    void window.神识.浏览器.设可见(可见).catch(() => undefined)
  }, [面, 设置开, 队列开, 导航设置开, 搜索开, 结果展开, 结果区浏览器开])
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
    写本地(本地键.工作区显示, JSON.stringify(工作区显示))
  }, [工作区显示])
  useEffect(() => {
    导航宽引用.current = 导航宽
    // 左轨已移除：所有页面入口、对话和设置都收进底部工作区栏，主内容占满整窗
    document.documentElement.style.setProperty('--x-导航宽', '0px')
    document.documentElement.style.setProperty('--x-导航实宽', '0px')
  }, [导航宽, 导航收起])
  useEffect(() => {
    外侧自定宽引用.current = 外侧自定宽
  }, [外侧自定宽])
  useLayoutEffect(() => {
    // 左栏现在是壳内第一列：宽屏固定 260，不再通过 --x-外侧左 把壳整体往右推。
    // 760 以下改成覆盖抽屉，布局宽度归零，中栏始终拿满可用宽度。
    const 左占 = 左栏窄 ? 0 : 260
    // 右栏覆盖阈值也要扣掉左栏，否则 1000 宽时会把中栏挤到 520 以下。
    const 右窄窗 = 结果展开 && 窗口宽 < 左占 + 680 + 320
    // 1280 宽要留出 680 中栏；右栏宽屏上限固定 340，1440 时中栏正好 840。
    const 右上限 = Math.min(340, Math.max(320, 窗口宽 - 左占 - 680))
    let 右 = 结果展开
      ? Math.min(右上限, Math.max(320, Math.round(外侧自定宽引用.current.右)))
      : 0
    if (右窄窗) 右 = 0
    // 覆盖态只让视觉面板占宽，布局宽度归零，聊天主区仍拿到整窗。
    const 左可视 = 左栏窄 ? Math.max(260, Math.min(320, 窗口宽 - 24)) : 260
    const 右可视 = 右窄窗 ? Math.max(320, Math.min(420, 窗口宽 - 24)) : 右
    document.documentElement.style.setProperty('--x-左栏宽', `${左可视}px`)
    document.documentElement.style.setProperty('--x-抽屉宽', '0px')
    document.documentElement.style.setProperty('--x-外侧左', '0px')
    document.documentElement.style.setProperty('--x-外侧右', `${右}px`)
    document.documentElement.style.setProperty('--x-结果可视宽', `${右可视}px`)
    设外侧宽((旧) => (旧.左 === 0 && 旧.右 === 右 ? 旧 : { 左: 0, 右 }))
    外侧实际宽引用.current = { 左: 0, 右 }
  }, [左栏窄, 结果展开, 窗口宽])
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
  useEffect(() => 安装空白拖窗(), [])
  useEffect(() => 桥.事件.通知声音((声音) => 播放提示音(声音)), [])

  useEffect(() => {
    const 媒体 = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!媒体) return
    const 变 = (事件: MediaQueryListEvent) => 设系统深色(事件.matches)
    媒体.addEventListener('change', 变)
    return () => 媒体.removeEventListener('change', 变)
  }, [])

  useEffect(() => {
    // 系统贴靠、程序化 MoveWindow 或某些多屏缩放场景可能不发 resize，补 ResizeObserver 兜底。
    const 更新宽 = () => 设窗口宽(Math.round(window.innerWidth))
    更新宽()
    window.addEventListener('resize', 更新宽)
    const 视口 = window.visualViewport
    视口?.addEventListener('resize', 更新宽)
    const 宽度观察 = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(更新宽)
    宽度观察?.observe(document.documentElement)
    return () => {
      window.removeEventListener('resize', 更新宽)
      视口?.removeEventListener('resize', 更新宽)
      宽度观察?.disconnect()
    }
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
        document.documentElement.dataset.透明 = 设置.透明效果 && !设置.Mica效果 ? '开' : '关'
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
    // 工具面板属于会话/工作台；切到能力、任务、知识库、Agents、维护、设置时先收起，
    // 否则 339px 固定右栏会把一级页压到 680px。需要时仍可用工具浮钮重新展开。
    if (目标 !== '对话' && 目标 !== '工作台') 设结果展开(false)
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
    if (目标 === '工作台') 设任务定位({ 页: '运行记录', 键: Date.now() })
    切面(目标)
  }

  /** 底部工作区栏的对话入口：先回对话；已经在对话时再点一次，展开会话列表 */
  const 切换对话 = () => {
    设队列开(false)
    if (面 === '对话') {
      设神识展开((旧) => !旧)
      return
    }
    切面('对话')
  }

  /** 底部工作区栏的页面入口：再点当前页就收回对话主页，其他页照常切换 */
  const 点工作区 = (目标: 面) => {
    if (面 === 目标) {
      // Agent 是主对话入口，再点当前项不应该把用户踢回对话页
      if (目标 === 'Agent') return
      切换页面('对话')
      return
    }
    切换页面(目标)
  }

  /** 结果区是全局工具面板：切页和回对话都保留开合状态；再点只切换面板本身 */
  const 切换结果 = () => {
    设队列开(false)
    const 开 = !结果展开
    设结果展开(开)
    if (开 && 面 === '对话') 设神识展开(false)
  }

  // 鼠标停到底栏“结果”上就提前把面板挂好；第一次展开不再等整棵工具树初始化。
  const 预装结果 = () => {
    if (结果区已装载) return
    设结果区已装载(true)
    设结果区已隐藏(true)
  }

  /** 固定/取消固定底栏入口；对话是主入口，始终保留 */
  const 切换工作区固定 = (键: string) => {
    if (键 === '对话') return
    设工作区显示((旧) => {
      if (旧.includes(键)) return 旧.filter((项) => 项 !== 键)
      const 新 = [...旧]
      const 特殊位 = 新.findIndex((项) => (底栏特殊项 as readonly string[]).includes(项))
      新.splice(特殊位 >= 0 ? 特殊位 : 新.length, 0, 键)
      return 新
    })
  }

  /** 从「更多」进入页面：进入后收起面板 */
  const 从更多进入 = (键: 工作区键) => {
    设更多开(false)
    if (键 === '对话') 切换对话()
    else if (键 === '结果') 切换结果()
    else if (键 === '设置') 打开设置()
    else 点工作区(键 as 面)
  }

  /** 底栏不再显示「更多」图标；在底栏任意位置右键，按指针位置展开页面面板 */
  const 打开更多 = (事件: ReactMouseEvent<HTMLElement>) => {
    事件.preventDefault()
    const 宽 = Math.min(238, window.innerWidth - 32)
    const 左 = Math.max(16, Math.min(事件.clientX - 宽 / 2, window.innerWidth - 宽 - 16))
    const 坞顶 = 事件.currentTarget.getBoundingClientRect().top
    const 底 = Math.max(16, window.innerHeight - 坞顶 + 10)
    设更多位置({ left: 左, bottom: 底 })
    设更多开(true)
  }

  /** 拖后点击保护：长按排序松手时不要误触发页面切换 */
  const 拖后点击 = (事件: { preventDefault: () => void; stopPropagation: () => void }): boolean => {
    if (!坞抑制点击.current) return false
    事件.preventDefault()
    事件.stopPropagation()
    坞抑制点击.current = false
    return true
  }

  /** 底栏图标直接拖拽：位移超过 6px 即进入排序，松手不触发页面切换 */
  const 开始坞长按 = (事件: ReactPointerEvent<HTMLButtonElement>, 键: string) => {
    if (事件.button !== 0) return
    坞抑制点击.current = false
    const 起X = 事件.clientX
    const 起Y = 事件.clientY
    let 拖动中 = false
    let 清理: () => void = () => {}
    const 动 = (移动事件: PointerEvent) => {
      if (!拖动中) {
        if (Math.hypot(移动事件.clientX - 起X, 移动事件.clientY - 起Y) <= 6) return
        拖动中 = true
        设拖动坞键(键)
        设更多开(false)
        坞抑制点击.current = true
      }
      const 钮们 = Array.from(document.querySelectorAll<HTMLElement>('.x-页面坞内 [data-坞键]'))
      const 指到 = 钮们.find((钮) => {
        const 框 = 钮.getBoundingClientRect()
        return 移动事件.clientX >= 框.left && 移动事件.clientX <= 框.right
      })
      const 到 = 指到?.dataset.坞键
      if (!到 || 到 === 键) return
      设工作区显示((旧) => {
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
        设拖动坞键(null)
        window.setTimeout(() => {
          坞抑制点击.current = false
        }, 0)
      }
    }
    清理 = () => {
      window.removeEventListener('pointermove', 动)
      window.removeEventListener('pointerup', 松)
      window.removeEventListener('pointercancel', 松)
    }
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
    if (!(焦点 instanceof HTMLElement) || 焦点.closest('.x-设置抽屉')) return
    设置开前焦点.current = 焦点
    // 底栏在设置打开时会整段卸载，记下稳定属性，关闭后按新节点找回焦点。
    设置开前焦点选择器.current = 焦点.dataset.面
      ? `.x-页面坞钮[data-面="${CSS.escape(焦点.dataset.面)}"]`
      : ''
  }

  const 打开设置 = (模型id?: string) => {
    记设置前焦点()
    // 空 id 是「去接入」入口：直接落到云模型页；普通打开回到上次路径。
    设设置页(模型id ? '模型' : 上次设置页())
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
    if (目标.类 === 'Agents') {
      设Agents定位({ 页签: 目标.页签 || '角色', 词: 目标.词, 键: Date.now() })
      切面('Agents')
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
      else 打开设置页(目标.子页 ? `${目标.页}:${目标.子页}` : 目标.页)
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

  const 显示工作台 = (页: 任务页, 词?: string, 运行id?: string) => {
    // 编排画布本身要独占横向空间；工具面板留在右侧会把节点配置挤到不可见。
    // 进入画布先收面板，用户需要时仍可从工具浮钮重新展开。
    if (页 === '编排') 设结果展开(false)
    设任务定位({ 页, 词, 运行id, 键: Date.now() })
    切面('工作台')
  }

  const 执行窗口命令 = (命令: '最小化' | '最大化' | '关闭') => {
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
    事件.currentTarget.setPointerCapture?.(事件.pointerId)
    const 起X = 事件.clientX
    const 起宽 = 外侧宽.右 || 外侧自定宽引用.current.右
    let 目标 = 起宽
    let 帧 = 0
    // 右侧拉手不能只看窗口宽度：左侧会话抽屉打开时，它已经占走一段宽度。
    // 两侧同时存在时右栏最低压到 240，仍给聊天留足 520；只有右栏时维持 360 起。
    const 取左宽 = () => Math.min(外侧实际宽引用.current.左, Math.max(240, window.innerWidth - 聊天最小宽 - 240))
    const 取最小宽 = () => (取左宽() > 0 ? 240 : 360)
    const 取上限 = () => Math.max(取最小宽(), Math.min(760, window.innerWidth - 聊天最小宽 - 取左宽()))
    const 取宽 = () => Math.min(取上限(), Math.max(取最小宽(), Math.round(目标)))
    document.documentElement.dataset.拉宽 = '是'
    const 应用 = () => {
      帧 = 0
      // 拖动中只改 CSS 变量，不逐帧 setState；否则整棵应用每帧重渲染，
      // 宽窗和固定面板容易不同步。松手时再统一落状态。
      const 宽 = `${取宽()}px`
      document.documentElement.style.setProperty('--x-外侧右', 宽)
      document.documentElement.style.setProperty('--x-结果可视宽', 宽)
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
      document.documentElement.style.setProperty('--x-结果可视宽', `${右}px`)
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
    事件.currentTarget.setPointerCapture?.(事件.pointerId)
    const 起X = 事件.clientX
    const 起宽 = 外侧自定宽引用.current.左
    let 目标 = 起宽
    let 帧 = 0
    // 左侧抽屉同样不能挤掉右栏和聊天：先扣掉右栏实际占宽，再给聊天留 520。
    // 左轨已收进底部工作区栏，实际占宽为 0；不要再按历史导航宽度重复扣一次。
    const 取右宽 = () => Math.min(外侧实际宽引用.current.右, Math.max(240, window.innerWidth - 聊天最小宽 - 240))
    const 上限 = () => Math.min(560, Math.max(240, window.innerWidth - 聊天最小宽 - 取右宽()))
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

  const 结果外侧开 = 结果展开
  /** 窄窗左栏以覆盖抽屉出现，Esc 与遮罩只收这一层。 */
  const 神识窄窗 = 左栏窄开
  const 结果窄窗 = 结果外侧开 && 窗口宽 < 聊天最小宽 + 360
  const 页面坞开 = !设置开 && !队列开 && !导航设置开 && !搜索开 && !专注模式

  // 窄窗覆盖层：Esc 只收当前覆盖层，不顺手关掉底栏或页面；焦点回到打开它的坞钮。
  useEffect(() => {
    if (!结果窄窗 && !神识窄窗) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape' || 事件.defaultPrevented) return
      if (更多开 || 设置开 || 队列开 || 导航设置开 || 搜索开) return
      if (结果窄窗) {
        事件.preventDefault()
        设结果展开(false)
        return
      }
      if (神识窄窗) {
        事件.preventDefault()
        设神识展开(false)
      }
    }
    document.addEventListener('keydown', 按键)
    return () => document.removeEventListener('keydown', 按键)
  }, [结果窄窗, 神识窄窗, 更多开, 设置开, 队列开, 导航设置开, 搜索开])

  useEffect(() => {
    const 刚收 = 结果曾开.current && !结果外侧开
    结果曾开.current = 结果外侧开
    if (!刚收) return
    const 当前 = document.activeElement
    const 面板 = document.querySelector<HTMLElement>('.x-结果外侧')
    const 来自面板 = 当前 instanceof HTMLElement && (当前 === document.body || 面板?.contains(当前) || 当前.classList.contains('x-结果窄遮罩'))
    if (来自面板) 结果坞钮.current?.focus({ preventScroll: true })
  }, [结果外侧开])

  useEffect(() => {
    const 刚收 = 神识曾开.current && !左栏窄开
    神识曾开.current = 左栏窄开
    if (!刚收) return
    const 当前 = document.activeElement
    const 面板 = document.querySelector<HTMLElement>('.x-左栏')
    const 来自面板 = 当前 instanceof HTMLElement && (当前 === document.body || 面板?.contains(当前) || 当前.classList.contains('x-神识窄遮罩'))
    if (来自面板) 左栏开钮.current?.focus({ preventScroll: true })
  }, [左栏窄开])

  useEffect(() => {
    if (外侧宽.右 > 0) 结果最后宽.current = 外侧宽.右
  }, [外侧宽.右])

  // 结果区一旦打开就保留挂载：关闭只收起面板，不销毁文件树、编辑器、终端和滚动位置。
  // 这样再次打开不再重新拉取和重建整棵工具树，也避免关闭瞬间同步卸载造成的长任务。
  useEffect(() => {
    if (结果外侧开) {
      设结果区已装载(true)
      设结果区已隐藏(false)
      return
    }
    if (!结果区已装载) return
    const 计时 = window.setTimeout(() => 设结果区已隐藏(true), 220)
    return () => window.clearTimeout(计时)
  }, [结果外侧开, 结果区已装载])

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

  // 「更多」面板：点外面或按 Esc 关闭；底栏不再有更多图标，由右键打开
  useEffect(() => {
    if (!更多开) return
    const 按外 = (事件: PointerEvent) => {
      const 目标 = 事件.target
      if (!(目标 instanceof Element)) return
      if (目标.closest('#x-页面更多板')) return
      if (目标.closest('.x-页面坞钮, .x-灵宠工具钮')) {
        设更多开(false)
        return
      }
      if (!目标.closest('.x-页面坞')) 设更多开(false)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设更多开(false)
    }
    const 改变尺寸 = () => 设更多开(false)
    document.addEventListener('pointerdown', 按外, true)
    document.addEventListener('keydown', 按键)
    window.addEventListener('resize', 改变尺寸)
    return () => {
      document.removeEventListener('pointerdown', 按外, true)
      document.removeEventListener('keydown', 按键)
      window.removeEventListener('resize', 改变尺寸)
    }
  }, [更多开])
  useEffect(() => {
    if (!页面坞开) 设更多开(false)
  }, [页面坞开])

  return (
    <>
      {左栏窄开 ? (
        <button
          type="button"
          className="x-神识窄遮罩"
          aria-label="关闭会话列表"
          tabIndex={-1}
          data-不拖窗口="是"
          onClick={() => 设神识展开(false)}
        />
      ) : null}
      {左栏窄 && !左栏显 && !设置开 ? (
        <button
          ref={左栏开钮}
          type="button"
          className="x-左栏开"
          aria-label="打开会话列表"
          title="打开会话列表"
          data-不拖窗口="是"
          onClick={() => 设神识展开(true)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
      ) : null}
      <div
        className="x-壳"
        data-面={面}
        data-导航收="否"
        data-导航窄="否"
        data-专注={专注模式 ? '是' : '否'}
        data-页面坞="是"
        data-页面坞开={页面坞开 ? '是' : '否'}
        data-程序焦点={程序焦点 ? '是' : '否'}
        data-左栏={左栏窄 ? '窄' : '宽'}
        data-外右={结果外侧开 && 外侧宽.右 > 0 ? '是' : '否'}
        style={结果外侧开 ? { width: 'calc(100% - var(--x-外侧右))' } : { width: '100%' }}
      >
      {/* 常驻标题栏：顶部留白只承担拖动与窗口按钮，不再用右键弹层 */}
      <div className="x-拖拽带" aria-hidden="true" />
      <div className="x-窗口控制" role="group" aria-label="窗口控制">
        <button
          type="button"
          className="x-窗口控制钮 x-窗口控制钮-最小化"
          aria-label="最小化"
          title="最小化"
          onClick={() => 执行窗口命令('最小化')}
        >
          <span className="x-窗口控制图 x-窗口控制图-最小化" aria-hidden="true" />
        </button>
        <button
          type="button"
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
          className="x-窗口控制钮 x-窗口控制钮-关闭"
          aria-label="关闭"
          title="关闭"
          onClick={() => 执行窗口命令('关闭')}
        >
          <span className="x-窗口控制图 x-窗口控制图-关闭" aria-hidden="true" />
        </button>
      </div>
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

      {左栏显 ? (
      <aside className="x-左栏" aria-label="会话与导航" data-窄={左栏窄 ? '是' : '否'} data-开={左栏窄开 ? '是' : '否'}>
        <div className="x-左栏搜索">
          <全局搜索 on打开={打开全局目标} on开变化={设搜索开} />
        </div>
        <div className="x-左栏列表" ref={设神识列表宿主} />
        <footer className="x-左栏脚">
          <button
            type="button"
            className="x-左栏脚钮"
            data-开={专注模式 ? '是' : '否'}
            aria-pressed={专注模式}
            title={专注模式 ? '退出专注模式' : '专注模式：收起底栏与工具面板'}
            onClick={() => {
              if (!专注模式) {
                设队列开(false)
                设搜索开(false)
                设导航设置开(false)
                设结果展开(false)
              }
              设专注模式((旧) => !旧)
            }}
          >
            <导航图形 名="专注" />
            <span>专注</span>
          </button>
          <button type="button" className="x-左栏脚钮" onClick={() => 打开设置()} title="设置">
            <导航图形 名="设置" />
            <span>设置</span>
          </button>
        </footer>
      </aside>
      ) : null}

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
            <对话面稳定
              on去设置模型={(id) => 打开设置(id)}
              on去设置页={打开设置页}
              模型刷新键={模型刷新键}
              初会话={初会话}
              自动朗读={自动朗读}
              on去任务页={() => 显示工作台('运行记录')}
              on打开编排画布={(定义id, 运行id) => 显示工作台('编排', 定义id, 运行id)}
              on打开收件箱={() => 显示工作台('消息')}
              on当前会话={(id) => {
                if (id && id !== 初会话) 设初会话(id)
              }}
              神识展开={左栏显}
              神识列表宿主={神识列表宿主}
              结果区宿主={结果区宿主}
              on结果展开={设结果展开}
              on结果区浏览器激活={设结果区浏览器开}
              导航收起={导航收起}
              on切换导航={() => 设导航收起((旧) => !旧)}
              on关闭会话抽屉={() => 设神识展开(false)}
              顶栏对话宿主={顶栏对话宿主}
              任务队列数={队列.运行中.length + 队列.排队.length}
              任务队列开={队列开}
              on打开任务队列={() => 设队列开((旧) => !旧)}
            />
          ) : 项 === 'Agent' ? (
            <Agent页
              on打开工作台={() => 显示工作台('运行记录')}
              on打开进化={() => 切面('进化')}
              on打开设置={() => 打开设置('')}
            />
          ) : 项 === 'Agents' ? (
            <Agents页
              初始页签={Agents定位?.页签 || '角色'}
              页签键={Agents定位?.键}
              初始词={Agents定位?.词}
              on打开会话={打开会话}
              on打开能力={(词) => {
                设能力页签('客卿')
                设能力定位({ 词: 词 || '', 键: Date.now() })
                切面('能力')
              }}
              on打开工作台={() => 显示工作台('运行记录')}
              on打开维护={() => 切面('Agent')}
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
          aria-label="工作区页面；右键打开更多"
          onContextMenu={打开更多}
        >
          <div className="x-页面坞内">
            {工作区显示.filter((键) => 键 !== '结果' && 键 !== '更多').map((键) => {
              if (键 === '灵宠') {
                return (
                  <灵宠工具
                    key={键}
                    on坞按下={开始坞长按}
                    拖动中={拖动坞键 === 键}
                    拖后点击={拖后点击}
                  />
                )
              }
              const 页键 = 键 as 工作区键
              const 是设置 = 页键 === '设置'
              const 选中 = 是设置 ? false : 页键 === '对话' ? 面 === '对话' : 面 === 页键
              const 提示 =
                页键 === '对话' ? (面 === '对话' ? '对话（再次点击查看会话）' : '回到对话主页') :
                是设置 ? '设置' :
                `${面 === 页键 ? '收回并回到对话主页' : '切换到'}${取导航显示名(页键)}`
              return (
                <button
                  key={键}
                  type="button"
                  ref={页键 === '对话' ? 对话坞钮 : undefined}
                  className="x-页面坞钮"
                  data-面={页键}
                  data-坞键={键}
                  data-选={选中 ? '是' : '否'}
                  data-拖={拖动坞键 === 键 ? '是' : '否'}
                  aria-current={选中 && !是设置 ? 'page' : undefined}
                  aria-label={取导航显示名(页键)}
                  onPointerDown={(事件) => 开始坞长按(事件, 键)}
                  onClick={(事件) => {
                    if (拖后点击(事件)) return
                    if (页键 === '对话') 切换对话()
                    else if (是设置) 打开设置()
                    else 点工作区(页键 as 面)
                  }}
                >
                  <span className="x-坞图" aria-hidden="true">
                    <导航图形 名={页键} />
                  </span>
                  <span className="x-页面坞名">{取导航显示名(页键)}</span>
                  <span className="x-坞提示" aria-hidden="true">{提示} · 可拖动</span>
                </button>
              )
            })}
          </div>
        </nav>
      ) : null}

      {更多开 ? (
        <div
          id="x-页面更多板"
          className="x-页面坞更多板"
          role="dialog"
          aria-label="页面与底栏设置"
          style={{ left: 更多位置.left, bottom: 更多位置.bottom }}
        >
          <div className="x-更多头">
            <span>页面</span>
            <span>固定到底栏</span>
          </div>
          <div className="x-更多列表" role="group" aria-label="选择底栏入口">
            {工作区全部.filter((项) => 项 !== '结果').map((项) => {
              const 固定 = 工作区显示.includes(项)
              const 当前 = 项 === '设置' ? false : 面 === 项
              const 锁 = 项 === '对话'
              return (
                <div key={项} className="x-更多行" data-当前={当前 ? '是' : '否'}>
                  <button
                    type="button"
                    className="x-更多入口"
                    onClick={() => 从更多进入(项)}
                    title={当前 ? `当前：${取导航显示名(项)}` : `打开${取导航显示名(项)}`}
                  >
                    <span className="x-更多图" aria-hidden="true">
                      <导航图形 名={项} />
                    </span>
                    <span className="x-更多名">{取导航显示名(项)}</span>
                    {当前 ? <span className="x-更多当前">当前</span> : null}
                  </button>
                  <button
                    type="button"
                    className="x-更多固定"
                    data-固定={固定 ? '是' : '否'}
                    data-锁={锁 ? '是' : '否'}
                    disabled={锁}
                    aria-pressed={固定}
                    aria-label={`${固定 ? '从底栏移除' : '固定到底栏'}：${取导航显示名(项)}`}
                    title={锁 ? '对话固定在底栏' : 固定 ? '从底栏移除' : '固定到底栏'}
                    onClick={() => 切换工作区固定(项)}
                  >
                    {固定 ? (
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3 8.4 6.4 12 13 4.6" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                        <path d="M8 3v10M3 8h10" />
                      </svg>
                    )}
                  </button>
                </div>
              )
            })}
          </div>
          <div className="x-更多脚">
            <button
              type="button"
              className="x-更多浮窗"
              disabled={面 !== '对话' && !可浮页面.has(面)}
              title={面 === '对话' || 可浮页面.has(面) ? '把当前页放进独立小窗' : '这个页面不支持独立浮窗'}
              onClick={() => {
                设更多开(false)
                浮窗标签(面)
              }}
            >
              当前页开浮窗
            </button>
            <span>拖动底栏图标可调整顺序</span>
          </div>
        </div>
      ) : null}

      {页面坞开 && !设置开 && !(结果窄窗 && 结果外侧开) ? (
        <button
          type="button"
          ref={结果坞钮}
          className="x-工具浮钮"
          data-开={结果外侧开 ? '是' : '否'}
          aria-label="工具"
          aria-pressed={结果外侧开}
          onPointerEnter={预装结果}
          onFocus={预装结果}
          onClick={() => {
            设更多开(false)
            切换结果()
          }}
        >
          <工具图形 />
        </button>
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
      {结果窄窗 ? (
        <button
          type="button"
          className="x-结果窄遮罩"
          aria-label="关闭工具面板"
          tabIndex={-1}
          data-不拖窗口="是"
          onClick={() => 设结果展开(false)}
        />
      ) : null}
      {结果区已装载 ? (
        <aside
          className="x-外侧面板 x-结果外侧"
          aria-label="工具"
          aria-hidden={结果外侧开 ? undefined : true}
          data-开={结果外侧开 ? '是' : '否'}
          data-关={结果外侧开 ? '否' : '是'}
          data-隐={结果区已隐藏 ? '是' : '否'}
          data-窄={结果窄窗 ? '是' : '否'}
          style={结果外侧开 ? undefined : ({ ['--x-外侧右']: `${结果最后宽.current || 0}px` } as CSSProperties)}
        >
          <div
            className="x-结果外侧拉手"
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整工具面板宽度"
            onPointerDown={拉结果宽}
          />
          <div className="x-结果外侧挂载" ref={设结果区宿主} />
        </aside>
      ) : null}
      </div>
      {/* 焦点外框盖在整窗最上层，左右外侧面板展开时一起包住 */}
      <div className="x-窗口外框" data-焦点={程序焦点 ? '是' : '否'} aria-hidden="true" />
    </>
  )
}

export default 新壳应用

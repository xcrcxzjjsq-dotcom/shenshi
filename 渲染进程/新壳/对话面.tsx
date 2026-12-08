import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type CSSProperties
} from 'react'
import { createPortal } from 'react-dom'
import { 桥 } from '../接口/桥接'
import { 确认 } from '../组件/确认框'
import { 提示 } from '../组件/提示框'
import type {
  会话,
  消息,
  聊天事件,
  任务运行记录,
  任务产物总览项,
  任务模板,
  专家团信息,
  对话队列状态,
  附件内容,
  项目,
  技能信息,
  连接器信息,
  AI权限,
  推理行
} from '../../共享/类型'
import { use全局队列 } from './队列状态'
import { 错误文本 } from './反馈'
import { 额度胶囊 } from './额度胶囊'
import { 载入占位 } from './状态块'
const 结果区 = lazy(() => import('./结果区').then((模块) => ({ default: 模块.结果区 })))
import { 神识标识 } from './神识标识'
import { 播放提示音 } from './音频'
import { 编码录音Wav, 音频对象地址, 释放音频地址 } from './音频'
import { Composer } from './对话输入'
import type { 中枢概览 } from '../../共享/模型中枢'
import {
  本地键,
  读本地,
  写本地,
  读本地对象,
  写本地对象,
  取时间,
  秒,
  多久前,
  字节大小,
  复制到剪贴板,
  工作区图标们,
  工作区颜色们,
  取工作区图标
} from './壳工具'
import {
  注册快速发送器,
  注册新建会话器,
  消费待新会话,
  取快速待发文本,
  清空快速待发文本
} from './快速通道'
import { 会话抽屉 } from './对话面-会话抽屉'
import { ChatPanel, type 工具项 } from './对话消息'

/**
 * 对话主界面：会话列表、消息流、输入框、工具卡、审批条与上下文用量。
 * 从应用壳拆出，壳层只负责导航、设置抽屉与全局搜索。
 */

/** 输入与附件上限，和壳层的其余常量一样固定在这里 */
const 最大输入字数 = 20000
const 最大附件数 = 10
interface 流状态 {
  文本: string
  思考: string
  工具: 工具项[]
  /** 本轮路由/折叠/缓存/级联的可见说明，最多留 6 条 */
  推理: 推理行[]
}

interface 团队进度项 {
  名称: string
  摘要: string
  阶段: '成员' | '团长'
  角色?: '成员' | '替补' | '团长'
  成功?: boolean
  耗时ms?: number
}

/** 某个会话正在流式输出时的界面现场：切走再切回来要原样恢复，不同会话之间绝不能互相串 */
interface 会话现场 {
  流: 流状态
  工具: 工具项[]
  团队进度: 团队进度项[]
  团队说明: string
}

const 空流状态: 流状态 = { 文本: '', 思考: '', 工具: [], 推理: [] }

const 空现场 = (): 会话现场 => ({ 流: 空流状态, 工具: [], 团队进度: [], 团队说明: '' })

/** 复制现场，避免后台会话与当前视图共用同一组可变对象 */
function 复制现场(现场: 会话现场): 会话现场 {
  return {
    流: { ...现场.流, 工具: [...现场.流.工具], 推理: [...现场.流.推理] },
    工具: 现场.工具.map((项) => ({ ...项 })),
    团队进度: 现场.团队进度.map((项) => ({ ...项 })),
    团队说明: 现场.团队说明
  }
}

/** 对话三卡：结果区改为右侧外扩工作区，主区保留主聊、思考、执行三张可自由编排的卡片 */
type 对话卡键 = '主聊' | '思考' | '执行'
interface 对话卡框 {
  x: number
  y: number
  w: number
  h: number
  z: number
}
type 对话卡布局 = Record<对话卡键, 对话卡框>
const 默认对话卡布局: 对话卡布局 = {
  主聊: { x: 0, y: 0, w: 0.62, h: 1, z: 1 },
  思考: { x: 0.62, y: 0, w: 0.38, h: 0.38, z: 2 },
  执行: { x: 0.62, y: 0.38, w: 0.38, h: 0.62, z: 3 }
}
const 卡键表: 对话卡键[] = ['主聊', '思考', '执行']

function 取卡布局(值: unknown): 对话卡布局 {
  if (!值 || typeof 值 !== 'object') return 默认对话卡布局
  const 源 = 值 as Partial<Record<对话卡键, Partial<对话卡框>>>
  const 结果 = { ...默认对话卡布局 }
  for (const 键 of 卡键表) {
    const 项 = 源[键]
    if (!项 || typeof 项 !== 'object') continue
    const 数 = (值: unknown, 回退: number) => (typeof 值 === 'number' && Number.isFinite(值) ? 值 : 回退)
    结果[键] = {
      x: Math.min(1, Math.max(0, 数(项.x, 默认对话卡布局[键].x))),
      y: Math.min(1, Math.max(0, 数(项.y, 默认对话卡布局[键].y))),
      w: Math.min(1, Math.max(0.18, 数(项.w, 默认对话卡布局[键].w))),
      h: Math.min(1, Math.max(0.16, 数(项.h, 默认对话卡布局[键].h))),
      z: Math.max(1, 数(项.z, 默认对话卡布局[键].z))
    }
  }
  return 结果
}

function 附件署名(附件: 附件内容[]): string {
  return 附件.map((项) => `${项.name}（${字节大小(项.size)}）`).join('、')
}

/** F10：首次使用引导的三步指引；localStorage 标记 shenshi_onboarded 后不再出现 */
const 引导步骤 = [
  { 题: '① 选一个模型', 文: '打开「设置 → 模型」，添加并选中一个可用模型；模型不可用时，神识无法回复你。' },
  { 题: '② 建一个工作区', 文: '在左侧会话列表点「新建工作区」，选一个文件夹作为工作目录，对话产出的文件都会保存到这里。' },
  { 题: '③ 发出第一条消息', 文: '回到对话，输入一句话按 Enter 发送；右侧工作区会同步展示任务进度与产物。' }
]

/* ============================== 对话 ============================== */

export function 对话面(属性: {
  on去设置模型: (id?: string) => void
  on去设置页?: (页: string) => void
  模型刷新键: number
  初会话?: string
  自动朗读?: boolean
  on去任务页?: () => void
  on打开收件箱: () => void
  on当前会话?: (id: string) => void
  神识展开: boolean
  神识列表宿主: HTMLDivElement | null
  结果区宿主: HTMLDivElement | null
  on结果展开: (开: boolean) => void
  /** 左侧导航是否收起；与右侧工作区共用同一种「一颗按钮两头用」的交互 */
  导航收起: boolean
  on切换导航: () => void
  on关闭会话抽屉: () => void
  顶栏对话宿主: HTMLDivElement | null
  任务队列数?: number
  任务队列开?: boolean
  on打开任务队列?: () => void
}) {
  const [会话列表, 设会话列表] = useState<会话[]>([])
  const [会话载入, 设会话载入] = useState(true)
  const [会话读取错误, 设会话读取错误] = useState('')
  const 会话请求序号 = useRef(0)
  const [当前, 设当前] = useState(属性.初会话 || '')
  const [消息们, 设消息们] = useState<消息[]>([])
  /** 首屏只取最近一段，长会话不再整表读入；值为本会话已向库里请求的条数 */
  const [消息载入条数, 设消息载入条数] = useState(300)
  /** 会话在库里的真实总条数；大于已载入条数时说明前面还有更早的消息 */
  const [会话消息总数, 设会话消息总数] = useState(0)
  /** 对话里是否展示工具调用与思考片段：由设置项驱动，设置保存后即时生效 */
  const [显示工具调用, 设显示工具调用] = useState(true)
  const [显示思考过程, 设显示思考过程] = useState(true)
  const [显示跟进推荐, 设显示跟进推荐] = useState(true)
  const [显示区块导航, 设显示区块导航] = useState(true)
  useEffect(() => {
    const 读显示设置 = () => {
      void 桥.设置
        .读取()
        .then((项) => {
          设显示工具调用(项.自有网关.常规.聊天显示工具调用 !== false)
          设显示思考过程(项.自有网关.常规.聊天显示思考 !== false)
          设显示跟进推荐(项.自有网关.常规.聊天显示跟进推荐 !== false)
          设显示区块导航(项.自有网关.常规.聊天显示区块导航 !== false)
        })
        .catch(() => {})
    }
    读显示设置()
    window.addEventListener('focus', 读显示设置)
    window.addEventListener('神识:设置已保存', 读显示设置)
    return () => {
      window.removeEventListener('focus', 读显示设置)
      window.removeEventListener('神识:设置已保存', 读显示设置)
    }
  }, [])
  const [草稿, 设草稿] = useState('')
  const [附件们, 设附件们] = useState<附件内容[]>([])
  const [流, 设流] = useState<流状态>(空流状态)
  /** 各会话的流式现场（文本/思考/工具/专家团），切换会话时保存与恢复，避免把上一轮内容画到新会话 */
  const 现场缓存 = useRef(new Map<string, 会话现场>())
  /** 切走但仍在生成的会话继续累积增量和工具进度，切回时不会只看到切走前那一段 */
  const 后台现场 = useRef(new Map<string, 会话现场>())
  const 现场快照 = useRef<会话现场>(空现场())
  const 取后台现场 = (会话id: string): 会话现场 => {
    const 已有 = 后台现场.current.get(会话id)
    if (已有) return 已有
    const 新 = 复制现场(空现场())
    后台现场.current.set(会话id, 新)
    return 新
  }
  const 前会话 = useRef(当前)
  /**
   * 增量先入缓冲区，按帧合并成一次状态更新。
   * 模型每秒可能吐几十上百个增量，逐条 setState 会让整个对话面每秒重渲染几十次。
   */
  const 增缓冲 = useRef<{ 文本: string; 思考: string; 推理: 推理行[]; 帧: number }>({
    文本: '',
    思考: '',
    推理: [],
    帧: 0
  })

  const 冲出增量 = (): void => {
    const 缓 = 增缓冲.current
    缓.帧 = 0
    const 文本 = 缓.文本
    const 思考 = 缓.思考
    const 推理 = 缓.推理
    if (!文本 && !思考 && !推理.length) return
    缓.文本 = ''
    缓.思考 = ''
    缓.推理 = []
    设流((旧) => ({
      ...旧,
      文本: 文本 ? 旧.文本 + 文本 : 旧.文本,
      思考: 思考 ? 旧.思考 + 思考 : 旧.思考,
      推理: 推理.length ? [...旧.推理, ...推理].slice(-6) : 旧.推理
    }))
  }

  const 排增量 = (): void => {
    const 缓 = 增缓冲.current
    if (缓.帧) return
    缓.帧 = window.requestAnimationFrame(冲出增量)
  }
  const [忙集合, 设忙集合] = useState<Set<string>>(() => new Set())
  const 忙 = Boolean(当前 && 忙集合.has(当前))
  const 忙引用 = useRef(false)
  const 当前引用 = useRef('')
  const [聊天错误, 设聊天错误原始] = useState('')
  /** 所有挂起的错误相关计时器（过渡 + 自动清除），统一管理避免旧定时器误清新错误 */
  const 错误计时们 = useRef<Set<number>>(new Set())
  const 设聊天错误 = (消息: string) => {
    错误计时们.current.forEach((id) => window.clearTimeout(id))
    错误计时们.current.clear()
    设聊天错误原始(消息)
  }
  /** U2：错误提示前的"正在连接模型…"过渡态与计时器 */
  const 设聊天错误带过渡 = (消息: string) => {
    设聊天错误('正在连接模型…')
    const id = window.setTimeout(() => {
      错误计时们.current.delete(id)
      设聊天错误(消息)
    }, 500)
    错误计时们.current.add(id)
  }
  const 清聊天错误计时 = () => {
    错误计时们.current.forEach((id) => window.clearTimeout(id))
    错误计时们.current.clear()
  }
  /** 自动清除错误条（毫秒后清空），登记到计时器集合避免误清新错误 */
  const 自动清错误 = (毫秒: number) => {
    const id = window.setTimeout(() => { 错误计时们.current.delete(id); 设聊天错误('') }, 毫秒)
    错误计时们.current.add(id)
  }
  const [工具复制, 设工具复制] = useState('')
  const [工具记录, 设工具记录] = useState<工具项[]>([])
  /** 结构化提问（ask_user_question 工具）弹窗 */
  const [待提问, 设待提问] = useState<{
    id: string
    question: string
    options: string[]
    allow_custom: boolean
    multiple: boolean
    default_text?: string
    会话id: string
  } | null>(null)
  const [提问选中集, 设提问选中集] = useState<Set<string>>(new Set())
  const [提问单选, 设提问单选] = useState('')
  const [提问自定义, 设提问自定义] = useState('')
  const [划词, 设划词] = useState<{ x: number; y: number; 文本: string } | null>(null)
  const [划词开, 设划词开] = useState(true)
  const [划词动作, 设划词动作] = useState<string[]>(['解释', '翻译', '总结', '改写', '追问', '复制'])
  const [划词处理, 设划词处理] = useState<'填输入框' | '直接发送'>('填输入框')
  const [划词上限, 设划词上限] = useState(4000)
  const [跟进方式, 设跟进方式] = useState<'引导' | '队列'>('队列')
  const 待发队列 = useRef<Record<string, Array<{ 会话id: string; 文本: string; 附件: 附件内容[]; 团队id?: string }>>>({})
  /** 发送成功后待清理的草稿会话id与附件（失败时恢复，避免用户输入丢失） */
  const 待清草稿会话id = useRef<string | null>(null)
  const 待清附件们 = useRef<附件内容[]>([])
  const 选目录中 = useRef(false)
  const 发送引用 = useRef<((传入?: { 会话id?: string; 文本: string; 附件: 附件内容[]; 团队id?: string }) => Promise<void>) | null>(null)
  const [队列数, 设队列数] = useState(0)
  const [队列恢复提示, 设队列恢复提示] = useState('')
  const [全局队列, 设全局队列] = use全局队列()
  const [任务目录, 设任务目录] = useState('')
  const [任务目录提示, 设任务目录提示] = useState('')
  const [执行模式, 设执行模式] = useState<'自动' | '规划' | '问答'>('自动')
  const [任务步, 设任务步] = useState<任务运行记录 | null>(null)
  const [任务总览, 设任务总览] = useState<任务运行记录[]>([])
  const [任务产物, 设任务产物] = useState<任务产物总览项[]>([])
  const [思考卡开, 设思考卡开] = useState(false)
  const [执行卡开, 设执行卡开] = useState(false)
  const [卡布局, 设卡布局] = useState<对话卡布局>(() => 取卡布局(读本地对象<对话卡布局>(本地键.四卡布局)))
  const [拖卡, 设拖卡] = useState<对话卡键 | ''>('')
  const 卡台 = useRef<HTMLDivElement | null>(null)
  const 卡拖动 = useRef<{
    键: 对话卡键
    模式: '移' | '缩'
    起点x: number
    起点y: number
    框: 对话卡框
    台宽: number
    台高: number
  } | null>(null)
  const [已载会话, 设已载会话] = useState('')
  const [消息读取错误, 设消息读取错误] = useState('')
  const 任务已打开 = useRef('')
  const 待看新任务 = useRef(false)
  const 跟随底 = useRef(true)
  const 恢复锁 = useRef(false)
  const 待恢复滚动 = useRef<number | null>(null)
  const [任务展开, 设任务展开] = useState(false)
  const [归档会话, 设归档会话] = useState<会话[]>([])
  const [归档开, 设归档开] = useState(false)
  const [批量, 设批量] = useState(false)
  const [选中任务, 设选中任务] = useState<Set<string>>(() => new Set())
  const [任务菜单, 设任务菜单] = useState<{ id: string; x: number; y: number } | null>(null)
  // 项目（工作项目）行右键菜单与重命名
  const [项目菜单, 设项目菜单] = useState<{ id: string; x: number; y: number } | null>(null)
  const [改名项目, 设改名项目] = useState<{ id: string; 值: string } | null>(null)
  const [标题菜单开, 设标题菜单开] = useState(false)
  const [改名任务, 设改名任务] = useState<{ id: string; 值: string } | null>(null)
  const [删除任务们, 设删除任务们] = useState<string[]>([])
  const [保存中, 设保存中] = useState(false)
  const [任务模板们, 设任务模板们] = useState<任务模板[]>([])
  const [项目们, 设项目们] = useState<项目[]>([])
  const [工作区弹窗, 设工作区弹窗] = useState<{ 名: string; 文件夹: string; 图标: string; 颜色: string; 索引: boolean } | null>(null)
  const [工作区创建中, 设工作区创建中] = useState(false)
  const [技能们, 设技能们] = useState<技能信息[]>([])
  const [连接器们, 设连接器们] = useState<连接器信息[]>([])
  const [会话权限, 设会话权限] = useState<AI权限>('标准')
  const [专家团队, 设专家团队] = useState<专家团信息[]>([])
  const [召集团队, 设召集团队] = useState('')
  const [团队进度, 设团队进度] = useState<团队进度项[]>([])
  const [团队说明, 设团队说明] = useState('')
  const 任务刷新中 = useRef(false)
  const 任务待刷新 = useRef(false)
  const 批量前展开 = useRef(false)
  const 输入引用 = useRef<HTMLTextAreaElement | null>(null)
  const 历史游标 = useRef(-1)
  const 历史底稿 = useRef('')
  const [任务步展开, 设任务步展开] = useState(false)
  const [模型库, 设模型库] = useState<中枢概览 | null>(null)
  const 底 = useRef<HTMLDivElement | null>(null)
  const [录音中, 设录音中] = useState(false)
  const [语音提示, 设语音提示] = useState('')
  const [复制了, 设复制了] = useState('')
  const [编辑消息, 设编辑消息] = useState<{ id: string; 值: string } | null>(null)
  /** F10：首次使用引导；localStorage 标记 shenshi_onboarded 后不再出现 */
  const [引导步, 设引导步] = useState(0)
  const [引导已完, 设引导已完] = useState(() => {
    try {
      return window.localStorage.getItem('shenshi_onboarded') === '1'
    } catch {
      return true
    }
  })
  const [语音失败, 设语音失败] = useState<{ 音频: string; 时长毫秒: number } | null>(null)
  const [, 设自动朗读] = useState(false)
  const [朗读中, 设朗读中] = useState(false)
  const 朗读音频 = useRef<HTMLAudioElement | null>(null)
  const 自动朗读参考 = useRef(false)
  const 录音会话 = useRef<{
    上下文: AudioContext
    流: MediaStream
    源: MediaStreamAudioSourceNode
    处理: ScriptProcessorNode
    增益: GainNode
    块: Float32Array[]
  } | null>(null)

  useEffect(() => {
    忙引用.current = 忙
  }, [忙])

  useEffect(() => {
    // 自动标题在主进程生成后广播 会话:更新，此前无人订阅，侧栏标题会一直停在旧名。
    const 停 = 桥.事件.会话更新(() => {
      void 拉会话()
    })
    return 停
  }, [])

  useEffect(() => {
    // 任务域调度发布新任务后广播 任务域:事件；转成页面内事件，让悬赏面刷新角标/列表。
    const 停 = 桥.事件.任务域(() => {
      window.dispatchEvent(new CustomEvent('神识:任务域更新'))
    })
    return 停
  }, [])

  useEffect(() => {
    当前引用.current = 当前
    属性.on当前会话?.(当前)
    设标题菜单开(false)
    历史游标.current = -1
    历史底稿.current = ''
    if (待提问 && 待提问.会话id !== 当前) {
      void 桥.结构化提问取消(待提问.id).catch(() => {})
      设待提问(null)
    }
    if (!当前) {
      设已载会话('')
      return
    }
    设草稿(读本地(`${本地键.草稿}${当前}`))
    设附件们([])
    清聊天错误计时()
    设聊天错误('')
    设已载会话('')
    const 存滚动 = 读本地(`${本地键.滚动}${当前}`)
    待恢复滚动.current = 存滚动 ? Number(存滚动) : null
    跟随底.current = !存滚动
    恢复锁.current = false
    待看新任务.current = false
    任务已打开.current = ''
  }, [当前])

  useEffect(() => () => 属性.on结果展开(false), [])

  /** 划词文字菜单：右键打开后，点击空白、滚动或按 Esc 都关掉，避免浮层悬在界面上 */
  useEffect(() => {
    if (!划词) return
    const 关 = () => 设划词(null)
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 关()
    }
    window.addEventListener('pointerdown', 关)
    window.addEventListener('keydown', 按键)
    window.addEventListener('scroll', 关, true)
    return () => {
      window.removeEventListener('pointerdown', 关)
      window.removeEventListener('keydown', 按键)
      window.removeEventListener('scroll', 关, true)
    }
  }, [划词])

  // 导航栏「浏览器」已改成顶栏标签页，不再占用右侧工作区

  useEffect(() => {
    let 取消 = false
    // 队列订阅与初始读取已由 use全局队列 的单例统一负责；这里只做一次恢复。
    void 桥.队列.恢复()
      .then((结果) => {
        if (取消) return
        if (结果.状态) 设全局队列(结果.状态)
        if (结果.恢复数 > 0) {
          设队列恢复提示(结果.message)
          window.setTimeout(() => 设队列恢复提示(''), 5200)
        } else if (!结果.ok) {
          设队列恢复提示(结果.message)
          window.setTimeout(() => 设队列恢复提示(''), 5200)
        }
      })
      .catch(() => {})
    return () => {
      取消 = true
    }
  }, [设全局队列])

  useEffect(() => {
    if (typeof 属性.自动朗读 !== 'boolean') return
    设自动朗读(属性.自动朗读)
    自动朗读参考.current = 属性.自动朗读
  }, [属性.自动朗读])

  useEffect(() => {
    try {
      const 动效值 = window.localStorage.getItem('x-动态效果')
      const 系统省 = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      const 省 = 动效值 === '省电' || (动效值 !== '始终开启' && 系统省)
      document.documentElement.dataset.动效 = 省 ? '省' : '全'
    } catch {
      document.documentElement.dataset.动效 = '全'
    }
    void 桥.设置.读取()
      .then((值) => {
        设划词开(Boolean(值.自有网关?.常规?.AI划词工具栏))
        const 动作 = 值.自有网关?.常规?.AI划词动作
        if (Array.isArray(动作) && 动作.length) 设划词动作(动作.map(String))
        设划词处理(值.自有网关?.常规?.AI划词处理 === '直接发送' ? '直接发送' : '填输入框')
        设划词上限(Math.max(200, Number(值.自有网关?.常规?.AI划词字数上限) || 4000))
        设跟进方式(值.自有网关?.常规?.多条消息跟进 === '引导' ? '引导' : '队列')
        const 开 = Boolean(值.自有网关?.语音?.朗读响应)
        设自动朗读(开)
        自动朗读参考.current = 开      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const 刷新专家团 = () => {
      void 桥.专家团.列表()
        .then((列表) => 设专家团队(列表.filter((项) => 项.启用)))
        .catch(() => {})
    }
    刷新专家团()
    window.addEventListener('focus', 刷新专家团)
    return () => window.removeEventListener('focus', 刷新专家团)
  }, [])

  useEffect(() => {
    if (召集团队 && !专家团队.some((项) => 项.id === 召集团队)) 设召集团队('')
  }, [专家团队, 召集团队])

  const 拉会话 = async (显示载入 = false) => {
    const 序 = 会话请求序号.current + 1
    会话请求序号.current = 序
    if (显示载入) 设会话载入(true)
    设会话读取错误('')
    try {
      const 列表 = await 桥.会话.列表()
      if (会话请求序号.current !== 序) return
      const 活跃 = 列表.filter((项) => !项.archived)
      设会话列表(活跃)
      设归档会话(列表.filter((项) => 项.archived))
      if (!当前引用.current && 活跃.length) 设当前(活跃[0].id)
      if (当前引用.current && !活跃.some((项) => 项.id === 当前引用.current)) {
        设当前(活跃[0]?.id || '')
      }
    } catch (错误) {
      // 列表刷新失败不应把「置顶/归档/改名」本身判成失败；保留旧列表并给出可重试的错误。
      if (会话请求序号.current === 序) 设会话读取错误(错误文本(错误))
    } finally {
      if (会话请求序号.current === 序) 设会话载入(false)
    }
  }

  const 概览时刻 = useRef(0)
  // 挂载与窗口 focus 都会触发概览；1.5 秒内只发一次，避免重复请求
  const 刷新模型概览 = () => {
    const 现在 = Date.now()
    if (现在 - 概览时刻.current < 1500) return
    概览时刻.current = 现在
    void 桥.模型中枢.概览().then(设模型库).catch(() => undefined)
  }

  useEffect(() => {
    void 拉会话(true)
    void 刷新模型概览()
    void 桥.项目.列表().then(设项目们).catch(() => 设项目们([]))
    void 桥.任务.模板().then(设任务模板们).catch(() => 设任务模板们([]))
    void 桥.任务.列表(120).then(设任务总览).catch(() => 设任务总览([]))
    void 桥.技能.列表().then((列表) => 设技能们(列表.filter((项) => 项.enabled))).catch(() => 设技能们([]))
    void 桥.连接器.列表().then(设连接器们).catch(() => 设连接器们([]))
    void 桥.任务.产物总览(200).then(设任务产物).catch(() => {})
  }, [属性.模型刷新键])

  useEffect(() => {
    const 刷新模型 = () => {
      刷新模型概览()
    }
    window.addEventListener('focus', 刷新模型)
    return () => window.removeEventListener('focus', 刷新模型)
  }, [])

  // 队列面板/工作台在对话页内部切换会话时，父级只更新 初会话；这里跟随切换，
  // 否则已经停留在对话页时点击队列项不会真正跳转。
  useEffect(() => {
    const 目标 = 属性.初会话
    if (!目标 || 目标 === 当前引用.current) return
    设当前(目标)
  }, [属性.初会话])

  const 切换模型 = async (id: string) => {
    if (忙) return
    try {
      const 概览 = await 桥.模型中枢.设为当前(id)
      设模型库(概览)
      设聊天错误('')
    } catch (原因) {
      设聊天错误(错误文本(原因))
    }
  }

  const 载入消息 = async (会话id: string, 条数 = 消息载入条数) => {
    设消息读取错误('')
    设已载会话('')
    try {
      const [列表, 总数] = await Promise.all([
        桥.消息.列表(会话id, 条数),
        桥.消息.总数(会话id).catch(() => 0)
      ])
      if (当前引用.current !== 会话id) return
      // 合并乐观消息：DB 列表不含 本地_ 前缀的乐观 id 时保留，避免整表替换抹掉刚追加的用户消息
      const 乐观保留 = 消息们.length > 0
        ? 消息们.filter((项) => 项.id.startsWith('本地_') && !列表.some((db) => db.id === 项.id))
        : []
      设消息们([...乐观保留, ...列表])
      设会话消息总数(Number(总数) || 列表.length)
      设消息载入条数(条数)
      设已载会话(会话id)
    } catch (错误) {
      if (当前引用.current !== 会话id) return
      设消息们([])
      设会话消息总数(0)
      设已载会话(会话id)
      设消息读取错误(错误文本(错误))
    }
  }

  /** 「载入更早」：库里的还没取完就先扩大请求条数，否则交给面板只放开本地已取的部分 */
  const 取更早消息 = () => {
    if (!当前) return
    const 下一次 = Math.min(会话消息总数 || 消息载入条数 + 300, 消息载入条数 + 300)
    if (下一次 <= 消息载入条数) return
    void 载入消息(当前, 下一次)
  }

  // 现场快照始终跟上最新状态，切会话时才有东西可存
  useEffect(() => {
    现场快照.current = { 流, 工具: 工具记录, 团队进度, 团队说明 }
  }, [流, 工具记录, 团队进度, 团队说明])

  useEffect(() => {
    if (!当前) {
      设消息们([])
      设消息读取错误('')
      return
    }
    // 会话切换：把上一个会话的流式现场存起来，把目标会话的现场装回去。
    // 旧版这些状态全挂在组件上，切到别的会话时上一轮的文字会继续画在新会话里。
    const 上一 = 前会话.current
    if (上一 !== 当前) {
      前会话.current = 当前
      冲出增量()
      // 同步构造快照：冲出增量的 setState 是异步的，effect 尚未执行，
      // 直接从缓冲读取最新值存入现场缓存，避免切回时丢失最后一段已刷新文本
      const 快照流 = { ...现场快照.current.流 }
      if (增缓冲.current.文本) 快照流.文本 += 增缓冲.current.文本
      if (增缓冲.current.思考) 快照流.思考 += 增缓冲.current.思考
      if (增缓冲.current.推理.length) 快照流.推理 = [...快照流.推理, ...增缓冲.current.推理]
      现场快照.current = { 流: 快照流, 工具: 工具记录, 团队进度, 团队说明 }
      增缓冲.current.文本 = ''
      增缓冲.current.思考 = ''
      增缓冲.current.推理 = []
      if (增缓冲.current.帧) window.cancelAnimationFrame(增缓冲.current.帧)
      增缓冲.current.帧 = 0
      if (上一) {
        const 现场 = 现场快照.current
        if (现场.流.文本 || 现场.流.思考 || 现场.工具.length || 现场.团队进度.length || 现场.团队说明) {
          现场缓存.current.set(上一, 现场)
          // 切走后仍在生成的会话继续由后台现场累积，切回来才有完整进度
          后台现场.current.set(上一, 复制现场(现场))
        }
      }
      const 已有 = 后台现场.current.get(当前) ?? 现场缓存.current.get(当前)
      后台现场.current.delete(当前)
      现场缓存.current.delete(当前)
      const 目标 = 复制现场(已有 ?? 空现场())
      现场快照.current = 目标
      设流(目标.流)
      设工具记录(目标.工具)
      设团队进度(目标.团队进度)
      设团队说明(目标.团队说明)
    }
    // 切换会话时先清掉上一条会话的消息，避免在载入期间看到不属于当前会话的内容。
    设消息们([])
    设编辑消息(null)
    void 载入消息(当前, 300)
  }, [当前])

  useEffect(() => {
    let 取消 = false
    if (!当前) {
      设任务目录('')
      设任务步(null)
      return
    }
    void 桥.任务.取工作区(当前).then((值) => {
      if (!取消) 设任务目录(String(值 || ''))
    }).catch(() => {
      if (!取消) 设任务目录('')
    })
    void 桥.任务.取执行模式(当前).then((值) => {
      if (!取消) 设执行模式(值 === '规划' || 值 === '问答' ? 值 : '自动')
    }).catch(() => {
      if (!取消) 设执行模式('自动')
    })
    void 桥.任务.按会话(当前, 1).then((列表) => {
      if (!取消) 设任务步(列表[0] || null)
    }).catch(() => {
      if (!取消) 设任务步(null)
    })
    const 当前项 = 会话列表.find((项) => 项.id === 当前)
    设会话权限(当前项?.permission || '标准')
    return () => {
      取消 = true
    }
  }, [当前, 会话列表])

  const 任务提示计时 = useRef<number | null>(null)
  /** 统一管理任务提示的自动退场：连续操作时先撤掉旧计时，避免上一条提示把新提示提前清掉 */
  const 安排清任务提示 = (毫秒: number) => {
    if (任务提示计时.current) window.clearTimeout(任务提示计时.current)
    任务提示计时.current = window.setTimeout(() => {
      任务提示计时.current = null
      设任务目录提示('')
    }, 毫秒)
  }
  const 提示任务 = (消息: string, 毫秒 = 2600) => {
    设任务目录提示(消息)
    安排清任务提示(毫秒)
  }

  const 切执行模式 = async (模式: '自动' | '规划' | '问答') => {
    if (!当前 || 模式 === 执行模式) return
    const 原来 = 执行模式
    设执行模式(模式)
    try {
      const 结果 = await 桥.任务.设执行模式(当前, 模式)
      提示任务(结果.message, 2400)
    } catch (错误) {
      设执行模式(原来)
      提示任务(`执行方式切换失败：${错误文本(错误)}`, 2400)
    }
  }

  const 切权限 = async (权限: AI权限) => {
    if (!当前 || 权限 === 会话权限) return
    设会话权限(权限)
    写本地(本地键.上次权限, 权限)
    try {
      await 桥.会话.设置权限(当前, 权限)
      设会话列表((旧) => 旧.map((项) => (项.id === 当前 ? { ...项, permission: 权限 } : 项)))
      提示任务(`本会话已切换为${权限}权限`, 2400)
    } catch (错误) {
      提示任务(`权限切换失败：${错误文本(错误)}`, 2400)
      设会话权限(会话列表.find((项) => 项.id === 当前)?.permission || '标准')
    }
  }

  const 切换置顶 = async (项: 会话) => {
    try {
      await 桥.会话.置顶(项.id, !项.pinned)
      await 拉会话()
      提示任务(项.pinned ? '已取消置顶' : '已置顶任务')
    } catch {
      提示任务('置顶失败，任务列表没有变化')
    }
  }

  const 归档任务 = async (项: 会话, 归档 = true) => {
    设任务菜单(null)
    try {
      const 下一个 = 会话列表.find((会话项) => 会话项.id !== 项.id && !会话项.archived)?.id || ''
      await 桥.会话.归档(项.id, 归档)
      await 拉会话()
      if (归档 && 当前引用.current === 项.id) 设当前(下一个)
      提示任务(归档 ? '任务已归档，可在归档箱恢复' : `已恢复「${项.title || '未命名'}」`)
    } catch (错误) {
      提示任务(`归档失败：${错误文本(错误)}`)
    }
  }

  const 提交改名 = async () => {
    if (!改名任务) return
    const 名 = 改名任务.值.trim().slice(0, 40)
    if (!名) {
      提示任务('任务名不能为空')
      return
    }
    try {
      await 桥.会话.重命名(改名任务.id, 名)
      await 拉会话()
      设改名任务(null)
      提示任务('任务已重命名')
    } catch (错误) {
      提示任务(`重命名失败：${错误文本(错误)}`)
    }
  }

  const 打开任务文件夹 = async (id: string) => {
    设任务菜单(null)
    try {
      let 目录 = await 桥.任务.取工作区(id)
      if (!目录) 目录 = (await 桥.设置.读取()).workingDir || ''
      if (!目录) {
        提示任务('这个任务还没有工作目录；可先选择目录或保存到工作空间')
        return
      }
      await 桥.系统.打开路径(目录)
    } catch (错误) {
      提示任务(`打开文件夹失败：${错误文本(错误)}`)
    }
  }

  const 导出当前对话 = async () => {
    if (!当前) return
    try {
      const 结果 = await 桥.数据.导出会话(当前, 'md')
      提示任务(结果.message)
    } catch (错误) {
      提示任务(`导出失败：${错误文本(错误)}`)
    }
  }

  /** F10：结束引导并写入 localStorage 标记，下次启动不再出现 */
  const 结束引导 = () => {
    try {
      window.localStorage.setItem('shenshi_onboarded', '1')
    } catch {
      // 本地存储不可用时仅本次会话不再显示
    }
    设引导已完(true)
  }

  const 保存到工作空间 = async (id: string) => {
    if (保存中) return
    设任务菜单(null)
    设保存中(true)
    try {
      const 设置 = await 桥.设置.读取()
      const 目录 = await 桥.系统.选择目录('选择任务工作空间', 设置.workingDir || '')
      if (!目录) return
      设任务目录提示('正在保存任务产物…')
      const 结果 = await 桥.任务.保存到工作空间(id, 目录)
      提示任务(结果.message)
      if (结果.ok && id === 当前引用.current) 设任务目录(结果.目录)
    } catch (错误) {
      提示任务(`保存失败：${错误文本(错误)}`)
    } finally {
      设保存中(false)
      window.setTimeout(() => 设任务目录提示((旧) => (旧 === '正在保存任务产物…' ? '' : 旧)), 500)
    }
  }

  const 打开任务菜单 = (x源: number, y源: number, 项: 会话) => {
    // 与 CSS 保持一致：宽 208px、高度按条目自适应（这里按 320 估上限，避免菜单被挤出窗口）
    const 宽 = 208
    const 高 = 320
    const x = Math.max(8, Math.min(window.innerWidth - 宽 - 8, x源))
    const y = Math.max(34, Math.min(window.innerHeight - 高 - 8, y源))
    设任务菜单({ id: 项.id, x, y })
  }

  const 任务菜单于指针 = (事件: ReactMouseEvent<HTMLElement>, 项: 会话) => {
    事件.preventDefault()
    打开任务菜单(事件.clientX, 事件.clientY, 项)
  }

  const 任务菜单于键盘 = (事件: ReactKeyboardEvent<HTMLElement>, 项: 会话) => {
    if (事件.key !== 'ContextMenu' && !(事件.shiftKey && 事件.key === 'F10')) return
    事件.preventDefault()
    const 范围 = 事件.currentTarget.getBoundingClientRect()
    打开任务菜单(范围.right - 12, 范围.top + 32, 项)
  }

  const 切换选中 = (id: string) => {
    设选中任务((旧) => {
      const 新 = new Set(旧)
      if (新.has(id)) 新.delete(id)
      else 新.add(id)
      return 新
    })
  }

  const 进入批量 = () => {
    批量前展开.current = 任务展开
    设任务展开(true)
    设批量(true)
    设归档开(false)
    设任务菜单(null)
    设选中任务(new Set())
  }

  const 退出批量 = () => {
    设批量(false)
    设选中任务(new Set())
    设任务展开(批量前展开.current)
  }

  const 批量归档 = async () => {
    const 名单 = Array.from(选中任务)
    if (!名单.length) return
    let 失败 = 0
    for (const id of 名单) {
      try {
        await 桥.会话.归档(id, true)
      } catch {
        失败 += 1
      }
    }
    await 拉会话()
    退出批量()
    提示任务(失败 ? `已归档 ${名单.length - 失败} 个任务，${失败} 个失败` : `已归档 ${名单.length} 个任务`)
  }

  const 执行删除任务 = async () => {
    const 名单 = 删除任务们
    if (!名单.length) return
    try {
      const 下一个 = 会话列表.find((项) => !名单.includes(项.id) && !项.archived)?.id || ''
      await 桥.会话.删除多个(名单)
      设删除任务们([])
      退出批量()
      await 拉会话()
      if (名单.includes(当前引用.current)) 设当前(下一个)
      提示任务(`已删除 ${名单.length} 个任务`)
    } catch (错误) {
      提示任务(`删除失败：${错误文本(错误)}`)
      设删除任务们([])
    }
  }

  useEffect(() => {
    if (!任务菜单) return
    const 点外 = (事件: MouseEvent) => {
      const 目标 = 事件.target instanceof HTMLElement ? 事件.target : null
      if (目标?.closest('.x-任务菜单')) return
      设任务菜单(null)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape') return
      const id = 任务菜单.id
      设任务菜单(null)
      window.setTimeout(() => {
        document.querySelector<HTMLButtonElement>(`[data-会话id="${id}"]`)?.focus()
      }, 0)
    }
    const 滚动 = () => 设任务菜单(null)
    window.addEventListener('pointerdown', 点外)
    window.addEventListener('keydown', 按键)
    window.addEventListener('scroll', 滚动, true)
    return () => {
      window.removeEventListener('pointerdown', 点外)
      window.removeEventListener('keydown', 按键)
      window.removeEventListener('scroll', 滚动, true)
    }
  }, [任务菜单])

  useEffect(() => {
    if (!项目菜单) return
    const 点外 = (事件: MouseEvent) => {
      const 目标 = 事件.target instanceof HTMLElement ? 事件.target : null
      if (目标?.closest('.x-任务菜单')) return
      设项目菜单(null)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape') return
      const id = 项目菜单.id
      设项目菜单(null)
      window.setTimeout(() => {
        document.querySelector<HTMLButtonElement>(`[data-项目id="${id}"]`)?.focus()
      }, 0)
    }
    const 滚动 = () => 设项目菜单(null)
    window.addEventListener('pointerdown', 点外)
    window.addEventListener('keydown', 按键)
    window.addEventListener('scroll', 滚动, true)
    return () => {
      window.removeEventListener('pointerdown', 点外)
      window.removeEventListener('keydown', 按键)
      window.removeEventListener('scroll', 滚动, true)
    }
  }, [项目菜单])

  useEffect(() => {
    if (!标题菜单开) return
    const 点外 = (事件: PointerEvent) => {
      if (!(事件.target as Element | null)?.closest?.('.x-顶对话, .x-主聊头')) 设标题菜单开(false)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设标题菜单开(false)
    }
    window.addEventListener('pointerdown', 点外)
    window.addEventListener('keydown', 按键)
    return () => {
      window.removeEventListener('pointerdown', 点外)
      window.removeEventListener('keydown', 按键)
    }
  }, [标题菜单开])

  const 刷新任务步 = async () => {
    const 会话id = 当前引用.current
    if (!会话id) {
      设任务步(null)
      return
    }
    if (任务刷新中.current) {
      任务待刷新.current = true
      return
    }
    任务刷新中.current = true
    try {
      const 列表 = await 桥.任务.按会话(会话id, 1)
      if (会话id === 当前引用.current) 设任务步(列表[0] || null)
    } catch {
      /* 任务账本读取失败不影响对话 */
    } finally {
      任务刷新中.current = false
      if (任务待刷新.current) {
        任务待刷新.current = false
        void 刷新任务步()
      }
    }
  }

  const 任务条项 = useMemo(() => {
    if (!任务步 || 任务步.status !== '运行中') return []
    const 计划 = 任务步.plan || []
    if (计划.length > 0) {
      return 计划.map((项) => ({
        标: 项.步骤 || '未命名步骤',
        态: ['pending', 'in_progress', 'completed', 'failed'].includes(项.状态) ? 项.状态 : 'pending'
      }))
    }
    return (任务步.steps || []).slice(-8).map((项) => ({
      标: 项.title || 项.tool || '模型调用',
      态: 项.status === '成功' ? 'completed' : 项.status === '运行中' ? 'in_progress' : 'failed'
    }))
  }, [任务步])

  const 当前排队位 = 全局队列.排队.findIndex((项) => 项.conversationId === 当前) + 1
  const 提问可见 = Boolean(待提问 && 待提问.会话id === 当前)

  const 任务状态映射 = useMemo(() => {
    const 映射 = new Map<string, string>()
    for (const 项 of 任务总览) {
      if (!映射.has(项.conversationId)) 映射.set(项.conversationId, 项.status)
    }
    return 映射
  }, [任务总览])

  const 过滤会话 = 会话列表

  const 会话分组 = useMemo(() => {
    const 组: Array<{ 名: string; id: string; 项: 会话[] }> = []
    const 置顶 = 过滤会话.filter((项) => Boolean(项.pinned))
    if (置顶.length) 组.push({ 名: '置顶', id: 'pinned', 项: 置顶 })
    for (const 空间 of 项目们) {
      const 项 = 过滤会话.filter((对话) => 对话.项目id === 空间.id)
      if (项.length) 组.push({ 名: 空间.name, id: 空间.id, 项 })
    }
    const 未归 = 过滤会话.filter((项) => !项.pinned && !项.项目id)
    if (未归.length) 组.push({ 名: '最近会话', id: 'recent', 项: 未归 })
    return 组
  }, [过滤会话, 项目们])

  const 隐藏任务数 = useMemo(
    () => 任务展开 ? 0 : 会话分组.reduce((数, 组) => 数 + Math.max(0, 组.项.length - 8), 0),
    [会话分组, 任务展开]
  )

  const 取消排队任务 = async (会话id: string) => {
    const 结果 = await 桥.队列.取消(会话id)
    if (!结果.ok) {
      设聊天错误(结果.message)
      自动清错误(2200)
    }
  }

  useEffect(() => {
    const 停 = 桥.事件.聊天((事件: 聊天事件) => {
      const 会话id = 'conversationId' in 事件 ? String(事件.conversationId || '') : ''
      const 是收尾 = 事件.type === '完成' || 事件.type === '错误' || 事件.type === '排队取消'
      // 当前会话直接画；已切走的会话把增量、思考和工具进度累计到后台现场，切回时一次装回。
      // 收尾事件必须处理，否则用户切走后该会话的忙锁永远不释放。
      if (!是收尾 && 会话id !== 当前引用.current) {
        const 现场 = 取后台现场(会话id)
        if (事件.type === '增量') {
          现场.流.文本 += 事件.text
        } else if (事件.type === '思考') {
          现场.流.思考 += 事件.text
        } else if (事件.type === '推理') {
          现场.流.推理 = [
            ...现场.流.推理,
            { 标签: 事件.标签, 说明: 事件.说明, 详情: 事件.详情 }
          ].slice(-6)
        } else if (事件.type === '工具开始') {
          现场.工具 = [
            ...现场.工具,
            {
              id: 事件.callId,
              名: 事件.tool,
              状态: '运行',
              参数: 事件.args || '{}',
              结果: '',
              开始: Date.now()
            }
          ]
        } else if (事件.type === '工具结束') {
          现场.工具 = 现场.工具.map((项) =>
            项.id === 事件.callId
              ? { ...项, 状态: 事件.ok ? '完成' : '失败', 结果: 事件.result, 结束: Date.now() }
              : 项
          )
        } else if (事件.type === '专家团') {
          if (事件.阶段 === '开始') {
            现场.团队进度 = []
            现场.团队说明 = `${事件.团队} · ${事件.编排 || '并行'}${事件.说明 ? ` · ${事件.说明}` : ''}`
          } else if (事件.阶段 === '成员' || 事件.阶段 === '团长') {
            const 角色 = 事件.角色 || (事件.阶段 === '团长' ? '团长' : '成员')
            现场.团队进度 = [
              ...现场.团队进度.filter((项) => !(项.名称 === (事件.成员 || '') && 项.角色 === 角色)),
              {
                名称: 事件.成员 || '成员',
                摘要: 事件.摘要 || '',
                阶段: 事件.阶段 === '团长' ? '团长' : '成员',
                角色,
                成功: 事件.成功,
                耗时ms: 事件.耗时ms
              }
            ]
          } else if (事件.阶段 === '完成') {
            现场.团队说明 = `${事件.团队} · ${事件.说明 || '已收齐'}`
          } else if (事件.阶段 === '失败') {
            现场.团队说明 = `${事件.团队 || '专家团'} · 失败：${事件.说明 || '未知错误'}`
          }
        }
        return
      }
      if (事件.type === '用户消息') {
        设消息们((旧) => {
          if (旧.some((项) => 项.id === 事件.消息.id)) return 旧
          const 清掉本地 = 旧.filter(
            (项) => !(项.id.startsWith('本地_') && 项.conversationId === 事件.conversationId && 项.role === 'user')
          )
          return [...清掉本地, 事件.消息]
        })
      } else if (事件.type === '增量') {
        增缓冲.current.文本 += 事件.text
        排增量()
      } else if (事件.type === '思考') {
        增缓冲.current.思考 += 事件.text
        排增量()
      } else if (事件.type === '推理') {
        增缓冲.current.推理.push({ 标签: 事件.标签, 说明: 事件.说明, 详情: 事件.详情 })
        排增量()
      } else if (事件.type === '工具开始') {
        设工具记录((旧) => [
          ...旧,
          {
            id: 事件.callId,
            名: 事件.tool,
            状态: '运行',
            参数: 事件.args || '{}',
            结果: '',
            开始: Date.now()
          }
        ])
        void 刷新任务步()
      } else if (事件.type === '结构化提问') {
        // 模型通过 ask_user_question 工具发起的结构化提问
        设待提问({
          id: 事件.id,
          question: 事件.question,
          options: 事件.options,
          allow_custom: 事件.allow_custom,
          multiple: 事件.multiple,
          default_text: 事件.default_text,
          会话id
        })
      } else if (事件.type === '工具结束') {
        设工具记录((旧) =>
          旧.map((项) =>
            项.id === 事件.callId
              ? { ...项, 状态: 事件.ok ? '完成' : '失败', 结果: 事件.result, 结束: Date.now() }
              : 项
          )
        )
        // 写文件/文档类工具结束后刷新产物清单；不能等任务收尾，否则生成后长时间看不到产物
        if (事件.ok && /(write|append|create|patch|move|delete|docx|xlsx|pptx|pdf)/i.test(事件.tool)) {
          void 桥.任务.产物总览(200).then(设任务产物).catch(() => {})
        }
      } else if (事件.type === '专家团') {
        if (事件.阶段 === '开始') {
          设团队进度([])
          设团队说明(`${事件.团队} · ${事件.编排 || '并行'}${事件.说明 ? ` · ${事件.说明}` : ''}`)
        } else if (事件.阶段 === '成员' || 事件.阶段 === '团长') {
          设团队进度((旧) => [
            ...旧.filter((项) => !(项.名称 === (事件.成员 || '') && 项.角色 === (事件.角色 || (事件.阶段 === '团长' ? '团长' : '成员')))),
            {
              名称: 事件.成员 || '成员',
              摘要: 事件.摘要 || '',
              阶段: 事件.阶段 === '团长' ? '团长' : '成员',
              角色: 事件.角色 || (事件.阶段 === '团长' ? '团长' : '成员'),
              成功: 事件.成功,
              耗时ms: 事件.耗时ms
            }
          ])
        } else if (事件.阶段 === '完成') {
          设团队说明(`${事件.团队} · ${事件.说明 || '已收齐'}`)
        } else if (事件.阶段 === '失败') {
          设团队说明(`${事件.团队 || '专家团'} · 失败：${事件.说明 || '未知错误'}`)
        }
      } else if (事件.type === '排队取消') {
        后台现场.current.delete(会话id)
        现场缓存.current.delete(会话id)
        设忙集合((旧) => {
          if (!旧.has(会话id)) return 旧
          const 新 = new Set(旧)
          新.delete(会话id)
          return 新
        })
        if (会话id === 当前引用.current) {
          设消息们((旧) => 旧.filter((项) => !(项.id.startsWith('本地_') && 项.conversationId === 会话id)))
          设聊天错误(事件.message)
          自动清错误(2200)
        }
      } else if (是收尾) {
        后台现场.current.delete(会话id)
        现场缓存.current.delete(会话id)
        设忙集合((旧) => {
          if (!旧.has(会话id)) return 旧
          const 新 = new Set(旧)
          新.delete(会话id)
          return 新
        })
        if (事件.type === '错误' && 会话id === 当前引用.current) {
          // U2：先给约 500ms 的“正在连接模型…”加载过渡，再切换为错误提示
          设聊天错误带过渡(事件.message || '本轮失败，但没有返回具体原因')
        }
        const 下一条 = 待发队列.current[会话id]?.shift()
        设队列数(Object.values(待发队列.current).reduce((总, 队) => 总 + 队.length, 0))
        if (下一条) window.setTimeout(() => { void 发送引用.current?.(下一条) }, 0)
        void 桥.消息.列表(会话id, 消息载入条数)
          .then((列表) => {
            if (会话id !== 当前引用.current) return
            设消息们(列表)
            // 后端已把错误落成 assistant 消息时，撤掉输入框上方的兜底条，避免同一句错误显示两遍
            if (事件.type === '错误' && 列表.some((项) => 项.role === 'assistant' && String(项.content || '').includes(事件.message))) {
              清聊天错误计时()
              设聊天错误('')
            }
            if (事件.type === '完成' && 自动朗读参考.current) {
              const 最后 = [...列表].reverse().find((项) => 项.role === 'assistant' && String(项.content || '').trim())
              if (最后) window.setTimeout(() => { void 朗读文本(String(最后.content || '')) }, 60)
            }
          })
          .catch(() => {})
        void 刷新任务步()
        void 桥.任务.产物总览(200).then(设任务产物).catch(() => {})
        void 桥.任务.列表(120).then(设任务总览).catch(() => {})
        if (会话id === 当前引用.current) {
          // 工具卡不能随完成一起消失：它是这一轮做过什么的唯一证据
          增缓冲.current.文本 = ''
          增缓冲.current.思考 = ''
          增缓冲.current.推理 = []
          if (增缓冲.current.帧) window.cancelAnimationFrame(增缓冲.current.帧)
          增缓冲.current.帧 = 0
          现场缓存.current.delete(会话id)
          设流(空流状态)
        } else {
          // 非当前会话收尾：它的现场留在缓存里也没用了，用户切回来会从数据库读到完整消息
          现场缓存.current.delete(会话id)
        }
        void 拉会话()
      }
    })
    return 停
  }, [])

  useEffect(() => {
    const 体 = 底.current
    if (!体 || 已载会话 !== 当前) return
    const 待恢复 = 待恢复滚动.current
    if (待恢复 !== null) {
      待恢复滚动.current = null
      恢复锁.current = true
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (底.current !== 体) {
            恢复锁.current = false
            return
          }
          const 最大 = Math.max(1, 体.scrollHeight - 体.clientHeight)
          体.scrollTop = Math.min(待恢复, 最大)
          window.requestAnimationFrame(() => {
            if (底.current === 体) 跟随底.current = 体.scrollTop >= 最大 - 80
            恢复锁.current = false
          })
        })
      })
      return
    }
    if (恢复锁.current) return
    if (!跟随底.current) return
    if (消息们.length === 0 && !流.文本 && 流.推理.length === 0 && 工具记录.length === 0) {
      体.scrollTop = 0
      return
    }
    体.scrollTop = 体.scrollHeight
  }, [消息们, 流, 工具记录.length, 当前, 已载会话])

  useEffect(() => {
    设复制了('')
  }, [当前])

  // 识别结果、失败提示这类一次性状态自动退场；朗读/录音中的持续状态保留
  useEffect(() => {
    if (!语音提示 || 语音提示.startsWith('正在') || 语音提示.startsWith('录音中')) return
    const 定时 = window.setTimeout(() => {
      设语音提示((旧) => (旧 === 语音提示 ? '' : 旧))
    }, 4500)
    return () => window.clearTimeout(定时)
  }, [语音提示])

  useEffect(
    () => () => {
      const 会话 = 录音会话.current
      录音会话.current = null
      if (!会话) return
      会话.流.getTracks().forEach((轨) => 轨.stop())
      void 会话.上下文.close()
    },
    []
  )

  const 最近回复 = useMemo(() => {
    for (let 序 = 消息们.length - 1; 序 >= 0; 序 -= 1) {
      const 项 = 消息们[序]
      if (项.role === 'assistant' && String(项.content || '').trim()) return String(项.content).trim()
    }
    return ''
  }, [消息们])

  const 识别录音 = async (音频: string, 时长毫秒: number) => {
    设语音失败(null)
    设语音提示('正在本机转写…')
    try {
      const 结果 = await window.神识.语音.识别(音频, 'audio/wav', 'zh', 时长毫秒)
      if (结果.ok && 结果.文本) {
        写草稿((旧) => `${旧}${旧.trim() ? ' ' : ''}${String(结果.文本).trim()}`)
        设语音提示(`已识别 ${结果.文本.length} 字`)
      } else {
        设语音失败({ 音频, 时长毫秒 })
        设语音提示(结果.message || '语音转写失败，可点重试用同一段录音再试')
      }
    } catch (错误) {
      设语音失败({ 音频, 时长毫秒 })
      设语音提示(`语音转写失败：${错误文本(错误)}。可点重试`)
    }
  }

  const 停止朗读 = () => {
    const 音频 = 朗读音频.current
    朗读音频.current = null
    if (音频) {
      音频.pause()
      if (音频.src.startsWith('blob:')) 释放音频地址(音频.src)
    }
    设朗读中(false)
    if (语音提示.startsWith('正在朗读')) 设语音提示('')
  }

  const 朗读文本 = async (文本: string) => {
    const 原文 = String(文本 || '').trim()
    if (!原文) return
    停止朗读()
    设朗读中(true)
    设语音提示('正在本机合成朗读音频…')
    try {
      const 结果 = await 桥.语音.合成(原文)
      if (!结果.ok || !结果.音频) throw new Error(结果.message || '没有生成朗读音频')
      // 优先用主进程写回的 file:// 音频；file:// 页面会拒绝 data:/blob: 媒体地址。
      const 地址 = 结果.音频地址 || 音频对象地址(结果.音频, 结果.mimeType || 'audio/wav')
      const 音频 = new Audio(地址)
      const 收尾 = () => {
        if (地址.startsWith('blob:')) 释放音频地址(地址)
        if (朗读音频.current === 音频) {
          朗读音频.current = null
          设朗读中(false)
        }
      }
      音频.onended = () => {
        收尾()
        if (!朗读音频.current) 设语音提示('')
      }
      音频.onerror = () => {
        收尾()
        设语音提示('朗读音频播放失败')
      }
      朗读音频.current = 音频
      await 音频.play()
      设语音提示(`正在朗读 · ${结果.音色 || '系统默认音色'}`)
    } catch (错误) {
      朗读音频.current = null
      设朗读中(false)
      const 名 = 错误 instanceof DOMException ? 错误.name : ''
      const 文 = 错误文本(错误)
      if (名 === 'AbortError' || /play\(\) request was interrupted/i.test(文)) {
        设语音提示('')
        return
      }
      if (名 === 'NotAllowedError') {
        设语音提示('系统拦截了自动播放，请再点一次“朗读”')
        return
      }
      设语音提示(/[\u4e00-\u9fa5]/.test(文) ? `朗读失败：${文}` : '朗读暂时失败，请稍后再试')
    }
  }

  const 开始录音 = async () => {
    if (录音中) return
    设语音失败(null)
    try {
      const 状态 = await window.神识.语音.转写状态()
      if (!状态.二进制已就绪 || !状态.模型已就绪) {
        设语音提示('语音转写组件未安装：到「设置 → 运行环境 → 语音转写」点安装/重试安装，完成后再录音')
        return
      }
      const 流 = await navigator.mediaDevices.getUserMedia({ audio: true })
      const 上下文 = new AudioContext({ sampleRate: 16000 })
      const 源 = 上下文.createMediaStreamSource(流)
      const 处理 = 上下文.createScriptProcessor(4096, 1, 1)
      const 增益 = 上下文.createGain()
      增益.gain.value = 0
      const 块: Float32Array[] = []
      处理.onaudioprocess = (事件) => {
        块.push(new Float32Array(事件.inputBuffer.getChannelData(0)))
      }
      源.connect(处理)
      处理.connect(增益)
      增益.connect(上下文.destination)
      录音会话.current = { 上下文, 流, 源, 处理, 增益, 块 }
      设录音中(true)
      设语音提示('录音中…再点一次结束并转写')
    } catch (错误) {
      设语音提示(`无法录音：${错误文本(错误)}`)
    }
  }

  const 停止录音 = async () => {
    const 会话 = 录音会话.current
    if (!会话) return
    录音会话.current = null
    设录音中(false)
    try {
      会话.处理.disconnect()
      会话.源.disconnect()
      会话.增益.disconnect()
      会话.流.getTracks().forEach((轨) => 轨.stop())
      const 采样率 = 会话.上下文.sampleRate
      await 会话.上下文.close()
      const { 音频, 时长毫秒 } = 编码录音Wav(会话.块, 采样率)
      if (时长毫秒 < 300) {
        设语音提示('录音太短，请按住或点按后说一句完整的话再结束')
        return
      }
      await 识别录音(音频, 时长毫秒)
    } catch (错误) {
      设语音提示(`结束录音失败：${错误文本(错误)}`)
    }
  }


  const 写草稿 = (值: string | ((旧: string) => string)) => {
    历史游标.current = -1
    if (typeof 值 === 'function') {
      设草稿((旧) => {
        const 新 = 值(旧)
        if (当前) 写本地(`${本地键.草稿}${当前}`, 新)
        return 新
      })
      return
    }
    设草稿(值)
    if (当前) 写本地(`${本地键.草稿}${当前}`, 值)
  }

  const 清草稿 = (会话id: string) => {
    设草稿('')
    if (会话id) 写本地(`${本地键.草稿}${会话id}`, '')
  }

  const 新建 = async () => {
    const 上次权 = 读本地(本地键.上次权限) as AI权限
    const 上次目 = 读本地(本地键.上次目录)
    const 新 = await 桥.会话.新建('新会话')
    let 继承权限 = 新.permission || '标准'
    let 继承目录 = ''
    if (上次目) {
      try {
        const 目录结果 = await 桥.任务.设工作区(新.id, 上次目)
        if (目录结果.ok) 继承目录 = 上次目
        else 写本地(本地键.上次目录, '')
      } catch {
        /* 上次目录已不可用时按未设置处理 */
        写本地(本地键.上次目录, '')
      }
    }
    if (上次权 === '只读' || 上次权 === '标准' || 上次权 === '高权限') {
      try {
        await 桥.会话.设置权限(新.id, 上次权)
        继承权限 = 上次权
      } catch {
        /* 权限继承失败时保留默认权限 */
      }
    }
    设会话列表((旧) => [{ ...新, permission: 继承权限 }, ...旧])
    设当前(新.id)
    设任务目录(继承目录)
    设会话权限(继承权限)
  }

  /** 打开新建工作区弹窗；先带出上次目录作为默认源文件夹 */
  const 新建工作区 = () => {
    设工作区弹窗({ 名: '', 文件夹: '', 图标: 'folder', 颜色: '绿', 索引: true })
  }

  const 选择工作区文件夹 = async () => {
    if (!工作区弹窗) return
    try {
      const 设置 = await 桥.设置.读取()
      const 目录 = await 桥.系统.选择工作目录(工作区弹窗.文件夹 || 设置.workingDir || '')
      if (!目录) return
      const 末段 = 目录.split(/[\\/]/).filter(Boolean).pop() || ''
      设工作区弹窗((旧) => (旧 ? { ...旧, 文件夹: 目录, 名: 旧.名.trim() ? 旧.名 : 末段 } : 旧))
    } catch (错误) {
      提示任务(`选择文件夹失败：${错误文本(错误)}`)
    }
  }

  const 提交新建工作区 = async () => {
    if (!工作区弹窗 || 工作区创建中) return
    const 名称 = 工作区弹窗.名.trim()
    if (!名称) {
      提示任务('请先填写工作区名称')
      return
    }
    设工作区创建中(true)
    try {
      const 项目 = await 桥.项目.新建(名称, 工作区弹窗.文件夹, {
        color: 工作区弹窗.颜色,
        icon: 工作区弹窗.图标,
        index: 工作区弹窗.索引
      })
      设项目们(await 桥.项目.列表())
      设工作区弹窗(null)
      提示任务(`工作区「${项目.name}」已创建`)
      // 工作区索引：把源文件夹里的文档切词入库，后续对话可检索到这些上下文
      if (工作区弹窗.索引 && 工作区弹窗.文件夹) {
        提示任务(`正在为「${项目.name}」建立工作区索引…`)
        void 桥.知识库
          .索引文件夹(工作区弹窗.文件夹)
          .then((结果) => {
            const 跳过 = 结果.跳过.length ? `，跳过 ${结果.跳过.length} 个文件` : ''
            提示任务(`「${项目.name}」索引完成：入库 ${结果.入库} 个文件${跳过}`)
          })
          .catch((错误) => 提示任务(`工作区索引失败：${错误文本(错误)}`))
      }
    } catch (错误) {
      提示任务(`新建工作区失败：${错误文本(错误)}`)
    } finally {
      设工作区创建中(false)
    }
  }

  const 新建工作任务 = async (项目id: string) => {
    const 工作区 = 项目们.find((项) => 项.id === 项目id)
    if (!工作区) return
    let 新会话: 会话 | null = null
    try {
      新会话 = await 桥.会话.新建('新工作任务', 项目id)
      if (工作区.folder) {
        const 结果 = await 桥.任务.设工作区(新会话.id, 工作区.folder)
        if (!结果.ok) throw new Error(结果.message)
      }
      设会话列表((旧) => [新会话 as 会话, ...旧])
      设当前(新会话.id)
      设任务目录(工作区.folder || '')
      提示任务(`已在「${工作区.name}」新建工作任务`)
    } catch (错误) {
      if (新会话) await 桥.会话.删除(新会话.id).catch(() => undefined)
      提示任务(`新建工作任务失败：${错误文本(错误)}`)
    }
  }

  /** 点击工作项目行：进入该项目最近一条任务；没有任务就新建一条工作任务 */
  const 选中项目 = (项目id: string) => {
    const 项 = 会话列表
      .filter((会话项) => 会话项.项目id === 项目id && !会话项.archived)
      .sort((甲, 乙) => 乙.updatedAt - 甲.updatedAt)
    if (项.length) {
      设当前(项[0].id)
      return
    }
    void 新建工作任务(项目id)
  }

  const 打开项目菜单 = (id: string, 位置: { x: number; y: number }) => {
    设项目菜单({ id, x: 位置.x, y: 位置.y })
  }

  const 提交项目改名 = async () => {
    if (!改名项目) return
    const 值 = 改名项目.值.trim()
    if (!值) {
      提示任务('项目名称不能为空')
      return
    }
    try {
      await 桥.项目.重命名(改名项目.id, 值)
      设项目们(await 桥.项目.列表())
      设改名项目(null)
      提示任务('已重命名项目')
    } catch (错误) {
      提示任务(`重命名项目失败：${错误文本(错误)}`)
    }
  }

  const 删除项目 = async (项目项: 项目) => {
    const 可 = await 确认(`删除项目「${项目项.name}」？项目里的任务会保留，并移出到未分组。`, {
      确认文字: '删除'
    })
    if (!可) return
    try {
      await 桥.项目.删除(项目项.id)
      设项目们(await 桥.项目.列表())
      await 拉会话()
      提示任务(`已删除项目「${项目项.name}」`)
    } catch (错误) {
      提示任务(`删除项目失败：${错误文本(错误)}`)
    }
  }

  const 选择任务目录 = async () => {
    // 目录对话框是系统模态框：连续点击会把同一个框叠开多次，这里做一次在途锁
    if (选目录中.current) return
    选目录中.current = true
    try {
      const 设置 = await 桥.设置.读取()
      const 目录 = await 桥.系统.选择工作目录(任务目录 || 设置.workingDir || '')
      if (!目录) return
      let id = 当前
      let 新会话: 会话 | null = null
      if (!id) {
        新会话 = await 桥.会话.新建('新会话')
        id = 新会话.id
      }
      const 结果 = await 桥.任务.设工作区(id, 目录)
      if (!结果.ok) throw new Error(结果.message)
      if (新会话) {
        设会话列表((旧) => [新会话 as 会话, ...旧])
        设当前(id)
      }
      设任务目录(目录)
      写本地(本地键.上次目录, 目录)
      提示任务('任务已绑定到本地文件夹')
    } catch (错误) {
      提示任务(`选择工作目录失败：${错误文本(错误)}`)
    } finally {
      选目录中.current = false
    }
  }

  const 选择文件夹附件 = async () => {
    try {
      追加附件(await 桥.系统.选择文件夹附件())
    } catch (错误) {
      设聊天错误(`读取文件夹失败：${错误文本(错误)}`)
    }
  }

  const 打开当前浮窗 = () => {
    if (!当前) return
    void 桥.浮窗.打开(当前).then((结果) => {
      if (!结果.ok) {
        设聊天错误(结果.message)
        自动清错误(2200)
      }
    }).catch((异常) => 设聊天错误(异常 instanceof Error ? 异常.message : String(异常)))
  }

  const 追加附件 = (列表: 附件内容[]) => {
    if (!列表.length) return
    const 剩余 = Math.max(0, 最大附件数 - 附件们.length)
    if (列表.length > 剩余) {
      设聊天错误(`最多添加 ${最大附件数} 个附件，多出的 ${列表.length - 剩余} 个未加入`)
    } else {
      设聊天错误('')
    }
    if (剩余 <= 0) return
    设附件们((旧) => [...旧, ...列表.slice(0, 剩余)])
  }

  const 选择附件 = async () => {
    try {
      const 列表 = await 桥.系统.选择附件()
      追加附件(列表)
    } catch (错误) {
      设聊天错误(`读取附件失败：${错误文本(错误)}`)
    }
  }

  const 解析本地文件 = async (文件们: File[]) => {
    if (!文件们.length) return
    try {
      const 结果: 附件内容[] = []
      for (const 文件 of 文件们) {
        const 数据 = new Uint8Array(await 文件.arrayBuffer())
        结果.push(await 桥.系统.解析拖拽附件(文件.name, 数据))
      }
      追加附件(结果)
    } catch (错误) {
      设聊天错误(`解析附件失败：${错误文本(错误)}`)
    }
  }

  const 拖入附件 = async (事件: DragEvent) => {
    事件.preventDefault()
    事件.stopPropagation()
    const 文件们 = Array.from(事件.dataTransfer?.files || [])
    if (文件们.length) await 解析本地文件(文件们)
  }

  const 粘贴附件 = async (事件: ClipboardEvent) => {
    const 文件们 = Array.from(事件.clipboardData?.files || [])
    if (!文件们.length) return
    事件.preventDefault()
    await 解析本地文件(文件们)
  }

  const 发送 = async (传入?: { 会话id?: string; 文本: string; 附件: 附件内容[]; 团队id?: string }) => {
    const 文本 = (传入?.文本 ?? 草稿).trim()
    const 本轮附件 = 传入?.附件 ?? 附件们
    const 本轮团队 = 传入?.团队id ?? 召集团队
    if (!文本 && !本轮附件.length) return
    if ([...(传入?.文本 ?? 草稿)].length > 最大输入字数) {
      设聊天错误(`输入内容超过 ${最大输入字数} 字，请精简后再发送`)
      return
    }
    let 会话id = 传入?.会话id ?? 当前
    if (忙) {
      if (跟进方式 === '队列' && !传入 && 会话id) {
        const 队 = 待发队列.current[会话id] || (待发队列.current[会话id] = [])
        队.push({ 会话id, 文本, 附件: 本轮附件, 团队id: 本轮团队 })
        设队列数(Object.values(待发队列.current).reduce((总, 条) => 总 + 条.length, 0))
        清草稿(会话id)
        设附件们([])
        return
      }
      // 补发场景（传入非空）且忙：把消息放回队列而非丢弃
      if (传入 && 会话id) {
        const 队 = 待发队列.current[会话id] || (待发队列.current[会话id] = [])
        队.unshift({ 会话id, 文本, 附件: 本轮附件, 团队id: 本轮团队 })
        设队列数(Object.values(待发队列.current).reduce((总, 条) => 总 + 条.length, 0))
        设聊天错误('当前会话仍在生成，消息已放回队列，本轮结束后自动发送')
        return
      }
      设聊天错误('当前会话仍在生成，可切换到其他会话并行，或先停止本轮。')
      return
    }
    if (!会话id) {
      try {
        const 新 = await 桥.会话.新建((文本 || 本轮附件[0]?.name || '新对话').slice(0, 20))
        设当前(新.id)
        设会话列表((旧) => [新, ...旧])
        会话id = 新.id
      } catch (错误) {
        设聊天错误(`新建会话失败：${错误文本(错误)}`)
        return
      }
    }
    if (!传入) {
      // 发送成功后才清草稿/附件；失败时恢复，避免用户输入丢失
      待清草稿会话id.current = 会话id
      待清附件们.current = [...本轮附件]
    }
    清聊天错误计时()
    设聊天错误('')
    待看新任务.current = true
    跟随底.current = true
    设编辑消息(null)
    设忙集合((旧) => new Set(旧).add(会话id))
    增缓冲.current.文本 = ''
    增缓冲.current.思考 = ''
    增缓冲.current.推理 = []
    if (增缓冲.current.帧) window.cancelAnimationFrame(增缓冲.current.帧)
    增缓冲.current.帧 = 0
    现场缓存.current.delete(会话id)
    const 本地id = 会话id === 当前引用.current ? `本地_${Date.now()}` : null
    if (会话id === 当前引用.current) {
      设流(空流状态)
      设工具记录([])
      设团队进度([])
      设团队说明(本轮团队 ? '专家团准备中…' : '')
      if (本地id) {
      设消息们((旧) => [
        ...旧,
        {
          id: 本地id,
          conversationId: 会话id,
          role: 'user',
          content: `${文本}${本轮附件.length ? `\n\n随附：${附件署名(本轮附件)}` : ''}`.trim(),
          reasoning: null,
          toolCalls: null,
          toolCallId: null,
          toolName: null,
          createdAt: Date.now()
        }
      ])
      }
    }
    // 发送通路本身可能抛异常（主进程崩溃、IPC 断开、序列化失败），
    // 旧版没有兜住：忙锁不释放、乐观消息留在界面上，等于这条会话被永久卡住。
    let 结果: { ok: boolean; message?: string }
    try {
      结果 = await 桥.聊天.发送({ conversationId: 会话id, text: 文本, attachments: 本轮附件, ...(本轮团队 ? { 团队id: 本轮团队 } : {}) })
    } catch (错误) {
      结果 = { ok: false, message: `发送失败：${错误文本(错误)}` }
    }
    if (!结果.ok) {
      设忙集合((旧) => {
        const 新 = new Set(旧)
        新.delete(会话id)
        return 新
      })
      // 发送被主进程拒绝时，本地乐观插入的用户消息不是一次真实发送，必须撤回；
      // 不能把它伪装成一条 assistant 回答，否则会出现"假的错误回答"。
      if (本地id) 设消息们((旧) => 旧.filter((项) => 项.id !== 本地id))
      // 失败时恢复草稿和附件，避免用户输入丢失
      if (待清草稿会话id.current) {
        写草稿(文本)
        设附件们([...待清附件们.current])
        待清草稿会话id.current = null
        待清附件们.current = []
      }
      设聊天错误带过渡(结果.message || '发送失败')
    } else {
      // 发送成功后清理草稿和附件
      if (待清草稿会话id.current) {
        清草稿(待清草稿会话id.current)
        设附件们([])
        待清草稿会话id.current = null
        待清附件们.current = []
      }
      window.setTimeout(() => void 刷新任务步(), 800)
    }
  }
  发送引用.current = 发送
  注册快速发送器(发送)
  注册新建会话器(() => void 新建())

  useEffect(() => {
    return () => {
      // 对话页卸载后必须清掉发送器，否则顶层会把快速提问直接发给已卸载页面的旧闭包，
      // 用户停在能力/知识库页时看不到任何跳转。
      注册快速发送器(null)
      注册新建会话器(null)
      if (增缓冲.current.帧) window.cancelAnimationFrame(增缓冲.current.帧)
      增缓冲.current.帧 = 0
      清聊天错误计时()
      if (任务提示计时.current) {
        window.clearTimeout(任务提示计时.current)
        任务提示计时.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (!消费待新会话()) return
    const 计时 = window.setTimeout(() => void 新建(), 0)
    return () => window.clearTimeout(计时)
  }, [])

  useEffect(() => {
    const 内容 = 取快速待发文本()
    if (!内容) return
    清空快速待发文本()
    // 等本次挂载完成、输入框和会话状态就绪后再发，避免在渲染阶段改状态。
    const 计时 = window.setTimeout(() => {
      if (忙引用.current) {
        写草稿(内容)
        输入引用.current?.focus()
        设聊天错误('快速提问已填入输入框；当前会话仍在生成，完成后发送。')
        return
      }
      void 发送({ 文本: 内容, 附件: [] })
    }, 0)
    return () => window.clearTimeout(计时)
  }, [])

  const 停止 = async () => {
    const 会话id = 当前
    if (!会话id) return
    try {
      await 桥.聊天.停止(会话id)
    } catch (错误) {
      // 停止调用失败也要释放忙锁，否则输入框永久显示“正在生成”
      设聊天错误(`停止失败：${错误文本(错误)}`)
      设忙集合((旧) => {
        const 新 = new Set(旧)
        新.delete(会话id)
        return 新
      })
      return
    }
    // 主进程要等运行循环 finally 才真正释放“运行中”。停止后短暂轮询，
    // 只有确认空闲才解除前端忙状态，避免立即再发送被拒绝。
    const 截止 = Date.now() + 5000
    while (Date.now() < 截止) {
      await new Promise((解决) => window.setTimeout(解决, 120))
      const 仍在生成 = await 桥.聊天.是否生成中(会话id).catch(() => true)
      if (!仍在生成) break
    }
    const 仍在生成 = await 桥.聊天.是否生成中(会话id).catch(() => true)
    if (!仍在生成) {
      设忙集合((旧) => {
        const 新 = new Set(旧)
        新.delete(会话id)
        return 新
      })
    } else {
      设聊天错误('停止请求已发出，但本轮仍在收尾；稍等片刻再发送。')
    }
  }

  const 划词操作 = (类型: string) => {
    if (!划词) return
    const 原文 = 划词.文本
    const 文本 = 原文.length > 划词上限 ? 原文.slice(0, 划词上限) : 原文
    设划词(null)
    if (类型 === '复制') {
      void 复制到剪贴板(原文).then((成) => {
        设聊天错误(成 ? '已复制选中文字' : '复制失败：剪贴板不可用')
        自动清错误(1800)
      })
      return
    }
    const 前缀 =
      类型 === '解释' ? '请解释这段话的意思、背景和关键概念：\n' :
      类型 === '翻译' ? '请把这段话翻译成中文；如果原文已经是中文，就翻译成英文：\n' :
      类型 === '总结' ? '请用三到五条要点总结这段话，保留关键数字与结论：\n' :
      类型 === '改写' ? '请在不改变事实的前提下改写这段话，语气克制、句子更短：\n' :
      '针对这段话继续分析，指出它的问题、遗漏和可以深入的方向：\n'
    const 指令 = `${前缀}“${文本}”`
    if (划词处理 === '直接发送' && 当前 && !忙) {
      void 发送({ 会话id: 当前, 文本: 指令, 附件: [], 团队id: 召集团队 })
      return
    }
    写草稿(指令)
    window.setTimeout(() => 输入引用.current?.focus(), 0)
  }

  const 复制消息 = async (id: string, 文本: string) => {
    if (await 复制到剪贴板(文本)) {
      设复制了(id)
      window.setTimeout(() => 设复制了((旧) => (旧 === id ? '' : 旧)), 1500)
    } else {
      设聊天错误('复制失败：剪贴板不可用')
      自动清错误(1800)
    }
  }

  /** 把工具输出贴回输入框，接着追问或让模型基于这份输出继续 */
  const 引用工具输出 = (项: 工具项) => {
    if (!项.结果) {
      提示('这次工具调用没有返回内容', '信')
      return
    }
    const 块 = `〔工具 ${项.名} 输出〕\n${项.结果.slice(0, 4000)}`
    写草稿((旧) => (旧.trim() ? `${旧}\n\n${块}` : 块))
    window.setTimeout(() => 输入引用.current?.focus(), 0)
    提示('已引用到输入框，可补充要求后发送', '成')
  }

  const 复制工具输出 = async (项: 工具项) => {
    if (await 复制到剪贴板(项.结果)) {
      设工具复制(项.id)
      window.setTimeout(() => 设工具复制((旧) => (旧 === 项.id ? '' : 旧)), 1500)
    } else {
      提示('复制失败：剪贴板不可用', '错')
    }
  }

  const 重新生成回答 = async () => {
    if (!当前 || 忙) return
    const 会话id = 当前
    设聊天错误('')
    设编辑消息(null)
    设忙集合((旧) => new Set(旧).add(会话id))
    try {
      const 结果 = await 桥.聊天.重新生成(会话id)
      if (!结果.ok) {
        设忙集合((旧) => {
          const 新 = new Set(旧)
          新.delete(会话id)
          return 新
        })
        设聊天错误(结果.message || '重新生成失败')
        自动清错误(2600)
        return
      }
      const 列表 = await 桥.消息.列表(会话id, 消息载入条数)
      if (当前引用.current === 会话id) 设消息们(列表)
    } catch (错误) {
      设忙集合((旧) => {
        const 新 = new Set(旧)
        新.delete(会话id)
        return 新
      })
      设聊天错误(`重新生成失败：${错误文本(错误)}`)
      自动清错误(2600)
    }
  }

  const 提交编辑 = async () => {
    if (!当前 || 忙 || !编辑消息) return
    const 文本 = 编辑消息.值.trim()
    if (!文本) {
      设聊天错误('编辑后的内容不能为空')
      自动清错误(2000)
      return
    }
    const 会话id = 当前
    const 消息id = 编辑消息.id
    设聊天错误('')
    设忙集合((旧) => new Set(旧).add(会话id))
    try {
      const 结果 = await 桥.聊天.编辑重发(会话id, 消息id, 文本)
      if (!结果.ok) {
        设忙集合((旧) => {
          const 新 = new Set(旧)
          新.delete(会话id)
          return 新
        })
        设聊天错误(结果.message || '编辑重发失败')
        自动清错误(2600)
        return
      }
      设编辑消息(null)
      const 列表 = await 桥.消息.列表(会话id, 消息载入条数)
      if (当前引用.current === 会话id) 设消息们(列表)
    } catch (错误) {
      设忙集合((旧) => {
        const 新 = new Set(旧)
        新.delete(会话id)
        return 新
      })
      设聊天错误(`编辑重发失败：${错误文本(错误)}`)
      自动清错误(2600)
    }
  }

  const 撤回提问 = async (消息id: string) => {
    if (!当前 || 忙) return
    if (!(await 确认('撤回这一轮提问？它之后的回复会被删除，原提问会放回输入框。', { 确认文字: '撤回' }))) return
    const 会话id = 当前
    设聊天错误('')
    try {
      const 结果 = await 桥.聊天.撤回本轮(会话id, 消息id)
      if (!结果.ok) {
        设聊天错误(结果.message || '撤回失败')
        自动清错误(2400)
        return
      }
      if (当前引用.current === 会话id) {
        设消息们((旧) => {
          const 位置 = 旧.findIndex((项) => 项.id === 消息id)
          return 位置 >= 0 ? 旧.slice(0, 位置) : 旧
        })
      }
      if (结果.恢复消息) {
        写草稿(String(结果.恢复消息.content || ''))
        设附件们(结果.恢复消息.attachments ?? [])
      }
      设聊天错误(`已撤回这一轮提问，删除 ${结果.已删除} 条消息`)
      自动清错误(2400)
    } catch (错误) {
      设聊天错误(`撤回失败：${错误文本(错误)}`)
      自动清错误(2400)
    }
  }

  const 删除回复 = async (消息id: string) => {
    if (!当前 || 忙) return
    if (!(await 确认('删除这条回复？此操作不能撤销。', { 确认文字: '删除' }))) return
    const 会话id = 当前
    try {
      const 结果 = await 桥.聊天.删除消息(会话id, 消息id)
      if (!结果.ok) {
        设聊天错误(结果.message || '删除失败')
        return
      }
      设消息们((旧) => 旧.filter((项) => 项.id !== 消息id))
      void 拉会话()
    } catch (错误) {
      设聊天错误(`删除失败：${错误文本(错误)}`)
    }
  }

  /** 从某条消息分叉：新会话带上这条（含）之前的历史，切过去接着聊 */
  const 从消息分叉 = async (消息id: string) => {
    if (!当前 || !消息id) return
    const 分叉消息 = 消息们.find((项) => 项.id === 消息id)
    try {
      const 结果 = await 桥.会话.分叉(当前, 消息id)
      if (!结果.ok || !结果.会话id) {
        提示任务(结果.message || '分叉失败')
        return
      }
      设当前(结果.会话id)
      await 拉会话()
      提示任务(结果.message || '已分叉到新会话')
      // 从提问处分叉时，新会话里只有问题没有回答：自动补一条回答，避免看起来像空白
      if (分叉消息?.role === 'user') {
        const 新id = 结果.会话id
        window.setTimeout(() => {
          void 桥.聊天.重新生成(新id).catch(() => undefined)
        }, 500)
      }
    } catch (错误) {
      提示任务(`分叉失败：${错误文本(错误)}`)
    }
  }

  const 插入换行 = (框: HTMLTextAreaElement) => {
    const 起 = 框.selectionStart
    const 止 = 框.selectionEnd
    const 新值 = `${草稿.slice(0, 起)}\n${草稿.slice(止)}`
    写草稿(新值)
    window.requestAnimationFrame(() => {
      const 新框 = 输入引用.current
      if (!新框) return
      新框.focus()
      新框.setSelectionRange(起 + 1, 起 + 1)
    })
  }

  const 输入按键 = (事件: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    const 原生 = 事件.nativeEvent as globalThis.KeyboardEvent & { isComposing?: boolean; keyCode?: number }
    if (原生.isComposing || 原生.keyCode === 229) return
    const 框 = 事件.currentTarget

    if (事件.key === 'Enter') {
      if (事件.shiftKey) return
      if (事件.altKey) {
        事件.preventDefault()
        插入换行(框)
        return
      }
      if (事件.ctrlKey || 事件.metaKey) return
      事件.preventDefault()
      void 发送()
      return
    }

    if (事件.key.toLowerCase() === 'j' && (事件.ctrlKey || 事件.metaKey) && !事件.shiftKey) {
      事件.preventDefault()
      插入换行(框)
      return
    }

    if (事件.key === 'Tab' && 忙 && 跟进方式 === '队列' && 草稿.trim()) {
      事件.preventDefault()
      void 发送()
      return
    }

    if (事件.shiftKey || 事件.altKey || 事件.ctrlKey || 事件.metaKey) return
    if (框.selectionStart !== 框.selectionEnd) return

    if (事件.key === 'ArrowUp' && 框.selectionStart === 0 && 用户历史.length) {
      事件.preventDefault()
      if (历史游标.current < 0) {
        历史底稿.current = 草稿
        历史游标.current = 0
      } else {
        历史游标.current = Math.min(用户历史.length - 1, 历史游标.current + 1)
      }
      const 序号 = 历史游标.current
      写草稿(用户历史[序号])
      历史游标.current = 序号
      window.requestAnimationFrame(() => {
        输入引用.current?.setSelectionRange(0, 0)
      })
      return
    }

    if (事件.key === 'ArrowDown' && 历史游标.current >= 0) {
      事件.preventDefault()
      if (历史游标.current === 0) {
        历史游标.current = -1
        写草稿(历史底稿.current)
        window.requestAnimationFrame(() => {
          const 新框 = 输入引用.current
          新框?.setSelectionRange(新框.value.length, 新框.value.length)
        })
        return
      }
      历史游标.current -= 1
      const 序号 = 历史游标.current
      写草稿(用户历史[序号] || '')
      历史游标.current = 序号
      window.requestAnimationFrame(() => {
        const 新框 = 输入引用.current
        新框?.setSelectionRange(新框.value.length, 新框.value.length)
      })
    }
  }

  const 全选任务 = 过滤会话.length > 0 && 过滤会话.every((项) => 选中任务.has(项.id))
  const 菜单任务 = 任务菜单 ? 会话列表.find((项) => 项.id === 任务菜单.id) || null : null
  const 归档显示 = 归档会话
  const 当前会话项 = 会话列表.find((项) => 项.id === 当前)
  const 当前标题 = 当前会话项?.title || (当前 ? '当前对话' : '新对话')
  const 当前上下文 = 任务步?.goal || 当前会话项?.preview || '输入一句话开始，结果会进入右侧工作区'
  const 用户历史 = useMemo(
    () => 消息们.filter((项) => 项.role === 'user').map((项) => String(项.content || '').trim()).filter(Boolean).reverse(),
    [消息们, 当前]
  )
  const 输入字数 = [...草稿].length
  const 输入可发 = Boolean(草稿.trim() || 附件们.length) && 输入字数 <= 最大输入字数
  const 对话为空 = 消息们.length === 0 && !流.文本 && !流.思考 && 工具记录.length === 0

  const 最新思考 = useMemo(
    () => 流.思考 || [...消息们].reverse().find((项) => 项.role === 'assistant' && 项.reasoning)?.reasoning || '',
    [流.思考, 消息们]
  )
  const 执行步骤 = useMemo(() => {
    if (!任务步) return []
    const 计划 = 任务步.plan || []
    if (计划.length) {
      return 计划.map((项) => ({
        标: 项.步骤 || '未命名步骤',
        态: ['pending', 'in_progress', 'completed', 'failed'].includes(项.状态) ? 项.状态 : 'pending'
      }))
    }
    return (任务步.steps || []).slice(-12).map((项) => ({
      标: 项.title || 项.tool || '模型调用',
      态: 项.status === '成功' ? 'completed' : 项.status === '运行中' ? 'in_progress' : 'failed'
    }))
  }, [任务步])
  const 本会话产物 = useMemo(
    () => 任务产物.filter((项) => 项.conversationId === 当前),
    [任务产物, 当前]
  )

  const 上一忙 = useRef(忙)
  useEffect(() => {
    if (上一忙.current && !忙) {
      设思考卡开(false)
      设执行卡开(false)
    }
    上一忙.current = 忙
  }, [忙])

  const 卡置顶 = (键: 对话卡键) => {
    设卡布局((旧) => {
      const 最高 = Math.max(...卡键表.map((项) => 旧[项].z))
      if (旧[键].z === 最高) return 旧
      return { ...旧, [键]: { ...旧[键], z: 最高 + 1 } }
    })
  }

  const 开始卡拖 = (事件: ReactPointerEvent<HTMLElement>, 键: 对话卡键, 模式: '移' | '缩') => {
    if (事件.button !== 0) return
    const 台 = 卡台.current
    if (!台) return
    const 范围 = 台.getBoundingClientRect()
    if (!范围.width || !范围.height) return
    事件.preventDefault()
    事件.stopPropagation()
    卡拖动.current = {
      键,
      模式,
      起点x: 事件.clientX,
      起点y: 事件.clientY,
      框: { ...卡布局[键] },
      台宽: 范围.width,
      台高: 范围.height
    }
    设拖卡(键)
    卡置顶(键)
  }

  useEffect(() => {
    const 移 = (事件: PointerEvent) => {
      const 拖 = 卡拖动.current
      if (!拖) return
      const dx = (事件.clientX - 拖.起点x) / 拖.台宽
      const dy = (事件.clientY - 拖.起点y) / 拖.台高
      设卡布局((旧) => {
        const 原 = 旧[拖.键]
        const 框 = 拖.框
        if (拖.模式 === '移') {
          return {
            ...旧,
            [拖.键]: {
              ...原,
              x: Math.min(1 - 框.w, Math.max(0, 框.x + dx)),
              y: Math.min(1 - 框.h, Math.max(0, 框.y + dy))
            }
          }
        }
        const 最小宽 = Math.min(0.6, Math.max(0.18, 220 / 拖.台宽))
        const 最小高 = Math.min(0.6, Math.max(0.16, 132 / 拖.台高))
        return {
          ...旧,
          [拖.键]: {
            ...原,
            w: Math.min(1 - 框.x, Math.max(最小宽, 框.w + dx)),
            h: Math.min(1 - 框.y, Math.max(最小高, 框.h + dy))
          }
        }
      })
    }
    const 松 = () => {
      if (!卡拖动.current) return
      卡拖动.current = null
      设拖卡('')
      设卡布局((旧) => {
        写本地对象(本地键.四卡布局, 旧)
        return 旧
      })
    }
    window.addEventListener('pointermove', 移)
    window.addEventListener('pointerup', 松)
    window.addEventListener('pointercancel', 松)
    return () => {
      window.removeEventListener('pointermove', 移)
      window.removeEventListener('pointerup', 松)
      window.removeEventListener('pointercancel', 松)
    }
  }, [])

  const 重置卡布局 = () => {
    设卡布局(默认对话卡布局)
    写本地对象(本地键.四卡布局, 默认对话卡布局)
  }

  const 卡框样式 = (键: 对话卡键): CSSProperties => {
    const 框 = 卡布局[键]
    return {
      left: `calc(${框.x * 100}% + 6px)`,
      top: `calc(${框.y * 100}% + 6px)`,
      width: `calc(${框.w * 100}% - 12px)`,
      height: `calc(${框.h * 100}% - 12px)`,
      zIndex: 框.z
    }
  }

  return (
    <div className="x-对话" data-空={对话为空 ? '是' : '否'}>
      {属性.顶栏对话宿主 ? createPortal(
        <div className="x-顶对话管理">
          <button
            type="button"
            className="x-顶对话钮"
            disabled={!当前 || !当前会话项}
            aria-haspopup="menu"
            aria-expanded={标题菜单开}
            title={当前 ? `管理当前对话：${当前标题}` : '新对话'}
            onClick={() => 设标题菜单开((旧) => !旧)}
          >
            <span>{当前标题}</span>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
          </button>
          {标题菜单开 && 当前会话项 ? (
            <div className="x-顶对话菜单" role="menu" aria-label="当前对话管理">
              <button type="button" role="menuitem" onClick={() => { 设标题菜单开(false); void 打开任务文件夹(当前) }}>打开所在文件夹</button>
              <button type="button" role="menuitem" onClick={() => { 设标题菜单开(false); 打开当前浮窗() }}>打开独立浮窗</button>
              <button type="button" role="menuitem" onClick={() => { 设标题菜单开(false); 设改名任务({ id: 当前, 值: 当前会话项.title || '' }) }}>重命名</button>
              <button type="button" role="menuitem" onClick={() => { 设标题菜单开(false); void 导出当前对话() }}>导出</button>
              <button type="button" role="menuitem" onClick={() => { 设标题菜单开(false); void 归档任务(当前会话项, true) }}>归档</button>
              <button type="button" role="menuitem" data-危="是" onClick={() => { 设标题菜单开(false); 设删除任务们([当前]) }}>永久删除</button>
            </div>
          ) : null}
        </div>,
        属性.顶栏对话宿主
      ) : null}

      {/* 结果区唯一挂载点：右侧外扩工作区；关闭时宿主不存在，组件也随之卸载 */}
      {属性.结果区宿主 ? createPortal(
        <Suspense fallback={<载入占位 标题="正在打开结果区" 紧凑 />}>
          <结果区
            会话id={当前}
            任务={任务步}
            产物={本会话产物}
            工作区={任务目录}
            on打开任务页={属性.on去任务页}
            on打开会话={设当前}
            on选择工作区={() => void 选择任务目录()}
            on收起={() => 属性.on结果展开(false)}
            on交给AI={(文本) => {
              写草稿((旧) => (旧.trim() ? `${旧}\n\n${文本}` : 文本))
              window.setTimeout(() => 输入引用.current?.focus(), 0)
            }}
          />
        </Suspense>,
        属性.结果区宿主
      ) : null}

      <div className="x-主区 x-四卡主区">
        <div className="x-四卡台" ref={卡台} data-拖={拖卡 ? '是' : '否'}>
          <section
            className="x-四卡 x-主聊卡"
            style={卡框样式('主聊')}
            onPointerDown={() => 卡置顶('主聊')}
          >
            <header className="x-卡头 x-主聊头" onPointerDown={(事件) => 开始卡拖(事件, '主聊', '移')}>
              <div className="x-卡牌">
                <span className="x-卡标识"><神识标识 尺寸={24} /></span>
                <span className="x-卡题文">
                  <span className="x-卡名">神识</span>
                  <span className="x-卡副" title={当前标题}>{当前标题}</span>
                </span>
              </div>
              <div className="x-卡作" onPointerDown={(事件) => 事件.stopPropagation()}>
                <button
                  type="button"
                  className="x-卡钮"
                  disabled={!当前 || !当前会话项}
                  aria-haspopup="menu"
                  aria-expanded={标题菜单开}
                  title={当前 ? `管理当前对话：${当前标题}` : '新对话'}
                  onClick={() => 设标题菜单开((旧) => !旧)}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>
                </button>
                <button type="button" className="x-卡钮" title="重置四卡布局" aria-label="重置四卡布局" onClick={重置卡布局}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/></svg>
                </button>
              </div>
              {标题菜单开 && 当前会话项 ? (
                <div className="x-卡菜单" role="menu" aria-label="当前对话管理">
                  <button type="button" role="menuitem" onClick={() => { 设标题菜单开(false); void 打开任务文件夹(当前) }}>打开所在文件夹</button>
                  <button type="button" role="menuitem" onClick={() => { 设标题菜单开(false); 打开当前浮窗() }}>打开独立浮窗</button>
                  <button type="button" role="menuitem" onClick={() => { 设标题菜单开(false); 设改名任务({ id: 当前, 值: 当前会话项.title || '' }) }}>重命名</button>
                  <button type="button" role="menuitem" onClick={() => { 设标题菜单开(false); void 导出当前对话() }}>导出</button>
                  <button type="button" role="menuitem" onClick={() => { 设标题菜单开(false); void 归档任务(当前会话项, true) }}>归档</button>
                  <button type="button" role="menuitem" data-危="是" onClick={() => { 设标题菜单开(false); 设删除任务们([当前]) }}>永久删除</button>
                </div>
              ) : null}
            </header>
            <div className="x-卡体 x-主聊体">
        <ChatPanel
          ref={底}
          当前={当前}
          已载会话={已载会话}
          消息们={消息们}
          消息读取错误={消息读取错误}
          on重试载入={() => void 载入消息(当前)}
          库里还有更早={会话消息总数 > 消息载入条数}
          on取更早={取更早消息}
          任务模板们={任务模板们}
          显示工具调用={显示工具调用}
          显示思考过程={显示思考过程}
          流={流}
          工具记录={工具记录}
          工具复制={工具复制}
          忙={忙}
          编辑消息={编辑消息}
          on编辑消息={设编辑消息}
          on提交编辑={() => void 提交编辑()}
          on填入={(文本) => {
            写草稿(文本)
            window.setTimeout(() => 输入引用.current?.focus(), 0)
          }}
          on发送={(文本) => void 发送({ 文本, 附件: [] })}
          朗读中={朗读中}
          on朗读={(文本) => void 朗读文本(文本)}
          on停止朗读={停止朗读}
          复制了={复制了}
          on复制消息={(id, 文本) => void 复制消息(id, 文本)}
          on重新生成={() => void 重新生成回答()}
          on去设置模型={() => 属性.on去设置模型(模型库?.当前模型id)}
          on撤回提问={(消息id) => void 撤回提问(消息id)}
          on删除回复={(消息id) => void 删除回复(消息id)}
          on从这里分叉={(消息id) => void 从消息分叉(消息id)}
          on导出会话={() => void 导出当前对话()}
          on复制工具输出={(项) => void 复制工具输出(项)}
          on引用工具输出={引用工具输出}
          显示跟进推荐={显示跟进推荐}
          显示区块导航={显示区块导航}
          草稿为空={!草稿.trim()}
          任务总览数={任务总览.length}
          划词开={划词开}
          on划词变化={设划词}
          跟随底={跟随底}
          恢复锁={恢复锁}
          精简流程
        />
            </div>
            <span
              className="x-卡缩"
              aria-hidden="true"
              title="拖动缩放"
              onPointerDown={(事件) => 开始卡拖(事件, '主聊', '缩')}
            />
          </section>

          <section
            className="x-四卡 x-思考卡"
            data-开={思考卡开 ? '是' : '否'}
            style={卡框样式('思考')}
            onPointerDown={() => 卡置顶('思考')}
          >
            <header className="x-卡头" onPointerDown={(事件) => 开始卡拖(事件, '思考', '移')}>
              <div className="x-卡牌">
                <span className="x-卡符" aria-hidden="true">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3a6.5 6.5 0 0 0-4 11.6c.8.6 1.3 1.5 1.3 2.4h5.4c0-.9.5-1.8 1.3-2.4A6.5 6.5 0 0 0 12 3Z"/><path d="M9.6 20h4.8M10.4 22h3.2"/></svg>
                </span>
                <span className="x-卡题文">
                  <span className="x-卡名">思考</span>
                  <span className="x-卡副">{最新思考 ? (忙 ? '正在思考' : '本轮思考已折叠') : '暂无思考'}</span>
                </span>
              </div>
              <div className="x-卡作" onPointerDown={(事件) => 事件.stopPropagation()}>
                <button type="button" className="x-卡钮 x-卡折" aria-expanded={思考卡开} onClick={() => 设思考卡开((旧) => !旧)}>
                  {思考卡开 ? '收起' : '展开'}
                </button>
              </div>
            </header>
            <div className="x-卡体 x-思卡体">
              {最新思考 ? <pre className="x-思文">{最新思考}</pre> : <div className="x-卡空">启动一轮任务后，推理过程会出现在这里。</div>}
            </div>
            <span className="x-卡缩" aria-hidden="true" title="拖动缩放" onPointerDown={(事件) => 开始卡拖(事件, '思考', '缩')} />
          </section>

          <section
            className="x-四卡 x-执行卡"
            data-开={执行卡开 ? '是' : '否'}
            style={卡框样式('执行')}
            onPointerDown={() => 卡置顶('执行')}
          >
            <header className="x-卡头" onPointerDown={(事件) => 开始卡拖(事件, '执行', '移')}>
              <div className="x-卡牌">
                <span className="x-卡符" aria-hidden="true">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m7 8 3 4-3 4"/><path d="M13 16h4"/><rect x="3" y="3" width="18" height="18" rx="4"/></svg>
                </span>
                <span className="x-卡题文">
                  <span className="x-卡名">执行</span>
                  <span className="x-卡副">{执行步骤.length ? `${执行步骤.length} 步` : '暂无步骤'}{工具记录.length ? ` · ${工具记录.length} 个工具` : ''}</span>
                </span>
              </div>
              <div className="x-卡作" onPointerDown={(事件) => 事件.stopPropagation()}>
                <button type="button" className="x-卡钮 x-卡折" aria-expanded={执行卡开} onClick={() => 设执行卡开((旧) => !旧)}>
                  {执行卡开 ? '收起' : '展开'}
                </button>
              </div>
            </header>
            <div className="x-卡体 x-执卡体">
              {执行步骤.length ? (
                <ol className="x-执步列">
                  {执行步骤.map((项, 序) => (
                    <li key={`${序}_${项.标}`} className="x-执步" data-态={项.态}>
                      <span className="x-执点" aria-hidden="true">{项.态 === 'completed' ? '✓' : 项.态 === 'failed' ? '!' : 序 + 1}</span>
                      <span>{项.标}</span>
                    </li>
                  ))}
                </ol>
              ) : null}
              {工具记录.length ? (
                <div className="x-执具列">
                  {工具记录.map((项) => {
                    const 耗时 = 项.结束 ? Math.max(0, 项.结束 - 项.开始) : 0
                    return (
                      <details key={项.id} className="x-执具" data-态={项.状态}>
                        <summary>
                          <span className="x-执具态">{项.状态}</span>
                          <b>{项.名}</b>
                          {耗时 ? <em>{耗时 < 1000 ? `${耗时}ms` : `${Math.round(耗时 / 1000)}s`}</em> : null}
                        </summary>
                        {项.参数 ? <pre>{项.参数}</pre> : null}
                        {项.结果 ? <pre>{项.结果}</pre> : null}
                      </details>
                    )
                  })}
                </div>
              ) : null}
              {!执行步骤.length && !工具记录.length ? <div className="x-卡空">执行步骤和工具调用会在这里按时间展开。</div> : null}
            </div>
            <span className="x-卡缩" aria-hidden="true" title="拖动缩放" onPointerDown={(事件) => 开始卡拖(事件, '执行', '缩')} />
          </section>
        </div>

        {划词 ? (
          <div
            className="x-划词条 x-划词文"
            data-位="右键"
            style={{ left: 划词.x, top: 划词.y }}
            onPointerDown={(事件) => 事件.stopPropagation()}
            onMouseDown={(事件) => 事件.preventDefault()}
          >
            {划词动作.map((动作) => (
              <button key={动作} type="button" onClick={() => 划词操作(动作)}>{动作}</button>
            ))}
            {!划词动作.includes('复制') ? (
              <button type="button" onClick={() => 划词操作('复制')}>复制</button>
            ) : null}
          </div>
        ) : null}
        <div className="x-输入区">
          {/* 结构化提问弹窗（ask_user_question 工具） */}
          {提问可见 && 待提问 ? (
            <div className="x-提问卡" role="dialog" aria-label="神识在问你">
              <div className="x-提问头">
                <span className="x-提问标">神识在问</span>
                <button
                  type="button"
                  className="x-提问关"
                  title="取消回答，告诉神识你不想回答这个问题"
                  aria-label="取消"
                  onClick={() => {
                    void 桥.结构化提问取消(待提问.id).catch(() => {})
                    设待提问(null)
                  }}
                >×</button>
              </div>
              <div className="x-提问题干">{待提问.question}</div>
              <div className="x-提问选项" role={待提问.multiple ? 'group' : 'radiogroup'}>
                {待提问.options.map((选项, 序) => {
                  const 选中 = 待提问.multiple ? (提问选中集.has(选项) ? '是' : '否') : (提问单选 === 选项 ? '是' : '否')
                  return (
                    <button
                      key={序}
                      type="button"
                      className="x-提问项"
                      data-选={选中}
                      onClick={() => {
                        if (待提问.multiple) {
                          const 新 = new Set(提问选中集)
                          if (新.has(选项)) 新.delete(选项); else 新.add(选项)
                          设提问选中集(新)
                        } else {
                          设提问单选(选项)
                        }
                      }}
                    >{选项}</button>
                  )
                })}
              </div>
              {待提问.allow_custom ? (
                <input
                  type="text"
                  className="x-提问自选"
                  placeholder={待提问.default_text || '或者直接输入…'}
                  value={提问自定义}
                  onChange={(事件) => 设提问自定义(事件.target.value)}
                />
              ) : null}
              <div className="x-提问底">
                {待提问.multiple ? (
                  <span className="x-小字">勾选多项后点确认</span>
                ) : (
                  <span className="x-小字">选一项后点确认</span>
                )}
                <div className="x-提问底作">
                  <button
                    type="button"
                    className="x-按钮"
                    onClick={() => {
                      void 桥.结构化提问取消(待提问.id).catch(() => {})
                      设待提问(null)
                    }}
                  >跳过</button>
                  <button
                    type="button"
                    className="x-按钮 x-主"
                    disabled={!待提问.multiple && !提问单选 && !提问自定义}
                    onClick={() => {
                      if (!待提问) return
                      const 回答 = 待提问.multiple ? Array.from(提问选中集) : (提问单选 || 提问自定义)
                      if (Array.isArray(回答) && 回答.length === 0 && !提问自定义) return
                      void 桥.结构化提问回复(
                        待提问.id,
                        Array.isArray(回答) && 回答.length ? 回答 : (提问单选 || 提问自定义 || ''),
                        提问自定义 || undefined
                      ).catch(() => {})
                      设待提问(null)
                      设提问选中集(new Set())
                      设提问单选('')
                      设提问自定义('')
                    }}
                  >确认</button>
                </div>
              </div>
            </div>
          ) : null}
          {队列恢复提示 ? (
            <div className="x-队列恢复" role="status">
              <span className="x-排队标">恢复</span>
              <span className="x-排队文">{队列恢复提示}</span>
            </div>
          ) : null}
          {当前排队位 > 0 ? (
            <div className="x-排队条">
              <span className="x-排队标">全局队列</span>
              <span className="x-排队文">本轮排队中，第 {当前排队位} 位</span>
              <button type="button" className="x-排队取消" onClick={() => void 取消排队任务(当前)}>
                取消排队
              </button>
            </div>
          ) : null}
          {任务条项.length ? (
            <div
              className="x-任务步区"
              aria-label="当前任务计划"
              data-展开={任务步展开 ? '是' : '否'}
              onClick={() => 设任务步展开((旧) => !旧)}
            >
              <span className="x-任务步标">执行计划</span>
              <div className="x-任务步条">
                {任务条项.map((项, 序) => (
                  <div
                    key={`${序}_${项.标}`}
                    className="x-任务步"
                    data-态={项.态}
                    title={项.标}
                  >
                    <span className="x-任务步点">
                      {项.态 === 'completed' ? '✓' : 项.态 === 'failed' ? '!' : 序 + 1}
                    </span>
                    <span className="x-任务步名">{项.标}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          {团队说明 || 团队进度.length ? (
            <div className="x-团队区" aria-label="专家团进度">
              <div className="x-团队头">
                <span className="x-团队标">专家团</span>
                <span className="x-团队说明文">{团队说明 || '成员意见收集中…'}</span>
              </div>
              {团队进度.length ? (
                <div className="x-团队卡组">
                  {团队进度.map((项) => (
                    <div key={`${项.角色 || 项.阶段}_${项.名称}`} className="x-团队卡" data-阶段={项.阶段} data-角色={项.角色 || 项.阶段} data-成功={项.成功 === false ? '0' : '1'} title={项.摘要}>
                      <span className="x-团队卡名">
                        {项.角色 === '团长' ? '团长 · ' : 项.角色 === '替补' ? '替补 · ' : ''}
                        {项.名称}
                        {项.成功 === false ? <span className="x-团队卡败">失败</span> : null}
                        {项.耗时ms ? <span className="x-团队卡耗">{Math.round(项.耗时ms / 1000)}s</span> : null}
                      </span>
                      <span className="x-团队卡文">{项.摘要}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {任务目录提示 ? <div className="x-任务栏提示" data-态={/失败|错误|不可用|无法|不能/.test(任务目录提示) ? '错' : '成'} role="status">{任务目录提示}</div> : null}
          {模型库 && !模型库.当前模型id && !模型库.模型列表.length ? (
            <div className="x-未配模型条" role="alert" title="打开「设置 → 模型」接一个云端供应商并填入 API Key，或导入本地 GGUF 模型。">
              <span className="x-未配模型文">
                <b>还没有接入模型</b>，发消息会失败。
              </span>
              <button type="button" className="x-未配模型钮" onClick={() => 属性.on去设置模型('')}>
                去接入
              </button>
            </div>
          ) : null}
          <Composer
            会话id={当前}
            草稿={草稿}
            on草稿={(值) => {
              历史游标.current = -1
              写草稿(值)
            }}
            附件={附件们}
            on添加附件={追加附件}
            on删除附件={(序) => 设附件们((旧) => 旧.filter((_, 位) => 位 !== 序))}
            on删除附件名={(名称) => 设附件们((旧) => {
              const 序 = 旧.findIndex((项) => 项.name === 名称)
              return 序 < 0 ? 旧 : 旧.filter((_, 位) => 位 !== 序)
            })}
            on选择附件={() => void 选择附件()}
            on选择文件夹附件={() => void 选择文件夹附件()}
            on拖入={(事件) => void 拖入附件(事件)}
            on粘贴={(事件) => void 粘贴附件(事件)}
            on按键={输入按键}
            输入引用={输入引用}
            模型库={模型库}
            on选择模型={(id) => void 切换模型(id)}
            on去设置模型={属性.on去设置模型}
            录音中={录音中}
            on语音={() => void (录音中 ? 停止录音() : 开始录音())}
            忙={忙}
            可发送={输入可发}
            on发送={() => void 发送()}
            on停止={() => void 停止()}
            工作目录={任务目录}
            on选择目录={() => void 选择任务目录()}
            执行模式={执行模式}
            on执行模式={(模式) => void 切执行模式(模式)}
            团队id={召集团队}
            团队={专家团队}
            技能={技能们}
            连接器={连接器们}
            on团队={设召集团队}
            任务队列数={属性.任务队列数}
            任务队列开={属性.任务队列开}
            on打开任务队列={属性.on打开任务队列}
            状态区={<>
            {输入字数 > 1000 ? (
              <div className="x-输入字数" id="x-输入字数" data-超={输入字数 > 最大输入字数 ? '是' : '否'}>
                {输入字数 > 最大输入字数
                  ? `超出 ${输入字数 - 最大输入字数} 字，请精简后发送`
                  : `${输入字数.toLocaleString()} / ${最大输入字数.toLocaleString()}`}
              </div>
            ) : null}
            {队列数 > 0 ? (
              <div className="x-语音行">
                <span className="x-小字">已加入发送队列：{队列数} 条；本轮结束后会依次发送。</span>
              </div>
            ) : null}
            {/* F7：多会话并行生成提示——仅当有其他会话在后台生成时显示 */}
            {(() => {
              const 其他运行中 = 全局队列.运行中.filter((id) => id !== 当前)
              if (其他运行中.length === 0) return null
              return (
                <div className="x-并行条" role="status">
                  <span className="x-并行标">
                    {其他运行中.length > 1
                      ? `${其他运行中.length} 个会话正在并行生成`
                      : '另一个会话正在生成'}
                  </span>
                  {其他运行中.map((id) => {
                    const 项 = 会话列表.find((i) => i.id === id)
                    return 项 ? (
                      <button
                        key={id}
                        type="button"
                        className="x-并行片"
                        title="切换到该会话查看生成进度"
                        onClick={() => 设当前(id)}
                      >
                        {项.title || '未命名对话'}
                      </button>
                    ) : null
                  })}
                </div>
              )
            })()}
            {聊天错误 ? (
              <div className="x-聊天错" role="alert" data-连接中={聊天错误 === '正在连接模型…' ? '是' : '否'}>
                <span className="x-聊天错标" aria-hidden="true">!</span>
                <span className="x-聊天错文">{聊天错误}</span>
                {聊天错误.includes('4100') && 模型库?.当前模型id ? (
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    onClick={() => 属性.on去设置模型(模型库.当前模型id)}
                  >
                    前往配置
                  </button>
                ) : null}
                <button
                  type="button"
                  className="x-按钮 x-小钮"
                  onClick={() => {
                    清聊天错误计时()
                    void navigator.clipboard.writeText(聊天错误).then(() => 设聊天错误('错误详情已复制')).catch(() => undefined)
                    自动清错误(1600)
                  }}
                >
                  复制详情
                </button>
                <button type="button" className="x-图标钮 x-聊天错关" aria-label="收起提示" onClick={() => { 清聊天错误计时(); 设聊天错误('') }}>
                  ×
                </button>
              </div>
            ) : null}
            {语音提示 ? (
              <div className="x-语音行">
                <span className="x-小字">{语音提示}</span>
                {语音失败 ? (
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    onClick={() => void 识别录音(语音失败.音频, 语音失败.时长毫秒)}
                  >
                    重试
                  </button>
                ) : null}
              </div>
            ) : null}
            </>}
            辅助信息={<>
              {忙 ? (
                <span className="x-后台条" role="status" aria-live="polite">
                  <span className="x-后台脉冲" aria-hidden="true" />
                  <span>正在后台推进{工具记录.length ? ` · ${工具记录.length} 项` : ''}</span>
                </span>
              ) : null}
              <额度胶囊 />
            </>}
          />
        </div>
      </div>

      {任务菜单 && 菜单任务 ? createPortal(
        <div
          className="x-任务菜单"
          role="menu"
          aria-label={`${菜单任务.title || '未命名'} 的操作`}
          style={{ left: 任务菜单.x, top: 任务菜单.y }}
        >
          <div className="x-任务菜单头">
            <span>会话操作</span>
            <strong title={菜单任务.title}>{菜单任务.title || '未命名'}</strong>
          </div>
          <button
            type="button"
            role="menuitem"
            autoFocus
            onClick={() => {
              设任务菜单(null)
              void 切换置顶(菜单任务)
            }}
          >
            {菜单任务.pinned ? '取消置顶' : '置顶任务'}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              设任务菜单(null)
              进入批量()
            }}
          >
            批量操作
          </button>
          <button type="button" role="menuitem" onClick={() => void 打开任务文件夹(菜单任务.id)}>
            打开文件夹
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              设任务菜单(null)
              设改名任务({ id: 菜单任务.id, 值: 菜单任务.title || '' })
            }}
          >
            重命名
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              设任务菜单(null)
              void 桥.浮窗.打开(菜单任务.id)
                .then((结果) => {
                  if (!结果.ok) 设聊天错误(结果.message)
                })
                .catch((异常) => 设聊天错误(异常 instanceof Error ? 异常.message : String(异常)))
            }}
          >
            打开独立浮窗
          </button>
          <button type="button" role="menuitem" onClick={() => void 保存到工作空间(菜单任务.id)}>
            保存到工作空间
          </button>
          <button type="button" role="menuitem" onClick={() => void 归档任务(菜单任务, true)}>
            归档任务
          </button>
          <div className="x-任务菜单线" />
          <button
            type="button"
            role="menuitem"
            data-危="是"
            onClick={() => {
              设任务菜单(null)
              设删除任务们([菜单任务.id])
            }}
          >
            删除任务
          </button>
        </div>,
        document.body
      ) : null}

      {项目菜单 ? (() => {
        const 菜单项目 = 项目们.find((项) => 项.id === 项目菜单.id)
        if (!菜单项目) return null
        return createPortal(
          <div
            className="x-任务菜单"
            role="menu"
            aria-label={`${菜单项目.name} 的项目操作`}
            style={{ left: 项目菜单.x, top: 项目菜单.y }}
          >
            <div className="x-任务菜单头">
              <span>工作项目</span>
              <strong title={菜单项目.name}>{菜单项目.name}</strong>
            </div>
            <button
              type="button"
              role="menuitem"
              autoFocus
              onClick={() => {
                设项目菜单(null)
                void 新建工作任务(菜单项目.id)
              }}
            >
              新建工作任务
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                设项目菜单(null)
                设改名项目({ id: 菜单项目.id, 值: 菜单项目.name })
              }}
            >
              重命名项目
            </button>
            <div className="x-任务菜单线" />
            <button
              type="button"
              role="menuitem"
              data-危="是"
              onClick={() => {
                设项目菜单(null)
                void 删除项目(菜单项目)
              }}
            >
              删除项目
            </button>
          </div>,
          document.body
        )
      })() : null}

      {改名项目 ? (
        <div
          className="x-轻遮罩"
          onMouseDown={(事件) => {
            if (事件.target === 事件.currentTarget) 设改名项目(null)
          }}
          onKeyDown={(事件) => {
            if (事件.key === 'Escape') 设改名项目(null)
          }}
        >
          <form
            className="x-轻模态"
            role="dialog"
            aria-modal="true"
            aria-labelledby="x-项目改名标题"
            onSubmit={(事件) => {
              事件.preventDefault()
              void 提交项目改名()
            }}
          >
            <h3 id="x-项目改名标题">重命名工作项目</h3>
            <p>只改项目名称，任务、文件和产物都不动。</p>
            <input
              autoFocus
              value={改名项目.值}
              maxLength={40}
              onChange={(事件) => 设改名项目((旧) => (旧 ? { ...旧, 值: 事件.target.value } : 旧))}
            />
            <div className="x-轻模态钮">
              <button type="button" onClick={() => 设改名项目(null)}>取消</button>
              <button type="submit">保存</button>
            </div>
          </form>
        </div>
      ) : null}

      {改名任务 ? (
        <div
          className="x-轻遮罩"
          onMouseDown={(事件) => {
            if (事件.target === 事件.currentTarget) 设改名任务(null)
          }}
          onKeyDown={(事件) => {
            if (事件.key === 'Escape') 设改名任务(null)
          }}
        >
          <form
            className="x-轻模态"
            role="dialog"
            aria-modal="true"
            aria-labelledby="x-改名标题"
            onSubmit={(事件) => {
              事件.preventDefault()
              void 提交改名()
            }}
          >
            <h3 id="x-改名标题">重命名任务</h3>
            <p>只改显示名称，任务消息和产物不受影响。</p>
            <input
              autoFocus
              value={改名任务.值}
              maxLength={40}
              placeholder="输入任务名称"
              onChange={(事件) => 设改名任务({ ...改名任务, 值: 事件.target.value })}
            />
            <div className="x-轻脚">
              <span>{改名任务.值.trim().length}/40</span>
              <button type="button" onClick={() => 设改名任务(null)}>取消</button>
              <button type="submit" data-主="是" disabled={!改名任务.值.trim()}>保存</button>
            </div>
          </form>
        </div>
      ) : null}

      {删除任务们.length ? (
        <div
          className="x-轻遮罩"
          onMouseDown={(事件) => {
            if (事件.target === 事件.currentTarget) 设删除任务们([])
          }}
          onKeyDown={(事件) => {
            if (事件.key === 'Escape') 设删除任务们([])
          }}
        >
          <div className="x-轻模态" role="alertdialog" aria-modal="true" aria-labelledby="x-删除标题">
            <h3 id="x-删除标题">{删除任务们.length > 1 ? `删除 ${删除任务们.length} 个任务？` : '删除这个任务？'}</h3>
            <p>任务消息、运行记录与工作区索引会一并移除；工作目录里的原文件不会被删除。此操作不能撤销。</p>
            <div className="x-轻脚">
              <button type="button" onClick={() => 设删除任务们([])}>取消</button>
              <button type="button" data-危="是" autoFocus onClick={() => void 执行删除任务()}>确认删除</button>
            </div>
          </div>
        </div>
      ) : null}

      {工作区弹窗 ? createPortal(
        <div
          className="x-工作区遮罩"
          onMouseDown={(事件) => {
            if (事件.target === 事件.currentTarget && !工作区创建中) 设工作区弹窗(null)
          }}
          onKeyDown={(事件) => {
            if (事件.key === 'Escape' && !工作区创建中) 设工作区弹窗(null)
          }}
        >
          <form
            className="x-工作区弹窗"
            role="dialog"
            aria-modal="true"
            aria-labelledby="x-工作区标题"
            onSubmit={(事件) => {
              事件.preventDefault()
              void 提交新建工作区()
            }}
          >
            <header className="x-工作区头">
              <h3 id="x-工作区标题">新建工作区</h3>
              <button type="button" aria-label="关闭" disabled={工作区创建中} onClick={() => 设工作区弹窗(null)}>×</button>
            </header>

            <div className="x-工作区体">
              <label className="x-工作区字段">
                <span className="x-工作区题">文件所在位置</span>
                <span className="x-工作区位置">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="4.5" width="18" height="12" rx="1.6" />
                    <path d="M9 20.5h6M12 16.5v4" />
                  </svg>
                  此电脑
                  <svg className="x-工作区位置箭" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
                </span>
              </label>

              <div className="x-工作区字段">
                <span className="x-工作区题">源文件夹</span>
                <button type="button" className="x-工作区源" data-有={工作区弹窗.文件夹 ? '是' : '否'} onClick={() => void 选择工作区文件夹()}>
                  {工作区弹窗.文件夹 ? (
                    <>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                        <path d="M2 5.4c0-.8.6-1.4 1.4-1.4h4.6l1.8 2h8.4c.8 0 1.4.6 1.4 1.4v9.2c0 .8-.6 1.4-1.4 1.4H3.4C2.6 18 2 17.4 2 16.6V5.4Z" />
                      </svg>
                      <span className="x-工作区源路径" title={工作区弹窗.文件夹}>{工作区弹窗.文件夹}</span>
                      <span className="x-工作区源换">更换</span>
                    </>
                  ) : (
                    <>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                        <path d="M2 5.4c0-.8.6-1.4 1.4-1.4h4.6l1.8 2h8.4c.8 0 1.4.6 1.4 1.4v9.2c0 .8-.6 1.4-1.4 1.4H3.4C2.6 18 2 17.4 2 16.6V5.4Z" />
                      </svg>
                      点击添加可读写文件夹
                    </>
                  )}
                </button>
              </div>

              <label className="x-工作区字段">
                <span className="x-工作区题">工作区名称</span>
                <input
                  className="x-工作区输入"
                  autoFocus
                  value={工作区弹窗.名}
                  maxLength={40}
                  placeholder="输入名称…"
                  onChange={(事件) => 设工作区弹窗((旧) => (旧 ? { ...旧, 名: 事件.target.value } : 旧))}
                />
              </label>

              <div className="x-工作区字段">
                <span className="x-工作区题">工作区图标</span>
                <div className="x-工作区图标组" role="radiogroup" aria-label="工作区图标">
                  {工作区图标们.map((项) => (
                    <button
                      key={项.id}
                      type="button"
                      role="radio"
                      aria-checked={工作区弹窗.图标 === 项.id}
                      aria-label={项.名}
                      title={项.名}
                      className="x-工作区图标"
                      data-选={工作区弹窗.图标 === 项.id ? '是' : '否'}
                      style={{ color: 工作区弹窗.图标 === 项.id ? 'var(--x-主)' : 'var(--x-次)' }}
                      onClick={() => 设工作区弹窗((旧) => (旧 ? { ...旧, 图标: 项.id } : 旧))}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d={项.路径} />
                      </svg>
                    </button>
                  ))}
                </div>
              </div>

              <div className="x-工作区字段">
                <span className="x-工作区题">工作区颜色</span>
                <div className="x-工作区色组" role="radiogroup" aria-label="工作区颜色">
                  {工作区颜色们.map((项) => (
                    <button
                      key={项.id}
                      type="button"
                      role="radio"
                      aria-checked={工作区弹窗.颜色 === 项.id}
                      aria-label={项.id}
                      title={项.id}
                      className="x-工作区色"
                      data-选={工作区弹窗.颜色 === 项.id ? '是' : '否'}
                      style={{ background: `var(${项.变量})` }}
                      onClick={() => 设工作区弹窗((旧) => (旧 ? { ...旧, 颜色: 项.id } : 旧))}
                    />
                  ))}
                </div>
              </div>

              <div className="x-工作区分割" />

              <label className="x-工作区索引">
                <span>
                  <strong>工作区索引</strong>
                  <em>建立工作区索引可增强上下文理解能力，从而提升智能体回复准确性。</em>
                </span>
                <input
                  type="checkbox"
                  checked={工作区弹窗.索引}
                  disabled={!工作区弹窗.文件夹}
                  onChange={(事件) => 设工作区弹窗((旧) => (旧 ? { ...旧, 索引: 事件.target.checked } : 旧))}
                />
                <i className="x-工作区开关" aria-hidden="true" />
              </label>
            </div>

            <footer className="x-工作区脚">
              <button type="button" disabled={工作区创建中} onClick={() => 设工作区弹窗(null)}>取消</button>
              <button type="submit" data-主="是" disabled={工作区创建中 || !工作区弹窗.名.trim()}>
                {工作区创建中 ? '创建中…' : '创建'}
              </button>
            </footer>
          </form>
        </div>,
        document.body
      ) : null}

      {属性.神识展开 && 属性.神识列表宿主 ? createPortal(
        <会话抽屉
          嵌入
          开
          关={属性.on关闭会话抽屉}
          会话列表={会话列表}
          归档会话={归档会话}
          当前={当前}
          会话载入={会话载入}
          会话读取错误={会话读取错误}
          项目们={项目们}
          任务总览={任务总览}
          运行中id集合={new Set(全局队列.运行中)}
          任务展开={任务展开}
          归档开={归档开}
          批量={批量}
          选中任务={选中任务}
          on切会话={(id) => 设当前(id)}
          on新建={() => void 新建()}
          on新建工作区={() => void 新建工作区()}
          on新建工作任务={(项目id) => void 新建工作任务(项目id)}
          on打开收件箱={属性.on打开收件箱}
          on重试拉取={() => void 拉会话(true)}
          on切换任务展开={() => 设任务展开((旧) => !旧)}
          on切换归档开={() => 设归档开((旧) => !旧)}
          on批量开始={进入批量}
          on批量取消={退出批量}
          on切换选中={切换选中}
          on全选切换={() => 设选中任务(全选任务 ? new Set() : new Set(过滤会话.map((项) => 项.id)))}
          on批量归档={() => void 批量归档()}
          on请求批量删除={() => 设删除任务们(Array.from(选中任务))}
          on请求单任务删除={(id) => 设删除任务们([id])}
          on打开任务菜单={(id, 位置) => {
            const 项 = 会话列表.find((i) => i.id === id) || 归档会话.find((i) => i.id === id)
            if (项) 打开任务菜单(位置.x, 位置.y, 项)
          }}
          on恢复归档={(id) => {
            const 项 = 归档会话.find((i) => i.id === id)
            if (项) void 归档任务(项, false)
          }}
          当前项目id={会话列表.find((项) => 项.id === 当前)?.项目id || ''}
          on选中项目={(id) => 选中项目(id)}
          on打开项目菜单={(id, 位置) => 打开项目菜单(id, 位置)}
          on切换置顶={(id) => {
            const 项 = 会话列表.find((i) => i.id === id)
            if (项) void 切换置顶(项)
          }}
          on请求改名={(id) => {
            const 项 = 会话列表.find((i) => i.id === id) || 归档会话.find((i) => i.id === id)
            if (项) 设改名任务({ id, 值: 项.title || '' })
          }}
          on请求打开文件夹={打开任务文件夹}
          on请求保存工作空间={保存到工作空间}
        />,
        属性.神识列表宿主
      ) : null}

      {/* F10：首次使用引导浮层；完成后写入 localStorage 标记 */}
      {!引导已完 && 引导步 < 3 ? (
        <div
          className="x-引导遮罩"
          role="dialog"
          aria-modal="true"
          aria-label="首次使用引导"
          tabIndex={-1}
          ref={(el) => { if (el) el.focus() }}
          onMouseDown={(事件) => {
            if (事件.target === 事件.currentTarget) 结束引导()
          }}
          onKeyDown={(事件) => {
            if (事件.key === 'Escape') 结束引导()
          }}
        >
          <div className="x-引导卡">
            <div className="x-引导步">第 {引导步 + 1} / 3 步</div>
            <h3>{引导步骤[引导步].题}</h3>
            <p>{引导步骤[引导步].文}</p>
            {引导步 === 1 ? (
              <button type="button" className="x-引导去" onClick={() => void 新建工作区()}>去建工作区</button>
            ) : null}
            <div className="x-引导脚">
              <button type="button" onClick={结束引导}>跳过</button>
              {引导步 < 2 ? (
                <button type="button" data-主="是" onClick={() => 设引导步((旧) => 旧 + 1)}>下一步</button>
              ) : (
                <button type="button" data-主="是" onClick={结束引导}>开始使用</button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/* ============================== 悬赏 ============================== */


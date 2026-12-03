import {
  isValidElement,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode
} from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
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
  确认请求,
  工具调用请求,
  附件内容,
  模型库概览,
  项目,
  技能信息,
  连接器信息,
  AI权限
} from '../../共享/类型'
import { 模型快速选择 } from './模型配置'
import { use全局队列 } from './队列状态'
import { 错误文本 } from './反馈'
import { 额度胶囊 } from './额度胶囊'
import { 加载失败 } from './状态块'
import { 结果区 } from './结果区'
import { 交互内容 } from './交互内容'
import { 跟进推荐条 } from './跟进推荐'
import { 提示词增强弹层 } from './提示词增强'
import { 播放提示音 } from './音频'
import { 编码录音Wav, 音频对象地址 } from './音频'
import { 接入向导 } from './接入向导'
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
  短路径,
  复制到剪贴板,
  估算上下文用量
} from './壳工具'
import {
  注册快速发送器,
  注册新建会话器,
  消费待新会话,
  取快速待发文本,
  清空快速待发文本
} from './快速通道'
import { 会话抽屉 } from './对话面-会话抽屉'
import { 对话面空态 } from './对话面-空态'

/**
 * 对话主界面：会话列表、消息流、输入框、工具卡、审批条与上下文用量。
 * 从应用壳拆出，壳层只负责导航、设置抽屉与全局搜索。
 */

/** 输入与附件上限，和壳层的其余常量一样固定在这里 */
const 最大输入字数 = 20000
const 最大附件数 = 10
interface 工具项 {
  id: string
  名: string
  状态: '运行' | '完成' | '失败'
  参数: string
  结果: string
  开始: number
  结束?: number
}

interface 流状态 {
  文本: string
  思考: string
  工具: 工具项[]
  /** 本轮路由/折叠/缓存的可见说明，最多留 4 条 */
  推理: string[]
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

function 消息时刻(时间?: number | null): string {
  if (!时间) return ''
  const 日 = new Date(时间)
  if (Number.isNaN(日.getTime())) return ''
  return `${String(日.getHours()).padStart(2, '0')}:${String(日.getMinutes()).padStart(2, '0')}`
}

/** 代码块：保留语言标签与一键复制，长代码只在块内横向滚动。 */
function 代码块(属性: { children?: ReactNode }) {
  const [已复制, 设已复制] = useState(false)
  const 子 = 属性.children
  let 原文 = ''
  let 语言 = ''
  if (isValidElement<{ children?: ReactNode; className?: string }>(子)) {
    原文 = String(子.props.children ?? '').replace(/\n$/, '')
    语言 = String(子.props.className || '').replace(/^language-/, '')
  }
  const 复制 = async () => {
    if (!原文) return
    const 成 = await 复制到剪贴板(原文)
    if (!成) return
    设已复制(true)
    window.setTimeout(() => 设已复制(false), 1600)
  }
  return (
    <div className="x-码块">
      <div className="x-码头">
        <span className="x-码语言">{语言 || '代码'}</span>
        <button type="button" className="x-码复制" onClick={() => void 复制()} aria-label="复制代码块">
          {已复制 ? '已复制' : '复制'}
        </button>
      </div>
      <pre>{子}</pre>
    </div>
  )
}

/** 流式输出时代码围栏可能还没闭合，显示前临时补齐，避免半截代码闪成普通文本。 */
function 补齐流式围栏(文本: string): string {
  const 围栏数 = (文本.match(/```/g) || []).length
  return 围栏数 % 2 === 1 ? `${文本}\n\`\`\`` : 文本
}

/**
 * 助手正文按 Markdown 渲染；用户原文保持纯文本，避免把用户输入当格式解析。
 * 用 memo 锁住「文本没变就不重解析」：流式生成时每个增量都会让整个对话面重渲染，
 * 若不拦截，界面里每一条历史消息的 Markdown 都会被重新解析一遍。
 */
const 富文本 = memo(function 富文本(属性: { 文本: string }) {
  return (
    <div className="x-富文本">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
          pre: ({ children }) => <代码块>{children}</代码块>
        }}
      >
        {属性.文本}
      </ReactMarkdown>
    </div>
  )
})

function 附件署名(附件: 附件内容[]): string {
  return 附件.map((项) => `${项.name}（${字节大小(项.size)}）`).join('、')
}

/* ============================== 对话 ============================== */

export function 对话面(属性: {
  on去设置模型: (id?: string) => void
  on去设置页?: (页: string) => void
  模型刷新键: number
  初会话?: string
  自动朗读?: boolean
  on去任务页?: () => void
  on当前会话?: (id: string) => void
  会话抽屉开: boolean
  on关会话抽屉: () => void
}) {
  const [会话列表, 设会话列表] = useState<会话[]>([])
  const [会话载入, 设会话载入] = useState(true)
  const [会话读取错误, 设会话读取错误] = useState('')
  const 会话请求序号 = useRef(0)
  const [当前, 设当前] = useState(属性.初会话 || '')
  const [消息们, 设消息们] = useState<消息[]>([])
  /** 消息列表首屏只挂最近这些条，避免几百条长会话一进来就卡住；向上翻可继续加批 */
  const [可见条数, 设可见条数] = useState(80)
  const [上下文预算, 设上下文预算] = useState(0)
  useEffect(() => {
    const 读预算 = () => {
      void 桥.设置
        .读取()
        .then((项) => 设上下文预算(Number(项.contextTokenBudget) || 0))
        .catch(() => {})
    }
    读预算()
    window.addEventListener('focus', 读预算)
    return () => window.removeEventListener('focus', 读预算)
  }, [])
  /** 对话里是否展示工具调用与思考片段：由设置项驱动，设置保存后即时生效 */
  const [显示工具调用, 设显示工具调用] = useState(true)
  const [显示思考过程, 设显示思考过程] = useState(true)
  useEffect(() => {
    const 读显示设置 = () => {
      void 桥.设置
        .读取()
        .then((项) => {
          设显示工具调用(项.开放爪.常规.聊天显示工具调用 !== false)
          设显示思考过程(项.开放爪.常规.聊天显示思考 !== false)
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
  const 现场快照 = useRef<会话现场>(空现场())
  const 前会话 = useRef(当前)
  /**
   * 增量先入缓冲区，按帧合并成一次状态更新。
   * 模型每秒可能吐几十上百个增量，逐条 setState 会让整个对话面每秒重渲染几十次。
   */
  const 增缓冲 = useRef<{ 文本: string; 思考: string; 推理: string[]; 帧: number }>({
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
      推理: 推理.length ? [...旧.推理, ...推理].slice(-4) : 旧.推理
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
  const [聊天错误, 设聊天错误] = useState('')
  const [展开工具, 设展开工具] = useState('')
  /** 长工具输出单独展开全文，避免默认 600 字截断后看不到关键报错 */
  const [工具全文, 设工具全文] = useState('')
  const [工具复制, 设工具复制] = useState('')
  const [工具记录, 设工具记录] = useState<工具项[]>([])
  const [待确认, 设待确认] = useState<确认请求 | null>(null)
  /** 「本会话都允许」需要点两次才生效，避免手滑把权限授予整个会话 */
  const [确认持久, 设确认持久] = useState(false)
  const [划词, 设划词] = useState<{ x: number; y: number; 文本: string } | null>(null)
  const [划词开, 设划词开] = useState(true)
  const [跟进方式, 设跟进方式] = useState<'引导' | '队列'>('队列')
  const 待发队列 = useRef<Record<string, Array<{ 会话id: string; 文本: string; 附件: 附件内容[]; 团队id?: string }>>>({})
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
  const [结果开, 设结果开] = useState(() => window.innerWidth >= 1440 && 读本地(本地键.结果区) !== '收')
  const 结果开自动 = useRef(false)
  const [窄窗, 设窄窗] = useState(() => window.innerWidth < 1440)
  const [环境开, 设环境开] = useState(false)
  const [高级开, 设高级开] = useState(false)
  const [已载会话, 设已载会话] = useState('')
  const [消息读取错误, 设消息读取错误] = useState('')
  const 任务已打开 = useRef('')
  const 待看新任务 = useRef(false)
  const 跟随底 = useRef(true)
  const 恢复锁 = useRef(false)
  const 待恢复滚动 = useRef<number | null>(null)
  const 滚动保存器 = useRef<number | null>(null)
  const [任务展开, 设任务展开] = useState(false)
  const [归档会话, 设归档会话] = useState<会话[]>([])
  const [归档开, 设归档开] = useState(false)
  const [批量, 设批量] = useState(false)
  const [选中任务, 设选中任务] = useState<Set<string>>(() => new Set())
  const [任务菜单, 设任务菜单] = useState<{ id: string; x: number; y: number } | null>(null)
  const [改名任务, 设改名任务] = useState<{ id: string; 值: string } | null>(null)
  const [删除任务们, 设删除任务们] = useState<string[]>([])
  const [保存中, 设保存中] = useState(false)
  const [任务模板们, 设任务模板们] = useState<任务模板[]>([])
  const [项目们, 设项目们] = useState<项目[]>([])
  const [技能们, 设技能们] = useState<技能信息[]>([])
  const [连接器们, 设连接器们] = useState<连接器信息[]>([])
  const [能力开, 设能力开] = useState(false)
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
  const [增强开, 设增强开] = useState(false)
  const [增强原文, 设增强原文] = useState('')
  const [推荐隐藏, 设推荐隐藏] = useState(false)
  const [拖拽中, 设拖拽中] = useState(false)
  const [思考展开集, 设思考展开集] = useState<Set<string>>(new Set())
  const [任务步展开, 设任务步展开] = useState(false)
  const [输入焦点, 设输入焦点] = useState(false)
  const [模型库, 设模型库] = useState<模型库概览 | null>(null)
  const [向导开, 设向导开] = useState(false)
  const 向导已提示 = useRef(false)
  const 确认队列 = useRef<确认请求[]>([])
  const 底 = useRef<HTMLDivElement | null>(null)
  const [录音中, 设录音中] = useState(false)
  const [语音提示, 设语音提示] = useState('')
  const [回底, 设回底] = useState(false)
  const [复制了, 设复制了] = useState('')
  const [编辑消息, 设编辑消息] = useState<{ id: string; 值: string } | null>(null)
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
    // 炼神调度发布新任务后广播 炼神:事件；转成页面内事件，让悬赏面刷新角标/列表。
    const 停 = 桥.事件.炼神(() => {
      window.dispatchEvent(new CustomEvent('神识:炼神更新'))
    })
    return 停
  }, [])

  useEffect(() => {
    当前引用.current = 当前
    属性.on当前会话?.(当前)
    历史游标.current = -1
    历史底稿.current = ''
    if (!当前) {
      设已载会话('')
      return
    }
    设草稿(读本地(`${本地键.草稿}${当前}`))
    设推荐隐藏(false)
    设聊天错误('')
    设已载会话('')
    const 存滚动 = 读本地(`${本地键.滚动}${当前}`)
    待恢复滚动.current = 存滚动 ? Number(存滚动) : null
    跟随底.current = !存滚动
    恢复锁.current = false
    待看新任务.current = false
    任务已打开.current = ''
  }, [当前])

  useLayoutEffect(() => {
    const 框 = 输入引用.current
    if (!框) return
    框.style.height = 'auto'
    const 目标 = Math.min(200, Math.max(44, 框.scrollHeight))
    框.style.height = `${目标}px`
    框.style.overflowY = 框.scrollHeight > 200 ? 'auto' : 'hidden'
  }, [草稿, 当前])

  useEffect(() => {
    const 处理宽度 = () => {
      const 窄 = window.innerWidth < 1440
      设窄窗(窄)
      if (窄) {
        结果开自动.current = true
        设结果开(false)
        设环境开(false)
      } else if (读本地(本地键.结果区) !== '收') {
        结果开自动.current = true
        设结果开(true)
      }
    }
    处理宽度()
    window.addEventListener('resize', 处理宽度)
    return () => window.removeEventListener('resize', 处理宽度)
  }, [])

  useEffect(() => {
    const 任务id = 任务步?.id || ''
    if (!任务id) return
    if (!待看新任务.current) {
      任务已打开.current = 任务id
      return
    }
    if (任务id !== 任务已打开.current) {
      任务已打开.current = 任务id
      待看新任务.current = false
      // 只有这一轮真的有产物或多步计划时才自动铺开结果区，简单问答不再挤窄对话
      const 值得展开 = (任务步?.artifactsCount ?? 0) > 0 || (任务步?.plan?.length ?? 0) > 1
      if (值得展开) {
        结果开自动.current = true
        设结果开(true)
      }
    }
  }, [任务步])

  useEffect(() => {
    if (结果开自动.current) {
      结果开自动.current = false
      return
    }
    写本地(本地键.结果区, 结果开 ? '开' : '收')
  }, [结果开])

  useEffect(() => {
    if (!窄窗 || !结果开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') { 结果开自动.current = true; 设结果开(false) }
    }
    window.addEventListener('keydown', 按键)
    return () => window.removeEventListener('keydown', 按键)
  }, [窄窗, 结果开])

  useEffect(() => {
    if (!环境开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape') return
      设环境开(false)
    }
    const 点外 = (事件: PointerEvent) => {
      const 目标 = 事件.target as Element | null
      if (!目标?.closest('.x-环境组')) 设环境开(false)
    }
    window.addEventListener('keydown', 按键)
    document.addEventListener('pointerdown', 点外, true)
    return () => {
      window.removeEventListener('keydown', 按键)
      document.removeEventListener('pointerdown', 点外, true)
    }
  }, [环境开])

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
        设划词开(Boolean(值.开放爪?.常规?.AI划词工具栏))
        设跟进方式(值.开放爪?.常规?.多条消息跟进 === '引导' ? '引导' : '队列')
        const 开 = Boolean(值.开放爪?.语音?.朗读响应)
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

  useEffect(() => {
    void 拉会话(true)
    void 桥.模型库.概览().then(设模型库).catch(() => undefined)
    void 桥.项目.列表().then(设项目们).catch(() => 设项目们([]))
    void 桥.任务.模板().then(设任务模板们).catch(() => 设任务模板们([]))
    void 桥.任务.列表(120).then(设任务总览).catch(() => 设任务总览([]))
    void 桥.技能.列表().then((列表) => 设技能们(列表.filter((项) => 项.enabled))).catch(() => 设技能们([]))
    void 桥.连接器.列表().then(设连接器们).catch(() => 设连接器们([]))
    void 桥.任务.产物总览(200).then(设任务产物).catch(() => {})
  }, [属性.模型刷新键])

  // 没有任何模型时主动引导接入：首屏只有一个发不出去的输入框，用户会以为软件坏了
  useEffect(() => {
    if (!模型库 || 模型库.模型列表.length > 0 || 向导已提示.current) return
    向导已提示.current = true
    设向导开(true)
  }, [模型库])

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
      const 概览 = await 桥.模型库.设为当前(id)
      设模型库(概览)
      设聊天错误('')
    } catch (原因) {
      设聊天错误(错误文本(原因))
    }
  }

  const 载入消息 = async (会话id: string) => {
    设消息读取错误('')
    设已载会话('')
    try {
      const 列表 = await 桥.消息.列表(会话id)
      if (当前引用.current !== 会话id) return
      设消息们(列表)
      设已载会话(会话id)
    } catch (错误) {
      if (当前引用.current !== 会话id) return
      设消息们([])
      设已载会话(会话id)
      设消息读取错误(错误文本(错误))
    }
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
      增缓冲.current.文本 = ''
      增缓冲.current.思考 = ''
      增缓冲.current.推理 = []
      if (增缓冲.current.帧) window.cancelAnimationFrame(增缓冲.current.帧)
      增缓冲.current.帧 = 0
      if (上一) {
        const 现场 = 现场快照.current
        const 流 = 现场.流
        if (流.文本 || 流.思考 || 现场.工具.length || 现场.团队进度.length || 现场.团队说明) {
          现场缓存.current.set(上一, 现场)
        }
      }
      const 已有 = 现场缓存.current.get(当前)
      现场缓存.current.delete(当前)
      const 目标 = 已有 ?? 空现场()
      现场快照.current = 目标
      设流(目标.流)
      设工具记录(目标.工具)
      设团队进度(目标.团队进度)
      设团队说明(目标.团队说明)
    }
    // 切换会话时先清掉上一条会话的消息，避免在载入期间看到不属于当前会话的内容。
    设消息们([])
    设可见条数(80)
    设编辑消息(null)
    void 载入消息(当前)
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

  const 切执行模式 = async (模式: '自动' | '规划' | '问答') => {
    if (!当前 || 模式 === 执行模式) return
    const 原来 = 执行模式
    设执行模式(模式)
    try {
      const 结果 = await 桥.任务.设执行模式(当前, 模式)
      设任务目录提示(结果.message)
    } catch (错误) {
      设执行模式(原来)
      设任务目录提示(`执行方式切换失败：${错误文本(错误)}`)
    }
    window.setTimeout(() => 设任务目录提示(''), 2400)
  }

  const 切权限 = async (权限: AI权限) => {
    if (!当前 || 权限 === 会话权限) return
    设会话权限(权限)
    写本地(本地键.上次权限, 权限)
    try {
      await 桥.会话.设置权限(当前, 权限)
      设会话列表((旧) => 旧.map((项) => (项.id === 当前 ? { ...项, permission: 权限 } : 项)))
      设任务目录提示(`本会话已切换为${权限}权限`)
    } catch (错误) {
      设任务目录提示(`权限切换失败：${错误文本(错误)}`)
      设会话权限(会话列表.find((项) => 项.id === 当前)?.permission || '标准')
    }
    window.setTimeout(() => 设任务目录提示(''), 2400)
  }

  const 提示任务 = (消息: string) => {
    设任务目录提示(消息)
    window.setTimeout(() => 设任务目录提示(''), 2600)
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
      await 桥.会话.归档(项.id, 归档)
      await 拉会话()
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
    const 宽 = 320
    const 高 = 400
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
      await 桥.会话.删除多个(名单)
      设删除任务们([])
      退出批量()
      await 拉会话()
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

  const 插入技能 = (名: string) => {
    写草稿((旧) => `${旧}${旧 && !旧.endsWith(' ') ? ' ' : ''}@${名} `)
    设能力开(false)
    window.setTimeout(() => 输入引用.current?.focus(), 0)
  }

  const 插入连接器 = (名: string) => {
    写草稿((旧) => `${旧}${旧 && !旧.endsWith(' ') ? ' ' : ''}请优先用 search_connectors 检索连接器「${名}」的条目。`)
    设能力开(false)
    window.setTimeout(() => 输入引用.current?.focus(), 0)
  }

  const 选任务目录 = async () => {
    if (!当前) return
    const 结果 = await 桥.任务.选工作区(当前)
    if (结果.ok && 结果.目录) {
      设任务目录(结果.目录)
      写本地(本地键.上次目录, 结果.目录)
    }
    设任务目录提示(结果.message)
    window.setTimeout(() => 设任务目录提示(''), 2200)
  }

  const 清任务目录 = async () => {
    if (!当前) return
    const 结果 = await 桥.任务.设工作区(当前, '')
    设任务目录('')
    写本地(本地键.上次目录, '')
    设任务目录提示(结果.message)
    window.setTimeout(() => 设任务目录提示(''), 2200)
  }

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
  // 确认请求带会话 id：别的会话的审批不能盖在当前会话上，否则用户会误以为是在审批眼前的对话
  const 确认可见 = Boolean(待确认 && (!待确认.会话id || 待确认.会话id === 当前))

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
      window.setTimeout(() => 设聊天错误(''), 2200)
    }
  }

  useEffect(() => {
    const 停 = 桥.事件.聊天((事件: 聊天事件) => {
      const 会话id = 'conversationId' in 事件 ? String(事件.conversationId || '') : ''
      const 是收尾 = 事件.type === '完成' || 事件.type === '错误' || 事件.type === '排队取消'
      // 增量只喂给当前会话；收尾必须处理，否则用户切走后该会话的忙锁永远不释放
      if (!是收尾 && 会话id !== 当前引用.current) return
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
        增缓冲.current.推理.push(`${事件.标签} · ${事件.说明}`)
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
      } else if (事件.type === '工具结束') {
        设工具记录((旧) =>
          旧.map((项) =>
            项.id === 事件.callId
              ? { ...项, 状态: 事件.ok ? '完成' : '失败', 结果: 事件.result, 结束: Date.now() }
              : 项
          )
        )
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
        设忙集合((旧) => {
          if (!旧.has(会话id)) return 旧
          const 新 = new Set(旧)
          新.delete(会话id)
          return 新
        })
        if (会话id === 当前引用.current) {
          设消息们((旧) => 旧.filter((项) => !(项.id.startsWith('本地_') && 项.conversationId === 会话id)))
          设聊天错误(事件.message)
          window.setTimeout(() => 设聊天错误(''), 2200)
        }
      } else if (是收尾) {
        设忙集合((旧) => {
          if (!旧.has(会话id)) return 旧
          const 新 = new Set(旧)
          新.delete(会话id)
          return 新
        })
        if (事件.type === '错误' && 会话id === 当前引用.current) {
          设聊天错误(事件.message || '本轮失败，但没有返回具体原因')
        }
        const 下一条 = 待发队列.current[会话id]?.shift()
        设队列数(Object.values(待发队列.current).reduce((总, 队) => 总 + 队.length, 0))
        if (下一条) window.setTimeout(() => { void 发送引用.current?.(下一条) }, 0)
        void 桥.消息.列表(会话id).then((列表) => {
          if (会话id !== 当前引用.current) return
          设消息们(列表)
          // 后端已把错误落成 assistant 消息时，撤掉输入框上方的兜底条，避免同一句错误显示两遍
          if (事件.type === '错误' && 列表.some((项) => 项.role === 'assistant' && String(项.content || '').includes(事件.message))) {
            设聊天错误('')
          }
          if (事件.type === '完成' && 自动朗读参考.current) {
            const 最后 = [...列表].reverse().find((项) => 项.role === 'assistant' && String(项.content || '').trim())
            if (最后) window.setTimeout(() => { void 朗读文本(String(最后.content || '')) }, 60)
          }
        })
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
    设回底(false)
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

  // 高风险动作的二次确认：多条排队，一次只占一条，避免把输入框彻底盖住
  useEffect(() => {
    const 停 = 桥.事件.确认((请求: 确认请求) => {
      设待确认((当前) => {
        if (当前) {
          确认队列.current.push(请求)
          return 当前
        }
        return 请求
      })
    })
    const 停取消 = 桥.事件.确认取消(({ id }) => {
      确认队列.current = 确认队列.current.filter((项) => 项.id !== id)
      设待确认((当前) => {
        if (!当前 || 当前.id !== id) return 当前
        return 确认队列.current.shift() ?? null
      })
    })
    return () => {
      停()
      停取消()
    }
  }, [])

  const 回复确认 = async (同意: boolean, 范围: '一次' | '本会话' = '一次'): Promise<void> => {
    const 单 = 待确认
    if (!单) return
    设确认持久(false)
    await 桥.确认回复(单.id, 同意, 范围)
    设待确认(确认队列.current.shift() ?? null)
  }

  useEffect(() => {
    设确认持久(false)
  }, [待确认])

  /**
   * 历史消息里的工具调用也要还原成卡片：
   * assistant(toolCalls) + 紧随其后的 role=tool 结果消息，按调用 id 配对。
   * 结果是历史记录，没有 ok 字段，只能据正文判断「补记的未执行」；不臆造成功/失败。
   */
  type 渲染项 =
    | { 类型: '消息'; id: string; 消息: 消息 }
    | { 类型: '工具组'; id: string; 调用: 工具调用请求[]; 结果: Record<string, 消息> }

  const 渲染项们 = useMemo<渲染项[]>(() => {
    const 结果索引 = new Map<string, 消息>()
    for (const 项 of 消息们) {
      if (项.role === 'tool' && 项.toolCallId) 结果索引.set(项.toolCallId, 项)
    }
    const 列表: 渲染项[] = []
    // 只渲染最近的一段消息，长会话不再把几百条一起挂到 DOM 上；
    // 更早的部分由「载入更早的消息」按钮按 60 条一批往前扩
    const 可见 = 消息们.length > 可见条数 ? 消息们.slice(-可见条数) : 消息们
    for (const 项 of 可见) {
      if (项.role === 'tool') continue
      if (项.role === 'assistant' && 项.toolCalls && 项.toolCalls.length > 0) {
        if (项.content || 项.reasoning) 列表.push({ 类型: '消息', id: 项.id, 消息: 项 })
        const 结果: Record<string, 消息> = {}
        for (const 调用 of 项.toolCalls) {
          const 记录 = 结果索引.get(调用.id)
          if (记录) 结果[调用.id] = 记录
        }
        列表.push({ 类型: '工具组', id: `组_${项.id}`, 调用: 项.toolCalls, 结果 })
        continue
      }
      列表.push({ 类型: '消息', id: 项.id, 消息: 项 })
    }
    return 列表
  }, [消息们, 可见条数])

  const 最后用户消息id = useMemo(() => {
    for (let 序 = 消息们.length - 1; 序 >= 0; 序 -= 1) {
      if (消息们[序].role === 'user') return 消息们[序].id
    }
    return ''
  }, [消息们])

  const 最后助手消息id = useMemo(() => {
    for (let 序 = 消息们.length - 1; 序 >= 0; 序 -= 1) {
      if (消息们[序].role === 'assistant') return 消息们[序].id
    }
    return ''
  }, [消息们])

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
      const 结果 = await window.小M.开放爪.识别语音(音频, 'audio/wav', 'zh', 时长毫秒)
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
      if (音频.src.startsWith('blob:')) URL.revokeObjectURL(音频.src)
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
      const 结果 = await 桥.开放爪.语音合成(原文)
      if (!结果.ok || !结果.音频) throw new Error(结果.message || '没有生成朗读音频')
      // 优先用主进程写回的 file:// 音频；file:// 页面会拒绝 data:/blob: 媒体地址。
      const 地址 = 结果.音频地址 || 音频对象地址(结果.音频, 结果.mimeType || 'audio/wav')
      const 音频 = new Audio(地址)
      const 收尾 = () => {
        if (地址.startsWith('blob:')) URL.revokeObjectURL(地址)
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
      const 状态 = await window.小M.开放爪.语音转写状态()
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
    if ((传入?.文本 ?? 草稿).length > 最大输入字数) {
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
      清草稿(会话id)
      设附件们([])
    }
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
    if (会话id === 当前引用.current) 设流(空流状态)
    设工具记录([])
    设团队进度([])
    设团队说明(本轮团队 ? '专家团准备中…' : '')
    const 本地id = `本地_${Date.now()}`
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
      // 不能把它伪装成一条 assistant 回答，否则会出现“假的错误回答”。
      设消息们((旧) => 旧.filter((项) => 项.id !== 本地id))
      设聊天错误(结果.message || '发送失败')
    } else {
      window.setTimeout(() => void 刷新任务步(), 800)
    }
  }
  发送引用.current = 发送
  注册快速发送器(发送)
  注册新建会话器(() => void 新建())

  useEffect(() => {
    return () => {
      // 对话页卸载后必须清掉发送器，否则顶层会把快速提问直接发给已卸载页面的旧闭包，
      // 用户停在能力/知识页时看不到任何跳转。
      注册快速发送器(null)
      注册新建会话器(null)
      if (增缓冲.current.帧) window.cancelAnimationFrame(增缓冲.current.帧)
      增缓冲.current.帧 = 0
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
    await 桥.聊天.停止(会话id)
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

  const 划词操作 = (类型: '解释' | '翻译' | '追问' | '复制') => {
    if (!划词) return
    const 文本 = 划词.文本
    设划词(null)
    if (类型 === '复制') {
      void 复制到剪贴板(文本).then((成) => {
        设聊天错误(成 ? '已复制选中文字' : '复制失败：剪贴板不可用')
        window.setTimeout(() => 设聊天错误(''), 1800)
      })
      return
    }
    const 前缀 =
      类型 === '解释' ? '请解释这段话的意思、背景和关键概念：\n' :
      类型 === '翻译' ? '请把这段话翻译成中文；如果原文已经是中文，就翻译成英文：\n' :
      '针对这段话继续分析，指出它的问题、遗漏和可以深入的方向：\n'
    写草稿(`${前缀}“${文本}”`)
    window.setTimeout(() => 输入引用.current?.focus(), 0)
  }

  /** 往前扩一批历史消息，并把滚动位置钉在原来那条上，避免内容突然跳走 */
  const 载入更早 = () => {
    const 体 = 底.current
    const 旧高 = 体?.scrollHeight ?? 0
    const 旧顶 = 体?.scrollTop ?? 0
    恢复锁.current = true
    跟随底.current = false
    设可见条数((旧) => 旧 + 60)
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const 新体 = 底.current
        if (新体) 新体.scrollTop = 旧顶 + (新体.scrollHeight - 旧高)
        恢复锁.current = false
      })
    })
  }

  const 复制消息 = async (id: string, 文本: string) => {
    if (await 复制到剪贴板(文本)) {
      设复制了(id)
      window.setTimeout(() => 设复制了((旧) => (旧 === id ? '' : 旧)), 1500)
    } else {
      设聊天错误('复制失败：剪贴板不可用')
      window.setTimeout(() => 设聊天错误(''), 1800)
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
        window.setTimeout(() => 设聊天错误(''), 2600)
        return
      }
      const 列表 = await 桥.消息.列表(会话id)
      if (当前引用.current === 会话id) 设消息们(列表)
    } catch (错误) {
      设忙集合((旧) => {
        const 新 = new Set(旧)
        新.delete(会话id)
        return 新
      })
      设聊天错误(`重新生成失败：${错误文本(错误)}`)
      window.setTimeout(() => 设聊天错误(''), 2600)
    }
  }

  const 提交编辑 = async () => {
    if (!当前 || 忙 || !编辑消息) return
    const 文本 = 编辑消息.值.trim()
    if (!文本) {
      设聊天错误('编辑后的内容不能为空')
      window.setTimeout(() => 设聊天错误(''), 2000)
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
        window.setTimeout(() => 设聊天错误(''), 2600)
        return
      }
      设编辑消息(null)
      const 列表 = await 桥.消息.列表(会话id)
      if (当前引用.current === 会话id) 设消息们(列表)
    } catch (错误) {
      设忙集合((旧) => {
        const 新 = new Set(旧)
        新.delete(会话id)
        return 新
      })
      设聊天错误(`编辑重发失败：${错误文本(错误)}`)
      window.setTimeout(() => 设聊天错误(''), 2600)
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
        window.setTimeout(() => 设聊天错误(''), 2400)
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
      window.setTimeout(() => 设聊天错误(''), 2400)
    } catch (错误) {
      设聊天错误(`撤回失败：${错误文本(错误)}`)
      window.setTimeout(() => 设聊天错误(''), 2400)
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
  const 当前标题 = 当前会话项?.title || (当前 ? '当前任务' : '新任务')
  const 当前上下文 = 任务步?.goal || 当前会话项?.preview || '输入一句话开始，结果会进右侧抽屉'
  const 用户历史 = useMemo(
    () => 消息们.filter((项) => 项.role === 'user').map((项) => String(项.content || '').trim()).filter(Boolean).reverse(),
    [消息们, 当前]
  )
  const 输入字数 = 草稿.length
  const 输入可发 = Boolean(草稿.trim() || 附件们.length) && 输入字数 <= 最大输入字数
  const 载入会话中 = Boolean(当前) && 已载会话 !== 当前

  return (
    <div className="x-对话">

      <div className="x-主区">
        {忙 && !确认可见 ? (
          <div className="x-后台态" role="status" aria-live="polite">
            <span className="x-后台脉冲" aria-hidden="true" />
            <span className="x-后台文案">神识正在后台推进</span>
            <span className="x-后台数">{工具记录.length ? `${工具记录.length} 项工具` : '准备中'}</span>
          </div>
        ) : null}
        <div
          className="x-对话体 x-滚动"
          ref={底}
          onMouseUp={() => {
            if (!划词开) return
            window.setTimeout(() => {
              const 选 = window.getSelection()
              const 文本 = String(选?.toString() || '').trim()
              if (!文本 || 文本.length < 2 || 文本.length > 1200 || !选?.rangeCount) {
                设划词(null)
                return
              }
              const 范围 = 选.getRangeAt(0).getBoundingClientRect()
              if (!范围.width) {
                设划词(null)
                return
              }
              设划词({
                x: Math.min(window.innerWidth - 190, Math.max(190, 范围.left + 范围.width / 2)),
                y: Math.max(64, 范围.top - 10),
                文本
              })
            }, 0)
          }}
          onMouseDown={() => 设划词(null)}
          onScroll={(事件) => {
            const 体 = 事件.currentTarget
            const 范围 = Math.max(1, 体.scrollHeight - 体.clientHeight)
            const 离底 = 体.scrollTop < 范围 - 160
            设回底((旧) => (旧 === 离底 ? 旧 : 离底))
            if (恢复锁.current) return
            跟随底.current = 体.scrollTop >= 范围 - 80
            document.documentElement.style.setProperty('--x-滚动', (体.scrollTop / 范围).toFixed(3))
            if (当前) {
              if (滚动保存器.current === null) {
                滚动保存器.current = window.setTimeout(() => {
                  写本地(`${本地键.滚动}${当前}`, String(体.scrollTop))
                  滚动保存器.current = null
                }, 180)
              }
            }
          }}
        >
          {载入会话中 ? (
            <div className="x-会话载入" role="status" aria-live="polite">
              <span>正在载入会话…</span>
            </div>
          ) : 消息读取错误 ? (
            <加载失败
              标题="会话内容读取失败"
              详情={消息读取错误}
              重试={() => void 载入消息(当前)}
            />
          ) : 消息们.length === 0 && !流.文本 && 流.推理.length === 0 && 工具记录.length === 0 ? (
            <对话面空态
              on发送={(文本) => void 发送({ 文本, 附件: [] })}
              on写草稿={(文本) => {
                写草稿(文本)
                window.setTimeout(() => 输入引用.current?.focus(), 0)
              }}
              模板们={任务模板们}
            />
          ) : (
            <div className="x-消息列">
              {消息们.length > 可见条数 ? (
                <button type="button" className="x-载入更早" onClick={载入更早}>
                  载入更早的消息（还有 {消息们.length - 可见条数} 条）
                </button>
              ) : null}
              {渲染项们.filter((项) => 显示工具调用 || 项.类型 !== '工具组').map((项) =>
                项.类型 === '消息' ? (
                  <div key={项.id} className="x-消息" data-角色={项.消息.role === 'user' ? 'user' : 'assistant'}>
                    {项.消息.role !== 'user' ? (
                      <div className="x-消息签">
                        <span className="x-消息徽" aria-hidden="true">识</span>
                        <span className="x-消息名">神识</span>
                        <time className="x-消息时">{消息时刻(项.消息.createdAt)}</time>
                      </div>
                    ) : null}
                    {显示思考过程 && 项.消息.reasoning ? (
                      <div
                        className="x-思考行"
                        data-展开={思考展开集.has(项.id) ? '是' : '否'}
                        onClick={() => 设思考展开集((旧) => {
                          const 新 = new Set(旧)
                          if (新.has(项.id)) 新.delete(项.id); else 新.add(项.id)
                          return 新
                        })}
                      >
                        {思考展开集.has(项.id) ? 项.消息.reasoning : 项.消息.reasoning.slice(0, 400)}
                      </div>
                    ) : null}
                    {项.消息.content ? (
                      <div className="x-气泡">
                        {项.消息.role === 'assistant' ? (
                          <交互内容
                            文本={String(项.消息.content)}
                            渲染正文={(文本) => <富文本 文本={文本} />}
                            on填入={(文本) => {
                              写草稿(文本)
                              window.setTimeout(() => 输入引用.current?.focus(), 0)
                            }}
                            on发送={(文本) => void 发送({ 文本, 附件: [] })}
                          />
                        ) : 编辑消息?.id === 项.消息.id ? (
                          <div className="x-消息编辑">
                            <textarea
                              value={编辑消息.值}
                              aria-label="编辑这条提问"
                              onChange={(事件) => 设编辑消息({ id: 项.消息.id, 值: 事件.target.value })}
                              onKeyDown={(事件) => {
                                const 原生 = 事件.nativeEvent as globalThis.KeyboardEvent & { isComposing?: boolean; keyCode?: number }
                                if (原生.isComposing || 原生.keyCode === 229) return
                                if (事件.key === 'Escape') {
                                  设编辑消息(null)
                                } else if (事件.key === 'Enter' && !事件.shiftKey) {
                                  事件.preventDefault()
                                  void 提交编辑()
                                }
                              }}
                              autoFocus
                            />
                            <div className="x-消息编辑脚">
                              <button type="button" className="x-消息编辑取消" onClick={() => 设编辑消息(null)}>
                                取消
                              </button>
                              <button type="button" className="x-消息编辑提交" disabled={忙 || !编辑消息.值.trim()} onClick={() => void 提交编辑()}>
                                保存并重发
                              </button>
                            </div>
                          </div>
                        ) : (
                          <span className="x-用户原文">{项.消息.content}</span>
                        )}
                        {项.消息.role === 'assistant' ? (
                          <div className="x-气泡脚">
                            <button
                              type="button"
                              className="x-气泡朗读"
                              title={朗读中 ? '停止当前朗读' : '用本机系统语音朗读这条回复'}
                              aria-label={朗读中 ? '停止朗读' : '朗读'}
                              onClick={() => {
                                if (朗读中) 停止朗读()
                                else void 朗读文本(String(项.消息.content || ''))
                              }}
                            >
                              {朗读中 ? (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/></svg>
                              ) : (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
                              )}
                            </button>
                            <button
                              type="button"
                              className="x-气泡复制"
                              title="复制这条回复的正文"
                              aria-label={复制了 === 项.id ? '已复制' : '复制'}
                              onClick={() => void 复制消息(项.id, String(项.消息.content || ''))}
                            >
                              {复制了 === 项.id ? (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>
                              ) : (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>
                              )}
                            </button>
                            {项.消息.id === 最后助手消息id ? (
                              <button
                                type="button"
                                className="x-气泡重生成"
                                title="按同一轮提问重新生成"
                                disabled={忙}
                                onClick={() => void 重新生成回答()}
                              >
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/></svg>
                                重新生成
                              </button>
                            ) : null}
                            {String(项.消息.content).includes('4100') ? (
                              <button
                                type="button"
                                className="x-气泡配置"
                                title="前往模型配置"
                                aria-label="前往配置"
                                onClick={() => 属性.on去设置模型(模型库?.当前模型id)}
                              >
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                                前往配置
                              </button>
                            ) : null}
                            <span className="x-气泡时刻">{消息时刻(项.消息.createdAt)}</span>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    {项.消息.role === 'user' ? (
                      <div className="x-用户操作">
                        {编辑消息?.id === 项.消息.id ? null : (
                          <>
                            <button
                              type="button"
                              className="x-用户操作钮"
                              title="复制这条提问"
                              onClick={() => void 复制消息(项.id, String(项.消息.content || ''))}
                            >
                              {复制了 === 项.id ? '已复制' : '复制'}
                            </button>
                            {!忙 ? (
                              <button
                                type="button"
                                className="x-用户操作钮"
                                title="编辑这条提问并重新发送"
                                onClick={() => 设编辑消息({ id: 项.消息.id, 值: String(项.消息.content || '') })}
                              >
                                编辑
                              </button>
                            ) : null}
                            {!忙 && 项.消息.id === 最后用户消息id ? (
                              <button
                                type="button"
                                className="x-用户操作钮"
                                title="撤回最后一轮提问"
                                onClick={() => void 撤回提问(项.消息.id)}
                              >
                                撤回
                              </button>
                            ) : null}
                          </>
                        )}
                        <time className="x-用户时刻">{消息时刻(项.消息.createdAt)}</time>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div key={项.id} className="x-工具组">
                    {项.调用.map((调用) => {
                      const 记录 = 项.结果[调用.id]
                      const 未执行 = !记录 || 记录.content.startsWith('⛔')
                      const 展开 = 展开工具 === `史_${调用.id}`
                      return (
                        <div key={调用.id} className="x-工具卡" data-状态={未执行 ? '失败' : '完成'}>
                          <button
                            type="button"
                            className="x-工具卡头"
                            onClick={() => 设展开工具((旧) => (旧 === `史_${调用.id}` ? '' : `史_${调用.id}`))}
                          >
                            <span className="x-导航点" />
                            <span className="x-工具卡名">{调用.name}</span>
                            <span className="x-工具卡态">{未执行 ? '未执行' : '完成'} · 历史</span>
                            <span className="x-工具卡箭">{展开 ? '收起' : '展开'}</span>
                          </button>
                          {展开 ? (
                            <div className="x-工具卡体">
                              <span className="x-小字">参数</span>
                              <pre className="x-代码块">{调用.arguments}</pre>
                              {记录 ? (
                                <>
                                  <span className="x-小字">结果（前 600 字）</span>
                                  <pre className="x-代码块">{记录.content.slice(0, 600)}</pre>
                                </>
                              ) : (
                                <span className="x-小字">这次调用没有留下结果记录</span>
                              )}
                            </div>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                )
              )}
              {(显示工具调用 ? 工具记录 : []).map((项) => (
                <div key={项.id} className="x-工具卡" data-状态={项.状态}>
                  <button
                    type="button"
                    className="x-工具卡头"
                    onClick={() => 设展开工具((旧) => (旧 === 项.id ? '' : 项.id))}
                  >
                    <span className="x-导航点" />
                    <span className="x-工具卡名">{项.名}</span>
                    <span className="x-工具卡态">
                      {项.状态}
                      {项.结束 ? ` · ${((项.结束 - 项.开始) / 1000).toFixed(1)}s` : ' · 进行中'}
                    </span>
                    <span className="x-工具卡箭">{展开工具 === 项.id ? '收起' : '展开'}</span>
                  </button>
                  {展开工具 === 项.id ? (
                    <div className="x-工具卡体">
                      <div className="x-工具体头">
                        <span className="x-小字">参数</span>
                      </div>
                      <pre className="x-代码块">{项.参数}</pre>
                      {项.结果 ? (
                        <>
                          <div className="x-工具体头">
                            <span className="x-小字">
                              结果{项.结果.length > 600 ? `（共 ${项.结果.length} 字）` : ''}
                            </span>
                            <div className="x-工具作">
                              <button type="button" onClick={() => void 复制工具输出(项)}>
                                {工具复制 === 项.id ? '已复制' : '复制'}
                              </button>
                              <button type="button" onClick={() => 引用工具输出(项)}>
                                引用到对话
                              </button>
                              {项.结果.length > 600 ? (
                                <button
                                  type="button"
                                  onClick={() => 设工具全文((旧) => (旧 === 项.id ? '' : 项.id))}
                                >
                                  {工具全文 === 项.id ? '收起' : '展开全文'}
                                </button>
                              ) : null}
                            </div>
                          </div>
                          <pre className="x-代码块">{工具全文 === 项.id ? 项.结果 : 项.结果.slice(0, 600)}</pre>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))}
              {流.推理.length > 0 ? (
                <div className="x-推理条">
                  {流.推理.map((行, 序) => (
                    <div key={`${序}_${行.slice(0, 20)}`} className="x-推理条项">
                      {行}
                    </div>
                  ))}
                </div>
              ) : null}
              {忙 && !流.文本 ? (
                <div className="x-消息" data-角色="assistant" data-思考="是">
                  <div className="x-消息签">
                    <span className="x-消息徽" aria-hidden="true">识</span>
                    <span className="x-消息名">神识</span>
                    <span className="x-流态" role="status">正在思考</span>
                    <span className="x-流点" aria-hidden="true" />
                  </div>
                  <div className="x-思考占位">正在准备回复…</div>
                </div>
              ) : null}
              {流.文本 ? (
                <div className="x-消息" data-角色="assistant" data-流="是">
                  <div className="x-消息签">
                    <span className="x-消息徽" aria-hidden="true">识</span>
                    <span className="x-消息名">神识</span>
                    <span className="x-流态" role="status">正在生成</span>
                    <span className="x-流点" aria-hidden="true" />
                  </div>
                  <div className="x-气泡"><富文本 文本={补齐流式围栏(流.文本)} /></div>
                </div>
              ) : null}
            </div>
          )}
          {回底 && 消息们.length ? (
            <button
              type="button"
              className="x-回底"
              onClick={() => {
                跟随底.current = true
                设回底(false)
                const 体 = 底.current
                体?.scrollTo({ top: 体.scrollHeight, behavior: 'smooth' })
              }}
            >
              回到最新 <span aria-hidden="true">↓</span>
            </button>
          ) : null}
        </div>

        {向导开 ? (
          <接入向导
            on关闭={() => 设向导开(false)}
            on完成={() => {
              设向导开(false)
              void 桥.模型库
                .概览()
                .then(设模型库)
                .catch(() => undefined)
            }}
          />
        ) : null}
        {划词 ? (
          <div className="x-划词条" style={{ left: 划词.x, top: 划词.y }} onMouseDown={(事件) => 事件.preventDefault()}>
            <button type="button" title="解释" aria-label="解释" onClick={() => 划词操作('解释')}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"/></svg>
            </button>
            <button type="button" title="翻译" aria-label="翻译" onClick={() => 划词操作('翻译')}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg>
            </button>
            <button type="button" title="追问" aria-label="追问" onClick={() => 划词操作('追问')}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            </button>
            <button type="button" title="复制" aria-label="复制" onClick={() => 划词操作('复制')}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>
            </button>
          </div>
        ) : null}
        <div className="x-输入区">
          {待确认 && 确认可见 ? (
            <div className="x-审批" data-类型={待确认.kind}>
              <div className="x-审批头">
                <span className="x-审批标">需要你确认</span>
                <span className="x-审批题">{待确认.title}</span>
              </div>
              <div className="x-审批提示">神识已走到需要授权的边界，确认后继续。</div>
              {待确认.detail ? <div className="x-审批细">{待确认.detail}</div> : null}
              {待确认.路径 && 待确认.路径.length ? (
                <div className="x-审批路">
                  {待确认.路径.map((项) => (
                    <span key={项} className="x-审批路项">
                      {项}
                    </span>
                  ))}
                </div>
              ) : null}
              <div className="x-审批底">
                <span className="x-小字">风险：{待确认.risk || '未标注'}</span>
                <div className="x-审批钮">
                  <button type="button" className="x-按钮" onClick={() => void 回复确认(false)}>
                    拒绝
                  </button>
                  {待确认.类别 ? (
                    <button
                      type="button"
                      className="x-按钮"
                      title="直到关闭本会话前，同类工具调用不再询问；需要再点一次确认"
                      onClick={() => {
                        if (!确认持久) {
                          设确认持久(true)
                          return
                        }
                        void 回复确认(true, '本会话')
                      }}
                    >
                      {确认持久 ? `再点一次：本会话都允许 ${待确认.类别}` : `本会话都允许 ${待确认.类别}`}
                    </button>
                  ) : null}
                  <button type="button" className="x-按钮" data-危险="是" onClick={() => void 回复确认(true)}>
                    允许这一次
                  </button>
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
          {高级开 ? (
          <div className="x-任务栏" role="group" aria-label="发送选项">
            <div className="x-任务栏题">
              发送选项
              <span>只影响这一轮</span>
            </div>
            <div className="x-任务栏行">
              <span className="x-任务栏名">
                专家团
                <small>先跑成员意见，再由团长汇总</small>
              </span>
              <select
                className="x-团队选"
                value={召集团队}
                title="选中后本轮先跑成员意见，再由团长或主 Agent 汇总"
                onChange={(事件) => 设召集团队(事件.target.value)}
              >
                <option value="">不召唤</option>
                {专家团队.map((项) => (
                  <option key={项.id} value={项.id}>
                    {项.名称} · {项.编排}
                  </option>
                ))}
              </select>
            </div>
            <div className="x-任务栏行">
              <span className="x-任务栏名">
                浮窗
                <small>把这段对话放到独立窗口继续</small>
              </span>
              <button
                type="button"
                className="x-按钮 x-小钮"
                disabled={!当前}
                title={当前 ? '在独立浮窗中继续这段对话' : '先打开一个会话'}
                onClick={() => {
                  if (!当前) return
                  void 桥.浮窗.打开(当前).then((结果) => {
                    if (!结果.ok) {
                      设聊天错误(结果.message)
                      window.setTimeout(() => 设聊天错误(''), 2200)
                    }
                  }).catch((异常) => 设聊天错误(异常 instanceof Error ? 异常.message : String(异常)))
                }}
              >
                打开浮窗
              </button>
            </div>
            {推荐隐藏 ? (
              <div className="x-任务栏行">
                <span className="x-任务栏名">
                  跟进建议
                  <small>输入框下方的推荐已隐藏</small>
                </span>
                <button type="button" className="x-按钮 x-小钮" onClick={() => 设推荐隐藏(false)} title="重新显示跟进建议">
                  恢复显示
                </button>
              </div>
            ) : null}
          </div>
          ) : null}
          {能力开 ? (
            <div className="x-能力弹" role="dialog" aria-label="引用功法或灵脉">
              <div className="x-能力弹头">
                <div>
                  <strong>把能力带进这一轮</strong>
                  <span>功法会写成 @技能名，灵脉会要求优先检索它的本地条目。</span>
                </div>
                <button type="button" className="x-图标钮" onClick={() => 设能力开(false)}>×</button>
              </div>
              <div className="x-能力弹体">
                <section>
                  <div className="x-能力弹题">功法 <span>{技能们.length}</span></div>
                  <div className="x-能力弹列">
                    {技能们.length === 0 ? <span className="x-能力空">还没有启用的功法，去「内阁 → 功法」安装或启用。</span> : null}
                    {技能们.slice(0, 8).map((项) => (
                      <button key={项.file} type="button" className="x-能力项" onClick={() => 插入技能(项.name)} title={项.description}>
                        <span className="x-能力项名">{项.name}</span>
                        <span className="x-能力项文">{项.description || 项.tags}</span>
                      </button>
                    ))}
                  </div>
                </section>
                <section>
                  <div className="x-能力弹题">灵脉 <span>{连接器们.length}</span></div>
                  <div className="x-能力弹列">
                    {连接器们.length === 0 ? <span className="x-能力空">还没有灵脉，去「内阁 → 灵脉」添加 RSS、WebDAV、IMAP 等。</span> : null}
                    {连接器们.slice(0, 6).map((项) => (
                      <button key={项.id} type="button" className="x-能力项" onClick={() => 插入连接器(项.名称)} title={项.地址}>
                        <span className="x-能力项名">{项.名称}</span>
                        <span className="x-能力项文">{项.类型} · {项.条目数} 条 · {项.启用 ? '已启用' : '停用'}</span>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          ) : null}
          {任务目录提示 ? <div className="x-任务栏提示" data-态={/失败|错误|不可用|无法|不能/.test(任务目录提示) ? '错' : '成'} role="status">{任务目录提示}</div> : null}
          {当前 ? (
            <跟进推荐条
              会话id={当前}
              刷新键={`${已载会话}:${消息们.length}:${任务总览.length}:${忙 ? 1 : 0}`}
              on填入={(文本) => {
                写草稿(文本)
                window.setTimeout(() => 输入引用.current?.focus(), 0)
              }}
              隐藏={推荐隐藏}
              on显示切换={设推荐隐藏}
            />
          ) : null}
          <div
            className="x-输入卡"
            data-高级={高级开 ? '开' : '合'}
            data-焦点={输入焦点 ? '是' : '否'}
            data-拖拽={拖拽中 ? '是' : '否'}
            onDragEnter={(事件) => {
              if (Array.from(事件.dataTransfer?.types || []).includes('Files')) 设拖拽中(true)
            }}
            onDragOver={(事件) => {
              事件.preventDefault()
              事件.dataTransfer.dropEffect = 'copy'
            }}
            onDragLeave={(事件) => {
              const 下个 = 事件.relatedTarget as Node | null
              if (!下个 || !事件.currentTarget.contains(下个)) 设拖拽中(false)
            }}
            onDrop={(事件) => {
              设拖拽中(false)
              void 拖入附件(事件)
            }}
          >
            {附件们.length ? (
              <div className="x-附件行">
                {附件们.map((项, 序) => (
                  <span key={`${项.name}_${序}`} className="x-附件片">
                    <span className="x-附件名">{项.name}</span>
                    <span className="x-附件量">{字节大小(项.size)}</span>
                    <button
                      type="button"
                      className="x-附件删"
                      aria-label={`移除 ${项.name}`}
                      onClick={() => 设附件们((旧) => 旧.filter((_, 位) => 位 !== 序))}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
            <div className="x-输入栏">
              <div className="x-分段" data-组="权限" role="group" aria-label="会话权限">
                {(['只读', '标准', '高权限'] as AI权限[]).map((权限) => (
                  <button
                    key={权限}
                    type="button"
                    className="x-分段按钮"
                    data-选={会话权限 === 权限 ? '是' : '否'}
                    data-权限={权限}
                    title={`会话权限：${权限 === '只读' ? '只读访问，不能改文件或运行命令' : 权限 === '标准' ? '标准权限，可读可写可运行常规命令' : '高权限，允许执行敏感操作'}`}
                    onClick={() => void 切权限(权限)}
                  >
                    {权限}
                  </button>
                ))}
              </div>
              <div className="x-分段" data-组="执行" role="group" aria-label="执行模式">
                {(['自动', '规划', '问答'] as Array<'自动' | '规划' | '问答'>).map((模式) => (
                  <button
                    key={模式}
                    type="button"
                    className="x-分段按钮"
                    data-选={执行模式 === 模式 ? '是' : '否'}
                    title={模式 === '自动' ? '直接动手，遇到边界会停下来问你' : 模式 === '规划' ? '先出计划，你确认后再执行' : '只回答和分析，不执行任何操作'}
                    onClick={() => void 切执行模式(模式)}
                  >
                    {模式}
                  </button>
                ))}
              </div>
              <span className="x-分隔" aria-hidden="true" />
              <button
                type="button"
                className="x-工作目录"
                title={任务目录 ? `当前工作目录：${任务目录}（点击选择）` : '跟随全局工作目录（点击选择）'}
                onClick={() => void 选任务目录()}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>
                <span>{任务目录 ? 短路径(任务目录) : '全局目录'}</span>
              </button>
              <span className="x-分隔" aria-hidden="true" />
              <额度胶囊 />
              <button
                type="button"
                className="x-环境胶囊"
                aria-haspopup="dialog"
                aria-expanded={环境开}
                title="工作目录管理"
                onClick={() => 设环境开((旧) => !旧)}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
              </button>
              {环境开 ? (
                <div className="x-环境浮层" role="dialog" aria-label="工作目录">
                  <div className="x-环境浮题">
                    <strong>工作目录</strong>
                    <span>选择、打开或跟随全局设置</span>
                  </div>
                  <div className="x-环境节">
                    <div className="x-环境目组">
                      <span className="x-环境目录文" title={任务目录 || '跟随设置里的全局工作目录'}>
                        {任务目录 || '跟随设置里的全局工作目录'}
                      </span>
                      <button type="button" className="x-环境小钮" onClick={() => void 选任务目录()}>
                        选择
                      </button>
                      {任务目录 ? (
                        <>
                          <button type="button" className="x-环境小钮" onClick={() => void 桥.系统.打开路径(任务目录)}>
                            打开
                          </button>
                          <button type="button" className="x-环境小钮" onClick={() => void 清任务目录()}>
                            跟随全局
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="x-环境设置"
                    onClick={() => {
                      设环境开(false)
                      属性.on去设置页?.('运行环境')
                    }}
                  >
                    打开运行环境设置 →
                  </button>
                </div>
              ) : null}
            </div>
            <textarea
              className="x-输入框"
              ref={输入引用}
              rows={1}
              aria-label="输入任务"
              aria-describedby={输入字数 > 1000 ? 'x-输入字数' : undefined}
              placeholder="描述你的任务…"
              value={草稿}
              autoComplete="off"
              spellCheck={false}
              onChange={(事件) => {
                历史游标.current = -1
                写草稿(事件.target.value)
              }}
              onPaste={(事件) => void 粘贴附件(事件)}
              onFocus={() => 设输入焦点(true)}
              onBlur={() => 设输入焦点(false)}
              onKeyDown={输入按键}
            />
            {输入字数 > 1000 ? (
              <div className="x-输入字数" id="x-输入字数" data-超={输入字数 > 最大输入字数 ? '是' : '否'}>
                {输入字数 > 最大输入字数
                  ? `超出 ${输入字数 - 最大输入字数} 字，请精简后发送`
                  : `${输入字数.toLocaleString()} / ${最大输入字数.toLocaleString()}`}
              </div>
            ) : null}
            {拖拽中 ? (
              <div className="x-拖入盖" aria-hidden="true">
                <span className="x-拖入框">松开以添加附件</span>
              </div>
            ) : null}
            {队列数 > 0 ? (
              <div className="x-语音行">
                <span className="x-小字">已加入发送队列：{队列数} 条；本轮结束后会依次发送。</span>
              </div>
            ) : null}
            {聊天错误 ? (
              <div className="x-聊天错" role="alert">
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
                    void navigator.clipboard.writeText(聊天错误).then(() => 设聊天错误('错误详情已复制')).catch(() => undefined)
                    window.setTimeout(() => 设聊天错误(''), 1600)
                  }}
                >
                  复制详情
                </button>
                <button type="button" className="x-图标钮 x-聊天错关" aria-label="收起提示" onClick={() => 设聊天错误('')}>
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
            {当前 && 上下文预算 > 0 ? (
            <div className="x-上下文用量" data-紧张={估算上下文用量(消息们) / 上下文预算 >= 0.8 ? '是' : '否'}>
              <div className="x-上下文轨">
                <i
                  style={{
                    width: `${Math.min(100, Math.round((估算上下文用量(消息们) / 上下文预算) * 100))}%`
                  }}
                />
              </div>
              <span className="x-上下文文" title="按消息字符粗略估算，实际计费以模型返回为准">
                上下文约 {Math.round(估算上下文用量(消息们) / 100) / 10}k / {Math.round(上下文预算 / 1000)}k
                {估算上下文用量(消息们) / 上下文预算 >= 0.8 ? ' · 较早轮次将被折叠为要点' : ''}
              </span>
            </div>
            ) : null}
            <div className="x-输入脚">
              <button type="button" className="x-产物入口" title="添加文件、图片或文档" onClick={() => void 选择附件()}>
                <span aria-hidden="true">＋</span> 附件
              </button>
              <button
                type="button"
                className="x-产物入口 x-引用入口"
                title="引用功法、灵脉或客卿团能力"
                aria-expanded={能力开}
                onClick={() => 设能力开((旧) => !旧)}
              >
                @ 引用
              </button>
              <button
                type="button"
                className="x-产物入口 x-增强入口"
                title={草稿.trim() ? '优化这条提示词' : '先输入内容，再增强提示词'}
                disabled={!草稿.trim()}
                onClick={() => {
                  if (!草稿.trim()) return
                  设增强原文(草稿)
                  设增强开(true)
                }}
              >
                <span className="x-入口文">✦ 增强</span>
              </button>
              <button
                type="button"
                className="x-产物入口 x-更多入口"
                aria-expanded={高级开}
                title="专家团与更多发送选项"
                onClick={() => 设高级开((旧) => !旧)}
              >
                更多 {高级开 ? '▴' : '▾'}
              </button>
              <模型快速选择
                模型列表={模型库?.模型列表 || []}
                供应商列表={模型库?.供应商列表 || []}
                当前模型id={模型库?.当前模型id || ''}
                on选择={(id) => void 切换模型(id)}
                on去配置={属性.on去设置模型}
              />
              <div className="x-语音组">
                <button
                  type="button"
                  className="x-语音钮"
                  aria-label={录音中 ? '停止语音输入' : '开始语音输入'}
                  title={录音中 ? '停止语音输入' : '语音输入'}
                  disabled={忙}
                  data-录={录音中 ? '是' : '否'}
                  onClick={() => void (录音中 ? 停止录音() : 开始录音())}
                >
                  {录音中 ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 19v3"/><path d="M8 22h8"/></svg>
                  )}
                </button>
              </div>
              {忙 ? (
                <button type="button" className="x-按钮 x-停止生成" onClick={() => void 停止()}>
                  停止
                </button>
              ) : (
                <button
                  type="button"
                  className="x-发送"
                  aria-label="发送消息"
                  title={输入字数 > 最大输入字数 ? `超过 ${最大输入字数} 字，无法发送` : '发送消息'}
                  disabled={!输入可发}
                  onClick={() => void 发送()}
                >
                  ↑
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      {增强开 ? (
        <提示词增强弹层
          原文={增强原文}
          on关闭={() => {
            设增强开(false)
            window.setTimeout(() => 输入引用.current?.focus(), 0)
          }}
          on应用={(文本) => {
            写草稿(文本)
            设增强开(false)
            window.setTimeout(() => 输入引用.current?.focus(), 0)
          }}
        />
      ) : null}
      {窄窗 && 结果开 ? (
        <button type="button" className="x-结果遮罩" aria-label="关闭任务结果" onClick={() => 设结果开(false)} />
      ) : null}
      {结果开 ? (
        <结果区
          会话id={当前}
          任务={任务步}
          产物={任务产物}
          工作区={任务目录}
          on打开任务页={属性.on去任务页}
          on收起={() => { if (窄窗) 结果开自动.current = true; 设结果开(false) }}
        />
      ) : (
        <button type="button" className="x-结果抽屉" title="打开任务结果区" onClick={() => 设结果开(true)}>
          <span>结果</span>
          {任务产物.length ? <i className="x-结果数">{任务产物.length}</i> : null}
        </button>
      )}

      {任务菜单 && 菜单任务 ? (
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

      {属性.会话抽屉开 ? (
        <会话抽屉
          开={属性.会话抽屉开}
          关={属性.on关会话抽屉}
          会话列表={会话列表}
          归档会话={归档会话}
          当前={当前}
          会话载入={会话载入}
          会话读取错误={会话读取错误}
          项目们={项目们}
          任务总览={任务总览}
          任务展开={任务展开}
          归档开={归档开}
          批量={批量}
          选中任务={选中任务}
          on切会话={(id) => 设当前(id)}
          on新建={() => void 新建()}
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
        />
      ) : null}
    </div>
  )
}

/* ============================== 悬赏 ============================== */


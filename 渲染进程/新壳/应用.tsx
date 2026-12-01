/**
 * 神识 · 新壳（批 A）
 *
 * 一级面：对话、成长、编码、悬赏；技能与插件在对话工具里调用，
 * 设置统一在主窗口右侧抽屉打开，浏览器从左侧栏直接打开；旧「能力」抽屉不再对外提供入口。
 */
import { isValidElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { 桥 } from '../接口/桥接'
import type {
  会话,
  消息,
  聊天事件,
  任务运行记录,
  对话队列状态,
  确认请求,
  工具调用请求,
  附件内容,
  工具权限项,
  工具授权值,
  内置网页状态,
  浏览器边界,
  浏览器记录,
  浏览器权限项,
  模型库概览,
  专家团信息,
  任务产物总览项,
  任务模板,
  项目,
  技能信息,
  连接器信息,
  AI权限
} from '../../共享/类型'
import type { 悬赏单, 编排运行, 修为档案 } from '../../共享/编排'
import { 模型快速选择 } from './模型配置'
import './新壳.css'
import './新壳-对话输入.css'
import './新壳-字体.css'
import './新壳-分区.css'
import './新壳-打磨.css'
import { 错误文本 } from './反馈'
import { 加载失败 } from './状态块'
import { 画布 } from './画布'
import { 编码面 } from './编码'
import { 工作台面, type 任务页 } from './工作台'
import { 专家团面 } from './专家团页'
import { 能力面, 知识面, 自动化面, type 知识页签 } from './资源页'
import type { 能力页签 } from './能力面'
import { 结果区 } from './结果区'
import { 设置窗口 } from './设置窗口'
import { 全局搜索, type 全局搜索目标 } from './全局搜索'
import { 交互内容 } from './交互内容'
import { 跟进推荐条 } from './跟进推荐'
import { 提示词增强弹层 } from './提示词增强'
import { 任务通知提示 } from './任务通知提示'
import './新壳-交互.css'

type 面 = '对话' | '工作台' | '专家团' | '能力' | '知识' | '编码'

const 本地键 = {
  面: '神识.壳.上次面',
  浏览开: '神识.壳.浏览开',
  会话: '神识.壳.上次会话',
  会话栏: '神识.对话.会话栏',
  草稿: '神识.对话.草稿.',
  滚动: '神识.对话.滚动.',
  浏览会话: '神识.浏览器.会话',
  上次权限: '神识.对话.上次权限',
  上次目录: '神识.对话.上次目录',
  隐藏导航: '神识.壳.隐藏导航',
  导航顺序: '神识.壳.导航顺序'
}

const 导航全部 = ['对话', '工作台', '能力', '知识', '编码', '浏览器']
const 导航可隐藏 = ['知识', '编码', '浏览器']
const 最大输入字数 = 20000
const 最大附件数 = 10
const 导航显示名: Record<string, string> = {
  对话: '会话',
  工作台: '运行',
  能力: '能力',
  知识: '知识',
  编码: '编码',
  浏览器: '浏览器'
}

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

function 读本地对象<T>(键: string): T | null {
  try {
    const 原文 = window.localStorage.getItem(键)
    return 原文 ? (JSON.parse(原文) as T) : null
  } catch {
    return null
  }
}

function 写本地对象(键: string, 值: unknown): void {
  try {
    window.localStorage.setItem(键, JSON.stringify(值))
  } catch {
    // 同上
  }
}

function 站点名(地址: string): string {
  try {
    const 对象 = new URL(地址)
    if (对象.protocol === 'file:') return '本地文件'
    if (!/^https?:/.test(对象.protocol)) return 对象.protocol.replace(':', '') || '页面'
    return 对象.hostname || 对象.protocol.replace(':', '')
  } catch {
    return ''
  }
}

function 站点来源(地址: string): string {
  try {
    const 对象 = new URL(地址)
    return /^(https?|file):/.test(对象.protocol) ? `${对象.protocol}//${对象.host}` : ''
  } catch {
    return ''
  }
}

function 短路径(路径: string, 上限 = 34): string {
  if (!路径) return ''
  const 文 = 路径.replace(/\\/g, '/')
  if (文.length <= 上限) return 文
  return `…/${文.split('/').filter(Boolean).slice(-2).join('/')}`
}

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

/** 一次工具产物：侧栏里能翻完整结果，不用在气泡里挤 */
interface 产物项 {
  id: string
  名: string
  结果: string
  时间: number
}

function 导航图形({ 名 }: { 名: string }) {
  const 图形 =
    名 === '对话' ? <path d="M21 11.5a8.4 8.4 0 0 1-9.3 8.3c-1.1 0-2.1-.2-3-.5L3 21l1.7-5.1A8.4 8.4 0 1 1 21 11.5z" /> :
    名 === '工作台' ? <><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M7 8h10M7 12h6M7 16h8" /></> :
    名 === '能力' ? <><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></> :
    名 === '资料库' ? <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /> :
    名 === '知识' ? <><path d="M4 5a2 2 0 0 1 2-2h4v18H6a2 2 0 0 1-2-2z" /><path d="M14 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4z" /><path d="M12 3v18" /></> :
    名 === '自动化' ? <><circle cx="12" cy="12" r="8" /><path d="M12 7v5l3 2" /></> :
    名 === '编码' ? <path d="M8 9l-4 3 4 3M16 9l4 3-4 3M14 5l-4 14" /> :
    名 === '成长' ? <path d="M4 18V10M10 18V6M16 18v-5M3 20h18M17 7l4-4M17 3h4v4" /> :
    名 === '悬赏' ? <><circle cx="12" cy="12" r="8" /><path d="M12 7l1.5 3 3.5.4-2.5 2.3.7 3.5-3.2-1.8-3.2 1.8.7-3.5-2.5-2.3 3.5-.4z" /></> :
    名 === '浏览器' ? <><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4a13 13 0 0 1 0 16M12 4a13 13 0 0 0 0 16" /></> :
    名 === '通知' ? <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></> :
    <><circle cx="12" cy="12" r="3" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" /></>
  return (
    <svg className="x-导航图形" viewBox="0 0 24 24" aria-hidden="true">
      {图形}
    </svg>
  )
}

function 取时间(时间戳: number): string {
  if (!时间戳) return ''
  const 日期 = new Date(时间戳)
  const 时 = String(日期.getHours()).padStart(2, '0')
  const 分 = String(日期.getMinutes()).padStart(2, '0')
  return `${日期.getMonth() + 1}-${日期.getDate()} ${时}:${分}`
}

function 秒(毫秒: number): string {
  return `${Math.max(0, Math.round(毫秒 / 1000))} 秒`
}

function 多久前(时间戳: number): string {
  if (!时间戳) return '从未'
  const 差 = Date.now() - 时间戳
  if (差 < 60_000) return '刚刚'
  if (差 < 3600_000) return `${Math.round(差 / 60_000)} 分钟前`
  if (差 < 86400_000) return `${Math.round(差 / 3600_000)} 小时前`
  return `${Math.round(差 / 86400_000)} 天前`
}

function 字节大小(字节: number): string {
  const 值 = Math.max(0, Number(字节) || 0)
  if (值 < 1024) return `${值} B`
  if (值 < 1024 * 1024) return `${(值 / 1024).toFixed(1)} KB`
  return `${(值 / 1024 / 1024).toFixed(1)} MB`
}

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

/** 助手正文按 Markdown 渲染；用户原文保持纯文本，避免把用户输入当格式解析。 */
function 富文本(属性: { 文本: string }) {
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
}

function 附件署名(附件: 附件内容[]): string {
  return 附件.map((项) => `${项.name}（${字节大小(项.size)}）`).join('、')
}

/* ============================== 对话 ============================== */

function 对话面(属性: {
  on去设置模型: (id?: string) => void
  on去设置页?: (页: string) => void
  模型刷新键: number
  初会话?: string
  自动朗读?: boolean
  on去任务页?: () => void
  on当前会话?: (id: string) => void
}) {
  const [会话列表, 设会话列表] = useState<会话[]>([])
  const [会话载入, 设会话载入] = useState(true)
  const [会话读取错误, 设会话读取错误] = useState('')
  const 会话请求序号 = useRef(0)
  const [当前, 设当前] = useState(属性.初会话 || '')
  const [消息们, 设消息们] = useState<消息[]>([])
  const [草稿, 设草稿] = useState('')
  const [附件们, 设附件们] = useState<附件内容[]>([])
  const [流, 设流] = useState<流状态>({ 文本: '', 思考: '', 工具: [], 推理: [] })
  const [忙集合, 设忙集合] = useState<Set<string>>(() => new Set())
  const 忙 = Boolean(当前 && 忙集合.has(当前))
  const 当前引用 = useRef('')
  const [聊天错误, 设聊天错误] = useState('')
  const [展开工具, 设展开工具] = useState('')
  const [工具记录, 设工具记录] = useState<工具项[]>([])
  const [产物们, 设产物们] = useState<产物项[]>([])
  const [看产物, 设看产物] = useState('')
  const [待确认, 设待确认] = useState<确认请求 | null>(null)
  const [划词, 设划词] = useState<{ x: number; y: number; 文本: string } | null>(null)
  const [划词开, 设划词开] = useState(true)
  const [跟进方式, 设跟进方式] = useState<'引导' | '队列'>('队列')
  const 待发队列 = useRef<Record<string, Array<{ 会话id: string; 文本: string; 附件: 附件内容[]; 团队id?: string }>>>({})
  const 发送引用 = useRef<((传入?: { 会话id?: string; 文本: string; 附件: 附件内容[]; 团队id?: string }) => Promise<void>) | null>(null)
  const [队列数, 设队列数] = useState(0)
  const [队列恢复提示, 设队列恢复提示] = useState('')
  const [全局队列, 设全局队列] = useState<对话队列状态>({ 运行中: [], 排队: [], 并发上限: 3, 排队上限: 20 })
  const [任务目录, 设任务目录] = useState('')
  const [任务目录提示, 设任务目录提示] = useState('')
  const [执行模式, 设执行模式] = useState<'自动' | '规划' | '问答'>('自动')
  const [任务步, 设任务步] = useState<任务运行记录 | null>(null)
  const [任务总览, 设任务总览] = useState<任务运行记录[]>([])
  const [任务产物, 设任务产物] = useState<任务产物总览项[]>([])
  const [结果开, 设结果开] = useState(false)
  const [窄窗, 设窄窗] = useState(() => window.innerWidth < 1440)
  const [会话栏开, 设会话栏开] = useState(() => 读本地(本地键.会话栏) !== '收')
  const [会话栏窄收, 设会话栏窄收] = useState(false)
  const [窄屏展开, 设窄屏展开] = useState(false)
  const 会话栏显示 = 会话栏开 && (!会话栏窄收 || 窄屏展开)
  const [环境开, 设环境开] = useState(false)
  const [高级开, 设高级开] = useState(false)
  const [语音菜单开, 设语音菜单开] = useState(false)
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
  const [场景, 设场景] = useState('全部')
  const [项目们, 设项目们] = useState<项目[]>([])
  const [新空间开, 设新空间开] = useState(false)
  const [新空间名, 设新空间名] = useState('')
  const [技能们, 设技能们] = useState<技能信息[]>([])
  const [连接器们, 设连接器们] = useState<连接器信息[]>([])
  const [能力开, 设能力开] = useState(false)
  const [选技能, 设选技能] = useState('')
  const [选连接器, 设选连接器] = useState('')
  const [会话权限, 设会话权限] = useState<AI权限>('标准')
  const [专家团队, 设专家团队] = useState<专家团信息[]>([])
  const [召集团队, 设召集团队] = useState('')
  const [团队进度, 设团队进度] = useState<Array<{ 名称: string; 摘要: string; 阶段: '成员' | '团长'; 角色?: '成员' | '替补' | '团长'; 成功?: boolean; 耗时ms?: number }>>([])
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
  const [输入焦点, 设输入焦点] = useState(false)
  const [模型库, 设模型库] = useState<模型库概览 | null>(null)
  const 确认队列 = useRef<确认请求[]>([])
  const 底 = useRef<HTMLDivElement | null>(null)
  const [录音中, 设录音中] = useState(false)
  const [语音提示, 设语音提示] = useState('')
  const [回底, 设回底] = useState(false)
  const [复制了, 设复制了] = useState('')
  const [编辑消息, 设编辑消息] = useState<{ id: string; 值: string } | null>(null)
  const [语音失败, 设语音失败] = useState<{ 音频: string; 时长毫秒: number } | null>(null)
  const [自动朗读, 设自动朗读] = useState(false)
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
    设结果开(false)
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
      设会话栏窄收(window.innerWidth < 1100)
      if (window.innerWidth >= 1100) 设窄屏展开(false)
      if (窄) {
        设结果开(false)
        设环境开(false)
        设语音菜单开(false)
      }
    }
    处理宽度()
    window.addEventListener('resize', 处理宽度)
    return () => window.removeEventListener('resize', 处理宽度)
  }, [])

  useEffect(() => {
    写本地(本地键.会话栏, 会话栏开 ? '开' : '收')
  }, [会话栏开])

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
      设结果开(true)
    }
  }, [任务步])

  useEffect(() => {
    if (!窄窗 || !结果开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设结果开(false)
    }
    window.addEventListener('keydown', 按键)
    return () => window.removeEventListener('keydown', 按键)
  }, [窄窗, 结果开])

  useEffect(() => {
    if (!环境开 && !语音菜单开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape') return
      设环境开(false)
      设语音菜单开(false)
    }
    const 点外 = (事件: PointerEvent) => {
      const 目标 = 事件.target as Element | null
      if (环境开 && !目标?.closest('.x-环境组')) 设环境开(false)
      if (语音菜单开 && !目标?.closest('.x-语音组')) 设语音菜单开(false)
    }
    window.addEventListener('keydown', 按键)
    document.addEventListener('pointerdown', 点外, true)
    return () => {
      window.removeEventListener('keydown', 按键)
      document.removeEventListener('pointerdown', 点外, true)
    }
  }, [环境开, 语音菜单开])

  useEffect(() => {
    let 取消 = false
    const 停 = 桥.事件.对话队列((值) => {
      if (!取消) 设全局队列(值)
    })
    // 只在界面就绪后恢复一次；运行中的任务不会重放，避免重复生成
    void 桥.队列.恢复()
      .then((结果) => {
        if (取消) return
        设全局队列((旧) => 结果.状态 || 旧)
        if (结果.恢复数 > 0) {
          设队列恢复提示(结果.message)
          window.setTimeout(() => 设队列恢复提示(''), 5200)
        } else if (!结果.ok) {
          设队列恢复提示(结果.message)
          window.setTimeout(() => 设队列恢复提示(''), 5200)
        }
      })
      .catch(() => {})
    void 桥.队列.状态().then((值) => {
      if (!取消) 设全局队列(值)
    }).catch(() => {})
    return () => {
      取消 = true
      停()
    }
  }, [])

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

  useEffect(() => {
    if (!当前) {
      设消息们([])
      设消息读取错误('')
      return
    }
    // 切换会话时先清掉上一条会话的消息，避免在载入期间看到不属于当前会话的内容。
    设消息们([])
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

  const 新建空间 = async () => {
    const 名 = 新空间名.trim()
    if (!名) return
    try {
      await 桥.项目.新建(名)
      设项目们(await 桥.项目.列表())
      设新空间名('')
      设新空间开(false)
      设任务目录提示(`已新建空间「${名}」`)
    } catch (错误) {
      设任务目录提示(`新建空间失败：${错误文本(错误)}`)
    }
    window.setTimeout(() => 设任务目录提示(''), 2400)
  }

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

  const 场景们 = useMemo(() => ['全部', '办公', '研究', '代码', '生活'], [])
  const 模板过滤 = useMemo(() => {
    if (场景 === '全部') return 任务模板们.slice(0, 4)
    return 任务模板们.filter((项) => `${项.标签.join(' ')} ${项.标题} ${项.说明}`.includes(场景)).slice(0, 4)
  }, [任务模板们, 场景])

  const 取消排队任务 = async (会话id: string) => {
    const 结果 = await 桥.队列.取消(会话id)
    if (!结果.ok) {
      设聊天错误(结果.message)
      window.setTimeout(() => 设聊天错误(''), 2200)
    }
  }

  useEffect(() => {
    设产物们([])
    设看产物('')
  }, [当前])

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
        设流((旧) => ({ ...旧, 文本: 旧.文本 + 事件.text }))
      } else if (事件.type === '思考') {
        设流((旧) => ({ ...旧, 思考: 旧.思考 + 事件.text }))
      } else if (事件.type === '推理') {
        设流((旧) => ({ ...旧, 推理: [...旧.推理, `${事件.标签} · ${事件.说明}`].slice(-4) }))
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
        // 产物单独留一份：本轮流清空后侧栏还能翻
        设产物们((旧) => [
          { id: `${事件.callId}_${Date.now()}`, 名: 事件.tool, 结果: 事件.result, 时间: Date.now() },
          ...旧
        ].slice(0, 30))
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
          设流({ 文本: '', 思考: '', 工具: [], 推理: [] })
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
    await 桥.确认回复(单.id, 同意, 范围)
    设待确认(确认队列.current.shift() ?? null)
  }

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
    for (const 项 of 消息们) {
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
  }, [消息们])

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
      const 新 = await 桥.会话.新建((文本 || 本轮附件[0]?.name || '新对话').slice(0, 20))
      设当前(新.id)
      设会话列表((旧) => [新, ...旧])
      会话id = 新.id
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
    设流({ 文本: '', 思考: '', 工具: [], 推理: [] }); 设工具记录([])
    设团队进度([])
    设团队说明(本轮团队 ? '专家团准备中…' : '')
    设消息们((旧) => [
      ...旧,
      {
        id: `本地_${Date.now()}`,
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
    const 结果 = await 桥.聊天.发送({ conversationId: 会话id, text: 文本, attachments: 本轮附件, ...(本轮团队 ? { 团队id: 本轮团队 } : {}) })
    if (!结果.ok) {
      设忙集合((旧) => {
        const 新 = new Set(旧)
        新.delete(会话id)
        return 新
      })
      设消息们((旧) => [
        ...旧,
        {
          id: `错误_${Date.now()}`,
          conversationId: 会话id,
          role: 'assistant',
          content: 结果.message || '发送失败',
          reasoning: null,
          toolCalls: null,
          toolCallId: null,
          toolName: null,
          createdAt: Date.now()
        }
      ])
    } else {
      window.setTimeout(() => void 刷新任务步(), 800)
    }
  }
  发送引用.current = 发送

  const 停止 = async () => {
    const 会话id = 当前
    if (会话id) await 桥.聊天.停止(会话id)
    if (会话id) {
      设忙集合((旧) => {
        const 新 = new Set(旧)
        新.delete(会话id)
        return 新
      })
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

  const 复制消息 = async (id: string, 文本: string) => {
    if (await 复制到剪贴板(文本)) {
      设复制了(id)
      window.setTimeout(() => 设复制了((旧) => (旧 === id ? '' : 旧)), 1500)
    } else {
      设聊天错误('复制失败：剪贴板不可用')
      window.setTimeout(() => 设聊天错误(''), 1800)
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
    if (!window.confirm('撤回这一轮提问？它之后的回复会被删除，原提问会放回输入框。')) return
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
    <div className="x-对话" data-会话栏={会话栏显示 ? '开' : '收'}>
      <div className="x-会话栏">
        <div className="x-会话头">
          <strong className="x-会话题">会话</strong>
          <div className="x-会话头钮">
            {会话列表.length ? (
              <button
                type="button"
                className="x-图标钮"
                title={批量 ? '退出批量选择' : '批量选择任务'}
                aria-label={批量 ? '退出批量选择' : '批量选择任务'}
                aria-pressed={批量}
                data-主={批量 ? '是' : undefined}
                onClick={() => {
                  if (批量) 退出批量()
                  else 进入批量()
                }}
              >
                <svg className="x-导航图形" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v7H4zM13.5 17.5l2 2 3.5-4" />
                </svg>
              </button>
            ) : null}
            <button type="button" className="x-图标钮" title="新建空间" aria-label="新建空间" onClick={() => 设新空间开((旧) => !旧)}>
              <svg className="x-导航图形" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 11v6M9 14h6" /></svg>
            </button>
          </div>
        </div>
        <button type="button" className="x-新建任务主" onClick={() => void 新建()}>
          <span>＋</span> 新建会话
        </button>
        {新空间开 ? (
          <div className="x-新空间行">
            <input
              autoFocus
              value={新空间名}
              onChange={(事件) => 设新空间名(事件.target.value)}
              onKeyDown={(事件) => { if (事件.key === 'Enter') void 新建空间() }}
              placeholder="空间名称，例如 个人办公"
              aria-label="新空间名称"
            />
            <button type="button" className="x-按钮 x-小钮" onClick={() => void 新建空间()}>建</button>
          </div>
        ) : null}
        <div className="x-会话列 x-滚动">
          {会话读取错误 ? (
            <div className="x-任务空搜" data-态="错" role="alert">
              <span>会话列表读取失败：{会话读取错误}</span>
              <button type="button" disabled={会话载入} onClick={() => void 拉会话(true)}>
                {会话载入 ? '重试中…' : '重试'}
              </button>
            </div>
          ) : null}
          {会话载入 && 会话列表.length === 0 ? (
            <div className="x-任务空搜" data-态="读" role="status" aria-live="polite">
              <span>正在读取会话…</span>
            </div>
          ) : null}
          {会话分组.map((组) => (
            <div key={组.id} className="x-任务组">
              <div className="x-任务组头">
                <span>{组.名}</span>
                <span>{组.项.length}</span>
              </div>
              {(任务展开 ? 组.项 : 组.项.slice(0, 8)).map((项) => {
                const 状态 = 任务状态映射.get(项.id) || ''
                return (
                  <div
                    key={项.id}
                    className="x-任务项壳"
                    data-选={项.id === 当前 ? '是' : '否'}
                    data-批量={批量 ? '是' : '否'}
                  >
                    {批量 ? (
                      <button
                        type="button"
                        className="x-任务勾"
                        data-选={选中任务.has(项.id) ? '是' : '否'}
                        aria-label={选中任务.has(项.id) ? '取消选择任务' : '选择任务'}
                        aria-pressed={选中任务.has(项.id)}
                        onClick={() => 切换选中(项.id)}
                      >
                        {选中任务.has(项.id) ? '✓' : ''}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="x-会话项"
                      data-选={项.id === 当前 ? '是' : '否'}
                      data-态={状态}
                      data-会话id={项.id}
                      onClick={() => (批量 ? 切换选中(项.id) : 设当前(项.id))}
                      onContextMenu={(事件) => 任务菜单于指针(事件, 项)}
                      onKeyDown={(事件) => 任务菜单于键盘(事件, 项)}
                      title={`${项.title || '未命名'}\n${项.preview || '还没有消息'}`}
                    >
                      <span className="x-任务态点" data-态={状态} />
                      <span className="x-任务项文">
                        <span className="x-任务项题">{项.title || '未命名'}</span>
                        <span className="x-任务项副">{状态 || '未开始'} · {多久前(项.updatedAt)}</span>
                      </span>
                    </button>
                  </div>
                )
              })}
            </div>
          ))}
          {会话分组.length === 0 && !会话载入 && !会话读取错误 ? (
            <div className="x-任务空搜">
              <span>还没有任务</span>
            </div>
          ) : null}
          {会话分组.length > 0 && (隐藏任务数 > 0 || 任务展开) ? (
            <button type="button" className="x-任务更多" onClick={() => 设任务展开((旧) => !旧)}>
              {任务展开 ? '收起' : `查看更多（${隐藏任务数}）`}
            </button>
          ) : null}
          {归档开 ? (
            <div className="x-归档组">
              <div className="x-归档头">
                <span>已归档</span>
                <span>{归档显示.length}</span>
              </div>
              {归档显示.length ? (
                归档显示.map((项) => (
                  <div key={项.id} className="x-归档项">
                    <span className="x-归档文">
                      <strong title={项.title}>{项.title || '未命名'}</strong>
                      <small>归档于 {多久前(项.updatedAt)}</small>
                    </span>
                    <button type="button" className="x-归档恢复" onClick={() => void 归档任务(项, false)}>
                      恢复
                    </button>
                  </div>
                ))
              ) : (
                <div className="x-归档空">归档箱是空的</div>
              )}
            </div>
          ) : null}
        </div>
        <div className="x-会话脚">
          {批量 ? (
            <div className="x-批量条" role="toolbar" aria-label="批量操作">
              <div className="x-批量头">
                <strong>已选 {选中任务.size}</strong>
                <button
                  type="button"
                  onClick={() => 设选中任务(全选任务 ? new Set() : new Set(过滤会话.map((项) => 项.id)))}
                >
                  {全选任务 ? '取消全选' : '全选'}
                </button>
                <button type="button" className="x-批量关" aria-label="退出批量操作" onClick={退出批量}>×</button>
              </div>
              <div className="x-批量钮">
                <button type="button" disabled={!选中任务.size} onClick={() => void 批量归档()}>归档</button>
                <button
                  type="button"
                  data-危="是"
                  disabled={!选中任务.size}
                  onClick={() => 设删除任务们(Array.from(选中任务))}
                >
                  删除
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="x-归档入口"
              data-开={归档开 ? '是' : '否'}
              onClick={() => {
                设归档开((旧) => !旧)
                设任务菜单(null)
              }}
            >
              <span>{归档开 ? '返回任务列表' : '归档箱'}</span>
              {!归档开 ? <span>{归档会话.length}</span> : null}
            </button>
          )}
        </div>
      </div>

      <div className="x-主区">
        <div className="x-对话头">
          <button
            type="button"
            className="x-会话开关"
            aria-label={会话栏显示 ? '收起会话栏' : '展开会话栏'}
            aria-pressed={会话栏显示}
            title={会话栏显示 ? '收起会话栏，给对话更多空间' : '展开会话栏，切换或新建会话'}
            onClick={() => {
              if (会话栏窄收) {
                设会话栏开(true)
                设窄屏展开((旧) => !旧)
              } else 设会话栏开((旧) => !旧)
            }}
          >
            <svg className="x-导航图形" viewBox="0 0 24 24" aria-hidden="true">
              <path d={会话栏显示 ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
            </svg>
          </button>
          <div className="x-对话头文">
            <strong title={当前标题}>{当前标题}</strong>
            <span title={当前上下文}>{当前上下文}</span>
          </div>
          <div className="x-环境组">
            <button
              type="button"
              className="x-环境胶囊"
              aria-haspopup="dialog"
              aria-expanded={环境开}
              title="权限、工作目录和执行模式"
              onClick={() => 设环境开((旧) => !旧)}
            >
              <span className="x-环境点" data-权限={会话权限} />
              <span className="x-环境权限">{会话权限}</span>
              <span className="x-环境分隔" aria-hidden="true">·</span>
              <span className="x-环境目录">{任务目录 ? 短路径(任务目录) : '全局目录'}</span>
              <span className="x-环境箭头" aria-hidden="true">⌄</span>
            </button>
            {环境开 ? (
              <div className="x-环境浮层" role="dialog" aria-label="运行环境">
                <div className="x-环境浮题">
                  <strong>运行环境</strong>
                  <span>只影响这个会话</span>
                </div>
                <div className="x-环境节">
                  <span className="x-环境标签">权限</span>
                  <div className="x-环境签组">
                    {(['只读', '标准', '高权限'] as AI权限[]).map((权限) => (
                      <button
                        key={权限}
                        type="button"
                        data-选={会话权限 === 权限 ? '是' : '否'}
                        onClick={() => void 切权限(权限)}
                      >
                        {权限}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="x-环境节">
                  <span className="x-环境标签">工作目录</span>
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
                <div className="x-环境节">
                  <span className="x-环境标签">执行模式</span>
                  <div className="x-环境签组">
                    {(['自动', '规划', '问答'] as Array<'自动' | '规划' | '问答'>).map((模式) => (
                      <button
                        key={模式}
                        type="button"
                        data-选={执行模式 === 模式 ? '是' : '否'}
                        onClick={() => void 切执行模式(模式)}
                      >
                        {模式}
                      </button>
                    ))}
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
        </div>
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
            <div className="x-空态">
              <div className="x-空态徽">本地单机 · 数据不出本机</div>
              <h2 className="x-空态题">今天想交付什么？</h2>
              <p className="x-空态文">一句话交给神识。它会拆步骤、调工具、把文档/表格/代码/网页放进右侧结果区；你也可以先选一个场景模板。</p>
              <div className="x-起步条" aria-label="开始前的运行环境">
                <span className="x-起步标">开始前</span>
                <button type="button" onClick={() => 属性.on去设置模型(模型库?.当前模型id)}>
                  模型 · {模型库?.模型列表.find((项) => 项.id === 模型库?.当前模型id)?.名称 || '未选择'}
                </button>
                <button type="button" onClick={() => void 选任务目录()}>
                  目录 · {任务目录 ? 短路径(任务目录) : '跟随全局'}
                </button>
                <button type="button" onClick={() => 设环境开(true)}>
                  权限 · {会话权限}
                </button>
              </div>
              <div className="x-场景签" role="tablist" aria-label="场景模板">
                {场景们.map((项) => (
                  <button
                    key={项}
                    type="button"
                    role="tab"
                    aria-selected={场景 === 项}
                    className="x-场景签钮"
                    data-选={场景 === 项 ? '是' : '否'}
                    onClick={() => 设场景(项)}
                  >
                    {项}
                  </button>
                ))}
              </div>
              <div className="x-模板组">
                {(模板过滤.length ? 模板过滤 : [
                  { id: 't1', 标题: '整理附件', 说明: '把文件整理成结论、要点和待办。', 提示词: '把这份文件整理成结论、要点和待办。', 标签: ['办公'], 建议权限: '只读' as const, 工具: [] },
                  { id: 't2', 标题: '写一份文档', 说明: '根据材料写一份结构完整的文档。', 提示词: '根据下面的材料写一份结构完整的文档。', 标签: ['办公'], 建议权限: '标准' as const, 工具: [] },
                  { id: 't3', 标题: '排查一个问题', 说明: '先定位根因，再给最小修复和验证。', 提示词: '先定位根因，再给最小修复和验证方法。', 标签: ['代码'], 建议权限: '标准' as const, 工具: [] }
                ]).map((项) => (
                  <button
                    key={项.id}
                    type="button"
                    className="x-模板卡"
                    onClick={() => {
                      写草稿(项.提示词)
                      window.setTimeout(() => 输入引用.current?.focus(), 0)
                    }}
                  >
                    <span className="x-模板卡标">{项.标签[0] || '任务'}</span>
                    <span className="x-模板卡题">{项.标题}</span>
                    <span className="x-模板卡文">{项.说明}</span>
                    <span className="x-模板卡底">使用模板 →</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="x-消息列">
              {渲染项们.map((项) =>
                项.类型 === '消息' ? (
                  <div key={项.id} className="x-消息" data-角色={项.消息.role === 'user' ? 'user' : 'assistant'}>
                    {项.消息.role !== 'user' ? (
                      <div className="x-消息签">
                        <span className="x-消息徽" aria-hidden="true">识</span>
                        <span className="x-消息名">神识</span>
                        <time className="x-消息时">{消息时刻(项.消息.createdAt)}</time>
                      </div>
                    ) : null}
                    {项.消息.reasoning ? <div className="x-思考行">{项.消息.reasoning.slice(0, 400)}</div> : null}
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
                              onClick={() => {
                                if (朗读中) 停止朗读()
                                else void 朗读文本(String(项.消息.content || ''))
                              }}
                            >
                              {朗读中 ? '停止朗读' : '朗读'}
                            </button>
                            <button
                              type="button"
                              className="x-气泡复制"
                              title="复制这条回复的正文"
                              onClick={() => void 复制消息(项.id, String(项.消息.content || ''))}
                            >
                              {复制了 === 项.id ? '已复制' : '复制'}
                            </button>
                            {项.消息.id === 最后助手消息id ? (
                              <button
                                type="button"
                                className="x-气泡重生成"
                                title="按同一轮提问重新生成"
                                disabled={忙}
                                onClick={() => void 重新生成回答()}
                              >
                                重新生成
                              </button>
                            ) : null}
                            {String(项.消息.content).includes('4100') ? (
                              <button
                                type="button"
                                className="x-气泡配置"
                                onClick={() => 属性.on去设置模型(模型库?.当前模型id)}
                              >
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
              {工具记录.map((项) => (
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
                      <span className="x-小字">参数</span>
                      <pre className="x-代码块">{项.参数}</pre>
                      {项.结果 ? (
                        <>
                          <span className="x-小字">结果（前 600 字，完整内容在产物里）</span>
                          <pre className="x-代码块">{项.结果.slice(0, 600)}</pre>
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

        {划词 ? (
          <div className="x-划词条" style={{ left: 划词.x, top: 划词.y }} onMouseDown={(事件) => 事件.preventDefault()}>
            <button type="button" onClick={() => 划词操作('解释')}>解释</button>
            <button type="button" onClick={() => 划词操作('翻译')}>翻译</button>
            <button type="button" onClick={() => 划词操作('追问')}>追问</button>
            <button type="button" onClick={() => 划词操作('复制')}>复制</button>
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
                    <button type="button" className="x-按钮" onClick={() => void 回复确认(true, '本会话')}>
                      本会话都允许 {待确认.类别}
                    </button>
                  ) : null}
                  <button type="button" className="x-按钮" data-主="是" onClick={() => void 回复确认(true)}>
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
            <div className="x-任务步区" aria-label="当前任务计划">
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
          <div className="x-任务栏">
            <div className="x-任务栏主">
              <span className="x-任务栏标">专家团</span>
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
            <div className="x-任务栏钮">
              <button type="button" className="x-按钮 x-小钮" data-主={能力开 ? '是' : undefined} onClick={() => 设能力开((旧) => !旧)}>
                引用能力
              </button>
            </div>
          </div>
          ) : null}
          {能力开 ? (
            <div className="x-能力弹" role="dialog" aria-label="引用技能或连接器">
              <div className="x-能力弹头">
                <div>
                  <strong>把能力带进这一轮</strong>
                  <span>技能会写成 @技能名，连接器会要求优先检索它的本地条目。</span>
                </div>
                <button type="button" className="x-图标钮" onClick={() => 设能力开(false)}>×</button>
              </div>
              <div className="x-能力弹体">
                <section>
                  <div className="x-能力弹题">技能 <span>{技能们.length}</span></div>
                  <div className="x-能力弹列">
                    {技能们.length === 0 ? <span className="x-能力空">还没有启用的技能，去「能力 → 技能」安装或启用。</span> : null}
                    {技能们.slice(0, 8).map((项) => (
                      <button key={项.file} type="button" className="x-能力项" onClick={() => 插入技能(项.name)} title={项.description}>
                        <span className="x-能力项名">{项.name}</span>
                        <span className="x-能力项文">{项.description || 项.tags}</span>
                      </button>
                    ))}
                  </div>
                </section>
                <section>
                  <div className="x-能力弹题">连接器 <span>{连接器们.length}</span></div>
                  <div className="x-能力弹列">
                    {连接器们.length === 0 ? <span className="x-能力空">还没有连接器，去「能力 → 连接器」添加 RSS、WebDAV、IMAP 等。</span> : null}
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
            <div className="x-输入脚">
              <button type="button" className="x-产物入口" title="添加文件、图片或文档" onClick={() => void 选择附件()}>
                <span aria-hidden="true">＋</span> 附件
              </button>
              <button
                type="button"
                className="x-产物入口 x-引用入口"
                title="引用技能、连接器或专家团能力"
                aria-expanded={能力开}
                onClick={() => 设能力开((旧) => !旧)}
              >
                @ 引用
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
              <button
                type="button"
                className="x-产物入口 x-增强入口"
                title={草稿.trim() ? '在本机优化这条提示词' : '先输入内容，再增强提示词'}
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
                className="x-产物入口 x-浮窗入口"
                title={当前 ? '在独立浮窗中继续这段对话' : '先打开一个会话'}
                disabled={!当前}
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
                <span className="x-入口文">⧉ 浮窗</span>
              </button>
              {推荐隐藏 ? (
                <button type="button" className="x-产物入口" onClick={() => 设推荐隐藏(false)} title="重新显示跟进建议">
                  跟进
                </button>
              ) : null}
              <span className="x-小字 x-快捷键">
                {忙 ? 'Tab 加入队列 · Shift+Enter 换行' : 'Enter 发送 · Shift+Enter 换行'}
              </span>
              <模型快速选择
                模型列表={模型库?.模型列表 || []}
                当前模型id={模型库?.当前模型id || ''}
                on选择={(id) => void 切换模型(id)}
                on去配置={属性.on去设置模型}
              />
              <div className="x-语音组">
                <button
                  type="button"
                  className="x-按钮 x-小钮 x-语音钮"
                  title="语音输入"
                  disabled={忙}
                  data-录={录音中 ? '是' : '否'}
                  onClick={() => {
                    设语音菜单开(false)
                    void (录音中 ? 停止录音() : 开始录音())
                  }}
                >
                  {录音中 ? '结束' : '语音'}
                </button>
                <button
                  type="button"
                  className="x-语音箭头"
                  aria-label="语音与朗读菜单"
                  aria-expanded={语音菜单开}
                  title="语音输入、朗读与语音设置"
                  onClick={() => 设语音菜单开((旧) => !旧)}
                >
                  ⌄
                </button>
                {语音菜单开 ? (
                  <div className="x-语音弹" role="menu" aria-label="语音与朗读">
                    <button
                      type="button"
                      role="menuitem"
                      disabled={忙}
                      onClick={() => {
                        设语音菜单开(false)
                        void (录音中 ? 停止录音() : 开始录音())
                      }}
                    >
                      {录音中 ? '结束语音输入' : '开始语音输入'}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!最近回复 || 朗读中}
                      onClick={() => {
                        设语音菜单开(false)
                        if (最近回复) void 朗读文本(最近回复)
                      }}
                    >
                      朗读最近回复
                    </button>
                    {朗读中 ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          设语音菜单开(false)
                          停止朗读()
                        }}
                      >
                        停止朗读
                      </button>
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        设语音菜单开(false)
                        属性.on去设置页?.('运行环境')
                      }}
                    >
                      语音与朗读设置
                    </button>
                  </div>
                ) : null}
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
          on收起={() => 设结果开(false)}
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
    </div>
  )
}

/* ============================== 悬赏 ============================== */

function 悬赏面(属性?: { 嵌入?: boolean }) {
  const [单们, 设单们] = useState<悬赏单[]>([])
  const [运行们, 设运行们] = useState<编排运行[]>([])
  const [档案, 设档案] = useState<修为档案 | null>(null)
  const [台账开, 设台账开] = useState(false)
  const [自动, 设自动] = useState(false)
  const [派单中, 设派单中] = useState(false)
  const [展开, 设展开] = useState('')
  const [驳回词, 设驳回词] = useState('')
  const [画布开, 设画布开] = useState(false)
  const [筛态, 设筛态] = useState<'全部' | '待派单' | '执行中' | '待验收' | '已通过' | '已驳回' | '失败'>('全部')

  const 刷新 = async () => {
    const [悬赏列表, 运行列表, 自动状态, 修为] = await Promise.all([
      window.编排.悬赏.列表(60),
      window.编排.运行.列表(30),
      window.编排.悬赏.自动派单(),
      window.编排.悬赏.档案()
    ])
    设单们(悬赏列表)
    设运行们(运行列表)
    设自动(Boolean(自动状态.开启))
    设档案(修为)
  }

  useEffect(() => {
    void 刷新()
    const 停 = window.编排.事件(() => {
      void 刷新()
    })
    return 停
  }, [])

  const 派单 = async () => {
    if (派单中) return
    设派单中(true)
    try {
      await window.编排.悬赏.派单()
      await 刷新()
    } finally {
      设派单中(false)
    }
  }

  const 审批 = async (单: 悬赏单, 通过: boolean) => {
    await window.编排.悬赏.审批(单.id, 通过, 通过 ? '' : 驳回词)
    设驳回词('')
    await 刷新()
  }

  const 切自动 = async () => {
    const 结果 = await window.编排.悬赏.切换自动(!自动)
    设自动(Boolean(结果.开启))
  }

  const 统计 = useMemo(
    () => ({
      待派单: 单们.filter((项) => 项.状态 === '待派单').length,
      执行中: 单们.filter((项) => 项.状态 === '执行中').length,
      待验收: 单们.filter((项) => 项.状态 === '待验收').length,
      已通过: 单们.filter((项) => 项.状态 === '已通过').length
    }),
    [单们]
  )

  const 过滤单 = useMemo(() => {
    return 单们.filter((项) => {
      if (筛态 !== '全部' && 项.状态 !== 筛态) return false
      return true
    })
  }, [单们, 筛态])

  const 状态页签: Array<{ 名: typeof 筛态; 数: number }> = [
    { 名: '全部', 数: 单们.length },
    { 名: '待验收', 数: 统计.待验收 },
    { 名: '执行中', 数: 统计.执行中 },
    { 名: '待派单', 数: 统计.待派单 },
    { 名: '已通过', 数: 统计.已通过 },
    { 名: '已驳回', 数: 单们.filter((项) => 项.状态 === '已驳回').length },
    { 名: '失败', 数: 单们.filter((项) => 项.状态 === '失败').length }
  ]

  return (
    <div className={属性?.嵌入 ? 'x-悬赏 x-嵌入' : 'x-悬赏'}>
      {属性?.嵌入 ? null : (
      <div className="x-页头">
        <div className="x-页头文">
          <h2 className="x-页头标题">悬赏</h2>
          <p className="x-页头副">
            把短板变成一单任务，AI 自派自执行，你只做验收。当前待验收 {统计.待验收} 单，执行中 {统计.执行中} 单，累计通过 {统计.已通过} 单。
          </p>
        </div>
        <div className="x-页头操作">
          <button type="button" className="x-按钮" onClick={() => 设画布开(true)}>
            编排画布
          </button>
          <div className="x-悬赏自动">
            <span className="x-小字">{自动 ? '自动派单已开' : '自动派单已关'}</span>
            <button
              type="button"
              className="x-开关"
              data-开={自动 ? '是' : '否'}
              aria-label="自动派单"
              onClick={() => void 切自动()}
            />
          </div>
          <button type="button" className="x-按钮" data-主="是" disabled={派单中} onClick={() => void 派单()}>
            {派单中 ? '派单中…' : '立即派单'}
          </button>
        </div>
      </div>
      )}

      <div className="x-悬赏统计">
        {[
          { 键: '待验收', 值: 统计.待验收, 注: '等你验收', 态: '待验收' },
          { 键: '执行中', 值: 统计.执行中, 注: '正在跑', 态: '执行中' },
          { 键: '待派单', 值: 统计.待派单, 注: '排队中', 态: '待派单' },
          { 键: '已通过', 值: 统计.已通过, 注: '已结算', 态: '已通过' }
        ].map((项) => (
          <button
            key={项.键}
            type="button"
            className="x-悬赏统计卡"
            data-活={筛态 === 项.态 ? '是' : '否'}
            onClick={() => 设筛态(筛态 === 项.态 ? '全部' : (项.态 as typeof 筛态))}
          >
            <span className="x-悬赏统计数">{项.值}</span>
            <span className="x-悬赏统计文">
              <b>{项.键}</b>
              <i>{项.注}</i>
            </span>
          </button>
        ))}
      </div>

      {档案 ? (
        <div className="x-修为">
          <div className="x-修为左">
            <span className="x-境界">
              Lv.{档案.境界序号 + 1} · {档案.境界名}
            </span>
            <span className="x-修为数">{档案.修为} 修为</span>
          </div>
          <div className="x-修为中">
            <div className="x-修为轨" aria-hidden="true">
              <i style={{ width: `${档案.进度}%` }} />
            </div>
            <span className="x-小字">
              {档案.下一境界名 ? `还差 ${档案.还差} 到 ${档案.下一境界名}` : '已达化神'}
            </span>
          </div>
          <div className="x-修为右">
            <span className="x-小字">
              本周 +{档案.本周获得} · 通过率 {档案.通过率}%（通过 {档案.已通过} / 驳回 {档案.已驳回}）
            </span>
            <button type="button" className="x-按钮" onClick={() => 设台账开(!台账开)}>
              {台账开 ? '收起台账' : `修为台账 ${档案.台账.length}`}
            </button>
          </div>
          {台账开 ? (
            <div className="x-台账">
              {档案.台账.length === 0 ? (
                <div className="x-小字">还没有结算记录：悬赏通过验收后才会入账。</div>
              ) : (
                档案.台账.map((记录) => (
                  <div key={记录.id} className="x-台账行">
                    <span className="x-台账格">+{记录.赏格}</span>
                    <span className="x-台账题">{记录.标题}</span>
                    <span className="x-台账因">{记录.依据}</span>
                    <span className="x-小字">{取时间(记录.时间)}</span>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {画布开 ? <画布 on关闭={() => 设画布开(false)} /> : null}

      <div className="x-悬赏栏">
        <div className="x-悬赏签">
          {状态页签.map((项) => (
            <button
              key={项.名}
              type="button"
              className="x-悬赏签钮"
              data-活={筛态 === 项.名 ? '是' : '否'}
              onClick={() => 设筛态(项.名)}
            >
              {项.名}
              <i>{项.数}</i>
            </button>
          ))}
        </div>
      </div>

      <div className="x-悬赏体 x-滚动">
        <div className="x-悬赏列">
          {过滤单.length === 0 ? (
            <div className="x-悬赏空态">
              <div className="x-悬赏空图" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              {单们.length === 0 ? (
                <>
                  <h3>还没有悬赏单</h3>
                  <p>打开自动派单，或点「立即派单」，AI 会按当前短板自己找活干；完成后在这里验收。</p>
                  <button type="button" className="x-按钮" data-主="是" disabled={派单中} onClick={() => void 派单()}>
                    {派单中 ? '派单中…' : '发出第一单'}
                  </button>
                </>
              ) : (
                <>
                  <h3>没有匹配的悬赏单</h3>
                  <p>当前筛选是「{筛态}」。换个条件再试，或清空筛选。</p>
                  <button
                    type="button"
                    className="x-按钮"
                    onClick={() => {
                      设筛态('全部')
                    }}
                  >
                    清空筛选
                  </button>
                </>
              )}
            </div>
          ) : null}

          {过滤单.map((单) => {
            const 运行 = 运行们.find((项) => 项.id === 单.运行id)
            const 开 = 展开 === 单.id
            const 节点们 = 运行 ? Object.values(运行.节点结果).filter((项) => 项.id !== '输入') : []
            const 完成数 = 节点们.filter((项) => 项.状态 === '已完成').length
            const 进度 = 节点们.length ? Math.round((完成数 / 节点们.length) * 100) : 0
            return (
              <div key={单.id} className="x-卡 x-悬赏卡" data-态={单.状态}>
                <div className="x-悬赏头">
                  <span className="x-悬赏态点" data-态={单.状态} aria-hidden="true" />
                  <span className="x-悬赏标题">{单.标题}</span>
                  <span className="x-药" data-态={单.状态}>
                    {单.状态}
                  </span>
                  <span className="x-悬赏源">{单.来源}</span>
                  <span className="x-小字" style={{ marginLeft: 'auto' }}>
                    {取时间(单.创建时间)}
                  </span>
                </div>
                <div className="x-悬赏目标">
                  <span className="x-悬赏标">目标</span>
                  {单.目标}
                </div>
                {单.验收标准 ? (
                  <div className="x-悬赏验收">
                    <span className="x-悬赏标">验收</span>
                    {单.验收标准}
                  </div>
                ) : null}
                {单.赏格依据 ? (
                  <div className="x-依据" title={单.赏格依据}>
                    {单.赏格依据}
                  </div>
                ) : null}
                {节点们.length ? (
                  <div className="x-悬赏进">
                    <div className="x-悬赏进轨" aria-hidden="true">
                      <i style={{ width: `${进度}%` }} />
                    </div>
                    <span className="x-小字">
                      {完成数}/{节点们.length} 节点完成 · {进度}%
                    </span>
                  </div>
                ) : null}

                {运行 ? (
                  <div className="x-时间线">
                    {节点们.map((项) => (
                        <div key={项.id} className="x-步骤" data-态={项.状态}>
                          <span className="x-步骤点" />
                          <div className="x-步骤文">
                            <span className="x-步骤名">{项.id}</span>
                            <span className="x-步骤注">
                              {项.状态}
                              {项.耗时毫秒 ? ` · ${秒(项.耗时毫秒)}` : ''}
                              {项.错误 ? ` · ${项.错误.slice(0, 80)}` : ''}
                            </span>
                          </div>
                        </div>
                      ))}
                  </div>
                ) : null}

                {开 && 单.产物 ? <div className="x-产物">{单.产物}</div> : null}
                {单.状态 === '已驳回' && 单.驳回理由 ? <div className="x-小字">驳回理由：{单.驳回理由}</div> : null}

                <div className="x-悬赏脚">
                  <button
                    type="button"
                    className="x-按钮"
                    onClick={() => 设展开(开 ? '' : 单.id)}
                    disabled={!单.产物}
                  >
                    {开 ? '收起产物' : '看产物'}
                  </button>
                  {单.状态 === '待验收' ? (
                    <div className="x-驳回行">
                      <input
                        className="x-输入小"
                        placeholder="驳回理由（可选）"
                        value={驳回词}
                        onChange={(事件) => 设驳回词(事件.target.value)}
                      />
                      <button type="button" className="x-按钮" data-危="是" onClick={() => void 审批(单, false)}>
                        驳回
                      </button>
                      <button type="button" className="x-按钮" data-主="是" onClick={() => void 审批(单, true)}>
                        通过
                      </button>
                    </div>
                  ) : (
                    <span className="x-小字">{单.赏格 > 0 ? `结算 +${单.赏格} 修为` : '本单不计修为'}</span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>


    </div>
  )
}

/* ============================== 通用工具 ============================== */

/** 页面被沙盒剪贴板权限拒绝时，Electron 里 document.execCommand('copy') 仍可用 */
async function 复制到剪贴板(文本: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(文本)
    return true
  } catch {
    // 继续走选区复制
  }
  const 区 = document.createElement('textarea')
  区.value = 文本
  区.setAttribute('readonly', '')
  区.style.position = 'fixed'
  区.style.left = '-9999px'
  区.style.top = '0'
  document.body.appendChild(区)
  try {
    区.focus()
    区.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    区.remove()
  }
}

/** 录音只接受 16k 单声道 WAV：按真实采样率线性重采样后写成 PCM16，交给本机 whisper.cpp */
function 编码录音Wav(块们: Float32Array[], 采样率: number): { 音频: string; 时长毫秒: number } {
  const 原始 = new Float32Array(块们.reduce((总数, 块) => 总数 + 块.length, 0))
  let 偏移 = 0
  for (const 块 of 块们) {
    原始.set(块, 偏移)
    偏移 += 块.length
  }
  const 目标采样率 = 16000
  const 目标长度 = Math.max(1, Math.round((原始.length * 目标采样率) / Math.max(1, 采样率)))
  const 样本 = new Float32Array(目标长度)
  for (let i = 0; i < 目标长度; i += 1) {
    const 位置 = (i * 采样率) / 目标采样率
    const 左 = Math.min(原始.length - 1, Math.floor(位置))
    const 右 = Math.min(原始.length - 1, 左 + 1)
    const 比例 = 位置 - 左
    样本[i] = 原始[左] * (1 - 比例) + 原始[右] * 比例
  }
  const 字节 = new Uint8Array(44 + 样本.length * 2)
  const 视图 = new DataView(字节.buffer)
  const 写文本 = (位置: number, 文本: string) => {
    for (let i = 0; i < 文本.length; i += 1) 视图.setUint8(位置 + i, 文本.charCodeAt(i))
  }
  写文本(0, 'RIFF')
  视图.setUint32(4, 36 + 样本.length * 2, true)
  写文本(8, 'WAVE')
  写文本(12, 'fmt ')
  视图.setUint32(16, 16, true)
  视图.setUint16(20, 1, true)
  视图.setUint16(22, 1, true)
  视图.setUint32(24, 目标采样率, true)
  视图.setUint32(28, 目标采样率 * 2, true)
  视图.setUint16(32, 2, true)
  视图.setUint16(34, 16, true)
  写文本(36, 'data')
  视图.setUint32(40, 样本.length * 2, true)
  for (let i = 0; i < 样本.length; i += 1) {
    const 值 = Math.max(-1, Math.min(1, 样本[i]))
    视图.setInt16(44 + i * 2, 值 < 0 ? 值 * 0x8000 : 值 * 0x7fff, true)
  }
  let 二进制 = ''
  for (let i = 0; i < 字节.length; i += 1) 二进制 += String.fromCharCode(字节[i])
  return {
    音频: btoa(二进制),
    时长毫秒: Math.round((样本.length / 目标采样率) * 1000)
  }
}

function 音频对象地址(基64: string, 类型: string): string {
  const 原始 = atob(String(基64 || ''))
  const 字节 = new Uint8Array(原始.length)
  for (let i = 0; i < 原始.length; i += 1) 字节[i] = 原始.charCodeAt(i)
  return URL.createObjectURL(new Blob([字节], { type: 类型 || 'audio/wav' }))
}

function 浏览面(属性: { on关闭: () => void }) {
  const 视口 = useRef<HTMLDivElement | null>(null)
  const 恢复会话 = useRef(读本地对象<{ 标签们?: string[]; 活动?: string }>(本地键.浏览会话))
  const [地址, 设地址] = useState('https://cn.bing.com')
  const [状态, 设状态] = useState<内置网页状态 | null>(null)
  const [提示, 设提示] = useState('')
  const [输入聚焦, 设输入聚焦] = useState(false)
  const [查找词, 设查找词] = useState('')
  const [缩放值, 设缩放值] = useState(100)
  const [书签们, 设书签们] = useState<浏览器记录[]>([])
  const [历史们, 设历史们] = useState<浏览器记录[]>([])
  const [权限们, 设权限们] = useState<浏览器权限项[]>([])
  const [下载目录, 设下载目录] = useState('')
  const [更多开, 设更多开] = useState(false)
  const [站点开, 设站点开] = useState(false)
  const [查找开, 设查找开] = useState(false)
  const [侧栏, 设侧栏] = useState<'' | '书签' | '历史' | '下载' | '权限'>('')
  const 会话签名 = useRef('')

  const 刷新权限 = async () => {
    try {
      设权限们(await window.小M.浏览器.权限们())
    } catch (错误) {
      设提示(`读取站点权限失败：${错误文本(错误)}`)
    }
  }

  const 取边界 = (): 浏览器边界 | null => {
    const 矩形 = 视口.current?.getBoundingClientRect()
    if (!矩形 || 矩形.width < 2 || 矩形.height < 2) return null
    return {
      x: Math.round(矩形.left),
      y: Math.round(矩形.top),
      width: Math.round(矩形.width),
      height: Math.round(矩形.height)
    }
  }

  useEffect(() => {
    let 活 = true
    const 同步边界 = async (首次: boolean) => {
      const 边界 = 取边界()
      if (!边界) return
      try {
        if (首次) {
          const 保存 = 恢复会话.current
          const 标签们 = (保存?.标签们 || []).filter((项) => typeof 项 === 'string' && 项.trim()).slice(0, 8)
          const 活动 = String(保存?.活动 || '')
          let 新状态 = await window.小M.浏览器.打开(标签们[0] || 活动 || '', 边界)
          for (const 标签地址 of 标签们.slice(1)) {
            await window.小M.浏览器.新建标签(标签地址)
          }
          if (标签们.length > 1) {
            const 全 = await window.小M.浏览器.状态()
            const 目标 = 标签们.indexOf(活动)
            if (目标 > 0 && 全.标签们[目标]) 新状态 = await window.小M.浏览器.切换标签(全.标签们[目标].id)
            else 新状态 = 全
          }
          if (活) 设状态(新状态)
          if (活 && 新状态.地址) 设地址(新状态.地址)
        } else {
          await window.小M.浏览器.设置边界(边界)
        }
      } catch (错误) {
        if (活) 设提示(`浏览器打开失败：${错误文本(错误)}`)
      }
    }
    const 启动 = window.setTimeout(() => void 同步边界(true), 60)
    void window.小M.浏览器.书签们().then((值) => { if (活) 设书签们(值) }).catch(() => undefined)
    void window.小M.浏览器.历史().then((值) => { if (活) 设历史们(值) }).catch(() => undefined)
    void window.小M.浏览器.权限们().then((值) => { if (活) 设权限们(值) }).catch(() => undefined)
    void window.小M.浏览器.下载目录().then((值) => { if (活) 设下载目录(值) }).catch(() => undefined)
    const 轮询 = window.setInterval(() => {
      void window.小M.浏览器
        .状态()
        .then((值) => {
          if (活) 设状态(值)
        })
        .catch(() => undefined)
    }, 800)
    const 缩放 = () => void 同步边界(false)
    const 观察 = new ResizeObserver(缩放)
    if (视口.current) 观察.observe(视口.current)
    window.addEventListener('resize', 缩放)
    return () => {
      活 = false
      window.clearTimeout(启动)
      window.clearInterval(轮询)
      观察.disconnect()
      window.removeEventListener('resize', 缩放)
      void window.小M.浏览器.关闭().catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    if (!状态) return
    const 保存 = {
      标签们: 状态.标签们.map((项) => 项.地址).filter((项) => 项 && /^(https?|file):/i.test(项)),
      活动: /^(https?|file):/i.test(状态.地址) ? 状态.地址 : ''
    }
    const 签名 = JSON.stringify(保存)
    if (签名 !== 会话签名.current) {
      会话签名.current = 签名
      写本地对象(本地键.浏览会话, 保存)
    }
  }, [状态])

  useEffect(() => {
    if (!更多开 && !查找开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') {
        设更多开(false)
        设查找开(false)
        设侧栏('')
      }
    }
    window.addEventListener('keydown', 按键)
    return () => window.removeEventListener('keydown', 按键)
  }, [更多开, 查找开, 侧栏])

  useEffect(() => {
    if (!提示) return
    const 计时 = window.setTimeout(() => 设提示(''), 6500)
    return () => window.clearTimeout(计时)
  }, [提示])

  useEffect(() => {
    if (状态?.地址 && !输入聚焦) 设地址(状态.地址)
  }, [状态?.地址, 输入聚焦])

  const 前往 = async () => {
    const 边界 = 取边界()
    if (!边界) return 设提示('浏览器区域还没准备好，请稍等')
    const 目标 = 地址.trim()
    if (!目标) return 设提示('先输入网址，再点访问')
    设提示('')
    try {
      设状态(await window.小M.浏览器.打开(目标, 边界))
    } catch (错误) {
      设提示(`打开失败：${错误文本(错误)}`)
    }
  }

  const 执行 = async (动作: () => Promise<void>, 文案: string) => {
    设提示('')
    try {
      await 动作()
      设状态(await window.小M.浏览器.状态())
      if (文案) 设提示(文案)
    } catch (错误) {
      设提示(`操作失败：${错误文本(错误)}`)
    }
  }

  const 执行状态 = async (动作: () => Promise<内置网页状态>, 文案: string) => {
    设提示('')
    try {
      设状态(await 动作())
      if (文案) 设提示(文案)
    } catch (错误) {
      设提示(`操作失败：${错误文本(错误)}`)
    }
  }

  const 刷新书签 = async () => {
    try {
      设书签们(await window.小M.浏览器.书签们())
    } catch (错误) {
      设提示(`读取书签失败：${错误文本(错误)}`)
    }
  }

  const 缩放 = async (倍数: number) => {
    await 执行状态(() => window.小M.浏览器.设缩放(倍数), '')
    设缩放值(Math.round(倍数 * 100))
  }

  const 关闭 = () => {
    void window.小M.浏览器
      .关闭()
      .catch(() => undefined)
      .finally(属性.on关闭)
  }

  const 脚注 = 状态?.错误 || 提示 || (状态?.加载中 ? '加载中…' : 状态?.标题 || '等待网址')
  const 当前站点 = 站点来源(状态?.地址 || 地址)
  const 本站权限 = 权限们.filter((项) => 项.来源 === 当前站点)
  const 下载数 = 状态?.下载们?.length || 0

  const 答复权限 = async (允许: boolean, 记住: boolean, 文案: string) => {
    try {
      await window.小M.浏览器.答复权限(允许, 记住)
      设提示(文案)
      await 刷新权限()
    } catch (错误) {
      设提示(`权限答复失败：${错误文本(错误)}`)
    }
  }

  const 撤销站点权限 = async (来源: string, 键?: string) => {
    try {
      设权限们(await window.小M.浏览器.撤销权限(来源, 键))
      设提示(键 ? `已撤销「${键}」权限` : `已撤销 ${来源} 的全部权限`)
    } catch (错误) {
      设提示(`撤销权限失败：${错误文本(错误)}`)
    }
  }

  const 选择下载目录 = async () => {
    try {
      const 目录 = await window.小M.浏览器.选择下载目录()
      设下载目录(目录)
      设提示(`下载将保存到：${目录}`)
    } catch (错误) {
      设提示(`选择下载目录失败：${错误文本(错误)}`)
    }
  }

  useEffect(() => {
    if (!站点开 && !更多开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape') return
      设站点开(false)
      设更多开(false)
    }
    const 点外 = (事件: PointerEvent) => {
      const 目标 = 事件.target as Element | null
      if (站点开 && !目标?.closest('.x-站点信息') && !目标?.closest('.x-站点弹')) 设站点开(false)
      if (更多开 && !目标?.closest('.x-浏览更多钮') && !目标?.closest('.x-浏览更多')) 设更多开(false)
    }
    window.addEventListener('keydown', 按键)
    document.addEventListener('pointerdown', 点外, true)
    return () => {
      window.removeEventListener('keydown', 按键)
      document.removeEventListener('pointerdown', 点外, true)
    }
  }, [站点开, 更多开])

  const 开关侧栏 = (目标: '书签' | '历史' | '下载' | '权限') => {
    设更多开(false)
    设站点开(false)
    设侧栏((旧) => (旧 === 目标 ? '' : 目标))
    if (目标 === '书签') void 刷新书签()
    if (目标 === '历史') void window.小M.浏览器.历史().then(设历史们).catch((错误) => 设提示(`读取历史失败：${错误文本(错误)}`))
    if (目标 === '下载') void window.小M.浏览器.状态().then(设状态).catch(() => undefined)
    if (目标 === '权限') void 刷新权限()
  }


  return (
    <section className="x-浏览面" aria-label="内置浏览器">
      <div className="x-浏览标签条">
        {(状态?.标签们 || []).map((标签) => (
          <span key={标签.id} className="x-浏览标签" data-活={标签.id === 状态?.活动标签 ? '是' : '否'}>
            <button type="button" className="x-浏览标签名" onClick={() => void 执行状态(() => window.小M.浏览器.切换标签(标签.id), '')}>
              {标签.标题 || '新标签页'}
            </button>
            <button
              type="button"
              className="x-浏览标签关"
              aria-label="关闭标签"
              onClick={() => void 执行状态(() => window.小M.浏览器.关闭标签(标签.id), '')}
            >
              ×
            </button>
          </span>
        ))}
        <button type="button" className="x-按钮 x-浏览加签" aria-label="新建标签" title="新建标签页" onClick={() => void 执行状态(() => window.小M.浏览器.新建标签(''), '')}>
          ＋
        </button>
      </div>
      <div className="x-浏览头">
        <div className="x-浏览导航" role="group" aria-label="网页导航">
          <button
            type="button"
            className="x-浏览圆钮"
            aria-label="后退"
            title="后退"
            disabled={!状态?.可后退}
            onClick={() => void 执行(() => window.小M.浏览器.后退(), '')}
          >
            ←
          </button>
          <button
            type="button"
            className="x-浏览圆钮"
            aria-label="前进"
            title="前进"
            disabled={!状态?.可前进}
            onClick={() => void 执行(() => window.小M.浏览器.前进(), '')}
          >
            →
          </button>
          {状态?.加载中 ? (
            <button type="button" className="x-浏览圆钮" aria-label="停止加载" title="停止加载" onClick={() => void 执行(() => window.小M.浏览器.停止(), '已停止加载')}>
              ✕
            </button>
          ) : (
            <button type="button" className="x-浏览圆钮" aria-label="刷新" title="刷新" onClick={() => void 执行(() => window.小M.浏览器.刷新(), '')}>
              ↻
            </button>
          )}
        </div>
        <div className="x-浏览地址栏">
          <span className="x-站点标识" title={状态?.标题 || 状态?.地址 || '当前站点'}>
            <span className="x-站点锁" aria-hidden="true">{/^https:/.test(状态?.地址 || 地址) ? '●' : '○'}</span>
            <span className="x-站点名">{站点名(状态?.地址 || 地址) || '还没有打开网页'}</span>
          </span>
          <input
            className="x-输入小 x-浏览地址"
            aria-label="网页地址"
            placeholder="输入网址，回车访问"
            value={地址}
            autoFocus
            onFocus={() => 设输入聚焦(true)}
            onBlur={() => 设输入聚焦(false)}
            onChange={(事件) => 设地址(事件.target.value)}
            onKeyDown={(事件) => {
              if (事件.key === 'Enter') void 前往()
              if (事件.key === 'Escape') 事件.currentTarget.blur()
            }}
          />
          <button
            type="button"
            className="x-站点信息"
            aria-haspopup="menu"
            aria-expanded={站点开}
            title={`${当前站点 || '当前站点'}：权限 ${本站权限.length} 项，下载 ${下载数} 项，书签 ${书签们.length} 条`}
            onClick={() => {
              设更多开(false)
              设站点开((旧) => !旧)
            }}
          >
            <span className="x-站点点" data-有={本站权限.length || 下载数 ? '是' : '否'} aria-hidden="true" />
            站点
            {本站权限.length || 下载数 ? <i>{本站权限.length + 下载数}</i> : null}
          </button>
          <button type="button" className="x-浏览前往" aria-label="访问地址" title="访问地址" onClick={() => void 前往()}>
            ↵
          </button>
        </div>
        <button
          type="button"
          className="x-浏览圆钮 x-浏览更多钮"
          aria-label="更多浏览工具"
          aria-haspopup="menu"
          aria-expanded={更多开}
          title="更多工具：查找、缩放、打印"
          onClick={() => {
            设站点开(false)
            设更多开((旧) => !旧)
          }}
        >
          ⋯
        </button>
        <button type="button" className="x-浏览圆钮 x-浏览关闭钮" aria-label="关闭浏览器" title="关闭浏览器" onClick={关闭}>
          ×
        </button>
      </div>
      {站点开 ? (
        <div className="x-站点弹" role="menu" aria-label="站点信息">
          <div className="x-站点弹头">
            <strong title={状态?.地址 || 地址}>{站点名(状态?.地址 || 地址) || '当前站点'}</strong>
            <span>{当前站点 || '未加载'}</span>
          </div>
          <button type="button" role="menuitem" onClick={() => 开关侧栏('权限')}>
            站点权限 <i>{本站权限.length}</i>
          </button>
          <button type="button" role="menuitem" onClick={() => 开关侧栏('下载')}>
            下载 <i>{下载数}</i>
          </button>
          <div className="x-站点弹组" role="group" aria-label="收藏与浏览记录">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                设站点开(false)
                void window.小M.浏览器.加书签().then((值) => { 设书签们(值); 设提示('已加入书签') }).catch((错误) => 设提示(`收藏失败：${错误文本(错误)}`))
              }}
            >
              收藏当前页
            </button>
            <button type="button" role="menuitem" onClick={() => 开关侧栏('书签')}>
              书签 {书签们.length}
            </button>
            <button type="button" role="menuitem" onClick={() => 开关侧栏('历史')}>
              历史
            </button>
          </div>
          <button type="button" role="menuitem" onClick={() => { 设站点开(false); void 选择下载目录() }}>
            下载目录 · {短路径(下载目录 || '下载/神识下载')}
          </button>
        </div>
      ) : null}
      {更多开 ? (
        <div className="x-浏览更多" role="menu" aria-label="更多浏览工具">
          <button type="button" role="menuitem" onClick={() => { 设查找开(true); 设更多开(false) }}>
            页内查找
          </button>
          <button type="button" role="menuitem" onClick={() => { 设更多开(false); void 执行(() => window.小M.浏览器.打印(), '已打开打印') }}>打印</button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              设更多开(false)
              void window.小M.浏览器
                .导出PDF()
                .then((路径) => 设提示(`已存为 PDF：${路径}`))
                .catch((错误) => 设提示(`导出 PDF 失败：${错误文本(错误)}`))
            }}
          >
            存为 PDF
          </button>
          <button type="button" role="menuitem" onClick={() => { 设更多开(false); void 执行(() => window.小M.浏览器.打开外部(), '已交给系统浏览器') }}>
            外部浏览器打开
          </button>
          <div className="x-浏览缩放" role="group" aria-label="网页缩放">
            <button type="button" aria-label="缩小网页" onClick={() => void 缩放((状态?.缩放 || 1) - 0.1)}>－</button>
            <span>{状态?.缩放 ? `${Math.round(状态.缩放 * 100)}%` : `${缩放值}%`}</span>
            <button type="button" aria-label="放大网页" onClick={() => void 缩放((状态?.缩放 || 1) + 0.1)}>＋</button>
          </div>
        </div>
      ) : null}
      {查找开 ? (
        <div className="x-浏览查找条" role="search">
          <input
            className="x-输入小 x-浏览查找"
            autoFocus
            aria-label="页内查找关键词"
            placeholder="在当前页面查找"
            value={查找词}
            onChange={(事件) => 设查找词(事件.target.value)}
            onKeyDown={(事件) => {
              if (事件.key === 'Enter') void 执行状态(() => window.小M.浏览器.查找(查找词), '')
              if (事件.key === 'Escape') 设查找开(false)
            }}
          />
          <span className="x-小字">{状态?.查找?.总数 ? `${状态.查找.当前}/${状态.查找.总数}` : '没有匹配'}</span>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行状态(() => window.小M.浏览器.查找(查找词), '')}>查找下一个</button>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.小M.浏览器.停止查找(), '')}>清除</button>
          <button type="button" className="x-图标钮" aria-label="关闭查找" onClick={() => { 设查找开(false); void window.小M.浏览器.停止查找().catch(() => undefined) }}>
            ×
          </button>
        </div>
      ) : null}
      {状态?.待授权 ? (
        <div className="x-浏览权限" role="alert">
          <span>{状态.待授权.来源} 请求「{状态.待授权.权限}」权限</span>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 答复权限(true, true, '已允许并记住')}>允许并记住</button>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 答复权限(true, false, '已允许本次')}>仅本次</button>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 答复权限(false, false, '已拒绝')}>拒绝</button>
        </div>
      ) : null}
      {侧栏 ? (
        <div className="x-浏览抽屉">
          {侧栏 === '权限' ? (
            <>
              <div className="x-浏览抽屉行">
                <span className="x-小字">已记住 {权限们.length} 项站点权限；撤销后网页会重新询问。</span>
                {当前站点 && 权限们.length ? (
                  <button type="button" className="x-按钮 x-小钮" onClick={() => void 撤销站点权限(当前站点)}>
                    撤销本站全部
                  </button>
                ) : null}
              </div>
              {权限们.length === 0 ? (
                <span className="x-小字">还没有记住的权限。网页请求定位、麦克风、剪贴板等权限时，选择“允许并记住”会出现在这里。</span>
              ) : (
                权限们.slice(0, 60).map((项) => (
                  <div key={`${项.来源}_${项.键}`} className="x-浏览抽屉行" data-当前={项.来源 === 当前站点 ? '是' : '否'}>
                    <span className="x-浏览权限站" title={项.来源}>
                      <strong>{项.来源.replace(/^https?:\/\//, '')}</strong>
                      <span className="x-小字">{项.名称}</span>
                    </span>
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 撤销站点权限(项.来源, 项.键)}>
                      撤销
                    </button>
                  </div>
                ))
              )}
            </>
          ) : 侧栏 === '下载' ? (
            <>
              <div className="x-浏览抽屉行">
                <span className="x-浏览抽屉链" title={下载目录 || '下载/神识下载'}>
                  保存到
                  <span className="x-小字">{下载目录 || '下载/神识下载'}</span>
                </span>
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 选择下载目录()}>
                  更改目录
                </button>
              </div>
              {下载数 === 0 ? (
                <span className="x-小字">还没有下载任务。网页触发的下载会按上面的目录保存。</span>
              ) : (
                <>
                  <div className="x-浏览抽屉行">
                    <span className="x-小字">共 {下载数} 项</span>
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.小M.浏览器.清空下载(), '已清空下载列表')}>
                      清空列表
                    </button>
                  </div>
                  {(状态?.下载们 || []).slice(0, 40).map((项) => (
                    <div key={项.id} className="x-浏览抽屉行">
                      <span className="x-浏览抽屉链" title={`${项.文件名} ${项.保存路径}`}>
                        {项.文件名}
                        <span className="x-小字">
                          {` · ${项.状态}${项.总字节 ? ` ${Math.min(100, Math.round((项.已收字节 / 项.总字节) * 100))}%` : ''}`}
                        </span>
                      </span>
                      {项.状态 === '下载中' ? (
                        <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.小M.浏览器.取消下载(项.id), '已取消下载')}>
                          取消
                        </button>
                      ) : null}
                      {项.状态 === '已完成' ? (
                        <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.小M.浏览器.打开下载文件(项.id), '已打开下载文件')}>
                          打开
                        </button>
                      ) : null}
                      {项.状态 !== '下载中' ? (
                        <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.小M.浏览器.打开下载位置(项.id), '已在资源管理器中定位')}>
                          位置
                        </button>
                      ) : null}
                    </div>
                  ))}
                </>
              )}
            </>
          ) : (侧栏 === '书签' ? 书签们 : 历史们).length === 0 ? (
            <span className="x-小字">{侧栏 === '书签' ? '还没有书签，点“收藏”加一条' : '还没有浏览记录'}</span>
          ) : (
            (侧栏 === '书签' ? 书签们 : 历史们).slice(0, 40).map((项) => (
              <div key={项.id} className="x-浏览抽屉行">
                <button type="button" className="x-浏览抽屉链" title={`${项.标题} ${项.地址}`} onClick={() => { 设地址(项.地址); 设侧栏(''); void 执行状态(() => window.小M.浏览器.打开(项.地址, 取边界() ?? undefined), '') }}>
                  {项.标题 || 项.地址}
                </button>
                {侧栏 === '书签' ? (
                  <button type="button" className="x-浏览标签关" aria-label="删除书签" onClick={() => void window.小M.浏览器.删书签(项.id).then(设书签们).catch((错误) => 设提示(`删除书签失败：${错误文本(错误)}`))}>×</button>
                ) : null}
              </div>
            ))
          )}
        </div>
      ) : null}
      {提示 ? (
        <div className="x-浏览提示" data-态={/失败|错误|不可用|打不开|不能/.test(提示) ? '错' : '成'} role="status">
          <span>{提示}</span>
          <button type="button" className="x-图标钮" aria-label="关闭提示" onClick={() => 设提示('')}>×</button>
        </div>
      ) : null}
      <div className="x-浏览视口" ref={视口}>
        {状态?.错误 ? (
          <div className="x-浏览错位" role="alert">
            <div className="x-浏览占位题">网页打不开</div>
            <div className="x-浏览错文">{状态.错误}</div>
            <div className="x-小字">{状态.地址 || 地址}</div>
            <div className="x-浏览错作">
              <button type="button" className="x-按钮" data-主="是" onClick={() => void 前往()}>
                重试
              </button>
              <button type="button" className="x-按钮" onClick={() => void 执行(() => window.小M.浏览器.打开外部(), '已交给系统浏览器')}>
                外部打开
              </button>
              <button
                type="button"
                className="x-按钮"
                onClick={() => void navigator.clipboard.writeText(状态.地址 || 地址).then(() => 设提示('地址已复制')).catch(() => 设提示('复制失败：剪贴板不可用'))}
              >
                复制地址
              </button>
            </div>
          </div>
        ) : (
          <div className="x-浏览占位">
            <div className="x-浏览占位题">内置浏览器</div>
            <div className="x-小字">输入网址后回车；页面运行在独立会话里，不继承桌面权限。</div>
          </div>
        )}
      </div>
      <div className="x-浏览脚">
        <span className="x-浏览状态" data-危={状态?.错误 ? '是' : '否'}>
          {脚注}
        </span>
        <span className="x-浏览地址文">{状态?.地址 || '未加载'}</span>
        {(状态?.下载们 || []).length > 0 ? (
          <span className="x-浏览下载们">
            {状态?.下载们.slice(0, 3).map((项) => (
              <span key={项.id} className="x-浏览下载">
                {项.文件名}
                <small>{项.状态}{项.总字节 ? ` ${Math.min(100, Math.round((项.已收字节 / 项.总字节) * 100))}%` : ''}</small>
                {项.状态 === '下载中' ? (
                  <button type="button" className="x-浏览标签关" aria-label="取消下载" onClick={() => void 执行(() => window.小M.浏览器.取消下载(项.id), '已取消下载')}>×</button>
                ) : null}
              </span>
            ))}
          </span>
        ) : null}
      </div>
    </section>
  )
}

/* ============================== 外壳 ============================== */

/** 三种自定义提示音：用 WebAudio 合成，避免为音效额外打包音频文件。 */
function 播放提示音(声音: string): void {
  if (声音 === '关闭') return
  try {
    const 上下文 = new AudioContext()
    const 序列: { 频率: number; 时长: number; 增益: number }[] =
      声音 === '清脆'
        ? [
            { 频率: 880, 时长: 0.09, 增益: 0.16 },
            { 频率: 1320, 时长: 0.12, 增益: 0.13 },
            { 频率: 1760, 时长: 0.16, 增益: 0.1 }
          ]
        : 声音 === '沉稳'
          ? [
              { 频率: 330, 时长: 0.18, 增益: 0.2 },
              { 频率: 247, 时长: 0.26, 增益: 0.16 }
            ]
          : [
              { 频率: 523, 时长: 0.12, 增益: 0.14 },
              { 频率: 659, 时长: 0.12, 增益: 0.12 },
              { 频率: 784, 时长: 0.2, 增益: 0.1 }
            ]
    void 上下文.resume().catch(() => {})
    let 起 = 上下文.currentTime + 0.02
    for (const 音 of 序列) {
      const 振荡 = 上下文.createOscillator()
      const 增益 = 上下文.createGain()
      振荡.type = 'sine'
      振荡.frequency.setValueAtTime(音.频率, 起)
      增益.gain.setValueAtTime(0.0001, 起)
      增益.gain.exponentialRampToValueAtTime(音.增益, 起 + 0.02)
      增益.gain.exponentialRampToValueAtTime(0.0001, 起 + 音.时长)
      振荡.connect(增益)
      增益.connect(上下文.destination)
      振荡.start(起)
      振荡.stop(起 + 音.时长 + 0.02)
      起 += 音.时长 * 0.82
    }
    window.setTimeout(() => void 上下文.close().catch(() => {}), 900)
  } catch {
    // 音频设备不可用时保持静默，不阻断通知
  }
}

export function 新壳应用() {
  const [面, 设面] = useState<面>(() => {
    const 保存 = 读本地(本地键.面)
    return 保存 === '工作台' || 保存 === '专家团' || 保存 === '能力' || 保存 === '知识' || 保存 === '编码' ? 保存 : '对话'
  })
  const [版本, 设版本] = useState('1.6.1')
  useEffect(() => {
    void window.小M.系统.版本().then((值) => 设版本(String(值 || '1.6.1')))
  }, [])
  useEffect(() => {
    const 停 = 桥.事件.通知声音((声音) => 播放提示音(声音))
    return 停
  }, [])
  const [模型刷新键, 设模型刷新键] = useState(0)
  const [初会话, 设初会话] = useState(() => 读本地(本地键.会话))
  const [浏览开, 设浏览开] = useState(() => 读本地(本地键.浏览开) === '1')
  const [设置开, 设设置开] = useState(false)
  const [设置页, 设设置页] = useState('通用')
  const [设置模型id, 设设置模型id] = useState('')
  const [设置键, 设设置键] = useState(0)
  const [能力签, 设能力签] = useState<能力页签>('专家个性')
  const [任务定位, 设任务定位] = useState<{ 页: 任务页; 词?: string; 键: number } | undefined>()
  const [知识定位, 设知识定位] = useState<{ 页签: 知识页签; 词?: string; 键: number } | undefined>()
  const [编码定位, 设编码定位] = useState<{ 路径: string; 键: number } | undefined>()
  const [全局队列, 设全局队列] = useState<对话队列状态>({ 运行中: [], 排队: [], 并发上限: 3, 排队上限: 20 })
  const [队列开, 设队列开] = useState(false)
  const [队列会话名, 设队列会话名] = useState<Record<string, string>>({})
  const [系统深色, 设系统深色] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
  const [朗读响应, 设朗读响应] = useState(false)
  const [导航设置开, 设导航设置开] = useState(false)
  const [导航坐标, 设导航坐标] = useState({ x: 214, y: 52 })
  const 导航面板引用 = useRef<HTMLDivElement>(null)
  const [拖动导航, 设拖动导航] = useState<string | null>(null)
  const [拖动目标, 设拖动目标] = useState<{ 键: string; 后: boolean } | null>(null)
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
      const 值 = JSON.parse(读本地(本地键.导航顺序) || '[]')
      const 有效 = Array.isArray(值)
        ? Array.from(new Set(值.filter((项): 项 is string => typeof 项 === 'string' && 导航全部.includes(项))))
        : []
      return [...有效, ...导航全部.filter((项) => !有效.includes(项))]
    } catch {
      return [...导航全部]
    }
  })

  useEffect(() => {
    写本地(本地键.面, 面)
  }, [面])

  useEffect(() => {
    写本地(本地键.隐藏导航, JSON.stringify(隐藏导航))
  }, [隐藏导航])

  useEffect(() => {
    写本地(本地键.导航顺序, JSON.stringify(导航顺序))
  }, [导航顺序])

  useLayoutEffect(() => {
    if (!导航设置开) return
    const 面板 = 导航面板引用.current
    if (!面板) return
    const 范围 = 面板.getBoundingClientRect()
    const 右溢 = 范围.right - (window.innerWidth - 8)
    const 下溢 = 范围.bottom - (window.innerHeight - 8)
    if (右溢 <= 0 && 下溢 <= 0) return
    const 比例 = 面板.offsetWidth > 0 ? 范围.width / 面板.offsetWidth : 1
    设导航坐标((旧) => ({
      x: 旧.x - Math.max(0, 右溢) / 比例,
      y: 旧.y - Math.max(0, 下溢) / 比例
    }))
  }, [导航设置开, 导航坐标.x, 导航坐标.y])

  useEffect(() => {
    if (!导航设置开) return
    const 点外 = (事件: PointerEvent) => {
      const 目标 = 事件.target as Element | null
      if (目标?.closest('.x-导航设置')) return
      设导航设置开(false)
    }
    const 按键 = (事件: KeyboardEvent) => {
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
    写本地(本地键.浏览开, 浏览开 ? '1' : '0')
  }, [浏览开])

  useEffect(() => {
    if (初会话) 写本地(本地键.会话, 初会话)
  }, [初会话])

  useEffect(() => {
    let 取消 = false
    void 桥.队列.状态().then((值) => {
      if (!取消) 设全局队列(值)
    }).catch(() => {})
    const 停 = 桥.事件.对话队列((值) => {
      if (!取消) 设全局队列(值)
    })
    return () => {
      取消 = true
      停()
    }
  }, [])

  useEffect(() => {
    const ids = [...全局队列.运行中, ...全局队列.排队.map((项) => 项.conversationId)]
    if (ids.length === 0) return
    let 取消 = false
    void 桥.会话.列表().then((列表) => {
      if (取消) return
      const 名: Record<string, string> = {}
      for (const 项 of 列表) {
        if (ids.includes(项.id)) 名[项.id] = 项.title || '未命名对话'
      }
      设队列会话名(名)
    }).catch(() => {})
    return () => {
      取消 = true
    }
  }, [全局队列])

  const 队列标题 = (会话id: string): string => 队列会话名[会话id] || '未命名对话'
  const 取消排队任务 = async (会话id: string) => {
    const 结果 = await 桥.队列.取消(会话id)
    if (!结果.ok) {
      // 面板里没有聊天错误条，用系统提示音和标题栏样式无法表达；直接刷新队列即可
      void 桥.队列.状态().then(设全局队列).catch(() => {})
    }
  }

  useEffect(() => {
    const 监听 = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!监听) return
    const 变化 = (事件: MediaQueryListEvent) => 设系统深色(事件.matches)
    监听.addEventListener('change', 变化)
    return () => 监听.removeEventListener('change', 变化)
  }, [])

  // 透明窗口用 CSS 圆角裁切；最大化时铺满屏幕，需要把圆角收回，避免四角露出桌面
  useEffect(() => {
    let 活跃 = true
    const 同步最大化 = () => {
      void 桥.系统.窗口控制.是否最大化()
        .then((最大化) => {
          if (!活跃) return
          document.documentElement.dataset.最大化 = 最大化 ? '是' : '否'
        })
        .catch(() => {})
    }
    同步最大化()
    window.addEventListener('resize', 同步最大化)
    return () => {
      活跃 = false
      window.removeEventListener('resize', 同步最大化)
    }
  }, [])

  // 主题与字号：启动时读一次设置；设置窗口改完会广播，这里重新读取
  useEffect(() => {
    let 已卸载 = false
    const 应用 = async () => {
      try {
        const 设置 = await 桥.设置.读取()
        if (已卸载) return
        const 动态主题 = 设置.主题 === '动态'
        const 主题 = 设置.主题 === '浅色' || 设置.主题 === '深色'
          ? 设置.主题
          : 系统深色 ? '深色' : '浅色'
        document.documentElement.dataset.主题 = 主题
        document.documentElement.dataset.动态主题 = 动态主题 ? '是' : '否'
        document.documentElement.style.colorScheme = 主题 === '深色' ? 'dark' : 'light'
        const 字号比例 = 设置.界面字号 === '小' ? 0.9 : 设置.界面字号 === '大' ? 1.1 : 1
        document.body.style.zoom = String(字号比例)
        document.body.style.setProperty('--x-反缩放', String(1 / 字号比例))
        const 开 = Boolean(设置.开放爪?.语音?.朗读响应)
        设朗读响应(开)
        void 桥.系统.设置标题栏主题(主题 === '深色').catch(() => {})
      } catch {
        // 设置库未就绪时保持默认明暗
      }
    }
    void 应用()
    const 取消 = 桥.设置窗口.在变更(() => {
      void 应用()
      设模型刷新键((旧) => 旧 + 1)
    })
    return () => {
      已卸载 = true
      取消()
    }
  }, [系统深色])

  useEffect(() => {
    const 取消打开 = 桥.设置窗口.在打开((选项) => {
      if (浏览开) 设浏览开(false)
      const 目标页 = String(选项?.页 || (选项?.模型id ? '模型' : ''))
      if (目标页 === '专家团') {
        设设置开(false)
        设面('专家团')
        return
      }
      if (目标页 === '连接器' || 目标页 === '能力中心' || 目标页 === '技能' || 目标页 === '专家个性') {
        设设置开(false)
        设能力签(目标页 === '连接器' ? '连接器' : 目标页 === '技能' ? '技能' : '专家个性')
        设面('能力')
        return
      }
      设设置页(目标页)
      设设置模型id(String(选项?.模型id || ''))
      设设置键((旧) => 旧 + 1)
      设设置开(true)
    })
    const 取消关闭 = 桥.设置窗口.在关闭(() => 设设置开(false))
    return () => {
      取消打开()
      取消关闭()
    }
  }, [浏览开])

  const 切面 = (项: 面) => {
    if (浏览开) 设浏览开(false)
    document.documentElement.style.setProperty('--x-滚动', '0')
    设面(项)
  }

  useEffect(
    () =>
      桥.事件.打开会话(({ 会话id }) => {
        if (!会话id) return
        设初会话(会话id)
        切面('对话')
      }),
    []
  )

  const 打开设置 = (模型id?: string) => {
    if (浏览开) 设浏览开(false)
    设设置页(模型id ? '模型' : '')
    设设置模型id(模型id || '')
    设设置键((旧) => 旧 + 1)
    设设置开(true)
  }

  const 打开设置页 = (页: string) => {
    if (浏览开) 设浏览开(false)
    设设置页(页)
    设设置模型id('')
    设设置键((旧) => 旧 + 1)
    设设置开(true)
  }

  const 关闭设置抽屉 = () => 设设置开(false)

  const 定位到文字 = (词: string) => {
    const 键 = 词.trim()
    if (!键) return
    const 节点们 = Array.from(document.querySelectorAll<HTMLElement>('.x-设置窗 *, .x-资源页 *'))
      .filter((项) => !项.closest('.x-全局搜索') && 项.children.length === 0 && (项.textContent || '').trim().includes(键))
    if (!节点们.length) return
    const 目标 = 节点们
      .sort((甲, 乙) => (甲.textContent || '').length - (乙.textContent || '').length)[0]
    const 块 = 目标.closest<HTMLElement>('button, article, .x-设置行, .x-设置卡, .x-资源卡, .x-连接器行, li') || 目标
    块.scrollIntoView({ block: 'center', behavior: 'smooth' })
    块.classList.add('x-定位高亮')
    window.setTimeout(() => 块.classList.remove('x-定位高亮'), 1800)
  }

  const 打开全局目标 = (目标: 全局搜索目标) => {
    if (目标.类 === '页面') {
      if (目标.页 === '浏览器') {
        设浏览开(true)
        return
      }
      切面(目标.页)
      if (目标.词) window.setTimeout(() => 定位到文字(目标.词!), 300)
      return
    }
    if (目标.类 === '工作台') {
      设任务定位({ 页: 目标.页, 词: 目标.词, 键: Date.now() })
      切面('工作台')
      return
    }
    if (目标.类 === '能力') {
      设能力签(目标.页签)
      切面('能力')
      if (目标.词) window.setTimeout(() => 定位到文字(目标.词!), 300)
      return
    }
    if (目标.类 === '知识') {
      设知识定位({ 页签: 目标.页签, 词: 目标.词, 键: Date.now() })
      切面('知识')
      if (目标.词 && (目标.页签 === '记忆' || 目标.页签 === '进化')) {
        window.setTimeout(() => 定位到文字(目标.词!), 380)
      }
      return
    }
    if (目标.类 === '设置') {
      if (目标.模型id) 打开设置(目标.模型id)
      else 打开设置页(目标.页)
      if (目标.词) window.setTimeout(() => 定位到文字(目标.词!), 320)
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
    }
  }

  // 兼容旧设置页深链：能力类旧页转到主窗口能力页；其余仍在主窗口打开对应抽屉页
  useEffect(() => {
    const 参数 = new URLSearchParams(window.location.search)
    if (参数.get('设置') !== '1') return
    const 模型id = 参数.get('模型id') || ''
    if (模型id) {
      打开设置(模型id)
      return
    }
    const 页 = 参数.get('页') || '通用'
    if (页 === '专家团') {
      切面('专家团')
      return
    }
    if (页 === '连接器' || 页 === '能力中心' || 页 === '技能' || 页 === '专家个性') {
      设能力签(页 === '连接器' ? '连接器' : 页 === '技能' ? '技能' : '专家个性')
      设面('能力')
      return
    }
    打开设置页(页)
  }, [])

  return (
    <div className="x-壳">
      <div className="x-顶栏">
        <div className="x-窗口钮组">
          <button type="button" className="x-窗口钮" aria-label="最小化" onClick={() => void 桥.系统.窗口控制.最小化()}>
            ─
          </button>
          <button
            type="button"
            className="x-窗口钮"
            aria-label="最大化"
            onClick={() => void 桥.系统.窗口控制.切换最大化()}
          >
            ▢
          </button>
          <button type="button" className="x-窗口钮" aria-label="关闭" onClick={() => void 桥.系统.窗口控制.关闭()}>
            ✕
          </button>
        </div>
      </div>
      <aside
        className="x-轨"
        onContextMenu={(事件) => {
          const 目标 = 事件.target as HTMLElement
          if (目标.closest('input, textarea')) return
          事件.preventDefault()
          const x = Math.max(8, 事件.clientX)
          const y = Math.max(34, 事件.clientY)
          设导航坐标({ x, y })
          设导航设置开(true)
        }}
      >
        <全局搜索 on打开={打开全局目标} />
        <nav className="x-导航" aria-label="主导航" title="右键可自定义导航">
          {导航顺序
            .filter((项) => !隐藏导航.includes(项))
            .map((项) => (
              <button
                key={项}
                type="button"
                className="x-导航按钮"
                data-面={项}
                data-选={项 === '浏览器' ? (浏览开 ? '是' : '否') : !浏览开 && 面 === 项 ? '是' : '否'}
                onClick={() => {
                  if (项 === '浏览器') {
                    设浏览开(true)
                    return
                  }
                  if (项 === '对话') 设初会话('')
                  if (项 === '工作台') 设任务定位({ 页: '运行记录', 键: Date.now() })
                  切面(项 as 面)
                }}
              >
                <导航图形 名={项} />
                <span className="x-导航名">{导航显示名[项] || 项}</span>
              </button>
            ))}
        </nav>
        <div className="x-轨脚">
          {全局队列.运行中.length + 全局队列.排队.length > 0 ? (
            <button type="button" className="x-队列入口" onClick={() => 设队列开((旧) => !旧)}>
              <span className="x-队列入口点" />
              <span className="x-队列入口名">任务队列</span>
              <span className="x-队列入口数">
                {全局队列.运行中.length}/{全局队列.并发上限}
                {全局队列.排队.length > 0 ? ` · 排队 ${全局队列.排队.length}` : ''}
              </span>
            </button>
          ) : null}
          <button type="button" className="x-导航按钮" onClick={() => 打开设置()}>
            <导航图形 名="设置" />
            <span className="x-导航名">设置</span>
          </button>
          <span className="x-小字">v{版本} · 本地单机</span>
        </div>
      </aside>

      {导航设置开 ? (
        <div
          className="x-导航设置"
          role="dialog"
          aria-label="自定义左侧导航"
          ref={导航面板引用}
          style={{ left: 导航坐标.x, top: 导航坐标.y }}
        >
          <div className="x-导航设置头">
            <strong>自定义导航</strong>
            <button type="button" className="x-图标钮 x-导航设置关" aria-label="关闭自定义导航" onClick={() => 设导航设置开(false)}>×</button>
          </div>
          <div className="x-导航设置节">一级菜单</div>
          <p className="x-小字">拖动右侧六点手柄调整顺序；勾选控制知识、编码、浏览器是否显示。</p>
          <div className="x-导航设置列">
            {导航顺序.map((项, 序) => {
              const 可隐藏 = 导航可隐藏.includes(项)
              return (
                <div
                  key={项}
                  className="x-导航设置行"
                  data-拖动={拖动导航 === 项 ? '是' : '否'}
                  data-拖过={拖动目标?.键 === 项 ? '是' : '否'}
                  data-后={拖动目标?.键 === 项 && 拖动目标.后 ? '是' : '否'}
                  draggable
                  onDragStart={(事件) => {
                    设拖动导航(项)
                    设拖动目标(null)
                    事件.dataTransfer.effectAllowed = 'move'
                    事件.dataTransfer.setData('text/plain', 项)
                  }}
                  onDragOver={(事件) => {
                    if (!拖动导航 || 拖动导航 === 项) return
                    事件.preventDefault()
                    事件.dataTransfer.dropEffect = 'move'
                    const 范围 = 事件.currentTarget.getBoundingClientRect()
                    设拖动目标({ 键: 项, 后: 事件.clientY > 范围.top + 范围.height / 2 })
                  }}
                  onDragLeave={(事件) => {
                    if (事件.currentTarget.contains(事件.relatedTarget as Node | null)) return
                    设拖动目标((旧) => (旧?.键 === 项 ? null : 旧))
                  }}
                  onDrop={(事件) => {
                    事件.preventDefault()
                    if (!拖动导航 || 拖动导航 === 项) return
                    const 范围 = 事件.currentTarget.getBoundingClientRect()
                    const 后 = 事件.clientY > 范围.top + 范围.height / 2
                    设导航顺序((旧) => {
                      const 从 = 旧.indexOf(拖动导航)
                      const 到 = 旧.indexOf(项)
                      if (从 < 0 || 到 < 0 || 从 === 到) return 旧
                      const 新 = 旧.filter((名) => 名 !== 拖动导航)
                      let 插入 = 新.indexOf(项)
                      if (后) 插入 += 1
                      新.splice(插入, 0, 拖动导航)
                      return 新
                    })
                    设拖动导航(null)
                    设拖动目标(null)
                  }}
                  onDragEnd={() => {
                    设拖动导航(null)
                    设拖动目标(null)
                  }}
                >
                  <span className="x-导航设置号">{String(序 + 1).padStart(2, '0')}</span>
                  <label className="x-导航设置主">
                    <input
                      type="checkbox"
                      checked={可隐藏 ? !隐藏导航.includes(项) : true}
                      disabled={!可隐藏}
                      aria-label={`${导航显示名[项] || 项}${可隐藏 ? '显示' : '固定显示'}`}
                      onChange={(事件) => {
                        const 显示 = 事件.target.checked
                        设隐藏导航((旧) => 显示 ? 旧.filter((名) => 名 !== 项) : Array.from(new Set([...旧, 项])))
                        if (!显示 && 项 === '浏览器' && 浏览开) 设浏览开(false)
                        if (!显示 && 面 === 项) 切面('对话')
                      }}
                    />
                    <span>
                      <strong>{导航显示名[项] || 项}</strong>
                      <span className="x-导航设置副">{可隐藏 ? '可隐藏' : '固定显示'}</span>
                    </span>
                  </label>
                  <button
                    type="button"
                    className="x-导航拖动柄"
                    title="拖动排序；聚焦后也可用上下方向键移动"
                    aria-label={`拖动${导航显示名[项] || 项}排序`}
                    onKeyDown={(事件) => {
                      if (事件.key !== 'ArrowUp' && 事件.key !== 'ArrowDown') return
                      事件.preventDefault()
                      const 方向 = 事件.key === 'ArrowUp' ? -1 : 1
                      设导航顺序((旧) => {
                        const 当前 = 旧.indexOf(项)
                        const 目标 = 当前 + 方向
                        if (当前 < 0 || 目标 < 0 || 目标 >= 旧.length) return 旧
                        const 新 = [...旧]
                        ;[新[当前], 新[目标]] = [新[目标], 新[当前]]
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
            <button type="button" className="x-导航设置重置" onClick={() => { 设隐藏导航([]); 设导航顺序([...导航全部]) }}>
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
                运行 {全局队列.运行中.length}/{全局队列.并发上限} · 排队 {全局队列.排队.length}/{全局队列.排队上限}
                · 排队项重启后自动恢复
              </div>
            </div>
            <button type="button" className="x-队列面板关" onClick={() => 设队列开(false)} aria-label="关闭任务队列">
              ×
            </button>
          </div>
          <div className="x-队列面板体">
            {全局队列.运行中.length === 0 && 全局队列.排队.length === 0 ? (
              <div className="x-队列空">当前没有运行或排队中的任务。</div>
            ) : null}
            {全局队列.运行中.length > 0 ? (
              <div className="x-队列段">
                <div className="x-队列段题">运行中</div>
                {全局队列.运行中.map((会话id) => (
                  <button
                    key={`运行_${会话id}`}
                    type="button"
                    className="x-队列行 x-队列主"
                    onClick={() => {
                      设初会话(会话id)
                      切面('对话')
                      设队列开(false)
                    }}
                  >
                    <span className="x-队列点" data-态="运行" />
                    <span className="x-队列名">{队列标题(会话id)}</span>
                    <span className="x-队列态">运行中</span>
                  </button>
                ))}
              </div>
            ) : null}
            {全局队列.排队.length > 0 ? (
              <div className="x-队列段">
                <div className="x-队列段题">等待运行</div>
                {全局队列.排队.map((项, 序) => (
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
                      <span className="x-队列名">{队列标题(项.conversationId)}</span>
                      <span className="x-队列摘要">{项.文本 || '空消息'}</span>
                    </button>
                    <button
                      type="button"
                      className="x-队列叉"
                      onClick={() => void 取消排队任务(项.conversationId)}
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

      {浏览开 ? (
        <浏览面 on关闭={() => 设浏览开(false)} />
      ) : 面 === '对话' ? (
        <对话面
          on去设置模型={(id) => 打开设置(id)}
          on去设置页={打开设置页}
          模型刷新键={模型刷新键}
          初会话={初会话}
          自动朗读={朗读响应}
          on去任务页={() => {
            设任务定位({ 页: '运行记录', 键: Date.now() })
            切面('工作台')
          }}
          on当前会话={(id) => {
            if (id && id !== 初会话) 设初会话(id)
          }}
        />
      ) : 面 === '工作台' ? (
        <工作台面
          定位={任务定位}
          on定位消费={() => 设任务定位(undefined)}
          on打开会话={(id) => {
            设初会话(id)
            切面('对话')
          }}
          定时页={
            <自动化面
              嵌入
              on打开会话={(id) => {
                设初会话(id)
                切面('对话')
              }}
            />
          }
          炼神页={<悬赏面 嵌入 />}
        />
      ) : 面 === '专家团' ? (
        <专家团面
          on打开会话={(id) => {
            设初会话(id)
            切面('对话')
          }}
        />
      ) : 面 === '能力' ? (
        <能力面
          on进入专家团={() => 切面('专家团')}
          初始页签={能力签}
        />
      ) : 面 === '知识' ? (
        <知识面
          定位={知识定位}
          on打开会话={(id) => {
            设初会话(id)
            切面('对话')
          }}
        />
      ) : (
        <编码面 定位文件={编码定位} />
      )}

      {设置开 ? (
        <设置窗口
          key={设置键}
          初始页={设置页}
          初始模型id={设置模型id}
          on关闭={关闭设置抽屉}
        />
      ) : null}

      <任务通知提示
        on查看={(runId) => {
          设任务定位({ 页: '运行记录', 词: runId, 键: Date.now() })
          切面('工作台')
        }}
      />
    </div>
  )
}

















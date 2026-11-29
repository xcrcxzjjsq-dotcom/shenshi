/**
 * 神识 · 新壳（批 A）
 *
 * 一级面：对话、成长、编码、悬赏；技能与插件在对话工具里调用，
 * 知识、任务与定时收在设置面板，记忆与进化在成长页，内置浏览器从设置「能力入口」打开。
 */
import { useEffect, useMemo, useRef, useState, type DragEvent, type ClipboardEvent } from 'react'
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
  应用设置,
  附件内容,
  工具权限项,
  工具授权值,
  定时概览,
  沙箱可观测,
  本地推理诊断,
  本地基准结果,
  启动状态,
  自有网关状态,
  语音转写状态,
  内置网页状态,
  浏览器边界,
  模型库概览,
  模型库条目,
  专家团信息
} from '../../共享/类型'
import type { MCP状态 } from '../../共享/推理'
import type { 悬赏单, 编排运行, 修为档案 } from '../../共享/编排'
import { 模型配置弹窗, 模型快速选择, 是本机模型地址 } from './模型配置'
import './新壳.css'
import { 画布 } from './画布'
import { 定时任务面板 } from './定时任务面板'
import { 成长面 } from './成长'
import { 编码面 } from './编码'
import { 工作台面 } from './工作台'
import { 专家团面 } from './专家团页'
import { 液态光景, 启用液态光景 } from './液态玻璃'

type 面 = '对话' | '工作台' | '专家团' | '成长' | '编码' | '悬赏'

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
          )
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

function 对话面(属性: { on去设置模型: (id?: string) => void; 模型刷新键: number; 初会话?: string }) {
  const [会话列表, 设会话列表] = useState<会话[]>([])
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
  const [产物开, 设产物开] = useState(false)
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
  const [专家团队, 设专家团队] = useState<专家团信息[]>([])
  const [召集团队, 设召集团队] = useState('')
  const [团队进度, 设团队进度] = useState<Array<{ 名称: string; 摘要: string; 阶段: '成员' | '团长'; 角色?: '成员' | '替补' | '团长'; 成功?: boolean; 耗时ms?: number }>>([])
  const [团队说明, 设团队说明] = useState('')
  const 任务刷新中 = useRef(false)
  const 任务待刷新 = useRef(false)
  const 输入引用 = useRef<HTMLTextAreaElement | null>(null)
  const [模型库, 设模型库] = useState<模型库概览 | null>(null)
  const 确认队列 = useRef<确认请求[]>([])
  const 底 = useRef<HTMLDivElement | null>(null)
  const [录音中, 设录音中] = useState(false)
  const [语音提示, 设语音提示] = useState('')
  const [语音失败, 设语音失败] = useState<{ 音频: string; 时长毫秒: number } | null>(null)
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
  }, [当前])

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
    void 桥.设置.读取()
      .then((值) => {
        设划词开(Boolean(值.开放爪?.常规?.AI划词工具栏))
        设跟进方式(值.开放爪?.常规?.多条消息跟进 === '引导' ? '引导' : '队列')
      })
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

  const 拉会话 = async () => {
    const 列表 = await 桥.会话.列表()
    设会话列表(列表.filter((项) => !项.archived))
    if (!当前引用.current && 列表.length) 设当前(列表[0].id)
  }

  useEffect(() => {
    void 拉会话()
    void 桥.模型库.概览().then(设模型库)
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
      设聊天错误(原因 instanceof Error ? 原因.message : String(原因))
    }
  }

  useEffect(() => {
    if (!当前) {
      设消息们([])
      return
    }
    void 桥.消息.列表(当前).then(设消息们)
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
    return () => {
      取消 = true
    }
  }, [当前])

  const 切执行模式 = async (模式: '自动' | '规划' | '问答') => {
    if (!当前 || 模式 === 执行模式) return
    设执行模式(模式)
    const 结果 = await 桥.任务.设执行模式(当前, 模式)
    设任务目录提示(结果.message)
    window.setTimeout(() => 设任务目录提示(''), 2200)
  }

  const 选任务目录 = async () => {
    if (!当前) return
    const 结果 = await 桥.任务.选工作区(当前)
    设任务目录(结果.目录)
    设任务目录提示(结果.message)
    window.setTimeout(() => 设任务目录提示(''), 2200)
  }

  const 清任务目录 = async () => {
    if (!当前) return
    const 结果 = await 桥.任务.设工作区(当前, '')
    设任务目录('')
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

  const 取消排队任务 = async (会话id: string) => {
    const 结果 = await 桥.队列.取消(会话id)
    if (!结果.ok) {
      设聊天错误(结果.message)
      window.setTimeout(() => 设聊天错误(''), 2200)
    }
  }

  useEffect(() => {
    设产物们([])
    设产物开(false)
    设看产物('')
  }, [当前])

  useEffect(() => {
    const 停 = 桥.事件.聊天((事件: 聊天事件) => {
      const 会话id = 'conversationId' in 事件 ? String(事件.conversationId || '') : ''
      const 是收尾 = 事件.type === '完成' || 事件.type === '错误' || 事件.type === '排队取消'
      // 增量只喂给当前会话；收尾必须处理，否则用户切走后该会话的忙锁永远不释放
      if (!是收尾 && 会话id !== 当前引用.current) return
      if (事件.type === '增量') {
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
        })
        void 刷新任务步()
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
    if (底.current) 底.current.scrollTop = 底.current.scrollHeight
  }, [消息们, 流])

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

  const 识别录音 = async (音频: string, 时长毫秒: number) => {
    设语音失败(null)
    设语音提示('正在本机转写…')
    try {
      const 结果 = await window.小M.开放爪.识别语音(音频, 'audio/wav', 'zh', 时长毫秒)
      if (结果.ok && 结果.文本) {
        设草稿((旧) => `${旧}${旧.trim() ? ' ' : ''}${String(结果.文本).trim()}`)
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

  const 开始录音 = async () => {
    if (录音中) return
    设语音失败(null)
    try {
      const 状态 = await window.小M.开放爪.语音转写状态()
      if (!状态.二进制已就绪 || !状态.模型已就绪) {
        设语音提示('语音转写组件未安装：到设置 →「语音转写」点安装/重试安装，完成后再录音')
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


  const 新建 = async () => {
    const 新 = await 桥.会话.新建('新对话')
    设会话列表((旧) => [新, ...旧])
    设当前(新.id)
  }

  const 追加附件 = (列表: 附件内容[]) => {
    if (!列表.length) return
    设附件们((旧) => [...旧, ...列表].slice(0, 10))
    设聊天错误('')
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
      for (const 文件 of 文件们.slice(0, 10)) {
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
    let 会话id = 传入?.会话id ?? 当前
    if (忙) {
      if (跟进方式 === '队列' && !传入 && 会话id) {
        const 队 = 待发队列.current[会话id] || (待发队列.current[会话id] = [])
        队.push({ 会话id, 文本, 附件: 本轮附件, 团队id: 本轮团队 })
        设队列数(Object.values(待发队列.current).reduce((总, 条) => 总 + 条.length, 0))
        设草稿('')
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
      设草稿('')
      设附件们([])
    }
    设聊天错误('')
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
      void navigator.clipboard.writeText(文本).then(() => 设聊天错误('已复制选中文字')).catch(() => 设聊天错误('复制失败：剪贴板不可用'))
      window.setTimeout(() => 设聊天错误(''), 1800)
      return
    }
    const 前缀 =
      类型 === '解释' ? '请解释这段话的意思、背景和关键概念：\n' :
      类型 === '翻译' ? '请把这段话翻译成中文；如果原文已经是中文，就翻译成英文：\n' :
      '针对这段话继续分析，指出它的问题、遗漏和可以深入的方向：\n'
    设草稿(`${前缀}“${文本}”`)
    window.setTimeout(() => 输入引用.current?.focus(), 0)
  }

  return (
    <div className="x-对话">
      <div className="x-会话栏">
        <div className="x-会话头">
          <button type="button" className="x-按钮 x-新建" onClick={() => void 新建()}>
            新建对话
          </button>
        </div>
        <div className="x-会话列 x-滚动">
          {会话列表.map((项) => (
            <button
              key={项.id}
              type="button"
              className="x-会话项"
              data-选={项.id === 当前 ? '是' : '否'}
              onClick={() => 设当前(项.id)}
              title={项.title}
            >
              {项.title || '未命名'}
            </button>
          ))}
          {会话列表.length === 0 ? <div className="x-小字" style={{ padding: '8px 10px' }}>还没有对话</div> : null}
        </div>
      </div>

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
            document.documentElement.style.setProperty('--x-滚动', (体.scrollTop / 范围).toFixed(3))
          }}
        >
          {消息们.length === 0 && !流.文本 && 流.推理.length === 0 && 工具记录.length === 0 ? (
            <div className="x-空态">
              <h2 className="x-空态题">把一件事交给神识</h2>
              <p className="x-空态文">可以拖入 PDF、Word、Excel、PPT 或图片，也可以直接描述目标；它会在本机拆步骤、调工具、留产物。</p>
              <div className="x-空态片组">
                {[
                  ['整理附件', '把这份文件整理成结论、要点和待办。'],
                  ['写一份文档', '根据下面的材料写一份结构完整的文档。'],
                  ['排查一个问题', '先定位根因，再给最小修复和验证方法。']
                ].map(([标题, 提示文本]) => (
                  <button
                    key={标题}
                    type="button"
                    className="x-空态片"
                    onClick={() => {
                      设草稿(提示文本)
                      window.setTimeout(() => 输入引用.current?.focus(), 0)
                    }}
                  >
                    <span className="x-空态片题">{标题}</span>
                    <span className="x-空态片文">{提示文本}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="x-消息列">
              {渲染项们.map((项) =>
                项.类型 === '消息' ? (
                  <div key={项.id} className="x-消息" data-角色={项.消息.role === 'user' ? 'user' : 'assistant'}>
                    {项.消息.reasoning ? <div className="x-思考行">{项.消息.reasoning.slice(0, 400)}</div> : null}
                    {项.消息.content ? (
                      <div className="x-气泡">
                        {项.消息.role === 'assistant' ? (
                          <富文本 文本={String(项.消息.content)} />
                        ) : (
                          <span className="x-用户原文">{项.消息.content}</span>
                        )}
                        {项.消息.role === 'assistant' && String(项.消息.content).includes('4100') ? (
                          <button
                            type="button"
                            className="x-气泡配置"
                            onClick={() => 属性.on去设置模型(模型库?.当前模型id)}
                          >
                            前往配置
                          </button>
                        ) : null}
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
              {流.文本 ? (
                <div className="x-消息" data-角色="assistant">
                  <div className="x-气泡"><富文本 文本={流.文本} /></div>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {产物开 ? (
          <aside className="x-产物栏">
            <div className="x-产物头">
              <span>产物 · {产物们.length}</span>
              <button type="button" className="x-按钮" onClick={() => 设产物开(false)}>
                关闭
              </button>
            </div>
            <div className="x-产物列 x-滚动">
              {产物们.length === 0 ? <span className="x-小字">这一轮还没有工具产物</span> : null}
              {产物们.map((项) => (
                <button
                  key={项.id}
                  type="button"
                  className="x-产物项"
                  data-选={看产物 === 项.id ? '是' : '否'}
                  onClick={() => 设看产物((旧) => (旧 === 项.id ? '' : 项.id))}
                >
                  <span className="x-产物名">{项.名}</span>
                  <span className="x-小字">
                    {取时间(项.时间)} · {项.结果.length} 字
                  </span>
                  {看产物 === 项.id ? <pre className="x-代码块 x-产物全文">{项.结果}</pre> : null}
                </button>
              ))}
            </div>
          </aside>
        ) : null}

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
          <div className="x-任务栏">
            <div className="x-模式组" role="group" aria-label="任务执行模式">
              {(['自动', '规划', '问答'] as const).map((模式) => (
                <button
                  key={模式}
                  type="button"
                  className="x-模式钮"
                  data-选中={执行模式 === 模式 ? '是' : undefined}
                  title={
                    模式 === '自动'
                      ? '正常调用工具办事'
                      : 模式 === '规划'
                        ? '只输出可执行计划，不改文件、不跑命令'
                        : '只基于已有上下文回答，不调用工具'
                  }
                  onClick={() => void 切执行模式(模式)}
                >
                  {模式}
                </button>
              ))}
            </div>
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
            <div className="x-任务栏主">
              <span className="x-任务栏标">工作目录</span>
              <span className={`x-任务栏路${任务目录 ? '' : ' x-任务栏路默认'}`} title={任务目录 || '跟随设置里的全局工作目录'}>
                {任务目录 || '跟随全局设置'}
              </span>
            </div>
            <div className="x-任务栏钮">
              {任务目录 ? (
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 清任务目录()}>
                  恢复全局
                </button>
              ) : null}
              <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={() => void 选任务目录()}>
                选择目录
              </button>
            </div>
          </div>
          {任务目录提示 ? <div className="x-任务栏提示">{任务目录提示}</div> : null}
          <div
            className="x-输入卡"
            onDragOver={(事件) => {
              事件.preventDefault()
              事件.dataTransfer.dropEffect = 'copy'
            }}
            onDrop={(事件) => void 拖入附件(事件)}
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
              placeholder="输入要交给神识的任务，可拖入或粘贴文件；回车发送"
              value={草稿}
              onChange={(事件) => 设草稿(事件.target.value)}
              onPaste={(事件) => void 粘贴附件(事件)}
              onKeyDown={(事件) => {
                if (事件.key === 'Enter' && !事件.shiftKey) {
                  事件.preventDefault()
                  void 发送()
                }
              }}
            />
            {队列数 > 0 ? (
              <div className="x-语音行">
                <span className="x-小字">已加入发送队列：{队列数} 条；本轮结束后会依次发送。</span>
              </div>
            ) : null}
            {聊天错误 ? (
              <div className="x-聊天错">
                <span>{聊天错误}</span>
                {聊天错误.includes('4100') && 模型库?.当前模型id ? (
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    onClick={() => 属性.on去设置模型(模型库.当前模型id)}
                  >
                    前往配置
                  </button>
                ) : null}
                <button type="button" className="x-按钮 x-小钮" onClick={() => 设聊天错误('')}>
                  收起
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
              <模型快速选择
                模型列表={模型库?.模型列表 || []}
                当前模型id={模型库?.当前模型id || ''}
                on选择={(id) => void 切换模型(id)}
                on去配置={属性.on去设置模型}
              />
              <button
                type="button"
                className="x-产物入口"
                disabled={产物们.length === 0}
                onClick={() => 设产物开((旧) => !旧)}
              >
                产物 {产物们.length}
              </button>
              <button type="button" className="x-产物入口" onClick={() => void 选择附件()}>
                + 附件
              </button>
              <span className="x-小字">Shift + 回车换行</span>
              <button
                type="button"
                className="x-按钮 x-小钮"
                disabled={忙}
                data-录={录音中 ? '是' : '否'}
                onClick={() => void (录音中 ? 停止录音() : 开始录音())}
              >
                {录音中 ? '结束录音' : '语音输入'}
              </button>
              {忙 ? (
                <button type="button" className="x-按钮" onClick={() => void 停止()}>
                  停止
                </button>
              ) : (
                <button type="button" className="x-发送" disabled={!草稿.trim() && !附件们.length} onClick={() => void 发送()}>
                  ↑
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ============================== 悬赏 ============================== */

function 悬赏面() {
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
  const [搜词, 设搜词] = useState('')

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
    const 词 = 搜词.trim().toLowerCase()
    return 单们.filter((项) => {
      if (筛态 !== '全部' && 项.状态 !== 筛态) return false
      if (!词) return true
      return `${项.标题} ${项.目标} ${项.验收标准} ${项.来源}`.toLowerCase().includes(词)
    })
  }, [单们, 筛态, 搜词])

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
    <div className="x-悬赏">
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
        <input
          className="x-输入小 x-悬赏搜"
          placeholder="搜标题、目标或验收标准"
          value={搜词}
          onChange={(事件) => 设搜词(事件.target.value)}
        />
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
                  <p>当前筛选是「{筛态}」{搜词 ? `，关键词「${搜词}」` : ''}。换个条件再试，或清空筛选。</p>
                  <button
                    type="button"
                    className="x-按钮"
                    onClick={() => {
                      设筛态('全部')
                      设搜词('')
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

/* ============================== 设置抽屉 ============================== */

/** 设置里保存的 MCP 服务器条目（沿用 推理MCP配置 的 JSON 结构） */
interface MCP条目 {
  名称: string
  传输: 'stdio' | 'http'
  命令: string
  参数: string[]
  地址: string
  环境变量: Record<string, string>
  启用: boolean
}

function 读MCP条目(文本: string): MCP条目[] {
  try {
    const 对象 = JSON.parse(文本 || '{}') as { servers?: unknown; mcpServers?: unknown }
    const 原始 = Array.isArray(对象.servers) ? 对象.servers : Array.isArray(对象.mcpServers) ? 对象.mcpServers : []
    return 原始.map((项, 序号) => {
      const 记录 = 项 as Record<string, unknown>
      const 地址 = String(记录.地址 || 记录.url || '')
      return {
        名称: String(记录.名称 || 记录.name || `mcp-${序号 + 1}`).slice(0, 40),
        传输: String(记录.传输 || '').toLowerCase() === 'http' || (地址 && !记录.命令) ? 'http' : 'stdio',
        命令: String(记录.命令 || 记录.command || ''),
        参数: Array.isArray(记录.参数 || 记录.args) ? ((记录.参数 || 记录.args) as string[]).map(String) : [],
        地址,
        环境变量: (记录.环境变量 || 记录.env || {}) as Record<string, string>,
        启用: 记录.启用 === undefined ? true : Boolean(记录.启用)
      }
    })
  } catch {
    return []
  }
}

function 错误文本(错误: unknown): string {
  return 错误 instanceof Error ? 错误.message.replace(/^Error invoking remote method '[^']+': /, '') : String(错误)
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

function 浏览面(属性: { on关闭: () => void }) {
  const 视口 = useRef<HTMLDivElement | null>(null)
  const [地址, 设地址] = useState('https://cn.bing.com')
  const [状态, 设状态] = useState<内置网页状态 | null>(null)
  const [提示, 设提示] = useState('')
  const [输入聚焦, 设输入聚焦] = useState(false)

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
          const 新状态 = await window.小M.浏览器.打开('', 边界)
          if (活) 设状态(新状态)
        } else {
          await window.小M.浏览器.设置边界(边界)
        }
      } catch (错误) {
        if (活) 设提示(`浏览器打开失败：${错误文本(错误)}`)
      }
    }
    const 启动 = window.setTimeout(() => void 同步边界(true), 60)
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
    if (状态?.地址 && !输入聚焦) 设地址(状态.地址)
  }, [状态?.地址, 输入聚焦])

  const 前往 = async () => {
    const 边界 = 取边界()
    if (!边界) return 设提示('浏览器区域还没准备好，请稍等')
    设提示('')
    try {
      设状态(await window.小M.浏览器.打开(地址.trim(), 边界))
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

  const 关闭 = () => {
    void window.小M.浏览器
      .关闭()
      .catch(() => undefined)
      .finally(属性.on关闭)
  }

  const 脚注 = 状态?.错误 || 提示 || (状态?.加载中 ? '加载中…' : 状态?.标题 || '等待网址')

  return (
    <section className="x-浏览面" aria-label="内置浏览器">
      <div className="x-浏览头">
        <button
          type="button"
          className="x-按钮 x-浏览钮"
          aria-label="后退"
          disabled={!状态?.可后退}
          onClick={() => void 执行(() => window.小M.浏览器.后退(), '')}
        >
          ←
        </button>
        <button
          type="button"
          className="x-按钮 x-浏览钮"
          aria-label="前进"
          disabled={!状态?.可前进}
          onClick={() => void 执行(() => window.小M.浏览器.前进(), '')}
        >
          →
        </button>
        <button
          type="button"
          className="x-按钮 x-浏览钮"
          aria-label="刷新"
          onClick={() => void 执行(() => window.小M.浏览器.刷新(), '')}
        >
          刷新
        </button>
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
          }}
        />
        <button type="button" className="x-按钮" data-主="是" onClick={() => void 前往()}>
          前往
        </button>
        <button type="button" className="x-按钮" onClick={() => void 执行(() => window.小M.浏览器.打开外部(), '已交给系统浏览器')}>
          外部打开
        </button>
        <button type="button" className="x-按钮" onClick={关闭}>
          关闭
        </button>
      </div>
      <div className="x-浏览视口" ref={视口}>
        {状态?.错误 ? (
          <div className="x-浏览错位" role="alert">
            <div className="x-浏览占位题">网页打不开</div>
            <div className="x-浏览错文">{状态.错误}</div>
            <div className="x-小字">{状态.地址 || 地址}</div>
            <button type="button" className="x-按钮" data-主="是" onClick={() => void 前往()}>
              重试
            </button>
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
      </div>
    </section>
  )
}

function 设置抽屉(属性: {
  on关闭: () => void
  on去页面: (面: 面) => void
  on开浏览器: () => void
  初始模型id?: string
  on模型变更?: () => void
}) {
  const [自动, 设自动] = useState(false)
  const [文档们, 设文档们] = useState<Array<{ title: string; source: string; 块数: number; 字数: number }>>([])
  const [索引中, 设索引中] = useState(false)
  const [索引进度文本, 设索引进度文本] = useState('')
  const [索引结果, 设索引结果] = useState('')
  const [完整设置, 设完整设置] = useState<应用设置 | null>(null)
  const [MCP条目们, 设MCP条目们] = useState<MCP条目[]>([])
  const [MCP快照, 设MCP快照] = useState<MCP状态 | null>(null)
  const [MCP开, 设MCP开] = useState(false)
  const [MCP提示, 设MCP提示] = useState('')
  const [MCP名称, 设MCP名称] = useState('')
  const [MCP传输, 设MCP传输] = useState<'stdio' | 'http'>('stdio')
  const [MCP命令, 设MCP命令] = useState('')
  const [MCP参数, 设MCP参数] = useState('')
  const [MCP地址, 设MCP地址] = useState('')
  const [授权项, 设授权项] = useState<工具权限项[]>([])
  const [授权筛选, 设授权筛选] = useState('')
  const [轻量模型们, 设轻量模型们] = useState<Array<{ id: string; 名称: string; 模型: string; 服务商: string }>>([])
  const [模型库, 设模型库] = useState<模型库概览 | null>(null)
  const [模型配置开, 设模型配置开] = useState(false)
  const [编辑模型, 设编辑模型] = useState<模型库条目 | null>(null)
  const [模型提示, 设模型提示] = useState('')
  const 初始模型已处理 = useRef(false)
  const [推理提示, 设推理提示] = useState('')
  const [定时观测, 设定时观测] = useState<定时概览 | null>(null)
  const [沙箱观测, 设沙箱观测] = useState<沙箱可观测 | null>(null)
  const [运行提示, 设运行提示] = useState('')
  const [定时管理开, 设定时管理开] = useState(false)
  const [运行刷新中, 设运行刷新中] = useState(false)
  const [推理深度, 设推理深度] = useState<本地推理诊断 | null>(null)
  const [深度读取中, 设深度读取中] = useState(false)
  const [基准中, 设基准中] = useState(false)
  const [深度提示, 设深度提示] = useState('')
  const [基准结果, 设基准结果] = useState<本地基准结果 | null>(null)
  const [启动, 设启动] = useState<启动状态 | null>(null)
  const [网关, 设网关] = useState<自有网关状态 | null>(null)
  const [启动提示, 设启动提示] = useState('')
  const [语音状态, 设语音状态] = useState<语音转写状态 | null>(null)
  const [语音提示, 设语音提示] = useState('')
  const [语音安装中, 设语音安装中] = useState(false)

  const 刷新文档 = async () => {
    设文档们(await window.小M.知识库.列表())
  }

  const 刷新模型库 = async () => {
    const 概览 = await window.小M.模型库.概览()
    设模型库(概览)
    设轻量模型们(
      概览.模型列表
        .filter((项) => 项.启用 && 项.生效运行器 === 'openai' && /^https?:\/\//i.test(项.baseUrl))
        .map((项) => ({ id: 项.id, 名称: 项.名称, 模型: 项.model, 服务商: 项.服务商 }))
    )
    return 概览
  }

  useEffect(() => {
    void 刷新文档()
    const 停 = window.小M.知识库.进度((状态) => {
      设索引进度文本(`${状态.阶段} ${状态.已处理}/${状态.总数} · ${状态.当前}`.trim())
    })
    return 停
  }, [])

  const 索引文件夹 = async () => {
    if (索引中) return
    设索引中(true)
    设索引进度文本('正在扫描…')
    设索引结果('')
    try {
      const 结果 = await window.小M.知识库.索引文件夹()
      设索引结果(
        `扫描 ${结果.扫描} 个文件，入库 ${结果.入库} 篇 / ${结果.块数} 块` +
          (结果.跳过.length ? `，跳过 ${结果.跳过.length} 个` : '') +
          (结果.跳过.length ? `（首个原因：${结果.跳过[0].路径} · ${结果.跳过[0].原因}）` : '')
      )
      await 刷新文档()
    } catch (错误) {
      设索引结果(`失败：${错误 instanceof Error ? 错误.message.replace(/^Error invoking remote method '[^']+': /, '') : String(错误)}`)
    } finally {
      设索引中(false)
      设索引进度文本('')
    }
  }

  const 刷新MCP = async () => {
    const [状态, 清单] = await Promise.all([window.小M.MCP.状态(), window.小M.工具权限.清单()])
    设MCP快照(状态)
    设授权项(清单)
  }

  const 保存推理设置 = async (补丁: Partial<应用设置>, 提示: string) => {
    try {
      const 新设置 = await window.小M.设置.保存(补丁)
      设完整设置(新设置)
      设推理提示(提示)
    } catch (错误) {
      设推理提示(`保存失败：${错误文本(错误)}`)
    }
  }

  const 刷新运行观测 = async () => {
    设运行刷新中(true)
    try {
      const [定时, 沙箱] = await Promise.all([window.小M.定时.概览(), window.小M.沙箱.状态()])
      设定时观测(定时)
      设沙箱观测(沙箱)
      设运行提示('')
    } catch (错误) {
      设运行提示(`读取失败：${错误文本(错误)}`)
    } finally {
      设运行刷新中(false)
    }
  }

  const 刷新启动与网关 = async () => {
    try {
      const [启动态, 网关态] = await Promise.all([window.小M.启动.状态(), window.小M.自有网关.状态()])
      设启动(启动态)
      设网关(网关态)
      设启动提示('')
    } catch (错误) {
      设启动提示(`读取失败：${错误文本(错误)}`)
    }
  }

  const 刷新语音状态 = async () => {
    try {
      设语音状态(await window.小M.开放爪.语音转写状态())
      设语音提示('')
    } catch (错误) {
      设语音提示(`读取失败：${错误文本(错误)}`)
    }
  }

  const 安装语音组件 = async () => {
    if (语音安装中) return
    设语音安装中(true)
    设语音提示('正在安装并校验本机 whisper 组件，模型下载可能较慢…')
    try {
      const 结果 = await window.小M.开放爪.安装语音转写()
      设语音提示(结果.message)
      await 刷新语音状态()
    } catch (错误) {
      设语音提示(`安装失败：${错误文本(错误)}。可再次点击重试`)
    } finally {
      设语音安装中(false)
    }
  }

  const 启动或重启网关 = async () => {
    try {
      设启动提示('正在启动自有网关…')
      设网关(await window.小M.自有网关.启动())
      设启动提示('网关启动命令已完成；若仍在启动中，请稍后刷新')
      await 刷新启动与网关()
    } catch (错误) {
      设启动提示(`启动失败：${错误文本(错误)}`)
    }
  }

  const 停止网关 = async () => {
    try {
      设启动提示('正在停止自有网关…')
      设网关(await window.小M.自有网关.停止())
      设启动提示('网关已手动停止；不会再自动重启')
      await 刷新启动与网关()
    } catch (错误) {
      设启动提示(`停止失败：${错误文本(错误)}`)
    }
  }


  const 刷新推理深度 = async () => {
    if (深度读取中) return
    设深度读取中(true)
    try {
      设推理深度(await window.小M.本地模型.诊断())
      设深度提示('')
    } catch (错误) {
      设深度提示(`读取失败：${错误文本(错误)}`)
    } finally {
      设深度读取中(false)
    }
  }

  const 跑本地基准 = async () => {
    if (基准中) return
    设基准中(true)
    设基准结果(null)
    设深度提示('正在加载并跑短/长上下文，需要一点时间…')
    try {
      const 结果 = await window.小M.本地模型.基准()
      设基准结果(结果)
      设深度提示(
        结果.成功
          ? `基准完成：加载 ${结果.加载ms}ms；短/长各 1 条已落盘，可重复对比`
          : `基准未完成：${结果.错误 || '未知原因'}`
      )
      设推理深度(await window.小M.本地模型.诊断())
    } catch (错误) {
      设深度提示(`基准失败：${错误文本(错误)}`)
    } finally {
      设基准中(false)
    }
  }

  const 保存沙盒设置 = async (补丁: Partial<应用设置['开放爪']['沙盒']>, 提示: string) => {    if (!完整设置) return
    try {
      const 新设置 = await window.小M.设置.保存({
        开放爪: { ...完整设置.开放爪, 沙盒: { ...完整设置.开放爪.沙盒, ...补丁 } }
      })
      设完整设置(新设置)
      设运行提示(提示)
      await 刷新运行观测()
    } catch (错误) {
      设运行提示(`保存失败：${错误文本(错误)}`)
    }
  }

  const 启动常驻执行器 = async () => {
    try {
      const 结果 = await window.小M.定时.启动常驻()
      设运行提示(结果.message)
      await 刷新运行观测()
    } catch (错误) {
      设运行提示(`启动失败：${错误文本(错误)}`)
    }
  }

  const 停止常驻执行器 = async () => {
    try {
      const 结果 = await window.小M.定时.停止常驻()
      设运行提示(结果.message)
      await 刷新运行观测()
    } catch (错误) {
      设运行提示(`停止失败：${错误文本(错误)}`)
    }
  }

  /** 保存 MCP 条目并立即重连；新添加的服务器会同时打开总开关与权限开关 */
  const 保存MCP条目 = async (列表: MCP条目[], 提示: string, 打开主机 = false) => {
    if (!完整设置) return
    const 补丁: Partial<应用设置> = { 推理MCP配置: JSON.stringify({ servers: 列表 }) }
    if (打开主机) {
      补丁.推理MCP启用 = true
      补丁.开放爪 = { ...完整设置.开放爪, 权限: { ...完整设置.开放爪.权限, MCP服务器: true } }
    }
    const 新设置 = await window.小M.设置.保存(补丁)
    设完整设置(新设置)
    设MCP条目们(读MCP条目(新设置.推理MCP配置))
    设MCP开(Boolean(新设置.推理MCP启用))
    const 状态 = await window.小M.MCP.重载()
    await 刷新MCP()
    设MCP提示(状态.最近错误 ? `${提示}；但${状态.最近错误}` : 提示)
  }

  const 切换MCP = async (开: boolean) => {
    if (!完整设置) return
    try {
      const 新设置 = await window.小M.设置.保存({
        推理MCP启用: 开,
        开放爪: { ...完整设置.开放爪, 权限: { ...完整设置.开放爪.权限, MCP服务器: 开 } }
      })
      设完整设置(新设置)
      设MCP开(Boolean(新设置.推理MCP启用))
      await window.小M.MCP.重载()
      await 刷新MCP()
      设MCP提示(开 ? 'MCP 主机已打开' : 'MCP 主机已关闭，外部工具不再下发')
    } catch (错误) {
      设MCP提示(`切换失败：${错误文本(错误)}`)
    }
  }

  const 添加MCP = async () => {
    const 名称 = MCP名称.trim()
    if (!名称) return 设MCP提示('给这个服务器起一个名字，例如 filesystem')
    if (MCP传输 === 'stdio' && !MCP命令.trim()) return 设MCP提示('stdio 服务器需要填启动命令，例如 npx')
    if (MCP传输 === 'http' && !MCP地址.trim()) return 设MCP提示('http 服务器需要填地址')
    const 条目: MCP条目 = {
      名称,
      传输: MCP传输,
      命令: MCP传输 === 'stdio' ? MCP命令.trim() : '',
      参数: MCP传输 === 'stdio' ? MCP参数.split(/\s+/).filter(Boolean) : [],
      地址: MCP传输 === 'http' ? MCP地址.trim() : '',
      环境变量: {},
      启用: true
    }
    const 列表 = [...MCP条目们.filter((项) => 项.名称 !== 名称), 条目]
    try {
      await 保存MCP条目(列表, `已添加并连接 ${名称}`, true)
      设MCP名称('')
      设MCP命令('')
      设MCP参数('')
      设MCP地址('')
    } catch (错误) {
      设MCP提示(`添加失败：${错误文本(错误)}`)
    }
  }

  const 已连接项 = (名称: string) => MCP快照?.已连接.find((项) => 项.服务器 === 名称)
  const 服务器工具 = (名称: string) => MCP快照?.工具.filter((项) => 项.服务器 === 名称) || []
  const 可见授权 = useMemo(() => {
    const 词 = 授权筛选.trim().toLowerCase()
    return 词 ? 授权项.filter((项) => `${项.名称} ${项.说明} ${项.类别}`.toLowerCase().includes(词)) : 授权项
  }, [授权项, 授权筛选])

  useEffect(() => {
    void window.编排.悬赏.自动派单().then((结果) => 设自动(Boolean(结果.开启)))
    void window.小M.设置.读取().then((设置) => {
      设完整设置(设置)
      设MCP条目们(读MCP条目(设置.推理MCP配置))
      设MCP开(Boolean(设置.推理MCP启用 && 设置.开放爪.权限.MCP服务器))
    })
    void 刷新MCP()
    void 刷新运行观测()
    void 刷新推理深度()
    void 刷新启动与网关()
    void 刷新语音状态()
    void 刷新模型库()
    const 计时 = setInterval(() => {
      void 刷新启动与网关()
    }, 3000)
    return () => clearInterval(计时)
  }, [])

  useEffect(() => {
    if (初始模型已处理.current || !模型库) return
    if (!属性.初始模型id) {
      初始模型已处理.current = true
      return
    }
    const 目标 = 模型库.模型列表.find((项) => 项.id === 属性.初始模型id)
    初始模型已处理.current = true
    if (目标) {
      设编辑模型(目标)
      设模型配置开(true)
    } else {
      设模型提示('未找到该模型，可能已被删除')
    }
  }, [模型库, 属性.初始模型id])

  const 运行任务 = [...(定时观测?.列表 || [])]
    .filter((项) => 项.启用)
    .sort((甲, 乙) => (甲.下次运行 || Number.MAX_SAFE_INTEGER) - (乙.下次运行 || Number.MAX_SAFE_INTEGER))
    .slice(0, 4)
  const 调度 = 定时观测?.调度
  const 常驻 = 定时观测?.后台执行器

  return (
    <div className="x-抽屉遮罩" onClick={属性.on关闭}>
      <div className="x-抽屉" onClick={(事件) => 事件.stopPropagation()}>
        <div className="x-抽屉标题">
          <span>设置</span>
          <button type="button" className="x-按钮" onClick={属性.on关闭}>
            关闭
          </button>
        </div>

        <div className="x-开关行">
          <div>
            <div className="x-字段值">自动派单</div>
            <div className="x-小字">每 20 分钟检查一次，待验收堆到 2 单就暂停</div>
          </div>
          <button
            type="button"
            className="x-开关"
            data-开={自动 ? '是' : '否'}
            aria-label="自动派单"
            onClick={() => {
              void window.编排.悬赏.切换自动(!自动).then((结果) => 设自动(Boolean(结果.开启)))
            }}
          />
        </div>

        <div className="x-能力卡">
          <div className="x-能力卡头">
            <span className="x-字段名">能力入口</span>
            <span className="x-小字">一级面只保留对话、成长、编码、悬赏；其余能力从这里进，不再各占一页。</span>
          </div>
          <div className="x-能力行">
            <span className="x-能力名">编码工作区</span>
            <span className="x-能力去向">左侧「编码」一级面 · 文件树、差异、Git 与提交历史</span>
            <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.on去页面('编码')}>
              打开
            </button>
          </div>
          <div className="x-能力行">
            <span className="x-能力名">记忆 / 进化</span>
            <span className="x-能力去向">左侧「成长」一级面 · 记忆、待办、任务与进化页签</span>
            <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.on去页面('成长')}>
              打开
            </button>
          </div>
          <div className="x-能力行">
            <span className="x-能力名">技能 / 插件</span>
            <span className="x-能力去向">对话工具 · 直接说「列出技能」或「用某技能」；MCP 插件在下方「MCP」区接入</span>
            <span className="x-能力注">无需单独页面</span>
          </div>
          <div className="x-能力行">
            <span className="x-能力名">任务 / 定时</span>
            <span className="x-能力去向">本设置页下方「运行环境 · 定时与沙箱」· 新建、重跑与运行记录</span>
            <span className="x-能力注">本页内</span>
          </div>
          <div className="x-能力行">
            <span className="x-能力名">知识库</span>
            <span className="x-能力去向">本设置页下方「知识库 · 文件夹自动索引」· 索引与删除文档</span>
            <span className="x-能力注">本页内</span>
          </div>
          <div className="x-能力行">
            <span className="x-能力名">内置浏览器</span>
            <span className="x-能力去向">独立会话打开网页，支持地址栏、前进后退与刷新</span>
            <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={属性.on开浏览器}>
              打开
            </button>
          </div>
        </div>

        <div className="x-字段">
          <div className="x-模型库标题行">
            <div>
              <div className="x-字段名">自定义模型</div>
              <span className="x-小字">接入 OpenAI 兼容接口，保存后可在对话输入框旁直接切换。</span>
            </div>
            <button
              type="button"
              className="x-按钮 x-小钮"
              data-主="是"
              onClick={() => {
                设编辑模型(null)
                设模型提示('')
                设模型配置开(true)
              }}
            >
              ＋ 添加模型
            </button>
          </div>
        </div>

        {模型提示 ? <div className="x-小字 x-模型页提示">{模型提示}</div> : null}

        <div className="x-模型库列表">
          {!模型库 ? (
            <div className="x-模型库空">正在读取模型库…</div>
          ) : 模型库.模型列表.length === 0 ? (
            <div className="x-模型库空">
              <span>还没有自定义模型。添加一个后，对话页就能切换使用。</span>
              <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={() => 设模型配置开(true)}>
                添加第一个模型
              </button>
            </div>
          ) : (
            模型库.模型列表.map((项) => {
              const 完整 = 项.模型来源 === '本地'
                ? Boolean(项.本地文件)
                : Boolean(项.baseUrl.trim()) && (项.apiKey掩码 !== '未设置' || 是本机模型地址(项.baseUrl))
              const 当前 = 项.id === 模型库.当前模型id
              return (
                <div key={项.id} className="x-模型库行" data-当前={当前 ? '是' : '否'}>
                  <span className="x-模型库图标" data-本地={项.模型来源 === '本地' ? '是' : '否'}>
                    {项.模型来源 === '本地' ? '本' : 项.服务商.slice(0, 1) || '自'}
                  </span>
                  <div className="x-模型库文案">
                    <div className="x-模型库名行">
                      <span className="x-模型库名">{项.名称}</span>
                      {当前 ? <span className="x-模型库当前">当前</span> : null}
                      {!完整 ? <span className="x-模型库未配置">未配置</span> : null}
                    </div>
                    <span className="x-模型库副题">
                      {项.服务商} · {项.model || '未填写模型 ID'}
                    </span>
                  </div>
                  <div className="x-模型库操作">
                    {!完整 ? (
                      <button
                        type="button"
                        className="x-小钮 x-模型库补配"
                        onClick={() => {
                          设编辑模型(项)
                          设模型配置开(true)
                        }}
                      >
                        前往配置
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="x-小钮"
                      onClick={() => {
                        设编辑模型(项)
                        设模型提示('')
                        设模型配置开(true)
                      }}
                    >
                      编辑
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>

        <div className="x-字段">
          <span className="x-字段名">推理体验 · 折叠 / 缓存 / 轻量路由</span>
          <span className="x-小字">
            超出上下文预算时，把较早轮次压成要点而不是整段丢掉；折叠摘要与路由判定可在本机复用。
            轻量路由只接短句、无附件、无工具意图的问题，失败会自动切回主模型。
          </span>
        </div>

        <div className="x-开关行">
          <div>
            <div className="x-字段值">上下文折叠</div>
            <div className="x-小字">
              保留最近 {完整设置?.上下文折叠保留轮数 ?? 4} 轮原文，更早轮次压成问答要点；不额外请求模型
            </div>
          </div>
          <button
            type="button"
            className="x-开关"
            data-开={(完整设置?.上下文折叠 ?? true) ? '是' : '否'}
            aria-label="上下文折叠"
            onClick={() =>
              void 保存推理设置(
                { 上下文折叠: !(完整设置?.上下文折叠 ?? true) },
                (完整设置?.上下文折叠 ?? true) ? '上下文折叠已关闭' : '上下文折叠已打开'
              )
            }
          />
        </div>

        {(完整设置?.上下文折叠 ?? true) ? (
          <div className="x-推理行">
            <div>
              <div className="x-字段值">折叠时保留最近几轮</div>
              <div className="x-小字">范围 2–12；只影响更早轮次，当前这轮永远保留</div>
            </div>
            <input
              key={`保留_${完整设置?.上下文折叠保留轮数 ?? 4}`}
              className="x-输入小 x-输入窄"
              type="number"
              min={2}
              max={12}
              defaultValue={完整设置?.上下文折叠保留轮数 ?? 4}
              aria-label="折叠时保留最近几轮"
              onBlur={(事件) => {
                const 值 = Math.max(2, Math.min(12, Math.round(Number(事件.target.value) || 4)))
                事件.target.value = String(值)
                if (值 !== (完整设置?.上下文折叠保留轮数 ?? 4)) {
                  void 保存推理设置({ 上下文折叠保留轮数: 值 }, `折叠时保留最近 ${值} 轮`)
                }
              }}
            />
          </div>
        ) : null}

        <div className="x-开关行">
          <div>
            <div className="x-字段值">推理缓存</div>
            <div className="x-小字">复用折叠摘要与路由判定；本地 GGUF 还复用真实模型前缀 KV，不缓存模型回答</div>
          </div>
          <button
            type="button"
            className="x-开关"
            data-开={(完整设置?.推理缓存 ?? true) ? '是' : '否'}
            aria-label="推理缓存"
            onClick={() =>
              void 保存推理设置(
                { 推理缓存: !(完整设置?.推理缓存 ?? true) },
                (完整设置?.推理缓存 ?? true) ? '推理缓存已关闭' : '推理缓存已打开'
              )
            }
          />
        </div>

        <div className="x-开关行">
          <div>
            <div className="x-字段值">小模型先答</div>
            <div className="x-小字">
              只把短句、无附件、无工具意图、上下文很短的问题交给轻量模型；失败自动切回主模型
            </div>
          </div>
          <button
            type="button"
            className="x-开关"
            data-开={完整设置?.小模型先答 ? '是' : '否'}
            aria-label="小模型先答"
            onClick={() =>
              void 保存推理设置(
                { 小模型先答: !完整设置?.小模型先答 },
                !完整设置?.小模型先答 ? '小模型先答已打开' : '小模型先答已关闭'
              )
            }
          />
        </div>

        <div className="x-字段">
          <span className="x-字段名">轻量模型</span>
          <span className="x-小字">
            {轻量模型们.length > 0
              ? '只列出模型库里启用的云端 OpenAI 兼容模型；与主模型相同时不会生效'
              : '模型库里还没有可用的云端模型，先去「模型库」添加一个再回来选'}
          </span>
          <select
            className="x-下拉小 x-下拉宽"
            value={完整设置?.轻量模型id || ''}
            disabled={轻量模型们.length === 0}
            aria-label="轻量模型"
            onChange={(事件) => {
              const id = 事件.target.value
              const 模型 = 轻量模型们.find((项) => 项.id === id)
              void 保存推理设置(
                { 轻量模型id: id, 小模型先答: Boolean(id) && (完整设置?.小模型先答 ?? false) },
                id ? `轻量模型已选：${模型?.名称 || 模型?.模型 || id}` : '已清空轻量模型'
              )
            }}
          >
            <option value="">不指定</option>
            {轻量模型们.map((项) => (
              <option key={项.id} value={项.id}>
                {项.名称} · {项.模型}
              </option>
            ))}
          </select>
        </div>

        <div className="x-小字" aria-live="polite">
          {推理提示 || '折叠/缓存只在本机生效；轻量路由关闭时一律走主模型'}
        </div>

        <div className="x-字段">
          <span className="x-字段名">推理深度 · 本地前缀缓存 / KV / 基准</span>
          <span className="x-小字">
            本地 GGUF 会把上一轮的评估窗口交给 llama.cpp 做真实前缀复用；云端 OpenAI 兼容接口没有统一 cache 字段，买不到的服务商缓存会明确标为不支持。
          </span>
        </div>

        <div className="x-运行卡">
          <div className="x-运行卡头">
            <div className="x-运行卡题">
              <span
                className="x-运行点"
                data-态={推理深度?.提示缓存.支持 ? '在线' : '离线'}
              />
              提示缓存
              <span
                className="x-运行标"
                data-态={推理深度?.提示缓存.状态 === '已复用' ? '在线' : 推理深度?.提示缓存.支持 ? '警告' : '离线'}
              >
                {推理深度?.提示缓存.状态 || '读取中'}
              </span>
            </div>
            <div className="x-运行卡钮">
              <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={基准中} onClick={() => void 跑本地基准()}>
                {基准中 ? '基准中…' : '跑基准'}
              </button>
              <button type="button" className="x-按钮 x-小钮" disabled={深度读取中} onClick={() => void 刷新推理深度()}>
                {深度读取中 ? '读取中…' : '刷新'}
              </button>
            </div>
          </div>

          {推理深度 ? (
            <>
              <div className="x-运行行">
                <span className="x-运行名">前缀复用</span>
                <span className="x-运行值" data-态={推理深度.提示缓存.状态 === '已复用' ? '在线' : undefined}>
                  {推理深度.提示缓存.支持
                    ? `${推理深度.提示缓存.复用次数} / ${推理深度.提示缓存.尝试次数} 次 · 命中率 ${Math.round(推理深度.提示缓存.命中率 * 100)}%`
                    : '不支持（当前不走本地 GGUF）'}
                </span>
              </div>
              <div className="x-运行细">{推理深度.提示缓存.说明}</div>

              <div className="x-运行行">
                <span className="x-运行名">KV 预算</span>
                <span className="x-运行值">
                  {推理深度.KV.可计算
                    ? `上下文 ${推理深度.KV.上下文长度} · ${推理深度.KV.KV缓存} · KV ${推理深度.KV.KV估算GB}GB · 安全预算 ${推理深度.KV.显存预算GB}GB · 预计占用 ${推理深度.KV.显存占用GB ?? 0}GB · 物理余量 ${推理深度.KV.显存余量GB}GB`
                    : '未加载本地模型，暂无预算'}
                </span>
              </div>
              {推理深度.KV.可计算 ? <div className="x-运行细">{推理深度.KV.说明}</div> : null}
              <div className="x-运行行">
                <span className="x-运行名">本地加载</span>
                <span className="x-运行值" data-态={推理深度.运行.已加载 ? '在线' : 推理深度.运行.加载中 ? '警告' : '离线'}>
                  {推理深度.运行.已加载
                    ? `${推理深度.运行.模型名称 || '当前模型'} · ${推理深度.运行.后端} · ctx ${推理深度.运行.上下文长度}`
                    : 推理深度.运行.加载中
                      ? '加载中…'
                      : '未加载；发消息或点预热后按需加载'}
                </span>
              </div>
              {推理深度.运行.加载降级.length > 0 ? (
                <div className="x-运行细">加载降级：{推理深度.运行.加载降级.join('；')}</div>
              ) : null}
              {推理深度.运行.最近错误 ? (
                <div className="x-运行错">
                  {推理深度.运行.最近错误}
                  {推理深度.运行.建议 && !推理深度.运行.最近错误.includes('降级建议')
                    ? ` ${推理深度.运行.建议}`
                    : ''}
                </div>
              ) : null}
              <div className="x-运行行">
                <span className="x-运行名">本地工具调用</span>
                <span className="x-运行值" data-态={完整设置?.本地引擎工具调用 ? '在线' : '离线'}>
                  {完整设置?.本地引擎工具调用 ? '已开启' : '已关闭'}
                </span>
                <button
                  type="button"
                  className="x-开关"
                  data-开={完整设置?.本地引擎工具调用 ? '是' : '否'}
                  aria-label="本地工具调用"
                  onClick={() =>
                    void 保存推理设置(
                      { 本地引擎工具调用: !(完整设置?.本地引擎工具调用 ?? false) },
                      (完整设置?.本地引擎工具调用 ?? false)
                        ? '本地工具调用已关闭：本地模型只能回答文本'
                        : '本地工具调用已开启：文件、命令与知识库工具走本机'
                    )
                  }
                />
              </div>
              <div className="x-运行细">
                关闭时本地模型只回答文本；开启后文件、命令、知识库工具在本机执行，不依赖云端。
              </div>
              {推理深度.KV.降级策略.length > 0 ? (
                <div className="x-运行列">
                  {推理深度.KV.降级策略.slice(0, 4).map((行) => (
                    <div key={行} className="x-运行细">
                      {行}
                    </div>
                  ))}
                </div>
              ) : null}

              {推理深度.基准记录.length > 0 ? (
                <div className="x-运行列">
                  {推理深度.基准记录.slice(0, 4).map((项) => (
                    <div key={项.id} className="x-运行行">
                      <span className="x-运行任务名">
                        {项.模型名称} · {项.级别}
                      </span>
                      <span className="x-运行任务态" data-态={项.成功 ? '成功' : '失败'}>
                        {项.成功 ? `${项.首字ms}ms · ${项.吞吐.toFixed(1)} tok/s` : '失败'}
                      </span>
                      <span className="x-运行任务时">
                        {取时间(项.时间)} · ctx {项.上下文长度}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="x-运行细">还没有基准记录；点「跑基准」会测短上下文与长上下文的首字延迟并落盘。</div>
              )}
              <div className="x-运行细">
                基准的 tok/s = 本轮实际输出 tokens / 总耗时；短答时只适合看量级，首字延迟与提示 tokens 才是主指标。
              </div>
              {基准结果?.错误 ? <div className="x-运行错">{基准结果.错误}</div> : null}
            </>
          ) : (
            <div className="x-运行细">读取中…</div>
          )}

          <div className="x-小字" aria-live="polite">
            {深度提示 || '缓存计数与 KV 预算都来自当前运行实例；应用不伪造命中率。'}
          </div>
        </div>

        <div className="x-字段">
          <span className="x-字段名">启动与自有网关</span>
          <span className="x-小字">
            主窗口先出，仓库模型同步和网关拉起在后台推进；网关异常退出会按退避自动重启，手动停止则不再拉起。
          </span>
        </div>

        <div className="x-运行卡">
          <div className="x-运行卡头">
            <div className="x-运行卡题">
              <span className="x-运行点" data-态={启动?.阶段 === '就绪' ? '在线' : 启动?.阶段 === '部分失败' ? '警告' : '离线'} />
              启动进度
              <span className="x-运行标" data-态={启动?.阶段 === '就绪' ? '在线' : 启动?.阶段 === '部分失败' ? '警告' : '警告'}>
                {启动?.阶段 || '读取中'}
              </span>
            </div>
            <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新启动与网关()}>
              刷新
            </button>
          </div>
          <div className="x-运行行">
            <span className="x-运行名">主窗口</span>
            <span className="x-运行值" data-态="在线">已打开</span>
          </div>
          <div className="x-运行行">
            <span className="x-运行名">后台步骤</span>
            <span className="x-运行值">{启动?.说明 || '读取中'}</span>
          </div>
          {启动?.错误 ? <div className="x-运行错">{启动.错误}</div> : null}

          <div className="x-运行行">
            <span className="x-运行名">自有网关</span>
            <span className="x-运行值" data-态={网关?.运行中 ? '在线' : 网关?.启动中 ? '警告' : '离线'}>
              {网关?.运行中
                ? `运行中 · PID ${网关.进程ID} · ${网关.地址}`
                : 网关?.启动中
                  ? `启动中${网关.下次重启 ? ` · 约 ${Math.max(0, Math.round((网关.下次重启 - Date.now()) / 1000))} 秒后重试` : ''}`
                  : '未运行'}
            </span>
            <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={() => void 启动或重启网关()}>
              {网关?.运行中 ? '重启' : '启动'}
            </button>
            {网关?.运行中 || 网关?.启动中 ? (
              <button type="button" className="x-按钮 x-小钮" data-危="是" onClick={() => void 停止网关()}>
                停止
              </button>
            ) : null}
          </div>
          <div className="x-运行行">
            <span className="x-运行名">自动重启</span>
            <span className="x-运行值" data-态={网关?.自动重启 ? '在线' : '离线'}>
              {网关?.自动重启 ? '开启' : '关闭'} · 已排 {网关?.重启次数 ?? 0} 次
              {网关?.最近退出 ? ` · 最近退出 ${网关.最近退出}` : ''}
            </span>
          </div>
          {网关?.错误 ? <div className="x-运行错">网关：{网关.错误}</div> : null}
          <div className="x-小字" aria-live="polite">
            {启动提示 || '自动重启只针对异常退出；在设置里点「停止」后不会偷偷拉起。'}
          </div>
        </div>

        <div className="x-字段">
          <span className="x-字段名">运行环境 · 定时与沙箱</span>
          <span className="x-小字">
            这里只看本机真实状态：前台调度扫了几轮、常驻进程活没活、定时任务下次什么时候跑，以及沙箱启动器、最近一条沙箱命令的结果。
          </span>
        </div>

        <div className="x-运行卡">
          <div className="x-运行卡头">
            <div className="x-运行卡题">
              <span className="x-运行点" data-态={调度?.已启动 ? '在线' : '离线'} />
              定时执行
              <span className="x-运行标" data-态={调度?.已启动 ? '在线' : '离线'}>
                {调度?.已启动 ? (调度.运行中 ? '正在扫描' : '前台轮询中') : '前台未启动'}
              </span>
            </div>
            <div className="x-运行卡钮">
              <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={() => 设定时管理开(true)}>
                管理任务
              </button>
              <button
                type="button"
                className="x-按钮 x-小钮"
                disabled={运行刷新中}
                onClick={() => void 刷新运行观测()}
              >
                {运行刷新中 ? '读取中…' : '刷新'}
              </button>
            </div>
          </div>

          <div className="x-运行行">
            <span className="x-运行名">前台扫描</span>
            <span className="x-运行值">
              {调度?.扫描次数 ?? 0} 次 · 最近 {多久前(调度?.最近扫描 ?? 0)}
              {调度?.下次扫描 ? ` · 下次约 ${Math.max(0, Math.round((调度.下次扫描 - Date.now()) / 1000))} 秒后` : ' · 未排下一轮'}
            </span>
          </div>
          <div className="x-运行行">
            <span className="x-运行名">后台常驻</span>
            <span className="x-运行值" data-态={常驻?.运行中 ? '在线' : '离线'}>
              {常驻?.运行中
                ? `PID ${常驻.进程号} · 最后活动 ${多久前(常驻.最后活动 ?? 0)}`
                : '未运行；关闭应用后不会自动跑定时任务'}
            </span>
            {常驻 && !常驻.运行中 ? (
              <button type="button" className="x-按钮 x-小钮" onClick={() => void 启动常驻执行器()}>
                启动常驻
              </button>
            ) : 常驻?.运行中 ? (
              <button type="button" className="x-按钮 x-小钮" data-危="是" onClick={() => void 停止常驻执行器()}>
                停止常驻
              </button>
            ) : null}
          </div>
          <div className="x-运行行">
            <span className="x-运行名">任务</span>
            <span className="x-运行值">
              {定时观测?.任务观测
                ? `${定时观测.任务观测.启用} / ${定时观测.任务观测.总数} 条启用 · 到期 ${定时观测.任务观测.到期} 条`
                : '读取中'}
              {定时观测?.任务观测?.最近下次
                ? ` · 最近 ${定时观测.任务观测.最近下次标题} @ ${取时间(定时观测.任务观测.最近下次)}`
                : ''}
            </span>
          </div>
          {调度?.最近任务 ? (
            <div className="x-运行细">
              最近执行：{调度.最近任务} · {调度.最近结果 || '结果未记录'}
            </div>
          ) : null}
          {调度?.最近错误 ? <div className="x-运行错">调度错误：{调度.最近错误}</div> : null}

          {运行任务.length > 0 ? (
            <div className="x-运行列">
              {运行任务.map((项) => (
                <div key={项.id} className="x-运行任务">
                  <span className="x-运行任务名" title={项.提示词}>
                    {项.标题}
                  </span>
                  <span className="x-运行任务态" data-态={项.上次状态}>
                    {项.上次状态}
                  </span>
                  <span className="x-运行任务时">{项.下次运行 ? `下次 ${取时间(项.下次运行)}` : '无下次时间'}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="x-运行细">没有启用的定时任务；后台执行器即使启动也不会自动跑。</div>
          )}

          {常驻?.日志尾部?.length ? (
            <div className="x-日志块">
              <div className="x-日志题" title={常驻.日志路径}>
                常驻日志 · 最近 {常驻.日志尾部.length} 行
              </div>
              <pre className="x-日志尾">{常驻.日志尾部.slice(-6).join('\n')}</pre>
            </div>
          ) : null}
        </div>

        <div className="x-运行卡">
          <div className="x-运行卡头">
            <div className="x-运行卡题">
              <span className="x-运行点" data-态={沙箱观测?.操作系统沙箱 && 沙箱观测?.启动器已就绪 ? '在线' : '离线'} />
              命令沙箱
              <span className="x-运行标" data-态={沙箱观测?.操作系统沙箱 ? '在线' : '警告'}>
                {沙箱观测 ? (沙箱观测.操作系统沙箱 ? 'AppContainer' : '直连模式') : '读取中'}
              </span>
            </div>
            <button type="button" className="x-按钮 x-小钮" disabled={运行刷新中} onClick={() => void 刷新运行观测()}>
              {运行刷新中 ? '读取中…' : '刷新'}
            </button>
          </div>

          <div className="x-开关行">
            <div>
              <div className="x-字段值">操作系统沙箱</div>
              <div className="x-小字">开启后命令在 AppContainer 中执行；关闭后以当前用户权限直连，风险更高</div>
            </div>
            <button
              type="button"
              className="x-开关"
              data-开={完整设置?.开放爪.沙盒.操作系统沙箱 ? '是' : '否'}
              aria-label="操作系统沙箱"
              onClick={() =>
                void 保存沙盒设置(
                  { 操作系统沙箱: !完整设置?.开放爪.沙盒.操作系统沙箱 },
                  !完整设置?.开放爪.沙盒.操作系统沙箱 ? '已开启操作系统沙箱' : '已关闭操作系统沙箱，命令将直连执行'
                )
              }
            />
          </div>

          <div className="x-运行行">
            <span className="x-运行名">启动器</span>
            <span className="x-运行值" data-态={沙箱观测?.启动器已就绪 ? '在线' : '离线'} title={沙箱观测?.启动器路径 || ''}>
              {沙箱观测?.启动器已就绪 ? '已就绪' : '未找到沙箱启动器'}
              {沙箱观测?.运行时目录 ? ` · 运行时 ${沙箱观测.运行时目录}` : ''}
            </span>
          </div>
          <div className="x-运行行">
            <span className="x-运行名">沙箱身份</span>
            <span className="x-运行值">
              {沙箱观测?.AppContainer || 'XiaoM.Sandbox'} · 超时 {沙箱观测?.命令超时毫秒 ?? 30000}ms · 最大输出{' '}
              {字节大小(沙箱观测?.最大输出字节 ?? 0)}
            </span>
          </div>
          <div className="x-开关行">
            <div>
              <div className="x-字段值">允许互联网</div>
              <div className="x-小字">关闭时沙箱子进程无网络；仅影响 AppContainer 路径，直连模式仍继承当前网络</div>
            </div>
            <button
              type="button"
              className="x-开关"
              data-开={完整设置?.开放爪.沙盒.允许互联网 ? '是' : '否'}
              aria-label="沙箱允许互联网"
              onClick={() =>
                void 保存沙盒设置(
                  { 允许互联网: !完整设置?.开放爪.沙盒.允许互联网 },
                  !完整设置?.开放爪.沙盒.允许互联网 ? '沙箱已允许互联网' : '沙箱已禁止互联网'
                )
              }
            />
          </div>

          {沙箱观测?.最近运行 ? (
            <div className="x-运行列">
              <div className="x-运行细">
                最近一条 · {取时间(沙箱观测.最近运行.时间)} · {沙箱观测.最近运行.耗时毫秒}ms ·{' '}
                {沙箱观测.最近运行.超时
                  ? '超时'
                  : `退出码 ${沙箱观测.最近运行.退出码 ?? '未知'}`}{' '}
                · {字节大小(沙箱观测.最近运行.输出字节)}
              </div>
              <pre className="x-命令尾">{沙箱观测.最近运行.命令}</pre>
              {沙箱观测.最近运行.启动失败 ? (
                <div className="x-运行错">{沙箱观测.最近运行.启动失败}</div>
              ) : null}
            </div>
          ) : (
            <div className="x-运行细">本进程还没跑过沙箱命令；跑一次命令后会在这里留下摘要。</div>
          )}
          {沙箱观测?.最近操作?.length ? (
            <div className="x-运行列">
              <div className="x-运行细">
                逐步操作日志 · {沙箱观测.最近操作.length} 条（最多保留 60 条，输出只存摘要）
              </div>
              {沙箱观测.最近操作.slice(0, 8).map((项) => (
                <div key={项.id}>
                  <div className="x-运行任务">
                    <span className="x-运行任务名" title={项.命令}>
                      {项.命令}
                    </span>
                    <span
                      className="x-运行任务态"
                      data-态={项.超时 || 项.启动失败 || (项.退出码 !== null && 项.退出码 !== 0) ? '失败' : '成功'}
                    >
                      {项.超时
                        ? '超时'
                        : 项.启动失败
                          ? '启动失败'
                          : `退出码 ${项.退出码 ?? '未知'}`}
                    </span>
                    <span className="x-运行任务时">
                      {取时间(项.时间)} · {项.耗时毫秒}ms · {字节大小(项.输出字节)}
                    </span>
                  </div>
                  {项.启动失败 ? <div className="x-运行错">{项.启动失败}</div> : null}
                  {项.输出摘要 ? <pre className="x-命令尾">{项.输出摘要}</pre> : null}
                </div>
              ))}
            </div>
          ) : null}
          {沙箱观测 && !沙箱观测.操作系统沙箱 ? (
            <div className="x-运行错">当前是直连模式：命令可访问工作目录之外的路径，请先看清完整命令。</div>
          ) : null}
        </div>

        <div className="x-字段">
          <span className="x-字段名">语音转写 · 本机 Whisper</span>
          <span className="x-小字">
            对话输入框的「语音输入」只把 16k WAV 交给本机 whisper.cpp；安装或转写失败都可以在这里重试，不上传录音。
          </span>
        </div>

        <div className="x-运行卡">
          <div className="x-运行卡头">
            <div className="x-运行卡题">
              <span className="x-运行点" data-态={语音状态?.二进制已就绪 && 语音状态?.模型已就绪 ? '在线' : '离线'} />
              语音转写
              <span className="x-运行标" data-态={语音状态?.二进制已就绪 && 语音状态?.模型已就绪 ? '在线' : '警告'}>
                {语音状态 ? (语音状态.二进制已就绪 && 语音状态.模型已就绪 ? '已就绪' : '未安装') : '读取中'}
              </span>
            </div>
            <div className="x-运行卡钮">
              <button
                type="button"
                className="x-按钮 x-小钮"
                data-主={语音状态?.二进制已就绪 && 语音状态?.模型已就绪 ? undefined : '是'}
                disabled={语音安装中}
                onClick={() => void 安装语音组件()}
              >
                {语音安装中 ? '安装中…' : 语音状态?.二进制已就绪 && 语音状态?.模型已就绪 ? '重装' : '安装 / 重试'}
              </button>
              <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新语音状态()}>
                刷新
              </button>
            </div>
          </div>
          <div className="x-运行行">
            <span className="x-运行名">运行文件</span>
            <span className="x-运行值" data-态={语音状态?.二进制已就绪 ? '在线' : '离线'}>
              {语音状态?.二进制已就绪 ? '已就绪' : '缺失；安装会从内置资源复制 whisper-cli'}
            </span>
          </div>
          <div className="x-运行行">
            <span className="x-运行名">模型</span>
            <span className="x-运行值" data-态={语音状态?.模型已就绪 ? '在线' : '离线'}>
              {语音状态?.模型已就绪
                ? `${语音状态.模型档位} · ${字节大小(语音状态.模型字节)}`
                : '缺失；安装会按当前档位下载 ggml 模型'}
            </span>
          </div>
          {语音状态?.安装中 ? <div className="x-运行细">安装进度 {语音状态.进度}%</div> : null}
          {语音状态?.说明 ? <div className="x-运行细">{语音状态.说明}</div> : null}
          {语音提示 ? <div className="x-运行错">{语音提示}</div> : null}
        </div>

        <div className="x-小字" aria-live="polite">
          {运行提示 || '观测只读本机进程/日志/设置，不会触发模型请求；启动常驻会拉起一个轻量后台进程'}
        </div>

        <div className="x-字段">
          <span className="x-字段名">知识库 · 文件夹自动索引</span>
          <span className="x-小字">
            选一个文件夹，自动解析 txt / md / pdf / docx / xlsx 并切片入库；同一文件夹重复索引只覆盖，不重复堆块。对话里检索命中会自动带入。
          </span>
        </div>

        <div className="x-知识行">
          <button type="button" className="x-按钮" data-主="是" disabled={索引中} onClick={() => void 索引文件夹()}>
            {索引中 ? '索引中…' : '选择文件夹并索引'}
          </button>
          <span className="x-小字">{索引中 ? 索引进度文本 : 索引结果 || `已索引 ${文档们.length} 篇`}</span>
        </div>

        {文档们.length > 0 ? (
          <div className="x-知识列">
            {文档们.slice(0, 12).map((文档) => (
              <div key={文档.title} className="x-知识行">
                <span className="x-知识题" title={文档.title}>
                  {文档.title}
                </span>
                <span className="x-小字">
                  {文档.块数} 块 · {文档.字数} 字
                </span>
                <button
                  type="button"
                  className="x-按钮"
                  onClick={() => {
                    void window.小M.知识库.删除(文档.title).then(() => 刷新文档())
                  }}
                >
                  移除
                </button>
              </div>
            ))}
            {文档们.length > 12 ? <span className="x-小字">只显示最近 12 篇，共 {文档们.length} 篇</span> : null}
          </div>
        ) : (
          <div className="x-小字">还没有索引任何文档。</div>
        )}

        <div className="x-字段">
          <span className="x-字段名">MCP 主机 · 外部工具服务器</span>
          <span className="x-小字">
            连上符合 MCP 标准的服务器后，它暴露的每个工具都会以「服务器__工具」的名字进入对话；默认先询问，可在下方逐工具改授权。
          </span>
        </div>

        <div className="x-开关行">
          <div>
            <div className="x-字段值">启用 MCP 主机</div>
            <div className="x-小字">{MCP开 ? '已打开：连接成功的服务器工具会下发给模型' : '已关闭：外部工具不连接、不下发'}</div>
          </div>
          <button
            type="button"
            className="x-开关"
            data-开={MCP开 ? '是' : '否'}
            aria-label="启用 MCP 主机"
            onClick={() => void 切换MCP(!MCP开)}
          />
        </div>

        {MCP条目们.length ? (
          <div className="x-MCP列">
            {MCP条目们.map((条目) => {
              const 连 = 已连接项(条目.名称)
              return (
                <div key={条目.名称} className="x-MCP块">
                  <div className="x-MCP行">
                    <span className="x-MCP名">{条目.名称}</span>
                    <span className="x-徽标" data-态={连 ? '好' : '待'}>
                      {连 ? `已连接 · ${连.工具数} 个工具` : '未连接'}
                    </span>
                    <span className="x-小字">{条目.传输 === 'http' ? 条目.地址 : `${条目.命令} ${条目.参数.join(' ')}`}</span>
                    <button
                      type="button"
                      className="x-按钮"
                      onClick={() => {
                        const 列表 = MCP条目们.map((项) => (项.名称 === 条目.名称 ? { ...项, 启用: !项.启用 } : 项))
                        void 保存MCP条目(列表, `${条目.名称} 已${条目.启用 ? '停用' : '启用'}`).catch((错误) =>
                          设MCP提示(`保存失败：${错误文本(错误)}`)
                        )
                      }}
                    >
                      {条目.启用 ? '停用' : '启用'}
                    </button>
                    <button
                      type="button"
                      className="x-按钮"
                      onClick={() => {
                        const 列表 = MCP条目们.filter((项) => 项.名称 !== 条目.名称)
                        void 保存MCP条目(列表, `已移除 ${条目.名称}`).catch((错误) => 设MCP提示(`移除失败：${错误文本(错误)}`))
                      }}
                    >
                      移除
                    </button>
                  </div>
                  {服务器工具(条目.名称).length ? (
                    <div className="x-MCP工具">
                      {服务器工具(条目.名称).map((工具) => (
                        <span key={工具.名称} className="x-徽标" data-态="具" title={工具.描述 || 工具.原始名称}>
                          {工具.名称}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {连?.错误 ? <div className="x-MCP错">{连.错误}</div> : null}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="x-小字">还没有添加服务器。stdio 用命令启动，http 用地址连接。</div>
        )}

        {MCP快照?.最近错误 ? <div className="x-MCP错">最近错误：{MCP快照.最近错误}</div> : null}

        <div className="x-表单">
          <div className="x-MCP行">
            <input className="x-输入小" placeholder="服务器名，如 filesystem" value={MCP名称} onChange={(事件) => 设MCP名称(事件.target.value)} />
            <select
              className="x-输入小"
              value={MCP传输}
              onChange={(事件) => 设MCP传输(事件.target.value === 'http' ? 'http' : 'stdio')}
            >
              <option value="stdio">stdio</option>
              <option value="http">http</option>
            </select>
          </div>
          {MCP传输 === 'stdio' ? (
            <>
              <input className="x-输入小" placeholder="启动命令，如 npx" value={MCP命令} onChange={(事件) => 设MCP命令(事件.target.value)} />
              <input
                className="x-输入小"
                placeholder="参数，空格分隔，如 -y @modelcontextprotocol/server-filesystem D:\\资料"
                value={MCP参数}
                onChange={(事件) => 设MCP参数(事件.target.value)}
              />
            </>
          ) : (
            <input className="x-输入小" placeholder="http 地址，如 http://127.0.0.1:3001/mcp" value={MCP地址} onChange={(事件) => 设MCP地址(事件.target.value)} />
          )}
          <div className="x-表单脚">
            <span className="x-小字">{MCP提示 || `当前 ${MCP快照?.已连接.length || 0} 个服务器已连接`}</span>
            <button type="button" className="x-按钮" data-主="是" onClick={() => void 添加MCP()}>
              添加并连接
            </button>
          </div>
        </div>

        <div className="x-字段">
          <span className="x-字段名">工具权限 · 逐工具授权</span>
          <span className="x-小字">
            只读工具默认允许，有副作用的默认询问；改成「拒绝」后这个工具既不会下发也不会执行。共 {授权项.length} 个工具。
          </span>
        </div>

        <div className="x-MCP行">
          <input
            className="x-输入小"
            placeholder="筛选工具名 / 类别…"
            value={授权筛选}
            onChange={(事件) => 设授权筛选(事件.target.value)}
          />
          <span className="x-小字">
            允许 {授权项.filter((项) => 项.当前 === '允许').length} · 询问 {授权项.filter((项) => 项.当前 === '询问').length} · 拒绝{' '}
            {授权项.filter((项) => 项.当前 === '拒绝').length}
          </span>
        </div>

        <div className="x-授权列">
          {可见授权.map((项) => (
            <div key={项.名称} className="x-授权行">
              <span className="x-授权名" title={项.说明}>
                {项.名称}
              </span>
              <span className="x-小字">{项.类别}</span>
              <select
                className="x-下拉小"
                value={项.当前}
                aria-label={`${项.名称} 授权`}
                onChange={(事件) => {
                  const 值 = 事件.target.value as 工具授权值
                  void window.小M.工具权限
                    .保存({ [项.名称]: 值 })
                    .then((清单) => 设授权项(清单))
                    .catch((错误) => 设MCP提示(`授权保存失败：${错误文本(错误)}`))
                }}
              >
                <option value="允许">允许</option>
                <option value="询问">询问</option>
                <option value="拒绝">拒绝</option>
              </select>
            </div>
          ))}
          {!可见授权.length ? <span className="x-小字">没有匹配的工具。</span> : null}
        </div>

        <div className="x-字段">
          <span className="x-字段名">编排资产</span>
          <span className="x-字段值">编排定义、运行记录、版本回滚与画布均可用</span>
        </div>
      </div>
      {定时管理开 ? (
        <定时任务面板
          打开={定时管理开}
          on关闭={() => 设定时管理开(false)}
          on变更={刷新运行观测}
          常驻运行中={Boolean(定时观测?.后台执行器?.运行中)}
        />
      ) : null}
      <模型配置弹窗
        open={模型配置开}
        初始={编辑模型}
        on关闭={() => {
          设模型配置开(false)
          设编辑模型(null)
        }}
        on保存={(概览) => {
          设模型库(概览)
          设模型提示(概览.模型列表.some((项) => 项.id === 编辑模型?.id) ? '模型已保存' : '模型已添加')
          属性.on模型变更?.()
          void 刷新模型库()
        }}
      />
    </div>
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
  启用液态光景()
  const [面, 设面] = useState<面>('对话')
  const [版本, 设版本] = useState('1.6.1')
  useEffect(() => {
    void window.小M.系统.版本().then((值) => 设版本(String(值 || '1.6.1')))
  }, [])
  useEffect(() => {
    const 停 = 桥.事件.通知声音((声音) => 播放提示音(声音))
    return 停
  }, [])
  const [模型刷新键, 设模型刷新键] = useState(0)
  const [初会话, 设初会话] = useState('')
  const [浏览开, 设浏览开] = useState(false)
  const [能力开, 设能力开] = useState(false)
  const [全局队列, 设全局队列] = useState<对话队列状态>({ 运行中: [], 排队: [], 并发上限: 3, 排队上限: 20 })
  const [队列开, 设队列开] = useState(false)
  const [队列会话名, 设队列会话名] = useState<Record<string, string>>({})
  const [系统深色, 设系统深色] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)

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
    void 桥.设置窗口.打开(模型id ? { 页: '模型', 模型id } : undefined)
  }

  return (
    <div className="x-壳">
      <液态光景 />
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
      <aside className="x-轨">
        <div className="x-品牌">神识</div>
        <nav className="x-导航">
          {(['对话', '工作台', '专家团', '成长', '编码', '悬赏'] as 面[]).map((项) => (
            <button
              key={项}
              type="button"
              className="x-导航按钮"
              data-选={面 === 项 ? '是' : '否'}
              onClick={() => {
                if (项 === '对话') 设初会话('')
                切面(项)
              }}
            >
              <span className="x-导航点" />
              {项}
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
          <button type="button" className="x-导航按钮" onClick={() => { if (浏览开) 设浏览开(false); 设能力开(true) }}>
            <span className="x-导航点" />
            能力
          </button>
          <button type="button" className="x-导航按钮" onClick={() => 打开设置()}>
            <span className="x-导航点" />
            设置
          </button>
          <span className="x-小字">v{版本} · 本地单机</span>
        </div>
      </aside>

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

      {能力开 ? (
        <设置抽屉
          on关闭={() => 设能力开(false)}
          on去页面={(项) => {
            设能力开(false)
            切面(项)
          }}
          on开浏览器={() => {
            设能力开(false)
            设浏览开(true)
          }}
          on模型变更={() => 设模型刷新键((旧) => 旧 + 1)}
        />
      ) : null}

      {浏览开 ? (
        <浏览面 on关闭={() => 设浏览开(false)} />
      ) : 面 === '对话' ? (
        <对话面 on去设置模型={(id) => 打开设置(id)} 模型刷新键={模型刷新键} 初会话={初会话} />
      ) : 面 === '工作台' ? (
        <工作台面
          on打开会话={(id) => {
            设初会话(id)
            切面('对话')
          }}
        />
      ) : 面 === '专家团' ? (
        <专家团面
          on打开会话={(id) => {
            设初会话(id)
            切面('对话')
          }}
        />
      ) : 面 === '成长' ? (
        <成长面 />
      ) : 面 === '编码' ? (
        <编码面 />
      ) : (
        <悬赏面 />
      )}
    </div>
  )
}

















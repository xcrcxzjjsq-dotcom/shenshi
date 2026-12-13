import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type {
  会话,
  消息,
  任务运行记录,
  任务统计,
  进化状态,
  发布状态,
  进化议题,
  内核健康快照,
  维护工单,
  维护工单输入,
  维护工单状态,
  维护工单验证,
  维护自动设置,
  维护自动状态
} from '../../共享/类型'
import { 候选属于维护版本, 默认维护自动设置 } from '../../共享/维护规则'
import type { 巡检结果 } from '../../共享/巡检'
import { 桥 } from '../接口/桥接'
import { 提示 } from '../组件/提示框'
import { 错误文本 } from './反馈'
import { 会话显示名 } from './壳工具'
import { Markdown文本 } from './Markdown内容'

type 维护概览 = {
  文本: string
  版本: string
  健康: string
  待处理: number
  高优先: number
  发布待确认: boolean
  失败任务: number
  异常: 任务运行记录[]
  议题: 进化议题[]
  巡检: 巡检结果 | null
  任务: 任务统计 | null
  状态: 进化状态 | null
  发布: 发布状态 | null
  健康快照: 内核健康快照 | null
}

const 空概览: 维护概览 = {
  文本: '',
  版本: '—',
  健康: '读取中',
  待处理: 0,
  高优先: 0,
  发布待确认: false,
  失败任务: 0,
  异常: [],
  议题: [],
  巡检: null,
  任务: null,
  状态: null,
  发布: null,
  健康快照: null
}

const 工具名: Record<string, string> = {
  system_info: '读取系统信息',
  read_file: '读取文件',
  list_directory: '查看目录',
  search_files: '查找文件',
  coding_search: '搜索代码',
  coding_read: '读取代码',
  coding_run: '运行命令',
  run_command: '运行命令',
  web_search: '联网搜索',
  fetch_url: '读取网页',
  begin_self_modification: '创建改造快照',
  propose_self_modification: '提交改造方案',
  validate_self_modification: '验证改造',
  rollback_self_modification: '回滚改造',
  list_self_versions: '查看改造版本',
  ask_user_question: '等待你确认',
  notify_user: '发送通知'
}

function 时间文(值: number): string {
  const 日 = new Date(值)
  if (!值 || Number.isNaN(日.getTime())) return '—'
  const 两 = (数: number) => String(数).padStart(2, '0')
  return `${两(日.getMonth() + 1)}-${两(日.getDate())} ${两(日.getHours())}:${两(日.getMinutes())}`
}

function 截断(值: string, 上限 = 80): string {
  const 文 = String(值 || '').replace(/\s+/g, ' ').trim()
  return 文.length > 上限 ? `${文.slice(0, 上限)}…` : 文
}

function 是活动工单(项: 维护工单): boolean {
  return 项.状态 !== '已解决' && 项.状态 !== '已忽略'
}

function 工单状态文(值: 维护工单状态): string {
  if (值 === '分析中') return 'Agent 正在看'
  if (值 === '待验证') return '等你验收'
  if (值 === '待发布') return '等发布'
  if (值 === '已解决') return '已解决'
  if (值 === '已忽略') return '已忽略'
  return '待处理'
}

function 生成快照(概览值: 维护概览, 工单们: 维护工单[] = []): string {
  const 健康统计 = 概览值.健康快照?.统计
  const 活动工单 = 工单们.filter(是活动工单)
  const 行 = [
    `版本：${概览值.版本}`,
    `内核：${概览值.健康}`,
    `任务：${概览值.任务 ? `总 ${概览值.任务.total}，成功 ${概览值.任务.success}，失败 ${概览值.任务.failed}，成功率 ${Math.round(概览值.任务.successRate * 100)}%` : '未读取'}`,
    `进化：${概览值.状态 ? `${概览值.状态.启用 ? '启用' : '停用'}，快照 ${概览值.状态.快照数}，候选 ${概览值.状态.候选数}，议题 ${概览值.议题.length}` : '未读取'}`,
    `发布：${概览值.发布 ? `当前 ${概览值.发布.当前版本 || '—'}，自治 ${概览值.发布.自治等级}，待确认 ${概览值.发布.待确认 ? '有' : '无'}` : '未读取'}`,
    `巡检：${概览值.巡检 ? `${概览值.巡检.项数} 项，${概览值.巡检.说明}` : '还没有巡检记录'}`,
    `维护工单：${活动工单.length} 项待处理`,
    '',
    '要处理的工单：',
    ...(活动工单.length
      ? 活动工单.slice(0, 14).map((项) => `- [${项.严重度}][${项.状态}][${项.来源}] ${截断(项.标题, 80)}：${截断(项.摘要, 120)}`)
      : ['- 无']),
    '',
    '最近异常运行：',
    ...(概览值.异常.length
      ? 概览值.异常.map((项) => `- ${截断(项.conversationTitle || 项.goal || 项.summary || 项.id)}｜${项.status}｜失败步数 ${项.failedSteps}｜${时间文(项.endedAt || 项.startedAt)}`)
      : ['- 无']),
    '',
    '待处理议题：',
    ...(概览值.议题.length
      ? 概览值.议题.slice(0, 8).map((项) => `- [${项.类型}] ${截断(项.标题)}｜${项.状态 || '待处理'}｜${截断(项.摘要, 100)}`)
      : ['- 无'])
  ]
  if (健康统计) {
    行.splice(2, 0, `内核模块：${健康统计.就绪数}/${健康统计.模块数} 就绪，失败 ${健康统计.失败数}，能力 ${健康统计.能力数}`)
  }
  return 行.join('\n').slice(0, 12_000)
}

function 新消息(会话id: string, role: 'user' | 'assistant', 内容: string, id?: string): 消息 {
  return {
    id: id || `${role}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    conversationId: 会话id,
    role,
    content: 内容,
    reasoning: null,
    toolCalls: null,
    toolCallId: null,
    toolName: null,
    createdAt: Date.now()
  }
}

function 生成工单输入(概览值: 维护概览): 维护工单输入[] {
  const 结果: 维护工单输入[] = []
  const 加 = (项: 维护工单输入) => {
    if (!结果.some((旧) => 旧.指纹 === 项.指纹)) 结果.push(项)
  }
  for (const 项 of 概览值.异常) {
    const 严重 = 项.status === '失败' || 项.failedSteps > 0 ? '高' : '中'
    加({
      指纹: `运行:${项.id}`,
      标题: `运行没有正常结束：${截断(项.conversationTitle || 项.goal || 项.id, 54)}`,
      摘要: `${项.summary || 项.goal || '没有摘要'}；状态 ${项.status}，失败步数 ${项.failedSteps}。`,
      来源: '失败运行',
      严重度: 严重,
      关联id: 项.id,
      证据: `发生时间 ${时间文(项.endedAt || 项.startedAt)}，运行 id ${项.id}`,
      建议: '先只读查看失败步骤和工具结果，找共同原因，再决定是否改代码。'
    })
  }
  for (const 项 of 概览值.议题) {
    if (项.状态 && 项.状态 !== '待处理') continue
    const 严重 = /安全|崩溃|数据|失败|错误|越权|泄露/.test(`${项.标题} ${项.摘要}`) ? '高' : '中'
    加({
      指纹: `议题:${项.id}`,
      标题: `自进化议题：${截断(项.标题, 54)}`,
      摘要: 项.摘要 || '没有摘要',
      来源: '进化议题',
      严重度: 严重,
      关联id: 项.id,
      证据: `类型 ${项.类型}，状态 ${项.状态 || '待处理'}`,
      建议: '先评估收益、风险和验证方式，不要绕过验证直接改生产源码。'
    })
  }
  for (const 项 of 概览值.巡检?.项 || []) {
    if (项.严重度 === '低') continue
    加({
      指纹: `巡检:${项.指纹 || 项.id}`,
      标题: `巡检[${项.严重度}]：${截断(项.摘要, 54)}`,
      摘要: 项.摘要,
      来源: '巡检',
      严重度: 项.严重度,
      关联id: 项.id,
      证据: `${项.文件}${项.行号 ? `:${项.行号}` : ''}`,
      建议: '先只读核实；需要改代码时走隔离副本、构建和回滚验证。'
    })
  }
  if (概览值.发布?.待确认) {
    加({
      指纹: `发布:${概览值.发布.待确认.id}`,
      标题: `发布等待你确认：${概览值.发布.待确认.版本}`,
      摘要: 概览值.发布.待确认.说明 || '有一个版本已经准备好，等你决定是否应用。',
      来源: '发布',
      严重度: '高',
      关联id: 概览值.发布.待确认.id,
      证据: `来源 ${概览值.发布.待确认.来源}，阶段 ${概览值.发布.待确认.阶段}`,
      建议: '确认金丝雀结果和回滚路径后再发布。'
    })
  }
  return 结果
}

export function Agent页(属性: {
  on打开工作台: () => void
  on打开进化: () => void
  on打开设置: () => void
}) {
  const [会话们, 设会话们] = useState<会话[]>([])
  const [当前id, 设当前id] = useState('')
  const [消息们, 设消息们] = useState<消息[]>([])
  const [草稿, 设草稿] = useState('')
  const [发送中, 设发送中] = useState(false)
  const [流文本, 设流文本] = useState('')
  const [状态文本, 设状态文本] = useState('')
  const [错误, 设错误] = useState('')
  const [搜索, 设搜索] = useState('')
  const [快捷开, 设快捷开] = useState(false)
  const [抽屉开, 设抽屉开] = useState(false)
  const [概览, 设概览] = useState<维护概览>(空概览)
  const [工单们, 设工单们] = useState<维护工单[]>([])
  const [自动状态, 设自动状态] = useState<维护自动状态 | null>(null)
  const [自动设置, 设自动设置] = useState<维护自动设置>(默认维护自动设置)
  const [验证中, 设验证中] = useState('')
  const [验证排队, 设验证排队] = useState(0)
  const [展开工单, 设展开工单] = useState('')
  const [工单筛, 设工单筛] = useState<'全部' | '高' | 维护工单状态>('全部')
  const [工单搜, 设工单搜] = useState('')
  const [保存设置中, 设保存设置中] = useState(false)
  const [载入, 设载入] = useState(true)
  const [巡检中, 设巡检中] = useState(false)
  const [巡检说明, 设巡检说明] = useState('')
  const [工单展开, 设工单展开] = useState(false)
  const [会话菜单, 设会话菜单] = useState('')

  const 当前引用 = useRef('')
  const 概览引用 = useRef(概览)
  const 工单引用 = useRef(工单们)
  const 流引用 = useRef('')
  const 发送锁 = useRef(false)
  const 看门狗 = useRef<number | null>(null)
  const 消息尾 = useRef<HTMLDivElement | null>(null)
  const 处理中工单 = useRef('')
  const 刷新中 = useRef(false)
  const 自动设置引用 = useRef<维护自动设置>(默认维护自动设置)
  const 验证中引用 = useRef('')
  const 验证队列 = useRef<Array<{ 项: 维护工单; 自动发布: boolean }>>([])
  /** 当前这轮 Agent 处理的开始时间；只接受此后创建的改造版本，避免验证到上一次的版本 */
  const 处理开始时间 = useRef(0)

  当前引用.current = 当前id
  概览引用.current = 概览
  工单引用.current = 工单们
  自动设置引用.current = 自动设置
  验证中引用.current = 验证中

  const 清看门狗 = () => {
    if (看门狗.current) {
      window.clearTimeout(看门狗.current)
      看门狗.current = null
    }
  }

  const 收回工单 = useCallback((说明: string) => {
    const 工单id = 处理中工单.current
    处理中工单.current = ''
    处理开始时间.current = 0
    if (!工单id) return
    void 桥.进化.维护工单更新(工单id, '待处理', 说明)
      .then((项) => {
        if (项) 设工单们((旧) => 旧.map((工单) => (工单.id === 项.id ? 项 : 工单)))
      })
      .catch(() => undefined)
  }, [])

  const 读取消息 = useCallback(async (会话id: string) => {
    if (!会话id) {
      设消息们([])
      return
    }
    try {
      const 列表 = await 桥.消息.列表(会话id, 120)
      设消息们(列表.filter((项) => 项.role !== 'tool'))
    } catch (错) {
      设错误(`读取对话失败：${错误文本(错)}`)
    }
  }, [])

  const 刷新工单 = useCallback(async () => {
    try {
      const 列表 = await 桥.进化.维护工单列表()
      设工单们(列表)
      return 列表
    } catch {
      // 工单接口异常不影响聊天和状态读取
      return 工单引用.current
    }
  }, [])

  const 同步并读取工单 = useCallback(async (概览值: 维护概览) => {
    try {
      const 结果 = await 桥.进化.维护工单同步(生成工单输入(概览值))
      设工单们(结果.工单)
      return 结果.工单
    } catch (错) {
      设错误((旧) => 旧 || `维护工单同步失败：${错误文本(错)}`)
      return 刷新工单()
    }
  }, [刷新工单])

  const 刷新 = useCallback(async (静默 = false) => {
    if (刷新中.current) return
    刷新中.current = true
    if (!静默) 设载入(true)
    try {
      const 结果 = await Promise.allSettled([
        桥.进化.状态(),
        桥.发布.状态(),
        桥.进化.议题列表(20),
        桥.进化.巡检最近(),
        桥.任务.统计(),
        桥.任务.列表(80),
        桥.系统.内核健康(),
        桥.进化.维护自动状态()
      ])
      const 值 = <T,>(项: PromiseSettledResult<T>, 默认: T): T => (项.status === 'fulfilled' ? 项.value : 默认)
      const 状态 = 值(结果[0] as PromiseSettledResult<进化状态>, null as 进化状态 | null)
      const 发布 = 值(结果[1] as PromiseSettledResult<发布状态>, null as 发布状态 | null)
      const 议题 = 值(结果[2] as PromiseSettledResult<进化议题[]>, [])
      const 巡检 = 值(结果[3] as PromiseSettledResult<巡检结果 | null>, null)
      const 任务统计 = 值(结果[4] as PromiseSettledResult<任务统计>, null as 任务统计 | null)
      const 任务列表 = 值(结果[5] as PromiseSettledResult<任务运行记录[]>, [])
      const 健康 = 值(结果[6] as PromiseSettledResult<内核健康快照 | null>, null)
      const 自动 = 值(结果[7] as PromiseSettledResult<维护自动状态>, null as 维护自动状态 | null)

      const 异常 = 任务列表
        .filter((项) => 项.status === '失败' || 项.status === '已停止' || 项.failedSteps > 0)
        .sort((甲, 乙) => (乙.endedAt || 乙.startedAt) - (甲.endedAt || 甲.startedAt))
        .slice(0, 8)
      const 未处理议题 = 议题.filter((项) => !项.状态 || 项.状态 === '待处理')
      const 高优先 = 异常.length + 未处理议题.length + (发布?.待确认 ? 1 : 0)
      const 健康统计 = 健康?.统计
      const 健康文 = 健康统计
        ? `${健康统计.就绪数}/${健康统计.模块数} 就绪${健康统计.失败数 ? ` · ${健康统计.失败数} 失败` : ''}`
        : '未读取'
      const 版本 = 状态?.版本 || 发布?.当前版本 || '—'
      const 新概览: 维护概览 = {
        文本: '',
        版本,
        健康: 健康文,
        待处理: 高优先,
        高优先,
        发布待确认: Boolean(发布?.待确认),
        失败任务: 任务统计?.failed || 异常.length,
        异常,
        议题,
        巡检,
        任务: 任务统计,
        状态,
        发布,
        健康快照: 健康
      }
      const 新工单 = await 同步并读取工单(新概览)
      新概览.文本 = 生成快照(新概览, 新工单)
      设概览(新概览)
      设自动状态(自动)
      if (自动?.设置) 设自动设置(自动.设置)
      if (!静默) 设载入(false)
      if (结果.some((项) => 项.status === 'rejected')) {
        const 第一 = 结果.find((项): 项 is PromiseRejectedResult => 项.status === 'rejected')
        if (!静默) 设错误(`部分状态读取失败：${错误文本(第一?.reason)}`)
      }
    } finally {
      刷新中.current = false
      设载入(false)
    }
  }, [同步并读取工单])

  const 执行独立验证 = useCallback(
    async (项: 维护工单, 自动发布 = false): Promise<维护工单 | null> => {
      // 同一时间只跑一个真实构建；后来的工单排队，不能像以前那样直接丢掉。
      if (验证中引用.current) {
        if (!验证队列.current.some((任务) => 任务.项.id === 项.id)) {
          验证队列.current.push({ 项, 自动发布 })
          设验证排队(验证队列.current.length)
          提示(`前面还有验证在跑，这张工单已排队（第 ${验证队列.current.length} 位）`, '信')
        }
        return null
      }
      验证中引用.current = 项.id
      设验证中(项.id)
      设错误('')
      try {
        const 改造 = await 桥.自改造.状态(当前引用.current)
        const 版本id = 项.版本id || ''
        if (!版本id) {
          throw new Error('这张工单没有绑定自改造版本；请先让 Agent 在隔离副本里提交改动，再运行验证。')
        }
        const 目标版本 = 改造.versions.find((版本) => 版本.id === 版本id)
        if (!目标版本) {
          throw new Error(`找不到工单绑定的改造版本 ${版本id}；版本可能已被清理，请重新让 Agent 提交改动。`)
        }
        let 超时计时 = 0
        const 结果 = await Promise.race([
          桥.自改造.校验(版本id),
          new Promise<never>((_, 拒绝) => {
            超时计时 = window.setTimeout(
              () => 拒绝(new Error('独立验证超过 15 分钟未返回，已停止等待；构建可能仍在后台运行。')),
              15 * 60 * 1000
            )
          })
        ]).finally(() => {
          if (超时计时) window.clearTimeout(超时计时)
        })
        const 验证: 维护工单验证 = {
          通过: Boolean(结果.ok),
          时间: Date.now(),
          摘要: String(结果.message || (结果.ok ? '类型检查、构建与单测通过' : '验证未通过')).slice(0, 1000),
          版本id
        }
        let 发布成功 = true
        let 发布候选说明 = ''
        if (结果.ok && 自动发布) {
          发布成功 = false
          // 只允许应用“验证时看到的那一个候选”，并且候选必须来自本工单绑定的版本。
          const 发布状态 = await 桥.发布.状态()
          const 待确认 = 发布状态.待确认
          if (!待确认) {
            发布候选说明 = '验证通过，但没有待确认的发布候选，未自动发布'
          } else if (!候选属于维护版本(版本id, 待确认)) {
            发布候选说明 = '验证通过，但待确认候选不是本工单版本，未自动发布'
          } else {
            验证.发布候选id = 待确认.id
            验证.发布候选版本 = 待确认.版本
            const 最新 = await 桥.发布.状态()
            if (最新.待确认?.id !== 待确认.id || !候选属于维护版本(版本id, 最新.待确认)) {
              发布候选说明 = '验证通过，但发布候选已被替换，未自动发布'
            } else {
              const 发布 = await 桥.发布.应用(待确认.id)
              发布成功 = Boolean(发布.ok)
              发布候选说明 = 发布.message || (发布.ok ? '验证通过，已自动发布' : '自动发布失败')
            }
          }
        }
        const 应解决 = Boolean(结果.ok) && (!自动发布 || 发布成功)
        const 说明 = 结果.ok
          ? 应解决
            ? `独立验证通过${发布候选说明 ? `；${发布候选说明}` : ''}`
            : `独立验证通过，但未发布；${发布候选说明 || '自动发布未完成'}`
          : '独立验证失败，已退回待处理'
        const 新 = await 桥.进化.维护工单更新(
          项.id,
          应解决 ? '已解决' : '待处理',
          说明,
          验证,
          版本id
        )
        if (新) 设工单们((旧) => 旧.map((工单) => (工单.id === 新.id ? 新 : 工单)))
        提示(应解决 ? `独立验证通过${发布候选说明 ? `；${发布候选说明}` : ''}` : 说明, 应解决 ? '成' : '错')
        await 刷新(true)
        return 新
      } catch (错) {
        设错误(`独立验证失败：${错误文本(错)}`)
        return null
      } finally {
        验证中引用.current = ''
        设验证中('')
        const 下一条 = 验证队列.current.shift()
        设验证排队(验证队列.current.length)
        if (下一条) void 执行独立验证(下一条.项, 下一条.自动发布)
      }
    },
    [刷新]
  )

  const 初始化 = useCallback(async () => {
    设载入(true)
    try {
      const 列表 = await 桥.会话.列表()
      let 候选 = 列表
        .filter((项) => 项.title.startsWith('Agent 维护官') || 项.title.startsWith('维护官'))
        .sort((甲, 乙) => 乙.updatedAt - 甲.updatedAt)
      let 当前 = ''
      try {
        当前 = localStorage.getItem('x-Agent-当前会话') || ''
      } catch {
        当前 = ''
      }
      let 会话 = 候选.find((项) => 项.id === 当前) || 候选[0]
      if (!会话) {
        会话 = await 桥.会话.新建('维护官')
        候选 = [会话, ...候选]
      }
      设会话们(候选)
      设当前id(会话.id)
      当前引用.current = 会话.id
      try {
        localStorage.setItem('x-Agent-当前会话', 会话.id)
      } catch {
        // 本地存储不可用时仍可在本次打开期间使用
      }
      await 读取消息(会话.id)
      await 刷新()
    } catch (错) {
      设错误(`维护会话初始化失败：${错误文本(错)}`)
    } finally {
      设载入(false)
    }
  }, [读取消息, 刷新])

  useEffect(() => {
    void 初始化()
  }, [初始化])

  useEffect(() => {
    const 停 = 桥.事件.聊天((事件) => {
      if (事件.conversationId !== 当前引用.current) return
      if (事件.type === '开始') {
        设发送中(true)
        设状态文本('思考中…')
      } else if (事件.type === '用户消息') {
        设消息们((旧) => {
          const 去掉本地 = 旧.filter((项) => !(项.id.startsWith('user_本地') && 项.role === 'user'))
          return 去掉本地.some((项) => 项.id === 事件.消息.id) ? 去掉本地 : [...去掉本地, 事件.消息]
        })
      } else if (事件.type === '增量') {
        流引用.current += 事件.text
        设流文本(流引用.current)
      } else if (事件.type === '思考') {
        设状态文本('整理思路中…')
      } else if (事件.type === '状态') {
        设状态文本(事件.text)
      } else if (事件.type === '工具开始') {
        设状态文本(`正在${工具名[事件.tool] || `调用 ${事件.tool}`}…`)
      } else if (事件.type === '工具结束') {
        设状态文本(`${工具名[事件.tool] || 事件.tool}${事件.ok ? '完成' : '失败'}，继续处理…`)
      } else if (事件.type === '完成') {
        const 文 = 事件.content || 流引用.current
        设消息们((旧) => (旧.some((项) => 项.id === 事件.messageId) ? 旧 : [...旧, 新消息(当前引用.current, 'assistant', 文, 事件.messageId)]))
        流引用.current = ''
        设流文本('')
        设状态文本('')
        设发送中(false)
        发送锁.current = false
        清看门狗()
        const 工单id = 处理中工单.current
        处理中工单.current = ''
        if (工单id) {
          void (async () => {
            let 版本id = ''
            try {
              const 改造 = await 桥.自改造.状态(当前引用.current)
              const 本轮版本 = 改造.versions
                .filter((版本) => 版本.createdAt >= 处理开始时间.current)
                .sort((甲, 乙) => 乙.createdAt - 甲.createdAt)[0]
              版本id = 本轮版本?.id || ''
            } catch {
              // 状态读取失败时仍把工单交还给用户，不伪造验证版本
            }
            const 项 = await 桥.进化.维护工单更新(
              工单id,
              版本id ? '待验证' : '待处理',
              版本id
                ? 'Agent 已产出改动并绑定本轮改造版本，等待独立验证'
                : 'Agent 已回复，但本轮没有生成可验证的改造版本；请继续让它提交改动',
              undefined,
              版本id || undefined
            ).catch(() => null)
            if (项) {
              设工单们((旧) => 旧.map((工单) => (工单.id === 项.id ? 项 : 工单)))
              if (版本id && 自动设置引用.current.自动验证) {
                提示('已绑定本轮改造版本，维护官会在后台自动验证', '信')
              }
            }
            处理开始时间.current = 0
          })()
        }
        void 刷新(true)
      } else if (事件.type === '错误') {
        设错误(事件.message)
        设状态文本('')
        设发送中(false)
        发送锁.current = false
        清看门狗()
        收回工单('Agent 本轮失败，工单退回待处理')
      } else if (事件.type === '排队取消') {
        设错误(事件.message)
        设发送中(false)
        发送锁.current = false
        清看门狗()
        收回工单('本轮排队取消，工单退回待处理')
      }
    })
    return () => {
      停()
    }
  }, [收回工单, 刷新, 执行独立验证])

  useEffect(() => {
    const 定时 = window.setInterval(() => void 刷新(true), 60_000)
    let 停维护: () => void = () => undefined
    try {
      if (桥.事件.维护更新) {
        停维护 = 桥.事件.维护更新((数据) => {
          void 刷新(true)
          if (数据.错误) 设错误(`自动巡检：${数据.错误}`)
          if (数据.新增 > 0) 提示(`Agent 自动巡检发现 ${数据.新增} 项新问题`, '信')
          if (当前引用.current && (数据.新增 > 0 || 数据.严重 > 0)) {
            设消息们((旧) => [
              ...旧,
              新消息(
                当前引用.current,
                'assistant',
                `我刚做完一次自动巡检：新增 ${数据.新增} 项问题，当前有 ${数据.严重} 项高优先级。你可以在右侧维护台逐条处理，也可以直接告诉我先修哪一项。`
              )
            ])
          }
        })
      }
    } catch {
      // 旧预加载没有维护事件时靠轮询
    }
    return () => {
      window.clearInterval(定时)
      停维护()
    }
  }, [刷新])

  useEffect(() => {
    消息尾.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [消息们.length, 流文本, 状态文本])

  useEffect(() => {
    const 按键 = (事件: globalThis.KeyboardEvent) => {
      if (事件.key === 'Escape') {
        设抽屉开(false)
        设会话菜单('')
        设快捷开(false)
      }
    }
    window.addEventListener('keydown', 按键)
    return () => window.removeEventListener('keydown', 按键)
  }, [])

  const 切换会话 = async (id: string) => {
    if (!id || id === 当前id) return
    设当前id(id)
    当前引用.current = id
    设消息们([])
    设流文本('')
    流引用.current = ''
    设状态文本('')
    设错误('')
    设快捷开(false)
    设会话菜单('')
    try {
      localStorage.setItem('x-Agent-当前会话', id)
    } catch {
      // 忽略本地存储失败
    }
    await 读取消息(id)
  }

  const 新建会话 = async () => {
    try {
      const 新 = await 桥.会话.新建(`维护官 ${时间文(Date.now())}`)
      设会话们((旧) => [新, ...旧])
      设当前id(新.id)
      当前引用.current = 新.id
      设消息们([])
      设草稿('')
      设错误('')
      try {
        localStorage.setItem('x-Agent-当前会话', 新.id)
      } catch {
        // 忽略本地存储失败
      }
    } catch (错) {
      设错误(`新建维护会话失败：${错误文本(错)}`)
    }
  }

  const 发送 = async (覆盖?: string, 工单id?: string) => {
    const 文本 = String(覆盖 ?? 草稿).trim()
    if (!文本 || 发送锁.current || !当前id) return
    发送锁.current = true
    设发送中(true)
    设错误('')
    设状态文本('排队中…')
    设快捷开(false)
    设抽屉开(false)
    流引用.current = ''
    设流文本('')
    const 本地id = `user_本地_${Date.now()}`
    设消息们((旧) => [...旧, 新消息(当前id, 'user', 文本, 本地id)])
    if (!覆盖) 设草稿('')
    try {
      const 结果 = await 桥.聊天.发送({
        conversationId: 当前id,
        text: 文本,
        attachments: [],
        助手模式: '维护官',
        助手上下文: 概览引用.current.文本 || 生成快照(概览引用.current, 工单引用.current)
      })
      if (!结果.ok) {
        设消息们((旧) => 旧.filter((项) => 项.id !== 本地id))
        设发送中(false)
        发送锁.current = false
        设状态文本('')
        设错误(结果.message || '发送失败')
        if (!覆盖) 设草稿(文本)
        return
      }
      if (工单id) {
        处理中工单.current = 工单id
        处理开始时间.current = Date.now()
        try {
          const 项 = await 桥.进化.维护工单更新(工单id, '分析中', 'Agent 已接手，正在读取证据')
          if (项) 设工单们((旧) => 旧.map((工单) => (工单.id === 项.id ? 项 : 工单)))
        } catch (错) {
          // 工单状态机拒绝时只提示，不阻断用户本轮提问
          设错误(`工单状态更新失败：${错误文本(错)}`)
        }
      }
      if (结果.状态 === '排队') 设状态文本(`排队中${结果.排队位 ? ` · 第 ${结果.排队位} 位` : ''}`)
      else 设状态文本('已发出，等待 Agent…')
      清看门狗()
      看门狗.current = window.setTimeout(() => {
        if (!当前引用.current) return
        设发送中(false)
        发送锁.current = false
        设状态文本('')
        设错误((旧) => 旧 || '本轮没有收到完成事件，请重试或点停止。')
        收回工单('等待超时，工单退回待处理')
      }, 120_000)
    } catch (错) {
      设消息们((旧) => 旧.filter((项) => 项.id !== 本地id))
      设发送中(false)
      发送锁.current = false
      设状态文本('')
      设错误(`发送失败：${错误文本(错)}`)
      if (!覆盖) 设草稿(文本)
    }
  }

  const 停止 = async () => {
    if (!当前id) return
    try {
      await 桥.聊天.停止(当前id)
      设状态文本('已请求停止…')
      收回工单('用户停止，工单退回待处理')
    } catch (错) {
      设错误(`停止失败：${错误文本(错)}`)
    }
  }

  const 跑巡检 = async () => {
    if (巡检中) return
    设巡检中(true)
    设错误('')
    设巡检说明('')
    try {
      // 只读扫描可能要扫上千个文件；最多等 60 秒，超时后后台仍会写完最近结果。
      const 结果 = await Promise.race([
        桥.进化.巡检({ 跑测试: false }),
        new Promise<null>((resolve) => {
          window.setTimeout(() => resolve(null), 60_000)
        })
      ])
      if (!结果) {
        设巡检说明('扫描超过 60 秒，已转到后台；稍后会自动刷新。你也可以继续聊天，不会卡住。')
        return
      }
      设巡检说明(`巡检完成：扫描 ${结果.扫描文件数} 个文件，发现 ${结果.项数} 项。`)
      提示(结果.说明 || `巡检完成：${结果.项数} 项`)
      await 刷新(true)
    } catch (错) {
      const 文 = 错误文本(错)
      if (文.includes('巡检已取消') || 文.includes('已取消')) {
        设巡检说明('已取消扫描，没有把这次结果当成“已修好”。')
        提示('已取消扫描', '信')
      } else {
        设错误(`巡检失败：${文}`)
      }
    } finally {
      设巡检中(false)
    }
  }

  const 简报文本 = (巡检值: 巡检结果 | null, 概览值 = 概览引用.current): string => {
    const 行 = ['我按影响排了一下：']
    let 序号 = 0
    const 加 = (标题: string, 说明: string) => {
      if (序号 >= 3) return
      序号 += 1
      行.push(`${序号}. ${标题}：${截断(说明, 120)}`)
    }
    for (const 项 of 概览值.异常) {
      if (序号 >= 3) break
      加(`运行「${项.conversationTitle || 项.goal || '未命名任务'}」没有正常结束`, `${项.summary || 项.goal || '没有摘要'}；失败步数 ${项.failedSteps}`)
    }
    for (const 项 of 概览值.议题) {
      if (序号 >= 3) break
      加(`待处理议题「${项.标题}」`, `${项.摘要 || '没有摘要'}（${项.类型}）`)
    }
    for (const 项 of (巡检值 || 概览值.巡检)?.项 || []) {
      if (序号 >= 3) break
      if (项.严重度 !== '高' && 项.严重度 !== '中') continue
      加(`巡检发现${项.严重度}优先级问题`, `${项.文件}${项.行号 ? `:${项.行号}` : ''} ${项.摘要}`)
    }
    if (!序号) 行.push('暂时没有发现高/中优先级的异常；可以继续聊具体想加的功能，我再判断要不要动源码。')
    行.push('', '这次只是只读巡检，没有改任何文件。')
    return 行.join('\n')
  }

  const 跑只读巡检并汇报 = async () => {
    if (巡检中 || 发送中 || !当前id) return
    设巡检中(true)
    设错误('')
    try {
      const 最近 = await 桥.进化.巡检最近()
      const 新概览 = { ...概览引用.current, 巡检: 最近 }
      新概览.文本 = 生成快照(新概览, 工单引用.current)
      设概览(新概览)
      设消息们((旧) => [
        ...旧,
        新消息(当前id, 'user', '先看看当前巡检结果'),
        新消息(当前id, 'assistant', 简报文本(最近, 新概览))
      ])
      await 刷新(true)
    } catch (错) {
      设错误(`读取巡检结果失败：${错误文本(错)}`)
    } finally {
      设巡检中(false)
    }
  }

  const 快捷 = [
    { 标签: '看巡检结果', 文本: '先看看当前巡检结果，按影响排序告诉我哪里需要升级。' },
    { 标签: '哪里要升级', 文本: '结合当前维护快照，告诉我最值得优先处理的 1–3 个问题，并说明证据。' },
    { 标签: '最近失败', 文本: '分析最近失败或停止的运行，先找共同原因，不要直接改代码。' },
    { 标签: '改进计划', 文本: '给我一份接下来一周的软件改进计划，按收益、风险和验证方式排序。' }
  ]

  const 过滤会话 = useMemo(() => {
    const 词 = 搜索.trim().toLowerCase()
    if (!词) return 会话们
    return 会话们.filter((项) => `${项.title} ${项.preview || ''}`.toLowerCase().includes(词))
  }, [会话们, 搜索])

  const 当前会话 = 会话们.find((项) => 项.id === 当前id)
  const 活动工单 = 工单们.filter(是活动工单)
  const 搜索文 = 工单搜.trim().toLowerCase()
  const 筛选工单 = 活动工单.filter((项) => {
    const 按级 = 工单筛 === '高' ? 项.严重度 === '高' : 工单筛 === '全部' ? true : 项.状态 === 工单筛
    if (!按级) return false
    if (!搜索文) return true
    return `${项.标题} ${项.摘要} ${项.证据 || ''} ${项.来源}`.toLowerCase().includes(搜索文)
  })
  const 可见工单 = 工单展开 ? 筛选工单 : 筛选工单.slice(0, 6)
  const 待处理数 = 活动工单.length
  const 高优先数 = 活动工单.filter((项) => 项.严重度 === '高').length

  const 键盘发送 = (事件: KeyboardEvent<HTMLTextAreaElement>) => {
    if (事件.key !== 'Enter' || 事件.shiftKey || 事件.nativeEvent.isComposing) return
    事件.preventDefault()
    void 发送()
  }

  const 标记工单 = async (项: 维护工单, 状态: 维护工单状态) => {
    try {
      const 新 = await 桥.进化.维护工单更新(项.id, 状态, 状态 === '已解决' ? '用户确认已解决' : '用户选择暂不处理')
      if (新) {
        设工单们((旧) => 旧.map((工单) => (工单.id === 新.id ? 新 : 工单)))
        提示(状态 === '已解决' ? '已标记解决' : '已忽略这条工单', '成')
      }
    } catch (错) {
      设错误(`更新工单失败：${错误文本(错)}`)
    }
  }

  const 处理工单 = async (项: 维护工单) => {
    const 文本 = [
      `【维护工单 ${项.id}】${项.标题}`,
      `来源：${项.来源}｜严重度：${项.严重度}｜当前状态：${工单状态文(项.状态)}`,
      `摘要：${项.摘要}`,
      项.证据 ? `证据：${项.证据}` : '',
      项.建议 ? `建议：${项.建议}` : '',
      '',
      '请先只读核实事实，再按影响排序给方案。如果确认需要改代码：' +
        '先 begin_self_modification 创建隔离快照，再 propose_self_modification 提交最小改动，' +
        '然后 validate_self_modification 跑类型检查、单测和构建；验证不通过就回滚。' +
        '不要直接发布、安装或覆盖用户数据；需要发布时停下来问我。' +
        '完成后用简短中文告诉我：改了什么、证据、风险、怎么回滚。'
    ]
      .filter(Boolean)
      .join('\n')
    await 发送(文本, 项.id)
  }

  const 确认发布 = async () => {
    const 待确认 = 概览.发布?.待确认
    if (!待确认) return
    if (!window.confirm(`确认发布 ${待确认.版本}？\n\n${待确认.说明 || ''}\n\n发布后仍可在维护台回滚上一版。`)) return
    try {
      const 结果 = await 桥.发布.应用(待确认.id)
      提示(结果.message || (结果.ok ? '已发布' : '发布失败'), 结果.ok ? '成' : '错')
      await 刷新(true)
    } catch (错) {
      设错误(`发布失败：${错误文本(错)}`)
    }
  }

  const 取消发布 = async () => {
    const 待确认 = 概览.发布?.待确认
    if (!待确认) return
    try {
      const 结果 = await 桥.发布.取消(待确认.id)
      提示(结果.message || '已取消这次发布', '信')
      await 刷新(true)
    } catch (错) {
      设错误(`取消失败：${错误文本(错)}`)
    }
  }

  const 回滚发布 = async () => {
    if (!window.confirm('确认回滚到上一版？当前版本会被替换，正在运行的任务可能中断。')) return
    try {
      const 结果 = await 桥.发布.回滚('Agent 维护台手动回滚')
      提示(结果.message || (结果.ok ? '已回滚' : '回滚失败'), 结果.ok ? '成' : '错')
      await 刷新(true)
    } catch (错) {
      设错误(`回滚失败：${错误文本(错)}`)
    }
  }

  const 保存自动设置 = async () => {
    if (自动设置.自动发布 && !自动设置.自动验证) {
      设错误('自动发布需要同时开启“自动验证”，否则不会自动发布未验证的改动。')
      return
    }
    if (自动设置.自动发布 && !window.confirm('开启后，独立验证通过会自动应用当前待发布版本；高风险发布仍建议手动确认。继续？')) return
    设保存设置中(true)
    try {
      const 保存 = await 桥.进化.维护设置保存(自动设置)
      设自动设置(保存)
      提示('维护调度已保存', '成')
      await 刷新(true)
    } catch (错) {
      设错误(`保存调度失败：${错误文本(错)}`)
    } finally {
      设保存设置中(false)
    }
  }

  const 取消扫描 = async () => {
    try {
      const 结果 = await 桥.进化.巡检取消()
      提示(结果.ok ? '已请求取消扫描' : '当前没有正在运行的巡检', '信')
      if (结果.ok) 设巡检说明('已请求取消，正在收尾…')
    } catch (错) {
      设错误(`取消扫描失败：${错误文本(错)}`)
    }
  }

  const 重命名会话 = async (项: 会话) => {
    设会话菜单('')
    const 现名 = 会话显示名(项.title).replace(/^维护官\s*/, '') || '维护官'
    const 输入 = window.prompt('会话名称', 现名)
    if (输入 === null) return
    const 名称 = 输入.trim().slice(0, 80)
    if (!名称 || 名称 === 现名) return
    try {
      const 完整 = `维护官 ${名称}`
      await 桥.会话.重命名(项.id, 完整)
      设会话们((旧) => 旧.map((会话) => (会话.id === 项.id ? { ...会话, title: 完整 } : 会话)))
      提示('会话已重命名', '成')
    } catch (错) {
      设错误(`重命名失败：${错误文本(错)}`)
    }
  }

  const 删除会话 = async (项: 会话) => {
    设会话菜单('')
    if (!window.confirm(`删除维护会话「${会话显示名(项.title) || '维护官'}」？聊天记录会一起删除。`)) return
    try {
      await 桥.会话.删除(项.id)
      const 剩余 = 会话们.filter((会话) => 会话.id !== 项.id)
      设会话们(剩余)
      if (当前id === 项.id) {
        if (剩余[0]) await 切换会话(剩余[0].id)
        else await 新建会话()
      }
      提示('维护会话已删除', '成')
    } catch (错) {
      设错误(`删除失败：${错误文本(错)}`)
    }
  }

  const 渲染气泡 = (项: 消息) => {
    const 是用户 = 项.role === 'user'
    // 协议块剥离后常在末尾留下空行；不 trim 会在气泡里撑出一大块空白。
    const 气泡文本 = 项.content.trim() || '（空消息）'
    return (
      <div key={项.id} className="x-Agent-消息" data-角色={是用户 ? '我' : '助手'}>
        {!是用户 ? <span className="x-Agent-头像">神</span> : null}
        <div className="x-Agent-气泡组">
          <div className="x-Agent-气泡" data-角色={是用户 ? '我' : '助手'}>
            {是用户 ? 气泡文本 : (
              <div className="x-富文本">
                <Markdown文本 文本={气泡文本} />
              </div>
            )}
          </div>
          <span className="x-Agent-时间">
            {时间文(项.createdAt)}
            {!是用户 && 项.content ? (
              <button
                type="button"
                className="x-Agent复制"
                title="复制这条回复"
                onClick={() => {
                  void 桥.系统.复制文本(项.content).then(() => 提示('已复制', '成')).catch(() => undefined)
                }}
              >
                复制
              </button>
            ) : null}
          </span>
        </div>
        {是用户 ? <span className="x-Agent-头像" data-我="是">我</span> : null}
      </div>
    )
  }

  // 工具调用轮次可能只有空正文；不要把空壳当成一条助手消息显示。
  const 可见消息 = 消息们.filter((项) => 项.role === 'user' || String(项.content || '').trim())

  return (
    <section className="x-Agent页" aria-label="维护">
      <aside className="x-Agent侧栏">
        <header className="x-Agent侧头">
          <div className="x-Agent品牌">
            <span className="x-Agent品牌标" aria-hidden="true">神</span>
            <div>
              <h1>神识</h1>
              <p>维护 · 只在这台电脑上</p>
            </div>
          </div>
          <button type="button" className="x-Agent新钮" title="新建维护会话" onClick={() => void 新建会话()}>
            ＋
          </button>
        </header>
        <label className="x-Agent搜索">
          <span aria-hidden="true">⌕</span>
          <input value={搜索} onChange={(事件) => 设搜索(事件.target.value)} placeholder="搜索维护会话" />
        </label>
        <div className="x-Agent会话列">
          {过滤会话.map((项) => (
            <div
              key={项.id}
              role="button"
              tabIndex={0}
              className="x-Agent会话"
              data-选={项.id === 当前id ? '是' : '否'}
              onClick={() => void 切换会话(项.id)}
              onKeyDown={(事件) => {
                if (事件.key === 'Enter' || 事件.key === ' ') void 切换会话(项.id)
              }}
            >
              <span className="x-Agent会话徽">神</span>
              <span className="x-Agent会话文">
                <strong>
                  {会话显示名(项.title) || '维护官'}
                </strong>
                <small>{截断(项.preview || '开始一次维护对话', 28)}</small>
              </span>
              <time>{时间文(项.updatedAt)}</time>
              <button
                type="button"
                className="x-Agent会话更多"
                title="会话操作"
                onClick={(事件) => {
                  事件.stopPropagation()
                  设会话菜单((旧) => (旧 === 项.id ? '' : 项.id))
                }}
              >
                ⋯
              </button>
              {会话菜单 === 项.id ? (
                <div className="x-Agent会话菜单" role="menu" onClick={(事件) => 事件.stopPropagation()}>
                  <button type="button" onClick={() => void 重命名会话(项)}>重命名</button>
                  <button type="button" className="x-Agent菜单危" onClick={() => void 删除会话(项)}>删除</button>
                </div>
              ) : null}
            </div>
          ))}
          {!过滤会话.length ? <div className="x-Agent空">没有匹配的维护会话</div> : null}
        </div>
        <footer className="x-Agent侧脚">
          <button type="button" onClick={() => 设抽屉开(true)}>维护台</button>
          <span>本机 · 单用户</span>
        </footer>
      </aside>

      <main className="x-Agent主">
        <header className="x-Agent头">
          <div className="x-Agent头文">
            <strong>{(() => {
              const 名 = 会话显示名(当前会话?.title).replace(/^维护官\s*/, '').trim()
              // 自动命名的会话常只剩日期；维护页固定用“维护官”，日期留在左侧会话列表里。
              return !名 || /^\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}$/.test(名) ? '维护官' : 名
            })()}</strong>
            <span>{载入 ? '正在准备维护会话…' : 发送中 ? 状态文本 || '维护官正在处理…' : '在线 · 只在这台机器上运行'}</span>
          </div>
          <div className="x-Agent头钮">
            {发送中 ? <button type="button" onClick={() => void 停止()}>停止</button> : null}
            <button
              type="button"
              className="x-Agent状态钮"
              data-警={待处理数 > 0 ? '是' : '否'}
              onClick={() => 设抽屉开((旧) => !旧)}
              title="打开维护台"
            >
              <span className="x-Agent状态点" />
              {待处理数 > 0 ? `${待处理数} 项要处理` : '状态正常'}
            </button>
          </div>
        </header>

        {高优先数 > 0 ? (
          <button type="button" className="x-Agent提醒条" onClick={() => 设抽屉开(true)}>
            <b>维护官提醒</b>
            <span>有 {高优先数} 项高优先级问题，点这里看要处理什么。</span>
            <em>打开工单 ›</em>
          </button>
        ) : null}

        <div className="x-Agent流" role="log" aria-live="polite">
          {可见消息.length === 0 && !发送中 ? (
            <div className="x-Agent欢迎">
              <div className="x-Agent欢迎徽">神</div>
              <h2>今天想让我看什么？</h2>
              <p>
                直接说哪里不对、想改成什么样。我先查证据，再动手；改代码会走隔离副本和构建验证，发布前一定问你。
                {待处理数 ? ` 现在有 ${待处理数} 项排着。` : ' 暂时没有发现高优先级异常。'}
              </p>
              <div className="x-Agent欢迎钮">
                <button type="button" disabled={巡检中} onClick={() => void 跑只读巡检并汇报()}>
                  {巡检中 ? '读取中…' : '看巡检简报'}
                </button>
                <button type="button" onClick={() => 设抽屉开(true)}>打开工单</button>
              </div>
            </div>
          ) : null}
          {可见消息.map(渲染气泡)}
          {流文本 ? (
            <div className="x-Agent-消息" data-角色="助手">
              <span className="x-Agent-头像">神</span>
              <div className="x-Agent-气泡组">
                <div className="x-Agent-气泡" data-角色="助手">{流文本}</div>
                <span className="x-Agent-时间">生成中…</span>
              </div>
            </div>
          ) : null}
          {发送中 && !流文本 ? (
            <div className="x-Agent-输入态" role="status">
              <span className="x-Agent呼吸" />
              {状态文本 || '维护官正在处理…'}
            </div>
          ) : null}
          {错误 ? (
            <div className="x-Agent-错误" role="alert">
              <span>{错误}</span>
              <button type="button" onClick={() => 属性.on打开设置()}>检查设置</button>
            </div>
          ) : null}
          <div ref={消息尾} />
        </div>

        <div className="x-Agent输入区">
          {快捷开 ? (
            <div className="x-Agent快捷" role="menu">
              {快捷.map((项) => (
                <button
                  key={项.标签}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (项.标签 === '看巡检结果' || 项.标签 === '哪里要升级') void 跑只读巡检并汇报()
                    else void 发送(项.文本)
                  }}
                >
                  {项.标签}
                </button>
              ))}
            </div>
          ) : null}
          <div className="x-Agent输入条">
            <button type="button" className="x-Agent加号" aria-label="快捷指令" title="快捷指令" onClick={() => 设快捷开((旧) => !旧)}>
              ＋
            </button>
            <textarea
              value={草稿}
              onChange={(事件) => 设草稿(事件.target.value)}
              onKeyDown={键盘发送}
              rows={2}
              placeholder="发消息给维护官…（Enter 发送，Shift+Enter 换行）"
              aria-label="发消息给维护官"
            />
            <button type="button" className="x-Agent发送" disabled={!草稿.trim() || 发送中} onClick={() => void 发送()}>
              {发送中 ? '处理中' : '发送'}
            </button>
          </div>
          <div className="x-Agent底注">
            <span>{状态文本 || '只读巡检可直接执行；改源码、发布和安装会先问你'}</span>
            <button type="button" onClick={() => 设抽屉开(true)}>维护台</button>
          </div>
        </div>
      </main>

      {抽屉开 ? (
        <aside className="x-Agent抽屉" aria-label="维护台">
          <header className="x-Agent抽屉头">
            <div>
              <strong>维护台</strong>
              <small>只看要处理的事；详情收在下面</small>
            </div>
            <button type="button" className="x-Agent抽屉关" title="关闭维护台" onClick={() => 设抽屉开(false)}>
              ×
            </button>
          </header>
          <div className="x-Agent抽屉体">
            <section className="x-Agent体检卡">
              <div className="x-Agent体检文">
                <span className="x-Agent体检标" data-态={待处理数 ? '警' : '好'}>
                  {待处理数 ? `${待处理数} 项待处理` : '一切正常'}
                </span>
                <b>{概览.版本}</b>
                <small>{概览.健康}</small>
              </div>
              <button type="button" disabled={巡检中} onClick={() => void 跑巡检()}>
                {巡检中 ? '扫描中…' : '一键体检'}
              </button>
              <p>
                {自动状态?.说明 || '主窗口启动后会自动做一次只读巡检。'}
                {自动状态?.下次巡检 ? ` 下次约 ${时间文(自动状态.下次巡检)}。` : ''}
              </p>
              {自动状态?.运行中 ? (
                <div className="x-Agent巡检行">
                  <span>
                    巡检中{自动状态.当前来源 ? ` · ${自动状态.当前来源}` : ''}
                    {自动状态.进度?.总数 ? ` · ${自动状态.进度.已扫描}/${自动状态.进度.总数}` : ''}
                  </span>
                  <button type="button" onClick={() => void 取消扫描()}>取消扫描</button>
                </div>
              ) : null}
              {自动状态?.上次错误 ? <div className="x-Agent巡检错">上次自动巡检失败：{自动状态.上次错误}</div> : null}
              {巡检说明 ? <div className="x-Agent巡检说明">{巡检说明}</div> : null}
            </section>

            <div className="x-Agent抽屉标题">
              <h2>要处理的事</h2>
              <span>{筛选工单.length === 活动工单.length ? `${活动工单.length} 项` : `${筛选工单.length} / ${活动工单.length} 项`}</span>
            </div>
            {活动工单.length ? (
              <div className="x-Agent筛条">
                {([
                  ['全部', '全部'],
                  ['高', '高优先'],
                  ['待处理', '待处理'],
                  ['待验证', '待验证'],
                  ['分析中', '分析中']
                ] as const).map(([值, 文案]) => (
                  <button
                    key={值}
                    type="button"
                    className="x-Agent筛钮"
                    data-选={工单筛 === 值 ? '是' : '否'}
                    onClick={() => 设工单筛(值)}
                  >
                    {文案}
                  </button>
                ))}
                <input
                  type="search"
                  value={工单搜}
                  placeholder="搜工单"
                  aria-label="搜工单"
                  onChange={(事件) => 设工单搜(事件.target.value)}
                />
              </div>
            ) : null}
            {筛选工单.length ? (
              <div className="x-Agent工单组">
                {可见工单.map((项) => {
                  const 展开 = 展开工单 === 项.id
                  const 待验证 = 项.状态 === '待验证'
                  const 本单验证中 = 验证中 === 项.id
                  return (
                    <article key={项.id} className="x-Agent工单卡" data-严重度={项.严重度} data-态={项.状态}>
                      <div className="x-Agent维护工单头">
                        <span className="x-Agent严重度">{项.严重度}</span>
                        <strong>{项.标题}</strong>
                        <small>{项.来源}</small>
                        <button
                          type="button"
                          className="x-Agent工单详情钮"
                          onClick={() => 设展开工单((旧) => (旧 === 项.id ? '' : 项.id))}
                        >
                          {展开 ? '收起' : '详情'}
                        </button>
                      </div>
                      <p>{项.摘要}</p>
                      {项.证据 ? <div className="x-Agent工单证据">{截断(项.证据, 150)}</div> : null}
                      <div className="x-Agent工单脚">
                        <span>
                          {工单状态文(项.状态)}
                          {项.验证 ? ` · ${项.验证.通过 ? '已验证' : '验证未通过'}` : ''}
                        </span>
                        <div className="x-Agent工单钮">
                          {待验证 ? (
                            <button
                              type="button"
                              className="x-Agent工单主钮"
                              disabled={发送中 || !项.版本id || 自动设置.自动验证}
                              title={
                                自动设置.自动验证
                                  ? '自动验证已开启，维护官会在后台按工单绑定的版本自己跑'
                                  : 项.版本id
                                    ? '在隔离副本里执行类型检查、构建和单测'
                                    : '这张旧工单没有绑定改造版本；先用下方“让 Agent 处理”重新提交改动'
                              }
                              onClick={() => void 执行独立验证(项, 自动设置.自动发布)}
                            >
                              {本单验证中 ? '验证中…' : 自动设置.自动验证 && 项.版本id ? '后台验证中' : 项.版本id ? '运行验证' : '待绑定版本'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="x-Agent工单主钮"
                              disabled={发送中 || Boolean(验证中)}
                              onClick={() => void 处理工单(项)}
                            >
                              {项.状态 === '分析中' ? '继续处理' : '让 Agent 处理'}
                            </button>
                          )}
                          <button type="button" onClick={() => void 标记工单(项, '已解决')}>已解决</button>
                          <button type="button" onClick={() => void 标记工单(项, '已忽略')}>忽略</button>
                        </div>
                      </div>
                      {展开 ? (
                        <div className="x-Agent工单详情">
                          <div className="x-Agent工单详情行">
                            <span>来源</span><b>{项.来源}</b>
                          </div>
                          <div className="x-Agent工单详情行">
                            <span>关联</span><b>{项.关联id || '—'}</b>
                          </div>
                          <div className="x-Agent工单详情行">
                            <span>时间</span><b>{时间文(项.创建时间)} · 最近 {时间文(项.最近出现)}</b>
                          </div>
                          {项.版本id ? (
                            <div className="x-Agent工单详情行">
                              <span>改造版本</span><b>{项.版本id}</b>
                            </div>
                          ) : null}
                          {项.说明 ? <p className="x-Agent工单说明">{项.说明}</p> : null}
                          {项.验证 ? (
                            <div className="x-Agent工单验证" data-通过={项.验证.通过 ? '是' : '否'}>
                              <b>{项.验证.通过 ? '独立验证通过' : '独立验证失败'}</b>
                              <span>{项.验证.摘要}</span>
                              {项.验证.版本id ? <small>版本 {项.验证.版本id}</small> : null}
                              {项.验证.发布候选版本 ? <small>候选 {项.验证.发布候选版本}</small> : null}
                            </div>
                          ) : null}
                          <div className="x-Agent工单详情标">证据</div>
                          <pre>{项.证据 || '没有附加证据'}</pre>
                          <div className="x-Agent工单详情标">建议</div>
                          <p>{项.建议 || '没有附加建议'}</p>
                          <div className="x-Agent工单详情标">处理记录</div>
                          {项.处理记录?.length ? (
                            <ul>
                              {项.处理记录.slice(-6).reverse().map((记录, 序) => (
                                <li key={`${记录.时间}-${序}`}>
                                  <time>{时间文(记录.时间)}</time>
                                  {记录.动作}{记录.说明 ? `：${记录.说明}` : ''}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p>还没有处理记录。</p>
                          )}
                        </div>
                      ) : null}
                    </article>
                  )
                })}
                {筛选工单.length > 6 ? (
                  <button type="button" className="x-Agent更多工单" onClick={() => 设工单展开((旧) => !旧)}>
                    {工单展开 ? '只看最要紧的 6 项' : `展开其余 ${筛选工单.length - 6} 项`}
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="x-Agent抽屉空">
                {活动工单.length ? '没有匹配的工单；换个筛选或清空搜索。' : '暂时没有要处理的事。可以点“一键体检”再扫一次。'}
              </div>
            )}

            {概览.发布?.待确认 ? (
              <section className="x-Agent发布卡">
                <div>
                  <span>等你确认发布</span>
                  <strong>{概览.发布.待确认.版本}</strong>
                  <p>{概览.发布.待确认.说明 || '金丝雀已通过，发布前需要你点一下。'}</p>
                </div>
                <div className="x-Agent发布钮">
                  <button type="button" className="x-Agent工单主钮" onClick={() => void 确认发布()}>确认发布</button>
                  <button type="button" onClick={() => void 取消发布()}>这次不发布</button>
                </div>
              </section>
            ) : null}

            <details className="x-Agent高级">
              <summary>高级功能与详情</summary>
              <div className="x-Agent抽屉高级组">
                <button type="button" onClick={属性.on打开工作台}>
                  <b>运行记录</b><span>查看任务、步骤和产物</span>
                </button>
                <button type="button" onClick={属性.on打开进化}>
                  <b>进化详情</b><span>候选、基因、验证与发布账本</span>
                </button>
                <button type="button" onClick={属性.on打开设置}>
                  <b>设置</b><span>模型、代理、沙箱与数据目录</span>
                </button>
              </div>
              <div className="x-Agent抽屉高级信息">
                <div><span>内核</span><b>{概览.健康}</b></div>
                <div><span>巡检</span><b>{概览.巡检 ? `${概览.巡检.项数} 项` : '未运行'}</b></div>
                <div><span>发布根</span><b>{概览.发布?.发布根 || '未读取'}</b></div>
                <div><span>源码副本</span><b>{概览.状态?.源码副本 ? (概览.状态.源码副本.可用 ? '可用' : '不可用') : '未读取'}</b></div>
              </div>
              {验证中 || 验证排队 ? (
                <div className="x-Agent验证队列" role="status">
                  验证中：{工单们.find((项) => 项.id === 验证中)?.标题 || '当前工单'}
                  {验证排队 ? ` · 还有 ${验证排队} 张在排队` : ''}
                </div>
              ) : null}
              <div className="x-Agent调度">
                <strong>维护调度</strong>
                <label>
                  <input
                    type="checkbox"
                    checked={自动设置.启用}
                    onChange={(事件) => 设自动设置((旧) => ({ ...旧, 启用: 事件.target.checked }))}
                  />
                  自动巡检
                </label>
                <label>
                  间隔
                  <select
                    value={自动设置.间隔小时}
                    onChange={(事件) => 设自动设置((旧) => ({ ...旧, 间隔小时: Number(事件.target.value) }))}
                  >
                    <option value={1}>1 小时</option>
                    <option value={6}>6 小时</option>
                    <option value={12}>12 小时</option>
                    <option value={24}>24 小时</option>
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={自动设置.自动验证}
                    onChange={(事件) => 设自动设置((旧) => ({ ...旧, 自动验证: 事件.target.checked }))}
                  />
                  待验证工单自动跑验证
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={自动设置.自动发布}
                    onChange={(事件) => 设自动设置((旧) => ({ ...旧, 自动发布: 事件.target.checked }))}
                  />
                  验证通过后自动发布待确认版本
                </label>
                <button type="button" disabled={保存设置中} onClick={() => void 保存自动设置()}>
                  {保存设置中 ? '保存中…' : '保存调度'}
                </button>
              </div>
              <button type="button" className="x-Agent回滚钮" onClick={() => void 回滚发布()}>
                回滚到上一版
              </button>
              <button type="button" className="x-Agent刷新钮" onClick={() => void 刷新()}>
                刷新全部状态
              </button>
            </details>
          </div>
        </aside>
      ) : null}
    </section>
  )
}

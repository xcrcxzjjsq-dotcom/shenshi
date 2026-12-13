/**
 * 图执行器：把「保存下来的编排定义」跑成一次可追踪的运行。
 *
 * 与旧多智能体路径的区别：这里执行的是**持久化的图资产**，同一张图可以反复跑，
 * 每次运行把节点结果、日志、耗时落库，界面据此渲染步骤时间线。
 * 审批节点会阻塞当前分支等待人工通过/驳回；等待期间其它独立分支仍可继续跑。
 *
 * 批 B：按依赖并发调度，最多同时跑 `并行上限` 个节点。同一层里互不依赖的节点会真的并行，
 * 下游节点在上游全部完成后才起跑；节点结果随完成即时落库，界面刷新后仍能看到进行中的状态。
 *
 * 审批节点：运行到该节点时暂停等待人工通过/驳回，默认 30 分钟无答复按驳回处理（失败关闭），
 * 不会把一条运行永久挂在无人值守的图里。
 */
import { 广播 } from '../基础/事件总线'
import { 取能力, 取能力模块, 取能力对象 } from '../内核/能力'
import { 默认工作目录 } from '../基础/路径'
const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '编排')
const { 流式对话 } = 模型客户端
import { 执行工具 } from '../工具/注册'
import type { 编排节点, 编排运行, 编排节点结果 } from '../../共享/编排'
import type { AgentRun } from '../../共享/多智能体'
import { 取定义, 新建运行, 更新运行 } from './仓库'

// 设置能力经内核派发，调用方 '编排'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '编排')
const Agent运行 = 取能力对象<ReturnType<typeof import('../智能体/Agent运行').取接口>>('智能体.Agent运行', '编排')

const 记运行 = (值: AgentRun & { 停止?: () => void }): void => {
  try {
    Agent运行.登记(值)
  } catch {
    // 快照是观测面，登记失败不能阻断编排执行
  }
}
const 改运行 = (id: string, 部分: Parameters<typeof Agent运行.更新>[1]): void => {
  try {
    Agent运行.更新(id, 部分)
  } catch {
    // 同上
  }
}
const 节点运行id = (运行id: string, 节点id: string): string => `${运行id}:node:${节点id}`

const 编排频道 = '编排:事件'
/** 同时最多两个节点：既能让独立分支并行，又不至于把本地模型进程压满 */
const 并行上限 = 2
/** 单个节点最长运行时间；到点直接中断，避免一个死掉的模型端点把整条运行永久挂住 */
const 节点超时毫秒 = 120000
/** 审批节点等待人的上限；超时按驳回处理，避免无人值守时整条运行永远悬挂 */
const 审批超时毫秒 = 30 * 60 * 1000

function 发(数据: Record<string, unknown>): void {
  广播(编排频道, 数据)
}

function 换引用(文本: string, 上游: Record<string, 编排节点结果>): string {
  return String(文本 ?? '').replace(/\{\{\s*([^}]+?)\s*\}\}/g, (匹配, 键: string) => {
    const 结果 = 上游[键]
    // 未命中的引用保留原文，不静默替换为空串（空串会让下游拿到假数据）
    return 结果 ? 结果.输出 : 匹配
  })
}

function 定新id(): string {
  const 时间 = Date.now().toString(36)
  const 随机 = Math.random().toString(36).slice(2, 8)
  return `run_${时间}_${随机}`
}

/** 模型节点：单轮调用，把这条提示词当作用户消息，只取正文 */
async function 跑模型(
  节点: 编排节点,
  上游: Record<string, 编排节点结果>,
  设置: ReturnType<typeof 读取设置>,
  信号?: AbortSignal
): Promise<string> {
  const 提示词 = 换引用(String(节点.提示词 ?? ''), 上游)
  if (!提示词.trim()) throw new Error(`节点「${节点.名称}」没有提示词`)
  let 文本 = ''
  for await (const 事件 of 流式对话(设置, [{ role: 'user', content: 提示词 }], [], 信号, undefined, {
    记录用量: true
  })) {
    if (事件.type === 'content') 文本 += 事件.text
  }
  return 文本.trim()
}

/** 工具节点：走统一工具注册；编排图无人值守，只允许只读动作，写入/删除/命令一律拒绝 */
async function 跑工具(
  节点: 编排节点,
  上游: Record<string, 编排节点结果>,
  设置: ReturnType<typeof 读取设置>
): Promise<string> {
  const 名称 = String(节点.工具 ?? '').trim()
  if (!名称) throw new Error(`节点「${节点.名称}」没有指定工具`)
  const 参数文本 = 换引用(String(节点.参数 ?? '{}'), 上游)
  const 结果 = await 执行工具(名称, 参数文本, {
    conversationId: `编排:${节点.id}`,
    设置,
    工作目录: 默认工作目录(),
    执行场景: '子智能体',
    允许工作区写入: false
  })
  if (!结果.ok) throw new Error(结果.content.slice(0, 300))
  return 结果.content
}

function 拓扑(节点们: 编排节点[]): 编排节点[] {
  const 表 = new Map(节点们.map((项) => [项.id, 项]))
  const 已访问 = new Set<string>()
  const 结果: 编排节点[] = []
  const 访问 = (id: string, 栈: Set<string>): void => {
    if (已访问.has(id)) return
    if (栈.has(id)) throw new Error(`编排里有环：${id} 依赖自己`)
    const 节点 = 表.get(id)
    if (!节点) throw new Error(`依赖引用了不存在的节点：${id}`)
    栈.add(id)
    for (const 依赖 of 节点.依赖) 访问(String(依赖), 栈)
    栈.delete(id)
    已访问.add(id)
    结果.push(节点)
  }
  for (const 节点 of 节点们) 访问(节点.id, new Set())
  return 结果
}

const 运行中的停止 = new Map<string, boolean>()
/** 每条运行里正在跑的模型节点控制器；停止时全部中断，不必等模型自己吐完 */
const 运行中的信号 = new Map<string, Set<AbortController>>()
/** 运行id → 节点id → 节点控制器；用于只停一个编排节点 */
const 运行中的节点控制 = new Map<string, Map<string, AbortController>>()
/** 运行id → 被单独停止的节点 id；用于区分单节点停止与节点超时 */
const 运行中的节点停止 = new Map<string, Set<string>>()
/** 正在等人工答复的审批节点；key 为「运行id:节点id」 */
const 等待审批 = new Map<
  string,
  {
    运行id: string
    节点id: string
    计时器: ReturnType<typeof setTimeout>
    解决: (通过: boolean, 理由: string) => void
  }
>()

function 审批键(运行id: string, 节点id: string): string {
  return `${运行id}:${节点id}`
}

/** 图运行到审批节点时挂起，等界面回传通过/驳回；同一节点只允许一条待审批 */
function 等人工审批(运行id: string, 节点: 编排节点, 说明: string): Promise<{ 通过: boolean; 理由: string }> {
  return new Promise((解决) => {
    const 键 = 审批键(运行id, 节点.id)
    const 完成 = (通过: boolean, 理由: string): void => {
      const 项 = 等待审批.get(键)
      if (!项) return
      等待审批.delete(键)
      clearTimeout(项.计时器)
      解决({ 通过, 理由 })
    }
    const 计时器 = setTimeout(() => 完成(false, '审批超时，已按驳回处理'), Math.max(1000, 审批超时毫秒))
    等待审批.set(键, { 运行id, 节点id: 节点.id, 计时器, 解决: 完成 })
    发({
      type: '审批请求',
      运行id,
      节点id: 节点.id,
      状态: '等待审批',
      文字: 节点.名称,
      审批说明: 说明
    })
  })
}

/** 界面回传审批结果；未知或已过期的审批直接拒绝，不产生副作用 */
export function 审批编排(
  运行id: string,
  节点id: string,
  通过: boolean,
  理由 = ''
): { ok: boolean; 文字: string } {
  const 键 = 审批键(String(运行id || ''), String(节点id || ''))
  const 项 = 等待审批.get(键)
  if (!项) return { ok: false, 文字: '这个审批节点已经结束或不存在' }
  发({
    type: '审批结果',
    运行id: 项.运行id,
    节点id: 项.节点id,
    状态: 通过 ? '已通过' : '已驳回',
    文字: String(理由 || (通过 ? '审批通过' : '审批驳回'))
  })
  项.解决(Boolean(通过), String(理由 || ''))
  return { ok: true, 文字: 通过 ? '已通过，运行继续' : '已驳回，下游节点会跳过' }
}

export function 停止编排(运行id: string): { ok: boolean; 文字: string } {
  if (!运行中的停止.has(运行id)) return { ok: false, 文字: '这条运行已经结束了' }
  运行中的停止.set(运行id, true)
  for (const 控制 of 运行中的信号.get(运行id) ?? []) 控制.abort()
  // 审批节点没有模型控制器，必须单独唤醒；否则停止后还会一直等到 30 分钟超时
  for (const [, 项] of [...等待审批]) {
    if (项.运行id !== 运行id) continue
    // 必须让「完成」自己从 Map 里取到条目再删除；先删再解决会让它以为审批已过期，永远不 resolve
    clearTimeout(项.计时器)
    项.解决(false, '运行被手动停止')
  }
  return { ok: true, 文字: '已请求停止，正在跑的节点会被中断' }
}

/** 只停一个正在跑的编排节点；审批节点不支持单独停，必须停整条运行 */
export function 停止编排节点(运行id: string, 节点id: string): { ok: boolean; 文字: string } {
  const 键 = String(运行id || '')
  const 节点键 = String(节点id || '')
  const 控制 = 运行中的节点控制.get(键)?.get(节点键)
  if (!控制) return { ok: false, 文字: '这个节点没有在运行，无法单独停止' }
  const 停过 = 运行中的节点停止.get(键) ?? new Set<string>()
  停过.add(节点键)
  运行中的节点停止.set(键, 停过)
  控制.abort()
  改运行(节点运行id(键, 节点键), {
    status: 'stopped',
    currentStep: '节点被手动停止',
    progress: 100,
    canStop: false,
    endedAt: Date.now()
  })
  return { ok: true, 文字: '已请求停止这个节点' }
}

export async function 执行编排(定义id: string, 来源 = '手动', 输入 = '', 会话id = ''): Promise<编排运行> {
  const 定义 = 取定义(定义id)
  if (!定义) throw new Error(`找不到编排「${定义id}」`)
  const 顺序 = 拓扑(定义.节点)
  const 表 = new Map(定义.节点.map((项) => [项.id, 项]))
  const 运行id = 定新id()
  const 运行 = 新建运行({ id: 运行id, 定义id: 定义.id, 定义名: 定义.名称, 来源 })
  运行中的停止.set(运行id, false)
  const 设置 = 读取设置()

  const 结果表: Record<string, 编排节点结果> = {}
  const 节点总数 = 定义.节点.length
  const 同步根 = (): void => {
    const 已完成 = Object.values(结果表).filter((项) => 项.状态 === '已完成').length
    const 已处理 = Object.values(结果表).filter((项) => 项.状态 === '已完成' || 项.状态 === '失败' || 项.状态 === '已跳过').length
    改运行(运行id, {
      currentStep: 节点总数 ? `已处理 ${已处理}/${节点总数} 个节点` : '没有节点',
      progress: 节点总数 ? Math.round((已完成 / 节点总数) * 100) : 0
    })
  }
  const 标节点跳过 = (节点id: string, 原因: string): void => {
    改运行(节点运行id(运行id, 节点id), {
      status: 'skipped',
      currentStep: 原因,
      progress: 100,
      canStop: false,
      endedAt: Date.now()
    })
    同步根()
  }
  记运行({
    id: 运行id,
    parentId: null,
    会话id: 会话id.trim() || undefined,
    kind: 'orchestration',
    title: `编排 · ${定义.名称}`,
    goal: 输入.trim() || 定义.名称,
    status: 'running',
    model: '',
    tools: [...new Set(定义.节点.filter((项) => 项.类型 === '工具' && 项.工具).map((项) => String(项.工具)))],
    orchestrationId: 定义.id,
    orchestrationRunId: 运行id,
    tokens: null,
    currentStep: 节点总数 ? `0/${节点总数} 个节点` : '没有节点',
    progress: 0,
    artifacts: [],
    contextReceipts: [],
    concurrencyLimit: 并行上限,
    canStop: true,
    startedAt: 运行.开始时间,
    停止: () => 停止编排(运行id),
    note: `${来源}${输入.trim() ? ` · ${输入.trim().slice(0, 80)}` : ''}`
  })
  for (const 节点 of 定义.节点) {
    const 可单停 = 节点.类型 !== '审批'
    记运行({
      id: 节点运行id(运行id, 节点.id),
      parentId: 运行id,
      会话id: 会话id.trim() || undefined,
      kind: 'node',
      title: 节点.名称,
      goal: 节点.提示词 || 节点.工具 || 节点.名称,
      status: 'pending',
      model: '',
      tools: 节点.类型 === '工具' && 节点.工具 ? [String(节点.工具)] : [],
      orchestrationId: 定义.id,
      orchestrationRunId: 运行id,
      tokens: null,
      currentStep: '等待调度',
      progress: 0,
      artifacts: [],
      contextReceipts: [],
      canStop: false,
      ...(可单停 ? { 停止: () => 停止编排节点(运行id, 节点.id) } : {})
    })
  }
  // 图的入口上下文：节点提示词里写 {{输入}} 就能拿到调用方给的目标
  if (输入.trim()) {
    结果表['输入'] = { id: '输入', 状态: '已完成', 输出: 输入, 耗时毫秒: 0 }
  }
  const 日志: string[] = [`开始 ${定义.名称}（${顺序.length} 个节点，并发 ${并行上限}，来源：${来源}）`]
  发({ type: '运行开始', 运行id, 文字: `开始 ${定义.名称}` })

  /** 依赖是否都成功；返回 '就绪' | '等待' | '上游失败' */
  const 依赖态 = (节点: 编排节点): '就绪' | '等待' | '上游失败' => {
    let 等待 = false
    for (const 依赖 of 节点.依赖) {
      const 上游 = 结果表[String(依赖)]
      if (!上游) 等待 = true
      else if (上游.状态 === '失败' || 上游.状态 === '已跳过') return '上游失败'
      else if (上游.状态 !== '已完成') 等待 = true
    }
    return 等待 ? '等待' : '就绪'
  }

  const 待跑 = new Set(顺序.map((项) => 项.id))
  const 进行中 = new Map<string, Promise<void>>()
  let 失败 = false

  const 收尾落库 = (状态: 编排运行['状态'] | null): void => {
    更新运行(运行id, {
      状态: 状态 ?? '运行中',
      节点结果: { ...结果表 },
      日志: [...日志],
      结束时间: 状态 && 状态 !== '运行中' ? Date.now() : null
    })
  }

  const 跑一个 = (节点: 编排节点): Promise<void> => {
    const 起跑 = Date.now()
    const 是审批 = 节点.类型 === '审批'
    结果表[节点.id] = {
      id: 节点.id,
      类型: 节点.类型,
      状态: 是审批 ? '等待审批' : '运行中',
      输出: '',
      耗时毫秒: 0,
      开始于: 起跑
    }
    发({
      type: '节点开始',
      运行id,
      节点id: 节点.id,
      状态: 是审批 ? '等待审批' : '运行中',
      文字: 节点.名称
    })
    const 开始 = Date.now()
    const 控制 = new AbortController()
    const 组 = 运行中的信号.get(运行id) ?? new Set<AbortController>()
    组.add(控制)
    运行中的信号.set(运行id, 组)
    const 节点控制组 = 运行中的节点控制.get(运行id) ?? new Map<string, AbortController>()
    节点控制组.set(节点.id, 控制)
    运行中的节点控制.set(运行id, 节点控制组)
    改运行(节点运行id(运行id, 节点.id), {
      status: 是审批 ? 'waiting' : 'running',
      currentStep: 是审批 ? '等待审批' : 节点.名称,
      progress: 0,
      canStop: !是审批,
      startedAt: 起跑
    })
    同步根()
    // 审批节点不走模型 120 秒超时，它有自己的 30 分钟人工等待上限
    const 超时 = 是审批 ? null : setTimeout(() => 控制.abort(), 节点超时毫秒)
    return (async () => {
      try {
        let 输出 = ''
        if (是审批) {
          const 说明 = 换引用(String(节点.审批说明 || 节点.名称 || '请审批这一步'), 结果表).trim()
          日志.push(`${节点.id}：等待审批（${说明.slice(0, 80)}）`)
          const 审批等待 = 等人工审批(运行id, 节点, 说明)
          // 审批挂起时也要把「等待审批」和已到达节点写进运行记录，刷新/切页后仍能看到卡在哪
          收尾落库('运行中')
          const 审批 = await 审批等待
          if (!审批.通过) {
            throw new Error(`审批驳回${审批.理由 ? `：${审批.理由}` : ''}`)
          }
          输出 = `审批通过${审批.理由 ? `：${审批.理由}` : ''}`
        } else if (节点.类型 === '工具') {
          输出 = await 跑工具(节点, 结果表, 设置)
        } else {
          输出 = await 跑模型(节点, 结果表, 设置, 控制.signal)
        }
        结果表[节点.id] = { id: 节点.id, 类型: 节点.类型, 状态: '已完成', 输出, 耗时毫秒: Date.now() - 开始, 开始于: 起跑, 结束于: Date.now() }
        日志.push(`${节点.id}：完成（${Math.round((Date.now() - 开始) / 1000)} 秒）`)
        改运行(节点运行id(运行id, 节点.id), {
          status: 'done',
          currentStep: (输出 || '已完成').slice(0, 160),
          progress: 100,
          canStop: false,
          endedAt: Date.now()
        })
        同步根()
        发({ type: '节点结束', 运行id, 节点id: 节点.id, 状态: '已完成', 输出: 输出.slice(0, 2000) })
      } catch (错误) {
        const 原 = 错误 instanceof Error ? 错误.message : String(错误)
        const 被停 = 运行中的停止.get(运行id) === true
        const 节点被停 = 运行中的节点停止.get(运行id)?.has(节点.id) === true
        const 原因 =
          节点被停
            ? '节点被手动停止'
            : 被停 && 是审批
              ? '运行被手动停止'
              : 控制.signal.aborted
                ? 被停
                  ? '运行被手动停止'
                  : `节点超过 ${Math.round(节点超时毫秒 / 1000)} 秒未返回，已中断`
                : 原
        结果表[节点.id] = {
          id: 节点.id,
          类型: 节点.类型,
          状态: 节点被停 ? '已跳过' : '失败',
          输出: '',
          耗时毫秒: Date.now() - 开始,
          开始于: 起跑,
          结束于: Date.now(),
          错误: 原因
        }
        日志.push(`${节点.id}：${节点被停 ? '已停止' : '失败'}（${原因}）`)
        if (!节点被停) 失败 = true
        改运行(节点运行id(运行id, 节点.id), {
          status: 节点被停 || 被停 ? 'stopped' : 'failed',
          currentStep: 原因,
          progress: 100,
          canStop: false,
          endedAt: Date.now()
        })
        同步根()
        发({ type: '节点结束', 运行id, 节点id: 节点.id, 状态: 结果表[节点.id].状态, 文字: 原因 })
      } finally {
        if (超时) clearTimeout(超时)
        组.delete(控制)
        节点控制组.delete(节点.id)
        进行中.delete(节点.id)
        收尾落库(null)
      }
    })()
  }

  while (待跑.size > 0 || 进行中.size > 0) {
    const 被停 = 运行中的停止.get(运行id) === true

    // 先处理已经没救的节点：上游失败或整体被停
    for (const id of [...待跑]) {
      const 节点 = 表.get(id)!
      if (被停) {
        结果表[id] = { id, 类型: 节点.类型, 状态: '已跳过', 输出: '', 耗时毫秒: 0, 错误: '运行被手动停止' }
        待跑.delete(id)
        日志.push(`${id}：运行被停止，跳过`)
        标节点跳过(id, '运行被手动停止')
        发({ type: '节点结束', 运行id, 节点id: id, 状态: '已跳过' })
        continue
      }
      if (依赖态(节点) === '上游失败') {
        结果表[id] = { id, 类型: 节点.类型, 状态: '已跳过', 输出: '', 耗时毫秒: 0, 错误: '上游没跑成，跳过' }
        待跑.delete(id)
        日志.push(`${id}：上游未完成，跳过`)
        标节点跳过(id, '上游没跑成，跳过')
        发({ type: '节点结束', 运行id, 节点id: id, 状态: '已跳过' })
      }
    }

    // 起跑就绪节点，直到打满并发
    for (const id of [...待跑]) {
      if (进行中.size >= 并行上限 || 被停) break
      const 节点 = 表.get(id)!
      if (依赖态(节点) !== '就绪') continue
      待跑.delete(id)
      进行中.set(id, 跑一个(节点))
    }

    if (进行中.size === 0) {
      // 既没有在跑的，也没有能起跑的：剩下的都是等不到上游的，收尾
      if (待跑.size > 0) {
        for (const id of [...待跑]) {
          结果表[id] = { id, 类型: 表.get(id)?.类型, 状态: '已跳过', 输出: '', 耗时毫秒: 0, 错误: '依赖无法满足' }
          待跑.delete(id)
          标节点跳过(id, '依赖无法满足')
          发({ type: '节点结束', 运行id, 节点id: id, 状态: '已跳过' })
        }
      }
      break
    }

    await Promise.race([...进行中.values()])
  }

  const 状态: 编排运行['状态'] = 运行中的停止.get(运行id) ? '已停止' : 失败 ? '失败' : '已完成'
  const 结束时间 = Date.now()
  更新运行(运行id, { 状态, 节点结果: 结果表, 日志, 结束时间 })
  运行中的停止.delete(运行id)
  // 信号控制器组也必须清，否则 Map 条目随运行次数泄漏
  运行中的信号.delete(运行id)
  运行中的节点控制.delete(运行id)
  运行中的节点停止.delete(运行id)
  const 有跳过 = Object.values(结果表).some((项) => 项.状态 === '已跳过')
  Agent运行.结束(
    运行id,
    状态 === '已完成' ? (有跳过 ? 'partial' : 'done') : 状态 === '已停止' ? 'stopped' : 'failed',
    `编排${状态 === '已完成' ? (有跳过 ? '部分完成' : '完成') : 状态 === '已停止' ? '已停止' : '失败'}：${Object.values(结果表).filter((项) => 项.状态 === '已完成').length}/${节点总数} 个节点完成${有跳过 ? '，存在跳过节点' : ''}`
  )
  发({ type: '运行结束', 运行id, 状态 })

  return {
    ...运行,
    状态,
    节点结果: 结果表,
    日志,
    结束时间
  }
}

/** 最近一次运行的最后一个节点输出，悬赏产物就用它 */
export function 取运行产物(运行: 编排运行): string {
  const 有序 = Object.values(运行.节点结果).filter(
    (项) => 项.状态 === '已完成' && 项.输出 && 项.类型 !== '审批'
  )
  return 有序.length ? 有序[有序.length - 1].输出 : ''
}

export { 并行上限 }


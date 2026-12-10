import type { 执行轨迹, 执行轨迹步骤, 消息 } from './类型'

/** 一个模型阶段及其下属工具步骤；模型步骤缺失时仍保留工具阶段，兼容旧运行 */
export interface 执行轨迹阶段 {
  模型: 执行轨迹步骤 | null
  工具: 执行轨迹步骤[]
}

export function 是模型步骤(步骤: 执行轨迹步骤): boolean {
  return 步骤.工具 === '模型' || 步骤.标题.includes('模型推理')
}

export function 轨迹工具数(轨迹?: 执行轨迹 | null): number {
  return 轨迹 ? 轨迹.步骤.filter((步骤) => !是模型步骤(步骤)).length : 0
}

export function 轨迹模型数(轨迹?: 执行轨迹 | null): number {
  return 轨迹 ? 轨迹.步骤.filter(是模型步骤).length : 0
}

/** 真实墙钟耗时；运行中按当前时间计算，避免显示 0 */
export function 轨迹耗时毫秒(轨迹?: 执行轨迹 | null, 现在 = Date.now()): number {
  if (!轨迹?.开始) return 0
  return Math.max(0, (轨迹.结束 || 现在) - 轨迹.开始)
}

/** 运行状态归一化：数据库里可能是「运行中 / 成功 / 已停止」等旧值 */
export function 轨迹运行状态(轨迹?: 执行轨迹 | null): '运行' | '完成' | '失败' | '已停止' {
  const 原文 = String(轨迹?.状态 || '').toLowerCase()
  if (/停止|取消|abort|cancel/.test(原文)) return '已停止'
  if (/失败|错误|fail|error/.test(原文)) return '失败'
  if (/运行|执行|running|pending/.test(原文)) return '运行'
  return '完成'
}

/** 千位以内原样，超过一千用 k；超过一百万用 m，避免过程卡头部被长数字撑开 */
export function 轨迹token文字(数量?: number | null): string {
  const 值 = Number(数量 || 0)
  if (!Number.isFinite(值) || 值 <= 0) return '0'
  if (值 >= 1_000_000) return `${(值 / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`
  if (值 >= 1_000) return `${(值 / 1_000).toFixed(1).replace(/\.0$/, '')}k`
  return String(Math.round(值))
}

/** 回放帧；旧数据缺时间时只保留顺序，不拿消息时间冒充真实耗时 */
export interface 执行轨迹回放帧 {
  序号: number
  步骤: 执行轨迹步骤
  类型: '模型' | '工具'
  距开始: number
  耗时: number
}

/** 构建回放帧；旧数据缺时间时只保留顺序，不拿消息时间冒充真实耗时 */
export function 构建轨迹回放(轨迹?: 执行轨迹 | null): 执行轨迹回放帧[] {
  if (!轨迹?.步骤.length) return []
  const 开始 = Number(轨迹.开始) || 0
  const 排序后 = [...轨迹.步骤].sort(
    (左, 右) => 左.序号 - 右.序号 || (左.开始 || 0) - (右.开始 || 0)
  )
  return 排序后.map((步骤, 序) => {
    const 步开始 = Number(步骤.开始) || 0
    const 步结束 = Number(步骤.结束) || 0
    return {
      序号: 序 + 1,
      步骤,
      类型: 是模型步骤(步骤) ? '模型' : '工具',
      距开始: 开始 && 步开始 ? Math.max(0, 步开始 - 开始) : 0,
      耗时: 步开始 && 步结束 && 步结束 >= 步开始 ? 步结束 - 步开始 : 0
    }
  })
}

/** 时间线片段：左右宽度是相对整段运行的百分比，供回放面板画泳道 */
export interface 执行轨迹泳道片段 {
  帧序号: number
  步骤: 执行轨迹步骤
  类型: '模型' | '工具'
  起: number
  止: number
  左: number
  宽: number
}

export interface 执行轨迹泳道 {
  序号: number
  片段: 执行轨迹泳道片段[]
}

export interface 执行轨迹并发视图 {
  总时长: number
  泳道: 执行轨迹泳道[]
  并发数: number
  有并行: boolean
}

/**
 * 把真实步骤排成按时间重叠的泳道。只读工具的并发执行会自然落到不同轨道；
 * 串行步骤复用同一条轨道。缺开始时间的旧步骤不画，避免把顺序猜测成真实时间。
 */
export function 构建轨迹泳道(轨迹?: 执行轨迹 | null, 现在 = Date.now()): 执行轨迹并发视图 {
  const 空: 执行轨迹并发视图 = { 总时长: 0, 泳道: [], 并发数: 0, 有并行: false }
  if (!轨迹?.步骤.length) return 空
  const 帧们 = 构建轨迹回放(轨迹)
  const 原始 = 帧们
    .map((帧) => {
      const 起 = Number(帧.步骤.开始) || 0
      if (!起) return null
      const 记录止 = Number(帧.步骤.结束) || 0
      const 止 = 记录止 >= 起 ? 记录止 : 帧.步骤.状态 === '运行' ? Math.max(起, 现在) : 起
      return { 帧, 起, 止 }
    })
    .filter((项): 项 is { 帧: 执行轨迹回放帧; 起: number; 止: number } => Boolean(项))
  if (!原始.length) return 空

  const 最早 = Math.min(...原始.map((项) => 项.起))
  const 最晚 = Math.max(...原始.map((项) => 项.止))
  const 总时长 = Math.max(1, 最晚 - 最早)
  const 片段们: 执行轨迹泳道片段[] = 原始.map(({ 帧, 起, 止 }) => {
    const 左 = Math.min(98.5, Math.max(0, ((起 - 最早) / 总时长) * 100))
    const 原宽 = ((止 - 起) / 总时长) * 100
    const 宽 = Math.min(100 - 左, Math.max(1.2, 原宽))
    return {
      帧序号: 帧.序号,
      步骤: 帧.步骤,
      类型: 帧.类型,
      起: 起 - 最早,
      止: 止 - 最早,
      左,
      宽
    }
  })
  const 排序后 = [...片段们].sort((左, 右) => 左.起 - 右.起 || 左.帧序号 - 右.帧序号)

  const 泳道们: { 末: number; 片段: 执行轨迹泳道片段[] }[] = []
  for (const 片段 of 排序后) {
    const 道 = 泳道们.find((项) => 项.末 <= 片段.起)
    if (道) {
      道.片段.push(片段)
      道.末 = Math.max(道.末, 片段.止)
    } else {
      泳道们.push({ 末: 片段.止, 片段: [片段] })
    }
  }

  const 工具区间 = 片段们
    .filter((片段) => 片段.类型 === '工具')
    .map((片段) => ({ 起: 片段.起, 止: 片段.止 }))
  const 事件 = 工具区间.flatMap((区间) => [
    { 时刻: 区间.起, 增量: 1 },
    { 时刻: 区间.止, 增量: -1 }
  ])
  事件.sort((左, 右) => 左.时刻 - 右.时刻 || 左.增量 - 右.增量)
  let 当前 = 0
  let 并发数 = 0
  for (const 项 of 事件) {
    当前 += 项.增量
    并发数 = Math.max(并发数, 当前)
  }

  return {
    总时长,
    泳道: 泳道们.map((项, 序) => ({ 序号: 序 + 1, 片段: 项.片段 })),
    并发数,
    有并行: 并发数 >= 2
  }
}

/** 按模型步骤切阶段：模型步骤是阶段头，后续工具步骤归入该阶段 */
export function 分组轨迹阶段(轨迹?: 执行轨迹 | null): 执行轨迹阶段[] {
  if (!轨迹?.步骤.length) return []
  const 阶段: 执行轨迹阶段[] = []
  let 当前: 执行轨迹阶段 = { 模型: null, 工具: [] }
  for (const 步骤 of [...轨迹.步骤].sort((左, 右) => 左.序号 - 右.序号)) {
    if (是模型步骤(步骤)) {
      if (当前.模型 || 当前.工具.length) 阶段.push(当前)
      当前 = { 模型: 步骤, 工具: [] }
    } else {
      当前.工具.push(步骤)
    }
  }
  if (当前.模型 || 当前.工具.length) 阶段.push(当前)
  return 阶段
}

/** 分叉点：新会话最多复制到这条消息，工具批次会一起带上兄弟结果 */
export interface 轨迹分叉点 {
  消息id: string
  步骤id: string
  类型: '模型' | '工具'
  步骤序号: number
  工具结果数: number
}

export type 轨迹分叉解析 =
  | { ok: true; 分叉点: 轨迹分叉点 }
  | { ok: false; 原因: string }

/**
 * 把“从某一步分叉”落到具体消息边界。消息必须按落库顺序传入。
 *
 * 不能只按工具步骤截断：一个助手消息可能同时发起多个工具调用，
 * 只带其中一条结果会让新会话留下不完整的 tool_calls。这里要么把整批
 * 工具结果带全，要么明确拒绝分叉，绝不复制半截上下文。
 */
export function 解析轨迹分叉点(
  轨迹: 执行轨迹 | null,
  步骤id: string,
  消息们: 消息[]
): 轨迹分叉解析 {
  if (!轨迹?.步骤.length) return { ok: false, 原因: '这条运行轨迹不存在或已经丢失' }
  const 步骤们 = [...轨迹.步骤].sort(
    (左, 右) => 左.序号 - 右.序号 || (左.开始 || 0) - (右.开始 || 0)
  )
  const 步骤序 = 步骤们.findIndex((步骤) => 步骤.id === 步骤id)
  if (步骤序 < 0) return { ok: false, 原因: '这一步已经不在轨迹里' }
  const 目标 = 步骤们[步骤序]
  if (目标.状态 === '运行') return { ok: false, 原因: '这一步还在运行，完成后才能分叉' }

  const 运行消息 = 消息们.filter((消息) => 消息.runId === 轨迹.id)
  if (!运行消息.length) return { ok: false, 原因: '这轮消息没有运行 id，无法精确定位分叉点' }
  const 助手们 = 运行消息.filter((消息) => 消息.role === 'assistant')
  const 找结果 = (调用ids: string[]) =>
    运行消息.filter((消息) => 消息.role === 'tool' && 消息.toolCallId && 调用ids.includes(消息.toolCallId))

  const 建分叉点 = (边界消息: 消息, 类型: '模型' | '工具', 工具结果数: number): 轨迹分叉解析 => ({
    ok: true,
    分叉点: { 消息id: 边界消息.id, 步骤id: 目标.id, 类型, 步骤序号: 步骤序 + 1, 工具结果数 }
  })

  if (是模型步骤(目标)) {
    const 模型们 = 步骤们.filter(是模型步骤)
    const 模型序 = 模型们.findIndex((步骤) => 步骤.id === 目标.id)
    const 助手 = 助手们[模型序]
    if (!助手) return { ok: false, 原因: '找不到这一步对应的模型消息' }
    const 调用ids = (助手.toolCalls || []).map((调用) => 调用.id).filter(Boolean)
    if (!调用ids.length) return 建分叉点(助手, '模型', 0)
    const 结果们 = 找结果(调用ids)
    if (结果们.length < 调用ids.length) {
      return { ok: false, 原因: '这一步的工具结果尚未全部落库，完成后才能分叉' }
    }
    return 建分叉点(结果们[结果们.length - 1], '模型', 结果们.length)
  }

  if (!目标.调用id) return { ok: false, 原因: '这个旧步骤没有调用 id，无法精确定位分叉点' }
  const 发起助手 = 助手们.find((消息) =>
    (消息.toolCalls || []).some((调用) => 调用.id === 目标.调用id)
  )
  if (!发起助手) {
    const 结果 = 找结果([目标.调用id])[0]
    if (!结果) return { ok: false, 原因: '这一步的工具结果尚未落库，完成后才能分叉' }
    return 建分叉点(结果, '工具', 1)
  }

  const 调用ids = (发起助手.toolCalls || []).map((调用) => 调用.id).filter(Boolean)
  const 结果们 = 找结果(调用ids)
  if (结果们.length < 调用ids.length) {
    return { ok: false, 原因: '这一步所在工具批次还没有全部返回，完成后才能分叉' }
  }
  return 建分叉点(结果们[结果们.length - 1], '工具', 结果们.length)
}

/** 用工具调用 id 精确索引；同一个 callId 只保留最新一条，避免重试记录串位 */
export function 索引轨迹工具(轨迹?: 执行轨迹 | null): Map<string, 执行轨迹步骤> {
  const 索引 = new Map<string, 执行轨迹步骤>()
  if (!轨迹) return 索引
  for (const 步骤 of 轨迹.步骤) {
    if (!步骤.调用id || 是模型步骤(步骤)) continue
    索引.set(步骤.调用id, 步骤)
  }
  return 索引
}

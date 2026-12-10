/**
 * 对话执行过程聚合：把同一轮里被拆成多条 assistant / tool 消息的工具调用、
 * 思考与过程说明，收成一条可折叠的执行过程；最终回答仍作为普通消息保留。
 *
 * 这里只做纯数据整理，不依赖 React，方便单元测试和渲染层复用。
 */
import type { 对话渲染项, 消息, 过程步骤, 工具调用请求 } from './类型'

export interface 过程聚合选项 {
  显示工具: boolean
  显示思考: boolean
}

function 取时间(值?: number | null): number | undefined {
  return typeof 值 === 'number' && Number.isFinite(值) && 值 > 0 ? 值 : undefined
}

/** 把 JSON 参数/结果排成可读的多行；不是 JSON 时原样保留。 */
export function 美化过程文本(文本: string): string {
  const 原文 = String(文本 ?? '')
  const 去空白 = 原文.trim()
  if (!去空白) return ''
  if ((去空白.startsWith('{') && 去空白.endsWith('}')) || (去空白.startsWith('[') && 去空白.endsWith(']'))) {
    try {
      return JSON.stringify(JSON.parse(去空白), null, 2)
    } catch {
      // 命令输出、半截 JSON 等保持原样，不能因为格式化失败丢内容
    }
  }
  return 原文
}

function 建工具步骤(调用: 工具调用请求, 结果: 消息 | undefined, 开始?: number): 过程步骤 {
  const 文本 = String(结果?.content ?? '')
  const 未执行 = !结果 || 文本.startsWith('⛔')
  return {
    类型: '工具',
    id: 调用.id,
    调用,
    结果: 文本,
    状态: 未执行 ? '未执行' : '完成',
    开始,
    结束: 取时间(结果?.createdAt)
  }
}

/** 一轮里真正作为最终回答的消息：最后一条不带工具调用、且有正文的 assistant。 */
function 找最终回答(助手们: 消息[]): 消息 | undefined {
  for (let 序 = 助手们.length - 1; 序 >= 0; 序 -= 1) {
    const 项 = 助手们[序]
    if (!项.toolCalls?.length && String(项.content || '').trim()) return 项
  }
  return undefined
}

function 整理一轮(轮: 消息[], 结果索引: Map<string, 消息>, 选项: 过程聚合选项): 对话渲染项[] {
  const 输出: 对话渲染项[] = []
  const 用户们 = 轮.filter((项) => 项.role === 'user')
  for (const 用户 of 用户们) 输出.push({ 类型: '消息', id: 用户.id, 消息: 用户 })

  const 助手们 = 轮.filter((项) => 项.role === 'assistant')
  if (!助手们.length) return 输出

  const 答案 = 找最终回答(助手们)
  const 运行id = 轮.find((项) => 项.runId)?.runId
  const 步骤: 过程步骤[] = []
  let 开始: number | undefined
  let 结束: number | undefined
  let 有未执行 = false

  for (const 项 of 助手们) {
    const 时间 = 取时间(项.createdAt)
    if (时间 !== undefined) {
      开始 = 开始 === undefined ? 时间 : Math.min(开始, 时间)
      结束 = 结束 === undefined ? 时间 : Math.max(结束, 时间)
    }

    if (选项.显示思考 && 项.reasoning?.trim()) {
      步骤.push({ 类型: '思考', id: `${项.id}_思考`, 文本: 项.reasoning.trim() })
    }

    if (答案?.id !== 项.id && String(项.content || '').trim()) {
      步骤.push({ 类型: '说明', id: `${项.id}_说明`, 文本: String(项.content).trim() })
    }

    if (选项.显示工具 && 项.toolCalls?.length) {
      for (const 调用 of 项.toolCalls) {
        const 工具步骤 = 建工具步骤(调用, 结果索引.get(调用.id), 时间)
        if (工具步骤.类型 === '工具') {
          if (工具步骤.状态 === '未执行') 有未执行 = true
          const 工具结束 = 取时间(工具步骤.结束)
          if (工具结束 !== undefined) 结束 = 结束 === undefined ? 工具结束 : Math.max(结束, 工具结束)
        }
        步骤.push(工具步骤)
      }
    }
  }

  if (步骤.length) {
    const id = `过程_${助手们[0].id}`
    输出.push({
      类型: '过程组',
      id,
      过程: {
        id,
        步骤,
        状态: 有未执行 ? '失败' : '完成',
        开始,
        结束,
        ...(运行id ? { 运行id } : {})
      }
    })
  }

  // 最终回答的 reasoning 已收进过程组，正文消息不再重复展示思考
  if (答案) 输出.push({ 类型: '消息', id: 答案.id, 消息: { ...答案, reasoning: '' } })
  return 输出
}

/** 按用户消息切轮，输出可直接渲染的对话项。 */
export function 构建对话渲染项(消息们: 消息[], 选项: 过程聚合选项): 对话渲染项[] {
  const 结果索引 = new Map<string, 消息>()
  for (const 项 of 消息们) {
    if (项.role === 'tool' && 项.toolCallId) 结果索引.set(项.toolCallId, 项)
  }

  const 输出: 对话渲染项[] = []
  let 轮: 消息[] = []
  for (const 项 of 消息们) {
    if (项.role === 'user') {
      if (轮.length) 输出.push(...整理一轮(轮, 结果索引, 选项))
      轮 = [项]
    } else {
      轮.push(项)
    }
  }
  if (轮.length) 输出.push(...整理一轮(轮, 结果索引, 选项))
  return 输出
}

/** 过程卡头部显示的“步数”只数工具调用，不把思考和说明算进去。 */
export function 过程工具数(过程: { 步骤: 过程步骤[] }): number {
  return 过程.步骤.filter((项) => 项.类型 === '工具').length
}

/** 过程耗时：从第一条步骤消息到最后一条工具结果。 */
export function 过程耗时毫秒(过程: { 开始?: number; 结束?: number }): number {
  const 开始 = 取时间(过程.开始)
  const 结束 = 取时间(过程.结束)
  return 开始 !== undefined && 结束 !== undefined && 结束 >= 开始 ? 结束 - 开始 : 0
}

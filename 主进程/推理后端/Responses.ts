import type http from 'node:http'
import { randomUUID } from 'node:crypto'
import { 读取设置 } from '../数据层/设置仓库'
import { 流式对话, type 消息负载 } from '../模型/客户端'
import { 提交, 记录首token样本, 队列已满错误 } from './并发'
import { 组装设置 } from './模型解析'

/**
 * OpenAI Responses API 兼容层。
 *
 * codex 0.172.0 起只支持 wire_api="responses"（/v1/responses），不再支持 chat。
 * 这里把 Responses 请求（input items + function tools）翻译成神识现有的
 * 流式对话（Chat 原语：content / reasoning / tool_call），再把结果转回
 * Responses SSE 事件流。契约依据 Open Responses 规范与 codex 实测捕获：
 *   - 输入项：message / function_call / function_call_output / reasoning
 *   - 输出项：message(output_text) / function_call(call_id,name,arguments)
 *   - 流事件：response.created → output_item.added → content_part.added →
 *     output_text.delta → output_text.done → content_part.done →
 *     output_item.done → response.completed（终止事件，[DONE] 可选）
 * 不另起推理引擎，复用 流式对话，保证与 Chat 接口同一模型通道与用量口径。
 */

function 写JSON(响应: http.ServerResponse, 状态: number, 体: unknown): void {
  响应.writeHead(状态, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  响应.end(JSON.stringify(体))
}

function 唯一id(前缀: string): string {
  return 前缀 + randomUUID().replace(/-/g, '')
}

/** 工具调用请求.arguments 已是 JSON 字符串；直接用，避免二次 stringify 导致 codex 解析失败。 */
function 规范参数(原始: unknown): string {
  if (typeof 原始 === 'string') return 原始.trim() ? 原始 : '{}'
  if (原始 == null) return '{}'
  return JSON.stringify(原始)
}

function 映射角色(角色: unknown): 消息负载['role'] {
  const r = String(角色 || '')
  if (r === 'developer' || r === 'system') return 'system'
  if (r === 'assistant') return 'assistant'
  if (r === 'tool') return 'tool'
  return 'user'
}

/** content 可能是字符串，或 [{type:input_text/output_text/text, text}] 数组 */
function 提取文本(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((段) => {
        const s = 段 as Record<string, unknown>
        if (typeof s.text === 'string') return s.text
        return ''
      })
      .join('')
  }
  if (content == null) return ''
  return JSON.stringify(content)
}

/** function_call_output.output 可能是字符串或结构化内容 */
function 字符串化输出(output: unknown): string {
  if (typeof output === 'string') return output
  if (Array.isArray(output)) return 提取文本(output)
  if (output == null) return ''
  return JSON.stringify(output)
}

/** Responses input items → Chat messages。连续 function_call 合并为一条 assistant.tool_calls。 */
export function 转输入(input: unknown, instructions?: string): 消息负载[] {
  const 消息: 消息负载[] = []
  if (instructions && instructions.trim()) 消息.push({ role: 'system', content: instructions })
  if (typeof input === 'string') {
    if (input.trim()) 消息.push({ role: 'user', content: input })
    return 消息
  }
  const 项列表 = Array.isArray(input) ? input : []
  let 工具缓冲: NonNullable<消息负载['tool_calls']> = []
  const 冲刷 = (): void => {
    if (工具缓冲.length) {
      消息.push({ role: 'assistant', content: null, tool_calls: 工具缓冲 })
      工具缓冲 = []
    }
  }
  for (const 项 of 项列表) {
    const it = (项 || {}) as Record<string, unknown>
    const type = String(it.type || '')
    if (type === 'function_call') {
      工具缓冲.push({
        id: String(it.call_id || it.id || 唯一id('call_')),
        type: 'function',
        function: { name: String(it.name || ''), arguments: String(it.arguments ?? '{}') }
      })
      continue
    }
    冲刷()
    if (type === 'function_call_output') {
      消息.push({ role: 'tool', tool_call_id: String(it.call_id || ''), content: 字符串化输出(it.output) })
    } else if (type === 'message') {
      消息.push({ role: 映射角色(it.role), content: 提取文本(it.content) })
    }
    // reasoning 等其它项：本地模型会重新生成思考，跳过以避免污染上下文
  }
  冲刷()
  return 消息
}

/** Responses tools → Chat tools。托管工具（namespace/web_search）本地模型不支持，B1 跳过。 */
export function 转工具(tools: unknown): unknown[] {
  if (!Array.isArray(tools)) return []
  const 出: unknown[] = []
  for (const 项 of tools) {
    const t = (项 || {}) as Record<string, unknown>
    if (t.type === 'function' && t.name) {
      出.push({
        type: 'function',
        function: {
          name: String(t.name),
          description: String(t.description || ''),
          parameters: t.parameters || { type: 'object', properties: {} }
        }
      })
    }
  }
  return 出
}

interface 输出消息项 {
  id: string
  output_index: number
  text: string
}

export async function 处理Responses(
  请求: http.IncomingMessage,
  响应: http.ServerResponse,
  体: Record<string, unknown>
): Promise<void> {
  const 设置 = 读取设置()
  const 模型名 = String(体.model || 设置.model || '').trim()
  const instructions = typeof 体.instructions === 'string' ? 体.instructions : undefined
  const 消息 = 转输入(体.input, instructions)
  if (消息.length === 0) {
    写JSON(响应, 400, { error: { message: 'input 不能为空', type: 'invalid_request_error' } })
    return
  }
  const 工具 = 转工具(体.tools)
  const 是否流式 = 体.stream !== false
  const 响应id = 唯一id('resp_')
  const 外部信号 = new AbortController()
  请求.on('close', () => {
    if (!响应.writableEnded) 外部信号.abort()
  })

  try {
    await 提交(async (信号) => {
      const 本次设置 = 组装设置(设置, 模型名)
      const 开始 = Date.now()
      let 首token毫秒 = 0
      let 输出字数 = 0
      let 用量 = { input_tokens: 0, output_tokens: 0, total_tokens: 0 }

      // 非流式：累积后一次性返回 response 对象
      if (!是否流式) {
        let 正文 = ''
        const 输出项: Record<string, unknown>[] = []
        const 调用项: Record<string, unknown>[] = []
        for await (const 事件 of 流式对话(本次设置, 消息, 工具, 信号)) {
          if (事件.type === 'content') {
            正文 += 事件.text
            输出字数 += 事件.text.length
            if (!首token毫秒) 首token毫秒 = Date.now() - 开始
          } else if (事件.type === 'tool_call') {
            for (const 调 of 事件.calls) {
              调用项.push({
                id: 唯一id('fc_'),
                type: 'function_call',
                status: 'completed',
                call_id: 调.id || 唯一id('call_'),
                name: 调.name,
                arguments: 规范参数(调.arguments)
              })
            }
          } else if (事件.type === 'usage' && 事件.usage && !事件.partial) {
            用量 = {
              input_tokens: 事件.usage.promptTokens || 0,
              output_tokens: 事件.usage.completionTokens || 0,
              total_tokens: 事件.usage.totalTokens || 0
            }
          }
        }
        if (正文) {
          输出项.push({
            id: 唯一id('msg_'),
            type: 'message',
            status: 'completed',
            role: 'assistant',
            content: [{ type: 'output_text', annotations: [], text: 正文 }]
          })
        }
        输出项.push(...调用项)
        if (首token毫秒) 记录首token样本(首token毫秒, 输出字数 / Math.max(0.001, (Date.now() - 开始) / 1000))
        写JSON(响应, 200, {
          id: 响应id,
          object: 'response',
          status: 'completed',
          model: 本次设置.model,
          output: 输出项,
          usage: 用量
        })
        return
      }

      // 流式 SSE
      响应.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      })
      let 序号 = 0
      const 发送 = (type: string, 载荷: Record<string, unknown>): void => {
        const 事件 = { type, sequence_number: 序号++, ...载荷 }
        响应.write(`event: ${type}\ndata: ${JSON.stringify(事件)}\n\n`)
      }
      const 输出项: Record<string, unknown>[] = []
      let 当前消息: 输出消息项 | null = null

      const 开消息 = (): void => {
        const id = 唯一id('msg_')
        const output_index = 输出项.length
        当前消息 = { id, output_index, text: '' }
        发送('response.output_item.added', {
          output_index,
          item: { id, type: 'message', status: 'in_progress', role: 'assistant', content: [] }
        })
        发送('response.content_part.added', {
          item_id: id,
          output_index,
          content_index: 0,
          part: { type: 'output_text', annotations: [], text: '' }
        })
      }
      const 关消息 = (): void => {
        if (!当前消息) return
        const m = 当前消息
        发送('response.output_text.done', { item_id: m.id, output_index: m.output_index, content_index: 0, text: m.text })
        发送('response.content_part.done', {
          item_id: m.id,
          output_index: m.output_index,
          content_index: 0,
          part: { type: 'output_text', annotations: [], text: m.text }
        })
        const item = {
          id: m.id,
          type: 'message',
          status: 'completed',
          role: 'assistant',
          content: [{ type: 'output_text', annotations: [], text: m.text }]
        }
        发送('response.output_item.done', { output_index: m.output_index, item })
        输出项.push(item)
        当前消息 = null
      }

      发送('response.created', {
        response: { id: 响应id, object: 'response', status: 'in_progress', model: 本次设置.model, output: [] }
      })

      for await (const 事件 of 流式对话(本次设置, 消息, 工具, 信号)) {
        if (事件.type === 'content') {
          if (!首token毫秒) 首token毫秒 = Date.now() - 开始
          输出字数 += 事件.text.length
          if (!当前消息) 开消息()
          当前消息!.text += 事件.text
          发送('response.output_text.delta', {
            item_id: 当前消息!.id,
            output_index: 当前消息!.output_index,
            content_index: 0,
            delta: 事件.text
          })
        } else if (事件.type === 'tool_call') {
          关消息()
          for (const 调 of 事件.calls) {
            const id = 唯一id('fc_')
            const output_index = 输出项.length
            const call_id = 调.id || 唯一id('call_')
            const args = 规范参数(调.arguments)
            发送('response.output_item.added', {
              output_index,
              item: { id, type: 'function_call', status: 'in_progress', call_id, name: 调.name, arguments: '' }
            })
            发送('response.function_call_arguments.delta', { item_id: id, output_index, delta: args })
            发送('response.function_call_arguments.done', { item_id: id, output_index, name: 调.name, arguments: args })
            const item = { id, type: 'function_call', status: 'completed', call_id, name: 调.name, arguments: args }
            发送('response.output_item.done', { output_index, item })
            输出项.push(item)
          }
        } else if (事件.type === 'usage' && 事件.usage && !事件.partial) {
          用量 = {
            input_tokens: 事件.usage.promptTokens || 0,
            output_tokens: 事件.usage.completionTokens || 0,
            total_tokens: 事件.usage.totalTokens || 0
          }
        }
        // reasoning：B1 暂以最小契约输出正文与工具项；思考摘要项后续按需补充
      }
      关消息()
      if (首token毫秒) 记录首token样本(首token毫秒, 输出字数 / Math.max(0.001, (Date.now() - 开始) / 1000))
      发送('response.completed', {
        response: { id: 响应id, object: 'response', status: 'completed', model: 本次设置.model, output: 输出项, usage: 用量 }
      })
      响应.write('data: [DONE]\n\n')
      响应.end()
    }, 外部信号.signal)
  } catch (错误) {
    const 是满 = 错误 instanceof 队列已满错误
    const 文案 = 错误 instanceof Error ? 错误.message : String(错误)
    if (!响应.headersSent) {
      写JSON(响应, 是满 ? 429 : 500, { error: { message: 文案, type: 是满 ? 'rate_limit_error' : 'server_error' } })
    } else if (!响应.writableEnded) {
      响应.write(
        `event: response.failed\ndata: ${JSON.stringify({
          type: 'response.failed',
          sequence_number: 0,
          response: { id: 响应id, object: 'response', status: 'failed', error: { message: 文案, code: 'server_error' } }
        })}\n\n`
      )
      响应.end()
    }
  }
}

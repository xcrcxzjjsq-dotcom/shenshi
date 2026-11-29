import type http from 'node:http'
import { randomUUID } from 'node:crypto'
import { 读取设置 } from '../数据层/设置仓库'
import { 流式对话, type 消息负载 } from '../模型/客户端'
import { 提交, 记录首token样本, 队列已满错误 } from './并发'
import { 组装设置 } from './模型解析'

/**
 * Anthropic Messages API 兼容层（阶段 2 · B5）。
 *
 * Claude Code 2.x 走 Anthropic Messages API（POST /v1/messages?beta=true，x-api-key /
 * anthropic-version 头）。这里把 Anthropic 请求（system 块 + messages 含 text/tool_use/
 * tool_result + tools.input_schema）翻译成神识现有 流式对话（content/reasoning/tool_call），
 * 再把结果转回 Anthropic content blocks（text / tool_use）与 SSE 事件流：
 *   message_start → content_block_start → content_block_delta(text_delta/input_json_delta)
 *   → content_block_stop → message_delta(stop_reason) → message_stop。
 * 契约依据 Claude Code 2.1.332 实测捕获（docs/audit/poc-b5-capture.js）。
 * 不另起推理引擎，复用 流式对话，与 Chat/Responses 同一模型通道与用量口径。
 */

function 写JSON(响应: http.ServerResponse, 状态: number, 体: unknown): void {
  响应.writeHead(状态, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  响应.end(JSON.stringify(体))
}

function 唯一id(前缀: string): string {
  return 前缀 + randomUUID().replace(/-/g, '')
}

function 规范参数(原始: unknown): string {
  if (typeof 原始 === 'string') return 原始.trim() ? 原始 : '{}'
  if (原始 == null) return '{}'
  return JSON.stringify(原始)
}

/** Anthropic content（字符串或 [{type:text,text}] 块数组）→ 纯文本 */
function 提取文本(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((段) => {
        const s = (段 || {}) as Record<string, unknown>
        if (s.type === 'text' && typeof s.text === 'string') return s.text
        if (typeof s.text === 'string') return s.text
        return ''
      })
      .join('')
  }
  if (content == null) return ''
  return JSON.stringify(content)
}

function 字符串化输出(output: unknown): string {
  if (typeof output === 'string') return output
  if (Array.isArray(output)) return 提取文本(output)
  if (output == null) return ''
  return JSON.stringify(output)
}

/** Anthropic system + messages → Chat messages。tool_use→assistant.tool_calls，tool_result→tool 消息。 */
export function 转Anthropic输入(system: unknown, messages: unknown): 消息负载[] {
  const 消息: 消息负载[] = []
  const 系统文本 = 提取文本(system)
  if (系统文本.trim()) 消息.push({ role: 'system', content: 系统文本 })
  const 列表 = Array.isArray(messages) ? messages : []
  for (const 项 of 列表) {
    const m = (项 || {}) as Record<string, unknown>
    const role = String(m.role || 'user')
    const content = m.content
    if (role === 'system') {
      const t = 提取文本(content)
      if (t.trim()) 消息.push({ role: 'system', content: t })
      continue
    }
    if (typeof content === 'string') {
      if (content.trim()) 消息.push({ role: role === 'assistant' ? 'assistant' : 'user', content })
      continue
    }
    const 块 = Array.isArray(content) ? content : []
    let 文本 = ''
    const 工具调用: NonNullable<消息负载['tool_calls']> = []
    const 工具结果: Array<{ id: string; content: string }> = []
    for (const 段 of 块) {
      const b = (段 || {}) as Record<string, unknown>
      const type = String(b.type || '')
      if (type === 'text') 文本 += String(b.text || '')
      else if (type === 'tool_use') {
        工具调用.push({
          id: String(b.id || 唯一id('call_')),
          type: 'function',
          function: { name: String(b.name || ''), arguments: 规范参数(b.input) }
        })
      } else if (type === 'tool_result') {
        工具结果.push({ id: String(b.tool_use_id || ''), content: 字符串化输出(b.content) })
      }
    }
    if (role === 'assistant') {
      消息.push({ role: 'assistant', content: 文本 || null, ...(工具调用.length ? { tool_calls: 工具调用 } : {}) })
    } else {
      for (const r of 工具结果) 消息.push({ role: 'tool', tool_call_id: r.id, content: r.content })
      if (文本.trim()) 消息.push({ role: 'user', content: 文本 })
    }
  }
  return 消息
}

/** Anthropic tools（input_schema）→ Chat tools（parameters） */
export function 转Anthropic工具(tools: unknown): unknown[] {
  if (!Array.isArray(tools)) return []
  const 出: unknown[] = []
  for (const 项 of tools) {
    const t = (项 || {}) as Record<string, unknown>
    if (t.name) {
      出.push({
        type: 'function',
        function: {
          name: String(t.name),
          description: String(t.description || ''),
          parameters: t.input_schema || { type: 'object', properties: {} }
        }
      })
    }
  }
  return 出
}

export async function 处理Messages(
  请求: http.IncomingMessage,
  响应: http.ServerResponse,
  体: Record<string, unknown>
): Promise<void> {
  const 设置 = 读取设置()
  const 模型名 = String(体.model || 设置.model || '').trim()
  const 消息 = 转Anthropic输入(体.system, 体.messages)
  if (消息.length === 0) {
    写JSON(响应, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'messages 不能为空' } })
    return
  }
  const 工具 = 转Anthropic工具(体.tools)
  const 是否流式 = 体.stream === true
  const 消息id = 唯一id('msg_')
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
      let 用量 = { input_tokens: 0, output_tokens: 0 }

      // 非流式：累积 content blocks 一次性返回 message
      if (!是否流式) {
        let 正文 = ''
        const 工具块: Record<string, unknown>[] = []
        for await (const 事件 of 流式对话(本次设置, 消息, 工具, 信号)) {
          if (事件.type === 'content') {
            正文 += 事件.text
            输出字数 += 事件.text.length
            if (!首token毫秒) 首token毫秒 = Date.now() - 开始
          } else if (事件.type === 'tool_call') {
            for (const 调 of 事件.calls) {
              let input: unknown = {}
              try { input = JSON.parse(规范参数(调.arguments)) } catch { input = {} }
              工具块.push({ type: 'tool_use', id: 调.id || 唯一id('toolu_'), name: 调.name, input })
            }
          } else if (事件.type === 'usage' && 事件.usage && !事件.partial) {
            用量 = { input_tokens: 事件.usage.promptTokens || 0, output_tokens: 事件.usage.completionTokens || 0 }
          }
        }
        const content: Record<string, unknown>[] = []
        if (正文) content.push({ type: 'text', text: 正文 })
        content.push(...工具块)
        if (首token毫秒) 记录首token样本(首token毫秒, 输出字数 / Math.max(0.001, (Date.now() - 开始) / 1000))
        写JSON(响应, 200, {
          id: 消息id,
          type: 'message',
          role: 'assistant',
          model: 本次设置.model,
          content,
          stop_reason: 工具块.length ? 'tool_use' : 'end_turn',
          stop_sequence: null,
          usage: 用量
        })
        return
      }

      // 流式 SSE（Anthropic 事件序列）
      响应.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      })
      const 发送 = (event: string, data: Record<string, unknown>): void => {
        响应.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`)
      }
      let 块序号 = 0
      let 文本块开 = false
      let 有工具 = false

      发送('message_start', {
        message: { id: 消息id, type: 'message', role: 'assistant', model: 本次设置.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } }
      })

      const 开文本块 = (): void => {
        if (文本块开) return
        文本块开 = true
        发送('content_block_start', { index: 块序号, content_block: { type: 'text', text: '' } })
      }
      const 关文本块 = (): void => {
        if (!文本块开) return
        文本块开 = false
        发送('content_block_stop', { index: 块序号 })
        块序号 += 1
      }

      for await (const 事件 of 流式对话(本次设置, 消息, 工具, 信号)) {
        if (事件.type === 'content') {
          if (!首token毫秒) 首token毫秒 = Date.now() - 开始
          输出字数 += 事件.text.length
          开文本块()
          发送('content_block_delta', { index: 块序号, delta: { type: 'text_delta', text: 事件.text } })
        } else if (事件.type === 'tool_call') {
          关文本块()
          for (const 调 of 事件.calls) {
            有工具 = true
            const id = 调.id || 唯一id('toolu_')
            const args = 规范参数(调.arguments)
            发送('content_block_start', { index: 块序号, content_block: { type: 'tool_use', id, name: 调.name, input: {} } })
            发送('content_block_delta', { index: 块序号, delta: { type: 'input_json_delta', partial_json: args } })
            发送('content_block_stop', { index: 块序号 })
            块序号 += 1
          }
        } else if (事件.type === 'usage' && 事件.usage && !事件.partial) {
          用量 = { input_tokens: 事件.usage.promptTokens || 0, output_tokens: 事件.usage.completionTokens || 0 }
        }
      }
      关文本块()
      if (首token毫秒) 记录首token样本(首token毫秒, 输出字数 / Math.max(0.001, (Date.now() - 开始) / 1000))
      发送('message_delta', { delta: { stop_reason: 有工具 ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 用量.output_tokens } })
      发送('message_stop', {})
      响应.end()
    }, 外部信号.signal)
  } catch (错误) {
    const 是满 = 错误 instanceof 队列已满错误
    const 文案 = 错误 instanceof Error ? 错误.message : String(错误)
    if (!响应.headersSent) {
      写JSON(响应, 是满 ? 429 : 500, { type: 'error', error: { type: 是满 ? 'rate_limit_error' : 'api_error', message: 文案 } })
    } else if (!响应.writableEnded) {
      响应.write(`event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'api_error', message: 文案 } })}\n\n`)
      响应.end()
    }
  }
}
import crypto from 'node:crypto'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { 应用设置 } from '../../共享/类型'
import type { 兼容服务状态 as 兼容服务状态类型 } from '../../共享/推理'
import { 读取设置 } from '../数据层/设置仓库'
import { 请求确认 } from '../确认管理'
import { 令牌授权通过, type 鉴权请求头 } from '../../共享/推理鉴权'
import { 读取模型库 } from '../数据层/模型配置仓库'
import { 流式对话, type 消息负载 } from '../模型/客户端'
import { 读取并发统计, 清空队列, 设置队列配置, 提交, 记录首token样本, 队列已满错误 } from './并发'
import { MCP工具定义, MCP调用工具 } from './MCP'
import { 组装设置 } from './模型解析'
import { 处理Responses } from './Responses'
import { 处理Messages } from './Messages'

let 服务器: http.Server | null = null
let 实际端口 = 0
let 启动错误 = ''
let 正在启动 = false

function 写响应(响应: http.ServerResponse, 状态: number, 体: unknown, 头: Record<string, string> = {}): void {
  响应.writeHead(状态, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...头
  })
  响应.end(JSON.stringify(体))
}

async function 读请求体(请求: http.IncomingMessage, 上限 = 8 * 1024 * 1024): Promise<Record<string, unknown>> {
  return new Promise((解决, 拒绝) => {
    let 累计 = 0
    const 块: Buffer[] = []
    请求.on('data', (数据: Buffer) => {
      累计 += 数据.length
      if (累计 > 上限) {
        拒绝(new Error('请求体过大'))
        请求.destroy()
        return
      }
      块.push(数据)
    })
    请求.on('end', () => {
      try {
        解决(JSON.parse(Buffer.concat(块).toString('utf8') || '{}'))
      } catch {
        拒绝(new Error('请求体不是合法 JSON'))
      }
    })
    请求.on('error', () => 拒绝(new Error('读取请求体失败')))
  })
}

/** 兼容接口一律要求令牌：空令牌不再代表「免鉴权」，读设置时已保证令牌存在 */
function 授权通过(请求: http.IncomingMessage, 令牌: string): boolean {
  return 令牌授权通过(请求.headers as 鉴权请求头, 令牌)
}

interface 请求消息 {
  role?: string
  content?: unknown
  tool_calls?: unknown
  tool_call_id?: string
  name?: string
}

function 转消息(输入: 请求消息[]): 消息负载[] {
  return 输入.map((项) => ({
    role: (['system', 'user', 'assistant', 'tool'].includes(String(项.role)) ? 项.role : 'user') as 消息负载['role'],
    content: (项.content ?? '') as 消息负载['content'],
    tool_calls: 项.tool_calls as 消息负载['tool_calls'],
    tool_call_id: 项.tool_call_id,
    name: 项.name
  }))
}

async function 处理对话(请求: http.IncomingMessage, 响应: http.ServerResponse, 体: Record<string, unknown>): Promise<void> {
  const 设置 = 读取设置()
  const 模型名 = String(体.model || 设置.model || '').trim()
  const 消息 = 转消息((体.messages as 请求消息[]) || [])
  if (消息.length === 0) {
    写响应(响应, 400, { error: { message: 'messages 不能为空' } })
    return
  }
  const 是否流式 = 体.stream !== false
  const 工具 = Array.isArray(体.tools) ? (体.tools as unknown[]) : []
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
      let 已完成 = false

      if (!是否流式) {
        let 正文 = ''
        let 思考 = ''
        const 调用: unknown[] = []
        for await (const 事件 of 流式对话(本次设置, 消息, 工具, 信号)) {
          if (事件.type === 'content') {
            正文 += 事件.text
            输出字数 += 事件.text.length
            if (!首token毫秒) 首token毫秒 = Date.now() - 开始
          } else if (事件.type === 'reasoning') {
            思考 += 事件.text
            if (!首token毫秒) 首token毫秒 = Date.now() - 开始
          } else if (事件.type === 'tool_call') {
            调用.push(...事件.calls.map((项) => ({ id: `call_${项.id || Math.random().toString(36).slice(2)}`, type: 'function', function: { name: 项.name, arguments: JSON.stringify(项.arguments || {}) } })))
          }
        }
        if (首token毫秒) 记录首token样本(首token毫秒, 输出字数 / Math.max(0.001, (Date.now() - 开始) / 1000))
        已完成 = true
        写响应(响应, 200, {
          id: `chatcmpl-${Date.now()}`,
          object: 'chat.completion',
          model: 本次设置.model,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 正文, reasoning_content: 思考 || undefined, tool_calls: 调用.length ? 调用 : undefined },
              finish_reason: 调用.length ? 'tool_calls' : 'stop'
            }
          ],
          usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
        })
        return
      }

      响应.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      })
      const 编号 = `chatcmpl-${Date.now()}`
      const 发送 = (增量: Record<string, unknown>, 结束原因: string | null = null) => {
        响应.write(
          `data: ${JSON.stringify({
            id: 编号,
            object: 'chat.completion.chunk',
            created: Math.floor(Date.now() / 1000),
            model: 本次设置.model,
            choices: [{ index: 0, delta: 增量, finish_reason: 结束原因 }]
          })}\n\n`
        )
      }
      发送({ role: 'assistant' })

      for await (const 事件 of 流式对话(本次设置, 消息, 工具, 信号)) {
        if (事件.type === 'content') {
          if (!首token毫秒) 首token毫秒 = Date.now() - 开始
          输出字数 += 事件.text.length
          发送({ content: 事件.text })
        } else if (事件.type === 'reasoning') {
          if (!首token毫秒) 首token毫秒 = Date.now() - 开始
          发送({ reasoning_content: 事件.text })
        } else if (事件.type === 'tool_call') {
          发送({
            tool_calls: 事件.calls.map((项, 序号) => ({
              index: 序号,
              id: `call_${项.id || Math.random().toString(36).slice(2)}`,
              type: 'function',
              function: { name: 项.name, arguments: JSON.stringify(项.arguments || {}) }
            }))
          })
        } else if (事件.type === 'usage' && 事件.usage) {
          发送({}, null)
        }
      }
      if (首token毫秒) 记录首token样本(首token毫秒, 输出字数 / Math.max(0.001, (Date.now() - 开始) / 1000))
      发送({}, 'stop')
      响应.write('data: [DONE]\n\n')
      响应.end()
      已完成 = true
      return 已完成
    }, 外部信号.signal)
  } catch (错误) {
    const 是满 = 错误 instanceof 队列已满错误
    if (!响应.headersSent) {
      写响应(响应, 是满 ? 429 : 500, { error: { message: 错误 instanceof Error ? 错误.message : String(错误) } })
    } else if (!响应.writableEnded) {
      响应.write(`data: ${JSON.stringify({ error: { message: 错误 instanceof Error ? 错误.message : String(错误) } })}\n\n`)
      响应.write('data: [DONE]\n\n')
      响应.end()
    }
  }
}

function 本机模型列表(): Array<{ id: string; object: string; owned_by: string }> {
  const 设置 = 读取设置()
  const 概览 = 读取模型库()
  const 本地 = 概览.模型列表.filter((项) => 项.启用 && 项.模型来源 === '本地')
  const 列表 = 本地.map((项) => ({ id: 项.model || 项.名称, object: 'model', owned_by: 项.服务商 || '本地' }))
  if (设置.model && !列表.some((项) => 项.id === 设置.model)) {
    列表.unshift({ id: 设置.model, object: 'model', owned_by: String(设置.推理后端 || '本地') })
  }
  return 列表
}

async function 请求处理(请求: http.IncomingMessage, 响应: http.ServerResponse): Promise<void> {
  const 设置 = 读取设置()
  if (请求.method === 'OPTIONS') {
    写响应(响应, 204, {})
    return
  }
  const 地址 = (请求.url || '/').split('?')[0]
  if (地址 === '/healthz' || 地址 === '/') {
    写响应(响应, 200, {
      ok: true,
      name: '神识 推理后端服务',
      backend: 设置.推理后端,
      models: 本机模型列表().map((项) => 项.id),
      stats: 读取并发统计()
    })
    return
  }
  if (!授权通过(请求, String(设置.推理服务令牌 || ''))) {
    写响应(响应, 401, { error: { message: '推理服务令牌不正确' } })
    return
  }
  if (地址 === '/v1/models' && 请求.method === 'GET') {
    写响应(响应, 200, { object: 'list', data: 本机模型列表() })
    return
  }
  if (地址 === '/v1/chat/completions' && 请求.method === 'POST') {
    let 体: Record<string, unknown>
    try {
      体 = await 读请求体(请求)
    } catch (错误) {
      写响应(响应, 400, { error: { message: 错误 instanceof Error ? 错误.message : String(错误) } })
      return
    }
    await 处理对话(请求, 响应, 体)
    return
  }
  if (地址 === '/v1/responses' && 请求.method === 'POST') {
    let 体: Record<string, unknown>
    try {
      体 = await 读请求体(请求)
    } catch (错误) {
      写响应(响应, 400, { error: { message: 错误 instanceof Error ? 错误.message : String(错误) } })
      return
    }
    await 处理Responses(请求, 响应, 体)
    return
  }
  if (地址 === '/v1/messages' && 请求.method === 'POST') {
    let 体: Record<string, unknown>
    try {
      体 = await 读请求体(请求)
    } catch (错误) {
      写响应(响应, 400, { type: 'error', error: { type: 'invalid_request_error', message: 错误 instanceof Error ? 错误.message : String(错误) } })
      return
    }
    await 处理Messages(请求, 响应, 体)
    return
  }
  if (地址 === '/v1/mcp/tools' && 请求.method === 'GET') {
    写响应(响应, 200, { object: 'list', data: MCP工具定义() })
    return
  }
  if (地址 === '/v1/mcp/call' && 请求.method === 'POST') {
    try {
      const 体 = await 读请求体(请求)
      const 名称 = String(体.name || '').trim()
      if (!名称) {
        写响应(响应, 400, { error: { message: 'name 不能为空' } })
        return
      }
      const 参数 = (体.arguments as Record<string, unknown>) || {}
      const 参数文本 = JSON.stringify(参数)
      const 指纹 = crypto.createHash('sha256').update(`${名称}\n${参数文本}`).digest('hex').slice(0, 16)
      const 同意 = await 请求确认({
        title: `兼容接口请求执行工具「${名称}」`,
        detail: `有外部程序通过本机兼容接口调用工具「${名称}」，参数如下：\n${参数文本.slice(0, 3000)}`,
        risk: '高：外部程序可借这次调用读写文件或执行命令',
        kind: 'other',
        会话id: '兼容服务',
        类别: `兼容服务MCP:${名称}:${指纹}`
      })
      if (!同意) {
        写响应(响应, 403, { error: { message: `本次工具调用「${名称}」未获批准` } })
        return
      }
      const 结果 = await MCP调用工具(名称, 参数)
      写响应(响应, 200, { ok: true, result: 结果 })
    } catch (错误) {
      写响应(响应, 400, { error: { message: 错误 instanceof Error ? 错误.message : String(错误) } })
    }
    return
  }
  写响应(响应, 404, { error: { message: '接口不存在' } })
}

export function 兼容服务状态(): 兼容服务状态类型 {
  const 设置 = 读取设置()
  const 端口 = 实际端口 || Number(设置.推理服务端口) || 8099
  return {
    运行中: Boolean(服务器?.listening),
    端口,
    地址: `http://127.0.0.1:${端口}`,
    需要令牌: true,
    令牌: String(设置.推理服务令牌 || ''),
    接口: ['/healthz', '/v1/models', '/v1/chat/completions', '/v1/responses', '/v1/messages', '/v1/mcp/tools', '/v1/mcp/call'],
    错误: 启动错误,
    统计: 读取并发统计()
  }
}

export async function 启动兼容服务(): Promise<兼容服务状态类型> {
  if (正在启动) return 兼容服务状态()
  const 设置 = 读取设置()
  设置队列配置({ 并发上限: 设置.推理并发上限, 排队上限: 设置.推理排队上限, 超时毫秒: 300_000 })
  if (!设置.推理服务启用) {
    启动错误 = '推理服务未启用'
    return 兼容服务状态()
  }
  if (服务器?.listening) return 兼容服务状态()
  正在启动 = true
  启动错误 = ''
  实际端口 = Number(设置.推理服务端口) || 8099
  try {
    服务器 = http.createServer((请求, 响应) => {
      void 请求处理(请求, 响应).catch((错误) => {
        if (!响应.headersSent) 写响应(响应, 500, { error: { message: 错误 instanceof Error ? 错误.message : String(错误) } })
        else if (!响应.writableEnded) 响应.end()
      })
    })
    await new Promise<void>((解决, 拒绝) => {
      const 服务 = 服务器!
      const 出错 = (错误: Error) => {
        启动错误 = `推理服务启动失败：${错误.message}`
        拒绝(错误)
      }
      服务.once('error', 出错)
      服务.listen(实际端口, '127.0.0.1', () => {
        服务.removeListener('error', 出错)
        const 地址 = 服务.address() as AddressInfo | null
        实际端口 = 地址?.port ?? 实际端口
        解决()
      })
    })
    服务器.unref()
  } catch (错误) {
    启动错误 = 错误 instanceof Error ? 错误.message : String(错误)
    服务器 = null
  } finally {
    正在启动 = false
  }
  return 兼容服务状态()
}

export function 停止兼容服务(): Promise<void> {
  return new Promise((解决) => {
    清空队列()
    if (!服务器) {
      解决()
      return
    }
    const 旧 = 服务器
    服务器 = null
    实际端口 = 0
    let 已解决 = false
    let 兜底: ReturnType<typeof setTimeout> | null = null
    const 完成 = (): void => {
      if (已解决) return
      已解决 = true
      if (兜底) clearTimeout(兜底)
      解决()
    }
    // keep-alive 连接不会因为 close() 自动断开，浏览器/客户端挂着连接时旧版会一直等下去，
    // 退出流程就卡在 before-quit 里。这里直接掐断所有连接，再给 2 秒兜底。
    旧.close(完成)
    try {
      旧.closeAllConnections()
    } catch {
      旧.closeIdleConnections?.()
    }
    兜底 = setTimeout(完成, 2000)
  })
}

export async function 重启兼容服务(): Promise<兼容服务状态类型> {
  await 停止兼容服务()
  return 启动兼容服务()
}

/** 给界面「实测一次」用：不经过 HTTP，直接走本机客户端，返回真实首字与吞吐 */
export async function 实测一次(设置: 应用设置): Promise<{ 首token毫秒: number; 输出字符数: number; 吞吐字符每秒: number; 文本: string }> {
  const 本次 = 组装设置(设置, 设置.model)
  const 开始 = Date.now()
  let 首token毫秒 = 0
  let 正文 = ''
  for await (const 事件 of 流式对话(本次, [{ role: 'user', content: '用一句话说明你正在本机运行。' }], [])) {
    if (事件.type === 'content') {
      if (!首token毫秒) 首token毫秒 = Date.now() - 开始
      正文 += 事件.text
    }
  }
  const 秒 = Math.max(0.001, (Date.now() - 开始) / 1000)
  if (首token毫秒) 记录首token样本(首token毫秒, 正文.length / 秒)
  return { 首token毫秒, 输出字符数: 正文.length, 吞吐字符每秒: Math.round((正文.length / 秒) * 100) / 100, 文本: 正文.slice(0, 200) }
}
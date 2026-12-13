import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { MCP连接状态, MCP连接日志项, MCP服务器条目, MCP日志级别, MCP工具条目, MCP状态 } from '../../共享/推理'
import { 数据根目录 } from '../基础/数据根'
import { 默认工作目录 } from '../基础/路径'
import { 广播全部, 频道 } from '../基础/事件总线'
import { 取能力 } from '../内核/能力'
import { 最小命令环境 } from '../工具/环境'

// 设置能力经内核派发，调用方 '推理后端'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '推理后端')

// 沙箱能力经内核派发，调用方 '推理后端' 与沙箱清单一致
const 检查沙箱目录 = 取能力<typeof import('../沙箱/进程沙箱').检查沙箱目录>('沙箱.检查目录', '推理后端')

const 沙箱启动器路径 = 取能力<typeof import('../沙箱/进程沙箱').沙箱启动器路径>('沙箱.启动器路径', '推理后端')

function 引用命令行参数(文本: string): string {
  if (/^[A-Za-z0-9_./:\\-]+$/.test(文本)) return 文本
  return '"' + 文本.replace(/"/g, '\\"') + '"'
}

/**
 * MCP stdio 使用 AppContainer；配置里的 node/python 常是绝对路径，因此把
 * 可执行文件及其所在目录显式授权给沙箱 SID。无法解析的 .cmd/.bat 或 shell
 * 脚本不会退回当前用户直跑：启动器缺失或无法建立沙箱时直接失败关闭。
 */
function 解析可执行文件(命令: string): string | null {
  const 原文 = String(命令 || '').trim()
  if (!原文) return null
  if (path.isAbsolute(原文)) return fs.existsSync(原文) ? 原文 : null
  const 路径们 = String(process.env.PATH || '')
    .split(path.delimiter)
    .filter(Boolean)
  const 扩展们 = String(process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM')
    .split(';')
    .filter(Boolean)
  for (const 目录 of 路径们) {
    for (const 扩展 of 扩展们) {
      const 文件 = path.join(目录, 原文.toLowerCase().endsWith(扩展.toLowerCase()) ? 原文 : 原文 + 扩展)
      if (fs.existsSync(文件)) return 文件
    }
  }
  return null
}

/** MCP stdio 必须保留双向管道；启动器负责 AppContainer/受限令牌与 Job，并把 stdio 句柄交给子进程。 */
function 沙箱MCP参数(
  条目: MCP服务器条目,
  允许互联网: boolean,
  工作目录: string
): string[] {
  const 可执行 = 解析可执行文件(条目.命令)
  const 可AppContainer = Boolean(可执行 && /\.exe$/i.test(可执行))
  // AppContainer 拒绝按完整路径启动用户目录 exe（实测 cmd 返回「拒绝访问」），
  // 但按文件名 + PATH 可以启动。因此把可执行目录放进 PATH，命令行只写文件名。
  const 命令名 = 可AppContainer && 可执行 ? path.basename(可执行) : 条目.命令
  const 命令行 = [命令名, ...(条目.参数 || [])].map(引用命令行参数).join(' ')
  const 参数 = 可AppContainer ? [] : ['--restricted']
  参数.push(
    '--stdio',
    '--cwd',
    工作目录,
    '--timeout-ms',
    '0',
    '--allow-internet',
    允许互联网 ? '1' : '0'
  )
  if (可AppContainer && 可执行) {
    参数.push('--grant-file', 可执行, '--grant-dir', path.dirname(可执行))
    // MCP 服务器脚本/数据常放在参数里；把真实存在的绝对路径所在目录一并授权，
    // 否则 AppContainer 内的 node/python 读不到脚本。相对路径按工作目录解析。
    const 已授目录 = new Set([path.resolve(path.dirname(可执行))])
    for (const 原始 of 条目.参数 || []) {
      const 候选 = path.isAbsolute(原始) ? 原始 : path.resolve(工作目录, 原始)
      try {
        if (!fs.existsSync(候选)) continue
        const 目录 = fs.statSync(候选).isDirectory() ? 候选 : path.dirname(候选)
        const 规范 = path.resolve(目录)
        if (已授目录.has(规范)) continue
        if (规范 === path.parse(规范).root) continue
        已授目录.add(规范)
        参数.push('--grant-dir', 规范)
      } catch {
        // 单个参数无法解析不影响其他授权
      }
    }
  }
  参数.push('--', 命令行)
  return 参数
}

/**
 * MCP（Model Context Protocol）标准化适配：
 * - stdio：按行分隔的 JSON-RPC 2.0，配合 initialize → tools/list → tools/call
 * - http：POST JSON-RPC，兼容 SSE 响应
 * 连上的工具会转成 OpenAI tools 结构，供推理服务与客户端共用。
 */

interface 待回复 {
  解决: (值: unknown) => void
  拒绝: (错误: Error) => void
  定时: ReturnType<typeof setTimeout>
}

class 进程客户端 {
  名称: string
  传输: 'stdio' = 'stdio'
  private 子进程: ChildProcess | null = null
  private 待回复 = new Map<number, 待回复>()
  private 序号 = 1
  private 缓冲 = ''
  工具: MCP工具条目[] = []
  错误 = ''
  工作目录提示 = ''

  constructor(条目: MCP服务器条目) {
    this.名称 = 条目.名称
    const 设置 = 读取设置()
    let 沙箱工作目录 = String(设置.workingDir || process.cwd()).trim()
    // MCP stdio 强制经 AppContainer/受限令牌启动；启动器缺失时失败关闭，不再退回当前用户直跑。
    const 沙盒启用 = process.platform === 'win32'
    try {
      // 启动器会先校验 --cwd；这里提前给出可读原因，否则只会看到“进程已退出”。
      let 目录错误 = 沙盒启用 ? 检查沙箱目录(沙箱工作目录) : ''
      if (目录错误) {
        // 设置里的旧工作目录可能来自已迁移的电脑或已被删除的盘符。
        // stdio 不需要绑定用户项目，退回软件默认工作区，避免一个失效路径把所有 MCP 服务打死。
        const 回退目录 = String(默认工作目录() || '').trim()
        try {
          if (回退目录) fs.mkdirSync(回退目录, { recursive: true })
        } catch {
          // 建不出来就保留原错误
        }
        const 回退错误 = 回退目录 ? 检查沙箱目录(回退目录) : '默认工作目录为空'
        if (回退目录 && !回退错误) {
          this.工作目录提示 = `原工作目录不可用，已回退到 ${回退目录}`
          沙箱工作目录 = 回退目录
          目录错误 = ''
        }
      }
      if (目录错误) {
        this.错误 = 目录错误
        this.子进程 = null
        return
      }
      const 沙箱可执行 = 沙盒启用 ? 解析可执行文件(条目.命令) : null
      const 启动器 = 沙盒启用 ? 沙箱启动器路径() : ''
      if (沙盒启用 && !启动器) throw new Error('MCP 沙箱启动器缺失，拒绝启动第三方 MCP 服务器')
      const 基础环境 = 最小命令环境(
        沙箱可执行 ? [path.dirname(沙箱可执行)] : [],
        条目.环境变量 || {}
      )
      if (沙盒启用) {
        基础环境.NODE_OPTIONS = ['--preserve-symlinks', '--preserve-symlinks-main'].join(' ')
      }
      const 选项 = {
        windowsHide: true,
        env: 基础环境,
        stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe']
      }
      this.子进程 = 沙盒启用
        ? spawn(启动器, 沙箱MCP参数(条目, 条目.允许互联网 === true, 沙箱工作目录), 选项)
        : spawn(条目.命令, 条目.参数 || [], 选项)
      this.子进程.on('error', (错误) => {
        this.错误 = 错误.message
      })
      this.子进程.stdout?.on('data', (数据: Buffer) => this.收数据(数据.toString('utf8')))
      this.子进程.stderr?.on('data', (数据: Buffer) => {
        // MCP 服务器常把日志写 stderr；保留首行，便于启动失败时定位。
        if (!this.错误) this.错误 = 数据.toString('utf8').trim().slice(0, 200)
      })
      this.子进程.on('exit', (代码) => {
        this.子进程 = null
        if (!this.错误) this.错误 = `${this.名称} 进程已退出${代码 === null ? '' : `（代码 ${代码}）`}`
        for (const [, 项] of this.待回复) {
          项.拒绝(new Error(`${this.名称} 进程已退出`))
          clearTimeout(项.定时)
        }
        this.待回复.clear()
      })
    } catch (错误) {
      this.错误 = 错误 instanceof Error ? 错误.message : String(错误)
      this.子进程 = null
    }
  }

  private 收数据(文本: string): void {
    this.缓冲 += 文本
    // 兼容两种帧：Content-Length 头 + JSON；或每行一个 JSON
    for (;;) {
      const 换行 = this.缓冲.indexOf('\n')
      if (换行 < 0) break
      const 行 = this.缓冲.slice(0, 换行).trim()
      this.缓冲 = this.缓冲.slice(换行 + 1)
      if (!行) continue
      if (行.toLowerCase().startsWith('content-length:')) {
        // 头已读到，继续等空行后的 JSON，这里直接丢头
        continue
      }
      try {
        const 消息 = JSON.parse(行) as { id?: number; result?: unknown; error?: { message?: string }; method?: string }
        if (typeof 消息.id === 'number' && this.待回复.has(消息.id)) {
          const 项 = this.待回复.get(消息.id)!
          clearTimeout(项.定时)
          this.待回复.delete(消息.id)
          if (消息.error) 项.拒绝(new Error(消息.error.message || `${this.名称} 返回错误`))
          else 项.解决(消息.result)
        }
      } catch {
        /* 非 JSON 行忽略 */
      }
    }
  }

  private 发送(方法: string, 参数: Record<string, unknown> | undefined, 超时 = 30_000): Promise<unknown> {
    return new Promise((解决, 拒绝) => {
      if (!this.子进程?.stdin?.writable) {
        拒绝(new Error(`${this.名称} 未运行`))
        return
      }
      const id = this.序号++
      const 定时 = setTimeout(() => {
        this.待回复.delete(id)
        拒绝(new Error(`${this.名称} 在 ${超时 / 1000}s 内没有响应 ${方法}`))
      }, 超时)
      this.待回复.set(id, { 解决, 拒绝, 定时 })
      this.子进程.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 方法, params: 参数 || {} })}\n`)
    })
  }

 private 通知(方法: string, 参数: Record<string, unknown> = {}): void {
    this.子进程?.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', method: 方法, params: 参数 })}\n`)
  }

  async 初始化(): Promise<void> {
    if (!this.子进程) throw new Error(this.错误 || `${this.名称} 未启动`)
    await this.发送('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      clientInfo: { name: 'xiaom', version: '1.0.0' }
    }, 20_000)
    this.通知('notifications/initialized')
    this.工具 = await this.读取工具清单((游标) => this.发送('tools/list', 游标 ? { cursor: 游标 } : {}, 20_000))
  }

  /** tools/list 支持分页；只取第一页会让工具多的服务器丢工具 */
  private async 读取工具清单(
    拉取: (游标?: string) => Promise<unknown>
  ): Promise<MCP工具条目[]> {
    const 结果: MCP工具条目[] = []
    let 游标 = ''
    for (let 页 = 0; 页 < 10; 页 += 1) {
      const 数据 = (await 拉取(游标 || undefined)) as {
        tools?: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
        nextCursor?: string
      } | undefined
      for (const 项 of 数据?.tools || []) {
        结果.push({
          服务器: this.名称,
          名称: 安全名(this.名称, 项.name),
          原始名称: 项.name,
          描述: 项.description || '',
          参数结构: 项.inputSchema || { type: 'object', properties: {} }
        })
      }
      游标 = String(数据?.nextCursor || '')
      if (!游标) break
    }
    return 结果
  }

  async 调用(原始名称: string, 参数: Record<string, unknown>): Promise<unknown> {
    // 工具可能确实耗时，但不能沿用无限等待；10 分钟后必须给出失败，交给 Agent 走失败恢复。
    return this.发送('tools/call', { name: 原始名称, arguments: 参数 }, 10 * 60 * 1000)
  }

  async 关闭(): Promise<void> {
    const 子 = this.子进程
    if (!子) return
    // 先通过 MCP 协议礼貌通知服务器优雅退出（通知类消息不要求回复），
    // 给服务器 1-2 秒优雅退出窗口；超时再走下面的强制路径。
    // 启动器只有在正常退出时才会执行 finally 里的 ACL 清理，直接 kill 会跳过清理，
    // 把 AppContainer ACE 永久留在工作区和运行时目录。
    try {
      子.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { reason: 'client shutdown' } })}\n`)
    } catch {
      /* 通知失败不阻断关闭流程 */
    }
    this.子进程 = null
    await new Promise((解决) => setTimeout(解决, 1500))
    try {
      子.stdin?.end()
    } catch {
      /* 忽略 */
    }
    await new Promise<void>((解决) => {
      const 定时 = setTimeout(() => {
        try {
          子.kill()
        } catch {
          /* 忽略 */
        }
        解决()
      }, 10000)
      子.once('exit', () => {
        clearTimeout(定时)
        解决()
      })
    })
  }
 }

class HTTP客户端 {
  名称: string
  传输: 'http' = 'http'
  地址: string
  请求头: Record<string, string> = {}
  协议版本 = ''
  会话id = ''
  序号 = 1
  工具: MCP工具条目[] = []
  错误 = ''
  工作目录提示 = ''

  constructor(条目: MCP服务器条目) {
    this.名称 = 条目.名称
    this.地址 = 条目.地址
    const 头 = (条目 as MCP服务器条目 & { 请求头?: Record<string, string> }).请求头
    if (头 && typeof 头 === 'object') {
      for (const [键, 值] of Object.entries(头)) {
        if (typeof 值 === 'string' && !/[\r\n]/.test(键 + 值)) this.请求头[键] = 值
      }
    }
  }

 private async 请求(方法: string, 参数: Record<string, unknown>, 超时 = 20_000): Promise<unknown> {
    const 编号 = this.序号++
    const 响应 = await fetch(this.地址, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...this.请求头,
        ...(this.协议版本 ? { 'MCP-Protocol-Version': this.协议版本 } : {}),
        ...(this.会话id ? { 'Mcp-Session-Id': this.会话id } : {})
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 编号, method: 方法, params: 参数 }),
      signal: AbortSignal.timeout(超时)
    })
    const 新会话 = String(响应.headers.get('mcp-session-id') || '').trim()
    if (新会话) this.会话id = 新会话
    const 类型 = String(响应.headers.get('content-type') || '')
    if (类型.includes('text/event-stream')) return this.读取SSE响应(响应, 编号, this.名称)
    const 原文 = await 响应.text()
    if (!响应.ok) throw new Error(`${this.名称} 返回 HTTP ${响应.status}：${原文.slice(0, 160) || '无响应内容'}`)
    if (!原文.trim()) return undefined
    const 消息 = JSON.parse(原文) as { result?: unknown; error?: { message?: string } }
    if (消息.error) throw new Error(消息.error.message || `${this.名称} 返回错误`)
    return 消息.result
  }

  /**
   * Streamable HTTP 允许用 SSE 返回单次响应，且连接可能一直保持。
   * 不能等整个流结束，要逐块读、拿到 id 匹配的响应就取消读取，否则每个请求都要卡到超时。
   */
  private async 读取SSE响应(响应: Response, 编号: number, 服务器名: string): Promise<unknown> {
    if (!响应.body) {
      if (!响应.ok) throw new Error(`${服务器名} 返回 HTTP ${响应.status}：无响应内容`)
      return undefined
    }
    const 读 = 响应.body.getReader()
    const 解码 = new TextDecoder()
    let 缓冲 = ''
    try {
      for (;;) {
        const { done, value } = await 读.read()
        if (done) break
        缓冲 += 解码.decode(value, { stream: true })
        const 结果 = 取出SSE结果(缓冲, 编号, 服务器名, false)
        if (结果.命中) return 结果.值
        缓冲 = 结果.剩余
      }
      缓冲 += 解码.decode()
      const 结果 = 取出SSE结果(缓冲, 编号, 服务器名, true)
      if (结果.命中) return 结果.值
      if (!响应.ok) throw new Error(`${服务器名} 返回 HTTP ${响应.status}：${缓冲.slice(0, 160)}`)
      throw new Error(`${服务器名} 的 SSE 响应里没有匹配的 JSON-RPC 结果`)
    } finally {
      try {
        await 读.cancel()
      } catch {
        // 取消失败不影响已拿到的结果
      }
    }
  }

  /** MCP 通知没有 id，也不等待 JSON-RPC 结果；HTTP 服务通常返回 202 空响应。 */
  private async 通知(方法: string, 参数: Record<string, unknown>): Promise<void> {
    const 响应 = await fetch(this.地址, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...this.请求头,
        ...(this.协议版本 ? { 'MCP-Protocol-Version': this.协议版本 } : {}),
        ...(this.会话id ? { 'Mcp-Session-Id': this.会话id } : {})
      },
      body: JSON.stringify({ jsonrpc: '2.0', method: 方法, params: 参数 }),
      signal: AbortSignal.timeout(10_000)
    })
    const 新会话 = String(响应.headers.get('mcp-session-id') || '').trim()
    if (新会话) this.会话id = 新会话
    if (!响应.ok) {
      const 原文 = await 响应.text()
      throw new Error(`${this.名称} 返回 HTTP ${响应.status}：${原文.slice(0, 160) || '无响应内容'}`)
    }
    // 通知不需要响应体；直接掐断，否则 SSE 长连接会把通知卡到超时
    try {
      await 响应.body?.cancel()
    } catch {
      // 已结束的流取消失败可以忽略
    }
  }

  async 初始化(): Promise<void> {
    const 结果 = (await this.请求('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      clientInfo: { name: 'xiaom', version: '1.0.0' }
    })) as { protocolVersion?: string } | undefined
    if (结果?.protocolVersion && typeof 结果.protocolVersion === 'string') this.协议版本 = 结果.protocolVersion
    await this.通知('notifications/initialized', {})
    this.工具 = await this.读取工具清单((游标) => this.请求('tools/list', 游标 ? { cursor: 游标 } : {}))
  }

  private async 读取工具清单(
    拉取: (游标?: string) => Promise<unknown>
  ): Promise<MCP工具条目[]> {
    const 结果: MCP工具条目[] = []
    let 游标 = ''
    for (let 页 = 0; 页 < 10; 页 += 1) {
      const 数据 = (await 拉取(游标 || undefined)) as {
        tools?: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
        nextCursor?: string
      } | undefined
      for (const 项 of 数据?.tools || []) {
        结果.push({
          服务器: this.名称,
          名称: 安全名(this.名称, 项.name),
          原始名称: 项.name,
          描述: 项.description || '',
          参数结构: 项.inputSchema || { type: 'object', properties: {} }
        })
      }
      游标 = String(数据?.nextCursor || '')
      if (!游标) break
    }
    return 结果
  }

  async 调用(原始名称: string, 参数: Record<string, unknown>): Promise<unknown> {
    return this.请求('tools/call', { name: 原始名称, arguments: 参数 }, 30_000)
  }

  async 关闭(): Promise<void> {
    /* HTTP 无长连接可关 */
  }
}

type 客户端 = 进程客户端 | HTTP客户端

/** 从 SSE 缓冲里取出 id 匹配的 JSON-RPC 结果；未命中时返回剩余未处理的缓冲 */
function 取出SSE结果(
  缓冲: string,
  编号: number,
  服务器名: string,
  最终: boolean
): { 命中: boolean; 值?: unknown; 剩余: string } {
  let 剩余 = 缓冲
  for (;;) {
    const 分隔 = 剩余.match(/\r?\n\r?\n/)
    if (!分隔 || 分隔.index === undefined) break
    const 事件 = 剩余.slice(0, 分隔.index)
    剩余 = 剩余.slice(分隔.index + 分隔[0].length)
    const 结果 = 解析SSE事件(事件, 编号, 服务器名)
    if (结果.命中) return { 命中: true, 值: 结果.值, 剩余 }
  }
  if (最终 && 剩余.trim()) {
    const 结果 = 解析SSE事件(剩余, 编号, 服务器名)
    return { 命中: 结果.命中, 值: 结果.值, 剩余: '' }
  }
  return { 命中: false, 剩余 }
}

function 解析SSE事件(事件: string, 编号: number, 服务器名: string): { 命中: boolean; 值?: unknown } {
  const 数据 = 事件
    .split(/\r?\n/)
    .filter((行) => 行.startsWith('data:'))
    .map((行) => 行.slice(5).trim())
    .filter(Boolean)
    .join('\n')
  if (!数据) return { 命中: false }
  let 消息: { id?: unknown; result?: unknown; error?: { message?: string }; method?: string }
  try {
    消息 = JSON.parse(数据) as typeof 消息
  } catch {
    // 半截事件或服务器心跳，跳过继续读
    return { 命中: false }
  }
  if (消息.method) return { 命中: false }
  if (消息.error) throw new Error(消息.error.message || `${服务器名} 返回错误`)
  if (消息.id === 编号) return { 命中: true, 值: 消息.result }
  return { 命中: false }
}

let 客户端们: 客户端[] = []
let 最近失败: MCP连接状态[] = []
let 最近错误 = ''
let 重载中: Promise<MCP状态> | null = null
let 待重载 = false

const MCP日志上限 = 200
let 日志们: MCP连接日志项[] | null = null

function MCP日志文件(): string {
  return path.join(数据根目录(), 'MCP连接日志.json')
}

function 读MCP日志(): MCP连接日志项[] {
  if (日志们) return 日志们
  try {
    const 原文 = fs.readFileSync(MCP日志文件(), 'utf8')
    const 解析 = JSON.parse(原文) as unknown
    日志们 = Array.isArray(解析)
      ? (解析 as MCP连接日志项[]).filter((项) => 项 && typeof 项.时间 === 'number' && typeof 项.消息 === 'string')
      : []
  } catch {
    日志们 = []
  }
  return 日志们!
}

function 存MCP日志(): boolean {
  try {
    fs.mkdirSync(path.dirname(MCP日志文件()), { recursive: true })
    fs.writeFileSync(MCP日志文件(), JSON.stringify(日志们 || [], null, 2), 'utf8')
    return true
  } catch {
    /* 日志写入失败不影响 MCP 连接 */
    return false
  }
}

function 记MCP日志(
  服务器: string,
  传输: 'stdio' | 'http' | '',
  事件: string,
  级别: MCP日志级别,
  消息: string,
  耗时ms = 0
): void {
  const 表 = 读MCP日志()
  表.push({ 时间: Date.now(), 服务器, 传输, 事件, 级别, 消息: 消息.slice(0, 500), 耗时ms })
  if (表.length > MCP日志上限) 表.splice(0, 表.length - MCP日志上限)
  if (存MCP日志()) 广播全部(频道.MCP日志, { 时间: Date.now(), 服务器, 事件 })
}

export function 读取MCP连接日志(): MCP连接日志项[] {
  return 读MCP日志().slice().reverse()
}

export function 清空MCP连接日志(): number {
  const 数 = 读MCP日志().length
  日志们 = []
  if (存MCP日志()) 广播全部(频道.MCP日志, { 时间: Date.now(), 服务器: '', 事件: '清空' })
  return 数
}

function 安全名(服务器: string, 工具: string): string {
  // function calling 的函数名必须是 ASCII：中文服务器名会被替换成下划线
  return `${服务器}__${工具}`.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 60)
}

function 解析配置(文本: string): MCP服务器条目[] {
  try {
    const 对象 = JSON.parse(文本 || '{}') as { servers?: unknown; mcpServers?: unknown }
    const 原始 = Array.isArray(对象.servers) ? 对象.servers : Array.isArray(对象.mcpServers) ? 对象.mcpServers : []
    return 原始
      .map((项, 序号) => {
        const 记录 = 项 as Record<string, unknown>
        const 命令 = String(记录.命令 || 记录.command || '').trim()
        const 地址 = String(记录.地址 || 记录.url || '').trim()
        const 传输 = String(记录.传输 || 记录.transport || (地址 ? 'http' : 'stdio')).toLowerCase() === 'http' ? 'http' : 'stdio'
        return {
          名称: String(记录.名称 || 记录.name || `mcp-${序号 + 1}`).slice(0, 40),
          传输: 传输 as 'stdio' | 'http',
          命令,
          参数: Array.isArray(记录.参数 || 记录.args) ? (记录.参数 || 记录.args) as string[] : [],
          地址,
          环境变量: (记录.环境变量 || 记录.env || {}) as Record<string, string>,
          请求头: (记录.请求头 || 记录.headers || {}) as Record<string, string>,
          允许互联网: 记录.允许互联网 === true || 记录.allowInternet === true,
          启用: 记录.启用 === undefined ? true : Boolean(记录.启用)
        }
      })
      .filter((项) => 项.启用 && (项.传输 === 'http' ? 项.地址 : 项.命令))
  } catch {
    最近错误 = 'MCP 配置不是合法 JSON'
    return []
  }
}

/** 按设置重载全部 MCP 连接；失败只记录，不抛出 */
export async function 重载MCP(设置 = 读取设置()): Promise<MCP状态> {
  if (重载中) {
    // 重载期间又来了新配置（比如刚启用插件）：记下来，本轮结束后再按最新设置重跑一次
    待重载 = true
    return 重载中
  }
  const 起点 = Date.now()
  重载中 = (async () => {
    await 关闭MCP()
    最近失败 = []
    最近错误 = ''
    if (!设置.自有网关.权限.MCP服务器 || !设置.推理MCP启用) {
      记MCP日志('', '', '重载', '信息', 'MCP 未启用或权限关闭，已跳过连接', Date.now() - 起点)
      return 读取MCP状态()
    }
    const 条目们 = 解析配置(设置.推理MCP配置)
    if (最近错误) {
      记MCP日志('', '', '解析配置', '失败', 最近错误, Date.now() - 起点)
      return 读取MCP状态()
    }
    if (条目们.length === 0) {
      记MCP日志('', '', '重载', '信息', '没有启用中的 MCP 服务器', Date.now() - 起点)
      return 读取MCP状态()
    }
    for (const 条目 of 条目们) {
      const 项: 客户端 = 条目.传输 === 'http' ? new HTTP客户端(条目) : new 进程客户端(条目)
      const 项起点 = Date.now()
      try {
        await 项.初始化()
        客户端们.push(项)
        记MCP日志(
          条目.名称,
          条目.传输,
          '连接',
          '成功',
          `已连接，发现 ${项.工具.length} 个工具${项.工作目录提示 ? `；${项.工作目录提示}` : ''}`,
          Date.now() - 项起点
        )
      } catch (错误) {
        const 文案 = 错误 instanceof Error ? 错误.message : String(错误)
        最近错误 = `${条目.名称}：${文案}`
        最近失败.push({ 服务器: 条目.名称, 已连接: false, 工具数: 0, 错误: 文案 })
        记MCP日志(条目.名称, 条目.传输, '连接', '失败', `连接失败：${文案}`, Date.now() - 项起点)
        await 项.关闭()
      }
    }
    去重工具名()
    return 读取MCP状态()
  })()
  try {
    return await 重载中
  } finally {
    重载中 = null
    if (待重载) {
      待重载 = false
      void 重载MCP(读取设置()).catch(() => undefined)
    }
  }
}

/** 不同服务器的同名工具会被安全名压成同一个函数名；这里统一加后缀，避免调用时永远命中第一个 */
function 去重工具名(): void {
  const 已用 = new Set<string>()
  for (const 客 of 客户端们) {
    for (const 工具 of 客.工具) {
      let 名称 = 工具.名称
      let 序 = 2
      while (已用.has(名称.toLowerCase())) {
        名称 = `${工具.名称.slice(0, 56)}_${序}`
        序 += 1
      }
      已用.add(名称.toLowerCase())
      工具.名称 = 名称
    }
  }
}

export async function 关闭MCP(): Promise<void> {
  const 旧 = 客户端们
  客户端们 = []
  await Promise.all(旧.map((项) => 项.关闭().catch(() => undefined)))
}

export function 读取MCP状态(): MCP状态 {
  const 连接: MCP连接状态[] = 客户端们.map((项) => ({
    服务器: 项.名称,
    已连接: true,
    工具数: 项.工具.length,
    // 连上的服务器可能把运行时日志写到 stderr，不把日志当成连接错误展示；启动失败走「最近错误」
    错误: '',
    提示: 项.工作目录提示 || undefined
  }))
  return {
    已连接: [...连接, ...最近失败],
    工具: 客户端们.flatMap((项) => 项.工具),
    最近错误
  }
}

/** OpenAI tools 结构；名称带服务器前缀，避免不同服务器重名 */
export function MCP工具定义(): unknown[] {
  return 客户端们.flatMap((项) =>
    项.工具.map((工具) => ({
      type: 'function',
      function: {
        name: 工具.名称,
        description: `${工具.描述 || 工具.原始名称}（MCP：${工具.服务器}）`.slice(0, 512),
        parameters: 工具.参数结构
      }
    }))
  )
}

/** 按 OpenAI 风格的全名调用 MCP 工具 */
export async function MCP调用工具(名称: string, 参数: Record<string, unknown>): Promise<unknown> {
  const 命中 = 客户端们.flatMap((项) => 项.工具.map((工具) => ({ 客户端: 项, 工具 }))).find((项) => 项.工具.名称 === 名称)
  if (!命中) {
    记MCP日志('', '', '调用', '失败', `没有找到 MCP 工具「${名称}」`)
    throw new Error(`没有找到 MCP 工具「${名称}」`)
  }
  const 起点 = Date.now()
  try {
    const 结果 = await 命中.客户端.调用(命中.工具.原始名称, 参数)
    const 工具报错 = Boolean(结果 && typeof 结果 === 'object' && (结果 as { isError?: unknown }).isError === true)
    记MCP日志(
      命中.工具.服务器,
      命中.客户端.传输,
      '调用',
      工具报错 ? '失败' : '成功',
      工具报错
        ? `工具 ${命中.工具.原始名称} 返回错误`
        : `工具 ${命中.工具.原始名称} 返回成功`,
      Date.now() - 起点
    )
    return 结果
  } catch (错误) {
    const 文案 = 错误 instanceof Error ? 错误.message : String(错误)
    记MCP日志(
      命中.工具.服务器,
      命中.客户端.传输,
      '调用',
      '失败',
      `工具 ${命中.工具.原始名称} 失败：${文案}`,
      Date.now() - 起点
    )
    throw 错误
  }
}


import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { MCP连接状态, MCP连接日志项, MCP服务器条目, MCP日志级别, MCP工具条目, MCP状态 } from '../../共享/推理'
import { 读取设置 } from '../数据层/设置仓库'
import { 数据根目录 } from '../数据层/数据根'
import { 广播全部, 频道 } from '../事件总线'
import { 检查沙箱目录, 沙箱启动器路径, 沙箱运行时目录 } from '../沙箱/进程沙箱'

function 引用命令行参数(文本: string): string {
  if (/^[A-Za-z0-9_./:\\-]+$/.test(文本)) return 文本
  return '"' + 文本.replace(/"/g, '\\"') + '"'
}

/** MCP stdio 必须保留双向管道；启动器只负责 AppContainer/Job，不介入 JSON-RPC 解析。 */
function 沙箱MCP参数(
  条目: MCP服务器条目,
  允许互联网: boolean,
  工作目录: string,
  运行时目录 = ''
): string[] {
  const 命令行 = [条目.命令, ...(条目.参数 || [])].map(引用命令行参数).join(' ')
  const 参数 = [
    '--restricted',
    '--stdio',
    '--cwd',
    工作目录,
    '--timeout-ms',
    '0',
    '--allow-internet',
    允许互联网 ? '1' : '0'
  ]
  if (运行时目录) 参数.push('--install-dir', 运行时目录)
  // AppContainer 模式下列表/脚本路径不会自动继承用户目录权限，显式把命令、脚本和它们所在目录
  // 交给启动器授权；restricted 模式会忽略这些参数，不影响现有受限令牌路径。
  const 候选授权 = [条目.命令, ...(条目.参数 || [])]
  for (const 原始 of 候选授权) {
    const 值 = String(原始 || '').trim()
    if (!值 || 值.startsWith('-')) continue
    try {
      const 完整 = path.resolve(工作目录, 值)
      if (!fs.existsSync(完整)) continue
      const 真实 = fs.realpathSync(完整)
      if (fs.statSync(真实).isDirectory()) {
        参数.push('--grant-dir', 真实)
      } else {
        参数.push('--grant-file', 真实)
        const 所在 = path.dirname(真实)
        if (所在 && 所在 !== 真实) 参数.push('--grant-dir', 所在)
      }
    } catch {
      // 路径解析失败不阻断启动，交由启动器按原命令处理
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

  constructor(条目: MCP服务器条目) {
    this.名称 = 条目.名称
    const 设置 = 读取设置()
    const 沙盒 = 设置.开放爪.沙盒
    const 启动器 = 沙盒.操作系统沙箱 ? 沙箱启动器路径() : ''
    if (沙盒.操作系统沙箱 && !启动器) {
      this.错误 = '❌ 找不到沙箱启动器，MCP 服务器未启动；请检查安装包中的 resources/沙箱/沙箱启动器.exe。'
      return
    }
    const 沙箱工作目录 = String(设置.workingDir || process.cwd()).trim()
    if (沙盒.操作系统沙箱) {
      const 目录错误 = 检查沙箱目录(沙箱工作目录)
      if (目录错误) {
        this.错误 = 目录错误
        return
      }
    }
    try {
      const 选项 = {
        windowsHide: true,
        env: {
          ...process.env,
          ...(条目.环境变量 || {}),
          ...(沙盒.操作系统沙箱
            ? {
                NODE_OPTIONS: [process.env.NODE_OPTIONS, '--preserve-symlinks', '--preserve-symlinks-main']
                  .filter(Boolean)
                  .join(' ')
              }
            : {})
        },
        stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe']
      }
      this.子进程 = 沙盒.操作系统沙箱
        ? spawn(
            启动器,
            沙箱MCP参数(条目, 沙盒.允许互联网, 沙箱工作目录, 沙箱运行时目录()),
            选项
          )
        : spawn(条目.命令, 条目.参数 || [], 选项)
      this.子进程.on('error', (错误) => {
        this.错误 = 错误.message
      })
      this.子进程.stdout?.on('data', (数据: Buffer) => this.收数据(数据.toString('utf8')))
      this.子进程.stderr?.on('data', (数据: Buffer) => {
        // MCP 服务器常把日志写 stderr；保留首行，便于启动失败时定位。
        if (!this.错误) this.错误 = 数据.toString('utf8').trim().slice(0, 200)
      })
      this.子进程.on('exit', () => {
        this.子进程 = null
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

  private 发送(方法: string, 参数: Record<string, unknown> | undefined, 超时 = 15_000): Promise<unknown> {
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
    await this.发送('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      clientInfo: { name: 'xiaom', version: '1.0.0' }
    })
    this.通知('notifications/initialized')
    const 结果 = (await this.发送('tools/list', {})) as { tools?: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }> }
    this.工具 = (结果?.tools || []).map((项) => ({
      服务器: this.名称,
      名称: 安全名(this.名称, 项.name),
      原始名称: 项.name,
      描述: 项.description || '',
      参数结构: 项.inputSchema || { type: 'object', properties: {} }
    }))
  }

  async 调用(原始名称: string, 参数: Record<string, unknown>): Promise<unknown> {
    return this.发送('tools/call', { name: 原始名称, arguments: 参数 }, 30_000)
  }

  async 关闭(): Promise<void> {
    try {
      this.子进程?.kill()
    } catch {
      /* 忽略 */
    }
    this.子进程 = null
  }
 }

class HTTP客户端 {
  名称: string
  传输: 'http' = 'http'
  地址: string
  序号 = 1
  工具: MCP工具条目[] = []
  错误 = ''

  constructor(条目: MCP服务器条目) {
    this.名称 = 条目.名称
    this.地址 = 条目.地址
  }

 private async 请求(方法: string, 参数: Record<string, unknown>, 超时 = 20_000): Promise<unknown> {
    const 响应 = await fetch(this.地址, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: this.序号++, method: 方法, params: 参数 }),
      signal: AbortSignal.timeout(超时)
    })
    const 类型 = String(响应.headers.get('content-type') || '')
    const 原文 = await 响应.text()
    if (类型.includes('text/event-stream')) {
      const 行 = 原文.split(/\r?\n/).find((项) => 项.startsWith('data:'))
      if (!行) throw new Error(`${this.名称} 的 SSE 响应没有 data 行`)
      return JSON.parse(行.slice(5).trim())
    }
    const 消息 = JSON.parse(原文) as { result?: unknown; error?: { message?: string } }
    if (消息.error) throw new Error(消息.error.message || `${this.名称} 返回错误`)
    return 消息.result
  }

  async 初始化(): Promise<void> {
    await this.请求('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      clientInfo: { name: 'xiaom', version: '1.0.0' }
    })
    const 结果 = (await this.请求('tools/list', {})) as { tools?: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }> }
    this.工具 = (结果?.tools || []).map((项) => ({
      服务器: this.名称,
      名称: 安全名(this.名称, 项.name),
      原始名称: 项.name,
      描述: 项.description || '',
      参数结构: 项.inputSchema || { type: 'object', properties: {} }
    }))
  }

  async 调用(原始名称: string, 参数: Record<string, unknown>): Promise<unknown> {
    return this.请求('tools/call', { name: 原始名称, arguments: 参数 }, 30_000)
  }

  async 关闭(): Promise<void> {
    /* HTTP 无长连接可关 */
  }
}

type 客户端 = 进程客户端 | HTTP客户端

let 客户端们: 客户端[] = []
let 最近错误 = ''
let 重载中: Promise<MCP状态> | null = null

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
  if (重载中) return 重载中
  const 起点 = Date.now()
  重载中 = (async () => {
    await 关闭MCP()
    最近错误 = ''
    if (!设置.开放爪.权限.MCP服务器 || !设置.推理MCP启用) {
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
          `已连接，发现 ${项.工具.length} 个工具`,
          Date.now() - 项起点
        )
      } catch (错误) {
        const 文案 = 错误 instanceof Error ? 错误.message : String(错误)
        最近错误 = `${条目.名称}：${文案}`
        记MCP日志(条目.名称, 条目.传输, '连接', '失败', `连接失败：${文案}`, Date.now() - 项起点)
        await 项.关闭()
      }
    }
    return 读取MCP状态()
  })()
  try {
    return await 重载中
  } finally {
    重载中 = null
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
    错误: ''
  }))
  return {
    已连接: 连接,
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
    记MCP日志(
      命中.工具.服务器,
      命中.客户端.传输,
      '调用',
      '成功',
      `工具 ${命中.工具.原始名称} 返回成功`,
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


import net from 'node:net'
import crypto from 'node:crypto'
import type { CDP页面, CDP状态 } from '../../共享/推理'

/**
 * 浏览器自动化层：CDP 协议直连。
 *
 * 不依赖第三方 WebSocket 库——Electron 33 自带的是 Node 20，没有全局 WebSocket，
 * 所以这里实现一个够用的 RFC6455 客户端（文本帧、分片、掩码、ping/pong）。
 */

function 帧(负载: string): Buffer {
  const 数据 = Buffer.from(负载, 'utf8')
  const 头: Buffer[] = [Buffer.from([0x81])] // FIN + text
  if (数据.length < 126) {
    头.push(Buffer.from([0x80 | 数据.length]))
  } else if (数据.length < 65536) {
    头.push(Buffer.from([0x80 | 126]))
    const 长度 = Buffer.alloc(2)
    长度.writeUInt16BE(数据.length)
    头.push(长度)
  } else {
    头.push(Buffer.from([0x80 | 127]))
    const 长度 = Buffer.alloc(8)
    长度.writeBigUInt64BE(BigInt(数据.length))
    头.push(长度)
  }
  const 掩码 = crypto.randomBytes(4)
  头.push(掩码)
  const 掩码后 = Buffer.alloc(数据.length)
  for (let i = 0; i < 数据.length; i += 1) 掩码后[i] = 数据[i] ^ 掩码[i % 4]
  头.push(掩码后)
  return Buffer.concat(头)
}

class 简易WS {
  private socket: net.Socket | null = null
  private 缓冲 = Buffer.alloc(0)
  private 分片: Buffer[] = []
  onMessage: (文本: string) => void = () => undefined
  onClose: () => void = () => undefined
  打开 = false

  async 连接(地址: string): Promise<void> {
    const 对象 = new URL(地址)
    const 主机 = 对象.hostname
    const 端口 = Number(对象.port || 80)
    const 路径 = 对象.pathname + 对象.search
    const 键 = crypto.randomBytes(16).toString('base64')
    await new Promise<void>((解决, 拒绝) => {
      const 套接字 = net.connect({ host: 主机, port: 端口 })
      this.socket = 套接字
      let 已握手 = false
      const 超时 = setTimeout(() => {
        套接字.destroy()
        拒绝(new Error('连接 Chrome 调试端口超时'))
      }, 8000)
      套接字.on('error', (错误) => {
        clearTimeout(超时)
        拒绝(错误)
      })
      套接字.on('connect', () => {
        套接字.write(
          [
            `GET ${路径} HTTP/1.1`,
            `Host: ${主机}:${端口}`,
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Key: ${键}`,
            'Sec-WebSocket-Version: 13',
            '',
            ''
          ].join('\r\n')
        )
      })
      套接字.on('data', (数据) => {
        if (!已握手) {
          const 文本 = 数据.toString('utf8')
          const 状态 = 文本.split('\r\n')[0] || ''
          if (状态.includes('101')) {
            已握手 = true
            this.打开 = true
            clearTimeout(超时)
            const 剩余 = 文本.slice(文本.indexOf('\r\n\r\n') + 4)
            if (剩余) this.解析(Buffer.from(剩余, 'utf8'))
            解决()
            return
          }
          if (状态.includes('400') || 状态.includes('403') || 状态.includes('404')) {
            套接字.destroy()
            拒绝(new Error(`Chrome 拒绝 WebSocket 升级：${状态}`))
          }
          return
        }
        this.解析(数据)
      })
      套接字.on('close', () => {
        this.打开 = false
        this.onClose()
      })
    })
  }

  private 解析(数据: Buffer): void {
    this.缓冲 = Buffer.concat([this.缓冲, 数据])
    for (;;) {
      if (this.缓冲.length < 2) return
      const 首 = this.缓冲[0]
      const 二 = this.缓冲[1]
      const 操作码 = 首 & 0x0f
      const 掩码 = (二 & 0x80) !== 0
      let 长度 = 二 & 0x7f
      let 偏移 = 2
      if (长度 === 126) {
        if (this.缓冲.length < 4) return
        长度 = this.缓冲.readUInt16BE(2)
        偏移 = 4
      } else if (长度 === 127) {
        if (this.缓冲.length < 10) return
        长度 = Number(this.缓冲.readBigUInt64BE(2))
        偏移 = 10
      }
      const 掩码长度 = 掩码 ? 4 : 0
      if (this.缓冲.length < 偏移 + 掩码长度 + 长度) return
      let 负载 = this.缓冲.slice(偏移 + 掩码长度, 偏移 + 掩码长度 + 长度)
      if (掩码) {
        const 掩 = this.缓冲.slice(偏移, 偏移 + 4)
        const 解码 = Buffer.alloc(长度)
        for (let i = 0; i < 长度; i += 1) 解码[i] = 负载[i] ^ 掩[i % 4]
        负载 = 解码
      }
      this.缓冲 = this.缓冲.slice(偏移 + 掩码长度 + 长度)

      if (操作码 === 0x8) {
        this.打开 = false
        try {
          this.socket?.end()
        } catch {
          /* 忽略 */
        }
        this.onClose()
        return
      }
      if (操作码 === 0x9) {
        // ping → pong（本项目不改状态，直接回空 pong）
        this.socket?.write(Buffer.concat([Buffer.from([0x8a, 0x80]), crypto.randomBytes(4)]))
        continue
      }
      if (操作码 === 0x1 || 操作码 === 0x2 || 操作码 === 0x0) {
        this.分片.push(负载)
        const 结束 = (首 & 0x80) !== 0
        if (结束) {
          const 合并 = Buffer.concat(this.分片)
          this.分片 = []
          this.onMessage(合并.toString('utf8'))
        }
      }
    }
  }

  发送(文本: string): void {
    if (!this.socket || !this.打开) throw new Error('CDP 未连接')
    this.socket.write(帧(文本))
  }

  关闭(): void {
    this.打开 = false
    try {
      this.socket?.destroy()
    } catch {
      /* 忽略 */
    }
    this.socket = null
  }
}

let ws: 简易WS | null = null
let 当前端口 = 0
let 最近错误 = ''
let 页面列表: CDP页面[] = []
let 浏览器名 = ''
let 序号 = 1
const 等待 = new Map<number, { 解决: (值: Record<string, unknown>) => void; 拒绝: (错误: Error) => void; 定时: ReturnType<typeof setTimeout> }>()

function 发送命令(方法: string, 参数: Record<string, unknown> = {}, 超时 = 20000): Promise<Record<string, unknown>> {
  return new Promise((解决, 拒绝) => {
    if (!ws?.打开) {
      拒绝(new Error('CDP 未连接'))
      return
    }
    const id = 序号++
    const 定时 = setTimeout(() => {
      等待.delete(id)
      拒绝(new Error(`CDP 命令 ${方法} 超时`))
    }, 超时)
    等待.set(id, { 解决, 拒绝, 定时 })
    ws.发送(JSON.stringify({ id, method: 方法, params: 参数 }))
  })
}

async function 拉页面(端口: number): Promise<{ 页面: CDP页面[]; 浏览器: string; 首个ws: string }> {
  try {
    const 版本 = await fetch(`http://127.0.0.1:${端口}/json/version`, { signal: AbortSignal.timeout(2000) })
    const 版本体 = (await 版本.json()) as { Browser?: string; webSocketDebuggerUrl?: string }
    const 列表 = await fetch(`http://127.0.0.1:${端口}/json`, { signal: AbortSignal.timeout(2000) })
    const 列表体 = (await 列表.json()) as Array<{ id?: string; title?: string; url?: string; type?: string; webSocketDebuggerUrl?: string }>
    const 页面们 = 列表体
      .filter((项) => 项.type === 'page' && 项.webSocketDebuggerUrl)
      .map((项, 索引) => ({ 序号: 索引, 标题: 项.title || '（无标题）', 地址: 项.url || '', 已选中: false }))
    return {
      页面: 页面们,
      浏览器: 版本体.Browser || 'Chromium',
      首个ws: 列表体.find((项) => 项.type === 'page' && 项.webSocketDebuggerUrl)?.webSocketDebuggerUrl || 版本体.webSocketDebuggerUrl || ''
    }
  } catch (错误) {
    最近错误 = `无法访问 127.0.0.1:${端口} 的调试端口：${错误 instanceof Error ? 错误.message : String(错误)}`
    return { 页面: [], 浏览器: '', 首个ws: '' }
  }
}

/** 连接本机 Chrome/Edge 的调试端口（需以 --remote-debugging-port 启动） */
export async function 连接CDP(端口: number): Promise<CDP状态> {
  关闭CDP()
  当前端口 = 端口
  最近错误 = ''
  const 信息 = await 拉页面(端口)
  if (!信息.首个ws) return 读取CDP状态()
  浏览器名 = 信息.浏览器
  页面列表 = 信息.页面
  const 客户端 = new 简易WS()
  客户端.onMessage = (文本) => {
    try {
      const 消息 = JSON.parse(文本) as { id?: number; result?: Record<string, unknown>; error?: { message?: string } }
      if (typeof 消息.id === 'number' && 等待.has(消息.id)) {
        const 项 = 等待.get(消息.id)!
        clearTimeout(项.定时)
        等待.delete(消息.id)
        if (消息.error) 项.拒绝(new Error(消息.error.message || 'CDP 返回错误'))
        else 项.解决(消息.result || {})
      }
    } catch {
      /* 忽略非 JSON 事件 */
    }
  }
  客户端.onClose = () => {
    最近错误 = 'CDP 连接已断开'
  }
  try {
    await 客户端.连接(信息.首个ws)
  } catch (错误) {
    最近错误 = 错误 instanceof Error ? 错误.message : String(错误)
    return 读取CDP状态()
  }
  ws = 客户端
  try {
    await 发送命令('Runtime.enable')
  } catch {
    /* 某些页面禁用 Runtime 也能继续用 Page/Input */
  }
  const 选中地址 = 信息.页面[0]?.地址 || ''
  页面列表 = 信息.页面.map((项) => ({ ...项, 已选中: 项.地址 === 选中地址 }))
  return 读取CDP状态()
}

export function 读取CDP状态(): CDP状态 {
  return { 已连接: Boolean(ws?.打开), 端口: 当前端口, 浏览器: 浏览器名, 页面: 页面列表, 最近错误 }
}

export function 关闭CDP(): void {
  ws?.关闭()
  ws = null
  for (const [, 项] of 等待) {
    clearTimeout(项.定时)
    项.拒绝(new Error('CDP 已关闭'))
  }
  等待.clear()
  if (当前端口) 页面列表 = 页面列表.map((项) => ({ ...项, 已选中: false }))
}

/** 浏览器操作：只暴露常用、语义明确的动作 */
export async function CDP操作(动作: string, 参数: Record<string, unknown>): Promise<unknown> {
  if (!ws?.打开) throw new Error('CDP 未连接，请先连接调试端口')
  switch (动作) {
    case '导航':
      return 发送命令('Page.navigate', { url: String(参数.url || '') })
    case '刷新':
      return 发送命令('Page.reload', { ignoreCache: Boolean(参数.忽略缓存) })
    case '截图': {
      const 结果 = await 发送命令('Page.captureScreenshot', {
        format: String(参数.格式 || 'jpeg'),
        quality: Number(参数.质量 || 70)
      }, 30000)
      const 数据 = String((结果 as { data?: string }).data || '')
      return { 字节: 数据.length, 图片base64: 数据 }
    }
    case '点击': {
      const x = Number(参数.x || 0)
      const y = Number(参数.y || 0)
      await 发送命令('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
      await 发送命令('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
      return { ok: true, x, y }
    }
    case '输入':
      return 发送命令('Input.insertText', { text: String(参数.文本 || '') })
    case '按键':
      return 发送命令('Input.dispatchKeyEvent', { type: 'keyDown', key: String(参数.键 || 'Enter'), code: String(参数.键 || 'Enter') })
    case '取值':
      return 发送命令('Runtime.evaluate', {
        expression: String(参数.表达式 || 'document.title'),
        returnByValue: true,
        awaitPromise: true
      })
    case '页面列表': {
      const 信息 = await 拉页面(当前端口)
      页面列表 = 信息.页面
      return 信息.页面
    }
    case '切页面': {
      const 目标 = 页面列表.find((项) => 项.序号 === Number(参数.序号))
      if (!目标) throw new Error('没有这个页面序号')
      const 列表 = await fetch(`http://127.0.0.1:${当前端口}/json`, { signal: AbortSignal.timeout(2000) })
      const 原始 = (await 列表.json()) as Array<{ title?: string; url?: string; webSocketDebuggerUrl?: string; type?: string }>
      const 匹配 = 原始.find((项) => 项.type === 'page' && (项.url || '') === 目标.地址 && 项.webSocketDebuggerUrl)
      if (!匹配?.webSocketDebuggerUrl) throw new Error('该页面没有可用的调试地址')
      关闭CDP()
      当前端口 = Number(参数.端口 || 当前端口)
      return 连接CDP(当前端口)
    }
    default:
      throw new Error(`不支持的浏览器动作：${动作}`)
  }
}

/** 探测本机常见的调试端口（9222/9223/9229），用于界面一键连接 */
export async function 探测CDP端口(候选: number[]): Promise<number> {
  for (const 端口 of 候选) {
    try {
      const 响应 = await fetch(`http://127.0.0.1:${端口}/json/version`, { signal: AbortSignal.timeout(800) })
      if (响应.ok) return 端口
    } catch {
      /* 下一个 */
    }
  }
  return 0
}


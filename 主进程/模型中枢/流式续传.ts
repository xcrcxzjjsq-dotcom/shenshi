/**
 * 流式断点续传与 SSE 解析的纯函数/纯状态机。
 *
 * 设计目标：
 * 1. 兼容标准 SSE：id / event / 多行 data / 注释 / CRLF。
 * 2. 不依赖 Electron、fetch 或具体供应商，方便单元测试锁定协议细节。
 * 3. 有 id 时按 id 去重和续传；没有 id 时保留旧的字符裁剪兜底。
 */

/** 从 chat/completions 地址回退到网关会话续传地址 */
export function 网关续传地址(补全后的地址: string, 会话id: string, 从序号 = 0): string {
  const 地址 = new URL(补全后的地址)
  地址.pathname = `${地址.pathname.replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '')}/xiaom/streams/${encodeURIComponent(会话id)}/resume`
  const 序号 = Number.isFinite(从序号) && 从序号 > 0 ? Math.floor(从序号) : 0
  地址.search = `?from_seq=${序号}`
  地址.hash = ''
  return 地址.toString()
}

/**
 * 网关 resume 从 seq=0 回放时，按已经显示给用户的字符数裁掉前缀。
 * 回放会整段重发，所以只取「回放累计长度超过已发长度」的那一段；
 * 旧回放长度用于避免同一段回放被重复计算。
 */
export function 续接回放(已发: string, 回放: string, 旧回放长度: number): string {
  const 起点 = Math.max(旧回放长度, 已发.length)
  return 回放.slice(起点)
}

/** 一条完整的 SSE 事件 */
export interface SSE事件 {
  id?: string
  event?: string
  data: string
  retry?: number
}

/**
 * 标准 SSE 帧解析器。调用方只需要把网络分片不断 push 进来；
 * 解析器自己处理跨分片、CRLF、多行 data 与末尾未闭合帧。
 */
export class SSE解析器 {
  private 缓冲 = ''

  push(片段: string, 结束 = false): SSE事件[] {
    if (片段) {
      this.缓冲 += String(片段).replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    }
    const 结果: SSE事件[] = []
    while (true) {
      const 位置 = this.缓冲.indexOf('\n\n')
      if (位置 < 0) break
      const 块 = this.缓冲.slice(0, 位置)
      this.缓冲 = this.缓冲.slice(位置 + 2)
      const 事件 = 解析SSE块(块)
      if (事件) 结果.push(事件)
    }
    if (结束 && this.缓冲.trim()) {
      const 事件 = 解析SSE块(this.缓冲)
      this.缓冲 = ''
      if (事件) 结果.push(事件)
    }
    return 结果
  }

  /** 还没有组成完整帧的剩余文本；诊断用，不参与业务解析 */
  remaining(): string {
    return this.缓冲
  }
}

export function 解析SSE块(块: string): SSE事件 | null {
  const 数据行: string[] = []
  let id: string | undefined
  let event: string | undefined
  let retry: number | undefined
  let 有字段 = false

  for (const 原行 of 块.split('\n')) {
    if (!原行 || 原行.startsWith(':')) continue
    const 冒号 = 原行.indexOf(':')
    const 字段 = 冒号 >= 0 ? 原行.slice(0, 冒号) : 原行
    let 值 = 冒号 >= 0 ? 原行.slice(冒号 + 1) : ''
    if (值.startsWith(' ')) 值 = 值.slice(1)

    if (字段 === 'data') {
      数据行.push(值)
      有字段 = true
    } else if (字段 === 'id') {
      id = 值
      有字段 = true
    } else if (字段 === 'event') {
      event = 值
      有字段 = true
    } else if (字段 === 'retry') {
      const 数 = Number(值)
      if (Number.isFinite(数) && 数 >= 0) retry = 数
      有字段 = true
    }
  }

  if (!有字段) return null
  return { id, event, data: 数据行.join('\n'), retry }
}

/** 把 id 解析成可比较的序号；非数字 id 或空 id 返回 null */
export function 解析事件序号(id: string | undefined): number | null {
  if (!id) return null
  const 数 = Number(id)
  return Number.isFinite(数) && 数 >= 0 ? 数 : null
}

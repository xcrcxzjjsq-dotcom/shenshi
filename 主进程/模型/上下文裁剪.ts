/**
 * 上下文裁剪：按 token 估算把历史消息压进预算。
 *
 * 从代理循环里拆出来，独立可测：不碰数据库、不碰网络、不依赖 Electron。
 * 规则：优先保留当前一轮；从更早的完整 user 轮次往前补；仍超预算时压缩最长的非用户消息，
 * 且不允许裁掉当前轮用户消息（只剩 system 的请求会被模型接口判为非法）。
 */

import type { 消息负载 } from './客户端'

export function 估算文本token(文本: string): number {
  let 汉字 = 0
  let 其它 = 0
  for (const 字符 of 文本) {
    const 码点 = 字符.codePointAt(0) ?? 0
    if (码点 >= 0x2e80) 汉字 += 1
    else 其它 += 1
  }
  return Math.ceil(汉字 + 其它 / 4)
}

export function 估算消息token(消息项: 消息负载): number {
  let 内容 = ''
  let 图片数 = 0
  if (typeof 消息项.content === 'string') 内容 = 消息项.content
  else if (Array.isArray(消息项.content)) {
    for (const 段 of 消息项.content) {
      if (段.type === 'text') 内容 += 段.text
      else 图片数 += 1
    }
  }
  let 合计 = 估算文本token(内容) + 4 + 图片数 * 1200
  for (const 调用 of 消息项.tool_calls ?? []) {
    合计 += 估算文本token(调用.function.name) + 估算文本token(调用.function.arguments) + 4
  }
  return 合计
}

/** 把一段文本二分截到指定 token 预算内，并保留截断说明 */
function 截断文本到token(文本: string, 预算: number): string {
  const 可用 = Math.max(0, 预算)
  if (可用 <= 0) return '（上下文预算不足，内容已截断）'
  if (估算文本token(文本) <= 可用) return 文本
  let 低 = 0
  let 高 = 文本.length
  while (低 < 高) {
    const 中 = Math.floor((低 + 高 + 1) / 2)
    if (估算文本token(文本.slice(0, 中)) <= 可用) 低 = 中
    else 高 = 中 - 1
  }
  return `${文本.slice(0, 低)}\n\n……（上下文超出预算，已截断）`
}

/** 单条消息超过预算时压缩内容，保留原始角色和工具字段 */
function 压缩单条消息(消息项: 消息负载, 预算: number): 消息负载 {
  const 复制: 消息负载 = { ...消息项 }
  const 文本预算 = 预算 - 4
  if (typeof 消息项.content === 'string') {
    复制.content = 截断文本到token(消息项.content, 文本预算)
    return 复制
  }
  if (Array.isArray(消息项.content)) {
    const 文本段 = 消息项.content.filter((段): 段 is { type: 'text'; text: string } => 段.type === 'text')
    const 图段 = 消息项.content.filter((段) => 段.type === 'image_url')
    const 图预算 = Math.max(0, Math.floor(Math.max(0, 文本预算) / 1200))
    const 保留图 = 图段.slice(0, 图预算)
    const 文字 = 文本段.map((段) => 段.text).join('\n')
    const 文字预算 = Math.max(0, 文本预算 - 保留图.length * 1200)
    const 保留文字 = 截断文本到token(文字, 文字预算)
    const 新内容: 消息负载['content'] = []
    if (保留文字) 新内容.push({ type: 'text' as const, text: 保留文字 })
    for (const 图 of 保留图) 新内容.push(图)
    复制.content = 新内容
  }
  return 复制
}

/**
 * 当前一轮工具调用太多时，不能把这一轮的用户消息整段丢掉，
 * 否则请求只剩 system，智谱等接口会直接报「messages 参数非法」。
 * 这里优先压缩最长的非用户消息，保留每一对 assistant(tool_calls) / tool 的结构。
 */
function 压缩保留消息到预算(列表: 消息负载[], 可用: number): 消息负载[] {
  const 复制 = 列表.map((项) => ({ ...项 }))
  let 总 = 复制.reduce((和, 项) => 和 + 估算消息token(项), 0)
  for (let 轮 = 0; 轮 < 80 && 总 > 可用; 轮 += 1) {
    let 最大索引 = -1
    let 最大token = 0
    for (let i = 0; i < 复制.length; i += 1) {
      const 项 = 复制[i]
      if (项.role === 'user') continue
      const 当前 = 估算消息token(项)
      if (当前 > 最大token) {
        最大索引 = i
        最大token = 当前
      }
    }
    if (最大索引 < 0) {
      // 只剩用户消息仍超预算，才压缩用户消息本身
      const 用户索引 = 复制.map((项) => 项.role).lastIndexOf('user')
      if (用户索引 < 0) break
      最大索引 = 用户索引
      最大token = 估算消息token(复制[用户索引])
    }
    if (最大索引 < 0 || 最大token <= 8) break
    const 目标 = Math.max(8, Math.floor(最大token * 0.6))
    const 压缩后 = 压缩单条消息(复制[最大索引], 目标)
    const 新token = 估算消息token(压缩后)
    if (新token >= 最大token) break
    复制[最大索引] = 压缩后
    总 += 新token - 最大token
  }
  return 复制
}

export function 裁剪上下文(负载: 消息负载[], 预算: number): { 列表: 消息负载[]; 省略数: number } {
  const 系统 = 负载[0]?.role === 'system' ? 负载[0] : undefined
  const 其余 = 系统 ? 负载.slice(1) : 负载
  const 系统token = 系统 ? 估算消息token(系统) : 0
  const 最后用户 = 其余.map((项) => 项.role).lastIndexOf('user')
  if (最后用户 < 0) return { 列表: 负载, 省略数: 0 }

  let 起点 = 最后用户
  let 累计 = 系统token + 其余.slice(起点).reduce((和, 项) => 和 + 估算消息token(项), 0)
  while (起点 > 0) {
    const 前用户 = 其余.slice(0, 起点).map((项) => 项.role).lastIndexOf('user')
    if (前用户 < 0) break
    const 段token = 其余.slice(前用户, 起点).reduce((和, 项) => 和 + 估算消息token(项), 0)
    if (累计 + 段token > 预算) break
    起点 = 前用户
    累计 += 段token
  }

  let 保留 = 其余.slice(起点)
  if (累计 > 预算) {
    保留 = 压缩保留消息到预算(保留, Math.max(800, 预算 - 系统token))
  }
  const 结果 = 系统 ? [系统, ...保留] : 保留
  return { 列表: 结果, 省略数: 其余.length - 保留.length }
}

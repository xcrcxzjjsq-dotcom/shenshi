import type { 消息负载 } from './客户端'

/**
 * 本地 token 估算：没有拿到服务商 usage 时的兜底。
 * 中文按 1 字 1 token，其它按 4 字符 1 token，图片按 1200 token 计。
 * 它只用于预算与用量统计，不等同于服务商账单 token。
 */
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

/** 估算一次请求的输入 token；工具定义也计入上下文 */
export function 估算输入token(消息: 消息负载[], 工具: unknown[]): number {
  let 合计 = 16
  for (const 项 of 消息) 合计 += 估算消息token(项)
  if (工具.length > 0) {
    try {
      合计 += 估算文本token(JSON.stringify(工具))
    } catch {
      // 工具定义不可序列化时忽略
    }
  }
  return Math.max(1, 合计)
}

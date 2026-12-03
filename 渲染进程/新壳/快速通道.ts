import type { 附件内容 } from '../../共享/类型'

/**
 * 应用壳与对话面之间的单向通道。
 *
 * 对话面可能因切换页面而卸载，壳层不能直接持有它的闭包；这里只保存
 * 「发送器 / 新建会话器」和一次性的待发文本，由对话面挂载时消费。
 */
export type 快速发送签名 = (传入?: { 会话id?: string; 文本: string; 附件: 附件内容[]; 团队id?: string }) => Promise<void>

let 发送器: 快速发送签名 | null = null
let 新建器: (() => void) | null = null
let 待发文本 = ''
let 待建会话 = false

export function 注册快速发送器(函数: 快速发送签名 | null): void {
  发送器 = 函数
}

export function 取快速发送器(): 快速发送签名 | null {
  return 发送器
}

export function 注册新建会话器(函数: (() => void) | null): void {
  新建器 = 函数
}

/** 对话面已挂载就直接新建；否则记标记，由对话面挂载后自行处理 */
export function 请求新建会话(): boolean {
  if (新建器) {
    新建器()
    return true
  }
  待建会话 = true
  return false
}

export function 消费待新会话(): boolean {
  if (!待建会话) return false
  待建会话 = false
  return true
}

export function 设快速待发文本(文本: string): void {
  待发文本 = 文本
}

export function 取快速待发文本(): string {
  return 待发文本
}

export function 清空快速待发文本(): void {
  待发文本 = ''
}

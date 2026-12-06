import crypto from 'node:crypto'
import { 广播, 频道 } from './基础/事件总线'

export interface 结构化提问请求 {
  id: string
  会话id: string
  question: string
  options: string[]
  allow_custom: boolean
  multiple: boolean
  default_text?: string
}

export interface 结构化提问回答 {
  id: string
  回答: string | string[]
  自定义输入?: string
}

interface 待提问项 {
  收尾: (回答: 结构化提问回答 | null) => void
  会话id: string
  超时id: NodeJS.Timeout | null
}

const 待提问 = new Map<string, 待提问项>()

/** 主进程工具调用 ask_user_question → 渲染层弹窗等待用户回答 */
export function 请求结构化提问(
  请求: Omit<结构化提问请求, 'id'>,
  超时Ms = 15 * 60 * 1000 // 15 分钟
): Promise<结构化提问回答 | null> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID()
    let 已返回 = false
    let 超时id: NodeJS.Timeout | null = null
    const 收尾 = (回答: 结构化提问回答 | null) => {
      if (已返回) return
      已返回 = true
      if (超时id) clearTimeout(超时id)
      待提问.delete(id)
      resolve(回答)
    }
    超时id = setTimeout(() => {
      // 超时 → 返回 null，让代理循环收到"用户没回答"继续收尾，避免整个会话卡死
      收尾(null)
      广播(频道.聊天, {
        type: '结构化提问超时',
        conversationId: 请求.会话id,
        id
      })
    }, 超时Ms)
    待提问.set(id, { 收尾, 会话id: 请求.会话id, 超时id })
    // 广播 payload 必须用 conversationId（驼峰，和所有聊天事件一致）
    广播(频道.聊天, {
      type: '结构化提问',
      conversationId: 请求.会话id,
      id,
      question: 请求.question,
      options: 请求.options,
      allow_custom: 请求.allow_custom,
      multiple: 请求.multiple,
      default_text: 请求.default_text
    })
  })
}

/** 渲染层回答后调用，把结果回传 */
export function 处理结构化提问回答(回答: 结构化提问回答): void {
  const 待处理 = 待提问.get(回答.id)
  if (!待处理) {
    // 可能已经超时或被取消
    广播(频道.聊天, { type: '结构化提问取消', id: 回答.id, reason: '未找到待处理请求' })
    return
  }
  待处理.收尾(回答)
}

/** 会话取消时，把该会话下所有待提问都返回 null */
export function 取消会话结构化提问(会话id: string): void {
  for (const [id, 项] of 待提问.entries()) {
    if (项.会话id === 会话id) {
      项.收尾(null)
    }
  }
}

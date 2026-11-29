/**
 * 系统通知工具：把结论推到桌面通知栏，用于长任务跑完后提醒。
 * 没有文件、网络或进程副作用，不触发二次确认；系统不支持通知时明确失败。
 */
import { Notification } from 'electron'
import type { 工具上下文, 工具结果 } from './类型'
import { 取文本 } from './类型'

export async function 通知工具(参数: Record<string, unknown>, _ctx: 工具上下文): Promise<工具结果> {
  const 标题 = 取文本(参数, 'title', true).trim().slice(0, 80) || '神识'
  const 正文 = 取文本(参数, 'body').trim().slice(0, 400)
  if (!Notification.isSupported()) {
    return { ok: false, content: '❌ 当前系统不支持桌面通知（可能被系统策略禁用），本次未发送。' }
  }
  const 通知 = new Notification({ title: 标题, body: 正文 || '任务已完成', silent: false })
  通知.show()
  return {
    ok: true,
    content: `✅ 已发送系统通知：${标题}${正文 ? ` · ${正文}` : ''}`
  }
}

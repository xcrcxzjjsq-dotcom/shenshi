/**
 * 聊天 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import type { 发送请求 } from '../../共享/类型'
import { 是否生成中, 编辑并重发, 重新生成回答, 运行对话, 停止生成 } from '../模型/代理循环'
import { 取任务工作区, 取任务执行模式 } from '../任务/任务工作区'
import { 记录工作区基线 } from '../任务/工作区基线'
import { 停止对话, 提交对话, 是否排队或运行中, 设置对话执行器 } from '../任务/对话队列'
import { 删除消息, 删除消息及之后, 取消息, 最后用户消息 } from '../数据层/消息仓库'
import { 触碰会话 } from '../数据层/会话仓库'
import type { 注册器 } from './基础'

export function 注册聊天通道(注册通道: 注册器): void {
  注册通道('聊天:发送', (_事件, 请求: 发送请求) => {
    if (!请求 || typeof 请求.conversationId !== 'string' || 请求.conversationId.length === 0) {
      return { ok: false, message: '发送请求缺少会话 id' }
    }
    if (typeof 请求.text !== 'string') {
      return { ok: false, message: '发送请求的文本格式不正确' }
    }
    if (是否生成中(请求.conversationId)) {
      return { ok: false, message: '该会话正在生成中，请先等待完成或点停止' }
    }
    const 任务目录 = 取任务工作区(请求.conversationId)
    const 执行模式 = 取任务执行模式(请求.conversationId)
    if (任务目录) {
      try {
        记录工作区基线(请求.conversationId, 任务目录)
      } catch {
        // 基线只用于结果区对比，采集失败不能挡住本轮对话
      }
    }
    return 提交对话(请求, {
      ...(任务目录 ? { 工作目录: 任务目录, 编码根: 任务目录 } : {}),
      执行模式
    })
  })
  注册通道('聊天:是否生成中', (_事件, 会话id: string) => 是否生成中(会话id) || 是否排队或运行中(会话id))
  注册通道('聊天:重新生成', (_事件, 会话id: string) => {
    if (!会话id) return { ok: false, message: '缺少会话 id' }
    return 重新生成回答(会话id)
  })
  注册通道('聊天:编辑重发', (_事件, 会话id: string, 消息id: string, 新内容: string) => {
    if (!会话id || !消息id) return { ok: false, message: '缺少会话或消息 id' }
    return 编辑并重发(会话id, 消息id, String(新内容 || ''))
  })
  注册通道('聊天:撤回本轮', (_事件, 会话id: string, 消息id: string) => {
    if (!会话id || !消息id) return { ok: false, 已删除: 0, message: '缺少会话或消息 id' }
    if (是否生成中(会话id)) {
      return { ok: false, 已删除: 0, message: '当前会话还在生成，请先停止后再撤回' }
    }
    const 最后一条 = 最后用户消息(会话id)
    if (!最后一条) return { ok: false, 已删除: 0, message: '这个对话里没有可撤回的提问' }
    if (最后一条.id !== 消息id) {
      return { ok: false, 已删除: 0, message: '只能撤回最后一轮提问，避免误删后面的对话' }
    }
    const 原消息 = 取消息(会话id, 消息id)
    if (!原消息) return { ok: false, 已删除: 0, message: '这条提问已经不存在' }
    const 已删除 = 删除消息及之后(会话id, 消息id)
    触碰会话(会话id)
    return {
      ok: 已删除 > 0,
      已删除,
      恢复消息: 原消息,
      message: 已删除 > 0 ? `已撤回这一轮提问，删除 ${已删除} 条消息` : '没有删除任何消息'
    }
  })
  注册通道('聊天:删除消息', (_事件, 会话id: string, 消息id: string) => {
    if (!会话id || !消息id) return { ok: false, message: '缺少会话或消息 id' }
    if (是否生成中(会话id) || 是否排队或运行中(会话id)) {
      return { ok: false, message: '当前会话还在生成，请先停止后再删除' }
    }
    const 原消息 = 取消息(会话id, 消息id)
    if (!原消息) return { ok: false, message: '这条回复已经不存在' }
    if (原消息.role !== 'assistant') return { ok: false, message: '这里只能删除助手回复' }
    删除消息(消息id)
    触碰会话(会话id)
    return { ok: true, message: '已删除这条回复' }
  })
  注册通道('聊天:停止', (_事件, 会话id: string) => {
    停止对话(会话id)
  })
}

/**
 * 把对话队列的执行器接到代理循环上。
 * 由 `ipc.ts` 的统一注册入口调用一次；放在本域是因为它属于聊天链路，
 * 不属于应用级行为。
 */
export function 接线对话执行器(): void {
  设置对话执行器(运行对话, 停止生成)
}

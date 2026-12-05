/**
 * 兼容层：保留旧的对话入口名称，实际全部走「模型中枢」。
 *
 * 新代码应直接使用 主进程/模型中枢/服务。这里只负责把旧签名
 * （设置 + 消息 + 工具 + 信号 + 会话id）转成中枢的解析结果，
 * 让代理循环、编排、定时等既有调用点无需同时改动。
 */
import type { 应用设置, 模型列表结果, 连接测试结果 } from '../../共享/类型'
import {
  中枢流式对话,
  中枢一次性对话,
  解析聊天目标,
  解析运行设置兼容,
  拉取供应商模型
} from '../模型中枢/服务'
import { 检测端点, 补全地址, 补全模型列表地址, type 消息负载, type 补全事件 } from '../模型中枢/传输'

export type { 消息内容, 消息负载, 补全事件 } from '../模型中枢/传输'
export { 模型请求错误 } from '../模型中枢/传输'
export { 补全地址, 补全模型列表地址 } from '../模型中枢/传输'

/** 解析旧设置里的自定义请求头；保留导出给兼容调用方 */
export function 解析自定义请求头(原文: string): Record<string, string> {
  const 文本 = String(原文 || '').trim()
  if (!文本) return {}
  try {
    const 值 = JSON.parse(文本) as unknown
    if (!值 || typeof 值 !== 'object' || Array.isArray(值)) {
      throw new Error('自定义请求头必须是 JSON 对象')
    }
    const 结果: Record<string, string> = {}
    for (const [键, 内容] of Object.entries(值 as Record<string, unknown>)) {
      if (typeof 内容 !== 'string') throw new Error(`请求头「${键}」的值必须是字符串`)
      if (/[\r\n]/.test(键) || /[\r\n]/.test(内容)) throw new Error(`请求头「${键}」不能包含换行`)
      结果[键] = 内容
    }
    return 结果
  } catch (错误) {
    throw new Error(错误 instanceof Error ? 错误.message : String(错误))
  }
}

/** 流式对话：云端与本机统一走中枢 */
export async function* 流式对话(
  设置: 应用设置,
  _消息: 消息负载[],
  工具: unknown[],
  信号?: AbortSignal,
  会话id?: string,
  选项: { 记录用量?: boolean; 直连?: boolean; 技能?: string; 空闲超时毫秒?: number; 模型id?: string } = {}
): AsyncGenerator<补全事件> {
  yield* 中枢流式对话(
    设置,
    _消息,
    工具,
    信号,
    会话id,
    { 记录用量: 选项.记录用量, 技能: 选项.技能, 模型id: 选项.模型id, 空闲超时毫秒: 选项.空闲超时毫秒 }
  )
}

/** 非流式一次性对话：后台抽取、标题、记忆等 */
export async function 一次性对话(
  设置: 应用设置,
  消息: 消息负载[],
  选项: { temperature?: number; maxTokens?: number; 记录用量?: boolean; 直连?: boolean; 超时毫秒?: number; 允许思考?: boolean; 用途?: '标题' | '记忆' | '视觉' | '嵌入' | '通用' } = {}
): Promise<string> {
  return 中枢一次性对话(设置, 消息, {
    temperature: 选项.temperature,
    maxTokens: 选项.maxTokens,
    允许思考: 选项.允许思考,
    用途: 选项.用途
  })
}

/** 测试连接：按当前模型解析出的端点做一次轻量探测 */
export async function 测试模型连接(
  设置: 应用设置,
  _选项?: { 记录用量?: boolean }
): Promise<连接测试结果> {
  try {
    const 解析 = await 解析聊天目标(设置)
    const 结果 = await 检测端点({
      baseUrl: 解析.目标.baseUrl,
      头: 解析.目标.头,
      协议: 'openai'
    })
    return { ok: 结果.ok, message: 结果.message, model: 解析.模型.名称 }
  } catch (错误) {
    return { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误) }
  }
}

/** 拉取模型列表：读取当前模型所属供应商的 /models */
export async function 拉取模型列表(设置: 应用设置): Promise<模型列表结果> {
  try {
    const 解析 = await 解析聊天目标(设置)
    if (!解析.模型.供应商id) {
      return { ok: false, message: '本地模型没有可拉取的远程模型列表', models: [] }
    }
    const 列表 = await 拉取供应商模型(解析.模型.供应商id)
    return { ok: true, message: `已读取 ${列表.length} 个模型`, models: 列表 }
  } catch (错误) {
    return { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误), models: [] }
  }
}

/** 旧调用方仍在用的显式地址补全（测试、诊断） */
export function 旧补全地址(baseUrl: string, 自定义路径 = ''): string {
  return 补全地址(baseUrl, 自定义路径)
}

/** 旧调用方仍在用的模型列表地址补全 */
export function 旧补全模型列表地址(baseUrl: string, 自定义路径 = ''): string {
  return 补全模型列表地址(baseUrl, 自定义路径)
}

/** 旧调用方仍需要「运行模式解析」的结果结构 */
export { 解析运行设置兼容 as 解析运行设置 }

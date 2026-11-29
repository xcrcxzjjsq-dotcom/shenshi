import type { 应用设置 } from '../../共享/类型'
import type { 推理计划, 推理快照, 推理操作结果 } from '../../共享/推理'
import { 读取设置, 保存设置 } from '../数据层/设置仓库'
import { 探测硬件 } from './硬件探测'
import { 读取模型档案 } from './GGUF解析'
import { 当前模型文件, 计划转设置, 规划运行 } from './规划'
import { 读取后端状态, 启动后端, 停止后端 } from './后端'
import { 兼容服务状态, 启动兼容服务, 停止兼容服务, 重启兼容服务, 实测一次 } from './服务'
import { 读取MCP状态, 重载MCP } from './MCP'
import { 读取CDP状态, 连接CDP, CDP操作, 探测CDP端口, 关闭CDP } from './CDP'
import { 读取并发统计 } from './并发'
import { 运行多智能体任务 } from './多智能体'
import { 广播 } from '../事件总线'

let 最近计划: 推理计划 | null = null

function 设置摘要(设置: 应用设置): 推理快照['设置'] {
  return {
    自动调优: Boolean(设置.推理自动调优),
    当前后端: '内置GGUF',
    服务端口: Number(设置.推理服务端口) || 8099,
    并发上限: Number(设置.推理并发上限) || 2
  }
}

/** 生成计划：路径缺省时取当前模型条目的 GGUF */
export async function 生成计划(设置 = 读取设置(), 模式: '自动' | '手动' = '自动'): Promise<推理计划> {
  const 文件 = 当前模型文件(设置)
  if (!文件) throw new Error('当前模型没有本地 GGUF 文件，请先在模型库添加并设为当前')
  const 硬件 = await 探测硬件({}, true)
  const 模型 = 读取模型档案(文件)
  const 计划 = 规划运行(硬件, 模型, 设置, 模式)
  最近计划 = 计划
  return 计划
}

/** 汇总一次界面需要的全部状态（不抛错，个别模块失败只体现在各自错误字段） */
export async function 读取快照(设置 = 读取设置()): Promise<推理快照> {
  const 硬件 = await 探测硬件({})
  return {
    硬件,
    计划: 最近计划,
    后端状态: await 读取后端状态(设置),
    服务: 兼容服务状态(),
    MCP: 读取MCP状态(),
    CDP: 读取CDP状态(),
    设置: 设置摘要(设置)
  }
}

/** 应用计划：写设置 → 重启后端 → 重启兼容服务（只做用户点过的那一步） */
export async function 应用计划(计划: 推理计划): Promise<推理操作结果> {
  const 补丁 = 计划转设置(计划)
  const 新设置 = 保存设置(补丁)
  广播('推理:事件', { type: '计划已应用', 后端: 计划.后端 })
  let 消息 = `已应用 ${计划.后端} 参数：ctx ${计划.参数.上下文长度}、GPU 层 ${计划.参数.GPU层数}、KV ${计划.参数.KV缓存}`
  if (新设置.推理服务启用) {
    await 重启兼容服务()
    消息 += '；兼容服务已按新参数重启'
  }
  return { 成功: true, 消息, 计划, 快照: await 读取快照(新设置) }
}

/** 一键预校验：硬件 → 模型 → 计划 → 风险结论（不写设置、不启动） */
export async function 预校验(设置 = 读取设置()): Promise<推理操作结果> {
  try {
    const 计划 = await 生成计划(设置, 设置.推理自动调优 ? '自动' : '手动')
    return {
      成功: 计划.风险 !== '溢出',
      消息: `${计划.风险}：${计划.风险说明}`,
      计划
    }
  } catch (错误) {
    return { 成功: false, 消息: 错误 instanceof Error ? 错误.message : String(错误) }
  }
}

export async function 打开兼容服务(): Promise<推理操作结果> {
  const 设置 = 读取设置()
  // 手动点「启动服务」本身就是启用意图，避免用户点了没反应
  const 补丁 = 设置.推理服务启用 ? 设置 : 保存设置({ 推理服务启用: true })
  const 状态 = await 启动兼容服务()
  if (!状态.运行中) {
    保存设置({ 推理服务启用: 设置.推理服务启用 })
    return { 成功: false, 消息: 状态.错误 || '启动失败' }
  }
  return { 成功: true, 消息: `推理服务已监听 ${状态.地址}`, 快照: await 读取快照(补丁) }
}

export async function 关闭兼容服务(): Promise<推理操作结果> {
  await 停止兼容服务()
  return { 成功: true, 消息: '推理服务已停止' }
}

export async function 拉起后端(): Promise<推理操作结果> {
  const 设置 = 读取设置()
  const 结果 = await 启动后端(设置)
  return { 成功: 结果.成功, 消息: 结果.消息 }
}

export async function 关掉后端(): Promise<推理操作结果> {
  const 结果 = await 停止后端()
  return { 成功: 结果.成功, 消息: 结果.消息 }
}

export async function 检查MCP(): Promise<推理快照['MCP']> {
  const 设置 = 读取设置()
  return 重载MCP(设置)
}

export async function 连接浏览器(端口?: number): Promise<推理操作结果> {
  const 设置 = 读取设置()
  const 目标端口 = Number(端口) || Number(设置.推理CDP端口) || (await 探测CDP端口([9222, 9223, 9229]))
  if (!目标端口) return { 成功: false, 消息: '没有探测到可用的调试端口：请用 --remote-debugging-port=9222 启动 Chrome/Edge' }
  const 状态 = await 连接CDP(目标端口)
  if (状态.已连接) 保存设置({ 推理CDP端口: 目标端口 })
  return { 成功: 状态.已连接, 消息: 状态.已连接 ? `已连接 ${状态.浏览器}（${状态.页面.length} 个页面）` : 状态.最近错误 || '连接失败' }
}

export async function 浏览器操作(动作: string, 参数: Record<string, unknown>): Promise<unknown> {
  return CDP操作(动作, 参数)
}

export async function 断开浏览器(): Promise<void> {
  关闭CDP()
}

export async function 跑多智能体(目标: string) {
  return 运行多智能体任务(目标, 读取设置())
}

export async function 实测(设置 = 读取设置()) {
  return 实测一次(设置)
}

export function 并发() {
  return 读取并发统计()
}

export async function 启动时自动接入(): Promise<void> {
  const 设置 = 读取设置()
  if (设置.推理CDP自动连接) {
    void 连接浏览器(设置.推理CDP端口).catch(() => undefined)
  }
  if (设置.推理MCP启用) {
    void 重载MCP(设置).catch(() => undefined)
  }
  if (设置.推理服务启用) {
    void 启动兼容服务().catch(() => undefined)
  }
}


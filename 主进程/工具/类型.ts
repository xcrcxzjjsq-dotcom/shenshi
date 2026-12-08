import type { 应用设置, AI权限 } from '../../共享/类型'
import type { 智能体命令沙箱 } from '../../共享/智能体'

/** 工具成功写出的真实文件/目录；由工具自己声明，代理循环统一登记 */
export interface 工具产物 {
  path: string
  kind?: '文件' | '目录'
}

export interface 工具结果 {
  ok: boolean
  content: string
  /** 本次成功产生的产物；未声明的旧工具由统一登记器按参数兼容推断 */
  artifacts?: 工具产物[]
  /** 命令工具的执行事实，由代理循环补写到对应权限记录 */
  sandbox?: 智能体命令沙箱
  /** 限时守卫已判定超时，但底层工具仍未确认结束；界面/账本应提示不要重试 */
  stillRunning?: boolean
}

export interface 确认参数 {
  title: string
  detail: string
  risk: string
  kind: 'command' | 'file' | 'other'
  /** 触发确认的工具名；用于「本会话都允许」归类 */
  类别?: string
  /** 由代理循环注入，停止该会话时撤回待确认 */
  会话id?: string
}

export interface 工具上下文 {
  conversationId: string
  /** 本轮任务 id；派生工具拿它当父 runId 前缀 */
  runId?: string
  /** 编码工作区根；子智能体传自己的副本，避免和用户真实项目根串台 */
  编码根?: string
  设置: 应用设置
  工作目录: string
  /** 本会话的 AI 权限；旧调用不传时按标准处理 */
  权限?: AI权限
  /** 神识 安装目录；高权限会话可写，普通会话只读 */
  安装目录?: string
  /** 「始终询问」入口已确认后，本次工具内部不再重复弹出同一操作的确认 */
  已通过入口确认?: boolean
  /** 本轮执行状态：载入过的技能、是否出现工具失败，供结束/catch 回写成败 */
  本轮状态?: {
    载入技能: string[]
    有工具失败: boolean
  }
  /** 模型通过 update_plan 更新当前任务计划；由代理循环写入任务账本 */
  记录计划?: (计划: Array<{ 步骤: string; 状态: 'pending' | 'in_progress' | 'completed' | 'failed'; 验收?: string }>) => void
  /** 本轮允许调用的工具名；未提供表示不额外限制，空数组表示全部禁止 */
  工具白名单?: string[]
  /** 限时守卫超时/用户中止时传入；长命令应监听并杀掉进程树 */
  signal?: AbortSignal
  请求确认(请求: 确认参数): Promise<boolean>
}

export function 取文本(参数: Record<string, unknown>, 键: string, 必填 = false): string {
  const 值 = 参数[键]
  if (值 === undefined || 值 === null) {
    if (必填) throw new Error(`缺少参数：${键}`)
    return ''
  }
  return String(值)
}

export function 取数字(参数: Record<string, unknown>, 键: string, 默认值: number): number {
  const 值 = Number(参数[键])
  return Number.isFinite(值) ? 值 : 默认值
}

export function 取布尔(参数: Record<string, unknown>, 键: string, 默认值 = false): boolean {
  const 值 = 参数[键]
  if (typeof 值 === 'boolean') return 值
  if (值 === 'true' || 值 === '1') return true
  if (值 === 'false' || 值 === '0') return false
  return 默认值
}


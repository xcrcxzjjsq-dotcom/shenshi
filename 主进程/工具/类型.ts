import type { 应用设置 } from '../../共享/类型'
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
  /** 沙箱/用户拒绝，工具没有真正执行；账本单独记，不按工具失败计分 */
  拒绝?: boolean
  /** 行为规则沙箱放行后追加的临时根，只在本次工具调用内有效 */
  临时根?: string[]
}

export interface 工具上下文 {
  conversationId: string
  /** 本轮任务 id；派生工具拿它当父 runId 前缀 */
  runId?: string
  /** 编码工作区根；子智能体传自己的副本，避免和用户真实项目根串台 */
  编码根?: string
  设置: 应用设置
  工作目录: string
  /** 神识 安装目录；只读，不允许 AI 写入 */
  安装目录?: string
  /** 当前执行场景；定时任务与子智能体没有交互式放行窗口 */
  执行场景?: '交互' | '定时任务' | '子智能体'
  /** 定时任务是否被用户显式允许写当前工作区；其它外部路径仍拒绝 */
  允许工作区写入?: boolean
  /** 行为规则沙箱为本次调用追加的临时根；只在当前工具调用内有效 */
  临时根?: string[]
  /** 用户已明确放行本机/内网 HTTP 抓取；只在当前工具调用内有效 */
  允许内网?: boolean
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

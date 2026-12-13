import { 本地键, 读本地对象, 写本地对象 } from './壳工具'
import type { 工作模式 } from '../../共享/类型'
import { 取工作模式 } from '../../共享/工作模式策略'

export type { 工作模式 }
export { 取工作模式 }

/** 对话工作台的三态入口；产品模式决定右栏默认块，主进程再把它收口到执行方式与工具白名单。 */

export type 工作模式默认视图 = '上下文' | '概览' | '编码'

export interface 工作模式项 {
  键: 工作模式
  名: string
  说明: string
  输入提示: string
  默认视图: 工作模式默认视图
}

export const 工作模式项们: 工作模式项[] = [
  {
    键: '对话',
    名: '对话',
    说明: '围绕问题讨论与回答',
    输入提示: '描述问题；输入 # 引用文件，@ 引用能力，/ 打开命令',
    默认视图: '上下文'
  },
  {
    键: '工作',
    名: '工作',
    说明: '推进多步任务与产物',
    输入提示: '描述要完成的工作；输入 # 引用文件，@ 引用能力',
    默认视图: '概览'
  },
  {
    键: '编码',
    名: '编码',
    说明: '聚焦代码、终端与变更',
    输入提示: '描述要改的代码；输入 # 引用文件，@ 引用能力',
    默认视图: '编码'
  }
]

export const 工作模式默认视图: Record<工作模式, 工作模式默认视图> = {
  对话: '上下文',
  工作: '概览',
  编码: '编码'
}

function 有效映射(值: unknown): Partial<Record<string, 工作模式>> {
  if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return {}
  const 结果: Partial<Record<string, 工作模式>> = {}
  for (const [键, 模式] of Object.entries(值 as Record<string, unknown>)) {
    const 会话id = 键.trim()
    if (会话id && (模式 === '对话' || 模式 === '工作' || 模式 === '编码')) 结果[会话id] = 模式
  }
  return 结果
}

export function 读工作模式映射(): Partial<Record<string, 工作模式>> {
  return 有效映射(读本地对象<unknown>(本地键.工作模式))
}

export function 写工作模式映射(映射: Partial<Record<string, 工作模式>>): void {
  const 条目 = Object.entries(映射).slice(-200)
  写本地对象(本地键.工作模式, Object.fromEntries(条目))
}

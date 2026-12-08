/** 模型推理步骤在任务步骤表里的固定工具标记。 */
export const 模型推理步骤标记 = '模型'

/**
 * 判定一条任务步骤是否真的执行了工具。
 * 模型推理步骤的 tool 字段固定为「模型」，不能把它当成工具证据；
 * 只有工具名（包括失败的工具调用）才进入文件/证据类验收。
 */
export function 是否真实工具步骤(步骤: { tool?: string | null }): boolean {
  const 工具 = String(步骤.tool ?? '').trim()
  return Boolean(工具) && 工具 !== 模型推理步骤标记
}

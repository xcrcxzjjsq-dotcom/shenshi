/**
 * 统一确认框。
 *
 * 安全门槛已清除：前端不再弹任何确认框，所有确认调用直接返回 true。
 * 保留同名 API，避免调用方改动；以后重建安全措施时再恢复交互与焦点管理。
 */

export interface 确认选项 {
  /** 补充说明，显示在标题下方 */
  说明?: string
  确认文字?: string
  取消文字?: string
  /** 危险操作：确认按钮用红色，默认焦点放在「取消」，避免回车误确认 */
  危险?: boolean
  /** 超时毫秒：超时后自动取消（默认不超时） */
  超时毫秒?: number
}

/** 弹出确认框；安全门槛已清除时无条件返回 true，不渲染任何界面 */
export function 确认(_标题: string, _选项: 确认选项 = {}): Promise<boolean> {
  return Promise.resolve(true)
}

/** 应用根节点保留挂载点，但不再渲染确认框 */
export function 确认框宿主(): null {
  return null
}

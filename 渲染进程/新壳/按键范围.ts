/**
 * 快捷键的三层作用域：全局 / 弹层 / 控件。
 *
 * 规则很简单：只要事件发生在「打开着的弹层」里，或者正处于输入法组合中，
 * 全局快捷键就该让路 —— 否则用户在确认框里按 Esc 会同时关掉底下的面板，
 * 在输入框里按 Ctrl+K 会抢走焦点。
 *
 * 约定两个标记：
 *   data-弹层="是"      —— 模态/浮层根节点，Esc 与全局热键到此为止
 *   data-禁全局键="是"  —— 单个控件（例如命令输入框、代码编辑器）要求独占键盘
 */
export function 忽略全局键(事件: KeyboardEvent, 目标?: EventTarget | null): boolean {
  if (事件.isComposing) return true
  const 节点 = (目标 ?? 事件.target) as Element | null
  if (!节点 || typeof 节点.closest !== 'function') return false
  return Boolean(节点.closest('[data-弹层="是"], [data-禁全局键="是"]'))
}

/** 当前有没有打开着的弹层：用于「弹层存在时全局面板不再响应」的判断 */
export function 有弹层打开(): boolean {
  return Boolean(document.querySelector('[data-弹层="是"]'))
}

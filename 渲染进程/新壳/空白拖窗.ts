import { 桥 } from '../接口/桥接'

/**
 * 空白区拖窗。
 *
 * 只把“没有控件、没有正文”的空白命中当成窗口拖动；
 * 卡片空白、卡片间隙、底栏空白、导航背景都算；输入框、按钮、菜单、
 * 消息本体、文字、卡片标题和缩放柄全部排除，避免抢走文本选择、
 * 卡片拖动、长按排序、面板缩放等既有动作。
 * 鼠标按下后先等 4px 位移再真正移动窗口，单纯点击空白仍按普通点击处理。
 * 同一套空白判断也用于右键：右键空白处呼出最小化 / 最大化 / 关闭。
 */

const 排除选择器 = [
  'button',
  'a',
  'input',
  'textarea',
  'select',
  'option',
  'label',
  'summary',
  '[contenteditable="true"]',
  '[draggable="true"]',
  '[role="button"]',
  '[role="menuitem"]',
  '[role="tab"]',
  '[role="slider"]',
  '[role="separator"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="textbox"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[data-不拖窗口="是"]',
  '.x-拖拽带',
  '.x-作曲器',
  '.x-作曲卡',
  '.x-页面坞钮',
  '.x-导航按钮',
  '.x-导航项',
  '.x-设置入口',
  '.x-消息',
  '.x-富文本',
  '.x-卡头',
  '.x-卡缩',
  '.x-主题卡',
  '.x-代码块',
  '.x-标签菜单',
  '.x-输入右键',
  'img',
  'svg',
  'canvas',
  'video',
  'audio',
  'p',
  'span',
  'strong',
  'small',
  'em',
  'b',
  'i',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'td',
  'th',
  'pre',
  'code',
  'blockquote',
  'time'
].join(',')

function 是空白(目标: Element): 目标 is HTMLElement {
  if (!(目标 instanceof HTMLElement)) return false
  if (目标.closest(排除选择器)) return false
  if (!目标.closest('.x-壳')) return false
  if (目标 === document.body || 目标 === document.documentElement) return false

  // 自身直接挂着可见文字的不算空白，避免把正文段落当成拖拽区。
  for (const 子 of Array.from(目标.childNodes)) {
    if (子.nodeType === Node.TEXT_NODE && 子.textContent?.trim()) return false
  }

  const 矩形 = 目标.getBoundingClientRect()
  if (矩形.width < 6 || 矩形.height < 6 || 矩形.width * 矩形.height < 100) return false

  const 样式 = getComputedStyle(目标)
  if (样式.display === 'none' || 样式.visibility === 'hidden' || Number(样式.opacity) === 0) return false
  if (样式.cursor === 'text') return false
  return true
}

type 空白拖窗选项 = {
  on空白右键?: (位置: { x: number; y: number }) => void
}

/**
 * 右键空白处：和拖窗用同一套“空白”判断，但额外放行顶部 8px 拖拽带。
 * 拖拽带本身不参与自定义拖动，只作为窗口标题栏的空白右键入口。
 */
function 可作为窗口右键(目标: Element): boolean {
  if (目标.closest('.x-拖拽带')) return true
  return 是空白(目标)
}

export function 安装空白拖窗(选项: 空白拖窗选项 = {}): () => void {
  let 候选: { id: number; x: number; y: number; 壳: HTMLElement } | null = null
  let 已启动 = false
  let 拖动壳: HTMLElement | null = null

  const 结束 = (事件?: PointerEvent) => {
    候选 = null
    if (!已启动) return
    已启动 = false
    const 壳 = 拖动壳
    拖动壳 = null
    if (壳 && 事件 && 壳.hasPointerCapture(事件.pointerId)) {
      try {
        壳.releasePointerCapture(事件.pointerId)
      } catch {
        // 指针已经释放时忽略。
      }
    }
    void 桥.系统.窗口控制.停止拖动().catch(() => undefined)
  }

  const 按下 = (事件: PointerEvent) => {
    if (事件.pointerType !== 'mouse' || 事件.button !== 0 || !事件.isPrimary) return
    if (候选 || 已启动) return
    const 目标 = 事件.target instanceof Element ? 事件.target : null
    if (!目标 || !是空白(目标)) return
    const 壳 = 目标.closest<HTMLElement>('.x-壳')
    if (!壳) return
    候选 = { id: 事件.pointerId, x: 事件.clientX, y: 事件.clientY, 壳 }
  }

  const 移动 = (事件: PointerEvent) => {
    if (!候选 || 事件.pointerId !== 候选.id) return
    if ((事件.buttons & 1) === 0) {
      候选 = null
      return
    }
    if (Math.hypot(事件.clientX - 候选.x, 事件.clientY - 候选.y) < 4) return

    const 壳 = 候选.壳
    候选 = null
    已启动 = true
    拖动壳 = 壳
    try {
      壳.setPointerCapture(事件.pointerId)
    } catch {
      // 某些设备/窗口状态下无法捕获指针；仍继续拖，由 pointerup/blur 收尾。
    }
    void 桥.系统.窗口控制.开始拖动().catch(() => {
      已启动 = false
      拖动壳 = null
    })
  }

  const 失焦 = () => 结束()
  const 可见性 = () => {
    if (document.visibilityState === 'hidden') 结束()
  }
  const 右键 = (事件: MouseEvent) => {
    if (事件.defaultPrevented || 事件.button !== 2) return
    const 目标 = 事件.target instanceof Element ? 事件.target : null
    if (!目标 || !可作为窗口右键(目标)) return
    事件.preventDefault()
    选项.on空白右键?.({ x: 事件.clientX, y: 事件.clientY })
  }

  document.addEventListener('pointerdown', 按下)
  window.addEventListener('pointermove', 移动)
  window.addEventListener('pointerup', 结束)
  window.addEventListener('pointercancel', 结束)
  window.addEventListener('blur', 失焦)
  document.addEventListener('visibilitychange', 可见性)
  document.addEventListener('contextmenu', 右键)

  return () => {
    结束()
    document.removeEventListener('pointerdown', 按下)
    window.removeEventListener('pointermove', 移动)
    window.removeEventListener('pointerup', 结束)
    window.removeEventListener('pointercancel', 结束)
    window.removeEventListener('blur', 失焦)
    document.removeEventListener('visibilitychange', 可见性)
    document.removeEventListener('contextmenu', 右键)
  }
}

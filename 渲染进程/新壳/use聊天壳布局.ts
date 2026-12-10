import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

export type 聊天壳布局 = {
  x: number
  y: number
  宽: number
  高: number
}

const 布局键 = '神识.聊天壳.布局.v1'
const 置顶键 = '神识.聊天壳.置顶.v1'
const 最小宽 = 360
const 最小高 = 220

function 读布局(): 聊天壳布局 | null {
  try {
    const 原 = JSON.parse(window.localStorage.getItem(布局键) || 'null') as Partial<聊天壳布局> | null
    if (!原) return null
    const x = Number(原.x)
    const y = Number(原.y)
    const 宽 = Number(原.宽)
    const 高 = Number(原.高)
    if (![x, y, 宽, 高].every(Number.isFinite)) return null
    if (宽 < 最小宽 || 高 < 最小高) return null
    return { x: Math.max(0, x), y: Math.max(0, y), 宽, 高 }
  } catch {
    return null
  }
}

function 读置顶(): boolean {
  try {
    return window.localStorage.getItem(置顶键) === '1'
  } catch {
    return false
  }
}

function 写布局(值: 聊天壳布局 | null): void {
  try {
    if (值) window.localStorage.setItem(布局键, JSON.stringify(值))
    else window.localStorage.removeItem(布局键)
  } catch {
    // 本地存储不可用时只保留当前会话内的布局
  }
}

export function use聊天壳布局(台引用: RefObject<HTMLDivElement | null>) {
  const [布局, 设布局] = useState<聊天壳布局 | null>(() => 读布局())
  const [置顶, 设置顶] = useState(() => 读置顶())
  const [拖动中, 设拖动中] = useState(false)
  const 手势 = useRef<{
    id: number
    模式: '拖' | '缩放'
    起X: number
    起Y: number
    原: 聊天壳布局
  } | null>(null)

  const 取台尺寸 = () => {
    const 台 = 台引用.current
    return { 宽: 台?.clientWidth || 0, 高: 台?.clientHeight || 0 }
  }

  const 夹紧 = (值: 聊天壳布局): 聊天壳布局 => {
    const 台 = 取台尺寸()
    if (!台.宽 || !台.高) return 值
    const 宽 = Math.max(Math.min(最小宽, 台.宽), Math.min(值.宽, 台.宽))
    const 高 = Math.max(Math.min(最小高, 台.高), Math.min(值.高, 台.高))
    return {
      x: Math.max(0, Math.min(值.x, Math.max(0, 台.宽 - 宽))),
      y: Math.max(0, Math.min(值.y, Math.max(0, 台.高 - 高))),
      宽,
      高
    }
  }

  useEffect(() => {
    写布局(布局)
  }, [布局])

  useEffect(() => {
    try {
      if (置顶) window.localStorage.setItem(置顶键, '1')
      else window.localStorage.removeItem(置顶键)
    } catch {
      // 忽略本地存储失败
    }
  }, [置顶])

  useEffect(() => {
    const 台 = 台引用.current
    if (!台) return
    const 观察 = new ResizeObserver(() => {
      设布局((旧) => (旧 ? 夹紧(旧) : 旧))
    })
    观察.observe(台)
    return () => 观察.disconnect()
  }, [台引用])

  const 结束手势 = () => {
    手势.current = null
    设拖动中(false)
    document.body.style.cursor = ''
    window.removeEventListener('pointermove', 移动, true)
    window.removeEventListener('pointerup', 结束手势, true)
    window.removeEventListener('pointercancel', 结束手势, true)
  }

  const 移动 = (事件: PointerEvent) => {
    const 起 = 手势.current
    if (!起 || 事件.pointerId !== 起.id) return
    const dx = 事件.clientX - 起.起X
    const dy = 事件.clientY - 起.起Y
    if (起.模式 === '拖') {
      设布局((旧) => {
        const 基 = 旧 || 起.原
        return 夹紧({ ...基, x: 起.原.x + dx, y: 起.原.y + dy })
      })
      return
    }
    设布局((旧) => {
      const 基 = 旧 || 起.原
      return 夹紧({ ...基, 宽: 起.原.宽 + dx, 高: 起.原.高 + dy })
    })
  }

  const 起手势 = (事件: ReactPointerEvent<HTMLElement>, 模式: '拖' | '缩放') => {
    if (事件.button !== 0) return
    const 台 = 台引用.current
    const 壳 = (事件.currentTarget.closest('.x-聊天壳') as HTMLElement | null) || null
    if (!台 || !壳) return
    if (模式 === '拖' && (事件.target as Element).closest('button, a, input, textarea, select, [role="menu"], [data-不拖窗口="是"]')) return
    事件.preventDefault()
    const 台框 = 台.getBoundingClientRect()
    const 壳框 = 壳.getBoundingClientRect()
    let 原 = 布局 || {
      x: Math.max(0, Math.round(壳框.left - 台框.left)),
      y: Math.max(0, Math.round(壳框.top - 台框.top)),
      宽: Math.round(壳框.width),
      高: Math.round(壳框.height)
    }
    if (!布局 && 模式 === '拖') {
      // 铺满状态下没有可拖动余量：第一次真正移动时把聊天壳收成一张可摆放的卡片
      const 铺满宽 = 壳框.width >= 台框.width - 8
      const 铺满高 = 壳框.height >= 台框.height - 8
      if (铺满宽 || 铺满高) {
        const 宽 = Math.min(Math.round(台框.width * 0.8), Math.max(最小宽, 台框.width - 48))
        const 高 = Math.min(Math.round(台框.height * 0.8), Math.max(最小高, 台框.height - 48))
        原 = {
          x: Math.max(0, Math.round((台框.width - 宽) / 2)),
          y: Math.max(0, Math.round((台框.height - 高) / 2)),
          宽: Math.max(最小宽, 宽),
          高: Math.max(最小高, 高)
        }
      }
    }
    手势.current = {
      id: 事件.pointerId,
      模式,
      起X: 事件.clientX,
      起Y: 事件.clientY,
      原
    }
    设拖动中(true)
    document.body.style.cursor = 模式 === '拖' ? 'grabbing' : 'nwse-resize'
    // 用捕获阶段接管：聊天头内部有按钮/标题等元素可能阻止冒泡，冒泡监听会漏掉拖动
    window.addEventListener('pointermove', 移动, true)
    window.addEventListener('pointerup', 结束手势, true)
    window.addEventListener('pointercancel', 结束手势, true)
  }

  const 开始拖 = (事件: ReactPointerEvent<HTMLElement>) => 起手势(事件, '拖')
  const 开始缩放 = (事件: ReactPointerEvent<HTMLElement>) => 起手势(事件, '缩放')

  const 重置 = () => {
    设布局(null)
  }

  const 切换置顶 = () => {
    设置顶((旧) => !旧)
  }

  useEffect(() => () => {
    window.removeEventListener('pointermove', 移动, true)
    window.removeEventListener('pointerup', 结束手势, true)
    window.removeEventListener('pointercancel', 结束手势, true)
    document.body.style.cursor = ''
  }, [])

  const 样式: CSSProperties | undefined = 布局
    ? {
        position: 'absolute',
        left: 布局.x,
        top: 布局.y,
        width: 布局.宽,
        height: 布局.高,
        flex: '0 0 auto',
        zIndex: 置顶 ? 30 : 8
      }
    : 置顶
      ? { zIndex: 30 }
      : undefined

  return {
    布局,
    置顶,
    拖动中,
    样式,
    开始拖,
    开始缩放,
    重置,
    切换置顶
  }
}

/**
 * 对话四卡布局：主聊、思考、执行三张卡片的可拖拽、可缩放、可置顶布局。
 * 页面只拿布局状态与事件处理器，不再承载几何计算和全局指针监听。
 */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { 本地键, 读本地对象, 写本地对象 } from './壳工具'

export type 对话卡键 = '主聊' | '思考' | '执行'

export interface 对话卡框 {
  x: number
  y: number
  w: number
  h: number
  z: number
}

export type 对话卡布局 = Record<对话卡键, 对话卡框>

export const 默认对话卡布局: 对话卡布局 = {
  主聊: { x: 0, y: 0, w: 0.62, h: 1, z: 1 },
  思考: { x: 0.62, y: 0, w: 0.38, h: 0.38, z: 2 },
  执行: { x: 0.62, y: 0.38, w: 0.38, h: 0.62, z: 3 }
}

const 卡键表: 对话卡键[] = ['主聊', '思考', '执行']

function 取卡布局(值: unknown): 对话卡布局 {
  if (!值 || typeof 值 !== 'object') return 默认对话卡布局
  const 源 = 值 as Partial<Record<对话卡键, Partial<对话卡框>>>
  const 结果 = { ...默认对话卡布局 }
  for (const 键 of 卡键表) {
    const 项 = 源[键]
    if (!项 || typeof 项 !== 'object') continue
    const 数 = (值: unknown, 回退: number) => (typeof 值 === 'number' && Number.isFinite(值) ? 值 : 回退)
    结果[键] = {
      x: Math.min(1, Math.max(0, 数(项.x, 默认对话卡布局[键].x))),
      y: Math.min(1, Math.max(0, 数(项.y, 默认对话卡布局[键].y))),
      w: Math.min(1, Math.max(0.18, 数(项.w, 默认对话卡布局[键].w))),
      h: Math.min(1, Math.max(0.16, 数(项.h, 默认对话卡布局[键].h))),
      z: Math.max(1, 数(项.z, 默认对话卡布局[键].z))
    }
  }
  return 结果
}

export function use对话四卡(忙: boolean) {
  const [思考卡开, 设思考卡开] = useState(false)
  const [执行卡开, 设执行卡开] = useState(false)
  const [卡布局, 设卡布局] = useState<对话卡布局>(() => 取卡布局(读本地对象<对话卡布局>(本地键.四卡布局)))
  const [拖卡, 设拖卡] = useState<对话卡键 | ''>('')
  const 卡台 = useRef<HTMLDivElement | null>(null)
  const 卡拖动 = useRef<{
    键: 对话卡键
    模式: '移' | '缩'
    起点x: number
    起点y: number
    框: 对话卡框
    台宽: number
    台高: number
  } | null>(null)

  const 上一忙 = useRef(忙)
  useEffect(() => {
    if (上一忙.current && !忙) {
      设思考卡开(false)
      设执行卡开(false)
    }
    上一忙.current = 忙
  }, [忙])

  const 卡置顶 = (键: 对话卡键) => {
    设卡布局((旧) => {
      const 最高 = Math.max(...卡键表.map((项) => 旧[项].z))
      if (旧[键].z === 最高) return 旧
      return { ...旧, [键]: { ...旧[键], z: 最高 + 1 } }
    })
  }

  const 开始卡拖 = (事件: ReactPointerEvent<HTMLElement>, 键: 对话卡键, 模式: '移' | '缩') => {
    if (事件.button !== 0) return
    const 台 = 卡台.current
    if (!台) return
    const 范围 = 台.getBoundingClientRect()
    if (!范围.width || !范围.height) return
    事件.preventDefault()
    事件.stopPropagation()
    卡拖动.current = {
      键,
      模式,
      起点x: 事件.clientX,
      起点y: 事件.clientY,
      框: { ...卡布局[键] },
      台宽: 范围.width,
      台高: 范围.height
    }
    设拖卡(键)
    卡置顶(键)
  }

  useEffect(() => {
    const 移 = (事件: PointerEvent) => {
      const 拖 = 卡拖动.current
      if (!拖) return
      const dx = (事件.clientX - 拖.起点x) / 拖.台宽
      const dy = (事件.clientY - 拖.起点y) / 拖.台高
      设卡布局((旧) => {
        const 原 = 旧[拖.键]
        const 框 = 拖.框
        if (拖.模式 === '移') {
          return {
            ...旧,
            [拖.键]: {
              ...原,
              x: Math.min(1 - 框.w, Math.max(0, 框.x + dx)),
              y: Math.min(1 - 框.h, Math.max(0, 框.y + dy))
            }
          }
        }
        const 最小宽 = Math.min(0.6, Math.max(0.18, 220 / 拖.台宽))
        const 最小高 = Math.min(0.6, Math.max(0.16, 132 / 拖.台高))
        return {
          ...旧,
          [拖.键]: {
            ...原,
            w: Math.min(1 - 框.x, Math.max(最小宽, 框.w + dx)),
            h: Math.min(1 - 框.y, Math.max(最小高, 框.h + dy))
          }
        }
      })
    }
    const 松 = () => {
      if (!卡拖动.current) return
      卡拖动.current = null
      设拖卡('')
      设卡布局((旧) => {
        写本地对象(本地键.四卡布局, 旧)
        return 旧
      })
    }
    window.addEventListener('pointermove', 移)
    window.addEventListener('pointerup', 松)
    window.addEventListener('pointercancel', 松)
    return () => {
      window.removeEventListener('pointermove', 移)
      window.removeEventListener('pointerup', 松)
      window.removeEventListener('pointercancel', 松)
    }
  }, [])

  const 重置卡布局 = () => {
    设卡布局(默认对话卡布局)
    写本地对象(本地键.四卡布局, 默认对话卡布局)
  }

  const 卡框样式 = (键: 对话卡键): CSSProperties => {
    const 框 = 卡布局[键]
    return {
      left: `calc(${框.x * 100}% + 6px)`,
      top: `calc(${框.y * 100}% + 6px)`,
      width: `calc(${框.w * 100}% - 12px)`,
      height: `calc(${框.h * 100}% - 12px)`,
      zIndex: 框.z
    }
  }

  return {
    思考卡开,
    设思考卡开,
    执行卡开,
    设执行卡开,
    卡布局,
    拖卡,
    卡台,
    卡置顶,
    开始卡拖,
    重置卡布局,
    卡框样式
  }
}

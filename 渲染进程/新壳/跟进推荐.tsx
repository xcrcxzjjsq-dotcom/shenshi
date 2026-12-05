import { useEffect, useRef, useState } from 'react'
import { 桥 } from '../接口/桥接'
import type { 跟进建议, 跟进推荐结果 } from '../../共享/跟进推荐'

export interface 跟进推荐条属性 {
  会话id: string
  刷新键: string | number
  on填入: (文本: string) => void
}

export function 跟进推荐条({ 会话id, 刷新键, on填入 }: 跟进推荐条属性) {
  const [结果, 设结果] = useState<跟进推荐结果 | null>(null)
  const [载入, 设载入] = useState(false)
  const 序号 = useRef(0)
  const 已曝光 = useRef(new Set<string>())
  const 会话引用 = useRef(会话id)
  会话引用.current = 会话id

  useEffect(() => {
    if (!会话id) {
      设结果(null)
      return
    }
    let 取消 = false
    const 定时 = window.setTimeout(() => {
      设载入(true)
      const 本次 = ++序号.current
      void 桥.跟进推荐.获取(会话id, 0).then((响应) => {
        if (取消 || 本次 !== 序号.current || 会话引用.current !== 会话id) return
        设结果(响应)
        const 新曝光 = 响应.建议.filter((项) => !已曝光.current.has(`${会话id}:${项.id}`))
        for (const 项 of 新曝光) {
          已曝光.current.add(`${会话id}:${项.id}`)
          void 桥.跟进推荐.反馈({ 会话id, 建议id: 项.id, 标题: 项.标题, 动作: '曝光' }).catch(() => undefined)
        }
      }).catch(() => {
        if (!取消 && 本次 === 序号.current) 设结果(null)
      }).finally(() => {
        if (!取消 && 本次 === 序号.current) 设载入(false)
      })
    }, 450)
    return () => {
      取消 = true
      window.clearTimeout(定时)
    }
  }, [会话id, 刷新键])

  const 采纳 = (项: 跟进建议) => {
    void 桥.跟进推荐.反馈({ 会话id, 建议id: 项.id, 标题: 项.标题, 动作: '采纳' }).catch(() => undefined)
  }

  if (!会话id || !结果?.建议.length) return null

  return (
    <div className="x-推荐文字组" aria-label="智能跟进推荐" aria-busy={载入}>
      {结果.建议.map((项) => (
        <button
          key={项.id}
          type="button"
          className="x-推荐文字项"
          onClick={() => {
            采纳(项)
            on填入(项.提示词)
          }}
        >
          {项.标题}
        </button>
      ))}
    </div>
  )
}

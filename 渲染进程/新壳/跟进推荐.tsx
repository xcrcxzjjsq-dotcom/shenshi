import { useCallback, useEffect, useRef, useState } from 'react'
import { 桥 } from '../接口/桥接'
import type { 跟进建议, 跟进推荐结果 } from '../../共享/跟进推荐'

export interface 跟进推荐条属性 {
  会话id: string
  刷新键: string | number
  /** true=每轮回答后自动请求；false=只显示手动生成入口 */
  自动: boolean
  on填入: (文本: string) => void
}

export function 跟进推荐条({ 会话id, 刷新键, 自动, on填入 }: 跟进推荐条属性) {
  const [结果, 设结果] = useState<跟进推荐结果 | null>(null)
  const [载入, 设载入] = useState(false)
  const 序号 = useRef(0)
  const 已曝光 = useRef(new Set<string>())
  const 会话引用 = useRef(会话id)
  会话引用.current = 会话id

  const 请求 = useCallback((已取消?: () => boolean) => {
    if (!会话id) return
    设载入(true)
    const 本次 = ++序号.current
    const 已失效 = () =>
      Boolean(已取消?.()) || 本次 !== 序号.current || 会话引用.current !== 会话id
    void 桥.跟进推荐
      .获取(会话id, 0)
      .then((响应) => {
        if (已失效()) return
        设结果(响应)
        const 新曝光 = 响应.建议.filter((项) => !已曝光.current.has(`${会话id}:${项.id}`))
        for (const 项 of 新曝光) {
          已曝光.current.add(`${会话id}:${项.id}`)
          void 桥.跟进推荐.反馈({ 会话id, 建议id: 项.id, 标题: 项.标题, 动作: '曝光' }).catch(() => undefined)
        }
      })
      .catch(() => {
        if (!已失效()) 设结果(null)
      })
      .finally(() => {
        if (!已失效()) 设载入(false)
      })
  }, [会话id])

  useEffect(() => {
    if (!会话id) {
      设结果(null)
      设载入(false)
      return
    }
    设结果(null)
    if (!自动) {
      设载入(false)
      return
    }
    let 取消 = false
    const 定时 = window.setTimeout(() => {
      if (!取消) 请求(() => 取消)
    }, 450)
    return () => {
      取消 = true
      window.clearTimeout(定时)
    }
  }, [会话id, 刷新键, 自动, 请求])

  const 采纳 = (项: 跟进建议) => {
    void 桥.跟进推荐.反馈({ 会话id, 建议id: 项.id, 标题: 项.标题, 动作: '采纳' }).catch(() => undefined)
  }

  if (!会话id) return null

  if (!结果?.建议.length) {
    if (自动) return null
    return (
      <div className="x-推荐文字组 x-推荐手动组" aria-label="智能跟进推荐" aria-busy={载入}>
        <button
          type="button"
          className="x-推荐文字项 x-推荐触发"
          disabled={载入}
          onClick={() => void 请求()}
        >
          {载入 ? '正在生成…' : '生成下一步建议'}
        </button>
      </div>
    )
  }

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

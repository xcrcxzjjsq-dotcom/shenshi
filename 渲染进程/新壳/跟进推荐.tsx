import { useEffect, useRef, useState } from 'react'
import { 桥 } from '../接口/桥接'
import type { 跟进建议, 跟进推荐结果 } from '../../共享/跟进推荐'

export interface 跟进推荐条属性 {
  会话id: string
  刷新键: string | number
  on填入: (文本: string) => void
  隐藏: boolean
  on显示切换: (隐藏: boolean) => void
}

export function 跟进推荐条({ 会话id, 刷新键, on填入, 隐藏, on显示切换 }: 跟进推荐条属性) {
  const [结果, 设结果] = useState<跟进推荐结果 | null>(null)
  const [载入, 设载入] = useState(false)
  const [错, 设错] = useState('')
  const [轮次, 设轮次] = useState(0)
  const 序号 = useRef(0)
  const 已曝光 = useRef(new Set<string>())
  const 会话引用 = useRef(会话id)
  会话引用.current = 会话id

  useEffect(() => {
    if (!会话id || 隐藏) {
      设结果(null)
      return
    }
    let 取消 = false
    const 定时 = window.setTimeout(() => {
      设载入(true)
      设错('')
      const 本次 = ++序号.current
      void 桥.跟进推荐.获取(会话id, 轮次).then((响应) => {
        if (取消 || 本次 !== 序号.current || 会话引用.current !== 会话id) return
        设结果(响应)
        const 新曝光 = 响应.建议.filter((项) => !已曝光.current.has(`${会话id}:${项.id}`))
        for (const 项 of 新曝光) {
          已曝光.current.add(`${会话id}:${项.id}`)
          void 桥.跟进推荐.反馈({ 会话id, 建议id: 项.id, 标题: 项.标题, 动作: '曝光' }).catch(() => undefined)
        }
      }).catch((异常) => {
        if (!取消 && 本次 === 序号.current) 设错(异常 instanceof Error ? 异常.message : String(异常))
      }).finally(() => {
        if (!取消 && 本次 === 序号.current) 设载入(false)
      })
    }, 450)
    return () => {
      取消 = true
      window.clearTimeout(定时)
    }
  }, [会话id, 刷新键, 轮次, 隐藏])

  const 反馈 = (项: 跟进建议, 动作: '点击' | '采纳' | '忽略' | '关闭') => {
    void 桥.跟进推荐.反馈({ 会话id, 建议id: 项.id, 标题: 项.标题, 动作 }).catch(() => undefined)
  }

  const 关闭 = () => {
    if (结果) {
      for (const 项 of 结果.建议) 反馈(项, '关闭')
    }
    on显示切换(true)
  }

  if (隐藏 || !会话id) {
    return (
      <div className="x-推荐折叠">
        <button type="button" onClick={() => on显示切换(false)}>显示跟进建议</button>
      </div>
    )
  }

  return (
    <section className="x-推荐条" aria-label="智能跟进推荐" aria-busy={载入}>
      <div className="x-推荐头">
        <span className="x-推荐标">跟进</span>
        <span className="x-推荐题">接下来可以</span>
        {载入 ? <span className="x-推荐载">更新中…</span> : null}
        <button
          type="button"
          className="x-推荐换"
          disabled={载入}
          onClick={() => {
            设轮次((旧) => 旧 + 1)
          }}
        >
          换一批
        </button>
        <button type="button" className="x-推荐关" aria-label="收起跟进建议" onClick={关闭}>×</button>
      </div>

      {错 ? (
        <div className="x-推荐错" role="status">建议暂时不可用，不影响继续对话。<button type="button" onClick={() => 设轮次((旧) => 旧 + 1)}>重试</button></div>
      ) : 结果 && 结果.建议.length ? (
        <div className="x-推荐组">
          {结果.建议.map((项) => (
            <div key={项.id} className="x-推荐卡">
              <button
                type="button"
                className="x-推荐正文"
                onClick={() => {
                  反馈(项, '点击')
                  on填入(项.提示词)
                }}
                title={`${项.理由}（置信度 ${Math.round(项.置信度)}%）`}
              >
                <strong>{项.标题}</strong>
                <span>{项.理由}</span>
              </button>
              <div className="x-推荐脚">
                <span className="x-推荐源">{项.来源} · {Math.round(项.置信度)}%</span>
                <button
                  type="button"
                  className="x-推荐采"
                  onClick={() => {
                    反馈(项, '采纳')
                    on填入(项.提示词)
                  }}
                >
                  采用
                </button>
                <button type="button" className="x-推荐忽" onClick={() => {
                  反馈(项, '忽略')
                  设结果((旧) => 旧 ? { ...旧, 建议: 旧.建议.filter((旧项) => 旧项.id !== 项.id) } : 旧)
                }}>忽略</button>
              </div>
            </div>
          ))}
        </div>
      ) : 结果 ? (
        <div className="x-推荐空">当前没有需要跟进的事项，直接输入即可。</div>
      ) : null}
    </section>
  )
}

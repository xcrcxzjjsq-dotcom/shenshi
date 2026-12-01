import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { 桥 } from '../接口/桥接'
import type { 提示词增强结果 } from '../../共享/提示词增强'

export interface 提示词增强弹层属性 {
  原文: string
  on关闭: () => void
  on应用: (文本: string) => void
}

export function 提示词增强弹层({ 原文, on关闭, on应用 }: 提示词增强弹层属性) {
  const [结果, 设结果] = useState<提示词增强结果 | null>(null)
  const [模式, 设模式] = useState<'优化' | '结构化'>('优化')
  const [编辑值, 设编辑值] = useState('')
  const [载入, 设载入] = useState(true)
  const [错误, 设错误] = useState('')
  const 弹层 = useRef<HTMLDivElement>(null)
  const 文本框 = useRef<HTMLTextAreaElement>(null)
  const 关闭引用 = useRef(on关闭)
  关闭引用.current = on关闭

  useEffect(() => {
    let 取消 = false
    设载入(true)
    设错误('')
    void 桥.提示词.增强(原文).then((响应) => {
      if (取消) return
      设结果(响应)
      if (!响应.ok) 设错误(响应.message)
      else 设编辑值(响应.优化文)
    }).catch((异常) => {
      if (!取消) 设错误(异常 instanceof Error ? 异常.message : String(异常))
    }).finally(() => {
      if (!取消) 设载入(false)
    })
    return () => {
      取消 = true
    }
  }, [原文])

  useEffect(() => {
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') {
        事件.preventDefault()
        关闭引用.current()
      }
    }
    document.addEventListener('keydown', 按键)
    window.setTimeout(() => 文本框.current?.focus(), 60)
    return () => document.removeEventListener('keydown', 按键)
  }, [])

  const 切模式 = (值: '优化' | '结构化') => {
    if (!结果) return
    设模式(值)
    设编辑值(值 === '优化' ? 结果.优化文 : 结果.结构化文)
  }

  return createPortal(
    <div
      className="x-增强遮罩"
      role="dialog"
      aria-modal="true"
      aria-labelledby="x-增强标题"
      onPointerDown={(事件) => {
        if (事件.target === 事件.currentTarget) 关闭引用.current()
      }}
    >
      <div className="x-增强弹" ref={弹层}>
        <header className="x-增强头">
          <div>
            <h3 id="x-增强标题">增强优化提示词</h3>
            <p>优先调用当前模型改写；未配置或失败时自动改用本机规则。应用前可继续修改。</p>
          </div>
          <button type="button" className="x-增强关" aria-label="关闭提示词增强" onClick={() => 关闭引用.current()}>×</button>
        </header>

        {载入 ? (
          <div className="x-增强态" role="status">正在整理你的提示词…</div>
        ) : 错误 && !结果?.ok ? (
          <div className="x-增强态" data-态="错" role="alert">
            <strong>无法增强</strong>
            <span>{错误}</span>
          </div>
        ) : 结果 ? (
          <>
            <div className="x-增强签" role="tablist" aria-label="优化版本">
              <button type="button" role="tab" aria-selected={模式 === '优化'} data-选={模式 === '优化' ? '是' : '否'} onClick={() => 切模式('优化')}>
                简洁清晰
              </button>
              <button type="button" role="tab" aria-selected={模式 === '结构化'} data-选={模式 === '结构化' ? '是' : '否'} onClick={() => 切模式('结构化')}>
                结构化
              </button>
              <span className="x-增强耗时">
                {结果.来源 === '模型'
                  ? `AI · ${结果.模型 || '当前模型'} · ${结果.耗时毫秒 < 100 ? '<0.1' : (结果.耗时毫秒 / 1000).toFixed(1)}s`
                  : `本机 · ${结果.耗时毫秒}ms`}
              </span>
            </div>

            <div className="x-增强对比">
              <section className="x-增强侧" aria-label="原始提示词">
                <div className="x-增强侧头">
                  <span>原始内容</span>
                  <small>{结果.原文.length} 字</small>
                </div>
                <div className="x-增强原文">{结果.原文}</div>
              </section>
              <section className="x-增强侧" aria-label="优化后提示词">
                <div className="x-增强侧头">
                  <span>优化结果（可编辑）</span>
                  <small>{编辑值.length} 字</small>
                </div>
                <textarea
                  ref={文本框}
                  className="x-增强编辑"
                  value={编辑值}
                  aria-label="编辑优化后的提示词"
                  onChange={(事件) => 设编辑值(事件.target.value)}
                />
              </section>
            </div>

            {结果.来源 === '本机' && /模型增强不可用|敏感信息/.test(结果.message) ? (
              <div className="x-增强来源注">{结果.message}</div>
            ) : null}

            {结果.敏感提示.length ? (
              <div className="x-增强警告" role="alert">
                <strong>敏感信息提示</strong>
                <span>{结果.敏感提示.join('；')}</span>
              </div>
            ) : null}

            {结果.缺失信息.length ? (
              <div className="x-增强缺">
                <strong>可补充的信息</strong>
                <ul>{结果.缺失信息.map((项) => <li key={项}>{项}</li>)}</ul>
              </div>
            ) : null}

            <div className="x-增强变更">
              {结果.变更说明.map((项) => <span key={项}>{项}</span>)}
            </div>

            <footer className="x-增强脚">
              <span className="x-增强脚注">应用只替换输入框内容，不会自动发送。</span>
              <button type="button" className="x-增强取消" onClick={() => 关闭引用.current()}>取消</button>
              <button
                type="button"
                className="x-增强应用"
                disabled={!编辑值.trim()}
                onClick={() => on应用(编辑值.trim())}
              >
                应用到输入框
              </button>
            </footer>
          </>
        ) : null}
      </div>
    </div>,
    document.body
  )
}

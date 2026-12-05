import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import { 含交互协议, 解析交互内容, type 交互解析结果, type 主提问块, type 轮播块, type 动态卡片 } from '../../共享/交互协议'

function 复制文本(值: string): Promise<boolean> {
  return 桥.交互.复制文本(值).then(() => true).catch(() => false)
}

/** 动态卡片的链接只允许明确协议，避免模型输出 javascript:/data: 被点击执行 */
function 安全外链(值: string): string {
  const 原文 = String(值 || '').trim()
  if (!原文) return ''
  try {
    const 地址 = new URL(原文)
    return ['http:', 'https:', 'mailto:'].includes(地址.protocol) ? 地址.href : ''
  } catch {
    return ''
  }
}

function 主提问卡({ 块, on填入 }: { 块: 主提问块; on填入: (文本: string) => void }) {
  return (
    <section className="x-交互-主提问" aria-label="智能体主提问">
      <div className="x-交互-主提问头">
        <span className="x-交互-徽">问</span>
        <span className="x-交互-题">智能体主提问</span>
      </div>
      <p className="x-交互-问题">{块.问题}</p>
      {块.说明 ? <p className="x-交互-说明">{块.说明}</p> : null}
      <div className="x-交互-选项">
        {块.选项.map((项, 序) => (
          <button
            key={`${序}-${项.标签}`}
            type="button"
            className="x-交互-选项钮"
            onClick={() => on填入(项.值)}
            title={项.说明 || `把「${项.标签}」填入输入框`}
          >
            <span className="x-交互-选项序">{序 + 1}</span>
            <span className="x-交互-选项文">
              <strong>{项.标签}</strong>
              {项.说明 ? <small>{项.说明}</small> : null}
            </span>
            <span className="x-交互-选项箭">填入 →</span>
          </button>
        ))}
      </div>
      <p className="x-交互-脚注">选择后只填入输入框，确认后才会发送。</p>
    </section>
  )
}

function 轮播卡({ 块, 渲染正文 }: { 块: 轮播块; 渲染正文: (文本: string) => ReactNode }) {
  const [序, 设序] = useState(0)
  const [悬停, 设悬停] = useState(false)
  const [聚焦, 设聚焦] = useState(false)
  const [手动暂停, 设手动暂停] = useState(false)
  const [页面隐藏, 设页面隐藏] = useState(false)
  const 区 = useRef<HTMLElement>(null)
  const 总 = 块.项.length
  const 当前 = 块.项[Math.min(序, 总 - 1)]
  const 自动 = 块.自动播放 && !悬停 && !聚焦 && !手动暂停 && !页面隐藏

  useEffect(() => {
    const 监听 = () => 设页面隐藏(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', 监听)
    return () => document.removeEventListener('visibilitychange', 监听)
  }, [])

  useEffect(() => {
    if (!自动 || 总 <= 1) return
    const 定时 = window.setTimeout(() => 设序((旧) => (旧 + 1) % 总), 块.间隔毫秒)
    return () => window.clearTimeout(定时)
  }, [自动, 序, 总, 块.间隔毫秒])

  const 切 = useCallback(
    (目标: number) => {
      if (总 <= 1) return
      设序((目标 + 总) % 总)
    },
    [总]
  )

  return (
    <section
      className="x-交互-轮播"
      aria-roledescription="轮播"
      aria-label={块.标题 || '对话响应轮播'}
      ref={区}
      onPointerEnter={() => 设悬停(true)}
      onPointerLeave={() => 设悬停(false)}
      onFocusCapture={() => 设聚焦(true)}
      onBlurCapture={(事件) => {
        if (!事件.currentTarget.contains(事件.relatedTarget as Node | null)) 设聚焦(false)
      }}
      onKeyDown={(事件) => {
        if (事件.key === 'ArrowLeft') {
          事件.preventDefault()
          切(序 - 1)
          设手动暂停(true)
        } else if (事件.key === 'ArrowRight') {
          事件.preventDefault()
          切(序 + 1)
          设手动暂停(true)
        }
      }}
    >
      <div className="x-交互-轮播头">
        <span className="x-交互-轮播题">{块.标题 || '多方案对照'}</span>
        <span className="x-交互-轮播数" aria-live="polite">{序 + 1} / {总}</span>
      </div>
      <div className="x-交互-轮播台" data-暂停={自动 ? '否' : '是'}>
        <div key={序} className="x-交互-轮播页" aria-roledescription="slide" aria-label={`${序 + 1} / ${总}`}>
          {当前.副标题 ? <div className="x-交互-轮播副">{当前.副标题}</div> : null}
          <h4 className="x-交互-轮播页题">{当前.标题}</h4>
          <div className="x-交互-轮播正文">{渲染正文(当前.内容)}</div>
        </div>
        {总 > 1 ? (
          <>
            <button
              type="button"
              className="x-交互-轮播箭 x-交互-轮播箭左"
              aria-label="上一段轮播"
              onClick={() => {
                切(序 - 1)
                设手动暂停(true)
              }}
            >
              ‹
            </button>
            <button
              type="button"
              className="x-交互-轮播箭 x-交互-轮播箭右"
              aria-label="下一段轮播"
              onClick={() => {
                切(序 + 1)
                设手动暂停(true)
              }}
            >
              ›
            </button>
          </>
        ) : null}
      </div>
      <div className="x-交互-轮播脚">
        <div className="x-交互-轮播点组" role="tablist" aria-label="轮播指示器">
          {块.项.map((项, 标) => (
            <button
              key={`${标}-${项.标题}`}
              type="button"
              role="tab"
              aria-selected={标 === 序}
              aria-label={`第 ${标 + 1} 段：${项.标题}`}
              className="x-交互-轮播点"
              data-选={标 === 序 ? '是' : '否'}
              onClick={() => {
                切(标)
                设手动暂停(true)
              }}
            />
          ))}
        </div>
        <span className="x-交互-轮播态">
          {悬停 || 聚焦 ? '已暂停' : 手动暂停 ? '手动' : 自动 ? '自动播放' : '已暂停'}
        </span>
        {总 > 1 ? (
          <button
            type="button"
            className="x-交互-轮播停"
            onClick={() => 设手动暂停((旧) => !旧)}
            aria-label={手动暂停 ? '继续自动播放' : '暂停自动播放'}
          >
            {手动暂停 ? '继续' : '暂停'}
          </button>
        ) : null}
      </div>
    </section>
  )
}

function 动态卡({ 卡, on发送 }: { 卡: 动态卡片; on发送: (文本: string) => void }) {
  const [复制态, 设复制态] = useState('')
  return (
    <article className="x-动态卡" data-组件={卡.组件} aria-label={`${卡.组件}：${卡.标题}`}>
      <header className="x-动态卡头">
        <span className="x-动态卡标">{卡.组件.replace('卡', '')}</span>
        <h4 className="x-动态卡题">{卡.标题}</h4>
      </header>
      {卡.正文 ? <p className="x-动态卡文">{卡.正文}</p> : null}
      {卡.标签?.length ? (
        <div className="x-动态卡签">{卡.标签.map((项, 序) => <span key={`${序}-${项}`}>{项}</span>)}</div>
      ) : null}
      {卡.指标?.length ? (
        <div className="x-动态指标组">
          {卡.指标.map((项, 序) => (
            <div key={`${序}-${项.标签}`} className="x-动态指标">
              <span className="x-动态指标签">{项.标签}</span>
              <strong className="x-动态指标值">{项.值}</strong>
              {项.变化 ? <span className="x-动态指标变">{项.变化}</span> : null}
            </div>
          ))}
        </div>
      ) : null}
      {卡.步骤?.length ? (
        <ol className="x-动态步骤">
          {卡.步骤.map((项, 序) => (
            <li key={`${序}-${项.标题}`} className="x-动态步骤项" data-态={项.状态}>
              <span className="x-动态步骤点" aria-hidden="true" />
              <span className="x-动态步骤文">
                <strong>{项.标题}</strong>
                {项.说明 ? <small>{项.说明}</small> : null}
              </span>
              <span className="x-动态步骤态">{项.状态}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {卡.动作?.length ? (
        <div className="x-动态动作组">
          {卡.动作.map((项, 序) =>
            项.类型 === '链接' ? (
              (() => {
                const 地址 = 安全外链(项.值)
                return 地址 ? (
                  <a
                    key={`${序}-${项.标签}`}
                    className="x-动态动作"
                    href={地址}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    {项.标签} ↗
                  </a>
                ) : (
                  <span key={`${序}-${项.标签}`} className="x-动态动作" data-禁用="是" title="只允许 http/https/mailto 链接">
                    {项.标签} ↗
                  </span>
                )
              })()
            ) : (
              <button
                key={`${序}-${项.标签}`}
                type="button"
                className="x-动态动作"
                data-主={序 === 0 ? '是' : '否'}
                onClick={() => {
                  if (项.类型 === '复制') {
                    void 复制文本(项.值).then((成) => {
                      设复制态(成 ? `${项.标签}：已复制` : `${项.标签}：复制失败`)
                      window.setTimeout(() => 设复制态(''), 1800)
                    })
                    return
                  }
                  on发送(项.值)
                }}
              >
                {项.标签}
              </button>
            )
          )}
          {复制态 ? <span className="x-动态动作态" aria-live="polite">{复制态}</span> : null}
        </div>
      ) : null}
    </article>
  )
}

export interface 交互内容属性 {
  文本: string
  渲染正文: (文本: string) => ReactNode
  on填入: (文本: string) => void
  on发送: (文本: string) => void
}

/**
 * 助手消息的统一增强层。
 * 没有协议块时完全不增加 DOM；有协议时先本地即时渲染，再由主进程解析确认。
 */
export function 交互内容({ 文本, 渲染正文, on填入, on发送 }: 交互内容属性) {
  const 本地 = useMemo(() => 解析交互内容(文本), [文本])
  const [解析, 设解析] = useState<交互解析结果>(本地)
  const 已挂载 = useRef(true)

  useEffect(() => {
    已挂载.current = true
    return () => {
      已挂载.current = false
    }
  }, [])

  useEffect(() => {
    设解析(本地)
    if (!含交互协议(文本)) return
    let 取消 = false
    void 桥.交互.解析(文本).then((结果) => {
      if (取消 || !已挂载.current) return
      设解析(结果)
    }).catch(() => {
      // 主进程解析失败时保留本地已解析结果
    })
    return () => {
      取消 = true
    }
  }, [文本, 本地])

  return (
    <div className="x-交互内容">
      {解析.正文 ? 渲染正文(解析.正文) : null}
      {解析.主提问 ? <主提问卡 块={解析.主提问} on填入={on填入} /> : null}
      {解析.轮播 ? <轮播卡 块={解析.轮播} 渲染正文={渲染正文} /> : null}
      {解析.动态卡.length ? (
        <div className="x-动态卡组">
          {解析.动态卡.map((卡) => <动态卡 key={卡.id} 卡={卡} on发送={on发送} />)}
        </div>
      ) : null}
      {解析.错误.length ? (
        <div className="x-交互降级" role="status">
          <strong>部分交互内容未加载</strong>
          <span>{解析.错误.slice(0, 2).join('；')}。正文仍可正常阅读。</span>
        </div>
      ) : null}
    </div>
  )
}

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { 是对话模型标识, type 中枢模型, type 中枢供应商 } from '../../共享/模型中枢'

function 模型详情卡({ 模型, 供应商, 样式, 卡片引用 }: {
  模型: 中枢模型
  供应商?: 中枢供应商
  样式: CSSProperties
  // React 19 的 useRef<T>(null) 推断为 RefObject<T | null>，这里跟着放宽，别硬收窄
  卡片引用: RefObject<HTMLDivElement | null>
}) {
  const 参数量化 = [模型.参数量 > 0 ? `${模型.参数量}B` : '', 模型.量化].filter(Boolean).join(' · ')
  const 上下文 = 模型.上下文输入 > 0 || 模型.上下文输出 > 0
    ? `输入 ${模型.上下文输入 > 0 ? 模型.上下文输入 : '未提供'} · 输出 ${模型.上下文输出 > 0 ? 模型.上下文输出 : '未提供'}`
    : '未提供'

  return (
    <div
      ref={卡片引用}
      className="x-模型悬浮详情"
      data-展开="是"
      role="tooltip"
      style={{
        position: 'fixed',
        display: 'block',
        right: 'auto',
        bottom: 'auto',
        width: 310,
        maxWidth: 'calc(100vw - 16px)',
        maxHeight: 'calc(100vh - 16px)',
        ...样式
      }}
    >
      <div className="x-模型详情头">
        <strong>{模型.名称 || '未提供'}</strong>
        <span>{模型.来源 === '本地' ? '本地' : '云端'}</span>
      </div>
      <code>{模型.模型标识 || '未提供'}</code>
      <dl>
        <div><dt>供应商</dt><dd>{供应商?.名称 || 模型.供应商名称 || (模型.来源 === '本地' ? '本地运行时' : '未提供')}</dd></div>
        {供应商?.协议 ? <div><dt>协议</dt><dd>{供应商.协议}</dd></div> : null}
        {模型.接口名 ? <div><dt>接口名</dt><dd>{模型.接口名}</dd></div> : null}
        {供应商?.baseUrl ? <div><dt>Base URL</dt><dd title={供应商.baseUrl}>{供应商.baseUrl}</dd></div> : null}
        <div><dt>参数 / 量化</dt><dd>{参数量化 || '未提供'}</dd></div>
        <div><dt>上下文</dt><dd>{上下文}</dd></div>
        <div><dt>能力</dt><dd>{[模型.工具调用 ? '工具调用' : '', 模型.图片输入 ? '视觉' : '', 模型.推理模式 ? '推理' : ''].filter(Boolean).join(' · ') || '基础对话'}</dd></div>
        {模型.架构 ? <div><dt>架构</dt><dd>{模型.架构}</dd></div> : null}
        <div><dt>状态</dt><dd>{模型.健康 || '未提供'}{模型.延迟ms > 0 ? ` · ${模型.延迟ms} ms` : ''}</dd></div>
        {模型.适配 && 模型.适配 !== '未知' ? <div><dt>硬件适配</dt><dd>{模型.适配}</dd></div> : null}
        {模型.本地文件 ? <div><dt>权重文件</dt><dd title={模型.本地文件}>{模型.本地文件}</dd></div> : null}
      </dl>
    </div>
  )
}

/** 输入框上方的模型快速切换：按供应商分组，当前模型单独置顶 */
export function 模型快速选择(属性: {
  模型列表: 中枢模型[]
  供应商列表: 中枢供应商[]
  当前模型id: string
  on选择: (id: string) => void
  on去配置: (id?: string) => void
}) {
  const [开, 设开] = useState(false)
  const [详情目标, 设详情目标] = useState<{ id: string; 元素: HTMLButtonElement } | null>(null)
  const [详情样式, 设详情样式] = useState<CSSProperties>({ left: 0, top: 0, visibility: 'hidden' })
  const 容器 = useRef<HTMLDivElement | null>(null)
  const 菜单 = useRef<HTMLDivElement | null>(null)
  const 详情卡 = useRef<HTMLDivElement | null>(null)
  const 当前 = 属性.模型列表.find((项) => 项.id === 属性.当前模型id)
  const 详情 = 属性.模型列表.find((项) => 项.id === 详情目标?.id)
  const 启用 = 属性.模型列表.filter((项) => 项.启用 && (项.来源 === '本地' || 是对话模型标识(项.模型标识)))

  /** 供应商键：本地统一归到 local，云端优先用 id，缺 id 时退回名称 */
  const 供应商标识 = (模型: 中枢模型) =>
    模型.来源 === '本地' ? 'local' : `云:${模型.供应商id || 模型.供应商名称 || ''}`
  const 供应商键们 = Array.from(new Set(启用.map(供应商标识)))
  const 当前供应商键 = 当前 ? 供应商标识(当前) : ''
  const [选供应商, 设选供应商] = useState(当前供应商键 || 供应商键们[0] || '')
  const 有效供应商 = 供应商键们.includes(选供应商) ? 选供应商 : 供应商键们[0] || ''
  const 本供应商模型 = 启用.filter((模型) => 供应商标识(模型) === 有效供应商)
  const 本供应商名 = (键: string) => {
    if (键 === 'local') return '本地模型'
    const 首个 = 启用.find((模型) => 供应商标识(模型) === 键)
    return 首个?.供应商名称 || 属性.供应商列表.find((项) => `云:${项.id}` === 键)?.名称 || '云端模型'
  }
  const 本供应商配置 = 属性.供应商列表.find((项) => `云:${项.id}` === 有效供应商)

  useEffect(() => {
    if (!开) return
    const 关闭 = (事件: MouseEvent) => {
      if (容器.current && !容器.current.contains(事件.target as Node)) {
        设开(false)
        设详情目标(null)
      }
    }
    const 关闭详情 = () => 设详情目标(null)
    window.addEventListener('mousedown', 关闭)
    window.addEventListener('resize', 关闭详情)
    window.addEventListener('scroll', 关闭详情, true)
    return () => {
      window.removeEventListener('mousedown', 关闭)
      window.removeEventListener('resize', 关闭详情)
      window.removeEventListener('scroll', 关闭详情, true)
    }
  }, [开])

  useLayoutEffect(() => {
    if (!开 || !详情目标) return
    const 项元素 = 详情目标.元素
    const 菜单元素 = 菜单.current
    const 卡片元素 = 详情卡.current
    if (!项元素.isConnected || !菜单元素 || !卡片元素) {
      设详情目标(null)
      return
    }

    const 项矩形 = 项元素.getBoundingClientRect()
    const 菜单矩形 = 菜单元素.getBoundingClientRect()
    const 卡片矩形 = 卡片元素.getBoundingClientRect()
    const 边距 = 8
    const 间隔 = 10
    const 左侧 = 菜单矩形.left - 间隔 - 卡片矩形.width
    const 右侧 = 菜单矩形.right + 间隔
    const 可放左侧 = 左侧 >= 边距
    const 可放右侧 = 右侧 + 卡片矩形.width <= window.innerWidth - 边距
    if (!可放左侧 && !可放右侧) {
      设详情目标(null)
      return
    }

    const 最大高度 = Math.max(0, window.innerHeight - 边距 * 2)
    const 实际高度 = Math.min(卡片矩形.height, 最大高度)
    const 期望横向 = 可放左侧 ? 左侧 : 右侧
    const 横向 = Math.min(Math.max(期望横向, 边距), Math.max(边距, window.innerWidth - 卡片矩形.width - 边距))
    const 纵向 = Math.min(Math.max(项矩形.top, 边距), Math.max(边距, window.innerHeight - 实际高度 - 边距))
    设详情样式({
      left: Math.round(横向),
      top: Math.round(纵向),
      maxHeight: 最大高度,
      overflowY: 'auto',
      visibility: 'visible'
    })
  }, [开, 详情目标])

  return (
    <div className="x-模型快选" ref={容器} onMouseLeave={() => 设详情目标(null)}>
      <button
        type="button"
        className="x-模型快选钮"
        aria-haspopup="listbox"
        aria-expanded={开}
        aria-label={当前 ? `选择模型，当前模型：${当前.名称}` : '选择模型，当前未选择模型'}
        data-空={当前 ? '否' : '是'}
        onClick={() => {
          const 下个 = !开
          设开(下个)
          设详情目标(null)
          if (下个) 设选供应商(当前供应商键 || 供应商键们[0] || '')
        }}
        title={当前 ? `当前模型：${当前.名称}` : '选择模型'}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="5" y="5" width="14" height="14" rx="3" />
          <path d="M9 9h6v6H9zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
        </svg>
        <span className="x-模型快选点" data-色={当前 ? (当前.来源 === '本地' ? '蓝' : '绿') : '空'} />
      </button>
      {开 ? (
        <div className="x-模型快选板" role="listbox" ref={菜单}>
          {启用.length === 0 ? (
            <div className="x-模型快选空">
              还没有可用模型
              <button type="button" className="x-按钮 x-小钮" onClick={() => { 设开(false); 设详情目标(null); 属性.on去配置() }}>
                去添加
              </button>
            </div>
          ) : (
            <>
              <div className="x-模型快选供" role="tablist" aria-label="选择供应商">
                {供应商键们.map((键) => (
                  <button
                    key={键}
                    type="button"
                    role="tab"
                    aria-selected={键 === 有效供应商}
                    data-选={键 === 有效供应商 ? '是' : '否'}
                    className="x-模型快选供钮"
                    onClick={() => {
                      设选供应商(键)
                      设详情目标(null)
                    }}
                  >
                    {本供应商名(键)}
                    <i>{启用.filter((模型) => 供应商标识(模型) === 键).length}</i>
                  </button>
                ))}
              </div>
              <div className="x-模型快选头" aria-live="polite">
                <span>{本供应商名(有效供应商)}</span>
                <em>{本供应商模型.length} 个可用模型</em>
              </div>
              <div className="x-模型快选组" role="group" aria-label={`${本供应商名(有效供应商)} 的模型`}>
                {本供应商模型.map((模型) => (
                  <button
                    key={模型.id}
                    type="button"
                    role="option"
                    aria-selected={模型.id === 属性.当前模型id}
                    className="x-模型快选项"
                    data-选={模型.id === 属性.当前模型id ? '是' : '否'}
                    onMouseEnter={(事件) => 设详情目标({ id: 模型.id, 元素: 事件.currentTarget })}
                    onFocus={(事件) => 设详情目标({ id: 模型.id, 元素: 事件.currentTarget })}
                    onClick={() => {
                      属性.on选择(模型.id)
                      设开(false)
                      设详情目标(null)
                    }}
                  >
                    <span className="x-模型快选名">{模型.名称}</span>
                    <span className="x-模型快选元">
                      {模型.参数量 > 0 ? `${模型.参数量}B` : ''}
                      {模型.量化 ? ` ${模型.量化}` : ''}
                      {模型.适配 && 模型.适配 !== '未知' ? ` · ${模型.适配}` : ''}
                    </span>
                  </button>
                ))}
              </div>
              {本供应商配置 ? (
                <div className="x-模型快选供信">
                  <span>{本供应商配置.协议 || '对话接口'}</span>
                  {本供应商配置.baseUrl ? <em title={本供应商配置.baseUrl}>{本供应商配置.baseUrl}</em> : null}
                </div>
              ) : null}
            </>
          )}
          <div className="x-模型快选脚">
            <button type="button" className="x-按钮 x-小钮" onClick={() => { 设开(false); 设详情目标(null); 属性.on去配置(属性.当前模型id) }}>
              管理模型
            </button>
          </div>
        </div>
      ) : null}
      {开 && 详情 ? createPortal(
        <模型详情卡
          模型={详情}
          供应商={属性.供应商列表.find(
            (项) => (详情.供应商id && 项.id === 详情.供应商id) || (详情.供应商名称 && 项.名称 === 详情.供应商名称)
          )}
          样式={详情样式}
          卡片引用={详情卡}
        />,
        document.body
      ) : null}
    </div>
  )
}

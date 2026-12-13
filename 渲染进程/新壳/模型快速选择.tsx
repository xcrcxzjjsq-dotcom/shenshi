import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { 是对话模型标识, type 中枢模型, type 中枢供应商 } from '../../共享/模型中枢'
import { 自动路由名称 } from '../../共享/自动路由'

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

type 排序模式 = '供应商' | '最近使用'
type 用途筛选 = '全部' | '通用' | '视觉' | '嵌入'

/** 输入框上方的模型快速切换：供应商分组可折叠，也可按最近使用或用途筛选 */
export function 模型快速选择(属性: {
  模型列表: 中枢模型[]
  供应商列表: 中枢供应商[]
  当前模型id: string
  on选择: (id: string) => void
  on去配置: (id?: string) => void
  /** 当前是否由网关自动路由；AUTO 不是模型记录 */
  自动路由: boolean
  自动路由可用: boolean
  自动路由原因: string
  on选择自动路由: () => void
  开?: boolean
  on开?: (开: boolean) => void
}) {
  const [内部开, 设内部开] = useState(false)
  const 开 = 属性.开 ?? 内部开
  const 设开 = (值: boolean) => {
    if (属性.开 === undefined) 设内部开(值)
    属性.on开?.(值)
  }
  const [详情目标, 设详情目标] = useState<{ id: string; 元素: HTMLButtonElement } | null>(null)
  const [详情样式, 设详情样式] = useState<CSSProperties>({ left: 0, top: 0, visibility: 'hidden' })
  const [排序, 设排序] = useState<排序模式>('供应商')
  const [用途, 设用途] = useState<用途筛选>('全部')
  const [折叠, 设折叠] = useState<Set<string>>(() => new Set())
  const 容器 = useRef<HTMLDivElement | null>(null)
  const 菜单 = useRef<HTMLDivElement | null>(null)
  const 详情卡 = useRef<HTMLDivElement | null>(null)

  const 当前 = 属性.模型列表.find((项) => 项.id === 属性.当前模型id)
  const 详情 = 属性.模型列表.find((项) => 项.id === 详情目标?.id)
  const 启用 = 属性.模型列表.filter((项) => 项.启用 && (项.来源 === '本地' || 是对话模型标识(项.模型标识)))
  const 过滤 = useMemo(
    () => 启用.filter((项) => 用途 === '全部' || 项.用途 === 用途),
    [启用, 用途]
  )

  /** 供应商键：本地统一归到 local，云端优先用 id，缺 id 时退回名称 */
  const 供应商标识 = (模型: 中枢模型) =>
    模型.来源 === '本地' ? 'local' : `云:${模型.供应商id || 模型.供应商名称 || ''}`
  const 供应商名 = (键: string) => {
    if (键 === 'local') return '本地模型'
    const 首个 = 启用.find((模型) => 供应商标识(模型) === 键)
    return 首个?.供应商名称 || 属性.供应商列表.find((项) => `云:${项.id}` === 键)?.名称 || '云端模型'
  }
  const 分组 = useMemo(() => {
    const 表 = new Map<string, 中枢模型[]>()
    for (const 模型 of 过滤) {
      const 键 = 供应商标识(模型)
      if (!表.has(键)) 表.set(键, [])
      表.get(键)!.push(模型)
    }
    return Array.from(表.entries()).map(([键, 模型们]) => ({ 键, 名: 供应商名(键), 模型们 }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [过滤, 属性.供应商列表])
  const 最近 = useMemo(
    () => [...过滤].sort((甲, 乙) => (乙.最后使用 || 0) - (甲.最后使用 || 0) || 甲.名称.localeCompare(乙.名称)),
    [过滤]
  )
  const 当前供应商配置 = 当前 ? 属性.供应商列表.find(
    (项) => (当前.供应商id && 项.id === 当前.供应商id) || (当前.供应商名称 && 项.名称 === 当前.供应商名称)
  ) : undefined
  const 自动显示 = 属性.自动路由 ? (属性.自动路由可用 ? 自动路由名称 : '自动（不可用）') : ''
  const 显示名 = 自动显示 || 当前?.名称 || '选择模型'
  const 自动说明 = 属性.自动路由
    ? (属性.自动路由可用 ? '网关按本轮意图选择云端模型' : '')
    : (当前 ? `当前模型：${当前.名称}` : '选择模型')
  const 自动禁用原因 = 属性.自动路由 && !属性.自动路由可用 ? 属性.自动路由原因 : ''
  const 显示说明 = [自动说明, 自动禁用原因].filter(Boolean).join('。')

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

  const 选择 = (模型: 中枢模型) => {
    属性.on选择(模型.id)
    设开(false)
    设详情目标(null)
  }

  const 换折叠 = (键: string) => {
    设折叠((旧) => {
      const 新 = new Set(旧)
      if (新.has(键)) 新.delete(键)
      else 新.add(键)
      return 新
    })
  }

  const 模型按钮 = (模型: 中枢模型) => {
    const 是当前 = !属性.自动路由 && 模型.id === 属性.当前模型id
    return (
      <button
        key={模型.id}
        type="button"
        role="option"
        aria-selected={是当前}
        className="x-模型快选项"
        data-选={是当前 ? '是' : '否'}
        onMouseEnter={(事件) => 设详情目标({ id: 模型.id, 元素: 事件.currentTarget })}
        onFocus={(事件) => 设详情目标({ id: 模型.id, 元素: 事件.currentTarget })}
        onClick={() => 选择(模型)}
      >
        <span className="x-模型快选名">
          {模型.名称}
          {是当前 ? <small className="x-模型快选当前">当前</small> : null}
        </span>
        <span className="x-模型快选元">
          {模型.用途 && 模型.用途 !== '通用' ? `${模型.用途} · ` : ''}
          {模型.参数量 > 0 ? `${模型.参数量}B` : ''}
          {模型.量化 ? ` ${模型.量化}` : ''}
          {模型.适配 && 模型.适配 !== '未知' ? ` · ${模型.适配}` : ''}
        </span>
      </button>
    )
  }

  return (
    <div className="x-模型快选" ref={容器} onMouseLeave={() => 设详情目标(null)}>
      <button
        type="button"
        className="x-模型快选钮"
        aria-haspopup="listbox"
        aria-expanded={开}
        aria-label={`选择模型，当前：${显示名}${自动禁用原因 ? `。${自动禁用原因}` : ''}`}
        data-空={当前 || 属性.自动路由 ? '否' : '是'}
        data-自动={属性.自动路由 ? '是' : '否'}
        onClick={() => {
          const 下个 = !开
          设开(下个)
          设详情目标(null)
        }}
        title={显示说明}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="5" y="5" width="14" height="14" rx="3" />
          <path d="M9 9h6v6H9zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
        </svg>
        <span className="x-模型快选名">{显示名}</span>
        <span className="x-模型快选点" data-色={属性.自动路由 ? '绿' : 当前 ? (当前.来源 === '本地' ? '蓝' : '绿') : '空'} />
      </button>
      {开 ? (
        <div className="x-模型快选板 x-模型菜单" role="listbox" ref={菜单}>
          <div className="x-模型快选工具">
            <div className="x-模型快选排序" role="tablist" aria-label="排序方式">
              <button type="button" role="tab" aria-selected={排序 === '供应商'} data-选={排序 === '供应商' ? '是' : '否'} onClick={() => 设排序('供应商')}>
                供应商
              </button>
              <button type="button" role="tab" aria-selected={排序 === '最近使用'} data-选={排序 === '最近使用' ? '是' : '否'} onClick={() => 设排序('最近使用')}>
                最近使用
              </button>
            </div>
            <select
              className="x-模型快选用途"
              aria-label="按用途筛选"
              value={用途}
              onChange={(事件) => 设用途(事件.target.value as 用途筛选)}
            >
              <option value="全部">全部用途</option>
              <option value="通用">通用</option>
              <option value="视觉">视觉</option>
              <option value="嵌入">嵌入</option>
            </select>
          </div>
          <button
            type="button"
            role="option"
            aria-selected={属性.自动路由}
            aria-disabled={!属性.自动路由可用}
            className="x-模型自动项"
            data-选={属性.自动路由 ? '是' : '否'}
            data-禁用={属性.自动路由可用 ? '否' : '是'}
            title={属性.自动路由可用 ? '由自有网关按本轮意图选择云端模型' : 属性.自动路由原因}
            onClick={() => {
              if (!属性.自动路由可用) return
              属性.on选择自动路由()
              设开(false)
              设详情目标(null)
            }}
          >
            <span className="x-模型自动文">
              <span className="x-模型自动名">
                {自动路由名称}
                {属性.自动路由 ? <small className="x-模型快选当前">当前</small> : null}
              </span>
              <span className="x-模型自动注">
                {属性.自动路由可用 ? '网关按本轮意图选择云端模型' : 属性.自动路由原因}
              </span>
            </span>
            <span className="x-模型自动态" aria-hidden="true">{属性.自动路由 ? '开' : '关'}</span>
          </button>
          {过滤.length === 0 ? (
            <div className="x-模型快选空">
              没有可用模型
              <button type="button" className="x-按钮 x-小钮" onClick={() => { 设开(false); 设详情目标(null); 属性.on去配置(属性.当前模型id) }}>
                去添加
              </button>
            </div>
          ) : 排序 === '最近使用' ? (
            <div className="x-模型快选组" role="group" aria-label="最近使用的模型">
              <div className="x-模型快选组名">按最近切换排序</div>
              {最近.map(模型按钮)}
            </div>
          ) : (
            <div className="x-模型快选组列">
              {分组.map((组) => {
                const 收起 = 折叠.has(组.键)
                const 有当前 = !属性.自动路由 && 组.模型们.some((模型) => 模型.id === 属性.当前模型id)
                return (
                  <section key={组.键} className="x-模型快选供组" data-当前={有当前 ? '是' : '否'}>
                    <button
                      type="button"
                      className="x-模型快选供头"
                      aria-expanded={!收起}
                      onClick={() => 换折叠(组.键)}
                    >
                      <span>{组.名}</span>
                      <i>{组.模型们.length}</i>
                      <b aria-hidden="true">{收起 ? '▸' : '▾'}</b>
                    </button>
                    {收起 ? null : <div className="x-模型快选组">{组.模型们.map(模型按钮)}</div>}
                  </section>
                )
              })}
            </div>
          )}
          {当前供应商配置 ? (
            <div className="x-模型快选供信">
              <span>{当前供应商配置.协议 || '对话接口'}</span>
              {当前供应商配置.baseUrl ? <em title={当前供应商配置.baseUrl}>{当前供应商配置.baseUrl}</em> : null}
            </div>
          ) : null}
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


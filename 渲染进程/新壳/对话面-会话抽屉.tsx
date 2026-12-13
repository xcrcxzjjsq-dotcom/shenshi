import { lazy, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { createPortal } from 'react-dom'
import type { 会话, 项目, 待你处理项, 任务运行记录 } from '../../共享/类型'
import { 多久前, 会话显示名 } from './壳工具'
import { 载入占位 } from './状态块'

/** 自动化面板只在用户点开计划任务时才需要，单独拉取，避免把整个资源页塞进对话首屏。 */
const 自动化面 = lazy(() => import('./资源页').then((模块) => ({ default: 模块.自动化面 })))

/**
 * 左栏会话列表。
 *
 * 纯展示组件：会话拉取、归档、改名、批量写入仍由 对话面.tsx 持有。
 * 列表只做四组归类：进行中 / 等待你 / 最近 / 归档；等待项来自主进程的
 * `会话:待你处理` 只读聚合，不在这里根据任务状态或 pinned 猜。
 */

export interface 会话抽屉Props {
  开: boolean
  关: () => void
  嵌入?: boolean

  会话列表: 会话[]
  归档会话: 会话[]
  当前: string
  会话载入: boolean
  会话读取错误: string | null
  项目们: 项目[]
  任务总览: 任务运行记录[]
  运行中id集合?: Set<string>
  /** 确认 / 发布 / 维护 / 失败 / 提醒 的真实只读聚合 */
  待你处理: 待你处理项[]

  归档开: boolean
  批量: boolean
  选中任务: Set<string>

  on切会话: (id: string) => void
  on新建: () => void
  on新建工作区: () => void
  on新建工作任务: (项目id: string) => void
  on重试拉取: () => void
  on打开收件箱: () => void
  on切换归档开: () => void
  on批量开始: () => void
  on批量取消: () => void
  on切换选中: (id: string) => void
  /** 只接收当前列表里可见的会话 id，避免筛选后误选隐藏项 */
  on全选切换: (ids: string[]) => void
  on批量归档: () => void
  on请求批量删除: () => void
  on打开任务菜单: (id: string, 位置: { x: number; y: number }) => void
  on恢复归档: (id: string) => void
  on请求改名: (id: string) => void
}

function 当前步骤(任务?: 任务运行记录): string {
  const 步骤 = 任务?.steps
  if (!步骤?.length) return ''
  return [...步骤].reverse().find((项) => 项.status === '运行中')?.title || 步骤[步骤.length - 1]?.title || ''
}

function 等待标签(原因: 待你处理项['原因']): string {
  if (原因 === '确认') return '等待确认'
  if (原因 === '发布') return '发布待确认'
  if (原因 === '维护') return '维护待处理'
  if (原因 === '失败') return '任务失败'
  return '到期提醒'
}

export function 会话抽屉(props: 会话抽屉Props) {
  const {
    开,
    关,
    嵌入 = false,
    会话列表,
    归档会话,
    当前,
    会话载入,
    会话读取错误,
    项目们,
    任务总览,
    运行中id集合,
    待你处理,
    归档开,
    批量,
    选中任务,
    on切会话,
    on新建,
    on新建工作区,
    on新建工作任务,
    on重试拉取,
    on打开收件箱,
    on切换归档开,
    on批量开始,
    on批量取消,
    on切换选中,
    on全选切换,
    on批量归档,
    on请求批量删除,
    on打开任务菜单,
    on恢复归档,
    on请求改名
  } = props

  const [搜索, 设搜索] = useState('')
  const [项目筛选, 设项目筛选] = useState('')
  const [更多开, 设更多开] = useState(false)
  const [自动化卡开, 设自动化卡开] = useState(false)
  const 更多按钮 = useRef<HTMLDivElement | null>(null)

  // 切会话时清空搜索关键词，避免新会话里还留着上一轮的过滤条件。
  useEffect(() => {
    if (搜索.trim()) 设搜索('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [当前])

  useEffect(() => {
    const 开卡 = () => 设自动化卡开(true)
    window.addEventListener('神识:打开自动化', 开卡)
    return () => window.removeEventListener('神识:打开自动化', 开卡)
  }, [])

  useEffect(() => {
    if (!自动化卡开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape') return
      事件.preventDefault()
      事件.stopPropagation()
      设自动化卡开(false)
    }
    window.addEventListener('keydown', 按键, true)
    return () => window.removeEventListener('keydown', 按键, true)
  }, [自动化卡开])

  useEffect(() => {
    if (!更多开) return
    const 指针 = (事件: MouseEvent) => {
      if (更多按钮.current?.contains(事件.target as Node)) return
      设更多开(false)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设更多开(false)
    }
    window.addEventListener('mousedown', 指针)
    window.addEventListener('keydown', 按键)
    return () => {
      window.removeEventListener('mousedown', 指针)
      window.removeEventListener('keydown', 按键)
    }
  }, [更多开])

  useEffect(() => {
    if (!开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape') return
      const 目标 = 事件.target instanceof HTMLElement ? 事件.target : null
      if (目标?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (自动化卡开) return
      if (document.querySelector('.x-任务菜单, [aria-modal="true"]')) return
      if (更多开) {
        事件.preventDefault()
        设更多开(false)
        return
      }
      if (搜索.trim()) {
        事件.preventDefault()
        设搜索('')
        return
      }
      事件.preventDefault()
      关()
    }
    window.addEventListener('keydown', 按键, true)
    return () => window.removeEventListener('keydown', 按键, true)
  }, [开, 关, 自动化卡开, 更多开, 搜索])

  const 搜索词 = 搜索.trim().toLowerCase()
  const 命中 = (项: 会话): boolean => {
    if (项目筛选 && 项.项目id !== 项目筛选) return false
    if (!搜索词) return true
    return `${项.title || ''} ${项.preview || ''}`.toLowerCase().includes(搜索词)
  }

  const 过滤会话 = useMemo(() => 会话列表.filter(命中), [会话列表, 搜索词, 项目筛选])
  const 归档过滤 = useMemo(() => 归档会话.filter(命中), [归档会话, 搜索词, 项目筛选])

  const 任务映射 = useMemo(() => {
    const 映射 = new Map<string, 任务运行记录>()
    for (const 项 of 任务总览) {
      if (!映射.has(项.conversationId)) 映射.set(项.conversationId, 项)
    }
    return 映射
  }, [任务总览])

  const 等待映射 = useMemo(() => {
    const 映射 = new Map<string, 待你处理项>()
    for (const 项 of 待你处理) {
      if (项.conversationId && !映射.has(项.conversationId)) 映射.set(项.conversationId, 项)
    }
    return 映射
  }, [待你处理])

  const 运行中 = useMemo(() => {
    return 过滤会话.filter((项) => {
      if (等待映射.has(项.id)) return false
      if (运行中id集合?.has(项.id)) return true
      return 任务映射.get(项.id)?.status === '运行中'
    })
  }, [过滤会话, 等待映射, 运行中id集合, 任务映射])

  const 等待中 = useMemo(
    () => 过滤会话
      .filter((项) => 等待映射.has(项.id))
      .sort((甲, 乙) => (等待映射.get(乙.id)?.时间 || 0) - (等待映射.get(甲.id)?.时间 || 0)),
    [过滤会话, 等待映射]
  )

  const 最近 = useMemo(() => {
    const 运行 = new Set(运行中.map((项) => 项.id))
    return 过滤会话.filter((项) => !运行.has(项.id) && !等待映射.has(项.id))
  }, [过滤会话, 运行中, 等待映射])

  const 全选可见 = 过滤会话.length > 0 && 过滤会话.every((项) => 选中任务.has(项.id))
  const 选中可见 = 过滤会话.reduce((数, 项) => 数 + (选中任务.has(项.id) ? 1 : 0), 0)

  // 筛选条件变化后，批量选中只保留当前可见项，避免“看不见却被归档”。
  useEffect(() => {
    if (!批量) return
    const 可见 = new Set(过滤会话.map((项) => 项.id))
    const 需要收口 = [...选中任务].some((id) => !可见.has(id))
    if (需要收口) on全选切换(过滤会话.filter((项) => 选中任务.has(项.id)).map((项) => 项.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [搜索词, 项目筛选, 批量])

  const 切到会话 = (id: string) => {
    on切会话(id)
    if (!嵌入) 关()
  }
  const 新建并打开 = () => {
    on新建()
    if (!嵌入) 关()
  }

  const 菜单于指针 = (事件: ReactMouseEvent<HTMLElement>, 项: 会话) => {
    事件.preventDefault()
    事件.stopPropagation()
    const 宽 = 320
    const 高 = 400
    on打开任务菜单(项.id, {
      x: Math.max(8, Math.min(window.innerWidth - 宽 - 8, 事件.clientX)),
      y: Math.max(34, Math.min(window.innerHeight - 高 - 8, 事件.clientY))
    })
  }

  const 菜单于键盘 = (事件: ReactKeyboardEvent<HTMLElement>, 项: 会话) => {
    if (事件.key !== 'ContextMenu' && !(事件.shiftKey && 事件.key === 'F10')) return
    事件.preventDefault()
    事件.stopPropagation()
    const 范围 = 事件.currentTarget.getBoundingClientRect()
    on打开任务菜单(项.id, { x: Math.max(8, 范围.right - 12), y: Math.max(34, 范围.top + 32) })
  }

  const 渲染会话项 = (项: 会话) => {
    const 任务 = 任务映射.get(项.id)
    const 实时 = 运行中id集合?.has(项.id) === true
    const 等待 = 等待映射.get(项.id)
    const 进行 = !等待 && (实时 || 任务?.status === '运行中')
    const 态 = 等待 ? '等待' : 进行 ? '运行中' : ''
    const 步 = 当前步骤(任务)
    const 副 = 等待
      ? 等待.原因 === '失败'
        ? '任务失败 · 本轮执行失败，等待你查看'
        : `${等待标签(等待.原因)}${等待.说明 ? ` · ${等待.说明}` : ''}`
      : 进行
        ? 步 ? `进行中 · ${步}` : '正在处理'
        : 项.preview || '还没有消息'
    const 标题文本 = 会话显示名(项.title) || '未命名'
    const 选中 = 选中任务.has(项.id)
    const 时间 = 等待 ? 等待.时间 : 项.updatedAt

    return (
      <div key={项.id} className="x-任务项壳" data-选={项.id === 当前 ? '是' : '否'} data-批量={批量 ? '是' : '否'}>
        {批量 ? (
          <button
            type="button"
            className="x-任务勾"
            data-选={选中 ? '是' : '否'}
            aria-label={选中 ? '取消选择任务' : '选择任务'}
            aria-pressed={选中}
            onClick={() => on切换选中(项.id)}
          >
            {选中 ? '✓' : ''}
          </button>
        ) : null}
        <button
          type="button"
          className="x-会话项"
          data-选={项.id === 当前 ? '是' : '否'}
          data-态={态}
          data-会话id={项.id}
          onClick={() => {
            if (批量) on切换选中(项.id)
            else 切到会话(项.id)
          }}
          onContextMenu={(事件) => 菜单于指针(事件, 项)}
          onKeyDown={(事件) => 菜单于键盘(事件, 项)}
          title={`${标题文本}\n${副}`}
        >
          <span className="x-任务态点" data-态={态} aria-hidden="true" />
          <span className="x-任务项文">
            <span className="x-任务项头">
              <span className="x-任务项题">{标题文本}</span>
              <span className="x-任务项时">{多久前(时间)}</span>
            </span>
            <span className="x-任务项副">{副}</span>
          </span>
        </button>
        {!批量 ? (
          <button
            type="button"
            className="x-任务钉 x-会话菜单钉"
            aria-label={`${标题文本}的会话操作`}
            title="会话操作"
            onClick={(事件) => {
              事件.preventDefault()
              事件.stopPropagation()
              const 范围 = 事件.currentTarget.getBoundingClientRect()
              on打开任务菜单(项.id, {
                x: Math.max(8, Math.min(window.innerWidth - 328, 范围.right - 8)),
                y: Math.max(34, Math.min(window.innerHeight - 408, 范围.top - 4))
              })
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <circle cx="5" cy="12" r="1" />
              <circle cx="12" cy="12" r="1" />
              <circle cx="19" cy="12" r="1" />
            </svg>
          </button>
        ) : null}
      </div>
    )
  }

  const 渲染组 = (名: string, id: string, 项: 会话[], 空?: string) => (
    <section key={id} className="x-任务组" aria-label={名}>
      <div className="x-任务组头">
        <span className="x-任务组名">{名}</span>
        <span>{项.length}</span>
      </div>
      {项.length ? 项.map(渲染会话项) : 空 ? <div className="x-任务组空">{空}</div> : null}
    </section>
  )

  const 渲染归档 = () => (
    <section className="x-任务组 x-归档组" aria-label="归档">
      <div className="x-任务组头">
        <button type="button" className="x-归档返回" onClick={on切换归档开} title="返回会话列表">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 6-6 6 6 6" />
          </svg>
          <span className="x-任务组名">归档</span>
        </button>
        <span>{归档过滤.length}</span>
      </div>
      {归档过滤.length ? (
        归档过滤.map((项) => (
          <div key={项.id} className="x-归档项">
            <span className="x-归档文">
              <strong title={会话显示名(项.title)}>{会话显示名(项.title) || '未命名'}</strong>
              <small>归档于 {多久前(项.updatedAt)}</small>
            </span>
            <button type="button" className="x-归档恢复" onClick={() => on恢复归档(项.id)}>
              恢复
            </button>
          </div>
        ))
      ) : (
        <div className="x-归档空">{搜索词 ? '没有匹配的归档任务' : '归档箱是空的'}</div>
      )}
    </section>
  )

  const 搜索框 = (
    <div className="x-侧栏查找">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        type="text"
        value={搜索}
        placeholder={归档开 ? '搜索归档任务…' : '搜索标题或内容…'}
        aria-label={归档开 ? '搜索归档任务' : '搜索对话标题或内容'}
        onChange={(事件) => 设搜索(事件.target.value)}
        onKeyDown={(事件) => {
          if (事件.key !== 'Escape') return
          if (搜索) 设搜索('')
          else 关()
        }}
      />
      {搜索 ? (
        <button type="button" className="x-侧栏查找清" aria-label="清除搜索" title="清除搜索" onClick={() => 设搜索('')}>
          ×
        </button>
      ) : null}
    </div>
  )

  const 更多面板 = (
    <div className="x-会话更多" role="menu" aria-label="会话列表选项">
      <button type="button" role="menuitem" onClick={() => { 设更多开(false); on新建工作区() }}>
        新建工作区
      </button>
      {项目筛选 ? (
        <button type="button" role="menuitem" onClick={() => { 设更多开(false); on新建工作任务(项目筛选) }}>
          在「{项目们.find((项) => 项.id === 项目筛选)?.name || '项目'}」新建任务
        </button>
      ) : null}
      <button type="button" role="menuitem" disabled={!过滤会话.length} onClick={() => { 设更多开(false); on批量开始() }}>
        批量管理
      </button>
      <div className="x-会话更多线" />
      <div className="x-会话更多分区">按项目筛选</div>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={!项目筛选}
        data-选={!项目筛选 ? '是' : '否'}
        onClick={() => {
          设项目筛选('')
          if (搜索) 设搜索('')
          设更多开(false)
        }}
      >
        全部会话
      </button>
      {项目们.map((项) => (
        <button
          key={项.id}
          type="button"
          role="menuitemradio"
          aria-checked={项目筛选 === 项.id}
          data-选={项目筛选 === 项.id ? '是' : '否'}
          onClick={() => {
            设项目筛选(项.id)
            if (搜索) 设搜索('')
            设更多开(false)
          }}
        >
          {项.name}
        </button>
      ))}
      <div className="x-会话更多线" />
      <button type="button" role="menuitem" onClick={() => { 设更多开(false); if (批量) on批量取消(); if (!归档开) on切换归档开() }}>
        归档箱
      </button>
      <button type="button" role="menuitem" onClick={() => { 设更多开(false); on打开收件箱() }}>
        收件箱
      </button>
    </div>
  )

  const 内容 = (
    <>
      <header className="x-会话抽屉头">
        <div className="x-会话抽屉头主">
          <h2 className="x-会话抽屉标题">会话</h2>
          <div className="x-会话头钮">
            <button type="button" className="x-会话新" onClick={新建并打开} title="新建会话" aria-label="新建会话">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
            <div className="x-会话更多壳" ref={更多按钮}>
              <button
                type="button"
                className="x-会话更多钮"
                aria-label="会话列表选项"
                aria-haspopup="menu"
                aria-expanded={更多开}
                title="更多"
                onClick={() => 设更多开((旧) => !旧)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <circle cx="5" cy="12" r="1.1" />
                  <circle cx="12" cy="12" r="1.1" />
                  <circle cx="19" cy="12" r="1.1" />
                </svg>
              </button>
              {更多开 ? 更多面板 : null}
            </div>
            <button type="button" className="x-会话收起" onClick={关} title="收起会话列表" aria-label="收起会话列表">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 6-6 6 6 6" />
              </svg>
            </button>
          </div>
        </div>
      </header>
      {搜索框}
      {项目筛选 ? (
        <div className="x-会话筛片">
          <span>{项目们.find((项) => 项.id === 项目筛选)?.name || '项目'}</span>
          <button type="button" aria-label="清除项目筛选" title="清除项目筛选" onClick={() => 设项目筛选('')}>×</button>
        </div>
      ) : null}

      <div className="x-会话列 x-滚动">
        {会话读取错误 ? (
          <div className="x-任务空搜" data-态="错" role="alert">
            <span>会话列表读取失败：{会话读取错误}</span>
            <button type="button" disabled={会话载入} onClick={on重试拉取}>
              {会话载入 ? '重试中…' : '重试'}
            </button>
          </div>
        ) : null}

        {会话载入 && 会话列表.length === 0 ? (
          <div className="x-任务空搜" data-态="读" role="status" aria-live="polite">
            <span>正在读取会话…</span>
          </div>
        ) : null}

        {搜索.trim() && !会话载入 && !会话读取错误 && !归档开 && 过滤会话.length === 0 ? (
          <div className="x-侧栏空态 x-侧栏空态-查" role="status">
            <span className="x-侧栏空态图" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="6.4" />
                <path d="m19.4 19.4-3.2-3.2" />
              </svg>
            </span>
            <strong>没有找到匹配项</strong>
            <p>没有匹配「{搜索.trim()}」的对话。</p>
            <button type="button" onClick={() => 设搜索('')}>清除搜索</button>
          </div>
        ) : null}

        {!会话载入 && !会话读取错误 && !搜索.trim() && !归档开 && 过滤会话.length === 0 ? (
          <div className="x-侧栏空态" role="status">
            <span className="x-侧栏空态图" aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 11.5a8.4 8.4 0 0 1-8.4 8.4 9 9 0 0 1-3.8-.9L3.4 21l1.9-5.4A8.4 8.4 0 1 1 21 11.5Z" />
                <path d="M8.6 11.2h6.8M8.6 7.8h4.6" strokeWidth="1.3" opacity=".6" />
              </svg>
            </span>
            <strong>{项目筛选 ? '这个项目还没有对话' : '还没有对话'}</strong>
            <p>{项目筛选 ? '清除项目筛选，或在这个项目里新建任务。' : '新建对话后，会按最近使用出现在这里。'}</p>
            <button type="button" onClick={项目筛选 ? () => 设项目筛选('') : 新建并打开}>
              {项目筛选 ? '查看全部会话' : '新建对话'}
            </button>
          </div>
        ) : null}

        {归档开 ? 渲染归档() : 过滤会话.length ? (
          <>
            {运行中.length ? 渲染组('进行中', 'running', 运行中) : null}
            {渲染组('等待你', 'waiting', 等待中, '暂无需要你处理的事项')}
            {最近.length ? 渲染组('最近', 'recent', 最近) : null}
            {归档会话.length ? (
              <section className="x-任务组 x-归档组">
                <button type="button" className="x-任务组头 x-任务组钮" onClick={() => { if (批量) on批量取消(); on切换归档开() }}>
                  <span className="x-任务组名">归档</span>
                  <span>{归档会话.length}</span>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m9 6 6 6-6 6" />
                  </svg>
                </button>
              </section>
            ) : null}
          </>
        ) : null}
      </div>

      {批量 ? (
        <footer className="x-会话脚">
          <div className="x-批量条" role="toolbar" aria-label="批量操作">
            <div className="x-批量头">
              <strong>已选 {选中可见} / {过滤会话.length}</strong>
              <button
                type="button"
                disabled={!过滤会话.length}
                onClick={() => on全选切换(全选可见 ? [] : 过滤会话.map((项) => 项.id))}
              >
                {全选可见 ? '取消全选' : '全选'}
              </button>
              <button type="button" className="x-批量关" aria-label="退出批量操作" title="退出批量操作" onClick={on批量取消}>×</button>
            </div>
            <div className="x-批量钮">
              <button type="button" disabled={!选中可见} onClick={on批量归档}>归档</button>
              <button type="button" data-危="是" disabled={!选中可见} onClick={on请求批量删除}>删除</button>
            </div>
          </div>
        </footer>
      ) : null}
    </>
  )

  const 自动化卡 = 自动化卡开
    ? createPortal(
        <div
          className="x-自动化浮层"
          role="presentation"
          onMouseDown={(事件) => {
            if (事件.target === 事件.currentTarget) 设自动化卡开(false)
          }}
        >
          <section className="x-自动化浮层面板" role="dialog" aria-modal="true" aria-label="计划任务">
            <header className="x-自动化浮层头">
              <strong>计划任务</strong>
              <button type="button" aria-label="关闭计划任务" onClick={() => 设自动化卡开(false)}>×</button>
            </header>
            <div className="x-自动化浮层身">
              <Suspense fallback={<载入占位 标题="正在载入计划任务…" 紧凑 />}>
                <自动化面
                  嵌入
                  on打开会话={(id) => {
                    设自动化卡开(false)
                    切到会话(id)
                  }}
                />
              </Suspense>
            </div>
          </section>
        </div>,
        document.body
      )
    : null

  if (嵌入) {
    return (
      <>
        <section className="x-神识列表">{内容}</section>
        {自动化卡}
      </>
    )
  }

  return (
    <>
      <div className="x-会话抽屉遮罩" role="presentation" style={{ opacity: 开 ? 1 : 0, pointerEvents: 开 ? 'auto' : 'none' }} onClick={关} />
      <aside className="x-会话抽屉面板 x-会话栏" aria-hidden={!开} style={{ transform: 开 ? 'translateX(0)' : 'translateX(-100%)' }}>
        {内容}
      </aside>
      {自动化卡}
    </>
  )
}

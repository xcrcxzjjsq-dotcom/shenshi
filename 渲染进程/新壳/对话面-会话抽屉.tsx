import { lazy, Suspense, useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { createPortal } from 'react-dom'
import type { 会话, 项目, 任务运行记录 } from '../../共享/类型'
import { 多久前, 取工作区图标 } from './壳工具'
import { 载入占位 } from './状态块'
import { 神识标识 } from './神识标识'

/** 自动化面板只在用户点开计划任务时才需要，单独拉取，避免把整个资源页塞进对话首屏。 */
const 自动化面 = lazy(() => import('./资源页').then((模块) => ({ default: 模块.自动化面 })))

/**
 * 呼出式会话历史抽屉。
 *
 * 从对话面.tsx 左栏常驻的会话栏拆出，改为默认隐藏的抽屉——遮罩 + 左侧滑入面板。
 * 本组件是**纯展示组件**：所有状态与业务逻辑（拉会话、归档、改名、批量等）都留在
 * 对话面.tsx，这里只消费 props 并通过回调向上通知。组件内不 import 对话面.tsx，
 * 避免循环依赖；共享类型从 ../../共享/类型 引入。
 */

export interface 会话抽屉Props {
  /** 是否打开抽屉 */
  开: boolean
  /** 关闭抽屉 */
  关: () => void
  /** 嵌入左侧导航时显示为神识列表 */
  嵌入?: boolean

  /* —— 会话数据 —— */
  会话列表: 会话[]
  归档会话: 会话[]
  当前: string
  会话载入: boolean
  会话读取错误: string | null
  项目们: 项目[]
  /** 任务运行列表，用于会话项的状态指示（运行中/完成/失败） */
  任务总览: 任务运行记录[]
  /** F7：正在生成中的会话 id 集合（实时，用于会话项“生成中”徽标） */
  运行中id集合?: Set<string>

  /* —— 显示控制（由父组件持有） —— */
  任务展开: boolean
  归档开: boolean
  批量: boolean
  选中任务: Set<string>

  /* —— 操作回调 —— */
  on切会话: (id: string) => void
  on新建: () => void
  on新建工作区: () => void
  on新建工作任务: (项目id: string) => void
  /** 会话列表读取失败时的重试 */
  on重试拉取: () => void
  /** 「查看更多/收起」 */
  on切换任务展开: () => void
  /** 打开收件箱：任务完成、失败、停止与到期提醒 */
  on打开收件箱: () => void
  /** 归档箱开关 */
  on切换归档开: () => void
  on批量开始: () => void
  on批量取消: () => void
  on切换选中: (id: string) => void
  /** 全选 / 取消全选 */
  on全选切换: () => void
  on批量归档: () => void
  /** 请求打开删除确认弹窗（父组件处理） */
  on请求批量删除: () => void
  /** 请求打开单任务删除确认（父组件处理） */
  on请求单任务删除: (id: string) => void
  /** 请求打开任务菜单（由父组件渲染菜单本身） */
  on打开任务菜单: (id: string, 位置: { x: number; y: number }) => void
  /** 归档箱恢复 */
  on恢复归档: (id: string) => void
  /** 切置顶 */
  on切换置顶: (id: string) => void
  /** 改名：父组件弹模态 */
  on请求改名: (id: string) => void
  /** 打开任务文件夹（父组件处理） */
  on请求打开文件夹: (id: string) => void
  /** 保存到工作空间（父组件处理） */
  on请求保存工作空间: (id: string) => void
  /** 当前所属项目 id（用于项目行选中态） */
  当前项目id?: string
  /** 点击项目行：选中并进入该项目 */
  on选中项目?: (id: string) => void
  /** 项目行右键菜单 */
  on打开项目菜单?: (id: string, 位置: { x: number; y: number }) => void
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
    任务展开,
    归档开,
    批量,
    选中任务,
    on切会话,
    on新建,
    on新建工作区,
    on新建工作任务,
    on打开收件箱,
    on重试拉取,
    on切换任务展开,
    on切换归档开,
    on批量开始,
    on批量取消,
    on切换选中,
    on全选切换,
    on批量归档,
    on请求批量删除,
    on打开任务菜单,
    on恢复归档,
    当前项目id = '',
    on选中项目,
    on打开项目菜单
  } = props

  const [搜索, 设搜索] = useState('')
  const [自动化卡开, 设自动化卡开] = useState(false)
  // 嵌入（神识列表）双视图：聊天对话 / 工作项目
  const [视图, 设视图] = useState<'对话' | '项目'>('对话')

  // 切会话时清空搜索关键词，避免用户困惑"为什么新会话里还有旧的搜索过滤"
  useEffect(() => {
    if (搜索.trim()) 设搜索('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [当前])

  // 全局搜索里的「定时」结果改为打开自动化卡片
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

  // ESC 关闭侧栏：输入框内先清搜索；有菜单/弹窗时让上层自己处理，避免连带收侧栏。
  useEffect(() => {
    if (!开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape') return
      const 目标 = 事件.target instanceof HTMLElement ? 事件.target : null
      if (目标?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (自动化卡开) return
      if (document.querySelector('.x-任务菜单, [aria-modal="true"]')) return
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
  }, [开, 关, 自动化卡开, 搜索])

  // 搜索过滤（在会话列表基础上做简单的标题/预览包含过滤）
  const 搜索词 = 搜索.trim().toLowerCase()
  const 过滤会话 = useMemo(() => {
    if (!搜索词) return 会话列表
    return 会话列表.filter((项) => {
      const 拼 = `${项.title || ''} ${项.preview || ''}`.toLowerCase()
      return 拼.includes(搜索词)
    })
  }, [会话列表, 搜索词])

  const 归档过滤 = useMemo(() => {
    if (!搜索词) return 归档会话
    return 归档会话.filter((项) => {
      const 拼 = `${项.title || ''} ${项.preview || ''}`.toLowerCase()
      return 拼.includes(搜索词)
    })
  }, [归档会话, 搜索词])

  // 项目视图：项目名命中时保留项目下全部任务；否则只保留标题命中的任务。
  // 未搜索时保留空项目，因为工作项目需要立刻可见。
  const 过滤项目们 = useMemo(() => {
    return 项目们
      .map((空间) => {
        const 全项 = 会话列表.filter((项) => 项.项目id === 空间.id)
        const 项目命中 = Boolean(搜索词) && 空间.name.toLowerCase().includes(搜索词)
        const 项 = 搜索词
          ? 项目命中
            ? 全项
            : 过滤会话.filter((会话项) => 会话项.项目id === 空间.id)
          : 过滤会话.filter((会话项) => 会话项.项目id === 空间.id)
        if (搜索词 && !项目命中 && 项.length === 0) return null
        return { 空间, 项 }
      })
      .filter((项): 项 is { 空间: 项目; 项: 会话[] } => Boolean(项))
  }, [项目们, 会话列表, 过滤会话, 搜索词])

  // 会话分组（置顶 → 项目们 → 最近会话）
  const 会话分组 = useMemo(() => {
    const 组: Array<{ 名: string; id: string; 项: 会话[]; 项目id?: string }> = []
    const 置顶 = 过滤会话.filter((项) => Boolean(项.pinned))
    if (置顶.length) 组.push({ 名: '置顶', id: 'pinned', 项: 置顶 })
    for (const 空间 of 项目们) {
      const 项 = 过滤会话.filter((对话) => 对话.项目id === 空间.id)
      if (嵌入 || 项.length) 组.push({ 名: 空间.name, id: 空间.id, 项, 项目id: 空间.id })
    }
    const 未归 = 过滤会话.filter((项) => !项.pinned && !项.项目id)
    if (未归.length) 组.push({ 名: 嵌入 ? '最近任务' : '最近会话', id: 'recent', 项: 未归 })
    return 组
  }, [过滤会话, 项目们, 嵌入])

  // 任务状态映射（用于会话项后缀状态）
  const 任务状态映射 = useMemo(() => {
    const 映射 = new Map<string, string>()
    for (const 项 of 任务总览) {
      if (!映射.has(项.conversationId)) 映射.set(项.conversationId, 项.status)
    }
    return 映射
  }, [任务总览])

  const 隐藏任务数 = useMemo(
    () => 任务展开 ? 0 : 会话分组.reduce((数, 组) => 数 + Math.max(0, 组.项.length - 8), 0),
    [会话分组, 任务展开]
  )

  const 全选任务 = 过滤会话.length > 0 && 过滤会话.every((项) => 选中任务.has(项.id))

  // 常驻侧栏内切会话/新建时保持侧栏；只有浮层抽屉才在动作后收起。
  const 切到会话 = (id: string) => {
    on切会话(id)
    if (!嵌入) 关()
  }
  const 新建并打开 = () => {
    on新建()
    if (!嵌入) 关()
  }

  // 页签始终能离开归档箱：归档是列表下的一层视图，不应把用户锁在里面。
  const 切视图 = (目标: '对话' | '项目') => {
    if (目标 === 视图 && !归档开) return
    if (批量) on批量取消()
    if (归档开) on切换归档开()
    设视图(目标)
  }

  // 嵌入「聊天对话」视图：置顶在前，其余按更新时间（会话列表本身已有序）
  const 嵌入对话项 = useMemo(() => {
    const 置顶 = 过滤会话.filter((项) => Boolean(项.pinned))
    const 其余 = 过滤会话.filter((项) => !项.pinned)
    return [...置顶, ...其余]
  }, [过滤会话])

  // 嵌入「工作项目」视图：项目是否为空都要显示（新建的工作必须立刻可见），
  // 但空项目不再显示“暂无任务”占位，只留项目名这一行
  // 单个会话项（含右键菜单，嵌入两个视图共用）
  const 渲染会话项 = (项: 会话) => {
    const 状态 = 任务状态映射.get(项.id) || ''
    // F7：实时生成状态优先于任务账本状态（账本状态是轮询的，会有延迟）
    const 实时生成 = 运行中id集合?.has(项.id) === true
    const 显示态 = 实时生成 ? '运行中' : 状态
    const 选中 = 选中任务.has(项.id)
    const 选 = 项.id === 当前 ? '是' : '否'
    return (
      <div
        key={项.id}
        className="x-任务项壳"
        data-选={选}
        data-批量={批量 ? '是' : '否'}
      >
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
          data-选={选}
          data-态={显示态}
          data-会话id={项.id}
          onClick={() => {
            if (批量) {
              on切换选中(项.id)
            } else {
              切到会话(项.id)
            }
          }}
          onContextMenu={(事件) => 任务菜单于指针(事件, 项)}
          onKeyDown={(事件) => 任务菜单于键盘(事件, 项)}
          title={`${项.title || '未命名'}\n${项.preview || '还没有消息'}`}
        >
          <span className="x-任务态点" data-态={显示态} />
          <span className="x-任务项文">
            <span className="x-任务项题">{项.title || '未命名'}</span>
            <span className="x-任务项副">{显示态 || '未开始'} · {多久前(项.updatedAt)}</span>
          </span>
          {实时生成 ? <span className="x-生成中徽">生成中</span> : null}
        </button>
        {!批量 ? (
          <button
            type="button"
            className="x-任务钉 x-会话菜单钉"
            aria-label={`${项.title || '未命名'}的会话操作`}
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
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="5" cy="12" r="1" />
              <circle cx="12" cy="12" r="1" />
              <circle cx="19" cy="12" r="1" />
            </svg>
          </button>
        ) : null}
      </div>
    )
  }

  const 抽屉样式: React.CSSProperties = {
    transform: 开 ? 'translateX(0)' : 'translateX(-100%)'
  }
  const 遮罩样式: React.CSSProperties = {
    opacity: 开 ? 1 : 0,
    pointerEvents: 开 ? 'auto' : 'none'
  }

  const 任务菜单于指针 = (事件: ReactMouseEvent<HTMLElement>, 项: 会话) => {
    事件.preventDefault()
    事件.stopPropagation()
    const 宽 = 320
    const 高 = 400
    const x = Math.max(8, Math.min(window.innerWidth - 宽 - 8, 事件.clientX))
    const y = Math.max(34, Math.min(window.innerHeight - 高 - 8, 事件.clientY))
    on打开任务菜单(项.id, { x, y })
  }

  const 任务菜单于键盘 = (事件: ReactKeyboardEvent<HTMLElement>, 项: 会话) => {
    if (事件.key !== 'ContextMenu' && !(事件.shiftKey && 事件.key === 'F10')) return
    事件.preventDefault()
    事件.stopPropagation()
    const 范围 = 事件.currentTarget.getBoundingClientRect()
    on打开任务菜单(项.id, { x: Math.max(8, 范围.right - 12), y: Math.max(34, 范围.top + 32) })
  }

  const 内容 = (
    <>
      {嵌入 ? (
        <>
          <div className="x-神识抽屉头">
            <span className="x-神识抽屉牌">
              <神识标识 尺寸={24} />
              <span>
                <strong>神识</strong>
                <small>会话与工作</small>
              </span>
            </span>
            <button type="button" className="x-神识抽屉关" title="收起会话列表" aria-label="收起会话列表" onClick={关}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>
            </button>
          </div>
          <div className="x-神识动作区">
            <button
              type="button"
              className="x-神识动作"
              onClick={新建并打开}
            >
              <span className="x-神识动作符" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 11.5a8.4 8.4 0 0 1-8.4 8.4 9 9 0 0 1-3.8-.9L3.4 21l1.9-5.4A8.4 8.4 0 1 1 21 11.5Z" />
                  <path d="M8.6 11.2h6.8M8.6 7.8h4.6" strokeWidth="1.4" opacity=".6" />
                </svg>
              </span>
              <span>新建任务</span>
            </button>
            <button
              type="button"
              className="x-神识动作"
              onClick={on新建工作区}
            >
              <span className="x-神识动作符" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3.6" width="18" height="16.8" rx="2.4" />
                  <path d="M3 8.4h18M9.6 8.4v12" strokeWidth="1.4" opacity=".6" />
                </svg>
              </span>
              <span>新建工作</span>
            </button>
            <button
              type="button"
              className="x-神识动作"
              onClick={() => 设自动化卡开(true)}
            >
              <span className="x-神识动作符" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                  <circle cx="12" cy="12" r="8.4" />
                  <path d="M12 7.6V12l3 1.8" />
                </svg>
              </span>
              <span>计划任务</span>
            </button>
          </div>
          <div className="x-神识分割" role="separator" aria-hidden="true" />
          <div className="x-神识视图切换" role="tablist" aria-label="列表视图">
            <button
              type="button"
              role="tab"
              data-选={视图 === '对话' ? '是' : '否'}
              aria-selected={视图 === '对话'}
              onClick={() => 切视图('对话')}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15.4 6.4h3.2a2.2 2.2 0 0 1 2.2 2.2v6.6a2.2 2.2 0 0 1-2.2 2.2H18v2.6l-3-2.6H9.2a2.2 2.2 0 0 1-2.2-2.2v-.8" />
                <path d="M3.2 4.4h9.6a2.2 2.2 0 0 1 2.2 2.2v4.4a2.2 2.2 0 0 1-2.2 2.2H7.4l-2.8 2.4v-2.4H3.2A2.2 2.2 0 0 1 1 11V6.6a2.2 2.2 0 0 1 2.2-2.2Z" strokeWidth="1.4" />
              </svg>
              <span>聊天对话</span>
              <em className="x-神识页签数">{过滤会话.length}</em>
            </button>
            <button
              type="button"
              role="tab"
              data-选={视图 === '项目' ? '是' : '否'}
              aria-selected={视图 === '项目'}
              onClick={() => 切视图('项目')}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 7.2c0-.9.7-1.6 1.6-1.6h4.4l2 2.2h8.4c.9 0 1.6.7 1.6 1.6v7.4c0 .9-.7 1.6-1.6 1.6H4.6c-.9 0-1.6-.7-1.6-1.6V7.2Z" />
              </svg>
              <span>工作项目</span>
              <em className="x-神识页签数">{过滤项目们.length}</em>
            </button>
          </div>
          <div className="x-侧栏查找">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="text"
              value={搜索}
              placeholder={归档开 ? '搜索归档任务…' : 视图 === '项目' ? '搜索工作项目或任务…' : '搜索标题或内容…'}
              aria-label={归档开 ? '搜索归档任务' : 视图 === '项目' ? '搜索工作项目或任务' : '搜索对话标题或内容'}
              onChange={(事件) => 设搜索(事件.target.value)}
              onKeyDown={(事件) => {
                if (事件.key !== 'Escape') return
                if (搜索) 设搜索('')
                else 关()
              }}
            />
            {搜索 ? (
              <button
                type="button"
                className="x-侧栏查找清"
                aria-label="清除搜索"
                title="清除搜索"
                onClick={() => 设搜索('')}
              >
                ×
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <header className="x-会话抽屉头">
          <div className="x-会话抽屉头主">
            <h2 className="x-会话抽屉标题">会话历史</h2>
            <button
              type="button"
              className="x-新建任务主"
              onClick={新建并打开}
              title="新建会话"
            >
              <span>＋</span> 新建
            </button>
          </div>
          <button
            type="button"
            className="x-会话抽屉关"
            aria-label="关闭会话历史"
            onClick={关}
          >
            ×
          </button>
        </header>
      )}

        {/* 会话列表主体 */}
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

          {/* 搜索无结果 */}
          {搜索.trim() && !会话载入 && !会话读取错误 && !归档开 && (视图 === '对话' ? 过滤会话.length === 0 : 过滤项目们.length === 0) ? (
            <div className="x-侧栏空态 x-侧栏空态-查" role="status">
              <span className="x-侧栏空态图" aria-hidden="true">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="6.4" />
                  <path d="m19.4 19.4-3.2-3.2" />
                </svg>
              </span>
              <strong>没有找到匹配项</strong>
              <p>没有匹配「{搜索.trim()}」的{视图 === '项目' ? '工作项目' : '对话'}。</p>
              <button type="button" onClick={() => 设搜索('')}>清除搜索</button>
            </div>
          ) : null}

          {/* 无数据时的真实空态，避免整块侧栏只剩背景 */}
          {!会话载入 && !会话读取错误 && !搜索.trim() && !归档开 &&
          (嵌入 ? (视图 === '对话' ? 嵌入对话项.length === 0 : 过滤项目们.length === 0) : 会话分组.length === 0) ? (
            <div className="x-侧栏空态" role="status">
              <span className="x-侧栏空态图" aria-hidden="true">
                {视图 === '项目' ? (
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 7.2c0-.9.7-1.6 1.6-1.6h4.4l2 2.2h8.4c.9 0 1.6.7 1.6 1.6v7.4c0 .9-.7 1.6-1.6 1.6H4.6c-.9 0-1.6-.7-1.6-1.6V7.2Z" />
                    <path d="M12 11.6v5M9.5 14.1h5" strokeWidth="1.3" opacity=".65" />
                  </svg>
                ) : (
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 11.5a8.4 8.4 0 0 1-8.4 8.4 9 9 0 0 1-3.8-.9L3.4 21l1.9-5.4A8.4 8.4 0 1 1 21 11.5Z" />
                    <path d="M8.6 11.2h6.8M8.6 7.8h4.6" strokeWidth="1.3" opacity=".6" />
                  </svg>
                )}
              </span>
              <strong>{视图 === '项目' ? '还没有工作项目' : '还没有对话'}</strong>
              <p>{视图 === '项目' ? '把常用文件夹建成工作项目，任务会归到这里。' : '新建任务后，对话会按最近使用出现在这里。'}</p>
              <button
                type="button"
                onClick={视图 === '项目' ? on新建工作区 : 新建并打开}
              >
                {视图 === '项目' ? '新建工作' : '新建任务'}
              </button>
            </div>
          ) : null}

          {嵌入 && !归档开 ? (
            视图 === '对话' ? (
              嵌入对话项.length ? (
                <div className="x-任务组">{嵌入对话项.map(渲染会话项)}</div>
              ) : null
            ) : (
              过滤项目们.length ? (
                过滤项目们.map(({ 空间, 项 }) => {
                  const 图标 = 取工作区图标(空间.icon)
                  return (
                    <div key={空间.id} className="x-任务组">
                      <div className="x-项目行壳">
                        <button
                          type="button"
                          className="x-任务组头 x-项目行"
                          data-项目id={空间.id}
                          data-选={空间.id === 当前项目id ? '是' : '否'}
                          aria-pressed={空间.id === 当前项目id}
                          title={`${空间.name}（${项.length} 个任务）`}
                          onClick={() => {
                            if (!批量) on选中项目?.(空间.id)
                          }}
                          onContextMenu={(事件) => {
                            事件.preventDefault()
                            事件.stopPropagation()
                            const 宽 = 320
                            const 高 = 300
                            on打开项目菜单?.(空间.id, {
                              x: Math.max(8, Math.min(window.innerWidth - 宽 - 8, 事件.clientX)),
                              y: Math.max(34, Math.min(window.innerHeight - 高 - 8, 事件.clientY))
                            })
                          }}
                          onKeyDown={(事件) => {
                            if (事件.key !== 'ContextMenu' && !(事件.shiftKey && 事件.key === 'F10')) return
                            事件.preventDefault()
                            事件.stopPropagation()
                            const 范围 = 事件.currentTarget.getBoundingClientRect()
                            on打开项目菜单?.(空间.id, { x: Math.max(8, 范围.right - 12), y: Math.max(34, 范围.top + 32) })
                          }}
                        >
                          <svg
                            className="x-组夹"
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            aria-hidden="true"
                            style={空间.color ? { color: `var(--x-ws-${空间.color})` } : undefined}
                          >
                            <path d={图标.路径} stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
                          </svg>
                          <span className="x-任务组名">{空间.name}</span>
                          <span className="x-项目数">{项.length}</span>
                        </button>
                        {!批量 ? (
                          <button
                            type="button"
                            className="x-项目加"
                            title={`在「${空间.name}」新建任务`}
                            aria-label={`在${空间.name}新建任务`}
                            onClick={(事件) => {
                              事件.preventDefault()
                              事件.stopPropagation()
                              on新建工作任务(空间.id)
                            }}
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                              <path d="M12 5v14M5 12h14" />
                            </svg>
                          </button>
                        ) : null}
                      </div>
                      {项.map(渲染会话项)}
                    </div>
                  )
                })
              ) : null
            )
          ) : !嵌入 && !归档开 ? (
            会话分组.map((组) => (
              <div key={组.id} className="x-任务组">
                <div className="x-任务组头">
                  <span className="x-任务组名">{组.名}</span>
                  <span>{组.项.length}</span>
                </div>
                {(任务展开 ? 组.项 : 组.项.slice(0, 8)).map(渲染会话项)}
              </div>
            ))
          ) : null}

          {!嵌入 && !归档开 && 会话分组.length > 0 && (隐藏任务数 > 0 || 任务展开) ? (
            <button
              type="button"
              className="x-任务更多"
              onClick={on切换任务展开}
            >
              {任务展开 ? '收起' : `查看更多（${隐藏任务数}）`}
            </button>
          ) : null}

          {/* 列表尾部提示：填充短列表下方空白 */}
          {嵌入 ? (
            !批量 && !归档开 && !搜索.trim() && (视图 === '对话' ? 嵌入对话项.length > 0 : 过滤项目们.length > 0) ? (
              <div className="x-任务尾注">{视图 === '对话' ? '暂无更多对话' : '暂无更多工作项目'}</div>
            ) : null
          ) : 会话分组.length > 0 && 隐藏任务数 === 0 && !任务展开 && !批量 && !归档开 && !搜索.trim() ? (
            <div className="x-任务尾注">暂无更多会话</div>
          ) : null}

          {/* 归档箱展开 */}
          {归档开 ? (
            <div className="x-归档组">
              <div className="x-归档头">
                <span>已归档</span>
                <span>{归档过滤.length}</span>
              </div>
              {归档过滤.length ? (
                归档过滤.map((项) => (
                  <div key={项.id} className="x-归档项">
                    <span className="x-归档文">
                      <strong title={项.title}>{项.title || '未命名'}</strong>
                      <small>归档于 {多久前(项.updatedAt)}</small>
                    </span>
                    <button
                      type="button"
                      className="x-归档恢复"
                      onClick={() => on恢复归档(项.id)}
                    >
                      恢复
                    </button>
                  </div>
                ))
              ) : (
                <div className="x-归档空">
                  {搜索词 ? '没有匹配的归档任务' : '归档箱是空的'}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* 抽屉底部：批量条 / 归档入口 */}
        <footer className="x-会话脚">
          {批量 ? (
            <div className="x-批量条" role="toolbar" aria-label="批量操作">
              <div className="x-批量头">
                <strong>已选 {选中任务.size} / {过滤会话.length}</strong>
                <button
                  type="button"
                  disabled={过滤会话.length === 0}
                  onClick={on全选切换}
                >
                  {全选任务 ? '取消全选' : '全选'}
                </button>
                <button
                  type="button"
                  className="x-批量关"
                  aria-label="退出批量操作"
                  title="退出批量操作"
                  onClick={on批量取消}
                >×</button>
              </div>
              <div className="x-批量钮">
                <button type="button" disabled={!选中任务.size} onClick={on批量归档}>归档</button>
                <button
                  type="button"
                  data-危="是"
                  disabled={!选中任务.size}
                  onClick={on请求批量删除}
                >
                  删除
                </button>
              </div>
            </div>
          ) : (
            <div className="x-归档入口壳">
              <button
                type="button"
                className="x-归档入口"
                data-开={归档开 ? '是' : '否'}
                title={归档开 ? '返回对话列表' : `归档箱（${归档会话.length}）`}
                onClick={() => {
                  if (批量) on批量取消()
                  on切换归档开()
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {归档开 ? <path d="m15 6-6 6 6 6" /> : <><rect x="3.5" y="4.5" width="17" height="4.5" rx="1.2" /><path d="M5.2 9v9.2c0 .9.7 1.6 1.6 1.6h10.4c.9 0 1.6-.7 1.6-1.6V9M9.7 13h4.6" /></>}
                </svg>
                <span>{归档开 ? '返回列表' : 嵌入 ? '归档' : '归档箱'}</span>
                {!归档开 ? <em className="x-侧栏脚数">{归档会话.length}</em> : null}
              </button>
              <button
                type="button"
                className="x-收件箱入口"
                onClick={() => {
                  if (批量) on批量取消()
                  if (归档开) on切换归档开()
                  on打开收件箱()
                  if (!嵌入) 关()
                }}
                title="收件箱：任务完成、失败、停止与到期提醒"
                aria-label="打开收件箱"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 5.5h16v13H4z" />
                  <path d="M4 13h4l1.4 2h5.2l1.4-2h4" />
                </svg>
                <span>收件箱</span>
              </button>
              <button
                type="button"
                className="x-批量入口"
                disabled={过滤会话.length === 0}
                onClick={() => {
                  切视图('对话')
                  on批量开始()
                }}
                title={过滤会话.length ? '批量操作对话' : '没有可批量操作的对话'}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h11M4 6.5h.01M4 12h.01M4 17.5h.01" />
                </svg>
                <span>批量</span>
              </button>
            </div>
          )}
        </footer>
    </>
  )

  /** 自动化以浮层卡片打开，不占主界面页面 */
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
      {/* 遮罩层：点击关闭 */}
      <div
        className="x-会话抽屉遮罩"
        role="presentation"
        style={遮罩样式}
        onClick={关}
      />

      {/* 抽屉面板 */}
      <aside
        className="x-会话抽屉面板 x-会话栏"
        aria-hidden={!开}
        style={抽屉样式}
      >
        {内容}
      </aside>
      {自动化卡}
    </>
  )
}

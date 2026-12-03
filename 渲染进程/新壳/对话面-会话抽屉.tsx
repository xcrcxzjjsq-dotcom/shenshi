import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import type { 会话, 项目, 任务运行记录 } from '../../共享/类型'
import { 多久前 } from './壳工具'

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

  /* —— 会话数据 —— */
  会话列表: 会话[]
  归档会话: 会话[]
  当前: string
  会话载入: boolean
  会话读取错误: string | null
  项目们: 项目[]
  /** 任务运行列表，用于会话项的状态指示（运行中/完成/失败） */
  任务总览: 任务运行记录[]

  /* —— 显示控制（由父组件持有） —— */
  任务展开: boolean
  归档开: boolean
  批量: boolean
  选中任务: Set<string>

  /* —— 操作回调 —— */
  on切会话: (id: string) => void
  on新建: () => void
  /** 会话列表读取失败时的重试 */
  on重试拉取: () => void
  /** 「查看更多/收起」 */
  on切换任务展开: () => void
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
}

export function 会话抽屉(props: 会话抽屉Props) {
  const {
    开,
    关,
    会话列表,
    归档会话,
    当前,
    会话载入,
    会话读取错误,
    项目们,
    任务总览,
    任务展开,
    归档开,
    批量,
    选中任务,
    on切会话,
    on新建,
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
    on恢复归档
  } = props

  const [搜索, 设搜索] = useState('')

  // ESC 关闭 + 焦点锁（抽屉打开时禁止背景接收 ESC 的其他副作用）
  useEffect(() => {
    if (!开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') {
        事件.preventDefault()
        关()
      }
    }
    window.addEventListener('keydown', 按键, true)
    return () => window.removeEventListener('keydown', 按键, true)
  }, [开, 关])

  // 搜索过滤（在会话列表基础上做简单的标题/预览包含过滤）
  const 过滤会话 = useMemo(() => {
    if (!搜索.trim()) return 会话列表
    const 关键字 = 搜索.trim().toLowerCase()
    return 会话列表.filter((项) => {
      const 拼 = `${项.title || ''} ${项.preview || ''}`.toLowerCase()
      return 拼.includes(关键字)
    })
  }, [会话列表, 搜索])

  // 会话分组（置顶 → 项目们 → 最近会话）
  const 会话分组 = useMemo(() => {
    const 组: Array<{ 名: string; id: string; 项: 会话[] }> = []
    const 置顶 = 过滤会话.filter((项) => Boolean(项.pinned))
    if (置顶.length) 组.push({ 名: '置顶', id: 'pinned', 项: 置顶 })
    for (const 空间 of 项目们) {
      const 项 = 过滤会话.filter((对话) => 对话.项目id === 空间.id)
      if (项.length) 组.push({ 名: 空间.name, id: 空间.id, 项 })
    }
    const 未归 = 过滤会话.filter((项) => !项.pinned && !项.项目id)
    if (未归.length) 组.push({ 名: '最近会话', id: 'recent', 项: 未归 })
    return 组
  }, [过滤会话, 项目们])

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
        {/* 抽屉头 */}
        <header className="x-会话抽屉头">
          <div className="x-会话抽屉头主">
            <h2 className="x-会话抽屉标题">会话历史</h2>
            <button
              type="button"
              className="x-新建任务主"
              onClick={() => { on新建(); 关() }}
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

        {/* 搜索 */}
        <div className="x-会话抽屉搜索">
          <input
            type="search"
            value={搜索}
            placeholder="搜索会话…"
            aria-label="搜索会话"
            onChange={(事件) => 设搜索(事件.target.value)}
          />
        </div>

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
          {搜索.trim() && !会话载入 && 会话读取错误 === null && 过滤会话.length === 0 ? (
            <div className="x-任务空搜" data-态="错" role="alert">
              <span>没有匹配「{搜索.trim()}」的会话</span>
              <button type="button" onClick={() => 设搜索('')}>清除搜索</button>
            </div>
          ) : null}

          {会话分组.map((组) => (
            <div key={组.id} className="x-任务组">
              <div className="x-任务组头">
                <span>{组.名}</span>
                <span>{组.项.length}</span>
              </div>
              {(任务展开 ? 组.项 : 组.项.slice(0, 8)).map((项) => {
                const 状态 = 任务状态映射.get(项.id) || ''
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
                      data-态={状态}
                      data-会话id={项.id}
                      onClick={() => {
                        if (批量) {
                          on切换选中(项.id)
                        } else {
                          on切会话(项.id)
                          关()
                        }
                      }}
                      onContextMenu={(事件) => 任务菜单于指针(事件, 项)}
                      onKeyDown={(事件) => 任务菜单于键盘(事件, 项)}
                      title={`${项.title || '未命名'}\n${项.preview || '还没有消息'}`}
                    >
                      <span className="x-任务态点" data-态={状态} />
                      <span className="x-任务项文">
                        <span className="x-任务项题">{项.title || '未命名'}</span>
                        <span className="x-任务项副">{状态 || '未开始'} · {多久前(项.updatedAt)}</span>
                      </span>
                    </button>
                  </div>
                )
              })}
            </div>
          ))}

          {会话分组.length === 0 && !会话载入 && !会话读取错误 && !搜索.trim() ? (
            <div className="x-任务空搜">
              <span>还没有任务</span>
            </div>
          ) : null}

          {会话分组.length > 0 && (隐藏任务数 > 0 || 任务展开) ? (
            <button
              type="button"
              className="x-任务更多"
              onClick={on切换任务展开}
            >
              {任务展开 ? '收起' : `查看更多（${隐藏任务数}）`}
            </button>
          ) : null}

          {/* 归档箱展开 */}
          {归档开 ? (
            <div className="x-归档组">
              <div className="x-归档头">
                <span>已归档</span>
                <span>{归档会话.length}</span>
              </div>
              {归档会话.length ? (
                归档会话.map((项) => (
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
                <div className="x-归档空">归档箱是空的</div>
              )}
            </div>
          ) : null}
        </div>

        {/* 抽屉底部：批量条 / 归档入口 */}
        <footer className="x-会话脚">
          {批量 ? (
            <div className="x-批量条" role="toolbar" aria-label="批量操作">
              <div className="x-批量头">
                <strong>已选 {选中任务.size}</strong>
                <button
                  type="button"
                  onClick={on全选切换}
                >
                  {全选任务 ? '取消全选' : '全选'}
                </button>
                <button
                  type="button"
                  className="x-批量关"
                  aria-label="退出批量操作"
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
                onClick={() => on切换归档开()}
              >
                <span>{归档开 ? '返回任务列表' : '归档箱'}</span>
                {!归档开 ? <span>{归档会话.length}</span> : null}
              </button>
              <button
                type="button"
                className="x-批量入口"
                onClick={on批量开始}
                title="进入批量操作模式"
              >
                批量
              </button>
            </div>
          )}
        </footer>
      </aside>
    </>
  )
}

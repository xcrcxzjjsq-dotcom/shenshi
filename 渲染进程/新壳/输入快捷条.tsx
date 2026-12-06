/**
 * 输入框下方的工具快捷条：
 * 一行小图标，左键把预设指令填进输入框，悬停出说明，右键进管理。
 * 顺序与隐藏项记在 localStorage，不进设置库（属于纯界面偏好）。
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

interface 快捷动作 {
  id: string
 名: string
 说明: string
 插入: string
  图标: string
}

const 内置动作: 快捷动作[] = [
  { id: '整理', 名: '整理文件', 说明: '按类型归类目录，先列计划再动手', 插入: '帮我整理这个目录：先列出文件清单和归类方案，确认后再移动，不改内容。', 图标: 'dir' },
  { id: '总结', 名: '总结文档', 说明: '读完给我结论与要点', 插入: '总结我接下来给你的内容：先给结论，再列要点与待办。', 图标: 'doc' },
  { id: '写码', 名: '写代码', 说明: '先目录结构，再给可运行代码', 插入: '按下面的需求写可运行代码：先给目录结构，再分文件给完整代码，并说明怎么跑。', 图标: 'code' },
  { id: '查错', 名: '查错', 说明: '定位根因，给最小修复', 插入: '帮我查这个报错/异常：先定位根因，再给最小修复，不要顺手重构。', 图标: 'bug' },
  { id: '搜资料', 名: '联网查', 说明: '检索并标出来源', 插入: '联网查一下下面这个问题，给出结论并标注来源链接。', 图标: 'web' },
  { id: '表格', 名: '做表格', 说明: '整理成表并导出', 插入: '把下面的数据整理成表格，字段清晰、可直接导出 Excel。', 图标: 'sheet' },
  { id: '画图', 名: '画图', 说明: '按描述生成配图', 插入: '根据下面的描述生成一张配图，风格与当前界面一致。', 图标: 'image' },
  { id: '读图', 名: '读图', 说明: '识别图里的文字与要点', 插入: '识别我接下来这张图：先给文字，再给要点和可以直接执行的下一步。', 图标: 'scan' },
  { id: '定时', 名: '定时任务', 说明: '建一个周期性提醒或任务', 插入: '帮我建一个定时任务：', 图标: 'clock' },
  { id: '记住', 名: '记住', 说明: '写入长期记忆', 插入: '记住这条长期偏好：', 图标: 'brain' },
  { id: '翻译', 名: '翻译', 说明: '术语一致的双语输出', 插入: '把下面内容翻译成英文，术语保持一致，长句拆短。', 图标: 'lang' },
  { id: '复盘', 名: '复盘', 说明: '找出上次为什么慢', 插入: '复盘上一轮任务：哪些步骤可以合并、哪里走了弯路，给三条改进。', 图标: 'loop' }
]

const 键 = 'x-快捷条'
const 隐藏键 = 'x-快捷条-隐藏'

function 读列表(): string[] {
  try {
    const 原 = localStorage.getItem(键)
    if (!原) return 内置动作.map((项) => 项.id)
    const 组 = JSON.parse(原) as unknown
    if (!Array.isArray(组)) return 内置动作.map((项) => 项.id)
    const 有效 = 组.filter((项): 项 is string => typeof 项 === 'string' && 内置动作.some((动) => 动.id === 项))
    // 补齐后来新增的动作
    for (const 动 of 内置动作) if (!有效.includes(动.id)) 有效.push(动.id)
    return 有效
  } catch {
    return 内置动作.map((项) => 项.id)
  }
}

function 读隐藏(): string[] {
  try {
    const 原 = localStorage.getItem(隐藏键)
    const 组 = 原 ? (JSON.parse(原) as unknown) : []
    return Array.isArray(组) ? 组.filter((项): 项 is string => typeof 项 === 'string') : []
  } catch {
    return []
  }
}

function 存列表(值: string[]): void {
  try {
    localStorage.setItem(键, JSON.stringify(值))
  } catch {
    // 存储受限时只影响本次会话
  }
}

function 存隐藏(值: string[]): void {
  try {
    localStorage.setItem(隐藏键, JSON.stringify(值))
  } catch {
    // 同上
  }
}

const 路径: Record<string, string> = {
  dir: 'M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  code: 'm8 8-4 4 4 4M16 8l4 4-4 4',
  bug: 'M12 7a4 4 0 0 0-4 4v3a4 4 0 0 0 8 0v-3a4 4 0 0 0-4-4zM8 11H4M20 11h-4M8 16H5M19 16h-3M9 7 7 5M15 7l2-2M12 3v4',
  web: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 2.5 15.4 0 18M12 3c-2.5 2.6-2.5 15.4 0 18',
  sheet: 'M4 4h16v16H4zM4 10h16M4 15h16M10 4v16',
  image: 'M4 5h16v14H4zM7 15l3.5-4 3 3.5L16 12l3 4M9.5 9h.01',
  scan: 'M4 8V5h3M20 8V5h-3M4 16v3h3M20 16v3h-3M8 12h8',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  brain: 'M12 4a4 4 0 0 0-4 4v.6A3.5 3.5 0 0 0 6 12a3.5 3.5 0 0 0 2 8.4A3.5 3.5 0 0 0 12 20zM12 4a4 4 0 0 1 4 4v.6A3.5 3.5 0 0 1 18 12a3.5 3.5 0 0 1-2 8.4A3.5 3.5 0 0 1 12 20z',
  lang: 'M4 6h9M8.5 4v2M6 6c0 4 2.5 7 6 8.5M11 6c0 3-2.5 6-6 7.5M13 20l4-9 4 9M14.5 17h5',
  loop: 'M4 12a8 8 0 0 1 13.7-5.7L20 8M20 4v4h-4M20 12a8 8 0 0 1-13.7 5.7L4 16M4 20v-4h4'
}

function 图标(名: string) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={路径[名] || 路径.doc} />
    </svg>
  )
}

export function 输入快捷条(属性: {
  /** 把预设指令写进输入框并聚焦 */
  on插入: (文本: string) => void
}) {
  const [列表, 设列表] = useState<string[]>(() => 读列表())
  const [隐藏, 设隐藏] = useState<string[]>(() => 读隐藏())
  const [菜单, 设菜单] = useState<{ id: string; x: number; y: number } | null>(null)
  const [提示, 设提示] = useState<{ id: string; x: number; y: number } | null>(null)
  const [管理开, 设管理开] = useState(false)
  /** 右键落点：面板以它为锚，右下放不下就翻到左/上方 */
  const 管理锚 = useRef({ x: 8, y: 92 })
  /** 面板实际位置 */
  const [管理位, 设管理位] = useState({ x: 8, y: 92 })
  const [拖中, 设拖中] = useState<string | null>(null)
  const [拖过, 设拖过] = useState<string | null>(null)
  const 根 = useRef<HTMLDivElement>(null)
  const 管理根 = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!菜单) return
    const 关 = (事件: MouseEvent) => {
      if (根.current?.contains(事件.target as Node)) return
      设菜单(null)
    }
    const 键盘 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设菜单(null)
    }
    window.addEventListener('mousedown', 关)
    window.addEventListener('keydown', 键盘, true)
    return () => {
      window.removeEventListener('mousedown', 关)
      window.removeEventListener('keydown', 键盘, true)
    }
  }, [菜单])

  useEffect(() => {
    if (!管理开) return
    const 关 = (事件: MouseEvent) => {
      if (管理根.current?.contains(事件.target as Node)) return
      设管理开(false)
    }
    const 键盘 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设管理开(false)
    }
    // 延后一拍再监听：打开面板的那次点击不该立刻把它关掉
    const 计时 = window.setTimeout(() => window.addEventListener('mousedown', 关), 0)
    window.addEventListener('keydown', 键盘)
    return () => {
      window.clearTimeout(计时)
      window.removeEventListener('mousedown', 关)
      window.removeEventListener('keydown', 键盘)
    }
  }, [管理开])

  // 面板以右键落点为锚：优先摆在鼠标右下方；右边放不下就翻到左侧，下边放不下就翻到上方
  const 摆位 = () => {
    const 元素 = 管理根.current
    if (!元素) return
    const 宽 = 元素.offsetWidth
    const 高 = 元素.offsetHeight
    const 锚 = 管理锚.current
    let 左 = 锚.x
    let 上 = 锚.y
    if (左 + 宽 + 8 > window.innerWidth) 左 = Math.max(8, 锚.x - 宽)
    if (上 + 高 + 8 > window.innerHeight) 上 = Math.max(8, 锚.y - 高)
    设管理位({ x: 左, y: 上 })
  }

  useLayoutEffect(() => {
    if (!管理开) return
    摆位()
    const 元素 = 管理根.current
    if (!元素 || typeof ResizeObserver === 'undefined') return
    // 增删条目会改变面板高度，高度一变就重新贴着锚点摆一次（等这一帧布局结束再量）
    const 观察 = new ResizeObserver(() => requestAnimationFrame(摆位))
    观察.observe(元素)
    return () => 观察.disconnect()
  }, [管理开])

  const 可见 = 列表.filter((id) => !隐藏.includes(id))
  const 已隐藏 = 列表.filter((id) => 隐藏.includes(id))
  const 动作表 = new Map(内置动作.map((项) => [项.id, 项]))
  const 当前 = 菜单 && 菜单.id ? 动作表.get(菜单.id) : null

  const 存序 = (新: string[]) => {
    设列表(新)
    存列表(新)
  }

  const 移 = (id: string, 方向: -1 | 1) => {
    const 位 = 列表.indexOf(id)
    const 目标 = 位 + 方向
    if (位 < 0 || 目标 < 0 || 目标 >= 列表.length) return
    const 新 = [...列表]
    ;[新[位], 新[目标]] = [新[目标], 新[位]]
    存序(新)
  }

  /** 把 源 拖到 目标 的位置（目标原来的项顺延） */
  const 拖到 = (源: string, 目标: string) => {
    if (!源 || !目标 || 源 === 目标) return
    const 新 = 列表.filter((id) => id !== 源)
    const 位 = 新.indexOf(目标)
    if (位 < 0) return
    新.splice(位, 0, 源)
    存序(新)
  }

  const 收起 = (id: string) => {
    const 新 = [...new Set([...隐藏, id])]
    设隐藏(新)
    存隐藏(新)
  }

  const 加回 = (id: string) => {
    const 新 = 隐藏.filter((项) => 项 !== id)
    设隐藏(新)
    存隐藏(新)
  }

  const 恢复 = () => {
    设隐藏([])
    存隐藏([])
    存序(内置动作.map((项) => 项.id))
  }

  const 打开管理 = () => {
    const 锚 = 菜单 ? { x: 菜单.x + 2, y: 菜单.y + 2 } : { x: 140, y: 140 }
    管理锚.current = 锚
    设菜单(null)
    设管理位(锚)
    设管理开(true)
  }

  return (
    <div
      className="x-快捷条"
      ref={根}
      role="toolbar"
      aria-label="工具快捷条"
      onContextMenu={(事件) => {
        if ((事件.target as Element).closest('.x-快捷钮')) return
        事件.preventDefault()
        设提示(null)
        设菜单({ id: '', x: 事件.clientX, y: 事件.clientY })
      }}
    >
      <div className="x-快捷条组">
        {可见.map((id) => {
          const 动作 = 动作表.get(id)
          if (!动作) return null
          return (
            <button
              key={id}
              type="button"
              className="x-快捷钮"
              aria-label={动作.名}
              onMouseEnter={(事件) => {
                // 管理面板开着时不弹提示，免得两个浮层打架
                if (管理开) return
                const 框 = 事件.currentTarget.getBoundingClientRect()
                // 提示是 translate(-50%) 居中的：靠窗口左缘的按钮要钳住，否则左半截会被裁掉
                const 半宽 = 180
                设提示({
                  id,
                  x: Math.min(Math.max(框.left + 框.width / 2, 半宽 + 8), window.innerWidth - 半宽 - 8),
                  y: 框.top
                })
              }}
              onMouseLeave={() => 设提示(null)}
              onClick={() => {
                属性.on插入(动作.插入)
                设提示(null)
              }}
              onContextMenu={(事件) => {
                事件.preventDefault()
                设提示(null)
                设菜单({ id, x: 事件.clientX, y: 事件.clientY })
              }}
            >
              {图标(动作.图标)}
            </button>
          )
        })}
        {可见.length === 0 ? <span className="x-快捷空">右键可添加常用工具</span> : null}
      </div>

      {/* 提示与右键菜单挂到 body：它们原先留在对话区里，被对话区所在的层叠上下文压住，
          贴左的按钮一悬停就被左侧导航栏盖掉半截，z-index 再高也没用 */}
      {提示 && !菜单
        ? createPortal(
            <div className="x-快捷提示" style={{ left: 提示.x, top: 提示.y - 8 }} role="tooltip">
              <strong>{动作表.get(提示.id)?.名}</strong>
              <span>{动作表.get(提示.id)?.说明}</span>
              <i>点击填入 · 右键管理</i>
            </div>,
            document.body
          )
        : null}

      {菜单
        ? createPortal(
            <div
              className="x-快捷菜单"
              style={{ left: Math.max(8, Math.min(菜单.x, window.innerWidth - 220)), top: Math.min(菜单.y, window.innerHeight - 220) }}
              role="menu"
            >
              <div className="x-快捷菜单头">{当前 ? 当前.名 : '快捷工具'}</div>
              {当前 ? (
                <>
                  <button type="button" role="menuitem" onClick={() => { 移(当前.id, -1); 设菜单(null) }}>前移</button>
                  <button type="button" role="menuitem" onClick={() => { 移(当前.id, 1); 设菜单(null) }}>后移</button>
                  <button type="button" role="menuitem" onClick={() => { 收起(当前.id); 设菜单(null) }}>隐藏这一项</button>
                </>
              ) : null}
              <button type="button" role="menuitem" onClick={打开管理}>管理快捷工具…</button>
              <button type="button" role="menuitem" onClick={() => { 恢复(); 设菜单(null) }}>恢复默认全部</button>
            </div>,
            document.body
          )
        : null}

      {管理开
        ? createPortal(
            <div
              className="x-快捷管理"
              ref={管理根}
              role="dialog"
              aria-label="快捷工具管理"
              style={{ left: 管理位.x, top: 管理位.y }}
            >
              <div className="x-快捷管理头">
                <b>快捷工具管理</b>
                <button type="button" className="x-快捷管理关" aria-label="关闭" onClick={() => 设管理开(false)}>×</button>
              </div>
              <div className="x-快捷管理节">显示中 · 按住拖动换位置</div>
              <div className="x-快捷管理列">
                {可见.length === 0 ? <div className="x-快捷管理空">全部隐藏了，从下面添加几个回来。</div> : null}
                {可见.map((id) => {
                  const 动作 = 动作表.get(id)
                  if (!动作) return null
                  return (
                    <div
                      key={id}
                      className="x-快捷管理项"
                      data-拖过={拖过 === id && 拖中 !== id ? '是' : '否'}
                      draggable
                      onDragStart={(事件) => {
                        设拖中(id)
                        事件.dataTransfer.effectAllowed = 'move'
                        事件.dataTransfer.setData('text/plain', id)
                      }}
                      onDragOver={(事件) => {
                        事件.preventDefault()
                        事件.dataTransfer.dropEffect = 'move'
                        if (拖中 && 拖中 !== id) 设拖过(id)
                      }}
                      onDrop={(事件) => {
                        事件.preventDefault()
                        const 源 = 拖中 || 事件.dataTransfer.getData('text/plain')
                        if (源) 拖到(源, id)
                        设拖中(null)
                        设拖过(null)
                      }}
                      onDragEnd={() => {
                        设拖中(null)
                        设拖过(null)
                      }}
                    >
                      <span className="x-快捷抓手" aria-hidden="true">
                        <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
                          <circle cx="3" cy="2.6" r="1.3" /><circle cx="7" cy="2.6" r="1.3" />
                          <circle cx="3" cy="7" r="1.3" /><circle cx="7" cy="7" r="1.3" />
                          <circle cx="3" cy="11.4" r="1.3" /><circle cx="7" cy="11.4" r="1.3" />
                        </svg>
                      </span>
                      <span className="x-快捷管理图" aria-hidden="true">{图标(动作.图标)}</span>
                      <span className="x-快捷管理名">{动作.名}</span>
                      <button type="button" className="x-快捷管理钮" onClick={() => 收起(id)}>移除</button>
                    </div>
                  )
                })}
              </div>
              <div className="x-快捷管理节">已隐藏 · 点添加放回工具条</div>
              <div className="x-快捷管理列">
                {已隐藏.length === 0 ? <div className="x-快捷管理空">没有隐藏项。</div> : null}
                {已隐藏.map((id) => {
                  const 动作 = 动作表.get(id)
                  if (!动作) return null
                  return (
                    <div key={id} className="x-快捷管理项" data-拖过="否">
                      <span className="x-快捷管理图" aria-hidden="true">{图标(动作.图标)}</span>
                      <span className="x-快捷管理名">{动作.名}</span>
                      <button type="button" className="x-快捷管理钮" onClick={() => 加回(id)}>添加</button>
                    </div>
                  )
                })}
              </div>
              <div className="x-快捷管理脚">
                <button type="button" className="x-快捷管理钮" onClick={恢复}>恢复默认</button>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  )
}

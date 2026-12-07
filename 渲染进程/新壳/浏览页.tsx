import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type {
  内置网页正文,
  内置网页状态,
  浏览器边界,
  浏览器记录,
  浏览器权限项,
  聊天事件
} from '../../共享/类型'
import { 错误文本 } from './反馈'
import { 写本地, 写本地对象, 读本地, 读本地对象, 本地键, 站点名, 站点来源, 短路径 } from './壳工具'

type 工具页 = '' | '书签' | '历史' | '下载' | '权限'
type 标签菜单状态 = { 类: '标签' | '分组'; id: string; x: number; y: number } | null

const 工具页们: Array<{ id: Exclude<工具页, ''>; 名: string; 记: string }> = [
  { id: '书签', 名: '书签', 记: '★' },
  { id: '历史', 名: '历史', 记: '◷' },
  { id: '下载', 名: '下载', 记: '↓' },
  { id: '权限', 名: '权限', 记: '⛨' }
]

function 安全协议(地址: string): boolean {
  return /^(https|file|data):/i.test(地址 || '')
}

function 网址规范(原文: string): string {
  return 原文.replace(/^https?:\/\//i, '').replace(/\/$/, '')
}

/** AI 侧栏：与浏览器并行，不抢占当前对话；首次提问时把当前页正文喂给模型。 */
function AI侧栏(属性: {
  页面: 内置网页状态 | null
  宽: number
  on关闭: () => void
  on拖宽: (事件: ReactPointerEvent) => void
}) {
  const [历史, 设历史] = useState<Array<{ 问: string; 答: string }>>([])
  const [问题, 设问题] = useState('')
  const [会话id, 设会话id] = useState('')
  const [发送中, 设发送中] = useState(false)
  const [状态文, 设状态文] = useState('')
  const [错误, 设错误] = useState('')
  const [正文, 设正文] = useState<内置网页正文 | null>(null)
  const [提取中, 设提取中] = useState(false)
  const 会话引用 = useRef('')
  const 流文本 = useRef('')
  const 已喂正文 = useRef(false)
  const 页面标题 = 属性.页面?.标题 || '当前页面'

  useEffect(() => {
    return window.神识.事件.聊天((事件: 聊天事件) => {
      if (事件.conversationId !== 会话引用.current) return
      if (事件.type === '开始') {
        设发送中(true)
        设状态文('正在生成…')
      } else if (事件.type === '增量') {
        流文本.current += 事件.text
        设历史((旧) => 旧.map((项, 序) => (序 === 旧.length - 1 ? { ...项, 答: 流文本.current } : 项)))
      } else if (事件.type === '状态') {
        设状态文(事件.text)
      } else if (事件.type === '完成') {
        流文本.current = 事件.content
        设历史((旧) => 旧.map((项, 序) => (序 === 旧.length - 1 ? { ...项, 答: 事件.content } : 项)))
        设发送中(false)
        设状态文('')
      } else if (事件.type === '错误') {
        设错误(事件.message || 'AI 回复失败')
        设发送中(false)
        设状态文('')
      }
    })
  }, [])

  const 建会话 = async (): Promise<string> => {
    if (会话引用.current) return 会话引用.current
    const 会话 = await window.神识.会话.新建(`网页阅读 · ${页面标题}`)
    会话引用.current = 会话.id
    设会话id(会话.id)
    return 会话.id
  }

  const 提取 = async (): Promise<内置网页正文> => {
    设提取中(true)
    设错误('')
    try {
      const 内容 = await window.神识.浏览器.提取正文()
      设正文(内容)
      设状态文(`已提取 ${内容.正文.length} 字`)
      return 内容
    } finally {
      设提取中(false)
    }
  }

  const 提取并填入 = async () => {
    try {
      const 内容 = await 提取()
      设问题(`总结「${内容.标题 || 页面标题}」的核心内容`)
    } catch (原因) {
      设错误(错误文本(原因))
    }
  }

  const 提问 = async (问题文本: string) => {
    const 文本 = 问题文本.trim()
    if (!文本 || 发送中) return
    设错误('')
    设状态文('准备中…')
    设发送中(true)
    流文本.current = ''
    设历史((旧) => [...旧, { 问: 文本, 答: '' }])
    设问题('')
    try {
      const id = await 建会话()
      let 前缀 = ''
      if (!已喂正文.current) {
        const 内容 = 正文 || (await 提取())
        已喂正文.current = true
        前缀 = `【当前网页】${内容.标题 || 页面标题}\n${内容.地址}\n\n${内容.正文.slice(0, 12000)}\n\n【问题】\n`
      }
      const 结果 = await window.神识.聊天.发送({ conversationId: id, text: `${前缀}${文本}`, attachments: [] })
      if (!结果.ok) throw new Error(结果.message || '发送失败')
      if (结果.状态 === '排队') 设状态文(`已排队${结果.排队位 ? `，第 ${结果.排队位} 位` : ''}`)
    } catch (原因) {
      设错误(错误文本(原因))
      设发送中(false)
      设状态文('')
    }
  }

  const 发送到对话 = async () => {
    if (发送中) return
    设错误('')
    设发送中(true)
    设状态文('正在发送到对话…')
    try {
      const 内容 = 正文 || (await 提取())
      const 会话 = await window.神识.会话.新建(`网页 · ${内容.标题 || 页面标题}`)
      const 结果 = await window.神识.聊天.发送({
        conversationId: 会话.id,
        text: `请阅读以下网页并整理要点：\n\n标题：${内容.标题 || '未命名页面'}\n地址：${内容.地址}\n\n${内容.正文}`,
        attachments: []
      })
      if (!结果.ok) throw new Error(结果.message || '发送失败')
      await window.神识.会话.请求打开(会话.id)
      设状态文('已发送到对话')
    } catch (原因) {
      设错误(错误文本(原因))
    } finally {
      设发送中(false)
    }
  }

  return (
    <aside className="x-AI侧栏" style={{ width: 属性.宽 }} aria-label="AI 助手">
      <span className="x-侧栏拉手 x-侧栏拉手左" role="separator" aria-orientation="vertical" onPointerDown={属性.on拖宽} />
      <div className="x-AI侧栏头">
        <span className="x-AI徽">识</span>
        <div>
          <strong>AI 助手</strong>
          <small title={属性.页面?.地址 || ''}>{页面标题}</small>
        </div>
        <button type="button" className="x-图标钮" aria-label="收起 AI 侧栏" title="收起 AI 侧栏" onClick={属性.on关闭}>
          ›
        </button>
      </div>
      <div className="x-AI侧栏快捷">
        <button type="button" disabled={提取中 || 发送中} onClick={() => void 提取并填入()}>
          {提取中 ? '提取中…' : '提取页面'}
        </button>
        <button type="button" disabled={发送中} onClick={() => void 发送到对话()}>
          发送到对话
        </button>
      </div>
      {状态文 || 错误 ? (
        <div className="x-AI侧栏态" data-错={错误 ? '是' : '否'}>
          {错误 || 状态文}
        </div>
      ) : null}
      <div className="x-AI侧栏对话">
        {历史.length === 0 ? (
          <div className="x-AI侧栏空">
            <strong>就着网页问 AI</strong>
            <span>点「提取页面」会读取当前网页正文；第一次提问时自动带上正文，之后继续追问即可。</span>
            <div className="x-AI示例">
              {['总结这个页面的核心内容', '这篇内容有哪些关键结论？', '把页面内容整理成行动清单'].map((项) => (
                <button key={项} type="button" onClick={() => void 提问(项)} disabled={发送中}>
                  {项}
                </button>
              ))}
            </div>
          </div>
        ) : (
          历史.map((项, 序) => (
            <div key={`${序}_${项.问}`} className="x-AI对话项">
              <div className="x-AI问题">{项.问}</div>
              <div className="x-AI回复" data-空={项.答 ? '否' : '是'}>
                {项.答 ? (
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{项.答}</ReactMarkdown>
                ) : 序 === 历史.length - 1 && 发送中 ? (
                  '正在思考…'
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
      <div className="x-AI侧栏输入">
        <textarea
          value={问题}
          rows={2}
          placeholder={`问 AI 关于「${页面标题}」…`}
          disabled={发送中}
          onChange={(事件) => 设问题(事件.target.value)}
          onKeyDown={(事件) => {
            if (事件.key === 'Enter' && !事件.shiftKey) {
              事件.preventDefault()
              void 提问(问题)
            }
          }}
        />
        <button type="button" className="x-按钮" data-主="是" disabled={发送中 || !问题.trim()} onClick={() => void 提问(问题)}>
          {发送中 ? '生成中' : '发送'}
        </button>
      </div>
      {会话id ? <div className="x-AI侧栏脚">回复保存在会话「网页阅读 · {页面标题}」</div> : null}
    </aside>
  )
}

/**
 * 内置浏览器面：视觉标签、三段地址、常驻工具侧栏、AI 侧栏、阅读模式与下载权限。
 * 网页容器仍由预加载暴露的 window.神识.浏览器 驱动。
 */
export function 浏览面(属性: { on关闭: () => void; 激活?: boolean; 遮罩开?: boolean; on浮窗?: () => void }) {
  const 激活 = 属性.激活 !== false
  const 视口 = useRef<HTMLDivElement | null>(null)
  const 恢复会话 = useRef(读本地对象<{ 标签们?: string[]; 活动?: string }>(本地键.浏览会话))
  const [地址, 设地址] = useState('https://cn.bing.com')
  const [状态, 设状态] = useState<内置网页状态 | null>(null)
  const [缩略图们, 设缩略图们] = useState<Record<string, string>>({})
  const [慢载, 设慢载] = useState(false)
  const [提示, 设提示] = useState('')
  const [输入聚焦, 设输入聚焦] = useState(false)
  const [查找词, 设查找词] = useState('')
  const [缩放值, 设缩放值] = useState(100)
  const [书签们, 设书签们] = useState<浏览器记录[]>([])
  const [历史们, 设历史们] = useState<浏览器记录[]>([])
  const [权限们, 设权限们] = useState<浏览器权限项[]>([])
  const [下载目录, 设下载目录] = useState('')
  const [更多开, 设更多开] = useState(false)
  const [站点开, 设站点开] = useState(false)
  const [查找开, 设查找开] = useState(false)
  const [工具页, 设工具页] = useState<工具页>(() => {
    const 存 = 读本地(本地键.浏览侧栏)
    return 存 === '书签' || 存 === '历史' || 存 === '下载' || 存 === '权限' ? 存 : ''
  })
  const [工具宽, 设工具宽] = useState(() => {
    const 值 = Number(读本地(本地键.浏览侧栏宽))
    return Number.isFinite(值) && 值 >= 220 ? Math.min(460, Math.round(值)) : 300
  })
  const [AI开, 设AI开] = useState(() => 读本地(本地键.浏览AI开) === '1')
  const [AI宽, 设AI宽] = useState(() => {
    const 值 = Number(读本地(本地键.浏览AI宽))
    return Number.isFinite(值) && 值 >= 280 ? Math.min(560, Math.round(值)) : 340
  })
  const [折叠组, 设折叠组] = useState<Record<string, boolean>>(() => {
    try {
      const 值 = JSON.parse(读本地(本地键.浏览折叠组) || '{}')
      return 值 && typeof 值 === 'object' ? 值 : {}
    } catch {
      return {}
    }
  })
  const [标签菜单, 设标签菜单] = useState<标签菜单状态>(null)
  const [分组编辑, 设分组编辑] = useState<{ 标签id: string; 值: string } | null>(null)
  const [拖标签, 设拖标签] = useState('')
  const [拖过标签, 设拖过标签] = useState('')
  const 会话签名 = useRef('')
  const 边界镜 = useRef('')
  const 状态镜 = useRef<内置网页状态 | null>(null)
  const 地址镜 = useRef('')
  状态镜.current = 状态
  地址镜.current = 地址
  // 原生网页层永远盖在 DOM 之上：标签菜单、地址补全、站点信息等浮层打开时，
  // 需要先收起网页视图，否则菜单会被网页盖住。
  const 有浮层 = Boolean(标签菜单 || 分组编辑 || 站点开 || 更多开 || 查找开)

  const 刷新权限 = async () => {
    try {
      设权限们(await window.神识.浏览器.权限们())
    } catch (错误) {
      设提示(`读取站点权限失败：${错误文本(错误)}`)
    }
  }

  const 取边界 = (): 浏览器边界 | null => {
    const 矩形 = 视口.current?.getBoundingClientRect()
    if (!矩形 || 矩形.width < 2 || 矩形.height < 2) return null
    return {
      x: Math.round(矩形.left),
      y: Math.round(矩形.top),
      width: Math.round(矩形.width),
      height: Math.round(矩形.height)
    }
  }

  useEffect(() => {
    let 活 = true
    const 同步边界 = async (首次: boolean) => {
      const 边界 = 取边界()
      if (!边界) return
      const 签名 = `${边界.x},${边界.y},${边界.width},${边界.height}`
      // 尺寸没变就不再发 IPC：浮窗里 ResizeObserver 容易被原生视图重排带着反复触发
      if (!首次 && 签名 === 边界镜.current) return
      边界镜.current = 签名
      try {
        if (首次) {
          const 保存 = 恢复会话.current
          const 标签们 = (保存?.标签们 || []).filter((项) => typeof 项 === 'string' && 项.trim()).slice(0, 8)
          const 活动 = String(保存?.活动 || '')
          let 新状态 = await window.神识.浏览器.打开(标签们[0] || 活动 || '', 边界)
          for (const 标签地址 of 标签们.slice(1)) {
            await window.神识.浏览器.新建标签(标签地址)
          }
          if (标签们.length > 1) {
            const 全 = await window.神识.浏览器.状态()
            const 目标 = 标签们.indexOf(活动)
            if (目标 > 0 && 全.标签们[目标]) 新状态 = await window.神识.浏览器.切换标签(全.标签们[目标].id)
            else 新状态 = 全
          }
          if (活) 设状态(新状态)
          if (活 && 新状态.地址) 设地址(新状态.地址)
        } else {
          await window.神识.浏览器.设置边界(边界)
        }
      } catch (错误) {
        if (活) 设提示(`浏览器打开失败：${错误文本(错误)}`)
      }
    }
    const 启动 = window.setTimeout(() => void 同步边界(true), 60)
    void window.神识.浏览器.书签们().then((值) => { if (活) 设书签们(值) }).catch(() => undefined)
    void window.神识.浏览器.历史().then((值) => { if (活) 设历史们(值) }).catch(() => undefined)
    void window.神识.浏览器.权限们().then((值) => { if (活) 设权限们(值) }).catch(() => undefined)
    void window.神识.浏览器.下载目录().then((值) => { if (活) 设下载目录(值) }).catch(() => undefined)
    const 取消订阅 = window.神识.浏览器.订阅状态((值) => {
      if (活) 设状态(值)
    })
    const 缩放 = () => void 同步边界(false)
    const 观察 = new ResizeObserver(缩放)
    if (视口.current) 观察.observe(视口.current)
    window.addEventListener('resize', 缩放)
    return () => {
      活 = false
      window.clearTimeout(启动)
      取消订阅()
      观察.disconnect()
      window.removeEventListener('resize', 缩放)
      // 卸载（切标签 / 关浮窗）时只交给主进程按宿主窗口收视图，不在这里全局关闭，
      // 否则主窗和浮窗会互相把对方的浏览标签清空
    }
  }, [])

  // 地址变化后补拉一次历史：首次打开的空历史不会包含刚访问的页面，
  // 若只在挂载时读一次，地址栏补全要等重启才认识这些页面。
  useEffect(() => {
    if (!状态?.地址) return
    let 活 = true
    const 计时 = window.setTimeout(() => {
      void window.神识.浏览器.历史().then((值) => { if (活) 设历史们(值) }).catch(() => undefined)
    }, 900)
    return () => {
      活 = false
      window.clearTimeout(计时)
    }
  }, [状态?.地址])

  // 网页视图是全局唯一的，主窗和浮窗谁在前台谁把它接过来：
  // 浮窗关掉、或从浮窗切回主窗时，这里把视图重新挂到自己的窗口上（同址不重载）
  useEffect(() => {
    let 上次 = 0
    const 自愈 = () => {
      if (!激活) return
      if (document.visibilityState !== 'visible') return
      const 现在 = Date.now()
      // 两个窗口抢同一份网页视图时 focus 会来回抖，这里限流，避免把主进程拖爆
      if (现在 - 上次 < 900) return
      const 边界 = 取边界()
      if (!边界) return
      const 当前 = 状态镜.current
      // 还没第一次打开过就交给上面的同步边界，别用初始地址把已恢复的会话页顶掉
      if (!当前) return
      上次 = 现在
      void window.神识.浏览器
        .打开(当前.地址 || 地址镜.current, 边界)
        .then((值) => 设状态(值))
        .catch(() => undefined)
    }
    window.addEventListener('focus', 自愈)
    document.addEventListener('visibilitychange', 自愈)
    // 切回这个标签时立刻把视图接过来，不等下一次 focus
    if (激活) 自愈()
    return () => {
      window.removeEventListener('focus', 自愈)
      document.removeEventListener('visibilitychange', 自愈)
    }
    // 取边界读的是视口 ref，切激活态时重新绑一次即可
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [激活])

  useEffect(() => {
    if (!状态) return
    const 保存 = {
      标签们: 状态.标签们.map((项) => 项.地址).filter((项) => 项 && /^(https?|file):/i.test(项)),
      活动: /^(https?|file):/i.test(状态.地址) ? 状态.地址 : ''
    }
    const 签名 = JSON.stringify(保存)
    if (签名 !== 会话签名.current) {
      会话签名.current = 签名
      写本地对象(本地键.浏览会话, 保存)
    }
  }, [状态])

  useEffect(() => {
    if (!更多开 && !查找开 && !标签菜单 && !分组编辑) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape') return
      设更多开(false)
      设查找开(false)
      设站点开(false)
      设标签菜单(null)
      设分组编辑(null)
    }
    window.addEventListener('keydown', 按键)
    return () => window.removeEventListener('keydown', 按键)
  }, [更多开, 查找开, 标签菜单, 分组编辑])

  useEffect(() => {
    if (!提示) return
    const 计时 = window.setTimeout(() => 设提示(''), 6500)
    return () => window.clearTimeout(计时)
  }, [提示])

  useEffect(() => {
    if (状态?.地址 && !输入聚焦) 设地址(状态.地址)
  }, [状态?.地址, 输入聚焦])

  // 内置视图偶发一直停在「加载中」：超时后给出可操作提示，避免用户干等
  useEffect(() => {
    if (!状态?.加载中) {
      设慢载(false)
      return
    }
    const 计时 = window.setTimeout(() => 设慢载(true), 12000)
    return () => window.clearTimeout(计时)
  }, [状态?.加载中, 状态?.地址])

  // 缩略图低频刷新：只抓活动标签，非活动标签保留最后一帧，整张图不进入 800ms 状态轮询
  useEffect(() => {
    if (!激活 || 有浮层 || 输入聚焦) return
    let 活 = true
    const 抓 = () => {
      void window.神识.浏览器
        .捕获缩略图()
        .then((值) => {
          if (活) 设缩略图们(值)
        })
        .catch(() => undefined)
    }
    const 首抓 = window.setTimeout(抓, 900)
    const 轮 = window.setInterval(抓, 3000)
    return () => {
      活 = false
      window.clearTimeout(首抓)
      window.clearInterval(轮)
    }
  }, [激活, 状态?.活动标签, 有浮层, 输入聚焦])

  useEffect(() => {
    写本地(本地键.浏览侧栏, 工具页)
  }, [工具页])

  useEffect(() => {
    写本地(本地键.浏览侧栏宽, String(工具宽))
  }, [工具宽])

  useEffect(() => {
    写本地(本地键.浏览AI开, AI开 ? '1' : '0')
  }, [AI开])

  useEffect(() => {
    写本地(本地键.浏览AI宽, String(AI宽))
  }, [AI宽])

  useEffect(() => {
    写本地对象(本地键.浏览折叠组, 折叠组)
  }, [折叠组])

  const 刷新缩略图 = () => {
    void window.神识.浏览器
      .捕获缩略图()
      .then(设缩略图们)
      .catch(() => undefined)
  }

  useEffect(() => {
    if (!标签菜单 && !分组编辑) return
    const 点外 = (事件: PointerEvent) => {
      const 目标 = 事件.target as Element | null
      if (目标?.closest('.x-浏览菜单') || 目标?.closest('.x-浏览分组编辑')) return
      if (目标?.closest('.x-浏览标签') || 目标?.closest('.x-浏览组签')) return
      设标签菜单(null)
      设分组编辑(null)
    }
    document.addEventListener('pointerdown', 点外, true)
    return () => document.removeEventListener('pointerdown', 点外, true)
  }, [标签菜单, 分组编辑])

  const 前往 = async (目标地址?: string) => {
    const 边界 = 取边界()
    if (!边界) return 设提示('浏览器区域还没准备好，请稍等')
    const 目标 = String(目标地址 ?? 地址).trim()
    if (!目标) return 设提示('先输入网址，再点访问')
    设提示('')
    try {
      设状态(await window.神识.浏览器.打开(目标, 边界))
      window.setTimeout(刷新缩略图, 500)
    } catch (错误) {
      设提示(`打开失败：${错误文本(错误)}`)
    }
  }

  const 执行 = async (动作: () => Promise<void>, 文案: string) => {
    设提示('')
    try {
      await 动作()
      设状态(await window.神识.浏览器.状态())
      if (文案) 设提示(文案)
    } catch (错误) {
      设提示(`操作失败：${错误文本(错误)}`)
    }
  }

  const 执行状态 = async (动作: () => Promise<内置网页状态>, 文案: string) => {
    设提示('')
    try {
      设状态(await 动作())
      if (文案) 设提示(文案)
    } catch (错误) {
      设提示(`操作失败：${错误文本(错误)}`)
    }
  }

  const 刷新书签 = async () => {
    try {
      设书签们(await window.神识.浏览器.书签们())
    } catch (错误) {
      设提示(`读取书签失败：${错误文本(错误)}`)
    }
  }

  const 缩放 = async (倍数: number) => {
    await 执行状态(() => window.神识.浏览器.设缩放(倍数), '')
    设缩放值(Math.round(倍数 * 100))
  }

  const 关闭 = () => {
    void window.神识.浏览器
      .关闭()
      .catch(() => undefined)
      .finally(属性.on关闭)
  }

  const 打开工具 = (页: Exclude<工具页, ''>) => {
    设站点开(false)
    设更多开(false)
    设标签菜单(null)
    设工具页((旧) => (旧 === 页 ? '' : 页))
    if (页 === '书签') void 刷新书签()
    if (页 === '历史') void window.神识.浏览器.历史().then(设历史们).catch((错误) => 设提示(`读取历史失败：${错误文本(错误)}`))
    if (页 === '下载') void window.神识.浏览器.状态().then(设状态).catch(() => undefined)
    if (页 === '权限') void 刷新权限()
  }

  const 答复权限 = async (允许: boolean, 记住: boolean, 文案: string) => {
    try {
      await window.神识.浏览器.答复权限(允许, 记住)
      设提示(文案)
      await 刷新权限()
    } catch (错误) {
      设提示(`权限答复失败：${错误文本(错误)}`)
    }
  }

  const 撤销站点权限 = async (来源: string, 键?: string) => {
    try {
      设权限们(await window.神识.浏览器.撤销权限(来源, 键))
      设提示(键 ? `已撤销「${键}」权限` : `已撤销 ${来源} 的全部权限`)
    } catch (错误) {
      设提示(`撤销权限失败：${错误文本(错误)}`)
    }
  }

  const 选择下载目录 = async () => {
    try {
      const 目录 = await window.神识.浏览器.选择下载目录()
      设下载目录(目录)
      设提示(`下载将保存到：${目录}`)
    } catch (错误) {
      设提示(`选择下载目录失败：${错误文本(错误)}`)
    }
  }

  useEffect(() => {
    if (!站点开 && !更多开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape') return
      设站点开(false)
      设更多开(false)
    }
    const 点外 = (事件: PointerEvent) => {
      const 目标 = 事件.target as Element | null
      if (站点开 && !目标?.closest('.x-站点信息') && !目标?.closest('.x-站点弹')) 设站点开(false)
      if (更多开 && !目标?.closest('.x-浏览更多钮') && !目标?.closest('.x-浏览更多')) 设更多开(false)
    }
    window.addEventListener('keydown', 按键)
    document.addEventListener('pointerdown', 点外, true)
    return () => {
      window.removeEventListener('keydown', 按键)
      document.removeEventListener('pointerdown', 点外, true)
    }
  }, [站点开, 更多开])

  const 拖宽 = (类型: '工具' | 'AI') => (事件: ReactPointerEvent) => {
    事件.preventDefault()
    const 起点 = 事件.clientX
    const 原宽 = 类型 === '工具' ? 工具宽 : AI宽
    const 移动 = (移动事件: PointerEvent) => {
      const 差 = 移动事件.clientX - 起点
      const 新宽 = 类型 === '工具' ? 原宽 + 差 : 原宽 - 差
      if (类型 === '工具') 设工具宽(Math.max(220, Math.min(460, 新宽)))
      else 设AI宽(Math.max(280, Math.min(560, 新宽)))
    }
    const 松开 = () => {
      window.removeEventListener('pointermove', 移动)
      window.removeEventListener('pointerup', 松开)
    }
    window.addEventListener('pointermove', 移动)
    window.addEventListener('pointerup', 松开)
  }

  const 当前标签 = 状态?.标签们.find((项) => 项.id === 状态?.活动标签)
  const 当前站点 = 站点来源(状态?.地址 || 地址)
  const 本站权限 = 权限们.filter((项) => 项.来源 === 当前站点)
  const 下载数 = 状态?.下载们?.length || 0
  const 当前安全 = 安全协议(状态?.地址 || 地址)
  const 已收藏 = Boolean(状态?.地址 && 书签们.some((项) => 项.地址 === 状态.地址))
  const 脚注 = 状态?.错误 || 提示 || 状态?.标题 || '等待网址'
  const 当前书签 = 书签们.find((项) => 项.地址 === (状态?.地址 || ''))
  const 补全 = useMemo(() => {
    const 词 = 地址.trim().toLowerCase()
    if (!输入聚焦 || !词 || 词 === String(状态?.地址 || '').toLowerCase()) return [] as 浏览器记录[]
    const 池 = [...书签们, ...历史们]
    const 见过 = new Set<string>()
    const 结果: 浏览器记录[] = []
    for (const 项 of 池) {
      if (!项.地址 || 见过.has(项.地址)) continue
      const 文本 = `${项.标题} ${项.地址}`.toLowerCase()
      if (!文本.includes(词)) continue
      见过.add(项.地址)
      结果.push(项)
      if (结果.length >= 6) break
    }
    return 结果
  }, [地址, 输入聚焦, 状态?.地址, 书签们, 历史们])

  // 只有地址补全真正弹出时才收起原生网页视图；地址框单纯保持焦点不应把网页整片藏掉。
  const 补全浮层 = 输入聚焦 && 补全.length > 0
  // 原生网页层收起时用最后一帧缩略图垫底，避免标签菜单/地址补全一打开就露出空占位。
  const 冻结图 = (有浮层 || 补全浮层 || 属性.遮罩开) && 当前标签 ? 缩略图们[当前标签.id] || '' : ''
  useEffect(() => {
    if (!激活) return
    void window.神识.浏览器.设可见(!有浮层 && !补全浮层).catch(() => undefined)
  }, [有浮层, 补全浮层, 激活])

  const 聚焦地址 = () => {
    设输入聚焦(true)
    void window.神识.浏览器.历史().then(设历史们).catch(() => undefined)
    void window.神识.浏览器.书签们().then(设书签们).catch(() => undefined)
  }

  const 切换书签 = async () => {
    try {
      if (当前书签) {
        设书签们(await window.神识.浏览器.删书签(当前书签.id))
        设提示('已取消收藏')
      } else {
        设书签们(await window.神识.浏览器.加书签())
        设提示('已加入书签')
      }
    } catch (错误) {
      设提示(`收藏操作失败：${错误文本(错误)}`)
    }
  }

  const 应用分组 = async (标签id: string, 名称: string) => {
    const 名 = 名称.trim()
    if (!名) {
      await 执行状态(() => window.神识.浏览器.设置标签(标签id, { 分组: '', 分组名: '' }), '已移出分组')
      设分组编辑(null)
      return
    }
    const 现有 = 状态?.标签们.find((项) => 项.分组名 === 名 && 项.分组)
    const 组id = 现有?.分组 || `组_${Date.now()}`
    await 执行状态(() => window.神识.浏览器.设置标签(标签id, { 分组: 组id, 分组名: 名 }), `已加入分组「${名}」`)
    设分组编辑(null)
  }

  const 解散分组 = async (组id: string) => {
    const 成员 = (状态?.标签们 || []).filter((项) => 项.分组 === 组id)
    for (const 项 of 成员) {
      await window.神识.浏览器.设置标签(项.id, { 分组: '', 分组名: '' }).catch(() => undefined)
    }
    const 新状态 = await window.神识.浏览器.状态().catch(() => null)
    if (新状态) 设状态(新状态)
    设标签菜单(null)
    设提示('已解散分组')
  }

  const 拖入 = async (目标id: string) => {
    if (!拖标签 || 拖标签 === 目标id) return
    const 列表 = 状态?.标签们 || []
    const 目标序 = 列表.findIndex((项) => 项.id === 目标id)
    if (目标序 < 0) return
    await 执行状态(() => window.神识.浏览器.移动标签(拖标签, 目标序), '')
    设拖标签('')
    设拖过标签('')
  }

  const 渲染标签 = (标签: 状态标签) => {
    const 活 = 标签.id === 状态?.活动标签
    return (
      <div
        key={标签.id}
        className="x-浏览标签"
        data-活={活 ? '是' : '否'}
        data-固定={标签.固定 ? '是' : '否'}
        data-挂起={标签.挂起 ? '是' : '否'}
        data-拖动={拖标签 === 标签.id ? '是' : '否'}
        data-拖过={拖过标签 === 标签.id ? '是' : '否'}
        draggable
        role="tab"
        aria-selected={活}
        tabIndex={0}
        title={`${标签.标题 || '新标签页'}${标签.挂起 ? '（已挂起，点击恢复）' : ''}\n${标签.地址 || ''}`}
        onClick={() => void 执行状态(() => window.神识.浏览器.切换标签(标签.id), '').then(刷新缩略图)}
        onKeyDown={(事件) => {
          if (事件.key === 'Enter' || 事件.key === ' ') {
            事件.preventDefault()
            void 执行状态(() => window.神识.浏览器.切换标签(标签.id), '')
          }
        }}
        onContextMenu={(事件) => {
          事件.preventDefault()
          设标签菜单({ 类: '标签', id: 标签.id, x: 事件.clientX, y: 事件.clientY })
        }}
        onDragStart={(事件) => {
          设拖标签(标签.id)
          事件.dataTransfer.effectAllowed = 'move'
          事件.dataTransfer.setData('text/plain', 标签.id)
        }}
        onDragOver={(事件) => {
          事件.preventDefault()
          if (拖标签 && 拖标签 !== 标签.id) 设拖过标签(标签.id)
        }}
        onDrop={(事件) => {
          事件.preventDefault()
          void 拖入(标签.id)
        }}
        onDragEnd={() => {
          设拖标签('')
          设拖过标签('')
        }}
      >
        <div className="x-标签缩略图框">
          {缩略图们[标签.id] ? (
            <img className="x-标签缩略图" src={缩略图们[标签.id]} alt="" draggable={false} />
          ) : (
            <span className="x-标签占位图" aria-hidden="true">
              {标签.标题?.slice(0, 1) || '网'}
            </span>
          )}
          {标签.固定 ? <span className="x-标签钉" title="已固定">⌖</span> : null}
          {标签.静音 ? <span className="x-标签静" title="已静音">♪̸</span> : null}
          {标签.挂起 ? <span className="x-标签挂起" title="已挂起，点击恢复">💤</span> : null}
        </div>
        <div className="x-浏览标签名">{标签.标题 || '新标签页'}</div>
        <button
          type="button"
          className="x-浏览标签关"
          aria-label="关闭标签"
          title="关闭标签"
          onClick={(事件) => {
            事件.stopPropagation()
            void 执行状态(() => window.神识.浏览器.关闭标签(标签.id), '')
          }}
        >
          ×
        </button>
      </div>
    )
  }

  type 状态标签 = 内置网页状态['标签们'][number]

  const 渲染标签条 = () => {
    const 标签们 = 状态?.标签们 || []
    const 已渲染组 = new Set<string>()
    return 标签们.map((标签) => {
      if (!标签.分组) return 渲染标签(标签)
      if (已渲染组.has(标签.分组)) {
        // 组内所有标签已经由该组块统一渲染，这里不能再渲染一遍
        return null
      }
      已渲染组.add(标签.分组)
      const 收起 = Boolean(折叠组[标签.分组])
      return (
        <div key={`组_${标签.分组}`} className="x-浏览组块">
          <button
            type="button"
            className="x-浏览组签"
            data-折叠={收起 ? '是' : '否'}
            title={`${标签.分组名 || '标签分组'}：点击${收起 ? '展开' : '折叠'}`}
            onClick={() => 设折叠组((旧) => ({ ...旧, [标签.分组!]: !旧[标签.分组!] }))}
            onContextMenu={(事件) => {
              事件.preventDefault()
              设标签菜单({ 类: '分组', id: 标签.分组!, x: 事件.clientX, y: 事件.clientY })
            }}
          >
            <span>{收起 ? '▸' : '▾'}</span>
            {标签.分组名 || '分组'}
          </button>
          {收起 ? null : 标签们.filter((项) => 项.分组 === 标签.分组).map(渲染标签)}
        </div>
      )
    })
  }

  return (
    <section className="x-浏览面" aria-label="内置浏览器">
      <div className="x-浏览标签条" role="tablist" aria-label="网页标签">
        {渲染标签条()}
        <button
          type="button"
          className="x-按钮 x-浏览加签"
          aria-label="新建标签"
          title="新建标签页"
          onClick={() => void 执行状态(() => window.神识.浏览器.新建标签(''), '').then(刷新缩略图)}
        >
          ＋
        </button>
      </div>
      <div className="x-浏览头">
        <div className="x-浏览导航" role="group" aria-label="网页导航">
          <button
            type="button"
            className="x-浏览圆钮"
            aria-label="后退"
            title="后退"
            disabled={!状态?.可后退}
            onClick={() => void 执行(() => window.神识.浏览器.后退(), '')}
          >
            ←
          </button>
          <button
            type="button"
            className="x-浏览圆钮"
            aria-label="前进"
            title="前进"
            disabled={!状态?.可前进}
            onClick={() => void 执行(() => window.神识.浏览器.前进(), '')}
          >
            →
          </button>
          {状态?.加载中 ? (
            <button type="button" className="x-浏览圆钮" aria-label="停止加载" title="停止加载" onClick={() => void 执行(() => window.神识.浏览器.停止(), '已停止加载')}>
              ✕
            </button>
          ) : (
            <button type="button" className="x-浏览圆钮" aria-label="刷新" title="刷新" onClick={() => void 执行(() => window.神识.浏览器.刷新(), '')}>
              ↻
            </button>
          )}
        </div>
        <div className="x-浏览地址栏">
          <button
            type="button"
            className="x-站点标识 x-站点信息"
            aria-haspopup="menu"
            aria-expanded={站点开}
            title={状态?.标题 || 状态?.地址 || '当前站点'}
            onClick={() => {
              设更多开(false)
              设站点开((旧) => !旧)
            }}
          >
            <span className="x-站点锁" data-安全={当前安全 ? '是' : '否'} aria-hidden="true">
              {当前安全 ? (
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
                  <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
                  <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" />
                </svg>
              ) : (
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
                  <path d="M8 2.5 14 13H2z" />
                  <path d="M8 6v3.3M8 11.3v.3" />
                </svg>
              )}
            </span>
            <span className="x-站点名">{站点名(状态?.地址 || 地址) || '还没有打开网页'}</span>
            {本站权限.length || 下载数 ? <i>{本站权限.length + 下载数}</i> : null}
          </button>
          <div className="x-地址输入区">
            <input
              className="x-输入 x-浏览地址"
              aria-label="网页地址"
              placeholder="输入网址或搜索词，回车访问"
              value={地址}
              autoFocus
              onFocus={聚焦地址}
              onBlur={() => window.setTimeout(() => 设输入聚焦(false), 120)}
              onChange={(事件) => 设地址(事件.target.value)}
              onKeyDown={(事件) => {
                if (事件.key === 'Enter') void 前往()
                if (事件.key === 'Escape') 事件.currentTarget.blur()
              }}
            />
            {输入聚焦 && 补全.length > 0 ? (
              <div className="x-地址补全" role="listbox" aria-label="地址补全">
                {补全.map((项) => (
                  <button
                    key={项.id}
                    type="button"
                    role="option"
                    onMouseDown={(事件) => 事件.preventDefault()}
                    onClick={() => {
                      设地址(项.地址)
                      void 前往(项.地址)
                    }}
                  >
                    <span className="x-补全文">{项.标题 || 项.地址}</span>
                    <span className="x-补全址">{网址规范(项.地址)}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            className="x-浏览AI钮"
            data-开={AI开 ? '是' : '否'}
            title={AI开 ? '收起 AI 助手' : '打开 AI 助手'}
            aria-label="AI 助手"
            onClick={() => 设AI开((旧) => !旧)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M9 1 3 9h4l-1 6 6-8H9z" />
            </svg>
          </button>
          <button
            type="button"
            className="x-浏览书签钮"
            data-已收藏={已收藏 ? '是' : '否'}
            title={已收藏 ? '取消收藏' : '收藏当前页'}
            aria-label={已收藏 ? '取消收藏' : '收藏当前页'}
            onClick={() => void 切换书签()}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill={已收藏 ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
              <path d="M4 1h8v14l-4-3-4 3z" />
            </svg>
          </button>
          <button
            type="button"
            className="x-浏览工具钮"
            data-开={工具页 ? '是' : '否'}
            title={工具页 ? '收起工具侧栏' : '打开书签、历史、下载与权限'}
            aria-label="浏览器工具侧栏"
            onClick={() => {
              const 存 = 读本地(本地键.浏览侧栏)
              const 页: 工具页 = 存 === '书签' || 存 === '历史' || 存 === '下载' || 存 === '权限' ? 存 : '书签'
              设工具页((旧) => (旧 ? '' : 页))
            }}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
              <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
              <path d="M6 2.5v11M9 6h2.5M9 9h2.5" />
            </svg>
          </button>
          <button
            type="button"
            className="x-浏览阅读钮"
            data-开={当前标签?.阅读模式 ? '是' : '否'}
            title={当前标签?.阅读模式 ? '退出阅读模式' : '进入阅读模式'}
            aria-label={当前标签?.阅读模式 ? '退出阅读模式' : '进入阅读模式'}
            onClick={() => void 执行状态(() => window.神识.浏览器.切换阅读模式(!当前标签?.阅读模式), '')}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
              <path d="M2 3h5a3 3 0 0 1 3 3v7a2 2 0 0 0-2-2H2zM14 3H9a3 3 0 0 0-3 3v7a2 2 0 0 1 2-2h6z" />
            </svg>
          </button>
          <button type="button" className="x-浏览前往" aria-label="访问地址" title="访问地址" onClick={() => void 前往()}>
            ↵
          </button>
        </div>
        <button
          type="button"
          className="x-浏览圆钮 x-浏览更多钮"
          aria-label="更多浏览工具"
          aria-haspopup="menu"
          aria-expanded={更多开}
          title="更多工具：查找、缩放、打印"
          onClick={() => {
            设站点开(false)
            设更多开((旧) => !旧)
          }}
        >
          ⋯
        </button>
        <button type="button" className="x-浏览圆钮 x-浏览关闭钮" aria-label="关闭浏览器" title="关闭浏览器" onClick={关闭}>
          ×
        </button>
        <span className="x-浏览安全线" data-不安全={当前安全 ? '否' : '是'} aria-hidden="true" />
        <span className="x-浏览进度" data-载={状态?.加载中 ? '是' : '否'} aria-hidden="true" />
      </div>
      {站点开 ? (
        <div className="x-站点弹" role="menu" aria-label="站点信息">
          <div className="x-站点弹头">
            <strong title={状态?.地址 || 地址}>{站点名(状态?.地址 || 地址) || '当前站点'}</strong>
            <span>{当前站点 || '未加载'}</span>
          </div>
          <button type="button" role="menuitem" onClick={() => 打开工具('权限')}>
            站点权限 <i>{本站权限.length}</i>
          </button>
          <button type="button" role="menuitem" onClick={() => 打开工具('下载')}>
            下载 <i>{下载数}</i>
          </button>
          <div className="x-站点弹组" role="group" aria-label="收藏与浏览记录">
            <button type="button" role="menuitem" onClick={() => { 设站点开(false); void 切换书签() }}>
              {已收藏 ? '取消收藏当前页' : '收藏当前页'}
            </button>
            <button type="button" role="menuitem" onClick={() => 打开工具('书签')}>
              书签 {书签们.length}
            </button>
            <button type="button" role="menuitem" onClick={() => 打开工具('历史')}>
              历史
            </button>
          </div>
          <button type="button" role="menuitem" onClick={() => { 设站点开(false); void 选择下载目录() }}>
            下载目录 · {短路径(下载目录 || '下载/神识下载')}
          </button>
        </div>
      ) : null}
      {更多开 ? (
        <div className="x-浏览更多" role="menu" aria-label="更多浏览工具">
          <button type="button" role="menuitem" onClick={() => { 设查找开(true); 设更多开(false) }}>
            页内查找
          </button>
          <button type="button" role="menuitem" onClick={() => { 设更多开(false); void 执行(() => window.神识.浏览器.打印(), '已打开打印') }}>打印</button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              设更多开(false)
              void window.神识.浏览器
                .导出PDF()
                .then((路径) => 设提示(`已存为 PDF：${路径}`))
                .catch((错误) => 设提示(`导出 PDF 失败：${错误文本(错误)}`))
            }}
          >
            存为 PDF
          </button>
          <button type="button" role="menuitem" onClick={() => { 设更多开(false); void 执行(() => window.神识.浏览器.打开外部(), '已交给系统浏览器') }}>
            外部浏览器打开
          </button>
          <div className="x-浏览缩放" role="group" aria-label="网页缩放">
            <button type="button" aria-label="缩小网页" onClick={() => void 缩放((状态?.缩放 || 1) - 0.1)}>－</button>
            <span>{状态?.缩放 ? `${Math.round(状态.缩放 * 100)}%` : `${缩放值}%`}</span>
            <button type="button" aria-label="放大网页" onClick={() => void 缩放((状态?.缩放 || 1) + 0.1)}>＋</button>
          </div>
        </div>
      ) : null}
      {查找开 ? (
        <div className="x-浏览查找条" role="search">
          <input
            className="x-输入小 x-浏览查找"
            autoFocus
            aria-label="页内查找关键词"
            placeholder="在当前页面查找"
            value={查找词}
            onChange={(事件) => 设查找词(事件.target.value)}
            onKeyDown={(事件) => {
              if (事件.key === 'Enter') void 执行状态(() => window.神识.浏览器.查找(查找词), '')
              if (事件.key === 'Escape') 设查找开(false)
            }}
          />
          <span className="x-小字">{状态?.查找?.总数 ? `${状态.查找.当前}/${状态.查找.总数}` : '没有匹配'}</span>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行状态(() => window.神识.浏览器.查找(查找词), '')}>查找下一个</button>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.神识.浏览器.停止查找(), '')}>清除</button>
          <button type="button" className="x-图标钮" aria-label="关闭查找" onClick={() => { 设查找开(false); void window.神识.浏览器.停止查找().catch(() => undefined) }}>
            ×
          </button>
        </div>
      ) : null}
      {状态?.待授权 ? (
        <div className="x-浏览权限" role="alert">
          <span className="x-浏览权限图" aria-hidden="true">!</span>
          <span>{状态.待授权.来源} 请求「{状态.待授权.权限}」权限</span>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 答复权限(true, true, '已允许并记住')}>允许并记住</button>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 答复权限(true, false, '已允许本次')}>仅本次</button>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 答复权限(false, false, '已拒绝')}>拒绝</button>
        </div>
      ) : null}
      <div className="x-浏览主体">
        {工具页 ? (
          <aside className="x-浏览工具侧栏" style={{ width: 工具宽 }} aria-label="浏览器工具侧栏">
            <div className="x-浏览工具头">
              <div className="x-浏览工具页签" role="tablist" aria-label="侧栏页面">
                {工具页们.map((项) => (
                  <button
                    key={项.id}
                    type="button"
                    role="tab"
                    aria-selected={工具页 === 项.id}
                    data-选={工具页 === 项.id ? '是' : '否'}
                    title={项.名}
                    onClick={() => 打开工具(项.id)}
                  >
                    <span aria-hidden="true">{项.记}</span>
                    {项.名}
                  </button>
                ))}
              </div>
              <button type="button" className="x-图标钮" aria-label="收起工具侧栏" title="收起工具侧栏" onClick={() => 设工具页('')}>
                ‹
              </button>
            </div>
            <div className="x-浏览工具体">
              {工具页 === '权限' ? (
                <>
                  <div className="x-浏览抽屉行">
                    <span className="x-小字">已记住 {权限们.length} 项站点权限；撤销后网页会重新询问。</span>
                    {当前站点 && 权限们.length ? (
                      <button type="button" className="x-按钮 x-小钮" onClick={() => void 撤销站点权限(当前站点)}>
                        撤销本站全部
                      </button>
                    ) : null}
                  </div>
                  {权限们.length === 0 ? (
                    <span className="x-小字">还没有记住的权限。网页请求定位、麦克风、剪贴板等权限时，选择“允许并记住”会出现在这里。</span>
                  ) : (
                    权限们.slice(0, 60).map((项) => (
                      <div key={`${项.来源}_${项.键}`} className="x-浏览抽屉行" data-当前={项.来源 === 当前站点 ? '是' : '否'}>
                        <span className="x-浏览权限站" title={项.来源}>
                          <strong>{项.来源.replace(/^https?:\/\//, '')}</strong>
                          <span className="x-小字">{项.名称}</span>
                        </span>
                        <button type="button" className="x-按钮 x-小钮" onClick={() => void 撤销站点权限(项.来源, 项.键)}>
                          撤销
                        </button>
                      </div>
                    ))
                  )}
                </>
              ) : 工具页 === '下载' ? (
                <>
                  <div className="x-浏览抽屉行">
                    <span className="x-浏览抽屉链" title={下载目录 || '下载/神识下载'}>
                      保存到
                      <span className="x-小字">{下载目录 || '下载/神识下载'}</span>
                    </span>
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 选择下载目录()}>
                      更改目录
                    </button>
                  </div>
                  {下载数 === 0 ? (
                    <span className="x-小字">还没有下载任务。网页触发的下载会按上面的目录保存。</span>
                  ) : (
                    <>
                      <div className="x-浏览抽屉行">
                        <span className="x-小字">共 {下载数} 项</span>
                        <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.神识.浏览器.清空下载(), '已清空下载列表')}>
                          清空列表
                        </button>
                      </div>
                      {(状态?.下载们 || []).slice(0, 40).map((项) => (
                        <div key={项.id} className="x-浏览抽屉行">
                          <span className="x-浏览抽屉链" title={`${项.文件名} ${项.保存路径}`}>
                            {项.文件名}
                            <span className="x-小字">
                              {` · ${项.状态}${项.总字节 ? ` ${Math.min(100, Math.round((项.已收字节 / 项.总字节) * 100))}%` : ''}`}
                            </span>
                          </span>
                          {项.状态 === '下载中' ? (
                            <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.神识.浏览器.取消下载(项.id), '已取消下载')}>
                              取消
                            </button>
                          ) : null}
                          {项.状态 === '已完成' ? (
                            <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.神识.浏览器.打开下载文件(项.id), '已打开下载文件')}>
                              打开
                            </button>
                          ) : null}
                          {项.状态 !== '下载中' ? (
                            <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.神识.浏览器.打开下载位置(项.id), '已在资源管理器中定位')}>
                              位置
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </>
                  )}
                </>
              ) : (工具页 === '书签' ? 书签们 : 历史们).length === 0 ? (
                <span className="x-小字">{工具页 === '书签' ? '还没有书签，点地址栏的星标收藏' : '还没有浏览记录'}</span>
              ) : (
                (工具页 === '书签' ? 书签们 : 历史们).slice(0, 80).map((项) => (
                  <div key={项.id} className="x-浏览抽屉行">
                    <button
                      type="button"
                      className="x-浏览抽屉链"
                      title={`${项.标题} ${项.地址}`}
                      onClick={() => {
                        设地址(项.地址)
                        void 前往(项.地址)
                      }}
                    >
                      {项.标题 || 项.地址}
                    </button>
                    {工具页 === '书签' ? (
                      <button type="button" className="x-浏览标签关" aria-label="删除书签" onClick={() => void window.神识.浏览器.删书签(项.id).then(设书签们).catch((错误) => 设提示(`删除书签失败：${错误文本(错误)}`))}>×</button>
                    ) : null}
                  </div>
                ))
              )}
            </div>
            <span className="x-侧栏拉手 x-侧栏拉手右" role="separator" aria-orientation="vertical" onPointerDown={拖宽('工具')} />
          </aside>
        ) : null}
        <div className="x-浏览视口" ref={视口}>
          {冻结图 ? (
            <div className="x-浏览冻结" aria-hidden="true">
              <img src={冻结图} alt="" draggable={false} />
              <div className="x-浏览冻结文">
                <strong>{状态?.标题 || '当前页面'}</strong>
                <span>视图暂停 · 关闭菜单后恢复</span>
              </div>
            </div>
          ) : null}
          {状态?.错误 ? (
            <div className="x-浏览错位" role="alert">
              <div className="x-浏览错图" aria-hidden="true">!</div>
              <div className="x-浏览占位题">网页打不开</div>
              <div className="x-浏览错文">{状态.错误}</div>
              <div className="x-小字">{状态.地址 || 地址}</div>
              <div className="x-浏览错作">
                <button type="button" className="x-按钮" data-主="是" onClick={() => void 前往()}>
                  重试
                </button>
                <button type="button" className="x-按钮" onClick={() => void 执行(() => window.神识.浏览器.打开外部(), '已交给系统浏览器')}>
                  外部打开
                </button>
                <button
                  type="button"
                  className="x-按钮"
                  onClick={() => void navigator.clipboard.writeText(状态.地址 || 地址).then(() => 设提示('地址已复制')).catch(() => 设提示('复制失败：剪贴板不可用'))}
                >
                  复制地址
                </button>
              </div>
            </div>
          ) : 冻结图 ? null : (
            <div className="x-浏览占位">
              <div className="x-浏览占位题">{状态?.加载中 ? '正在打开网页' : '内置浏览器'}</div>
              <div className="x-小字">
                {状态?.加载中
                  ? 慢载
                    ? '加载时间比预期长，可能被网络或站点拦截。可以重试，或先用系统浏览器打开。'
                    : '正在连接站点，请稍候。'
                  : '输入网址后回车；页面运行在独立会话里，不继承桌面权限。'}
              </div>
              {状态?.加载中 && 慢载 ? (
                <div className="x-浏览错作">
                  <button
                    type="button"
                    className="x-按钮"
                    data-主="是"
                    onClick={() => {
                      const 边界 = 取边界()
                      const 目标 = 状态?.地址 || 地址
                      if (!边界 || !目标) return 设提示('浏览器区域还没准备好，请稍等')
                      void window.神识.浏览器
                        .打开(目标, 边界)
                        .then(设状态)
                        .catch((错误) => 设提示(`打开失败：${错误文本(错误)}`))
                    }}
                  >
                    重试
                  </button>
                  <button type="button" className="x-按钮" onClick={() => void 执行(() => window.神识.浏览器.打开外部(), '已交给系统浏览器')}>
                    外部打开
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
        {AI开 ? <AI侧栏 页面={状态} 宽={AI宽} on关闭={() => 设AI开(false)} on拖宽={拖宽('AI')} /> : null}
      </div>
      {标签菜单 ? (
        <div
          className="x-浏览菜单"
          role="menu"
          aria-label={标签菜单.类 === '标签' ? '标签操作' : '分组操作'}
          style={{ left: Math.min(标签菜单.x, window.innerWidth - 200), top: Math.min(标签菜单.y, window.innerHeight - 300) }}
        >
          {标签菜单.类 === '标签' ? (
            (() => {
              const 标签 = 状态?.标签们.find((项) => 项.id === 标签菜单.id)
              if (!标签) return null
              return (
                <>
                  <button type="button" role="menuitem" onClick={() => void 执行状态(() => window.神识.浏览器.设置标签(标签.id, { 固定: !标签.固定 }), 标签.固定 ? '已取消固定' : '已固定标签').then(() => 设标签菜单(null))}>
                    {标签.固定 ? '取消固定' : '固定标签'}
                  </button>
                  <button type="button" role="menuitem" onClick={() => void 执行状态(() => window.神识.浏览器.设置标签(标签.id, { 静音: !标签.静音 }), 标签.静音 ? '已取消静音' : '已静音').then(() => 设标签菜单(null))}>
                    {标签.静音 ? '取消静音' : '静音标签'}
                  </button>
                  <button type="button" role="menuitem" onClick={() => { 设分组编辑({ 标签id: 标签.id, 值: 标签.分组名 || '' }); 设标签菜单(null) }}>
                    移入分组…
                  </button>
                  {标签.挂起 ? (
                    <button type="button" role="menuitem" onClick={() => void 执行状态(() => window.神识.浏览器.唤醒标签(标签.id), '标签已恢复').then(() => 设标签菜单(null))}>
                      恢复挂起标签
                    </button>
                  ) : 标签.id !== 状态?.活动标签 ? (
                    <button type="button" role="menuitem" onClick={() => void 执行状态(() => window.神识.浏览器.挂起标签(标签.id), '标签已挂起，内存已释放').then(() => 设标签菜单(null))}>
                      挂起标签（释放内存）
                    </button>
                  ) : null}
                  <button type="button" role="menuitem" onClick={() => void 执行状态(() => window.神识.浏览器.关闭其他标签(标签.id), '已关闭其他标签').then(() => 设标签菜单(null))}>
                    关闭其他
                  </button>
                  <button type="button" role="menuitem" onClick={() => { void navigator.clipboard.writeText(标签.地址).then(() => 设提示('地址已复制')).catch(() => 设提示('复制失败')); 设标签菜单(null) }}>
                    复制地址
                  </button>
                  {属性.on浮窗 ? (
                    <button type="button" role="menuitem" onClick={() => { 设标签菜单(null); 属性.on浮窗?.() }}>
                      在浮窗打开
                    </button>
                  ) : null}
                </>
              )
            })()
          ) : (
            <>
              <button type="button" role="menuitem" onClick={() => { 设折叠组((旧) => ({ ...旧, [标签菜单.id]: !旧[标签菜单.id] })); 设标签菜单(null) }}>
                {折叠组[标签菜单.id] ? '展开分组' : '折叠分组'}
              </button>
              <button type="button" role="menuitem" onClick={() => {
                const 首个 = 状态?.标签们.find((项) => 项.分组 === 标签菜单.id)
                if (首个) 设分组编辑({ 标签id: 首个.id, 值: 首个.分组名 || '' })
                设标签菜单(null)
              }}>
                重命名分组…
              </button>
              <button type="button" role="menuitem" onClick={() => void 解散分组(标签菜单.id)}>
                解散分组
              </button>
            </>
          )}
        </div>
      ) : null}
      {分组编辑 ? (
        <div className="x-浏览分组编辑" role="dialog" aria-label="设置标签分组">
          <strong>标签分组</strong>
          <input
            className="x-输入小"
            autoFocus
            value={分组编辑.值}
            placeholder="输入分组名，留空则移出分组"
            onChange={(事件) => 设分组编辑({ ...分组编辑, 值: 事件.target.value })}
            onKeyDown={(事件) => {
              if (事件.key === 'Enter') void 应用分组(分组编辑.标签id, 分组编辑.值)
              if (事件.key === 'Escape') 设分组编辑(null)
            }}
          />
          <div className="x-浏览分组编辑作">
            <button type="button" className="x-按钮 x-小钮" onClick={() => 设分组编辑(null)}>取消</button>
            <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={() => void 应用分组(分组编辑.标签id, 分组编辑.值)}>确定</button>
          </div>
        </div>
      ) : null}
      {提示 ? (
        <div className="x-浏览提示" data-态={/失败|错误|不可用|打不开|不能/.test(提示) ? '错' : '成'} role="status">
          <span>{提示}</span>
          <button type="button" className="x-图标钮" aria-label="关闭提示" onClick={() => 设提示('')}>×</button>
        </div>
      ) : null}
      <div className="x-浏览脚">
        <span className="x-浏览状态" data-危={状态?.错误 ? '是' : '否'}>{脚注}</span>
        <span className="x-浏览地址文">{状态?.地址 || '未加载'}</span>
        {(状态?.下载们 || []).length > 0 ? (
          <span className="x-浏览下载们">
            {状态?.下载们.slice(0, 3).map((项) => (
              <span key={项.id} className="x-浏览下载">
                {项.文件名}
                <small>{项.状态}{项.总字节 ? ` ${Math.min(100, Math.round((项.已收字节 / 项.总字节) * 100))}%` : ''}</small>
                {项.状态 === '下载中' ? (
                  <button type="button" className="x-浏览标签关" aria-label="取消下载" onClick={() => void 执行(() => window.神识.浏览器.取消下载(项.id), '已取消下载')}>×</button>
                ) : null}
              </span>
            ))}
          </span>
        ) : null}
      </div>
    </section>
  )
}

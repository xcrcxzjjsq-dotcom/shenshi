import { useEffect, useRef, useState } from 'react'
import type { 内置网页状态, 浏览器边界, 浏览器记录, 浏览器权限项 } from '../../共享/类型'
import { 错误文本 } from './反馈'
import { 写本地, 写本地对象, 读本地, 读本地对象, 本地键, 站点名, 站点来源, 短路径 } from './壳工具'

/**
 * 内置浏览器面：标签、地址、书签、历史、站点权限与下载。
 * 从应用壳拆出，网页容器仍由预加载暴露的 window.小M.浏览器 驱动。
 */
export function 浏览面(属性: { on关闭: () => void; 激活?: boolean }) {
  const 激活 = 属性.激活 !== false
  const 视口 = useRef<HTMLDivElement | null>(null)
  const 恢复会话 = useRef(读本地对象<{ 标签们?: string[]; 活动?: string }>(本地键.浏览会话))
  const [地址, 设地址] = useState('https://cn.bing.com')
  const [状态, 设状态] = useState<内置网页状态 | null>(null)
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
  const [侧栏, 设侧栏] = useState<'' | '书签' | '历史' | '下载' | '权限'>('')
  const 会话签名 = useRef('')
  const 边界镜 = useRef('')
  const 状态镜 = useRef<内置网页状态 | null>(null)
  const 地址镜 = useRef('')
  状态镜.current = 状态
  地址镜.current = 地址

  const 刷新权限 = async () => {
    try {
      设权限们(await window.小M.浏览器.权限们())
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
          let 新状态 = await window.小M.浏览器.打开(标签们[0] || 活动 || '', 边界)
          for (const 标签地址 of 标签们.slice(1)) {
            await window.小M.浏览器.新建标签(标签地址)
          }
          if (标签们.length > 1) {
            const 全 = await window.小M.浏览器.状态()
            const 目标 = 标签们.indexOf(活动)
            if (目标 > 0 && 全.标签们[目标]) 新状态 = await window.小M.浏览器.切换标签(全.标签们[目标].id)
            else 新状态 = 全
          }
          if (活) 设状态(新状态)
          if (活 && 新状态.地址) 设地址(新状态.地址)
        } else {
          await window.小M.浏览器.设置边界(边界)
        }
      } catch (错误) {
        if (活) 设提示(`浏览器打开失败：${错误文本(错误)}`)
      }
    }
    const 启动 = window.setTimeout(() => void 同步边界(true), 60)
    void window.小M.浏览器.书签们().then((值) => { if (活) 设书签们(值) }).catch(() => undefined)
    void window.小M.浏览器.历史().then((值) => { if (活) 设历史们(值) }).catch(() => undefined)
    void window.小M.浏览器.权限们().then((值) => { if (活) 设权限们(值) }).catch(() => undefined)
    void window.小M.浏览器.下载目录().then((值) => { if (活) 设下载目录(值) }).catch(() => undefined)
    const 轮询 = window.setInterval(() => {
      void window.小M.浏览器
        .状态()
        .then((值) => {
          if (活) 设状态(值)
        })
        .catch(() => undefined)
    }, 800)
    const 缩放 = () => void 同步边界(false)
    const 观察 = new ResizeObserver(缩放)
    if (视口.current) 观察.observe(视口.current)
    window.addEventListener('resize', 缩放)
    return () => {
      活 = false
      window.clearTimeout(启动)
      window.clearInterval(轮询)
      观察.disconnect()
      window.removeEventListener('resize', 缩放)
      // 卸载（切标签 / 关浮窗）时只交给主进程按宿主窗口收视图，不在这里全局关闭，
      // 否则主窗和浮窗会互相把对方的浏览标签清空
    }
  }, [])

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
      void window.小M.浏览器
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
    if (!更多开 && !查找开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') {
        设更多开(false)
        设查找开(false)
        设侧栏('')
      }
    }
    window.addEventListener('keydown', 按键)
    return () => window.removeEventListener('keydown', 按键)
  }, [更多开, 查找开, 侧栏])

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

  const 前往 = async () => {
    const 边界 = 取边界()
    if (!边界) return 设提示('浏览器区域还没准备好，请稍等')
    const 目标 = 地址.trim()
    if (!目标) return 设提示('先输入网址，再点访问')
    设提示('')
    try {
      设状态(await window.小M.浏览器.打开(目标, 边界))
    } catch (错误) {
      设提示(`打开失败：${错误文本(错误)}`)
    }
  }

  const 执行 = async (动作: () => Promise<void>, 文案: string) => {
    设提示('')
    try {
      await 动作()
      设状态(await window.小M.浏览器.状态())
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
      设书签们(await window.小M.浏览器.书签们())
    } catch (错误) {
      设提示(`读取书签失败：${错误文本(错误)}`)
    }
  }

  const 缩放 = async (倍数: number) => {
    await 执行状态(() => window.小M.浏览器.设缩放(倍数), '')
    设缩放值(Math.round(倍数 * 100))
  }

  const 关闭 = () => {
    void window.小M.浏览器
      .关闭()
      .catch(() => undefined)
      .finally(属性.on关闭)
  }

  const 脚注 = 状态?.错误 || 提示 || (状态?.加载中 ? '加载中…' : 状态?.标题 || '等待网址')
  const 当前站点 = 站点来源(状态?.地址 || 地址)
  const 本站权限 = 权限们.filter((项) => 项.来源 === 当前站点)
  const 下载数 = 状态?.下载们?.length || 0

  const 答复权限 = async (允许: boolean, 记住: boolean, 文案: string) => {
    try {
      await window.小M.浏览器.答复权限(允许, 记住)
      设提示(文案)
      await 刷新权限()
    } catch (错误) {
      设提示(`权限答复失败：${错误文本(错误)}`)
    }
  }

  const 撤销站点权限 = async (来源: string, 键?: string) => {
    try {
      设权限们(await window.小M.浏览器.撤销权限(来源, 键))
      设提示(键 ? `已撤销「${键}」权限` : `已撤销 ${来源} 的全部权限`)
    } catch (错误) {
      设提示(`撤销权限失败：${错误文本(错误)}`)
    }
  }

  const 选择下载目录 = async () => {
    try {
      const 目录 = await window.小M.浏览器.选择下载目录()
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

  const 开关侧栏 = (目标: '书签' | '历史' | '下载' | '权限') => {
    设更多开(false)
    设站点开(false)
    设侧栏((旧) => (旧 === 目标 ? '' : 目标))
    if (目标 === '书签') void 刷新书签()
    if (目标 === '历史') void window.小M.浏览器.历史().then(设历史们).catch((错误) => 设提示(`读取历史失败：${错误文本(错误)}`))
    if (目标 === '下载') void window.小M.浏览器.状态().then(设状态).catch(() => undefined)
    if (目标 === '权限') void 刷新权限()
  }


  return (
    <section className="x-浏览面" aria-label="内置浏览器">
      <div className="x-浏览标签条">
        {(状态?.标签们 || []).map((标签) => (
          <span key={标签.id} className="x-浏览标签" data-活={标签.id === 状态?.活动标签 ? '是' : '否'}>
            <button type="button" className="x-浏览标签名" onClick={() => void 执行状态(() => window.小M.浏览器.切换标签(标签.id), '')}>
              {标签.标题 || '新标签页'}
            </button>
            <button
              type="button"
              className="x-浏览标签关"
              aria-label="关闭标签"
              onClick={() => void 执行状态(() => window.小M.浏览器.关闭标签(标签.id), '')}
            >
              ×
            </button>
          </span>
        ))}
        <button type="button" className="x-按钮 x-浏览加签" aria-label="新建标签" title="新建标签页" onClick={() => void 执行状态(() => window.小M.浏览器.新建标签(''), '')}>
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
            onClick={() => void 执行(() => window.小M.浏览器.后退(), '')}
          >
            ←
          </button>
          <button
            type="button"
            className="x-浏览圆钮"
            aria-label="前进"
            title="前进"
            disabled={!状态?.可前进}
            onClick={() => void 执行(() => window.小M.浏览器.前进(), '')}
          >
            →
          </button>
          {状态?.加载中 ? (
            <button type="button" className="x-浏览圆钮" aria-label="停止加载" title="停止加载" onClick={() => void 执行(() => window.小M.浏览器.停止(), '已停止加载')}>
              ✕
            </button>
          ) : (
            <button type="button" className="x-浏览圆钮" aria-label="刷新" title="刷新" onClick={() => void 执行(() => window.小M.浏览器.刷新(), '')}>
              ↻
            </button>
          )}
        </div>
        <div className="x-浏览地址栏">
          <span className="x-站点标识" title={状态?.标题 || 状态?.地址 || '当前站点'}>
            <span className="x-站点锁" aria-hidden="true">{/^https:/.test(状态?.地址 || 地址) ? '●' : '○'}</span>
            <span className="x-站点名">{站点名(状态?.地址 || 地址) || '还没有打开网页'}</span>
          </span>
          <input
            className="x-输入小 x-浏览地址"
            aria-label="网页地址"
            placeholder="输入网址，回车访问"
            value={地址}
            autoFocus
            onFocus={() => 设输入聚焦(true)}
            onBlur={() => 设输入聚焦(false)}
            onChange={(事件) => 设地址(事件.target.value)}
            onKeyDown={(事件) => {
              if (事件.key === 'Enter') void 前往()
              if (事件.key === 'Escape') 事件.currentTarget.blur()
            }}
          />
          <button
            type="button"
            className="x-站点信息"
            aria-haspopup="menu"
            aria-expanded={站点开}
            title={`${当前站点 || '当前站点'}：权限 ${本站权限.length} 项，下载 ${下载数} 项，书签 ${书签们.length} 条`}
            onClick={() => {
              设更多开(false)
              设站点开((旧) => !旧)
            }}
          >
            <span className="x-站点点" data-有={本站权限.length || 下载数 ? '是' : '否'} aria-hidden="true" />
            站点
            {本站权限.length || 下载数 ? <i>{本站权限.length + 下载数}</i> : null}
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
      </div>
      {站点开 ? (
        <div className="x-站点弹" role="menu" aria-label="站点信息">
          <div className="x-站点弹头">
            <strong title={状态?.地址 || 地址}>{站点名(状态?.地址 || 地址) || '当前站点'}</strong>
            <span>{当前站点 || '未加载'}</span>
          </div>
          <button type="button" role="menuitem" onClick={() => 开关侧栏('权限')}>
            站点权限 <i>{本站权限.length}</i>
          </button>
          <button type="button" role="menuitem" onClick={() => 开关侧栏('下载')}>
            下载 <i>{下载数}</i>
          </button>
          <div className="x-站点弹组" role="group" aria-label="收藏与浏览记录">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                设站点开(false)
                void window.小M.浏览器.加书签().then((值) => { 设书签们(值); 设提示('已加入书签') }).catch((错误) => 设提示(`收藏失败：${错误文本(错误)}`))
              }}
            >
              收藏当前页
            </button>
            <button type="button" role="menuitem" onClick={() => 开关侧栏('书签')}>
              书签 {书签们.length}
            </button>
            <button type="button" role="menuitem" onClick={() => 开关侧栏('历史')}>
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
          <button type="button" role="menuitem" onClick={() => { 设更多开(false); void 执行(() => window.小M.浏览器.打印(), '已打开打印') }}>打印</button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              设更多开(false)
              void window.小M.浏览器
                .导出PDF()
                .then((路径) => 设提示(`已存为 PDF：${路径}`))
                .catch((错误) => 设提示(`导出 PDF 失败：${错误文本(错误)}`))
            }}
          >
            存为 PDF
          </button>
          <button type="button" role="menuitem" onClick={() => { 设更多开(false); void 执行(() => window.小M.浏览器.打开外部(), '已交给系统浏览器') }}>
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
              if (事件.key === 'Enter') void 执行状态(() => window.小M.浏览器.查找(查找词), '')
              if (事件.key === 'Escape') 设查找开(false)
            }}
          />
          <span className="x-小字">{状态?.查找?.总数 ? `${状态.查找.当前}/${状态.查找.总数}` : '没有匹配'}</span>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行状态(() => window.小M.浏览器.查找(查找词), '')}>查找下一个</button>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.小M.浏览器.停止查找(), '')}>清除</button>
          <button type="button" className="x-图标钮" aria-label="关闭查找" onClick={() => { 设查找开(false); void window.小M.浏览器.停止查找().catch(() => undefined) }}>
            ×
          </button>
        </div>
      ) : null}
      {状态?.待授权 ? (
        <div className="x-浏览权限" role="alert">
          <span>{状态.待授权.来源} 请求「{状态.待授权.权限}」权限</span>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 答复权限(true, true, '已允许并记住')}>允许并记住</button>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 答复权限(true, false, '已允许本次')}>仅本次</button>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 答复权限(false, false, '已拒绝')}>拒绝</button>
        </div>
      ) : null}
      {侧栏 ? (
        <div className="x-浏览抽屉">
          {侧栏 === '权限' ? (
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
          ) : 侧栏 === '下载' ? (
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
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.小M.浏览器.清空下载(), '已清空下载列表')}>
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
                        <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.小M.浏览器.取消下载(项.id), '已取消下载')}>
                          取消
                        </button>
                      ) : null}
                      {项.状态 === '已完成' ? (
                        <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.小M.浏览器.打开下载文件(项.id), '已打开下载文件')}>
                          打开
                        </button>
                      ) : null}
                      {项.状态 !== '下载中' ? (
                        <button type="button" className="x-按钮 x-小钮" onClick={() => void 执行(() => window.小M.浏览器.打开下载位置(项.id), '已在资源管理器中定位')}>
                          位置
                        </button>
                      ) : null}
                    </div>
                  ))}
                </>
              )}
            </>
          ) : (侧栏 === '书签' ? 书签们 : 历史们).length === 0 ? (
            <span className="x-小字">{侧栏 === '书签' ? '还没有书签，点“收藏”加一条' : '还没有浏览记录'}</span>
          ) : (
            (侧栏 === '书签' ? 书签们 : 历史们).slice(0, 40).map((项) => (
              <div key={项.id} className="x-浏览抽屉行">
                <button type="button" className="x-浏览抽屉链" title={`${项.标题} ${项.地址}`} onClick={() => { 设地址(项.地址); 设侧栏(''); void 执行状态(() => window.小M.浏览器.打开(项.地址, 取边界() ?? undefined), '') }}>
                  {项.标题 || 项.地址}
                </button>
                {侧栏 === '书签' ? (
                  <button type="button" className="x-浏览标签关" aria-label="删除书签" onClick={() => void window.小M.浏览器.删书签(项.id).then(设书签们).catch((错误) => 设提示(`删除书签失败：${错误文本(错误)}`))}>×</button>
                ) : null}
              </div>
            ))
          )}
        </div>
      ) : null}
      {提示 ? (
        <div className="x-浏览提示" data-态={/失败|错误|不可用|打不开|不能/.test(提示) ? '错' : '成'} role="status">
          <span>{提示}</span>
          <button type="button" className="x-图标钮" aria-label="关闭提示" onClick={() => 设提示('')}>×</button>
        </div>
      ) : null}
      <div className="x-浏览视口" ref={视口}>
        {状态?.错误 ? (
          <div className="x-浏览错位" role="alert">
            <div className="x-浏览占位题">网页打不开</div>
            <div className="x-浏览错文">{状态.错误}</div>
            <div className="x-小字">{状态.地址 || 地址}</div>
            <div className="x-浏览错作">
              <button type="button" className="x-按钮" data-主="是" onClick={() => void 前往()}>
                重试
              </button>
              <button type="button" className="x-按钮" onClick={() => void 执行(() => window.小M.浏览器.打开外部(), '已交给系统浏览器')}>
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
        ) : (
          <div className="x-浏览占位">
            <div className="x-浏览占位题">{状态?.加载中 ? '正在加载网页…' : '内置浏览器'}</div>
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
                    void window.小M.浏览器
                      .打开(目标, 边界)
                      .then(设状态)
                      .catch((错误) => 设提示(`打开失败：${错误文本(错误)}`))
                  }}
                >
                  重试
                </button>
                <button type="button" className="x-按钮" onClick={() => void 执行(() => window.小M.浏览器.打开外部(), '已交给系统浏览器')}>
                  外部打开
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>
      <div className="x-浏览脚">
        <span className="x-浏览状态" data-危={状态?.错误 ? '是' : '否'}>
          {脚注}
        </span>
        <span className="x-浏览地址文">{状态?.地址 || '未加载'}</span>
        {(状态?.下载们 || []).length > 0 ? (
          <span className="x-浏览下载们">
            {状态?.下载们.slice(0, 3).map((项) => (
              <span key={项.id} className="x-浏览下载">
                {项.文件名}
                <small>{项.状态}{项.总字节 ? ` ${Math.min(100, Math.round((项.已收字节 / 项.总字节) * 100))}%` : ''}</small>
                {项.状态 === '下载中' ? (
                  <button type="button" className="x-浏览标签关" aria-label="取消下载" onClick={() => void 执行(() => window.小M.浏览器.取消下载(项.id), '已取消下载')}>×</button>
                ) : null}
              </span>
            ))}
          </span>
        ) : null}
      </div>
    </section>
  )
}

/* ============================== 外壳 ============================== */

/** 三种自定义提示音：用 WebAudio 合成，避免为音效额外打包音频文件。 */

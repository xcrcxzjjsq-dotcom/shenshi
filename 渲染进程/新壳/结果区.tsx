import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  任务运行记录,
  任务产物总览项,
  任务工作区文件结果,
  任务工作区变更结果,
  任务回滚结果,
  文件预览结果
} from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 确认 } from '../组件/确认框'
import { 内联预览, 预览纯文本 } from './预览内容'
import { 错误文本 } from './反馈'
import { 取末段 } from './壳工具'
import { 专家团面 } from './专家团页'
import { 浏览面 } from './浏览页'

interface 结果区属性 {
  会话id: string
  任务: 任务运行记录 | null
  产物: 任务产物总览项[]
  工作区: string
  on打开任务页?: () => void
  on打开会话: (会话id: string) => void
  on选择工作区: () => void
  on收起: () => void
  /** 外部（导航栏）请求切到某个工作区视图；每次请求换一个键触发 */
  视图请求?: { 视图: '结果' | '客卿' | '浏览器'; 键: number }
  on视图请求消费?: () => void
}

type 结果页签 = '概览' | '文件' | '变更' | '预览'

const 状态色: Record<string, string> = {
  运行中: 'run',
  等待输入: 'wait',
  已完成: 'ok',
  成功: 'ok',
  已停止: 'stop',
  失败: 'fail'
}

function 大小(值: number): string {
  if (!值) return '0 B'
  if (值 < 1024) return `${值} B`
  if (值 < 1024 * 1024) return `${(值 / 1024).toFixed(1)} KB`
  return `${(值 / 1024 / 1024).toFixed(1)} MB`
}

function 时间(值: number): string {
  if (!值) return ''
  const 日 = new Date(值)
  return `${String(日.getMonth() + 1).padStart(2, '0')}-${String(日.getDate()).padStart(2, '0')} ${String(日.getHours()).padStart(2, '0')}:${String(日.getMinutes()).padStart(2, '0')}`
}

function 拼路径(目录: string, 相对: string): string {
  if (!目录) return 相对
  return `${目录.replace(/[\\/]$/, '')}${目录.includes('\\') ? '\\' : '/'}${相对.replace(/\//g, 目录.includes('\\') ? '\\' : '/')}`
}

function 差异行(内容: string | null): string[] {
  if (内容 === null) return []
  return 内容.replace(/\r\n/g, '\n').split('\n').slice(0, 160)
}

export function 结果区(属性: 结果区属性) {
  const [工作区视图, 设工作区视图] = useState<'结果' | '客卿' | '浏览器'>('结果')
  const [页签, 设页签] = useState<结果页签>('概览')
  const [文件, 设文件] = useState<任务工作区文件结果 | null>(null)
  const [变更, 设变更] = useState<任务工作区变更结果 | null>(null)
  const [预览, 设预览] = useState<文件预览结果 | null>(null)
  const [预览路径, 设预览路径] = useState('')
  const [预览全屏, 设预览全屏] = useState(false)
  const [打开文件, 设打开文件] = useState<Array<{ 路径: string; 名称: string }>>([])
  const [文件加开, 设文件加开] = useState(false)
  const [载入文件, 设载入文件] = useState(false)
  const [载入, 设载入] = useState(false)
  const [提示, 设提示] = useState('')
  const [回滚确认, 设回滚确认] = useState(false)
  const [回滚中, 设回滚中] = useState(false)
  const [撤销中, 设撤销中] = useState('')
  const [操作中, 设操作中] = useState(false)
  const 请求号 = useRef(0)
  const 预览号 = useRef(0)

  const 本会话产物 = useMemo(
    () => 属性.产物.filter((项) => 项.conversationId === 属性.会话id),
    [属性.产物, 属性.会话id]
  )
  const 最新产物 = 本会话产物[0] || null

  async function 刷新文件(令牌: number) {
    if (!属性.会话id) return
    try {
      const 值 = await 桥.任务.工作区文件(属性.会话id)
      if (令牌 === 请求号.current) 设文件(值)
    } catch (错误) {
      if (令牌 === 请求号.current) 设提示(`读取文件失败：${错误文本(错误)}`)
    }
  }

  async function 刷新变更(令牌: number) {
    if (!属性.会话id) return
    try {
      const 值 = await 桥.任务.工作区变更(属性.会话id)
      if (令牌 === 请求号.current) 设变更(值)
    } catch (错误) {
      if (令牌 === 请求号.current) 设提示(`读取变更失败：${错误文本(错误)}`)
    }
  }

  async function 刷新全部() {
    if (!属性.会话id) return
    const 令牌 = ++请求号.current
    设载入(true)
    设提示('')
    await Promise.all([刷新文件(令牌), 刷新变更(令牌)])
    if (令牌 === 请求号.current) 设载入(false)
  }

  useEffect(() => {
    请求号.current += 1
    预览号.current += 1
    设文件(null)
    设预览(null)
    设预览路径('')
    设打开文件([])
    设文件加开(false)
    设载入文件(false)
    设变更(null)
    设回滚确认(false)
    void 刷新全部()
    // 会话切换或任务完成后重新读取；这里不依赖刷新函数的引用，避免每次渲染重复触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [属性.会话id, 属性.任务?.id, 属性.任务?.status, 属性.工作区])

  useEffect(() => {
    if (页签 === '概览' && 最新产物 && !预览) {
      设预览路径(最新产物.path)
      设预览(null)
    }
    // 只在概览首次出现产物时选中，不覆盖用户已选文件
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [页签, 最新产物?.id])

  async function 打开预览(路径: string) {
    if (!路径) return
    const 令牌 = ++预览号.current
    const 名称 = 路径.split(/[\\/]/).pop() || 路径
    设预览路径(路径)
    设页签('预览')
    设文件加开(false)
    设载入文件(true)
    设打开文件((旧) => {
      if (旧.some((项) => 项.路径 === 路径)) return 旧
      return [...旧, { 路径, 名称 }].slice(-8)
    })
    try {
      const 值 = await 桥.系统.读取预览(路径)
      if (令牌 === 预览号.current) 设预览(值)
    } catch (错误) {
      if (令牌 === 预览号.current) {
        设预览({ 成功: false, 类型: '不支持', 说明: 错误文本(错误) })
      }
    } finally {
      if (令牌 === 预览号.current) 设载入文件(false)
    }
  }

  function 关闭文件签(路径: string, 关钮?: HTMLElement | null) {
    const 栏 = 关钮?.closest('.x-文件签栏') || null
    const 序 = 打开文件.findIndex((项) => 项.路径 === 路径)
    const 剩下 = 打开文件.filter((项) => 项.路径 !== 路径)
    设打开文件(剩下)
    if (预览路径 !== 路径) {
      window.setTimeout(() => {
        栏?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus()
      }, 0)
      return
    }
    const 下个 = 剩下[Math.min(Math.max(0, 序), 剩下.length - 1)]
    if (下个) {
      void 打开预览(下个.路径)
      window.setTimeout(() => {
        栏?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus()
      }, 0)
    } else {
      预览号.current += 1
      设预览(null)
      设预览路径('')
      设载入文件(false)
      设页签('文件')
      window.setTimeout(() => {
        document.querySelector<HTMLButtonElement>('.x-结果签钮[data-选="是"]')?.focus()
      }, 0)
    }
  }

  useEffect(() => {
    if (!属性.视图请求) return
    设工作区视图(属性.视图请求.视图)
    属性.on视图请求消费?.()
  }, [属性.视图请求?.键])

  // 离开或卸载浏览器视图时收起原生网页层，避免它盖在其它界面上
  useEffect(() => {
    if (工作区视图 !== '浏览器') {
      void window.小M.浏览器.关闭().catch(() => undefined)
      return
    }
    return () => {
      void window.小M.浏览器.关闭().catch(() => undefined)
    }
  }, [工作区视图])

  useEffect(() => {
    if (页签 !== '预览') 设文件加开(false)
  }, [页签])

  useEffect(() => {
    if (!文件加开) return
    const 点外 = (事件: MouseEvent) => {
      const 目标 = 事件.target instanceof HTMLElement ? 事件.target : null
      if (目标?.closest('.x-文件签栏')) return
      设文件加开(false)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设文件加开(false)
    }
    window.addEventListener('pointerdown', 点外)
    window.addEventListener('keydown', 按键)
    return () => {
      window.removeEventListener('pointerdown', 点外)
      window.removeEventListener('keydown', 按键)
    }
  }, [文件加开])

  async function 预览文件项(相对路径: string) {
    const 根目录 = 属性.工作区 || 文件?.目录 || ''
    if (!根目录) {
      设提示('这个任务还没有工作目录，先选工作区再预览文件')
      return
    }
    await 打开预览(拼路径(根目录, 相对路径))
  }

  async function 复制(文本: string, 标签: string) {
    if (!文本) {
      设提示('这个文件没有可复制的文本')
      return
    }
    try {
      await navigator.clipboard.writeText(文本)
      const 消息 = `${标签}已复制到剪贴板`
      设提示(消息)
      window.setTimeout(() => 设提示((旧) => (旧 === 消息 ? '' : 旧)), 1800)
    } catch {
      设提示('复制失败，请改用“系统打开”')
    }
  }

  /** 逐文件撤销：只恢复这一个文件，其它改动保持原样 */
  async function 撤销文件(相对路径: string) {
    if (撤销中) return
    const 成 = await 确认(`撤销「${相对路径}」本轮的改动？只恢复这一个文件，其它文件不受影响。`, {
      确认文字: '撤销改动',
      危险: true
    })
    if (!成) return
    设撤销中(相对路径)
    try {
      const 值 = await 桥.任务.回滚工作区文件(属性.会话id, 相对路径)
      设提示(值.message)
      await 刷新全部()
    } catch (错误) {
      设提示(`撤销失败：${错误文本(错误)}`)
    } finally {
      设撤销中('')
    }
  }

  async function 执行回滚() {
    设回滚中(true)
    try {
      const 值: 任务回滚结果 = await 桥.任务.回滚工作区(属性.会话id)
      设提示(值.message)
      设回滚确认(false)
      await 刷新全部()
    } catch (错误) {
      设提示(`回滚失败：${错误文本(错误)}`)
    } finally {
      设回滚中(false)
    }
  }

  const 当前状态 = 属性.任务?.status || ''
  const 状态文案 = 当前状态 || '还没有任务记录'
  const 变更统计 = 变更?.统计 || { 新增数: 0, 修改数: 0, 删除数: 0 }
  const 页签们: 结果页签[] = ['概览', '文件', '变更', '预览']
  const 可继续 = 当前状态 === '运行中' || 当前状态 === '等待输入'
  const 可重试 = 当前状态 === '失败' || 当前状态 === '已停止'

  const 操作任务 = async (动作: '继续' | '重试') => {
    if (!属性.任务 || 操作中) return
    设操作中(true)
    try {
      const 结果 = 动作 === '继续' ? await 桥.任务.继续(属性.任务.id) : await 桥.任务.重试(属性.任务.id)
      设提示(结果.ok ? `${动作}已提交` : `${动作}失败：${结果.message}`)
      await 刷新全部()
    } catch (错误) {
      设提示(`${动作}失败：${错误文本(错误)}`)
    } finally {
      设操作中(false)
      window.setTimeout(() => 设提示(''), 2600)
    }
  }

  return (
    <aside className="x-结果区" aria-label="工作区">
      <header className="x-结果头">
        <div className="x-结果标题">
          <span className="x-结果眉">工作区</span>
          <strong title={属性.任务?.goal || '当前任务'}>{属性.任务?.goal || (属性.会话id ? '等待第一条任务' : '还没有任务')}</strong>
        </div>
        <div className="x-结果头钮">
          <button type="button" className="x-图标钮" title="刷新结果" onClick={() => void 刷新全部()}>↻</button>
          <button type="button" className="x-图标钮" title="收起工作区" onClick={属性.on收起}>×</button>
        </div>
      </header>

      <div className="x-工作区视图" role="group" aria-label="工作区视图">
        <button
          type="button"
          className="x-工作区视图钮"
          data-选={工作区视图 === '结果' ? '是' : '否'}
          aria-pressed={工作区视图 === '结果'}
          onClick={() => 设工作区视图('结果')}
        >
          任务结果
        </button>
        <button
          type="button"
          className="x-工作区视图钮"
          data-选={工作区视图 === '客卿' ? '是' : '否'}
          aria-pressed={工作区视图 === '客卿'}
          onClick={() => 设工作区视图('客卿')}
        >
          客卿团
        </button>
        <button
          type="button"
          className="x-工作区视图钮"
          data-选={工作区视图 === '浏览器' ? '是' : '否'}
          aria-pressed={工作区视图 === '浏览器'}
          onClick={() => 设工作区视图('浏览器')}
        >
          浏览器
        </button>
      </div>

      {工作区视图 === '浏览器' ? (
        <div className="x-结果浏览">
          <浏览面 on关闭={() => 设工作区视图('结果')} />
        </div>
      ) : 工作区视图 === '客卿' ? (
        <div className="x-结果客卿">
          <专家团面 嵌入 on打开会话={属性.on打开会话} />
        </div>
      ) : (
        <>
      <div className="x-结果状态条">
        <span className="x-状态点" data-态={状态色[状态文案] || 'idle'} />
        <span>{状态文案}</span>
        {属性.任务 ? <span className="x-结果时间">{时间(属性.任务.startedAt)}</span> : null}
        {属性.工作区 ? (
          <button type="button" className="x-结果路径" title={属性.工作区} onClick={() => void 桥.系统.打开路径(属性.工作区).catch((错误) => 设提示(`打开工作区失败：${错误文本(错误)}`))}>
            {取末段(属性.工作区)}
          </button>
        ) : <span className="x-结果时间">跟随全局工作区</span>}
        <button type="button" className="x-按钮 x-小钮" onClick={属性.on选择工作区}>选择目录</button>
        {属性.任务 && (可继续 || 可重试 || 最新产物) ? (
          <div className="x-结果作">
            {可继续 ? (
              <button type="button" className="x-结果主作" disabled={操作中} onClick={() => void 操作任务('继续')}>
                继续
              </button>
            ) : null}
            {可重试 ? (
              <button type="button" className="x-结果主作" disabled={操作中} onClick={() => void 操作任务('重试')}>
                重试
              </button>
            ) : null}
            {最新产物 ? (
              <button
                type="button"
                className="x-结果次作"
                title={最新产物.path}
                onClick={() => void 桥.系统.打开路径(最新产物.path).catch((错误) => 设提示(`打开产物失败：${错误文本(错误)}`))}
              >
                打开产物
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="x-结果签" role="tablist" aria-label="结果视图">
        {页签们.map((项, 序) => (
          <button
            key={项}
            type="button"
            role="tab"
            aria-selected={页签 === 项}
            tabIndex={页签 === 项 ? 0 : -1}
            className="x-结果签钮"
            data-选={页签 === 项 ? '是' : '否'}
            onClick={() => 设页签(项)}
            onKeyDown={(事件) => {
              if (事件.key !== 'ArrowLeft' && 事件.key !== 'ArrowRight') return
              事件.preventDefault()
              const 下 = 事件.key === 'ArrowRight' ? (序 + 1) % 页签们.length : (序 - 1 + 页签们.length) % 页签们.length
              设页签(页签们[下])
              const 钮们 = 事件.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
              钮们?.[下]?.focus()
            }}
          >
            {项}
            {项 === '文件' && 文件?.文件.length ? <span>{文件.文件.length}</span> : null}
            {项 === '变更' && (变更统计.新增数 + 变更统计.修改数 + 变更统计.删除数) ? (
              <span>{变更统计.新增数 + 变更统计.修改数 + 变更统计.删除数}</span>
            ) : null}
          </button>
        ))}
      </div>

      {提示 ? <div className="x-结果提示">{提示}</div> : null}

      {页签 === '预览' ? (
        <div className="x-文件签栏">
          <div className="x-文件签滚动" role="tablist" aria-label="已打开的文件">
          {打开文件.length ? (
            打开文件.map((项, 序) => (
              <div key={项.路径} className="x-文件签项" data-选={预览路径 === 项.路径 ? '是' : '否'}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={预览路径 === 项.路径}
                  tabIndex={预览路径 === 项.路径 ? 0 : -1}
                  title={项.路径}
                  className="x-文件签名"
                  onClick={() => {
                    if (项.路径 === 预览路径) return
                    void 打开预览(项.路径)
                  }}
                  onKeyDown={(事件) => {
                    if (事件.key !== 'ArrowLeft' && 事件.key !== 'ArrowRight') return
                    事件.preventDefault()
                    const 下 = 事件.key === 'ArrowRight' ? (序 + 1) % 打开文件.length : (序 - 1 + 打开文件.length) % 打开文件.length
                    const 根 = 事件.currentTarget.parentElement?.parentElement?.parentElement
                    void 打开预览(打开文件[下].路径)
                    window.setTimeout(() => 根?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[下]?.focus(), 0)
                  }}
                >
                  <span aria-hidden="true">▤</span>
                  <span className="x-文件签名文">{项.名称}</span>
                </button>
                <button
                  type="button"
                  className="x-文件签关"
                  aria-label={`关闭 ${项.名称}`}
                  title="关闭文件页签"
                  onClick={(事件) => 关闭文件签(项.路径, 事件.currentTarget)}
                >
                  ×
                </button>
              </div>
            ))
          ) : (
            <span className="x-文件签空">还没有打开文件</span>
          )}
          </div>
          <button
            type="button"
            className="x-文件加"
            title="添加工作区文件页签"
            aria-label="添加工作区文件页签"
            aria-expanded={文件加开}
            onClick={() => 设文件加开((旧) => !旧)}
          >
            ＋
          </button>
          {文件加开 ? (
            <div className="x-文件加层" role="menu" aria-label="工作区文件">
              <div className="x-文件加头">
                <span>工作区文件</span>
                <button type="button" onClick={() => void 刷新全部()}>刷新</button>
              </div>
              {文件?.ok && 文件.文件.filter((项) => !项.目录).length ? (
                <div className="x-文件加列">
                  {文件.文件.filter((项) => !项.目录).map((项) => (
                    <button
                      key={项.相对路径}
                      type="button"
                      role="menuitem"
                      title={项.相对路径}
                      onClick={() => void 预览文件项(项.相对路径)}
                    >
                      <span>{项.相对路径.split(/[\\/]/).pop() || 项.相对路径}</span>
                      <small>{大小(项.大小)}</small>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="x-文件加空">
                  {载入 ? '正在读取工作区…' : 文件?.message || '工作区里还没有可打开的文件'}
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="x-结果体">
        {页签 === '概览' ? (
          <div className="x-结果概览">
            {属性.任务 ? (
              <div className="x-结果卡">
                <div className="x-结果卡头">
                  <span>执行计划</span>
                  <span className="x-小字">{属性.任务.stepsCount} 步 · {属性.任务.artifactsCount} 产物</span>
                </div>
                {属性.任务.plan.length ? (
                  <ol className="x-结果计划">
                    {属性.任务.plan.map((步, 序) => {
                      const 已完成 = 步.状态 === 'completed'
                      const 失败 = 步.状态 === 'failed'
                      const 进行 = 步.状态 === 'in_progress'
                      return (
                        <li key={序} data-态={步.状态} title={步.步骤}>
                          <span data-已={已完成 ? '是' : '否'}>{已完成 ? '✓' : 失败 ? '!' : 进行 ? '•' : '○'}</span>
                          <span>{步.步骤}</span>
                        </li>
                      )
                    })}
                  </ol>
                ) : <div className="x-结果小空">这一轮还没有计划；简单问答不会生成计划。</div>}
                {属性.任务.summary ? <p className="x-结果摘要">{属性.任务.summary}</p> : null}
              </div>
            ) : (
              <div className="x-结果空">
                <span>当前会话还没有任务记录。发送一条需要执行的指令后，这里会出现计划、产物和变更。</span>
                <div className="x-结果空作">
                  {属性.on打开任务页 ? (
                    <button type="button" className="x-按钮" onClick={属性.on打开任务页}>
                      打开任务页与模板
                    </button>
                  ) : null}
                  <button type="button" className="x-按钮" onClick={() => void 刷新全部()}>
                    刷新结果
                  </button>
                </div>
              </div>
            )}

            {/* 产物卡片：按类型分组 */}
            {本会话产物.length > 0 ? (
              <div className="x-结果卡">
                <div className="x-结果卡头">
                  <span>产物</span>
                  <span className="x-小字">{本会话产物.length} 个</span>
                </div>
                <div className="x-结果产物列表">
                  {本会话产物.map((项) => {
                    const 文件名 = 项.path.split(/[\\/]/).pop() || 项.path
                    const 扩展名 = (文件名.split('.').pop() || '').toLowerCase()
                    return (
                      <button key={项.id} type="button" className="x-结果产物" onClick={() => void 打开预览(项.path)}>
                        <span className="x-结果产物图" data-类型={项.kind}>{扩展名.slice(0, 2) || 项.kind.slice(0, 1)}</span>
                        <span className="x-结果产物文">
                          <strong>{文件名}</strong>
                          <small>{大小(项.size)} · {时间(项.createdAt)}</small>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {页签 === '文件' ? (
          <div className="x-结果文件页">
            <div className="x-结果工具条">
              <span>{文件?.message || (载入 ? '正在读取…' : '')}</span>
              <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新全部()}>刷新</button>
            </div>
            {文件?.ok && 文件.文件.length ? (
              <div className="x-结果文件列表">
                {文件.文件.map((项) => (
                  <button
                    key={项.相对路径}
                    type="button"
                    className="x-结果文件"
                    data-目录={项.目录 ? '是' : '否'}
                    onClick={() => { if (!项.目录) void 预览文件项(项.相对路径) }}
                    title={项.相对路径}
                  >
                    <span className="x-结果文件图">{项.目录 ? '▸' : '·'}</span>
                    <span className="x-结果文件名">{项.相对路径}</span>
                    {!项.目录 ? <span className="x-结果文件元">{大小(项.大小)}</span> : null}
                  </button>
                ))}
              </div>
            ) : <div className="x-结果空">{文件?.message || '还没有工作区文件'}</div>}
          </div>
        ) : null}

        {页签 === '变更' ? (
          <div className="x-结果变更页">
            <div className="x-结果工具条">
              <span>{变更?.message || (载入 ? '正在读取…' : '')}</span>
              {变更?.ok ? (
                <button type="button" className="x-按钮 x-小钮" data-危="是" onClick={() => 设回滚确认(true)}>回滚本轮</button>
              ) : null}
            </div>
            {回滚确认 ? (
              <div className="x-结果确认">
                <p>将把工作区恢复到本轮发送前的状态；新增文件会删除，修改/删除的文本会恢复。二进制文件会跳过。</p>
                <div>
                  <button type="button" className="x-按钮 x-小钮" onClick={() => 设回滚确认(false)}>取消</button>
                  <button type="button" className="x-按钮 x-小钮" data-危="是" disabled={回滚中} onClick={() => void 执行回滚()}>
                    {回滚中 ? '回滚中…' : '确认回滚'}
                  </button>
                </div>
              </div>
            ) : null}
            {变更?.ok && 变更.变更.length ? (
              <div className="x-结果变更列表">
                {变更.变更.map((项) => (
                  <details key={项.相对路径} className="x-结果变更加" data-类={项.类型}>
                    <summary>
                      <span className="x-变更标">{项.类型}</span>
                      <span className="x-变更路" title={项.相对路径}>{项.相对路径}</span>
                      <button
                        type="button"
                        className="x-变更撤销"
                        title={`只撤销 ${项.相对路径} 本轮的改动`}
                        disabled={撤销中 === 项.相对路径}
                        onClick={(事件) => {
                          事件.preventDefault()
                          事件.stopPropagation()
                          void 撤销文件(项.相对路径)
                        }}
                      >
                        {撤销中 === 项.相对路径 ? '撤销中…' : '撤销'}
                      </button>
                    </summary>
                    {!项.二进制 ? (
                      <div className="x-结果差异">
                        {项.前内容 !== null ? (
                          <div className="x-结果差前">
                            <span>修改前</span>
                            {差异行(项.前内容).map((行, 序) => <code key={序}>{行 || ' '}</code>)}
                          </div>
                        ) : null}
                        {项.后内容 !== null ? (
                          <div className="x-结果差后">
                            <span>修改后</span>
                            {差异行(项.后内容).map((行, 序) => <code key={序}>{行 || ' '}</code>)}
                          </div>
                        ) : null}
                      </div>
                    ) : <div className="x-结果小空">二进制文件只记录变化，不展示文本差异。</div>}
                  </details>
                ))}
              </div>
            ) : <div className="x-结果空">{变更?.message || '还没有可对比的变更'}</div>}
          </div>
        ) : null}

        {页签 === '预览' ? (
          <div className="x-结果预览页">
            {载入文件 ? (
              <div className="x-结果空">正在读取文件…</div>
            ) : (
              <内联预览
                数据={预览}
                on全屏={() => 设预览全屏(true)}
                on办公打开={() => { if (预览路径) void 桥.办公.打开窗口(预览路径).catch(() => undefined) }}
                on系统打开={() => { if (预览路径) void 桥.系统.打开路径(预览路径).catch((错误) => 设提示(`打开失败：${错误文本(错误)}`)) }}
                on复制={() => void 复制(预览纯文本(预览), '预览内容')}
              />
            )}
            {预览路径 ? (
              <div className="x-结果预览路径" title={预览路径}>
                <span>{预览路径}</span>
                <button type="button" onClick={() => void 复制(预览路径, '文件路径')}>复制路径</button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {预览全屏 && 预览 ? (
        <div className="x-结果全屏" onClick={() => 设预览全屏(false)}>
          <div className="x-结果全屏窗" onClick={(事件) => 事件.stopPropagation()}>
            <header>
              <strong>{预览.名称 || '产物预览'}</strong>
              <button type="button" className="x-按钮 x-小钮" onClick={() => 设预览全屏(false)}>关闭</button>
            </header>
            <div className="x-结果全屏体">
              <内联预览
                数据={预览}
                on全屏={() => 设预览全屏(false)}
                on办公打开={() => { if (预览路径) void 桥.办公.打开窗口(预览路径).catch(() => undefined) }}
                on系统打开={() => { if (预览路径) void 桥.系统.打开路径(预览路径).catch((错误) => 设提示(`打开失败：${错误文本(错误)}`)) }}
                on复制={() => void 复制(预览纯文本(预览), '预览内容')}
              />
            </div>
          </div>
        </div>
      ) : null}
        </>
      )}
    </aside>
  )
}

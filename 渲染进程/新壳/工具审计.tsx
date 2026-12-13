import { useEffect, useMemo, useRef, useState } from 'react'
import type { 任务运行记录, 任务步骤记录 } from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'

interface 工具审计属性 {
  会话id: string
  任务: 任务运行记录 | null
  /** 从上下文账本跳入时指定要查看的运行 */
  初始运行id?: string
  /** 工具面板收起时暂停回放计时器 */
  可见?: boolean
  on交给AI?: (文本: string) => void
  on提示: (文本: string) => void
  on打开账本?: (运行id?: string) => void
}

type 审计筛选 = '全部' | '失败' | '完成' | '运行' | '拒绝'

function 时刻(值?: number): string {
  if (!值) return '—'
  return new Date(值).toLocaleTimeString('zh-CN', { hour12: false })
}

function 日期时刻(值?: number): string {
  if (!值) return '—'
  return new Date(值).toLocaleString('zh-CN', { hour12: false })
}

function 状态(步: 任务步骤记录): '失败' | '完成' | '运行' | '拒绝' {
  if (步.拒绝) return '拒绝'
  const 文 = String(步.status || '').toLowerCase()
  if (/失败|错误|fail|error/.test(文)) return '失败'
  if (/拒绝|未执行|refus|skip|取消|停止|中断|abort|cancel/.test(文)) return '拒绝'
  if (/运行|执行|running|pending/.test(文)) return '运行'
  return '完成'
}

function 状态文字(步: 任务步骤记录): string {
  const 值 = 状态(步)
  return 值 === '拒绝' ? '未执行' : 值
}

function 耗时(步: 任务步骤记录): string {
  const 起 = Number(步.startedAt) || 0
  const 止 = Number(步.endedAt) || 0
  if (!起 || !止 || 止 < 起) return '—'
  const 毫秒 = Math.max(0, 止 - 起)
  return 毫秒 >= 1000 ? `${(毫秒 / 1000).toFixed(1)}s` : `${毫秒}ms`
}

function 工具名(步: 任务步骤记录): string {
  const 原 = String(步.tool || '').trim()
  if (!原) return 步.title || '工具'
  return 原
}

function 是工具步骤(步: 任务步骤记录): boolean {
  return Boolean(步.tool && 步.tool !== '模型' && !步.title.includes('模型推理'))
}

function 剪短(文本: string, 上限 = 1500): string {
  const 原 = String(文本 || '')
  return 原.length > 上限 ? `${原.slice(0, 上限)}\n…（已截断）` : 原
}

function 行摘要(步: 任务步骤记录): string {
  if (步.title && 步.title !== 工具名(步)) return 步.title
  const 原 = String(步.input || '').trim()
  if (!原) return '未记录参数摘要'
  try {
    const 值: unknown = JSON.parse(原)
    if (值 && typeof 值 === 'object' && !Array.isArray(值)) {
      const 摘要 = Object.entries(值 as Record<string, unknown>)
        .slice(0, 3)
        .map(([键, 项]) => `${键}: ${String(项).replace(/\s+/g, ' ').slice(0, 70)}`)
        .join(' · ')
      if (摘要) return 摘要
    }
  } catch {
    // 非 JSON 参数按首行显示
  }
  return 原.split(/\r?\n/).find((行) => 行.trim())?.trim().slice(0, 120) || '未记录参数摘要'
}

function 参数全文(文本: string): string {
  const 原 = String(文本 || '')
  try {
    const 值: unknown = JSON.parse(原)
    if (值 && typeof 值 === 'object') return JSON.stringify(值, null, 2)
  } catch {
    // 保留原始文本
  }
  return 原
}

export function 工具审计({ 会话id, 任务, 初始运行id, 可见 = true, on交给AI, on提示, on打开账本 }: 工具审计属性) {
  const [运行们, 设运行们] = useState<任务运行记录[]>([])
  const [选中id, 设选中id] = useState(初始运行id || '')
  const [详情, 设详情] = useState<任务运行记录 | null>(null)
  const [载入, 设载入] = useState(false)
  const [错误, 设错误] = useState('')
  const [筛选, 设筛选] = useState<审计筛选>('全部')
  const [搜索, 设搜索] = useState('')
  const [序号, 设序号] = useState(0)
  const [播放, 设播放] = useState(false)
  const [展开, 设展开] = useState<'输入' | '结果' | '错误' | ''>('结果')
  const 请求号 = useRef(0)

  useEffect(() => {
    if (!会话id) {
      设运行们([])
      设选中id('')
      设详情(null)
      return
    }
    let 有效 = true
    设载入(true)
    设错误('')
    void 桥.任务.按会话(会话id, 30)
      .then((值) => {
        if (!有效) return
        设运行们(值)
        const 保持 = 值.some((项) => 项.id === 选中id) ? 选中id : ''
        const 指定 = 初始运行id && 值.some((项) => 项.id === 初始运行id) ? 初始运行id : ''
        const 目标 = 指定 || (任务?.id && 值.some((项) => 项.id === 任务.id) ? 任务.id : 保持 || 值[0]?.id || '')
        设选中id(目标)
        if (!目标) 设详情(null)
      })
      .catch((错) => {
        if (有效) {
          设错误(`读取任务记录失败：${错误文本(错)}`)
          设运行们([])
        }
      })
      .finally(() => {
        if (有效) 设载入(false)
      })
    return () => {
      有效 = false
    }
  }, [会话id, 任务?.id, 初始运行id])

  useEffect(() => {
    if (!选中id) return
    let 有效 = true
    设载入(true)
    设错误('')
    设序号(0)
    设详情(null)
    void 桥.任务.详情(选中id)
      .then((值) => {
        if (有效) 设详情(值)
      })
      .catch((错) => {
        if (有效) {
          设错误(`读取任务详情失败：${错误文本(错)}`)
          设详情(null)
        }
      })
      .finally(() => {
        if (有效) 设载入(false)
      })
    return () => {
      有效 = false
    }
  }, [选中id])

  // 当前运行仍在推进时，任务步骤会在主进程落库；只跟随当前运行，避免把用户选中的历史运行顶掉。
  useEffect(() => {
    const 当前任务id = 任务?.id || ''
    if (!选中id || !当前任务id || 选中id !== 当前任务id) return
    let 有效 = true
    const 计时 = window.setTimeout(() => {
      void 桥.任务.详情(选中id)
        .then((值) => {
          if (有效) 设详情(值)
        })
        .catch(() => undefined)
    }, 240)
    return () => {
      有效 = false
      window.clearTimeout(计时)
    }
  }, [选中id, 任务?.id, 任务?.stepsCount, 任务?.status])

  const 工具步骤 = useMemo(
    () =>
      (详情?.steps || [])
        .filter(是工具步骤)
        .slice()
        .sort((左, 右) => 左.seq - 右.seq || 左.startedAt - 右.startedAt),
    [详情]
  )

  const 命中 = useMemo(() => {
    const 词 = 搜索.trim().toLowerCase()
    return 工具步骤.filter((步) => {
      if (筛选 !== '全部' && 状态(步) !== 筛选) return false
      if (!词) return true
      return `${步.title} ${步.tool} ${步.input} ${步.result} ${步.error} ${步.callId || ''}`.toLowerCase().includes(词)
    })
  }, [工具步骤, 筛选, 搜索])

  useEffect(() => {
    if (序号 >= 命中.length) 设序号(Math.max(0, 命中.length - 1))
    if (!命中.length) 设播放(false)
  }, [命中.length, 序号])

  useEffect(() => {
    if (!可见) 设播放(false)
  }, [可见])

  useEffect(() => {
    if (!可见 || !播放 || !命中.length) return
    const 计时 = window.setInterval(() => {
      设序号((旧) => {
        if (旧 >= 命中.length - 1) {
          设播放(false)
          return 旧
        }
        return 旧 + 1
      })
    }, 900)
    return () => window.clearInterval(计时)
  }, [可见, 播放, 命中.length])

  const 当前 = 命中[Math.min(序号, Math.max(0, 命中.length - 1))] || null
  const 运行 = 详情 && 详情.id === 选中id ? 详情 : 运行们.find((项) => 项.id === 选中id) || null

  useEffect(() => {
    if (!当前) return
    设展开(状态(当前) === '失败' ? '错误' : '结果')
  }, [当前?.id])
  const 失败数 = 工具步骤.filter((步) => 状态(步) === '失败').length
  const 完成数 = 工具步骤.filter((步) => 状态(步) === '完成').length
  const 运行数 = 工具步骤.filter((步) => 状态(步) === '运行').length
  const 拒绝数 = 工具步骤.filter((步) => 状态(步) === '拒绝').length
  const 模型数 = (详情?.steps || []).filter((步) => !是工具步骤(步)).length

  const 刷新 = async (): Promise<void> => {
    if (!会话id) return
    const 本次 = ++请求号.current
    设载入(true)
    设错误('')
    try {
      const 值 = await 桥.任务.按会话(会话id, 30)
      if (本次 !== 请求号.current) return
      设运行们(值)
      const 目标 = 选中id && 值.some((项) => 项.id === 选中id) ? 选中id : 任务?.id && 值.some((项) => 项.id === 任务.id) ? 任务.id : 值[0]?.id || ''
      设选中id(目标)
      if (目标) {
        const 新详情 = await 桥.任务.详情(目标)
        if (本次 === 请求号.current) 设详情(新详情)
      } else {
        设详情(null)
      }
    } catch (错) {
      if (本次 === 请求号.current) 设错误(`刷新失败：${错误文本(错)}`)
    } finally {
      if (本次 === 请求号.current) 设载入(false)
    }
  }

  const 复制 = (文本: string, 标签: string): void => {
    if (!文本) {
      on提示(`没有可复制的${标签}`)
      return
    }
    void navigator.clipboard.writeText(文本).then(
      () => on提示(`${标签}已复制`),
      () => on提示('复制失败：剪贴板不可用')
    )
  }

  const 交给当前 = (): void => {
    if (!当前 || !on交给AI) return
    const 正文 = [
      '【工具调用审计】',
      `会话：${运行?.conversationTitle || 会话id}`,
      `任务：${运行?.goal || '未命名任务'}`,
      `运行：${运行?.id || ''}`,
      `步骤：第 ${命中.indexOf(当前) + 1} 个工具调用（seq ${当前.seq}）`,
      `状态：${状态文字(当前)}${当前.attempt > 1 ? ` · 第 ${当前.attempt} 次尝试` : ''}`,
      `耗时：${耗时(当前)}`,
      `调用 id：${当前.callId || '未记录'}`,
      '',
      '输入：',
      剪短(参数全文(当前.input), 3000) || '（无）',
      '',
      '结果 / 错误：',
      剪短(当前.result || 当前.error, 4000) || '（无）',
      '',
      '请审阅这次工具调用：判断输入、输出和错误是否可靠，指出风险或遗漏，并给出可验证的下一步。不要重新执行工具。'
    ].join('\n')
    on交给AI(正文)
    on提示('已填入左侧输入框，确认后可发送')
  }

  if (!会话id) {
    return (
      <div className="x-工具审计 x-工具审计空">
        <strong>还没有可审计的会话</strong>
        <span>先在对话中执行一次任务，工具调用记录会出现在这里。</span>
      </div>
    )
  }

  return (
    <div className="x-工具审计">
      <div className="x-工具审计头">
        <div className="x-工具审计题">
          <strong>工具调用审计</strong>
          <span>只读记录 · 不重新执行工具</span>
        </div>
        <button type="button" className="x-工具审计刷新" onClick={() => void 刷新()} disabled={载入}>
          {载入 ? '读取中…' : '刷新'}
        </button>
      </div>

      <div className="x-工具审计运行条">
        <select
          className="x-工具审计选择"
          aria-label="选择任务运行"
          value={选中id}
          onChange={(事件) => {
            设选中id(事件.target.value)
            设筛选('全部')
            设搜索('')
            设序号(0)
            设播放(false)
          }}
        >
          {运行们.length === 0 ? <option value="">当前会话暂无运行记录</option> : null}
          {运行们.map((项) => (
            <option key={项.id} value={项.id}>
              {日期时刻(项.startedAt)} · {项.status || '未知'} · {项.goal.slice(0, 28)}
            </option>
          ))}
        </select>
      </div>

      {运行 ? (
        <>
          <div className="x-工具审计概要">
            <span className="x-工具审计状态" data-态={String(运行.status || '').includes('失败') ? '失败' : String(运行.status || '').includes('运行') ? '运行' : '完成'}>
              {运行.status || '未知'}
            </span>
            <span title={运行.id}>{日期时刻(运行.startedAt)} → {日期时刻(运行.endedAt)}</span>
            <span>{运行.stepsCount || 工具步骤.length} 步</span>
            {运行.failedSteps ? <span className="x-工具审计红">{运行.failedSteps} 失败</span> : null}
            {运行.artifactsCount ? <span>{运行.artifactsCount} 产物</span> : null}
          </div>
          <div className="x-工具审计目标" title={运行.goal}>{运行.goal || '未命名任务'}</div>
          {运行.summary ? <div className="x-工具审计摘要">{运行.summary}</div> : null}
          <div className="x-工具审计统计">
            <span>工具 {工具步骤.length}</span>
            <span>模型 {模型数}</span>
            <span>完成 {完成数}</span>
            <span>失败 {失败数}</span>
            <span>运行 {运行数}</span>
            <span>未执行 {拒绝数}</span>
          </div>
        </>
      ) : null}

      {错误 ? <div className="x-工具审计错误">{错误}</div> : null}

      <div className="x-工具审计筛选">
        {(['全部', '失败', '完成', '运行', '拒绝'] as 审计筛选[]).map((项) => (
          <button
            key={项}
            type="button"
            data-选={筛选 === 项 ? '是' : '否'}
            onClick={() => {
              设筛选(项)
              设序号(0)
              设播放(false)
            }}
          >
            {项 === '拒绝' ? '未执行' : 项}
          </button>
        ))}
        <input
          className="x-工具审计搜索"
          value={搜索}
          onChange={(事件) => {
            设搜索(事件.target.value)
            设序号(0)
            设播放(false)
          }}
          placeholder="搜工具、参数或结果"
          aria-label="搜索工具调用"
        />
      </div>

      {命中.length === 0 ? (
        <div className="x-工具审计空">
          <strong>{工具步骤.length ? '当前筛选没有匹配的工具调用' : '这次运行没有工具调用'}</strong>
          <span>{工具步骤.length ? '清空搜索或切换筛选后再看。' : '模型回复和计划步骤仍可在任务摘要里查看。'}</span>
        </div>
      ) : (
        <>
          <div className="x-工具审计回放">
            <div className="x-工具审计回收">
              <button type="button" onClick={() => { 设播放(false); 设序号(Math.max(0, 序号 - 1)) }} disabled={序号 <= 0} aria-label="上一步">‹</button>
              <button type="button" className="x-工具审计播" onClick={() => 设播放((旧) => !旧)} aria-label={播放 ? '暂停回放' : '播放回放'}>
                {播放 ? '暂停' : '回放'}
              </button>
              <button type="button" onClick={() => { 设播放(false); 设序号(Math.min(命中.length - 1, 序号 + 1)) }} disabled={序号 >= 命中.length - 1} aria-label="下一步">›</button>
              <span>{序号 + 1} / {命中.length}</span>
              {当前 ? <span className="x-工具审计回收名">{工具名(当前)}</span> : null}
            </div>
            <div className="x-工具审计轨" role="tablist" aria-label="工具调用时间线">
              {命中.map((步, 序) => (
                <button
                  key={步.id}
                  type="button"
                  role="tab"
                  aria-selected={序 === 序号}
                  aria-label={`第 ${序 + 1} 步 ${工具名(步)}`}
                  data-态={状态(步)}
                  title={`第 ${序 + 1} 步 · ${工具名(步)} · ${状态文字(步)}`}
                  onClick={() => {
                    设播放(false)
                    设序号(序)
                  }}
                />
              ))}
            </div>
          </div>

          <div className="x-工具审计列">
            {命中.map((步, 序) => (
              <button
                key={步.id}
                type="button"
                className="x-工具审计行"
                data-选={序 === 序号 ? '是' : '否'}
                onClick={() => {
                  设播放(false)
                  设序号(序)
                }}
              >
                <span className="x-工具审计序">{String(序 + 1).padStart(2, '0')}</span>
                <span className="x-工具审计行文">
                  <span className="x-工具审计行首">
                    <strong>{工具名(步)}</strong>
                    <span className="x-工具审计行态" data-态={状态(步)}>{状态文字(步)}</span>
                    <span className="x-工具审计行时">{耗时(步)}</span>
                  </span>
                  <span className="x-工具审计行题">{行摘要(步)}</span>
                  {步.error ? <span className="x-工具审计行错">{步.error.slice(0, 120)}</span> : null}
                </span>
              </button>
            ))}
          </div>

          {当前 ? (
            <section className="x-工具审计详情">
              <div className="x-工具审计详情头">
                <div>
                  <strong>第 {命中.indexOf(当前) + 1} 步 / {命中.length} · {工具名(当前)}</strong>
                  <span data-态={状态(当前)}>{状态文字(当前)} · {耗时(当前)}</span>
                </div>
                <div className="x-工具审计详情作">
                  <button type="button" onClick={() => 复制(当前.callId || '', '调用 id')}>复制 id</button>
                  {on打开账本 ? <button type="button" onClick={() => on打开账本(选中id)}>上下文账本</button> : null}
                  <button type="button" onClick={交给当前} disabled={!on交给AI}>交给 AI</button>
                </div>
              </div>
              <div className="x-工具审计元">
                <span>seq {当前.seq}</span>
                <span title={当前.callId || ''}>call {当前.callId ? 当前.callId.slice(0, 18) : '—'}</span>
                <span>尝试 {当前.attempt || 1}</span>
                <span>{时刻(当前.startedAt)} → {时刻(当前.endedAt)}</span>
                {当前.拒绝 ? <span className="x-工具审计橙">未执行</span> : null}
              </div>
              <div className="x-工具审计折">
                <button type="button" data-开={展开 === '输入' ? '是' : '否'} onClick={() => 设展开((旧) => (旧 === '输入' ? '' : '输入'))}>输入</button>
                <button type="button" data-开={展开 === '结果' ? '是' : '否'} onClick={() => 设展开((旧) => (旧 === '结果' ? '' : '结果'))}>结果</button>
                <button type="button" data-开={展开 === '错误' ? '是' : '否'} onClick={() => 设展开((旧) => (旧 === '错误' ? '' : '错误'))}>错误</button>
              </div>
              {展开 === '输入' ? <pre className="x-工具审计预">{参数全文(当前.input) || '（没有记录输入摘要）'}</pre> : null}
              {展开 === '结果' ? <pre className="x-工具审计预">{当前.result || '（没有记录结果摘要）'}</pre> : null}
              {展开 === '错误' ? <pre className="x-工具审计预 x-工具审计预错">{当前.error || '（没有错误）'}</pre> : null}
              {运行 && (运行.permissions?.length || 运行.agentEvents?.length || 运行.checkpoint) ? (
                <div className="x-工具审计脚注">授权记录 {运行.permissions?.length || 0} 条 · 事件 {运行.agentEvents?.length || 0} 条 · 检查点 {运行.checkpoint ? '有' : '无'}</div>
              ) : null}
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}

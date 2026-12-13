import { useEffect, useMemo, useRef, useState } from 'react'
import type { 任务运行记录, 上下文收据, 上下文收据段 } from '../../共享/类型'
import { 对比上下文, 汇总上下文构成 } from '../../共享/上下文对比'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'

interface 上下文账本属性 {
  会话id: string
  任务: 任务运行记录 | null
  /** 从工具审计跳入时指定要查看的运行，避免默认落到最新任务 */
  初始运行id?: string
  on交给AI?: (文本: string) => void
  on提示: (文本: string) => void
  on打开审计?: (运行id?: string) => void
}

type 账本筛选 = '全部' | '系统' | '历史' | '本轮' | '工具' | '截断'

const 筛选项: 账本筛选[] = ['全部', '系统', '历史', '本轮', '工具', '截断']

function 时刻(值?: number): string {
  if (!值) return '—'
  return new Date(值).toLocaleTimeString('zh-CN', { hour12: false })
}

function 日期时刻(值?: number): string {
  if (!值) return '—'
  return new Date(值).toLocaleString('zh-CN', { hour12: false })
}

function 数字(值: number): string {
  return Math.max(0, Math.round(值)).toLocaleString('zh-CN')
}

function 增减(值: number): string {
  const 取整 = Math.round(值)
  return `${取整 >= 0 ? '+' : ''}${取整.toLocaleString('zh-CN')}`
}

function 收据来源(段: 上下文收据段): string {
  return String(段.来源 || '系统提示')
}

function 是工具来源(段: 上下文收据段): boolean {
  const 来源 = 收据来源(段)
  return 来源 === '工具调用' || 来源 === '工具结果'
}

function 收据时间(收据: 上下文收据): number {
  return 收据.创建时间 || 0
}

function 排序收据(列表: 上下文收据[]): 上下文收据[] {
  return 列表.slice().sort((左, 右) => 左.step - 右.step || 收据时间(左) - 收据时间(右))
}

function 收据标题(收据: 上下文收据): string {
  return `第 ${收据.step + 1} 步 · 模型调用`
}

export function 上下文账本({ 会话id, 任务, 初始运行id, on交给AI, on提示, on打开审计 }: 上下文账本属性) {
  const [运行们, 设运行们] = useState<任务运行记录[]>([])
  const [选中运行, 设选中运行] = useState(初始运行id || '')
  const [详情, 设详情] = useState<任务运行记录 | null>(null)
  const [选中收据, 设选中收据] = useState('')
  const [载入, 设载入] = useState(false)
  const [错误, 设错误] = useState('')
  const [筛选, 设筛选] = useState<账本筛选>('全部')
  const [对比开, 设对比开] = useState(false)
  const [基线运行id, 设基线运行id] = useState('')
  const [基线收据, 设基线收据] = useState('')
  const [基线详情, 设基线详情] = useState<任务运行记录 | null>(null)
  const [基线载入, 设基线载入] = useState(false)
  const [基线错误, 设基线错误] = useState('')
  const 请求号 = useRef(0)
  const 基线请求号 = useRef(0)

  const 选一条收据 = (值: 任务运行记录 | null, 旧: string): string => {
    const 列表 = 排序收据(值?.contextReceipts || [])
    if (旧 && 列表.some((项) => 项.id === 旧)) return 旧
    return 列表[列表.length - 1]?.id || ''
  }

  useEffect(() => {
    if (!会话id) {
      设运行们([])
      设选中运行('')
      设详情(null)
      设选中收据('')
      return
    }
    let 有效 = true
    设载入(true)
    设错误('')
    void 桥.任务.按会话(会话id, 30)
      .then((值) => {
        if (!有效) return
        设运行们(值)
        const 保持 = 值.some((项) => 项.id === 选中运行) ? 选中运行 : ''
        const 指定 = 初始运行id && 值.some((项) => 项.id === 初始运行id) ? 初始运行id : ''
        const 目标 = 指定 || (任务?.id && 值.some((项) => 项.id === 任务.id) ? 任务.id : 保持 || 值[0]?.id || '')
        设选中运行(目标)
        if (!目标) {
          设详情(null)
          设选中收据('')
        }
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
    if (!选中运行) return
    let 有效 = true
    设载入(true)
    设错误('')
    设详情(null)
    设选中收据('')
    void 桥.认知.任务详情(选中运行)
      .then((值) => {
        if (!有效) return
        设详情(值)
        设选中收据((旧) => 选一条收据(值, 旧))
      })
      .catch((错) => {
        if (有效) {
          设错误(`读取上下文收据失败：${错误文本(错)}`)
          设详情(null)
          设选中收据('')
        }
      })
      .finally(() => {
        if (有效) 设载入(false)
      })
    return () => {
      有效 = false
    }
  }, [选中运行])

  // 当前运行推进时只跟随当前运行；选中的历史运行不会被自动刷新顶掉。
  useEffect(() => {
    const 当前任务id = 任务?.id || ''
    if (!选中运行 || !当前任务id || 选中运行 !== 当前任务id) return
    let 有效 = true
    const 计时 = window.setTimeout(() => {
      void 桥.认知.任务详情(选中运行)
        .then((值) => {
          if (!有效) return
          设详情(值)
          设选中收据((旧) => 选一条收据(值, 旧))
        })
        .catch(() => undefined)
    }, 240)
    return () => {
      有效 = false
      window.clearTimeout(计时)
    }
  }, [选中运行, 任务?.id, 任务?.stepsCount, 任务?.status])

  const 收据们 = useMemo(() => 排序收据(详情?.contextReceipts || []), [详情])
  const 当前 = useMemo(() => 收据们.find((项) => 项.id === 选中收据) || 收据们[收据们.length - 1] || null, [收据们, 选中收据])
  const 当前序 = 当前 ? 收据们.findIndex((项) => 项.id === 当前.id) : -1
  const 上一张 = 当前序 > 0 ? 收据们[当前序 - 1] : null
  const 运行 = 详情 && 详情.id === 选中运行 ? 详情 : 运行们.find((项) => 项.id === 选中运行) || null

  useEffect(() => {
    if (!对比开) {
      设基线详情(null)
      设基线错误('')
      设基线载入(false)
      return
    }
    const 目标 =
      上一张?.id ? 选中运行 : 运行们.find((项) => 项.id !== 选中运行)?.id || 选中运行
    设基线运行id(目标)
    设基线收据(上一张?.id || '')
  }, [对比开, 选中运行, 上一张?.id, 运行们.length])

  useEffect(() => {
    const 本次 = ++基线请求号.current
    if (!对比开 || !基线运行id) {
      设基线详情(null)
      设基线错误('')
      设基线载入(false)
      return () => {
        基线请求号.current += 1
      }
    }
    if (基线运行id === 选中运行) {
      设基线详情(null)
      设基线错误('')
      设基线载入(false)
      return () => {
        基线请求号.current += 1
      }
    }
    let 有效 = true
    设基线载入(true)
    设基线错误('')
    void 桥.认知.任务详情(基线运行id)
      .then((值) => {
        if (!有效 || 本次 !== 基线请求号.current) return
        设基线详情(值)
        设基线收据((旧) => 选一条收据(值, 旧))
      })
      .catch((错) => {
        if (!有效 || 本次 !== 基线请求号.current) return
        设基线错误(`读取对比基线失败：${错误文本(错)}`)
        设基线详情(null)
      })
      .finally(() => {
        if (有效 && 本次 === 基线请求号.current) 设基线载入(false)
      })
    return () => {
      有效 = false
    }
  }, [对比开, 基线运行id, 选中运行])

  const 基线详情用 = 基线运行id === 选中运行 ? 详情 : 基线详情
  const 基线收据们 = useMemo(() => 排序收据(基线详情用?.contextReceipts || []), [基线详情用])
  const 基线当前 = useMemo(
    () => 基线收据们.find((项) => 项.id === 基线收据) || 基线收据们[基线收据们.length - 1] || null,
    [基线收据们, 基线收据]
  )
  const 基线运行 = 基线运行id === 选中运行 ? 运行 : 基线详情 || 运行们.find((项) => 项.id === 基线运行id) || null
  const 对比结果 = useMemo(() => (当前 ? 对比上下文(当前, 基线当前) : null), [当前, 基线当前])

  const 峰值 = useMemo(() => Math.max(0, ...收据们.map((项) => 项.估算token)), [收据们])
  const 最新 = 收据们[收据们.length - 1] || null
  const 省略总数 = useMemo(() => 收据们.reduce((和, 项) => 和 + (项.省略数 || 0), 0), [收据们])
  const 截断总数 = useMemo(
    () => 收据们.reduce((和, 项) => 和 + (项.段落 || []).filter((段) => 段.截断).length, 0),
    [收据们]
  )

  const 构成 = useMemo(() => (当前 ? 汇总上下文构成(当前) : []), [当前])

  const 段们 = useMemo(() => {
    if (!当前) return []
    return 当前.段落
      .filter((段) => {
        if (筛选 === '全部') return true
        if (筛选 === '系统') return 收据来源(段) === '系统提示'
        if (筛选 === '历史') return 收据来源(段) === '历史'
        if (筛选 === '本轮') return 收据来源(段) === '本轮'
        if (筛选 === '工具') return 是工具来源(段)
        return Boolean(段.截断)
      })
      .slice()
      .sort((左, 右) => 右.估算token - 左.估算token)
  }, [当前, 筛选])

  const 段最大 = useMemo(
    () => Math.max(1, ...(当前?.段落 || []).map((段) => 段.估算token)),
    [当前]
  )

  const 旧收据 = Boolean(当前 && 当前.段落.length && 当前.段落.every((段) => 收据来源(段) === '系统提示'))

  const 刷新 = async (): Promise<void> => {
    if (!会话id) return
    const 本次 = ++请求号.current
    设载入(true)
    设错误('')
    try {
      const 值 = await 桥.任务.按会话(会话id, 30)
      if (本次 !== 请求号.current) return
      设运行们(值)
      const 目标 = 选中运行 && 值.some((项) => 项.id === 选中运行)
        ? 选中运行
        : 任务?.id && 值.some((项) => 项.id === 任务.id)
          ? 任务.id
          : 值[0]?.id || ''
      设选中运行(目标)
      if (目标) {
        const 新详情 = await 桥.认知.任务详情(目标)
        if (本次 !== 请求号.current) return
        设详情(新详情)
        设选中收据((旧) => 选一条收据(新详情, 旧))
      } else {
        设详情(null)
        设选中收据('')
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
    const 重点 = 构成
      .filter((项) => 项.估算token > 0)
      .map((项) => `${项.名} ${数字(项.估算token)} tokens / ${数字(项.字符数)} 字符 / ${项.段数} 段`)
      .join('\n')
    const 分段 = 当前.段落
      .slice()
      .sort((左, 右) => 右.估算token - 左.估算token)
      .slice(0, 10)
      .map((段) => `- ${段.名称}：${数字(段.估算token)} tokens${段.截断 ? '（已截断）' : ''}`)
      .join('\n')
    const 正文 = [
      '【上下文账本】',
      `会话：${运行?.conversationTitle || 会话id}`,
      `任务：${运行?.goal || '未命名任务'}`,
      `运行：${运行?.id || ''}`,
      `模型调用：${收据标题(当前)}（stepId ${当前.stepId || '未记录'}）`,
      `消息：${当前.消息数} 条 · 省略：${当前.省略数} 条 · 字符：${数字(当前.总字符)} · 估算：${数字(当前.估算token)} tokens`,
      '',
      '来源构成：',
      重点 || '（没有可归因的段落）',
      '',
      '最大段落：',
      分段 || '（没有段落明细）',
      '',
      '请审阅这份上下文账本：判断上下文是否膨胀、哪些来源可以裁剪或摘要、是否存在被遗漏的必要信息，并给出可验证的优化建议。不要编造未记录的正文。'
    ].join('\n')
    on交给AI(正文)
    on提示('已填入左侧输入框，确认后可发送')
  }

  const 生成对比报告 = (): string => {
    if (!当前) return ''
    const 指标 = [
      `tokens：${数字(基线当前?.估算token || 0)} → ${数字(当前.估算token)}（${增减(对比结果?.差token || 0)}）`,
      `字符：${数字(基线当前?.总字符 || 0)} → ${数字(当前.总字符)}（${增减(对比结果?.差字符 || 0)}）`,
      `消息：${基线当前?.消息数 || 0} → ${当前.消息数}（${增减(对比结果?.差消息 || 0)}）`,
      `省略：${基线当前?.省略数 || 0} → ${当前.省略数}（${增减(对比结果?.差省略 || 0)}）`
    ].join('\n')
    const 构成行 = (对比结果?.构成 || [])
      .filter((项) => 项.当前token > 0 || 项.基线token > 0)
      .map((项) => `- ${项.名}：${数字(项.基线token)} → ${数字(项.当前token)} tokens（${增减(项.差token)}）`)
      .join('\n')
    const 段行 = (对比结果?.段差 || [])
      .slice(0, 20)
      .map((项) => {
        const 截断 = 项.截断变化 ? ' · 截断变化' : ''
        return `- [${项.状态}] ${项.名称}（${项.来源}）：${数字(项.基线token)} → ${数字(项.当前token)} tokens（${增减(项.差token)}）${截断}`
      })
      .join('\n')
    return [
      '【上下文账本对比】',
      `会话：${运行?.conversationTitle || 会话id}`,
      `当前运行：${运行?.goal || '未命名任务'} · ${收据标题(当前)}`,
      `基线运行：${基线运行?.goal || '未选择'}${基线当前 ? ` · ${收据标题(基线当前)}` : ''}`,
      '',
      '指标：',
      指标,
      '',
      '来源变化：',
      构成行 || '（没有可归因的段落）',
      '',
      '段落变化：',
      段行 || '（没有段落变化）',
      '',
      '只读对比；统计来自上下文收据，不还原或补写正文。'
    ].join('\n')
  }

  const 导出对比JSON = (): void => {
    if (!当前) return
    const 数据 = {
      版本: 1,
      导出时间: new Date().toISOString(),
      会话: { id: 会话id, 标题: 运行?.conversationTitle || '' },
      当前: { 运行id: 运行?.id || 选中运行, 任务: 运行?.goal || '', 模型调用: 收据标题(当前), 收据: 当前 },
      基线: 基线当前
        ? {
            运行id: 基线运行?.id || 基线运行id,
            任务: 基线运行?.goal || '',
            模型调用: 收据标题(基线当前),
            收据: 基线当前
          }
        : null,
      对比: 对比结果
    }
    const 现在 = new Date()
    const 补 = (值: number): string => String(值).padStart(2, '0')
    const 文件名 = `上下文对比-${现在.getFullYear()}-${补(现在.getMonth() + 1)}-${补(现在.getDate())}-${补(现在.getHours())}${补(现在.getMinutes())}${补(现在.getSeconds())}.json`
    void 桥.数据
      .导出上下文对比(JSON.stringify(数据, null, 2), 文件名)
      .then((结果) => on提示(结果.message || (结果.ok ? '已导出' : '导出失败')))
      .catch((错) => on提示(`导出失败：${错误文本(错)}`))
  }

  if (!会话id) {
    return (
      <div className="x-账本 x-账本空">
        <strong>还没有可查看的上下文</strong>
        <span>先在对话中执行一次任务，模型调用收据会出现在这里。</span>
      </div>
    )
  }

  return (
    <div className="x-账本">
      <div className="x-账本头">
        <div className="x-账本题">
          <strong>上下文账本</strong>
          <span>模型实际装配的上下文 · 只读统计</span>
        </div>
        <button type="button" className="x-账本刷新" onClick={() => void 刷新()} disabled={载入}>
          {载入 ? '读取中…' : '刷新'}
        </button>
      </div>

      <div className="x-账本运行条">
        <select
          className="x-账本选择"
          aria-label="选择任务运行"
          value={选中运行}
          onChange={(事件) => {
            设选中运行(事件.target.value)
            设选中收据('')
            设筛选('全部')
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
        <div className="x-账本概要">
          <span className="x-账本状态" data-态={String(运行.status || '').includes('失败') ? '失败' : String(运行.status || '').includes('运行') ? '运行' : '完成'}>
            {运行.status || '未知'}
          </span>
          <span>{日期时刻(运行.startedAt)} → {日期时刻(运行.endedAt)}</span>
          <span>{运行.stepsCount || 0} 步</span>
        </div>
      ) : null}

      {错误 ? <div className="x-账本错误">{错误}</div> : null}

      {收据们.length > 0 ? (
        <>
          <div className="x-账本统计">
            <span>模型调用 {收据们.length}</span>
            <span>最新 {数字(最新?.估算token || 0)} tokens</span>
            <span>峰值 {数字(峰值)} tokens</span>
            <span>省略 {数字(省略总数)} 条</span>
            <span>截断 {数字(截断总数)} 段</span>
          </div>

          <div className="x-账本列" role="list" aria-label="模型调用收据">
            {收据们.slice().reverse().map((收据) => (
              <button
                key={收据.id}
                type="button"
                role="listitem"
                className="x-账本行"
                data-选={收据.id === 当前?.id ? '是' : '否'}
                onClick={() => {
                  设选中收据(收据.id)
                  设筛选('全部')
                }}
              >
                <span className="x-账本序">{String(收据.step + 1).padStart(2, '0')}</span>
                <span className="x-账本行文">
                  <span className="x-账本行首">
                    <strong>{收据标题(收据)}</strong>
                    <span className="x-账本行时">{数字(收据.估算token)} tokens</span>
                  </span>
                  <span className="x-账本行数">
                    {收据.消息数} 条消息 · {收据.段落.length} 段
                    {收据.省略数 ? ` · 省略 ${收据.省略数}` : ''}
                  </span>
                </span>
                <span className="x-账本行时">{时刻(收据.创建时间)}</span>
              </button>
            ))}
          </div>

          {当前 ? (
            <section className="x-账本详情">
              <div className="x-账本详情头">
                <div>
                  <strong>{收据标题(当前)}</strong>
                  <span>
                    {数字(当前.估算token)} tokens · {数字(当前.总字符)} 字符 · {当前.消息数} 条消息
                  </span>
                </div>
                <div className="x-账本详情作">
                  <button type="button" onClick={() => 复制(当前.id, '收据 id')}>复制 id</button>
                  <button type="button" data-开={对比开 ? '是' : '否'} onClick={() => 设对比开((旧) => !旧)}>
                    {对比开 ? '收起对比' : '对比'}
                  </button>
                  {on打开审计 ? <button type="button" onClick={() => on打开审计(选中运行)}>调用审计</button> : null}
                  <button type="button" onClick={交给当前} disabled={!on交给AI}>交给 AI</button>
                </div>
              </div>

              <div className="x-账本元">
                <span>{时刻(当前.创建时间)}</span>
                <span title={当前.stepId || ''}>step {当前.step + 1} · {当前.stepId ? 当前.stepId.slice(0, 18) : '未记录'}</span>
                {当前.省略数 ? <span className="x-账本橙">省略 {当前.省略数} 条</span> : null}
                {上一张 ? (
                  <span className="x-账本差">较上一步 {增减(当前.估算token - 上一张.估算token)} tokens · 消息 {增减(当前.消息数 - 上一张.消息数)}</span>
                ) : <span>没有更早的收据</span>}
              </div>

              {旧收据 ? (
                <div className="x-账本旧">
                  这条收据没有消息段，可能来自旧版本；消息级归因从下一次带历史或工具的模型调用开始。
                </div>
              ) : null}

              {对比开 ? (
                <section className="x-账本对比" aria-label="上下文对比">
                  <div className="x-账本对比头">
                    <div>
                      <strong>对比基线</strong>
                      <span>默认取上一条；没有则取最近的其他运行</span>
                    </div>
                    <button type="button" className="x-账本对比关" aria-label="收起对比" onClick={() => 设对比开(false)}>
                      ×
                    </button>
                  </div>

                  <div className="x-账本对比选">
                    <label>
                      <span>运行</span>
                      <select
                        value={基线运行id}
                        aria-label="选择对比运行"
                        onChange={(事件) => {
                          设基线运行id(事件.target.value)
                          设基线收据('')
                          设基线错误('')
                        }}
                      >
                        <option value="">选择运行</option>
                        {运行们.map((项) => (
                          <option key={项.id} value={项.id}>
                            {日期时刻(项.startedAt)} · {项.status || '未知'} · {项.goal.slice(0, 22)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>模型调用</span>
                      <select
                        value={基线当前?.id || ''}
                        aria-label="选择对比模型调用"
                        disabled={基线收据们.length === 0}
                        onChange={(事件) => 设基线收据(事件.target.value)}
                      >
                        {基线收据们.length === 0 ? <option value="">没有收据</option> : null}
                        {基线收据们.slice().reverse().map((项) => (
                          <option key={项.id} value={项.id}>
                            {收据标题(项)} · {数字(项.估算token)} tokens
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {基线错误 ? <div className="x-账本错误">{基线错误}</div> : null}
                  {基线载入 ? <div className="x-账本对比空">正在读取对比基线…</div> : null}

                  {!基线载入 && 基线当前 && 对比结果 ? (
                    <>
                      <div className="x-账本对比指标">
                        {[
                          { 名: 'tokens', 差: 对比结果.差token, 基: 基线当前.估算token, 现: 当前.估算token },
                          { 名: '字符', 差: 对比结果.差字符, 基: 基线当前.总字符, 现: 当前.总字符 },
                          { 名: '消息', 差: 对比结果.差消息, 基: 基线当前.消息数, 现: 当前.消息数 },
                          { 名: '省略', 差: 对比结果.差省略, 基: 基线当前.省略数, 现: 当前.省略数 }
                        ].map((项) => (
                          <div key={项.名} className="x-账本对比指标项" data-向={项.差 > 0 ? '增' : 项.差 < 0 ? '减' : '平'}>
                            <span>{项.名}</span>
                            <strong>{增减(项.差)}</strong>
                            <small>{数字(项.基)} → {数字(项.现)}</small>
                          </div>
                        ))}
                      </div>

                      <div className="x-账本对比构成">
                        <div className="x-账本对比构成头">
                          <span>来源</span>
                          <span>基线</span>
                          <span>当前</span>
                          <span>差</span>
                        </div>
                        {对比结果.构成.filter((项) => 项.当前token > 0 || 项.基线token > 0).map((项) => (
                          <div key={项.键} className="x-账本对比构成行">
                            <span>{项.名}</span>
                            <em>{数字(项.基线token)}</em>
                            <em>{数字(项.当前token)}</em>
                            <strong data-向={项.差token > 0 ? '增' : 项.差token < 0 ? '减' : '平'}>{增减(项.差token)}</strong>
                          </div>
                        ))}
                      </div>

                      <div className="x-账本对比段">
                        <div className="x-账本对比段头">
                          <strong>段落变化</strong>
                          <span>新增 {对比结果.新增段数} · 消失 {对比结果.消失段数} · 变化 {对比结果.变化段数}</span>
                        </div>
                        {对比结果.段差.length ? (
                          <div className="x-账本对比段列">
                            {对比结果.段差.slice(0, 12).map((项) => (
                              <div key={项.键} className="x-账本对比段行" data-态={项.状态}>
                                <span className="x-账本对比态">{项.状态}</span>
                                <span className="x-账本对比段名" title={项.名称}>{项.名称}</span>
                                <span className="x-账本对比源">{项.来源}</span>
                                <em>{数字(项.基线token)} → {数字(项.当前token)}</em>
                                <strong data-向={项.差token > 0 ? '增' : 项.差token < 0 ? '减' : '平'}>{增减(项.差token)}</strong>
                                {项.截断变化 ? <span className="x-账本截">截断变化</span> : null}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="x-账本对比空">两份收据的段落统计一致。</div>
                        )}
                      </div>

                      <div className="x-账本对比作">
                        <button type="button" onClick={() => 复制(生成对比报告(), '对比报告')}>复制报告</button>
                        <button type="button" onClick={导出对比JSON}>导出 JSON</button>
                      </div>
                    </>
                  ) : null}

                  {!基线载入 && (!基线当前 || !对比结果) ? (
                    <div className="x-账本对比空">选一个带上下文收据的运行作为基线。</div>
                  ) : null}
                </section>
              ) : null}

              <div className="x-账本构成">
                {构成.map((项) => (
                  <div key={项.键} className="x-账本构成行">
                    <span>{项.名}</span>
                    <div className="x-账本条">
                      <i style={{ width: `${Math.max(2, 当前.估算token ? (项.估算token / Math.max(1, 当前.估算token)) * 100 : 0)}%` }} />
                    </div>
                    <em>{数字(项.估算token)}</em>
                    <small>{项.段数} 段</small>
                  </div>
                ))}
              </div>

              <div className="x-账本筛选">
                {筛选项.map((项) => (
                  <button
                    key={项}
                    type="button"
                    data-选={筛选 === 项 ? '是' : '否'}
                    onClick={() => 设筛选(项)}
                  >
                    {项}
                  </button>
                ))}
                <span className="x-账本筛数">{段们.length} 段</span>
              </div>

              <div className="x-账本段列">
                {段们.length ? 段们.map((段, 序) => (
                  <div key={`${段.名称}-${序}`} className="x-账本段">
                    <div className="x-账本段首">
                      <span className="x-账本段名" title={段.名称}>{段.名称}</span>
                      <span className="x-账本段源">{收据来源(段)}</span>
                      {段.截断 ? <span className="x-账本截">截断</span> : null}
                      <strong>{数字(段.估算token)}</strong>
                    </div>
                    <div className="x-账本段条">
                      <i style={{ width: `${Math.max(2, (段.估算token / 段最大) * 100)}%` }} />
                    </div>
                    <span className="x-账本段数">{数字(段.字符数)} 字符</span>
                  </div>
                )) : (
                  <div className="x-账本空块">当前筛选没有匹配的上下文段。</div>
                )}
              </div>

              <div className="x-账本脚注">
                收据和提示词构建同源；只记录统计，不保存额外正文。{旧收据 ? '旧收据没有消息段，不能还原工具结果。' : '工具输入与结果按模型负载中的消息归因。'}
              </div>
            </section>
          ) : null}
        </>
      ) : (
        <div className="x-账本空块">
          <strong>{载入 ? '正在读取上下文收据…' : '这次运行没有上下文收据'}</strong>
          <span>{载入 ? '稍等，正在读取模型调用记录。' : '下一次模型调用会记录系统段、消息、工具输入/结果与裁剪情况。'}</span>
        </div>
      )}
    </div>
  )
}

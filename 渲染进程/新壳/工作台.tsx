import { useEffect, useMemo, useRef, useState } from 'react'
import { 桥 } from '../接口/桥接'
import type { 任务运行记录, 提醒条目 } from '../../共享/类型'
import { 任务运行页 } from './成长'
import { 画布 } from './画布'
import { 认知技能页 } from './认知技能页'
import { 认知驾驶舱页 } from './认知驾驶舱'
import { 诊断页 } from './诊断页'
import { 错误文本 } from './反馈'
import { 加载失败, 载入占位 } from './状态块'
import { 页面路径条 } from './页面路径条'

export type 任务页 = '运行记录' | '定时' | '消息' | '编排' | '技能' | '认知' | '诊断'
type 顶页 = '运行记录' | '收件箱' | '编排' | '技能' | '认知' | '诊断'
const 常驻顶页: 顶页[] = ['运行记录', '编排', '技能', '认知', '诊断']

function 时间(值: number): string {
  if (!值) return '—'
  const 日 = new Date(值)
  const 两 = (数: number) => String(数).padStart(2, '0')
  return `${两(日.getMonth() + 1)}-${两(日.getDate())} ${两(日.getHours())}:${两(日.getMinutes())}`
}

export function 工作台面(属性: {
  on打开会话: (会话id: string) => void
  定位?: { 页: 任务页; 词?: string; 运行id?: string; 键: number }
  on定位消费?: () => void
}) {
  const [页, 设页] = useState<任务页>('运行记录')
  const [任务们, 设任务们] = useState<任务运行记录[]>([])
  const [提醒, 设提醒] = useState<提醒条目[]>([])
  const [提示, 设提示] = useState('')
  const [提示态, 设提示态] = useState<'成' | '错'>('成')
  const [载入, 设载入] = useState(true)
  const [读取错误, 设读取错误] = useState('')
  const [刷新中, 设刷新中] = useState(false)
  const [重试中, 设重试中] = useState('')
  const 刷新锁 = useRef(false)

  useEffect(() => {
    if (属性.定位) {
      设页(属性.定位.页)
      window.setTimeout(() => 属性.on定位消费?.(), 200)
    }
    const 词 = 属性.定位?.词?.trim()
    if (!词) return
    let 次数 = 0
    let 定时 = 0
    const 试 = () => {
      const 根 = document.querySelector<HTMLElement>('.x-工作台')
      if (根) {
        const 精确 = 根.querySelector<HTMLElement>(`[data-任务id="${CSS.escape(词)}"]`)
        if (精确) {
          精确.scrollIntoView({ block: 'center', behavior: 'smooth' })
          精确.classList.add('x-定位高亮')
          window.setTimeout(() => 精确.classList.remove('x-定位高亮'), 1800)
          return
        }
        const 节点们 = Array.from(根.querySelectorAll<HTMLElement>('*'))
          .filter((项) => !项.closest('.x-全局搜索') && 项.children.length === 0 && (项.textContent || '').trim().includes(词))
        if (节点们.length) {
          const 命中 = 节点们.sort((甲, 乙) => (甲.textContent || '').length - (乙.textContent || '').length)[0]
          const 块 = 命中.closest<HTMLElement>('article, li, .x-工作台消息, .x-悬赏卡, .x-定时卡, .x-卡片') || 命中
          块.scrollIntoView({ block: 'center', behavior: 'smooth' })
          块.classList.add('x-定位高亮')
          window.setTimeout(() => 块.classList.remove('x-定位高亮'), 1800)
          return
        }
      }
      if (次数++ < 12) 定时 = window.setTimeout(试, 140)
    }
    定时 = window.setTimeout(试, 90)
    return () => window.clearTimeout(定时)
  }, [属性.定位?.键])

  const 刷新 = async () => {
    if (刷新锁.current) return
    刷新锁.current = true
    设刷新中(true)
    设读取错误('')
    try {
      const [任务列表, 提醒列表] = await Promise.all([
        桥.任务.列表(80),
        桥.提醒.列表()
      ])
      设任务们(任务列表)
      设提醒(提醒列表)
    } catch (错误) {
      设读取错误(错误文本(错误))
    } finally {
      刷新锁.current = false
      设刷新中(false)
      设载入(false)
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  // 从任务通知“查看”跳转过来时先刷新列表，避免新任务尚未出现在当前快照里。
  const 定位键 = 属性.定位?.键
  const 定位页 = 属性.定位?.页
  useEffect(() => {
    if (!定位键 || 定位页 !== '运行记录') return
    void 刷新()
  }, [定位键, 定位页])

  const 消息们 = useMemo(() => {
    const 列表: Array<{ id: string; 类型: string; 标题: string; 说明: string; 时间: number; 任务id?: string; 会话id?: string }> = []
    for (const 任务 of 任务们) {
      if (任务.status === '失败') {
        列表.push({ id: `失_${任务.id}`, 类型: '失败', 标题: 任务.conversationTitle || '未命名任务', 说明: 任务.summary || 任务.goal || '本轮失败', 时间: 任务.endedAt || 任务.startedAt, 任务id: 任务.id, 会话id: 任务.conversationId })
      } else if (任务.status === '已停止') {
        列表.push({ id: `停_${任务.id}`, 类型: '已停止', 标题: 任务.conversationTitle || '未命名任务', 说明: 任务.summary || '任务已停止，可继续', 时间: 任务.endedAt || 任务.startedAt, 任务id: 任务.id, 会话id: 任务.conversationId })
      } else if ((任务.status === '已完成' || 任务.status === '成功') && (任务.endedAt || 任务.startedAt) > Date.now() - 7 * 86400_000) {
        列表.push({ id: `成_${任务.id}`, 类型: '完成', 标题: 任务.conversationTitle || '未命名任务', 说明: 任务.summary || 任务.goal || '任务已完成', 时间: 任务.endedAt || 任务.startedAt, 会话id: 任务.conversationId })
      }
    }
    for (const 项 of 提醒) {
      if (!项.done && 项.dueAt) {
        列表.push({ id: `提_${项.id}`, 类型: '提醒', 标题: 项.title, 说明: 项.note || '到期待处理', 时间: 项.dueAt })
      }
    }
    return 列表.sort((甲, 乙) => 乙.时间 - 甲.时间).slice(0, 60)
  }, [任务们, 提醒])

  const 顶页: 顶页 = 页 === '消息' ? '收件箱' : 页 === '编排' ? '编排' : 页 === '技能' ? '技能' : 页 === '认知' ? '认知' : 页 === '诊断' ? '诊断' : '运行记录'

  const 页说明: Record<顶页, string> = {
    运行记录: '每次工具调用的步骤、产物与耗时，按时间留在同一本台账上。',
    编排: '把复杂任务拆成有依赖关系的多步流程，再逐步执行。',
    技能: '从已完成任务里沉淀可复用的能力，评估后再启用。',
    认知: '记忆、验证、预算与收据的运行时状态。',
    诊断: '成功率、异常运行与工具选择评测，集中看运行时质量。',
    收件箱: '最近 7 天的完成、失败、停止任务与到期提醒。'
  }

  const 页计数 = 顶页 === '收件箱' ? 消息们.length : 顶页 === '运行记录' ? 任务们.length : 0

  return (
    <section className="x-工作台" data-页={顶页} data-收件={顶页 === '收件箱' ? '是' : '否'}>
      {顶页 === '收件箱' ? null : (
        <aside className="x-台栏">
          <div className="x-台栏头">
            <span className="x-台栏名">工作台</span>
            <span className="x-台栏副">本机运行台</span>
          </div>
          <nav className="x-台栏签" role="tablist" aria-label="工作台页签">
            {常驻顶页.map((项, 序) => (
              <button
                key={项}
                type="button"
                role="tab"
                title={项}
                data-短={项.slice(0, 1)}
                aria-selected={顶页 === 项}
                data-选={顶页 === 项 ? '是' : '否'}
                onClick={() => {
                  if (项 === '运行记录') 设页('运行记录')
                  else if (项 === '编排') 设页('编排')
                  else if (项 === '技能') 设页('技能')
                  else if (项 === '认知') 设页('认知')
                  else if (项 === '诊断') 设页('诊断')
                }}
              >
                <span className="x-台栏号">{String(序 + 1).padStart(2, '0')}</span>
                <span className="x-台栏文">{项}</span>
                {项 === '运行记录' && 任务们.length ? <span className="x-台栏计数">{任务们.length}</span> : null}
              </button>
            ))}
          </nav>
          <div className="x-台栏脚">
            <button type="button" className="x-台刷新" disabled={刷新中} aria-busy={刷新中} onClick={() => void 刷新()}>
              {刷新中 ? '刷新中…' : '刷新台账'}
            </button>
            <span className="x-台栏注">本机 · 单用户</span>
          </div>
        </aside>
      )}

      <div className="x-台面">
        <header className="x-台面头">
          <页面路径条
            标签="工作台路径"
            段们={[
              { 名: '工作台', 当前: 顶页 === '运行记录', 去: 顶页 === '运行记录' ? undefined : () => 设页('运行记录') },
              { 名: 顶页, 当前: true }
            ]}
          />
          <div className="x-台面题行">
            <h1>{顶页}</h1>
            {页计数 > 0 ? <span className="x-台面计数">{页计数}</span> : null}
            {顶页 === '收件箱' ? (
              <button type="button" className="x-收件箱刷新" disabled={刷新中} aria-busy={刷新中} onClick={() => void 刷新()}>
                {刷新中 ? '刷新中…' : '刷新'}
              </button>
            ) : null}
          </div>
          <p>{页说明[顶页]}</p>
        </header>
        {提示 ? <div className="x-工作台提示" data-态={提示态} role="status">{提示}</div> : null}

        {页 === '运行记录' ? <任务运行页 刷新键={定位键} on变更={() => void 刷新()} /> : null}
        {页 === '编排' ? (
          <画布
            嵌入
            初始定义id={属性.定位?.页 === '编排' ? 属性.定位?.词 : undefined}
            初始运行id={属性.定位?.页 === '编排' ? 属性.定位?.运行id : undefined}
            on关闭={() => 设页('运行记录')}
          />
        ) : null}
        {页 === '技能' ? <认知技能页 /> : null}
        {页 === '认知' ? <认知驾驶舱页 /> : null}
        {页 === '诊断' ? <诊断页 on打开会话={属性.on打开会话} /> : null}

        {页 === '消息' ? (
          <>
            {读取错误 ? (            <加载失败
                标题="收件箱读取失败"
                详情={读取错误}
                重试={() => void 刷新()}
                重试中={刷新中}
              />
            ) : null}
            {载入 && !读取错误 && 消息们.length === 0 ? (
              <载入占位 标题="正在读取收件箱…" 说明="汇总最近 7 天的任务结果与到期提醒。" />
            ) : null}
            {刷新中 && !读取错误 && 消息们.length === 0 && !载入 ? (
              <载入占位 标题="正在重新读取收件箱…" 说明="正在同步最近的任务结果与提醒。" />
            ) : null}
            {!载入 && !读取错误 && !刷新中 && 消息们.length === 0 ? (
              <div className="x-工作台空">收件箱是空的。任务完成、失败、停止与到期提醒会汇总在这里。</div>
            ) : null}
            {消息们.length > 0 ? (
              <div className="x-工作台消息列">
                {消息们.map((项) => (
                  <div key={项.id} className="x-工作台消息" data-类型={项.类型}>
                    <span className="x-工作台态" data-态={项.类型}>{项.类型}</span>
                    <div className="x-工作台产物文">
                      <span className="x-工作台产物名">{项.标题}</span>
                      <span className="x-小字">{项.说明}</span>
                      <span className="x-小字">{时间(项.时间)}</span>
                    </div>
                    {项.会话id ? (
                      <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.on打开会话(项.会话id!)}>打开会话</button>
                    ) : null}
                    {项.任务id ? (
                      <button type="button" className="x-按钮 x-小钮" disabled={Boolean(重试中)} onClick={async () => {
                        if (重试中) return
                        设重试中(项.任务id!)
                        try {
                          const 结果 = await 桥.任务.重试(项.任务id!)
                          设提示(结果.message || (结果.ok ? '已重新发送' : '重试失败'))
                          设提示态(结果.ok ? '成' : '错')
                          await 刷新()
                        } catch (错误) {
                          设提示(`重试失败：${错误文本(错误)}`)
                          设提示态('错')
                        } finally {
                          设重试中('')
                        }
                      }}>{重试中 === 项.任务id ? '重试中…' : '重试'}</button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  )
}

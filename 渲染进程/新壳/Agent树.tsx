import { useEffect, useState } from 'react'
import type { AgentRun, AgentRunSnapshot, AgentRunToolCall } from '../../共享/多智能体'
import { Agent模型名, Agent工具数, Agent用量, Agent状态文案, Agent种类文案, 建Agent树, 拍平Agent树, 格式耗时, 短时间 } from './Agent展示'

export function Agent树({
  快照,
  读取错误,
  停止中,
  on停止,
  on打开画布
}: {
  快照: AgentRunSnapshot | null
  读取错误: string
  停止中: Set<string>
  on停止: (id: string) => void
  on打开画布?: (定义id: string, 运行id?: string) => void
}) {
  const 行们 = 快照 ? 拍平Agent树(建Agent树(快照.runs)) : []
  const [选中id, 设选中id] = useState('')
  const 选中run = 行们.find((项) => 项.run.id === 选中id)?.run || null

  useEffect(() => {
    if (选中id && !行们.some((项) => 项.run.id === 选中id)) 设选中id('')
  }, [行们, 选中id])

  return (
    <section className="x-Agent树" aria-label="Agent 运行树">
      <div className="x-Agent树头">
        <span className="x-Agent树题">Agent 树</span>
        <div className="x-Agent树操">
          {on打开画布 ? (
            <button
              type="button"
              className="x-Agent画布入"
              onClick={() => on打开画布('')}
              title="打开编排画布"
            >
              编排画布
              <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 3.5h-2.5v9h9V10" />
                <path d="M9 2.5h4.5V7" />
                <path d="M13.2 2.8 7.5 8.5" />
              </svg>
            </button>
          ) : null}
          <span className="x-Agent并发">{快照 ? '并发上限' : '只读运行视图'}</span>
        </div>
      </div>
      {快照 ? (
        <div className="x-Agent并发值">
          子智能体 {快照.concurrency.subagent} · 专家团 {快照.concurrency.team} · 编排 {快照.concurrency.orchestration}
        </div>
      ) : null}
      {读取错误 ? (
        <div className="x-Agent错误" role="status">
          Agent 运行读取失败：{读取错误}
        </div>
      ) : !快照 ? (
        <div className="x-Agent空" aria-busy="true">
          正在读取 Agent 运行…
        </div>
      ) : 行们.length === 0 ? (
        <div className="x-Agent空">
          当前会话还没有 Agent 运行
          <span>派生子智能体、召集团队或运行编排后，这里会显示统一运行树。</span>
        </div>
      ) : (
        <>
          <div className="x-Agent列" role="list">
            {行们.map(({ run, 层 }) => (
              <Agent行
                key={run.id}
                run={run}
                层={层}
                停止中={停止中.has(run.id)}
                on停止={on停止}
                选中={选中id === run.id}
                on选中={(id) => 设选中id((旧) => (旧 === id ? '' : id))}
              />
            ))}
          </div>
          {选中run ? (
            <Agent详情
              run={选中run}
              on收起={() => 设选中id('')}
              on打开画布={on打开画布}
            />
          ) : null}
        </>
      )}
    </section>
  )
}

function Agent行({
  run,
  层,
  停止中,
  on停止,
  选中,
  on选中
}: {
  run: AgentRun
  层: number
  停止中: boolean
  on停止: (id: string) => void
  选中: boolean
  on选中: (id: string) => void
}) {
  const 缩进 = Math.min(3, Math.max(0, 层))
  const 种类 = Agent种类文案[run.kind]
  const 有明细 = Boolean(run.toolCalls?.length || run.orchestrationId)
  return (
    <div
      className="x-Agent行"
      data-态={run.status}
      data-层={缩进}
      data-开={选中 ? '是' : '否'}
      role="listitem"
      style={{ paddingLeft: `${10 + 缩进 * 14}px` }}
    >
      <span className="x-Agent点" aria-hidden="true" />
      <div
        className="x-Agent主"
        role="button"
        tabIndex={0}
        aria-expanded={选中}
        aria-label={`${run.title}，查看运行明细`}
        onClick={() => on选中(run.id)}
        onKeyDown={(事件) => {
          if (事件.key === 'Enter' || 事件.key === ' ') {
            事件.preventDefault()
            on选中(run.id)
          }
        }}
      >
        <div className="x-Agent题行">
          <strong className="x-Agent名" title={run.title}>
            {run.title}
          </strong>
          {种类 !== run.title ? <span className="x-Agent种">{种类}</span> : null}
          <span className="x-Agent态">{Agent状态文案[run.status]}</span>
        </div>
        <div className="x-Agent元">
          <span title={run.model || '未记录模型'}>{Agent模型名(run)}</span>
          <span>{Agent工具数(run)}</span>
          <span>Token {Agent用量(run)}</span>
          {run.progress !== null ? <span>{run.progress}%</span> : null}
        </div>
        <div className="x-Agent步" title={run.currentStep || run.goal}>
          {run.currentStep || run.goal || '—'}
        </div>
        {run.artifacts.length || run.contextReceipts.length ? (
          <div className="x-Agent计">
            {run.artifacts.length ? <span>产物 {run.artifacts.length}</span> : null}
            {run.contextReceipts.length ? <span>收据 {run.contextReceipts.length}</span> : null}
          </div>
        ) : null}
      </div>
      {有明细 ? <span className="x-Agent展" aria-hidden="true">{选中 ? '−' : '+'}</span> : null}
      {run.canStop && on停止 ? (
        <button
          type="button"
          className="x-Agent停"
          disabled={停止中}
          aria-label={`停止 ${run.title}`}
          onClick={() => on停止(run.id)}
        >
          {停止中 ? '停止中' : '停止'}
        </button>
      ) : null}
    </div>
  )
}

const 工具状态文案: Record<AgentRunToolCall['status'], string> = {
  running: '运行中',
  done: '完成',
  failed: '失败'
}

function Agent详情({
  run,
  on收起,
  on打开画布
}: {
  run: AgentRun
  on收起: () => void
  on打开画布?: (定义id: string, 运行id?: string) => void
}) {
  const 调用们 = run.toolCalls ?? []
  const 总耗时 = run.startedAt
    ? Math.max(0, (run.endedAt || Date.now()) - run.startedAt)
    : undefined
  return (
    <div className="x-Agent详情" role="region" aria-label={`${run.title} 运行明细`}>
      <div className="x-Agent详情头">
        <strong title={run.title}>{run.title}</strong>
        {Agent种类文案[run.kind] !== run.title ? <span>{Agent种类文案[run.kind]}</span> : null}
        <button type="button" onClick={on收起} aria-label="收起运行明细">收起</button>
      </div>
      <div className="x-Agent详情元">
        <span>{Agent状态文案[run.status]}</span>
        <span>总耗时 {格式耗时(总耗时)}</span>
        <span>工具 {调用们.length ? `${调用们.length} 次` : '未记录'}</span>
        <span>Token {Agent用量(run)}</span>
      </div>
      {调用们.length ? (
        <ol className="x-Agent调用列">
          {调用们.map((调用, 序) => (
            <li key={调用.id} className="x-Agent调用" data-态={调用.status}>
              <span className="x-Agent调用序">{String(序 + 1).padStart(2, '0')}</span>
              <div className="x-Agent调用文">
                <div className="x-Agent调用题">
                  <strong title={调用.name}>{调用.name}</strong>
                  {调用.title && 调用.title !== 调用.name ? <span title={调用.title}>{调用.title}</span> : null}
                  <em>{工具状态文案[调用.status]}</em>
                </div>
                <div className="x-Agent调用时">
                  <span>{调用.startedAt ? 短时间(调用.startedAt) : '—'}</span>
                  <span>{格式耗时(调用.durationMs)}</span>
                </div>
                {调用.error ? <p className="x-Agent调用错">{调用.error}</p> : null}
                {!调用.error && 调用.summary ? <p title={调用.summary}>{调用.summary}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <div className="x-Agent详情空">
          该节点没有逐次工具明细。主任务会按账本记录每次工具调用；专家团与子智能体目前只登记工具名和总耗时。
        </div>
      )}
      {run.orchestrationId && on打开画布 ? (
        <button
          type="button"
          className="x-Agent画布钮"
          onClick={() => on打开画布(run.orchestrationId!, run.orchestrationRunId)}
        >
          打开编排画布{run.orchestrationRunId ? '并回放这次运行' : ''}
        </button>
      ) : null}
    </div>
  )
}

import type { AgentRun, AgentRunSnapshot } from '../../共享/多智能体'
import { Agent模型名, Agent工具数, Agent用量, Agent状态文案, Agent种类文案, 建Agent树, 拍平Agent树 } from './Agent展示'

export function Agent树({
  快照,
  读取错误,
  停止中,
  on停止
}: {
  快照: AgentRunSnapshot | null
  读取错误: string
  停止中: Set<string>
  on停止: (id: string) => void
}) {
  const 行们 = 快照 ? 拍平Agent树(建Agent树(快照.runs)) : []
  return (
    <section className="x-Agent树" aria-label="Agent 运行树">
      <div className="x-Agent树头">
        <span className="x-Agent树题">Agent 树</span>
        <span className="x-Agent并发">{快照 ? '并发上限' : '只读运行视图'}</span>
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
        <div className="x-Agent列" role="list">
          {行们.map(({ run, 层 }) => (
            <Agent行
              key={run.id}
              run={run}
              层={层}
              停止中={停止中.has(run.id)}
              on停止={on停止}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function Agent行({
  run,
  层,
  停止中,
  on停止
}: {
  run: AgentRun
  层: number
  停止中: boolean
  on停止: (id: string) => void
}) {
  const 缩进 = Math.min(3, Math.max(0, 层))
  const 种类 = Agent种类文案[run.kind]
  return (
    <div
      className="x-Agent行"
      data-态={run.status}
      data-层={缩进}
      role="listitem"
      style={{ paddingLeft: `${10 + 缩进 * 14}px` }}
    >
      <span className="x-Agent点" aria-hidden="true" />
      <div className="x-Agent主">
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

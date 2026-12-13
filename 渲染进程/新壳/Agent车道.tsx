import type { AgentRun } from '../../共享/多智能体'
import { Agent模型名, Agent工具数, Agent用量, Agent状态文案, Agent种类文案 } from './Agent展示'

export function Agent车道({
  活跃,
  停止中,
  on停止
}: {
  活跃: AgentRun[]
  停止中: Set<string>
  on停止: (id: string) => void
}) {
  if (活跃.length === 0) return null
  return (
    <section className="x-Agent车道" aria-label="活跃的 Agent">
      <div className="x-Agent车道头">
        <span className="x-Agent车道题">Agent 车道</span>
        <span className="x-Agent车道数">{活跃.length} 个活跃</span>
      </div>
      <div className="x-Agent车道卷">
        {活跃.map((run) => (
          <article key={run.id} className="x-Agent卡" data-态={run.status}>
            <div className="x-Agent卡头">
              <span className="x-Agent卡点" aria-hidden="true" />
              <strong className="x-Agent卡名" title={run.title}>
                {run.title}
              </strong>
              <span className="x-Agent卡种">{Agent种类文案[run.kind]}</span>
              <span className="x-Agent卡态">{Agent状态文案[run.status]}</span>
              {run.canStop ? (
                <button
                  type="button"
                  className="x-Agent卡停"
                  disabled={停止中.has(run.id)}
                  aria-label={`停止 ${run.title}`}
                  onClick={() => on停止(run.id)}
                >
                  {停止中.has(run.id) ? '停止中' : '停止'}
                </button>
              ) : null}
            </div>
            <div className="x-Agent卡步" title={run.currentStep || run.goal}>
              {run.currentStep || run.goal || '—'}
            </div>
            <div className="x-Agent卡元">
              <span title={run.model || '未记录模型'}>{Agent模型名(run)}</span>
              <span>{Agent工具数(run)}</span>
              <span>Token {Agent用量(run)}</span>
              {run.progress !== null ? <span>{run.progress}%</span> : null}
            </div>
            {run.progress !== null ? (
              <div
                className="x-Agent卡进"
                role="progressbar"
                aria-label={`${run.title} 进度`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={run.progress}
              >
                <span style={{ width: `${Math.max(0, Math.min(100, run.progress))}%` }} />
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  )
}

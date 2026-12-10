import { useEffect, useRef, useState } from 'react'
import type { 任务运行记录, 任务统计, 工具评测结果, 工具评测批次 } from '../../共享/类型'
import { 汇总工具评测 } from '../../共享/工具评测汇总'
import { 工具评测用例, 工具评测用例名 } from '../../共享/工具评测用例'
import { 桥 } from '../接口/桥接'
import { 确认 } from '../组件/确认框'
import { 错误文本 } from './反馈'
import { 反馈提示 } from '../组件/提示框'
import { 加载失败, 载入占位 } from './状态块'

function 时间(值: number): string {
  if (!值) return '—'
  const 日 = new Date(值)
  const 两 = (数: number) => String(数).padStart(2, '0')
  return `${两(日.getMonth() + 1)}-${两(日.getDate())} ${两(日.getHours())}:${两(日.getMinutes())}`
}

function 时长(毫秒: number): string {
  if (!毫秒 || 毫秒 < 0) return '—'
  if (毫秒 < 1000) return `${毫秒}ms`
  if (毫秒 < 60_000) return `${(毫秒 / 1000).toFixed(1)}s`
  return `${Math.round(毫秒 / 60_000)}min`
}

function 任务名(任务: 任务运行记录): string {
  return 任务.conversationTitle || 任务.goal || 任务.summary || '未命名运行'
}

/**
 * 运行诊断：只读聚合，不新增通道。
 * 任务成功率来自全库统计；异常列表取最近 80 条运行；评测展示每个用例的最新一次。
 */
export function 诊断页(属性: { on打开会话: (会话id: string) => void }) {
  const [任务们, 设任务们] = useState<任务运行记录[]>([])
  const [统计, 设统计] = useState<任务统计 | null>(null)
  const [评测, 设评测] = useState<工具评测结果[]>([])
  const [评测批次, 设评测批次] = useState<工具评测批次[]>([])
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const [刷新中, 设刷新中] = useState(false)
  const [评测中, 设评测中] = useState(false)
  const [评测错误, 设评测错误] = useState('')
  const 刷新锁 = useRef(false)
  const 存活 = useRef(true)

  useEffect(() => {
    存活.current = true
    return () => {
      存活.current = false
    }
  }, [])

  const 刷新 = async (显示载入 = false) => {
    if (刷新锁.current) return
    刷新锁.current = true
    设刷新中(true)
    if (显示载入) 设载入(true)
    设载入错误('')
    try {
      const [列表, 统计值] = await Promise.all([桥.任务.列表(80), 桥.任务.统计()])
      if (!存活.current) return
      设任务们(列表)
      设统计(统计值)
      设载入(false)
      try {
        const 评测值 = await 桥.工具.最近评测()
        if (!存活.current) return
        设评测(评测值)
        const 批次值 = await 桥.工具.评测批次(6)
        if (!存活.current) return
        设评测批次(批次值)
        设评测错误('')
      } catch (错误) {
        if (!存活.current) return
        设评测错误(错误文本(错误))
      }
    } catch (错误) {
      if (!存活.current) return
      设载入错误(错误文本(错误))
    } finally {
      if (存活.current) {
        刷新锁.current = false
        设刷新中(false)
        设载入(false)
      }
    }
  }

  useEffect(() => {
    void 刷新(true)
  }, [])

  const 运行评测 = async (用例名?: string[]) => {
    if (评测中) return
    const 只跑失败 = Boolean(用例名?.length)
    const 数量 = 用例名?.length || 工具评测用例.length
    const 确定 = await 确认(
      只跑失败
        ? `重跑 ${数量} 个失败用例？会调用当前模型，只测试选择哪个工具，不执行工具。`
        : `运行 ${数量} 项工具选择评测？会调用当前模型，只测试选择哪个工具，不执行工具。`,
      {
        说明: '每个用例单独请求一次，可能需要几十秒；费用计入当前模型。',
        确认文字: 只跑失败 ? '开始回归' : '开始评测'
      }
    )
    if (!确定) return
    设评测中(true)
    设评测错误('')
    try {
      const 结果 = await 桥.工具.评测(用例名)
      if (!存活.current) return
      设评测(结果)
      const 最新 = await 桥.工具.最近评测()
      if (!存活.current) return
      设评测(最新)
      const 批次值 = await 桥.工具.评测批次(6)
      if (!存活.current) return
      设评测批次(批次值)
      const 汇总 = 汇总工具评测(最新)
      const 前缀 = 只跑失败 ? '回归完成' : '评测完成'
      反馈提示(汇总.通过率 === null ? 前缀 : `${前缀}：${汇总.通过}/${汇总.总数} 通过（${汇总.通过率}%）`)
    } catch (错误) {
      if (!存活.current) return
      设评测错误(错误文本(错误))
    } finally {
      if (存活.current) 设评测中(false)
    }
  }

  const 异常 = 任务们
    .filter((项) => 项.status === '失败' || 项.status === '已停止' || 项.failedSteps > 0)
    .sort((甲, 乙) => (乙.endedAt || 乙.startedAt) - (甲.endedAt || 甲.startedAt))
    .slice(0, 6)
  // 只展示当前评测集；历史版本遗留的用例名不混进通过率。
  const 评测汇总 = 汇总工具评测(评测.filter((项) => 工具评测用例名.has(项.用例)))
  const 失败项 = 评测汇总.最新.filter((项) => !项.正确)

  if (载入 && !统计) {
    return <载入占位 标题="正在读取运行诊断…" 说明="汇总任务成功率、异常步骤与工具选择评测。" />
  }

  return (
    <div className="x-成长页 x-诊断页">
      {载入错误 ? (
        <加载失败
          标题="运行诊断读取失败"
          详情={载入错误}
          重试={() => void 刷新(true)}
          重试中={刷新中}
          紧凑
        />
      ) : null}

      <div className="x-诊断工具条">
        <span className="x-小字">最近 80 条运行 · 统计来自全库</span>
        <button type="button" className="x-按钮 x-小钮" disabled={刷新中} aria-busy={刷新中} onClick={() => void 刷新()}>
          {刷新中 ? '刷新中…' : '重新读取'}
        </button>
      </div>

      {统计 ? (
        <div className="x-成长统计 x-诊断统计" aria-label="运行统计">
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{统计.total}</span>
            <span className="x-小字">总运行</span>
          </div>
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{统计.total ? `${统计.successRate}%` : '—'}</span>
            <span className="x-小字">成功率</span>
          </div>
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{统计.failed}</span>
            <span className="x-小字">失败</span>
          </div>
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{时长(统计.avgDurationMs)}</span>
            <span className="x-小字">平均耗时</span>
          </div>
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{统计.running}</span>
            <span className="x-小字">运行中</span>
          </div>
        </div>
      ) : null}

      <div className="x-诊断列">
        <section className="x-诊断块">
          <div className="x-成长卡头 x-诊断块头">
            <div className="x-诊断块题">
              <span className="x-成长题">最近异常</span>
              <span className="x-小字">失败、停止或含失败步骤</span>
            </div>
            <span className="x-小字">{异常.length} 条</span>
          </div>
          {异常.length ? (
            <div className="x-诊断异常列">
              {异常.map((任务) => (
                <div className="x-诊断异常行" key={任务.id}>
                  <span className="x-徽标" data-态={任务.status}>{任务.status}</span>
                  <div className="x-诊断异常文">
                    <span className="x-诊断异常题" title={任务名(任务)}>{任务名(任务)}</span>
                    <span className="x-小字">
                      {任务.failedSteps > 0 ? `失败 ${任务.failedSteps} 步 · ` : ''}
                      {时间(任务.endedAt || 任务.startedAt)}
                    </span>
                  </div>
                  {任务.conversationId ? (
                    <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.on打开会话(任务.conversationId)}>
                      会话
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="x-成长空 x-诊断空">最近没有失败或停止的运行。</div>
          )}
          <div className="x-诊断趋势">
            <div className="x-诊断趋势头">
              <span className="x-小字">最近评测批次</span>
              <span className="x-小字">{评测批次.length ? `${评测批次.length} 次` : '暂无'}</span>
            </div>
            {评测批次.length ? (
              <div className="x-诊断趋势列">
                {评测批次.slice(0, 4).map((批次) => {
                  const 率 = 批次.总数 ? Math.round((批次.通过 / 批次.总数) * 100) : 0
                  return (
                    <div
                      className="x-诊断趋势行"
                      key={批次.批次}
                      title={`${批次.模型 || '当前模型'} · ${批次.来源 || '手动'}${批次.完成 ? '' : ' · 未完成'}`}
                    >
                      <span className="x-诊断趋势时">{时间(批次.开始时间)}</span>
                      <span className="x-诊断趋势轨" aria-hidden="true">
                        <span
                          className="x-诊断趋势条"
                          data-态={率 >= 80 ? '好' : 率 >= 50 ? '中' : '差'}
                          style={{ width: `${率}%` }}
                        />
                      </span>
                      <span className="x-诊断趋势数">{批次.通过}/{批次.总数}</span>
                    </div>
                  )
                })}
              </div>
            ) : (
              <span className="x-小字 x-诊断趋势空">完成一次评测后，这里会留下批次与通过率。</span>
            )}
          </div>
          <div className="x-诊断注">
            <span className="x-小字">统计来自全库；异常只取最近 80 条；评测只测选择工具，不执行工具。</span>
          </div>
        </section>

        <section className="x-诊断块">
          <div className="x-成长卡头 x-诊断块头">
            <div className="x-诊断块题">
              <span className="x-成长题">工具选择评测</span>
              <span className="x-小字">共 {工具评测用例.length} 个用例 · 每个用例只看最新一次</span>
            </div>
            <div className="x-诊断评测动作">
              {失败项.length ? (
                <button
                  type="button"
                  className="x-按钮 x-小钮"
                  disabled={评测中}
                  onClick={() => void 运行评测(失败项.map((项) => 项.用例))}
                >
                  重跑失败项 {失败项.length}
                </button>
              ) : null}
              <button type="button" className="x-按钮 x-小钮" disabled={评测中} aria-busy={评测中} onClick={() => void 运行评测()}>
                {评测中 ? '评测中…' : '运行评测'}
              </button>
            </div>
          </div>

          <div className="x-诊断评测摘要" role="status" aria-live="polite">
            <span className="x-诊断评测率">
              {评测汇总.通过率 === null ? '暂无评测' : `${评测汇总.通过}/${评测汇总.总数} 通过 · ${评测汇总.通过率}%`}
            </span>
            <span className="x-小字">{评测汇总.最近时间 ? 时间(评测汇总.最近时间) : '还没有记录'}</span>
          </div>

          {评测错误 ? <div className="x-诊断错误" role="alert">评测读取失败：{评测错误}</div> : null}
          {评测中 ? <div className="x-小字">正在逐个用例调用模型，请保持当前页面。</div> : null}

          {评测汇总.最新.length ? (
            <div className="x-诊断评测表">
              {评测汇总.最新.map((项) => (
                <div className="x-诊断评测行" key={项.用例} data-通过={项.正确 ? '是' : '否'}>
                  <span className="x-诊断点" aria-hidden="true" />
                  <div className="x-诊断评测文">
                    <span className="x-诊断评测题">{项.用例}</span>
                    <span className="x-小字">
                      {项.正确 ? `通过 · ${项.实际 || '选择正确'}` : `期望 ${项.期望} · 实际 ${项.实际 || '未选择'}`}
                    </span>
                    {项.错误 ? <span className="x-小字 x-诊断错误">{项.错误}</span> : null}
                  </div>
                  <span className="x-小字">{时长(项.耗时)}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="x-成长空 x-诊断空">还没有评测记录。点“运行评测”会逐个用例调用当前模型。</div>
          )}
        </section>
      </div>
    </div>
  )
}

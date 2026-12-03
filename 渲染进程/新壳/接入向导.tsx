import { useEffect, useState } from 'react'
import type { 接入方案, 接入方案输入, 接入向导快照, 接入应用结果 } from '../../共享/接入向导'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'
import { 提示 } from '../组件/提示框'

/**
 * 首启模型接入向导。
 *
 * 没有可用模型时弹出：选云端/本地 → 预览后端给出的真实方案（运行器、参数、风险）
 * → 应用并设为当前。所有探测、规划、落库都复用主进程「模型接入」链路，
 * 这里不猜任何硬件或速度数据。
 */

interface 属性 {
  on完成: () => void
  on关闭: () => void
}

export function 接入向导({ on完成, on关闭 }: 属性) {
  const [快照, 设快照] = useState<接入向导快照 | null>(null)
  const [类型, 设类型] = useState<'云端' | '本地'>('云端')
  const [选中云端, 设选中云端] = useState('')
  const [选中本地, 设选中本地] = useState('')
  const [手动开, 设手动开] = useState(false)
  const [手动, 设手动] = useState({ 服务商: '', baseUrl: '', model: '', apiKey: '' })
  const [方案, 设方案] = useState<接入方案 | null>(null)
  const [忙, 设忙] = useState(false)
  const [错误, 设错误] = useState('')
  /** 应用成功后的自检结果：连接/实测/可用模型都来自主进程真实返回 */
  const [自检, 设自检] = useState<接入应用结果 | null>(null)
  const [耗时, 设耗时] = useState(0)

  useEffect(() => {
    void 桥.模型接入
      .快照(true)
      .then((值) => {
        设快照(值)
        if (值.推荐云端id) 设选中云端(值.推荐云端id)
        const 本地推荐 = 值.本地候选.find((项) => 项.推荐) || 值.本地候选[0]
        if (本地推荐) 设选中本地(本地推荐.文件路径)
        if (!值.云端候选.length && 值.本地候选.length) 设类型('本地')
      })
      .catch((原因) => 设错误(错误文本(原因)))
  }, [])

  const 当前输入 = (): 接入方案输入 | null => {
    if (类型 === '云端') {
      if (手动开) {
        const baseUrl = 手动.baseUrl.trim()
        const model = 手动.model.trim()
        if (!baseUrl || !model) return null
        return {
          类型: '云端',
          baseUrl,
          model,
          名称: 手动.服务商.trim() ? `${手动.服务商.trim()} · ${model}` : model,
          服务商: 手动.服务商.trim() || undefined,
          apiKey: 手动.apiKey.trim() || undefined
        }
      }
      const 候选 = 快照?.云端候选.find((项) => 项.id === 选中云端)
      if (!候选) return null
      return {
        类型: '云端',
        baseUrl: 候选.baseUrl,
        model: 候选.model,
        服务商: 候选.服务商,
        名称: 候选.名称,
        apiKeyEnv: 候选.环境变量 || undefined
      }
    }
    if (!选中本地) return null
    const 候选 = 快照?.本地候选.find((项) => 项.文件路径 === 选中本地)
    return { 类型: '本地', 本地文件: 选中本地, 名称: 候选?.名称 }
  }

  const 看方案 = async () => {
    const 输入 = 当前输入()
    if (!输入) {
      设错误(类型 === '云端' ? '先选择一个云端模型，或手动填写接口地址与模型名。' : '先选择一个本地模型文件。')
      return
    }
    设忙(true)
    设错误('')
    try {
      设方案(await 桥.模型接入.方案(输入))
    } catch (原因) {
      设错误(错误文本(原因))
    } finally {
      设忙(false)
    }
  }

  const 应用 = async () => {
    const 输入 = 当前输入()
    if (!输入 || !方案) return
    设忙(true)
    设错误('')
    const 开始 = performance.now()
    try {
      const 结果 = await 桥.模型接入.应用({
        ...输入,
        设为当前: true,
        预加载: false,
        自动保活: 方案.自动保活建议,
        环境准备: false
      })
      设耗时(Math.round(performance.now() - 开始))
      if (!结果.ok) {
        设错误(结果.message)
        return
      }
      提示(结果.message || '模型已接入并设为当前', '成')
      // 接入完成先停在本页展示自检，用户确认后点「开始使用」再关闭向导
      设自检(结果)
    } catch (原因) {
      设错误(错误文本(原因))
    } finally {
      设忙(false)
    }
  }

  const 硬件 = 快照?.硬件
  const 无任何候选 = 快照 ? 快照.云端候选.length === 0 && 快照.本地候选.length === 0 : false

  return (
    <div className="x-向导罩" role="dialog" aria-modal="true" aria-label="接入模型">
      <section className="x-向导框">
        <div className="x-向导头">
          <div>
            <strong className="x-向导题">先接入一个模型</strong>
            <p className="x-向导副">
              {硬件
                ? `${硬件.CPU} · ${硬件.逻辑核心} 线程 · ${硬件.内存GB} GB 内存${硬件.显存GB ? ` · ${硬件.显存GB} GB 显存` : ''}`
                : '正在探测本机硬件与可用模型…'}
            </p>
          </div>
          <button type="button" className="x-按钮" onClick={on关闭}>
            稍后再说
          </button>
        </div>

        {自检 ? (
          <div className="x-向导体">
            <div className="x-向导摘要">
              <span>
                接入耗时<b>{耗时} ms</b>
              </span>
              <span>
                云端可用<b>{自检.快照.云端候选.length} 个</b>
              </span>
              <span>
                本机可用<b>{自检.快照.本地候选.length} 个</b>
              </span>
              <span>
                本地环境<b>{自检.快照.环境.就绪 ? '就绪' : '未就绪'}</b>
              </span>
              {自检.连接 ? (
                <span>
                  连接测试<b>{自检.连接.ok ? '通过' : '未通过'}</b>
                </span>
              ) : null}
              {自检.本地实测 ? (
                <span>
                  首字延迟<b>{自检.本地实测.首字ms} ms</b>
                </span>
              ) : null}
              {自检.本地实测 ? (
                <span>
                  吞吐<b>{自检.本地实测.吞吐.toFixed(1)} tok/s</b>
                </span>
              ) : null}
            </div>
            <p className="x-向导空">{自检.连接?.message || 自检.message}</p>
            {自检.本地实测 && !自检.本地实测.成功 ? (
              <p className="x-向导错" role="alert">
                {自检.本地实测.错误 || '本地实测没有返回结果'}
              </p>
            ) : null}
            <p className="x-向导空">以上数字来自本机探测与一次真实请求；之后可在「设置 → 模型」重新测试。</p>
          </div>
        ) : !方案 ? (
          <div className="x-向导体">
            <div className="x-向导签" role="tablist" aria-label="接入方式">
              <button type="button" role="tab" aria-selected={类型 === '云端'} data-选={类型 === '云端' ? '是' : undefined} onClick={() => 设类型('云端')}>
                云端 API
              </button>
              <button type="button" role="tab" aria-selected={类型 === '本地'} data-选={类型 === '本地' ? '是' : undefined} onClick={() => 设类型('本地')}>
                本机模型
              </button>
            </div>

            {类型 === '云端' ? (
              <>
                {快照?.云端候选.length ? (
                  <div className="x-向导列">
                    {快照.云端候选.map((项) => (
                      <button
                        key={项.id}
                        type="button"
                        className="x-向导项"
                        data-选={!手动开 && 选中云端 === 项.id ? '是' : undefined}
                        onClick={() => {
                          设手动开(false)
                          设选中云端(项.id)
                        }}
                      >
                        <span className="x-向导项名">{项.名称}</span>
                        <span className="x-向导项注">
                          {项.服务商} · {项.model} · {项.状态}
                          {项.最后测试消息 ? ` · ${项.最后测试消息}` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="x-向导空">
                    {快照 ? '没有发现已配置的云端模型，可在下面手动填写接口。' : ''}
                  </p>
                )}
                <button type="button" className="x-向导链" onClick={() => 设手动开((值) => !值)}>
                  {手动开 ? '收起手动填写' : '手动填写接口地址与模型名'}
                </button>
                {手动开 ? (
                  <div className="x-向导表">
                    <label>
                      <span>服务商（可选）</span>
                      <input value={手动.服务商} onChange={(事件) => 设手动({ ...手动, 服务商: 事件.target.value })} placeholder="例如 DeepSeek" />
                    </label>
                    <label>
                      <span>接口地址</span>
                      <input value={手动.baseUrl} onChange={(事件) => 设手动({ ...手动, baseUrl: 事件.target.value })} placeholder="https://api.example.com/v1" />
                    </label>
                    <label>
                      <span>模型 ID</span>
                      <input value={手动.model} onChange={(事件) => 设手动({ ...手动, model: 事件.target.value })} placeholder="例如 deepseek-chat" />
                    </label>
                    <label>
                      <span>API Key</span>
                      <input
                        type="password"
                        value={手动.apiKey}
                        onChange={(事件) => 设手动({ ...手动, apiKey: 事件.target.value })}
                        placeholder="仅保存到本机密钥仓库"
                      />
                    </label>
                  </div>
                ) : null}
              </>
            ) : (
              <>
                {快照?.本地候选.length ? (
                  <div className="x-向导列">
                    {快照.本地候选.map((项) => (
                      <button
                        key={项.文件路径}
                        type="button"
                        className="x-向导项"
                        data-选={选中本地 === 项.文件路径 ? '是' : undefined}
                        onClick={() => 设选中本地(项.文件路径)}
                      >
                        <span className="x-向导项名">
                          {项.名称} {项.推荐 ? '· 推荐' : ''}
                        </span>
                        <span className="x-向导项注">
                          {项.大小GB} GB · {项.量化 || '未知量化'} · {项.架构 || '未知架构'} · {项.预计后端} · {项.风险}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="x-向导空">
                    {快照 ? '没有在本机找到可用的 GGUF 模型。可以先到「设置 → 模型」下载，或改接云端 API。' : ''}
                  </p>
                )}
              </>
            )}

            {无任何候选 ? <p className="x-向导空">这台机器上还没有可用的模型，云端与本机都没有探测到。</p> : null}
            {错误 ? (
              <p className="x-向导错" role="alert">
                {错误}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="x-向导体">
            <div className="x-向导摘要">
              <span>
                名称<b>{方案.名称}</b>
              </span>
              <span>
                类型<b>{方案.类型}</b>
              </span>
              <span>
                运行器<b>{方案.运行器}</b>
              </span>
              <span>
                来源<b>{方案.来源}</b>
              </span>
              {方案.云端 ? (
                <span>
                  协议<b>{方案.云端.协议}</b>
                </span>
              ) : null}
              {方案.类型 === '本地' ? (
                <span>
                  运行参数<b>ctx {方案.参数.上下文长度} · GPU {方案.参数.GPU层数} 层 · 线程 {方案.参数.线程数}</b>
                </span>
              ) : null}
              <span>
                风险<b>{方案.风险}</b>
              </span>
            </div>
            {方案.说明.length ? (
              <ul className="x-向导说明">
                {方案.说明.map((项) => (
                  <li key={项}>{项}</li>
                ))}
              </ul>
            ) : null}
            {方案.测试建议 ? <p className="x-向导空">{方案.测试建议}</p> : null}
            {错误 ? (
              <p className="x-向导错" role="alert">
                {错误}
              </p>
            ) : null}
          </div>
        )}

        <div className="x-向导脚">
          <button type="button" className="x-按钮" onClick={on关闭}>
            取消
          </button>
          {自检 ? (
            <>
              <button
                type="button"
                className="x-按钮"
                onClick={() => {
                  设自检(null)
                  设方案(null)
                  设错误('')
                }}
              >
                重新配置
              </button>
              <button type="button" className="x-按钮" data-主="是" onClick={on完成}>
                开始使用
              </button>
            </>
          ) : 方案 ? (
            <>
              <button type="button" className="x-按钮" disabled={忙} onClick={() => { 设方案(null); 设错误('') }}>
                返回修改
              </button>
              <button type="button" className="x-按钮" data-主="是" disabled={忙} onClick={() => void 应用()}>
                {忙 ? '正在接入…' : '应用并设为当前'}
              </button>
            </>
          ) : (
            <button type="button" className="x-按钮" data-主="是" disabled={忙 || !快照} onClick={() => void 看方案()}>
              {忙 ? '正在检测…' : '下一步：看方案'}
            </button>
          )}
        </div>
      </section>
    </div>
  )
}

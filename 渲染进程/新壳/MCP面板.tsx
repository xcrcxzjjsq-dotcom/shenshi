import { useEffect, useMemo, useState } from 'react'
import type { MCP连接日志项, MCP状态 } from '../../共享/推理'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'

type 属性 = {
  on打开设置: () => void
  on提示: (文本: string) => void
}

function 日志时间(时间: number): string {
  const 日期 = new Date(时间)
  if (Number.isNaN(日期.getTime())) return ''
  return 日期.toLocaleTimeString('zh-CN', { hour12: false })
}

export function MCP面板({ on打开设置, on提示 }: 属性) {
  const [状态, 设状态] = useState<MCP状态 | null>(null)
  const [日志, 设日志] = useState<MCP连接日志项[]>([])
  const [总开关, 设总开关] = useState<boolean | null>(null)
  const [载入, 设载入] = useState(true)
  const [日志载入, 设日志载入] = useState(true)
  const [重载中, 设重载中] = useState(false)
  const [清空中, 设清空中] = useState(false)
  const [错, 设错] = useState('')
  const [工具词, 设工具词] = useState('')

  async function 刷状态(静默 = false): Promise<void> {
    if (!静默) 设载入(true)
    try {
      const [新状态, 设置] = await Promise.all([桥.MCP.状态(), 桥.设置.读取()])
      设状态(新状态)
      设总开关(Boolean(设置.推理MCP启用 && 设置.自有网关?.权限?.MCP服务器))
      设错(新状态.最近错误 || '')
    } catch (错误) {
      设错(错误文本(错误))
    } finally {
      if (!静默) 设载入(false)
    }
  }

  async function 刷日志(静默 = false): Promise<void> {
    if (!静默) 设日志载入(true)
    try {
      设日志(await 桥.MCP.连接日志())
    } catch {
      if (!静默) 设日志([])
    } finally {
      if (!静默) 设日志载入(false)
    }
  }

  useEffect(() => {
    void 刷状态()
    void 刷日志()
    return 桥.事件.MCP日志(() => {
      void 刷日志(true)
      void 刷状态(true)
    })
  }, [])

  const 已连接 = 状态?.已连接.filter((项) => 项.已连接) || []
  const 失败 = 状态?.已连接.filter((项) => !项.已连接) || []
  const 工具们 = useMemo(() => {
    const 词 = 工具词.trim().toLowerCase()
    const 全部 = 状态?.工具 || []
    if (!词) return 全部
    return 全部.filter((项) =>
      `${项.服务器} ${项.名称} ${项.原始名称} ${项.描述}`.toLowerCase().includes(词)
    )
  }, [状态, 工具词])

  const 重载 = async (): Promise<void> => {
    if (重载中) return
    设重载中(true)
    try {
      const 新状态 = await 桥.MCP.重载()
      设状态(新状态)
      设错(新状态.最近错误 || '')
      on提示(`MCP 已重载：${新状态.已连接.filter((项) => 项.已连接).length} 个服务器、${新状态.工具.length} 个工具`)
      await 刷日志(true)
    } catch (错误) {
      on提示(`MCP 重载失败：${错误文本(错误)}`)
    } finally {
      设重载中(false)
    }
  }

  const 清空日志 = async (): Promise<void> => {
    if (清空中 || 日志.length === 0) return
    设清空中(true)
    try {
      const 数 = await 桥.MCP.清空连接日志()
      设日志([])
      on提示(`已清空 ${数} 条 MCP 连接日志`)
    } catch (错误) {
      on提示(`清空 MCP 日志失败：${错误文本(错误)}`)
    } finally {
      设清空中(false)
    }
  }

  return (
    <div className="x-MCP面" aria-busy={载入}>
      <div className="x-MCP概览">
        <div className="x-MCP概览题">
          <span className="x-MCP标记">
            <span className="x-MCP点" data-活={已连接.length ? '是' : '否'} />
            MCP
          </span>
          <strong>{载入 && !状态 ? '正在读取…' : 已连接.length ? `${已连接.length} 个服务器在线` : 失败.length ? `${失败.length} 个服务器连接失败` : '没有在线服务器'}</strong>
        </div>
        <div className="x-MCP指标">
          <span><b>{已连接.length}</b>已连接</span>
          <span><b>{状态?.工具.length || 0}</b>可用工具</span>
          <span data-错={失败.length ? '是' : '否'}><b>{失败.length}</b>失败</span>
        </div>
        <div className="x-MCP操作">
          <button type="button" className="x-MCP钮" onClick={() => void 重载()} disabled={重载中}>
            {重载中 ? '重载中…' : '重载'}
          </button>
          <button type="button" className="x-MCP钮 x-MCP钮-弱" onClick={on打开设置}>设置</button>
        </div>
      </div>

      {总开关 === false ? (
        <button type="button" className="x-MCP提醒" onClick={on打开设置}>
          <span className="x-MCP提醒点" />
          <span><strong>MCP 总开关关闭</strong>：服务器不会连接，也不会向模型提供工具。</span>
          <span className="x-MCP提醒去">去开启</span>
        </button>
      ) : null}

      {错 ? (
        <div className="x-MCP错误" role="alert">
          <span>{错}</span>
          <button type="button" className="x-MCP钮 x-MCP钮-弱" onClick={() => void 重载()} disabled={重载中}>
            {重载中 ? '重连中…' : '重试连接'}
          </button>
        </div>
      ) : null}

      <section className="x-MCP段">
        <div className="x-MCP段头">
          <span>服务器</span>
          <small>{已连接.length} 在线 / {失败.length} 失败</small>
        </div>
        {载入 && !状态 ? (
          <div className="x-MCP空">正在读取 MCP 状态…</div>
        ) : !状态?.已连接.length ? (
          <div className="x-MCP空">
            <strong>还没有配置 MCP 服务器</strong>
            <span>在设置里添加 stdio 或 HTTP 服务器，重载后工具会出现在这里。</span>
            <button type="button" className="x-MCP钮" onClick={on打开设置}>打开 MCP 设置</button>
          </div>
        ) : (
          <div className="x-MCP服务器列表">
            {状态.已连接.map((项) => (
              <div key={项.服务器} className="x-MCP服务器" data-活={项.已连接 ? '是' : '否'}>
                <span className="x-MCP服点" data-活={项.已连接 ? '是' : '否'} />
                <div className="x-MCP服文">
                  <strong title={项.服务器}>{项.服务器}</strong>
                  <span>{项.已连接 ? `${项.工具数} 个工具已载入` : '连接失败'}</span>
                  {项.错误 ? <small title={项.错误}>{项.错误}</small> : null}
                  {项.提示 ? <small className="x-MCP服提示" title={项.提示}>{项.提示}</small> : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="x-MCP段 x-MCP工具段">
        <div className="x-MCP段头">
          <span>工具</span>
          <small>{工具们.length} / {状态?.工具.length || 0}</small>
        </div>
        {状态?.工具.length ? (
          <>
            <input
              className="x-MCP搜索"
              value={工具词}
              onChange={(事件) => 设工具词(事件.target.value)}
              placeholder="按服务器、工具名或描述筛选"
              aria-label="筛选 MCP 工具"
            />
            {工具们.length ? (
              <div className="x-MCP工具列表">
                {工具们.map((项) => (
                  <div key={`${项.服务器}/${项.名称}`} className="x-MCP工具">
                    <span className="x-MCP工具名" title={项.原始名称}>{项.原始名称}</span>
                    <span className="x-MCP工具服" title={项.服务器}>{项.服务器}</span>
                    {项.描述 ? <span className="x-MCP工具述" title={项.描述}>{项.描述}</span> : null}
                  </div>
                ))}
              </div>
            ) : (
              <div className="x-MCP空">没有匹配“{工具词}”的工具</div>
            )}
          </>
        ) : (
          <div className="x-MCP空">连接服务器后，这里会列出模型可调用的工具。</div>
        )}
      </section>

      <section className="x-MCP段 x-MCP日志段">
        <div className="x-MCP段头">
          <span>连接日志 <em className="x-MCP实时">实时</em></span>
          <div className="x-MCP日志操作">
            <button type="button" className="x-MCP小钮" onClick={() => void 刷日志()} disabled={日志载入}>刷新</button>
            <button type="button" className="x-MCP小钮" onClick={() => void 清空日志()} disabled={清空中 || 日志.length === 0}>
              {清空中 ? '清空中…' : '清空'}
            </button>
          </div>
        </div>
        <div className="x-MCP段说明">记录重载与工具调用结果，只保留服务器、事件、状态和耗时，不记录工具参数。</div>
        {日志载入 && 日志.length === 0 ? (
          <div className="x-MCP空">正在读取连接日志…</div>
        ) : 日志.length === 0 ? (
          <div className="x-MCP空">还没有连接记录。点「重载」或调用一次 MCP 工具后会出现在这里。</div>
        ) : (
          <div className="x-MCP日志列表">
            {日志.slice(0, 60).map((项, 序) => (
              <div key={`${项.时间}_${序}`} className="x-MCP日志行" data-级={项.级别}>
                <span className="x-MCP日志标签">{项.级别}</span>
                <div className="x-MCP日志文">
                  <div className="x-MCP日志题">
                    <strong>{项.服务器 || '全局'}</strong>
                    {项.传输 ? <span className="x-MCP传输">{项.传输}</span> : null}
                    <span className="x-MCP日志事件">{项.事件}</span>
                    {项.耗时ms > 0 ? <span className="x-MCP日志耗时">{项.耗时ms} ms</span> : null}
                  </div>
                  <span className="x-MCP日志详" title={项.消息}>{项.消息}</span>
                </div>
                <time className="x-MCP日志时">{日志时间(项.时间)}</time>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

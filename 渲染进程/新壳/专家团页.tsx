import { useEffect, useMemo, useState } from 'react'
import { 桥 } from '../接口/桥接'
import type { 专家个性信息, 专家团信息, 专家团导出格式, 专家团运行记录 } from '../../共享/类型'

type 状态筛 = '全部' | '完成' | '部分失败' | '失败' | '中止'

function 时间(值: number): string {
  if (!值) return '—'
  const 日 = new Date(值)
  const 两 = (数: number) => String(数).padStart(2, '0')
  return `${两(日.getMonth() + 1)}-${两(日.getDate())} ${两(日.getHours())}:${两(日.getMinutes())}`
}

function 耗时(记录: 专家团运行记录): string {
  const 毫秒 = Math.max(0, 记录.结束时间 - 记录.开始时间)
  return 毫秒 < 1000 ? `${毫秒}ms` : `${(毫秒 / 1000).toFixed(1)}s`
}

function Token文本(值?: number): string {
  if (!值) return '不限'
  return 值.toLocaleString('zh-CN')
}

function 人数文本(团队: 专家团信息): string {
  return `${团队.成员ids.length + 团队.替补ids.length + (团队.团长id ? 1 : 0)} 位`
}

function 逐成员数(团队: 专家团信息): number {
  return Object.values(团队.成员Token预算 ?? {}).filter((值) => Number(值) > 0).length
}

function 工具文本(团队: 专家团信息): string {
  if (!团队.允许只读工具) return '仅给意见'
  const 分配数 = Object.keys(团队.工具分配 ?? {}).length
  return 分配数 > 0 ? `只读工具 · 逐成员 ${分配数} 位` : '只读工具 · 团队名单'
}

export function 专家团面(属性: { on打开会话: (会话id: string) => void }) {
  const [团队们, 设团队们] = useState<专家团信息[]>([])
  const [专家们, 设专家们] = useState<专家个性信息[]>([])
  const [记录们, 设记录们] = useState<专家团运行记录[]>([])
  const [选中id, 设选中id] = useState('')
  const [关键词, 设关键词] = useState('')
  const [状态筛, 设状态筛] = useState<状态筛>('全部')
  const [载入, 设载入] = useState(true)
  const [提示, 设提示] = useState('')
  const [发起文, 设发起文] = useState('')
  const [发起中, 设发起中] = useState(false)
  const [运行会话, 设运行会话] = useState('')
  const [实况, 设实况] = useState('')
  const [导出格式, 设导出格式] = useState<专家团导出格式>('md')
  const [导出脱敏, 设导出脱敏] = useState(false)
  const [导出中, 设导出中] = useState(false)
  const [清空中, 设清空中] = useState(false)
  const [导出路径, 设导出路径] = useState('')

  const 刷新 = async () => {
    try {
      const [团列表, 专家列表, 记录列表] = await Promise.all([
        桥.专家团.列表(),
        桥.专家个性.列表(),
        桥.专家团.运行记录()
      ])
      设团队们(团列表)
      设专家们(专家列表)
      设记录们(记录列表)
      设提示('')
    } catch (错误) {
      设提示(`读取专家团失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
    } finally {
      设载入(false)
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  useEffect(() => {
    设导出路径('')
  }, [选中id, 状态筛])

  useEffect(() => {
    if (!团队们.length) {
      设选中id('')
      return
    }
    if (!团队们.some((项) => 项.id === 选中id)) {
      设选中id((团队们.find((项) => 项.启用) ?? 团队们[0]).id)
    }
  }, [团队们, 选中id])

  useEffect(() => 桥.事件.专家团记录(() => void 刷新()), [])

  useEffect(() => {
    return 桥.事件.聊天((事件) => {
      if (!运行会话 || 事件.conversationId !== 运行会话) return
      if (事件.type === '专家团') {
        if (事件.阶段 === '开始') 设实况('专家团已开始，正在分派成员…')
        else if (事件.阶段 === '成员') 设实况(`${事件.成员 || '成员'} 正在给出意见${事件.角色 === '替补' ? '（替补）' : ''}…`)
        else if (事件.阶段 === '团长') 设实况('成员意见已收齐，团长正在汇总…')
        else if (事件.阶段 === '完成') 设实况('专家团已完成，正在生成最终回复…')
        else if (事件.阶段 === '失败') 设实况('专家团本轮失败，正在生成失败说明…')
        return
      }
      if (事件.type === '完成') {
        设实况('本轮已完成，运行记录已刷新')
        设运行会话('')
      } else if (事件.type === '错误') {
        设实况(`本轮结束：${事件.message || '发生错误'}`)
        设运行会话('')
      } else if (事件.type === '排队取消') {
        设实况('排队已取消')
        设运行会话('')
      }
    })
  }, [运行会话])

  const 专家名 = (id: string): string => 专家们.find((项) => 项.id === id)?.名称 || id || '未指定'

  const 过滤团队 = useMemo(() => {
    const 词 = 关键词.trim().toLowerCase()
    if (!词) return 团队们
    return 团队们.filter((团队) => {
      const 成员文 = [团队.团长id, ...团队.成员ids, ...团队.替补ids].map(专家名).join(' ')
      return `${团队.名称}${团队.描述}${成员文}`.toLowerCase().includes(词)
    })
  }, [团队们, 专家们, 关键词])

  const 选中团队 = 团队们.find((项) => 项.id === 选中id) || null
  const 选中记录 = useMemo(() => {
    const 该团 = 记录们.filter((项) => 项.团队id === 选中id).sort((甲, 乙) => 乙.开始时间 - 甲.开始时间)
    return 状态筛 === '全部' ? 该团 : 该团.filter((项) => 项.状态 === 状态筛)
  }, [记录们, 选中id, 状态筛])

  const 最近记录 = (团队id: string): 专家团运行记录 | undefined =>
    记录们.filter((项) => 项.团队id === 团队id).sort((甲, 乙) => 乙.开始时间 - 甲.开始时间)[0]

  const 统计 = useMemo(() => {
    const 运行数 = 记录们.length
    const 失败数 = 记录们.filter((项) => 项.状态 === '失败' || 项.状态 === '部分失败').length
    const 专家数 = 专家们.filter((项) => 项.类型 === '专家').length
    return { 团队数: 团队们.length, 运行数, 失败数, 专家数 }
  }, [团队们, 记录们, 专家们])

  const 发起运行 = async () => {
    if (!选中团队 || 发起中) return
    const 文本 = 发起文.trim()
    if (!文本) return 设提示('先写一句要专家团审的问题')
    if (!选中团队.启用) return 设提示('这个团已停用；先到设置 · 能力中心启用')
    if (选中团队.成员ids.length === 0 && !选中团队.团长id) return 设提示('这个团还没有团长或成员')
    设发起中(true)
    设提示('')
    设实况('正在创建会话…')
    try {
      const 会话 = await 桥.会话.新建(`专家团 · ${选中团队.名称}`)
      设运行会话(会话.id)
      const 结果 = await 桥.聊天.发送({ conversationId: 会话.id, text: 文本, attachments: [], 团队id: 选中团队.id })
      if (!结果.ok) {
        设运行会话('')
        设实况('')
        设提示(结果.message || '启动失败')
        return
      }
      设发起文('')
      设实况(结果.状态 === '排队' ? `已排队，前面还有 ${Math.max(0, (结果.排队位 ?? 1) - 1)} 个任务` : '已提交，等待专家团开始…')
    } catch (错误) {
      设实况('')
      设提示(`发起失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
    } finally {
      设发起中(false)
    }
  }

  const 导出记录 = async () => {
    if (!选中团队 || 导出中 || 选中记录.length === 0) return
    设导出中(true)
    设导出路径('')
    设提示('')
    try {
      const 结果 = await 桥.专家团.导出运行记录(选中团队.id, {
        格式: 导出格式,
        记录ids: 选中记录.map((项) => 项.id),
        隐藏请求: 导出脱敏
      })
      if (!结果.ok) throw new Error(结果.message)
      设导出路径(结果.路径 || '')
      设提示(结果.message)
    } catch (错误) {
      设提示(`导出失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
    } finally {
      设导出中(false)
    }
  }

  const 清空记录 = async () => {
    if (!选中团队 || 清空中 || 选中记录.length === 0) return
    if (!window.confirm(`清空「${选中团队.名称}」的全部运行记录？此操作不可撤销。`)) return
    设清空中(true)
    设提示('')
    设导出路径('')
    try {
      const 剩余 = await 桥.专家团.清空运行记录(选中团队.id)
      设记录们(剩余)
      设提示('该团运行记录已清空')
    } catch (错误) {
      设提示(`清空失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
    } finally {
      设清空中(false)
    }
  }

  const 打开设置 = () => void 桥.设置窗口.打开({ 页: '能力中心' })

  return (
    <section className="x-ExpertHub">
      <header className="x-ExpertHubHead">
        <div>
          <h1>专家团</h1>
          <p>把团长、成员、替补、预算和运行记录放在一个独立页里；在这里直接发起一轮，也能回看每位专家的成败与 Token。</p>
        </div>
        <div className="x-ExpertHubStats">
          <span><b>{统计.团队数}</b> 专家团</span>
          <span><b>{统计.运行数}</b> 运行</span>
          <span><b>{统计.失败数}</b> 失败</span>
          <span><b>{统计.专家数}</b> 专家</span>
        </div>
      </header>

      <div className="x-ExpertHubBar">
        <input
          className="x-ExpertHubSearch"
          value={关键词}
          onChange={(事件) => 设关键词(事件.target.value)}
          placeholder="搜索团队、描述或成员"
          aria-label="搜索专家团"
        />
        <span className="x-ExpertHubBarNote">个人本机单用户；团队配置仍在设置 · 能力中心。</span>
        <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新()}>刷新</button>
        <button type="button" className="x-按钮 x-小钮" onClick={打开设置}>管理团队</button>
      </div>

      {提示 ? <div className="x-ExpertHubNotice">{提示}</div> : null}
      {导出路径 ? (
        <div className="x-ExpertHubNotice x-ExpertHubExportPath">
          <span>导出文件：{导出路径}</span>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 桥.系统.打开路径(导出路径)}>打开文件</button>
        </div>
      ) : null}

      {载入 ? (
        <div className="x-ExpertHubEmpty">正在读取专家团…</div>
      ) : 团队们.length === 0 ? (
        <div className="x-ExpertHubEmpty">
          <span>还没有专家团。到设置 · 能力中心新建一个团，选好团长和成员后回到这里发起。</span>
          <button type="button" className="x-按钮 x-小钮" onClick={打开设置}>去新建</button>
        </div>
      ) : 过滤团队.length === 0 ? (
        <div className="x-ExpertHubEmpty">没有匹配的团队。换一个关键词试试。</div>
      ) : (
        <div className="x-ExpertHubBody">
          <aside className="x-ExpertHubList">
            {过滤团队.map((团队) => {
              const 最近 = 最近记录(团队.id)
              return (
                <button
                  key={团队.id}
                  type="button"
                  className="x-ExpertHubCard"
                  data-选={团队.id === 选中id ? '是' : '否'}
                  data-停={团队.启用 ? '否' : '是'}
                  onClick={() => {
                    设选中id(团队.id)
                    设提示('')
                    设状态筛('全部')
                  }}
                >
                  <div className="x-ExpertHubCardTop">
                    <span className="x-ExpertHubName">{团队.名称}</span>
                    <span className="x-ExpertHubTag" data-类型={团队.启用 ? '启用' : '停用'}>{团队.启用 ? '启用' : '停用'}</span>
                  </div>
                  <div className="x-ExpertHubCardMeta">
                    <span>{团队.编排}</span>
                    <span>{人数文本(团队)}</span>
                    <span>{团队.成员ids.length} 成员</span>
                  </div>
                  <div className="x-ExpertHubCardFoot">
                    <span>{最近 ? `最近 ${时间(最近.开始时间)} · ${最近.状态}` : '还没有运行记录'}</span>
                    {最近 ? <span className="x-ExpertHubDot" data-态={最近.状态} /> : null}
                  </div>
                </button>
              )
            })}
          </aside>

          <main className="x-ExpertHubDetail">
            {选中团队 ? (
              <>
                <div className="x-ExpertHubDetailHead">
                  <div className="x-ExpertHubDetailTitle">
                    <h2>{选中团队.名称}</h2>
                    <span className="x-ExpertHubTag" data-类型={选中团队.启用 ? '启用' : '停用'}>{选中团队.启用 ? '启用' : '停用'}</span>
                  </div>
                  <div className="x-ExpertHubActions">
                    <button type="button" className="x-按钮 x-小钮" onClick={打开设置}>编辑配置</button>
                    {记录们.some((项) => 项.团队id === 选中团队.id) ? (
                      <button
                        type="button"
                        className="x-按钮 x-小钮"
                        onClick={() => {
                          const 最近 = 记录们
                            .filter((项) => 项.团队id === 选中团队.id)
                            .sort((甲, 乙) => 乙.开始时间 - 甲.开始时间)[0]
                          if (最近?.会话id) 属性.on打开会话(最近.会话id)
                        }}
                      >
                        打开最近会话
                      </button>
                    ) : null}
                  </div>
                </div>
                <p className="x-ExpertHubDesc">{选中团队.描述 || '没有写团队说明。'}</p>
                <div className="x-ExpertHubChips">
                  <span>{选中团队.编排}</span>
                  <span>团长：{选中团队.团长id ? 专家名(选中团队.团长id) : '主 Agent 汇总'}</span>
                  <span>成员：{选中团队.成员ids.length ? 选中团队.成员ids.map(专家名).join('、') : '无'}</span>
                  <span>替补：{选中团队.替补ids.length ? 选中团队.替补ids.map(专家名).join('、') : '无'}</span>
                  <span>单人超时 {选中团队.成员超时秒}s</span>
                  <span>总时长 {选中团队.团队预算秒}s</span>
                  <span>Token {Token文本(选中团队.团队Token预算)}</span>
                  {逐成员数(选中团队) > 0 ? <span>逐成员上限 {逐成员数(选中团队)} 位</span> : null}
                  <span>{工具文本(选中团队)}</span>
                </div>

                <div className="x-ExpertHubRun">
                  <div className="x-ExpertHubRunHead">
                    <span className="x-ExpertHubRunTitle">发起一轮</span>
                    <span className="x-ExpertHubRunNote">会新建一个对话，成员意见与最终回复都留在那个会话里。</span>
                  </div>
                  <div className="x-ExpertHubCompose">
                    <textarea
                      value={发起文}
                      onChange={(事件) => 设发起文(事件.target.value)}
                      onKeyDown={(事件) => {
                        if (事件.key === 'Enter' && (事件.ctrlKey || 事件.metaKey)) {
                          事件.preventDefault()
                          void 发起运行()
                        }
                      }}
                      placeholder="写清楚要让专家团审什么；Ctrl + Enter 发起"
                      aria-label="专家团任务"
                      rows={3}
                    />
                    <div className="x-ExpertHubComposeFoot">
                      <span className="x-ExpertHubRunStatus">{实况 || (发起中 ? '正在提交…' : '就绪')}</span>
                      <button
                        type="button"
                        className="x-按钮"
                        disabled={发起中 || !发起文.trim() || !选中团队.启用}
                        onClick={() => void 发起运行()}
                      >
                        {发起中 ? '提交中…' : '发起专家团'}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="x-ExpertHubRecords">
                  <div className="x-ExpertHubRecordsHead">
                    <div>
                      <span className="x-ExpertHubRecordsTitle">运行记录</span>
                      <span className="x-ExpertHubRecordsNote">{选中记录.length === 0 ? '当前筛选下没有记录。' : `显示最近 ${Math.min(选中记录.length, 20)} 条；记录成功落盘后自动刷新。`}</span>
                    </div>
                    <div className="x-ExpertHubRecordsTools">
                      <div className="x-ExpertHubFilters">
                        {(['全部', '完成', '部分失败', '失败', '中止'] as 状态筛[]).map((项) => (
                          <button key={项} type="button" data-选={状态筛 === 项 ? '是' : '否'} onClick={() => 设状态筛(项)}>
                            {项}
                          </button>
                        ))}
                      </div>
                      <div className="x-ExpertHubExport">
                        <select
                          className="x-ExpertHubSelect"
                          value={导出格式}
                          onChange={(事件) => 设导出格式(事件.target.value as 专家团导出格式)}
                          aria-label="导出格式"
                          title="导出格式"
                        >
                          <option value="md">Markdown</option>
                          <option value="csv">CSV</option>
                          <option value="json">JSON</option>
                        </select>
                        <label className="x-ExpertHubCheck">
                          <input type="checkbox" checked={导出脱敏} onChange={(事件) => 设导出脱敏(事件.target.checked)} />
                          <span>导出脱敏</span>
                        </label>
                        <button
                          type="button"
                          className="x-按钮 x-小钮"
                          disabled={导出中 || 选中记录.length === 0}
                          onClick={() => void 导出记录()}
                        >{导出中 ? '导出中…' : `导出当前 ${Math.min(选中记录.length, 20)} 条`}</button>
                        <button
                          type="button"
                          className="x-按钮 x-小钮"
                          data-危="是"
                          disabled={清空中 || 选中记录.length === 0}
                          onClick={() => void 清空记录()}
                        >{清空中 ? '清空中…' : '清空本团'}</button>
                      </div>
                    </div>
                  </div>

                  {选中记录.length === 0 ? (
                    <div className="x-ExpertHubRecordEmpty">
                      {记录们.some((项) => 项.团队id === 选中团队.id)
                        ? '这个筛选下没有记录，换一个状态看看。'
                        : '还没有运行记录。写一句任务，点“发起专家团”走一轮。'}
                    </div>
                  ) : (
                    <div className="x-ExpertHubRecordList">
                      {选中记录.slice(0, 20).map((记录) => (
                        <article key={记录.id} className="x-ExpertHubRecord" data-态={记录.状态}>
                          <div className="x-ExpertHubRecordHead">
                            <span className="x-ExpertHubTag" data-类型={记录.状态}>{记录.状态}</span>
                            <span className="x-ExpertHubRecordTime">{时间(记录.开始时间)} · {耗时(记录)}</span>
                            <span className="x-ExpertHubRecordToken">Token {(记录.token用量 ?? 0).toLocaleString('zh-CN')}/{Token文本(记录.团队Token预算)}{记录.token估算 ? '（约）' : ''}</span>
                            {记录.成员Token预算 && Object.keys(记录.成员Token预算).length > 0 ? (
                              <span className="x-ExpertHubRecordToken">个人上限 {Object.keys(记录.成员Token预算).length} 位</span>
                            ) : null}
                            <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.on打开会话(记录.会话id)}>打开会话</button>
                          </div>
                          {记录.请求 ? <p className="x-ExpertHubRequest">{记录.请求}</p> : null}
                          {记录.说明 ? <p className="x-ExpertHubRecordDesc">{记录.说明}</p> : null}
                          <div className="x-ExpertHubParticipants">
                            {记录.参与者.map((人, 序) => (
                              <span key={`${记录.id}_${人.专家id}_${序}`} className="x-ExpertHubPerson" data-成={人.成功 ? '是' : '否'}>
                                <b>{人.名称 || '未命名'}</b>
                                <i>{人.角色}</i>
                                <em>{人.成功 ? '成功' : '失败'} · {人.耗时ms}ms · Token {(人.tokens ?? 0).toLocaleString('zh-CN')}{人.token预算 ? `/${人.token预算}` : ''}</em>
                              </span>
                            ))}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="x-ExpertHubEmpty">从左侧选一个专家团。</div>
            )}
          </main>
        </div>
      )}
    </section>
  )
}

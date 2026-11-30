import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import type { 任务运行记录, 会话, 记忆条目, 知识片段, 提醒条目 } from '../../共享/类型'
import { 任务运行页 } from './成长'

type 页 = '运行记录' | '定时' | '炼神' | '搜索' | '消息'

function 时间(值: number): string {
  if (!值) return '—'
  const 日 = new Date(值)
  const 两 = (数: number) => String(数).padStart(2, '0')
  return `${两(日.getMonth() + 1)}-${两(日.getDate())} ${两(日.getHours())}:${两(日.getMinutes())}`
}

export function 工作台面(属性: {
  on打开会话: (会话id: string) => void
  定时页?: ReactNode
  炼神页?: ReactNode
}) {
  const [页, 设页] = useState<页>('运行记录')
  const [任务们, 设任务们] = useState<任务运行记录[]>([])
  const [会话们, 设会话们] = useState<会话[]>([])
  const [知识, 设知识] = useState<知识片段[]>([])
  const [记忆, 设记忆] = useState<记忆条目[]>([])
  const [提醒, 设提醒] = useState<提醒条目[]>([])
  const [关键词, 设关键词] = useState('')
  const [搜索中, 设搜索中] = useState(false)
  const [已搜索, 设已搜索] = useState(false)
  const [提示, 设提示] = useState('')

  const 刷新 = async () => {
    try {
      const [任务列表, 会列表, 提醒列表] = await Promise.all([
        桥.任务.列表(80),
        桥.会话.列表(),
        桥.提醒.列表()
      ])
      设任务们(任务列表)
      设会话们(会列表)
      设提醒(提醒列表)
    } catch (错误) {
      设提示(String(错误 instanceof Error ? 错误.message : 错误))
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  const 搜索 = async () => {
    const 词 = 关键词.trim()
    if (!词) {
      设知识([])
      设记忆([])
      设已搜索(false)
      return
    }
    设搜索中(true)
    try {
      const [会话结果, 知识结果, 记忆结果] = await Promise.all([
        桥.会话.搜索(词),
        桥.知识库.检索(词, 8),
        桥.记忆.检索(词)
      ])
      设会话们(会话结果)
      设知识(知识结果)
      设记忆(记忆结果)
      设已搜索(true)
    } catch (错误) {
      设提示(String(错误 instanceof Error ? 错误.message : 错误))
    } finally {
      设搜索中(false)
    }
  }

  const 消息们 = useMemo(() => {
    const 列表: Array<{ id: string; 类型: string; 标题: string; 说明: string; 时间: number; 任务id?: string; 会话id?: string }> = []
    for (const 任务 of 任务们) {
      if (任务.status === '失败') {
        列表.push({ id: `失_${任务.id}`, 类型: '失败', 标题: 任务.conversationTitle || '未命名任务', 说明: 任务.summary || 任务.goal || '本轮失败', 时间: 任务.endedAt || 任务.startedAt, 任务id: 任务.id, 会话id: 任务.conversationId })
      } else if (任务.status === '已停止') {
        列表.push({ id: `停_${任务.id}`, 类型: '已停止', 标题: 任务.conversationTitle || '未命名任务', 说明: 任务.summary || '任务已停止，可继续', 时间: 任务.endedAt || 任务.startedAt, 任务id: 任务.id, 会话id: 任务.conversationId })
      }
    }
    for (const 项 of 提醒) {
      if (!项.done && 项.dueAt) {
        列表.push({ id: `提_${项.id}`, 类型: '提醒', 标题: 项.title, 说明: 项.note || '到期待处理', 时间: 项.dueAt })
      }
    }
    return 列表.sort((甲, 乙) => 乙.时间 - 甲.时间)
  }, [任务们, 提醒])

  return (
    <section className="x-工作台">
      <header className="x-工作台头">
        <div>
          <h1>任务</h1>
          <p>运行记录、定时、炼神、全局搜索与待处理消息在这里收口；任务产物统一放在「知识」页。</p>
        </div>
        <div className="x-工作台统计">
          <span><b>{任务们.length}</b> 任务</span>
          <span><b>{消息们.length}</b> 待处理</span>
        </div>
      </header>
      <nav className="x-工作台页签">
        {(['运行记录', '定时', '炼神', '搜索', '消息'] as 页[]).map((项) => (
          <button key={项} type="button" data-选={页 === 项 ? '是' : '否'} onClick={() => 设页(项)}>
            {项}
            {项 === '消息' ? ` · ${消息们.length}` : ''}
          </button>
        ))}
        <button type="button" className="x-工作台刷新" onClick={() => void 刷新()}>刷新</button>
      </nav>
      {提示 ? <div className="x-工作台提示">{提示}</div> : null}

      {页 === '运行记录' ? <任务运行页 on变更={() => void 刷新()} /> : null}
      {页 === '定时' ? 属性.定时页 : null}
      {页 === '炼神' ? 属性.炼神页 : null}

      {页 === '搜索' ? (
        <>
          <div className="x-工作台搜索行">
            <input
              value={关键词}
              placeholder="搜索会话、任务、知识库与记忆"
              onChange={(事件) => 设关键词(事件.target.value)}
              onKeyDown={(事件) => { if (事件.key === 'Enter') void 搜索() }}
            />
            <button type="button" className="x-按钮" disabled={搜索中} onClick={() => void 搜索()}>
              {搜索中 ? '搜索中…' : '搜索'}
            </button>
          </div>
          {!已搜索 ? (
            <div className="x-工作台空">输入关键词后回车；会同时查会话、任务、知识库和长期记忆。</div>
          ) : (
            <div className="x-工作台搜索结果">
              <section>
                <h3>会话 · {会话们.length}</h3>
                {会话们.length === 0 ? <div className="x-小字">没有匹配会话</div> : 会话们.map((项) => (
                  <button key={项.id} type="button" className="x-工作台结果行" onClick={() => 属性.on打开会话(项.id)}>
                    <span>{项.title || '未命名'}</span>
                    <span className="x-小字">{时间(项.updatedAt)}</span>
                  </button>
                ))}
              </section>
              <section>
                <h3>任务 · {任务们.filter((项) => `${项.goal}${项.summary}${项.conversationTitle}`.includes(关键词.trim())).length}</h3>
                {任务们.filter((项) => `${项.goal}${项.summary}${项.conversationTitle}`.includes(关键词.trim())).map((项) => (
                  <button key={项.id} type="button" className="x-工作台结果行" onClick={() => 属性.on打开会话(项.conversationId)}>
                    <span>{项.conversationTitle || '未命名'} · {项.status}</span>
                    <span className="x-小字">{项.goal.slice(0, 80)}</span>
                  </button>
                ))}
              </section>
              <section>
                <h3>知识库 · {知识.length}</h3>
                {知识.length === 0 ? <div className="x-小字">没有匹配片段</div> : 知识.map((项, 序) => (
                  <div key={`${项.title}_${序}`} className="x-工作台知识">
                    <span className="x-工作台产物名">{项.title}</span>
                    <p>{项.content.slice(0, 220)}</p>
                  </div>
                ))}
              </section>
              <section>
                <h3>记忆 · {记忆.length}</h3>
                {记忆.length === 0 ? <div className="x-小字">没有匹配记忆</div> : 记忆.map((项) => (
                  <div key={项.id} className="x-工作台知识">
                    <span className="x-工作台产物名">{项.category || '记忆'}</span>
                    <p>{项.content}</p>
                  </div>
                ))}
              </section>
            </div>
          )}
        </>
      ) : null}

      {页 === '消息' ? (
        <>
          <div className="x-工作台筛选"><span className="x-小字">失败任务、已停止任务与到期提醒；个人本机单用户，不做团队消息。</span></div>
          {消息们.length === 0 ? (
            <div className="x-工作台空">没有待处理消息。任务完成与失败会在这里汇总。</div>
          ) : (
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
                    <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.on打开会话(项.会话id!)}>打开对话</button>
                  ) : null}
                  {项.任务id ? (
                    <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                      const 结果 = await 桥.任务.重试(项.任务id!)
                      设提示(结果.message || (结果.ok ? '已重新发送' : '重试失败'))
                      void 刷新()
                    }}>重试</button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </>
      ) : null}
    </section>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { 桥 } from '../接口/桥接'
import type { 任务运行记录, 任务产物总览项, 会话, 记忆条目, 知识片段, 提醒条目, 文件预览结果 } from '../../共享/类型'

type 页 = '任务' | '产物' | '搜索' | '消息'

const 状态顺序 = ['运行中', '失败', '已停止', '成功']

function 时间(值: number): string {
  if (!值) return '—'
  const 日 = new Date(值)
  const 两 = (数: number) => String(数).padStart(2, '0')
  return `${两(日.getMonth() + 1)}-${两(日.getDate())} ${两(日.getHours())}:${两(日.getMinutes())}`
}

function 大小(值: number): string {
  if (!值) return ''
  if (值 < 1024) return `${值} B`
  if (值 < 1024 * 1024) return `${(值 / 1024).toFixed(1)} KB`
  return `${(值 / 1024 / 1024).toFixed(1)} MB`
}

export function 工作台面(属性: { on打开会话: (会话id: string) => void }) {
  const [页, 设页] = useState<页>('任务')
  const [任务们, 设任务们] = useState<任务运行记录[]>([])
  const [产物们, 设产物们] = useState<任务产物总览项[]>([])
  const [会话们, 设会话们] = useState<会话[]>([])
  const [知识, 设知识] = useState<知识片段[]>([])
  const [记忆, 设记忆] = useState<记忆条目[]>([])
  const [提醒, 设提醒] = useState<提醒条目[]>([])
  const [关键词, 设关键词] = useState('')
  const [搜索中, 设搜索中] = useState(false)
  const [已搜索, 设已搜索] = useState(false)
  const [状态筛, 设状态筛] = useState('全部')
  const [任务词, 设任务词] = useState('')
  const [预览, 设预览] = useState<文件预览结果 | null>(null)
  const [预览开, 设预览开] = useState(false)
  const [预览路径, 设预览路径] = useState('')
  const [提示, 设提示] = useState('')
  const [载入, 设载入] = useState(true)

  const 刷新 = async () => {
    try {
      const [任务列表, 产物列表, 会列表, 提醒列表] = await Promise.all([
        桥.任务.列表(80),
        桥.任务.产物总览(200),
        桥.会话.列表(),
        桥.提醒.列表()
      ])
      设任务们(任务列表)
      设产物们(产物列表)
      设会话们(会列表)
      设提醒(提醒列表)
    } catch (错误) {
      设提示(String(错误 instanceof Error ? 错误.message : 错误))
    } finally {
      设载入(false)
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  const 所有产物 = 产物们

  const 过滤任务 = useMemo(() => {
    const 词 = 任务词.trim().toLowerCase()
    const 按态 = 状态筛 === '全部' ? 任务们 : 任务们.filter((项) => 项.status === 状态筛)
    if (!词) return 按态
    return 按态.filter((项) => `${项.conversationTitle}${项.goal}${项.summary}${项.model}`.toLowerCase().includes(词))
  }, [任务们, 状态筛, 任务词])

  const 打开预览 = async (路径: string) => {
    设预览路径(路径)
    设预览开(true)
    设预览({ 成功: false, 类型: '不支持', 说明: '正在读取…' })
    try {
      设预览(await 桥.系统.读取预览(路径))
    } catch (错误) {
      设预览({ 成功: false, 类型: '不支持', 说明: String(错误 instanceof Error ? 错误.message : 错误) })
    }
  }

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

  const 无产物 = 所有产物.length === 0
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
          <h1>工作台</h1>
          <p>任务、产物、搜索与消息在一个地方收口；任务是一级对象，不再只是对话的副产物。</p>
        </div>
        <div className="x-工作台统计">
          <span><b>{任务们.length}</b> 任务</span>
          <span><b>{所有产物.length}</b> 产物</span>
          <span><b>{消息们.length}</b> 待处理</span>
        </div>
      </header>
      <nav className="x-工作台页签">
        {(['任务', '产物', '搜索', '消息'] as 页[]).map((项) => (
          <button key={项} type="button" data-选={页 === 项 ? '是' : '否'} onClick={() => 设页(项)}>
            {项}
            {项 === '产物' ? ` · ${所有产物.length}` : 项 === '消息' ? ` · ${消息们.length}` : ''}
          </button>
        ))}
        <button type="button" className="x-工作台刷新" onClick={() => void 刷新()}>刷新</button>
      </nav>
      {提示 ? <div className="x-工作台提示">{提示}</div> : null}

      {页 === '任务' ? (
        <>
          <div className="x-工作台筛选">
            {['全部', ...状态顺序].map((项) => (
              <button key={项} type="button" data-选={状态筛 === 项 ? '是' : '否'} onClick={() => 设状态筛(项)}>
                {项}
              </button>
            ))}
            <span className="x-小字">共 {过滤任务.length} 条</span>
            <input
              className="x-工作台任务搜"
              value={任务词}
              onChange={(事件) => 设任务词(事件.target.value)}
              placeholder="搜索任务标题、目标、模型"
            />
          </div>
          {载入 ? <div className="x-工作台空">正在读取任务…</div> : 过滤任务.length === 0 ? (
            <div className="x-工作台空">这个筛选下没有任务。回到对话发一条任务，或换一个状态。</div>
          ) : (
            <div className="x-工作台任务列">
              {过滤任务.map((任务) => (
                <article key={任务.id} className="x-工作台任务" data-态={任务.status}>
                  <div className="x-工作台任务头">
                    <span className="x-工作台态" data-态={任务.status}>{任务.status}</span>
                    <span className="x-工作台任务题">{任务.conversationTitle || '未命名任务'}</span>
                    <span className="x-小字">{时间(任务.startedAt)}</span>
                  </div>
                  <p className="x-工作台目标">{任务.goal || 任务.summary || '没有记录目标'}</p>
                  <div className="x-工作台任务脚">
                    <span className="x-小字">{任务.stepsCount} 步 · 失败 {任务.failedSteps} · 产物 {任务.artifactsCount} · {任务.model || '默认模型'}</span>
                    <div className="x-工作台任务钮">
                      <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.on打开会话(任务.conversationId)}>打开对话</button>
                      {任务.status === '失败' ? (
                        <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                          const 结果 = await 桥.任务.重试(任务.id)
                          设提示(结果.message || (结果.ok ? '已重新发送' : '重试失败'))
                          void 刷新()
                        }}>重试</button>
                      ) : null}
                      {任务.status === '已停止' ? (
                        <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                          const 结果 = await 桥.任务.继续(任务.id)
                          设提示(结果.message || (结果.ok ? '已继续' : '继续失败'))
                          void 刷新()
                        }}>继续</button>
                      ) : null}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : null}

      {页 === '产物' ? (
        <>
          <div className="x-工作台筛选">
            <span className="x-小字">按时间倒序；图片、PDF、文本可内联预览，其他类型用系统程序打开。</span>
          </div>
          {无产物 ? (
            <div className="x-工作台空">还没有任务产物。工具写出文件后，会按任务归档到这里。</div>
          ) : (
            <div className="x-工作台产物列">
              {所有产物.map((项) => (
                <div key={`${项.runId}_${项.id}`} className="x-工作台产物">
                  <div className="x-工作台产物图标">{项.kind.slice(0, 4) || '文件'}</div>
                  <div className="x-工作台产物文">
                    <span className="x-工作台产物名" title={项.path}>{项.path.split(/[\\/]/).pop() || 项.path}</span>
                    <span className="x-小字">{项.conversationTitle || '未命名任务'} · {时间(项.createdAt)} {项.size ? `· ${大小(项.size)}` : ''}</span>
                    <span className="x-小字 x-工作台路径" title={项.path}>{项.path}</span>
                  </div>
                  {项.path ? (
                    <div className="x-工作台任务钮">
                      <button type="button" className="x-按钮 x-小钮" onClick={() => void 打开预览(项.path)}>预览</button>
                      <button type="button" className="x-按钮 x-小钮" onClick={() => void 桥.系统.打开路径(项.path)}>打开</button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </>
      ) : null}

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
                <h3>任务 · {过滤任务.filter((项) => `${项.goal}${项.summary}${项.conversationTitle}`.includes(关键词.trim())).length}</h3>
                {过滤任务.filter((项) => `${项.goal}${项.summary}${项.conversationTitle}`.includes(关键词.trim())).map((项) => (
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
      <预览面板
        开={预览开}
        数据={预览}
        on关闭={() => 设预览开(false)}
        on系统打开={() => { if (预览路径) void 桥.系统.打开路径(预览路径) }}
      />
    </section>
  )
}

function 预览文字(值: 文件预览结果 | null): string {
  if (!值) return ''
  if (值.说明) return 值.说明
  if (值.类型 === '文本' || 值.类型 === 'Word') return 值.文本 || ''
  if (值.类型 === '幻灯片') return (值.幻灯片 || []).map((页) => `第 ${页.页码} 页\n${页.文本}`).join('\n\n')
  return ''
}

export function 预览面板(属性: { 开: boolean; 数据: 文件预览结果 | null; on关闭: () => void; on系统打开: () => void }) {
  const [页图, 设页图] = useState<string[]>([])
  const [页错, 设页错] = useState('')
  const 值 = 属性.数据
  useEffect(() => {
    let 取消 = false
    设页图([])
    设页错('')
    if (!属性.开 || !值?.成功 || 值.类型 !== 'PDF' || !值.数据) return
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
        const 原始 = 值.数据!.split(',')[1] || ''
        const 二进制 = atob(原始)
        const 字节 = new Uint8Array(二进制.length)
        for (let 序 = 0; 序 < 二进制.length; 序++) 字节[序] = 二进制.charCodeAt(序)
        const 文档 = await pdfjs.getDocument({ data: 字节 }).promise
        const 张数 = Math.min(文档.numPages, 20)
        const 结果: string[] = []
        for (let 页 = 1; 页 <= 张数; 页++) {
          const 单页 = await 文档.getPage(页)
          const 视口 = 单页.getViewport({ scale: 1.6 })
          const 画布 = document.createElement('canvas')
          画布.width = Math.floor(视口.width)
          画布.height = Math.floor(视口.height)
          const 上下文 = 画布.getContext('2d')
          if (!上下文) continue
          await 单页.render({ canvasContext: 上下文, viewport: 视口 }).promise
          结果.push(画布.toDataURL('image/png'))
        }
        if (!取消) 设页图(结果)
      } catch (错) {
        if (!取消) 设页错(`PDF 渲染失败：${错 instanceof Error ? 错.message : String(错)}`)
      }
    })()
    return () => { 取消 = true }
  }, [属性.开, 值])
  if (!属性.开) return null
  return (
    <div className="x-预览遮罩" onClick={属性.on关闭}>
      <div className="x-预览窗" onClick={(事件) => 事件.stopPropagation()}>
        <header className="x-预览头">
          <div>
            <h3>{值?.名称 || '产物预览'}</h3>
            <span className="x-小字">{值?.类型 || '读取中'}{值?.大小 ? ` · ${大小(值.大小)}` : ''}</span>
          </div>
          <div className="x-工作台任务钮">
            <button type="button" className="x-按钮 x-小钮" onClick={属性.on系统打开}>系统打开</button>
            <button type="button" className="x-按钮 x-小钮" onClick={属性.on关闭}>关闭</button>
          </div>
        </header>
        <div className="x-预览体">
          {值?.成功 && 值.类型 === '图片' && 值.数据 ? (
            <img className="x-预览图" src={值.数据} alt={值.名称 || '任务产物'} />
          ) : null}
          {值?.成功 && 值.类型 === 'PDF' ? (
            <div className="x-预览-pdf页">
              {页图.length > 0 ? 页图.map((图, 序) => (
                <img key={序} className="x-预览图" src={图} alt={`第 ${序 + 1} 页`} />
              )) : 页错 ? <div className="x-工作台空">{页错}</div> : <div className="x-工作台空">正在渲染 PDF…</div>}
            </div>
          ) : null}
          {值?.成功 && (值.类型 === '文本' || 值.类型 === 'Word' || 值.类型 === '幻灯片') ? <pre className="x-预览文本">{预览文字(值)}</pre> : null}
          {值?.成功 && 值.类型 === '表格' && 值.表格 ? (
            <div className="x-预览表格包">
              <div className="x-小字">{值.说明 || `工作表「${值.工作表 || 'Sheet1'}」`}</div>
              <div className="x-预览表格滚动">
                <table className="x-预览表格">
                  <tbody>
                    {值.表格.map((行, 行号) => (
                      <tr key={行号}>
                        {行.map((单元, 列号) => (
                          <td key={列号}>{单元}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
          {!值?.成功 && 值?.类型 !== '文本' ? <div className="x-工作台空">{值?.说明 || '无法预览'}</div> : null}
        </div>
      </div>
    </div>
  )
}

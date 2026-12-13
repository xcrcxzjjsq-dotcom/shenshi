import { useCallback, useEffect, useMemo, useState } from 'react'
import type { 专家个性信息, 专家团信息, 专家团运行记录 } from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'
import { 加载失败, 载入占位 } from './状态块'
import { 专家团面 } from './专家团页'
import { 画布 } from './画布'
import { 页面路径条 } from './页面路径条'

export type Agents页签 = '角色' | '团队' | '运行' | '工作流'

const 页签们: Agents页签[] = ['角色', '团队', '运行', '工作流']

function 时间(值: number): string {
  if (!值) return '—'
  const 日 = new Date(值)
  const 两 = (数: number) => String(数).padStart(2, '0')
  return `${两(日.getMonth() + 1)}-${两(日.getDate())} ${两(日.getHours())}:${两(日.getMinutes())}`
}

function 耗时(记录: 专家团运行记录): string {
  const 毫秒 = Math.max(0, 记录.结束时间 - 记录.开始时间)
  if (!记录.开始时间) return '—'
  return 毫秒 < 1000 ? `${毫秒}ms` : `${(毫秒 / 1000).toFixed(1)}s`
}

function 数字(值?: number): string {
  if (!值) return '0'
  return 值.toLocaleString('zh-CN')
}

function 来源文(值?: string): string {
  if (值 === '市场') return '市场'
  if (值 === '资源站') return '资源站'
  if (值 === '内置') return '内置'
  return '本地'
}

function 角色首字(名: string): string {
  const 文 = String(名 || '').trim()
  return 文 ? 文.slice(0, 1) : 'A'
}

export function Agents页(属性: {
  初始页签?: Agents页签
  页签键?: number
  初始词?: string
  on打开会话: (会话id: string) => void
  on打开能力: (词?: string) => void
  on打开工作台: () => void
  on打开维护: () => void
}) {
  const [页签, 设页签] = useState<Agents页签>(属性.初始页签 || '角色')
  const [角色们, 设角色们] = useState<专家个性信息[]>([])
  const [团队们, 设团队们] = useState<专家团信息[]>([])
  const [运行们, 设运行们] = useState<专家团运行记录[]>([])
  const [角色词, 设角色词] = useState(属性.初始词 || '')
  const [运行筛, 设运行筛] = useState<'全部' | '完成' | '异常'>('全部')
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const [刷新中, 设刷新中] = useState(false)
  const [刷新键, 设刷新键] = useState(0)

  useEffect(() => {
    if (!属性.页签键 && !属性.初始页签) return
    设页签(属性.初始页签 || '角色')
    if (属性.页签键) 设角色词(属性.初始词 || '')
  }, [属性.页签键, 属性.初始页签, 属性.初始词])

  const 读取 = useCallback(async () => {
    设刷新中(true)
    设载入错误('')
    try {
      const [角色列表, 团队列表, 运行列表] = await Promise.all([
        桥.专家个性.列表(),
        桥.专家团.列表(),
        桥.专家团.运行记录()
      ])
      设角色们(角色列表.filter((项) => 项.类型 === '专家'))
      设团队们(团队列表)
      设运行们(运行列表)
    } catch (错误) {
      设载入错误(错误文本(错误))
    } finally {
      设载入(false)
      设刷新中(false)
    }
  }, [])

  useEffect(() => {
    void 读取()
  }, [读取])

  const 角色过滤 = useMemo(() => {
    const 键 = 角色词.trim().toLowerCase()
    if (!键) return 角色们
    return 角色们.filter((项) => `${项.名称}${项.描述}${项.标签}`.toLowerCase().includes(键))
  }, [角色们, 角色词])

  const 运行过滤 = useMemo(() => {
    if (运行筛 === '全部') return 运行们
    if (运行筛 === '完成') return 运行们.filter((项) => 项.状态 === '完成')
    return 运行们.filter((项) => 项.状态 !== '完成')
  }, [运行们, 运行筛])

  const 异常数 = 运行们.filter((项) => 项.状态 !== '完成').length

  const 刷新 = () => {
    设刷新键((旧) => 旧 + 1)
    void 读取()
  }

  return (
    <section className="x-Agents页" aria-label="Agents">
      <header className="x-Agents头">
        <div className="x-Agents头文">
          <页面路径条
            标签="Agents 路径"
            段们={[
              { 名: 'Agents', 当前: 页签 === '角色', 去: 页签 === '角色' ? undefined : () => 设页签('角色') },
              { 名: 页签, 当前: true }
            ]}
          />
          <h1>Agents</h1>
          <p>角色、团队、运行和工作流放在一处；团队仍可在能力里安装、导入和管理。</p>
        </div>
        <div className="x-Agents头右">
          <div className="x-Agents计数" aria-label="Agent 统计" data-隐={页签 === '团队' || 页签 === '工作流' ? '是' : '否'}>
            <span><b>{角色们.length}</b> 角色</span>
            <span><b>{团队们.length}</b> 团队</span>
            <span data-警={异常数 > 0 ? '是' : '否'}><b>{异常数}</b> 异常</span>
          </div>
          <div className="x-Agents头钮">
            <button type="button" className="x-Agents次钮" onClick={属性.on打开维护}>维护</button>
            <button type="button" className="x-Agents次钮" disabled={刷新中} aria-busy={刷新中} onClick={刷新}>
              {刷新中 ? '刷新中…' : '刷新'}
            </button>
          </div>
        </div>
      </header>

      <nav className="x-Agents签" role="tablist" aria-label="Agents 分区">
        {页签们.map((项) => (
          <button
            key={项}
            type="button"
            role="tab"
            aria-selected={页签 === 项}
            data-选={页签 === 项 ? '是' : '否'}
            onClick={() => 设页签(项)}
          >
            {项}
            {项 === '角色' ? <i>{角色们.length}</i> : null}
            {项 === '团队' ? <i>{团队们.length}</i> : null}
            {项 === '运行' ? <i>{运行们.length}</i> : null}
          </button>
        ))}
      </nav>

      <div className="x-Agents体">
        {页签 === '团队' ? (
          <div className="x-Agents嵌">
            <专家团面 嵌入 on打开会话={属性.on打开会话} 刷新信号={刷新键} />
          </div>
        ) : 页签 === '工作流' ? (
          <div className="x-Agents嵌 x-Agents工作流">
            <画布 嵌入 on关闭={() => 设页签('团队')} />
          </div>
        ) : 载入 && !载入错误 ? (
          <载入占位 标题="正在读取 Agents…" 说明="角色、团队和运行记录会一起回来。" />
        ) : 载入错误 ? (
          <加载失败 标题="Agents 读取失败" 详情={载入错误} 重试={刷新} 重试中={刷新中} />
        ) : 页签 === '角色' ? (
          <div className="x-Agents角色区">
            <div className="x-Agents工具条">
              <label className="x-Agents搜">
                <span aria-hidden="true">⌕</span>
                <input value={角色词} onChange={(事件) => 设角色词(事件.target.value)} placeholder="搜索角色名称、标签或说明" />
              </label>
              <button type="button" className="x-Agents次钮" onClick={() => 属性.on打开能力('')}>在能力里添加</button>
            </div>
            {角色过滤.length === 0 ? (
              <div className="x-Agents空">
                <strong>{角色词 ? '没有匹配的角色' : '还没有 Agent 角色'}</strong>
                <span>{角色词 ? '换一个关键词，或到能力里查看全部 Agent。' : '到能力里安装、导入或新建 Agent 角色；启用后会进入对话的可用角色。'}</span>
                <button type="button" className="x-Agents主钮" onClick={() => 属性.on打开能力(角色词)}>打开能力</button>
              </div>
            ) : (
              <div className="x-Agents角色列">
                {角色过滤.map((项) => (
                  <article key={项.id} className="x-Agents角色" data-停={项.启用 ? '否' : '是'}>
                    <span className="x-Agents角色标" aria-hidden="true">{角色首字(项.名称)}</span>
                    <div className="x-Agents角色文">
                      <div className="x-Agents角色题">
                        <strong>{项.名称}</strong>
                        <span data-态={项.启用 ? '启用' : '停用'}>{项.启用 ? '启用' : '停用'}</span>
                      </div>
                      <p>{项.描述 || '没有填写说明；提示词和标签仍在能力里管理。'}</p>
                      <span className="x-Agents角色注">{项.标签 || '未分类'} · {来源文(项.来源)}</span>
                    </div>
                    <button type="button" className="x-Agents次钮" onClick={() => 属性.on打开能力(项.名称)}>管理</button>
                  </article>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="x-Agents运行区">
            <div className="x-Agents工具条">
              <div className="x-Agents分段" role="group" aria-label="运行状态筛选">
                {(['全部', '完成', '异常'] as const).map((项) => (
                  <button key={项} type="button" data-选={运行筛 === 项 ? '是' : '否'} onClick={() => 设运行筛(项)}>{项}</button>
                ))}
              </div>
              <button type="button" className="x-Agents次钮" onClick={属性.on打开工作台}>查看运行记录</button>
            </div>
            {运行过滤.length === 0 ? (
              <div className="x-Agents空">
                <strong>{运行们.length ? '这个筛选下没有运行' : '还没有 Agent 运行'}</strong>
                <span>{运行们.length ? '切回「全部」查看其它状态。' : '从团队页发起一轮，运行结果会回到这里；子 Agent 的运行树在后续版本接入。'}</span>
                <button type="button" className="x-Agents主钮" onClick={() => 设页签('团队')}>去团队</button>
              </div>
            ) : (
              <div className="x-Agents运行列">
                {运行过滤.map((项) => (
                  <article key={项.id} className="x-Agents运行" data-态={项.状态}>
                    <span className="x-Agents运行点" aria-hidden="true" />
                    <div className="x-Agents运行文">
                      <div className="x-Agents运行题">
                        <strong>{项.团队名称 || '未命名团队'}</strong>
                        <span data-态={项.状态}>{项.状态}</span>
                      </div>
                      <span>{时间(项.开始时间)} · {耗时(项)} · {项.参与者.length} 位参与者{项.token用量 ? ` · ${数字(项.token用量)} tokens` : ''}</span>
                      {项.说明 ? <p>{项.说明}</p> : null}
                    </div>
                    <button type="button" className="x-Agents次钮" disabled={!项.会话id} onClick={() => 属性.on打开会话(项.会话id)}>打开任务</button>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

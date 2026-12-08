/**
 * 认知驾驶舱：任务不是黑盒，用户能直接看到“结论—证据—验证—上下文—记忆”的闭环。
 *
 * 所有数据来自主进程认知账本；页面不生成假数据，也不把模型自述当证据。
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { 桥 } from '../接口/桥接'
import type {
  任务运行记录,
  认知驾驶舱,
  认知任务卡片,
  认知证据,
  认知验证结果,
  上下文收据,
  认知记忆
} from '../../共享/类型'
import { 错误文本 } from './反馈'
import { 加载失败, 载入占位 } from './状态块'

function 时间(值: number): string {
  if (!值) return '—'
  const 日 = new Date(值)
  const 两 = (数: number) => String(数).padStart(2, '0')
  return `${两(日.getMonth() + 1)}-${两(日.getDate())} ${两(日.getHours())}:${两(日.getMinutes())}`
}

function 百分比(值: number): string {
  return `${Math.max(0, Math.min(100, Math.round(值)))}%`
}

function 任务态(状态: string): '成' | '败' | '停' | '行' {
  if (状态 === '成功' || 状态 === '已完成') return '成'
  if (状态 === '失败') return '败'
  if (状态 === '已停止' || 状态 === '已中断') return '停'
  return '行'
}

function 验证色(通过: boolean): string {
  return 通过 ? '成' : '败'
}

function 阶段文本(阶段: string): string {
  return ({
    规划: '规划',
    执行: '执行',
    反思: '反思',
    验证: '验证',
    交付: '交付'
  } as Record<string, string>)[阶段] || 阶段
}

function 记忆类型色(类型: string): string {
  return ({
    偏好: '蓝',
    事实: '青',
    决策: '紫',
    流程: '绿',
    教训: '橙'
  } as Record<string, string>)[类型] || '灰'
}

function 指标(属性: { 标题: string; 值: string; 说明: string; 态?: string }) {
  return (
    <div className="x-认知指标" data-态={属性.态 || '普通'}>
      <span className="x-认知指标名">{属性.标题}</span>
      <strong className="x-认知指标值">{属性.值}</strong>
      <span className="x-认知指标注">{属性.说明}</span>
    </div>
  )
}

function 轨迹(属性: { 任务: 认知任务卡片 }) {
  const 阶段们 = 属性.任务.phases
  if (阶段们.length === 0) {
    return <div className="x-认知轨迹 x-认知轨迹空"><span>暂无阶段事件</span></div>
  }
  return (
    <div className="x-认知轨迹" aria-label="认知阶段">
      {阶段们.slice(-5).map((项) => (
        <span key={项.id} className="x-认知阶段" data-态={项.状态} title={项.说明 || 阶段文本(项.阶段)}>
          <i aria-hidden="true" />
          {阶段文本(项.阶段)}
        </span>
      ))}
    </div>
  )
}

function 任务卡(属性: { 任务: 认知任务卡片; 选中: boolean; 点选: () => void }) {
  const 验 = 属性.任务.verification
  const 态 = 任务态(属性.任务.status)
  return (
    <button
      type="button"
      className="x-认知任务"
      data-选={属性.选中 ? '是' : '否'}
      data-态={态}
      onClick={属性.点选}
    >
      <div className="x-认知任务头">
        <span className="x-认知状态" data-态={态}>{属性.任务.status || '运行中'}</span>
        <span className="x-认知复杂度" data-级={属性.任务.complexity}>{属性.任务.complexity}</span>
        <time>{时间(属性.任务.startedAt)}</time>
      </div>
      <strong className="x-认知任务题目">{属性.任务.goal || '未命名任务'}</strong>
      <div className="x-认知任务元">
        <span>{属性.任务.conversationTitle || '未命名会话'}</span>
        <span>证据 {属性.任务.evidenceCount}</span>
        <span>收据 {属性.任务.receiptCount}</span>
        {验 ? <span data-验={验证色(验.通过)}>验证 {验.分数}</span> : <span data-验="无">未验证</span>}
      </div>
      <轨迹 任务={属性.任务} />
    </button>
  )
}

function 验证块(属性: { 验证: 认知验证结果 | null }) {
  const 验 = 属性.验证
  if (!验) {
    return <div className="x-认知空块">这次任务还没有验证记录。开启「自动验证」后，交付前会生成。</div>
  }
  return (
    <div className="x-认知验证" data-通过={验.通过 ? '是' : '否'}>
      <div className="x-认知验证头">
        <span className="x-认知分数">{验.分数}</span>
        <div>
          <strong>{验.通过 ? '验证通过' : '验证未通过'}</strong>
          <p>{验.说明}</p>
        </div>
        <span className="x-认知证据数">{验.证据数} 条证据</span>
      </div>
      <ul className="x-认知检查">
        {验.检查.map((项) => (
          <li key={项.名称} data-通过={项.通过 ? '是' : '否'} data-必达={项.必达 ? '是' : '否'}>
            <i aria-hidden="true">{项.通过 ? '✓' : '×'}</i>
            <span>{项.名称}</span>
            <em>{项.必达 ? '必达' : '提示'}</em>
            <small>{项.说明}</small>
          </li>
        ))}
      </ul>
    </div>
  )
}

function 证据块(属性: { 证据: 认知证据[] }) {
  if (属性.证据.length === 0) {
    return <div className="x-认知空块">还没有证据。执行工具、写文件或产物登记后，证据会出现在这里。</div>
  }
  return (
    <div className="x-认知证据列">
      {属性.证据.slice(-12).reverse().map((项) => (
        <article key={项.id} className="x-认知证据" data-成功={项.成功 ? '是' : '否'}>
          <div className="x-认知证据头">
            <span className="x-认知证据型">{项.类型}</span>
            <strong>{项.来源}</strong>
            <time>{时间(项.创建时间)}</time>
          </div>
          <p>{项.摘要 || '无摘要'}</p>
          {项.引用 ? <code>{项.引用}</code> : null}
        </article>
      ))}
    </div>
  )
}

function 收据块(属性: { 收据: 上下文收据[] }) {
  const 最新 = 属性.收据[0]
  if (!最新) {
    return <div className="x-认知空块">还没有上下文收据。下一次模型调用会记录系统提示段落与估算 token。</div>
  }
  const 最大 = Math.max(1, ...最新.段落.map((项) => 项.估算token))
  return (
    <div className="x-认知收据">
      <div className="x-认知收据头">
        <span>第 {最新.step + 1} 步 · {最新.消息数} 条消息</span>
        <strong>{最新.估算token.toLocaleString()} tokens（估算）</strong>
      </div>
      <div className="x-认知段列">
        {最新.段落.map((项) => (
          <div key={`${项.名称}-${项.字符数}`} className="x-认知段">
            <span>{项.名称}</span>
            <div className="x-认知段条">
              <i style={{ width: `${Math.max(2, (项.估算token / 最大) * 100)}%` }} />
            </div>
            <em>{项.估算token.toLocaleString()}</em>
          </div>
        ))}
      </div>
      <p className="x-认知注">收据和构建系统提示同源；不包含被省略的较早消息正文。</p>
    </div>
  )
}

function 记忆行(属性: { 项: 认知记忆; 停用: (项: 认知记忆) => void; 删除: (项: 认知记忆) => void }) {
  return (
    <article className="x-认知记忆" data-停={属性.项.已停用 ? '是' : '否'}>
      <div className="x-认知记忆头">
        <span className="x-认知记忆型" data-色={记忆类型色(属性.项.类型)}>{属性.项.类型}</span>
        <strong>{属性.项.标题}</strong>
        <em>{属性.项.重要度}</em>
      </div>
      <p>{属性.项.摘要}</p>
      <div className="x-认知记忆脚">
        <span>{属性.项.标签.slice(0, 3).join(' · ') || '无标签'}</span>
        <span>{属性.项.命中次数} 次命中</span>
        <button type="button" className="x-小钮" onClick={() => 属性.停用(属性.项)}>
          {属性.项.已停用 ? '启用' : '停用'}
        </button>
        <button type="button" className="x-小钮" onClick={() => 属性.删除(属性.项)}>删除</button>
      </div>
    </article>
  )
}

export function 认知驾驶舱页() {
  const 活 = useRef(true)
  const 号 = useRef(0)
  const [数据, 设数据] = useState<认知驾驶舱 | null>(null)
  const [载入, 设载入] = useState(true)
  const [刷新中, 设刷新中] = useState(false)
  const [错误, 设错误] = useState('')
  const [选中, 设选中] = useState('')
  const [详情, 设详情] = useState<任务运行记录 | null>(null)
  const [详情中, 设详情中] = useState(false)
  const [记忆开, 设记忆开] = useState(false)
  const [记忆标, 设记忆标] = useState('')
  const [记忆摘, 设记忆摘] = useState('')
  const [记忆类, 设记忆类] = useState<'事实' | '偏好' | '流程' | '决策' | '教训'>('事实')
  const [记忆重, 设记忆重] = useState(65)
  const [存记忆中, 设存记忆中] = useState(false)

  const 刷新 = async (静默 = false) => {
    const 序 = ++号.current
    if (!静默) 设刷新中(true)
    设错误('')
    try {
      const 结果 = await 桥.认知.驾驶舱(16)
      if (!活.current || 序 !== 号.current) return
      设数据(结果)
      if (!选中 && 结果.最近任务[0]) 设选中(结果.最近任务[0].id)
    } catch (错) {
      if (!活.current || 序 !== 号.current) return
      设错误(错误文本(错))
    } finally {
      if (!活.current || 序 !== 号.current) return
      设载入(false)
      设刷新中(false)
    }
  }

  useEffect(() => {
    活.current = true
    void 刷新()
    return () => {
      活.current = false
    }
  }, [])

  useEffect(() => {
    if (!选中) {
      设详情(null)
      return
    }
    let 有效 = true
    const 读 = async () => {
      设详情中(true)
      try {
        const 任务 = await 桥.认知.任务详情(选中)
        if (有效) 设详情(任务)
      } catch {
        if (有效) 设详情(null)
      } finally {
        if (有效) 设详情中(false)
      }
    }
    void 读()
    return () => {
      有效 = false
    }
  }, [选中])

  const 概览 = 数据?.概览
  const 当前卡 = useMemo(() => 数据?.最近任务.find((项) => 项.id === 选中) || null, [数据, 选中])

  const 停用记忆 = async (项: 认知记忆) => {
    try {
      await 桥.认知.停用记忆(项.id, !项.已停用)
      await 刷新(true)
    } catch (错) {
      设错误(错误文本(错))
    }
  }
  const 删除记忆 = async (项: 认知记忆) => {
    try {
      await 桥.认知.删除记忆(项.id)
      await 刷新(true)
    } catch (错) {
      设错误(错误文本(错))
    }
  }

  const 提交记忆 = async (事件: FormEvent<HTMLFormElement>) => {
    事件.preventDefault()
    if (存记忆中) return
    const 标题 = 记忆标.trim()
    const 摘要 = 记忆摘.trim()
    if (!标题) {
      设错误('记忆标题不能为空')
      return
    }
    if (摘要.length < 8) {
      设错误('记忆摘要至少 8 个字，写清可复用的边界')
      return
    }
    设存记忆中(true)
    设错误('')
    try {
      await 桥.认知.新增记忆({
        标题,
        摘要,
        类型: 记忆类,
        作用域: '项目',
        重要度: 记忆重
      })
      设记忆标('')
      设记忆摘('')
      设记忆类('事实')
      设记忆重(65)
      设记忆开(false)
      await 刷新(true)
    } catch (错) {
      设错误(错误文本(错))
    } finally {
      设存记忆中(false)
    }
  }

  if (载入 && !数据 && !错误) {
    return <载入占位 标题="正在装配认知驾驶舱…" 说明="读取任务、证据、验证、上下文收据与记忆。" />
  }
  if (错误 && !数据) {
    return <加载失败 标题="认知驾驶舱读取失败" 详情={错误} 重试={() => void 刷新()} 重试中={刷新中} />
  }

  return (
    <section className="x-认知">
      <header className="x-认知头">
        <div className="x-认知头右">
          <span className="x-认知模式" data-版本={数据?.schema.版本 || 0}>
            账本 v{数据?.schema.版本 || 0}
          </span>
          <button type="button" className="x-工作台刷新" disabled={刷新中} onClick={() => void 刷新()}>
            {刷新中 ? '刷新中…' : '刷新'}
          </button>
        </div>
      </header>

      {错误 ? <div className="x-认知错误" role="status">{错误}</div> : null}

      <div className="x-认知指标组">
        <指标 标题="任务" 值={String(概览?.任务数 || 0)} 说明={`合同 ${概览?.合同数 || 0} · 技能 ${概览?.技能数 || 0}`} />
        <指标 标题="验证通过率" 值={百分比(概览?.验证通过率 || 0)} 说明={`${概览?.验证通过数 || 0}/${概览?.验证总数 || 0} 次通过`} 态={概览?.验证通过率 && 概览.验证通过率 < 60 ? '警' : '成'} />
        <指标 标题="证据" 值={String(概览?.证据数 || 0)} 说明="工具结果、产物、回答" />
        <指标 标题="记忆" 值={String(概览?.记忆数 || 0)} 说明="可停用 · 可删除" />
        <指标 标题="上下文收据" 值={String(概览?.上下文收据数 || 0)} 说明="实际提示段落与 token" />
        <指标 标题="技能" 值={String(概览?.技能数 || 0)} 说明={`候选 ${概览?.候选数 || 0} · 影子 ${概览?.影子数 || 0}`} />
      </div>

      <div className="x-认知布局">
        <section className="x-认知任务列" aria-label="最近任务">
          <div className="x-认知列头">
            <strong>最近任务</strong>
            <span>按开始时间倒序</span>
          </div>
          {数据?.最近任务.length === 0 ? (
            <div className="x-认知空块">还没有任务。发一条会调用工具的请求后，这里会出现完整证据链。</div>
          ) : null}
          <div className="x-认知任务列表">
            {数据?.最近任务.map((项) => (
              <任务卡 key={项.id} 任务={项} 选中={项.id === 选中} 点选={() => 设选中(项.id)} />
            ))}
          </div>
        </section>

        <section className="x-认知详情" aria-label="任务认知详情">
          {!当前卡 ? (
            <div className="x-认知空块">从左侧选择一个任务，查看验证、证据、上下文收据与记忆。</div>
          ) : (
            <>
              <div className="x-认知详情头">
                <div>
                  <span className="x-认知眉">{当前卡.conversationTitle || '未命名会话'}</span>
                  <h3 title={当前卡.goal || '未命名任务'}>{当前卡.goal || '未命名任务'}</h3>
                </div>
                <div className="x-认知详情章">
                  <span data-态={任务态(当前卡.status)}>{当前卡.status}</span>
                  <span>{时间(当前卡.startedAt)}</span>
                  <span>{当前卡.complexity}</span>
                </div>
              </div>

              <div className="x-认知详情格">
                <div className="x-认知面板">
                  <div className="x-认知面板题"><strong>认知轨迹</strong><span>{当前卡.phases.length} 个阶段事件</span></div>
                  <轨迹 任务={当前卡} />
                  {当前卡.phases.length > 0 ? (
                    <ul className="x-认知阶段列">
                      {当前卡.phases.map((项) => (
                        <li key={项.id} data-态={项.状态}>
                          <span>{阶段文本(项.阶段)}</span>
                          <i aria-hidden="true" />
                          <small>{项.说明 || 项.状态}</small>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="x-认知空块">这条任务发生在阶段账本启用前，没有可追溯的阶段事件。</div>
                  )}
                </div>
                <div className="x-认知面板">
                  <div className="x-认知面板题"><strong>验证</strong><span>{详情中 ? '读取中…' : '确定性检查'}</span></div>
                  <验证块 验证={详情?.verification || null} />
                </div>
              </div>

              <div className="x-认知面板">
                <div className="x-认知面板题"><strong>证据链</strong><span>{详情?.evidence?.length || 0} 条</span></div>
                <证据块 证据={详情?.evidence || []} />
              </div>

              <div className="x-认知详情格">
                <div className="x-认知面板">
                  <div className="x-认知面板题"><strong>上下文收据</strong><span>{详情?.contextReceipts?.length || 0} 次</span></div>
                  <收据块 收据={详情?.contextReceipts || []} />
                </div>
                <div className="x-认知面板">
                  <div className="x-认知面板题"><strong>任务产出记忆</strong><span>{详情?.memories?.length || 0} 条</span></div>
                  {详情?.memories?.length ? (
                    <div className="x-认知记忆列">
                      {详情.memories.map((项) => <记忆行 key={项.id} 项={项} 停用={停用记忆} 删除={删除记忆} />)}
                    </div>
                  ) : (
                    <div className="x-认知空块">这个任务还没有产出记忆，或记忆已在设置中关闭。</div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>

        <aside className="x-认知侧" aria-label="记忆库">
          <div className="x-认知列头">
            <strong>记忆库</strong>
            <span>{数据?.记忆.length || 0} 条</span>
            <button type="button" className="x-小钮" onClick={() => 设记忆开((旧) => !旧)}>
              {记忆开 ? '收起' : '手动归档'}
            </button>
          </div>
          {记忆开 ? (
            <form className="x-认知新记忆" onSubmit={提交记忆}>
              <input
                className="x-认知新记忆题"
                value={记忆标}
                maxLength={80}
                placeholder="标题：一条可复用的事实或做法"
                aria-label="记忆标题"
                onChange={(事件) => 设记忆标(事件.target.value)}
              />
              <textarea
                className="x-认知新记忆摘"
                value={记忆摘}
                maxLength={800}
                rows={3}
                placeholder="摘要：适用范围、做法和边界；至少 8 个字"
                aria-label="记忆摘要"
                onChange={(事件) => 设记忆摘(事件.target.value)}
              />
              <div className="x-认知新记忆行">
                <select
                  className="x-认知新记忆选"
                  value={记忆类}
                  aria-label="记忆类型"
                  onChange={(事件) => 设记忆类(事件.target.value as typeof 记忆类)}
                >
                  <option value="事实">事实</option>
                  <option value="偏好">偏好</option>
                  <option value="流程">流程</option>
                  <option value="决策">决策</option>
                  <option value="教训">教训</option>
                </select>
                <label className="x-认知新记忆重">
                  重要度
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={记忆重}
                    onChange={(事件) => 设记忆重(Math.max(0, Math.min(100, Number(事件.target.value) || 0)))}
                  />
                </label>
              </div>
              <div className="x-认知新记忆脚">
                <small>标记为手动，不冒充模型自动提炼</small>
                <button type="submit" className="x-小钮 x-认知主钮" disabled={存记忆中}>
                  {存记忆中 ? '保存中…' : '保存'}
                </button>
                <button type="button" className="x-小钮" onClick={() => 设记忆开(false)}>取消</button>
              </div>
            </form>
          ) : null}
          {数据?.记忆.length === 0 ? (
            <div className="x-认知空块">还没有长期记忆。成功任务会自动提炼一条，也可以手动归档一条经过确认的事实。</div>
          ) : null}
          <div className="x-认知记忆列">
            {数据?.记忆.slice(0, 24).map((项) => (
              <记忆行 key={项.id} 项={项} 停用={停用记忆} 删除={删除记忆} />
            ))}
          </div>
        </aside>
      </div>
    </section>
  )
}

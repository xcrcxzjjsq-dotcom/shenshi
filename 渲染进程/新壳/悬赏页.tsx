import { useEffect, useMemo, useState } from 'react'
import type { 悬赏单, 编排运行, 修为档案 } from '../../共享/编排'
import type { 任务域任务, 任务域情报概览 } from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 设快速待发文本 } from './快速通道'
import { 复制到剪贴板, 取时间, 秒 } from './壳工具'
import { 错误文本 } from './反馈'
import { 页面路径条 } from './页面路径条'

type 任务域页 = '悬赏' | '修行' | '情报'

const 周目标 = 40

function 难度色(难度: 任务域任务['难度']): string {
  if (难度 === '高阶') return '#b4443a'
  if (难度 === '进阶') return '#a8731a'
  return '#3d7a52'
}

/**
 * 任务域：把「短板」变成可领的活。
 *
 * 三个工作区：
 *  - 悬赏：AI 自派自跑，人只验收，结算修为；
 *  - 修行：模板/情报生成的具体训练单，领了就开一条会话；
 *  - 情报：外部素材流水线，采进来再转成修行单。
 */
export function 悬赏面(属性?: { 嵌入?: boolean; on打开会话?: (会话id: string) => void }) {
  const [页, 设页] = useState<任务域页>('悬赏')
  const [单们, 设单们] = useState<悬赏单[]>([])
  const [运行们, 设运行们] = useState<编排运行[]>([])
  const [档案, 设档案] = useState<修为档案 | null>(null)
  const [自动, 设自动] = useState(false)
  const [派单中, 设派单中] = useState(false)
  const [展开, 设展开] = useState('')
  const [审批中, 设审批中] = useState('')
  const [驳回词, 设驳回词] = useState('')
  const [词, 设词] = useState('')
  const [排序, 设排序] = useState<'最新' | '赏格' | '状态'>('最新')
  const [筛态, 设筛态] = useState<'全部' | '待派单' | '执行中' | '待验收' | '已通过' | '已驳回' | '失败'>('全部')
  const [提示, 设提示] = useState('')

  const [修行们, 设修行们] = useState<任务域任务[]>([])
  const [领取中, 设领取中] = useState('')
  const [情报, 设情报] = useState<任务域情报概览 | null>(null)
  const [采集中, 设采集中] = useState(false)
  const [情报提示, 设情报提示] = useState('')

  const 刷新 = async () => {
    try {
      const [悬赏列表, 运行列表, 自动状态, 修为] = await Promise.all([
        window.编排.悬赏.列表(60),
        window.编排.运行.列表(30),
        window.编排.悬赏.自动派单(),
        window.编排.悬赏.档案()
      ])
      设单们(悬赏列表)
      设运行们(运行列表)
      设自动(Boolean(自动状态.开启))
      设档案(修为)
    } catch {
      /* 列表读取失败时保留旧数据，不打断页面 */
    }
  }

  const 刷新修行 = async () => {
    try {
      设修行们(await 桥.任务域.列表())
    } catch {
      /* 修行列表读取失败不影响悬赏 */
    }
  }

  const 刷新情报 = async () => {
    try {
      设情报((await 桥.任务域.情报()) as 任务域情报概览)
    } catch {
      /* 情报读取失败时保留旧快照 */
    }
  }

  useEffect(() => {
    void 刷新()
    void 刷新修行()
    void 刷新情报()
    const 停 = window.编排.事件(() => {
      void 刷新()
    })
    const 任务域更新 = () => {
      void 刷新()
      void 刷新修行()
      void 刷新情报()
    }
    window.addEventListener('神识:任务域更新', 任务域更新)
    return () => {
      停()
      window.removeEventListener('神识:任务域更新', 任务域更新)
    }
  }, [])

  const 派单 = async () => {
    if (派单中) return
    设派单中(true)
    设提示('正在派单：模型先挑短板，再跑自检闭环…')
    try {
      await window.编排.悬赏.派单()
      await 刷新()
      设提示('派单完成，去「待验收」看产物')
    } catch (错误) {
      设提示(`派单失败：${错误文本(错误)}`)
    } finally {
      设派单中(false)
    }
  }

  const 审批 = async (单: 悬赏单, 通过: boolean) => {
    if (审批中) return
    设审批中(单.id)
    try {
      await window.编排.悬赏.审批(单.id, 通过, 通过 ? '' : 驳回词)
      设驳回词('')
      设提示(通过 ? '已通过，修为已结算' : '已驳回，不计修为')
    } catch (错误) {
      设提示(`审批失败：${错误文本(错误)}`)
    } finally {
      设审批中('')
      // 刷新只是刷新：失败不算审批失败，刷新内部已静默兜底
      void 刷新()
    }
  }

  const 切自动 = async () => {
    try {
      const 结果 = await window.编排.悬赏.切换自动(!自动)
      设自动(Boolean(结果.开启))
      设提示(结果.开启 ? '自动派单已开：每 20 分钟自己找活' : '自动派单已关')
    } catch (错误) {
      设提示(`切换自动派单失败：${错误文本(错误)}`)
    }
  }

  const 领取修行 = async (任务: 任务域任务) => {
    if (领取中) return
    设领取中(任务.id)
    try {
      const 会话 = await 桥.会话.新建(`任务域 · ${任务.标题}`.slice(0, 60))
      await 桥.任务域.领取(任务.id, 会话.id)
      const 正文 = [
        任务.提示词,
        '',
        `说明：${任务.说明}`,
        `方向：${任务.方向} · 难度：${任务.难度} · 预计 ${任务.预计分钟} 分钟`,
        '',
        '完成后回到「任务 → 修行」把这单标记完成。'
      ]
        .filter((行) => 行 !== '')
        .join('\n')
      设快速待发文本(正文)
      属性?.on打开会话?.(会话.id)
    } catch (错误) {
      设提示(`领取失败：${错误文本(错误)}`)
    } finally {
      设领取中('')
    }
  }

  const 完成修行 = async (任务: 任务域任务) => {
    try {
      await 桥.任务域.完成(任务.id)
      await 刷新修行()
      设提示(`已完成「${任务.标题}」`)
    } catch (错误) {
      设提示(`标记完成失败：${错误文本(错误)}`)
    }
  }

  const 采集 = async () => {
    if (采集中) return
    设采集中(true)
    设情报提示('正在采集情报：需要联网搜索与模型提炼…')
    try {
      const 结果 = (await 桥.任务域.采集情报()) as { ok?: boolean; message?: string }
      设情报提示(结果?.message || (结果?.ok ? '采集完成' : '采集结束'))
      await 刷新情报()
      await 刷新修行()
    } catch (错误) {
      设情报提示(`采集失败：${错误文本(错误)}`)
    } finally {
      设采集中(false)
    }
  }

  const 忽略 = async (id: string) => {
    try {
      await 桥.任务域.忽略情报(id)
      await 刷新情报()
    } catch (错误) {
      设情报提示(`忽略失败：${错误文本(错误)}`)
    }
  }

  const 切自动采集 = async () => {
    if (!情报) return
    try {
      await 桥.任务域.设置自动采集(!情报.自动采集)
      await 刷新情报()
    } catch (错误) {
      设情报提示(`切换失败：${错误文本(错误)}`)
    }
  }

  const 统计 = useMemo(
    () => ({
      待派单: 单们.filter((项) => 项.状态 === '待派单').length,
      执行中: 单们.filter((项) => 项.状态 === '执行中').length,
      待验收: 单们.filter((项) => 项.状态 === '待验收').length,
      已通过: 单们.filter((项) => 项.状态 === '已通过').length
    }),
    [单们]
  )

  const 过滤单 = useMemo(() => {
    const 词条 = 词.trim().toLocaleLowerCase('zh')
    const 列 = 单们.filter((项) => {
      if (筛态 !== '全部' && 项.状态 !== 筛态) return false
      if (!词条) return true
      return `${项.标题} ${项.目标} ${项.验收标准} ${项.来源}`.toLocaleLowerCase('zh').includes(词条)
    })
    return 列.sort((甲, 乙) => {
      if (排序 === '赏格') return 乙.赏格 - 甲.赏格 || 乙.创建时间 - 甲.创建时间
      if (排序 === '状态') return 甲.状态.localeCompare(乙.状态, 'zh') || 乙.创建时间 - 甲.创建时间
      return 乙.创建时间 - 甲.创建时间
    })
  }, [单们, 筛态, 词, 排序])

  const 连续结算 = useMemo(() => {
    const 日集 = new Set(
      (档案?.台账 || [])
        .filter((项) => 项.赏格 > 0)
        .map((项) => {
          const 日 = new Date(项.时间)
          return `${日.getFullYear()}-${日.getMonth()}-${日.getDate()}`
        })
    )
    let 天 = 0
    const 游标 = new Date()
    游标.setHours(0, 0, 0, 0)
    while (日集.has(`${游标.getFullYear()}-${游标.getMonth()}-${游标.getDate()}`)) {
      天 += 1
      游标.setDate(游标.getDate() - 1)
    }
    return 天
  }, [档案])

  const 状态页签: Array<{ 名: typeof 筛态; 数: number }> = [
    { 名: '全部', 数: 单们.length },
    { 名: '待验收', 数: 统计.待验收 },
    { 名: '执行中', 数: 统计.执行中 },
    { 名: '待派单', 数: 统计.待派单 },
    { 名: '已通过', 数: 统计.已通过 },
    { 名: '已驳回', 数: 单们.filter((项) => 项.状态 === '已驳回').length },
    { 名: '失败', 数: 单们.filter((项) => 项.状态 === '失败').length }
  ]

  const 修行待领 = 修行们.filter((项) => 项.状态 === '已发布').length
  const 修行在手 = 修行们.filter((项) => 项.状态 === '已领取').length

  return (
    <div className={属性?.嵌入 ? 'x-任务域 x-嵌入' : 'x-任务域'}>
      {属性?.嵌入 ? null : (
        <header className="x-任务域页头">
          <div className="x-任务域页头文">
            <页面路径条 标签="任务路径" 段们={[{ 名: '任务', 当前: true }]} />
            <h1>任务</h1>
            <p>把短板变成可领的活：悬赏、修行、情报都在这里派发、验收和结算。</p>
          </div>
        </header>
      )}
      {/* 修为概览与派单操作合用一行；页头只承担页面名与一句说明 */}
      <section className="x-任务域英雄" aria-label="进度概览">
        <div className="x-任务域境界">
          <div className="x-任务域徽" aria-hidden="true">
            <span>{档案 ? 档案.境界序号 + 1 : '—'}</span>
            <i>阶</i>
          </div>
          <div className="x-任务域境界文">
            <span className="x-任务域境界名">{档案?.境界名 || '读取中'}</span>
            <span className="x-任务域修为数">{档案?.修为 ?? 0} <em>经验值</em></span>
            <div className="x-任务域轨" aria-hidden="true">
              <i style={{ width: `${档案?.进度 ?? 0}%` }} />
            </div>
            <span className="x-小字">
              {档案?.下一境界名 ? `还差 ${档案.还差} 经验升到「${档案.下一境界名}」` : '已是最高境界'}
            </span>
          </div>
        </div>
        <div className="x-任务域指标">
          <div className="x-任务域指标项">
            <b>{档案?.本周获得 ?? 0}<em>/{周目标}</em></b>
            <span>本周目标</span>
          </div>
          <div className="x-任务域指标项" data-热={连续结算 > 0 ? '是' : '否'}>
            <b>{连续结算}<em> 天</em></b>
            <span>连续结算</span>
          </div>
          <div className="x-任务域指标项">
            <b>{档案?.通过率 ?? 0}<em>%</em></b>
            <span>验收通过率</span>
          </div>
        </div>
        <div className="x-任务域操作">
          <label className="x-任务域自动">
            <span>自动派单</span>
            <button
              type="button"
              className="x-开关"
              data-开={自动 ? '是' : '否'}
              aria-label="自动派单"
              onClick={() => void 切自动()}
            />
          </label>
          <button type="button" className="x-按钮 x-任务域派单" data-主="是" disabled={派单中} onClick={() => void 派单()}>
            {派单中 ? '派单中…' : '立即派单'}
          </button>
        </div>
      </section>

      <nav className="x-任务域签" aria-label="任务域分区">
        {([
          { 键: '悬赏' as 任务域页, 副: `${统计.待验收} 待验收` },
          { 键: '修行' as 任务域页, 副: `${修行待领} 可领` },
          { 键: '情报' as 任务域页, 副: `${情报?.列表.length ?? 0} 条` }
        ]).map((项) => (
          <button key={项.键} type="button" data-选={页 === 项.键 ? '是' : '否'} onClick={() => 设页(项.键)}>
            <b>{项.键}</b>
            <span>{项.副}</span>
          </button>
        ))}
      </nav>

      {提示 ? <div className="x-任务域提示" role="status">{提示}</div> : null}

      {页 === '悬赏' ? (
        <>
          <div className="x-悬赏栏">
            <div className="x-悬赏签 x-滚动">
              {状态页签.map((项) => (
                <button
                  key={项.名}
                  type="button"
                  className="x-悬赏签钮"
                  data-活={筛态 === 项.名 ? '是' : '否'}
                  onClick={() => 设筛态(项.名)}
                >
                  {项.名}
                  <i>{项.数}</i>
                </button>
              ))}
            </div>
            <div className="x-悬赏工具">
              <label className="x-悬赏搜">
                <span aria-hidden="true">⌕</span>
                <input value={词} onChange={(事件) => 设词(事件.target.value)} placeholder="搜标题、目标或验收标准" aria-label="搜索悬赏" />
              </label>
              <select value={排序} onChange={(事件) => 设排序(事件.target.value as typeof 排序)} aria-label="悬赏排序">
                <option value="最新">最新</option>
                <option value="赏格">赏格</option>
                <option value="状态">状态</option>
              </select>
            </div>
          </div>

          <div className="x-悬赏体 x-滚动">
            <div className="x-悬赏列">
              {过滤单.length === 0 ? (
                <div className="x-悬赏空态">
                  <div className="x-悬赏空图" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </div>
                  {单们.length === 0 ? (
                    <>
                      <h3>还没有悬赏单</h3>
                      <p>打开自动派单，或点「立即派单」，AI 会按当前短板自己找活干；完成后在这里验收。</p>
                      <button type="button" className="x-按钮" data-主="是" disabled={派单中} onClick={() => void 派单()}>
                        {派单中 ? '派单中…' : '发出第一单'}
                      </button>
                    </>
                  ) : (
                    <>
                      <h3>没有匹配的悬赏单</h3>
                      <p>当前筛选是「{筛态}」。换个条件再试，或清空筛选。</p>
                      <button type="button" className="x-按钮" onClick={() => 设筛态('全部')}>
                        清空筛选
                      </button>
                    </>
                  )}
                </div>
              ) : null}

              {过滤单.map((单) => {
                const 运行 = 运行们.find((项) => 项.id === 单.运行id)
                const 开 = 展开 === 单.id
                const 节点们 = 运行 ? Object.values(运行.节点结果).filter((项) => 项.id !== '输入') : []
                const 完成数 = 节点们.filter((项) => 项.状态 === '已完成').length
                const 进度 = 节点们.length ? Math.round((完成数 / 节点们.length) * 100) : 0
                return (
                  <div key={单.id} className="x-卡 x-悬赏卡" data-态={单.状态}>
                    <div className="x-悬赏头">
                      <span className="x-悬赏态点" data-态={单.状态} aria-hidden="true" />
                      <span className="x-悬赏标题">{单.标题}</span>
                      <span className="x-药" data-态={单.状态}>
                        {单.状态}
                      </span>
                      <span className="x-悬赏源">{单.来源}</span>
                      <span className="x-小字" style={{ marginLeft: 'auto' }}>
                        {取时间(单.创建时间)}
                      </span>
                    </div>
                    <div className="x-悬赏目标">
                      <span className="x-悬赏标">目标</span>
                      {单.目标}
                    </div>
                    {单.验收标准 ? (
                      <div className="x-悬赏验收">
                        <span className="x-悬赏标">验收</span>
                        {单.验收标准}
                      </div>
                    ) : null}
                    {单.赏格依据 ? (
                      <div className="x-依据" title={单.赏格依据}>
                        {单.赏格依据}
                      </div>
                    ) : null}
                    {节点们.length ? (
                      <div className="x-悬赏进">
                        <div className="x-悬赏进轨" aria-hidden="true">
                          <i style={{ width: `${进度}%` }} />
                        </div>
                        <span className="x-小字">
                          {完成数}/{节点们.length} 节点完成 · {进度}%
                        </span>
                      </div>
                    ) : null}

                    {运行 ? (
                      <div className="x-时间线">
                        {节点们.map((项) => (
                          <div key={项.id} className="x-步骤" data-态={项.状态}>
                            <span className="x-步骤点" />
                            <div className="x-步骤文">
                              <span className="x-步骤名">{项.id}</span>
                              <span className="x-步骤注">
                                {项.状态}
                                {项.耗时毫秒 ? ` · ${秒(项.耗时毫秒)}` : ''}
                                {项.错误 ? ` · ${项.错误.slice(0, 80)}` : ''}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {开 && 单.产物 ? <div className="x-产物">{单.产物}</div> : null}
                    {单.状态 === '已驳回' && 单.驳回理由 ? <div className="x-小字">驳回理由：{单.驳回理由}</div> : null}

                    <div className="x-悬赏脚">
                      <button type="button" className="x-按钮" onClick={() => 设展开(开 ? '' : 单.id)} disabled={!单.产物}>
                        {开 ? '收起产物' : '看产物'}
                      </button>
                      {单.产物 ? (
                        <button type="button" className="x-按钮" onClick={() => void 复制到剪贴板(单.产物)}>
                          复制产物
                        </button>
                      ) : null}
                      {单.状态 === '待验收' ? (
                        <div className="x-驳回行">
                          <input className="x-输入小" placeholder="驳回理由（可选）" value={驳回词} onChange={(事件) => 设驳回词(事件.target.value)} />
                          <button
                            type="button"
                            className="x-按钮"
                            data-危="是"
                            disabled={审批中 === 单.id}
                            onClick={() => void 审批(单, false)}
                          >
                            驳回
                          </button>
                          <button
                            type="button"
                            className="x-按钮"
                            data-主="是"
                            disabled={审批中 === 单.id}
                            onClick={() => void 审批(单, true)}
                          >
                            {审批中 === 单.id ? '处理中…' : '通过'}
                          </button>
                        </div>
                      ) : (
                        <span className="x-小字">{单.赏格 > 0 ? `结算 +${单.赏格} 修为` : '本单不计修为'}</span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </>
      ) : null}

      {页 === '修行' ? (
        <div className="x-修行体 x-滚动">
          <div className="x-修行为">
            <span className="x-小字">
              修行单由模板与情报生成；领取会新建一条会话并把任务提示词直接放进输入框，完成后回来标记。
            </span>
            <span className="x-小字">{修行在手} 单在手</span>
          </div>
          {修行们.length === 0 ? (
            <div className="x-悬赏空态">
              <h3>还没有修行单</h3>
              <p>修行单会在每天 09:00 / 21:00 自动放出；也可以去「情报」采一条素材现做一单。</p>
              <button type="button" className="x-按钮" onClick={() => 设页('情报')}>
                去情报看看
              </button>
            </div>
          ) : null}
          <div className="x-修行列">
            {修行们.map((任务) => (
              <article key={任务.id} className="x-修行卡" data-态={任务.状态}>
                <header>
                  <span className="x-修行难" style={{ color: 难度色(任务.难度) }}>{任务.难度}</span>
                  <strong>{任务.标题}</strong>
                  <span className="x-药" data-态={任务.状态}>{任务.状态}</span>
                  <span className="x-小字">{任务.方向} · 预计 {任务.预计分钟} 分钟</span>
                </header>
                <p>{任务.说明}</p>
                {任务.标签.length ? (
                  <div className="x-修行签">
                    {任务.标签.map((标签) => (
                      <span key={标签}>{标签}</span>
                    ))}
                  </div>
                ) : null}
                <footer>
                  <span className="x-小字">
                    {任务.状态 === '待发布'
                      ? `计划 ${取时间(任务.计划发布)} 发布`
                      : 任务.状态 === '已领取'
                        ? `领取于 ${取时间(任务.领取时间)}`
                        : 任务.状态 === '已完成'
                          ? '已完成'
                          : `发布于 ${取时间(任务.发布时间)}`}
                  </span>
                  {任务.状态 === '已发布' ? (
                    <button type="button" className="x-按钮" data-主="是" disabled={领取中 === 任务.id} onClick={() => void 领取修行(任务)}>
                      {领取中 === 任务.id ? '领取中…' : '领取并开练'}
                    </button>
                  ) : null}
                  {任务.状态 === '已领取' ? (
                    <>
                      {任务.会话id ? (
                        <button type="button" className="x-按钮" onClick={() => 属性?.on打开会话?.(任务.会话id)}>
                          回到会话
                        </button>
                      ) : null}
                      <button type="button" className="x-按钮" data-主="是" onClick={() => void 完成修行(任务)}>
                        标记完成
                      </button>
                    </>
                  ) : null}
                </footer>
              </article>
            ))}
          </div>
        </div>
      ) : null}

      {页 === '情报' ? (
        <div className="x-情报体 x-滚动">
          <div className="x-情报条">
            <div>
              <strong>情报流水线</strong>
              <span className="x-小字">
                {情报?.最后采集 ? `上次采集 ${取时间(情报.最后采集)} · ${情报.最后状态}${情报.最后说明 ? ` · ${情报.最后说明}` : ''}` : '还没有采集过'}
              </span>
            </div>
            <div className="x-情报条钮">
              <div className="x-悬赏自动">
                <span className="x-小字">{情报?.自动采集 ? '自动采集已开' : '自动采集已关'}</span>
                <button type="button" className="x-开关" data-开={情报?.自动采集 ? '是' : '否'} aria-label="自动采集" onClick={() => void 切自动采集()} />
              </div>
              <button type="button" className="x-按钮" data-主="是" disabled={采集中} onClick={() => void 采集()}>
                {采集中 ? '采集中…' : '立即采集'}
              </button>
            </div>
          </div>
          {情报提示 ? <div className="x-任务域提示" role="status">{情报提示}</div> : null}
          {情报?.需要联网 === false ? <div className="x-任务域提示">采集需要联网搜索：请在「设置 → 智能体 → 联网搜索」选一个搜索提供方。</div> : null}
          <div className="x-情报汇总">
            <span>采集次数 <b>{情报?.采集次数 ?? 0}</b></span>
            <span>生成修行单 <b>{情报?.生成任务数 ?? 0}</b></span>
            <span>待用情报 <b>{情报?.列表.filter((项) => 项.状态 === '新').length ?? 0}</b></span>
          </div>
          {(情报?.列表.length ?? 0) === 0 ? (
            <div className="x-悬赏空态">
              <h3>还没有情报</h3>
              <p>点「立即采集」让 AI 去网上找与当前短板相关的素材，提炼后会自动变成修行单。</p>
            </div>
          ) : null}
          <div className="x-情报列">
            {情报?.列表.map((项) => (
              <article key={项.id} className="x-情报卡" data-态={项.状态}>
                <header>
                  <strong>{项.标题}</strong>
                  <span className="x-药" data-态={项.状态}>{项.状态}</span>
                  <span className="x-小字">{项.来源} · 分数 {项.分数}</span>
                </header>
                <p>{项.摘要}</p>
                <footer>
                  <span className="x-修行签">
                    {项.标签.slice(0, 5).map((标签) => (
                      <span key={标签}>{标签}</span>
                    ))}
                  </span>
                  <span className="x-小字">引用 {项.引用任务数} 次</span>
                  {项.链接 ? (
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 复制到剪贴板(项.链接)}>
                      复制链接
                    </button>
                  ) : null}
                  {项.状态 !== '忽略' ? (
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 忽略(项.id)}>
                      忽略
                    </button>
                  ) : null}
                </footer>
              </article>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

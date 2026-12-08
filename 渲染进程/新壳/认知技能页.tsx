/**
 * 认知技能库：任务跑成功之后，技能从候选 → 影子 → 生效的可见闭环。
 * 这里不负责训练模型，只负责让人看见「软件学到了什么、能不能跑、跑过几次」。
 */
import { useEffect, useRef, useState } from 'react'
import type { 认知概览, 认知技能, 认知技能状态, 认知教训 } from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'
import { 反馈提示 } from '../组件/提示框'
import { 确认 } from '../组件/确认框'
import { 加载失败, 载入占位 } from './状态块'

function 时间(值: number): string {
  if (!值) return '—'
  const 日 = new Date(值)
  const 两 = (数: number) => String(数).padStart(2, '0')
  return `${两(日.getMonth() + 1)}-${两(日.getDate())} ${两(日.getHours())}:${两(日.getMinutes())}`
}

function 状态文案(状态: 认知技能状态): string {
  return 状态
}

function 可跑影子(技能: 认知技能): boolean {
  return 技能.步骤.every((步骤) => 步骤.类型 === '模型' || 步骤.类型 === '分支' || 步骤.副作用 === '只读')
}

export function 认知技能页() {
  const [技能们, 设技能们] = useState<认知技能[]>([])
  const [教训们, 设教训们] = useState<认知教训[]>([])
  const [概览, 设概览] = useState<认知概览 | null>(null)
  const [载入, 设载入] = useState(true)
  const [错误, 设错误] = useState('')
  const [刷新中, 设刷新中] = useState(false)
  const [忙, 设忙] = useState('')
  const [输入, 设输入] = useState('')
  const [展开, 设展开] = useState<string>('')
  const [分支源, 设分支源] = useState('')
  const [分支目标, 设分支目标] = useState('')
  const [分支关系, 设分支关系] = useState<'包含' | '等于' | '不包含'>('包含')
  const [分支值, 设分支值] = useState('成功')
  const 锁 = useRef(false)

  const 刷新 = async (显示载入 = false) => {
    if (锁.current) return
    锁.current = true
    设刷新中(true)
    if (显示载入) 设载入(true)
    设错误('')
    try {
      const [列表, 概览值, 教训列表] = await Promise.all([
        桥.认知.技能列表(),
        桥.认知.概览(),
        桥.认知.教训列表()
      ])
      设技能们(列表)
      设概览(概览值)
      设教训们(教训列表)
    } catch (错误值) {
      设错误(错误文本(错误值))
    } finally {
      锁.current = false
      设刷新中(false)
      设载入(false)
    }
  }

  useEffect(() => {
    void 刷新(true)
  }, [])

  const 动作 = async (名称: string, 执行: () => Promise<unknown>) => {
    if (忙) return
    设忙(名称)
    反馈提示('')
    try {
      await 执行()
      await 刷新()
    } catch (错误值) {
      反馈提示(`${名称}失败：${错误文本(错误值)}`)
    } finally {
      设忙('')
    }
  }

  const 评估 = (技能: 认知技能) =>
    动作('评估', async () => {
      const 结果 = await 桥.认知.评估技能(技能.id)
      const 影 = 结果.影子?.执行
        ? `，影子${结果.影子.通过 ? '通过' : '失败'}`
        : '，影子未执行'
      反馈提示(结果.通过 ? `评估通过：${结果.分数} 分，已进入影子${影}` : `评估未通过：${结果.分数} 分${影}`)
    })

  const 影子 = (技能: 认知技能) =>
    动作('影子验证', async () => {
      const 结果 = await 桥.认知.影子验证(技能.id)
      反馈提示(结果.message)
    })

  const 加模型 = (技能: 认知技能) =>
    动作('加模型总结', async () => {
      await 桥.认知.加模型总结(技能.id)
      反馈提示('已追加模型总结节点，技能回到候选；请先评估，再运行')
    })

  const 加分支 = (技能: 认知技能) =>
    动作('加分支', async () => {
      if (!分支源 || !分支目标) throw new Error('请选择判断步骤和控制步骤')
      if (!分支值.trim()) throw new Error('分支条件不能为空')
      await 桥.认知.加分支(技能.id, { 步骤: 分支源, [分支关系]: 分支值.trim() }, 分支目标)
      反馈提示(`已在「${分支目标}」前插入分支，技能回到候选；请重新评估`)
    })

  const 切换展开 = (技能: 认知技能) => {
    if (展开 === 技能.id) {
      设展开('')
      return
    }
    设展开(技能.id)
    const 可判断 = 技能.步骤.filter((步骤) => 步骤.类型 !== '分支')
    const 可控制 = 技能.步骤.filter((步骤) => 步骤.类型 !== '分支')
    设分支源(可判断[0]?.id || '')
    设分支目标(可控制[1]?.id || 可控制[0]?.id || '')
    设分支关系('包含')
    设分支值('成功')
  }

  const 切状态 = (技能: 认知技能, 状态: 认知技能状态, 人工 = false) =>
    动作(`切换${状态}`, async () => {
      await 桥.认知.设技能状态(技能.id, 状态, 人工)
      反馈提示(`技能「${技能.名称}」已切换为${状态}${人工 ? '（人工放行）' : ''}`)
    })

  const 人工放行 = async (技能: 认知技能) => {
    const 确定 = await 确认(`人工放行「${技能.名称}」？`, {
      说明: '该技能包含写/执行/网络步骤，自动影子不会执行。人工放行只会进入影子，不会直接生效；后续仍可停用。',
      危险: true,
      确认文字: '放行到影子'
    })
    if (确定) await 切状态(技能, '影子', true)
  }

  const 人工生效 = async (技能: 认知技能) => {
    const 确定 = await 确认(`人工生效「${技能.名称}」？`, {
      说明: '该技能未通过自动评估，也从未执行过影子流量。生效后可由你手动运行；运行会真实调用写/执行工具。',
      危险: true,
      确认文字: '人工生效'
    })
    if (确定) await 切状态(技能, '生效', true)
  }

  const 运行 = (技能: 认知技能) =>
    动作('运行', async () => {
      const 结果 = await 桥.认知.运行技能(技能.id, 输入.trim())
      反馈提示(结果.message)
      if (结果.runId) 设展开(`运行：${结果.runId}`)
    })

  const 删除 = async (技能: 认知技能) => {
    const 确定 = await 确认(`删除技能「${技能.名称}」？`, {
      说明: '只删除技能与评估记录，不影响来源任务和已有产物。',
      危险: true,
      确认文字: '删除'
    })
    if (!确定) return
    await 动作('删除', async () => {
      await 桥.认知.删除技能(技能.id)
      反馈提示('技能已删除')
    })
  }

  return (
    <div className="x-成长页">
      <div className="x-成长工具条">
        <span className="x-小字">
          {刷新中 ? '正在刷新…' : 载入 ? '正在读取…' : `技能 ${技能们.length} 个；成功任务详情里可编译为技能`}
        </span>
        <input
          className="x-输入小 x-认知输入"
          placeholder="运行输入（可选，技能参数里可用 {{输入}} 引用）"
          value={输入}
          onChange={(事件) => 设输入(事件.target.value)}
        />
        <button type="button" className="x-按钮 x-小钮" disabled={刷新中} onClick={() => void 刷新(true)}>
          刷新
        </button>
      </div>

      {载入 && !错误 && !概览 ? <载入占位 标题="正在读取技能库…" 说明="候选、影子、生效与评估结果会一起回来。" 紧凑 /> : null}
      {!载入 && 错误 ? (
        <加载失败 标题="技能库读取失败" 详情={错误} 重试={() => void 刷新(true)} 重试中={刷新中} 紧凑 />
      ) : null}

      {概览 ? (
        <div className="x-成长统计">
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{概览.技能数}</span>
            <span className="x-小字">技能</span>
          </div>
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{概览.生效数}</span>
            <span className="x-小字">生效</span>
          </div>
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{概览.影子数}</span>
            <span className="x-小字">影子</span>
          </div>
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{概览.候选数}</span>
            <span className="x-小字">候选</span>
          </div>
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{概览.合同数}</span>
            <span className="x-小字">任务合同</span>
          </div>
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{概览.教训数}</span>
            <span className="x-小字">失败教训</span>
          </div>
        </div>
      ) : null}

      {!载入 && !错误 && 技能们.length === 0 ? (
        <div className="x-成长空">
          还没有可复用技能。完成一个至少两步工具调用的成功任务后，在任务详情点「编译为技能」；编译后先评估，再进影子/生效。
        </div>
      ) : null}

      <div className="x-成长列">
        {技能们.map((技能) => (
          <div key={技能.id} className="x-成长卡" data-技能id={技能.id}>
            <div className="x-成长卡头">
              <span className="x-徽标" data-态={状态文案(技能.状态)}>{状态文案(技能.状态)}</span>
              <span className="x-成长题">{技能.名称}</span>
              <span className="x-小字 x-成长右">{时间(技能.更新时间)}</span>
            </div>
            <div className="x-成长脚">
              <span className="x-小字">
                {技能.步骤.length} 步 · 成功 {技能.统计.成功数} / {技能.统计.样本数}
                {技能.统计.影子样本数 ? ` · 影子 ${技能.统计.影子成功数 || 0} / ${技能.统计.影子样本数}` : ''}
                {技能.可执行 ? '' : ' · 不可自动执行'}
                {!可跑影子(技能)
                  ? 技能.状态 === '生效'
                    ? ' · 已人工放行生效'
                    : 技能.状态 === '影子'
                      ? ' · 待人工生效'
                      : ' · 含副作用，需人工放行'
                  : ''}
                {技能.最近评估 ? ` · 评估 ${技能.最近评估.分数} 分` : ' · 未评估'}
              </span>
              <button
                type="button"
                className="x-按钮 x-小钮"
                aria-expanded={展开 === 技能.id}
                onClick={() => 切换展开(技能)}
              >
                {展开 === 技能.id ? '收起' : '步骤'}
              </button>
              {技能.状态 === '候选' || 技能.状态 === '影子' ? (
                <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 评估(技能)}>
                  {忙 === '评估' ? '评估中…' : '评估'}
                </button>
              ) : null}
              {技能.状态 !== '停用' && 可跑影子(技能) ? (
                <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 影子(技能)}>
                  {忙 === '影子验证' ? '影子中…' : '影子'}
                </button>
              ) : null}
              {!技能.步骤.some((步骤) => 步骤.类型 === '模型') ? (
                <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 加模型(技能)}>
                  加模型总结
                </button>
              ) : null}
              {技能.状态 === '影子' && 可跑影子(技能) ? (
                <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 切状态(技能, '生效')}>
                  生效
                </button>
              ) : null}
              {技能.状态 === '影子' && !可跑影子(技能) ? (
                <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 人工生效(技能)}>
                  人工生效
                </button>
              ) : null}
              {技能.状态 === '候选' && !可跑影子(技能) ? (
                <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 人工放行(技能)}>
                  人工放行
                </button>
              ) : null}
              {技能.状态 === '生效' ? (
                <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 运行(技能)}>
                  {忙 === '运行' ? '运行中…' : '运行'}
                </button>
              ) : null}
              {技能.状态 === '生效' || 技能.状态 === '影子' || 技能.状态 === '候选' ? (
                <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 切状态(技能, '停用')}>
                  停用
                </button>
              ) : null}
              {技能.状态 === '停用' ? (
                <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 切状态(技能, '候选')}>
                  恢复候选
                </button>
              ) : null}
              <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 删除(技能)}>
                删除
              </button>
            </div>
            {展开 === 技能.id ? (
              <div className="x-成长详情">
                <div className="x-成长说明">{技能.说明}</div>
                <div className="x-成长分区">
                  <div className="x-成长分区题">步骤 · {技能.步骤.length}</div>
                  {技能.步骤.map((步骤) => (
                    <div key={步骤.id} className="x-成长步骤行" data-态={步骤.副作用}>
                      <span>{步骤.id} · {步骤.名称}</span>
                      <span className="x-小字">
                        {步骤.类型 === '模型'
                          ? '模型' + (步骤.模型 ? ` · ${步骤.模型}` : ' · 当前模型')
                          : 步骤.类型 === '分支'
                            ? `分支 · ${步骤.分支?.步骤 || '?'} ${步骤.分支?.包含 !== undefined ? `包含「${步骤.分支.包含}」` : 步骤.分支?.等于 !== undefined ? `等于「${步骤.分支.等于}」` : 步骤.分支?.不包含 !== undefined ? `不包含「${步骤.分支.不包含}」` : ''}`
                            : `${步骤.工具} · ${步骤.副作用}`}
                      </span>
                    </div>
                  ))}
                </div>
                {技能.步骤.length > 1 ? (
                  <div className="x-成长分区">
                    <div className="x-成长分区题">插入分支</div>
                    <div className="x-成长步骤行">
                      <select
                        className="x-输入小"
                        value={分支源}
                        onChange={(事件) => 设分支源(事件.target.value)}
                        aria-label="分支判断步骤"
                      >
                        {技能.步骤
                          .filter((步骤) => 步骤.类型 !== '分支')
                          .map((步骤) => (
                            <option key={`源-${步骤.id}`} value={步骤.id}>
                              判断 {步骤.id} · {步骤.名称}
                            </option>
                          ))}
                      </select>
                      <select
                        className="x-输入小"
                        value={分支关系}
                        onChange={(事件) => 设分支关系(事件.target.value as '包含' | '等于' | '不包含')}
                        aria-label="分支条件"
                      >
                        <option value="包含">包含</option>
                        <option value="等于">等于</option>
                        <option value="不包含">不包含</option>
                      </select>
                      <input
                        className="x-输入小"
                        value={分支值}
                        onChange={(事件) => 设分支值(事件.target.value)}
                        placeholder="条件值，例如 成功"
                        aria-label="分支条件值"
                      />
                      <select
                        className="x-输入小"
                        value={分支目标}
                        onChange={(事件) => 设分支目标(事件.target.value)}
                        aria-label="分支控制步骤"
                      >
                        {技能.步骤
                          .filter((步骤) => 步骤.类型 !== '分支' && 步骤.id !== 分支源)
                          .map((步骤) => (
                            <option key={`目标-${步骤.id}`} value={步骤.id}>
                              控制 {步骤.id} · {步骤.名称}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        className="x-按钮 x-小钮"
                        disabled={Boolean(忙) || !分支源 || !分支目标 || !分支值.trim()}
                        onClick={() => void 加分支(技能)}
                      >
                        加分支
                      </button>
                    </div>
                    <div className="x-小字">分支未命中时跳过目标步骤及其下游，不会把整条任务判失败；插入后回到候选，需要重新评估。</div>
                  </div>
                ) : null}
                {技能.最近评估 ? (
                  <div className="x-成长分区">
                    <div className="x-成长分区题">最近评估 · {技能.最近评估.通过 ? '通过' : '未通过'} · {技能.最近评估.分数} 分</div>
                    {技能.最近评估.检查.map((检查) => (
                      <div key={检查.名称} className="x-成长步骤行" data-态={检查.通过 ? '成功' : '失败'}>
                        <span>{检查.名称}</span>
                        <span className="x-小字">{检查.说明}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>

      {教训们.length > 0 ? (
        <div className="x-成长分区 x-认知教训区">
          <div className="x-成长分区题">失败教训 · {教训们.length}（只沉淀，不自动执行）</div>
          {教训们.slice(0, 8).map((教训) => (
            <div key={教训.id} className="x-成长卡 x-认知教训卡">
              <div className="x-成长卡头">
                <span className="x-徽标" data-态={教训.分类}>{教训.分类}</span>
                <span className="x-成长题">{教训.目标 || '未命名失败任务'}</span>
                <span className="x-小字 x-成长右">{时间(教训.创建时间)}</span>
              </div>
              <div className="x-小字">{教训.建议}</div>
              {教训.错误 ? <div className="x-成长说明">{教训.错误.slice(0, 500)}</div> : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

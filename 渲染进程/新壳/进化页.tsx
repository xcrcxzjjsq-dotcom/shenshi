import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  改造版本,
  进化闭环结果,
  进化工具,
  进化基因校验,
  进化自博弈记录,
  进化状态,
  进化审计校验
} from '../../共享/类型'
import type { 巡检结果 } from '../../共享/巡检'
import { 桥 } from '../接口/桥接'
import { 提示 } from '../组件/提示框'
import { 错误文本 } from './反馈'

function 时间文(值: number): string {
  const 日期 = new Date(值)
  if (Number.isNaN(日期.getTime())) return '—'
  const 两 = (数: number) => String(数).padStart(2, '0')
  return `${日期.getFullYear()}-${两(日期.getMonth() + 1)}-${两(日期.getDate())} ${两(日期.getHours())}:${两(日期.getMinutes())}`
}

function 风险名(等级: string): string {
  return 等级 === '禁止' ? '禁止' : 等级 === '高' ? '高风险' : 等级 === '中' ? '中风险' : '低风险'
}

function 闭环摘要(结果: 进化闭环结果): string {
  if (结果.阶段 === '已提交') return '闭环已提交'
  if (结果.阶段 === '已回滚') return '验证失败，已自动回滚'
  if (结果.阶段 === '已拒绝') return '世界模型拒绝落地'
  return '闭环失败'
}

export function 进化页() {
  const [状态, 设状态] = useState<进化状态 | null>(null)
  const [快照, 设快照] = useState<改造版本[]>([])
  const [工具, 设工具] = useState<进化工具[]>([])
  const [基因, 设基因] = useState<进化基因校验 | null>(null)
  const [审计, 设审计] = useState<进化审计校验 | null>(null)
  const [对局, 设对局] = useState<进化自博弈记录 | null>(null)
  const [载入, 设载入] = useState(false)
  const [跑中, 设跑中] = useState(false)
  const [场中, 设场中] = useState(false)
  const [目标中, 设目标中] = useState(false)
  const [目标, 设目标] = useState('')
  const [回滚中, 设回滚中] = useState('')
  const [对局中, 设对局中] = useState(false)
  const [巡检, 设巡检] = useState<巡检结果 | null>(null)
  const [巡检中, 设巡检中] = useState(false)
  const [错误, 设错误] = useState('')
  /** 状态更新前也能挡住同一帧内的重复点击；后端租约负责跨进程互斥 */
  const 动作引用 = useRef(false)
  const 占动作 = (): boolean => {
    if (动作引用.current) return false
    动作引用.current = true
    return true
  }
  const 放动作 = (): void => {
    动作引用.current = false
  }

  const 刷新 = useCallback(async () => {
    设载入(true)
    设错误('')
    const 结果 = await Promise.allSettled([
      桥.进化.状态(),
      桥.进化.快照(),
      桥.进化.工具库(),
      桥.进化.基因校验(),
      桥.进化.审计校验()
    ])
    const [状态结果, 快照结果, 工具结果, 基因结果, 审计结果] = 结果
    if (状态结果.status === 'fulfilled') 设状态(状态结果.value)
    if (快照结果.status === 'fulfilled') 设快照(快照结果.value)
    if (工具结果.status === 'fulfilled') 设工具(工具结果.value)
    if (基因结果.status === 'fulfilled') 设基因(基因结果.value)
    if (审计结果.status === 'fulfilled') 设审计(审计结果.value)
    const 失败 = 结果.find((项) => 项.status === 'rejected')
    if (失败?.status === 'rejected') 设错误(错误文本(失败.reason))
    设载入(false)
  }, [])

  useEffect(() => {
    void 刷新()
  }, [刷新])

  useEffect(() => {
    void 桥.进化
      .巡检最近()
      .then((结果) => {
        if (结果) 设巡检(结果)
      })
      .catch(() => {
        // 最近巡检只是历史展示，读不到不影响页面
      })
  }, [])

  const 跑巡检 = async (跑测试: boolean) => {
    if (巡检中 || !状态?.启用) return
    设巡检中(true)
    设错误('')
    try {
      const 结果 = await 桥.进化.巡检({ 跑测试 })
      设巡检(结果)
      if (!结果.ok) 设错误(结果.说明)
      else 提示(结果.说明)
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设巡检中(false)
    }
  }

  const 巡检转目标 = () => {
    if (!巡检 || 巡检.项.length === 0) return
    const 高 = 巡检.项.filter((项) => 项.严重度 === '高').slice(0, 8)
    const 中 = 巡检.项.filter((项) => 项.严重度 === '中').slice(0, 8)
    const 选中 = [...高, ...中]
    const 轨迹 = 选中
      .map((项) => `- [${项.类别}] ${项.文件}${项.行号 ? `:${项.行号}` : ''} ${项.摘要}`)
      .join('\n')
    设目标(`修复自省巡检发现的问题（先在源码副本验证，失败自动回滚）：\n${轨迹 || '无高/中优先级项'}`)
    提示(`已把 ${选中.length} 条高/中优先级巡检项填入目标，可继续补充范围后点「按目标进化」。`)
  }

  const 跑闭环 = async () => {
    if (跑中 || 场中 || 目标中 || 回滚中 || 对局中) return
    const 确认 = window.confirm(
      '进化闭环会先创建源码快照，再在源码副本上跑六段验证（含行为差分）；验证失败会自动回滚。\n\n确认现在运行一次？'
    )
    if (!确认) return
    if (!占动作()) return
    设跑中(true)
    设错误('')
    try {
      const 结果 = await 桥.进化.跑闭环()
      设状态((旧) => (旧 ? { ...旧, 最近闭环: 结果 } : 旧))
      if (结果.ok) 提示(`闭环完成：验证 ${结果.验证?.通过数 ?? 0}/${结果.验证?.总数 ?? 0}，快照 ${结果.快照id}`)
      else 提示(结果.说明, '错')
      await 刷新()
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设跑中(false)
      放动作()
    }
  }

  const 跑进化场 = async () => {
    if (场中 || 跑中 || 目标中 || 回滚中 || 对局中) return
    const 确认 = window.confirm(
      '并行进化场会一次生成多个候选，先并行预检与风险排序，只让首个通过者进入完整闭环；其余候选归档。\n\n确认运行？'
    )
    if (!确认) return
    if (!占动作()) return
    设场中(true)
    设错误('')
    try {
      const 结果 = await 桥.进化.跑进化场()
      if (结果.胜者id) 提示(`进化场完成：胜者 ${结果.胜者id}，${结果.结果?.阶段 || '未闭环'}`)
      else 提示(结果.说明, '错')
      await 刷新()
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设场中(false)
      放动作()
    }
  }

  const 按目标进化 = async () => {
    const 文本 = 目标.trim()
    if (!文本 || 目标中 || 跑中 || 场中 || 回滚中 || 对局中) return
    const 确认 = window.confirm(`按目标跑一轮进化场？\n\n目标：${文本}\n\n系统会自动生成课程、并行候选，并把结果写入目标记录。`)
    if (!确认) return
    if (!占动作()) return
    设目标中(true)
    设错误('')
    try {
      const 记录 = await 桥.进化.按目标进化(文本)
      提示(`目标${记录.状态}：${记录.说明}`)
      设目标('')
      await 刷新()
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设目标中(false)
      放动作()
    }
  }

  const 回滚 = async (id: string) => {
    if (!id || 回滚中) return
    if (!window.confirm(`确认回滚到快照 ${id}？\n\n回滚前会先留一版「回滚前快照」，回滚动作会写入审计。`)) return
    if (!占动作()) return
    设回滚中(id)
    try {
      const 结果 = await 桥.进化.回滚(id)
      if (结果.ok) 提示(结果.message)
      else 提示(结果.message, '错')
      await 刷新()
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设回滚中('')
      放动作()
    }
  }

  const 跑自博弈 = async () => {
    if (对局中 || 跑中 || 场中 || 目标中 || 回滚中) return
    if (!window.confirm('自博弈会用 智能体.子智能体 跑甲方提案、乙方红队审查；有可用模型时走模型对抗，没有模型时明确降级为本地策略。只读源码，不写源码根。确认运行？')) return
    if (!占动作()) return
    设对局中(true)
    try {
      const 记录 = await 桥.进化.自博弈()
      设对局(记录)
      await 刷新()
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设对局中(false)
      放动作()
    }
  }

  const 最近 = 状态?.最近闭环
  const 验证文 = 最近?.验证 ? `${最近.验证.通过数}/${最近.验证.总数}` : '—'
  const 风险文 = 最近?.风险 ? `${最近.风险.分数} · ${风险名(最近.风险.等级)}` : '—'
  const 动作忙 = 跑中 || 场中 || 目标中 || Boolean(回滚中) || 对局中

  return (
    <div className="x-进化页">
      <header className="x-进化头">
        <div>
          <div className="x-进化眉">自进化 · 本地快照 · 失败自动回滚 · v{状态?.版本 || '1.11.0'}</div>
          <h1 className="x-进化题">进化</h1>
          <p className="x-进化副">
            先在源码副本里预演，再跑六段验证；失败自动回滚，通过后写入基因与策略。所有记录都保存在
            <code className="x-进化码">设置/数据/进化</code>。
          </p>
        </div>
        <div className="x-进化头钮">
          <button type="button" className="x-进化钮" disabled={载入} onClick={() => void 刷新()}>
            {载入 ? '刷新中…' : '刷新'}
          </button>
          <button type="button" className="x-进化钮" disabled={巡检中 || !状态?.启用} onClick={() => void 跑巡检(true)}>
            {巡检中 ? '巡检中…' : '自省巡检'}
          </button>
          <button type="button" className="x-进化钮" disabled={动作忙 || !状态?.启用} onClick={() => void 跑进化场()}>
            {场中 ? '进化场运行中…' : '并行进化场'}
          </button>
          <button type="button" className="x-进化钮" data-主="是" disabled={动作忙 || !状态?.启用} onClick={() => void 跑闭环()}>
            {跑中 ? '闭环运行中…' : '跑一次闭环'}
          </button>
        </div>
      </header>

      {错误 ? <div className="x-进化错">{错误}</div> : null}
      {状态 && !状态.启用 ? <div className="x-进化提示">进化域已在设置中关闭。开启后才能跑闭环。</div> : null}

      <section className="x-进化概况" aria-label="进化概况">
        <div className="x-进化概卡">
          <span className="x-进化概名">源码快照</span>
          <strong>{状态?.快照数 ?? 0}</strong>
          <span className="x-进化概注">由自改造.版本库管理</span>
        </div>
        <div className="x-进化概卡">
          <span className="x-进化概名">候选</span>
          <strong>{状态?.候选数 ?? 0}</strong>
          <span className="x-进化概注">L2 失败轨迹 → 候选</span>
        </div>
        <div className="x-进化概卡">
          <span className="x-进化概名">工具 / 基因</span>
          <strong>{状态?.工具数 ?? 0} / {状态?.基因数 ?? 0}</strong>
          <span className="x-进化概注">L3 工具锻造 / L6 基因库</span>
        </div>
        <div className="x-进化概卡">
          <span className="x-进化概名">记忆链</span>
          <strong>{状态?.记忆链长度 ?? 0}</strong>
          <span className="x-进化概注">哈希链块数</span>
        </div>
      </section>

      <section className="x-进化卡" aria-label="进化审计链">
        <div className="x-进化卡头">
          <div>
            <h2>审计链校验</h2>
            <p>
              校验 <code className="x-进化码">设置/数据/进化/审计/链.ndjson</code> 的序号连续性、前哈希与内容哈希；任何改写、删除或断链都会指出断点。
            </p>
          </div>
          <span className="x-进化徽" data-态={审计 ? (审计.通过 ? '已提交' : '失败') : '未开始'}>
            {审计 ? (审计.通过 ? '通过' : '断链') : '未校验'}
          </span>
        </div>
        <div className="x-进化目标行">
          <button type="button" className="x-进化钮" data-主="是" disabled={载入 || !状态?.启用} onClick={() => void 刷新()}>
            {载入 ? '校验中…' : '重新校验审计链'}
          </button>
          {审计 ? <span className="x-进化说明">共 {审计.条数} 条 · {审计.通过 ? '整条链一致' : `断点：${审计.断点}`}</span> : null}
        </div>
        {!审计 ? <div className="x-进化空">还没有审计校验结果。进化动作每次写入都会追加一条审计；先运行一次校验。</div> : null}
        {审计 && !审计.通过 ? <div className="x-进化错">{审计.断点}</div> : null}
      </section>

      <section className="x-进化卡" aria-label="自省巡检">
        <div className="x-进化卡头">
          <div>
            <h2>自省巡检</h2>
            <p>
              只读扫描源码的 TODO、console、空 catch 与未用导出，可选跑单元测试；巡检不占进化动作锁，不会和闭环/回滚抢租约。结果落在
              <code className="x-进化码">设置/数据/进化/巡检</code>。
            </p>
          </div>
          <span className="x-进化徽" data-态={巡检 ? (巡检.ok ? '已提交' : '失败') : '未开始'}>
            {巡检 ? `${巡检.项数} 项` : '未巡检'}
          </span>
        </div>
        <div className="x-进化目标行">
          <button type="button" className="x-进化钮" data-主="是" disabled={巡检中 || !状态?.启用} onClick={() => void 跑巡检(true)}>
            {巡检中 ? '巡检中…' : '开始巡检（含测试）'}
          </button>
          <button type="button" className="x-进化小钮" disabled={巡检中 || !状态?.启用} onClick={() => void 跑巡检(false)}>
            仅静态扫描
          </button>
          <button type="button" className="x-进化小钮" disabled={!巡检 || 巡检.项.length === 0} onClick={巡检转目标}>
            把高/中项填入目标
          </button>
        </div>
        {巡检 ? (
          <>
            <div className="x-进化指标 x-进化指标四">
              <div><span>扫描文件</span><strong>{巡检.扫描文件数}</strong></div>
              <div><span>新增 / 已修复</span><strong>{巡检.新增数} / {巡检.已修复数}</strong></div>
              <div><span>耗时</span><strong>{(巡检.耗时毫秒 / 1000).toFixed(1)}s</strong></div>
              <div><span>单元测试</span><strong>{巡检.测试运行 ? 巡检.测试说明 : '未运行'}</strong></div>
            </div>
            <p className="x-进化说明">{巡检.说明}{巡检.基线时间 ? ` · 基线 ${时间文(巡检.基线时间)}` : ''}</p>
            {巡检.项.length > 0 ? (
              <div className="x-进化列表">
                {巡检.项.slice(0, 80).map((项) => (
                  <article className="x-进化行" key={项.id}>
                    <div className="x-进化行主">
                      <strong>{项.类别} · {项.摘要}</strong>
                      <span className="x-进化等宽">{项.文件 || '全仓'}{项.行号 ? `:${项.行号}` : ''}</span>
                      <span className="x-进化行次">{项.规则} · {项.严重度}优先级</span>
                    </div>
                    <span className="x-进化徽">{项.严重度}</span>
                  </article>
                ))}
              </div>
            ) : (
              <div className="x-进化空">本次巡检没有发现项。{巡检.测试运行 ? ` ${巡检.测试说明}` : ''}</div>
            )}
            {巡检.项.length > 80 ? <p className="x-进化说明">仅显示前 80 项，共 {巡检.项.length} 项；完整结果在巡检 JSON 中。</p> : null}
          </>
        ) : (
          <div className="x-进化空">还没有巡检记录。先点「开始巡检（含测试）」或「仅静态扫描」。</div>
        )}
      </section>

      <section className="x-进化卡">
        <div className="x-进化卡头">
          <div>
            <h2>目标驱动与源码副本</h2>
            <p>
              先说目标，系统按历史胜率自动出课程、并行生成候选，只让人审结果；闭环默认在
              <code className="x-进化码">设置/数据/进化/源码副本</code> 上跑，回写由设置显式开启。
            </p>
          </div>
          <span className="x-进化徽" data-态={状态?.源码副本?.可用 ? '已提交' : '失败'}>
            {状态?.源码副本?.可用 ? '源码副本可用' : '源码副本未就绪'}
          </span>
        </div>
        <div className="x-进化目标行">
          <input
            className="x-输入 x-进化目标输入"
            value={目标}
            placeholder="例如：把重复 IPC 通道合并到域能力，不增加跨域 import"
            disabled={目标中 || !状态?.启用}
            onChange={(事件) => 设目标(事件.target.value)}
            onKeyDown={(事件) => {
              if (事件.key === 'Enter') void 按目标进化()
            }}
          />
          <button type="button" className="x-进化钮" data-主="是" disabled={动作忙 || !目标.trim() || !状态?.启用} onClick={() => void 按目标进化()}>
            {目标中 ? '按目标进化中…' : '按目标进化'}
          </button>
        </div>
        <div className="x-进化指标 x-进化指标四">
          <div><span>源码副本</span><strong>{状态?.源码副本?.可用 ? '就绪' : '未就绪'}</strong></div>
          <div><span>策略片段</span><strong>{状态?.策略片段数 ?? 0}</strong></div>
          <div><span>候选预算</span><strong>{状态?.最近进化场?.预算 ?? 3}</strong></div>
          <div><span>最近目标</span><strong>{状态?.最近目标?.状态 || '—'}</strong></div>
        </div>
        <p className="x-进化说明">
          {状态?.源码副本?.说明 || '首次访问进化时会创建源码副本；安装包 app.asar 内没有可写源码，必须能从源码目录启动或指定可写源码根。'}
        </p>
        {状态?.源码副本?.路径 ? <p className="x-进化说明 x-进化等宽">{状态.源码副本.路径}</p> : null}
        {状态?.最近进化场 ? (
          <div className="x-进化列表">
            {状态.最近进化场.排名.map((项) => (
              <article className="x-进化行" key={项.候选id}>
                <div className="x-进化行主">
                  <strong>{项.标题}</strong>
                  <span>风险 {项.风险分} · 价值 {项.价值分} · 建议{项.建议} · 综合 {项.综合得分}</span>
                  <span className="x-进化行次">{项.预检通过 ? '预检通过' : '预检未通过'} · {项.说明}</span>
                </div>
                <span className="x-进化徽">{状态.最近进化场?.胜者id === 项.候选id ? '胜者' : '归档'}</span>
              </article>
            ))}
          </div>
        ) : (
          <div className="x-进化空">还没有进化场记录。点上方「并行进化场」生成一组候选。</div>
        )}
      </section>

      <div className="x-进化双栏">
        <section className="x-进化卡">
          <div className="x-进化卡头">
            <div>
              <h2>闭环状态</h2>
              <p>最近一次闭环的风险分、验证门、快照与审计哈希。</p>
            </div>
            <span className="x-进化徽" data-态={最近?.阶段 || '空'}>{最近 ? 闭环摘要(最近) : '尚未运行'}</span>
          </div>
          {最近 ? (
            <>
              <div className="x-进化指标">
                <div><span>风险</span><strong>{风险文}</strong></div>
                <div><span>验证</span><strong>{验证文}</strong></div>
                <div><span>耗时</span><strong>{最近.耗时毫秒} ms</strong></div>
              </div>
              <dl className="x-进化明细">
                <div><dt>快照 id</dt><dd>{最近.快照id || '—'}</dd></div>
                <div><dt>候选 id</dt><dd>{最近.候选?.id || '—'}</dd></div>
                <div><dt>基因 id</dt><dd>{最近.基因id || '—'}</dd></div>
                <div><dt>审计哈希</dt><dd className="x-进化等宽">{最近.审计哈希 ? 最近.审计哈希.slice(0, 16) : '—'}</dd></div>
              </dl>
              <p className="x-进化说明">{最近.说明}</p>
              {最近.风险?.原因?.length ? (
                <div className="x-进化原因">
                  <span>世界模型：</span>
                  {最近.风险.价值分 !== undefined
                    ? `价值 ${最近.风险.价值分} · 建议${最近.风险.建议 || '不改'}；`
                    : ''}
                  {最近.风险.原因.join('；')}
                </div>
              ) : null}
              {最近.前瞻?.length ? (
                <div className="x-进化链条">
                  <span className="x-进化链名">beam 前瞻</span>
                  {最近.前瞻.map((节点) => (
                    <div className="x-进化链节" key={节点.深度}>
                      <span>深度 {节点.深度}</span>
                      <strong>{节点.节点}</strong>
                      <small>风险 {节点.风险} · 价值 {节点.价值} · {节点.说明}</small>
                    </div>
                  ))}
                </div>
              ) : null}
              {最近.反事实 ? (
                <dl className="x-进化反事实">
                  <div><dt>改前</dt><dd>{最近.反事实.改前}</dd></div>
                  <div><dt>改后</dt><dd>{最近.反事实.改后}</dd></div>
                  <div><dt>不改</dt><dd>{最近.反事实.不改}</dd></div>
                </dl>
              ) : null}
            </>
          ) : (
            <div className="x-进化空">还没有闭环记录。点右上角「跑一次闭环」开始；首次会先创建源码快照。</div>
          )}
        </section>

        <section className="x-进化卡">
          <div className="x-进化卡头">
            <div>
              <h2>基因与记忆链</h2>
              <p>Ed25519 签名基因 + SHA-256 哈希链，可跨实例导入导出。</p>
            </div>
            <button type="button" className="x-进化小钮" disabled={载入} onClick={() => void 刷新()}>校验</button>
          </div>
          <div className="x-进化校验" data-通过={基因?.通过 ? '是' : '否'}>
            <strong>{基因 ? (基因.通过 ? '校验通过' : '校验失败') : '未校验'}</strong>
            <span>{基因 ? `基因 ${基因.基因数} · 记忆块 ${基因.记忆链长度}` : '等待读取'}</span>
          </div>
          {基因?.失败?.length ? <div className="x-进化错">{基因.失败.join('；')}</div> : null}
          {状态?.基因看板 ? (
            <div className="x-进化指标 x-进化指标四">
              <div><span>活跃基因</span><strong>{状态.基因看板.活跃}</strong></div>
              <div><span>已淘汰</span><strong>{状态.基因看板.淘汰}</strong></div>
              <div><span>平均适应度</span><strong>{状态.基因看板.平均适应度}</strong></div>
              <div><span>策略片段</span><strong>{状态.基因看板.策略片段数}</strong></div>
            </div>
          ) : null}
          <p className="x-进化说明">
            适应度按采纳次数、存活时长与回滚关联计算；低适应度基因自动移入归档，不删除签名。成功轨迹会蒸馏成可复用策略片段，新候选先检索相似历史再推演。
          </p>
          <p className="x-进化说明">数据目录：<code className="x-进化码">{状态?.数据目录 || '设置/数据/进化'}</code></p>
        </section>
      </div>

      <section className="x-进化卡">
        <div className="x-进化卡头">
          <div>
            <h2>快照与一键回滚</h2>
            <p>快照由自改造.版本库创建；回滚前会自动留一版「回滚前快照」。</p>
          </div>
          <span className="x-进化徽">{快照.length} 个快照</span>
        </div>
        {快照.length === 0 ? (
          <div className="x-进化空">还没有源码快照。跑一次闭环会自动创建。</div>
        ) : (
          <div className="x-进化列表">
            {快照.map((项) => (
              <article className="x-进化行" key={项.id}>
                <div className="x-进化行主">
                  <strong className="x-进化等宽">{项.id}</strong>
                  <span>{项.reason || '未填写原因'}</span>
                  <span className="x-进化行次">{时间文(项.createdAt)} · {项.status}</span>
                </div>
                <button
                  type="button"
                  className="x-进化小钮"
                  disabled={动作忙 || 回滚中 === 项.id}
                  onClick={() => void 回滚(项.id)}
                >
                  {回滚中 === 项.id ? '回滚中…' : '一键回滚'}
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="x-进化双栏">
        <section className="x-进化卡">
          <div className="x-进化卡头">
            <div>
              <h2>工具库</h2>
              <p>L3 工具锻造生成的声明式工具；静态说明登记在技能库，不生成可执行脚本。</p>
            </div>
            <span className="x-进化徽">{工具.length} 个工具</span>
          </div>
          {工具.length === 0 ? (
            <div className="x-进化空">还没有工具。L3 工具锻造会写入 设置/数据/进化/工具。</div>
          ) : (
            <div className="x-进化列表">
              {工具.map((项) => (
                <article className="x-进化行" key={项.id}>
                  <div className="x-进化行主">
                    <strong>{项.名称}</strong>
                    <span>{项.描述}</span>
                    <span className="x-进化行次">{项.已入库 ? `已登记技能：${项.技能文件 || '—'}` : '尚未入库'} · {时间文(项.创建时间)}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="x-进化卡">
          <div className="x-进化卡头">
            <div>
              <h2>自博弈记录</h2>
              <p>甲方提案、乙方红队审查；有可用模型时走模型对抗，没有模型时明确降级为本地确定性策略。</p>
            </div>
            <button type="button" className="x-进化小钮" disabled={动作忙} onClick={() => void 跑自博弈()}>
              {对局中 ? '对抗中…' : '跑一场'}
            </button>
          </div>
          {对局 ? (
            <>
              <div className="x-进化指标 x-进化指标四">
                <div><span>模式</span><strong>{对局.模式 || '历史记录'}</strong></div>
                <div><span>甲方</span><strong>{对局.甲评分}</strong></div>
                <div><span>乙方</span><strong>{对局.乙评分}</strong></div>
                <div><span>胜者</span><strong>{对局.胜者}</strong></div>
              </div>
              <div className="x-进化指标 x-进化指标四">
                <div><span>难度</span><strong>{对局.Elo?.难度 || '—'}</strong></div>
                <div><span>甲 Elo</span><strong>{对局.Elo ? `${对局.Elo.甲Elo前} → ${对局.Elo.甲Elo后}` : '—'}</strong></div>
                <div><span>乙 Elo</span><strong>{对局.Elo ? `${对局.Elo.乙Elo前} → ${对局.Elo.乙Elo后}` : '—'}</strong></div>
                <div><span>排行榜</span><strong>{状态?.排行榜 ? `${状态.排行榜.甲.分数} / ${状态.排行榜.乙.分数}` : '—'}</strong></div>
              </div>
              <p className="x-进化说明">{对局.课程}</p>
              <div className="x-进化对局">
                <div><span>甲方案</span><pre>{对局.甲方案}</pre></div>
                <div><span>乙方案</span><pre>{对局.乙方案}</pre></div>
              </div>
            </>
          ) : (
            <div className="x-进化空">还没有本次运行记录。历史记录数：{状态?.自博弈数 ?? 0}。</div>
          )}
        </section>
      </div>
    </div>
  )
}

export default 进化页

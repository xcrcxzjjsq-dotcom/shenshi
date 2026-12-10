import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  改造版本,
  进化闭环结果,
  进化工具,
  进化基因校验,
  进化自博弈记录,
  进化状态,
  进化审计校验,
  进化议题,
  进化议题输入,
  进化议题状态,
  进化实验基线,
  发布决策,
  发布状态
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

function 带号(值: number, 单位 = ''): string {
  const 数 = Number(值) || 0
  return `${数 > 0 ? '+' : ''}${数}${单位}`
}

function 议题状态文(状态?: 进化议题状态): string {
  return 状态 || '待处理'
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
  const [重建中, 设重建中] = useState(false)
  const [对局中, 设对局中] = useState(false)
  const [巡检, 设巡检] = useState<巡检结果 | null>(null)
  const [巡检中, 设巡检中] = useState(false)
  const [议题, 设议题] = useState<进化议题[]>([])
  const [议题中, 设议题中] = useState(false)
  const [议题处理中, 设议题处理中] = useState(false)
  const [展开议题, 设展开议题] = useState('')
  const [选中议题, 设选中议题] = useState('')
  const [实验基线, 设实验基线] = useState<进化实验基线 | null>(null)
  const [发布, 设发布] = useState<发布状态 | null>(null)
  const [发布中, 设发布中] = useState('')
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
      桥.进化.审计校验(),
      桥.进化.议题列表(8),
      桥.发布.状态()
    ])
    const [状态结果, 快照结果, 工具结果, 基因结果, 审计结果, 议题结果, 发布结果] = 结果
    if (状态结果.status === 'fulfilled') 设状态(状态结果.value)
    if (快照结果.status === 'fulfilled') 设快照(快照结果.value)
    if (工具结果.status === 'fulfilled') 设工具(工具结果.value)
    if (基因结果.status === 'fulfilled') 设基因(基因结果.value)
    if (审计结果.status === 'fulfilled') 设审计(审计结果.value)
    if (议题结果.status === 'fulfilled') 设议题(议题结果.value)
    if (发布结果.status === 'fulfilled') 设发布(发布结果.value)
    const 失败 = 结果.find((项) => 项.status === 'rejected')
    if (失败?.status === 'rejected') 设错误(错误文本(失败.reason))
    设载入(false)
  }, [])

  useEffect(() => {
    void 刷新()
  }, [刷新])

  // 发布在后台构建/金丝雀/观察，页面只做只读轮询，不打断用户当前操作。
  useEffect(() => {
    const 定时 = window.setInterval(() => {
      void 桥.发布
        .状态()
        .then(设发布)
        .catch(() => {
          // 发布根尚未创建时保持空状态，不影响进化页其他区域
        })
    }, 8_000)
    return () => window.clearInterval(定时)
  }, [])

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

  const 读取诊断输入 = async (): Promise<进化议题输入> => {
    const [列表, 统计值, 评测值] = await Promise.all([
      桥.任务.列表(80),
      桥.任务.统计(),
      桥.工具.最近评测()
    ])
    return {
      统计: 统计值,
      异常: 列表
        .filter((项) => 项.status === '失败' || 项.status === '已停止' || 项.failedSteps > 0)
        .sort((甲, 乙) => (乙.endedAt || 乙.startedAt) - (甲.endedAt || 甲.startedAt))
        .slice(0, 12)
        .map((项) => ({
          id: 项.id,
          标题: 项.conversationTitle || 项.goal || 项.summary || '未命名运行',
          状态: 项.status,
          失败步数: 项.failedSteps,
          时间: 项.endedAt || 项.startedAt,
          会话id: 项.conversationId || undefined
        })),
      评测: 评测值.map((项) => ({
        id: 项.id,
        用例: 项.用例,
        期望: 项.期望,
        实际: 项.实际,
        正确: 项.正确,
        错误: 项.错误,
        时间: 项.时间
      })),
      采集时间: Date.now()
    }
  }

  const 采集议题 = async () => {
    if (议题中 || 目标中 || 跑中 || 场中 || 对局中 || 回滚中 || !状态?.启用) return
    设议题中(true)
    设错误('')
    try {
      const 结果 = await 桥.进化.议题(await 读取诊断输入())
      设议题(结果)
      提示(结果.length ? `已生成 ${结果.length} 条自进化议题` : '当前诊断没有高优先级议题')
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设议题中(false)
    }
  }

  const 更新局部议题 = (更新: 进化议题 | null): void => {
    if (!更新) return
    设议题((旧) => 旧.map((项) => (项.id === 更新.id ? 更新 : 项)))
  }

  const 标记议题 = async (项: 进化议题, 状态: '待处理' | '已转目标' | '已忽略') => {
    if (议题处理中) return
    设议题处理中(true)
    设错误('')
    try {
      const 更新 = await 桥.进化.议题标记(项.id, {
        状态,
        说明: 状态 === '已忽略' ? '用户从议题详情手动忽略' : 状态 === '待处理' ? '用户恢复为待处理' : '已关联目标'
      })
      更新局部议题(更新)
      提示(`议题「${项.标题}」已标记为${状态}`)
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设议题处理中(false)
    }
  }

  const 复测议题 = async (项: 进化议题, 重跑评测 = false) => {
    if (议题处理中) return
    if (重跑评测 && !window.confirm('重跑 13 项工具评测会真实调用当前模型，可能产生费用和数分钟等待。\n\n确认重跑并复测？')) return
    设议题处理中(true)
    设错误('')
    try {
      const 输入 = await 读取诊断输入()
      if (重跑评测) {
        const 评测值 = await 桥.工具.评测()
        输入.评测 = 评测值.map((项) => ({
          id: 项.id,
          用例: 项.用例,
          期望: 项.期望,
          实际: 项.实际,
          正确: 项.正确,
          错误: 项.错误,
          时间: 项.时间
        }))
        输入.采集时间 = Date.now()
      }
      const 更新 = await 桥.进化.议题复测(项.id, 输入)
      更新局部议题(更新)
      提示(更新?.复测 ? '复测已记录：对比只表示采集变化，不证明因果。' : '复测没有返回结果')
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设议题处理中(false)
    }
  }

  const 填入议题 = (项: 进化议题) => {
    设目标(项.目标)
    设实验基线(项.指标)
    设选中议题(项.id)
    提示(`已填入「${项.标题}」，实验前基线已记录；请确认目标后点「按目标进化」。`)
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
      const 记录 = await 桥.进化.按目标进化(
        文本,
        实验基线 ? { 来源: '议题', 基线: 实验基线, 议题id: 选中议题 || undefined } : { 议题id: 选中议题 || undefined }
      )
      提示(`目标${记录.状态}：${记录.说明}`)
      设目标('')
      设实验基线(null)
      设选中议题('')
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

  const 重建源码副本 = async () => {
    if (重建中 || 跑中 || 场中 || 目标中 || 回滚中 || 对局中) return
    if (
      !window.confirm(
        '从当前生产源码重建源码副本？\n\n这会丢弃副本里尚未回写的候选补丁，并重新建立源码基线；不会修改生产源码。重建后会写入审计。确认继续？'
      )
    ) {
      return
    }
    if (!占动作()) return
    设重建中(true)
    设错误('')
    try {
      const 结果 = await 桥.进化.重建源码副本()
      if (结果.可用) 提示(`源码副本已重建：${结果.文件数} 个文件，${结果.字节} 字节`)
      else 提示(结果.说明 || '源码副本重建失败', '错')
      await 刷新()
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设重建中(false)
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

  const 刷新发布 = async (): Promise<void> => {
    try {
      设发布(await 桥.发布.状态())
    } catch {
      设发布(null)
    }
  }

  const 触发发布 = async (立即应用: boolean): Promise<void> => {
    if (发布中 || !状态?.启用) return
    设发布中(立即应用 ? '构建并应用' : '构建候选')
    try {
      const 决策 = await 桥.发布.触发({ 来源: '手动', 立即应用 })
      提示(立即应用 ? `已开始构建 ${决策.版本id}，金丝雀通过后自动切换` : `已开始构建 ${决策.版本id}，金丝雀通过后等待确认`)
      await 刷新发布()
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设发布中('')
    }
  }

  const 应用待确认 = async (决策: 发布决策): Promise<void> => {
    if (发布中) return
    设发布中('应用')
    try {
      const 结果 = await 桥.发布.应用(决策.id)
      if (!结果.ok) throw new Error(结果.message || '应用失败')
      提示(`${决策.版本id} 已切换，应用会重启到启动器`)
      await 刷新发布()
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设发布中('')
    }
  }

  const 取消待确认 = async (决策: 发布决策): Promise<void> => {
    if (发布中) return
    设发布中('取消')
    try {
      const 结果 = await 桥.发布.取消(决策.id)
      if (!结果.ok) throw new Error(结果.message || '取消失败')
      提示(`${决策.版本id} 已取消`)
      await 刷新发布()
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设发布中('')
    }
  }

  const 回滚发布 = async (): Promise<void> => {
    if (发布中) return
    设发布中('回滚')
    try {
      const 结果 = await 桥.发布.回滚('用户从进化页手动回滚')
      if (!结果.ok) throw new Error(结果.message || '回滚失败')
      提示('已切回上一个 release，应用会重启到启动器')
      await 刷新发布()
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设发布中('')
    }
  }

  const 记录发布效果 = async (决策: 发布决策): Promise<void> => {
    if (发布中) return
    设发布中('效果')
    try {
      const 效果 = await 桥.发布.记录效果(决策.id)
      if (!效果) throw new Error('效果记录失败')
      提示(`效果：${效果.结论}（新样本 ${效果.新样本}）`)
      await 刷新()
    } catch (错误) {
      设错误(错误文本(错误))
    } finally {
      设发布中('')
    }
  }

  const 最近 = 状态?.最近闭环
  const 验证文 = 最近?.验证 ? `${最近.验证.通过数}/${最近.验证.总数}` : '—'
  const 风险文 = 最近?.风险 ? `${最近.风险.分数} · ${风险名(最近.风险.等级)}` : '—'
  const 动作忙 = 跑中 || 场中 || 目标中 || Boolean(回滚中) || 重建中 || 对局中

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

      <section className="x-进化卡 x-发布卡" aria-label="发布与自动回滚">
        <div className="x-进化卡头">
          <div>
            <h2>发布与自动回滚</h2>
            <p>
              进化闭环成功后按自治等级进入发布队列：构建独立 release → 金丝雀自验证 → 切换或等待确认 → 观察效果 →
              变差自动回滚。每次决策都写入<code className="x-进化码">设置/数据/进化/发布/账本</code>，不覆盖历史。
            </p>
          </div>
          <span className="x-进化徽" data-态={发布?.当前版本 ? '已提交' : '空'}>
            {发布?.当前版本 ? `当前 ${发布.当前版本}` : '未初始化'}
          </span>
        </div>

        <div className="x-发布指纹">
          <div>
            <span>当前 release</span>
            <strong>{发布?.当前版本 || '—'}</strong>
          </div>
          <div>
            <span>上一个 release</span>
            <strong>{发布?.上一个版本 || '无'}</strong>
          </div>
          <div>
            <span>自治等级</span>
            <strong>{发布?.自治等级 || '建议'}</strong>
          </div>
          <div>
            <span>今日预算</span>
            <strong>
              {发布?.今日已用 ?? 0} / {发布?.每日预算 ?? 3}
            </strong>
          </div>
        </div>

        <div className="x-发布路径">
          <span title={发布?.源码根 || ''}>源码：{发布?.源码根 || '未探测'}</span>
          <span title={发布?.发布根 || ''}>发布根：{发布?.发布根 || '未探测'}</span>
        </div>

        <div className="x-发布操作">
          <button
            type="button"
            className="x-进化钮"
            data-主="是"
            disabled={Boolean(发布中) || !状态?.启用}
            onClick={() => void 触发发布(false)}
          >
            {发布中 === '构建候选' ? '构建中…' : '构建候选'}
          </button>
          <button
            type="button"
            className="x-进化钮"
            disabled={Boolean(发布中) || !状态?.启用}
            onClick={() => void 触发发布(true)}
          >
            {发布中 === '构建并应用' ? '构建中…' : '构建并应用'}
          </button>
          <button type="button" className="x-进化钮" disabled={Boolean(发布中)} onClick={() => void 刷新发布()}>
            刷新发布状态
          </button>
          <button
            type="button"
            className="x-进化钮"
            disabled={Boolean(发布中) || !发布?.上一个版本}
            onClick={() => void 回滚发布()}
          >
            {发布中 === '回滚' ? '回滚中…' : '回滚到上一个'}
          </button>
        </div>

        {发布?.待确认 ? (
          <div className="x-发布待确认">
            <div>
              <strong>{发布.待确认.版本id}</strong>
              <span>金丝雀通过，等待确认切换</span>
              <small>{发布.待确认.金丝雀?.说明 || '无金丝雀说明'}</small>
            </div>
            <div className="x-发布待确认钮">
              <button type="button" className="x-进化钮" data-主="是" disabled={Boolean(发布中)} onClick={() => void 应用待确认(发布.待确认!)}>
                {发布中 === '应用' ? '切换中…' : '确认切换'}
              </button>
              <button type="button" className="x-进化钮" disabled={Boolean(发布中)} onClick={() => void 取消待确认(发布.待确认!)}>
                取消
              </button>
            </div>
          </div>
        ) : null}

        {发布?.最近决策 ? (
          <div className="x-发布决策">
            <div className="x-发布决策头">
              <strong>{发布.最近决策.版本id}</strong>
              <span data-态={发布.最近决策.阶段}>{发布.最近决策.阶段}</span>
              <small>{发布.最近决策.说明}</small>
            </div>
            <div className="x-发布决策元">
              <span>来源：{发布.最近决策.来源}</span>
              <span>金丝雀：{发布.最近决策.金丝雀 ? (发布.最近决策.金丝雀.ok ? '通过' : '未通过') : '未跑'}</span>
              <span>更新：{时间文(发布.最近决策.更新时间)}</span>
              {发布.最近决策.阶段 === '已发布' ? (
                <button type="button" className="x-发布文字钮" disabled={Boolean(发布中)} onClick={() => void 记录发布效果(发布.最近决策!)}>
                  {发布中 === '效果' ? '采集中…' : '采集效果'}
                </button>
              ) : null}
            </div>
            {发布.最近决策.日志.length ? (
              <pre className="x-发布日志">{发布.最近决策.日志.slice(-6).join('\n')}</pre>
            ) : null}
            {发布.最近决策.回滚原因 ? <div className="x-发布回滚因">回滚原因：{发布.最近决策.回滚原因}</div> : null}
          </div>
        ) : (
          <div className="x-进化空">还没有发布决策。进化成功后会自动排队，也可以手动构建候选。</div>
        )}

        {发布?.最近效果 ? (
          <div className="x-发布效果">
            <strong>最近效果：{发布.最近效果.结论}</strong>
            <span>新样本 {发布.最近效果.新样本}</span>
            <span>新增样本成功率 {发布.最近效果.基线成功率}% → {发布.最近效果.发布后成功率}%</span>
            <span>{发布.最近效果.说明}</span>
          </div>
        ) : null}
      </section>

      <section className="x-进化卡" aria-label="自进化议题">
        <div className="x-进化卡头">
          <div>
            <h2>自进化议题</h2>
            <p>
              从 P2 的运行诊断与工具评测失败中提取证据，生成可审阅的目标草案；生成过程不调用模型、不改源码，只写
              <code className="x-进化码">设置/数据/进化/议题</code>。
            </p>
          </div>
          <span className="x-进化徽" data-态={议题.length ? '已提交' : '空'}>
            {议题中 ? '生成中' : 议题.length ? `${议题.length} 条` : '未生成'}
          </span>
        </div>
        <div className="x-进化目标行">
          <button
            type="button"
            className="x-进化钮"
            data-主="是"
            disabled={议题中 || 动作忙 || !状态?.启用}
            onClick={() => void 采集议题()}
          >
            {议题中 ? '读取诊断中…' : '从诊断生成议题'}
          </button>
          <span className="x-进化说明">最近 80 条运行 · 当前 13 项工具评测 · 只读采集</span>
        </div>
        {议题.length ? (
          <div className="x-进化列表 x-进化议题列表">
            {议题.map((项) => {
              const 当前状态 = 议题状态文(项.状态)
              const 展开 = 展开议题 === 项.id
              return (
                <article className="x-进化行 x-进化议题行" key={项.id}>
                  <div className="x-进化行主">
                    <strong>{项.标题}</strong>
                    <span>{项.摘要}</span>
                    <span className="x-进化行次">
                      {[...new Set(项.依据.map((证据) => `${证据.类别}：${证据.标题}`))].slice(0, 2).join(' · ') || '按运行统计生成'}
                    </span>
                    <span className="x-进化行次">
                      失败 {项.指标.失败} · 成功率 {项.指标.成功率}% · 评测{' '}
                      {项.指标.评测通过率 === null ? '未测' : `${项.指标.评测通过}/${项.指标.评测总数}（${项.指标.评测通过率}%）`}
                    </span>
                    {项.复测 ? (
                      <span className="x-进化行次 x-进化议题复测行">
                        复测 {时间文(项.复测.时间)} · 较基线：失败 {带号(项.复测.对比.失败变化)} · 成功率 {带号(项.复测.对比.成功率变化, '%')} · 评测通过 {带号(项.复测.对比.评测通过变化)}
                      </span>
                    ) : null}
                  </div>
                  <div className="x-进化议题操作">
                    <span className="x-进化徽" data-级={项.优先级}>{项.优先级}</span>
                    <span className="x-进化徽" data-态={当前状态}>{当前状态}</span>
                    <button
                      type="button"
                      className="x-进化小钮"
                      disabled={动作忙 || 议题中 || 议题处理中 || !状态?.启用}
                      onClick={() => 填入议题(项)}
                    >
                      填入目标
                    </button>
                    <button
                      type="button"
                      className="x-进化小钮"
                      disabled={议题中 || 议题处理中}
                      onClick={() => 设展开议题(展开 ? '' : 项.id)}
                    >
                      {展开 ? '收起' : '详情'}
                    </button>
                  </div>
                  {展开 ? (
                    <div className="x-进化议题详情">
                      <div className="x-进化议题详情格">
                        <div><span>状态</span><strong>{当前状态}</strong></div>
                        <div><span>更新时间</span><strong>{时间文(项.更新时间)}</strong></div>
                        <div><span>目标记录</span><strong className="x-进化等宽">{项.目标id || '—'}</strong></div>
                      </div>
                      <p className="x-进化说明">
                        基线：失败 {项.指标.失败} · 成功率 {项.指标.成功率}% · 评测{' '}
                        {项.指标.评测通过率 === null ? '未测' : `${项.指标.评测通过}/${项.指标.评测总数}（${项.指标.评测通过率}%）`}
                      </p>
                      {项.复测 ? (
                        <p className="x-进化说明">
                          最近复测 {时间文(项.复测.时间)}：失败 {项.复测.指标.失败} · 成功率 {项.复测.指标.成功率}% · 评测{' '}
                          {项.复测.指标.评测通过率 === null ? '未测' : `${项.复测.指标.评测通过}/${项.复测.指标.评测总数}（${项.复测.指标.评测通过率}%）`}
                          <br />
                          与基线差：失败 {带号(项.复测.对比.失败变化)} · 成功率 {带号(项.复测.对比.成功率变化, '%')} · 评测通过{' '}
                          {带号(项.复测.对比.评测通过变化)} · 评测通过率{' '}
                          {项.复测.对比.评测通过率变化 === null ? '未测' : 带号(项.复测.对比.评测通过率变化, '%')}。只表示采集变化，不证明因果。
                        </p>
                      ) : (
                        <p className="x-进化说明">还没有复测记录。复测只采集当前诊断；需要证明模型选型变化时，再重跑 13 项评测。</p>
                      )}
                      <div className="x-进化议题详情钮">
                        <button
                          type="button"
                          className="x-进化小钮"
                          disabled={议题中 || 议题处理中}
                          onClick={() => void 标记议题(项, 项.状态 === '已忽略' ? '待处理' : '已忽略')}
                        >
                          {项.状态 === '已忽略' ? '恢复待处理' : '忽略议题'}
                        </button>
                        <button
                          type="button"
                          className="x-进化小钮"
                          disabled={议题中 || 议题处理中}
                          onClick={() => void 复测议题(项)}
                        >
                          复测当前指标
                        </button>
                        <button
                          type="button"
                          className="x-进化小钮"
                          disabled={议题中 || 议题处理中}
                          onClick={() => void 复测议题(项, true)}
                        >
                          重跑 13 项并复测
                        </button>
                      </div>
                    </div>
                  ) : null}
                </article>
              )
            })}
          </div>
        ) : (
          <div className="x-进化空">还没有议题。点「从诊断生成议题」读取最近失败与评测结果。</div>
        )}
        <p className="x-进化说明">
          议题详情维护「待处理 / 已转目标 / 已忽略 / 已复测」；复测对比只表示采集变化，不证明因果。填入目标后仍需你确认「按目标进化」，才会创建快照、真实代码候选与验证记录。
        </p>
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
          <textarea
            className="x-输入 x-进化目标输入"
            rows={5}
            value={目标}
            placeholder="例如：把重复 IPC 通道合并到域能力，不增加跨域 import；Ctrl+Enter 运行"
            disabled={目标中 || !状态?.启用}
            onChange={(事件) => {
              设目标(事件.target.value)
              if (实验基线) 设实验基线(null)
              if (选中议题) 设选中议题('')
            }}
            onKeyDown={(事件) => {
              if (事件.key === 'Enter' && (事件.ctrlKey || 事件.metaKey)) {
                事件.preventDefault()
                void 按目标进化()
              }
            }}
          />
          <button type="button" className="x-进化钮" data-主="是" disabled={动作忙 || !目标.trim() || !状态?.启用} onClick={() => void 按目标进化()}>
            {目标中 ? '按目标进化中…' : '按目标进化'}
          </button>
        </div>
        {实验基线 ? (
          <p className="x-进化说明">
            已带实验前基线：失败 {实验基线.失败} · 成功率 {实验基线.成功率}% · 评测{' '}
            {实验基线.评测通过率 === null ? '未测' : `${实验基线.评测通过}/${实验基线.评测总数}（${实验基线.评测通过率}%）`}。基线只记录，不代表改动后结果。
          </p>
        ) : null}
        <div className="x-进化指标 x-进化指标四">
          <div><span>源码副本</span><strong>{状态?.源码副本?.可用 ? '就绪' : '未就绪'}</strong></div>
          <div><span>策略片段</span><strong>{状态?.策略片段数 ?? 0}</strong></div>
          <div><span>候选预算</span><strong>{状态?.最近进化场?.预算 ?? 3}</strong></div>
          <div><span>最近目标</span><strong>{状态?.最近目标?.状态 || '—'}</strong></div>
        </div>
        <p className="x-进化说明">
          {状态?.源码副本?.说明 || '首次访问进化时会创建源码副本；安装包 app.asar 内没有可写源码，必须能从源码目录启动或指定可写源码根。'}
        </p>
        {状态?.最近目标?.基线 ? (
          <p className="x-进化说明">
            最近目标基线（{状态.最近目标.来源 || '手动'}）：失败 {状态.最近目标.基线.失败} · 成功率 {状态.最近目标.基线.成功率}% · 评测{' '}
            {状态.最近目标.基线.评测通过率 === null
              ? '未测'
              : `${状态.最近目标.基线.评测通过}/${状态.最近目标.基线.评测总数}（${状态.最近目标.基线.评测通过率}%）`}。这是实验前记录，不是改动后结果。
          </p>
        ) : null}
        {状态?.源码副本?.路径 ? <p className="x-进化说明 x-进化等宽">{状态.源码副本.路径}</p> : null}
        <div className="x-进化目标行">
          <button
            type="button"
            className="x-进化小钮"
            disabled={动作忙 || !状态?.启用}
            onClick={() => void 重建源码副本()}
          >
            {重建中 ? '重建中…' : '从生产源码重建副本'}
          </button>
          <span className="x-进化说明">会丢弃副本内未回写的候选补丁；不修改生产源码。</span>
        </div>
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

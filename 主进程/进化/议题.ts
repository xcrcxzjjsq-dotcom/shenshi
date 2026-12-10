import type { 发布效果, 进化议题, 进化议题复测, 进化议题输入, 进化议题状态 } from '../../共享/类型'
import { 对比基线, 归整基线, 生成进化议题 } from '../../共享/进化议题'
import { 追加进化审计 } from './审计'
import { 进化目录, 读进化JSON, 读进化JSON目录, 写进化JSON } from './数据'

const 议题目录 = 进化目录('议题')
const 合法状态 = new Set<进化议题状态>(['待处理', '已转目标', '已忽略', '已复测'])

/** 发布效果由发布层写盘；议题入口只读注入，避免 UI 传假数据。 */
function 读取最近发布效果(): 发布效果 | undefined {
  return 读进化JSON<发布效果>(进化目录('发布', '效果', '最近效果.json')) || undefined
}

function 议题文件(id: string): string {
  const 安全 = String(id || '').replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]/g, '').slice(0, 80)
  return `${议题目录}/${安全 || '议题'}.json`
}

/** 只收诊断需要的字段，避免把任务详情、用户原文和步骤大对象写进议题库 */
function 清洗输入(输入: 进化议题输入): 进化议题输入 {
  const 统计 = 输入?.统计 || ({} as 进化议题输入['统计'])
  const 异常 = (Array.isArray(输入?.异常) ? 输入.异常 : []).slice(0, 80).map((项) => ({
    id: String(项?.id || '').slice(0, 80),
    标题: String(项?.标题 || '').slice(0, 200),
    状态: String(项?.状态 || '').slice(0, 30),
    失败步数: Number(项?.失败步数) || 0,
    时间: Number(项?.时间) || 0,
    会话id: String(项?.会话id || '').slice(0, 80) || undefined
  }))
  const 评测 = (Array.isArray(输入?.评测) ? 输入.评测 : []).slice(0, 200).map((项) => ({
    id: String(项?.id || '').slice(0, 100),
    用例: String(项?.用例 || '').slice(0, 100),
    期望: String(项?.期望 || '').slice(0, 160),
    实际: String(项?.实际 || '').slice(0, 160),
    正确: 项?.正确 === true,
    错误: String(项?.错误 || '').slice(0, 500),
    时间: Number(项?.时间) || 0
  }))
  return {
    统计: {
      total: Number(统计.total) || 0,
      success: Number(统计.success) || 0,
      failed: Number(统计.failed) || 0,
      stopped: Number(统计.stopped) || 0,
      running: Number(统计.running) || 0,
      successRate: Number(统计.successRate) || 0,
      avgDurationMs: Number(统计.avgDurationMs) || 0
    },
    异常,
    评测,
    采集时间: Number(输入?.采集时间) || Date.now(),
    最近发布效果: 读取最近发布效果() || 输入?.最近发布效果
  }
}

function 归一议题(项: 进化议题): 进化议题 {
  const 状态 = 合法状态.has(项?.状态 as 进化议题状态) ? (项.状态 as 进化议题状态) : '待处理'
  return {
    ...项,
    状态,
    目标id: String(项?.目标id || '').trim() || undefined,
    处理时间: Number(项?.处理时间) || undefined,
    处理说明: String(项?.处理说明 || '').trim() || undefined,
    复测: 项?.复测 && Number(项.复测.时间) > 0 ? 项.复测 : undefined
  }
}

function 读取全部议题(): 进化议题[] {
  return 读进化JSON目录<进化议题>(议题目录).map(归一议题)
}

function 读取一个议题(id: string): 进化议题 | null {
  try {
    const 项 = 读进化JSON<进化议题>(议题文件(id))
    return 项?.id && 项?.标题 && 项?.目标 ? 归一议题(项) : null
  } catch {
    return null
  }
}

/** 读取最近议题，按更新时间倒序；坏文件由数据层跳过 */
export function 读取进化议题(上限 = 10): 进化议题[] {
  const 限制 = Math.max(1, Math.min(30, Math.trunc(Number(上限) || 10)))
  return 读取全部议题()
    .filter((项) => Boolean(项?.id && 项?.标题 && 项?.目标))
    .sort((甲, 乙) => (Number(乙.更新时间) || 0) - (Number(甲.更新时间) || 0))
    .slice(0, 限制)
}

/** 议题生命周期动作；只写议题目录，不创建快照、不改源码 */
export type 议题动作结果 = 进化议题[] | 进化议题 | null

export function 执行议题动作(
  动作:
    | { 动作: '生成'; 输入: 进化议题输入 }
    | { 动作: '列表'; 上限?: number }
    | {
        动作: '标记'
        id: string
        状态: '待处理' | '已转目标' | '已忽略'
        目标id?: string
        说明?: string
      }
    | { 动作: '复测'; id: string; 输入: 进化议题输入 }
): 议题动作结果 {
  if (动作?.动作 === '列表') return 读取进化议题(动作.上限)
  if (动作?.动作 === '标记') {
    const 旧 = 读取一个议题(动作.id)
    if (!旧) return null
    if (!['待处理', '已转目标', '已忽略'].includes(动作.状态)) return null
    const 时间 = Date.now()
    const 更新: 进化议题 = {
      ...旧,
      状态: 动作.状态,
      目标id: String(动作.目标id || 旧.目标id || '').trim() || undefined,
      处理时间: 时间,
      处理说明: String(动作.说明 || '').trim().slice(0, 500) || undefined,
      更新时间: 时间
    }
    写进化JSON(议题文件(更新.id), 更新)
    追加进化审计('进化.议题', 更新.id, 动作.状态, {
      目标id: 更新.目标id || '',
      说明: 更新.处理说明 || ''
    })
    return 更新
  }
  if (动作?.动作 === '复测') {
    const 旧 = 读取一个议题(动作.id)
    if (!旧) return null
    const 指标 = 归整基线(清洗输入(动作.输入))
    const 对比 = 对比基线(旧.指标, 指标)
    const 时间 = Date.now()
    const 复测: 进化议题复测 = {
      时间,
      指标,
      对比,
      说明: `当前采集：失败 ${指标.失败}、成功率 ${指标.成功率}%、评测 ${指标.评测通过}/${指标.评测总数}（${指标.评测通过率 === null ? '未测' : `${指标.评测通过率}%`}）；与基线之差只表示采集变化，不证明因果。`
    }
    const 更新: 进化议题 = {
      ...旧,
      状态: 旧.状态 === '已忽略' || 旧.状态 === '已转目标' ? 旧.状态 : '已复测',
      复测,
      更新时间: 时间
    }
    写进化JSON(议题文件(更新.id), 更新)
    追加进化审计('进化.议题', 更新.id, '复测', {
      基线: 旧.指标,
      当前: 指标,
      对比
    })
    return 更新
  }
  if (动作?.动作 !== '生成') return []
  const 输入 = 清洗输入(动作.输入)
  const 现有 = new Map(读取全部议题().map((项) => [项.id, 项]))
  const 时间 = Date.now()
  const 结果 = 生成进化议题(输入, 时间).map((项): 进化议题 => {
    const 旧 = 现有.get(项.id)
    return {
      ...项,
      创建时间: Number(旧?.创建时间) || 项.创建时间,
      更新时间: 时间,
      状态: 旧?.状态 || '待处理',
      目标id: 旧?.目标id,
      处理时间: 旧?.处理时间,
      处理说明: 旧?.处理说明,
      复测: 旧?.复测
    }
  })
  for (const 项 of 结果) 写进化JSON(议题文件(项.id), 项)
  追加进化审计(
    '进化.议题',
    '运行诊断 / 工具评测',
    结果.length ? `生成 ${结果.length} 条` : '未发现议题',
    {
      ids: 结果.map((项) => 项.id),
      scores: 结果.map((项) => ({ id: 项.id, 优先级: 项.优先级, 评分: 项.评分, 状态: 项.状态 })),
      指标: 结果[0]?.指标 || null
    }
  )
  return 结果
}

import type { 待你处理项, 待你处理原因 } from './类型'

/** 同一会话命中多个来源时，先保更高的处理优先级，再取更新的时间。 */
const 原因优先级: Record<待你处理原因, number> = {
  确认: 50,
  发布: 40,
  维护: 30,
  失败: 20,
  提醒: 10
}

function 项键(项: 待你处理项): string {
  if (项.conversationId) return `会话:${项.conversationId}`
  // 全局维护/提醒常因每次巡检生成新 id，但标题和说明相同；按内容收口，避免等待队列虚高。
  return [项.原因, 项.标题, 项.说明].join('|')
}

/**
 * 只做纯归并：会话项每个会话只留一条，全局项按业务 id 去重。
 * 前端只消费结果，不再靠任务状态或置顶字段猜「等待你」。
 */
export function 归并待你处理(项们: 待你处理项[]): 待你处理项[] {
  const 结果 = new Map<string, 待你处理项>()
  for (const 项 of 项们) {
    if (!项 || !项.标题 || !Number.isFinite(项.时间)) continue
    const 键 = 项键(项)
    const 旧 = 结果.get(键)
    if (!旧) {
      结果.set(键, 项)
      continue
    }
    const 新优先 = 原因优先级[项.原因] || 0
    const 旧优先 = 原因优先级[旧.原因] || 0
    if (新优先 > 旧优先 || (新优先 === 旧优先 && 项.时间 > 旧.时间)) {
      结果.set(键, 项)
    }
  }
  return [...结果.values()].sort((甲, 乙) => 乙.时间 - 甲.时间)
}

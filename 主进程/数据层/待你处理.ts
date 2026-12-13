import type { 待你处理项 } from '../../共享/类型'
import { 归并待你处理 } from '../../共享/待你处理'
import { 是活动维护工单 } from '../../共享/维护规则'
import { 待确认列表 } from '../确认管理'
import { 读取维护工单 } from '../进化/维护'
import { 读取发布状态 } from '../发布/发布'
import { 任务列表 } from './任务仓库'
import { 列表提醒 } from './提醒仓库'
import { 列出会话 } from './会话仓库'

/**
 * 「等待你」只读聚合。
 *
 * 所有数据都取自现有业务账本，不在前端按任务状态猜；返回后由纯函数归并，
 * 同一会话只留优先级最高的一条，全局维护/发布/提醒项保留各自业务 id。
 */
export function 读取待你处理(): 待你处理项[] {
  const 项们: 待你处理项[] = []
  const 现在 = Date.now()
  // 失败任务可能比会话活得更久；已删除会话的历史失败记录不再进入等待你，
  // 否则列表会显示一个无法跳转、也无法处理的空任务。
  const 会话ids = new Set(列出会话().map((会话) => 会话.id))

  for (const 确认 of 待确认列表()) {
    if (!确认.会话id || !会话ids.has(确认.会话id)) continue
    项们.push({
      conversationId: 确认.会话id,
      原因: '确认',
      标题: 确认.标题,
      说明: 确认.说明,
      时间: 确认.创建时间,
      跳转目标: { 面: '对话', 会话id: 确认.会话id }
    })
  }

  for (const 任务 of 任务列表(120)) {
    if (任务.status !== '失败' || !任务.conversationId) continue
    const 会话id = String(任务.conversationId || '').trim()
    if (!会话id || 会话id === '[object Object]') continue
    if (!会话ids.has(会话id)) continue
    项们.push({
      conversationId: 会话id,
      原因: '失败',
      标题: 任务.conversationTitle || '任务失败',
      说明: 任务.summary || 任务.goal || '本轮失败，等待你查看',
      时间: 任务.endedAt || 任务.startedAt || 现在,
      跳转目标: { 面: '对话', 会话id, 任务id: 任务.id }
    })
  }

  for (const 工单 of 读取维护工单()) {
    if (!是活动维护工单(工单)) continue
    项们.push({
      conversationId: '',
      原因: '维护',
      标题: 工单.标题,
      说明: 工单.摘要 || 工单.说明 || `维护工单 ${工单.状态}`,
      时间: 工单.更新时间 || 工单.创建时间,
      跳转目标: { 面: 'Agent', 工单id: 工单.id }
    })
  }

  try {
    const 待确认 = 读取发布状态().待确认
    if (待确认) {
      项们.push({
        conversationId: '',
        原因: '发布',
        标题: `发布待确认：${待确认.版本}`,
        说明: 待确认.说明 || '版本已准备好，等待你决定是否应用',
        时间: 待确认.更新时间 || 待确认.创建时间,
        跳转目标: { 面: '进化', 版本id: 待确认.版本id }
      })
    }
  } catch {
    // 发布配置未就绪时不伪造发布待办；其它来源仍照常返回。
  }

  for (const 提醒 of 列表提醒()) {
    if (提醒.done || !提醒.dueAt) continue
    项们.push({
      conversationId: '',
      原因: '提醒',
      标题: 提醒.title,
      说明: 提醒.note || '到期提醒',
      时间: 提醒.dueAt,
      跳转目标: { 面: '收件箱', 提醒id: 提醒.id }
    })
  }

  return 归并待你处理(项们)
}

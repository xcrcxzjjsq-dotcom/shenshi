/** 任务状态通知的纯规则：分类、标题、正文、去重键，不依赖 Electron，便于单测。 */

export interface 任务通知输入 {
  runId: string
  会话标题: string
  目标: string
  状态: string
  摘要?: string
  开始时间?: number
  结束时间?: number
}

export interface 任务通知计划 {
  通知键: string
  分类: '信息' | '紧急'
  标题: string
  正文: string
  状态文案: string
}

function 清理(值: unknown, 上限: number): string {
  return String(值 ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 上限)
}

function 状态文案(状态: string): { 文案: string; 分类: '信息' | '紧急'; 前缀: string } {
  if (状态 === '成功' || 状态 === '已完成' || 状态 === '完成') {
    return { 文案: '已完成', 分类: '信息', 前缀: '任务完成' }
  }
  if (状态 === '失败') {
    return { 文案: '已失败', 分类: '紧急', 前缀: '任务失败' }
  }
  if (状态 === '已停止') {
    return { 文案: '已停止', 分类: '信息', 前缀: '任务已停止' }
  }
  return { 文案: '已中断', 分类: '紧急', 前缀: '任务中断' }
}

/** 同一 run 的同一终态只生成一次通知；不同终态各自独立，避免真实状态变化被吞掉。 */
export function 任务通知键(runId: string, 状态: string): string {
  return `${清理(runId, 200)}::${清理(状态, 40)}`
}

export function 生成任务通知计划(输入: 任务通知输入): 任务通知计划 {
  const 标题源 = 清理(输入.会话标题, 80)
  const 目标 = 清理(输入.目标, 120)
  const 摘要 = 清理(输入.摘要, 220)
  const 状态 = 状态文案(清理(输入.状态, 20) || '已中断')
  const 通知键 = 任务通知键(输入.runId, 输入.状态)
  const 名称 = 标题源 || 目标 || '未命名任务'
  const 标题 = `${状态.前缀}：${名称}`.slice(0, 120)
  const 正文 = [目标 && 目标 !== 名称 ? `目标：${目标}` : '', 摘要 ? `结果：${摘要}` : '', `状态：${状态.文案}`]
    .filter(Boolean)
    .join('；')
    .slice(0, 300)
  return { 通知键, 分类: 状态.分类, 标题, 正文: 正文 || `状态：${状态.文案}`, 状态文案: 状态.文案 }
}

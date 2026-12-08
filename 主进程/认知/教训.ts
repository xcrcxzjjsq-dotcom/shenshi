/**
 * 失败教训：与成功技能分开存。
 *
 * 失败任务不生成可执行技能，只沉淀「下次遇到同类目标先检查什么」。
 * 这不是为了包装失败，而是让任务账本的失败信息在驾驶舱里可复用。
 */
import type { 认知教训 } from '../../共享/认知'
import { 取任务 } from '../数据层/任务仓库'
import { 记录教训 } from './仓库'

function 分类(文本: string, 状态: string): 认知教训['分类'] {
  if (状态 === '已停止') return '用户停止'
  if (/超时|timeout|timed out|ETIMEDOUT/i.test(文本)) return '超时'
  if (/权限|拒绝|denied|forbidden|EPERM|EACCES/i.test(文本)) return '权限'
  if (/模型|API|token|额度|rate limit|429|500|502|503/i.test(文本)) return '模型'
  if (/工具|命令|command|ENOENT|not found|执行失败/i.test(文本)) return '工具'
  return '未知'
}

function 建议(分类值: 认知教训['分类']): string {
  if (分类值 === '超时') return '把任务拆小，先做只读检查；长命令改用可中断的分段执行。'
  if (分类值 === '权限') return '先确认目标路径和当前权限，避免重复执行被拒绝的动作。'
  if (分类值 === '模型') return '检查模型连通性、额度和上下文长度；必要时降级到备用模型。'
  if (分类值 === '工具') return '先验证工具名和参数 JSON，再执行；失败后不要原样重试。'
  if (分类值 === '用户停止') return '记录停止前的步骤和产物，续跑时从最后一个成功步骤继续。'
  return '查看任务步骤里的第一条失败，先复现再修改，不要从头重跑。'
}

export function 记录任务教训(runId: string, 状态: string): 认知教训 | null {
  const 任务 = 取任务(runId)
  if (!任务) return null
  const 错误 = (任务.steps || [])
    .filter((步骤) => 步骤.error)
    .map((步骤) => `${步骤.seq}. ${步骤.title || 步骤.tool}：${步骤.error}`)
    .join('\n')
    .slice(0, 1600)
  const 文本 = `${错误} ${任务.summary || ''} ${状态}`
  const 分类值 = 分类(文本, 状态)
  return 记录教训({
    runId,
    目标: 任务.goal.slice(0, 1000),
    分类: 分类值,
    错误: 错误 || 任务.summary || `任务状态：${状态}`,
    建议: 建议(分类值),
    创建时间: Date.now()
  })
}

import type {
  维护工单,
  维护工单记录,
  维护工单状态,
  维护自动设置
} from './类型'

/** 默认保守：自动巡检开、自动验证/发布关，用户显式开启才闭环 */
export const 默认维护自动设置: 维护自动设置 = {
  启用: true,
  间隔小时: 6,
  首次延迟秒: 45,
  自动验证: false,
  自动发布: false
}

function 布尔(值: unknown, 默认: boolean): boolean {
  return typeof 值 === 'boolean' ? 值 : 默认
}

function 数(值: unknown, 默认: number, 最小: number, 最大: number): number {
  const 结果 = Number(值)
  if (!Number.isFinite(结果)) return 默认
  return Math.min(最大, Math.max(最小, 结果))
}

/** 主进程和设置页共用同一套收口，避免旧配置文件写出非法周期 */
export function 规范维护自动设置(值: unknown): 维护自动设置 {
  const 原 = 值 && typeof 值 === 'object' ? (值 as Partial<维护自动设置>) : {}
  const 自动验证 = 布尔(原.自动验证, 默认维护自动设置.自动验证)
  return {
    启用: 布尔(原.启用, 默认维护自动设置.启用),
    间隔小时: Math.round(数(原.间隔小时, 默认维护自动设置.间隔小时, 1, 24)),
    首次延迟秒: Math.round(数(原.首次延迟秒, 默认维护自动设置.首次延迟秒, 5, 600)),
    自动验证,
    // 自动发布必须建立在独立验证通过之上，不能绕过验证直接发布。
    自动发布: 自动验证 && 布尔(原.自动发布, 默认维护自动设置.自动发布)
  }
}

export function 规范维护状态(值: unknown): 维护工单状态 {
  return 值 === '待处理' || 值 === '分析中' || 值 === '待验证' || 值 === '待发布' || 值 === '已解决' || 值 === '已忽略'
    ? 值
    : '待处理'
}

export function 是活动维护工单(项: Pick<维护工单, '状态'>): boolean {
  return 项.状态 !== '已解决' && 项.状态 !== '已忽略'
}

const 允许跳转: Record<维护工单状态, 维护工单状态[]> = {
  待处理: ['分析中', '待验证', '待发布', '已解决', '已忽略'],
  分析中: ['待处理', '待验证', '待发布', '已解决', '已忽略'],
  待验证: ['待处理', '待发布', '已解决', '已忽略'],
  待发布: ['待处理', '待验证', '已解决', '已忽略'],
  已解决: ['待处理'],
  已忽略: ['待处理']
}

/** 维护工单只允许有意义的推进，避免误点把已解决直接改回分析中 */
export function 是合法维护跳转(旧: 维护工单状态, 新: 维护工单状态): boolean {
  return 旧 === 新 || 允许跳转[旧].includes(新)
}

/**
 * 自动发布只认「工单绑定的改造版本」和「待确认候选的版本id」完全一致。
 * 旧候选没有版本id、或者候选来自另一次改造，都不允许自动应用。
 */
export function 候选属于维护版本(
  工单版本id: string | undefined,
  候选: { 版本id?: string } | null | undefined
): boolean {
  const 目标 = String(工单版本id || '').trim()
  const 候选版本 = String(候选?.版本id || '').trim()
  return Boolean(目标 && 候选版本 && 目标 === 候选版本)
}

/** 追加一条处理记录，空动作不写；只保留最近 20 条，避免工单文件无限膨胀 */
export function 追加维护处理记录(
  记录: 维护工单记录[] | undefined,
  动作: string,
  说明?: string
): 维护工单记录[] {
  const 动作文 = String(动作 || '').trim().slice(0, 40)
  if (!动作文) return (记录 || []).slice(-20)
  const 新记录: 维护工单记录 = {
    时间: Date.now(),
    动作: 动作文,
    ...(String(说明 || '').trim() ? { 说明: String(说明).trim().slice(0, 300) } : {})
  }
  return [...(记录 || []), 新记录].slice(-20)
}

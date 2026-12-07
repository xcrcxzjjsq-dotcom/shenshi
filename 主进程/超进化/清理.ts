import fs from 'node:fs'
import path from 'node:path'
import type { 操作结果 } from '../../共享/类型'
import { 超进化目录 } from './数据'
import { 刷新源码副本元数据 } from './源码副本'

/**
 * 测试数据清零：先把可审计的历史整体移到 设置/数据/超进化归档/清零-时间，
 * 再重建空数据根。源码副本保留，避免下次跑闭环重新复制 5 MB 源码。
 *
 * 只处理超进化域自己的数据与自改造版本快照；不删技能库、配置或源码。
 */
export function 清理超进化测试数据(): 操作结果 & { 归档目录?: string } {
  const 数据根 = path.dirname(超进化目录())
  const 时间 = new Date().toISOString().replace(/[:.]/g, '-')
  const 归档目录 = path.join(数据根, '超进化归档', `清零-${时间}`)
  const 项目 = ['候选', '基因', '工具', '自博弈', '记忆链', '验证报告', '审计', '策略', '进化场', '目标']
  let 移动 = 0
  const 失败: string[] = []
  const 搬 = (源: string, 目标: string, 名: string): void => {
    if (!fs.existsSync(源)) return
    try {
      fs.renameSync(源, 目标)
      移动 += 1
    } catch (错误) {
      失败.push(`${名}：${错误 instanceof Error ? 错误.message : String(错误)}`)
    }
  }
  try {
    fs.mkdirSync(归档目录, { recursive: true })
    for (const 名 of 项目) {
      搬(path.join(超进化目录(), 名), path.join(归档目录, 名), 名)
    }
    const 状态 = path.join(超进化目录(), '状态.json')
    搬(状态, path.join(归档目录, '状态.json'), '状态.json')
    // 自改造快照属于测试闭环的一部分；归档而不是删除，保留回滚证据
    const 版本根 = path.join(path.dirname(数据根), '自改造', '版本')
    搬(版本根, path.join(归档目录, '自改造-版本'), '自改造-版本')
    // 闭环会把候选写进源码副本；它是测试产物，不能留在下一次的差分基线里
    const 副本候选 = path.join(超进化目录(), '源码副本', '当前', '主进程', '超进化', '候选')
    try {
      fs.rmSync(副本候选, { recursive: true, force: true })
      刷新源码副本元数据()
    } catch (错误) {
      失败.push(`源码副本候选：${错误 instanceof Error ? 错误.message : String(错误)}`)
    }
    fs.mkdirSync(超进化目录(), { recursive: true })
    fs.writeFileSync(
      path.join(归档目录, '清零说明.json'),
      JSON.stringify(
        { 时间: Date.now(), 移动项: 移动, 失败, 说明: '超进化测试数据清零；源码副本保留，归档可审阅' },
        null,
        2
      ),
      'utf8'
    )
    return {
      ok: 失败.length === 0,
      message:
        失败.length === 0
          ? `测试数据已清零，归档 ${归档目录}`
          : `测试数据未完全清零：${失败.slice(0, 5).join('；')}${失败.length > 5 ? '；…' : ''}；归档 ${归档目录}`,
      归档目录
    }
  } catch (错误) {
    return { ok: false, message: `清零失败：${错误 instanceof Error ? 错误.message : String(错误)}`, 归档目录 }
  }
}

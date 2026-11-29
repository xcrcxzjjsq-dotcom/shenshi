import { 读取编码概览 } from './工作区'
import { 建立符号索引, 查找符号引用, 映射测试文件, type 符号索引, type 符号引用结果, type 测试映射结果 } from './符号表'

/**
 * 仓库图查询服务：给 IPC 用。
 * 索引一次要读 300 个文件（约 1~3 秒），这里按「根目录 + 60 秒」缓存，点符号查引用时不用重建。
 */

const 缓存有效期 = 60_000
let 缓存: { 根: string; 索引: 符号索引; 时间: number } | null = null

export function 清符号缓存(): void {
  缓存 = null
}

export async function 取符号索引(选项: { 强制?: boolean; 上限?: number } = {}): Promise<符号索引> {
  const 概览 = 读取编码概览()
  if (!概览.根目录) {
    return {
      ok: false,
      错误: '还没有选择编码工作区目录',
      根: '',
      文件: [],
      文件数: 0,
      符号数: 0,
      跳过: 0,
      跳过的tsx: 0,
      截断: false,
      耗时毫秒: 0,
      说明: '还没有选择编码工作区目录'
    }
  }
  if (!选项.强制 && 缓存 && 缓存.根 === 概览.根目录 && Date.now() - 缓存.时间 < 缓存有效期) return 缓存.索引
  const 索引 = await 建立符号索引(概览.根目录, { 文件上限: 选项.上限 })
  if (索引.ok) 缓存 = { 根: 概览.根目录, 索引, 时间: Date.now() }
  else 缓存 = null
  return 索引
}

export async function 查符号引用(名称: string): Promise<符号引用结果> {
  const 索引 = await 取符号索引()
  if (!索引.ok) return { 名称: String(名称 || ''), 定义在: [], 引用者: [], 说明: 索引.错误 || '符号索引不可用' }
  return 查找符号引用(索引, 名称)
}

export async function 查测试映射(路径们: string[]): Promise<测试映射结果> {
  const 列表 = Array.isArray(路径们) ? 路径们.map((项) => String(项 || '')).filter(Boolean) : []
  if (!列表.length) return { 项: [], 说明: '没有变更文件' }
  const 索引 = await 取符号索引()
  if (!索引.ok) return { 项: 列表.map((项) => ({ 变更: 项, 候选测试: [], 兜底全量: true })), 说明: `符号索引不可用（${索引.错误 || '未知原因'}），按全量兜底` }
  return 映射测试文件(列表, 索引)
}

import { 取能力 } from '../内核/能力'

// 数据库能力经内核派发，调用方 '进化'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '进化')

/** 固定归因标签枚举：复盘模型只能从中选择，便于聚合 */
export const 归因标签枚举 = [
  '工具调用失败',
  '参数缺失或错误',
  '上下文超长',
  '模型能力不足',
  '权限或确认被拒',
  '文件或路径问题',
  '联网失败',
  '流程遗漏',
  '其他'
] as const

export type 归因标签 = (typeof 归因标签枚举)[number]

/** 写入一条结构化失败归因；标签不在枚举内则归入「其他」 */
export function 记录失败归因(标签: string, 摘要: string): void {
  const 清洗 = 归因标签枚举.includes(标签 as 归因标签)
    ? (标签 as 归因标签)
    : '其他'
  获取数据库()
    .prepare('INSERT INTO 失败归因表 (标签, 摘要, created_at) VALUES (?, ?, ?)')
    .run(清洗, 摘要.trim().slice(0, 300), Date.now())
}

export interface 归因计数 {
  标签: string
  次数: number
}

/** 按标签聚合近期归因次数，按次数降序 */
export function 归因统计(限制 = 20): 归因计数[] {
  const 行 = 获取数据库()
    .prepare(
      `SELECT 标签, COUNT(*) AS 次数 FROM 失败归因表
       GROUP BY 标签 ORDER BY 次数 DESC, 标签 ASC LIMIT ?`
    )
    .all(限制) as Array<{ 标签: string; 次数: number }>
  return 行.map((项) => ({ 标签: 项.标签, 次数: 项.次数 }))
}

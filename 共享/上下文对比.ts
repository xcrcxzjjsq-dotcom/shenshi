import type { 上下文收据, 上下文收据段 } from './认知'

/** 上下文来源分组；其他用于兼容未来新增的来源，不丢统计。 */
export type 上下文构成键 = '系统' | '历史' | '本轮' | '工具' | '其他'

export interface 上下文构成 {
  键: 上下文构成键
  名: string
  估算token: number
  字符数: number
  段数: number
}

export interface 上下文构成对比 {
  键: 上下文构成键
  名: string
  当前token: number
  基线token: number
  当前字符: number
  基线字符: number
  当前段数: number
  基线段数: number
  差token: number
  差字符: number
  差段数: number
}

export type 上下文段差状态 = '新增' | '消失' | '增大' | '缩小' | '不变'

export interface 上下文段差 {
  键: string
  名称: string
  来源: string
  状态: 上下文段差状态
  当前token: number
  基线token: number
  当前字符: number
  基线字符: number
  差token: number
  差字符: number
  截断变化: boolean
}

export interface 上下文对比结果 {
  差token: number
  差字符: number
  差消息: number
  差省略: number
  新增段数: number
  消失段数: number
  变化段数: number
  构成: 上下文构成对比[]
  段差: 上下文段差[]
}

const 构成组: Array<{ 键: 上下文构成键; 名: string; 来源: string[] }> = [
  { 键: '系统', 名: '系统提示', 来源: ['系统提示'] },
  { 键: '历史', 名: '历史消息', 来源: ['历史'] },
  { 键: '本轮', 名: '本轮消息', 来源: ['本轮'] },
  { 键: '工具', 名: '工具输入/结果', 来源: ['工具调用', '工具结果'] },
  { 键: '其他', 名: '其他来源', 来源: [] }
]

function 来源(段: 上下文收据段): string {
  return String(段.来源 || '系统提示')
}

function 归组(来源值: string): 上下文构成键 {
  const 命中 = 构成组.find((组) => 组.来源.includes(来源值))
  return 命中?.键 || '其他'
}

function 取组(键: 上下文构成键): { 键: 上下文构成键; 名: string; 来源: string[] } {
  return 构成组.find((组) => 组.键 === 键) || 构成组[构成组.length - 1]
}

function 空构成(键: 上下文构成键): 上下文构成 {
  const 组 = 取组(键)
  return { 键, 名: 组.名, 估算token: 0, 字符数: 0, 段数: 0 }
}

/** 按系统、历史、本轮、工具和其他汇总一条收据；同一来源的多段直接相加。 */
export function 汇总上下文构成(收据: 上下文收据 | null): 上下文构成[] {
  const 值 = new Map<上下文构成键, 上下文构成>()
  for (const 项 of 构成组) 值.set(项.键, 空构成(项.键))
  for (const 段 of 收据?.段落 || []) {
    const 键 = 归组(来源(段))
    const 项 = 值.get(键) || 空构成(键)
    项.估算token += Math.max(0, 段.估算token || 0)
    项.字符数 += Math.max(0, 段.字符数 || 0)
    项.段数 += 1
    值.set(键, 项)
  }
  return [...值.values()].filter((项) => 项.键 !== '其他' || 项.段数 > 0)
}

interface 段汇总 {
  名称: string
  来源: string
  估算token: number
  字符数: number
  截断: boolean
}

function 汇总段(收据: 上下文收据 | null): Map<string, 段汇总> {
  const 映射 = new Map<string, 段汇总>()
  for (const 段 of 收据?.段落 || []) {
    const 来源值 = 来源(段)
    const 名称 = String(段.名称 || '未命名段')
    const 键 = `${来源值}\u0000${名称}`
    const 旧 = 映射.get(键)
    if (旧) {
      旧.估算token += Math.max(0, 段.估算token || 0)
      旧.字符数 += Math.max(0, 段.字符数 || 0)
      旧.截断 = 旧.截断 || Boolean(段.截断)
    } else {
      映射.set(键, {
        名称,
        来源: 来源值,
        估算token: Math.max(0, 段.估算token || 0),
        字符数: Math.max(0, 段.字符数 || 0),
        截断: Boolean(段.截断)
      })
    }
  }
  return 映射
}

function 状态(当前: 段汇总 | undefined, 基线: 段汇总 | undefined): 上下文段差状态 {
  if (!基线) return '新增'
  if (!当前) return '消失'
  if (当前.估算token > 基线.估算token) return '增大'
  if (当前.估算token < 基线.估算token) return '缩小'
  return '不变'
}

/**
 * 对比两条模型调用收据。
 * 这里只比较统计和段落归属，不还原正文；缺失的基线按全零处理，便于首次打开对比区。
 */
export function 对比上下文(当前: 上下文收据, 基线: 上下文收据 | null): 上下文对比结果 {
  const 当前构成 = 汇总上下文构成(当前)
  const 基线构成 = 汇总上下文构成(基线)
  const 基映射 = new Map(基线构成.map((项) => [项.键, 项]))
  const 构成 = 当前构成.map((项) => {
    const 基 = 基映射.get(项.键) || 空构成(项.键)
    return {
      键: 项.键,
      名: 项.名,
      当前token: 项.估算token,
      基线token: 基.估算token,
      当前字符: 项.字符数,
      基线字符: 基.字符数,
      当前段数: 项.段数,
      基线段数: 基.段数,
      差token: 项.估算token - 基.估算token,
      差字符: 项.字符数 - 基.字符数,
      差段数: 项.段数 - 基.段数
    }
  })
  for (const 基 of 基线构成) {
    if (构成.some((项) => 项.键 === 基.键)) continue
    构成.push({
      键: 基.键,
      名: 基.名,
      当前token: 0,
      基线token: 基.估算token,
      当前字符: 0,
      基线字符: 基.字符数,
      当前段数: 0,
      基线段数: 基.段数,
      差token: -基.估算token,
      差字符: -基.字符数,
      差段数: -基.段数
    })
  }

  const 当前段 = 汇总段(当前)
  const 基线段 = 汇总段(基线)
  const 键们 = new Set([...当前段.keys(), ...基线段.keys()])
  const 段差: 上下文段差[] = []
  let 新增段数 = 0
  let 消失段数 = 0
  let 变化段数 = 0
  for (const 键 of 键们) {
    const 现 = 当前段.get(键)
    const 基 = 基线段.get(键)
    const 态 = 状态(现, 基)
    const 差token = (现?.估算token || 0) - (基?.估算token || 0)
    const 差字符 = (现?.字符数 || 0) - (基?.字符数 || 0)
    const 截断变化 = Boolean(现 && 基 && 现.截断 !== 基.截断)
    if (态 === '不变' && !截断变化) continue
    if (态 === '新增') 新增段数 += 1
    else if (态 === '消失') 消失段数 += 1
    else 变化段数 += 1
    段差.push({
      键,
      名称: 现?.名称 || 基?.名称 || '未命名段',
      来源: 现?.来源 || 基?.来源 || '系统提示',
      状态: 态,
      当前token: 现?.估算token || 0,
      基线token: 基?.估算token || 0,
      当前字符: 现?.字符数 || 0,
      基线字符: 基?.字符数 || 0,
      差token,
      差字符,
      截断变化
    })
  }
  段差.sort((左, 右) => {
    const 权重 = (项: 上下文段差): number => (项.状态 === '新增' || 项.状态 === '消失' ? 2 : 1)
    return 权重(右) - 权重(左) || Math.abs(右.差token) - Math.abs(左.差token) || 左.名称.localeCompare(右.名称, 'zh-CN')
  })

  return {
    差token: 当前.估算token - (基线?.估算token || 0),
    差字符: 当前.总字符 - (基线?.总字符 || 0),
    差消息: 当前.消息数 - (基线?.消息数 || 0),
    差省略: 当前.省略数 - (基线?.省略数 || 0),
    新增段数,
    消失段数,
    变化段数,
    构成,
    段差
  }
}

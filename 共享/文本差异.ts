import { diffPatch } from 'node-diff3'

/** 行级差异类型；上下文行两侧行号都有，新增/删除只有一侧。 */
export type 文本差异类型 = '上下文' | '新增' | '删除'

export interface 文本差异行 {
  类型: 文本差异类型
  旧行号: number | null
  新行号: number | null
  文本: string
}

export interface 文本差异统计 {
  新增行: number
  删除行: number
  不变行: number
  /** 实际参与对比的行数；超限时小于总行数。 */
  旧行数: number
  新行数: number
  旧总行数: number
  新总行数: number
}

export interface 文本差异 {
  行: 文本差异行[]
  统计: 文本差异统计
  /** 前后内容超过单次展示上限时为 true，统计只覆盖实际参与对比的部分。 */
  截断: boolean
}

export interface 文本差异选项 {
  最大行数?: number
  最大字符?: number
}

/** 连续的新增/删除行组成一个可单独处理的差异块；上下文行不进入块内。 */
export interface 文本差异块 {
  /** 从 1 开始，供界面与主进程共同定位。 */
  序号: number
  /** 在 文本差异.行 中的起始下标（含）。 */
  行索引起: number
  /** 在 文本差异.行 中的结束下标（不含）。 */
  行索引止: number
  旧起: number | null
  旧止: number | null
  新起: number | null
  新止: number | null
  旧行数: number
  新行数: number
}

export interface 拒绝差异块结果 {
  行: string[]
  拒绝块数: number
}

const 默认最大行数 = 1200
const 默认最大字符 = 300_000

interface 拆行结果 {
  行: string[]
  截断: boolean
  总行数: number
}

/**
 * 把文本拆成便于逐行对比的行，保留空行，去掉末尾换行造成的伪空行。
 * 超长文本按字符和行数双重截断，避免右栏一次渲染几万行。
 */
function 拆行(文本: string | null, 最大行数: number, 最大字符: number): 拆行结果 {
  if (文本 === null) return { 行: [], 截断: false, 总行数: 0 }
  let 规整 = 文本.replace(/\r\n?/g, '\n')
  const 总行数 = 规整.length === 0
    ? 0
    : 规整.split('\n').length - (规整.endsWith('\n') ? 1 : 0)
  let 截断 = false
  if (规整.length > 最大字符) {
    规整 = 规整.slice(0, 最大字符)
    截断 = true
  }
  const 行 = 规整.split('\n')
  if (行.length > 0 && 行[行.length - 1] === '') 行.pop()
  if (行.length > 最大行数) {
    行.length = 最大行数
    截断 = true
  }
  return { 行, 截断, 总行数 }
}

/**
 * 计算两份文本的行级差异。
 *
 * 纯函数，不读盘、不依赖工作区；前/后为 null 表示文件新增或删除。
 * 对比结果按原文件顺序输出上下文、删除和新增行，新增/删除使用双行号定位。
 */
export function 计算文本差异(前: string | null, 后: string | null, 选项: 文本差异选项 = {}): 文本差异 {
  const 最大行数 = Math.max(1, Math.floor(选项.最大行数 ?? 默认最大行数))
  const 最大字符 = Math.max(1, Math.floor(选项.最大字符 ?? 默认最大字符))
  const 旧 = 拆行(前, 最大行数, 最大字符)
  const 新 = 拆行(后, 最大行数, 最大字符)
  const 行: 文本差异行[] = []
  let 旧序 = 0
  let 新序 = 0
  let 新增行 = 0
  let 删除行 = 0
  let 不变行 = 0

  const 推上下文 = (至旧: number, 至新: number): void => {
    while (旧序 < 至旧 && 新序 < 至新) {
      行.push({ 类型: '上下文', 旧行号: 旧序 + 1, 新行号: 新序 + 1, 文本: 旧.行[旧序] })
      旧序 += 1
      新序 += 1
      不变行 += 1
    }
    while (旧序 < 至旧) {
      行.push({ 类型: '删除', 旧行号: 旧序 + 1, 新行号: null, 文本: 旧.行[旧序] })
      旧序 += 1
      删除行 += 1
    }
    while (新序 < 至新) {
      行.push({ 类型: '新增', 旧行号: null, 新行号: 新序 + 1, 文本: 新.行[新序] })
      新序 += 1
      新增行 += 1
    }
  }

  if (旧.行.length > 0 || 新.行.length > 0) {
    const 补丁 = diffPatch(旧.行, 新.行)
    for (const 段 of 补丁) {
      推上下文(段.buffer1.offset, 段.buffer2.offset)
      for (const 文本 of 段.buffer1.chunk) {
        行.push({ 类型: '删除', 旧行号: 旧序 + 1, 新行号: null, 文本 })
        旧序 += 1
        删除行 += 1
      }
      for (const 文本 of 段.buffer2.chunk) {
        行.push({ 类型: '新增', 旧行号: null, 新行号: 新序 + 1, 文本 })
        新序 += 1
        新增行 += 1
      }
    }
  }
  推上下文(旧.行.length, 新.行.length)

  return {
    行,
    统计: {
      新增行,
      删除行,
      不变行,
      旧行数: 旧.行.length,
      新行数: 新.行.length,
      旧总行数: 旧.总行数,
      新总行数: 新.总行数
    },
    截断: 旧.截断 || 新.截断
  }
}

/** 生成用于复制/交给 AI 的逐行差异文本；不伪造 hunk 头，避免被误当成可应用补丁。 */
export function 文本差异为文本(相对路径: string, 差异: 文本差异): string {
  const 头 = [`--- ${相对路径}`, `+++ ${相对路径}`]
  const 体 = 差异.行.map((项) => {
    const 前缀 = 项.类型 === '新增' ? '+' : 项.类型 === '删除' ? '-' : ' '
    return `${前缀}${项.文本}`
  })
  return [...头, ...体].join('\n')
}

/** 把相邻的新增/删除行切成块；中间只要出现上下文行就另起一块。 */
export function 划分差异块(行: 文本差异行[]): 文本差异块[] {
  const 块们: 文本差异块[] = []
  let 当前: 文本差异块 | null = null
  for (let 序 = 0; 序 < 行.length; 序 += 1) {
    const 项 = 行[序]
    if (项.类型 === '上下文') {
      当前 = null
      continue
    }
    if (!当前) {
      当前 = {
        序号: 块们.length + 1,
        行索引起: 序,
        行索引止: 序 + 1,
        旧起: null,
        旧止: null,
        新起: null,
        新止: null,
        旧行数: 0,
        新行数: 0
      }
      块们.push(当前)
    }
    当前.行索引止 = 序 + 1
    if (项.类型 === '删除' && 项.旧行号 !== null) {
      if (当前.旧起 === null) 当前.旧起 = 项.旧行号
      当前.旧止 = 项.旧行号
      当前.旧行数 += 1
    }
    if (项.类型 === '新增' && 项.新行号 !== null) {
      if (当前.新起 === null) 当前.新起 = 项.新行号
      当前.新止 = 项.新行号
      当前.新行数 += 1
    }
  }
  return 块们
}

/**
 * 按块还原文本：命中块保留「修改前」内容，未命中块保留「修改后」内容。
 * 输出只负责行内容，换行符和末尾换行由调用方按原文件恢复。
 */
export function 拒绝差异块(差异: 文本差异, 块序号们: number[]): 拒绝差异块结果 {
  const 块们 = 划分差异块(差异.行)
  const 有效 = new Set<number>()
  for (const 序号 of 块序号们) {
    if (Number.isInteger(序号) && 序号 >= 1 && 序号 <= 块们.length) 有效.add(序号)
  }
  const 行到块 = new Map<number, number>()
  for (const 块 of 块们) {
    for (let 序 = 块.行索引起; 序 < 块.行索引止; 序 += 1) 行到块.set(序, 块.序号)
  }
  const 行: string[] = []
  for (let 序 = 0; 序 < 差异.行.length; 序 += 1) {
    const 项 = 差异.行[序]
    if (项.类型 === '上下文') {
      行.push(项.文本)
      continue
    }
    const 拒绝 = 有效.has(行到块.get(序) ?? 0)
    if (项.类型 === '删除') {
      if (拒绝) 行.push(项.文本)
    } else if (!拒绝) {
      行.push(项.文本)
    }
  }
  return { 行, 拒绝块数: 有效.size }
}


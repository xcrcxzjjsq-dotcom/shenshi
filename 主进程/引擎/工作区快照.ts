import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

/**
 * 阶段 2 · B3：仓库级 diff 用「工作区快照对比」，不依赖外部 CLI 自报 diff。
 *
 * 取快照(根) 遍历工作区，逐文件记录 sha256 / 大小 / mtime / 文本内容；
 * 对比快照(前, 后) 纯由两份快照推导新增/修改/删除及前后内容。
 * diff 的内容直接来自快照采集时读到的字节，因此「diff 内容与工作区快照一致」可独立核验。
 * 纯函数式、无设置依赖、无 CLI 依赖，便于单测与适配器复用。
 */

export interface 快照条目 {
  相对路径: string
  哈希: string
  大小: number
  修改时间: number
  二进制: boolean
  /** 文本文件内容（解码后）；二进制或超内容上限为 null */
  内容: string | null
}

export interface 工作区快照 {
  根: string
  采集时间: number
  条目: Record<string, 快照条目>
  /** 是否因文件数/字节上限而截断（截断时 diff 仅覆盖已采集部分） */
  截断: boolean
}

export interface 文件差异 {
  相对路径: string
  类型: '新增' | '修改' | '删除'
  二进制: boolean
  前哈希: string | null
  后哈希: string | null
  前大小: number | null
  后大小: number | null
  前内容: string | null
  后内容: string | null
}

export interface 工作区diff {
  新增: 文件差异[]
  修改: 文件差异[]
  删除: 文件差异[]
  统计: { 新增数: number; 修改数: number; 删除数: number }
  /** diff 完全由快照推导（不依赖 CLI 自报），恒为 true；供验收断言 */
  源自快照: boolean
  前截断: boolean
  后截断: boolean
}

export interface 快照选项 {
  /** 单文件读取上限（超过则只记哈希不存内容，仍参与变更判定） */
  最大文件字节?: number
  /** 文本内容存储上限（超过则内容置 null，哈希仍记录） */
  最大内容字节?: number
  最多文件?: number
  最多总字节?: number
  最大深度?: number
  忽略目录?: Set<string>
}

const 默认忽略目录 = new Set([
  '.git', '.svn', '.hg', 'node_modules', 'dist', 'dist-main', 'dist-renderer',
  '发布包', '.skills', '__pycache__', '.venv', 'venv', '.next', '.cache', 'coverage'
])

function 相对显示(根: string, 绝对: string): string {
  return path.relative(根, 绝对).replace(/\\/g, '/') || '.'
}

function 解码文本(缓冲: Buffer): string {
  const utf8 = 缓冲.toString('utf-8')
  if (!utf8.includes('\uFFFD')) return utf8
  try {
    const gb = new TextDecoder('gb18030').decode(缓冲)
    if (gb && !gb.includes('\uFFFD')) return gb
  } catch {
    // 运行环境不支持 gb18030 时退回 utf-8 原文
  }
  return utf8
}

/** 采集工作区快照：遍历文件，记录哈希/大小/mtime/文本内容。跳过忽略目录与符号链接。 */
export function 取快照(根: string, 选项: 快照选项 = {}): 工作区快照 {
  const 绝对根 = path.resolve(根)
  if (!fs.existsSync(绝对根) || !fs.statSync(绝对根).isDirectory()) {
    throw new Error('工作区目录不存在或不是文件夹，无法采集快照')
  }
  const 最大文件字节 = 选项.最大文件字节 ?? 8 * 1024 * 1024
  const 最大内容字节 = 选项.最大内容字节 ?? 512 * 1024
  const 最多文件 = 选项.最多文件 ?? 5000
  const 最多总字节 = 选项.最多总字节 ?? 64 * 1024 * 1024
  const 最大深度 = 选项.最大深度 ?? 12
  const 忽略 = 选项.忽略目录 ?? 默认忽略目录

  const 条目: Record<string, 快照条目> = {}
  let 文件数 = 0
  let 总字节 = 0
  let 截断 = false
  const 队列: Array<{ 路径: string; 深度: number }> = [{ 路径: 绝对根, 深度: 0 }]

  while (队列.length > 0) {
    const 当前 = 队列.shift()
    if (!当前) break
    let 项列表: fs.Dirent[]
    try {
      项列表 = fs.readdirSync(当前.路径, { withFileTypes: true })
    } catch {
      continue
    }
    for (const 项 of 项列表) {
      if (文件数 >= 最多文件 || 总字节 >= 最多总字节) { 截断 = true; break }
      if (项.isSymbolicLink()) continue
      const 绝对 = path.join(当前.路径, 项.name)
      if (项.isDirectory()) {
        if (忽略.has(项.name) || 当前.深度 >= 最大深度) continue
        队列.push({ 路径: 绝对, 深度: 当前.深度 + 1 })
        continue
      }
      if (!项.isFile()) continue
      let 信息: fs.Stats
      try {
        信息 = fs.statSync(绝对)
      } catch {
        continue
      }
      if (信息.size > 最大文件字节) {
        // 超大文件：只记元信息与占位哈希，不读内容（仍可由 mtime/大小判定变更）
        const 相对 = 相对显示(绝对根, 绝对)
        条目[相对] = {
          相对路径: 相对,
          哈希: `size:${信息.size}:mtime:${Math.round(信息.mtimeMs)}`,
          大小: 信息.size,
          修改时间: 信息.mtimeMs,
          二进制: true,
          内容: null
        }
        文件数 += 1
        continue
      }
      let 缓冲: Buffer
      try {
        缓冲 = fs.readFileSync(绝对)
      } catch {
        continue
      }
      const 相对 = 相对显示(绝对根, 绝对)
      const 二进制 = 缓冲.includes(0)
      const 哈希 = crypto.createHash('sha256').update(缓冲).digest('hex')
      const 内容 = !二进制 && 缓冲.length <= 最大内容字节 ? 解码文本(缓冲) : null
      条目[相对] = { 相对路径: 相对, 哈希, 大小: 信息.size, 修改时间: 信息.mtimeMs, 二进制, 内容 }
      文件数 += 1
      总字节 += 缓冲.length
    }
    if (截断) break
  }

  return { 根: 绝对根, 采集时间: Date.now(), 条目, 截断 }
}

function 差异(类型: 文件差异['类型'], 前: 快照条目 | null, 后: 快照条目 | null, 相对: string): 文件差异 {
  const 代表 = 后 ?? 前
  return {
    相对路径: 相对,
    类型,
    二进制: Boolean(代表?.二进制),
    前哈希: 前?.哈希 ?? null,
    后哈希: 后?.哈希 ?? null,
    前大小: 前?.大小 ?? null,
    后大小: 后?.大小 ?? null,
    前内容: 前?.内容 ?? null,
    后内容: 后?.内容 ?? null
  }
}

/** 对比两份快照，纯由快照推导新增/修改/删除及前后内容（不读盘、不依赖 CLI）。 */
export function 对比快照(前: 工作区快照, 后: 工作区快照): 工作区diff {
  const 新增: 文件差异[] = []
  const 修改: 文件差异[] = []
  const 删除: 文件差异[] = []
  const 前键 = new Set(Object.keys(前.条目))
  const 后键 = new Set(Object.keys(后.条目))

  for (const 相对 of Object.keys(后.条目)) {
    const 后项 = 后.条目[相对]
    const 前项 = 前.条目[相对]
    if (!前项) {
      // 前快照被截断时，未采集≠新增；跳过以免误报（详情由 前截断 标记告知不完整）
      if (!前.截断) 新增.push(差异('新增', null, 后项, 相对))
    } else if (前项.哈希 !== 后项.哈希) {
      修改.push(差异('修改', 前项, 后项, 相对))
    }
  }
  for (const 相对 of Object.keys(前.条目)) {
    // 后快照被截断时，未采集≠删除；跳过以免误报（详情由 后截断 标记告知不完整）
    if (!后键.has(相对) && !后.截断) 删除.push(差异('删除', 前.条目[相对], null, 相对))
  }
  const 排序 = (甲: 文件差异, 乙: 文件差异) => 甲.相对路径.localeCompare(乙.相对路径, 'zh-CN')
  新增.sort(排序); 修改.sort(排序); 删除.sort(排序)
  void 前键
  return {
    新增, 修改, 删除,
    统计: { 新增数: 新增.length, 修改数: 修改.length, 删除数: 删除.length },
    源自快照: true,
    前截断: 前.截断,
    后截断: 后.截断
  }
}
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { 数据子目录 } from '../基础/数据根'
import { 追加审计 } from './审计链'

/**
 * 文件版本库：内容寻址的对象库 + 只追加的改动清单。
 *
 * - 对象库 `设置\版本\对象\<前两位>\<sha256>`：同一内容只存一份，去重。
 * - 清单 `设置\版本\清单.ndjson`：每次写/追加/删除都记一行，带前哈希与后哈希，
 *   并联动写一条审计（类型“文件快照”），所以“哪一次工具调用改了哪个文件”能在审计区对上。
 * - 回溯：任选一条清单记录，可把该文件恢复到这次改动之前；
 *   也可选一个时间点（清单序号），把此前所有被改过的文件一起恢复到最后状态。
 *
 * 边界：只恢复被记录过的路径，不做整树删除；恢复前会先把当前内容记成一个新版本，
 * 因此“回退”本身也可再回退。
 */

const 对象上限字节 = 64 * 1024 * 1024
/** 单个文件超过这个体积就不进版本库，避免一次写入把内存和磁盘拖垮 */
const 单文件记录上限 = 8 * 1024 * 1024

export interface 版本事件 {
  序号: number
  时间: number
  会话: string
  路径: string
  相对: string
  操作: '写' | '追加' | '删除'
  前哈希: string
  后哈希: string
  字节: number
  审计序号: number
}

export function 版本目录(): string {
  return 数据子目录('版本')
}

function 对象目录(): string {
  return path.join(版本目录(), '对象')
}

function 清单文件(): string {
  return path.join(版本目录(), '清单.ndjson')
}

function 计算哈希(内容: Buffer): string {
  return crypto.createHash('sha256').update(内容).digest('hex')
}

function 存对象(哈希: string, 内容: Buffer): void {
  const 目录 = path.join(对象目录(), 哈希.slice(0, 2))
  fs.mkdirSync(目录, { recursive: true })
  const 目标 = path.join(目录, 哈希)
  if (!fs.existsSync(目标)) fs.writeFileSync(目标, 内容)
}

function 读对象(哈希: string): Buffer | null {
  if (!哈希) return null
  const 文件 = path.join(对象目录(), 哈希.slice(0, 2), 哈希)
  try {
    if (!fs.existsSync(文件)) return null
    return fs.readFileSync(文件)
  } catch {
    return null
  }
}

function 读清单(): 版本事件[] {
  const 文件 = 清单文件()
  if (!fs.existsSync(文件)) return []
  try {
    return fs
      .readFileSync(文件, 'utf-8')
      .split('\n')
      .filter((行) => 行.trim())
      .map((行) => {
        try {
          return JSON.parse(行) as 版本事件
        } catch {
          return null
        }
      })
      .filter((项): 项 is 版本事件 => Boolean(项 && 项.序号))
  } catch {
    return []
  }
}

function 展示路径(绝对: string): string {
  return 绝对.replace(/\\/g, '/')
}

/**
 * 记录一次文件改动。写之前调用（操作='删除' 时也要在删除前调用），
 * 由本函数读取当前内容作为“前哈希”。
 */
export function 记录文件版本(input: {
  绝对路径: string
  会话?: string
  操作: '写' | '追加' | '删除'
  前内容?: Buffer
}): 版本事件 | null {
  try {
    const 绝对 = path.resolve(input.绝对路径)
    if (fs.existsSync(绝对)) {
      const 信息 = fs.statSync(绝对)
      if (信息.isFile() && 信息.size > 单文件记录上限) return null
    }
    const 清单 = 读清单()
    const 序号 = (清单.length ? 清单[清单.length - 1].序号 : 0) + 1
    const 前 = input.前内容 ?? (fs.existsSync(绝对) ? fs.readFileSync(绝对) : Buffer.alloc(0))
    let 前哈希 = ''
    let 字节 = 0
    if (前.length > 0) {
      前哈希 = 计算哈希(前)
      存对象(前哈希, 前)
      字节 = 前.length
    }
    // 删除事件没有“后内容”；写/追加事件的后内容由调用方在写入完成后再补记
    let 后哈希 = ''
    let 后字节 = 0
    if (input.操作 !== '删除') {
      const 后 = fs.readFileSync(绝对)
      后哈希 = 计算哈希(后)
      后字节 = 后.length
      if (后.length <= 对象上限字节) 存对象(后哈希, 后)
    }
    const 审计 = 追加审计({
      类型: '文件快照',
      主体: input.会话 || '系统',
      动作: `文件${input.操作}`,
      目标: 展示路径(绝对),
      结果: '已记录',
      摘要: {
        序号,
        操作: input.操作,
        前哈希: 前哈希.slice(0, 16),
        后哈希: 后哈希.slice(0, 16),
        字节: input.操作 === '删除' ? 字节 : 后字节
      }
    })
    const 事件: 版本事件 = {
      序号,
      时间: Date.now(),
      会话: input.会话 || '',
      路径: 绝对,
      相对: 展示路径(绝对),
      操作: input.操作,
      前哈希,
      后哈希,
      字节: input.操作 === '删除' ? 字节 : 后字节,
      审计序号: Number(审计.条目?.序号) || 0
    }
    fs.mkdirSync(版本目录(), { recursive: true })
    const 句柄 = fs.openSync(清单文件(), 'a')
    try {
      fs.writeSync(句柄, `${JSON.stringify(事件)}\n`, undefined, 'utf-8')
      fs.fsyncSync(句柄)
    } finally {
      fs.closeSync(句柄)
    }
    return 事件
  } catch {
    return null
  }
}

/** 最近若干次文件改动（倒序） */
export function 最近版本(条数 = 20): 版本事件[] {
  const 上限 = Math.max(1, Math.min(200, 条数))
  return 读清单().slice(-上限).reverse()
}

/**
 * 清理没有被任何清单记录引用的对象（历史中断、写入失败留下的孤儿）。
 * 只在启动时跑一次：先收集引用集合，再逐文件判断，删除动作写审计。
 * 不删清单、不删仍被引用的对象，所以任何“回到某一时间点”都不受影响。
 */
export function 清理孤儿对象(): { 扫描: number; 删除: number; 字节: number } {
  let 扫描 = 0
  let 删除 = 0
  let 字节 = 0
  try {
    const 引用 = new Set<string>()
    for (const 事件 of 读清单()) {
      if (事件.前哈希) 引用.add(事件.前哈希)
      if (事件.后哈希) 引用.add(事件.后哈希)
    }
    const 根 = 对象目录()
    if (!fs.existsSync(根)) return { 扫描, 删除, 字节 }
    for (const 桶 of fs.readdirSync(根, { withFileTypes: true })) {
      if (!桶.isDirectory()) continue
      const 桶目录 = path.join(根, 桶.name)
      for (const 文件 of fs.readdirSync(桶目录, { withFileTypes: true })) {
        if (!文件.isFile()) continue
        扫描 += 1
        if (!引用.has(文件.name)) {
          try {
            const 大小 = fs.statSync(path.join(桶目录, 文件.name)).size
            fs.rmSync(path.join(桶目录, 文件.name), { force: true })
            字节 += 大小
            删除 += 1
          } catch {
            // 单个对象删不掉不影响其它对象
          }
        }
      }
    }
    if (删除 > 0) {
      追加审计({
        类型: '系统',
        主体: '系统',
        动作: '版本库清理孤儿对象',
        目标: 根,
        结果: `删除 ${删除} / 扫描 ${扫描}`,
        摘要: { 释放字节: 字节 }
      })
    }
  } catch {
    // 清理失败不阻断启动
  }
  return { 扫描, 删除, 字节 }
}

export interface 回退结果 {
  ok: boolean
  恢复数: number
  跳过数: number
  失败: string[]
  message: string
}

function 写回(目标: string, 内容: Buffer): void {
  fs.mkdirSync(path.dirname(目标), { recursive: true })
  fs.writeFileSync(目标, 内容)
}

/** 回退前先把当前内容留一份档，保证回退本身还能再撤销 */
function 留档当前(绝对: string, 会话?: string): void {
  try {
    if (fs.existsSync(绝对) && fs.statSync(绝对).isFile()) {
      记录文件版本({ 绝对路径: 绝对, 会话, 操作: '写', 前内容: fs.readFileSync(绝对) })
    }
  } catch {
    // 留档失败不阻断回退；对象库缺这份内容时下一次回退会明确报缺
  }
}

/** 单文件回到这次改动之前 */
export function 回到改动前(版本序号: number, 会话?: string): 回退结果 {
  const 清单 = 读清单()
  const 事件 = 清单.find((项) => 项.序号 === Number(版本序号))
  if (!事件) return { ok: false, 恢复数: 0, 跳过数: 0, 失败: [], message: `没有第 ${版本序号} 条版本记录` }
  // 先把当前内容记成新版本，保证“回退”本身可撤销
  留档当前(事件.路径, 会话)
  if (事件.操作 === '删除') {
    if (!事件.前哈希) return { ok: false, 恢复数: 0, 跳过数: 1, 失败: [], message: '这次删除没有留下可恢复的内容' }
    const 内容 = 读对象(事件.前哈希)
    if (!内容) return { ok: false, 恢复数: 0, 跳过数: 0, 失败: [事件.相对], message: '对象库里找不到这份内容，无法恢复' }
    try {
      写回(事件.路径, 内容)
      return { ok: true, 恢复数: 1, 跳过数: 0, 失败: [], message: `已恢复 ${事件.相对}` }
    } catch (错误) {
      return { ok: false, 恢复数: 0, 跳过数: 0, 失败: [事件.相对], message: `写回失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }
  }
  if (!事件.前哈希) {
    // 这次是新建文件，回到“之前”等于删除它
    try {
      if (fs.existsSync(事件.路径)) fs.unlinkSync(事件.路径)
      return { ok: true, 恢复数: 1, 跳过数: 0, 失败: [], message: `已删除新建的 ${事件.相对}（回到创建之前）` }
    } catch (错误) {
      return { ok: false, 恢复数: 0, 跳过数: 0, 失败: [事件.相对], message: `删除失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }
  }
  const 内容 = 读对象(事件.前哈希)
  if (!内容) return { ok: false, 恢复数: 0, 跳过数: 0, 失败: [事件.相对], message: '对象库里找不到这份内容，无法恢复' }
  try {
    写回(事件.路径, 内容)
    return { ok: true, 恢复数: 1, 跳过数: 0, 失败: [], message: `已恢复 ${事件.相对} 到改动前` }
  } catch (错误) {
    return { ok: false, 恢复数: 0, 跳过数: 0, 失败: [事件.相对], message: `写回失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

/** 回到某个时间点：重放 1..序号，把所有被改过的文件恢复到那一刻的最后状态 */
export function 回到时间点(版本序号: number, 会话?: string): 回退结果 {
  const 上限 = Number(版本序号)
  const 清单 = 读清单()
  if (!清单.some((项) => 项.序号 === 上限)) {
    return { ok: false, 恢复数: 0, 跳过数: 0, 失败: [], message: `没有第 ${版本序号} 条版本记录` }
  }
  const 终态 = new Map<string, { 哈希: string; 相对: string }>()
  for (const 事件 of 清单) {
    if (事件.序号 > 上限) break
    终态.set(事件.路径, { 哈希: 事件.后哈希, 相对: 事件.相对 })
  }
  let 恢复数 = 0
  let 跳过数 = 0
  const 失败: string[] = []
  for (const [绝对, 信息] of 终态) {
    // 先给当前状态留档，避免整点回退把后来的人工改动直接抹掉
    留档当前(绝对, 会话)
    if (!信息.哈希) {
      try {
        if (fs.existsSync(绝对)) fs.unlinkSync(绝对)
        恢复数 += 1
      } catch {
        失败.push(信息.相对)
      }
      continue
    }
    const 内容 = 读对象(信息.哈希)
    if (!内容) {
      跳过数 += 1
      失败.push(`${信息.相对}（对象库缺失）`)
      continue
    }
    try {
      if (fs.existsSync(绝对)) {
        const 现哈希 = 计算哈希(fs.readFileSync(绝对))
        if (现哈希 === 信息.哈希) {
          跳过数 += 1
          continue
        }
      }
      写回(绝对, 内容)
      恢复数 += 1
    } catch {
      失败.push(信息.相对)
    }
  }
  return {
    ok: true,
    恢复数,
    跳过数,
    失败,
    message: `回到第 ${上限} 条时间点：恢复 ${恢复数} 个文件，跳过 ${跳过数} 个${失败.length ? `，失败 ${失败.length} 个` : ''}`
  }
}

/** 某个时间点的文件清单（只读展示，供界面确认后再恢复） */
export function 时间点文件(版本序号: number): Array<{ 相对: string; 状态: '新增' | '修改' | '删除' | '未变' }> {
  const 上限 = Number(版本序号)
  const 清单 = 读清单()
  const 终态 = new Map<string, { 哈希: string; 前哈希: string; 相对: string }>()
  for (const 事件 of 清单) {
    if (事件.序号 > 上限) break
    const 旧 = 终态.get(事件.路径)
    终态.set(事件.路径, { 哈希: 事件.后哈希, 前哈希: 旧?.哈希 ?? '', 相对: 事件.相对 })
  }
  const 结果: Array<{ 相对: string; 状态: '新增' | '修改' | '删除' | '未变' }> = []
  for (const [, 信息] of 终态) {
    let 状态: '新增' | '修改' | '删除' | '未变' = '未变'
    if (!信息.哈希) 状态 = '删除'
    else if (!信息.前哈希) 状态 = '新增'
    else if (信息.前哈希 !== 信息.哈希) 状态 = '修改'
    结果.push({ 相对: 信息.相对, 状态 })
  }
  return 结果.sort((甲, 乙) => 甲.相对.localeCompare(乙.相对, 'zh-CN'))
}

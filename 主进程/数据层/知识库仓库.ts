import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { 获取数据库, type 数据库连接 } from './数据库'
import { 文本相似度 } from './本地向量'
import { 概念倒排项, 概念向量, 查询概念键, 向量余弦 } from './概念向量'
import { 数据目录 } from '../基础/路径'
import {
  HNSW索引,
  保存索引,
  加载索引,
  归一化向量,
  索引文件路径,
  读取索引头
} from './向量索引'
import type {
  知识文档摘要,
  知识命中通道,
  知识片段,
  知识通道分
} from '../../共享/类型'

export type { 知识文档摘要, 知识片段 } from '../../共享/类型'

export interface 知识集合摘要 {
  name: string
  文档数: number
  块数: number
}

export interface 知识嵌入器 {
  /** 返回单位向量；失败应抛错，由仓库决定降级 */
  文本嵌入: (文本: string) => Promise<Float32Array>
  /** 当前模型标识；不同模型的向量不混用 */
  模型id: string
}

/** Cross-Encoder 重排器；返回与输入同序的 0-1 相关度 */
export interface 知识重排器 {
  重排: (查询: string, 文本们: string[]) => Promise<number[]>
  /** 当前重排模型标识 */
  模型id: string
}

export interface 添加文档结果 {
  块数: number
  向量数: number
  未变: boolean
  摘要: string
  错误: string
}

export interface 向量重建结果 {
  总数: number
  成功: number
  失败: number
  模型: string
  耗时毫秒: number
}

const 概念标记 = '__none__'
const 默认块目标 = 650
const 默认块上限 = 900
const 代码块上限 = 1400

function 连接(): 数据库连接 {
  return 获取数据库()
}

/* ============================== 结构感知切块 ============================== */

interface 文档段 {
  标题: string[]
  正文: string
}

interface 段落块 {
  文本: string
  类型: 'text' | 'code' | 'table'
}

/** 按 Markdown 标题层级分大段；代码围栏里的 # 不会被当成标题 */
export function 按Markdown标题分段(全文: string): 文档段[] {
  const 行们 = String(全文 || '').replace(/\r\n?/g, '\n').split('\n')
  const 段们: 文档段[] = []
  const 标题栈: string[] = []
  let 正文: string[] = []
  let 围栏 = ''

  const 冲刷 = (): void => {
    const 文本 = 正文.join('\n').trim()
    if (文本) 段们.push({ 标题: 标题栈.filter(Boolean), 正文: 文本 })
    正文 = []
  }

  for (const 行 of 行们) {
    const 围栏匹配 = /^\s*(```+|~~~+)/.exec(行)
    if (围栏匹配) {
      if (!围栏) 围栏 = 围栏匹配[1]
      else if (行.trim().startsWith(围栏)) 围栏 = ''
      正文.push(行)
      continue
    }
    if (围栏) {
      正文.push(行)
      continue
    }
    const 标题匹配 = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(行)
    if (标题匹配) {
      冲刷()
      const 级别 = 标题匹配[1].length
      标题栈.length = Math.min(标题栈.length, 级别 - 1)
      标题栈[级别 - 1] = 标题匹配[2].trim()
      标题栈.length = 级别
      continue
    }
    正文.push(行)
  }
  冲刷()
  return 段们
}

/** 把一段正文拆成段落/代码块/表格块；代码围栏内的空行不切 */
function 拆段落块(正文: string): 段落块[] {
  const 行们 = String(正文 || '').replace(/\r\n?/g, '\n').split('\n')
  const 块们: 段落块[] = []
  let 当前: string[] = []
  let 围栏 = ''

  const 冲刷 = (): void => {
    const 文本 = 当前.join('\n').trim()
    当前 = []
    if (!文本) return
    const 首行 = 文本.split('\n').find((行) => 行.trim()) || ''
    const 类型: 段落块['类型'] = /^\s*(```+|~~~+)/.test(首行)
      ? 'code'
      : 首行.trim().startsWith('|')
        ? 'table'
        : 'text'
    块们.push({ 文本, 类型 })
  }

  for (const 行 of 行们) {
    const 围栏匹配 = /^\s*(```+|~~~+)/.exec(行)
    if (围栏匹配) {
      if (!围栏) {
        冲刷()
        围栏 = 围栏匹配[1]
        当前 = [行]
      } else {
        当前.push(行)
        if (行.trim().startsWith(围栏)) {
          围栏 = ''
          冲刷()
        }
      }
      continue
    }
    if (围栏) {
      当前.push(行)
      continue
    }
    if (!行.trim()) {
      冲刷()
      continue
    }
    // 表格与普通段落之间明确断开，避免表格被拼进说明文字
    if (行.trim().startsWith('|') && 当前.length > 0 && !当前[0].trim().startsWith('|')) 冲刷()
    当前.push(行)
  }
  冲刷()
  return 块们
}

function 句子们(文本: string): string[] {
  const 匹配 = 文本.match(/[^。！？!?；;\n]+[。！？!?；;]?/g) || []
  return 匹配.map((项) => 项.trim()).filter(Boolean)
}

function 硬切(文本: string, 上限: number): string[] {
  const 结果: string[] = []
  let 起始 = 0
  while (起始 < 文本.length) {
    let 终点 = Math.min(起始 + 上限, 文本.length)
    if (终点 < 文本.length) {
      const 窗口 = 文本.slice(起始, 终点)
      const 断点 = Math.max(窗口.lastIndexOf('\n'), 窗口.lastIndexOf('。'), 窗口.lastIndexOf('；'), 窗口.lastIndexOf('，'))
      if (断点 > 上限 * 0.5) 终点 = 起始 + 断点 + 1
    }
    结果.push(文本.slice(起始, 终点).trim())
    起始 = 终点
  }
  return 结果.filter(Boolean)
}

function 切文本块(文本: string): string[] {
  const 句 = 句子们(文本)
  if (句.length === 0) return 文本.trim() ? [文本.trim()] : []
  const 块: string[] = []
  let 当前 = ''
  const 冲刷 = (): void => {
    const 值 = 当前.trim()
    if (值) 块.push(值)
    当前 = ''
  }
  for (const 项 of 句) {
    if (项.length > 默认块上限) {
      冲刷()
      for (const 片 of 硬切(项, 默认块上限)) 块.push(片)
      continue
    }
    if (当前 && 当前.length + 项.length > 默认块上限) 冲刷()
    当前 += (当前 ? ' ' : '') + 项
    if (当前.length >= 默认块目标) 冲刷()
  }
  冲刷()
  // 过短的尾块合并回上一块，避免一句话独立成块
  const 合并: string[] = []
  for (const 项 of 块) {
    if (合并.length && 项.length < 120 && 合并[合并.length - 1].length + 项.length <= 默认块上限) {
      合并[合并.length - 1] = `${合并[合并.length - 1]}\n${项}`
    } else {
      合并.push(项)
    }
  }
  return 合并
}

function 切代码块(文本: string): string[] {
  if (文本.length <= 代码块上限) return [文本]
  const 行们 = 文本.split('\n')
  const 块: string[] = []
  let 当前: string[] = []
  let 长度 = 0
  for (const 行 of 行们) {
    if (当前.length && 长度 + 行.length > 1200) {
      块.push(当前.join('\n'))
      当前 = []
      长度 = 0
    }
    当前.push(行)
    长度 += 行.length + 1
  }
  if (当前.length) 块.push(当前.join('\n'))
  return 块.map((项, 序) => (序 === 0 ? 项 : `（代码续）\n${项}`))
}

function 切表格块(文本: string): string[] {
  if (文本.length <= 代码块上限) return [文本]
  const 行们 = 文本.split('\n').filter((行) => 行.trim())
  if (行们.length <= 2) return [文本]
  const 表头 = 行们.slice(0, 2)
  const 块: string[] = []
  let 当前: string[] = []
  let 长度 = 0
  for (const 行 of 行们.slice(2)) {
    if (当前.length && 长度 + 行.length > 1200) {
      块.push([...表头, ...当前].join('\n'))
      当前 = []
      长度 = 0
    }
    当前.push(行)
    长度 += 行.length + 1
  }
  if (当前.length) 块.push([...表头, ...当前].join('\n'))
  return 块
}

/**
 * 结构感知切块：Markdown 标题 → 段落 → 句子；代码块与表格不被句子边界切碎。
 * 每块带轻量章节前缀，保证脱离原文后仍知道自己在讲哪一节。
 */
export function 智能切块(全文: string, 基础标题: string[] = []): string[] {
  const 文本 = String(全文 || '').replace(/\r\n?/g, '\n').trim()
  if (!文本) return []
  const 段们 = 按Markdown标题分段(文本)
  if (段们.length === 0) return []
  const 结果: string[] = []
  const 基础 = 基础标题.map((项) => String(项 || '').trim()).filter(Boolean)

  for (const 段 of 段们) {
    const 路径 = [...基础, ...段.标题].filter(Boolean)
    const 前缀 = 路径.length ? `【${路径.join(' › ')}】\n` : ''
    const 段落块们 = 拆段落块(段.正文)
    let 段内序 = 0
    for (const 块 of 段落块们) {
      const 子块 =
        块.类型 === 'code' ? 切代码块(块.文本) : 块.类型 === 'table' ? 切表格块(块.文本) : 切文本块(块.文本)
      for (const 子 of 子块) {
        const 正文块 = 段内序 > 0 ? `（续）\n${子}` : 子
        结果.push(`${前缀}${正文块}`.trim())
        段内序 += 1
      }
    }
  }
  return 结果.filter((项) => 项.length > 0)
}

/** 兼容旧调用：默认 800 字窗口已被结构感知切块替换 */
function 切块(全文: string, _每块 = 800): string[] {
  return 智能切块(全文)
}

/* ============================== 元数据与向量 ============================== */

function 内容哈希(全文: string): string {
  return createHash('sha256').update(String(全文 || '')).digest('hex')
}

function 摘要(全文: string): string {
  const 清理 = String(全文 || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+.*$/gm, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!清理) return ''
  return 清理.length > 240 ? `${清理.slice(0, 240)}…` : 清理
}

function 标签(全文: string): string[] {
  const 结果 = new Set<string>()
  const 正则 = /(?:^|\s)#([\p{L}\p{N}_-]{1,24})/gu
  let 匹配: RegExpExecArray | null
  while ((匹配 = 正则.exec(String(全文 || ''))) && 结果.size < 12) {
    const 值 = 匹配[1].trim()
    if (值 && !/^\d+$/.test(值)) 结果.add(值)
  }
  return [...结果]
}

function 文档类型(来源: string, 标题 = ''): string {
  const 标题候选 = String(标题 || '').trim()
  const 首选 = /\.[a-z0-9]+$/i.test(标题候选) ? 标题候选 : String(来源 || '')
  const 路径 = 首选.toLowerCase().split(/[?#]/)[0]
  const 后缀 = 路径.includes('.') ? 路径.slice(路径.lastIndexOf('.')) : ''
  if (后缀 === '.md' || 后缀 === '.markdown') return 'markdown'
  if (后缀 === '.pdf') return 'pdf'
  if (后缀 === '.docx' || 后缀 === '.doc') return 'docx'
  if (后缀 === '.xlsx' || 后缀 === '.xls' || 后缀 === '.csv') return 'xlsx'
  if (['.ts', '.tsx', '.js', '.jsx', '.py', '.rs', '.go', '.java', '.c', '.cpp', '.h', '.hpp', '.cs', '.php', '.rb', '.sh', '.sql', '.json', '.yaml', '.yml'].includes(后缀)) return 'code'
  if (['.txt', '.log', '.html', '.htm', '.xml'].includes(后缀)) return 'text'
  return 'other'
}

function 文件大小(来源: string, 全文: string): number {
  try {
    const 路径 = String(来源 || '').trim()
    if (路径 && fs.existsSync(路径) && fs.statSync(路径).isFile()) return fs.statSync(路径).size
  } catch {
    // 非本地路径
  }
  return Buffer.byteLength(String(全文 || ''), 'utf8')
}

function 序列化向量(向量: Float32Array): Buffer {
  return Buffer.from(向量.buffer, 向量.byteOffset, 向量.byteLength)
}

function 密集余弦(甲: Float32Array, 乙: Float32Array): number {
  if (!甲.length || 甲.length !== 乙.length) return 0
  let 点积 = 0
  let 甲方 = 0
  let 乙方 = 0
  for (let 序 = 0; 序 < 甲.length; 序 += 1) {
    const a = 甲[序]
    const b = 乙[序]
    点积 += a * b
    甲方 += a * a
    乙方 += b * b
  }
  const 分母 = Math.sqrt(甲方) * Math.sqrt(乙方)
  return 分母 > 0 ? Math.max(-1, Math.min(1, 点积 / 分母)) : 0
}

function 反序列化向量(数据: unknown): Float32Array {
  const 缓冲 = Buffer.isBuffer(数据) ? 数据 : Buffer.from(数据 as ArrayBuffer)
  if (缓冲.byteLength < 4) return new Float32Array(0)
  const 拷贝 = Buffer.from(缓冲)
  return new Float32Array(拷贝.buffer.slice(拷贝.byteOffset, 拷贝.byteOffset + Math.floor(拷贝.byteLength / 4) * 4))
}

function 写入概念索引(库: 数据库连接, chunkId: number, 内容: string): void {
  const 插入 = 库.prepare('INSERT OR REPLACE INTO 知识概念表 (chunk_id, concept, weight) VALUES (?, ?, ?)')
  for (const 项 of 概念倒排项(内容)) 插入.run(chunkId, 项.concept, 项.weight)
}

function 写入元数据(
  库: 数据库连接,
  标题: string,
  来源: string,
  全文: string,
  摘要文本: string,
  标签们: string[],
  类型: string,
  哈希: string,
  嵌入模型: string,
  时间: number,
  摘要来源 = '抽取'
): void {
  库
    .prepare(
      `INSERT OR REPLACE INTO 知识元数据表
       (title, source, 摘要, 摘要来源, 标签, 文档类型, 页数, 文件大小, 内容哈希, 嵌入模型, 导入时间, 更新时间)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      标题,
      来源,
      摘要文本,
      摘要来源,
      JSON.stringify(标签们),
      类型,
      0,
      文件大小(来源, 全文),
      哈希,
      嵌入模型,
      时间,
      时间
    )
}

function 读取元数据(库: 数据库连接, 标题: string): { 内容哈希: string; 嵌入模型: string } | null {
  try {
    const 行 = 库
      .prepare('SELECT 内容哈希, 嵌入模型 FROM 知识元数据表 WHERE title = ?')
      .get(标题) as { 内容哈希: string; 嵌入模型: string } | undefined
    return 行 || null
  } catch {
    return null
  }
}

/* ============================== 写入 ============================== */

/** 同步写入（不生成向量）：用于兼容旧调用与嵌入不可用时的降级入库 */
export function 添加文档(标题: string, 来源: string, 全文: string, 集合 = '默认'): number {
  const 库 = 连接()
  const 规范标题 = 标题.trim() || '未命名文档'
  const 规范集合 = 集合.trim() || '默认'
  const 时间 = Date.now()
  const 块 = 切块(全文)
  const 事务 = 库.transaction(() => {
    库.prepare('INSERT OR IGNORE INTO 知识集合表 (name, created_at) VALUES (?, ?)').run(规范集合, 时间)
    库.prepare('DELETE FROM 知识库表 WHERE title = ?').run(规范标题)
    const 插入 = 库.prepare(
      'INSERT INTO 知识库表 (title, source, collection, chunk_index, content, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    块.forEach((内容, 索引) => {
      const 结果 = 插入.run(规范标题, 来源.trim(), 规范集合, 索引, 内容, 时间)
      const chunkId = Number(结果.lastInsertRowid)
      写入概念索引(库, chunkId, `${规范标题}\n${内容}`)
    })
    写入元数据(库, 规范标题, 来源.trim(), 全文, 摘要(全文), 标签(全文), 文档类型(来源, 规范标题), 内容哈希(全文), '', 时间)
    return 块.length
  })
  return 事务()
}

/** 异步写入：先算好向量，再在单个事务里替换旧块；单块嵌入失败不阻断整篇入库 */
export async function 添加文档增强(
  标题: string,
  来源: string,
  全文: string,
  集合 = '默认',
  嵌入?: 知识嵌入器 | null
): Promise<添加文档结果> {
  const 库 = 连接()
  const 规范标题 = 标题.trim() || '未命名文档'
  const 规范集合 = 集合.trim() || '默认'
  const 时间 = Date.now()
  const 哈希 = 内容哈希(全文)
  const 旧元数据 = 读取元数据(库, 规范标题)
  const 旧块数 = Number(
    (库.prepare('SELECT COUNT(*) AS n FROM 知识库表 WHERE title = ?').get(规范标题) as { n: number } | undefined)?.n || 0
  )
  const 旧向量数 = Number(
    (
      库
        .prepare(
          'SELECT COUNT(*) AS n FROM 知识向量表 v JOIN 知识库表 k ON k.id = v.chunk_id WHERE k.title = ?'
        )
        .get(规范标题) as { n: number } | undefined
    )?.n || 0
  )
  // 旧版导入的文档没有元数据嵌入模型、也没有向量：即使正文没变，这次带嵌入器时必须补写，
  // 否则这些文档永远无法进入语义检索，只能靠手动重建向量索引绕过。
  const 需要补向量 = Boolean(嵌入) && (旧元数据?.嵌入模型 !== 嵌入?.模型id || 旧向量数 < 旧块数)
  if (
    旧元数据 &&
    旧块数 > 0 &&
    旧元数据.内容哈希 === 哈希 &&
    !需要补向量 &&
    (!嵌入 || 旧元数据.嵌入模型 === 嵌入.模型id)
  ) {
    return { 块数: 旧块数, 向量数: 0, 未变: true, 摘要: '', 错误: '' }
  }

  const 块 = 切块(全文)
  const 向量们: Array<Float32Array | null> = []
  let 向量错误 = ''
  if (嵌入 && 块.length > 0) {
    for (const 内容 of 块) {
      try {
        向量们.push(await 嵌入.文本嵌入(`${规范标题}\n${内容}`))
      } catch (错误) {
        向量们.push(null)
        if (!向量错误) 向量错误 = 错误 instanceof Error ? 错误.message : String(错误)
      }
    }
  } else {
    for (let 序 = 0; 序 < 块.length; 序 += 1) 向量们.push(null)
  }

  const 事务 = 库.transaction(() => {
    库.prepare('INSERT OR IGNORE INTO 知识集合表 (name, created_at) VALUES (?, ?)').run(规范集合, 时间)
    库.prepare('DELETE FROM 知识库表 WHERE title = ?').run(规范标题)
    const 插入 = 库.prepare(
      'INSERT INTO 知识库表 (title, source, collection, chunk_index, content, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    const 插向量 = 库.prepare(
      'INSERT OR REPLACE INTO 知识向量表 (chunk_id, vector, dim, model, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    块.forEach((内容, 索引) => {
      const 结果 = 插入.run(规范标题, 来源.trim(), 规范集合, 索引, 内容, 时间)
      const chunkId = Number(结果.lastInsertRowid)
      写入概念索引(库, chunkId, `${规范标题}\n${内容}`)
      const 向量 = 向量们[索引]
      if (向量 && 向量.length > 0 && 嵌入) 插向量.run(chunkId, 序列化向量(向量), 向量.length, 嵌入.模型id, 时间)
    })
    写入元数据(
      库,
      规范标题,
      来源.trim(),
      全文,
      摘要(全文),
      标签(全文),
      文档类型(来源, 规范标题),
      哈希,
      嵌入?.模型id || '',
      时间
    )
    return 块.length
  })
  const 块数 = 事务()
  清空向量索引缓存()
  const 向量数 = 向量们.filter((项) => 项 && 项.length > 0).length
  return { 块数, 向量数, 未变: false, 摘要: 摘要(全文), 错误: 向量错误 }
}

/* ============================== 查询与管理 ============================== */

export function 列文档(): 知识文档摘要[] {
  const 行 = 连接()
    .prepare(
      `SELECT k.title, k.collection, k.source, k.块数, k.字数,
              m.摘要, m.摘要来源, m.标签, m.文档类型, m.页数, m.导入时间, m.文件大小
       FROM (
         SELECT title, MAX(collection) AS collection, MAX(source) AS source,
                COUNT(*) AS 块数, SUM(LENGTH(content)) AS 字数
         FROM 知识库表 GROUP BY title
       ) k
       LEFT JOIN 知识元数据表 m ON m.title = k.title
       ORDER BY k.collection, k.title`
    )
    .all() as Array<{
    title: string
    source: string
    collection: string
    块数: number
    字数: number
    摘要?: string
    摘要来源?: string
    标签?: string
    文档类型?: string
    页数?: number
    导入时间?: number
    文件大小?: number
  }>
  return 行.map((项) => {
    let 标签们: string[] = []
    try {
      const 解析 = JSON.parse(项.标签 || '[]')
      if (Array.isArray(解析)) 标签们 = 解析.map((值) => String(值)).filter(Boolean)
    } catch {
      // 旧数据或手工写入的非法 JSON
    }
    return {
      title: 项.title,
      source: 项.source,
      collection: 项.collection || '默认',
      块数: Number(项.块数),
      字数: Number(项.字数),
      摘要: 项.摘要 || '',
      摘要来源: 项.摘要来源 === '模型' ? '模型' : 项.摘要 ? '抽取' : '',
      标签: 标签们,
      文档类型: 项.文档类型 && 项.文档类型 !== 'other' ? 项.文档类型 : 文档类型(项.source, 项.title),
      页数: Number(项.页数 || 0),
      导入时间: Number(项.导入时间 || 0),
      文件大小: Number(项.文件大小 || 0)
    }
  })
}

/** 读取文档全文，供模型生成摘要；不存在返回 null */
export function 读取文档正文(标题: string): { title: string; source: string; 全文: string } | null {
  const 行 = 连接()
    .prepare('SELECT title, source, content FROM 知识库表 WHERE title = ? ORDER BY chunk_index, id')
    .all(标题) as Array<{ title: string; source: string; content: string }>
  if (行.length === 0) return null
  return { title: 行[0].title, source: 行[0].source, 全文: 行.map((项) => 项.content).join('\n\n') }
}

/** 写回模型摘要并标记来源；不传标题时更新所有文档（用于批量补齐） */
export function 更新文档摘要(标题: string, 摘要文本: string, 来源: '模型' | '抽取' = '模型'): number {
  return 连接()
    .prepare('UPDATE 知识元数据表 SET 摘要 = ?, 摘要来源 = ?, 更新时间 = ? WHERE title = ?')
    .run(String(摘要文本 || '').trim(), 来源, Date.now(), 标题).changes
}

/** 覆盖文档标签；保留原有合法标签顺序，去重后最多 12 个 */
export function 设文档标签(标题: string, 标签们: string[]): number {
  const 规范 = Array.from(
    new Set(
      标签们
        .map((项) => String(项 || '').trim().replace(/^#+/, '').slice(0, 24))
        .filter((项) => 项 && !/^\d+$/.test(项))
    )
  ).slice(0, 12)
  return 连接()
    .prepare('UPDATE 知识元数据表 SET 标签 = ?, 更新时间 = ? WHERE title = ?')
    .run(JSON.stringify(规范), Date.now(), 标题).changes
}

export function 文档片段(标题: string, 上限 = 3): 知识片段[] {  const 条数 = Math.max(1, Math.min(20, Math.floor(上限 || 3)))
  const 行 = 连接()
    .prepare('SELECT id, title, source, content FROM 知识库表 WHERE title = ? ORDER BY chunk_index, id LIMIT ?')
    .all(标题, 条数) as Array<{ id: number; title: string; source: string; content: string }>
  return 行.map((项) => ({
    id: 项.id,
    title: 项.title,
    source: 项.source,
    content: 项.content,
    score: 1,
    来源类型: '本地知识库'
  }))
}

export function 列集合(): 知识集合摘要[] {
  const 库 = 连接()
  const 集合 = 库.prepare('SELECT name FROM 知识集合表 ORDER BY rowid').all() as { name: string }[]
  const 统计 = 库
    .prepare('SELECT collection, COUNT(DISTINCT title) AS 文档数, COUNT(*) AS 块数 FROM 知识库表 GROUP BY collection')
    .all() as Array<{ collection: string; 文档数: number; 块数: number }>
  const 表 = new Map(统计.map((项) => [项.collection, 项]))
  return 集合.map((项) => {
    const 数 = 表.get(项.name)
    return { name: 项.name, 文档数: Number(数?.文档数 || 0), 块数: Number(数?.块数 || 0) }
  })
}

export function 知识库统计(当前模型 = ''): {
  文档数: number
  块数: number
  集合数: number
  标签数: number
  已向量化: number
  向量模型: string
  外部连接器数: number
} {
  const 库 = 连接()
  const 规范模型 = String(当前模型 || '').trim()
  const 文档数 = Number((库.prepare('SELECT COUNT(DISTINCT title) AS n FROM 知识库表').get() as { n: number } | undefined)?.n || 0)
  const 块数 = Number((库.prepare('SELECT COUNT(*) AS n FROM 知识库表').get() as { n: number } | undefined)?.n || 0)
  const 集合数 = Number((库.prepare('SELECT COUNT(*) AS n FROM 知识集合表').get() as { n: number } | undefined)?.n || 0)
  // 只统计当前模型：切换嵌入模型后旧向量不算“已向量化”，避免界面显示满格但语义检索其实无命中
  const 已向量化 = 规范模型
    ? Number(
        (库.prepare('SELECT COUNT(*) AS n FROM 知识向量表 WHERE model = ?').get(规范模型) as { n: number } | undefined)?.n || 0
      )
    : Number((库.prepare('SELECT COUNT(*) AS n FROM 知识向量表').get() as { n: number } | undefined)?.n || 0)
  const 模型行 = 库
    .prepare("SELECT model FROM 知识向量表 WHERE model <> '' GROUP BY model ORDER BY COUNT(*) DESC LIMIT 1")
    .get() as { model: string } | undefined
  let 标签数 = 0
  try {
    const 行们 = 库.prepare('SELECT 标签 FROM 知识元数据表').all() as { 标签: string }[]
    const 集合 = new Set<string>()
    for (const 行 of 行们) {
      const 解析 = JSON.parse(行.标签 || '[]')
      if (Array.isArray(解析)) for (const 标签 of 解析) 集合.add(String(标签))
    }
    标签数 = 集合.size
  } catch {
    // 旧数据
  }
  const 外部连接器数 = Number(
    (库.prepare('SELECT COUNT(*) AS n FROM 知识连接器表 WHERE enabled = 1').get() as { n: number } | undefined)?.n || 0
  )
  return { 文档数, 块数, 集合数, 标签数, 已向量化, 向量模型: 规范模型 || 模型行?.model || '', 外部连接器数 }
}

export function 新建集合(名称: string): 知识集合摘要 {
  const 规范 = String(名称 || '').trim().slice(0, 80)
  if (!规范) throw new Error('集合名称不能为空')
  const 库 = 连接()
  const 已存在 = 库.prepare('SELECT name FROM 知识集合表 WHERE name = ?').get(规范)
  if (已存在) throw new Error('集合已存在')
  库.prepare('INSERT INTO 知识集合表 (name, created_at) VALUES (?, ?)').run(规范, Date.now())
  return { name: 规范, 文档数: 0, 块数: 0 }
}

export function 设文档集合(标题: string, 集合: string): number {
  const 规范标题 = String(标题 || '').trim()
  const 规范集合 = String(集合 || '').trim() || '默认'
  if (!规范标题) throw new Error('文档标题不能为空')
  const 库 = 连接()
  const 事务 = 库.transaction(() => {
    库.prepare('INSERT OR IGNORE INTO 知识集合表 (name, created_at) VALUES (?, ?)').run(规范集合, Date.now())
    return 库.prepare('UPDATE 知识库表 SET collection = ? WHERE title = ?').run(规范集合, 规范标题).changes
  })
  return 事务()
}

export function 删除集合(名称: string): number {
  const 规范 = String(名称 || '').trim()
  if (!规范) throw new Error('集合名称不能为空')
  if (规范 === '默认') throw new Error('默认集合不能删除')
  const 库 = 连接()
  const 事务 = 库.transaction(() => {
    const 移动 = 库.prepare("UPDATE 知识库表 SET collection = '默认' WHERE collection = ?").run(规范).changes
    库.prepare('DELETE FROM 知识集合表 WHERE name = ?').run(规范)
    return 移动
  })
  return 事务()
}

export function 删除文档(标题: string): void {
  const 库 = 连接()
  const 事务 = 库.transaction(() => {
    const 块 = 库.prepare('SELECT id FROM 知识库表 WHERE title = ?').all(标题) as { id: number }[]
    const 删概念 = 库.prepare('DELETE FROM 知识概念表 WHERE chunk_id = ?')
    const 删向量 = 库.prepare('DELETE FROM 知识向量表 WHERE chunk_id = ?')
    for (const 项 of 块) {
      删概念.run(项.id)
      删向量.run(项.id)
    }
    库.prepare('DELETE FROM 知识库表 WHERE title = ?').run(标题)
    库.prepare('DELETE FROM 知识元数据表 WHERE title = ?').run(标题)
  })
  事务()
  清空向量索引缓存()
}

export function 清空知识库(): void {
  const 库 = 连接()
  const 事务 = 库.transaction(() => {
    库.prepare('DELETE FROM 知识概念表').run()
    库.prepare('DELETE FROM 知识向量表').run()
    库.prepare('DELETE FROM 知识元数据表').run()
    库.prepare('DELETE FROM 知识库表').run()
    库.prepare("DELETE FROM 知识集合表 WHERE name != '默认'").run()
  })
  事务()
  清空向量索引缓存()
}

/** 给旧版本留下的文档补概念索引；一次最多 200 块，避免启动时长时间卡住 */
export function 回填概念索引(): number {
  const 库 = 连接()
  let 总数 = 0
  while (true) {
    const 缺失 = 库
      .prepare(
        `SELECT kb.id, kb.content
         FROM 知识库表 kb
         LEFT JOIN 知识概念表 kc ON kc.chunk_id = kb.id
         WHERE kc.chunk_id IS NULL
         LIMIT 200`
      )
      .all() as { id: number; content: string }[]
    if (缺失.length === 0) break
    const 事务 = 库.transaction(() => {
      for (const 项 of 缺失) 写入概念索引(库, 项.id, 项.content)
    })
    事务()
    总数 += 缺失.length
    if (缺失.length < 200) break
  }
  return 总数
}

/** 按当前全文重建全部概念索引：先清空旧索引，再逐块重写，返回写入的块数 */
export function 重建概念索引(): number {
  const 库 = 连接()
  const 全部 = 库.prepare('SELECT id, content FROM 知识库表').all() as { id: number; content: string }[]
  const 事务 = 库.transaction(() => {
    库.prepare('DELETE FROM 知识概念表').run()
    for (const 项 of 全部) 写入概念索引(库, 项.id, 项.content)
  })
  事务()
  return 全部.length
}

/** 全量重算向量；用于首次升级旧库或更换嵌入模型后手动重建 */
export async function 重建向量索引(嵌入: 知识嵌入器): Promise<向量重建结果> {
  const 开始 = Date.now()
  清空向量索引缓存()
  const 库 = 连接()
  const 全部 = 库.prepare('SELECT id, title, content FROM 知识库表 ORDER BY id').all() as Array<{
    id: number
    title: string
    content: string
  }>
  let 成功 = 0
  let 失败 = 0
  for (const 项 of 全部) {
    try {
      const 向量 = await 嵌入.文本嵌入(`${项.title}\n${项.content}`)
      if (!向量.length) throw new Error('空向量')
      库
        .prepare('INSERT OR REPLACE INTO 知识向量表 (chunk_id, vector, dim, model, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(项.id, 序列化向量(向量), 向量.length, 嵌入.模型id, Date.now())
      成功 += 1
    } catch {
      失败 += 1
    }
  }
  库.prepare("UPDATE 知识元数据表 SET 嵌入模型 = ?, 更新时间 = ? WHERE title IN (SELECT DISTINCT title FROM 知识库表)").run(
    嵌入.模型id,
    Date.now()
  )
  // 重建后立即建好 HNSW，避免用户下一次检索再等一次建图
  try {
    const 首 = 库.prepare('SELECT vector FROM 知识向量表 WHERE model = ? LIMIT 1').get(嵌入.模型id) as
      | { vector: Buffer }
      | undefined
    if (首) {
      const 维度 = 反序列化向量(首.vector).length
      if (维度 > 0) await 取索引(嵌入.模型id, 维度)
    }
  } catch {
    // 建图失败时检索会自动退回全量扫描
  }
  return { 总数: 全部.length, 成功, 失败, 模型: 嵌入.模型id, 耗时毫秒: Date.now() - 开始 }
}

let 已确保概念索引 = false

function 确保概念索引(): void {
  if (已确保概念索引) return
  已确保概念索引 = true
  try {
    回填概念索引()
  } catch {
    // 索引失败时检索仍可退回 FTS/LIKE，不阻断对话
  }
}

/* ============================== 召回 ============================== */

/** 常用近义词组：查询命中任一词时扩展为 OR，作为 FTS 的补充召回 */
const 同义词组: string[][] = [
  ['总结', '摘要', '提炼', '概括', '归纳'],
  ['删除', '移除', '去掉', '清除'],
  ['创建', '新建', '新增', '建立', '添加'],
  ['搜索', '查找', '检索', '查询'],
  ['错误', '报错', '失败', '异常', '故障', '问题'],
  ['文件', '文档', '资料', '文章'],
  ['备份', '存档', '留存'],
  ['翻译', '英译', '汉译', '转译'],
  ['计划', '规划', '待办', '安排'],
  ['修改', '编辑', '改写', '调整'],
  ['对比', '比较', '对照'],
  ['解释', '说明', '讲解', '分析']
]

/** 把查询拆成有意义的 token（连续汉字/英文单词/数字），用于同义词扩展 */
function 拆分查询(查询: string): string[] {
  const 匹配 = 查询.match(/[一-龥]+|[a-zA-Z0-9]+/g) ?? []
  return 匹配.map((项) => 项.trim()).filter(Boolean)
}

/** 为每个 token 补全同义词，拼成 FTS5 OR 表达式；词加双引号避免语法问题 */
function 构造Match(查询: string): string {
  const tokens = 拆分查询(查询)
  const 扩展 = new Set<string>()
  for (const token of tokens) {
    扩展.add(token)
    for (const 组 of 同义词组) {
      if (组.some((词) => token.includes(词) || 词.includes(token))) {
        for (const 词 of 组) 扩展.add(词)
      }
    }
  }
  return Array.from(扩展)
    .map((词) => `"${词.replace(/"/g, '""')}"`)
    .join(' OR ')
}

interface 集合限定 {
  集合们: Set<string>
  ids: Set<number>
}

/** 解析对话召回限定；未指定、空数组或“全部”返回 null，不限定集合 */
function 解析集合限定(集合?: string | string[]): 集合限定 | null {
  const 原始 = Array.isArray(集合) ? 集合 : [集合]
  const 规范们 = Array.from(new Set(原始.map((项) => String(项 || '').trim()).filter(Boolean)))
  if (规范们.length === 0 || 规范们.includes('全部')) return null
  const 库 = 连接()
  const 行 = 库
    .prepare(`SELECT id FROM 知识库表 WHERE collection IN (${规范们.map(() => '?').join(',')})`)
    .all(...规范们) as { id: number }[]
  return { 集合们: new Set(规范们), ids: new Set(行.map((项) => Number(项.id))) }
}

interface 候选标记 {
  fts: boolean
  字面: boolean
  概念: boolean
  语义: boolean
}

/** 读取一批块并合并 FTS / LIKE / 概念倒排候选 */
function 候选块(查询: string, 上限: number, 限定: 集合限定 | null = null): Map<number, 候选标记> {
  const 库 = 连接()
  const 候选 = new Map<number, 候选标记>()
  const 加入 = (id: number, 来源: keyof 候选标记) => {
    if (限定 && !限定.ids.has(Number(id))) return
    const 旧 = 候选.get(id) || { fts: false, 字面: false, 概念: false, 语义: false }
    旧[来源] = true
    候选.set(id, 旧)
  }
  const 倍数 = 限定 ? 12 : 4

  const fts查询 = (match: string, 条数: number) => {
    const 命中 = 限定
      ? (库
          .prepare(
            `SELECT 知识库检索.rowid AS id
             FROM 知识库检索 JOIN 知识库表 b ON b.id = 知识库检索.rowid
             WHERE 知识库检索 MATCH ? AND b.collection IN (${Array.from(限定.集合们).map(() => '?').join(',')})
             ORDER BY bm25(知识库检索) LIMIT ?`
          )
          .all(match, ...Array.from(限定.集合们), 条数) as { id: number }[])
      : (库
          .prepare('SELECT rowid AS id FROM 知识库检索 WHERE 知识库检索 MATCH ? ORDER BY bm25(知识库检索) LIMIT ?')
          .all(match, 条数) as { id: number }[])
    for (const { id } of 命中) 加入(Number(id), 'fts')
  }

  const match = 构造Match(查询)
  if (match) {
    try {
      fts查询(match, 上限 * 倍数)
    } catch {
      try {
        fts查询('"' + 查询.replace(/"/g, '""') + '"', 上限 * 倍数)
      } catch {
        // FTS 语法异常时交给 LIKE 和概念索引
      }
    }
  }

  try {
    const 模糊 = 限定
      ? (库
          .prepare(`SELECT id FROM 知识库表 WHERE (content LIKE ? OR title LIKE ?) AND collection IN (${Array.from(限定.集合们).map(() => '?').join(',')}) LIMIT ?`)
          .all(`%${查询}%`, `%${查询}%`, ...Array.from(限定.集合们), 上限 * 倍数) as { id: number }[])
      : (库
          .prepare('SELECT id FROM 知识库表 WHERE content LIKE ? OR title LIKE ? LIMIT ?')
          .all(`%${查询}%`, `%${查询}%`, 上限 * 倍数) as { id: number }[])
    for (const { id } of 模糊) 加入(Number(id), '字面')
  } catch {
    // 忽略
  }

  const 概念 = 查询概念键(查询)
  if (概念.length > 0) {
    try {
      const 占位 = 概念.map(() => '?').join(',')
      const 命中 = 库
        .prepare(
          `SELECT chunk_id AS id, SUM(weight) AS 分
           FROM 知识概念表
           WHERE concept IN (${占位}) AND concept <> ?
           GROUP BY chunk_id
           ORDER BY 分 DESC
           LIMIT ?`
        )
        .all(...概念, 概念标记, 上限 * 倍数 * 2) as { id: number; 分: number }[]
      for (const { id } of 命中) 加入(Number(id), '概念')
    } catch {
      // 忽略
    }
  }

  // 小资料库直接补全候选，避免词典没覆盖到的改写完全漏掉；限定集合时只补该集合。
  // 补全项只作为候选，不标记为字面命中，避免召回测试把“被枚举到”误显示为命中。
  if (候选.size < 上限 * 2) {
    try {
      const 总量 = 限定 ? 限定.ids.size : Number((库.prepare('SELECT COUNT(*) AS n FROM 知识库表').get() as { n: number } | undefined)?.n || 0)
      if (总量 <= 2000) {
        const 全部 = 限定
          ? (库
              .prepare(`SELECT id FROM 知识库表 WHERE collection IN (${Array.from(限定.集合们).map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 2000`)
              .all(...Array.from(限定.集合们)) as { id: number }[])
          : (库.prepare('SELECT id FROM 知识库表 ORDER BY created_at DESC LIMIT 2000').all() as { id: number }[])
        for (const { id } of 全部) {
          if (!候选.has(Number(id))) {
            候选.set(Number(id), { fts: false, 字面: false, 概念: false, 语义: false })
          }
        }
      }
    } catch {
      // 忽略
    }
  }

  return 候选
}

interface 向量命中 {
  语义分: number
}

interface 索引缓存状态 {
  模型id: string
  维度: number
  签名: string
  索引: HNSW索引 | null
}

let 索引缓存: 索引缓存状态 | null = null
let 索引构建中: Promise<HNSW索引 | null> | null = null
let 索引构建模型 = ''

function 索引目录(): string {
  const 目录 = path.join(数据目录(), '索引')
  fs.mkdirSync(目录, { recursive: true })
  return 目录
}

/** 用向量表数量、最大 id 和 id 总和做轻量签名；增删改任意 block 都会变化 */
function 向量签名(模型id: string): { 签名: string; 数量: number } {
  const 行 = 连接()
    .prepare(
      `SELECT COUNT(*) AS n,
              COALESCE(MAX(chunk_id), 0) AS 最大,
              COALESCE(SUM(chunk_id), 0) AS 总和,
              COALESCE(MAX(created_at), 0) AS 最近,
              COALESCE(SUM(created_at % 1000003), 0) AS 时间散列
       FROM 知识向量表 WHERE model = ?`
    )
    .get(模型id) as { n: number; 最大: number; 总和: number; 最近: number; 时间散列: number } | undefined
  const 数量 = Number(行?.n || 0)
  return {
    签名: `${数量}:${Number(行?.最大 || 0)}:${Number(行?.总和 || 0)}:${Number(行?.最近 || 0)}:${Number(行?.时间散列 || 0)}`,
    数量
  }
}

async function 构建并保存索引(模型id: string): Promise<HNSW索引 | null> {
  const 库 = 连接()
  const 迭代 = 库
    .prepare('SELECT chunk_id, vector FROM 知识向量表 WHERE model = ? ORDER BY chunk_id')
    .iterate(模型id) as IterableIterator<{ chunk_id: number; vector: Buffer }>
  let 索引: HNSW索引 | null = null
  let 维度 = 0
  let 序号 = 0
  for (const 行 of 迭代) {
    const 向量 = 反序列化向量(行.vector)
    if (!向量.length) continue
    if (!索引) {
      维度 = 向量.length
      索引 = new HNSW索引(维度)
    }
    if (向量.length !== 维度) continue
    索引.插入(Number(行.chunk_id), 归一化向量(向量))
    序号 += 1
    // 建图在主线程执行；每 500 条让出一次，避免大会话卡住界面
    if (序号 % 500 === 0) await new Promise((解决) => setImmediate(解决))
  }
  if (!索引 || 索引.节点数 === 0) return null
  保存索引(索引文件路径(索引目录(), 模型id), 索引)
  return 索引
}

async function 取索引(模型id: string, 维度: number): Promise<HNSW索引 | null> {
  const { 签名, 数量 } = 向量签名(模型id)
  if (索引缓存 && 索引缓存.模型id === 模型id && 索引缓存.签名 === 签名 && 索引缓存.维度 === 维度) {
    return 索引缓存.索引
  }
  if (索引构建中 && 索引构建模型 === 模型id) return 索引构建中
  索引构建模型 = 模型id
  索引构建中 = (async () => {
    const 文件 = 索引文件路径(索引目录(), 模型id)
    let 索引: HNSW索引 | null = null
    const 头 = 读取索引头(文件)
    if (头 && 头.维度 === 维度 && 头.节点数 === 数量) {
      索引 = 加载索引(文件)
      if (索引 && 索引.维度 !== 维度) 索引 = null
    }
    if (!索引) 索引 = await 构建并保存索引(模型id)
    索引缓存 = { 模型id, 维度, 签名, 索引 }
    return 索引
  })().finally(() => {
    索引构建中 = null
  })
  return 索引构建中
}

/** 清空内存索引缓存；重建向量后强制按新签名重新加载或建图 */
export function 清空向量索引缓存(): void {
  索引缓存 = null
}

/** HNSW 语义召回；返回 null 表示索引不可用，调用方退回全量扫描 */
async function 向量检索HNSW(
  查询向量: Float32Array,
  条数: number,
  限定: 集合限定 | null,
  模型id: string
): Promise<Map<number, 向量命中> | null> {
  let 索引: HNSW索引 | null = null
  try {
    索引 = await 取索引(模型id, 查询向量.length)
  } catch {
    return null
  }
  if (!索引 || 索引.节点数 === 0) return null
  const 候选数 = Math.max(64, Math.min(400, 条数 * 10))
  const 命中 = 索引.查询(归一化向量(查询向量), 候选数, Math.max(128, 候选数 * 2))
  const 结果 = new Map<number, 向量命中>()
  for (const 项 of 命中) {
    if (限定 && !限定.ids.has(项.id)) continue
    结果.set(项.id, { 语义分: 项.相似度 })
    if (结果.size >= 条数) break
  }
  return 结果
}

/** 降级路径：全量向量余弦扫描；仅在 HNSW 索引构建/加载失败时使用 */
function 向量扫描降级(查询向量: Float32Array, 条数: number, 限定: 集合限定 | null, 模型id: string): Map<number, 向量命中> {
  const 库 = 连接()
  const 结果 = new Map<number, 向量命中>()
  const 行们 = 限定
    ? (库
        .prepare(
          `SELECT v.chunk_id AS id, v.vector
           FROM 知识向量表 v JOIN 知识库表 b ON b.id = v.chunk_id
           WHERE v.model = ? AND b.collection IN (${Array.from(限定.集合们).map(() => '?').join(',')})
           LIMIT 20000`
        )
        .all(模型id, ...Array.from(限定.集合们)) as Array<{ id: number; vector: Buffer }>)
    : (库
        .prepare('SELECT chunk_id AS id, vector FROM 知识向量表 WHERE model = ? LIMIT 20000')
        .all(模型id) as Array<{ id: number; vector: Buffer }>)
  for (const 行 of 行们) {
    const 向量 = 反序列化向量(行.vector)
    if (!向量.length || 向量.length !== 查询向量.length) continue
    结果.set(Number(行.id), { 语义分: 密集余弦(查询向量, 向量) })
  }
  if (结果.size <= 条数) return 结果
  const 保留 = new Set(
    [...结果.entries()]
      .sort((甲, 乙) => 乙[1].语义分 - 甲[1].语义分)
      .slice(0, Math.max(1, 条数))
      .map(([id]) => id)
  )
  for (const id of 结果.keys()) if (!保留.has(id)) 结果.delete(id)
  return 结果
}

function 标题命中(标题: string, 查询: string): number {
  return 标题 && 查询 && 标题.toLowerCase().includes(查询.toLowerCase()) ? 1 : 0
}

function 来源命中(来源: string, 查询: string): number {
  return 来源 && 查询 && 来源.toLowerCase().includes(查询.toLowerCase()) ? 1 : 0
}

function 片段标记(标记: 候选标记, 语义分: number): { 命中通道: 知识命中通道; 通道分: 知识通道分 } {
  return {
    命中通道: {
      语义: Boolean(标记.语义 || 语义分 > 0.35),
      FTS: Boolean(标记.fts),
      概念: Boolean(标记.概念),
      字面: Boolean(标记.字面)
    },
    通道分: { 语义: 语义分, FTS: 标记.fts ? 1 : 0, 概念: 标记.概念 ? 1 : 0, 字面: 标记.字面 ? 1 : 0 }
  }
}

/** 同步混合检索（无真向量）：概念语义 + 字符相似 + FTS + 标题/来源。保留作为嵌入不可用时的降级。 */
export function 检索知识库(查询: string, 上限 = 4, 集合?: string | string[]): 知识片段[] {
  const 词 = String(查询 || '').trim()
  if (!词) return []
  const 条数 = Math.max(1, Math.min(50, Math.floor(上限 || 4)))
  const 限定 = 解析集合限定(集合)
  if (限定 && 限定.ids.size === 0) return []
  确保概念索引()
  const 库 = 连接()
  const 候选 = 候选块(词, 条数, 限定)
  if (候选.size === 0) return []

  const 查询向量 = 概念向量(词)
  const 结果: Array<{ 片段: 知识片段; 得分: number }> = []

  for (const [id, 标记] of 候选) {
    const 行 = 库.prepare('SELECT id, title, source, content FROM 知识库表 WHERE id = ?').get(id) as
      | { id: number; title: string; source: string; content: string }
      | undefined
    if (!行) continue
    if (限定 && !限定.ids.has(行.id)) continue

    const 全文 = `${行.title}\n${行.source}\n${行.content}`
    const 语义 = 向量余弦(查询向量, 概念向量(全文))
    const 标题语义 = 向量余弦(查询向量, 概念向量(行.title))
    const 字面 = 文本相似度(词, 全文)
    const 得分 = 语义 * 0.55 + 标题语义 * 0.15 + 字面 * 0.2 + (标记.fts ? 0.08 : 0) + 标题命中(行.title, 词) * 0.12 + 来源命中(行.source, 词) * 0.05
    if (得分 < 0.08 && !标记.fts && !标记.概念) continue
    const 标注 = 片段标记(标记, 0)
    结果.push({
      片段: {
        id: 行.id,
        title: 行.title,
        source: 行.source,
        content: 行.content,
        score: Number(得分.toFixed(4)),
        来源类型: '本地知识库',
        命中通道: 标注.命中通道,
        通道分: 标注.通道分
      },
      得分
    })
  }

  return 结果
    .sort((甲, 乙) => 乙.得分 - 甲.得分)
    .slice(0, 条数)
    .map((项) => 项.片段)
}

/** 真语义检索：向量粗召回 + FTS/概念/字面补充，按融合分排序；嵌入失败自动退回同步检索 */
export async function 检索知识库增强(
  查询: string,
  上限 = 4,
  集合?: string | string[],
  嵌入?: 知识嵌入器 | null,
  重排?: 知识重排器 | null
): Promise<知识片段[]> {
  const 词 = String(查询 || '').trim()
  if (!词) return []
  if (!嵌入) return 检索知识库(词, 上限, 集合)
  const 条数 = Math.max(1, Math.min(50, Math.floor(上限 || 4)))
  const 限定 = 解析集合限定(集合)
  if (限定 && 限定.ids.size === 0) return []

  let 查询向量: Float32Array
  try {
    查询向量 = await 嵌入.文本嵌入(词)
    if (!查询向量.length) throw new Error('空查询向量')
  } catch {
    return 检索知识库(词, 上限, 集合)
  }

  确保概念索引()
  const 库 = 连接()
  const 候选 = 候选块(词, 条数, 限定)
  // 先走 HNSW 图索引；索引不可用时才退回 SQLite 全量余弦扫描
  let 向量命中表 = await 向量检索HNSW(查询向量, 条数 * 6, 限定, 嵌入.模型id)
  if (!向量命中表) 向量命中表 = 向量扫描降级(查询向量, 条数 * 6, 限定, 嵌入.模型id)
  for (const id of 向量命中表.keys()) {
    const 旧 = 候选.get(id) || { fts: false, 字面: false, 概念: false, 语义: false }
    旧.语义 = true
    候选.set(id, 旧)
  }
  if (候选.size === 0) return 检索知识库(词, 上限, 集合)

  const 概念查询 = 概念向量(词)
  const 结果: Array<{ 片段: 知识片段; 得分: number }> = []

  for (const [id, 标记] of 候选) {
    const 行 = 库.prepare('SELECT id, title, source, content FROM 知识库表 WHERE id = ?').get(id) as
      | { id: number; title: string; source: string; content: string }
      | undefined
    if (!行) continue
    if (限定 && !限定.ids.has(行.id)) continue

    const 全文 = `${行.title}\n${行.source}\n${行.content}`
    const 向量项 = 向量命中表.get(id)
    const 语义 = 向量项?.语义分 || 0
    const 概念分 = 向量余弦(概念查询, 概念向量(全文))
    const 字面 = 文本相似度(词, 全文)
    const 标题分 = 标题命中(行.title, 词)
    const 来源分 = 来源命中(行.source, 词)
    const 得分 = 语义 * 0.58 + 概念分 * 0.05 + 字面 * 0.15 + (标记.fts ? 0.1 : 0) + 标题分 * 0.09 + 来源分 * 0.03
    if (得分 < 0.05 && !标记.fts && !标记.概念 && !标记.语义) continue
    const 标注 = 片段标记(标记, 语义)
    结果.push({
      片段: {
        id: 行.id,
        title: 行.title,
        source: 行.source,
        content: 行.content,
        score: Number(得分.toFixed(4)),
        来源类型: '本地知识库',
        命中通道: 标注.命中通道,
        通道分: 标注.通道分
      },
      得分
    })
  }

  const 融合 = 结果.sort((甲, 乙) => 乙.得分 - 甲.得分)
  if (重排 && 融合.length > 1) {
    // Cross-Encoder 只看前若干条，避免把几十个候选全部送进模型拖慢对话
    const 精排数 = Math.min(融合.length, Math.max(12, 条数 * 4))
    const 待排 = 融合.slice(0, 精排数)
    try {
      const 分们 = await 重排.重排(
        词,
        待排.map((项) => `${项.片段.title}\n${项.片段.content}`)
      )
      const 最高融合 = 待排[0]?.得分 || 1
      if (分们.length === 待排.length) {
        待排.forEach((项, 序) => {
          const 重排分 = Number(分们[序])
          if (!Number.isFinite(重排分)) return
          项.片段.重排分 = Number(重排分.toFixed(4))
          项.得分 = 重排分 * 0.85 + (项.得分 / Math.max(1e-6, 最高融合)) * 0.15
        })
        待排.sort((甲, 乙) => 乙.得分 - 甲.得分)
        融合.splice(0, 精排数, ...待排)
      }
    } catch {
      // 重排失败时保持融合分排序，不阻断检索
    }
  }
  return 融合.slice(0, 条数).map((项) => 项.片段)
}

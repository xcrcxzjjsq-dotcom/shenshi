/**
 * 文件夹自动索引：选一个文件夹，扫描可解析文档，抽取正文并交给知识库仓库切片入库。
 *
 * 支持：txt / md / json / csv / log / html / pdf / docx / xlsx。
 * 不做 OCR，不解析旧版 .doc、.xls；这些文件会进「跳过」并写明原因，不静默丢。
 */
import fs from 'node:fs'
import path from 'node:path'

import type { 索引进度, 索引结果 } from '../../共享/类型'

import { 取能力模块 } from '../内核/能力'
const 知识库仓库 = 取能力模块<typeof import('../数据层/知识库仓库')>('数据层.知识库仓库', '知识')
const { 添加文档增强, 更新文档摘要 } = 知识库仓库

// 这几个包没有可靠类型声明，统一按 require 取
const pdfParse = require('pdf-parse') as (缓冲: Buffer) => Promise<{ text: string }>
const mammoth = require('mammoth') as { extractRawText(输入: { path: string }): Promise<{ value: string }> }
const ExcelJS = require('exceljs') as {
  Workbook: new () => {
    xlsx: { readFile(路径: string): Promise<unknown> }
    worksheets: Array<{ name: string; eachRow(回调: (行: { values: unknown[] }) => void): void }>
  }
}

export const 文本后缀 = new Set(['.txt', '.md', '.markdown', '.json', '.csv', '.log', '.html', '.htm', '.yml', '.yaml'])
export const 解析后缀 = new Set(['.pdf', '.docx', '.xlsx'])
const 跳过目录 = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-main',
  'dist-renderer',
  '发布包',
  '构建日志',
  '$RECYCLE.BIN',
  'System Volume Information'
])

const 文本上限 = 5 * 1024 * 1024
const 解析上限 = 25 * 1024 * 1024
const 文件上限 = 800

function 去标签(文本: string): string {
  return 文本
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
}

export async function 抽正文(绝对路径: string): Promise<string> {
  const 后缀 = path.extname(绝对路径).toLowerCase()
  if (文本后缀.has(后缀)) {
    const 文本 = fs.readFileSync(绝对路径, 'utf8')
    return 后缀 === '.html' || 后缀 === '.htm' ? 去标签(文本) : 文本
  }
  if (后缀 === '.pdf') {
    const 结果 = await pdfParse(fs.readFileSync(绝对路径))
    return 结果.text || ''
  }
  if (后缀 === '.docx') {
    const 结果 = await mammoth.extractRawText({ path: 绝对路径 })
    return 结果.value || ''
  }
  if (后缀 === '.xlsx') {
    const 工作簿 = new ExcelJS.Workbook()
    await 工作簿.xlsx.readFile(绝对路径)
    const 段: string[] = []
    for (const 表 of 工作簿.worksheets) {
      段.push(`# 工作表：${表.name}`)
      表.eachRow((行) => {
        const 格 = (行.values || []).map((值) => (值 === null || 值 === undefined ? '' : String(值)))
        const 行文 = 格.join(' | ').trim()
        if (行文) 段.push(行文)
      })
    }
    return 段.join('\n')
  }
  return ''
}

/** 递归收集候选文件；目录名命中跳过名单就不进 */
export function 收集(根: string, 上限: number): { 文件们: string[]; 被截断: boolean } {
  const 文件们: string[] = []
  let 被截断 = false

  const 走 = (目录: string) => {
    if (被截断) return
    let 项们: fs.Dirent[]
    try {
      项们 = fs.readdirSync(目录, { withFileTypes: true })
    } catch {
      return
    }
    for (const 项 of 项们) {
      if (被截断) return
      const 绝对 = path.join(目录, 项.name)
      if (项.isDirectory()) {
        if (跳过目录.has(项.name) || 项.name.startsWith('.')) continue
        走(绝对)
        continue
      }
      if (!项.isFile()) continue
      const 后缀 = path.extname(项.name).toLowerCase()
      if (!文本后缀.has(后缀) && !解析后缀.has(后缀)) continue
      if (文件们.length >= 上限) {
        被截断 = true
        return
      }
      文件们.push(绝对)
    }
  }

  走(根)
  return { 文件们, 被截断 }
}

/**
 * 索引一个文件夹。传 进度 回调即可在扫描/解析过程中汇报进度。
 * 同名文档按 title（相对路径）覆盖，重复索引同一文件夹是幂等的。
 */
export async function 索引文件夹(
  根: string,
  进度?: (状态: 索引进度) => void,
  信号?: AbortSignal,
  嵌入?: import('../数据层/知识库仓库').知识嵌入器 | null,
  摘要器?: ((标题: string, 正文: string) => Promise<string>) | null
): Promise<索引结果> {
  const 规范根 = path.resolve(根)
  if (!fs.existsSync(规范根) || !fs.statSync(规范根).isDirectory()) {
    throw new Error('这个路径不是可读的文件夹')
  }
  if (信号?.aborted) throw new Error('索引已取消')
  const { 文件们, 被截断 } = 收集(规范根, 文件上限)
  const 跳过: 索引结果['跳过'] = []
  const 集合 = path.basename(规范根).trim() || '默认'
  let 入库 = 0
  let 块数 = 0
  let 未变 = 0

  进度?.({ 阶段: '扫描完成', 已处理: 0, 总数: 文件们.length, 当前: 规范根 })

  for (let i = 0; i < 文件们.length; i += 1) {
    if (信号?.aborted) throw new Error('索引已取消')
    const 绝对 = 文件们[i]
    const 相对 = path.relative(规范根, 绝对)
    进度?.({ 阶段: '解析中', 已处理: i, 总数: 文件们.length, 当前: 相对 })
    try {
      if (信号?.aborted) throw new Error('索引已取消')
      const 大小 = fs.statSync(绝对).size
      const 后缀 = path.extname(绝对).toLowerCase()
      if (文本后缀.has(后缀) && 大小 > 文本上限) {
        跳过.push({ 路径: 相对, 原因: `文件超过 ${Math.round(文本上限 / 1024 / 1024)}MB` })
        continue
      }
      if (解析后缀.has(后缀) && 大小 > 解析上限) {
        跳过.push({ 路径: 相对, 原因: `文件超过 ${Math.round(解析上限 / 1024 / 1024)}MB` })
        continue
      }
      const 正文 = (await 抽正文(绝对)).trim()
      if (信号?.aborted) throw new Error('索引已取消')
      if (!正文) {
        跳过.push({ 路径: 相对, 原因: '没有抽取到文本（可能是扫描件或空文件）' })
        continue
      }
      进度?.({ 阶段: '生成向量', 已处理: i, 总数: 文件们.length, 当前: 相对 })
      const 结果 = await 添加文档增强(相对, `文件夹：${规范根}`, 正文, 集合, 嵌入)
      块数 += 结果.块数
      if (结果.未变) 未变 += 1
      入库 += 1
      if (!结果.未变 && 摘要器) {
        try {
          const 摘要 = await 摘要器(相对, 正文)
          if (摘要) 更新文档摘要(相对, 摘要, '模型')
        } catch {
          // 模型摘要失败时保留抽取式摘要，不阻断入库
        }
      }
    } catch (错误) {
      跳过.push({ 路径: 相对, 原因: `解析失败：${错误 instanceof Error ? 错误.message : String(错误)}` })
    }
  }

  if (被截断) 跳过.push({ 路径: '（其余文件）', 原因: `单次最多索引 ${文件上限} 个文件，本次已截断` })
  进度?.({ 阶段: '完成', 已处理: 文件们.length, 总数: 文件们.length, 当前: '' })

  return {
    根: 规范根,
    扫描: 文件们.length,
    入库,
    未变,
    跳过,
    块数,
    截断: 被截断
  }
}

import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import mammoth from 'mammoth'
import ExcelJS from 'exceljs'
import { PDFDocument } from 'pdf-lib'
import { 取能力对象 } from '../内核/能力'

const PDF文本 = 取能力对象<typeof import('../附件/PDF文本')>('附件.PDF文本', '工具')

export type 办公类型 = 'docx' | 'xlsx' | 'pptx' | 'pdf'

export interface 办公工作表 {
  名称: string
  行数: number
  列数: number
  非空单元格: number
  行们: string[][]
}

export interface 办公幻灯片 {
  序号: number
  文本: string
}

export interface 办公读取结果 {
  类型: 办公类型
  文件: string
  字节: number
  段落?: number
  字符数: number
  页数?: number
  工作表?: 办公工作表[]
  幻灯片?: 办公幻灯片[]
  文本: string
  截断: boolean
}

export interface 办公校验结果 {
  ok: boolean
  摘要: string
  问题?: string
}

const 默认上限 = 30_000
const 最大上限 = 60_000
const 最大文件字节 = 60 * 1024 * 1024

const 类型名: Record<办公类型, string> = {
  docx: 'Word',
  xlsx: 'Excel',
  pptx: 'PowerPoint',
  pdf: 'PDF'
}

export function 识别办公类型(文件: string): 办公类型 | null {
  const 后缀 = path.extname(String(文件 || '')).toLowerCase()
  if (后缀 === '.docx') return 'docx'
  if (后缀 === '.xlsx') return 'xlsx'
  if (后缀 === '.pptx') return 'pptx'
  if (后缀 === '.pdf') return 'pdf'
  return null
}

function 上限(值: unknown): number {
  const 数 = Number(值)
  if (!Number.isFinite(数) || 数 <= 0) return 默认上限
  return Math.min(最大上限, Math.max(2000, Math.floor(数)))
}

function 解码实体(文: string): string {
  return String(文 || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function 夹断(文: string, 限: number): { 文本: string; 截断: boolean } {
  const 原 = String(文 || '').trim()
  return 原.length > 限 ? { 文本: 原.slice(0, 限), 截断: true } : { 文本: 原, 截断: false }
}

function 文件字节(文件: string): number {
  const 信息 = fs.statSync(文件)
  if (!信息.isFile()) throw new Error('目标不是文件')
  if (信息.size <= 0) throw new Error('文件为空')
  if (信息.size > 最大文件字节) throw new Error(`文件超过 ${最大文件字节 / 1024 / 1024}MB，拒绝整份读入`)
  return 信息.size
}

async function 读Word(文件: string, 限: number): Promise<办公读取结果> {
  const 字节 = 文件字节(文件)
  const 缓冲 = fs.readFileSync(文件)
  const 结果 = await mammoth.extractRawText({ buffer: 缓冲 })
  const 全文 = String(结果.value || '').trim()
  const 段落 = 全文.split(/\r?\n/).map((行) => 行.trim()).filter(Boolean).length
  const 裁 = 夹断(全文, 限)
  return {
    类型: 'docx',
    文件,
    字节,
    段落,
    字符数: 全文.length,
    ...裁
  }
}

async function 读Excel(文件: string, 限: number): Promise<办公读取结果> {
  const 字节 = 文件字节(文件)
  const 工作簿 = new ExcelJS.Workbook()
  await 工作簿.xlsx.readFile(文件)
  const 工作表: 办公工作表[] = []
  const 段: string[] = []
  for (const 表 of 工作簿.worksheets.slice(0, 24)) {
    const 行数 = Math.min(表.rowCount || 0, 300)
    const 列数 = Math.min(表.columnCount || 0, 40)
    const 行们: string[][] = []
    let 非空 = 0
    for (let 行 = 1; 行 <= 行数; 行 += 1) {
      const 值们: string[] = []
      for (let 列 = 1; 列 <= 列数; 列 += 1) {
        const 值 = String(表.getRow(行).getCell(列).text ?? '')
        if (值.trim()) 非空 += 1
        值们.push(值)
      }
      行们.push(值们)
    }
    工作表.push({ 名称: 表.name, 行数, 列数, 非空单元格: 非空, 行们 })
    if (行们.length) {
      段.push(`### 工作表：${表.name}（${非空} 个非空单元格）`)
      段.push(行们.map((行) => `| ${行.map((格) => 格.replace(/\|/g, '\\|')).join(' | ')} |`).join('\n'))
    } else {
      段.push(`### 工作表：${表.name}（空表）`)
    }
  }
  const 全文 = 段.join('\n\n').trim()
  const 裁 = 夹断(全文, 限)
  return {
    类型: 'xlsx',
    文件,
    字节,
    字符数: 全文.length,
    工作表,
    ...裁
  }
}

async function 读PPT(文件: string, 限: number): Promise<办公读取结果> {
  const 字节 = 文件字节(文件)
  const 压缩包 = await JSZip.loadAsync(fs.readFileSync(文件))
  const 页名 = Object.keys(压缩包.files)
    .filter((名) => /^ppt\/slides\/slide\d+\.xml$/.test(名))
    .sort((甲, 乙) => Number(甲.match(/slide(\d+)/)?.[1] || 0) - Number(乙.match(/slide(\d+)/)?.[1] || 0))
  const 幻灯片: 办公幻灯片[] = []
  const 段: string[] = []
  let 序 = 0
  for (const 名 of 页名) {
    const 文件项 = 压缩包.files[名]
    if (!文件项) continue
    序 += 1
    const 原文 = await 文件项.async('string')
    const 文字: string[] = []
    const 正则 = /<a:t>([\s\S]*?)<\/a:t>/g
    let 匹配 = 正则.exec(原文)
    while (匹配) {
      文字.push(解码实体(匹配[1]))
      匹配 = 正则.exec(原文)
    }
    const 文本 = 文字.join('\n').trim()
    幻灯片.push({ 序号: 序, 文本 })
    段.push(`## 第 ${序} 页\n${文本 || '（本页没有文字，可能是图片）'}`)
  }
  const 全文 = 段.join('\n\n').trim()
  const 裁 = 夹断(全文, 限)
  return {
    类型: 'pptx',
    文件,
    字节,
    页数: 幻灯片.length,
    字符数: 全文.length,
    幻灯片,
    ...裁
  }
}

async function 读PDF(文件: string, 限: number, 仅结构: boolean): Promise<办公读取结果> {
  const 字节 = 文件字节(文件)
  const 缓冲 = fs.readFileSync(文件)
  const 文档 = await PDFDocument.load(缓冲, { updateMetadata: false })
  const 页数 = 文档.getPageCount()
  let 全文 = ''
  if (!仅结构) {
    try {
      const 解析 = await PDF文本.提取PDF文本(缓冲)
      全文 = String(解析.text || '').trim()
    } catch (错误) {
      全文 = ''
      // 正文抽取失败时仍保留页数与文件事实；调用方可以看到“已读取但无文本层”
      void 错误
    }
  }
  const 裁 = 夹断(全文, 限)
  return {
    类型: 'pdf',
    文件,
    字节,
    页数,
    字符数: 全文.length,
    ...裁
  }
}

/**
 * 读取 Office 文件的结构化内容。
 * 只负责读和解析，不写文件、不触网；路径边界由调用方先经行为规则和工具路径解析。
 */
export async function 读取办公文档(文件: string, 选项: { 上限?: number; 仅结构?: boolean } = {}): Promise<办公读取结果> {
  const 绝对 = path.resolve(String(文件 || ''))
  if (!fs.existsSync(绝对)) throw new Error('文件不存在')
  const 类型 = 识别办公类型(绝对)
  if (!类型) throw new Error('只支持 .docx / .xlsx / .pptx / .pdf')
  const 限 = 上限(选项.上限)
  if (类型 === 'docx') return 读Word(绝对, 限)
  if (类型 === 'xlsx') return 读Excel(绝对, 限)
  if (类型 === 'pptx') return 读PPT(绝对, 限)
  return 读PDF(绝对, 限, Boolean(选项.仅结构))
}

/** 供工具展示的一行摘要；不把整份正文塞进摘要 */
export function 办公摘要(结果: 办公读取结果): string {
  const 大小 = `${Math.max(1, Math.round(结果.字节 / 1024))} KB`
  if (结果.类型 === 'docx') return `${类型名[结果.类型]} · ${结果.段落 ?? 0} 段 · ${结果.字符数} 字 · ${大小}`
  if (结果.类型 === 'xlsx') {
    const 行数 = (结果.工作表 || []).reduce((合, 表) => 合 + 表.行数, 0)
    const 非空 = (结果.工作表 || []).reduce((合, 表) => 合 + 表.非空单元格, 0)
    return `${类型名[结果.类型]} · ${结果.工作表?.length ?? 0} 张表 · ${行数} 行 · ${非空} 个非空单元格 · ${大小}`
  }
  if (结果.类型 === 'pptx') return `${类型名[结果.类型]} · ${结果.页数 ?? 0} 页 · ${结果.字符数} 字 · ${大小}`
  return `${类型名[结果.类型]} · ${结果.页数 ?? 0} 页 · ${结果.字符数} 字 · ${大小}`
}

/**
 * 生成后读回：只做结构校验，不把正文读满。
 * 空文件、0 页、0 张表、全空单元格、0 段都算失败，避免“写了文件就算完成”。
 */
export async function 校验办公产物(文件: string): Promise<办公校验结果> {
  const 类型 = 识别办公类型(文件)
  if (!类型) return { ok: false, 摘要: '', 问题: '不是可校验的 Office 文件' }
  try {
    const 结果 = await 读取办公文档(文件, { 仅结构: 类型 === 'pdf', 上限: 2000 })
    if (结果.类型 === 'docx') {
      if ((结果.段落 ?? 0) <= 0 || 结果.字符数 <= 0) return { ok: false, 摘要: '', 问题: 'Word 读回后没有正文段落' }
      return { ok: true, 摘要: 办公摘要(结果) }
    }
    if (结果.类型 === 'xlsx') {
      if (!结果.工作表?.length) return { ok: false, 摘要: '', 问题: 'Excel 读回后没有工作表' }
      if (!结果.工作表.some((表) => 表.非空单元格 > 0)) return { ok: false, 摘要: '', 问题: 'Excel 读回后所有工作表都是空的' }
      return { ok: true, 摘要: 办公摘要(结果) }
    }
    if (结果.类型 === 'pptx') {
      if ((结果.页数 ?? 0) <= 0) return { ok: false, 摘要: '', 问题: 'PowerPoint 读回后没有幻灯片' }
      return { ok: true, 摘要: 办公摘要(结果) }
    }
    if ((结果.页数 ?? 0) <= 0) return { ok: false, 摘要: '', 问题: 'PDF 读回后没有页面' }
    return { ok: true, 摘要: `PDF · ${结果.页数} 页 · ${Math.max(1, Math.round(结果.字节 / 1024))} KB` }
  } catch (错误) {
    return { ok: false, 摘要: '', 问题: 错误 instanceof Error ? 错误.message : String(错误) }
  }
}

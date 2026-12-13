import fs from 'node:fs'
import path from 'node:path'
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell, WidthType, BorderStyle } from 'docx'
import ExcelJS from 'exceljs'
import PptxGenJS from 'pptxgenjs'
import { PDFDocument, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import type { 工具上下文, 工具结果 } from './类型'
import { 取文本 } from './类型'
import { 解析写入路径 } from './文件工具'
import { 校验办公产物 } from './办公读取'

function 落点(输入: string, 后缀: string, ctx: 工具上下文): { 路径: string; 相对: string } {
  const 原 = 输入.trim()
  if (!原) throw new Error('缺少参数：path')
  const 加后缀 = 原.toLowerCase().endsWith(后缀) ? 原 : `${原}${后缀}`
  const 绝对 = 解析写入路径(加后缀, ctx)
  return { 路径: 绝对, 相对: 加后缀 }
}

function 确认覆盖(路径: string, 相对: string): string | null {
  if (!fs.existsSync(路径)) return null
  const 信息 = fs.statSync(路径)
  if (信息.isDirectory()) return `${相对} 是目录，不能写成文件`
  // 写入是否放行由行为规则沙箱在工具入口统一判定；工具内部不再各自弹窗
  return null
}

function 完成(相对: string, 路径: string, 字节: number, 类型: string, 读回: string): 工具结果 {
  fs.mkdirSync(path.dirname(路径), { recursive: true })
  return {
    ok: true,
    content: `✅ 已生成${类型}：${相对}（${Math.round(字节 / 1024)} KB）。读回校验：${读回}。产物路径：${路径}`,
    artifacts: [{ path: 路径, kind: '文件' }]
  }
}

function 读回失败(相对: string, 路径: string, 问题: string): 工具结果 {
  return {
    ok: false,
    content: `❌ ${相对} 已写入，但生成后读回失败：${问题}。本次不算完成；文件保留在 ${路径}，请打开检查或重新生成。`
  }
}

const 行级 = (行: string): { 级: number; 文本: string } => {
  const 匹配 = /^(#{1,4})\s+(.*)$/.exec(行)
  return 匹配 ? { 级: 匹配[1].length, 文本: 匹配[2] } : { 级: 0, 文本: 行 }
}

const 是表格行 = (行: string): boolean => /^\s*\|.*\|\s*$/.test(行)
const 是表格分隔行 = (行: string): boolean => /^\s*\|?[\s:|-]+\|?\s*$/.test(行) && 行.includes('-')
const 拆表格行 = (行: string): string[] =>
  行.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((格) => 格.trim())

function 生成Word表格(行们: string[]): Table | null {
  const 数据 = 行们.filter((行) => !是表格分隔行(行)).map(拆表格行)
  if (数据.length === 0) return null
  const 列数 = Math.max(...数据.map((行) => 行.length))
  if (列数 === 0) return null
  const 边框 = {
    top: { style: BorderStyle.SINGLE, size: 4, color: 'BFBAB0' },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'BFBAB0' },
    left: { style: BorderStyle.SINGLE, size: 4, color: 'BFBAB0' },
    right: { style: BorderStyle.SINGLE, size: 4, color: 'BFBAB0' },
    insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'D8D4CB' },
    insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'D8D4CB' }
  }
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: 边框,
    rows: 数据.map((行, 行序) => new TableRow({
      tableHeader: 行序 === 0,
      children: Array.from({ length: 列数 }, (_, 列序) => new TableCell({
        margins: { top: 80, bottom: 80, left: 120, right: 120 },
        children: [new Paragraph({
          spacing: { after: 0 },
          children: [new TextRun({ text: 行[列序] || '', bold: 行序 === 0, size: 20 })]
        })]
      }))
    }))
  })
}

export async function 生成Word(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const { 路径, 相对 } = 落点(取文本(参数, 'path', true), '.docx', ctx)
  const 拦截 = 确认覆盖(路径, 相对)
  if (拦截) return { ok: false, content: 拦截 }
  const 标题 = 取文本(参数, 'title')
  const 正文 = 取文本(参数, 'content')
  const 段落: (Paragraph | Table)[] = []
  const 行们 = 正文.split(/\r?\n/)
  for (let 序 = 0; 序 < 行们.length; 序 += 1) {
    const 行 = 行们[序]
    if (是表格行(行)) {
      const 表格行们: string[] = []
      while (序 < 行们.length && 是表格行(行们[序])) {
        表格行们.push(行们[序])
        序 += 1
      }
      序 -= 1
      const 表格 = 生成Word表格(表格行们)
      if (表格) {
        段落.push(表格)
        continue
      }
    }
    if (!行.trim()) {
      段落.push(new Paragraph({ text: '' }))
    } else {
      const { 级, 文本 } = 行级(行)
      if (级 > 0) {
        const 级别 = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4][Math.min(级, 4) - 1]
        段落.push(new Paragraph({ text: 文本, heading: 级别 }))
      } else if (/^[-*]\s+/.test(行)) {
        段落.push(new Paragraph({ text: 行.replace(/^[-*]\s+/, ''), bullet: { level: 0 } }))
      } else if (/^\d+[.、]\s+/.test(行)) {
        段落.push(new Paragraph({ text: 行, spacing: { after: 80 } }))
      } else {
        段落.push(new Paragraph({ children: [new TextRun({ text: 行, size: 22 })], spacing: { after: 120 } }))
      }
    }
  }
  const 文档 = new Document({
    sections: [{
      properties: {},
      children: [
        ...(标题 ? [new Paragraph({ children: [new TextRun({ text: 标题, bold: true, size: 36 })], alignment: AlignmentType.CENTER, spacing: { after: 280 } })] : []),
        ...段落
      ]
    }]
  })
  const 缓冲 = await Packer.toBuffer(文档)
  fs.mkdirSync(path.dirname(路径), { recursive: true })
  fs.writeFileSync(路径, 缓冲)
  const 读回 = await 校验办公产物(路径)
  if (!读回.ok) return 读回失败(相对, 路径, 读回.问题 || 'Word 结构不可读')
  return 完成(相对, 路径, 缓冲.length, ' Word 文档', 读回.摘要)
}

export async function 生成Excel(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const { 路径, 相对 } = 落点(取文本(参数, 'path', true), '.xlsx', ctx)
  const 拦截 = 确认覆盖(路径, 相对)
  if (拦截) return { ok: false, content: 拦截 }
  const 原始表 = Array.isArray(参数.sheets) ? 参数.sheets : []
  const 表们 = 原始表
    .map((项, 序) => {
      const 记录 = 项 as Record<string, unknown>
      const 行们 = Array.isArray(记录.rows) ? 记录.rows : []
      return {
        名称: String(记录.name || `工作表${序 + 1}`).slice(0, 31),
        行们: 行们.map((行) => (Array.isArray(行) ? 行.map((格) => (格 === null || 格 === undefined ? '' : String(格))) : [String(行)]))
      }
    })
    .filter((表) => 表.行们.length)
  if (!表们.length) return { ok: false, content: 'sheets 为空：每个工作表至少需要一行数据' }
  const 工作簿 = new ExcelJS.Workbook()
  for (const 表 of 表们) {
    const 页 = 工作簿.addWorksheet(表.名称)
    for (const 行 of 表.行们) 页.addRow(行)
    const 表头 = 页.getRow(1)
    表头.font = { bold: true }
    表头.alignment = { vertical: 'middle' }
    页.eachRow((行, 号) => {
      if (号 > 1) 行.alignment = { vertical: 'top', wrapText: true }
    })
    const 列宽 = 表.行们[0]?.map((_, 序) => {
      const 最长 = Math.max(...表.行们.map((行) => String(行[序] || '').length), 6)
      return Math.min(48, 最长 + 4)
    }) || []
    列宽.forEach((宽, 序) => { 页.getColumn(序 + 1).width = 宽 })
    页.views = [{ state: 'frozen', ySplit: 1 }]
  }
  // exceljs 的 writeBuffer 声明成一个空壳 Buffer，与运行时真实返回、Node 22 的
  // Buffer<ArrayBufferLike> 三方都对不上；先抹到 unknown 再收成 Uint8Array，
  // 运行时行为不变（它确实返回可写的字节）
  const 缓冲 = Buffer.from((await 工作簿.xlsx.writeBuffer()) as unknown as Uint8Array)
  fs.mkdirSync(path.dirname(路径), { recursive: true })
  fs.writeFileSync(路径, 缓冲)
  const 读回 = await 校验办公产物(路径)
  if (!读回.ok) return 读回失败(相对, 路径, 读回.问题 || 'Excel 结构不可读')
  return 完成(相对, 路径, 缓冲.length, ' Excel 工作簿', 读回.摘要)
}

export async function 生成PPT(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const { 路径, 相对 } = 落点(取文本(参数, 'path', true), '.pptx', ctx)
  const 拦截 = 确认覆盖(路径, 相对)
  if (拦截) return { ok: false, content: 拦截 }
  const 标题 = 取文本(参数, 'title') || '演示文稿'
  const 原始页 = Array.isArray(参数.slides) ? 参数.slides : []
  const 页们 = 原始页
    .map((项) => {
      const 记录 = 项 as Record<string, unknown>
      return {
        标题: String(记录.title || '').slice(0, 120),
        要点: (Array.isArray(记录.bullets) ? 记录.bullets : []).map((点) => String(点).slice(0, 200)).slice(0, 8),
        备注: String(记录.notes || '').slice(0, 1200)
      }
    })
    .filter((页) => 页.标题 || 页.要点.length)
  if (!页们.length) return { ok: false, content: 'slides 为空：至少需要一页标题或要点' }
  const 演示 = new PptxGenJS()
  演示.layout = 'LAYOUT_16x9'
  演示.author = '神识'
  演示.title = 标题
  const 封面 = 演示.addSlide()
  封面.background = { color: 'EAF1ED' }
  封面.addText(标题, { x: 0.7, y: 2.1, w: 8.6, h: 1.2, fontSize: 34, bold: true, color: '1D5F55', fontFace: 'Microsoft YaHei' })
  封面.addText('由神识在本机生成', { x: 0.7, y: 3.4, w: 8.6, h: 0.5, fontSize: 13, color: '5C6661', fontFace: 'Microsoft YaHei' })
  for (const 页 of 页们) {
    const 幻灯片 = 演示.addSlide()
    幻灯片.background = { color: 'FFFFFF' }
    幻灯片.addShape('rect', { x: 0, y: 0, w: 0.18, h: 5.63, fill: { color: '1D5F55' } })
    幻灯片.addText(页.标题 || 标题, { x: 0.55, y: 0.4, w: 8.4, h: 0.8, fontSize: 24, bold: true, color: '17211D', fontFace: 'Microsoft YaHei' })
    if (页.要点.length) {
      幻灯片.addText(页.要点.map((点) => ({ text: 点, options: { bullet: { indent: 16 }, breakLine: true } })), {
        x: 0.7,
        y: 1.45,
        w: 8.2,
        h: 3.7,
        fontSize: 15,
        color: '3B423E',
        fontFace: 'Microsoft YaHei',
        lineSpacingMultiple: 1.2
      })
    }
    if (页.备注) 幻灯片.addNotes(页.备注)
  }
  const 数据 = await 演示.write({ outputType: 'nodebuffer' })
  fs.mkdirSync(path.dirname(路径), { recursive: true })
  fs.writeFileSync(路径, 数据 as Buffer)
  const 读回 = await 校验办公产物(路径)
  if (!读回.ok) return 读回失败(相对, 路径, 读回.问题 || 'PowerPoint 结构不可读')
  return 完成(相对, 路径, (数据 as Buffer).length, ' PowerPoint 演示文稿', 读回.摘要)
}

export async function 生成PDF(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const { 路径, 相对 } = 落点(取文本(参数, 'path', true), '.pdf', ctx)
  const 拦截 = 确认覆盖(路径, 相对)
  if (拦截) return { ok: false, content: 拦截 }
  const 标题 = 取文本(参数, 'title')
  const 正文 = 取文本(参数, 'content')
  if (!正文.trim()) return { ok: false, content: 'content 为空：PDF 至少需要一段正文' }
  const 字体路径 = ['C:\\Windows\\Fonts\\simhei.ttf', 'C:\\Windows\\Fonts\\msyh.ttf', 'C:\\Windows\\Fonts\\msyhbd.ttf'].find((项) => fs.existsSync(项))
  if (!字体路径) return { ok: false, content: '找不到中文字体（simhei.ttf / msyh.ttf），无法生成中文 PDF' }

  const 文档 = await PDFDocument.create()
  文档.registerFontkit(fontkit)
  文档.setTitle(标题 || '神识文档')
  文档.setAuthor('神识')
  const 字体 = await 文档.embedFont(fs.readFileSync(字体路径), { subset: true })
  const 页宽 = 595.28
  const 页高 = 841.89
  const 边距 = 54
  const 可用宽 = 页宽 - 边距 * 2
  const 底限 = 54
  let 页 = 文档.addPage([页宽, 页高])
  let 纵 = 页高 - 边距

  const 换页 = () => {
    页 = 文档.addPage([页宽, 页高])
    纵 = 页高 - 边距
  }
  const 断行 = (文本: string, 字号: number): string[] => {
    const 行们: string[] = []
    let 当前 = ''
    for (const 字 of Array.from(文本)) {
      const 候选 = 当前 + 字
      if (字体.widthOfTextAtSize(候选, 字号) > 可用宽 && 当前) {
        行们.push(当前)
        当前 = 字
      } else {
        当前 = 候选
      }
    }
    if (当前) 行们.push(当前)
    return 行们.length ? 行们 : ['']
  }
  const 写段 = (文本: string, 字号: number, 色: ReturnType<typeof rgb>, 行高 = 字号 * 1.65, 段后 = 0, 居中 = false) => {
    for (const 行 of 断行(文本, 字号)) {
      if (纵 < 底限 + 行高) 换页()
      纵 -= 行高
      const 宽 = 字体.widthOfTextAtSize(行, 字号)
      页.drawText(行, { x: 居中 ? (页宽 - 宽) / 2 : 边距, y: 纵, size: 字号, font: 字体, color: 色 })
    }
    纵 -= 段后
  }

  if (标题) {
    写段(标题, 22, rgb(0.09, 0.13, 0.11), 34, 18, true)
  }
  for (const 行 of 正文.split(/\r?\n/)) {
    if (!行.trim()) {
      纵 -= 8
      if (纵 < 底限) 换页()
      continue
    }
    const { 级, 文本 } = 行级(行)
    if (级 > 0) {
      纵 -= 6
      写段(文本, 级 === 1 ? 17 : 14, rgb(0.11, 0.37, 0.33), 26, 6)
    } else {
      写段(行, 11, rgb(0.2, 0.2, 0.2), 18, 3)
    }
  }
  const 字节 = await 文档.save()
  const 缓冲 = Buffer.from(字节)
  fs.mkdirSync(path.dirname(路径), { recursive: true })
  fs.writeFileSync(路径, 缓冲)
  const 读回 = await 校验办公产物(路径)
  if (!读回.ok) return 读回失败(相对, 路径, 读回.问题 || 'PDF 结构不可读')
  return 完成(相对, 路径, 缓冲.length, ' PDF 文档', 读回.摘要)
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Document, Packer, Paragraph, TextRun } from 'docx'
import ExcelJS from 'exceljs'
import PptxGenJS from 'pptxgenjs'
import { PDFDocument, rgb } from 'pdf-lib'
import { 读取办公文档, 办公摘要, 校验办公产物 } from '../../主进程/工具/办公读取'
import { 提取PDF文本 } from '../../主进程/附件/PDF文本'

function 临时根(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-office-'))
}

test('Office 读取：Word 返回段落、字数与正文', async () => {
  const 根 = 临时根()
  try {
    const 文件 = path.join(根, '季度总结.docx')
    const 文档 = new Document({
      sections: [{ children: [new Paragraph({ children: [new TextRun('季度总结\n第一项\n第二项')] })] }]
    })
    fs.writeFileSync(文件, await Packer.toBuffer(文档))
    const 结果 = await 读取办公文档(文件)
    assert.equal(结果.类型, 'docx')
    assert.equal(结果.段落, 3)
    assert.ok(结果.字符数 >= 12)
    assert.match(结果.文本, /第一项/)
    assert.equal((await 校验办公产物(文件)).ok, true)
  } finally {
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('Office 读取：Excel 返回工作表、行与单元格', async () => {
  const 根 = 临时根()
  try {
    const 文件 = path.join(根, '台账.xlsx')
    const 工作簿 = new ExcelJS.Workbook()
    const 表 = 工作簿.addWorksheet('台账')
    表.addRow(['项目', '金额'])
    表.addRow(['A', 12])
    fs.writeFileSync(文件, Buffer.from(await 工作簿.xlsx.writeBuffer()))
    const 结果 = await 读取办公文档(文件)
    assert.equal(结果.类型, 'xlsx')
    assert.equal(结果.工作表?.length, 1)
    assert.equal(结果.工作表?.[0]?.非空单元格, 4)
    assert.deepEqual(结果.工作表?.[0]?.行们, [['项目', '金额'], ['A', '12']])
    assert.match(办公摘要(结果), /1 张表/)
    assert.equal((await 校验办公产物(文件)).ok, true)
  } finally {
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('Office 读取：PowerPoint 按页返回文字与页数', async () => {
  const 根 = 临时根()
  try {
    const 文件 = path.join(根, '方案.pptx')
    const 演示 = new PptxGenJS()
    const 封面 = 演示.addSlide()
    封面.addText('方案', { x: 1, y: 1, w: 4, h: 1 })
    const 内容 = 演示.addSlide()
    内容.addText('要点', { x: 1, y: 1, w: 4, h: 1 })
    const 数据 = await 演示.write({ outputType: 'nodebuffer' })
    fs.writeFileSync(文件, 数据 as Buffer)
    const 结果 = await 读取办公文档(文件)
    assert.equal(结果.类型, 'pptx')
    assert.equal(结果.页数, 2)
    assert.match(结果.文本, /方案/)
    assert.match(结果.文本, /要点/)
    assert.equal((await 校验办公产物(文件)).ok, true)
  } finally {
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('Office 读取：PDF 返回页数，PDF 正文抽取单独可用，校验只认页数', async () => {
  const 根 = 临时根()
  try {
    const 文件 = path.join(根, '说明.pdf')
    const 文档 = await PDFDocument.create()
    const 页 = 文档.addPage()
    页.drawText('hello office', { x: 20, y: 20, size: 12, color: rgb(0, 0, 0) })
    const 缓冲 = Buffer.from(await 文档.save())
    fs.writeFileSync(文件, 缓冲)
    const 结果 = await 读取办公文档(文件)
    assert.equal(结果.类型, 'pdf')
    assert.equal(结果.页数, 1)
    // 工具层通过能力取 PDF 文本；单测没有装配内核，这里直接验证抽取器本身。
    assert.match((await 提取PDF文本(缓冲)).text, /hello office/)
    const 校验 = await 校验办公产物(文件)
    assert.equal(校验.ok, true)
    assert.match(校验.摘要, /1 页/)
    assert.doesNotMatch(校验.摘要, /0 字/)
  } finally {
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('Office 校验：损坏的 Word 不返回成功', async () => {
  const 根 = 临时根()
  try {
    const 文件 = path.join(根, '坏文件.docx')
    fs.writeFileSync(文件, 'not a zip')
    const 校验 = await 校验办公产物(文件)
    assert.equal(校验.ok, false)
    assert.ok((校验.问题 || '').length > 0)
  } finally {
    fs.rmSync(根, { recursive: true, force: true })
  }
})

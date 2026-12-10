import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import JSZip from 'jszip'
import { 读取IMA本地正文 } from '../../主进程/知识/IMA文件解析'

test('IMA 原文解析：PPTX 按页提取 a:t 文本', async () => {
  const 包 = new JSZip()
  包.file('ppt/slides/slide1.xml', '<p:sld><a:p><a:r><a:t>第一页</a:t></a:r></a:p><a:p><a:r><a:t>要点</a:t></a:r></a:p></p:sld>')
  包.file('ppt/slides/slide2.xml', '<p:sld><a:p><a:r><a:t>第二页</a:t></a:r></a:p></p:sld>')
  const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), 'ima-pptx-'))
  const 文件 = path.join(目录, 'a.pptx')
  try {
    fs.writeFileSync(文件, await 包.generateAsync({ type: 'nodebuffer' }))
    const 正文 = await 读取IMA本地正文(文件, 4)
    assert.match(正文, /第 1 页/)
    assert.match(正文, /第一页/)
    assert.match(正文, /第 2 页/)
    assert.match(正文, /第二页/)
  } finally {
    fs.rmSync(目录, { recursive: true, force: true })
  }
})

test('IMA 原文解析：EPUB 提取 XHTML 正文', async () => {
  const 包 = new JSZip()
  包.file('OEBPS/ch1.xhtml', '<html><body><h1>章节</h1><p>一段正文</p></body></html>')
  const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), 'ima-epub-'))
  const 文件 = path.join(目录, 'a.epub')
  try {
    fs.writeFileSync(文件, await 包.generateAsync({ type: 'nodebuffer' }))
    const 正文 = await 读取IMA本地正文(文件, 21)
    assert.match(正文, /章节/)
    assert.match(正文, /一段正文/)
  } finally {
    fs.rmSync(目录, { recursive: true, force: true })
  }
})

test('IMA 原文解析：Xmind 提取 content.json 标题', async () => {
  const 包 = new JSZip()
  包.file('content.json', JSON.stringify({ title: '根主题', children: [{ title: '子主题' }] }))
  const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), 'ima-xmind-'))
  const 文件 = path.join(目录, 'a.xmind')
  try {
    fs.writeFileSync(文件, await 包.generateAsync({ type: 'nodebuffer' }))
    const 正文 = await 读取IMA本地正文(文件, 14)
    assert.match(正文, /根主题/)
    assert.match(正文, /子主题/)
  } finally {
    fs.rmSync(目录, { recursive: true, force: true })
  }
})

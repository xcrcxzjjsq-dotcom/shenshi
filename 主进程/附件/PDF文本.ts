import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

/**
 * pdf-parse 2 的统一入口。
 *
 * v2 把 v1 的 `pdf(buffer)` 换成了 `PDFParse` 类，并且把 worker 拆成独立文件。
 * 主进程仍然用 CommonJS，所以这里保留延迟 require：只有真的遇到 PDF 才把
 * pdfjs-dist 与可选的 canvas 加载进内存。
 */

type PDF解析模块 = typeof import('pdf-parse')
type PDF工作模块 = {
  getPath(): string
  getData(): string
  CanvasFactory: unknown
}

let 模块缓存: { PDFParse: PDF解析模块['PDFParse']; 工作: PDF工作模块 } | null = null

/** 打包后 worker 文件在 app.asar.unpacked 里，优先用真实文件路径。 */
function 解包路径(路径: string): string {
  const 原 = String(路径 || '')
  if (!原.includes('app.asar') || 原.includes('app.asar.unpacked')) return 原
  const 替换 = 原.replace('app.asar', 'app.asar.unpacked')
  return fs.existsSync(替换) ? 替换 : 原
}

function 取模块(): { PDFParse: PDF解析模块['PDFParse']; 工作: PDF工作模块 } {
  if (模块缓存) return 模块缓存
  // 顺序不能反：worker 先注册 CanvasFactory / worker 路径，再加载主入口。
  const 工作 = require('pdf-parse/worker') as PDF工作模块
  const { PDFParse } = require('pdf-parse') as PDF解析模块
  const 工作路径 = 解包路径(工作.getPath())
  try {
    // Windows 的绝对路径不是合法 ESM URL，必须转成 file://。
    PDFParse.setWorker(pathToFileURL(工作路径).href)
  } catch {
    // 某些构建没有 setWorker 或路径不可读时，让运行时按默认 worker 处理。
  }
  模块缓存 = { PDFParse, 工作 }
  return 模块缓存
}

export interface PDF文本结果 {
  text: string
  total: number
}

/** 抽取 PDF 正文。按页拼接，避免 v2 在全文里插入 `-- 1 of 1 --` 页码标记。 */
export async function 提取PDF文本(缓冲: Buffer): Promise<PDF文本结果> {
  const { PDFParse } = 取模块()
  const 解析器 = new PDFParse({
    // 复制一份，避免 pdfjs 的 worker 转移 ArrayBuffer 时把调用方的 Buffer 也带走。
    data: new Uint8Array(缓冲),
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: true
  })
  try {
    const 结果 = await 解析器.getText()
    const 页文本 = Array.isArray(结果.pages)
      ? 结果.pages.map((页) => String(页.text || '').trim()).filter(Boolean)
      : []
    return {
      text: 页文本.join('\n\n') || String(结果.text || '').trim(),
      total: Number(结果.total || 页文本.length || 0)
    }
  } finally {
    try {
      await 解析器.destroy()
    } catch {
      // 释放失败不影响已经拿到的正文。
    }
  }
}

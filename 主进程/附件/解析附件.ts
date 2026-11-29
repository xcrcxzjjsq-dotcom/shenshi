import fs from 'node:fs'
import path from 'node:path'
import type { 附件内容 } from '../../共享/类型'

/** 直接按文本读取的扩展名 */
const 文本扩展名 = new Set([
  '.txt', '.md', '.markdown', '.json', '.jsonl', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.py', '.java', '.go', '.rs', '.c', '.h', '.cpp', '.hpp', '.cs', '.php', '.rb', '.swift', '.kt',
  '.css', '.scss', '.less', '.html', '.htm', '.xml', '.yml', '.yaml', '.toml', '.ini', '.conf',
  '.sql', '.sh', '.bash', '.zsh', '.ps1', '.bat', '.cmd', '.csv', '.tsv', '.log', '.gitignore', '.env'
])

/** 图片附件扩展名 */
const 图片扩展名 = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])

/** 解析体积上限（仅用于 Office / PDF / 压缩包，文本另有限制） */
const 文档体积上限 = 30 * 1024 * 1024
const 文本体积上限 = 200 * 1024
const 图片体积上限 = 5 * 1024 * 1024
const 文本最大字符 = 100000
const 文件夹最多文件 = 30
const 文件夹最大深度 = 3
const 文件夹总字节上限 = 50 * 1024 * 1024

/** 单文件读取前就能确定的上限，避免先把大文件整块读进内存再判断 */
function 单文件读取上限(名称: string): number {
  const 扩展 = path.extname(名称).toLowerCase()
  if (文本扩展名.has(扩展) || 扩展 === '') return 文本体积上限
  if (图片扩展名.has(扩展)) return 图片体积上限
  return 文档体积上限
}

function 显示大小(字节: number): string {
  if (字节 < 1024) return `${字节} B`
  if (字节 < 1024 * 1024) return `${(字节 / 1024).toFixed(0)} KB`
  return `${(字节 / 1024 / 1024).toFixed(1)} MB`
}

/** UTF-8 优先，出现替换字符时回退 GB18030（Windows 上大量 txt 是 GBK） */
function 解码文本(缓冲: Buffer): string {
  const utf8 = 缓冲.toString('utf-8')
  if (!utf8.includes('\uFFFD')) return utf8
  try {
    const gb = new TextDecoder('gb18030').decode(缓冲)
    if (gb && !gb.includes('\uFFFD')) return gb
  } catch {
    // 环境不支持 gb18030 时保留 UTF-8 结果
  }
  return utf8
}

/** 截断过长的解析结果，并说明被截断 */
function 截断文本(文本: string, 上限 = 文本最大字符): string {
  const 规整 = 文本.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (规整.length <= 上限) return 规整
  return `${规整.slice(0, 上限)}\n\n……（内容过长，已截断，原长度 ${规整.length} 字符）`
}

async function 解析Word缓冲(名称: string, 缓冲: Buffer, 大小: number): Promise<附件内容> {
  try {
    const mammoth = (await import('mammoth')) as unknown as {
      extractRawText: (输入: { buffer: Buffer }) => Promise<{ value: string }>
    }
    const 结果 = await mammoth.extractRawText({ buffer: 缓冲 })
    const 文本 = 截断文本(结果.value || '')
    return {
      name: 名称,
      content: 文本 ? 文本 : '（这个 Word 文件里没有可提取的文字，可能只有图片）',
      size: 大小
    }
  } catch (错误) {
    return {
      name: 名称,
      content: `（Word 解析失败：${错误 instanceof Error ? 错误.message : String(错误)}）`,
      size: 大小
    }
  }
}

async function 解析PDF缓冲(名称: string, 缓冲: Buffer, 大小: number): Promise<附件内容> {
  try {
    // 延迟加载：只有真的附了 PDF 才把解析库读进内存
    const 解析函数 = require('pdf-parse') as (输入: Buffer) => Promise<{ text: string; numpages: number }>
    const 结果 = await 解析函数(缓冲)
    const 文本 = String(结果.text || '')
    const 说明 = 结果.numpages > 0 ? `\n\n（共 ${结果.numpages} 页）` : ''
    const 正文 = 截断文本(文本 + 说明)
    return {
      name: 名称,
      content: 正文 ? 正文 : '（这个 PDF 里没有可提取的文字，可能是扫描件图片）',
      size: 大小
    }
  } catch (错误) {
    return {
      name: 名称,
      content: `（PDF 解析失败：${错误 instanceof Error ? 错误.message : String(错误)}）`,
      size: 大小
    }
  }
}

/** 解析 Excel：把每个工作表转成制表符分隔的文本，带行列上限 */
async function 解析Excel缓冲(名称: string, 缓冲: Buffer, 大小: number): Promise<附件内容> {
  try {
    const ExcelJS = require('exceljs') as typeof import('exceljs')
    const 工作簿 = new ExcelJS.Workbook()
    await 工作簿.xlsx.load(缓冲 as unknown as ArrayBuffer)
    const 段: string[] = []
    let 总字符 = 0
    const 每表行上限 = 2000
    const 每表列上限 = 40
    工作簿.eachSheet((表) => {
      if (总字符 >= 文本最大字符) return
      const 行: string[] = []
      const 遍历上限 = Math.min(表.rowCount, 每表行上限)
      // 用 for 循环而不是 eachRow 回调：回调里的 return 只跳过当前行，无法真正提前终止
      for (let 行号 = 1; 行号 <= 遍历上限; 行号 += 1) {
        if (总字符 >= 文本最大字符) break
        const 行对象 = 表.getRow(行号)
        const 格: string[] = []
        for (let 列 = 1; 列 <= 每表列上限; 列 += 1) {
          const 值 = 行对象.getCell(列).text
          if (值 && 值.trim()) 格.push(值.replace(/\t/g, ' ').replace(/\r?\n/g, ' ').trim())
          else 格.push('')
        }
        while (格.length > 0 && 格[格.length - 1] === '') 格.pop()
        if (格.length === 0) continue
        const 文本行 = 格.join('\t')
        行.push(文本行)
        总字符 += 文本行.length + 1
      }
      if (行.length > 0) {
        段.push(`## 工作表：${表.name}\n${行.join('\n')}`)
      }
      if (表.rowCount > 每表行上限) {
        段.push(`（工作表「${表.name}」共 ${表.rowCount} 行，只读取前 ${每表行上限} 行）`)
      }
    })
    const 正文 = 截断文本(段.join('\n\n'))
    return {
      name: 名称,
      content: 正文 ? 正文 : '（这个表格里没有可读取的单元格文字）',
      size: 大小
    }
  } catch (错误) {
    return {
      name: 名称,
      content: `（Excel 解析失败：${错误 instanceof Error ? 错误.message : String(错误)}）`,
      size: 大小
    }
  }
}

/** 解析 PPTX：解压后按页读取 a:t 文本节点 */
async function 解析PPT缓冲(名称: string, 缓冲: Buffer, 大小: number): Promise<附件内容> {
  try {
    const JSZip = (await import('jszip')).default
    const 压缩包 = await JSZip.loadAsync(缓冲)
    const 页文件 = Object.keys(压缩包.files)
      .filter((项) => /^ppt\/slides\/slide\d+\.xml$/.test(项))
      .sort((甲, 乙) => {
        const 号甲 = Number(甲.match(/slide(\d+)\.xml/)?.[1] || 0)
        const 号乙 = Number(乙.match(/slide(\d+)\.xml/)?.[1] || 0)
        return 号甲 - 号乙
      })
    if (页文件.length === 0) {
      return { name: 名称, content: '（这个 PPTX 里没有找到幻灯片页面）', size: 大小 }
    }
    const 段: string[] = []
    let 总字符 = 0
    for (let 序 = 0; 序 < 页文件.length; 序 += 1) {
      if (总字符 >= 文本最大字符) break
      const xml = await 压缩包.file(页文件[序])?.async('string')
      if (!xml) continue
      const 文字: string[] = []
      const 正则 = /<a:t>([\s\S]*?)<\/a:t>/g
      let 匹配 = 正则.exec(xml)
      while (匹配) {
        const 值 = 匹配[1]
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&amp;/g, '&')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .trim()
        if (值) 文字.push(值)
        匹配 = 正则.exec(xml)
      }
      const 正文页 = 文字.join('\n')
      段.push(`## 第 ${序 + 1} 页\n${正文页 || '（本页没有文字，可能是纯图片）'}`)
      总字符 += 正文页.length + 20
    }
    if (页文件.length > 0) 段.push(`（共 ${页文件.length} 页）`)
    const 正文 = 截断文本(段.join('\n\n'))
    return { name: 名称, content: 正文, size: 大小 }
  } catch (错误) {
    return {
      name: 名称,
      content: `（PPT 解析失败：${错误 instanceof Error ? 错误.message : String(错误)}）`,
      size: 大小
    }
  }
}

/** 读取 ZIP 条目的元数据，解压前先判断未压缩大小和压缩比 */
function ZIP条目大小(项: unknown): { 未压缩: number; 压缩后: number } {
  const 数据 = (项 as { _data?: { uncompressedSize?: number; compressedSize?: number } })._data
  return {
    未压缩: Number(数据?.uncompressedSize ?? 0),
    压缩后: Number(数据?.compressedSize ?? 0)
  }
}

/** 解析 ZIP：列出清单，并抽取其中可直接读取的文本文件 */
async function 解析压缩包缓冲(名称: string, 缓冲: Buffer, 大小: number): Promise<附件内容> {
  try {
    const JSZip = (await import('jszip')).default
    const 压缩包 = await JSZip.loadAsync(缓冲)
    const 条目 = Object.values(压缩包.files).filter((项) => !项.dir)
    const 清单 = 条目.slice(0, 200).map((项) => `- ${项.name}`)
    const 段: string[] = [`## 压缩包清单（${条目.length} 个文件${条目.length > 200 ? '，只列前 200 个' : ''}）`, 清单.join('\n')]
    let 已读 = 0
    let 总字符 = 清单.join('\n').length
    let 跳过过大 = 0
    for (const 项 of 条目) {
      if (已读 >= 20 || 总字符 >= 文本最大字符) break
      const 扩展 = path.extname(项.name).toLowerCase()
      if (!文本扩展名.has(扩展)) continue
      const 体积 = ZIP条目大小(项)
      // 未压缩大小未知时宁可不读；超过 200KB 或压缩比异常时不调用 async 解压
      if (!体积.未压缩 || 体积.未压缩 > 文本体积上限) {
        跳过过大 += 1
        continue
      }
      if (体积.压缩后 > 0 && 体积.未压缩 / 体积.压缩后 > 200) {
        跳过过大 += 1
        continue
      }
      const 数据 = await 项.async('nodebuffer')
      if (数据.length > 文本体积上限 || 数据.includes(0)) continue
      const 正文 = 解码文本(数据)
      段.push(`\n## 文件：${项.name}\n${正文.slice(0, 20000)}`)
      总字符 += 正文.length
      已读 += 1
    }
    if (已读 === 0) 段.push('\n（压缩包里没有可直接读取的文本文件；docx/pdf 等请单独拖入）')
    if (跳过过大 > 0) 段.push(`\n（已跳过 ${跳过过大} 个过大或压缩比异常的条目，未解压到内存）`)
    段.push(`\n（压缩包共 ${条目.length} 个文件，已抽取 ${已读} 个文本文件）`)
    return { name: 名称, content: 截断文本(段.join('\n')), size: 大小 }

  } catch (错误) {
    return {
      name: 名称,
      content: `（压缩包解析失败：${错误 instanceof Error ? 错误.message : String(错误)}）`,
      size: 大小
    }
  }
}

/** 解码 XHTML/OPF 里的 HTML 实体 */
function 解码实体(文本: string): string {
  return 文本
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

/** 把 EPUB 章节 XHTML 转成纯文本：去脚本样式、块级标签换行、再去标签 */
function xhtml转纯文本(xml: string): string {
  const 无脚本 = xml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
  const 带换行 = 无脚本
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|figcaption)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
  const 纯 = 带换行.replace(/<[^>]+>/g, '')
  return 解码实体(纯)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 解析 EPUB：本质是 zip，经 container.xml 找到 OPF，按 spine 顺序抽取各 XHTML 章节正文 */
async function 解析EPUB缓冲(名称: string, 缓冲: Buffer, 大小: number): Promise<附件内容> {
  try {
    const JSZip = (await import('jszip')).default
    const 压缩包 = await JSZip.loadAsync(缓冲)
    const 文件 = 压缩包.files

    // 1) META-INF/container.xml → OPF 全路径
    let opf路径 = ''
    const container = 文件['META-INF/container.xml']
    if (container) {
      const c = await container.async('string')
      const 匹配 = c.match(/<rootfile[^>]*full-path="([^"]+)"/i)
      if (匹配) opf路径 = 匹配[1]
    }

    const 章节: string[] = []
    let 总字符 = 0
    const opf目录 = opf路径.includes('/') ? opf路径.slice(0, opf路径.lastIndexOf('/') + 1) : ''

    const 收一章 = async (href: string) => {
      if (总字符 >= 文本最大字符) return
      const 相对 = decodeURIComponent(href)
      const 条目 = 文件[相对] || 文件[opf目录 + 相对] || 文件[href]
      if (!条目) return
      const xml = await 条目.async('string')
      const 文本 = xhtml转纯文本(xml)
      if (!文本) return
      章节.push(`## ${href.split('/').pop()}\n${文本}`)
      总字符 += 文本.length + 20
    }

    // 2) 按 OPF spine 顺序抽取
    if (opf路径 && 文件[opf路径]) {
      const opf = await 文件[opf路径].async('string')
      const 项映射 = new Map<string, string>()
      const 项块 = opf.match(/<item[^>]*\/?>/gi) ?? []
      for (const 块 of 项块) {
        const id = 块.match(/id="([^"]+)"/i)?.[1]
        const href = 块.match(/href="([^"]+)"/i)?.[1]
        if (id && href) 项映射.set(id, href)
      }
      const spine顺序 = [...opf.matchAll(/<itemref[^>]*idref="([^"]+)"/gi)].map((m) => m[1])
      for (const id of spine顺序) {
        const href = 项映射.get(id)
        if (href) await 收一章(href)
      }
    }

    // 3) 回退：spine 没抽到就直接按路径收集 html/xhtml
    if (章节.length === 0) {
      for (const 名 of Object.keys(文件).sort()) {
        if (总字符 >= 文本最大字符) break
        if (/\.(x?html|htm)$/i.test(名)) await 收一章(名)
      }
    }

    const 正文 = 截断文本(章节.join('\n\n'))
    return {
      name: 名称,
      content: 正文 || '（这个 EPUB 里没有提取到正文文字，可能是图片版电子书）',
      size: 大小
    }
  } catch (错误) {
    return {
      name: 名称,
      content: `（EPUB 解析失败：${错误 instanceof Error ? 错误.message : String(错误)}）`,
      size: 大小
    }
  }
}

async function 解析图片缓冲(名称: string, 缓冲: Buffer, 大小: number): Promise<附件内容> {
  const 扩展 = path.extname(名称).toLowerCase()
  if (缓冲.length > 图片体积上限) {
    return { name: 名称, content: `（图片 ${显示大小(缓冲.length)}，超过 5MB 上限，没有发送给模型）`, size: 大小 }
  }
  const 媒体类型 =
    扩展 === '.png' ? 'image/png' : 扩展 === '.webp' ? 'image/webp' : 扩展 === '.gif' ? 'image/gif' : 'image/jpeg'
  return {
    name: 名称,
    content: `（图片附件：${名称}，已随本轮发给模型，历史里只保留这条占位）`,
    size: 大小,
    图片数据: `data:${媒体类型};base64,${缓冲.toString('base64')}`
  }
}

/** 按扩展名解析一段文件内容（拖拽和磁盘读取共用同一条链路） */
async function 解析缓冲(名称: string, 缓冲: Buffer, 大小: number): Promise<附件内容> {
  const 扩展 = path.extname(名称).toLowerCase()

  if (扩展 === '.docx') {
    if (大小 > 文档体积上限) {
      return { name: 名称, content: `（Word 文件 ${显示大小(大小)}，超过 30MB 解析上限）`, size: 大小 }
    }
    return 解析Word缓冲(名称, 缓冲, 大小)
  }

  if (扩展 === '.pdf') {
    if (大小 > 文档体积上限) {
      return { name: 名称, content: `（PDF 文件 ${显示大小(大小)}，超过 30MB 解析上限）`, size: 大小 }
    }
    return 解析PDF缓冲(名称, 缓冲, 大小)
  }

  if (扩展 === '.xls') {
    return {
      name: 名称,
      content: `（旧版 Excel .xls 暂不支持，请在 Excel 或 WPS 中另存为 .xlsx 后重新添加）`,
      size: 大小
    }
  }

  if (扩展 === '.xlsx') {
    if (大小 > 文档体积上限) {
      return { name: 名称, content: `（表格 ${显示大小(大小)}，超过 30MB 解析上限）`, size: 大小 }
    }
    return 解析Excel缓冲(名称, 缓冲, 大小)
  }

  if (扩展 === '.pptx') {
    if (大小 > 文档体积上限) {
      return { name: 名称, content: `（PPT ${显示大小(大小)}，超过 30MB 解析上限）`, size: 大小 }
    }
    return 解析PPT缓冲(名称, 缓冲, 大小)
  }

  if (扩展 === '.zip') {
    if (大小 > 文档体积上限) {
      return { name: 名称, content: `（压缩包 ${显示大小(大小)}，超过 30MB 解析上限）`, size: 大小 }
    }
    return 解析压缩包缓冲(名称, 缓冲, 大小)
  }

  if (扩展 === '.epub') {
    if (大小 > 文档体积上限) {
      return { name: 名称, content: `（电子书 ${显示大小(大小)}，超过 30MB 解析上限）`, size: 大小 }
    }
    return 解析EPUB缓冲(名称, 缓冲, 大小)
  }

  if (扩展 === '.doc' || 扩展 === '.ppt' || 扩展 === '.rar' || 扩展 === '.7z') {
    return {
      name: 名称,
      content: `（旧版 ${扩展} 暂不支持解析：.doc/.ppt 请在 Office 里另存为 .docx/.pptx；.rar/.7z 请先解压或转成 .zip）`,
      size: 大小
    }
  }

  if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(扩展)) {
    return 解析图片缓冲(名称, 缓冲, 大小)
  }

  if (文本扩展名.has(扩展) || 扩展 === '') {
    if (缓冲.length > 文本体积上限) {
      return {
        name: 名称,
        content: `（文件 ${显示大小(缓冲.length)}，超过 200KB 文本读取上限，已跳过内容读取）`,
        size: 大小
      }
    }
    if (缓冲.includes(0)) return { name: 名称, content: '（二进制文件，未读取内容）', size: 大小 }
    return { name: 名称, content: 解码文本(缓冲).slice(0, 文本最大字符), size: 大小 }
  }

  return {
    name: 名称,
    content: `（${扩展 || '未知'} 类型暂不支持解析，可作为普通文件在工作目录里用命令处理）`,
    size: 大小
  }
}

/** 解析拖拽进来的文件：渲染进程读成 ArrayBuffer 后走同一条解析链路 */
export async function 解析附件缓冲(名称: string, 缓冲: Buffer): Promise<附件内容> {
  return 解析缓冲(名称, 缓冲, 缓冲.length)
}

/** 递归读取文件夹，拼成一个附件（限深度、限文件数、跳过依赖与构建目录） */
async function 解析文件夹(路径: string, 大小: number): Promise<附件内容> {
  const 段: string[] = []
  let 已读 = 0
  let 跳过 = 0
  let 已读字节 = 0
  const 跳过的目录 = new Set(['node_modules', '.git', 'dist', 'dist-main', 'dist-renderer', '发布包', '__pycache__'])

  async function 遍历(当前: string, 深度: number): Promise<void> {
    if (已读 >= 文件夹最多文件 || 已读字节 >= 文件夹总字节上限) return
    let 列表: fs.Dirent[]
    try {
      列表 = fs.readdirSync(当前, { withFileTypes: true })
    } catch {
      return
    }
    for (const 项 of 列表) {
      if (已读 >= 文件夹最多文件 || 已读字节 >= 文件夹总字节上限) return
      const 完整 = path.join(当前, 项.name)
      if (项.isDirectory()) {
        if (深度 >= 文件夹最大深度 || 跳过的目录.has(项.name)) {
          跳过 += 1
          continue
        }
        await 遍历(完整, 深度 + 1)
        continue
      }
      if (!项.isFile()) continue
      try {
        const 信息 = fs.statSync(完整)
        if (已读字节 + 信息.size > 文件夹总字节上限) {
          跳过 += 1
          continue
        }
        const 子 = await 解析附件文件(完整)
        已读字节 += 信息.size
        const 相对 = path.relative(路径, 完整).replace(/\\/g, '/')
        段.push(`## 文件：${相对}\n${子.content}`)
        已读 += 1
      } catch {
        跳过 += 1
      }
    }
  }

  await 遍历(路径, 0)
  const 正文 = 截断文本(
    `（文件夹附件：${path.basename(路径)}，已读取 ${已读} 个文件${跳过 > 0 ? `，跳过 ${跳过} 个目录/文件` : ''}）\n\n${段.join('\n\n')}`,
    文本最大字符
  )
  return { name: path.basename(路径), content: 正文, size: 大小 }
}

/** 读取一个附件：文本直读，docx/pdf/xlsx/pptx/zip 解析为文本，文件夹递归读取 */
export async function 解析附件文件(路径: string): Promise<附件内容> {
  const 名称 = path.basename(路径)
  let 信息: fs.Stats
  try {
    信息 = fs.statSync(路径)
  } catch (错误) {
    return {
      name: 名称,
      content: `（读取失败：${错误 instanceof Error ? 错误.message : String(错误)}）`,
      size: 0
    }
  }

  if (信息.isDirectory()) return 解析文件夹(路径, 信息.size)

  const 上限 = 单文件读取上限(名称)
  if (信息.size > 上限) {
    return {
      name: 名称,
      content: `（文件 ${显示大小(信息.size)}，超过该类型 ${显示大小(上限)} 的读取上限，未读取内容）`,
      size: 信息.size
    }
  }

  try {
    const 缓冲 = fs.readFileSync(路径)
    return await 解析缓冲(名称, 缓冲, 信息.size)
  } catch (错误) {
    return {
      name: 名称,
      content: `（读取失败：${错误 instanceof Error ? 错误.message : String(错误)}）`,
      size: 信息.size
    }
  }
}

/**
 * IMA 原文的本地正文抽取。
 *
 * PDF / Word / Excel / 文本继续复用 `抽正文`；
 * PPTX、EPUB、Xmind 在 IMA 里很常见，但现有文件夹索引没有覆盖，
 * 这里做只读的轻量文本抽取，不引入新的重型解析器。
 */
import fs from 'node:fs'
import JSZip from 'jszip'

import { 冲掉HTML } from './订阅解析'
import { 抽正文 } from './扫描'

function 解XML实体(文本: string): string {
  return 文本
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

async function 提取PPTX(路径: string): Promise<string> {
  const 包 = await JSZip.loadAsync(fs.readFileSync(路径))
  const 页们 = Object.keys(包.files)
    .map((名) => ({ 名, 序: Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(名)?.[1] || 0) }))
    .filter((项) => 项.序 > 0)
    .sort((甲, 乙) => 甲.序 - 乙.序)
  const 段: string[] = []
  for (const 页 of 页们) {
    const 文件 = 包.file(页.名)
    if (!文件) continue
    const xml = await 文件.async('string')
    const 段落 = [...xml.matchAll(/<a:p\b[\s\S]*?<\/a:p>/g)]
      .map((匹配) =>
        [...匹配[0].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
          .map((文本) => 解XML实体(文本[1]).trim())
          .filter(Boolean)
          .join('')
      )
      .filter(Boolean)
    if (段落.length > 0) 段.push(`## 第 ${页.序} 页\n${段落.join('\n')}`)
  }
  return 段.join('\n\n').trim()
}

async function 提取EPUB(路径: string): Promise<string> {
  const 包 = await JSZip.loadAsync(fs.readFileSync(路径))
  const 页面们 = Object.keys(包.files)
    .filter((名) => /\.(xhtml|html|htm)$/i.test(名))
    .sort()
  const 段: string[] = []
  for (const 名 of 页面们) {
    const 文件 = 包.file(名)
    if (!文件) continue
    const 文本 = 冲掉HTML(await 文件.async('string')).trim()
    if (文本) 段.push(文本)
  }
  return 段.join('\n\n').trim()
}

function 收集Xmind标题(值: unknown, 结果: string[]): void {
  if (Array.isArray(值)) {
    for (const 项 of 值) 收集Xmind标题(项, 结果)
    return
  }
  if (!值 || typeof 值 !== 'object') return
  const 对象 = 值 as Record<string, unknown>
  const 标题 = typeof 对象.title === 'string' ? 对象.title.trim() : ''
  if (标题) 结果.push(标题)
  for (const 子 of Object.values(对象)) 收集Xmind标题(子, 结果)
}

async function 提取Xmind(路径: string): Promise<string> {
  const 包 = await JSZip.loadAsync(fs.readFileSync(路径))
  const 内容 = 包.file('content.json')
  if (内容) {
    try {
      const 结果: string[] = []
      收集Xmind标题(JSON.parse(await 内容.async('string')), 结果)
      return 结果.join('\n').trim()
    } catch {
      return ''
    }
  }
  const xml = 包.file('content.xml')
  if (!xml) return ''
  const 文本 = await xml.async('string')
  return [...文本.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/g)]
    .map((项) => 解XML实体(项[1]).trim())
    .filter(Boolean)
    .join('\n')
    .trim()
}

/** 读取 IMA 下载到本地的原文；不支持的格式返回空串，由调用方写占位说明 */
export async function 读取IMA本地正文(路径: string, 媒体类型: number): Promise<string> {
  if (媒体类型 === 4) return 提取PPTX(路径)
  if (媒体类型 === 21) return 提取EPUB(路径)
  if (媒体类型 === 14) return 提取Xmind(路径)
  return 抽正文(路径)
}

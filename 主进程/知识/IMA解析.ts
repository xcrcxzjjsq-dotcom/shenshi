/**
 * IMA 知识库接口的纯数据规范化。
 *
 * 这里不发起网络请求、不读写数据库，方便单元测试；
 * 网络与文件读取在 IMA客户端.ts / IMA同步.ts。
 */

export const IMA接口根 = 'https://ima.qq.com'
export const IMA知识库前缀 = '/openapi/wiki/v1'
export const IMA笔记前缀 = '/openapi/note/v1'

export interface IMA知识库 {
  id: string
  name: string
}

export interface IMA知识条目 {
  mediaId: string
  title: string
  folderId: string
  highlight: string
}

export interface IMA文件夹条目 {
  folderId: string
  name: string
  parentFolderId: string
}

export interface IMA知识列表 {
  文档们: IMA知识条目[]
  文件夹们: IMA文件夹条目[]
  末尾: boolean
  游标: string
}

export interface IMA媒体信息 {
  媒体类型: number
  原文地址: string
  原文请求头: Record<string, string>
  笔记id: string
}

export function 取文本(值: unknown): string {
  if (typeof 值 === 'string') return 值.trim()
  if (typeof 值 === 'number' && Number.isFinite(值)) return String(值)
  return ''
}

export function 取正整数(值: unknown): number {
  const 数 = Number(值)
  return Number.isFinite(数) && 数 > 0 ? Math.round(数) : 0
}

function 取对象(值: unknown): Record<string, unknown> {
  return 值 && typeof 值 === 'object' && !Array.isArray(值) ? (值 as Record<string, unknown>) : {}
}

function 取数组(值: unknown): unknown[] {
  return Array.isArray(值) ? 值 : []
}

function 取字符串表(值: unknown): Record<string, string> {
  const 源 = 取对象(值)
  const 输出: Record<string, string> = {}
  for (const [键, 值项] of Object.entries(源)) {
    const 文本 = 取文本(值项)
    if (键 && 文本) 输出[键] = 文本
  }
  return 输出
}

/** 搜索知识库接口：空 query 通常返回当前账号可见的全部知识库 */
export function 规范知识库列表(data: unknown): IMA知识库[] {
  const 数据 = 取对象(data)
  const 结果: IMA知识库[] = []
  const 已见 = new Set<string>()
  for (const 项 of 取数组(数据.info_list)) {
    const 对象 = 取对象(项)
    const id = 取文本(对象.id)
    if (!id || 已见.has(id)) continue
    已见.add(id)
    结果.push({ id, name: 取文本(对象.name) || id })
  }
  return 结果
}

/** get_knowledge_base 返回 infos: map<id, KnowledgeBaseInfo> */
export function 规范知识库信息(data: unknown): Map<string, string> {
  const 数据 = 取对象(data)
  const 结果 = new Map<string, string>()
  for (const [id, 值] of Object.entries(取对象(数据.infos))) {
    const 对象 = 取对象(值)
    const 名称 = 取文本(对象.name) || id
    if (id) 结果.set(id, 名称)
  }
  return 结果
}

/**
 * get_knowledge_list 同时返回文件和文件夹。
 * 有些条目的 folder_id 与 media_id 都存在时，优先视为文件，避免把文件误当目录递归。
 */
export function 规范知识列表(data: unknown): IMA知识列表 {
  const 数据 = 取对象(data)
  const 文档们: IMA知识条目[] = []
  const 文件夹们: IMA文件夹条目[] = []
  const 已见文档 = new Set<string>()
  const 已见文件夹 = new Set<string>()
  for (const 项 of 取数组(数据.knowledge_list)) {
    const 对象 = 取对象(项)
    const mediaId = 取文本(对象.media_id)
    const folderId = 取文本(对象.folder_id)
    const title = 取文本(对象.title) || 取文本(对象.name)
    if (mediaId) {
      if (已见文档.has(mediaId)) continue
      已见文档.add(mediaId)
      文档们.push({
        mediaId,
        title: title || mediaId,
        folderId: folderId || 取文本(对象.parent_folder_id),
        highlight: 取文本(对象.highlight_content)
      })
      continue
    }
    if (!folderId || 已见文件夹.has(folderId)) continue
    已见文件夹.add(folderId)
    文件夹们.push({
      folderId,
      name: title || folderId,
      parentFolderId: 取文本(对象.parent_folder_id)
    })
  }
  return {
    文档们,
    文件夹们,
    末尾: Boolean(数据.is_end),
    游标: 取文本(数据.next_cursor)
  }
}

export function 规范搜索知识列表(data: unknown): IMA知识条目[] {
  const 数据 = 取对象(data)
  const 结果: IMA知识条目[] = []
  const 已见 = new Set<string>()
  for (const 项 of 取数组(数据.info_list)) {
    const 对象 = 取对象(项)
    const mediaId = 取文本(对象.media_id)
    if (!mediaId || 已见.has(mediaId)) continue
    已见.add(mediaId)
    结果.push({
      mediaId,
      title: 取文本(对象.title) || mediaId,
      folderId: 取文本(对象.parent_folder_id),
      highlight: 取文本(对象.highlight_content)
    })
  }
  return 结果
}

/** get_media_info 的三种形态：URL 文件/网页、笔记、不可访问 */
export function 规范媒体信息(data: unknown): IMA媒体信息 {
  const 数据 = 取对象(data)
  const 链接 = 取对象(数据.url_info)
  return {
    媒体类型: 取正整数(数据.media_type),
    原文地址: 取文本(链接.url),
    原文请求头: 取字符串表(链接.headers),
    笔记id: 取文本(取对象(数据.notebook_ext_info).notebook_id)
  }
}

const 后缀表: Record<number, string> = {
  1: '.pdf',
  3: '.docx',
  4: '.pptx',
  5: '.xlsx',
  7: '.md',
  9: '.png',
  13: '.txt',
  14: '.xmind',
  20: '.html',
  21: '.epub'
}

/** 根据媒体类型和标题后缀决定临时文件后缀 */
export function IMA文件后缀(媒体类型: number, 标题: string): string {
  const 标题后缀 = /(\.[a-z0-9]{1,8})$/i.exec(标题 || '')?.[1]?.toLowerCase() || ''
  if (媒体类型 === 5) {
    if (标题后缀 === '.csv' || 标题后缀 === '.txt' || 标题后缀 === '.xls' || 标题后缀 === '.xlsx') return 标题后缀
    return '.xlsx'
  }
  if (媒体类型 === 4 && 标题后缀 === '.ppt') return '.ppt'
  if (媒体类型 === 3 && 标题后缀 === '.doc') return '.doc'
  return 后缀表[媒体类型] || '.bin'
}

/** 这些类型能交给现有 `抽正文` 解析；其余类型只能保存说明性占位正文 */
export function IMA可解析文件(媒体类型: number, 标题: string): boolean {
  if (媒体类型 === 1 || 媒体类型 === 7 || 媒体类型 === 13 || 媒体类型 === 14 || 媒体类型 === 20 || 媒体类型 === 21) {
    return true
  }
  if (媒体类型 === 4) return IMA文件后缀(媒体类型, 标题) === '.pptx'
  if (媒体类型 === 3) return IMA文件后缀(媒体类型, 标题) === '.docx'
  if (媒体类型 === 5) {
    const 后缀 = IMA文件后缀(媒体类型, 标题)
    return 后缀 === '.xlsx' || 后缀 === '.csv' || 后缀 === '.txt'
  }
  return false
}

export function IMA媒体类型名(媒体类型: number): string {
  switch (媒体类型) {
    case 1:
      return 'PDF'
    case 2:
      return '网页'
    case 3:
      return 'Word'
    case 4:
      return 'PPT'
    case 5:
      return 'Excel'
    case 6:
      return '微信公众号文章'
    case 7:
      return 'Markdown'
    case 9:
      return '图片'
    case 11:
      return '笔记'
    case 12:
      return 'AI 会话'
    case 13:
      return 'TXT'
    case 14:
      return 'Xmind'
    case 15:
      return '录音'
    case 16:
      return '视频'
    case 20:
      return 'HTML'
    case 21:
      return 'EPUB'
    default:
      return `类型 ${媒体类型 || '未知'}`
  }
}

/** 占位正文，确保暂不支持的类型仍能被标题检索到，并明确告诉用户原文在 IMA */
export function IMA占位正文(标题: string, 媒体类型: number, mediaId: string, 原因 = ''): string {
  const 类型名 = IMA媒体类型名(媒体类型)
  const 说明 = 原因 ? `\n原因：${原因}` : ''
  return [
    `# ${标题}`,
    '',
    `这是来自 IMA 知识库的${类型名}资料，当前版本尚未在本地抽取全文。${说明}`,
    '',
    `IMA media_id：${mediaId}`,
    '请打开 IMA 客户端查看原文。'
  ].join('\n')
}

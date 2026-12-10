/**
 * IMA OpenAPI 的最小只读客户端。
 *
 * 只实现知识库列表、内容浏览、媒体信息、原文下载和笔记正文读取；
 * 上传、删除、重命名等写接口不在这里暴露。
 */
import fs from 'node:fs'

import {
  IMA接口根,
  IMA知识库前缀,
  IMA笔记前缀,
  规范知识库列表,
  规范知识库信息,
  规范知识列表,
  规范媒体信息,
  type IMA知识库,
  type IMA知识列表,
  type IMA媒体信息
} from './IMA解析'

export interface IMA凭据 {
  clientId: string
  apiKey: string
}

export interface IMA客户端选项 {
  baseUrl?: string
  timeoutMs?: number
  maxBytes?: number
}

interface IMA响应包 {
  code?: unknown
  msg?: unknown
  data?: unknown
}

const 默认超时 = 40_000
const 默认下载上限 = 25 * 1024 * 1024
const 默认文本上限 = 5 * 1024 * 1024

export class IMA客户端 {
  private readonly 凭据: IMA凭据
  private readonly 根: string
  private readonly 超时: number
  private readonly 下载上限: number

  constructor(凭据: IMA凭据, 选项: IMA客户端选项 = {}) {
    this.凭据 = {
      clientId: String(凭据.clientId || '').trim(),
      apiKey: String(凭据.apiKey || '').trim()
    }
    this.根 = (选项.baseUrl || IMA接口根).replace(/\/+$/, '')
    this.超时 = Math.max(5_000, Number(选项.timeoutMs) || 默认超时)
    this.下载上限 = Math.max(1024 * 1024, Number(选项.maxBytes) || 默认下载上限)
  }

  private async 请求(路径: string, 体: Record<string, unknown>): Promise<unknown> {
    if (!this.凭据.clientId) throw new Error('没有配置 IMA Client ID')
    if (!this.凭据.apiKey) throw new Error('没有配置 IMA API Key')
    let 响应: Response
    try {
      响应 = await fetch(`${this.根}${路径}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'ima-openapi-clientid': this.凭据.clientId,
          'ima-openapi-apikey': this.凭据.apiKey
        },
        body: JSON.stringify(体),
        signal: AbortSignal.timeout(this.超时)
      })
    } catch (错误) {
      const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
      throw new Error(`IMA 网络请求失败：${文本}`)
    }
    const 文本 = await 响应.text()
    if (!响应.ok) throw new Error(`IMA 返回 ${响应.status}：${文本.slice(0, 200)}`)
    let 包: IMA响应包
    try {
      包 = JSON.parse(文本) as IMA响应包
    } catch {
      throw new Error('IMA 返回了无法解析的 JSON')
    }
    if (Number(包.code) !== 0) {
      const 消息 = String(包.msg || 'IMA 接口返回错误').slice(0, 300)
      throw new Error(`IMA：${消息}`)
    }
    return 包.data
  }

  /** 空 query 拉取当前账号可见的全部知识库 */
  async 搜索知识库(query = ''): Promise<IMA知识库[]> {
    const 结果: IMA知识库[] = []
    const 已见 = new Set<string>()
    let 游标 = ''
    for (let 页 = 0; 页 < 20; 页 += 1) {
      const 数据 = await this.请求(`${IMA知识库前缀}/search_knowledge_base`, {
        query,
        cursor: 游标,
        limit: 20
      })
      for (const 项 of 规范知识库列表(数据)) {
        if (已见.has(项.id)) continue
        已见.add(项.id)
        结果.push(项)
      }
      const 对象 = 数据 && typeof 数据 === 'object' ? (数据 as Record<string, unknown>) : {}
      if (Boolean(对象.is_end)) break
      游标 = String(对象.next_cursor || '').trim()
      if (!游标) break
    }
    return 结果
  }

  async 取知识库信息(ids: string[]): Promise<Map<string, string>> {
    const 清单 = ids.map((项) => String(项 || '').trim()).filter(Boolean).slice(0, 20)
    if (清单.length === 0) return new Map()
    const 数据 = await this.请求(`${IMA知识库前缀}/get_knowledge_base`, { ids: 清单 })
    return 规范知识库信息(数据)
  }

  async 列知识(knowledgeBaseId: string, folderId = '', cursor = ''): Promise<IMA知识列表> {
    const 体: Record<string, unknown> = {
      knowledge_base_id: knowledgeBaseId,
      cursor,
      limit: 50
    }
    if (folderId) 体.folder_id = folderId
    const 数据 = await this.请求(`${IMA知识库前缀}/get_knowledge_list`, 体)
    return 规范知识列表(数据)
  }

  async 取媒体信息(mediaId: string): Promise<IMA媒体信息> {
    const 数据 = await this.请求(`${IMA知识库前缀}/get_media_info`, { media_id: mediaId })
    return 规范媒体信息(数据)
  }

  async 取笔记正文(noteId: string): Promise<string> {
    const 数据 = await this.请求(`${IMA笔记前缀}/get_doc_content`, {
      note_id: noteId,
      target_content_format: 0
    })
    const 对象 = 数据 && typeof 数据 === 'object' ? (数据 as Record<string, unknown>) : {}
    return String(对象.content || '').trim()
  }

  /** 下载文件到本地临时路径；只用于抽取正文，调用方负责清理 */
  async 下载文件(地址: string, headers: Record<string, string>, 目标路径: string): Promise<void> {
    if (!地址) throw new Error('IMA 没有返回原文地址')
    let 响应: Response
    try {
      响应 = await fetch(地址, {
        headers: { ...headers },
        signal: AbortSignal.timeout(this.超时)
      })
    } catch (错误) {
      const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
      throw new Error(`下载 IMA 原文失败：${文本}`)
    }
    if (!响应.ok) throw new Error(`下载 IMA 原文返回 ${响应.status}`)
    const 长度 = Number(响应.headers.get('content-length') || 0)
    if (长度 > this.下载上限) throw new Error(`IMA 原文超过 ${Math.round(this.下载上限 / 1024 / 1024)}MB`)
    const 缓冲 = Buffer.from(await 响应.arrayBuffer())
    if (缓冲.length > this.下载上限) throw new Error(`IMA 原文超过 ${Math.round(this.下载上限 / 1024 / 1024)}MB`)
    if (缓冲.length === 0) throw new Error('IMA 原文为空')
    fs.writeFileSync(目标路径, 缓冲)
  }

  /** 读取网页/文本型原文；HTML 由调用方去标签 */
  async 取文本(地址: string, headers: Record<string, string>): Promise<string> {
    if (!地址) throw new Error('IMA 没有返回原文地址')
    let 响应: Response
    try {
      响应 = await fetch(地址, {
        headers: { ...headers },
        signal: AbortSignal.timeout(this.超时)
      })
    } catch (错误) {
      const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
      throw new Error(`读取 IMA 原文失败：${文本}`)
    }
    if (!响应.ok) throw new Error(`读取 IMA 原文返回 ${响应.status}`)
    const 长度 = Number(响应.headers.get('content-length') || 0)
    if (长度 > 默认文本上限) throw new Error(`IMA 原文超过 ${Math.round(默认文本上限 / 1024 / 1024)}MB`)
    const 缓冲 = Buffer.from(await 响应.arrayBuffer())
    if (缓冲.length > 默认文本上限) throw new Error(`IMA 原文超过 ${Math.round(默认文本上限 / 1024 / 1024)}MB`)
    return 缓冲.toString('utf8')
  }
}

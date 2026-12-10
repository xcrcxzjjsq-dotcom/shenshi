/**
 * IMA 知识库同步：只读拉取知识库目录与原文，写入本地知识库。
 *
 * 写入仍走 `添加文档增强`，因此切块、向量、概念索引、重排和对话引用
 * 与本地文件、Obsidian、Notion 完全同一条链路。
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { 取能力模块 } from '../内核/能力'
import { 冲掉HTML } from './订阅解析'
import { 读取IMA本地正文 } from './IMA文件解析'
import { IMA客户端 } from './IMA客户端'
import {
  IMA可解析文件,
  IMA文件后缀,
  IMA占位正文,
  type IMA知识条目,
  type IMA知识库
} from './IMA解析'
import type {
  知识连接器
} from '../../共享/类型'
import type { 知识嵌入器 } from '../数据层/知识库仓库'

const 连接器仓库 = 取能力模块<typeof import('../数据层/知识连接器仓库')>('数据层.知识连接器仓库', '知识')
const 仓库 = 取能力模块<typeof import('../数据层/知识库仓库')>('数据层.知识库仓库', '知识')
const { 添加文档增强, 更新文档摘要 } = 仓库

type 摘要器 = (标题: string, 正文: string) => Promise<string>

const 最大知识库 = 20
const 最大文档 = 300
const 最大文件夹 = 200
const 最大深度 = 8

function 错误文本(错误: unknown): string {
  return 错误 instanceof Error ? 错误.message : String(错误)
}

async function 补模型摘要(摘要器: 摘要器 | null | undefined, 标题: string, 正文: string): Promise<void> {
  if (!摘要器) return
  try {
    const 摘要 = await 摘要器(标题, 正文)
    if (摘要) 更新文档摘要(标题, 摘要, '模型')
  } catch {
    // 摘要失败保留抽取式摘要，不阻断入库
  }
}

interface 带路径条目 extends IMA知识条目 {
  路径: string[]
}

interface 收集结果 {
  文档们: 带路径条目[]
  错误们: string[]
}

export async function 收集知识库文档(客户端: IMA客户端, 知识库: IMA知识库): Promise<收集结果> {
  const 文档们: 带路径条目[] = []
  const 错误们: string[] = []
  const 待走: Array<{ folderId: string; 路径: string[] }> = [{ folderId: '', 路径: [] }]
  const 已走文件夹 = new Set<string>()
  let 文件夹数 = 0

  while (待走.length > 0 && 文档们.length < 最大文档) {
    const 当前 = 待走.shift()
    if (!当前) break
    if (当前.folderId) {
      if (已走文件夹.has(当前.folderId)) continue
      已走文件夹.add(当前.folderId)
      文件夹数 += 1
      if (文件夹数 > 最大文件夹) {
        错误们.push('文件夹数量超过上限，已截断')
        break
      }
    }

    let 游标 = ''
    for (let 页 = 0; 页 < 40 && 文档们.length < 最大文档; 页 += 1) {
      let 列表
      try {
        列表 = await 客户端.列知识(知识库.id, 当前.folderId, 游标)
      } catch (错误) {
        错误们.push(`${知识库.name}${当前.路径.length ? ` / ${当前.路径.join(' / ')}` : ''}：${错误文本(错误)}`)
        break
      }
      for (const 项 of 列表.文档们) {
        if (文档们.length >= 最大文档) break
        文档们.push({ ...项, 路径: 当前.路径 })
      }
      for (const 文件夹 of 列表.文件夹们) {
        if (当前.路径.length >= 最大深度) continue
        待走.push({ folderId: 文件夹.folderId, 路径: [...当前.路径, 文件夹.name] })
      }
      if (列表.末尾 || !列表.游标) break
      游标 = 列表.游标
    }
  }

  if (文档们.length >= 最大文档) 错误们.push(`单次同步最多 ${最大文档} 个文档，已截断`)
  return { 文档们, 错误们 }
}

interface 正文结果 {
  正文: string
  来源: string
}

async function 读取文档正文(
  客户端: IMA客户端,
  文档: IMA知识条目,
  临时目录: string
): Promise<正文结果> {
  const 信息 = await 客户端.取媒体信息(文档.mediaId)
  const 媒体类型 = 信息.媒体类型

  if (媒体类型 === 11) {
    if (!信息.笔记id) throw new Error('IMA 笔记没有返回笔记 id')
    const 正文 = await 客户端.取笔记正文(信息.笔记id)
    if (!正文) throw new Error('IMA 笔记正文为空')
    return { 正文, 来源: `ima://note/${信息.笔记id}` }
  }

  if (媒体类型 === 2 || 媒体类型 === 6) {
    if (!信息.原文地址) {
      return {
        正文: IMA占位正文(文档.title, 媒体类型, 文档.mediaId, 'IMA 没有返回可访问的原文地址，请在 IMA 客户端查看原文'),
        来源: `ima://media/${文档.mediaId}`
      }
    }
    try {
      const 原文 = await 客户端.取文本(信息.原文地址, 信息.原文请求头)
      const 正文 = 冲掉HTML(原文).trim()
      if (!正文) throw new Error('IMA 网页没有抽取到正文')
      return { 正文, 来源: 信息.原文地址 }
    } catch (错误) {
      return {
        正文: IMA占位正文(文档.title, 媒体类型, 文档.mediaId, `网页原文读取失败：${错误文本(错误)}；请在 IMA 客户端查看原文`),
        来源: `ima://media/${文档.mediaId}`
      }
    }
  }

  if (IMA可解析文件(媒体类型, 文档.title)) {
    if (!信息.原文地址) {
      return {
        正文: IMA占位正文(文档.title, 媒体类型, 文档.mediaId, 'IMA 没有返回可下载的原文地址，请在 IMA 客户端查看原文'),
        来源: `ima://media/${文档.mediaId}`
      }
    }
    const 后缀 = IMA文件后缀(媒体类型, 文档.title)
    const 本地 = path.join(临时目录, `${randomUUID()}${后缀}`)
    try {
      await 客户端.下载文件(信息.原文地址, 信息.原文请求头, 本地)
      const 正文 = (await 读取IMA本地正文(本地, 媒体类型)).trim()
      if (!正文) throw new Error('IMA 原文没有抽取到文本')
      return { 正文, 来源: `ima://media/${文档.mediaId}` }
    } catch (错误) {
      return {
        正文: IMA占位正文(文档.title, 媒体类型, 文档.mediaId, `原文读取或解析失败：${错误文本(错误)}；请在 IMA 客户端查看原文`),
        来源: `ima://media/${文档.mediaId}`
      }
    } finally {
      try {
        fs.rmSync(本地, { force: true })
      } catch {
        // 临时文件清理失败不阻断入库
      }
    }
  }

  return {
    正文: IMA占位正文(文档.title, 媒体类型, 文档.mediaId, '该格式暂不支持本地全文抽取'),
    来源: `ima://media/${文档.mediaId}`
  }
}

function 文档标题(连接器: 知识连接器, 知识库: IMA知识库, 文档: 带路径条目): string {
  const 路径 = [...文档.路径, 文档.title].filter(Boolean).join(' / ')
  return `${连接器.名称} · ${知识库.name} · ${路径}`
}

/** 返回本次新增（内容有变化）的文档数；未变化文档不会增加计数 */
export async function 同步IMA(
  连接器: 知识连接器,
  嵌入?: 知识嵌入器 | null,
  摘要器?: 摘要器 | null
): Promise<number> {
  const clientId = String(连接器.配置.imaClientId || '').trim()
  const apiKey = await 连接器仓库.取连接器密钥(连接器.id)
  if (!clientId) throw new Error('没有配置 IMA Client ID')
  if (!apiKey) throw new Error('没有配置 IMA API Key')

  const 客户端 = new IMA客户端({ clientId, apiKey })
  const 指定知识库 = (连接器.配置.imaKnowledgeBaseIds || []).map((项) => String(项 || '').trim()).filter(Boolean)
  let 知识库们: IMA知识库[] = []

  if (指定知识库.length > 0) {
    const 名称表 = await 客户端.取知识库信息(指定知识库).catch(() => new Map<string, string>())
    知识库们 = 指定知识库.map((id) => ({ id, name: 名称表.get(id) || id }))
  } else {
    知识库们 = await 客户端.搜索知识库('')
  }
  知识库们 = 知识库们.slice(0, 最大知识库)
  if (知识库们.length === 0) throw new Error('没有找到可访问的 IMA 知识库，请检查账号权限或填写知识库 ID')

  const 临时目录 = fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-ima-'))
  let 新增 = 0
  let 失败 = 0
  const 错误们: string[] = []

  try {
    for (const 知识库 of 知识库们) {
      const 收集 = await 收集知识库文档(客户端, 知识库)
      错误们.push(...收集.错误们)
      if (收集.文档们.length === 0) continue

      for (const 文档 of 收集.文档们) {
        const 标题 = 文档标题(连接器, 知识库, 文档)
        try {
          const 结果 = await 读取文档正文(客户端, 文档, 临时目录)
          const 入库 = await 添加文档增强(标题, 结果.来源, 结果.正文, 连接器.名称, 嵌入)
          if (!入库.未变) {
            新增 += 1
            await 补模型摘要(摘要器, 标题, 结果.正文)
          }
        } catch (错误) {
          失败 += 1
          if (错误们.length < 100) 错误们.push(`${标题}：${错误文本(错误)}`)
        }
      }
    }
  } finally {
    try {
      fs.rmSync(临时目录, { recursive: true, force: true })
    } catch {
      // 临时目录清理失败不改变同步结果
    }
  }

  if (新增 === 0 && 失败 > 0) throw new Error(错误们.slice(0, 8).join('；'))
  return 新增
}

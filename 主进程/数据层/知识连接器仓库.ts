/** 外部知识库连接器的持久化与状态维护 */
import { randomUUID } from 'node:crypto'
import { safeStorage } from 'electron'
import { 获取数据库 } from './数据库'
import { 解析配置, 规范配置 } from './连接器配置'
import { 合法连接器类型, 转连接器, type 连接器行 } from './连接器映射'
import type {
  知识连接器,
  知识连接器配置,
  知识连接器类型
} from '../../共享/类型'


async function 加密IMA密钥(明文: string): Promise<string> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error('系统凭据加密不可用，无法保存 IMA API Key')
  }
  return (await safeStorage.encryptStringAsync(明文)).toString('base64')
}

async function 解密IMA密钥(密文: string): Promise<string> {
  try {
    return (await safeStorage.decryptStringAsync(Buffer.from(密文, 'base64'))).result
  } catch {
    throw new Error('IMA API Key 解密失败，请重新保存连接器')
  }
}

/** 仅供主进程内部读取原始配置（含密钥密文）；不要通过 IPC 暴露 */
export function 取连接器原始配置(id: string): 知识连接器配置 | null {
  const 行 = 获取数据库().prepare('SELECT * FROM 知识连接器表 WHERE id = ?').get(String(id || '')) as
    | 连接器行
    | undefined
  return 行 ? 解析配置(行.config) : null
}

/** 取解密后的 IMA API Key；仅同步器使用 */
export async function 取连接器密钥(id: string): Promise<string> {
  const 密文 = String(取连接器原始配置(id)?.imaApiKeyCipher || '').trim()
  return 密文 ? 解密IMA密钥(密文) : ''
}


export function 列连接器(): 知识连接器[] {
  const 行们 = 获取数据库()
    .prepare('SELECT * FROM 知识连接器表 ORDER BY created_at, id')
    .all() as 连接器行[]
  return 行们.map(转连接器)
}

export function 取连接器(id: string): 知识连接器 | null {
  const 行 = 获取数据库().prepare('SELECT * FROM 知识连接器表 WHERE id = ?').get(String(id || '')) as
    | 连接器行
    | undefined
  return 行 ? 转连接器(行) : null
}

export async function 保存连接器(输入: {
  id?: string
  名称: string
  类型: 知识连接器类型
  启用: boolean
  配置: 知识连接器配置
}): Promise<知识连接器> {
  const 类型 = 合法连接器类型.includes(输入.类型) ? 输入.类型 : 'folder'
  const 名称 = String(输入.名称 || '').trim().slice(0, 80) || 类型名(类型)
  const 配置 = 规范配置(输入.配置)
  if (类型 === 'ima') {
    const 明文 = String(配置.imaApiKey || '').trim()
    delete 配置.imaApiKey
    if (明文) {
      配置.imaApiKeyCipher = await 加密IMA密钥(明文)
    } else if (输入.id) {
      const 旧配置 = 取连接器原始配置(输入.id)
      const 旧密文 = String(旧配置?.imaApiKeyCipher || '').trim()
      if (旧密文) 配置.imaApiKeyCipher = 旧密文
    }
  } else {
    delete 配置.imaClientId
    delete 配置.imaApiKey
    delete 配置.imaApiKeyCipher
    delete 配置.imaKnowledgeBaseIds
  }
  const 库 = 获取数据库()
  const 时间 = Date.now()
  if (输入.id) {
    const 旧 = 取连接器(输入.id)
    if (!旧) throw new Error('连接器不存在')
    库
      .prepare('UPDATE 知识连接器表 SET name = ?, type = ?, config = ?, enabled = ?, updated_at = ? WHERE id = ?')
      .run(名称, 类型, JSON.stringify(配置), 输入.启用 ? 1 : 0, 时间, 输入.id)
    return 取连接器(输入.id) as 知识连接器
  }
  const id = randomUUID()
  库
    .prepare(
      `INSERT INTO 知识连接器表
       (id, name, type, config, enabled, last_sync, last_count, last_status, last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 0, '等待', '', ?, ?)`
    )
    .run(id, 名称, 类型, JSON.stringify(配置), 输入.启用 ? 1 : 0, 时间, 时间)
  return 取连接器(id) as 知识连接器
}

export function 删除连接器(id: string): void {
  获取数据库().prepare('DELETE FROM 知识连接器表 WHERE id = ?').run(String(id || ''))
}

export function 记连接器状态(
  id: string,
  状态: 知识连接器['状态'],
  新增数: number,
  错误: string,
  上次同步 = Date.now()
): void {
  获取数据库()
    .prepare('UPDATE 知识连接器表 SET last_status = ?, last_count = ?, last_error = ?, last_sync = ?, updated_at = ? WHERE id = ?')
    .run(状态, Math.max(0, Math.round(新增数)), String(错误 || '').slice(0, 500), 上次同步, Date.now(), id)
}

export function 类型名(类型: 知识连接器类型): string {
  if (类型 === 'obsidian') return 'Obsidian 仓库'
  if (类型 === 'notion') return 'Notion 数据库'
  if (类型 === 'rss') return 'RSS / Atom'
  if (类型 === 'ima') return 'IMA 知识库'
  return '本地文件夹'
}

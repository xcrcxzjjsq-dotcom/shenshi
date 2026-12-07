import crypto from 'node:crypto'
import fs from 'node:fs'
import { 取能力, 取能力模块 } from '../内核/能力'

import type {
  中枢供应商,
  中枢供应商协议,
  中枢凭据,
  中枢模型,
  中枢模型来源,
  中枢用途,
  中枢运行时档案,
  中枢一键设置
} from '../../共享/模型中枢'

const 密钥仓库 = 取能力模块<typeof import('../数据层/密钥仓库')>('数据层.密钥仓库', '模型')
const { 保存密钥, 读取密钥, 删除密钥 } = 密钥仓库

// 数据库能力经内核派发，调用方 '模型'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '模型')

const 凭据键前缀 = '模型中枢凭据.'

export function 新id(前缀: string): string {
  return `${前缀}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
}

let 已确保表 = false

/** 建表（幂等）。所有中枢数据独立成表，避免与旧模型库互相污染 */
export function 确保中枢表(): void {
  if (已确保表) return
  const 库 = 获取数据库()
  库.exec(`
    CREATE TABLE IF NOT EXISTS 模型中枢供应商表 (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      protocol TEXT NOT NULL DEFAULT 'openai',
      base_url TEXT NOT NULL DEFAULT '',
      preset TEXT NOT NULL DEFAULT '',
      headers TEXT NOT NULL DEFAULT '',
      model_path TEXT NOT NULL DEFAULT '',
      models_path TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS 模型中枢凭据表 (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      is_current INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 模型中枢凭据索引 ON 模型中枢凭据表(provider_id, is_current);
    CREATE TABLE IF NOT EXISTS 模型中枢模型表 (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL DEFAULT '',
      model_key TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '云端',
      purpose TEXT NOT NULL DEFAULT '通用',
      enabled INTEGER NOT NULL DEFAULT 1,
      tools INTEGER NOT NULL DEFAULT 1,
      vision INTEGER NOT NULL DEFAULT 0,
      reasoning INTEGER NOT NULL DEFAULT 0,
      json_mode INTEGER NOT NULL DEFAULT 1,
      stream_mode INTEGER NOT NULL DEFAULT 1,
      ctx_in INTEGER NOT NULL DEFAULT 0,
      ctx_out INTEGER NOT NULL DEFAULT 0,
      params_b REAL NOT NULL DEFAULT 0,
      quant TEXT NOT NULL DEFAULT '',
      arch TEXT NOT NULL DEFAULT '',
      local_file TEXT NOT NULL DEFAULT '',
      projector TEXT NOT NULL DEFAULT '',
      local_dir TEXT NOT NULL DEFAULT '',
      runtime_id TEXT NOT NULL DEFAULT '',
      health TEXT NOT NULL DEFAULT '未检测',
      latency_ms INTEGER NOT NULL DEFAULT 0,
      last_checked INTEGER NOT NULL DEFAULT 0,
      last_used INTEGER NOT NULL DEFAULT 0,
      fit TEXT NOT NULL DEFAULT '未知',
      fit_note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 模型中枢模型供应商索引 ON 模型中枢模型表(provider_id);
    CREATE TABLE IF NOT EXISTS 模型中枢运行时表 (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      backend TEXT NOT NULL DEFAULT '自动',
      ctx INTEGER NOT NULL DEFAULT 0,
      gpu_layers INTEGER NOT NULL DEFAULT 0,
      threads INTEGER NOT NULL DEFAULT 0,
      batch INTEGER NOT NULL DEFAULT 512,
      kv TEXT NOT NULL DEFAULT 'q8_0',
      flash INTEGER NOT NULL DEFAULT 1,
      mmap INTEGER NOT NULL DEFAULT 1,
      slots INTEGER NOT NULL DEFAULT 1,
      port INTEGER NOT NULL DEFAULT 0,
      resident INTEGER NOT NULL DEFAULT 0,
      extra TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS 模型中枢元数据表 (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );
  `)
  // 迁移过程会回读元数据，元数据读取又会调用本函数；先置位切断递归
  已确保表 = true
  补模型能力列()
  迁移旧数据()
  清理旧模型表()
}

/** 老库补列：JSON / 流式能力是后加的，CREATE TABLE IF NOT EXISTS 不会补 */
function 补模型能力列(): void {
  const 库 = 获取数据库()
  const 列 = 库.prepare('PRAGMA table_info(模型中枢模型表)').all() as Array<{ name: string }>
  const 已有 = new Set(列.map((项) => 项.name))
  if (!已有.has('json_mode')) 库.exec('ALTER TABLE 模型中枢模型表 ADD COLUMN json_mode INTEGER NOT NULL DEFAULT 1')
  if (!已有.has('stream_mode')) 库.exec('ALTER TABLE 模型中枢模型表 ADD COLUMN stream_mode INTEGER NOT NULL DEFAULT 1')
}

/* ---------------------------- 元数据 ---------------------------- */

export function 读取中枢元数据(键: string): string {
  确保中枢表()
  const 行 = 获取数据库().prepare('SELECT value FROM 模型中枢元数据表 WHERE key = ?').get(键) as
    | { value: string }
    | undefined
  return 行?.value ?? ''
}

export function 写入中枢元数据(键: string, 值: string): void {
  获取数据库()
    .prepare(
      'INSERT INTO 模型中枢元数据表 (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    .run(键, 值)
}

export function 读取当前模型id(): string {
  return 读取中枢元数据('当前模型id')
}

export function 设置当前模型id(id: string): void {
  写入中枢元数据('当前模型id', String(id || ''))
}

/** 回退模型 id 列表；按数组顺序依次尝试 */
export function 读取回退模型ids(): string[] {
  const 原文 = 读取中枢元数据('回退模型ids')
  if (!原文) return []
  try {
    const 值 = JSON.parse(原文) as unknown
    if (!Array.isArray(值)) return []
    const 结果: string[] = []
    for (const 项 of 值) {
      const id = String(项 || '').trim()
      if (id && !结果.includes(id)) 结果.push(id)
    }
    return 结果
  } catch {
    return []
  }
}

export function 保存回退模型ids(ids: string[]): void {
  const 清理: string[] = []
  for (const 项 of ids || []) {
    const id = String(项 || '').trim()
    if (id && !清理.includes(id)) 清理.push(id)
  }
  写入中枢元数据('回退模型ids', JSON.stringify(清理))
}

const 默认一键设置: 中枢一键设置 = { 性能模式: '均衡', 上下文档: '自动', 常驻: true }

export function 读取一键设置(): 中枢一键设置 {
  const 原文 = 读取中枢元数据('一键设置')
  if (!原文) return { ...默认一键设置 }
  try {
    const 值 = JSON.parse(原文) as Partial<中枢一键设置>
    return {
      性能模式: ['省内存', '均衡', '极速', '高质量'].includes(String(值.性能模式))
        ? (值.性能模式 as 中枢一键设置['性能模式'])
        : 默认一键设置.性能模式,
      上下文档: ['自动', '8k', '16k', '32k', '64k'].includes(String(值.上下文档))
        ? (值.上下文档 as 中枢一键设置['上下文档'])
        : 默认一键设置.上下文档,
      常驻: typeof 值.常驻 === 'boolean' ? 值.常驻 : 默认一键设置.常驻
    }
  } catch {
    return { ...默认一键设置 }
  }
}

export function 保存一键设置(部分: Partial<中枢一键设置>): 中枢一键设置 {
  const 合并 = { ...读取一键设置(), ...部分 }
  写入中枢元数据('一键设置', JSON.stringify(合并))
  return 合并
}

export function 读取运行时可执行路径(): string {
  return 读取中枢元数据('llama-server路径')
}

export function 保存运行时可执行路径(路径: string): void {
  写入中枢元数据('llama-server路径', String(路径 || '').trim())
}

export function 读取模型根目录(): string {
  return 读取中枢元数据('模型根目录')
}

export function 保存模型根目录(目录: string): void {
  写入中枢元数据('模型根目录', String(目录 || '').trim())
}

/* ---------------------------- 供应商 ---------------------------- */

interface 供应商行 {
  id: string
  name: string
  protocol: string
  base_url: string
  preset: string
  headers: string
  model_path: string
  models_path: string
  enabled: number
  created_at: number
  updated_at: number
}

function 合法协议(值: unknown): 中枢供应商协议 {
  if (值 === 'ollama' || 值 === 'llama-server' || 值 === 'lmstudio' || 值 === 'custom') return 值
  return 'openai'
}

function 供应商行转对象(行: 供应商行): 中枢供应商 {
  const 库 = 获取数据库()
  const 凭据 = 库
    .prepare('SELECT COUNT(*) AS 数, SUM(is_current) AS 当前 FROM 模型中枢凭据表 WHERE provider_id = ?')
    .get(行.id) as { 数: number; 当前: number | null } | undefined
  const 当前 = 库
    .prepare('SELECT id FROM 模型中枢凭据表 WHERE provider_id = ? AND is_current = 1 LIMIT 1')
    .get(行.id) as { id: string } | undefined
  const 模型数 = 库
    .prepare('SELECT COUNT(*) AS 数 FROM 模型中枢模型表 WHERE provider_id = ?')
    .get(行.id) as { 数: number } | undefined
  return {
    id: 行.id,
    名称: 行.name,
    协议: 合法协议(行.protocol),
    baseUrl: 行.base_url,
    预设: 行.preset,
    请求头: 行.headers,
    模型路径: 行.model_path,
    列表路径: 行.models_path,
    启用: Boolean(行.enabled),
    凭据数: Number(凭据?.数) || 0,
    当前凭据id: 当前?.id || '',
    模型数: Number(模型数?.数) || 0,
    创建时间: 行.created_at,
    更新时间: 行.updated_at
  }
}

export function 读取供应商列表(): 中枢供应商[] {
  确保中枢表()
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 模型中枢供应商表 ORDER BY updated_at DESC')
    .all() as 供应商行[]
  return 行.map(供应商行转对象)
}

export function 读取供应商(id: string): 中枢供应商 | null {
  确保中枢表()
  const 行 = 获取数据库().prepare('SELECT * FROM 模型中枢供应商表 WHERE id = ?').get(id) as 供应商行 | undefined
  return 行 ? 供应商行转对象(行) : null
}

export function 按地址读取供应商(baseUrl: string): 中枢供应商 | null {
  确保中枢表()
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 模型中枢供应商表 WHERE lower(base_url) = lower(?) LIMIT 1')
    .get(String(baseUrl || '').trim()) as 供应商行 | undefined
  return 行 ? 供应商行转对象(行) : null
}

export function 保存供应商(输入: {
  id?: string
  名称: string
  协议: 中枢供应商协议
  baseUrl: string
  请求头?: string
  模型路径?: string
  列表路径?: string
  启用?: boolean
  预设?: string
}): 中枢供应商 {
  确保中枢表()
  const 库 = 获取数据库()
  const 现在 = Date.now()
  const 已有 = 输入.id ? 读取供应商(输入.id) : 输入.baseUrl ? 按地址读取供应商(输入.baseUrl) : null
  if (已有) {
    库.prepare(
      `UPDATE 模型中枢供应商表 SET name = ?, protocol = ?, base_url = ?, preset = ?, headers = ?,
         model_path = ?, models_path = ?, enabled = ?, updated_at = ? WHERE id = ?`
    ).run(
      输入.名称 || 已有.名称,
      合法协议(输入.协议),
      String(输入.baseUrl || 已有.baseUrl).trim(),
      输入.预设 ?? 已有.预设,
      输入.请求头 ?? 已有.请求头,
      输入.模型路径 ?? 已有.模型路径,
      输入.列表路径 ?? 已有.列表路径,
      输入.启用 === undefined ? (已有.启用 ? 1 : 0) : 输入.启用 ? 1 : 0,
      现在,
      已有.id
    )
    return 读取供应商(已有.id)!
  }
  const id = 输入.id || 新id('供应商')
  库.prepare(
    `INSERT INTO 模型中枢供应商表 (id, name, protocol, base_url, preset, headers, model_path, models_path, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    输入.名称 || 输入.baseUrl,
    合法协议(输入.协议),
    String(输入.baseUrl || '').trim(),
    输入.预设 || '',
    输入.请求头 || '',
    输入.模型路径 || '',
    输入.列表路径 || '',
    输入.启用 === false ? 0 : 1,
    现在,
    现在
  )
  return 读取供应商(id)!
}

export function 删除供应商(id: string): void {
  确保中枢表()
  const 库 = 获取数据库()
  const 凭据们 = 库.prepare('SELECT id FROM 模型中枢凭据表 WHERE provider_id = ?').all(id) as Array<{ id: string }>
  for (const 凭据 of 凭据们) 删除密钥(凭据键前缀 + 凭据.id)
  库.prepare('DELETE FROM 模型中枢凭据表 WHERE provider_id = ?').run(id)
  库.prepare('DELETE FROM 模型中枢模型表 WHERE provider_id = ?').run(id)
  库.prepare('DELETE FROM 模型中枢供应商表 WHERE id = ?').run(id)
}

/* ---------------------------- 凭据 ---------------------------- */

interface 凭据行 {
  id: string
  provider_id: string
  name: string
  enabled: number
  is_current: number
  created_at: number
  updated_at: number
}

export function 读取凭据列表(供应商id: string): 中枢凭据[] {
  确保中枢表()
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 模型中枢凭据表 WHERE provider_id = ? ORDER BY is_current DESC, created_at ASC')
    .all(供应商id) as 凭据行[]
  return 行.map((项) => ({
    id: 项.id,
    供应商id: 项.provider_id,
    名称: 项.name,
    掩码: 掩码(读取密钥(凭据键前缀 + 项.id)),
    启用: Boolean(项.enabled),
    当前: Boolean(项.is_current),
    创建时间: 项.created_at
  }))
}

export function 掩码(密钥: string): string {
  const 文本 = String(密钥 || '')
  if (!文本) return ''
  if (文本.length <= 8) return '••••'
  return `${文本.slice(0, 4)}••••${文本.slice(-4)}`
}

export function 读取凭据明文(凭据id: string): string {
  return 读取密钥(凭据键前缀 + 凭据id)
}

/** 读取供应商当前启用凭据的明文；没有凭据时返回空串（本地服务通常不需要 Key） */
export function 读取供应商密钥(供应商id: string): string {
  if (!供应商id) return ''
  const 行 = 获取数据库()
    .prepare(
      'SELECT id FROM 模型中枢凭据表 WHERE provider_id = ? AND enabled = 1 ORDER BY is_current DESC, created_at ASC LIMIT 1'
    )
    .get(供应商id) as { id: string } | undefined
  return 行 ? 读取凭据明文(行.id) : ''
}

export function 新增凭据(输入: {
  供应商id: string
  名称: string
  apiKey: string
  设为当前?: boolean
}): 中枢凭据 {
  确保中枢表()
  const 库 = 获取数据库()
  const id = 新id('凭据')
  const 现在 = Date.now()
  const 设为当前 = 输入.设为当前 !== false
  if (设为当前) 库.prepare('UPDATE 模型中枢凭据表 SET is_current = 0 WHERE provider_id = ?').run(输入.供应商id)
  库.prepare(
    'INSERT INTO 模型中枢凭据表 (id, provider_id, name, enabled, is_current, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)'
  ).run(id, 输入.供应商id, 输入.名称 || '默认凭据', 设为当前 ? 1 : 0, 现在, 现在)
  保存密钥(凭据键前缀 + id, 输入.apiKey)
  return {
    id,
    供应商id: 输入.供应商id,
    名称: 输入.名称 || '默认凭据',
    掩码: 掩码(输入.apiKey),
    启用: true,
    当前: 设为当前,
    创建时间: 现在
  }
}

export function 切换凭据(供应商id: string, 凭据id: string): void {
  确保中枢表()
  const 库 = 获取数据库()
  库.prepare('UPDATE 模型中枢凭据表 SET is_current = 0 WHERE provider_id = ?').run(供应商id)
  库.prepare('UPDATE 模型中枢凭据表 SET is_current = 1, enabled = 1 WHERE id = ? AND provider_id = ?').run(凭据id, 供应商id)
}

export function 删除凭据(供应商id: string, 凭据id: string): void {
  确保中枢表()
  获取数据库().prepare('DELETE FROM 模型中枢凭据表 WHERE id = ? AND provider_id = ?').run(凭据id, 供应商id)
  删除密钥(凭据键前缀 + 凭据id)
}

/* ---------------------------- 模型 ---------------------------- */

interface 模型行 {
  id: string
  provider_id: string
  name: string
  model_key: string
  source: string
  purpose: string
  enabled: number
  tools: number
  vision: number
  reasoning: number
  json_mode: number
  stream_mode: number
  ctx_in: number
  ctx_out: number
  params_b: number
  quant: string
  arch: string
  local_file: string
  projector: string
  local_dir: string
  runtime_id: string
  health: string
  latency_ms: number
  last_checked: number
  last_used: number
  fit: string
  fit_note: string
  created_at: number
  updated_at: number
}

function 合法来源(值: unknown): 中枢模型来源 {
  return 值 === '本地' ? '本地' : '云端'
}

function 合法用途(值: unknown): 中枢用途 {
  if (值 === '标题' || 值 === '视觉' || 值 === '嵌入' || 值 === '重排') return 值
  return '通用'
}

function 行转模型(行: 模型行, 供应商: 中枢供应商 | null): 中枢模型 {
  const 本地 = 行.source === '本地'
  const 存在 = 本地 && 行.local_file ? fs.existsSync(行.local_file) : !本地
  let 凭据掩码 = ''
  if (供应商) {
    const 行凭据 = 获取数据库()
      .prepare(
        'SELECT id FROM 模型中枢凭据表 WHERE provider_id = ? AND enabled = 1 ORDER BY is_current DESC, created_at ASC LIMIT 1'
      )
      .get(行.provider_id) as { id: string } | undefined
    if (行凭据) 凭据掩码 = 掩码(读取凭据明文(行凭据.id))
  }
  return {
    id: 行.id,
    供应商id: 行.provider_id,
    供应商名称: 供应商?.名称 || '',
    名称: 行.name || 行.model_key,
    模型标识: 行.model_key,
    来源: 合法来源(行.source),
    用途: 合法用途(行.purpose),
    启用: Boolean(行.enabled),
    工具调用: Boolean(行.tools),
    图片输入: Boolean(行.vision),
    推理模式: Boolean(行.reasoning),
    支持JSON: Boolean(行.json_mode),
    支持流式: Boolean(行.stream_mode),
    上下文输入: Number(行.ctx_in) || 0,
    上下文输出: Number(行.ctx_out) || 0,
    参数量: Number(行.params_b) || 0,
    量化: 行.quant,
    架构: 行.arch,
    本地文件: 行.local_file,
    投影文件: 行.projector,
    本地目录: 行.local_dir,
    运行时id: 行.runtime_id,
    健康: (行.health as 中枢模型['健康']) || '未检测',
    延迟ms: Number(行.latency_ms) || 0,
    最后检测: Number(行.last_checked) || 0,
    最后使用: Number(行.last_used) || 0,
    适配: (行.fit as 中枢模型['适配']) || '未知',
    适配说明: 行.fit_note,
    今日tokens: 0,
    今日请求: 0,
    接口名: 供应商 ? 接口名(供应商.baseUrl) : '',
    凭据掩码,
    文件存在: 存在,
    创建时间: 行.created_at,
    更新时间: 行.updated_at
  }
}

export function 接口名(baseUrl: string): string {
  try {
    return new URL(baseUrl).host || baseUrl
  } catch {
    return String(baseUrl || '').replace(/^https?:\/\//i, '').split('/')[0]
  }
}

export function 读取模型列表(): 中枢模型[] {
  确保中枢表()
  const 库 = 获取数据库()
  const 行们 = 库.prepare('SELECT * FROM 模型中枢模型表 ORDER BY enabled DESC, last_used DESC, updated_at DESC').all() as 模型行[]
  const 供应商表 = new Map(读取供应商列表().map((项) => [项.id, 项]))
  return 行们.map((行) => 行转模型(行, 供应商表.get(行.provider_id) ?? null))
}

/** 当前对话默认模型；没有设置或已删除时返回 null */
export function 读取当前中枢模型(): 中枢模型 | null {
  const id = 读取当前模型id()
  return id ? 读取模型(id) : null
}

export function 读取模型(id: string): 中枢模型 | null {
  确保中枢表()
  const 行 = 获取数据库().prepare('SELECT * FROM 模型中枢模型表 WHERE id = ?').get(id) as 模型行 | undefined
  if (!行) return null
  return 行转模型(行, 读取供应商(行.provider_id))
}

export function 按供应商与标识读取模型(供应商id: string, 模型标识: string): 中枢模型 | null {
  确保中枢表()
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 模型中枢模型表 WHERE provider_id = ? AND model_key = ? LIMIT 1')
    .get(供应商id, 模型标识) as 模型行 | undefined
  return 行 ? 行转模型(行, 读取供应商(行.provider_id)) : null
}

export function 保存模型(输入: {
  id?: string
  供应商id?: string
  名称: string
  模型标识: string
  来源?: 中枢模型来源
  用途?: 中枢用途
  启用?: boolean
  工具调用?: boolean
  图片输入?: boolean
  推理模式?: boolean
  支持JSON?: boolean
  支持流式?: boolean
  上下文输入?: number
  上下文输出?: number
  参数量?: number
  量化?: string
  架构?: string
  本地文件?: string
  投影文件?: string
  本地目录?: string
  运行时id?: string
}): 中枢模型 {
  确保中枢表()
  const 库 = 获取数据库()
  const 现在 = Date.now()
  const 已有 = 输入.id
    ? (库.prepare('SELECT * FROM 模型中枢模型表 WHERE id = ?').get(输入.id) as 模型行 | undefined)
    : 输入.供应商id && 输入.模型标识
      ? (库
          .prepare('SELECT * FROM 模型中枢模型表 WHERE provider_id = ? AND model_key = ? LIMIT 1')
          .get(输入.供应商id, 输入.模型标识) as 模型行 | undefined)
      : undefined
  if (已有) {
    库.prepare(
      `UPDATE 模型中枢模型表 SET provider_id = ?, name = ?, model_key = ?, source = ?, purpose = ?, enabled = ?,
         tools = ?, vision = ?, reasoning = ?, json_mode = ?, stream_mode = ?, ctx_in = ?, ctx_out = ?, params_b = ?, quant = ?, arch = ?,
         local_file = ?, projector = ?, local_dir = ?, runtime_id = ?, updated_at = ? WHERE id = ?`
    ).run(
      输入.供应商id ?? 已有.provider_id,
      输入.名称 || 已有.name,
      输入.模型标识 || 已有.model_key,
      输入.来源 ?? 合法来源(已有.source),
      输入.用途 ?? 合法用途(已有.purpose),
      输入.启用 === undefined ? 已有.enabled : 输入.启用 ? 1 : 0,
      输入.工具调用 === undefined ? 已有.tools : 输入.工具调用 ? 1 : 0,
      输入.图片输入 === undefined ? 已有.vision : 输入.图片输入 ? 1 : 0,
      输入.推理模式 === undefined ? 已有.reasoning : 输入.推理模式 ? 1 : 0,
      输入.支持JSON === undefined ? 已有.json_mode : 输入.支持JSON ? 1 : 0,
      输入.支持流式 === undefined ? 已有.stream_mode : 输入.支持流式 ? 1 : 0,
      输入.上下文输入 === undefined ? 已有.ctx_in : 输入.上下文输入,
      输入.上下文输出 === undefined ? 已有.ctx_out : 输入.上下文输出,
      输入.参数量 === undefined ? 已有.params_b : 输入.参数量,
      输入.量化 ?? 已有.quant,
      输入.架构 ?? 已有.arch,
      输入.本地文件 ?? 已有.local_file,
      输入.投影文件 ?? 已有.projector,
      输入.本地目录 ?? 已有.local_dir,
      输入.运行时id ?? 已有.runtime_id,
      现在,
      已有.id
    )
    return 读取模型(已有.id)!
  }
  const id = 输入.id || 新id('模型')
  库.prepare(
    `INSERT INTO 模型中枢模型表 (id, provider_id, name, model_key, source, purpose, enabled, tools, vision, reasoning,
       json_mode, stream_mode, ctx_in, ctx_out, params_b, quant, arch, local_file, projector, local_dir, runtime_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    输入.供应商id || '',
    输入.名称 || 输入.模型标识,
    输入.模型标识,
    合法来源(输入.来源),
    合法用途(输入.用途),
    输入.启用 === false ? 0 : 1,
    输入.工具调用 === false ? 0 : 1,
    输入.图片输入 ? 1 : 0,
    输入.推理模式 ? 1 : 0,
    输入.支持JSON === false ? 0 : 1,
    输入.支持流式 === false ? 0 : 1,
    Number(输入.上下文输入) || 0,
    Number(输入.上下文输出) || 0,
    Number(输入.参数量) || 0,
    输入.量化 || '',
    输入.架构 || '',
    输入.本地文件 || '',
    输入.投影文件 || '',
    输入.本地目录 || '',
    输入.运行时id || '',
    现在,
    现在
  )
  return 读取模型(id)!
}

export function 设置模型启用(id: string, 启用: boolean): void {
  确保中枢表()
  获取数据库()
    .prepare('UPDATE 模型中枢模型表 SET enabled = ?, updated_at = ? WHERE id = ?')
    .run(启用 ? 1 : 0, Date.now(), id)
}

export function 标记模型使用(id: string, 时间 = Date.now()): void {
  获取数据库().prepare('UPDATE 模型中枢模型表 SET last_used = ? WHERE id = ?').run(时间, id)
}

export function 记录模型检测(id: string, 结果: { 健康: 中枢模型['健康']; 延迟ms: number }): void {
  获取数据库()
    .prepare('UPDATE 模型中枢模型表 SET health = ?, latency_ms = ?, last_checked = ? WHERE id = ?')
    .run(结果.健康, Math.max(0, 结果.延迟ms), Date.now(), id)
}

export function 记录模型适配(id: string, 适配: 中枢模型['适配'], 说明: string): void {
  获取数据库()
    .prepare('UPDATE 模型中枢模型表 SET fit = ?, fit_note = ? WHERE id = ?')
    .run(适配, 说明, id)
}

export function 删除模型(id: string): void {
  确保中枢表()
  获取数据库().prepare('DELETE FROM 模型中枢模型表 WHERE id = ?').run(id)
  if (读取当前模型id() === id) 设置当前模型id('')
}

/* ---------------------------- 运行时档案 ---------------------------- */

export function 读取运行时档案(id: string): 中枢运行时档案 | null {
  确保中枢表()
  const 行 = 获取数据库().prepare('SELECT * FROM 模型中枢运行时表 WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined
  if (!行) return null
  return {
    id: String(行.id),
    名称: String(行.name || ''),
    后端: (行.backend as 中枢运行时档案['后端']) || '自动',
    上下文长度: Number(行.ctx) || 0,
    GPU层数: Number(行.gpu_layers) || 0,
    线程数: Number(行.threads) || 0,
    批大小: Number(行.batch) || 512,
    KV缓存: (行.kv as 中枢运行时档案['KV缓存']) || 'q8_0',
    FlashAttention: Boolean(行.flash),
    内存映射: Boolean(行.mmap),
    并行槽: Number(行.slots) || 1,
    端口: Number(行.port) || 0,
    常驻: Boolean(行.resident),
    附加参数: String(行.extra || '')
  }
}

export function 保存运行时档案(档案: 中枢运行时档案): 中枢运行时档案 {
  确保中枢表()
  const 现在 = Date.now()
  const id = 档案.id || 新id('运行时')
  获取数据库()
    .prepare(
      `INSERT INTO 模型中枢运行时表 (id, name, backend, ctx, gpu_layers, threads, batch, kv, flash, mmap, slots, port, resident, extra, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, backend = excluded.backend, ctx = excluded.ctx,
         gpu_layers = excluded.gpu_layers, threads = excluded.threads, batch = excluded.batch, kv = excluded.kv,
         flash = excluded.flash, mmap = excluded.mmap, slots = excluded.slots, port = excluded.port,
         resident = excluded.resident, extra = excluded.extra, updated_at = excluded.updated_at`
    )
    .run(
      id,
      档案.名称 || '自动规划',
      档案.后端,
      档案.上下文长度,
      档案.GPU层数,
      档案.线程数,
      档案.批大小,
      档案.KV缓存,
      档案.FlashAttention ? 1 : 0,
      档案.内存映射 ? 1 : 0,
      档案.并行槽,
      档案.端口,
      档案.常驻 ? 1 : 0,
      档案.附加参数,
      现在,
      现在
    )
  return 读取运行时档案(id)!
}

/* ---------------------------- 旧数据迁移 ---------------------------- */

function 主库表存在(名称: string): boolean {
  return Boolean(
    获取数据库().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(名称)
  )
}

function 读取旧设置当前模型id(): string {
  try {
    const 行 = 获取数据库().prepare('SELECT value FROM 设置表 WHERE key = ?').get('settings') as
      | { value: string }
      | undefined
    if (!行) return ''
    const 值 = JSON.parse(行.value) as { 当前模型配置id?: unknown }
    return String(值.当前模型配置id || '')
  } catch {
    return ''
  }
}

/**
 * 一次性把旧模型库迁移到中枢表。
 * 旧表不存在或为空就跳过；成功迁移后由 清理旧模型表 删除旧表。
 */
function 迁移旧数据(): void {
  if (读取中枢元数据('迁移版本') === '1') return
  try {
    const 库 = 获取数据库()
    const 旧供应商 = 主库表存在('供应商表')
      ? (库.prepare('SELECT * FROM 供应商表').all() as Array<Record<string, unknown>>)
      : []
    for (const 行 of 旧供应商) {
      const 新 = 保存供应商({
        id: String(行.id),
        名称: String(行.name || 行.base_url || '旧供应商'),
        协议: 'openai',
        baseUrl: String(行.base_url || ''),
        请求头: String(行.model_headers || ''),
        模型路径: String(行.model_path || ''),
        列表路径: String(行.models_path || ''),
        预设: String(行.provider_preset || '')
      })
      void 新
    }

    const 旧凭据 = 主库表存在('供应商凭据表')
      ? (库.prepare('SELECT * FROM 供应商凭据表').all() as Array<Record<string, unknown>>)
      : []
    for (const 行 of 旧凭据) {
      const 供应商id = String(行.provider_id || '')
      if (!供应商id || !读取供应商(供应商id)) continue
      const 新凭据id = String(行.id)
      const 旧密钥 = 读取密钥(`供应商凭据.${新凭据id}`)
      库.prepare(
        'INSERT OR IGNORE INTO 模型中枢凭据表 (id, provider_id, name, enabled, is_current, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(
        新凭据id,
        供应商id,
        String(行.name || '默认凭据'),
        Number(行.enabled) ? 1 : 0,
        Number(行.is_current) ? 1 : 0,
        Number(行.created_at) || Date.now(),
        Number(行.updated_at) || Date.now()
      )
      if (旧密钥) 保存密钥(凭据键前缀 + 新凭据id, 旧密钥)
    }

    const 旧模型 = 主库表存在('模型配置表')
      ? (库.prepare('SELECT * FROM 模型配置表').all() as Array<Record<string, unknown>>)
      : []
    const 旧当前id = 读取旧设置当前模型id()
    let 新当前id = ''
    for (const 行 of 旧模型) {
      const 旧供应商id = String(行.provider_id || '')
      let 供应商id = 旧供应商id
      const 地址 = String(行.base_url || '')
      if (!供应商id || !读取供应商(供应商id)) {
        const 匹配 = 地址 ? 按地址读取供应商(地址) : null
        if (匹配) 供应商id = 匹配.id
        else if (地址) 供应商id = 保存供应商({ 名称: 接口名(地址), 协议: 'openai', baseUrl: 地址 }).id
      }
      const 本地文件 = String(行.local_file || '')
      const 模型 = 保存模型({
        id: String(行.id),
        供应商id,
        名称: String(行.name || 行.model || '旧模型'),
        模型标识: String(行.local_file && !行.model ? String(行.name || 行.id) : 行.model || 行.name || 行.id),
        来源: String(行.source_kind) === '本地' || 本地文件 ? '本地' : '云端',
        用途: '通用',
        启用: Number(行.enabled) !== 0,
        工具调用: Boolean(Number(行.tool_calling)),
        图片输入: Boolean(Number(行.image_input)),
        推理模式: Boolean(Number(行.reasoning_mode)),
        上下文输入: Number(行.context_input) || 0,
        上下文输出: Number(行.context_output) || 0,
        本地文件,
        本地目录: String(行.local_dir || '')
      })
      if (String(行.id) === 旧当前id) 新当前id = 模型.id
    }

    if (!新当前id) {
      const 首个 = 读取模型列表().find((项) => 项.启用)
      if (首个) 新当前id = 首个.id
    }
    if (新当前id) 设置当前模型id(新当前id)
    写入中枢元数据('迁移版本', '1')
  } catch (错误) {
    console.warn(`[模型中枢] 旧模型库迁移失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

/** 迁移完成后删除旧模型库的三张表；迁移未成功时保留，下次启动再试 */
function 清理旧模型表(): void {
  try {
    if (读取中枢元数据('迁移版本') !== '1') return
    const 旧表 = ['模型配置表', '供应商表', '供应商凭据表'].filter((名称) => 主库表存在(名称))
    if (!旧表.length) return
    获取数据库().exec(
      'DROP TABLE IF EXISTS 模型配置表; DROP TABLE IF EXISTS 供应商表; DROP TABLE IF EXISTS 供应商凭据表;'
    )
    console.log(`[模型中枢] 已清理旧模型数据表：${旧表.join('、')}`)
  } catch (错误) {
    console.warn(
      `[模型中枢] 旧模型表清理失败，下次启动重试：${错误 instanceof Error ? 错误.message : String(错误)}`
    )
  }
}


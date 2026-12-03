import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { 获取数据库, 落盘全部数据库 } from './数据库'
import { 数据子目录, 数据根目录 } from './数据根'
import { 读取密钥, 保存密钥, 删除密钥, 模型密钥键, 凭据密钥键 } from './密钥仓库'
import { 读取设置, 保存设置, 合法运行器, 读取元数据, 写入元数据 } from './设置仓库'
import { 解析生效运行器 } from '../模型/运行器选择'
import { 本地日期 } from '../本地日期'
import { 读取键用量 } from './网关用量仓库'
import { 测试模型连接, 拉取模型列表 } from '../模型/客户端'
import { 读取活跃请求 } from '../模型/实时负载'
import { 读取模型额度 } from '../模型/额度快照'
import { 查询供应商余额, 读取供应商余额缓存, 写入供应商余额缓存 } from '../模型/供应商余额'
import { 计算消耗速度, 计算成功率, 计算负载等级 } from '../../共享/模型指标'
import { 清理本地模型文件 } from '../本地模型/文件清理'
import { 测试本地模型 } from '../本地模型/运行时'
import { 转中文错误 } from '../../共享/中文错误'
import { 供应商地址键 } from '../../共享/供应商地址'
import type {
  应用设置,
  供应商保存输入,
  供应商拉取输入,
  模型列表结果,
  模型库保存输入,
  模型库概览,
  模型库条目,
  模型库状态,
  供应商信息,
  供应商余额,
  供应商凭据保存输入,
  供应商凭据切换输入,
  模型来源,
  运行模式,
  连接测试结果
} from '../../共享/类型'

interface 模型行 {
  id: string
  name: string
  provider: string
  base_url: string
  model: string
  model_path: string
  models_path: string
  model_headers: string
  source_kind: string
  runner: string
  local_dir: string
  local_file: string
  purpose: string
  enabled: number
  daily_token_cap: number
  daily_request_cap: number
  tool_calling: number
  image_input: number
  reasoning_mode: number
  custom_protocol: number
  context_input: number
  context_output: number
  provider_preset: string
  provider_id: string
  credential_id: string
  created_at: number
  updated_at: number
  last_used_at: number
  last_test_at: number
  last_test_ok: number | null
  last_test_message: string
}

/** 网关/请求层需要明文 Key，但该结构只在主进程内部使用，绝不通过 IPC 返回 */
export interface 模型配置私密 extends 模型库条目 {
  apiKey: string
}

interface 供应商行 {
  id: string
  name: string
  base_url: string
  model_path: string
  models_path: string
  model_headers: string
  provider_preset: string
  created_at: number
  updated_at: number
}

interface 凭据行 {
  id: string
  provider_id: string
  name: string
  enabled: number
  is_current: number
  created_at: number
  updated_at: number
}

function 读供应商(baseUrl: string): 供应商行 | null {
  return (获取数据库()
    .prepare('SELECT * FROM 供应商表 WHERE base_url = ?')
    .get(String(baseUrl || '').trim()) as 供应商行 | undefined) || null
}

function 读凭据(providerId: string): 凭据行[] {
  return 获取数据库()
    .prepare('SELECT * FROM 供应商凭据表 WHERE provider_id = ? ORDER BY is_current DESC, created_at ASC')
    .all(providerId) as 凭据行[]
}

function 当前凭据(providerId: string): 凭据行 | null {
  return (获取数据库()
    .prepare('SELECT * FROM 供应商凭据表 WHERE provider_id = ? AND is_current = 1 ORDER BY created_at ASC LIMIT 1')
    .get(providerId) as 凭据行 | undefined) || null
}

function 凭据密钥(id: string): string {
  return id ? 读取密钥(凭据密钥键(id)) : ''
}

/** 为一个 baseUrl 建立供应商实体；老库只有模型行时自动迁移。 */
function 确保供应商(baseUrl: string, 服务商: string, 预设 = ''): 供应商行 {
  const 地址 = String(baseUrl || '').trim()
  const 现有 = 读供应商(地址)
  if (现有) return 现有
  const 现在 = Date.now()
  const id = `p-${randomUUID().slice(0, 8)}`
  获取数据库()
    .prepare(
      'INSERT INTO 供应商表 (id, name, base_url, model_path, models_path, model_headers, provider_preset, created_at, updated_at) VALUES (?, ?, ?, \'\', \'\', \'\', ?, ?, ?)'
    )
    .run(id, 服务商 || '自定义供应商', 地址, 预设, 现在, 现在)
  return 读供应商(地址)!
}

/** 保证供应商至少有一条凭据；优先沿用旧模型 Key。 */
function 确保凭据(providerId: string, 名称: string, 明文: string): 凭据行 {
  const 现有 = 读凭据(providerId)
  if (现有.length > 0) return 当前凭据(providerId) || 现有[0]
  return 建立凭据(providerId, 名称, 明文, true)
}

/** 新建一条独立凭据；密钥只写入加密密钥表，不落在供应商行里。 */
function 建立凭据(providerId: string, 名称: string, 明文: string, 设为当前: boolean): 凭据行 {
  const id = `c-${randomUUID().slice(0, 8)}`
  const 现在 = Date.now()
  const 数据库 = 获取数据库()
  if (设为当前) 数据库.prepare('UPDATE 供应商凭据表 SET is_current = 0 WHERE provider_id = ?').run(providerId)
  数据库
    .prepare('INSERT INTO 供应商凭据表 (id, provider_id, name, enabled, is_current, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)')
    .run(id, providerId, 名称 || '默认凭据', 设为当前 ? 1 : 0, 现在, 现在)
  if (明文) 保存密钥(凭据密钥键(id), 明文)
  return 读凭据(providerId).find((项) => 项.id === id)!
}

function 迁移供应商实体(): void {
  const 行们 = 全部行().filter((行) => 行.source_kind !== '本地' && 行.base_url)
  const 按地址 = new Map<string, 模型行[]>()
  for (const 行 of 行们) {
    const 列表 = 按地址.get(行.base_url) || []
    列表.push(行)
    按地址.set(行.base_url, 列表)
  }
  for (const [地址, 列表] of 按地址) {
    const 供应商 = 确保供应商(地址, 列表[0].provider || 从地址推断服务商(地址), 列表[0].provider_preset)
    let 凭据们 = 读凭据(供应商.id)
    if (凭据们.length === 0) {
      const 按密钥 = new Map<string, 模型行[]>()
      for (const 行 of 列表) {
        const 密钥 = 读取密钥(模型密钥键(行.id))
        const 同密钥 = 按密钥.get(密钥) || []
        同密钥.push(行)
        按密钥.set(密钥, 同密钥)
      }
      let 序号 = 1
      for (const [密钥, 同密钥行] of 按密钥) {
        const 凭据 = 建立凭据(供应商.id, 序号 === 1 ? '默认凭据' : `旧凭据 ${序号}`, 密钥, 序号 === 1)
        for (const 行 of 同密钥行) {
          获取数据库()
            .prepare('UPDATE 模型配置表 SET provider_id = ?, credential_id = ? WHERE id = ?')
            .run(供应商.id, 凭据.id, 行.id)
        }
        序号 += 1
      }
      凭据们 = 读凭据(供应商.id)
    }
    const 当前 = 当前凭据(供应商.id) || 凭据们[0]
    for (const 行 of 列表) {
      if (!行.provider_id) {
        获取数据库()
          .prepare('UPDATE 模型配置表 SET provider_id = ? WHERE id = ?')
          .run(供应商.id, 行.id)
      }
      if (!行.credential_id && 当前) {
        获取数据库()
          .prepare('UPDATE 模型配置表 SET credential_id = ? WHERE id = ?')
          .run(当前.id, 行.id)
      }
    }
  }
}

/** 云端模型名称必须就是供应商返回的 model ID，保留原始大小写；只迁移一次 */
function 对齐云端模型名称(): void {
  const 标记 = '模型名称已对齐供应商原始ID'
  if (读取元数据(标记) === '1') return
  const 云端 = 全部行().filter((行) => 行.source_kind !== '本地' && 行.model)
  for (const 行 of 云端) {
    if (行.name !== 行.model) {
      获取数据库().prepare('UPDATE 模型配置表 SET name = ? WHERE id = ?').run(行.model, 行.id)
    }
  }
  const 设置 = 读取设置()
  const 分组 = new Map<string, 模型行[]>()
  for (const 行 of 云端) {
    const 键 = `${String(行.base_url || '').trim()}::${行.model}`
    const 列表 = 分组.get(键) || []
    列表.push(行)
    分组.set(键, 列表)
  }
  const 有重复 = [...分组.values()].some((列表) => 列表.length > 1)
  if (有重复) {
    落盘全部数据库()
    const 备份 = 数据子目录('备份')
    const 时间 = new Date().toISOString().replace(/[:.]/g, '-')
    for (const [子目录, 文件] of [
      ['数据', '小M.db'],
      ['设置', '设置.db'],
    ] as const) {
      const 源 = path.join(数据根目录(), 子目录, 文件)
      if (fs.existsSync(源)) fs.copyFileSync(源, path.join(备份, `模型库去重-${时间}-${文件}`))
    }
  }
  for (const 列表 of 分组.values()) {
    if (列表.length <= 1) continue
    const 保留 =
      列表.find((行) => 行.id === 设置.当前模型配置id) ||
      列表.slice().sort((甲, 乙) => Number(乙.enabled) - Number(甲.enabled) || Number(乙.last_used_at) - Number(甲.last_used_at) || Number(乙.updated_at) - Number(甲.updated_at))[0]
    for (const 行 of 列表) {
      if (行.id === 保留.id) continue
      获取数据库().prepare('DELETE FROM 模型配置表 WHERE id = ?').run(行.id)
      删除密钥(模型密钥键(行.id))
    }
  }  写入元数据(标记, '1')
}

function 解密密钥(行: 模型行): string {
  const 凭据 = 凭据密钥(行.credential_id)
  if (凭据) return 凭据
  return 读取密钥(模型密钥键(行.id))
}

function 掩码(明文: string): string {
  if (!明文) return '未设置'
  if (明文.length <= 8) return `${明文.slice(0, 1)}****${明文.slice(-1)}`
  return `${明文.slice(0, 4)}…${明文.slice(-4)}`
}

function 数字(值: unknown, 默认值: number, 最小: number, 最大: number): number {
  const n = typeof 值 === 'number' ? 值 : Number(值)
  if (!Number.isFinite(n)) return 默认值
  return Math.min(最大, Math.max(最小, Math.round(n)))
}

function 从地址推断服务商(baseUrl: string): string {
  const 地址 = baseUrl.toLowerCase()
  if (地址.includes('volces.com')) return '豆包 · 方舟'
  if (地址.includes('deepseek.com')) return 'DeepSeek'
  if (地址.includes('dashscope.aliyuncs.com')) return '通义千问'
  if (地址.includes('bigmodel.cn')) return '智谱 GLM'
  if (地址.includes('moonshot.cn')) return '月之暗面 Kimi'
  if (地址.includes('siliconflow.cn')) return '硅基流动'
  if (地址.includes('127.0.0.1') || 地址.includes('localhost')) return '本地模型'
  return '自定义服务商'
}

function 检查请求头(原文: string): void {
  const 文本 = (原文 || '').trim()
  if (!文本) return
  let 解析: unknown
  try {
    解析 = JSON.parse(文本)
  } catch {
    throw new Error('自定义请求头必须是合法 JSON 对象')
  }
  if (!解析 || typeof 解析 !== 'object' || Array.isArray(解析)) throw new Error('自定义请求头必须是 JSON 对象')
  for (const [键, 值] of Object.entries(解析)) {
    if (!键.trim() || typeof 值 !== 'string' || /[\r\n]/.test(键) || /[\r\n]/.test(值)) {
      throw new Error(`请求头「${键}」不合法`)
    }
    if ([...值].some((字符) => (字符.codePointAt(0) ?? 0) > 255)) {
      throw new Error(`请求头「${键}」只能使用 ASCII/Latin-1 字符`)
    }
  }
}

function 状态(行: 模型行, 当前id: string): 模型库状态 {
  if (!行.enabled) return '停用'
  if (行.source_kind === '本地') {
    if (!行.local_file || !fs.existsSync(行.local_file)) return '断开'
    return 行.id === 当前id ? '使用中' : '待机'
  }
  if (行.id === 当前id) return '使用中'
  if (行.last_test_ok === 0) return '断开'
  return '待机'
}

function 用量服务商(baseUrl: string): string {
  try {
    return new URL(String(baseUrl || '').trim()).host
  } catch {
    return ''
  }
}

function 今日直连用量(baseUrl: string, model: string): { tokens: number; requests: number; lastAt: number } {
  // 用量按“供应商地址 + 模型 ID”聚合，避免两家供应商同名模型被合并统计。
  if (!model) return { tokens: 0, requests: 0, lastAt: 0 }
  const 主机 = 用量服务商(baseUrl)
  const 匹配 = 主机 ? `AND (provider = ? OR provider = ?)` : ''
  const 行 = 获取数据库()
    .prepare(
      `SELECT COALESCE(SUM(total_tokens), 0) AS tokens,
              COUNT(*) AS requests,
              COALESCE(MAX(created_at), 0) AS last_at
       FROM 模型用量表
       WHERE day = ? AND model = ? ${匹配}`
    )
    .get(本地日期(), model, ...(主机 ? [主机, `自有网关 / ${主机}`] : [])) as { tokens?: number; requests?: number; last_at?: number } | undefined
  return {
    tokens: Math.max(0, Number(行?.tokens) || 0),
    requests: Math.max(0, Number(行?.requests) || 0),
    lastAt: Math.max(0, Number(行?.last_at) || 0)
  }
}

function 近期直连用量(baseUrl: string, model: string, 分钟 = 5): { tokens: number; requests: number; success: number; avgMs: number } {
  if (!model) return { tokens: 0, requests: 0, success: 0, avgMs: 0 }
  const 起点 = Date.now() - Math.max(1, 分钟) * 60_000
  const 主机 = 用量服务商(baseUrl)
  const 匹配 = 主机 ? `AND (provider = ? OR provider = ?)` : ''
  const 行 = 获取数据库()
    .prepare(
      `SELECT COALESCE(SUM(total_tokens), 0) AS tokens,
              COUNT(*) AS requests,
              COALESCE(SUM(CASE WHEN status = '成功' THEN 1 ELSE 0 END), 0) AS success,
              COALESCE(AVG(duration_ms), 0) AS avg_ms
       FROM 模型用量表
       WHERE created_at >= ? AND model = ? ${匹配}`
    )
    .get(起点, model, ...(主机 ? [主机, `自有网关 / ${主机}`] : [])) as { tokens?: number; requests?: number; success?: number; avg_ms?: number } | undefined
  return {
    tokens: Math.max(0, Number(行?.tokens) || 0),
    requests: Math.max(0, Number(行?.requests) || 0),
    success: Math.max(0, Number(行?.success) || 0),
    avgMs: Math.max(0, Math.round(Number(行?.avg_ms) || 0))
  }
}

function 映射条目(行: 模型行, 当前id: string, 明文: string): 模型库条目 {
  const 网关用量 = 读取键用量(行.id, 本地日期())
  const 直连 = 今日直连用量(行.base_url, 行.model)
  const 近期 = 近期直连用量(行.base_url, 行.model, 5)
  const 今日tokens = Math.max(网关用量.tokens, 直连.tokens)
  const 今日请求 = Math.max(网关用量.requests, 直连.requests)
  const 活跃 = 行.source_kind === '本地' ? 0 : 读取活跃请求(行.base_url, 行.model)
  const 余额 = 行.source_kind === '本地'
    ? { 状态: '未提供' as const, 来源: '本机模型', 余额: null, 币种: '', 说明: '本机模型没有账户余额', 查询时间: 0 }
    : 读取供应商余额缓存(行.provider_id || `地址:${行.base_url}`)
  const 额度 = 行.source_kind === '本地' ? null : 读取模型额度(行.base_url, 行.model)
  const 本机日剩余 = 行.daily_token_cap > 0 ? Math.max(0, 行.daily_token_cap - 今日tokens) : null
  const 生效运行器 = 解析生效运行器(行.runner, 行.local_file, 行.base_url)
  const 用途 = String(行.purpose || '').replace(/llama\.cpp(?:\s*服务)?/gi, '内置 GGUF')
  return {
    id: 行.id,
    名称: 行.name,
    服务商: 行.provider,
    baseUrl: 行.base_url,
    model: 行.model,
    modelPath: 行.model_path,
    modelsPath: 行.models_path,
    modelHeaders: 行.model_headers,
    模型来源: 行.source_kind === '本地' ? '本地' : '云端',
    运行器: 行.runner ? 合法运行器(行.runner) : '',
    生效运行器,
    本地目录: 行.local_dir || '',
    本地文件: 行.local_file || '',
    用途,
    启用: Boolean(行.enabled),
    每日token上限: 行.daily_token_cap,
    每日请求上限: 行.daily_request_cap,
    工具调用: Boolean(行.tool_calling),
    图片输入: Boolean(行.image_input),
    推理模式: Boolean(行.reasoning_mode),
    自定义协议: Boolean(行.custom_protocol),
    上下文输入: Math.max(0, Number(行.context_input) || 0),
    上下文输出: Math.max(0, Number(行.context_output) || 0),
    供应商预设: 行.provider_preset || '',
    供应商id: 行.provider_id || '',
    凭据id: 行.credential_id || '',
    凭据名称: (行.credential_id ? 读凭据(行.provider_id).find((项) => 项.id === 行.credential_id)?.name : '') || '',
    凭据数量: 行.provider_id ? 读凭据(行.provider_id).length : 0,
    今日tokens,
    今日请求,
    实时: {
      近5分钟tokens: 近期.tokens,
      近5分钟请求: 近期.requests,
      消耗速度: 计算消耗速度(近期.tokens, 5),
      请求速度: Math.round((近期.requests / 5) * 10) / 10,
      活跃请求: 活跃,
      平均耗时: 近期.avgMs,
      成功率: 计算成功率(近期.success, 近期.requests),
      负载等级: 计算负载等级(活跃, 近期.requests, 今日请求, 行.daily_request_cap)
    },
    额度,
    本机日剩余,
    供应商余额: 余额,
    最后使用: Math.max(行.last_used_at, 网关用量.lastAt, 直连.lastAt),
    最后测试时间: 行.last_test_at,
    最后测试成功: 行.last_test_ok === null ? null : Boolean(行.last_test_ok),
    最后测试消息: 行.last_test_message,
    apiKey掩码: 掩码(明文),
    状态: 状态(行, 当前id)
  }
}

function 全部行(): 模型行[] {
  return 获取数据库()
    .prepare('SELECT * FROM 模型配置表 ORDER BY created_at ASC')
    .all() as 模型行[]
}

function 找行(id: string): 模型行 | null {
  return (获取数据库().prepare('SELECT * FROM 模型配置表 WHERE id = ?').get(id) as 模型行 | undefined) ?? null
}

/** 停用或失效当前模型后的接力：同一供应商优先，其次才是其他供应商的启用模型 */
function 下一条启用行(排除id: string, 参照: 模型行 | null): 模型行 | undefined {
  const 候选 = 全部行().filter((项) => 项.id !== 排除id && 项.enabled)
  if (参照) {
    const 同供应商 = 候选.find(
      (项) =>
        项.provider === 参照.provider &&
        项.base_url === 参照.base_url &&
        项.source_kind === 参照.source_kind
    )
    if (同供应商) return 同供应商
  }
  return 候选[0]
}

function 插入种子(设置: 应用设置): string {
  const id = `m-${randomUUID().slice(0, 8)}`
  const 名称 = 设置.model || '默认模型'
  const 用途 = '日常对话、文件处理与工具调用；作为神识当前主模型。'
  const 现在 = Date.now()
  获取数据库()
    .prepare(
      `INSERT INTO 模型配置表
       (id, name, provider, base_url, model, model_path, models_path, model_headers,
        source_kind, runner, local_dir, local_file,
        purpose, enabled,
        daily_token_cap, daily_request_cap, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 2000000, 0, ?, ?)`
    )
    .run(
      id,
      名称,
      从地址推断服务商(设置.baseUrl),
      设置.baseUrl,
      设置.model,
      设置.modelPath,
      设置.modelsPath,
      设置.modelHeaders,
      '云端',
      '',
      '',
      '',
      用途,
      现在,
      现在
    )
  保存密钥(模型密钥键(id), 设置.apiKey)
  return id
}

/** 老用户首次打开时把原来的单一模型配置迁移成模型库第一条 */
export function 确保模型库(): string {
  const 设置 = 读取设置()
  let 当前id = 设置.当前模型配置id
  if (全部行().length === 0) {
    当前id = 插入种子(设置)
    保存设置({ 当前模型配置id: 当前id })
    迁移供应商实体()
    对齐云端模型名称()
    return 当前id
  }
  const 当前行 = 当前id ? 找行(当前id) : null
  if (!当前行 || !当前行.enabled) {
    const 行 = 全部行().find((项) => 项.enabled)
    if (行) {
      当前id = 行.id
      同步到设置(行.id)
    } else {
      // 全库没有启用模型时清空当前配置，让界面明确提示“请启用模型”，而不是继续拿停用模型跑
      保存设置({
        当前模型配置id: '',
        当前模型运行器: 'openai',
        当前本地模型路径: '',
        baseUrl: '',
        apiKey: '',
        model: '',
        modelPath: '',
        modelsPath: '',
        modelHeaders: ''
      })
      return ''
    }
  } else {
    const 行 = 找行(当前id)!
    const 应模式: 运行模式 = 行.source_kind === '本地' ? '本地' : '云端'
    if (设置.运行模式 !== 应模式) 保存设置({ 运行模式: 应模式 })
  }
  迁移供应商实体()
  对齐云端模型名称()
  return 当前id
}

export function 读取供应商列表(): 供应商信息[] {
  const 行们 = 全部行().filter((行) => 行.source_kind !== '本地' && 行.base_url)
  const 地址们 = Array.from(new Set(行们.map((行) => 行.base_url)))
  return 地址们
    .map((地址) => {
      const 供应商 = 读供应商(地址)
      if (!供应商) return null
      const 凭据们 = 读凭据(供应商.id)
      const 当前 = 当前凭据(供应商.id)
      return {
        id: 供应商.id,
        名称: 供应商.name,
        baseUrl: 供应商.base_url,
        模型数: 行们.filter((行) => 行.base_url === 地址).length,
        供应商预设: 供应商.provider_preset,
        当前凭据id: 当前?.id || '',
        余额: 读取供应商余额缓存(供应商.id),
        凭据们: 凭据们.map((项) => ({
          id: 项.id,
          名称: 项.name,
          启用: Boolean(项.enabled),
          当前: Boolean(项.is_current),
          密钥掩码: 掩码(凭据密钥(项.id)),
          创建时间: 项.created_at
        }))
      }
    })
    .filter((项): 项 is 供应商信息 => Boolean(项))
}

/** 读取模型库（界面用；不含任何 API Key 明文） */
export function 读取模型库(): 模型库概览 {
  const id = 确保模型库()
  const 列表 = 全部行().map((行) =>
    映射条目(行, id, 解密密钥(行))
  )
  return {
    当前模型id: id,
    当前模型: 列表.find((项) => 项.id === id) ?? null,
    模型列表: 列表,
    供应商列表: 读取供应商列表()
  }
}

let 余额刷新中: Promise<模型库概览> | null = null

/**
 * 主动查询供应商官方余额并写缓存。只调用已知的官方接口；
 * 没有官方接口的供应商会缓存为“未提供”，不会编造余额。
 */
export function 刷新供应商余额(): Promise<模型库概览> {
  if (余额刷新中) return 余额刷新中
  余额刷新中 = (async () => {
    const 概览 = 读取模型库()
    await Promise.allSettled(
      概览.供应商列表.map(async (供应商) => {
        const 行 = 全部行().find((项) => 项.provider_id === 供应商.id && 项.source_kind !== '本地')
        const 凭据 = 当前凭据(供应商.id) || 读凭据(供应商.id)[0] || null
        const apiKey = 凭据 ? 凭据密钥(凭据.id) : 行 ? 解密密钥(行) : ''
        const 余额: 供应商余额 = await 查询供应商余额({
          名称: 供应商.名称,
          baseUrl: 供应商.baseUrl,
          apiKey,
          modelHeaders: 行?.model_headers || ''
        })
        写入供应商余额缓存(供应商.id, 余额)
      })
    )
    return 读取模型库()
  })()
  return 余额刷新中.finally(() => {
    余额刷新中 = null
  })
}

/** 读取单个模型及其明文 Key；只供主进程发出请求使用 */
export function 读取模型私密(id: string): 模型配置私密 | null {
  const 行 = 找行(id)
  if (!行) return null
  const 设置 = 读取设置()
  return { ...映射条目(行, 设置.当前模型配置id, 解密密钥(行)), apiKey: 解密密钥(行), 今日tokens: 0, 今日请求: 0, 最后使用: 行.last_used_at, 最后测试时间: 行.last_test_at, 最后测试成功: 行.last_test_ok === null ? null : Boolean(行.last_test_ok), 最后测试消息: 行.last_test_message }
}

/** 当前模型（含明文 Key）；网关/客户端据此生成上游请求 */
export function 读取当前模型私密(): 模型配置私密 | null {
  return 读取模型私密(确保模型库())
}

/** 全部启用且可经 HTTP 接入的模型，顺序稳定，供自有网关路由 */
export function 列出可路由模型(): 模型配置私密[] {
  return 全部行()
    .filter((行) => 行.enabled)
    .map((行) => 读取模型私密(行.id))
    .filter((项): 项 is 模型配置私密 => Boolean(项))
}

export function 保存模型配置(输入: 模型库保存输入): 模型库概览 {
  const 名称输入 = String(输入.名称 || '').trim()
  const 模型来源: 模型来源 = 输入.模型来源 === '本地' ? '本地' : '云端'
  const baseUrl = 模型来源 === '本地' ? 'local://内置GGUF' : String(输入.baseUrl || '').trim()
  const model = String(输入.model || '').trim()
  // 云端模型名称直接使用供应商 model ID，保留原始大小写；本地模型才允许自定义显示名
  const 名称 = 模型来源 === '云端' ? model : 名称输入
  if (!名称) throw new Error('模型名称不能为空')
  if (模型来源 === '云端') {
    if (!/^https?:\/\//i.test(baseUrl)) throw new Error('接口地址必须以 http:// 或 https:// 开头')
    if (!model) throw new Error('模型 ID 不能为空')
  }
  const modelPath = String(输入.modelPath ?? '').trim()
  const modelsPath = String(输入.modelsPath ?? '').trim()
  const modelHeaders = String(输入.modelHeaders ?? '').trim()
  检查请求头(modelHeaders)
  const 用途 = String(输入.用途 ?? '').trim().slice(0, 200)
  const 本地文件 = 模型来源 === '本地' ? path.resolve(String(输入.本地文件 ?? '').trim()) : ''
  const 本地目录 = 模型来源 === '本地' ? path.dirname(本地文件) : ''
  /** 本地 GGUF 一律内置运行；云端 / 外部工具走 OpenAI 兼容接口 */
  const 运行器 = 模型来源 === '本地' ? '内置GGUF' : 输入.运行器 ? 合法运行器(输入.运行器) : ''
  const 模型标识 = 模型来源 === '本地' ? (model || path.basename(本地文件, path.extname(本地文件))) : model
  if (模型来源 === '本地') {
    if (!本地文件 || !fs.existsSync(本地文件) || !fs.statSync(本地文件).isFile()) throw new Error('本地模型文件不存在')
    if (!/\.gguf$/i.test(本地文件)) throw new Error('内置运行时只直接加载 GGUF 模型文件')
  }
  const 启用 = 输入.启用 !== false
  const 每日token上限 = 数字(输入.每日token上限, 模型来源 === '本地' ? 0 : 2000000, 0, 2_000_000_000)
  const 每日请求上限 = 数字(输入.每日请求上限, 0, 0, 1_000_000)
  const 工具调用 = 输入.工具调用 !== false
  const 图片输入 = Boolean(输入.图片输入)
  const 推理模式 = Boolean(输入.推理模式)
  const 自定义协议 = Boolean(输入.自定义协议)
  const 上下文输入 = 数字(输入.上下文输入, 0, 0, 10_000_000)
  const 上下文输出 = 数字(输入.上下文输出, 0, 0, 10_000_000)
  const 供应商预设 = String(输入.供应商预设 || '').trim().slice(0, 64)
  const 旧 = 输入.id ? 找行(String(输入.id)) : null
  const 现在 = Date.now()
  const 新密钥 = String(输入.apiKey ?? '').trim()
  const 旧密钥 = 旧 ? 解密密钥(旧) : ''
  const 明文密钥 = 新密钥 || 旧密钥

  let id = 旧?.id ?? ''
  if (旧) {
    获取数据库()
      .prepare(
        `UPDATE 模型配置表 SET
          name=?, provider=?, base_url=?, model=?, model_path=?, models_path=?, model_headers=?,
          source_kind=?, runner=?, local_dir=?, local_file=?,
          purpose=?, enabled=?,
          daily_token_cap=?, daily_request_cap=?,
          tool_calling=?, image_input=?, reasoning_mode=?, custom_protocol=?,
          context_input=?, context_output=?, provider_preset=?, updated_at=?
         WHERE id=?`
      )
      .run(
        名称,
        String(输入.服务商 || 旧.provider || 从地址推断服务商(baseUrl)).trim(),
        baseUrl,
        模型标识,
        modelPath,
        modelsPath,
        modelHeaders,
        模型来源,
        运行器,
        本地目录,
        本地文件,
        用途 || 旧.purpose,
        启用 ? 1 : 0,
        每日token上限,
        每日请求上限,
        工具调用 ? 1 : 0,
        图片输入 ? 1 : 0,
        推理模式 ? 1 : 0,
        自定义协议 ? 1 : 0,
        上下文输入,
        上下文输出,
        供应商预设,
        现在,
        id
      )
  } else {
    id = `m-${randomUUID().slice(0, 8)}`
    获取数据库()
      .prepare(
        `INSERT INTO 模型配置表
         (id, name, provider, base_url, model, model_path, models_path, model_headers,
          source_kind, runner, local_dir, local_file,
          purpose, enabled,
          daily_token_cap, daily_request_cap,
          tool_calling, image_input, reasoning_mode, custom_protocol,
          context_input, context_output, provider_preset, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        名称,
        String(输入.服务商 || 从地址推断服务商(baseUrl)).trim(),
        baseUrl,
        模型标识,
        modelPath,
        modelsPath,
        modelHeaders,
        模型来源,
        运行器,
        本地目录,
        本地文件,
        用途,
        启用 ? 1 : 0,
        每日token上限,
        每日请求上限,
        工具调用 ? 1 : 0,
        图片输入 ? 1 : 0,
        推理模式 ? 1 : 0,
        自定义协议 ? 1 : 0,
        上下文输入,
        上下文输出,
        供应商预设,
        现在,
        现在
      )
  }
  保存密钥(模型密钥键(id), 明文密钥)
  if (模型来源 === '云端' && baseUrl) {
    const 供应商 = 确保供应商(baseUrl, String(输入.服务商 || 从地址推断服务商(baseUrl)), 供应商预设)
    const 凭据 = 当前凭据(供应商.id) || 确保凭据(供应商.id, '默认凭据', 明文密钥)
    if (新密钥) 保存密钥(凭据密钥键(凭据.id), 新密钥)
    获取数据库()
      .prepare('UPDATE 模型配置表 SET provider_id = ?, credential_id = ? WHERE id = ?')
      .run(供应商.id, 凭据.id, id)
  }

  const 设置 = 读取设置()
  const 当前id = 设置.当前模型配置id || id
  if (!设置.当前模型配置id) 保存设置({ 当前模型配置id: id })
  if (当前id === id) 同步到设置(id)
  return 读取模型库()
}

/** 按供应商批量保存模型：同一 baseUrl + model 更新，不重复插入 */
export function 保存供应商(输入: 供应商保存输入): 模型库概览 {
  const 服务商 = String(输入.服务商 || '').trim() || '自定义供应商'
  const baseUrl = String(输入.baseUrl || '').trim()
  if (!/^https?:\/\//i.test(baseUrl)) throw new Error('供应商接口地址必须以 http:// 或 https:// 开头')
  if (!Array.isArray(输入.模型) || 输入.模型.length === 0) throw new Error('供应商没有可保存的模型')

  const 待保存 = Array.from(
    new Map(
      输入.模型
        .map((项) => ({
          model: String(项?.model || '').trim(),
          名称: String(项?.名称 || '').trim(),
          启用: 项?.启用 !== false,
          工具调用: 项?.工具调用,
          图片输入: 项?.图片输入,
          推理模式: 项?.推理模式,
          上下文输入: 项?.上下文输入,
          上下文输出: 项?.上下文输出
        }))
        .filter((项) => Boolean(项.model))
        .map((项) => [项.model, 项] as const)
    ).values()
  )
  if (待保存.length === 0) throw new Error('供应商没有可保存的模型')

  const 请求头 = String(输入.modelHeaders ?? '').trim()
  if (请求头) 检查请求头(请求头)
  const 模型路径 = String(输入.modelPath ?? '').trim()
  const 模型列表路径 = String(输入.modelsPath ?? '').trim()
  const 供应商预设 = String(输入.供应商预设 || '').trim().slice(0, 64)
  const 供应商 = 确保供应商(baseUrl, 服务商, 供应商预设)
  const 密钥 = String(输入.apiKey || '').trim()
  const 凭据名 = String(输入.凭据名称 || '').trim()
  let 凭据 = 当前凭据(供应商.id)
  if (密钥 && 凭据名 && (!凭据 || 凭据.name !== 凭据名)) {
    凭据 = 建立凭据(供应商.id, 凭据名, 密钥, true)
  } else if (密钥 && 凭据) {
    保存密钥(凭据密钥键(凭据.id), 密钥)
  } else if (!凭据) {
    凭据 = 确保凭据(供应商.id, 凭据名 || '默认凭据', 密钥)
  }
  const 旧行 = 全部行().filter((行) => 行.source_kind !== '本地' && 行.base_url === baseUrl)
  const 现在 = Date.now()
  const 已有密钥 = 密钥 || (凭据 ? 凭据密钥(凭据.id) : (旧行[0] ? 解密密钥(旧行[0]) : ''))
  获取数据库()
    .prepare('UPDATE 供应商表 SET name = ?, model_path = ?, models_path = ?, model_headers = ?, provider_preset = ?, updated_at = ? WHERE id = ?')
    .run(服务商, 模型路径, 模型列表路径, 请求头, 供应商预设, 现在, 供应商.id)
  for (const 行 of 旧行) {
    获取数据库()
      .prepare('UPDATE 模型配置表 SET provider_id = ?, credential_id = ? WHERE id = ?')
      .run(供应商.id, 凭据?.id || '', 行.id)
  }

  for (const 项 of 待保存) {
    const 已有 = 旧行.find((行) => 行.model === 项.model)
    if (已有) {
      const 工具调用 = typeof 项.工具调用 === 'boolean' ? 项.工具调用 : Boolean(已有.tool_calling)
      const 图片输入 = typeof 项.图片输入 === 'boolean' ? 项.图片输入 : Boolean(已有.image_input)
      const 推理模式 = typeof 项.推理模式 === 'boolean' ? 项.推理模式 : Boolean(已有.reasoning_mode)
      const 上下文输入 = 项.上下文输入 === undefined
        ? 已有.context_input
        : 数字(项.上下文输入, 0, 0, 10_000_000)
      const 上下文输出 = 项.上下文输出 === undefined
        ? 已有.context_output
        : 数字(项.上下文输出, 0, 0, 10_000_000)
      获取数据库()
        .prepare(
          `UPDATE 模型配置表 SET
            name=?, provider=?, model_path=?, models_path=?, model_headers=?,
            enabled=?, tool_calling=?, image_input=?, reasoning_mode=?,
            context_input=?, context_output=?, provider_preset=?, updated_at=?
           WHERE id=?`
        )
        .run(
          项.model,
          服务商,
          模型路径 || 已有.model_path,
          模型列表路径 || 已有.models_path,
          请求头 || 已有.model_headers,
          项.启用 ? 1 : 0,
          工具调用 ? 1 : 0,
          图片输入 ? 1 : 0,
          推理模式 ? 1 : 0,
          上下文输入,
          上下文输出,
          供应商预设 || 已有.provider_preset,
          现在,
          已有.id
        )
      if (密钥 && 凭据) 保存密钥(凭据密钥键(凭据.id), 密钥)
      continue
    }

    const id = `m-${randomUUID().slice(0, 8)}`
    获取数据库()
      .prepare(
        `INSERT INTO 模型配置表
         (id, name, provider, base_url, model, model_path, models_path, model_headers,
          source_kind, runner, local_dir, local_file,
          purpose, enabled,
          daily_token_cap, daily_request_cap,
          tool_calling, image_input, reasoning_mode,
          context_input, context_output, provider_preset, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, '云端', '', '', '', '', ?, 2000000, 0,
                 ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        项.model,
        服务商,
        baseUrl,
        项.model,
        模型路径,
        模型列表路径,
        请求头,
        项.启用 ? 1 : 0,
        typeof 项.工具调用 === 'boolean' ? (项.工具调用 ? 1 : 0) : 0,
        typeof 项.图片输入 === 'boolean' ? (项.图片输入 ? 1 : 0) : 0,
        typeof 项.推理模式 === 'boolean' ? (项.推理模式 ? 1 : 0) : 0,
        数字(项.上下文输入, 0, 0, 10_000_000),
        数字(项.上下文输出, 0, 0, 10_000_000),
        供应商预设,
        现在,
        现在
      )
    保存密钥(模型密钥键(id), 已有密钥)
    获取数据库()
      .prepare('UPDATE 模型配置表 SET provider_id = ?, credential_id = ? WHERE id = ?')
      .run(供应商.id, 凭据?.id || '', id)
  }

  const 设置 = 读取设置()
  const 当前行 = 设置.当前模型配置id ? 找行(设置.当前模型配置id) : null
  if (!当前行 || !当前行.enabled) {
    const 下一条 = 下一条启用行(当前行?.id ?? '', 当前行)
    if (下一条) 同步到设置(下一条.id)
  } else {
    // 供应商批量更新了 Key、接口地址或参数时，当前模型也要立即拿到新配置
    同步到设置(当前行.id)
  }
  return 读取模型库()
}

/** 拉取供应商 /models；未填 Key 时复用该 baseUrl 下已保存的供应商 Key */
export async function 拉取供应商模型(输入: 供应商拉取输入): Promise<模型列表结果> {
  const baseUrl = String(输入.baseUrl || '').trim()
  if (!/^https?:\/\//i.test(baseUrl)) throw new Error('供应商接口地址必须以 http:// 或 https:// 开头')
  const 已有 = 全部行().find((行) => 行.source_kind !== '本地' && 行.base_url === baseUrl)
  const apiKey = String(输入.apiKey || '').trim() || (已有 ? 解密密钥(已有) : '')
  const modelHeaders = String(输入.modelHeaders ?? '').trim() || (已有?.model_headers || '')
  if (modelHeaders) 检查请求头(modelHeaders)
  const modelsPath = String(输入.modelsPath ?? '').trim() || (已有?.models_path || '')
  return 拉取模型列表({
    ...读取设置(),
    baseUrl,
    apiKey,
    modelHeaders,
    modelsPath,
    model: ''
  })
}

/** 删除供应商：移除同一 baseUrl 下全部云端模型与密钥，本地 GGUF 不受影响 */
export function 删除供应商(baseUrl: string): 模型库概览 {
  const 地址 = String(baseUrl || '').trim()
  if (!/^https?:\/\//i.test(地址)) throw new Error('供应商接口地址不合法')
  const 目标 = 供应商地址键(地址)
  const 行们 = 全部行().filter((行) => 行.source_kind !== '本地' && 供应商地址键(行.base_url) === 目标)
  const 供应商们 = (获取数据库().prepare('SELECT * FROM 供应商表').all() as 供应商行[])
    .filter((项) => 供应商地址键(项.base_url) === 目标)
  if (行们.length === 0 && 供应商们.length === 0) throw new Error('这个供应商下没有可删除的模型或配置')
  const ids = new Set(行们.map((行) => 行.id))
  const 设置 = 读取设置()
  const 当前被删 = Boolean(设置.当前模型配置id && ids.has(设置.当前模型配置id))
  for (const 行 of 行们) {
    获取数据库().prepare('DELETE FROM 模型配置表 WHERE id = ?').run(行.id)
    删除密钥(模型密钥键(行.id))
  }
  for (const 供应商 of 供应商们) {
    for (const 凭据 of 读凭据(供应商.id)) 删除密钥(凭据密钥键(凭据.id))
    获取数据库().prepare('DELETE FROM 供应商凭据表 WHERE provider_id = ?').run(供应商.id)
    获取数据库().prepare('DELETE FROM 供应商表 WHERE id = ?').run(供应商.id)
  }
  if (当前被删) {
    const 下一条 = 全部行().find((项) => 项.enabled)
    if (下一条) {
      同步到设置(下一条.id)
    } else {
      保存设置({
        当前模型配置id: '',
        当前模型运行器: 'openai',
        当前本地模型路径: '',
        baseUrl: '',
        apiKey: '',
        model: '',
        modelPath: '',
        modelsPath: '',
        modelHeaders: ''
      })
    }
  }
  return 读取模型库()
}

/** 给供应商新增一条凭据；同一供应商可同时保留多组 Key，并切换当前使用哪一组。 */
export function 新增供应商凭据(输入: 供应商凭据保存输入): 模型库概览 {
  const 名称 = String(输入.名称 || '').trim()
  const 密钥 = String(输入.apiKey || '').trim()
  const providerId = String(输入.providerId || '').trim()
  const baseUrl = String(输入.baseUrl || '').trim()
  if (!名称) throw new Error('凭据名称不能为空')
  if (!密钥) throw new Error('API Key 不能为空')
  const 供应商 = providerId
    ? (获取数据库().prepare('SELECT * FROM 供应商表 WHERE id = ?').get(providerId) as 供应商行 | undefined) || null
    : 读供应商(baseUrl)
  if (!供应商) throw new Error('供应商不存在')
  const 现有 = 读凭据(供应商.id)
  if (现有.some((项) => 项.name === 名称)) throw new Error('同一供应商下凭据名称不能重复')
  建立凭据(供应商.id, 名称, 密钥, Boolean(输入.设为当前) || 现有.length === 0)
  if (输入.设为当前 || 现有.length === 0) 应用当前凭据(供应商.id)
  return 读取模型库()
}

/** 切换供应商当前凭据：同一供应商下所有云端模型立即改用这组 Key。 */
export function 切换供应商凭据(输入: 供应商凭据切换输入): 模型库概览 {
  const providerId = String(输入.providerId || '').trim()
  const credentialId = String(输入.credentialId || '').trim()
  const 供应商 = (获取数据库().prepare('SELECT * FROM 供应商表 WHERE id = ?').get(providerId) as 供应商行 | undefined) || null
  if (!供应商) throw new Error('供应商不存在')
  const 凭据 = 读凭据(providerId).find((项) => 项.id === credentialId)
  if (!凭据) throw new Error('凭据不存在')
  获取数据库().prepare('UPDATE 供应商凭据表 SET is_current = 0 WHERE provider_id = ?').run(providerId)
  获取数据库().prepare('UPDATE 供应商凭据表 SET is_current = 1, updated_at = ? WHERE id = ?').run(Date.now(), credentialId)
  应用当前凭据(providerId)
  const 设置 = 读取设置()
  if (设置.当前模型配置id) 同步到设置(设置.当前模型配置id)
  return 读取模型库()
}

/** 删除一条非最后凭据；删除当前凭据时自动切到最早保留的一条。 */
export function 删除供应商凭据(providerId: string, credentialId: string): 模型库概览 {
  const 凭据们 = 读凭据(providerId)
  if (凭据们.length <= 1) throw new Error('供应商至少要保留一条凭据')
  const 目标 = 凭据们.find((项) => 项.id === credentialId)
  if (!目标) throw new Error('凭据不存在')
  获取数据库().prepare('DELETE FROM 供应商凭据表 WHERE id = ?').run(credentialId)
  删除密钥(凭据密钥键(credentialId))
  let 新当前 = 当前凭据(providerId)
  if (!新当前) {
    const 剩余 = 读凭据(providerId)
    新当前 = 剩余[0] || null
    if (新当前) {
      获取数据库().prepare('UPDATE 供应商凭据表 SET is_current = 0 WHERE provider_id = ?').run(providerId)
      获取数据库().prepare('UPDATE 供应商凭据表 SET is_current = 1 WHERE id = ?').run(新当前.id)
    }
  }
  应用当前凭据(providerId)
  const 设置 = 读取设置()
  if (设置.当前模型配置id) 同步到设置(设置.当前模型配置id)
  return 读取模型库()
}

/** 把供应商下所有模型指向当前凭据，模型行不保存任何密钥明文。 */
function 应用当前凭据(providerId: string): void {
  const 当前 = 当前凭据(providerId)
  if (!当前) return
  获取数据库()
    .prepare('UPDATE 模型配置表 SET credential_id = ?, updated_at = ? WHERE provider_id = ?')
    .run(当前.id, Date.now(), providerId)
}

/** 供应商详情里的模型开关；停用当前模型时自动切到另一条启用模型 */
export function 设置模型启用(id: string, 启用: boolean): 模型库概览 {
  const 行 = 找行(id)
  if (!行) throw new Error('模型不存在或已被删除')
  获取数据库().prepare('UPDATE 模型配置表 SET enabled = ?, updated_at = ? WHERE id = ?').run(启用 ? 1 : 0, Date.now(), id)
  const 设置 = 读取设置()
  if (!启用 && 设置.当前模型配置id === id) {
    const 下一条 = 下一条启用行(id, 行)
    if (下一条) {
      同步到设置(下一条.id)
    } else {
      保存设置({
        当前模型配置id: '',
        当前模型运行器: 'openai',
        当前本地模型路径: '',
        baseUrl: '',
        apiKey: '',
        model: '',
        modelPath: '',
        modelsPath: '',
        modelHeaders: ''
      })
    }
  }
  return 读取模型库()
}

function 同步到设置(id: string) {
  const 行 = 找行(id)
  if (!行 || !行.enabled) return
  const 运行器 = 解析生效运行器(行.runner, 行.local_file, 行.base_url)
  const 有本地文件 = 行.source_kind === '本地' && Boolean(行.local_file)
  保存设置({
    当前模型配置id: id,
    当前模型运行器: 运行器,
    当前本地模型路径: 运行器 === '内置GGUF' ? (有本地文件 ? 行.local_file : '') : '',
    运行模式: 行.source_kind === '本地' ? '本地' : '云端',
    baseUrl: 运行器 === '内置GGUF' ? 'local://内置GGUF' : 行.base_url,
    apiKey: 解密密钥(行),
    model: 行.model,
    modelPath: 行.model_path,
    modelsPath: 行.models_path,
    modelHeaders: 行.model_headers
  })
}

export function 设为当前模型(id: string): 模型库概览 {
  const 行 = 找行(id)
  if (!行) throw new Error('模型不存在或已被删除')
  if (!行.enabled) throw new Error('该模型已停用，不能设为当前')
  同步到设置(id)
  return 读取模型库()
}

export function 删除模型配置(id: string, 删除文件 = true): 模型库概览 {
  const 行 = 找行(id)
  if (!行) throw new Error('模型不存在或已被删除')
  if (删除文件 && 行.source_kind === '本地' && 行.local_file) {
    const 设置 = 读取设置()
    清理本地模型文件(行.local_file, 设置.本地模型目录)
  }
  获取数据库().prepare('DELETE FROM 模型配置表 WHERE id = ?').run(id)
  删除密钥(模型密钥键(id))
  const 设置 = 读取设置()
  if (设置.当前模型配置id === id) {
    const 下一条 = 全部行().find((项) => 项.enabled)
    if (下一条) {
      同步到设置(下一条.id)
    } else {
      保存设置({
        当前模型配置id: '',
        当前模型运行器: 'openai',
        当前本地模型路径: '',
        baseUrl: '',
        apiKey: '',
        model: '',
        modelPath: '',
        modelsPath: '',
        modelHeaders: ''
      })
    }
  }
  return 读取模型库()
}

/** 只从模型仓库移除条目：本地权重与投影文件原样保留，方便以后重新登记 */
export function 移除模型配置(id: string): 模型库概览 {
  return 删除模型配置(id, false)
}

export function 记录模型测试(id: string, 结果: 连接测试结果): void {
  if (!找行(id)) return
  const 消息 = 结果.ok ? String(结果.message || '') : 转中文错误(结果.message)
  获取数据库()
    .prepare('UPDATE 模型配置表 SET last_test_at = ?, last_test_ok = ?, last_test_message = ? WHERE id = ?')
    .run(Date.now(), 结果.ok ? 1 : 0, 消息.slice(0, 500), id)
}

/** 测试草稿或已保存的模型；不会写入“用量表”，也不改当前模型 */
export async function 测试模型配置(输入: 模型库保存输入): Promise<连接测试结果> {
  const 设置 = 读取设置()
  const 旧 = 输入.id ? 找行(String(输入.id)) : null
  const 本地来源 = 输入.模型来源 === '本地' || 旧?.source_kind === '本地' || /^local:\/\//i.test(String(输入.baseUrl || ''))
  if (本地来源) {
    const 文件 = path.resolve(String(输入.本地文件 || 旧?.local_file || '').trim())
    if (!文件 || !fs.existsSync(文件)) return { ok: false, message: '本地模型文件不存在' }
    const 名称 = String(输入.名称 || 旧?.name || path.basename(文件)).trim()
    try {
      const 回复 = await 测试本地模型({ ...设置, 当前模型运行器: '内置GGUF', 当前本地模型路径: 文件 }, 文件, 旧?.id ?? '', 名称)
      const 结果: 连接测试结果 = { ok: true, message: 回复 ? `内置运行时已加载，试答：${回复.slice(0, 80)}` : '内置运行时已加载并完成一次生成' }
      if (旧) 记录模型测试(旧.id, 结果)
      return 结果
    } catch (错误) {
      const 结果: 连接测试结果 = { ok: false, message: 转中文错误(错误) }
      if (旧) 记录模型测试(旧.id, 结果)
      return 结果
    }
  }
  const baseUrl = String(输入.baseUrl || 旧?.base_url || '').trim()
  const model = String(输入.model || 旧?.model || '').trim()
  if (!/^https?:\/\//i.test(baseUrl) || !model) {
    return { ok: false, message: '接口地址或模型 ID 未填写完整' }
  }
  try {
    检查请求头(String(输入.modelHeaders ?? 旧?.model_headers ?? ''))
  } catch (错误) {
    return { ok: false, message: 转中文错误(错误) }
  }
  const 临时设置: 应用设置 = {
    ...设置,
    当前模型运行器: 'openai',
    当前本地模型路径: '',
    baseUrl,
    apiKey: String(输入.apiKey || '').trim() || (旧 ? 解密密钥(旧) : ''),
    model,
    modelPath: String(输入.modelPath ?? 旧?.model_path ?? '').trim(),
    modelsPath: String(输入.modelsPath ?? 旧?.models_path ?? '').trim(),
    modelHeaders: String(输入.modelHeaders ?? 旧?.model_headers ?? '').trim()
  }
  const 结果 = await 测试模型连接(临时设置, { 记录用量: false })
  const 中文结果 = 结果.ok ? 结果 : { ...结果, message: 转中文错误(结果.message) }
  if (旧) 记录模型测试(旧.id, 中文结果)
  return 中文结果
}

/** 标记某条模型最近被网关使用，供状态排序与界面显示 */
export function 标记模型使用(id: string, 时间 = Date.now()): void {
  获取数据库().prepare('UPDATE 模型配置表 SET last_used_at = ? WHERE id = ?').run(时间, id)
}

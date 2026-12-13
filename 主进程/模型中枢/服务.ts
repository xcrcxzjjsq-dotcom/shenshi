import fs from 'node:fs'
import path from 'node:path'
import type { 应用设置 } from '../../共享/类型'
import { 是对话模型标识 } from '../../共享/模型中枢'
import { 取能力 } from '../内核/能力'

import type {
  中枢概览,
  中枢模型,
  中枢供应商,
  中枢运行时档案,
  中枢诊断,
  中枢操作结果,
  中枢本地导入输入,
  中枢模型保存输入,
  中枢供应商保存输入,
  中枢凭据输入,
  中枢探测结果
} from '../../共享/模型中枢'
import { 本地日期 } from '../基础/本地日期'
import {
  确保中枢表,
  读取模型列表,
  读取模型,
  读取当前模型id,
  设置当前模型id,
  读取回退模型ids,
  保存回退模型ids,
  读取供应商列表,
  读取供应商,
  读取供应商密钥,
  保存供应商,
  删除供应商,
  保存模型,
  删除模型,
  设置模型启用,
  标记模型使用,
  记录模型检测,
  记录模型适配,
  新增凭据,
  读取凭据列表,
  切换凭据,
  删除凭据,
  读取一键设置,
  读取运行时档案,
  保存运行时档案,
  保存一键设置,
  读取模型根目录,
  保存模型根目录,
  保存运行时可执行路径,
  按地址读取供应商,
  按供应商与标识读取模型,
  接口名
} from './仓库'
import { 探测中枢硬件 } from './硬件'
import { 生成运行时计划, 评估适配 } from './规划'
import { 扫描模型目录, 解析本地文件, 复制进仓库, type 本地候选 } from './扫描'
import { 自动发现, 拉取供应商模型 as 拉取供应商模型列表 } from './发现'
import {
  确保本地运行时,
  停止本地运行时,
  读取本地运行时,
  本地服务地址,
  探测可执行文件,
  读取运行时日志
} from './运行时'
import { 流式请求, 一次性请求, type 请求目标, type 消息负载, type 补全事件 } from './传输'

// 网关能力经内核派发：模型中枢只取用，不直接 import 自有网关实现。
const 启动自有网关 = 取能力<typeof import('../自有网关/管理').启动自有网关>('自有网关.启动', '模型中枢')
const 同步模型到自有网关 = 取能力<typeof import('../自有网关/同步').同步模型到自有网关>('自有网关.同步模型', '模型中枢')
const 网关状态 = 取能力<typeof import('../自有网关/管理').网关状态>('自有网关.状态', '模型中枢')

// 数据库能力经内核派发，调用方 '模型'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '模型')

export interface 解析结果 {
  目标: 请求目标
  模型: 中枢模型
  说明: string
}

/* ---------------------------- 查询 ---------------------------- */

function 今日用量(): Map<string, { tokens: number; requests: number }> {
  const 结果 = new Map<string, { tokens: number; requests: number }>()
  try {
    const 行们 = 获取数据库()
      .prepare(
        'SELECT model, SUM(total_tokens) AS tokens, COUNT(*) AS requests FROM 模型用量表 WHERE day = ? GROUP BY model'
      )
      .all(本地日期()) as Array<{ model: string; tokens: number; requests: number }>
    for (const 行 of 行们) {
      结果.set(行.model, { tokens: Number(行.tokens) || 0, requests: Number(行.requests) || 0 })
    }
  } catch {
    // 用量表异常不影响模型列表
  }
  return 结果
}

export async function 读取中枢概览(强制硬件 = false): Promise<中枢概览> {
  确保中枢表()
  const 硬件 = await 探测中枢硬件(强制硬件)
  const 一键 = 读取一键设置()
  const 用量 = 今日用量()
  const 模型列表 = 读取模型列表().map((模型) => {
    const 拟合 = 评估适配(硬件, 模型)
    const 统计 = 用量.get(模型.模型标识)
    return {
      ...模型,
      适配: 拟合.适配,
      适配说明: 拟合.说明,
      今日tokens: 统计?.tokens || 0,
      今日请求: 统计?.requests || 0
    }
  })
  let 当前id = 读取当前模型id()
  let 当前 = 模型列表.find((项) => 项.id === 当前id) ?? null
  if (!当前 || !当前.启用 || !可用于对话(当前)) {
    当前 = 模型列表.find((项) => 项.启用 && 可用于对话(项)) ?? null
    当前id = 当前?.id || ''
    if (当前id !== 读取当前模型id()) 设置当前模型id(当前id)
  }
  return {
    当前模型id: 当前id,
    当前模型: 当前,
    回退模型ids: 读取回退模型ids(),
    模型列表,
    供应商列表: 读取供应商列表(),
    本地运行时: 读取本地运行时(),
    硬件,
    一键设置: 一键
  }
}



/* ---------------------------- 模型解析 ---------------------------- */

function 解析请求头(原文: string): Record<string, string> {
  const 文本 = String(原文 || '').trim()
  if (!文本) return {}
  try {
    const 值 = JSON.parse(文本) as unknown
    if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return {}
    const 结果: Record<string, string> = {}
    for (const [键, 内容] of Object.entries(值 as Record<string, unknown>)) {
      if (typeof 内容 === 'string' && !/[\r\n]/.test(键) && !/[\r\n]/.test(内容)) 结果[键] = 内容
    }
    return 结果
  } catch {
    return {}
  }
}

function 构建头(供应商: 中枢供应商 | null): Record<string, string> {
  const 头: Record<string, string> = { 'Content-Type': 'application/json' }
  if (!供应商) return 头
  const 自定义 = 解析请求头(供应商.请求头)
  for (const [键, 值] of Object.entries(自定义)) 头[键] = 值
  if (!Object.keys(头).some((键) => 键.toLowerCase() === 'authorization')) {
    const 密钥 = 读取供应商密钥(供应商.id)
    if (密钥) 头.Authorization = `Bearer ${密钥}`
  }
  return 头
}

function 是外部本地服务(模型: 中枢模型, 供应商: 中枢供应商 | null): boolean {
  if (!供应商) return false
  if (供应商.协议 === 'ollama' || 供应商.协议 === 'lmstudio') return true
  return Boolean(供应商.baseUrl) && !模型.本地文件
}

let 网关上次同步 = 0
let 网关同步中: Promise<boolean> | null = null

/** 打开「使用网关聊天」时，确保本机网关已启动并同步过模型库；失败则回退直连。 */
async function 确保网关聊天可用(设置: 应用设置): Promise<boolean> {
  try {
    if (!设置.自有网关?.常规?.使用网关聊天) return false
    let 状态 = 网关状态()
    if (!状态.running) {
      状态 = await 启动自有网关()
      if (!状态.running) return false
    }
    if (Date.now() - 网关上次同步 < 60_000) return true
    if (!网关同步中) {
      网关同步中 = 同步模型到自有网关()
        .then((结果) => {
          if (结果.ok) 网关上次同步 = Date.now()
          return 结果.ok
        })
        .catch(() => false)
        .finally(() => {
          网关同步中 = null
        })
    }
    return await 网关同步中
  } catch {
    return false
  }
}

function 网关聊天目标(
  模型: 中枢模型,
  显式: boolean,
  温度: number,
  思考强度: '低' | '中' | '高',
  空闲超时毫秒: number,
  自动路由: boolean
): 请求目标 | null {
  const 状态 = 网关状态()
  if (!状态.running || 模型.来源 !== '云端') return null
  return {
    baseUrl: `${状态.baseUrl}/v1`,
    模型: 显式 || !自动路由 ? 模型.id : 'app-current',
    路径: '',
    头: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${状态.localKey}`
    },
    本地: false,
    供应商id: 模型.供应商id,
    模型id: 模型.id,
    温度,
    思考强度,
    空闲超时毫秒,
    网关: true
  }
}

async function 解析模型(模型: 中枢模型, 设置: 应用设置): Promise<解析结果> {
  const 供应商 = 模型.供应商id ? 读取供应商(模型.供应商id) : null
  const 温度 = Number.isFinite(Number(设置.temperature)) ? Number(设置.temperature) : 0.6
  const 思考强度 = 设置.思考强度 === '低' || 设置.思考强度 === '高' ? 设置.思考强度 : '中'

  if (模型.来源 === '本地' && 模型.本地文件 && !是外部本地服务(模型, 供应商)) {
    const 硬件 = await 探测中枢硬件()
    const 一键 = 读取一键设置()
    const 档案 = 模型.运行时id ? 读取运行时档案(模型.运行时id) : null
    const 计划 = 生成运行时计划(硬件, 模型, 一键, 档案)
    const 启动 = await 确保本地运行时(模型, 计划)
    if (!启动.ok) throw new Error(启动.message)
    return {
      目标: {
        baseUrl: 本地服务地址(),
        模型: 模型.模型标识 || 模型.id,
        路径: '',
        头: { 'Content-Type': 'application/json' },
        本地: true,
        供应商id: '',
        模型id: 模型.id,
        温度,
        思考强度,
        空闲超时毫秒: 300_000
      },
      模型,
      说明: `本地运行时：${模型.名称}（端口 ${读取本地运行时().端口}）`
    }
  }

  if (!供应商) throw new Error(`模型「${模型.名称}」缺少供应商配置`)
  return {
    目标: {
      baseUrl: 供应商.baseUrl,
      模型: 模型.模型标识,
      路径: 供应商.模型路径,
      头: 构建头(供应商),
      本地: 是外部本地服务(模型, 供应商),
      供应商id: 供应商.id,
      模型id: 模型.id,
      温度,
      思考强度,
      空闲超时毫秒: 是外部本地服务(模型, 供应商) ? 300_000 : 90_000
    },
    模型,
    说明: `${供应商.名称}：${模型.名称}`
  }
}

function 可用于对话(模型: 中枢模型): boolean {
  return 模型.来源 === '本地' || 是对话模型标识(模型.模型标识)
}

function 可用模型(): 中枢模型[] {
  return 读取模型列表().filter((项) => 项.启用 && 可用于对话(项))
}

/** 解析当前对话应使用的模型；没有可用模型时给出可执行提示 */
export async function 解析聊天目标(设置: 应用设置): Promise<解析结果> {
  确保中枢表()
  const 全部 = 可用模型()
  if (全部.length === 0) {
    throw new Error('还没有可用的模型：请打开「设置 → 云模型」接入一个云端供应商，或在「设置 → 本地AI」导入本地 GGUF 模型')
  }
  const 当前id = 读取当前模型id()
  const 当前 = 全部.find((项) => 项.id === 当前id) ?? 全部[0]
  标记模型使用(当前.id)
  return 解析模型(当前, 设置)
}

/** 后台短任务：优先「标题」专用模型，否则复用当前模型 */
export async function 解析任务目标(设置: 应用设置, 用途: '标题' | '视觉' | '嵌入' | '重排' | '通用' = '通用'): Promise<解析结果> {
  确保中枢表()
  const 全部 = 可用模型()
  if (全部.length === 0) return 解析聊天目标(设置)
  const 专用 = 全部.find((项) => 项.用途 === 用途)
  if (专用) return 解析模型(专用, 设置)
  return 解析聊天目标(设置)
}

/* ---------------------------- 对话入口 ---------------------------- */

export async function* 中枢流式对话(
  设置: 应用设置,
  消息: 消息负载[],
  工具: unknown[],
  信号?: AbortSignal,
  会话id?: string,
  选项: { 记录用量?: boolean; 技能?: string; 模型id?: string; 空闲超时毫秒?: number; runId?: string; maxTokens?: number } = {}
): AsyncGenerator<补全事件> {
  const 指定 = 选项.模型id ? 读取模型(选项.模型id) : null
  const 网关可用 = 指定 ? false : await 确保网关聊天可用(设置)
  const 候选: 中枢模型[] = []
  const 追加 = (模型: 中枢模型 | null | undefined) => {
    if (模型 && 模型.启用 && !候选.some((项) => 项.id === 模型.id)) 候选.push(模型)
  }

  if (指定) {
    追加(指定)
  } else {
    确保中枢表()
    const 全部 = 可用模型()
    if (全部.length === 0) {
      throw new Error('还没有可用的模型：请打开「设置 → 云模型」接入一个云端供应商，或在「设置 → 本地AI」导入本地 GGUF 模型')
    }
    const 当前 = 全部.find((项) => 项.id === 读取当前模型id()) ?? 全部[0]
    候选.push(当前)
    标记模型使用(当前.id)
    for (const id of 读取回退模型ids()) 追加(读取模型(id))
  }

  let 最后错误: unknown = new Error('没有可用的模型')
  for (let 序号 = 0; 序号 < 候选.length; 序号 += 1) {
    if (信号?.aborted) throw new Error('已停止生成')
    const 模型 = 候选[序号]
    let 解析: 解析结果
    try {
      解析 = await 解析模型(模型, 设置)
    } catch (错误) {
      // 主模型无法启动（例如本地运行时失败）时，继续尝试下一个回退模型
      最后错误 = 错误
      continue
    }
    if (网关可用 && !指定 && 模型.来源 === '云端') {
      const 网关目标 = 网关聊天目标(
        模型,
        序号 > 0,
        解析.目标.温度,
        解析.目标.思考强度,
        解析.目标.空闲超时毫秒 ?? 90_000,
        设置.自有网关.常规.网关自动路由 !== false
      )
      if (网关目标) 解析 = { ...解析, 目标: 网关目标, 说明: `自有网关：${模型.名称}` }
    }

    let 已产出内容 = false
    try {
      const 目标 = { ...解析.目标, 空闲超时毫秒: 选项.空闲超时毫秒 ?? 解析.目标.空闲超时毫秒 }
      for await (const 事件 of 流式请求(目标, 消息, 工具, 信号, 会话id, {
        记录用量: 选项.记录用量,
        技能: 选项.技能,
        runId: 选项.runId,
        maxTokens: 选项.maxTokens
      })) {
        if (事件.type !== 'status') 已产出内容 = true
        yield 事件
      }
      return
    } catch (错误) {
      // 已经输出过内容或用户主动停止，不再切换模型，避免内容重复
      if (已产出内容 || 信号?.aborted) throw 错误
      最后错误 = 错误
      const 下一个 = 候选[序号 + 1]
      if (下一个) {
        const 原因 = 错误 instanceof Error ? 错误.message : String(错误)
        yield { type: 'status', text: `「${模型.名称}」不可用：${原因}；已切换到「${下一个.名称}」` }
        yield {
          type: '推理',
          标签: '路由',
          说明: `应用回退：${模型.名称} → ${下一个.名称}｜${原因.slice(0, 120)}`
        }
      }
    }
  }
  throw 最后错误 instanceof Error ? 最后错误 : new Error(String(最后错误))
}

export async function 中枢一次性对话(
  设置: 应用设置,
  消息: 消息负载[],
  选项: { temperature?: number; maxTokens?: number; 允许思考?: boolean; 用途?: '标题' | '视觉' | '嵌入' | '重排' | '通用'; 超时毫秒?: number } = {}
): Promise<string> {
  const 解析 = await 解析任务目标(设置, 选项.用途 || '通用')
  const 目标 = { ...解析.目标 }
  if (Number.isFinite(Number(选项.temperature))) 目标.温度 = Number(选项.temperature)
  return 一次性请求(目标, 消息, {
    maxTokens: 选项.maxTokens,
    允许思考: 选项.允许思考,
    超时毫秒: 选项.超时毫秒
  })
}

/* ---------------------------- 供应商 / 凭据 ---------------------------- */

export async function 保存中枢供应商(输入: 中枢供应商保存输入): Promise<中枢概览> {
  确保中枢表()
  if (!String(输入.baseUrl || '').trim()) throw new Error('接口地址不能为空')
  const 供应商 = 保存供应商({
    id: 输入.id,
    名称: 输入.名称 || 接口名(输入.baseUrl),
    协议: 输入.协议,
    baseUrl: 输入.baseUrl,
    请求头: 输入.请求头,
    模型路径: 输入.模型路径,
    列表路径: 输入.列表路径,
    启用: 输入.启用,
    预设: 输入.预设
  })
  if (输入.apiKey !== undefined) {
    const 已有凭据 = 读取凭据列表(供应商.id)
    if (输入.apiKey.trim()) {
      if (已有凭据.length === 0) {
        新增凭据({ 供应商id: 供应商.id, 名称: 输入.凭据名称 || '默认凭据', apiKey: 输入.apiKey, 设为当前: true })
      } else {
        // 更新当前凭据的密钥
        const 当前 = 已有凭据.find((项) => 项.当前) || 已有凭据[0]
        删除凭据(供应商.id, 当前.id)
        新增凭据({ 供应商id: 供应商.id, 名称: 输入.凭据名称 || 当前.名称, apiKey: 输入.apiKey, 设为当前: true })
      }
    }
  }
  return 读取中枢概览()
}

export async function 删除中枢供应商(id: string): Promise<中枢概览> {
  删除供应商(id)
  return 读取中枢概览()
}

export async function 保存中枢凭据(输入: 中枢凭据输入): Promise<中枢概览> {
  确保中枢表()
  let 供应商 = 输入.供应商id ? 读取供应商(输入.供应商id) : null
  if (!供应商 && 输入.baseUrl) 供应商 = 按地址读取供应商(输入.baseUrl)
  if (!供应商 && 输入.baseUrl) {
    供应商 = 保存供应商({ 名称: 接口名(输入.baseUrl), 协议: 'openai', baseUrl: 输入.baseUrl })
  }
  if (!供应商) throw new Error('找不到凭据对应的供应商')
  if (!输入.apiKey.trim()) throw new Error('API Key 不能为空')
  新增凭据({ 供应商id: 供应商.id, 名称: 输入.名称 || '默认凭据', apiKey: 输入.apiKey, 设为当前: 输入.设为当前 })
  return 读取中枢概览()
}

export async function 切换中枢凭据(供应商id: string, 凭据id: string): Promise<中枢概览> {
  切换凭据(供应商id, 凭据id)
  return 读取中枢概览()
}

export async function 删除中枢凭据(供应商id: string, 凭据id: string): Promise<中枢概览> {
  删除凭据(供应商id, 凭据id)
  return 读取中枢概览()
}

/* ---------------------------- 模型 ---------------------------- */

export async function 保存中枢模型(输入: 中枢模型保存输入): Promise<中枢概览> {
  确保中枢表()
  const 来源 = 输入.来源 || (输入.本地文件 ? '本地' : '云端')
  let 参数量 = 0
  let 量化 = ''
  let 架构 = ''
  let 上下文 = Number(输入.上下文输入) || 0
  let 投影文件 = 输入.投影文件 || ''
  if (来源 === '本地' && 输入.本地文件) {
    const 候选 = 解析本地文件(输入.本地文件)
    if (候选) {
      参数量 = 候选.参数量
      量化 = 候选.量化
      架构 = 候选.架构
      if (!上下文) 上下文 = 候选.上下文
      if (!投影文件) 投影文件 = 候选.投影文件
    }
  }
  const 模型 = 保存模型({
    id: 输入.id,
    供应商id: 输入.供应商id,
    名称: 输入.名称 || 输入.模型标识,
    模型标识: 输入.模型标识,
    来源,
    用途: 输入.用途,
    启用: 输入.启用,
    工具调用: 输入.工具调用,
    图片输入: 输入.图片输入,
    推理模式: 输入.推理模式,
    支持JSON: 输入.支持JSON,
    支持流式: 输入.支持流式,
    上下文输入: 上下文,
    上下文输出: 输入.上下文输出,
    参数量,
    量化,
    架构,
    本地文件: 输入.本地文件,
    投影文件,
    本地目录: 输入.本地目录,
    运行时id: 输入.运行时id
  })
  const 硬件 = await 探测中枢硬件()
  const 拟合 = 评估适配(硬件, 模型)
  记录模型适配(模型.id, 拟合.适配, 拟合.说明)
  if (!读取当前模型id()) 设置当前模型id(模型.id)
  return 读取中枢概览()
}

export async function 设置中枢模型启用(id: string, 启用: boolean): Promise<中枢概览> {
  设置模型启用(id, 启用)
  return 读取中枢概览()
}

export async function 设为中枢当前模型(id: string): Promise<中枢概览> {
  const 模型 = 读取模型(id)
  if (!模型) throw new Error('模型不存在')
  if (!可用于对话(模型)) throw new Error('该标识属于图像、嵌入、重排或语音端点，不能作为对话模型')
  if (!模型.启用) 设置模型启用(id, true)
  设置当前模型id(id)
  return 读取中枢概览()
}

export async function 删除中枢模型(id: string): Promise<中枢概览> {
  删除模型(id)
  return 读取中枢概览()
}

/** 保存回退模型顺序；只保留仍然存在的模型 id */
export async function 保存中枢回退模型(ids: string[]): Promise<中枢概览> {
  确保中枢表()
  const 存在 = new Set(读取模型列表().map((项) => 项.id))
  保存回退模型ids((ids || []).map(String).filter((id) => 存在.has(id)))
  return 读取中枢概览()
}

/** 导入本地 GGUF：登记路径或复制进仓库，并自动评估适配 */
export async function 导入本地模型(输入: 中枢本地导入输入): Promise<中枢操作结果> {
  const 源 = String(输入.文件路径 || '').trim()
  if (!源) return { ok: false, message: '请选择模型文件' }
  if (!fs.existsSync(源)) return { ok: false, message: `文件不存在：${源}` }
  const 目标文件 = 输入.复制到仓库 ? 复制进仓库(源) : 源
  const 候选 = 解析本地文件(目标文件)
  if (!候选) return { ok: false, message: '无法读取该 GGUF 文件' }
  const 已存在 = 读取模型列表().find((项) => 项.本地文件.toLowerCase() === 目标文件.toLowerCase())
  const 概览 = await 保存中枢模型({
    id: 已存在?.id,
    名称: 输入.名称 || 候选.名称,
    模型标识: 已存在?.模型标识 || path.basename(目标文件).replace(/\.gguf$/i, ''),
    来源: '本地',
    用途: 已存在?.用途 || '通用',
    启用: true,
    工具调用: 已存在?.工具调用 ?? true,
    图片输入: 已存在?.图片输入 ?? Boolean(候选.投影文件),
    上下文输入: 已存在?.上下文输入 || 候选.上下文 || 0,
    本地文件: 目标文件,
    投影文件: 候选.投影文件,
    本地目录: path.dirname(目标文件)
  })
  const 模型 = 概览.模型列表.find((项) => 项.本地文件.toLowerCase() === 目标文件.toLowerCase())
  if (输入.设为当前 && 模型) 设置当前模型id(模型.id)
  return { ok: true, message: `已导入「${候选.名称}」${候选.参数量 > 0 ? `（约 ${候选.参数量}B，${候选.量化}）` : ''}`, 概览 }
}

/** 选择目录并批量登记（不复制文件） */
export async function 登记目录(目录: string, 设为当前 = false): Promise<中枢操作结果> {
  const 候选们 = 扫描模型目录(目录)
  if (候选们.length === 0) return { ok: false, message: '该目录下没有找到 GGUF 模型' }
  const 已有 = new Set(读取模型列表().map((项) => 项.本地文件.toLowerCase()))
  let 新增 = 0
  let 首个id = ''
  for (const 候选 of 候选们) {
    if (已有.has(候选.主文件路径.toLowerCase())) continue
    const 概览 = await 保存中枢模型({
      名称: 候选.名称,
      模型标识: path.basename(候选.主文件路径).replace(/\.gguf$/i, ''),
      来源: '本地',
      用途: '通用',
      启用: true,
      工具调用: true,
      图片输入: Boolean(候选.投影文件),
      上下文输入: 候选.上下文,
      本地文件: 候选.主文件路径,
      投影文件: 候选.投影文件,
      本地目录: path.dirname(候选.主文件路径)
    })
    const 新模型 = 概览.模型列表.find((项) => 项.本地文件.toLowerCase() === 候选.主文件路径.toLowerCase())
    if (新模型 && !首个id) 首个id = 新模型.id
    新增 += 1
  }
  if (设为当前 && 首个id) 设置当前模型id(首个id)
  if (!读取模型根目录()) 保存模型根目录(目录)
  return {
    ok: 新增 > 0,
    message: 新增 > 0 ? `已登记 ${新增} 个本地模型` : '所有模型都已登记，无需重复导入',
    概览: await 读取中枢概览()
  }
}

/* ---------------------------- 发现 / 检测 ---------------------------- */

export async function 发现模型(): Promise<ReturnType<typeof 自动发现>> {
  return 自动发现()
}

export async function 拉取供应商模型(供应商id: string): Promise<string[]> {
  const 供应商 = 读取供应商(供应商id)
  if (!供应商) throw new Error('供应商不存在')
  return 拉取供应商模型列表(供应商)
}

export async function 检测模型(模型id: string): Promise<中枢探测结果> {
  const 模型 = 读取模型(模型id)
  if (!模型) return { ok: false, message: '模型不存在', 延迟ms: 0, 上下文输入: 0, models: [] }
  const 供应商 = 模型.供应商id ? 读取供应商(模型.供应商id) : null
  if (模型.来源 === '本地' && 模型.本地文件 && !是外部本地服务(模型, 供应商)) {
    const 硬件 = await 探测中枢硬件()
    const 计划 = 生成运行时计划(硬件, 模型, 读取一键设置(), 模型.运行时id ? 读取运行时档案(模型.运行时id) : null)
    const 启动 = await 确保本地运行时(模型, 计划)
    记录模型检测(模型.id, { 健康: 启动.ok ? '正常' : '异常', 延迟ms: 0 })
    return { ok: 启动.ok, message: 启动.message, 延迟ms: 0, 上下文输入: 计划.上下文长度, models: [] }
  }
  if (!供应商) return { ok: false, message: '模型缺少供应商配置', 延迟ms: 0, 上下文输入: 0, models: [] }
  const 开始 = Date.now()
  try {
    // /models 只能证明供应商在线，不能证明当前模型能聊天；检测必须覆盖真实对话端点
    await 一次性请求(
      {
        baseUrl: 供应商.baseUrl,
        模型: 模型.模型标识,
        路径: 供应商.模型路径,
        头: 构建头(供应商),
        本地: 模型.来源 === '本地',
        供应商id: 供应商.id,
        模型id: 模型.id,
        温度: 0.6,
        思考强度: '中'
      },
      [{ role: 'user', content: 'ping' }],
      { maxTokens: 8, 允许思考: true, 超时毫秒: 模型.来源 === '本地' ? 300_000 : 30_000 }
    )
    const 延迟ms = Date.now() - 开始
    记录模型检测(模型.id, { 健康: '正常', 延迟ms })
    return { ok: true, message: `对话检测通过，模型已返回响应（${延迟ms}ms）`, 延迟ms, 上下文输入: 模型.上下文输入, models: [] }
  } catch (错误) {
    const 延迟ms = Date.now() - 开始
    const 原因 = 错误 instanceof Error ? 错误.message : String(错误)
    记录模型检测(模型.id, { 健康: '异常', 延迟ms })
    return { ok: false, message: `对话检测失败：${原因}`, 延迟ms, 上下文输入: 模型.上下文输入, models: [] }
  }
}

/* ---------------------------- 一键设置 / 诊断 ---------------------------- */

/** 一键优化：按硬件为当前（或指定）本地模型重新规划，并落成运行时档案 */
export async function 一键优化(模型id?: string): Promise<中枢操作结果> {
  确保中枢表()
  const 目标 = 模型id ? 读取模型(模型id) : (() => {
    const 列表 = 可用模型()
    return 列表.find((项) => 项.id === 读取当前模型id()) || 列表[0] || null
  })()
  if (!目标) return { ok: false, message: '没有可优化的模型' }
  if (目标.来源 !== '本地' || !目标.本地文件) {
    return { ok: true, message: '云端模型无需本地优化；一键设置会直接作用于对话路由', 概览: await 读取中枢概览() }
  }
  const 硬件 = await 探测中枢硬件(true)
  const 一键 = 读取一键设置()
  const 计划 = 生成运行时计划(硬件, 目标, 一键, null)
  const 档案 = 保存运行时档案({ ...计划, 名称: `${目标.名称} · ${一键.性能模式}` })
  保存模型({ id: 目标.id, 名称: 目标.名称, 模型标识: 目标.模型标识, 运行时id: 档案.id })
  return {
    ok: true,
    message: `已按「${一键.性能模式}」规划：上下文 ${计划.上下文长度}，GPU 层 ${计划.GPU层数}，线程 ${计划.线程数}，KV ${计划.KV缓存}`,
    概览: await 读取中枢概览()
  }
}

export async function 保存中枢一键设置(部分: Parameters<typeof 保存一键设置>[0]): Promise<中枢操作结果> {
  const 设置 = 保存一键设置(部分)
  return { ok: true, message: `已切换为「${设置.性能模式}」·「${设置.上下文档}」`, 概览: await 读取中枢概览() }
}

export async function 一键体检(): Promise<中枢诊断> {
  const 硬件 = await 探测中枢硬件(true)
  const 一键 = 读取一键设置()
  const 列表 = 读取模型列表()
  const 可用 = 列表.filter((项) => 项.启用)
  const 问题: string[] = []
  const 建议: string[] = []
  const 运行时 = 读取本地运行时()

  if (可用.length === 0) 问题.push('还没有启用的模型')
  if (硬件.计算后端 === 'CPU') 建议.push('未检测到可用显卡，本地模型只能走 CPU；大模型会比较慢')
  if (硬件.可用内存GB < 4) 问题.push('可用内存不足 4GB，加载本地模型可能失败')
  if (可用.some((项) => 项.来源 === '本地') && !探测可执行文件()) {
    建议.push('未找到 llama-server.exe：本地 GGUF 模型无法托管启动；可用 Ollama / LM Studio，或在高级设置里指定路径')
  }
  for (const 项 of 可用) {
    if (项.来源 === '本地' && !项.文件存在) 问题.push(`本地模型「${项.名称}」的文件已丢失`)
    if (项.适配 === '不建议') 问题.push(`「${项.名称}」超出本机硬件能力：${项.适配说明}`)
  }
  if (!可用.some((项) => 项.来源 === '云端')) 建议.push('只配置了本地模型；云端模型可提供更快的首字与更强的长上下文')
  if (运行时.状态 === '错误') 问题.push(`本地运行时错误：${运行时.错误}`)
  if (建议.length === 0) 建议.push('当前配置没有明显问题')

  return {
    时间: Date.now(),
    硬件,
    一键设置: 一键,
    本地运行时: 运行时,
    模型总数: 列表.length,
    可用模型: 可用.length,
    问题,
    建议
  }
}

export async function 运行诊断包(): Promise<string> {
  const 诊断 = await 一键体检()
  const 概览 = await 读取中枢概览()
  return JSON.stringify(
    {
      ...诊断,
      模型: 概览.模型列表.map((项) => ({
        名称: 项.名称,
        来源: 项.来源,
        启用: 项.启用,
        适配: 项.适配,
        健康: 项.健康,
        上下文: 项.上下文输入
      })),
      供应商: 概览.供应商列表.map((项) => ({ 名称: 项.名称, 协议: 项.协议, 地址: 项.baseUrl })),
      运行时日志: 读取运行时日志(120)
    },
    null,
    2
  )
}

/* ---------------------------- 运行时操作 ---------------------------- */

export async function 启动当前本地模型(): Promise<中枢操作结果> {
  const 列表 = 可用模型()
  const 目标 = 列表.find((项) => 项.id === 读取当前模型id() && 项.来源 === '本地') || 列表.find((项) => 项.来源 === '本地')
  if (!目标) return { ok: false, message: '没有本地模型可启动' }
  const 硬件 = await 探测中枢硬件()
  const 计划 = 生成运行时计划(硬件, 目标, 读取一键设置(), 目标.运行时id ? 读取运行时档案(目标.运行时id) : null)
  const 结果 = await 确保本地运行时(目标, 计划)
  return { ok: 结果.ok, message: 结果.message, 概览: await 读取中枢概览() }
}

export async function 停止当前本地模型(): Promise<中枢操作结果> {
  await 停止本地运行时()
  return { ok: true, message: '本地运行时已停止', 概览: await 读取中枢概览() }
}

export function 设置运行时可执行(路径: string): 中枢操作结果 {
  const 文件 = String(路径 || '').trim()
  if (文件) {
    if (!fs.existsSync(文件) || !fs.statSync(文件).isFile()) return { ok: false, message: `文件不存在：${文件}` }
    if (path.basename(文件).toLowerCase() !== 'llama-server.exe') {
      return { ok: false, message: '只允许选择 llama-server.exe；自定义构建请先改名为 llama-server.exe' }
    }
  }
  保存运行时可执行路径(文件)
  return { ok: true, message: 文件 ? '已保存 llama-server 路径' : '已清空自定义路径' }
}

/** 供兼容层使用：把中枢模型映射回旧的「当前模型运行器」概念 */
export function 模型运行器(模型: 中枢模型 | null): '内置GGUF' | 'openai' {
  if (!模型) return 'openai'
  return 模型.来源 === '本地' && 模型.本地文件 ? '内置GGUF' : 'openai'
}

/** 兼容旧调用：解析当前对话模型并返回可展示的说明 */
export async function 解析运行设置兼容(设置: 应用设置): Promise<{ 设置: 应用设置; 实际来源: '云端' | '本地'; 说明: string }> {
  try {
    const 解析 = await 解析聊天目标(设置)
    return {
      设置: { ...设置, model: 解析.模型.模型标识, 当前模型运行器: 模型运行器(解析.模型) },
      实际来源: 解析.模型.来源,
      说明: 解析.说明
    }
  } catch (错误) {
    return { 设置, 实际来源: '云端', 说明: 错误 instanceof Error ? 错误.message : String(错误) }
  }
}



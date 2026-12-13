import fs from 'node:fs'
import path from 'node:path'
import { 数据目录 } from '../基础/路径'


import {
  生成跟进建议,
  计算推荐统计,
  type 跟进建议,
  type 跟进推荐结果,
  type 推荐反馈记录,
  type 推荐反馈输入,
  type 推荐统计
} from '../../共享/跟进推荐'
import { 解析交互内容 } from '../../共享/交互协议'
import type { 应用设置 } from '../../共享/类型'
import type { 消息负载 } from '../模型中枢/传输'
import { 尝试解析JSON } from '../基础/解析'

import { 取能力, 取能力模块 } from '../内核/能力'
const 消息仓库 = 取能力模块<typeof import('../数据层/消息仓库')>('数据层.消息仓库', '交互')
const { 最近消息 } = 消息仓库
const 任务仓库 = 取能力模块<typeof import('../数据层/任务仓库')>('数据层.任务仓库', '交互')
const { 会话任务列表 } = 任务仓库
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '交互')
const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '交互')
const { 流式对话 } = 模型客户端

const 最大记录 = 5000
let 缓存: 推荐反馈记录[] | null = null
let 已提示模型失败 = false

function 文件路径(): string {
  return path.join(数据目录(), '推荐', '反馈.json')
}

function 读取(): 推荐反馈记录[] {
  if (缓存) return 缓存
  try {
    const 原文 = JSON.parse(fs.readFileSync(文件路径(), 'utf-8')) as unknown
    if (!Array.isArray(原文)) {
      缓存 = []
      return 缓存
    }
    const 结果: 推荐反馈记录[] = []
    for (const 原 of 原文) {
      if (!原 || typeof 原 !== 'object') continue
      const 项 = 原 as Record<string, unknown>
      const 动作 = String(项.动作 || '')
      if (!['点击', '采纳', '忽略', '关闭', '曝光'].includes(动作)) continue
      结果.push({
        会话id: String(项.会话id || '').slice(0, 120),
        建议id: String(项.建议id || '').slice(0, 120),
        标题: String(项.标题 || '').slice(0, 120),
        动作: 动作 as 推荐反馈记录['动作'],
        时间: Number(项.时间) || 0
      })
    }
    缓存 = 结果.slice(-最大记录)
    return 缓存
  } catch {
    缓存 = []
    return 缓存
  }
}

function 写入(记录: 推荐反馈记录[]): void {
  try {
    const 目录 = path.dirname(文件路径())
    fs.mkdirSync(目录, { recursive: true })
    const 临时 = `${文件路径()}.tmp`
    fs.writeFileSync(临时, JSON.stringify(记录.slice(-最大记录), null, 2), 'utf-8')
    fs.renameSync(临时, 文件路径())
  } catch {
    // 反馈落盘失败不阻断聊天；内存统计仍可用于当前会话
  }
}

function 安全文本(值: unknown, 上限: number): string {
  return String(值 ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, 上限)
}

function 空推荐(会话id = ''): 跟进推荐结果 {
  return { 会话id, 建议: [], 生成时间: Date.now(), 规则版本: 'rules-1' }
}

/** 助手消息可能是交互协议 JSON，送模型前只取用户能看到的正文。 */
function 可见文本(内容: string): string {
  try {
    return String(解析交互内容(String(内容 || '')).正文 || '').trim()
  } catch {
    return String(内容 || '').trim()
  }
}

function 模型上下文(消息: Array<{ role: string; content: string }>): string {
  return 消息
    .slice(-8)
    .filter((项) => 项.role === 'user' || 项.role === 'assistant')
    .map((项) => {
      const 文本 = 可见文本(项.content).slice(0, 1200)
      return 文本 ? `${项.role === 'user' ? '用户' : '助手'}：${文本}` : ''
    })
    .filter(Boolean)
    .join('\n')
    .slice(-7000)
}

function 解析模型建议(原文: string, 会话id: string): 跟进推荐结果 | null {
  const 解析 = 尝试解析JSON<{ 建议?: unknown }>(原文)
  const 列表 = Array.isArray(解析?.建议) ? 解析.建议 : []
  const 结果: 跟进建议[] = []
  for (const 原 of 列表) {
    if (!原 || typeof 原 !== 'object') continue
    const 项 = 原 as Record<string, unknown>
    const 标题 = 安全文本(项.标题, 24).replace(/\s+/g, ' ')
    const 提示词 = 安全文本(项.提示词, 800)
    if (!标题 || !提示词 || 结果.some((已有) => 已有.标题 === 标题)) continue
    const 原始置信度 = Number(项.置信度)
    const 置信度 = Number.isFinite(原始置信度)
      ? Math.min(1, Math.max(0, 原始置信度))
      : 0.8
    结果.push({
      id: `模型-${Date.now().toString(36)}-${结果.length + 1}`,
      标题,
      提示词,
      理由: 安全文本(项.理由, 140) || '基于最近一轮对话生成',
      置信度,
      来源: '模型'
    })
    if (结果.length >= 3) break
  }
  if (!结果.length) return null
  return { 会话id, 建议: 结果, 生成时间: Date.now(), 规则版本: 'model-1' }
}

async function 取模型推荐(
  设置: 应用设置,
  会话id: string,
  消息: Array<{ role: string; content: string }>,
  任务状态: string
): Promise<跟进推荐结果 | null> {
  const 上下文 = 模型上下文(消息)
  if (!上下文) return null
  const 系统 = [
    '你是「神识」的对话跟进建议引擎。',
    '只根据下面最近几轮对话，提出最多 3 条用户下一步最可能执行的操作。',
    '不要重复回答内容，不要虚构文件、路径、数据、工具结果或任务状态。',
    '标题不超过 18 个中文字符；提示词必须是一句可直接作为下一条用户消息发送的完整请求；理由不超过 60 个中文字符。',
    '只输出一个 JSON 对象，格式为：{"建议":[{"标题":"...","提示词":"...","理由":"...","置信度":0.85}]}。',
    '不要输出 Markdown 围栏、解释或额外字段；没有可靠建议时返回 {"建议":[]}。'
  ].join('\n')
  const 用户 = `最近对话：\n${上下文}\n\n任务状态：${任务状态 || '无'}`
  const 请求消息: 消息负载[] = [
    { role: 'system', content: 系统 },
    { role: 'user', content: 用户 }
  ]
  let 原文 = ''
  const 事件流 = 流式对话(设置, 请求消息, [], undefined, 会话id, {
    记录用量: true,
    空闲超时毫秒: 12_000,
    maxTokens: 320
  })
  for await (const 事件 of 事件流) {
    if (事件.type === 'content') 原文 += 事件.text
  }
  return 解析模型建议(原文, 会话id)
}

/** 优先调用当前模型生成；模型不可用或返回不合规时回退到本地规则。 */
export async function 取跟进推荐(会话id输入: unknown, 刷新轮次?: unknown): Promise<跟进推荐结果> {
  const 会话id = 安全文本(会话id输入, 120)
  if (!会话id) return 空推荐()
  let 设置: 应用设置 | null = null
  try {
    设置 = 读取设置()
    if (设置.自有网关?.常规?.聊天显示跟进推荐 === false) return 空推荐(会话id)
  } catch {
    设置 = null
  }
  let 消息: ReturnType<typeof 最近消息> = []
  let 任务状态 = ''
  try {
    消息 = 最近消息(会话id, 12)
  } catch {
    消息 = []
  }
  try {
    const 任务 = 会话任务列表(会话id, 3)[0]
    任务状态 = String(任务?.status || '')
  } catch {
    任务状态 = ''
  }
  const 本地推荐 = () =>
    生成跟进建议({
      会话id,
      最近消息: 消息.map((项) => ({ role: 项.role, content: 项.content })),
      刷新轮次: Math.max(0, Number(刷新轮次) || 0),
      任务状态
    })
  if (设置) {
    try {
      const 模型结果 = await 取模型推荐(设置, 会话id, 消息, 任务状态)
      if (模型结果) return 模型结果
    } catch (错误) {
      // 模型不可用时保留本地兜底，不阻断对话；同一进程只提示一次，避免刷屏。
      if (!已提示模型失败) {
        已提示模型失败 = true
        console.warn('[跟进推荐] 模型生成失败，使用本地规则：', 错误 instanceof Error ? 错误.message : String(错误))
      }
    }
  }
  return 本地推荐()
}

/** 反馈只记用户动作和短标题，不存完整对话或提示词。 */
export function 记录跟进反馈(输入: 推荐反馈输入): { ok: boolean; 统计: 推荐统计; message: string } {
  const 动作 = String(输入?.动作 || '') as 推荐反馈记录['动作']
  if (!['点击', '采纳', '忽略', '关闭', '曝光'].includes(动作)) {
    return { ok: false, 统计: 计算推荐统计(读取()), message: '反馈动作不合法' }
  }
  const 记录: 推荐反馈记录 = {
    会话id: 安全文本(输入?.会话id, 120),
    建议id: 安全文本(输入?.建议id, 120),
    标题: 安全文本(输入?.标题, 120),
    动作,
    时间: Date.now()
  }
  if (!记录.会话id || !记录.建议id) {
    return { ok: false, 统计: 计算推荐统计(读取()), message: '反馈缺少会话或建议标识' }
  }
  const 全部 = 读取()
  全部.push(记录)
  缓存 = 全部.slice(-最大记录)
  写入(缓存)
  return { ok: true, 统计: 计算推荐统计(缓存), message: `已记录推荐${动作}` }
}

export function 读取推荐统计(): 推荐统计 {
  return 计算推荐统计(读取())
}
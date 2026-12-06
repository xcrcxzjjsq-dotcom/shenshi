import fs from 'node:fs'
import path from 'node:path'
import { 数据目录 } from '../基础/路径'


import {
  生成跟进建议,
  计算推荐统计,
  type 跟进推荐结果,
  type 推荐反馈记录,
  type 推荐反馈输入,
  type 推荐统计
} from '../../共享/跟进推荐'

import { 取能力模块 } from '../内核/能力'
const 消息仓库 = 取能力模块<typeof import('../数据层/消息仓库')>('数据层.消息仓库', '交互')
const { 最近消息 } = 消息仓库
const 任务仓库 = 取能力模块<typeof import('../数据层/任务仓库')>('数据层.任务仓库', '交互')
const { 会话任务列表 } = 任务仓库

const 最大记录 = 5000
let 缓存: 推荐反馈记录[] | null = null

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

/** 读取最近十轮对话与最近任务状态，生成最多三条跟进建议。 */
export function 取跟进推荐(会话id输入: unknown, 刷新轮次?: unknown): 跟进推荐结果 {
  const 会话id = 安全文本(会话id输入, 120)
  if (!会话id) return { 会话id: '', 建议: [], 生成时间: Date.now(), 规则版本: 'rules-1' }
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
  return 生成跟进建议({
    会话id,
    最近消息: 消息.map((项) => ({ role: 项.role, content: 项.content })),
    刷新轮次: Math.max(0, Number(刷新轮次) || 0),
    任务状态
  })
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
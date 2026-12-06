import fs from 'node:fs'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { 广播全部, 频道 } from '../基础/事件总线'
import { 数据目录 } from '../基础/路径'
import { 取能力 } from '../内核/能力'
import { 发送分类通知 } from '../系统通知'
import { 生成任务通知计划, type 任务通知输入 } from '../../共享/任务通知'

// 设置能力经内核派发，调用方 '通知'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '通知')

interface 通知台账 {
  版本: 1
  键: string[]
}

export interface 任务通知结果 {
  ok: boolean
  去重: boolean
  通知键: string
  标题: string
  正文: string
  分类: '信息' | '紧急'
  耗时毫秒: number
  message: string
  时间: number
}

const 最多台账 = 500
const 最近结果数 = 20
let 台账缓存: Set<string> | null = null
let 最近结果: 任务通知结果[] = []

function 台账路径(): string {
  return path.join(数据目录(), '任务', '通知台账.json')
}

function 读取台账(): Set<string> {
  if (台账缓存) return 台账缓存
  const 集合 = new Set<string>()
  try {
    const 原文 = JSON.parse(fs.readFileSync(台账路径(), 'utf-8')) as Partial<通知台账>
    if (Array.isArray(原文.键)) {
      for (const 键 of 原文.键) {
        const 值 = String(键 ?? '').trim()
        if (值) 集合.add(值)
      }
    }
  } catch {
    // 台账不存在或损坏时从空开始；任务本身仍然完整，不因通知台账阻断收尾
  }
  台账缓存 = 集合
  return 集合
}

function 写台账(集合: Set<string>): void {
  try {
    const 目录 = path.dirname(台账路径())
    fs.mkdirSync(目录, { recursive: true })
    const 键 = Array.from(集合).slice(-最多台账)
    const 临时 = `${台账路径()}.tmp`
    fs.writeFileSync(临时, JSON.stringify({ 版本: 1, 键 } satisfies 通知台账, null, 2), 'utf-8')
    fs.renameSync(临时, 台账路径())
  } catch {
    // 磁盘只读或杀毒锁定时不阻断任务收尾；本进程内仍用内存集合去重
  }
}

function 记住(键: string): void {
  const 集合 = 读取台账()
  集合.add(键)
  if (集合.size > 最多台账) {
    const 删除 = Array.from(集合).slice(0, 集合.size - 最多台账)
    for (const 项 of 删除) 集合.delete(项)
  }
  写台账(集合)
}

/** 发送任务终态通知；同步返回，系统通知 show 在同一任务收尾链路内触发。 */
export function 通知任务终态(输入: 任务通知输入): 任务通知结果 {
  const 开始 = performance.now()
  const 计划 = 生成任务通知计划(输入)
  const 台账 = 读取台账()
  if (台账.has(计划.通知键)) {
    const 结果: 任务通知结果 = {
      ok: true,
      去重: true,
      通知键: 计划.通知键,
      标题: 计划.标题,
      正文: 计划.正文,
      分类: 计划.分类,
      耗时毫秒: Math.max(0, performance.now() - 开始),
      message: '同一任务同一终态已通知，跳过重复推送',
      时间: Date.now()
    }
    最近结果.unshift(结果)
    最近结果 = 最近结果.slice(0, 最近结果数)
    return 结果
  }

  // 先记账再发送：即使发送异常，也不会在下一次收尾时重复弹一条。
  记住(计划.通知键)
  const 发送 = 发送分类通知(计划.分类, 计划.标题, 计划.正文)
  const 耗时毫秒 = Math.max(0, performance.now() - 开始)
  const 结果: 任务通知结果 = {
    ok: 发送.ok,
    去重: false,
    通知键: 计划.通知键,
    标题: 计划.标题,
    正文: 计划.正文,
    分类: 计划.分类,
    耗时毫秒,
    message: 发送.message,
    时间: Date.now()
  }
  最近结果.unshift(结果)
  最近结果 = 最近结果.slice(0, 最近结果数)

  try {
    const 设置 = 读取设置()
    if (设置.开放爪.常规.显示通知) {
      广播全部(频道.任务状态, {
        runId: 输入.runId,
        会话标题: 输入.会话标题,
        目标: 输入.目标,
        状态: 输入.状态,
        状态文案: 计划.状态文案,
        摘要: String(输入.摘要 || '').slice(0, 220),
        分类: 计划.分类,
        通知键: 计划.通知键,
        时间: 结果.时间,
        系统通知: 发送.ok
      })
    }
  } catch {
    // 广播失败不影响任务收尾和系统通知
  }
  return 结果
}

/** 诊断/验收用：只读最近通知结果，不修改任何状态。 */
export function 读取任务通知诊断(): 任务通知结果[] {
  return 最近结果.map((项) => ({ ...项 }))
}

export function 重置任务通知内存(): void {
  台账缓存 = null
  最近结果 = []
}

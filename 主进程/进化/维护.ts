/**
 * Agent 维护台的服务端：工单持久化 + 自动巡检。
 *
 * 设计边界：
 * - 只读巡检，不碰用户主目录，不改源码；
 * - 工单按指纹 upsert，人工标记的「已解决 / 已忽略」不会被下一次同步冲掉；
 * - 自动巡检只在主窗口前台启动后运行；自动验证/发布只在用户开启对应开关后由主进程后台执行；
 * - 自动发布必须同时满足：工单绑定了版本、校验的是同一个版本、待确认候选也来自同一个版本；
 * - 通知只报“新出现的高优先级问题”，同一批问题不会反复弹。
 */

import fs from 'node:fs'
import path from 'node:path'
import { Notification } from 'electron'
import { 广播, 频道 } from '../基础/事件总线'
import { 进化目录, 读进化JSON, 写进化JSON } from './数据'
import { 执行巡检, 读取巡检进度, 请求取消巡检 } from './巡检'
import {
  默认维护自动设置,
  规范维护自动设置,
  规范维护状态,
  是活动维护工单,
  是合法维护跳转,
  候选属于维护版本,
  追加维护处理记录
} from '../../共享/维护规则'
import type {
  维护工单,
  维护工单输入,
  维护工单同步结果,
  维护工单状态,
  维护工单记录,
  维护工单验证,
  维护自动设置,
  维护自动状态,
  发布状态
} from '../../共享/类型'
import type { 巡检结果, 巡检项 } from '../../共享/巡检'

const 工单文件名 = '工单.json'
const 自动文件名 = '自动巡检.json'
const 设置文件名 = '维护设置.json'
const 工单上限 = 160
const 同步上限 = 80
const 复发间隔毫秒 = 24 * 60 * 60 * 1000

interface 工单库文件 {
  版本: 1
  工单: 维护工单[]
}

interface 自动文件 {
  版本: 1
  上次巡检: number
  下次巡检: number
  上次耗时毫秒: number
  最近新增: number
  最近严重: number
  上次错误?: string
}

let 自动定时: ReturnType<typeof setTimeout> | null = null
let 自动运行中 = false
let 自动推进定时: ReturnType<typeof setTimeout> | null = null
let 自动推进中 = false
const 后台校验中 = new Set<string>()
const 自动推进间隔毫秒 = 15_000
let 巡检运行中 = false
let 当前巡检来源: '自动' | '手动' | '' = ''

function 工单文件(): string {
  return path.join(进化目录('维护'), 工单文件名)
}

function 自动文件路径(): string {
  return path.join(进化目录('维护'), 自动文件名)
}

function 设置文件路径(): string {
  return path.join(进化目录('维护'), 设置文件名)
}

function 读取设置(): 维护自动设置 {
  return 规范维护自动设置(读进化JSON<维护自动设置>(设置文件路径()))
}

function 保存设置(设置: 维护自动设置): 维护自动设置 {
  const 规范 = 规范维护自动设置(设置)
  写进化JSON(设置文件路径(), 规范)
  return 规范
}

function 文本(值: unknown, 上限: number): string {
  return String(值 ?? '').replace(/\r\n/g, '\n').trim().slice(0, 上限)
}

function 有效来源(值: unknown): 维护工单['来源'] {
  return 值 === '巡检' || 值 === '失败运行' || 值 === '进化议题' || 值 === '发布' || 值 === '用户'
    ? 值
    : '巡检'
}

function 有效严重度(值: unknown): 维护工单['严重度'] {
  return 值 === '高' || 值 === '中' || 值 === '低' ? 值 : '中'
}

function 有效状态(值: unknown): 维护工单状态 {
  return 规范维护状态(值)
}

function 严重次序(值: 维护工单['严重度']): number {
  return 值 === '高' ? 0 : 值 === '中' ? 1 : 2
}

function 状态次序(值: 维护工单状态): number {
  if (值 === '待处理') return 0
  if (值 === '分析中') return 1
  if (值 === '待验证') return 2
  if (值 === '待发布') return 3
  if (值 === '已解决') return 4
  return 5
}

function 规整输入(值: unknown): 维护工单输入 | null {
  if (!值 || typeof 值 !== 'object') return null
  const 原 = 值 as Partial<维护工单输入>
  const 标题 = 文本(原.标题, 120)
  if (!标题) return null
  const 指纹 = 文本(原.指纹, 240) || `${有效来源(原.来源)}|${标题}`
  return {
    指纹,
    标题,
    摘要: 文本(原.摘要, 600) || 标题,
    来源: 有效来源(原.来源),
    严重度: 有效严重度(原.严重度),
    关联id: 文本(原.关联id, 160) || undefined,
    证据: 文本(原.证据, 1200) || undefined,
    建议: 文本(原.建议, 600) || undefined,
    版本id: 文本(原.版本id, 120) || undefined
  }
}

function 规整记录(值: unknown): 维护工单记录[] | undefined {
  if (!Array.isArray(值)) return undefined
  const 列表 = 值
    .filter((项): 项 is 维护工单记录 => Boolean(项 && typeof 项 === 'object'))
    .map((项) => ({
      时间: Number(项.时间) || Date.now(),
      动作: 文本(项.动作, 40),
      说明: 文本(项.说明, 300) || undefined
    }))
    .filter((项) => Boolean(项.动作))
  return 列表.length ? 列表.slice(-20) : undefined
}

function 规整验证(值: unknown): 维护工单验证 | undefined {
  if (!值 || typeof 值 !== 'object') return undefined
  const 原 = 值 as Partial<维护工单验证>
  const 摘要 = 文本(原.摘要, 1000)
  if (!摘要) return undefined
  return {
    通过: 原.通过 === true,
    时间: Number(原.时间) || Date.now(),
    摘要,
    版本id: 文本(原.版本id, 120) || undefined,
    发布候选id: 文本(原.发布候选id, 120) || undefined,
    发布候选版本: 文本(原.发布候选版本, 80) || undefined
  }
}

function 读取库(): 维护工单[] {
  const 文件 = 工单文件()
  const 值 = 读进化JSON<工单库文件 | 维护工单[]>(文件)
  const 列表 = Array.isArray(值) ? 值 : Array.isArray(值?.工单) ? 值.工单 : []
  return 列表
    .filter((项): 项 is 维护工单 => Boolean(项 && typeof 项 === 'object' && 项.id && 项.指纹))
    .map((项) => ({
      ...项,
      标题: 文本(项.标题, 120),
      摘要: 文本(项.摘要, 600),
      来源: 有效来源(项.来源),
      严重度: 有效严重度(项.严重度),
      状态: 有效状态(项.状态),
      说明: 文本(项.说明, 800) || undefined,
      版本id: 文本(项.版本id, 120) || undefined,
      处理记录: 规整记录(项.处理记录),
      验证: 规整验证(项.验证)
    }))
}

function 排序(列表: 维护工单[]): 维护工单[] {
  return [...列表].sort((甲, 乙) => {
    const 活甲 = 甲.状态 === '已解决' || 甲.状态 === '已忽略' ? 1 : 0
    const 活乙 = 乙.状态 === '已解决' || 乙.状态 === '已忽略' ? 1 : 0
    return (
      活甲 - 活乙 ||
      严重次序(甲.严重度) - 严重次序(乙.严重度) ||
      状态次序(甲.状态) - 状态次序(乙.状态) ||
      乙.更新时间 - 甲.更新时间 ||
      乙.最近出现 - 甲.最近出现
    )
  })
}

function 保存库(列表: 维护工单[]): void {
  写进化JSON(工单文件(), { 版本: 1, 工单: 排序(列表).slice(0, 工单上限) } satisfies 工单库文件)
}

/** 读取维护工单；只读文件，不触发巡检 */
export function 读取维护工单(): 维护工单[] {
  return 排序(读取库()).slice(0, 工单上限)
}

/**
 * 把当前快照里的问题同步进工单库。
 *
 * 同一指纹只保留一条：活动工单更新摘要和最近出现时间；关闭的工单不因普通同步复活，
 * 只有巡检来源的问题在隔了 24 小时仍出现时才重新打开，用来发现“修完又复发”。
 */
export function 同步维护工单(条目: unknown): 维护工单同步结果 {
  const 输入们 = (Array.isArray(条目) ? 条目 : [])
    .slice(0, 同步上限)
    .map(规整输入)
    .filter((项): 项 is 维护工单输入 => Boolean(项))
  const 现有 = 读取库()
  const 按指纹 = new Map(现有.map((项) => [项.指纹, 项]))
  const 现在 = Date.now()
  let 新增 = 0
  let 更新 = 0
  let 有变化 = false
  for (const 输入 of 输入们) {
    const 旧 = 按指纹.get(输入.指纹)
    if (!旧) {
      const 工单: 维护工单 = {
        ...输入,
        id: `wo_${现在.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        状态: '待处理',
        创建时间: 现在,
        更新时间: 现在,
        最近出现: 现在,
        处理记录: [{ 时间: 现在, 动作: '创建', 说明: '由维护台同步生成' }]
      }
      现有.push(工单)
      按指纹.set(工单.指纹, 工单)
      新增 += 1
      有变化 = true
      continue
    }
    const 已关闭 = 旧.状态 === '已解决' || 旧.状态 === '已忽略'
    const 可复发 = 输入.来源 === '巡检' && 已关闭 && 现在 - 旧.最近出现 >= 复发间隔毫秒
    const 内容相同 =
      旧.标题 === 输入.标题 &&
      旧.摘要 === 输入.摘要 &&
      旧.来源 === 输入.来源 &&
      旧.严重度 === 输入.严重度 &&
      旧.关联id === 输入.关联id &&
      旧.证据 === 输入.证据 &&
      旧.建议 === 输入.建议 &&
      (!输入.版本id || 旧.版本id === 输入.版本id)
    // 页面每 60 秒同步一次；内容没变时不刷新更新时间、不落盘，避免无意义的磁盘写。
    if (内容相同 && !可复发) continue
    旧.标题 = 输入.标题
    旧.摘要 = 输入.摘要
    旧.来源 = 输入.来源
    旧.严重度 = 输入.严重度
    旧.关联id = 输入.关联id
    旧.证据 = 输入.证据
    旧.建议 = 输入.建议
    if (输入.版本id) 旧.版本id = 输入.版本id
    // 已关闭的工单不被每次页面刷新推后“最近出现”，否则永远等不到 24 小时复发窗口。
    if (!已关闭 || 可复发) 旧.最近出现 = 现在
    旧.更新时间 = 现在
    if (可复发) 旧.状态 = '待处理'
    更新 += 1
    有变化 = true
  }
  if (有变化) 保存库(现有)
  return { 新增, 更新, 工单: 读取维护工单() }
}

/** 用户/Agen 手动推进工单状态；不改标题和证据 */
export function 更新维护工单(
  id: string,
  状态: unknown,
  说明?: unknown,
  验证?: unknown,
  版本id?: unknown
): 维护工单 | null {
  const 目标 = 文本(id, 120)
  if (!目标) return null
  const 列表 = 读取库()
  const 项 = 列表.find((工单) => 工单.id === 目标)
  if (!项) return null
  const 新状态 = 有效状态(状态)
  const 旧状态 = 项.状态
  // 状态机只拒绝会丢失验收信息的倒跳；同状态更新说明和验证仍然允许。
  if (!是合法维护跳转(旧状态, 新状态)) {
    throw new Error(`不允许把工单从「${旧状态}」直接改为「${新状态}」；请先退回「待处理」再重新推进`)
  }
  const 说明文 = 文本(说明, 800) || undefined
  const 验证值 = 规整验证(验证)
  const 版本文 = 文本(版本id, 120) || undefined
  const 状态变了 = 旧状态 !== 新状态
  项.状态 = 新状态
  if (说明文) 项.说明 = 说明文
  if (版本文) 项.版本id = 版本文
  if (验证值) 项.验证 = 验证值
  if (状态变了) {
    项.处理记录 = 追加维护处理记录(项.处理记录, `状态：${旧状态} → ${新状态}`, 说明文)
  } else if (说明文 || 验证值 || 版本文) {
    项.处理记录 = 追加维护处理记录(
      项.处理记录,
      验证值 ? '独立验证' : 版本文 ? '绑定改造版本' : '处理说明',
      说明文 || 验证值?.摘要 || (版本文 ? `版本 ${版本文}` : undefined)
    )
  }
  if (!项.处理记录?.length) {
    项.处理记录 = [{ 时间: Date.now(), 动作: '备注', 说明: 说明文 }]
  }
  项.更新时间 = Date.now()
  保存库(列表)
  return 项
}

function 巡检项转工单(项: 巡检项): 维护工单输入 | null {
  if (项.严重度 === '低') return null
  return {
    指纹: `巡检:${项.指纹 || 项.id}`,
    标题: `[${项.严重度}] ${项.类别}：${文本(项.摘要, 60)}`,
    摘要: 项.摘要,
    来源: '巡检',
    严重度: 项.严重度,
    关联id: 项.id,
    证据: `${项.文件}${项.行号 ? `:${项.行号}` : ''}`,
    建议: '先只读核实；需要改代码时走隔离副本、构建和回滚验证。'
  }
}

/** 自动和手动巡检共用：把巡检结果并入工单库，返回新增数量 */
export function 同步巡检工单(结果: 巡检结果): { 新增: number; 更新: number; 新增严重: number } {
  const 条目 = (结果.项 || []).map(巡检项转工单).filter((项): 项 is 维护工单输入 => Boolean(项))
  const 前严重 = 读取库().filter(
    (项) => 项.严重度 === '高' && 项.状态 !== '已解决' && 项.状态 !== '已忽略'
  ).length
  const 结果同步 = 同步维护工单(条目)
  const 后严重 = 读取库().filter(
    (项) => 项.严重度 === '高' && 项.状态 !== '已解决' && 项.状态 !== '已忽略'
  ).length
  return { 新增: 结果同步.新增, 更新: 结果同步.更新, 新增严重: Math.max(0, 后严重 - 前严重) }
}

function 读取自动文件(): 自动文件 {
  const 值 = 读进化JSON<自动文件>(自动文件路径())
  return {
    版本: 1,
    上次巡检: Number(值?.上次巡检) || 0,
    下次巡检: Number(值?.下次巡检) || 0,
    上次耗时毫秒: Number(值?.上次耗时毫秒) || 0,
    最近新增: Number(值?.最近新增) || 0,
    最近严重: Number(值?.最近严重) || 0,
    上次错误: 文本(值?.上次错误, 800) || undefined
  }
}

function 保存自动文件(值: 自动文件): void {
  fs.mkdirSync(path.dirname(自动文件路径()), { recursive: true })
  写进化JSON(自动文件路径(), 值)
}

/** UI 读取自动巡检状态；没有跑过时也返回可展示的默认值 */
export function 读取维护自动状态(): 维护自动状态 {
  const 值 = 读取自动文件()
  const 设置 = 读取设置()
  const 活动 = 读取维护工单().filter(是活动维护工单)
  const 高优先 = 活动.filter((项) => 项.严重度 === '高').length
  const 进度 = 读取巡检进度()
  const 自动说明 = 设置.自动验证
    ? 设置.自动发布
      ? '自动验证与自动发布已在后台开启，发布前会核对工单绑定版本和候选版本。'
      : '自动验证已在后台开启，验证通过后不自动发布。'
    : '自动验证未开启，可由你手动运行验证。'
  return {
    启用: 设置.启用,
    上次巡检: 值.上次巡检,
    下次巡检: 值.下次巡检,
    上次耗时毫秒: 值.上次耗时毫秒,
    最近新增: 值.最近新增,
    最近严重: 值.最近严重,
    上次错误: 值.上次错误,
    设置,
    运行中: 巡检运行中 || 进度.运行中,
    当前来源: 当前巡检来源,
    进度: 进度.运行中 ? { 已扫描: 进度.已扫描, 总数: 进度.总数 } : undefined,
    说明: `${值.上次巡检
      ? `每 ${设置.间隔小时} 小时自动只读巡检一次；当前有 ${活动.length} 项待处理，其中 ${高优先} 项高优先级。${设置.启用 ? '' : '自动巡检已暂停。'}`
      : 设置.启用
        ? '主窗口启动后会自动做一次只读巡检，之后按设置周期运行。'
        : '自动巡检已暂停；仍可手动体检。'}${自动说明}`
  }
}

export function 读取维护设置(): 维护自动设置 {
  return 读取设置()
}

/** 保存调度设置并立即重排计时器；关闭时只停自动，不影响手动体检 */
export function 保存维护设置(输入: unknown): 维护自动设置 {
  const 设置 = 保存设置(规范维护自动设置(输入))
  if (自动定时) {
    clearTimeout(自动定时)
    自动定时 = null
  }
  if (设置.启用) {
    const 延迟 = 设置.首次延迟秒 * 1000
    更新自动状态({ 下次巡检: Date.now() + 延迟 })
    安排下一次(延迟)
  } else {
    更新自动状态({ 下次巡检: 0 })
  }
  if (!设置.自动验证 && 自动推进定时) {
    clearTimeout(自动推进定时)
    自动推进定时 = null
  } else if (设置.自动验证) {
    启动维护自动推进()
  }
  return 设置
}

/** 手动/自动共用的巡检入口；同一时间只允许一轮，取消只对当前轮生效 */
export async function 执行维护巡检(
  选项: { 跑测试?: boolean; 根?: string },
  来源: '自动' | '手动'
): Promise<{ 结果: 巡检结果; 同步: { 新增: number; 更新: number; 新增严重: number } }> {
  if (巡检运行中) throw new Error(当前巡检来源 === '自动' ? '自动巡检正在进行，请稍后再试' : '已有巡检正在进行，请稍后再试')
  巡检运行中 = true
  当前巡检来源 = 来源
  try {
    const 结果 = await 执行巡检(选项)
    const 同步 = 同步巡检工单(结果)
    return { 结果, 同步 }
  } finally {
    巡检运行中 = false
    当前巡检来源 = ''
  }
}

export function 取消维护巡检(): boolean {
  return 请求取消巡检()
}


function 发通知(标题: string, 正文: string): void {
  try {
    if (!Notification.isSupported()) return
    new Notification({ title: 标题, body: 正文, silent: true }).show()
  } catch {
    // 通知失败不影响巡检和工单落盘
  }
}

function 更新自动状态(补丁: Partial<自动文件>): void {
  const 旧 = 读取自动文件()
  保存自动文件({ ...旧, ...补丁, 版本: 1 })
}

function 错误文(错: unknown): string {
  return String(错 instanceof Error ? 错.message : 错 || '自动巡检失败').slice(0, 800)
}

async function 自动巡检一次(): Promise<void> {
  if (自动运行中) return
  自动运行中 = true
  const 开始 = Date.now()
  try {
    const { 结果, 同步 } = await 执行维护巡检({ 跑测试: false }, '自动')
    const 严重 = 读取维护工单().filter((项) => 项.严重度 === '高' && 是活动维护工单(项)).length
    const 最新设置 = 读取设置()
    const 下次 = 最新设置.启用 ? Date.now() + 最新设置.间隔小时 * 60 * 60 * 1000 : 0
    保存自动文件({
      版本: 1,
      上次巡检: Date.now(),
      下次巡检: 下次,
      上次耗时毫秒: 结果.耗时毫秒 || Date.now() - 开始,
      最近新增: 同步.新增,
      最近严重: 严重,
      上次错误: undefined
    })
    if (同步.新增严重 > 0) {
      const 重点 = 读取维护工单()
        .filter((项) => 项.严重度 === '高' && 项.状态 === '待处理')
        .slice(0, 2)
        .map((项) => 项.标题)
        .join('；')
      发通知('Agent 维护官：发现需要处理的问题', `${同步.新增严重} 项高优先级问题${重点 ? `：${重点}` : ''}。点开维护台查看。`)
    }
    try {
      广播(频道.维护更新, { 时间: Date.now(), 新增: 同步.新增, 严重 })
    } catch {
      // 广播失败不影响结果
    }
  } catch (错) {
    // 手动体检正在进行时，自动巡检让路，不把它记成“自动巡检失败”。
    if (巡检运行中) {
      const 让路设置 = 读取设置()
      更新自动状态({ 下次巡检: 让路设置.启用 ? Date.now() + 让路设置.间隔小时 * 60 * 60 * 1000 : 0 })
      return
    }
    const 消息 = 错误文(错)
    const 失败设置 = 读取设置()
    const 下次 = 失败设置.启用 ? Date.now() + 失败设置.间隔小时 * 60 * 60 * 1000 : 0
    if (消息.includes('巡检已取消')) {
      更新自动状态({ 下次巡检: 下次 })
      return
    }
    更新自动状态({ 下次巡检: 下次, 上次错误: 消息 })
    try {
      广播(频道.维护更新, { 时间: Date.now(), 新增: 0, 严重: 0, 错误: 消息 })
    } catch {
      // 忽略广播失败
    }
  } finally {
    自动运行中 = false
  }
}

/**
 * 主进程后台推进「待验证」工单，不依赖 Agent 页面是否打开。
 *
 * 这是维护官闭环里最后一段：用户开启自动验证后，主进程自己拿工单绑定的版本跑校验；
 * 自动发布再额外检查待确认候选是否来自同一个版本，避免发布到别的改动。
 */
async function 自动推进一次(): Promise<void> {
  if (自动推进中) return
  const 设置 = 读取设置()
  if (!设置.自动验证) return
  自动推进中 = true
  try {
    const 待验证 = 读取维护工单()
      .filter((项) => 项.状态 === '待验证' && Boolean(项.版本id))
      .sort((甲, 乙) => 甲.更新时间 - 乙.更新时间)
    for (const 项 of 待验证) {
      if (!读取设置().自动验证) break
      const 版本id = String(项.版本id || '')
      if (!版本id || 后台校验中.has(版本id)) continue
      const { 校验改造版本 } = await import('../自改造/版本库')
      const 校验任务 = 校验改造版本(版本id)
      后台校验中.add(版本id)
      void 校验任务.catch(() => undefined).finally(() => 后台校验中.delete(版本id))
      let 超时计时: ReturnType<typeof setTimeout> | 0 = 0
      let 结果: { ok: boolean; message: string }
      try {
        结果 = await Promise.race([
          校验任务,
          new Promise<never>((_, 拒绝) => {
            超时计时 = setTimeout(
              () => 拒绝(new Error('后台独立验证超过 15 分钟未返回，已停止等待；构建可能仍在运行。')),
              15 * 60 * 1000
            )
          })
        ])
      } catch (错误) {
        结果 = { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误 || '独立验证失败') }
      } finally {
        if (超时计时) clearTimeout(超时计时)
      }

      const 验证: 维护工单验证 = {
        通过: Boolean(结果.ok),
        时间: Date.now(),
        摘要: String(结果.message || (结果.ok ? '类型检查、构建与单测通过' : '验证未通过')).slice(0, 1000),
        版本id
      }
      let 发布成功 = true
      let 发布说明 = ''
      if (结果.ok && 设置.自动发布) {
        发布成功 = false
        try {
          const { 执行发布动作 } = await import('../发布/发布')
          const 发布状态 = (await 执行发布动作({ 动作: '状态' })) as 发布状态
          const 待确认 = 发布状态?.待确认
          if (!待确认) {
            发布说明 = '验证通过，但没有待确认的发布候选，未自动发布'
          } else if (!候选属于维护版本(版本id, 待确认)) {
            发布说明 = '验证通过，但待确认候选不是本工单版本，未自动发布'
          } else {
            验证.发布候选id = 待确认.id
            验证.发布候选版本 = 待确认.版本
            const 最新 = (await 执行发布动作({ 动作: '状态' })) as 发布状态
            if (最新?.待确认?.id !== 待确认.id || !候选属于维护版本(版本id, 最新?.待确认)) {
              发布说明 = '验证通过，但发布候选已被替换，未自动发布'
            } else {
              const 发布 = (await 执行发布动作({ 动作: '应用', id: 待确认.id })) as {
                ok?: boolean
                message?: string
              }
              发布成功 = Boolean(发布?.ok)
              发布说明 = 发布?.message || (发布成功 ? '验证通过，已自动发布' : '自动发布失败')
            }
          }
        } catch (错误) {
          发布说明 = `验证通过，但自动发布出错：${错误 instanceof Error ? 错误.message : String(错误)}`
        }
      }

      const 应解决 = Boolean(结果.ok) && (!设置.自动发布 || 发布成功)
      const 说明 = 结果.ok
        ? 应解决
          ? `独立验证通过${发布说明 ? `；${发布说明}` : ''}`
          : `独立验证通过，但未发布；${发布说明 || '自动发布未完成'}`
        : '独立验证失败，已退回待处理'
      try {
        更新维护工单(项.id, 应解决 ? '已解决' : '待处理', 说明, 验证, 版本id)
      } catch (错误) {
        // 工单状态已被用户手动改走时不要覆盖，留到下一轮再判断。
        if (!String(错误 instanceof Error ? 错误.message : 错误).includes('不允许把工单')) throw 错误
      }
      try {
        广播(频道.维护更新, {
          时间: Date.now(),
          新增: 0,
          严重: 读取维护工单().filter((工单) => 工单.严重度 === '高' && 是活动维护工单(工单)).length
        })
      } catch {
        // 广播失败不影响结果
      }
    }
  } finally {
    自动推进中 = false
  }
}

function 安排自动推进(): void {
  if (自动推进定时) clearTimeout(自动推进定时)
  自动推进定时 = setTimeout(() => {
    自动推进定时 = null
    void 自动推进一次().finally(() => {
      if (读取设置().自动验证) 安排自动推进()
    })
  }, 自动推进间隔毫秒)
  ;(自动推进定时 as unknown as { unref?: () => void }).unref?.()
}

/** 主窗口就绪后调用；只有开启自动验证才需要后台推进，重复调用是幂等的 */
export function 启动维护自动推进(): void {
  if (自动推进定时) return
  if (!读取设置().自动验证) return
  安排自动推进()
}

function 安排下一次(延迟: number): void {
  if (自动定时) clearTimeout(自动定时)
  自动定时 = setTimeout(() => {
    自动定时 = null
    void 自动巡检一次().finally(() => {
      const 最新 = 读取设置()
      if (最新.启用) 安排下一次(最新.间隔小时 * 60 * 60 * 1000)
    })
  }, Math.max(5_000, 延迟))
  ;(自动定时 as unknown as { unref?: () => void }).unref?.()
}

/** 主窗口前台就绪后调用；重复调用是幂等的 */
export function 启动自动巡检(): void {
  if (自动定时 || 自动运行中) return
  const 设置 = 读取设置()
  if (!设置.启用) return
  const 自动 = 读取自动文件()
  const 现在 = Date.now()
  const 延迟 = 自动.下次巡检 > 现在 ? Math.min(自动.下次巡检 - 现在, 设置.间隔小时 * 3600_000) : 设置.首次延迟秒 * 1000
  if (!自动.下次巡检) 更新自动状态({ 下次巡检: 现在 + 延迟 })
  安排下一次(延迟)
}

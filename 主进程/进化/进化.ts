import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { app } from 'electron'
import type {
  应用设置,
  改造版本,
  进化候选,
  进化闭环结果,
  进化基因,
  进化基因看板,
  进化记忆块,
  进化目标记录,
  进化排行榜,
  进化设置,
  进化世界模型经验,
  进化世界模型推演,
  进化状态,
  进化实验基线,
  进化源码副本状态,
  进化验证结果,
  进化进化场结果,
  进化议题,
  发布效果,
  操作结果
} from '../../共享/类型'
import { 默认进化设置 } from '../../共享/类型'
import { 取能力, 取能力模块 } from '../内核/能力'
import { 追加进化审计 } from './审计'
import { 执行进化闭环 } from './闭环'
import { 清理进化测试数据 } from './清理'
import { 获取租约, 释放租约 } from './租约'
import { 生成候选种群, 生成进化候选 } from './候选'
import { 读进化JSON, 读进化JSON目录, 数进化目录, 数进化文件, 进化目录, 写进化JSON } from './数据'
import { 执行进化场, 最近进化场 } from './进化场'
import { 执行议题动作 } from './议题'
import { 生成自适应课程, 列出进化自博弈, 读取自博弈排行榜 } from './自博弈'
import { 计算源码副本差异, 重建源码副本, 回写源码副本, 确保源码副本, 确保源码副本最新, 读取源码副本状态 } from './源码副本'
import { 运行验证门 } from './验证'
import { 推演进化改动 } from './世界模型'

/** 只读缓存：最近一次闭环结果落在数据根，页面刷新后还能看到 */
function 状态文件(): string {
  return path.join(进化目录(), '状态.json')
}

function 读取进化设置(): 进化设置 {
  try {
    const 设置 = 取能力<() => 应用设置>('数据层.读取设置', '进化')()
    return { ...默认进化设置, ...(设置.进化 || {}) }
  } catch {
    return { ...默认进化设置 }
  }
}

/** 世界模型只读经验库：最近已发布基因、候选与蒸馏策略；不加载大模型、不写盘 */
export function 收集世界模型经验(): 进化世界模型经验 {
  const 基因 = 读进化JSON目录<进化基因>(进化目录('基因'))
    .sort((甲, 乙) => 乙.创建时间 - 甲.创建时间)
    .slice(0, 20)
  const 候选 = 读进化JSON目录<进化候选>(进化目录('候选')).slice(-20)
  let 策略片段: 进化世界模型经验['策略片段'] = []
  try {
    const 基因库 = 取能力<(输入: { 动作: '策略' }) => { 策略: 进化世界模型经验['策略片段'] }>(
      '进化.基因库',
      '进化'
    )
    const 结果 = 基因库({ 动作: '策略' })
    策略片段 = Array.isArray(结果?.策略) ? 结果.策略 : []
  } catch {
    策略片段 = []
  }
  return {
    已发布: 基因.map((项) => ({ 标题: 项.标题, 摘要: 项.摘要, 创建时间: 项.创建时间 })),
    最近候选: 候选.map((项) => ({ 标题: 项.标题, 目标路径: 项.目标路径, 层级: 项.层级 })),
    策略片段,
    最近发布效果:
      读进化JSON<发布效果>(path.join(进化目录('发布', '效果'), '最近效果.json')) || undefined
  }
}

function 读源码差异(): { 文件: number; 新增行: number; 删除行: number } | undefined {
  const 副本 = 计算源码副本差异()
  if (副本) return 副本
  try {
    const 版本库 = 取能力模块<{ 源码根目录(): string }>('自改造.版本库', '进化')
    const 根 = 版本库.源码根目录()
    if (!根 || 根.includes('app.asar')) return undefined
    const 输出 = execFileSync('git', ['diff', '--numstat', '--'], {
      cwd: 根,
      encoding: 'utf8',
      timeout: 15_000,
      windowsHide: true
    })
    let 文件 = 0
    let 新增行 = 0
    let 删除行 = 0
    for (const 行 of 输出.split(/\r?\n/)) {
      const 段 = 行.split('\t')
      if (段.length < 3) continue
      const 增 = Number(段[0])
      const 删 = Number(段[1])
      if (!Number.isFinite(增) || !Number.isFinite(删)) continue
      文件 += 1
      新增行 += 增
      删除行 += 删
    }
    return { 文件, 新增行, 删除行 }
  } catch {
    return undefined
  }
}

let 已尝试引导 = false

function 引导源码副本(): void {
  if (已尝试引导) return
  已尝试引导 = true
  try {
    确保源码副本()
  } catch {
    // 状态查询不能因为副本引导失败而整体失败；闭环入口会给出明确错误
  }
}

/** 状态聚合：只读计数，不启动闭环、不写审计 */
export function 收集进化状态(): 进化状态 {
  const 设置 = 读取进化设置()
  引导源码副本()
  let 快照数 = 0
  try {
    快照数 = 取能力模块<{ 列出改造版本(): 改造版本[] }>('自改造.版本库', '进化').列出改造版本().length
  } catch {
    快照数 = 0
  }
  const 记忆链 = path.join(进化目录('记忆链'), '链.ndjson')
  let 记忆链长度 = 0
  try {
    记忆链长度 = fs.readFileSync(记忆链, 'utf8').split('\n').filter(Boolean).length
  } catch {
    记忆链长度 = 0
  }
  let 基因看板: 进化基因看板 | undefined
  try {
    const 基因库 = 取能力<(输入: { 动作: '看板' }) => 进化基因看板>('进化.基因库', '进化')
    基因看板 = 基因库({ 动作: '看板' })
  } catch {
    基因看板 = undefined
  }
  let 策略片段数 = 0
  try {
    策略片段数 = 读进化JSON目录(进化目录('策略')).length
  } catch {
    策略片段数 = 0
  }
  const 最近闭环 = 读进化JSON<进化闭环结果>(状态文件()) || undefined
  const 排行榜 = 读取自博弈排行榜()
  return {
    启用: 设置.启用,
    数据目录: 进化目录(),
    版本: app.getVersion(),
    快照数,
    候选数: 数进化文件(进化目录('候选')),
    工具数: 数进化目录(进化目录('工具')),
    基因数: 数进化文件(进化目录('基因'), '.json'),
    记忆链长度,
    自博弈数: 列出进化自博弈().length,
    策略片段数,
    最近闭环,
    源码副本: 读取源码副本状态(),
    基因看板,
    排行榜,
    最近进化场: 最近进化场(),
    最近目标: 读进化JSON目录<进化目标记录>(进化目录('目标')).sort((甲, 乙) => 乙.创建时间 - 甲.创建时间)[0],
    最近发布效果: 读进化JSON<发布效果>(path.join(进化目录('发布', '效果'), '最近效果.json')) || undefined
  }
}

function 写最近闭环(结果: 进化闭环结果): void {
  写进化JSON(状态文件(), { ...结果, 更新时间: Date.now() })
}

function 安全目标路径(值: string): string {
  const 路径 = String(值 || '').replace(/\\/g, '/').replace(/^\.\//, '').trim()
  if (!路径 || 路径.startsWith('/') || /^[a-zA-Z]:/.test(路径)) throw new Error('候选目标路径不是安全相对路径')
  if (路径.split('/').some((段) => !段 || 段 === '..' || 段 === '.')) throw new Error('候选目标路径包含越界段')
  if (/[<>:"|?*\u0000-\u001f]/.test(路径) || 路径.split('/').some((段) => /[. ]$/.test(段))) {
    throw new Error('候选目标路径包含非法字符')
  }
  return 路径
}

function 写候选到源码根(候选: 进化候选, 源码根: string): void {
  const 相对 = 安全目标路径(候选.目标路径)
  const 根 = path.resolve(源码根)
  const 目标 = path.resolve(根, 相对)
  if (目标 !== 根 && !目标.startsWith(`${根}${path.sep}`)) throw new Error('候选目标路径越出源码根')
  fs.mkdirSync(path.dirname(目标), { recursive: true })
  const 临时 = `${目标}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(临时, String(候选.源码 || ''), 'utf8')
  fs.renameSync(临时, 目标)
}

/** 从议题引用运行里提取失败步骤原文，供候选生成判断真实根因；只读、最多 6 条运行。 */
function 议题失败线索(议题: 进化议题): string {
  const 块: string[] = []
  for (const 依据 of (Array.isArray(议题?.依据) ? 议题.依据 : []).slice(0, 6)) {
    const id = String(依据?.引用id || '').trim()
    if (!id) continue
    try {
      const 任务仓库 = 取能力模块<typeof import('../数据层/任务仓库')>('数据层.任务仓库', '进化')
      const 任务 = 任务仓库.取任务(id)
      if (!任务) continue
      const 失败步骤 = (任务.steps || [])
        .filter((步) => ['失败', '已失败', 'error'].includes(String(步.status || '').trim()))
        // 拒绝说明沙箱/用户没放行，不是可修的代码缺陷，别喂给候选生成
        .filter((步) => !(步 as { 拒绝?: boolean }).拒绝)
        .filter((步) => String(步.error || 步.result || '').trim())
        .slice(0, 3)
      if (!失败步骤.length) continue
      块.push(
        `任务 ${任务.id} / ${依据.标题 || 任务.conversationTitle || '未命名'}：\n` +
          失败步骤
            .map((步) => `- ${步.tool || '步骤'}：${String(步.error || 步.result || '').trim().slice(0, 800)}`)
            .join('\n')
      )
    } catch {
      // 单条运行读不到时继续用议题摘要，不因证据缺失阻断目标
    }
  }
  return 块.join('\n\n').slice(0, 4000)
}

async function 跑一条闭环(输入: {
  候选?: 进化候选
  失败轨迹: string
  目标?: string
  严格: boolean
  回写: boolean
  源码根: string
}): Promise<进化闭环结果> {
  const 版本库 = 取能力模块<{
    创建改造版本(原因: string, 源码根?: string): 改造版本
    回滚改造版本(id: string, 原因?: string, 源码根?: string): { ok: boolean; message: string }
  }>('自改造.版本库', '进化')
  const 世界模型经验 = 收集世界模型经验()
  const 候选 = 输入.候选 || 生成进化候选({ 失败轨迹: 输入.失败轨迹, 目标: 输入.目标, 源码根: 输入.源码根 })
  const 基因库 = 取能力<(
    输入:
      | { 动作: '发布'; 候选: 进化候选; 验证: 进化验证结果; 快照id: string }
      | { 动作: '采纳'; id: string }
      | { 动作: '维护' }
  ) => Promise<{ 基因: 进化基因; 记忆: 进化记忆块 }> | { 基因: 进化基因; 记忆: 进化记忆块 }>(
    '进化.基因库',
    '进化'
  )

  const 结果 = await 执行进化闭环(
    {
      失败轨迹: 输入.失败轨迹,
      严格: 输入.严格,
      候选,
      源码根: 输入.源码根,
      回写: 输入.回写
    },
    {
      创建快照: async (原因) => {
        const 版本 = 版本库.创建改造版本(原因, 输入.源码根)
        return { id: 版本.id }
      },
      回滚: async (id, 原因) => 版本库.回滚改造版本(id, 原因, 输入.源码根),
      生成候选: (失败轨迹) => 候选 || 生成进化候选({ 失败轨迹, 目标: 输入.目标, 源码根: 输入.源码根 }),
      评估风险: (候选) => 推演进化改动(候选, 世界模型经验),
      应用候选: (候选) => 写候选到源码根(候选, 输入.源码根),
      验证: (候选, 快照id, 本次严格) =>
        取能力<(输入: { 候选: 进化候选; 快照id: string; 严格?: boolean; 源码根?: string }) => Promise<进化验证结果>>(
          '进化.验证',
          '进化'
        )({ 候选, 快照id, 严格: 本次严格, 源码根: 输入.源码根 }),
      保存候选: (候选) => {
        写进化JSON(path.join(进化目录('候选'), `${候选.id}.json`), candidateWithActive(候选))
      },
      发布基因: async (候选, 验证结果, 快照id) => {
        const 发布 = (await 基因库({ 动作: '发布', 候选, 验证: 验证结果, 快照id })) as {
          基因: 进化基因
          记忆: 进化记忆块
        }
        try {
          基因库({ 动作: '采纳', id: 发布.基因.id })
          基因库({ 动作: '维护' })
        } catch {
          // 采纳/维护记账失败不影响闭环；页面会显示基因未采纳
        }
        return { 基因id: 发布.基因.id, 记忆哈希: 发布.记忆.本哈希 }
      },
      回写: 输入.回写 ? (候选) => 回写源码副本({ 目标路径: 候选.目标路径 }) : undefined,
      追加审计: 追加进化审计
    }
  )
  const 差异 = 读源码差异()
  写最近闭环(差异 ? { ...结果, 差异 } : 结果)
  return 结果
}

function candidateWithActive(候选: 进化候选): 进化候选 {
  return { ...候选, 状态: '活跃' }
}

function 归档候选(候选: 进化候选, 场id: string): void {
  try {
    const 目录 = path.join(进化目录('候选', '种群'), 场id)
    写进化JSON(path.join(目录, `${候选.id}.json`), { ...候选, 状态: '归档' })
  } catch {
    // 归档失败不阻断胜者闭环
  }
}

function 取源码根(检查源码变化 = true): string {
  const 状态 = 检查源码变化 ? 确保源码副本最新() : 确保源码副本()
  if (!状态.可用 || !状态.路径) throw new Error(状态.说明 || '源码副本不可用')
  return 状态.路径
}

function 严格模式(设置: 进化设置, 输入?: boolean): boolean {
  return Boolean(输入 ?? 设置.验证严格度 === '严格')
}

function 回写开关(设置: 进化设置, 输入?: boolean): boolean {
  return Boolean(输入 ?? 设置.回写源码根)
}

/** 实验基线只用于审计与前后对比，不参与候选评分；旧记录没有该字段 */
function 归整实验基线(输入?: 进化实验基线): 进化实验基线 | undefined {
  if (!输入 || typeof 输入 !== 'object') return undefined
  const 数 = (值: unknown, 上限 = Number.MAX_SAFE_INTEGER) => {
    const 结果 = Number(值)
    return Number.isFinite(结果) ? Math.max(0, Math.min(上限, Math.trunc(结果))) : 0
  }
  const 通过率 = 输入.评测通过率
  return {
    采集时间: 数(输入.采集时间) || Date.now(),
    总运行: 数(输入.总运行),
    成功率: 数(输入.成功率, 100),
    失败: 数(输入.失败),
    运行中: 数(输入.运行中),
    平均耗时毫秒: 数(输入.平均耗时毫秒),
    评测通过: 数(输入.评测通过),
    评测总数: 数(输入.评测总数),
    评测通过率: 通过率 === null ? null : 数(通过率, 100)
  }
}

/**
 * L2 能力入口。
 *
 * 所有跨域调用都走能力容器：
 * - 快照/回滚/严格校验 → 自改造.版本库（默认根是进化源码副本）
 * - 风险 → 进化.世界模型
 * - 验证 → 进化.验证
 * - 基因/记忆链 → 进化.基因库
 */
const 动作锁名 = '进化.进化动作'
const 动作冷却毫秒 = 1_500
const 动作完成时间 = new Map<string, number>()
let 进化动作进行中 = false

function 动作冷却键(输入: {
  动作: string
  选项?: { 目标?: string }
  id?: string
}): string {
  if (输入.动作 === '按目标进化') return `按目标进化:${String(输入.选项?.目标 || '').trim().slice(0, 120)}`
  if (输入.动作 === '回滚') return `回滚:${String(输入.id || '')}`
  return String(输入.动作 || '')
}

/**
 * 闭环、进化场、目标、回滚、清零共用一把域租约：
 * - 同一时刻只允许一个会写源码副本/快照/基因链的进化动作；
 * - 状态查询不抢锁，页面刷新不会被长闭环阻塞；
 * - 租约由 租约.ts 管理，进程异常退出后到期可接管。
 */
export async function 执行进化动作(输入: {
  动作: '状态' | '跑闭环' | '回滚' | '跑进化场' | '按目标进化' | '清零' | '重建源码副本'
  选项?: {
    严格?: boolean
    失败轨迹?: string
    候选数?: number
    预算?: number
    回写?: boolean
    目标?: string
    来源?: '手动' | '诊断' | '评测' | '巡检' | '议题'
    基线?: 进化实验基线
    议题id?: string
  }
  id?: string
}): Promise<进化状态 | 进化闭环结果 | 进化进化场结果 | 进化目标记录 | 进化源码副本状态 | 操作结果> {
  if (输入?.动作 === '状态') return 执行进化动作主体(输入)
  const 冷却键 = 动作冷却键(输入)
  const 上次完成 = 动作完成时间.get(冷却键) || 0
  if (Date.now() - 上次完成 < 动作冷却毫秒) {
    throw new Error('同一进化动作刚刚完成，请稍后再试')
  }
  if (进化动作进行中) throw new Error('已有进化动作在运行，请等待当前动作结束后再试')
  进化动作进行中 = true
  let 锁: ReturnType<typeof 获取租约>
  try {
    锁 = 获取租约(动作锁名, '进化', 15 * 60_000)
  } catch (错误) {
    进化动作进行中 = false
    throw 错误
  }
  try {
    return await 执行进化动作主体(输入)
  } finally {
    动作完成时间.set(冷却键, Date.now())
    进化动作进行中 = false
    释放租约(锁)
  }
}

async function 执行进化动作主体(输入: {
  动作: '状态' | '跑闭环' | '回滚' | '跑进化场' | '按目标进化' | '清零' | '重建源码副本'
  选项?: {
    严格?: boolean
    失败轨迹?: string
    候选数?: number
    预算?: number
    回写?: boolean
    目标?: string
    来源?: '手动' | '诊断' | '评测' | '巡检' | '议题'
    基线?: 进化实验基线
    议题id?: string
  }
  id?: string
}): Promise<进化状态 | 进化闭环结果 | 进化进化场结果 | 进化目标记录 | 进化源码副本状态 | 操作结果> {
  if (输入?.动作 === '状态') return 收集进化状态()

  if (输入?.动作 === '按目标进化' && !String(输入.选项?.目标 || '').trim()) {
    throw new Error('目标不能为空')
  }

  if (输入?.动作 === '清零') {
    const 结果 = 清理进化测试数据()
    追加进化审计('进化.清零', '测试数据', 结果.ok ? '完成' : '失败', 结果.message)
    已尝试引导 = false
    return 结果
  }

  if (输入?.动作 === '重建源码副本') {
    return 重建源码副本()
  }

  if (输入?.动作 === '回滚') {
    const 源码根 = 取源码根(false)
    const 版本库 = 取能力模块<{
      回滚改造版本(id: string, 原因?: string, 源码根?: string): 操作结果
    }>('自改造.版本库', '进化')
    const 结果 = 版本库.回滚改造版本(String(输入.id || ''), '进化手动回滚', 源码根)
    try {
      const 基因库 = 取能力<(输入: { 动作: '回滚关联'; 快照id: string }) => unknown>('进化.基因库', '进化')
      基因库({ 动作: '回滚关联', 快照id: String(输入.id || '') })
    } catch {
      // 回滚关联失败不改变回滚结论
    }
    追加进化审计('进化.回滚', String(输入.id || ''), 结果.ok ? '完成' : '失败', 结果.message)
    return 结果
  }

  const 设置 = 读取进化设置()
  if (!设置.启用) {
    const 结果: 进化闭环结果 = {
      ok: false,
      阶段: '失败',
      说明: '进化域已关闭，请在设置中开启后再跑闭环',
      快照id: '',
      耗时毫秒: 0
    }
    追加进化审计('进化.闭环', '未执行', '失败', 结果.说明)
    写最近闭环(结果)
    return 结果
  }

  const 严格 = 严格模式(设置, 输入.选项?.严格)
  const 回写 = 回写开关(设置, 输入.选项?.回写)
  let 源码根 = ''
  try {
    源码根 = 取源码根()
  } catch (错误) {
    const 结果: 进化闭环结果 = {
      ok: false,
      阶段: '失败',
      说明: `源码副本不可用：${错误 instanceof Error ? 错误.message : String(错误)}`,
      快照id: '',
      耗时毫秒: 0
    }
    追加进化审计('进化.闭环', '未执行', '失败', 结果.说明)
    写最近闭环(结果)
    return 结果
  }

  if (输入?.动作 === '跑闭环') {
    return 跑一条闭环({
      候选: undefined,
      失败轨迹: 输入.选项?.失败轨迹 || '',
      目标: 输入.选项?.目标 || 输入.选项?.失败轨迹 || '',
      严格,
      回写,
      源码根
    })
  }

  const 预算 = Math.max(1, Math.min(8, Math.trunc(Number(输入.选项?.预算) || 设置.候选预算 || 3)))
  const 按目标 = 输入?.动作 === '按目标进化'
  const 目标 = 按目标 ? String(输入.选项?.目标 || 输入.选项?.失败轨迹 || '').trim() : ''
  const 议题id = 按目标 ? String(输入.选项?.议题id || '').trim() : ''
  let 议题基线: 进化实验基线 | undefined
  let 议题证据 = ''
  // 空目标必须在世界模型、进化场、快照和候选产生之前拒绝，避免无意义副作用
  if (按目标 && !目标) throw new Error('目标不能为空')
  if (议题id) {
    const 议题们 = 执行议题动作({ 动作: '列表', 上限: 500 })
    const 命中议题 = Array.isArray(议题们)
      ? (议题们 as 进化议题[]).find((项) => 项.id === 议题id)
      : undefined
    if (!命中议题) {
      throw new Error(`议题不存在：${议题id}`)
    }
    议题基线 = 命中议题.指标
    议题证据 = 议题失败线索(命中议题)
  }
  const 候选轨迹 = [输入.选项?.失败轨迹, 议题证据].filter(Boolean).join('\n\n') || 输入.选项?.目标 || ''
  const 经验 = 收集世界模型经验()
  const 进化场 = await 执行进化场(
    {
      失败轨迹: 候选轨迹,
      目标,
      源码根,
      候选数: 输入.选项?.候选数,
      预算,
      回写
    },
    {
      生成种群: (失败轨迹, 数量) => 生成候选种群({ 失败轨迹, 数量, 目标, 源码根 }),
      评估: (候选) => 推演进化改动(候选, 经验),
      预检: (候选) => 运行验证门(候选, '20000101-000000-abcdef', false, undefined, 源码根),
      跑闭环: (候选) =>
        跑一条闭环({
          候选,
          失败轨迹: 候选轨迹,
          目标,
          严格,
          回写,
          源码根
        }),
      归档候选,
      追加审计: 追加进化审计
    }
  )

  if (按目标) {
    const 课程 = `${生成自适应课程(列出进化自博弈())}；目标：${目标}`
    const 记录: 进化目标记录 = {
      id: `目标-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      目标,
      状态: 进化场.结果?.ok ? '已接受' : 进化场.胜者id ? '已拒绝' : '失败',
      课程,
      预算,
      进化场id: 进化场.id,
      胜者id: 进化场.胜者id || undefined,
      说明: 进化场.说明,
      创建时间: Date.now(),
      耗时毫秒: 进化场.耗时毫秒,
      来源: 输入.选项?.来源 || (议题id ? '议题' : '手动'),
      议题id: 议题id || undefined,
      基线: 归整实验基线(输入.选项?.基线) || 归整实验基线(议题基线)
    }
    写进化JSON(path.join(进化目录('目标'), `${记录.id}.json`), 记录)
    追加进化审计('进化.目标', 记录.id, 记录.状态, {
      目标,
      课程,
      进化场id: 进化场.id,
      胜者: 进化场.胜者id,
      来源: 记录.来源,
      议题id: 记录.议题id || '',
      基线: 记录.基线
    })
    // 议题关联写在主进程，保证 API 直调、UI、定时任务拿到的是同一状态；
    // 目标记录已落库，议题文件缺失或写入失败不能让已完成的进化反过来报失败。
    if (记录.议题id) {
      try {
        执行议题动作({
          动作: '标记',
          id: 记录.议题id,
          状态: '已转目标',
          目标id: 记录.id,
          说明: `目标${记录.状态}：${记录.说明}`
        })
      } catch {
        // 保留目标记录；议题状态由下一次刷新或手动标记纠正
      }
    }
    // 自治发布：只有真正闭环成功并已提交快照的进化才入队；
    // 手动等级不写队列，避免用户在毫不知情时进入候选构建。
    if (
      记录.状态 === '已接受' &&
      进化场.结果?.ok &&
      进化场.结果.阶段 === '已提交' &&
      设置.发布自治 !== '手动'
    ) {
      try {
        写进化JSON(path.join(进化目录('发布', '待触发'), `${记录.id}.json`), {
          来源: '进化',
          目标记录id: 记录.id,
          目标,
          候选id: 进化场.结果.候选?.id || '',
          快照id: 进化场.结果.快照id || '',
          源码根,
          创建时间: Date.now()
        })
        追加进化审计('进化.发布排队', 记录.id, '已排队', {
          自治等级: 设置.发布自治,
          候选: 进化场.结果.候选?.id || '',
          快照: 进化场.结果.快照id || ''
        })
      } catch (错误) {
        // 发布入队失败不回滚已完成的进化；账本里留下可追踪的原因。
        追加进化审计('进化.发布排队', 记录.id, '失败', {
          原因: 错误 instanceof Error ? 错误.message : String(错误)
        })
      }
    }
    return 记录
  }

  return 进化场
}

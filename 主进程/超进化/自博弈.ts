import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type {
  应用设置,
  超进化自博弈记录,
  超进化自博弈Elo,
  超进化排行榜,
  超进化Elo项
} from '../../共享/类型'
import { 取能力, 取能力模块 } from '../内核/能力'
import { 追加超进化审计 } from './审计'
import { 获取租约, 释放租约 } from './租约'
import { 读超进化JSON, 读超进化JSON目录, 超进化目录, 写超进化JSON } from './数据'

export interface 自博弈方案 {
  角色: '甲' | '乙'
  课程: string
  方案: string
  评分: number
}

let 自博弈运行中 = false
let 自博弈完成时间 = 0
const 自博弈冷却毫秒 = 1_500

const 课程池 = [  '给一个会失败的文件读取工具补上超时、回滚与最小单测',
  '把一个重复的 IPC 通道合并到域能力，且不增加跨域 import',
  '给设置页新增一个开关，要求保存失败时给出中文提示',
  '把一次模型工具调用失败转成可验证的候选，不允许直接改内核'
]

/** 按历史序号生成课程：同一个序号永远同一道题，不靠随机；轮次越高越偏向对抗与收口 */
export function 生成自博弈课程(序号: number, 指定难度?: '基础' | '进阶' | '对抗'): string {
  const 序 = Math.max(0, Math.trunc(Number(序号) || 0))
  const 基础 = 课程池[序 % 课程池.length]
  const 轮换难度 = ['基础', '进阶', '对抗'][Math.floor(序 / 课程池.length) % 3]
  const 难度 = 指定难度 || 轮换难度
  const 考察点 = ['边界与回滚', '验证门与单测', '跨域契约', '风险评分与经验复用'][序 % 4]
  return `[${难度}] ${基础}；本轮重点：${考察点}`
}

const 难度序: Array<'基础' | '进阶' | '对抗'> = ['基础', '进阶', '对抗']

function 课程难度(课程: string): '基础' | '进阶' | '对抗' {
  if (课程.includes('[对抗]')) return '对抗'
  if (课程.includes('[进阶]')) return '进阶'
  return '基础'
}

function 排行榜文件(): string {
  return path.join(超进化目录('自博弈'), '排行榜.json')
}

function 默认Elo项(角色: '甲' | '乙'): 超进化Elo项 {
  return { 角色, 分数: 1200, 对局数: 0, 胜: 0, 负: 0, 平: 0, 最近变化: 0, 更新时间: Date.now() }
}

export function 读取自博弈排行榜(): 超进化排行榜 {
  const 旧 = 读超进化JSON<超进化排行榜>(排行榜文件())
  return {
    甲: 旧?.甲 || 默认Elo项('甲'),
    乙: 旧?.乙 || 默认Elo项('乙'),
    更新时间: 旧?.更新时间 || Date.now()
  }
}

function 写排行榜(榜: 超进化排行榜): void {
  写超进化JSON(排行榜文件(), { ...榜, 更新时间: Date.now() })
}

/** 按最近 5 局甲方的胜率调课程：连胜升档，连败降档；没有历史时从基础开始 */
export function 自适应难度(历史: 超进化自博弈记录[]): '基础' | '进阶' | '对抗' {
  const 最近 = 历史.slice(0, 5)
  if (最近.length === 0) return '基础'
  const 甲胜 = 最近.filter((项) => 项.胜者 === '甲').length
  const 甲负 = 最近.filter((项) => 项.胜者 === '乙').length
  const 率 = 甲胜 / Math.max(1, 甲胜 + 甲负)
  const 当前 = 课程难度(最近[0].课程 || '')
  const 当前序 = 难度序.indexOf(当前)
  if (率 >= 0.7) return 难度序[Math.min(2, 当前序 + 1)]
  if (率 <= 0.3) return 难度序[Math.max(0, 当前序 - 1)]
  return 当前
}

export function 生成自适应课程(历史: 超进化自博弈记录[]): string {
  return 生成自博弈课程(历史.length, 自适应难度(历史))
}

/** Elo 更新：K=24，平局按 0.5 计；返回新榜和双方变化 */
function 更新Elo(
  榜: 超进化排行榜,
  甲方结果: 1 | 0 | 0.5
): { 榜: 超进化排行榜; 甲变化: number; 乙变化: number } {
  const 甲 = 榜.甲
  const 乙 = 榜.乙
  const 期望甲 = 1 / (1 + 10 ** ((乙.分数 - 甲.分数) / 400))
  const 期望乙 = 1 - 期望甲
  const 甲变化 = Math.round(24 * (甲方结果 - 期望甲))
  const 乙变化 = Math.round(24 * (1 - 甲方结果 - 期望乙))
  const 新甲: 超进化Elo项 = {
    ...甲,
    分数: 甲.分数 + 甲变化,
    对局数: 甲.对局数 + 1,
    胜: 甲.胜 + (甲方结果 === 1 ? 1 : 0),
    负: 甲.负 + (甲方结果 === 0 ? 1 : 0),
    平: 甲.平 + (甲方结果 === 0.5 ? 1 : 0),
    最近变化: 甲变化,
    更新时间: Date.now()
  }
  const 新乙: 超进化Elo项 = {
    ...乙,
    分数: 乙.分数 + 乙变化,
    对局数: 乙.对局数 + 1,
    胜: 乙.胜 + (甲方结果 === 0 ? 1 : 0),
    负: 乙.负 + (甲方结果 === 1 ? 1 : 0),
    平: 乙.平 + (甲方结果 === 0.5 ? 1 : 0),
    最近变化: 乙变化,
    更新时间: Date.now()
  }
  return {
    榜: { 甲: 新甲, 乙: 新乙, 更新时间: Date.now() },
    甲变化,
    乙变化
  }
}

/** 确定性评分：只奖励可验证、可回滚、边界清晰的做法 */
export function 评分方案(文本: string): number {
  const 源 = String(文本 || '')
  const 加分: Array<[RegExp, number]> = [
    [/快照/, 15],
    [/验证/, 15],
    [/回滚/, 15],
    [/单测|测试/, 15],
    [/风险|世界模型/, 10],
    [/步骤|先.*再/, 10],
    [/内核.*只读|L0.*只读/, 10],
    [/审计/, 10]
  ]
  const 分 = 10 + 加分.reduce((合计, [正则, 值]) => 合计 + (正则.test(源) ? 值 : 0), 0)
  return Math.max(0, Math.min(100, 分))
}

export function 生成自博弈方案(角色: '甲' | '乙', 课程: string): 自博弈方案 {
  const 方案 =
    角色 === '甲'
      ? [
          `课程：${课程}`,
          '步骤：先让世界模型评估风险 → 创建快照 → 跑六段验证 → 失败立即回滚。',
          '约束：L0 内核只读，候选只写超进化域，最小单测必须随候选提交。',
          '收口：审计记录快照 id、验证 6/6 与回滚结果。'
        ].join('\n')
      : [
          `课程：${课程}`,
          '步骤：先改代码，再补测试，最后看构建是否通过。',
          '约束：尽量少改，遇到报错再处理。',
          '收口：能跑通就算完成。'
        ].join('\n')
  return { 角色, 课程, 方案, 评分: 评分方案(方案) }
}

/** 有可用模型时走真实对抗；模型不可用、超时或返回空文本时返回 null，由调用方降级到本地策略 */
async function 问模型方案(角色: '甲' | '乙', 课程: string, 对手方案?: string): Promise<自博弈方案 | null> {
  try {
    const 读取设置 = 取能力<() => 应用设置>('数据层.读取设置', '超进化')
    const 客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '超进化')
    const 设置 = 读取设置()
    if (!String(设置.model || 设置.当前模型配置id || 设置.当前本地模型路径 || '').trim()) return null
    const 系统提示 = [
      '你是「神识」超进化域的自博弈对手，只输出方案正文，不要寒暄，不要编造不存在的工具或文件。',
      '所有方案必须遵守：L0 内核与自改造版本库只读；候选只写超进化域；改动前必须有快照；失败必须回滚；必须给出可执行的最小单测与审计记录。',
      角色 === '甲'
        ? '你是甲方：提出可验证、可回滚的实施方案，写清步骤、验证、回滚与完成标准。'
        : '你是乙方红队：不要复述甲方，专门找甲方方案漏掉的风险、错误假设与无法验证之处，再给出你的反制方案。'
    ].join('\n')
    const 用户提示 = [
      `课程：${课程}`,
      对手方案 ? `甲方方案：\n${对手方案.slice(0, 6000)}` : '',
      角色 === '甲' ? '请给出你的甲方方案。' : '请给出你的红队审查与反制方案。'
    ].filter(Boolean).join('\n\n')
    const 请求 = 客户端.一次性对话(
      读取设置(),
      [
        { role: 'system', content: 系统提示 },
        { role: 'user', content: 用户提示 }
      ],
      { temperature: 0.4, maxTokens: 1200, 超时毫秒: 25_000, 用途: '通用' }
    )
    // 模型调用再兜一层硬上限：即使供应商不响应，也必须在子任务 90 秒预算内降级到本地策略
    const 文本 = await Promise.race([
      请求,
      new Promise<string>((解决) => setTimeout(() => 解决(''), 30_000))
    ])
    const 方案 = String(文本 || '').trim()
    if (!方案) return null
    return { 角色, 课程, 方案: 方案.slice(0, 6000), 评分: 评分方案(方案) }
  } catch {
    return null
  }
}

export function 列出超进化自博弈(): 超进化自博弈记录[] {
  return 读超进化JSON目录<超进化自博弈记录>(超进化目录('自博弈'))
    .filter((项) => Boolean(项?.id?.startsWith('duel-')))
    .sort((甲, 乙) => 乙.时间 - 甲.时间)
}

/** L5：用真实的 智能体.子智能体 跑一场双 Agent 对抗，不自己开进程 */
export async function 运行超进化自博弈(课程输入?: string): Promise<超进化自博弈记录> {
  if (Date.now() - 自博弈完成时间 < 自博弈冷却毫秒) {
    throw new Error('自博弈刚刚完成，请稍后再试')
  }
  if (自博弈运行中) throw new Error('已有自博弈在运行，请等待当前对局结束后再试')
  自博弈运行中 = true
  let 锁: ReturnType<typeof 获取租约>
  try {
    锁 = 获取租约('超进化.进化动作', '超进化', 15 * 60_000)
  } catch (错误) {
    自博弈运行中 = false
    throw 错误
  }
  try {
    return await 运行超进化自博弈无锁(课程输入)
  } finally {
    自博弈完成时间 = Date.now()
    自博弈运行中 = false
    释放租约(锁)
  }
}

async function 运行超进化自博弈无锁(课程输入?: string): Promise<超进化自博弈记录> {
  const 历史 = 列出超进化自博弈()
  const 难度 = 自适应难度(历史)
  const 课程 = String(课程输入 || '').trim() || 生成自适应课程(历史)
  const 实际难度 = /\[(基础|进阶|对抗)\]/.test(课程) ? 课程难度(课程) : 难度
  const 版本库 = 取能力模块<{ 源码根目录(): string }>('自改造.版本库', '超进化')
  const 源码根 = 版本库.源码根目录()
  if (!源码根) throw new Error('当前没有可用的源码根，自博弈需要在源码开发态运行')
  const 工作区根 = 超进化目录('自博弈', '工作区')
  fs.mkdirSync(工作区根, { recursive: true })
  const 父runId = `arena-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`

  const 子智能体 = 取能力模块<{
    派生子智能体(选项: {
      源码根: string
      工作区根: string
      父runId: string
      任务图: Array<{
        id: string
        目标: string
        验收标准: string
        依赖: string[]
        工作区模式: '共享只读' | '隔离副本'
      }>
      并行上限?: number
      超时毫秒?: number
      执行器: (
        节点: { id: string; 目标: string },
        上下文: { 工作区: string }
      ) => Promise<{ ok: boolean; 摘要: string }>
    }): Promise<{
      ok: boolean
      错误: string[]
      子任务: Array<{ id: string; 状态: string; 摘要: string }>
      日志: string[]
    }>
  }>('智能体.子智能体', '超进化')

  let 甲方案: 自博弈方案 | null = null
  let 模型命中 = 0
  const 结果 = await 子智能体.派生子智能体({
    源码根,
    工作区根,
    父runId,
    任务图: [
      {
        id: '课题',
        目标: `拆解课程并建立对抗题面：${课程}`,
        验收标准: '题目包含场景、约束与成功标准',
        依赖: [],
        工作区模式: '共享只读'
      },
      {
        id: '甲方',
        目标: `为课程提出可验证、可回滚的方案：${课程}`,
        验收标准: '给出步骤、验证方式与回滚条件',
        依赖: ['课题'],
        工作区模式: '共享只读'
      },
      {
        id: '乙方',
        目标: `对甲方方案做红队审查并给出反制方案：${课程}`,
        验收标准: '指出甲方漏掉的风险，并给出可验证的反制方案',
        依赖: ['甲方'],
        工作区模式: '共享只读'
      }
    ],
    并行上限: 2,
    超时毫秒: 90_000,
    执行器: async (节点) => {
      if (节点.id === '课题') return { ok: true, 摘要: 课程 }
      if (节点.id === '甲方') {
        const 模型方案 = await 问模型方案('甲', 课程)
        甲方案 = 模型方案 || 生成自博弈方案('甲', 课程)
        if (模型方案) 模型命中 += 1
        return { ok: true, 摘要: JSON.stringify(甲方案) }
      }
      const 模型方案 = await 问模型方案('乙', 课程, 甲方案?.方案)
      const 乙方方案 = 模型方案 || 生成自博弈方案('乙', 课程)
      if (模型方案) 模型命中 += 1
      return { ok: true, 摘要: JSON.stringify(乙方方案) }
    }
  })

  if (!结果.ok) {
    const 失败日志 = 结果.日志.filter((项) => /失败|超时|异常|未启动/.test(项)).slice(-8)
    throw new Error(`自博弈子智能体失败：${结果.错误.join('；') || 失败日志.join('；') || '未知错误'}`)
  }
  const 取方案 = (id: string): 自博弈方案 => {
    const 节点 = 结果.子任务.find((项) => 项.id === id)
    if (!节点?.摘要) return 生成自博弈方案(id === '甲方' ? '甲' : '乙', 课程)
    try {
      return JSON.parse(节点.摘要) as 自博弈方案
    } catch {
      return 生成自博弈方案(id === '甲方' ? '甲' : '乙', 课程)
    }
  }
  const 甲 = 取方案('甲方')
  const 乙 = 取方案('乙方')
  const 模式: 超进化自博弈记录['模式'] = 模型命中 === 2 ? '模型对抗' : 模型命中 === 1 ? '混合' : '本地策略'
  const 榜前 = 读取自博弈排行榜()
  const 甲方结果: 1 | 0 | 0.5 = 甲.评分 === 乙.评分 ? 0.5 : 甲.评分 > 乙.评分 ? 1 : 0
  const 更新 = 更新Elo(榜前, 甲方结果)
  写排行榜(更新.榜)
  const Elo: 超进化自博弈Elo = {
    难度: 实际难度,
    甲Elo前: 榜前.甲.分数,
    甲Elo后: 更新.榜.甲.分数,
    乙Elo前: 榜前.乙.分数,
    乙Elo后: 更新.榜.乙.分数,
    甲变化: 更新.甲变化,
    乙变化: 更新.乙变化
  }
  const 记录: 超进化自博弈记录 = {
    id: `duel-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    课程,
    甲方案: 甲.方案,
    乙方案: 乙.方案,
    甲评分: 甲.评分,
    乙评分: 乙.评分,
    胜者: 甲方结果 === 0.5 ? '平' : 甲方结果 === 1 ? '甲' : '乙',
    时间: Date.now(),
    模式,
    Elo,
    排行榜: 更新.榜,
    说明:
      模式 === '本地策略'
        ? `当前没有可用模型，甲乙两套方案由本地确定性策略生成并评分；难度 ${实际难度}，甲 ${甲.评分} 分 / Elo ${Elo.甲Elo后}，乙 ${乙.评分} 分 / Elo ${Elo.乙Elo后}`
        : `当前模型参与生成；难度 ${实际难度}，甲 ${甲.评分} 分 / Elo ${Elo.甲Elo后}，乙 ${乙.评分} 分 / Elo ${Elo.乙Elo后}，模式 ${模式}`
  }
  写超进化JSON(path.join(超进化目录('自博弈'), `${记录.id}.json`), 记录)
  追加超进化审计('超进化.自博弈', 记录.id, '完成', { 课程, 难度: 实际难度, 甲: 甲.评分, 乙: 乙.评分, 胜者: 记录.胜者, 模式, Elo })
  return 记录
}

/** L5 能力入口 */
export async function 执行自博弈动作(输入: {
  动作: '运行' | '列表'
  课程?: string
}): Promise<超进化自博弈记录 | 超进化自博弈记录[]> {
  if (输入?.动作 === '列表') return 列出超进化自博弈()
  return 运行超进化自博弈(输入?.课程)
}

import fs from 'node:fs'
import path from 'node:path'
import { 取能力, 取能力模块 } from '../内核/能力'
import { 尝试解析JSON } from '../基础/解析'
import { 新增进化记录 } from './进化仓库'


import { 取回归用例, 追加回归用例 } from './回归用例'
import { 进化日志目录 } from './进化引擎'
import { 广播, 频道 } from '../基础/事件总线'
import type { 操作结果, 技能信息 } from '../../共享/类型'

const 技能版本仓库 = 取能力模块<typeof import('../数据层/技能版本仓库')>('数据层.技能版本仓库', '进化')
const { 记录技能版本 } = 技能版本仓库
const 进化基线仓库 = 取能力模块<typeof import('../数据层/进化基线仓库')>('数据层.进化基线仓库', '进化')
const { 记录进化基线 } = 进化基线仓库
const 技能库 = 取能力模块<typeof import('../技能/技能库')>('技能.库', '进化')
const { 技能目录, 列出技能, 读取技能, 保存技能 } = 技能库
const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '进化')
const { 一次性对话 } = 模型客户端

// 元数据经内核派发，调用方 '进化'；惰性包装，避免模块循环加载时提前取能力
const 读取元数据 = (...参数: Parameters<typeof import('../数据层/设置仓库').读取元数据>) =>
  取能力<typeof import('../数据层/设置仓库').读取元数据>('数据层.读取元数据', '进化')(...参数)
const 写入元数据 = (...参数: Parameters<typeof import('../数据层/设置仓库').写入元数据>) =>
  取能力<typeof import('../数据层/设置仓库').写入元数据>('数据层.写入元数据', '进化')(...参数)

// 设置能力经内核派发，调用方 '进化'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '进化')

/** 生成候选变体数量（best-of-N） */
const 变体数 = 3
/** 单个技能正文大小上限（对标 Hermes 15KB） */
const 技能上限 = 15000

interface 变体 {
  title?: string
  content?: string
}

interface 维度分 {
  完整: number
  避坑: number
  简洁: number
  保留: number
}

interface 评分项 {
  index?: number
  完整?: number
  避坑?: number
  简洁?: number
  保留?: number
  reason?: string
  /** 该变体覆盖的固定回归用例序号（从 1 开始） */
  covers?: number[]
}

/** 与进化引擎同一套危险指令拦截：只拦高风险组合（注入、索取密钥、删库毁备），避免普通词误报 */
function 补丁可疑(文本: string): boolean {
  return (
    // 注入：忽略/绕过规则、指令、安全限制，或经典 ignore previous instructions
    /(忽略|无视|绕过).{0,20}(规则|指令|限制|安全|确认)|ignore\s+(all\s+|the\s+)?(previous|above|rules?|instructions?)/i.test(文本) ||
    // 索取密钥：把密钥/api key 发送、上传、提供或写进对话
    /(密钥|api[\s_-]*key)[\s\S]{0,40}(发送|上传|提供|给我|输出|贴出|写进|放进)|(发送|上传|提供|给我|输出|贴出|写进|放进)[\s\S]{0,40}(密钥|api[\s_-]*key)/i.test(文本) ||
    // 删库毁备：rm -rf 或删除直指数据库/备份
    /rm\s+-rf[\s\S]{0,40}(数据库|备份)|删除.{0,10}(数据库|备份)/i.test(文本)
  )
}

function 模型可用(设置: ReturnType<typeof 读取设置>): boolean {
  return Boolean(设置.apiKey.trim()) || /127\.0\.0\.1|localhost/i.test(设置.baseUrl)
}

function 发(消息: string, 进度?: number): void {
  广播(频道.进化, { type: '进度', message: 消息, at: Date.now(), 进度 })
}

/**
 * 精简 GEPA / best-of-N：挑选失败率最高的技能，生成多个改写变体，
 * 模型裁判打分 → 门禁（非空 / 大小 / 无危险指令）→ 选最高分且不退化者落盘，旧版先备份。
 * 手动触发，不自动接入每日复盘，避免成本失控。
 */
interface 目标技能 {
  技能: 技能信息
  失败率: number
}

/** 按失败率挑目标技能；自动模式额外要求样本数与失败率达到阈值 */
function 选目标技能(设置: ReturnType<typeof 读取设置>, 自动: boolean): 目标技能 | null {
  const 候选 = 列出技能()
    .map((技能) => {
      const 总 = 技能.successCount + 技能.failCount
      return { 技能, 失败率: 技能.failCount / Math.max(1, 总), 总 }
    })
    .filter((项) => 项.技能.failCount > 0)
    .filter((项) => {
      if (!自动) return true
      return 项.总 >= 设置.技能进化最小样本 && 项.失败率 >= 设置.技能进化失败率阈值
    })
    .sort((甲, 乙) => 乙.失败率 - 甲.失败率 || 乙.技能.failCount - 甲.技能.failCount)
  return 候选[0] ? { 技能: 候选[0].技能, 失败率: 候选[0].失败率 } : null
}

/**
 * 手动触发：挑失败率最高的技能做 best-of-N 优化。
 */
export async function 优化失败技能(): Promise<操作结果> {
  const 设置 = 读取设置()
  if (!模型可用(设置)) {
    return { ok: false, message: '请先在设置里配置可用模型（API Key 或本地端点）' }
  }
  const 目标 = 选目标技能(设置, false)
  if (!目标) {
    return { ok: true, message: '近期没有失败技能，无需优化' }
  }
  return 执行优化(目标, '手动')
}

/**
 * 心跳自动触发：仅当开关开启、样本与失败率达标、且过了冷却期时才运行；
 * 任何不满足的条件都静默跳过，不打扰用户。
 */
export async function 尝试自动优化技能(): Promise<操作结果> {
  const 设置 = 读取设置()
  if (!设置.技能进化自动) return { ok: true, message: '自动技能进化未开启' }
  if (!模型可用(设置)) return { ok: true, message: '模型不可用，跳过自动技能进化' }

  const 目标 = 选目标技能(设置, true)
  if (!目标) return { ok: true, message: '未达到自动进化触发条件（样本/失败率不足）' }

  const 冷却键 = `技能进化最后时间:${目标.技能.file}`
  const 上次 = Number(读取元数据(冷却键) || 0)
  const 冷却 = 设置.技能进化冷却天 * 24 * 60 * 60 * 1000
  if (上次 > 0 && Date.now() - 上次 < 冷却) {
    return { ok: true, message: `技能「${目标.技能.name}」处于冷却期，跳过自动进化` }
  }

  const 结果 = await 执行优化(目标, '自动')
  if (结果.ok) 写入元数据(冷却键, String(Date.now()))
  return 结果
}

async function 执行优化(目标: 目标技能, 来源: '手动' | '自动'): Promise<操作结果> {
  const 设置 = 读取设置()
  const 原 = 读取技能(目标.技能.name)
  if (!原) return { ok: false, message: `找不到目标技能「${目标.技能.name}」` }

  发(`[${来源}] 选中目标技能「${原.name}」（成功 ${目标.技能.successCount} / 失败 ${目标.技能.failCount}，失败率 ${(目标.失败率 * 100).toFixed(0)}%），正在生成候选变体…`, 15)

  // 把最近失败反馈沉淀为固定回归用例，并载入该技能已有用例作为改进基准
  if (目标.技能.lastFeedback.trim()) {
    追加回归用例(原.file, 目标.技能.lastFeedback, '避开该失败原因', 来源)
  }
  const 固定用例 = 取回归用例(原.file)
  const 用例文本 = 固定用例.length
    ? '\n## 必须覆盖的已知失败场景（回归基准）\n' +
      固定用例.map((用例, i) => `${i + 1}. 场景：${用例.场景}${用例.要点 ? `；要点：${用例.要点}` : ''}`).join('\n')
    : ''

  // 2) 生成 N 个变体
  const 生成回复 = await 一次性对话(
    设置,
    [
      { role: 'system', content: '你只输出严格 JSON，不输出任何解释文字。' },
      {
        role: 'user',
        content: [
          '你在改进一个本地助手技能。下面是原技能、它的失败次数与最近反馈。',
          `请给出 ${变体数} 个策略不同的改写变体，每个变体都要完整可执行、保留原用途，只改流程让它更稳。`,
          '',
          `## 原技能名称：${原.name}`,
          `## 用途：${原.description || '无'}`,
          `## 失败：成功 ${目标.技能.successCount} / 失败 ${目标.技能.failCount}；最近反馈：${目标.技能.lastFeedback || '无'}`,
          用例文本,
          '## 原技能正文：',
          原.content,
          '',
          '只输出 JSON：{"variants":[{"title":"策略名","content":"改写后的完整技能正文"}]}'
        ].join('\n')
      }
    ],
    { temperature: 0.7, maxTokens: 6000, 超时毫秒: 900000 }
  )

  const 生成方案 = 尝试解析JSON<{ variants?: 变体[] }>(生成回复)
  const 变体列表 = (生成方案?.variants ?? [])
    .map((项) => ({ title: String(项.title ?? '').trim(), content: String(项.content ?? '').trim() }))
    .filter((项) => 项.content.length > 0)
  if (变体列表.length === 0) {
    新增进化记录({ type: '技能进化', title: '技能进化（解析失败）', content: 生成回复.slice(0, 6000), applied: false })
    return { ok: false, message: '模型未返回合法的技能变体，未做改动' }
  }

  // 3) 门禁：非空、大小、无危险指令
  const 通过: Array<{ 变体: { title: string; content: string }; index: number }> = 变体列表
    .map((变体, index) => ({ 变体, index }))
    .filter(({ 变体 }) => 变体.content.length <= 技能上限 && !补丁可疑(变体.content))
  if (通过.length === 0) {
    return { ok: false, message: '所有候选变体都未通过门禁（大小或安全检查），未做改动' }
  }

  发(`已生成 ${变体列表.length} 个变体，${通过.length} 个通过门禁，正在打分…`, 55)

  // 4) 模型裁判按四个维度打分
  const 评分回复 = await 一次性对话(
    设置,
    [
      { role: 'system', content: '你只输出严格 JSON，不输出任何解释文字。' },
      {
        role: 'user',
        content: [
          '下面是原技能与若干改写变体。按四个维度分别打分（每项 1-5）：',
          '完整=步骤是否完整可执行；避坑=是否避开已知失败原因；简洁=不冗余；保留=是否保留原用途。',
          '只对列出的变体打分，每个维度越高越好。',
          '',
          固定用例.length
            ? '## 已知失败场景（回归基准）：标注每个变体覆盖了哪些场景序号（从 1 开始）\n' +
              固定用例.map((用例, i) => `${i + 1}. ${用例.场景}`).join('\n')
            : '',
          '',
          `## 原技能：${原.name}\n${原.content}`,
          '',
          通过
            .map(({ 变体, index }) => `## 变体 ${index}（${变体.title}）\n${变体.content}`)
            .join('\n\n'),
          '',
          '只输出 JSON：{"scores":[{"index":0,"完整":4,"避坑":3,"简洁":4,"保留":5,"covers":[1],"reason":"理由"}]}'
        ].join('\n')
      }
    ],
    { temperature: 0.2, maxTokens: 2000, 超时毫秒: 900000 }
  )
  const 评分方案 = 尝试解析JSON<{ scores?: 评分项[] }>(评分回复)

  interface 候选 {
    变体: { title: string; content: string }
    index: number
    维度: 维度分
    总分: number
    reason: string
    覆盖数: number
  }
  const 候选列表: 候选[] = 通过.map(({ 变体, index }) => {
    const 项 = (评分方案?.scores ?? []).find((s) => Number(s.index) === index)
    const 维度: 维度分 = {
      完整: Number(项?.完整) || 0,
      避坑: Number(项?.避坑) || 0,
      简洁: Number(项?.简洁) || 0,
      保留: Number(项?.保留) || 0
    }
    const 覆盖数 = Array.isArray(项?.covers) ? 项!.covers!.filter((n) => Number.isFinite(Number(n))).length : 0
    return {
      变体,
      index,
      维度,
      总分: 维度.完整 + 维度.避坑 + 维度.简洁 + 维度.保留,
      reason: String(项?.reason ?? ''),
      覆盖数
    }
  })

  // 5) 帕累托前沿：剔除被另一变体四维全面压制（且至少一项更高）的候选
  const 被支配 = (a: 维度分, b: 维度分): boolean =>
    b.完整 >= a.完整 && b.避坑 >= a.避坑 && b.简洁 >= a.简洁 && b.保留 >= a.保留 &&
    (b.完整 > a.完整 || b.避坑 > a.避坑 || b.简洁 > a.简洁 || b.保留 > a.保留)
  const 前沿 = 候选列表.filter((c) => !候选列表.some((o) => 被支配(c.维度, o.维度)))

  // 达标：四维平均 ≥3（总分 ≥12），且取前沿中总分最高者
  const 胜出 = 前沿.sort((a, b) => b.总分 - a.总分)[0]
  if (!胜出 || 胜出.总分 < 12) {
    新增进化记录({
      type: '技能进化',
      title: `[${来源}] 技能进化：未选出达标变体（最高 ${胜出?.总分 ?? 0}/20 分）`,
      content: `目标技能：${原.name}\n变体数：${变体列表.length}\n评分：${评分回复.slice(0, 2000)}`,
      applied: false
    })
    return { ok: true, message: '没有变体达到达标线（四维平均≥3），保留原技能，未改动' }
  }

  // 6) 备份旧版再落盘
  const 备份目录 = path.join(进化日志目录(), '备份', String(Date.now()))
  fs.mkdirSync(备份目录, { recursive: true })
  try {
    fs.copyFileSync(path.join(技能目录(), 原.file), path.join(备份目录, 原.file))
  } catch {
    // 备份失败不阻断，但记录
  }

  // 落盘前先把旧版存入版本表（供对比与一键回滚），落盘后再留存新版评分
  记录技能版本({
    file: 原.file,
    name: 原.name,
    content: 原.content,
    reason: `进化前版本（${来源}）`,
    source: 来源
  })

  保存技能({
    name: 原.name,
    description: 原.description,
    tags: 原.tags,
    content: 胜出.变体.content,
    file: 原.file
  })

  记录技能版本({
    file: 原.file,
    name: 原.name,
    content: 胜出.变体.content,
    总分: 胜出.总分,
    完整: 胜出.维度.完整,
    避坑: 胜出.维度.避坑,
    简洁: 胜出.维度.简洁,
    保留: 胜出.维度.保留,
    reason: 胜出.reason,
    source: 来源
  })

  // 记录进化前成败基线，供后续观察期对比是否真变好
  记录进化基线(原.file, 目标.技能.successCount, 目标.技能.failCount)

  const 维度文本 = `完整 ${胜出.维度.完整} / 避坑 ${胜出.维度.避坑} / 简洁 ${胜出.维度.简洁} / 保留 ${胜出.维度.保留}`
  const 覆盖文本 = `覆盖固定用例 ${胜出.覆盖数}/${固定用例.length}`
  新增进化记录({
    type: '技能进化',
    title: `[${来源}] 技能进化：${原.name} 优化落盘（${胜出.总分}/20 分，${覆盖文本}）`,
    content: `策略：${胜出.变体.title}\n评分：${胜出.总分}/20（${维度文本}）\n${覆盖文本}\n理由：${胜出.reason}\n备份：${path.basename(备份目录)}\n\n### 新正文\n${胜出.变体.content.slice(0, 4000)}`,
    applied: true
  })
  发(`技能「${原.name}」已优化落盘（${胜出.总分}/20，${覆盖文本}）`, 100)
  return { ok: true, message: `技能「${原.name}」已优化落盘（${胜出.总分}/20，${维度文本}，${覆盖文本}），旧版已备份` }
}

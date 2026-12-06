/**
 * 悬赏：AI 自动派单，人只审批。
 *
 * 派单 = 让模型读最近的运行记录，挑出一处最值得做的改进，写成一条悬赏，
 * 然后立刻跑「自检闭环」这张图，产物落在待验收队列里等用户点头或驳回。
 * 全自动模式下由一个 20 分钟的调度租约做这件事；任何时候都能手动「立即派单」。
 */
import { 广播 } from '../基础/事件总线'
import { 取能力, 取能力模块 } from '../内核/能力'
const 超进化租约 = 取能力模块<typeof import('../超进化/租约')>('超进化.租约', '编排')
const { 获取租约, 续租, 释放租约 } = 超进化租约
type 调度租约 = import('../超进化/租约').调度租约

import type { 悬赏单, 修为档案 } from '../../共享/编排'
import { 执行编排, 取运行产物 } from './执行'
import { 取定义 } from './仓库'
import { 插入悬赏, 更新悬赏, 列出悬赏, 删除悬赏, 读键值, 写键值, 统计悬赏, 记修为, 列出修为, 修为汇总, 取运行 } from './仓库'
import type { 编排运行 } from '../../共享/编排'

const 任务仓库 = 取能力模块<typeof import('../数据层/任务仓库')>('数据层.任务仓库', '编排')
const { 任务列表 } = 任务仓库
const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '编排')
const { 流式对话 } = 模型客户端

// 设置能力经内核派发，调用方 '编排'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '编排')

const 自动键 = '悬赏.自动派单'
const 派单间隔毫秒 = 20 * 60 * 1000
const 派单租约域 = 'orchestration:dispatch'
const 派单进程 = `pid-${process.pid}-${Math.random().toString(36).slice(2, 10)}`
let 派单定时器: NodeJS.Timeout | null = null
let 派单租约: 调度租约 | null = null
let 正在派单 = false

function 发(悬赏: 悬赏单 | undefined, 文字: string): void {
  广播('编排:事件', { type: '悬赏变化', 悬赏, 文字 })
}

function 新id(): string {
  return `bounty_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

function 取json(文本: string, 键: string): string {
  const 正则 = new RegExp(`"${键}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`)
  const 命中 = 文本.match(正则)
  return 命中 ? 命中[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').trim() : ''
}

/** 让模型产出一条悬赏草稿；模型没配好或输出不可解析时退化成内置草稿 */
async function 生成草稿(): Promise<{ 标题: string; 目标: string; 验收标准: string }> {
  const 最近 = 任务列表(6).map((项) => `- ${项.goal}（${项.status}${项.failedSteps ? `，失败 ${项.failedSteps} 步` : ''}）`)
  const 提示词 =
    '你是神识的悬赏派单员。下面是最近的运行记录：\n' +
    (最近.length ? 最近.join('\n') : '（还没有运行记录）') +
    '\n\n请挑出一处最值得现在做的改进，只输出一个 JSON 对象，字段：' +
    '标题（12 字以内）、目标（一句话，可执行）、验收标准（一句话，能被一次检查验证）。不要解释。'

  let 文本 = ''
  try {
    for await (const 事件 of 流式对话(读取设置(), [{ role: 'user', content: 提示词 }], [], undefined, undefined, {
      记录用量: true
    })) {
      if (事件.type === 'content') 文本 += 事件.text
    }
  } catch {
    文本 = ''
  }

  const 标题 = 取json(文本, '标题')
  const 目标 = 取json(文本, '目标')
  const 标准 = 取json(文本, '验收标准')
  if (标题 && 目标) {
    return { 标题: 标题.slice(0, 24), 目标, 验收标准: 标准 || '产物能被验收人复述并指出可执行的一处改动' }
  }
  return {
    标题: '补齐最近一次失败',
    目标: '针对最近一次任务失败的原因给出可落地的修复方案，并指明验证方式',
    验收标准: '方案点名具体文件或模块，并给出可执行的一条验证步骤'
  }
}

export async function 立即派单(来源 = '自检派单'): Promise<悬赏单> {
  if (正在派单) {
    const 已有 = 列出悬赏(20).find((项) => 项.状态 === '执行中')
    if (已有) return 已有
  }
  正在派单 = true
  try {
    const 草稿 = await 生成草稿()
    const 图节点 = Math.max(1, 取定义('自检闭环')?.节点.length ?? 1)
    const 草稿格 = Math.min(10, 1 + 图节点)
    const 单 = 插入悬赏({
      id: 新id(),
      ...草稿,
      赏格: 草稿格,
      赏格依据: `派单预估：图 ${图节点} 个节点，基础 1 = ${草稿格}；通过验收后按真实运行复核`,
      来源
    })
    发(单, `已派单：${单.标题}`)

    const 运行 = await 跑这张图(单)
    const 产物 = 取运行产物(运行).slice(0, 4000)
    const 更新后 = 更新悬赏(单.id, {
      状态: 运行.状态 === '已完成' && 产物 ? '待验收' : '失败',
      运行id: 运行.id,
      产物,
      驳回理由: 运行.状态 === '已完成' ? '' : 运行日志末行(运行)
    })
    发(更新后 ?? 单, `执行结束：${更新后?.状态 ?? 单.状态}`)
    return 更新后 ?? 单
  } finally {
    正在派单 = false
  }
}

function 运行日志末行(运行: 编排运行): string {
  const 失败行 = 运行.日志.filter((行) => 行.includes('失败'))
  return 失败行.length ? 失败行[失败行.length - 1] : `运行状态：${运行.状态}`
}

async function 跑这张图(单: 悬赏单): Promise<编排运行> {
  return 执行编排('自检闭环', '悬赏派单', `${单.目标}\n验收标准：${单.验收标准}`)
}

/** 境界阶梯：门槛按新赏格尺度设，旧炼神账本不参与 */
const 境界阶梯 = [
  { 名: '炼气', 需: 0 },
  { 名: '筑基', 需: 40 },
  { 名: '通幽', 需: 100 },
  { 名: '金丹', 需: 200 },
  { 名: '元婴', 需: 360 },
  { 名: '化神', 需: 600 }
]

function 目标指纹(目标: string): string {
  return 目标.replace(/[\s，。、,.;：:（）()\-—_]/g, '').toLowerCase()
}

/**
 * 通过验收时按真实运行证据复核赏格：
 * 基础 1 + 成功节点 - 失败节点 + 时长加成（≥30s / ≥2min 各 1 格），封顶 10。
 * 同一目标若已通过过，结算 0 并在依据里写明，防止靠重复派单刷修为。
 */
function 复核赏格(单: 悬赏单): { 赏格: number; 依据: string } {
  const 运行 = 单.运行id ? 取运行(单.运行id) : null
  const 节点 = 运行 ? Object.values(运行.节点结果).filter((项) => 项.id !== '输入') : []
  const 成功 = 节点.filter((项) => 项.状态 === '已完成').length
  const 失败 = 节点.filter((项) => 项.状态 === '失败').length
  const 用时毫秒 = 运行 ? Math.max(0, (运行.结束时间 ?? Date.now()) - 运行.开始时间) : 0
  const 秒数 = Math.round(用时毫秒 / 1000)
  let 格 = 1 + 成功 - 失败
  const 时长注: string[] = []
  if (用时毫秒 >= 30_000) {
    格 += 1
    时长注.push(`${秒数}s ≥30s +1`)
  } else {
    时长注.push(`${秒数}s 未满 30s +0`)
  }
  if (用时毫秒 >= 120_000) {
    格 += 1
    时长注.push(`${秒数}s ≥2min +1`)
  }
  const 封顶前 = 格
  格 = Math.max(1, Math.min(10, 格))
  let 依据 = `基础 1 + 成功节点 ${成功} - 失败节点 ${失败} + 时长（${时长注.join('，')}） = ${格}`
  if (封顶前 > 10) 依据 += `（原 ${封顶前}，封顶 10）`
  if (!运行) 依据 = '没有运行记录可复核，按最低 1 格结算'

  const 指纹 = 目标指纹(单.目标)
  const 重复 = 列出悬赏(200).find(
    (项) => 项.id !== 单.id && 项.状态 === '已通过' && 目标指纹(项.目标) === 指纹
  )
  if (重复) {
    return { 赏格: 0, 依据: `同目标已于 ${new Date(重复.更新时间).toLocaleString('zh-CN')} 通过的悬赏「${重复.标题}」，重复不计修为；${依据}` }
  }
  return { 赏格: 格, 依据 }
}

export function 审批悬赏(id: string, 通过: boolean, 理由 = ''): 悬赏单[] {
  const 单 = 列出悬赏(200).find((项) => 项.id === id)
  if (!单) throw new Error('这条悬赏不存在')
  if (单.状态 !== '待验收') throw new Error(`只有待验收的悬赏能审批，当前是「${单.状态}」`)

  let 结算 = { 赏格: 0, 依据: '驳回，不计修为' }
  if (通过) {
    结算 = 复核赏格(单)
    记修为({ 悬赏id: 单.id, 标题: 单.标题, 赏格: 结算.赏格, 依据: 结算.依据 })
  }

  const 更新 = 更新悬赏(id, {
    状态: 通过 ? '已通过' : '已驳回',
    赏格: 结算.赏格,
    赏格依据: 结算.依据,
    驳回理由: 通过 ? '' : 理由.slice(0, 200) || '未写理由'
  })
  发(
    更新 ?? undefined,
    通过 ? `通过：${单.标题} · +${结算.赏格} 修为` : `驳回：${单.标题} · 不计修为`
  )
  return 列出悬赏()
}

/** 修为档案：境界、进度、本周获得、通过率与最近 20 条台账，全部当场算出 */
export function 取修为档案(): 修为档案 {
  const 汇 = 修为汇总()
  const 台 = 列出修为(20)
  const 列表 = 列出悬赏(200)
  const 已通过 = 列表.filter((项) => 项.状态 === '已通过' && 项.赏格 > 0).length
  const 已驳回 = 列表.filter((项) => 项.状态 === '已驳回').length
  let 序号 = 0
  for (let i = 0; i < 境界阶梯.length; i += 1) if (汇.总 >= 境界阶梯[i].需) 序号 = i
  const 当前 = 境界阶梯[序号]
  const 下一 = 境界阶梯[序号 + 1] ?? null
  const 进度 = 下一 ? Math.min(100, Math.max(0, ((汇.总 - 当前.需) / (下一.需 - 当前.需)) * 100)) : 100
  return {
    修为: 汇.总,
    境界序号: 序号,
    境界名: 当前.名,
    当前门槛: 当前.需,
    下一境界名: 下一?.名 ?? null,
    下一门槛: 下一?.需 ?? null,
    进度,
    还差: 下一 ? Math.max(0, 下一.需 - 汇.总) : 0,
    本周获得: 汇.本周,
    已通过,
    已驳回,
    通过率: 已通过 + 已驳回 ? Math.round((已通过 / (已通过 + 已驳回)) * 100) : 0,
    境界阶梯: 境界阶梯.map((阶, i) => ({ 名: 阶.名, 需: 阶.需, 已达: i <= 序号 })),
    台账: 台
  }
}

export function 删悬赏(id: string): 悬赏单[] {
  return 删除悬赏(id)
}

export function 自动派单开着(): boolean {
  return 读键值(自动键, '关') === '开'
}

export function 切换自动派单(开启: boolean): { 开启: boolean } {
  写键值(自动键, 开启 ? '开' : '关')
  if (开启) 启动自动派单调度()
  else 停止自动派单调度()
  return { 开启 }
}

export function 启动自动派单调度(): void {
  if (派单定时器) return
  try {
    派单租约 = 获取租约(派单租约域, 派单进程, 派单间隔毫秒 + 60_000)
  } catch {
    // 另一个实例正在派单，本实例不重复起调度
    return
  }
  派单定时器 = setInterval(() => {
    void 调度一次()
  }, 派单间隔毫秒)
}

export function 停止自动派单调度(): void {
  if (派单定时器) {
    clearInterval(派单定时器)
    派单定时器 = null
  }
  if (派单租约) {
    释放租约(派单租约)
    派单租约 = null
  }
}

async function 调度一次(): Promise<void> {
  if (!自动派单开着() || 正在派单) return
  if (派单租约) {
    try {
      派单租约 = 续租(派单租约, 派单间隔毫秒 + 60_000)
    } catch {
      停止自动派单调度()
      return
    }
  }
  const 统计 = 统计悬赏()
  // 手上已经有活就别再压单：待验收堆到 2 条就停
  if (统计.待验收 >= 2 || 统计.执行中 > 0) return
  try {
    await 立即派单('自动派单')
  } catch {
    // 调度失败不弹出打扰：失败会体现在悬赏单状态里
  }
}

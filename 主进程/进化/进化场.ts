import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type {
  进化候选,
  进化闭环结果,
  进化候选排名,
  进化进化场结果,
  进化验证结果,
  进化世界模型推演
} from '../../共享/类型'
import { 追加进化审计 } from './审计'
import { 写进化JSON, 进化目录 } from './数据'

export interface 进化场输入 {
  失败轨迹: string
  /** 目标驱动时的原始目标；只用于生成真实代码候选，不写进源码 */
  目标?: string
  /** 源码副本根；真实代码候选读取当前文件用 */
  源码根?: string
  /** 一次生成多少个候选；受设置预算约束 */
  候选数?: number
  预算?: number
  /** 闭环成功后是否回写原始源码根 */
  回写?: boolean
  /** 目标驱动时记录的目标 id */
  目标id?: string
}

export interface 进化场依赖 {
  生成种群(失败轨迹: string, 数量: number, 选项?: { 目标?: string; 源码根?: string }): 进化候选[]
  评估(候选: 进化候选): 进化世界模型推演
  /** 只跑确定性门，不创建快照、不写源码；用于并行预检 */
  预检(候选: 进化候选): Promise<进化验证结果>
  /** 胜者才进入真正的快照/应用/验证/提交 */
  跑闭环(候选: 进化候选): Promise<进化闭环结果>
  归档候选(候选: 进化候选, 场id: string): void
  追加审计(动作: string, 目标: string, 结果: string, 摘要: unknown): unknown
}

function 综合得分(风险: number, 价值: number, 预检通过: boolean): number {
  const 基础 = 价值 - 风险 * 0.7
  return Number((预检通过 ? 基础 : 基础 - 1).toFixed(3))
}

/**
 * 并行种群进化场。
 *
 * 一次生成 N 个候选，先并行跑确定性预检和世界模型，按“价值 - 0.7 × 风险”排序；
 * 只让首个通过预检的候选进入完整闭环（快照、应用、验证、基因），其余候选归档。
 * 这是候选级并行，不是把 N 份源码同时写进同一个工作区。
 */
export async function 执行进化场(输入: 进化场输入, 依赖: 进化场依赖): Promise<进化进化场结果> {
  const 起 = Date.now()
  const 预算 = Math.max(1, Math.min(8, Math.trunc(Number(输入?.预算) || 3)))
  const 数量 = Math.max(1, Math.min(预算, Math.trunc(Number(输入?.候选数) || 预算)))
  const 场id = `场-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`
  const 候选们 = 依赖.生成种群(String(输入?.失败轨迹 || '').trim(), 数量, {
    目标: String(输入?.目标 || '').trim() || undefined,
    源码根: String(输入?.源码根 || '').trim() || undefined
  })
  if (候选们.length === 0) throw new Error('进化场没有生成任何候选')

  const 预检们 = await Promise.all(
    候选们.map(async (候选) => {
      const 推演 = 依赖.评估(候选)
      let 验证: 进化验证结果 | null = null
      let 错误 = ''
      try {
        验证 = await 依赖.预检(候选)
      } catch (异常) {
        错误 = 异常 instanceof Error ? 异常.message : String(异常)
      }
      const 通过 = Boolean(验证?.通过)
      const 排名: 进化候选排名 = {
        候选id: 候选.id,
        标题: 候选.标题,
        风险分: 推演.风险.分数,
        价值分: 推演.价值分,
        建议: 推演.建议,
        综合得分: 综合得分(推演.风险.分数, 推演.价值分, 通过),
        预检通过: 通过,
        说明: 通过
          ? `预检 ${验证?.通过数}/${验证?.总数}；${推演.风险.因果链?.slice(-1)[0] || '无因果链'}`
          : 错误 || (验证 ? `预检 ${验证.通过数}/${验证.总数}：${验证.门.filter((项) => !项.通过).map((项) => 项.名称).join('、')}` : '预检未执行')
      }
      return { 候选, 推演, 排名, 通过 }
    })
  )

  const 排名 = 预检们
    .map((项) => 项.排名)
    .sort((甲, 乙) => 乙.综合得分 - 甲.综合得分 || 甲.风险分 - 乙.风险分)
  const 可胜者 = 排名.find((项) => 项.预检通过 && 项.建议 === '改')
  if (!可胜者) {
    for (const 项 of 预检们) 依赖.归档候选(项.候选, 场id)
    const 结果: 进化进化场结果 = {
      id: 场id,
      候选数: 候选们.length,
      预算,
      排名,
      胜者id: '',
      耗时毫秒: Date.now() - 起,
      说明: `没有候选同时通过预检与“值得改”门；${候选们.length} 个候选已归档，未创建快照`
    }
    写进化JSON(path.join(进化目录('进化场'), `${场id}.json`), 结果)
    追加进化审计('进化.进化场', 场id, '无胜者', { 排名 })
    return 结果
  }

  const 胜者 = 预检们.find((项) => 项.候选.id === 可胜者.候选id)
  if (!胜者) throw new Error('进化场排名与候选不一致')
  const 闭环 = await 依赖.跑闭环(胜者.候选)
  for (const 项 of 预检们) {
    if (项.候选.id !== 胜者.候选.id) 依赖.归档候选(项.候选, 场id)
  }
  const 结果: 进化进化场结果 = {
    id: 场id,
    候选数: 候选们.length,
    预算,
    排名,
    胜者id: 胜者.候选.id,
    结果: { ...闭环, 进化场id: 场id },
    耗时毫秒: Date.now() - 起,
    说明: `胜者 ${胜者.候选.id}：风险 ${胜者.推演.风险.分数}、价值 ${胜者.推演.价值分}；闭环 ${闭环.阶段}`
  }
  写进化JSON(path.join(进化目录('进化场'), `${场id}.json`), 结果)
  追加进化审计('进化.进化场', 场id, 闭环.ok ? '完成' : '未提交', {
    胜者: 胜者.候选.id,
    排名,
    闭环: 闭环.阶段
  })
  return 结果
}

/** 从进化场记录里取最近一场，供状态页展示 */
export function 最近进化场(): 进化进化场结果 | undefined {
  const 目录 = 进化目录('进化场')
  try {
    const 名 = fs
      .readdirSync(目录)
      .filter((项) => 项.endsWith('.json'))
      .sort()
      .pop()
    if (!名) return undefined
    return JSON.parse(fs.readFileSync(path.join(目录, 名), 'utf8')) as 进化进化场结果
  } catch {
    return undefined
  }
}

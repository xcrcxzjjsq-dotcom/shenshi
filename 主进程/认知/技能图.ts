/**
 * 技能图：只放纯函数，方便单测，也避免运行器/编译器/评估器各写一套 DAG 规则。
 */
import type { 认知技能步骤, 认知技能步骤类型 } from '../../共享/认知'

export function 取步骤类型(步骤: 认知技能步骤): 认知技能步骤类型 {
  if (步骤.类型 === '模型' || 步骤.类型 === '分支') return 步骤.类型
  return '工具'
}

export function 替换模板(文本: string, 输入: string, 上一步: string, 结果表: Record<string, string>): string {
  let 出 = String(文本 || '').replace(/\{\{\s*(输入|input)\s*\}\}/gi, 输入 || '')
  出 = 出.replace(/\{\{\s*(上一步|prev)\s*\}\}/gi, 上一步 || '')
  for (const [键, 值] of Object.entries(结果表)) {
    出 = 出.replace(new RegExp(`\\{\\{\\s*${键.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}\\}`, 'g'), 值)
  }
  return 出
}

export function 分支命中(步骤: 认知技能步骤, 结果表: Record<string, string>): boolean {
  const 条件 = 步骤.分支
  if (!条件) return true
  const 值 = String(结果表[条件.步骤] || '')
  if (typeof 条件.等于 === 'string') return 值 === 条件.等于
  if (typeof 条件.包含 === 'string') return 值.includes(条件.包含)
  if (typeof 条件.不包含 === 'string') return !值.includes(条件.不包含)
  return 值.length > 0
}

export interface 技能图结果 {
  ok: boolean
  错误: string[]
  层: string[][]
  顺序: string[]
}

/**
 * 校验并分层：同一层内没有相互依赖，可并行；有环、缺依赖、重复 id 都直接拒绝。
 */
export function 校验技能图(步骤们: 认知技能步骤[]): 技能图结果 {
  const 错误: string[] = []
  const 表 = new Map<string, 认知技能步骤>()
  for (const 步骤 of 步骤们) {
    const id = String(步骤.id || '').trim()
    if (!id) {
      错误.push('存在空步骤 id')
      continue
    }
    if (表.has(id)) 错误.push(`步骤 id 重复：${id}`)
    else 表.set(id, 步骤)
  }
  const 入度 = new Map<string, number>()
  const 后继 = new Map<string, string[]>()
  for (const id of 表.keys()) {
    入度.set(id, 0)
    后继.set(id, [])
  }
  for (const 步骤 of 表.values()) {
    const 依赖 = Array.from(new Set((步骤.依赖 || []).map(String)))
    for (const 依赖id of 依赖) {
      if (依赖id === 步骤.id) {
        错误.push(`步骤不能依赖自己：${步骤.id}`)
        continue
      }
      if (!表.has(依赖id)) {
        错误.push(`步骤 ${步骤.id} 依赖不存在：${依赖id}`)
        continue
      }
      入度.set(步骤.id, (入度.get(步骤.id) || 0) + 1)
      后继.get(依赖id)?.push(步骤.id)
    }
    if (取步骤类型(步骤) === '分支' && 步骤.分支?.步骤 && !表.has(步骤.分支.步骤)) {
      错误.push(`分支步骤 ${步骤.id} 判断了不存在的步骤：${步骤.分支.步骤}`)
    }
    if (
      取步骤类型(步骤) === '分支' &&
      步骤.分支?.步骤 &&
      表.has(步骤.分支.步骤) &&
      !依赖.includes(步骤.分支.步骤)
    ) {
      错误.push(`分支步骤 ${步骤.id} 必须依赖被判断步骤：${步骤.分支.步骤}`)
    }
  }
  const 当前 = Array.from(入度.entries()).filter(([, 值]) => 值 === 0).map(([id]) => id)
  const 顺序: string[] = []
  const 层: string[][] = []
  let 剩余 = 入度.size
  while (当前.length > 0) {
    const 本层 = 当前.splice(0).sort()
    层.push(本层)
    for (const id of 本层) {
      顺序.push(id)
      剩余 -= 1
      for (const 下游 of 后继.get(id) || []) {
        const 新值 = (入度.get(下游) || 0) - 1
        入度.set(下游, 新值)
        if (新值 === 0) 当前.push(下游)
      }
    }
  }
  if (剩余 > 0) 错误.push('技能步骤存在循环依赖')
  return { ok: 错误.length === 0, 错误, 层, 顺序 }
}

/** 取没有下游依赖的终态步骤，模型总结节点依赖它们即可等全部工具步骤结束。 */
export function 取终态步骤(步骤们: 认知技能步骤[]): string[] {
  const 被依赖 = new Set<string>()
  for (const 步骤 of 步骤们) for (const 依赖 of 步骤.依赖 || []) 被依赖.add(String(依赖))
  return 步骤们.map((步骤) => String(步骤.id)).filter((id) => id && !被依赖.has(id))
}

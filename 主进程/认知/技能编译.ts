/**
 * 技能编译器：把一次成功的任务轨迹压缩成可复用 DAG。
 *
 * 规则：
 * - 只编译成功步骤，不把失败动作写进技能；
 * - 参数先脱敏再落库；
 * - 工具必须仍然存在且参数是 JSON，才允许标为可执行；
 * - 独立只读步骤不强行串行，写/执行步骤保持依赖顺序；
 * - 编译结果只进入候选，必须经过结构检查、离线回放和只读影子验证才能进入影子/生效。
 */
import crypto from 'node:crypto'
import type {
  认知技能,
  认知技能步骤,
  认知评估检查项,
  认知评估结果,
  认知技能副作用,
  认知技能分支条件
} from '../../共享/认知'
import { 取任务 } from '../数据层/任务仓库'
import { 读取设置 } from '../数据层/设置仓库'
import { 脱敏文本 } from '../../共享/脱敏'
import { 工具定义 } from '../工具/注册'
import { 按来源任务取技能, 保存技能, 记录评估, 取技能 } from './仓库'
import { 取终态步骤, 取步骤类型, 校验技能图 } from './技能图'
import { 运行技能影子 } from './技能运行'

const 写工具 = /^(write_file|append_file|create_directory|coding_write|coding_patch|coding_patch_many|coding_move|delete_file|coding_delete)$/i
const 执行工具 = /^(run_command|coding_exec|shell|terminal|process)$/i
const 网络工具 = /^(web_search|web_fetch|search_web|browser|browser_open|browser_click|browser_type|fetch_url|download)$/i
const 敏感参数 = /(api[_-]?key|password|passwd|secret|authorization|credential)\s*["']?\s*[:=]\s*["']?[^\s"',}]{6,}/i

function 副作用(工具: string): 认知技能副作用 {
  if (写工具.test(工具)) return '写'
  if (执行工具.test(工具)) return '执行'
  if (网络工具.test(工具)) return '网络'
  return '只读'
}

function 取关键词(目标: string): string[] {
  const 词 = String(目标 || '')
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fa5]+/)
    .map((项) => 项.trim())
    .filter((项) => 项.length >= 2 && 项.length <= 18)
  return Array.from(new Set(词)).slice(0, 12)
}

function 名称(目标: string): string {
  const 文本 = String(目标 || '').replace(/\s+/g, ' ').trim()
  return 文本.length > 26 ? `${文本.slice(0, 26)}…` : 文本 || '未命名技能'
}

function 参数是对象(文本: string): boolean {
  try {
    const 值 = JSON.parse(文本 || '{}') as unknown
    return Boolean(值) && typeof 值 === 'object' && !Array.isArray(值)
  } catch {
    return false
  }
}

function 取工具步骤(步骤: 认知技能['步骤']): 认知技能['步骤'] {
  return (步骤 || []).filter((项) => 取步骤类型(项) === '工具')
}

function 可执行(技能: 认知技能): boolean {
  const 工具集 = new Set(工具定义.map((项) => 项.function.name))
  const 工具步骤 = 取工具步骤(技能.步骤)
  if (工具步骤.length === 0) return false
  if (工具步骤.some((项) => !工具集.has(项.工具) || !参数是对象(项.参数))) return false
  const 节点不完整 = 技能.步骤.some((项) => {
    if (取步骤类型(项) === '模型') return !String(项.提示 || '').trim()
    if (取步骤类型(项) === '分支') return !项.分支?.步骤
    return false
  })
  if (节点不完整) return false
  const 图 = 校验技能图(技能.步骤)
  return 图.ok
}

export function 编译任务为技能(runId: string): 认知技能 {
  const 已有 = 按来源任务取技能(runId)
  if (已有) return 已有
  const 任务 = 取任务(runId)
  if (!任务) throw new Error('任务不存在')
  if (任务.status !== '成功') throw new Error('只有成功任务才能编译为技能')
  const 成功步骤 = (任务.steps || []).filter((步骤) => 步骤.tool && 步骤.status === '成功')
  if (成功步骤.length < 2) throw new Error('成功步骤少于 2 步，不足以形成可复用技能')

  const 步骤: 认知技能步骤[] = 成功步骤.slice(0, 16).map((步骤, 序号) => {
    const 参数原文 = String(步骤.input || '{}').slice(0, 1800)
    const 工具 = String(步骤.tool || '').slice(0, 80)
    const 前一步 = 序号 > 0 ? 成功步骤[序号 - 1] : null
    const 引用前一步 = /\{\{\s*(上一步|prev|步骤-\d+)\s*\}\}/i.test(参数原文)
    const 需要依赖 =
      Boolean(前一步) &&
      (副作用(前一步?.tool || '') !== '只读' || 副作用(工具) !== '只读' || 引用前一步)
    return {
      id: `步骤-${序号 + 1}`,
      名称: String(步骤.title || 工具 || `步骤 ${序号 + 1}`).slice(0, 160),
      类型: '工具',
      工具,
      参数: 脱敏文本(参数原文),
      依赖: 需要依赖 ? [`步骤-${序号}`] : [],
      副作用: 副作用(工具),
      超时毫秒: 120_000,
      重试: 1
    }
  })
  const 不可用步骤 = 步骤.filter((项) => !工具定义.some((工具) => 工具.function.name === 项.工具) || !参数是对象(项.参数))
  const 现在 = Date.now()
  const 技能: 认知技能 = {
    id: crypto.randomUUID(),
    名称: 名称(任务.goal),
    说明: `由任务「${任务.goal.slice(0, 80)}」编译；${步骤.length} 个成功工具步骤，DAG 执行。`,
    版本: 1,
    状态: '候选',
    来源任务id: runId,
    触发: 取关键词(任务.goal),
    步骤,
    工作目录: 读取设置().workingDir || '',
    可执行: 不可用步骤.length === 0 && 校验技能图(步骤).ok,
    统计: { 样本数: 1, 成功数: 1, 失败数: 0, 最近运行: 现在, 影子样本数: 0, 影子成功数: 0 },
    创建时间: 现在,
    更新时间: 现在,
    最近评估: null
  }
  if (不可用步骤.length > 0) {
    技能.说明 += ` 其中 ${不可用步骤.length} 步的工具或参数当前不可用，暂不能自动执行。`
  }
  return 保存技能(技能)
}

/** 给技能追加模型总结节点：让工具 DAG 的最后一步之后自动生成结论。 */
export function 追加模型总结(id: string): 认知技能 {
  const 技能 = require技能(id)
  if (技能.步骤.some((项) => 取步骤类型(项) === '模型')) return 技能
  const 终态 = 取终态步骤(技能.步骤)
  if (终态.length === 0) throw new Error('技能没有可汇总的终态步骤')
  const 节点: 认知技能步骤 = {
    id: '模型总结',
    名称: '模型总结',
    类型: '模型',
    工具: '模型',
    参数: '{}',
    提示: `任务目标：${技能.名称}\n请基于以下步骤结果，用简洁中文给出最终结论；不要编造未出现的事实：\n{{上一步}}`,
    依赖: 终态,
    副作用: '只读',
    超时毫秒: 120_000,
    重试: 0
  }
  技能.步骤 = [...技能.步骤, 节点]
  技能.说明 = `${技能.说明}；已追加模型总结节点。`
  技能.可执行 = 可执行(技能)
  技能.状态 = '候选'
  技能.最近评估 = null
  技能.更新时间 = Date.now()
  return 保存技能(技能)
}

/**
 * 在指定步骤前插入分支节点：分支依赖被判断步骤，目标步骤改为依赖分支。
 * 这样分支未命中时目标及其下游会被跳过，而不是把整条技能判失败。
 */
export function 追加分支(id: string, 条件: 认知技能分支条件, 目标步骤?: string): 认知技能 {
  const 技能 = require技能(id)
  const 源 = 技能.步骤.find((项) => 项.id === String(条件.步骤 || ''))
  if (!源) throw new Error('分支判断的步骤不存在')
  const 有算子 = 条件.包含 !== undefined || 条件.等于 !== undefined || 条件.不包含 !== undefined
  if (!有算子) throw new Error('分支至少需要包含、等于或不包含中的一个条件')
  const 目标 = String(目标步骤 || '').trim()
  if (!目标) throw new Error('请选择分支控制的步骤')
  if (目标 === 源.id) throw new Error('分支不能控制被判断步骤本身')
  const 目标项 = 技能.步骤.find((项) => 项.id === 目标)
  if (!目标项) throw new Error('分支控制的步骤不存在')
  let 编号 = 技能.步骤.length + 1
  while (技能.步骤.some((项) => 项.id === `分支-${编号}`)) 编号 += 1
  const 节点: 认知技能步骤 = {
    id: `分支-${编号}`,
    名称: '分支判断',
    类型: '分支',
    工具: '分支',
    参数: '{}',
    分支: { ...条件, 步骤: 源.id },
    依赖: [源.id],
    副作用: '只读',
    超时毫秒: 30_000,
    重试: 0
  }
  const 旧依赖 = (目标项.依赖 || []).filter((项) => String(项) !== 源.id)
  目标项.依赖 = Array.from(new Set([...旧依赖, 节点.id]))
  const 位置 = 技能.步骤.indexOf(目标项)
  技能.步骤 = [...技能.步骤.slice(0, 位置), 节点, ...技能.步骤.slice(位置)]
  技能.说明 = `${技能.说明}；已插入分支「${节点.id}」，未命中时跳过「${目标项.名称}」。`
  技能.可执行 = 可执行(技能)
  技能.状态 = '候选'
  技能.最近评估 = null
  技能.更新时间 = Date.now()
  return 保存技能(技能)
}

/** 离线回放：不调用工具，只核对编译步骤与来源任务成功轨迹是否一致。 */
function 离线回放检查(技能: 认知技能): 认知评估检查项 {
  const 任务 = 取任务(技能.来源任务id)
  if (!任务) {
    return { 名称: '离线回放', 通过: false, 说明: '来源任务已不存在，无法证明技能轨迹' }
  }
  const 源步骤 = (任务.steps || []).filter((步骤) => 步骤.tool && 步骤.status === '成功')
  const 工具步骤 = 取工具步骤(技能.步骤)
  if (工具步骤.length === 0) return { 名称: '离线回放', 通过: false, 说明: '没有工具步骤可回放' }
  const 源工具 = 源步骤.slice(0, 工具步骤.length).map((项) => String(项.tool || ''))
  const 技工具 = 工具步骤.map((项) => String(项.工具 || ''))
  const 同序 = 源工具.length === 技工具.length && 源工具.every((工具, 序) => 工具 === 技工具[序])
  return {
    名称: '离线回放',
    通过: 同序,
    说明: 同序
      ? `与来源任务前 ${工具步骤.length} 个成功工具步骤同序`
      : `工具序列不一致：来源 ${源工具.join('→') || '空'}；技能 ${技工具.join('→') || '空'}`
  }
}

export async function 评估技能(id: string): Promise<认知评估结果> {
  const 技能 = require技能(id)
  const 工具集 = new Set(工具定义.map((项) => 项.function.name))
  const 检查: 认知评估检查项[] = []
  const 步骤 = 技能.步骤 || []
  const 工具步骤 = 取工具步骤(步骤)
  检查.push({
    名称: '步骤完整',
    通过: 工具步骤.length >= 2,
    说明: 工具步骤.length >= 2 ? `${工具步骤.length} 个工具步骤` : '至少需要 2 个工具步骤才具备复用价值'
  })
  const 缺工具 = 工具步骤.filter((项) => !工具集.has(项.工具))
  检查.push({
    名称: '工具仍可用',
    通过: 缺工具.length === 0,
    说明: 缺工具.length === 0 ? '全部工具都在当前工具清单中' : `缺失：${缺工具.map((项) => 项.工具).join('、')}`
  })
  const 坏参数 = 工具步骤.filter((项) => !参数是对象(项.参数))
  检查.push({
    名称: '参数可解析',
    通过: 坏参数.length === 0,
    说明: 坏参数.length === 0 ? '全部参数都是 JSON 对象' : `${坏参数.length} 个步骤的参数不是 JSON 对象`
  })
  const 泄露 = 步骤.filter((项) => 敏感参数.test(String(项.参数 || '') + String(项.提示 || '')))
  检查.push({
    名称: '无明文密钥',
    通过: 泄露.length === 0,
    说明: 泄露.length === 0 ? '参数与提示已脱敏' : `${泄露.length} 个步骤仍像包含明文密钥`
  })
  const 图 = 校验技能图(步骤)
  检查.push({
    名称: 'DAG 结构',
    通过: 图.ok,
    说明: 图.ok ? `${图.层.length} 层、${图.顺序.length} 个节点，可并行层已识别` : 图.错误.join('；')
  })
  const 节点不完整 = 步骤.filter((项) => {
    if (取步骤类型(项) === '模型') return !String(项.提示 || '').trim()
    if (取步骤类型(项) === '分支') return !项.分支?.步骤
    return false
  })
  检查.push({
    名称: '节点完整',
    通过: 节点不完整.length === 0,
    说明: 节点不完整.length === 0 ? '工具、模型、分支节点字段完整' : `${节点不完整.length} 个节点缺少提示词或分支条件`
  })
  const 模型节点数 = 步骤.filter((项) => 取步骤类型(项) === '模型').length
  const 分支节点数 = 步骤.filter((项) => 取步骤类型(项) === '分支').length
  检查.push({
    名称: '扩展节点边界',
    通过: true,
    说明:
      模型节点数 || 分支节点数
        ? `${模型节点数} 个模型节点、${分支节点数} 个分支节点：分支在运行器内判定，模型节点只在真实运行调用，不进入只读影子`
        : '没有模型或分支节点'
  })
  检查.push(离线回放检查(技能))
  const 高风险 = 工具步骤.filter((项) => 项.副作用 === '执行' || 项.副作用 === '写')
  检查.push({
    名称: '副作用可见',
    通过: true,
    说明: 高风险.length > 0 ? `包含 ${高风险.length} 个写/执行步骤，运行时会逐条落任务账本` : '只读或网络步骤'
  })

  let 影子: 认知评估结果['影子'] = undefined
  if (检查.every((项) => 项.通过) && 技能.可执行) {
    const 结果 = await 运行技能影子(id)
    const 执行 = !结果.message.includes('未执行影子')
    影子 = {
      执行,
      通过: 执行 && 结果.ok,
      样本: 执行 && 结果.ok ? 1 : 0,
      说明: 结果.message
    }
    检查.push({
      名称: '影子验证',
      通过: Boolean(影子.通过),
      说明: 影子.说明
    })
  } else {
    影子 = { 执行: false, 通过: false, 样本: 0, 说明: '前置检查未通过，未进入影子验证' }
    检查.push({ 名称: '影子验证', 通过: false, 说明: 影子.说明 })
  }

  const 通过项 = 检查.filter((项) => 项.通过).length
  const 结果: 认知评估结果 = {
    技能id: id,
    通过: 检查.every((项) => 项.通过),
    分数: 检查.length ? Math.round((通过项 / 检查.length) * 100) : 0,
    检查,
    影子,
    创建时间: Date.now()
  }
  记录评估(结果)
  if (结果.通过 && 技能.状态 === '候选') {
    // 影子验证会更新统计；这里重新取，避免用评估前的旧统计覆盖影子样本
    const 最新 = 取技能(id) || 技能
    最新.状态 = '影子'
    最新.更新时间 = Date.now()
    保存技能(最新)
  }
  return 结果
}

function require技能(id: string): 认知技能 {
  const 技能 = 取技能(id)
  if (!技能) throw new Error('技能不存在')
  return 技能
}

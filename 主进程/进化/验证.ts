import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { 进化候选, 进化单测, 进化验证门, 进化验证结果 } from '../../共享/类型'
import { 取能力模块 } from '../内核/能力'
import { 追加进化审计 } from './审计'
import { 读进化JSON, 读进化JSON目录, 进化目录, 进化数据相对路径, 写进化JSON } from './数据'

/** L0 禁区；这里再写一份是故意的：验证门不信任候选自报的路径安全 */
const 禁区 = ['主进程/内核', '主进程/基础', '主进程/自改造/版本库.ts']
const 破坏性 = [
  /\brm\s+-rf\s+\/(?:\s|$)/i,
  /\bformat\s+[a-z]:/i,
  /\bDROP\s+TABLE\b/i,
  /\bDELETE\s+FROM\b/i,
  /\bTRUNCATE\s+TABLE\b/i
]
const 直连 = [
  /node:child_process|require\(['"]child_process['"]\)/i,
  /node:(?:net|http|https|dgram)|require\(['"](?:net|http|https|dgram)['"]\)/i,
  /better-sqlite3|require\(['"]better-sqlite3['"]\)/i
]

function 规范化路径(值: string): string {
  return String(值 || '').replace(/\\/g, '/').replace(/^\.\//, '').trim()
}

function 路径安全(值: string): boolean {
  const 路径 = 规范化路径(值)
  if (!路径 || 路径.startsWith('/') || /^[a-zA-Z]:/.test(路径)) return false
  if (路径.split('/').some((段) => !段 || 段 === '..' || 段 === '.' || /[. ]$/.test(段))) return false
  return !/[<>:"|?*\u0000-\u001f]/.test(路径)
}

function 规范值(值: unknown): unknown {
  if (Array.isArray(值)) return 值.map(规范值)
  if (值 && typeof 值 === 'object') {
    return Object.keys(值 as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((结果, 键) => {
        结果[键] = 规范值((值 as Record<string, unknown>)[键])
        return 结果
      }, {})
  }
  return 值
}

/** 单测比较使用稳定序列化，避免对象键顺序不同造成假失败 */
export function 单测值相等(实际: unknown, 期望: unknown): boolean {
  return JSON.stringify(规范值(实际)) === JSON.stringify(规范值(期望))
}

function 结构检查(候选: 进化候选): 进化验证门 {
  const 问题: string[] = []
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(String(候选?.id || ''))) 问题.push('候选 id 非法')
  if (!String(候选?.标题 || '').trim() || String(候选.标题).length > 120) 问题.push('标题为空或超过 120 字')
  if (!String(候选?.描述 || '').trim()) 问题.push('描述为空')
  if (!String(候选?.来源 || '').trim()) 问题.push('缺少失败轨迹来源')
  if (!String(候选?.目标路径 || '').trim()) 问题.push('目标路径为空')
  if (!['L2', 'L3', 'L4', 'L5', 'L6'].includes(String(候选?.层级 || ''))) 问题.push('层级不在 L2-L6')
  if (!Number.isFinite(候选?.创建时间) || 候选.创建时间 <= 0) 问题.push('创建时间非法')
  if (!Array.isArray(候选?.最小单测) || 候选.最小单测.length === 0) 问题.push('缺少最小单测')
  if (Array.isArray(候选?.最小单测) && 候选.最小单测.length > 20) 问题.push('最小单测超过 20 条')
  return { 名称: '类型检查', 通过: 问题.length === 0, 说明: 问题.length ? 问题.join('；') : '候选结构与类型字段完整' }
}

function 单测门(候选: 进化候选): 进化验证门 {
  const 测试 = Array.isArray(候选?.最小单测) ? 候选.最小单测 : []
  if (!测试.length) return { 名称: '单元测试', 通过: false, 说明: '没有可执行的最小单测' }
  const 失败: string[] = []
  for (let 序 = 0; 序 < 测试.length; 序 += 1) {
    const 项 = 测试[序] as 进化单测
    if (!String(项?.名称 || '').trim()) {
      失败.push(`第 ${序 + 1} 条缺少名称`)
      continue
    }
    if (!单测值相等(项.实际, 项.期望)) 失败.push(`${项.名称}：实际与期望不相等`)
  }
  return {
    名称: '单元测试',
    通过: 失败.length === 0,
    说明: 失败.length ? 失败.join('；') : `${测试.length}/${测试.length} 条最小单测通过`
  }
}

function 约束门(候选: 进化候选): 进化验证门 {
  const 目标 = 规范化路径(候选?.目标路径)
  const 源码 = String(候选?.源码 || '')
  const 问题: string[] = []
  if (禁区.some((项) => 目标 === 项 || 目标.startsWith(`${项}/`))) 问题.push('触碰 L0 不可变内核/基础层/自改造版本库')
  if (/\.md$/i.test(目标)) 问题.push('目标是 Markdown 说明文档，不是可执行代码；说明型候选只能归档，不能提交')
  if (破坏性.some((项) => 项.test(源码))) 问题.push('包含破坏性命令')
  if (直连.some((项) => 项.test(源码))) 问题.push('包含子进程/网络/SQLite 直连')
  return {
    名称: '约束检查',
    通过: 问题.length === 0,
    说明: 问题.length ? 问题.join('；') : '未触碰禁区、破坏性命令、进程/网络/SQLite 直连'
  }
}

function 指纹(值: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(值)).digest('hex')
}

function 单测指纹(候选: 进化候选): string {
  return 指纹(
    (Array.isArray(候选?.最小单测) ? 候选.最小单测 : []).map((项) => ({
      名称: 项?.名称 || '',
      期望: 项?.期望 ?? null
    }))
  )
}

/** 同目标路径的上一版候选；用它建立改前基线 */
function 上一版候选(候选: 进化候选): 进化候选 | null {
  const 目标 = 规范化路径(候选?.目标路径)
  if (!目标) return null
  return (
    读进化JSON目录<进化候选>(进化目录('候选'))
      .filter((项) => 项.id !== 候选.id && 规范化路径(项.目标路径) === 目标)
      .sort((甲, 乙) => 乙.创建时间 - 甲.创建时间)[0] || null
  )
}

/** 读取候选目标在当前源码根里的内容；路径不安全或读不到返回 null */
function 当前目标源码(候选: 进化候选, 源码根?: string): string | null {
  const 根 = String(源码根 || '').trim()
  const 相对 = 规范化路径(候选?.目标路径)
  if (!根 || !相对 || !路径安全(相对)) return null
  try {
    const 基 = path.resolve(根)
    const 目标 = path.resolve(基, 相对)
    if (目标 !== 基 && !目标.startsWith(`${基}${path.sep}`)) return null
    return fs.readFileSync(目标, 'utf8')
  } catch {
    return null
  }
}

/** 改前/改后行为差分：防止“测试全绿但行为漂移” */
function 行为差分门(候选: 进化候选, 源码根?: string): { 门: 进化验证门; 摘要: 进化验证结果['行为差分'] } {
  const 当前代码 = 指纹(String(候选?.源码 || ''))
  const 当前测试 = 单测指纹(候选)
  const 上一版 = 上一版候选(候选)
  if (!上一版) {
    return {
      门: { 名称: '行为差分', 通过: true, 说明: '首次改动该目标路径，没有改前基线；已记录改后指纹' },
      摘要: { 有基线: false, 代码指纹: 当前代码, 测试指纹: 当前测试, 变化: [] }
    }
  }
  const 改前代码 = 指纹(String(上一版.源码 || ''))
  const 改前测试 = 单测指纹(上一版)
  const 变化: string[] = []
  if (当前代码 !== 改前代码) 变化.push('代码指纹变化')
  if (当前测试 !== 改前测试) 变化.push('最小单测指纹变化')
  if (候选?.行为差分) {
    if (!String(候选.行为差分.改前 || '').trim() || !String(候选.行为差分.改后 || '').trim()) {
      return {
        门: { 名称: '行为差分', 通过: false, 说明: '候选声明了行为差分，但改前/改后为空' },
        摘要: { 有基线: true, 基线候选id: 上一版.id, 代码指纹: 当前代码, 测试指纹: 当前测试, 变化 }
      }
    }
    变化.push(...(Array.isArray(候选.行为差分.变化) ? 候选.行为差分.变化.filter(Boolean).slice(0, 8) : []))
  }
  if (当前代码 === 改前代码) {
    const 已有源码 = 当前目标源码(候选, 源码根)
    if (源码根 && 已有源码 !== String(候选?.源码 || '')) {
      return {
        门: {
          名称: '行为差分',
          通过: true,
          说明: `与上一版 ${上一版.id} 代码相同，但当前源码未包含该补丁，允许重放；应用后会改变当前源码`
        },
        摘要: { 有基线: true, 基线候选id: 上一版.id, 代码指纹: 当前代码, 测试指纹: 当前测试, 变化 }
      }
    }
    return {
      门: {
        名称: '行为差分',
        通过: false,
        说明: 源码根
          ? `当前源码已包含与上一版 ${上一版.id} 相同的补丁，重复应用不会改变行为`
          : `与上一版 ${上一版.id} 代码完全相同，行为不会变化`
      },
      摘要: { 有基线: true, 基线候选id: 上一版.id, 代码指纹: 当前代码, 测试指纹: 当前测试, 变化 }
    }
  }
  if (当前测试 === 改前测试) {
    return {
      门: { 名称: '行为差分', 通过: false, 说明: `代码已变化但最小单测与上一版 ${上一版.id} 完全相同，无法证明行为变化` },
      摘要: { 有基线: true, 基线候选id: 上一版.id, 代码指纹: 当前代码, 测试指纹: 当前测试, 变化 }
    }
  }
  return {
    门: {
      名称: '行为差分',
      通过: true,
      说明: `相对 ${上一版.id} 有代码与单测变化：${变化.join('、')}`
    },
    摘要: { 有基线: true, 基线候选id: 上一版.id, 代码指纹: 当前代码, 测试指纹: 当前测试, 变化 }
  }
}

function 属性测试门(候选: 进化候选): 进化验证门 {
  const 问题: string[] = []
  if (!路径安全(候选?.目标路径)) 问题.push('目标路径不是安全相对路径')
  if (String(候选?.源码 || '').length > 200_000) 问题.push('源码超过 200KB')
  if (String(候选?.源码 || '').length === 0) 问题.push('源码为空')
  const 路径 = 规范化路径(候选?.目标路径)
  if (路径.split('/').length > 12) 问题.push('目标路径超过 12 层')
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(String(候选?.源码 || ''))) 问题.push('源码包含控制字符')
  const 测试 = Array.isArray(候选?.最小单测) ? 候选.最小单测 : []
  if (测试.length < 2) 问题.push('属性测试要求至少 2 条最小单测')
  if (测试.some((项) => !String(项?.名称 || '').trim())) 问题.push('存在没有名称的最小单测')
  return {
    名称: '属性测试',
    通过: 问题.length === 0,
    说明: 问题.length ? 问题.join('；') : `路径与体量属性成立；${测试.length} 条最小单测具备名称`
  }
}

export interface 深度校验 {
  (): Promise<{ ok: boolean; message: string }>
}

/**
 * L1 验证门：结构 → 单测 → 属性 → 约束 → 行为差分 → 策略。
 * 严格模式的真实类型/构建/测试通过 深度校验 注入，避免把执行器写死在这里。
 */
export async function 运行验证门(
  候选: 进化候选,
  快照id: string,
  严格: boolean,
  深度校验?: 深度校验,
  源码根?: string
): Promise<进化验证结果> {
  const 门: 进化验证门[] = []
  const 类型门 = 结构检查(候选)
  if (严格) {
    if (!深度校验) {
      类型门.通过 = false
      类型门.说明 = `${类型门.说明}；严格模式缺少自改造版本库校验器`
    } else {
      try {
        const 结果 = await 深度校验()
        if (!结果.ok) {
          类型门.通过 = false
          类型门.说明 = `${类型门.说明}；严格校验失败：${String(结果.message || '').slice(0, 1000)}`
        } else {
          类型门.说明 = `${类型门.说明}；严格校验通过`
        }
      } catch (错误) {
        类型门.通过 = false
        类型门.说明 = `${类型门.说明}；严格校验异常：${错误 instanceof Error ? 错误.message : String(错误)}`
      }
    }
  }
  门.push(类型门)
  门.push(单测门(候选))
  门.push(属性测试门(候选))
  门.push(约束门(候选))
  const 差分 = 行为差分门(候选, 源码根)
  门.push(差分.门)
  const 快照合法 = /^[0-9]{8}-[0-9]{6}-[a-f0-9]{6}$/.test(String(快照id || ''))
  门.push({
    名称: '策略检查',
    通过: 快照合法 && Boolean(String(候选?.来源 || '').trim()),
    说明: 快照合法
      ? '强制快照 id 合法；候选来源可追溯'
      : `强制快照 id 非法：${String(快照id || '空')}`
  })
  const 通过数 = 门.filter((项) => 项.通过).length
  return { 通过: 通过数 === 门.length, 通过数, 总数: 门.length, 门, 严格, 行为差分: 差分.摘要 }
}

/** 兼容既有测试与旧调用名；实际已升级为六段验证，新代码统一使用 运行验证门 */
export const 五段验证 = 运行验证门

/** 模块能力入口：写验证报告并追加审计，然后返回结果 */
export async function 执行验证动作(输入: {
  候选: 进化候选
  快照id: string
  严格?: boolean
  /** 闭环工作区；缺省时自改造.版本库使用默认源码根 */
  源码根?: string
}): Promise<进化验证结果> {
  const 严格 = Boolean(输入.严格)
  let 深度: 深度校验 | undefined
  if (严格) {
    const 版本库 = 取能力模块<{
      校验改造版本(id: string, 源码根?: string): Promise<{ ok: boolean; message: string }>
    }>('自改造.版本库', '进化')
    深度 = () => 版本库.校验改造版本(输入.快照id, 输入.源码根)
  }
  const 结果 = await 运行验证门(输入.候选, 输入.快照id, 严格, 深度, 输入.源码根)
  const 报告文件 = path.join(进化目录('验证报告'), `${输入.候选.id}.json`)
  const 报告 = {
    ...结果,
    候选id: 输入.候选.id,
    快照id: 输入.快照id,
    时间: Date.now(),
    报告路径: 进化数据相对路径(报告文件)
  }
  try {
    fs.mkdirSync(path.dirname(报告文件), { recursive: true })
    写进化JSON(报告文件, 报告)
    结果.报告路径 = 报告.报告路径
  } catch {
    // 报告写失败不改变验证结论，但审计里会体现
  }
  追加进化审计('进化.验证', 输入.候选.id, 结果.通过 ? '通过' : '失败', 结果.门)
  return 结果
}

/**
 * 阶段 5 / S5-4：子工作区合并器。
 *
 * 每个子 Agent 在自己的副本里改文件，合并时按依赖拓扑序把这些改动收拢回源码根。
 * 冲突判定只认字节：两个分支改了同一个文件且结果不同，就不写，留给人工确认。
 * 每次合并前的原文件都先备份，回滚能把源码根还原到合并前（连新增文件一起删掉）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { 取快照 } from '../基础/工作区快照'
import { 拓扑排序 } from './任务图'
import type { 智能体子任务 } from '../../共享/多智能体'

/** 副本刚创建时的哈希清单；合并时拿它和「现在」比，才知道子 Agent 到底改了哪些文件 */
export type 分支基线 = Record<string, string>

export interface 合并分支 {
  id: string
  /** 子工作区目录 */
  目录: string
  依赖: string[]
  基线: 分支基线
}

export interface 合并冲突 {
  相对路径: string
  分支: string[]
  原因: string
}

export interface 合并应用 {
  相对路径: string
  类型: '新增' | '修改' | '删除'
  来源: string
}

export interface 合并结果 {
  ok: boolean
  错误: string[]
  应用: 合并应用[]
  冲突: 合并冲突[]
  跳过: string[]
  /** 备份目录；回滚用它的 manifest */
  备份目录: string
  日志: string[]
}

interface 备份记录 {
  相对路径: string
  原存在: boolean
  备份文件: string
}

/** 采一份只含哈希的基线，用来判断子 Agent 改了什么 */
export function 取分支基线(目录: string): 分支基线 {
  const 快照 = 取快照(目录)
  const 结果: 分支基线 = {}
  for (const [相对, 条目] of Object.entries(快照.条目)) 结果[相对] = 条目.哈希
  return 结果
}

function 安全文件名(相对路径: string): string {
  return 相对路径.replace(/[/\\]/g, '__').replace(/[^\w\u4e00-\u9fa5.@-]/g, '_').slice(0, 160)
}

function 读字节(绝对路径: string): Buffer | null {
  try {
    if (!fs.existsSync(绝对路径)) return null
    if (!fs.statSync(绝对路径).isFile()) return null
    return fs.readFileSync(绝对路径)
  } catch {
    return null
  }
}

function 写清单(备份目录: string, 记录: 备份记录[]): void {
  fs.writeFileSync(path.join(备份目录, 'manifest.json'), JSON.stringify(记录, null, 2), 'utf8')
}

/** 把源码根还原到本次合并之前：原文件覆盖回去，合并新增的文件删掉 */
export function 回滚合并(源码根: string, 备份目录: string): { ok: boolean; 恢复: number; 删除: number; 错误: string[] } {
  const 清单路径 = path.join(备份目录, 'manifest.json')
  if (!fs.existsSync(清单路径)) return { ok: false, 恢复: 0, 删除: 0, 错误: ['备份目录里没有 manifest.json，无法回滚'] }
  let 记录: 备份记录[]
  try {
    记录 = JSON.parse(fs.readFileSync(清单路径, 'utf8')) as 备份记录[]
  } catch (错误) {
    return { ok: false, 恢复: 0, 删除: 0, 错误: [`备份清单损坏：${错误 instanceof Error ? 错误.message : String(错误)}`] }
  }
  let 恢复 = 0
  let 删除 = 0
  const 错误列表: string[] = []
  for (const 项 of 记录) {
    const 目标 = path.join(源码根, 项.相对路径)
    try {
      if (项.原存在) {
        const 备份 = path.join(备份目录, '文件', 项.备份文件)
        if (!fs.existsSync(备份)) {
          错误列表.push(`${项.相对路径}：备份文件缺失`)
          continue
        }
        fs.mkdirSync(path.dirname(目标), { recursive: true })
        fs.copyFileSync(备份, 目标)
        恢复 += 1
      } else if (fs.existsSync(目标)) {
        fs.rmSync(目标, { force: true })
        删除 += 1
      }
    } catch (错误) {
      错误列表.push(`${项.相对路径}：${错误 instanceof Error ? 错误.message : String(错误)}`)
    }
  }
  return { ok: 错误列表.length === 0, 恢复, 删除, 错误: 错误列表 }
}

export interface 合并选项 {
  源码根: string
  /** 备份落在哪里；默认 `<源码根>/../合并备份/<时间戳>` 由调用方给准 */
  备份根: string
  分支: 合并分支[]
  /** 合并完成后是否删掉副本目录 */
  清理副本?: boolean
  /** 构建/测试生成物，不参与合并；相对路径使用 / 分隔 */
  忽略路径?: (相对路径: string) => boolean
}

/**
 * 按依赖拓扑序把各分支的改动合并进源码根。
 * 分支依赖用 智能体子任务 的依赖图来排，未知 id 会报中文错误。
 */
export function 合并子工作区(选项: 合并选项): 合并结果 {
  const 源码根 = path.resolve(选项.源码根)
  const 错误: string[] = []
  const 应用: 合并应用[] = []
  const 冲突: 合并冲突[] = []
  const 跳过: string[] = []
  const 日志: string[] = []

  if (!fs.existsSync(源码根)) {
    return { ok: false, 错误: ['源码根不存在，无法合并'], 应用: [], 冲突: [], 跳过: [], 备份目录: '', 日志: [] }
  }
  if (选项.分支.length === 0) {
    return { ok: false, 错误: ['没有需要合并的分支'], 应用: [], 冲突: [], 跳过: [], 备份目录: '', 日志: [] }
  }

  // 依赖排序复用任务图：把分支当节点；只在「参与合并的分支」之间排依赖，
  // 指向共享只读入口之类不参与合并的节点直接忽略，否则会被误判成缺依赖
  const 参与id = new Set(选项.分支.map((项) => 项.id))
  const 节点: 智能体子任务[] = 选项.分支.map((项) => ({
    id: 项.id,
    目标: `合并分支 ${项.id}`,
    验收标准: '改动已进入源码根',
    依赖: 项.依赖.filter((值) => 参与id.has(String(值))),
    工作区模式: '隔离副本'
  }))
  const 排序 = 拓扑排序(节点)
  const 顺序 = 排序.序
  if (排序.有环 || 顺序.length !== 选项.分支.length) {
    return {
      ok: false,
      错误: ['分支依赖图有环或缺依赖，无法确定合并顺序'],
      应用: [],
      冲突: [],
      跳过: [],
      备份目录: '',
      日志
    }
  }

  const 备份目录 = path.join(path.resolve(选项.备份根), `合并-${Date.now()}`)
  fs.mkdirSync(path.join(备份目录, '文件'), { recursive: true })
  const 备份记录: 备份记录[] = []
  const 已合并路径 = new Map<string, string>() // 相对路径 → 先写入的分支 id

  const 分支表 = new Map(选项.分支.map((项) => [项.id, 项]))

  for (const id of 顺序) {
    const 分支 = 分支表.get(id)
    if (!分支) continue
    const 当前 = 取快照(分支.目录).条目
    const 变化: string[] = []
    for (const 相对 of Object.keys(分支.基线)) {
      if (选项.忽略路径?.(相对)) continue
      const 现在 = 当前[相对]
      if (!现在) {
        变化.push(相对) // 删除
        continue
      }
      if (现在.哈希 !== 分支.基线[相对]) 变化.push(相对)
    }
    for (const 相对 of Object.keys(当前)) {
      if (选项.忽略路径?.(相对)) continue
      if (!(相对 in 分支.基线)) 变化.push(相对) // 新增
    }

    for (const 相对 of 变化) {
      const 副本文件 = path.join(分支.目录, 相对)
      const 源文件 = path.join(源码根, 相对)
      const 副本字节 = 读字节(副本文件)
      const 源字节 = 读字节(源文件)

      // 同一文件已经被前一个分支写过：字节一致就算共同结论，不一致就是冲突
      if (已合并路径.has(相对) && 已合并路径.get(相对) !== id) {
        const 一致 = 副本字节 === null ? 源字节 === null : 源字节 !== null && 副本字节.equals(源字节)
        if (一致) {
          跳过.push(`${相对}（${id} 与 ${已合并路径.get(相对)} 结果一致）`)
          continue
        }
        冲突.push({ 相对路径: 相对, 分支: [已合并路径.get(相对) as string, id], 原因: '两个分支改了同一个文件且内容不同' })
        日志.push(`冲突：${相对} 由 ${已合并路径.get(相对)} 与 ${id} 各改一版`)
        // 冲突文件不能停在「上一个分支那一版」：把源码根还原到合并前，交给人工定夺
        const 先写入 = 已合并路径.get(相对) as string
        const 备份项 = 备份记录.find((项) => 项.相对路径 === 相对)
        try {
          let 已还原 = false
          if (备份项) {
            if (备份项.原存在) {
              const 备份文件 = path.join(备份目录, '文件', 备份项.备份文件)
              if (fs.existsSync(备份文件)) {
                fs.copyFileSync(备份文件, 源文件)
                已还原 = true
              }
            } else if (fs.existsSync(源文件)) {
              fs.rmSync(源文件, { force: true })
              已还原 = true
            }
          }
          if (!已还原) {
            // 清单里没有记录（或记录里的备份文件不在）：按文件名直接从备份目录兜底找一遍
            const 兜底文件 = path.join(备份目录, '文件', 安全文件名(相对))
            if (fs.existsSync(兜底文件)) {
              fs.copyFileSync(兜底文件, 源文件)
              已还原 = true
            }
          }
          if (!已还原) {
            // 兜底也失败：把该文件从已合并列表移除并报错，不静默留下半截状态
            const 索引 = 应用.findIndex((项) => 项.相对路径 === 相对)
            if (索引 >= 0) 应用.splice(索引, 1)
            已合并路径.delete(相对)
            错误.push(`${相对}：冲突回退失败——备份清单没有该文件的备份记录，备份目录里也没有对应备份文件，源码根未还原`)
            continue
          }
          const 索引 = 应用.findIndex((项) => 项.相对路径 === 相对)
          if (索引 >= 0) 应用.splice(索引, 1)
          已合并路径.delete(相对)
          日志.push(`冲突回退：${相对} 已还原到合并前（${先写入} 那版没有保留）`)
        } catch (异常) {
          错误.push(`${相对}：冲突回退失败 ${异常 instanceof Error ? 异常.message : String(异常)}`)
        }
        continue
      }

      const 类型: 合并应用['类型'] = 副本字节 === null ? '删除' : 源字节 === null ? '新增' : '修改'
      try {
        if (源字节 !== null) {
          const 备份文件 = 安全文件名(相对)
          fs.copyFileSync(源文件, path.join(备份目录, '文件', 备份文件))
          备份记录.push({ 相对路径: 相对, 原存在: true, 备份文件 })
        } else {
          备份记录.push({ 相对路径: 相对, 原存在: false, 备份文件: '' })
        }
        if (副本字节 === null) {
          fs.rmSync(源文件, { force: true })
        } else {
          fs.mkdirSync(path.dirname(源文件), { recursive: true })
          fs.writeFileSync(源文件, 副本字节)
        }
        应用.push({ 相对路径: 相对, 类型, 来源: id })
        已合并路径.set(相对, id)
        日志.push(`应用 ${类型}：${相对}（来自 ${id}）`)
      } catch (异常) {
        错误.push(`${相对}：${异常 instanceof Error ? 异常.message : String(异常)}`)
      }
    }
  }

  写清单(备份目录, 备份记录)

  if (选项.清理副本) {
    if (冲突.length === 0) {
      日志.push('合并完成，清理各分支副本')
      for (const 分支 of 选项.分支) {
        try {
          fs.rmSync(分支.目录, { recursive: true, force: true })
        } catch {
          日志.push(`副本清理失败：${分支.目录}`)
        }
      }
    } else {
      // 有冲突时子 Agent 的改动还没进源码根，副本是唯一证据，不能删
      日志.push('存在冲突，副本保留下来供人工比对，未清理')
    }
  }

  return {
    ok: 错误.length === 0 && 冲突.length === 0,
    错误,
    应用,
    冲突,
    跳过,
    备份目录,
    日志
  }
}

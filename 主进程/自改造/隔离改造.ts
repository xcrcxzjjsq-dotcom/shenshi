/**
 * 阶段 5 / S5-5b：自改造隔离化。
 *
 * 原路径是「快照 → 原地改源码根 → 校验 → 失败用快照写回」。中间那一步会让用户的源码根
 * 在一段时间里处于半成品状态。这里改成：改在副本里，门槛也在副本里跑，通过了才合并回源码根；
 * 没通过就把副本删掉，源码根一次都没被碰过。
 *
 * 校验器由调用方注入：生产用 typecheck + build + 自动测试，测试用桩。
 */
import fs from 'node:fs'
import path from 'node:path'
import type { 分支基线 } from '../智能体/合并器'
import { 取能力模块 } from '../内核/能力'

// 智能体能力经内核派发，调用方 '自改造'
const 子工作区 = 取能力模块<typeof import('../智能体/子工作区')>('智能体.子工作区', '自改造')
const 合并器 = 取能力模块<typeof import('../智能体/合并器')>('智能体.合并器', '自改造')
const { 创建子工作区, 清理子工作区 } = 子工作区
const { 合并子工作区, 回滚合并, 取分支基线 } = 合并器

export interface 隔离改造校验结果 {
  ok: boolean
  message: string
}

export type 隔离改造校验器 = (副本目录: string) => Promise<隔离改造校验结果>

export interface 准备隔离改造选项 {
  源码根: string
  副本目录: string
}

export interface 活动隔离改造 {
  会话id: string
  版本id: string
  副本: string
  基线: 分支基线
}

/** 会话 → 当前隔离改造；代理循环据此把工具根切到副本 */
const 活动改造 = new Map<string, 活动隔离改造>()

export function 注册隔离改造(信息: 活动隔离改造): void {
  活动改造.set(信息.会话id, 信息)
}

export function 取隔离改造(会话id: string): 活动隔离改造 | null {
  return 活动改造.get(会话id) ?? null
}

export function 取隔离改造按版本(版本id: string): 活动隔离改造 | null {
  for (const 项 of 活动改造.values()) if (项.版本id === 版本id) return 项
  return null
}

export function 结束隔离改造(会话id: string): void {
  活动改造.delete(会话id)
}

export interface 隔离改造准备 {
  副本: string
  基线: 分支基线
  复制文件数: number
  复制字节: number
  依赖链接: string
}

export function 准备隔离改造(选项: 准备隔离改造选项): 隔离改造准备 {
  if (!选项.副本目录) throw new Error('没有给出隔离改造的副本目录')
  const 副本 = 创建子工作区(选项.源码根, 选项.副本目录)
  return {
    副本: 副本.目录,
    基线: 取分支基线(副本.目录),
    复制文件数: 副本.复制文件数,
    复制字节: 副本.复制字节,
    依赖链接: 副本.依赖链接
  }
}

export interface 校验并收拢选项 {
  源码根: string
  副本: string
  基线: 分支基线
  备份根: string
  校验器: 隔离改造校验器
  /** 合并冲突时是否自动撤掉合并且保留副本，让你人工看 */
  冲突时保留副本?: boolean
}

export interface 校验并收拢结果 {
  ok: boolean
  message: string
  应用: { 相对路径: string; 类型: string }[]
  冲突: { 相对路径: string; 分支: string[] }[]
  备份目录: string
  副本已删除: boolean
}

/** 在副本上跑门槛；通过才合并回源码根，不通过只删副本 */
export async function 校验并收拢(选项: 校验并收拢选项): Promise<校验并收拢结果> {
  let 校验: 隔离改造校验结果
  try {
    校验 = await 选项.校验器(选项.副本)
  } catch (错误) {
    校验 = { ok: false, message: `校验器异常：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }

  if (!校验.ok) {
    let 副本已删除 = false
    try {
      清理子工作区(选项.副本)
      副本已删除 = true
    } catch {
      // 副本清理失败时保留目录，便于排查；源码根本来就没被写
    }
    return {
      ok: false,
      message: `校验未通过，源码根保持原样：${校验.message}`,
      应用: [],
      冲突: [],
      备份目录: '',
      副本已删除
    }
  }

  const 合并 = 合并子工作区({
    源码根: 选项.源码根,
    备份根: 选项.备份根,
    分支: [{ id: '自改造', 目录: 选项.副本, 依赖: [], 基线: 选项.基线 }],
    清理副本: false,
    // 校验过程会生成 dist、.测试输出 和沙箱启动器 exe；这些不是改造内容，不能随合并回源码根。
    忽略路径: (相对) =>
      /^(?:\.测试输出|dist-main|dist-renderer|发布包|coverage|build|release)(?:\/|$)/.test(相对) ||
      相对 === '资源/沙箱/沙箱启动器.exe'
  })

  if (合并.冲突.length > 0 || 合并.错误.length > 0) {
    // 合并没有全部成功：先回滚已写入的部分，再把副本留给你看
    if (合并.应用.length > 0 && 合并.备份目录) 回滚合并(选项.源码根, 合并.备份目录)
    let 副本已删除 = false
    if (!选项.冲突时保留副本) {
      try {
        清理子工作区(选项.副本)
        副本已删除 = true
      } catch {
        // 同上
      }
    }
    return {
      ok: false,
      message: `校验通过但收拢失败，源码根已回滚：${[...合并.冲突.map((项) => `${项.相对路径} 冲突`), ...合并.错误].join('；')}`,
      应用: [],
      冲突: 合并.冲突.map((项) => ({ 相对路径: 项.相对路径, 分支: 项.分支 })),
      备份目录: 合并.备份目录,
      副本已删除
    }
  }

  let 副本已删除 = false
  try {
    清理子工作区(选项.副本)
    副本已删除 = true
  } catch {
    // 副本残留由 24h 扫描兜底
  }

  return {
    ok: true,
    message: `校验通过并已收拢：${合并.应用.length} 个文件${合并.应用.length > 0 ? '（' + 合并.应用.map((项) => `${项.类型} ${项.相对路径}`).join('、') + '）' : ''}`,
    应用: 合并.应用.map((项) => ({ 相对路径: 项.相对路径, 类型: 项.类型 })),
    冲突: [],
    备份目录: 合并.备份目录,
    副本已删除
  }
}

/** 放弃一次隔离改造：只删副本，源码根不动 */
export function 放弃隔离改造(副本: string): { ok: boolean; 已删除: boolean; 删除文件数: number; message: string } {
  if (!fs存在(副本)) return { ok: true, 已删除: false, 删除文件数: 0, message: '副本已不存在，无需清理' }
  try {
    const 记录 = 清理子工作区(副本)
    return { ok: true, 已删除: 记录.已删除, 删除文件数: 记录.删除文件数, message: `已删除副本 ${path.basename(副本)}` }
  } catch (错误) {
    return { ok: false, 已删除: false, 删除文件数: 0, message: `副本清理失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

function fs存在(目录: string): boolean {
  try {
    return path.isAbsolute(目录) && fs.existsSync(目录)
  } catch {
    return false
  }
}

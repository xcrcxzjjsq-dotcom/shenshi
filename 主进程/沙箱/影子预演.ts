import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { 数据子目录 } from '../基础/数据根'

import { 隔离删除 } from './提交'

import { 取能力模块 } from '../内核/能力'
const 审计链 = 取能力模块<typeof import('../数据层/审计链')>('数据层.审计链', '沙箱')
const { 追加审计 } = 审计链
const 版本库 = 取能力模块<typeof import('../数据层/版本库')>('数据层.版本库', '沙箱')
const { 记录文件版本 } = 版本库


/**
 * 命令级影子预演。
 *
 * 思路：把工作目录复制到一个临时影子目录，命令在影子目录里由 AppContainer 试跑一次；
 * 真实工作目录在预演阶段不授予任何访问权，所以命令碰不到真实文件。
 * 试跑成功后，只把「影子相对真实有差异的文件」同步回主工作区，删除动作走隔离区。
 * 试跑失败则不提交任何东西，模型拿到的是一份预演报告。
 */

export const 预演上限字节 = 300 * 1024 * 1024
export const 预演上限文件 = 5000
const 单文件上限 = 100 * 1024 * 1024

interface 清单项 {
  相对: string
  字节: number
  修改时间: number
}

function 扫描(根: string, 上限字节 = 预演上限字节, 上限文件 = 预演上限文件): 清单项[] | null {
  const 清单: 清单项[] = []
  let 累计 = 0
  const 递归 = (目录: string): boolean => {
    let 项们: fs.Dirent[]
    try {
      项们 = fs.readdirSync(目录, { withFileTypes: true })
    } catch {
      return true
    }
    for (const 项 of 项们) {
      const 全 = path.join(目录, 项.name)
      if (项.isSymbolicLink()) continue
      if (项.isDirectory()) {
        if (!递归(全)) return false
        continue
      }
      if (!项.isFile()) continue
      let 信息: fs.Stats
      try {
        信息 = fs.statSync(全)
      } catch {
        continue
      }
      累计 += 信息.size
      if (累计 > 上限字节 || 清单.length >= 上限文件) return false
      清单.push({ 相对: path.relative(根, 全), 字节: 信息.size, 修改时间: 信息.mtimeMs })
    }
    return true
  }
  return 递归(根) ? 清单 : null
}

export type 影子准备结果 =
  | { ok: true; 影子: string; 文件数: number; 字节: number }
  | { ok: false; 原因: string }

/** 为工作目录建立影子副本；目录过大时明确返回“跳过”，而不是硬跑 */
export function 准备影子(工作目录: string, 会话?: string): 影子准备结果 {
  try {
    const 源 = path.resolve(工作目录)
    if (!fs.existsSync(源) || !fs.statSync(源).isDirectory()) return { ok: false, 原因: '工作目录不存在' }
    const 清单 = 扫描(源)
    if (!清单) {
      return { ok: false, 原因: `目录超过预演上限（${预演上限字节 / 1024 / 1024}MB / ${预演上限文件} 个文件），本次跳过预演` }
    }
    const 影子 = path.join(数据子目录('预演'), `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`)
    fs.mkdirSync(影子, { recursive: true })
    let 字节 = 0
    for (const 项 of 清单) {
      const 来 = path.join(源, 项.相对)
      const 去 = path.join(影子, 项.相对)
      fs.mkdirSync(path.dirname(去), { recursive: true })
      fs.copyFileSync(来, 去)
      字节 += 项.字节
    }
    追加审计({
      类型: '预演',
      主体: 会话 || '系统',
      动作: '建立影子副本',
      目标: 影子,
      结果: `${清单.length} 个文件`,
      摘要: { 源: 源, 字节 }
    })
    return { ok: true, 影子, 文件数: 清单.length, 字节 }
  } catch (错误) {
    const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
    追加审计({ 类型: '预演', 主体: 会话 || '系统', 动作: '建立影子副本', 目标: 工作目录, 结果: '失败', 摘要: { 原因: 文本.slice(0, 200) } })
    return { ok: false, 原因: `建立影子副本失败：${文本}` }
  }
}

export type 同步结果 = { ok: boolean; 写入: number; 删除: number; 跳过: number; 说明: string }

/**
 * 把影子里的差异同步回主工作区。
 * 判定用「字节数或修改时间不同」；删除走隔离区，保留回溯能力。
 */
export function 同步差异(影子: string, 目标: string, 会话?: string): 同步结果 {
  let 写入 = 0
  let 删除 = 0
  let 跳过 = 0
  try {
    const 真 = path.resolve(目标)
    const 影子清单 = 扫描(影子)
    if (!影子清单) return { ok: false, 写入: 0, 删除: 0, 跳过: 0, 说明: '影子目录扫描失败' }

    // 1) 影子有 → 真实缺或不同：写入
    for (const 项 of 影子清单) {
      const 来 = path.join(影子, 项.相对)
      const 去 = path.join(真, 项.相对)
      const 存在 = fs.existsSync(去)
      if (存在) {
        const 信息 = fs.statSync(去)
        if (信息.isDirectory()) {
          跳过 += 1
          continue
        }
        if (信息.size === 项.字节 && Math.abs(信息.mtimeMs - 项.修改时间) < 2) continue
      }
      if (项.字节 > 单文件上限) {
        跳过 += 1
        continue
      }
      fs.mkdirSync(path.dirname(去), { recursive: true })
      const 前内容 = 存在 && fs.existsSync(去) ? fs.readFileSync(去) : Buffer.alloc(0)
      fs.copyFileSync(来, 去)
      // 命令产物也要进版本库，否则“回到任意时间点”对命令改过的文件失效
      记录文件版本({ 绝对路径: 去, 会话, 操作: '写', 前内容 })
      写入 += 1
    }

    // 2) 真实有 → 影子没有：说明命令删掉了它，走隔离删除
    const 真清单 = 扫描(真)
    if (真清单) {
      const 影子相对 = new Set(影子清单.map((项) => 项.相对))
      for (const 项 of 真清单) {
        if (影子相对.has(项.相对)) continue
        const 全 = path.join(真, 项.相对)
        if (项.字节 > 单文件上限) {
          跳过 += 1
          continue
        }
        const 结果 = 隔离删除(全, 会话)
        if (结果.ok) 删除 += 1
        else 跳过 += 1
      }
    }

    追加审计({
      类型: '预演',
      主体: 会话 || '系统',
      动作: '同步回主工作区',
      目标: 真,
      结果: `写入 ${写入} / 删除 ${删除} / 跳过 ${跳过}`,
      摘要: { 影子 }
    })
    return {
      ok: true,
      写入,
      删除,
      跳过,
      说明: `预演已通过并同步：写入 ${写入} 个、隔离删除 ${删除} 个${跳过 ? `、跳过 ${跳过} 个` : ''}`
    }
  } catch (错误) {
    const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
    追加审计({ 类型: '预演', 主体: 会话 || '系统', 动作: '同步回主工作区', 目标: 目标, 结果: '失败', 摘要: { 原因: 文本.slice(0, 200) } })
    return { ok: false, 写入, 删除, 跳过, 说明: `同步失败：${文本}` }
  }
}

export function 丢弃影子(影子: string): void {
  try {
    fs.rmSync(影子, { recursive: true, force: true })
  } catch {
    // 影子清理失败只影响磁盘占用
  }
}

/** 启动时清掉残留的影子目录（进程被强杀时可能留下） */
export function 清理预演残留(): number {
  let 数 = 0
  try {
    const 根 = 数据子目录('预演')
    if (!fs.existsSync(根)) return 0
    const 界限 = Date.now() - 24 * 60 * 60 * 1000
    for (const 项 of fs.readdirSync(根, { withFileTypes: true })) {
      const 全 = path.join(根, 项.name)
      if (fs.statSync(全).mtimeMs >= 界限) continue
      fs.rmSync(全, { recursive: true, force: true })
      数 += 1
    }
  } catch {
    // 清理失败不阻断启动
  }
  return 数
}

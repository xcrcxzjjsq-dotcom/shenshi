/**
 * 编码工作区运行时：真实语义服务与外部语言服务器的统一读取/停止。
 *
 * 这里只负责编码一侧；浏览器与终端由注册层的 `运行时` 门面汇总，
 * 避免编码域反向依赖浏览器或任务域。
 */
import path from 'node:path'
import type { 编码运行时状态, 操作结果 } from '../../共享/类型'
import { 读取编码概览 } from './工作区'
import { 关闭LSP服务, 读取LSP运行状态 } from './LSP适配'
import { 关闭语义服务, 读取语义运行状态 } from './语义'

function 同根(甲: string, 乙: string): boolean {
  const 规整 = (值: string) => {
    const 绝对 = path.resolve(值).replace(/\//g, '\\').replace(/\\+$/, '')
    return process.platform === 'win32' ? 绝对.toLowerCase() : 绝对
  }
  return Boolean(甲 && 乙) && 规整(甲) === 规整(乙)
}

/** 当前编码工作区的真实运行时快照；不启动新进程 */
export function 读取编码运行时(): 编码运行时状态 {
  const 根 = 读取编码概览().根目录
  const 语义原始 = 读取语义运行状态()
  return {
    根目录: 根,
    语义: 同根(语义原始.根目录, 根)
      ? { 运行中: 语义原始.运行中, 建立时间: 语义原始.建立时间 }
      : { 运行中: false, 建立时间: 0 },
    语言服务: 读取LSP运行状态(根)
  }
}

/** 停止当前编码工作区的语义服务与外部语言服务器，不影响其它工作区 */
export function 停止编码运行时(): 操作结果 {
  try {
    const 根 = 读取编码概览().根目录
    const 语言服务 = 关闭LSP服务(根)
    const 语义 = 关闭语义服务(根)
    return {
      ok: true,
      message: 语言服务 || 语义
        ? `已停止${语言服务 ? ` ${语言服务} 个语言服务` : ''}${语言服务 && 语义 ? '和' : ''}${语义 ? ' TypeScript 语义服务' : ''}`
        : '当前工作区没有运行中的编码服务'
    }
  } catch (错误) {
    return { ok: false, message: `停止编码运行时失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

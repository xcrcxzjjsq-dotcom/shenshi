/**
 * 任务工作区的只读浏览与新建条目。
 *
 * 与「任务工作区基线」不同：这里不做递归扫描、不记录版本，只服务右侧工作空间
 * 的一层目录展开。所有显式传入的根目录都必须落在当前任务/全局工作区的允许范围内，
 * 相对路径解析后再做一次越界校验，避免 `..` 或符号链接把读取带到工作区之外。
 */
import fs from 'node:fs'
import path from 'node:path'
import { 取能力 } from '../内核/能力'
import { 默认工作目录 } from '../基础/路径'
import { 规范化路径, 是否在目录内 } from '../工具/安全'
import { 取任务工作区, 全部任务工作区目录 } from './任务工作区'
import type { 工作区树节点, 工作区树结果, 工作区条目结果 } from '../../共享/类型'

// 设置能力经内核派发，调用方 '任务'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '任务')

const 最多节点 = 600

function 允许根们(会话id: string): string[] {
  const 候选 = [取任务工作区(会话id), ...全部任务工作区目录(), String(读取设置().workingDir || ''), 默认工作目录()]
  const 结果: string[] = []
  for (const 项 of 候选) {
    const 文本 = String(项 || '').trim()
    if (!文本) continue
    try {
      const 规范 = 规范化路径(文本)
      if (fs.existsSync(规范) && fs.statSync(规范).isDirectory()) 结果.push(规范)
    } catch {
      // 单个根不可用不影响其它根
    }
  }
  return 结果
}

/** 解析任务工作区的真实根目录；显式根必须属于允许范围 */
export function 解析工作区根(会话id: string, 根目录?: string): string {
  const 指定 = String(根目录 || '').trim()
  const 原始 = 指定 || 取任务工作区(会话id) || String(读取设置().workingDir || '') || 默认工作目录()
  const 根 = 规范化路径(原始)
  if (!fs.existsSync(根)) throw new Error('工作区目录不存在，请重新选择')
  if (!fs.statSync(根).isDirectory()) throw new Error('工作区路径不是文件夹')
  if (指定) {
    const 允许 = 允许根们(会话id)
    if (!允许.some((项) => 是否在目录内(根, 项))) {
      throw new Error('这个目录不在当前任务的工作区范围内')
    }
  }
  return 根
}

function 有子项(目录: string): boolean {
  try {
    for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
      if (项.isSymbolicLink()) continue
      if (项.isDirectory() || 项.isFile()) return true
    }
  } catch {
    return false
  }
  return false
}

/** 按层列出目录；只返回直接子项，目录在前、文件在后 */
export function 列出工作区目录(会话id: string, 根目录: string, 相对路径 = ''): 工作区树结果 {
  let 根 = ''
  try {
    根 = 解析工作区根(会话id, 根目录)
    const 相对 = String(相对路径 || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    const 目录 = 相对 ? 规范化路径(path.resolve(根, 相对)) : 根
    if (!是否在目录内(目录, 根)) throw new Error('目录越出工作区范围')
    if (!fs.existsSync(目录) || !fs.statSync(目录).isDirectory()) throw new Error('目录不存在或已被移走')

    const 节点: 工作区树节点[] = []
    let 截断 = false
    for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
      if (项.isSymbolicLink()) continue
      if (!项.isDirectory() && !项.isFile()) continue
      if (节点.length >= 最多节点) {
        截断 = true
        break
      }
      const 绝对 = path.join(目录, 项.name)
      let 信息: fs.Stats
      try {
        信息 = fs.statSync(绝对)
      } catch {
        continue
      }
      节点.push({
        名称: 项.name,
        相对路径: path.relative(根, 绝对).replace(/\\/g, '/'),
        目录: 项.isDirectory(),
        大小: 项.isDirectory() ? 0 : 信息.size,
        修改时间: 信息.mtimeMs,
        有子项: 项.isDirectory() ? 有子项(绝对) : false
      })
    }
    节点.sort((甲, 乙) => {
      if (甲.目录 !== 乙.目录) return 甲.目录 ? -1 : 1
      return 甲.名称.localeCompare(乙.名称, 'zh-CN')
    })
    return { ok: true, 根目录: 根, 相对路径: 相对, 节点, 截断, message: '' }
  } catch (错误) {
    return {
      ok: false,
      根目录: 根,
      相对路径: String(相对路径 || ''),
      节点: [],
      截断: false,
      message: 错误 instanceof Error ? 错误.message : '读取目录失败'
    }
  }
}

/** 新建空文件或空文件夹；不覆盖已有条目，也不递归创建父目录 */
export function 新建工作区条目(会话id: string, 根目录: string, 相对路径: string, 目录: boolean): 工作区条目结果 {
  try {
    const 根 = 解析工作区根(会话id, 根目录)
    const 相对 = String(相对路径 || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    if (!相对) throw new Error('名称不能为空')
    const 目标 = 规范化路径(path.resolve(根, 相对))
    if (!是否在目录内(目标, 根) || 目标 === 根) throw new Error('目标路径越出工作区范围')
    const 父 = path.dirname(目标)
    if (!fs.existsSync(父) || !fs.statSync(父).isDirectory()) throw new Error('上级目录不存在')
    if (fs.existsSync(目标)) throw new Error('同名文件或文件夹已经存在')
    if (目录) fs.mkdirSync(目标)
    else fs.writeFileSync(目标, '', { encoding: 'utf8', flag: 'wx' })
    return { ok: true, 路径: 目标, 相对路径: path.relative(根, 目标).replace(/\\/g, '/'), 目录, message: 目录 ? '文件夹已创建' : '文件已创建' }
  } catch (错误) {
    return { ok: false, 路径: '', 相对路径: String(相对路径 || ''), 目录, message: 错误 instanceof Error ? 错误.message : '新建失败' }
  }
}

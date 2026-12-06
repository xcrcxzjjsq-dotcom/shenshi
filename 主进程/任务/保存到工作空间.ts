import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'
import type { 任务保存产物结果 } from '../../共享/类型'

import { 取能力, 取能力模块 } from '../内核/能力'
import { 取任务工作区, 设任务工作区 } from './任务工作区'

const 任务仓库 = 取能力模块<typeof import('../数据层/任务仓库')>('数据层.任务仓库', '任务')
const { 任务产物总览 } = 任务仓库

// 设置能力经内核派发，调用方 '任务'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '任务')

const 最大文件数 = 200
const 最大字节 = 512 * 1024 * 1024

async function 唯一目标(目录: string, 相对路径: string): Promise<string> {
  const 原目标 = path.resolve(目录, 相对路径)
  const 相对 = path.relative(目录, 原目标)
  if (相对.startsWith('..') || path.isAbsolute(相对)) {
    return await 唯一目标(目录, path.basename(原目标))
  }
  if (!fsSync.existsSync(原目标)) return 原目标
  const 扩展 = path.extname(原目标)
  const 主名 = path.basename(原目标, 扩展)
  const 上级 = path.dirname(原目标)
  for (let 序 = 2; 序 < 1000; 序 += 1) {
    const 候选 = path.join(上级, `${主名} (${序})${扩展}`)
    if (!fsSync.existsSync(候选)) return 候选
  }
  throw new Error('目标目录里同名文件过多')
}

/**
 * 保存任务产物到用户选定的工作空间。
 * 只复制任务产物表里属于该会话的文件，不覆盖同名文件；目录和符号链接跳过。
 */
export async function 保存任务产物到工作空间(会话id: string, 目标目录: string): Promise<任务保存产物结果> {
  const 会话 = String(会话id || '').trim()
  const 目标原文 = String(目标目录 || '').trim()
  if (!会话) return { ok: false, 复制数: 0, 跳过数: 0, 目录: '', message: '缺少会话 id' }
  if (!目标原文) return { ok: false, 复制数: 0, 跳过数: 0, 目录: '', message: '没有选择目标文件夹' }
  const 目标根 = path.resolve(目标原文)
  try {
    const 信息 = await fs.stat(目标根)
    if (!信息.isDirectory()) return { ok: false, 复制数: 0, 跳过数: 0, 目录: '', message: '目标不是文件夹' }
  } catch {
    return { ok: false, 复制数: 0, 跳过数: 0, 目录: '', message: '目标文件夹不存在' }
  }

  const 源根 = 取任务工作区(会话) || String(读取设置().workingDir || '').trim()
  if (!源根) return { ok: false, 复制数: 0, 跳过数: 0, 目录: '', message: '这个任务还没有工作目录' }
  if (path.resolve(源根) === 目标根) {
    const 设置结果 = 设任务工作区(会话, 目标根)
    return {
      ok: 设置结果.ok,
      复制数: 0,
      跳过数: 0,
      目录: 设置结果.目录,
      message: 设置结果.ok ? '这个任务已经在该工作空间' : 设置结果.message
    }
  }

  const 产物 = 任务产物总览(500).filter((项) => 项.conversationId === 会话 && 项.path)
  if (产物.length === 0) {
    return { ok: false, 复制数: 0, 跳过数: 0, 目录: '', message: '这个任务还没有可保存的产物' }
  }

  const 候选 = new Map<string, string>()
  let 跳过数 = 0
  let 总字节 = 0
  for (const 项 of 产物) {
    const 文件 = path.resolve(项.path)
    if (候选.has(文件)) continue
    try {
      const 信息 = await fs.lstat(文件)
      if (!信息.isFile() || 信息.isSymbolicLink()) {
        跳过数 += 1
        continue
      }
      总字节 += 信息.size
      候选.set(文件, 项.path)
    } catch {
      跳过数 += 1
    }
  }
  if (候选.size === 0) {
    return { ok: false, 复制数: 0, 跳过数, 目录: '', message: '没有可复制的文件（目录或链接会跳过）' }
  }
  if (候选.size > 最大文件数) {
    return { ok: false, 复制数: 0, 跳过数, 目录: '', message: `一次最多保存 ${最大文件数} 个文件，当前有 ${候选.size} 个` }
  }
  if (总字节 > 最大字节) {
    return { ok: false, 复制数: 0, 跳过数, 目录: '', message: '产物总大小超过 512 MB，未复制' }
  }

  let 复制数 = 0
  try {
    for (const 文件 of 候选.keys()) {
      const 相对 = path.relative(path.resolve(源根), 文件)
      const 安全相对 = 相对 && !相对.startsWith('..') && !path.isAbsolute(相对) ? 相对 : path.basename(文件)
      const 目标 = await 唯一目标(目标根, 安全相对)
      await fs.mkdir(path.dirname(目标), { recursive: true })
      await fs.copyFile(文件, 目标)
      复制数 += 1
    }
  } catch (错误) {
    return {
      ok: false,
      复制数,
      跳过数,
      目录: 目标根,
      message: `保存中断：${错误 instanceof Error ? 错误.message : String(错误)}；已复制 ${复制数} 个文件`
    }
  }

  const 设置结果 = 设任务工作区(会话, 目标根)
  const 跳过文案 = 跳过数 ? `，跳过 ${跳过数} 个目录或不可读项` : ''
  return {
    ok: 设置结果.ok,
    复制数,
    跳过数,
    目录: 设置结果.目录,
    message: 设置结果.ok
      ? `已保存 ${复制数} 个产物到工作空间${跳过文案}；本任务已切换到该目录`
      : `文件已复制 ${复制数} 个，但工作目录切换失败：${设置结果.message}`
  }
}

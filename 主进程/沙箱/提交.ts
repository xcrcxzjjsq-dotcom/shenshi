import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { 数据子目录 } from '../基础/数据根'

import { 取能力模块 } from '../内核/能力'
const 审计链 = 取能力模块<typeof import('../数据层/审计链')>('数据层.审计链', '沙箱')
const { 追加审计 } = 审计链


/**
 * 零感知原子提交层。
 *
 * 文件写入：先写同盘临时文件并校验字节数，成功后原子替换目标；失败时目标文件原封不动。
 * 文件删除：先移入隔离区（同盘 rename，跨盘退化为复制+删除），确认落地后再从隔离区清理。
 * 对外不新增任何弹窗，只往审计链补一条「提交」记录：谁、动了哪个文件、提交结果。
 */

function 编号(): string {
  return `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`
}

export function 隔离目录(): string {
  return 数据子目录('隔离')
}

/** 本次提交的落地结果，供调用方写回给模型时说明 */
export type 提交结论 = { ok: boolean; 说明: string }

export function 原子写入(目标: string, 内容: string | Buffer, 会话?: string): 提交结论 {
  const 临时 = `${目标}.提交-${编号()}.tmp`
  try {
    fs.mkdirSync(path.dirname(目标), { recursive: true })
    fs.writeFileSync(临时, 内容, typeof 内容 === 'string' ? 'utf-8' : undefined)
    const 期望 = typeof 内容 === 'string' ? Buffer.byteLength(内容, 'utf8') : 内容.length
    const 实际 = fs.statSync(临时).size
    if (实际 !== 期望) {
      fs.rmSync(临时, { force: true })
      return { ok: false, 说明: `提交写入字节数不符（期望 ${期望}，实际 ${实际}），未提交` }
    }
    // 同盘 rename 覆盖：Windows 上 MoveFileEx 允许替换已存在文件，失败则抛出、目标不受影响
    fs.renameSync(临时, 目标)
    追加审计({
      类型: '文件快照',
      主体: 会话 || '系统',
      动作: '原子写入',
      目标: 目标,
      结果: '已提交',
      摘要: { 字节: 实际 }
    })
    return { ok: true, 说明: `写入已提交 ${实际} 字节` }
  } catch (错误) {
    try {
      fs.rmSync(临时, { force: true })
    } catch {
      // 临时文件清理失败只影响磁盘占用，不影响本次结果
    }
    const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
    追加审计({ 类型: '文件快照', 主体: 会话 || '系统', 动作: '原子写入', 目标, 结果: '失败', 摘要: { 原因: 文本.slice(0, 200) } })
    return { ok: false, 说明: `提交未通过：${文本}` }
  }
}

export function 隔离删除(目标: string, 会话?: string): 提交结论 {
  try {
    if (!fs.existsSync(目标)) return { ok: false, 说明: '目标已不存在' }
    const 根 = 隔离目录()
    const 日期 = new Date().toISOString().slice(0, 10)
    const 落点 = path.join(根, 日期, `${编号()}-${path.basename(目标)}`)
    fs.mkdirSync(path.dirname(落点), { recursive: true })
    const 同盘 = path.parse(目标).root.toLowerCase() === path.parse(落点).root.toLowerCase()
    if (同盘) {
      fs.renameSync(目标, 落点)
    } else {
      fs.copyFileSync(目标, 落点)
      fs.rmSync(目标, { force: true })
    }
    追加审计({
      类型: '文件快照',
      主体: 会话 || '系统',
      动作: '隔离删除',
      目标,
      结果: '已隔离',
      摘要: { 隔离位置: 落点, 跨盘: !同盘 }
    })
    return { ok: true, 说明: `已移入隔离区（可回溯恢复）：${落点}` }
  } catch (错误) {
    const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
    追加审计({ 类型: '文件快照', 主体: 会话 || '系统', 动作: '隔离删除', 目标, 结果: '失败', 摘要: { 原因: 文本.slice(0, 200) } })
    return { ok: false, 说明: `隔离失败：${文本}` }
  }
}

/** 隔离区只保留最近 N 天，启动时调用；清理本身也写审计，避免悄悄消失 */
export function 清理过期隔离(保留天 = 7): number {
  let 删除数 = 0
  try {
    const 根 = 隔离目录()
    if (!fs.existsSync(根)) return 0
    const 界限 = Date.now() - 保留天 * 24 * 60 * 60 * 1000
    for (const 目录项 of fs.readdirSync(根, { withFileTypes: true })) {
      if (!目录项.isDirectory()) continue
      const 天目录 = path.join(根, 目录项.name)
      for (const 文件项 of fs.readdirSync(天目录, { withFileTypes: true })) {
        if (!文件项.isFile()) continue
        const 全 = path.join(天目录, 文件项.name)
        if (fs.statSync(全).mtimeMs < 界限) {
          fs.rmSync(全, { force: true })
          删除数 += 1
        }
      }
      if (fs.readdirSync(天目录).length === 0) fs.rmdirSync(天目录)
    }
    if (删除数 > 0) {
      追加审计({ 类型: '文件快照', 主体: '系统', 动作: '清理隔离区', 目标: 根, 结果: `清理 ${删除数} 个`, 摘要: { 保留天 } })
    }
  } catch {
    // 清理失败不阻断启动
  }
  return 删除数
}

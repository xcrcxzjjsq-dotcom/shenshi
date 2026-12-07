import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { 取文本 } from './类型'
import type { 工具上下文, 工具结果 } from './类型'
import { 取能力, 取能力模块 } from '../内核/能力'
import { 数据子目录 } from '../基础/数据根'
import type { 改造版本 } from '../../共享/类型'

const 自改造版本库 = 取能力模块<typeof import('../自改造/版本库')>('自改造.版本库', '工具')
const {
  开始改造,
  取活动版本,
  结束改造,
  列出改造版本,
  回滚改造版本,
  校验改造版本,
  源码根目录,
  源码不可用原因,
  允许路径列表,
  路径允许,
  改造写入根,
  记录新增文件
} = 自改造版本库

// 设置能力经内核派发，调用方 '工具'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '工具')
const 原子写入 = 取能力<typeof import('../沙箱/提交').原子写入>('沙箱.原子写入', '工具')
const 隔离删除 = 取能力<typeof import('../沙箱/提交').隔离删除>('沙箱.隔离删除', '工具')
const 记录文件版本 = 取能力<typeof import('../数据层/版本库').记录文件版本>('数据层.版本', '工具')
const 视觉验证 = 取能力模块<typeof import('../自改造/视觉验证')>('自改造.视觉验证', '工具')

/** 开始一次源码改造：先快照，再允许 write_file 写白名单内的源码 */
export async function 开始改造工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {

  const 设置 = 读取设置()
  const 不可用 = 源码不可用原因(设置)
  if (不可用) return { ok: false, content: `⛔ ${不可用}` }

  const 已活动 = 取活动版本(ctx.conversationId)
  if (已活动) {
    return {
      ok: true,
      content: `ℹ️ 当前会话已有改造版本 ${已活动}。请直接 write_file 写源码，完成后调用 validate_self_modification。`
    }
  }

  const 原因 = 取文本(参数, 'reason') || 'AI 主动改造神识源码'
  const 版本 = 开始改造(ctx.conversationId, 原因)
  return {
    ok: true,
    content:
      `✅ 已创建改造版本 ${版本.id}，快照 ${版本.files.length} 个源码文件。\n` +
      `源码目录：${源码根目录(设置)}\n` +
      '写入会落在隔离副本；现在可以用 write_file 写相对源码根的路径（例如 主进程/工具/注册.ts）。\n' +
      '改完后必须调用 validate_self_modification；校验通过后才会收拢到源码根，失败则源码根保持原样。'
  }
}

interface 文件方案 {
  路径: string
  操作: '新增' | '修改' | '删除'
  说明: string
  内容?: string
  旧内容哈希?: string
}

const 批量上限 = 30
const 单文件上限 = 1024 * 1024
const 总内容上限 = 2 * 1024 * 1024

function 规范化相对路径(原值: string): string {
  return String(原值 || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
}

function 是否在根内(根: string, 绝对: string): boolean {
  const 相对 = path.relative(path.resolve(根), path.resolve(绝对))
  return Boolean(相对) && !相对.startsWith('..') && !path.isAbsolute(相对)
}

/**
 * AI 先出完整方案，用户确认后一次写入隔离副本；校验通过才收拢到源码根。
 *
 * 这里不按文件逐个确认：方案本身先落盘成 JSON，确认框里给出完整方案路径和摘要；
 * 写入前做全量预检，任何一个文件失败都不会留下半套源码。
 */
export async function 提出改造工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 设置 = 读取设置()
  const 不可用 = 源码不可用原因(设置)
  if (不可用) return { ok: false, content: `⛔ ${不可用}` }

  const 目标 = 取文本(参数, 'goal', true).trim()
  const 原因 = 取文本(参数, 'reason').trim() || 目标
  const 原始 = 参数.files
  if (!Array.isArray(原始) || 原始.length === 0) return { ok: false, content: '❌ 方案里没有 files，至少给一个文件' }
  if (原始.length > 批量上限) return { ok: false, content: `❌ 一次最多改 ${批量上限} 个文件，当前 ${原始.length} 个` }

  let 新建版本 = false
  let 版本id = 取活动版本(ctx.conversationId)
  if (!版本id) {
    const 版本 = 开始改造(ctx.conversationId, 原因 || 'AI 批量改造神识源码')
    版本id = 版本.id
    新建版本 = true
  }

  const 写入根 = 改造写入根(ctx.conversationId, 设置)
  const 规划: Array<文件方案 & { 相对: string; 落点: string; 已存在: boolean; 前内容: Buffer }> = []
  const 已见 = new Set<string>()
  let 总字节 = 0

  try {
    for (const 原始项 of 原始) {
      if (!原始项 || typeof 原始项 !== 'object' || Array.isArray(原始项)) throw new Error('files 中每一项必须是对象')
      const 项 = 原始项 as Record<string, unknown>
      const 相对 = 规范化相对路径(String(项.path ?? ''))
      const 操作 = String(项.action ?? '') as 文件方案['操作']
      const 说明 = String(项.description ?? '').trim()
      const 内容 = typeof 项.content === 'string' ? 项.content : undefined
      const 旧内容哈希 = String(项.expectedHash ?? 项.旧内容哈希 ?? '').trim().toLowerCase()

      if (!相对 || 相对.length > 240 || 相对.includes('\0')) throw new Error('文件路径为空、过长或包含非法字符')
      if (path.isAbsolute(相对) || /^[A-Za-z]:/.test(相对)) throw new Error(`只允许相对源码根的路径：${相对}`)
      if (相对.split('/').some((段) => !段 || 段 === '.' || 段 === '..')) throw new Error(`路径不能包含 . 或 ..：${相对}`)
      if (已见.has(相对)) throw new Error(`同一个文件在方案里出现了两次：${相对}`)
      已见.add(相对)
      if (!路径允许(相对, 设置)) throw new Error(`不在自我改造允许路径内：${相对}`)
      if (!['新增', '修改', '删除'].includes(操作)) throw new Error(`未知操作 ${操作}，只允许 新增/修改/删除：${相对}`)
      if (!说明) throw new Error(`缺少修改说明：${相对}`)

      const 落点 = path.resolve(写入根.根, 相对)
      if (!是否在根内(写入根.根, 落点)) throw new Error(`路径逃出源码根：${相对}`)
      const 已存在 = fs.existsSync(落点)
      if (操作 === '新增' && 已存在) throw new Error(`新增目标已存在：${相对}`)
      if (操作 !== '新增' && !已存在) throw new Error(`目标不存在：${相对}`)
      if (已存在 && fs.statSync(落点).isDirectory()) throw new Error(`目标是目录：${相对}`)

      let 前内容 = Buffer.alloc(0)
      if (已存在) {
        前内容 = fs.readFileSync(落点)
        if (旧内容哈希) {
          const 实际 = crypto.createHash('sha256').update(前内容).digest('hex')
          if (实际 !== 旧内容哈希) throw new Error(`旧内容哈希不匹配，文件可能已被别人改过：${相对}`)
        }
      }

      if (操作 !== '删除') {
        if (内容 === undefined) throw new Error(`新增/修改必须提供 content：${相对}`)
        const 字节 = Buffer.byteLength(内容, 'utf8')
        if (字节 > 单文件上限) throw new Error(`单文件超过 1MB：${相对}`)
        总字节 += 字节
        if (总字节 > 总内容上限) throw new Error('方案总内容超过 2MB，请拆成多次改造')
      }

      规划.push({ 路径: 相对, 相对, 操作, 说明, 内容, 旧内容哈希, 落点, 已存在, 前内容 })
    }
  } catch (错误) {
    const 收尾 = 新建版本 ? 结束改造(ctx.conversationId) : { ok: true, message: '' }
    return {
      ok: false,
      content:
        `❌ 方案预检失败，没有写入任何文件：${错误 instanceof Error ? 错误.message : String(错误)}` +
        (收尾.ok ? '' : `\n⚠️ ${收尾.message}`)
    }
  }

  const 方案文件 = path.join(数据子目录('自改造', '方案'), `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.json`)
  try {
    fs.mkdirSync(path.dirname(方案文件), { recursive: true })
    fs.writeFileSync(
      方案文件,
      JSON.stringify(
        {
          版本: 版本id,
          目标,
          原因,
          写入根: 写入根.根,
          隔离: 写入根.隔离,
          文件: 规划.map(({ 前内容: _前内容, ...其余 }) => 其余)
        },
        null,
        2
      ),
      'utf8'
    )
  } catch {
    // 方案落盘失败不阻断确认；确认框里仍有摘要
  }

  const 摘要 = 规划
    .map((项) => {
      const 预览 = 项.操作 === '删除' ? '（删除）' : (项.内容 || '').replace(/\s+/g, ' ').slice(0, 120)
      return `- ${项.操作} ${项.相对}｜${项.说明}${预览 ? `｜${预览}` : ''}`
    })
    .join('\n')
  const 详情 = [
    `目标：${目标}`,
    `改造版本：${版本id}`,
    `写入位置：${写入根.隔离 ? '隔离副本（校验通过后收拢）' : '源码根'}`,
    `文件数：${规划.length}`,
    `方案文件：${方案文件}`,
    '',
    摘要
  ].join('\n')
  const 同意 = await ctx.请求确认({
    title: 'AI 批量改造神识源码',
    detail: 详情.slice(0, 12000),
    risk: '确认后先写入隔离副本；校验失败不会收拢，源码根保持原样。完整方案已落盘，可先打开方案文件核对每个文件的内容。',
    kind: 'file'
  })
  if (!同意) {
    const 收尾 = 新建版本 ? 结束改造(ctx.conversationId) : { ok: true, message: '' }
    return {
      ok: false,
      content:
        '⛔ 用户拒绝本次批量改造，没有写入任何文件。' + (收尾.ok ? '' : `\n⚠️ ${收尾.message}`)
    }
  }

  const 失败: string[] = []
  for (const 项 of 规划) {
    try {
      if (项.操作 === '删除') {
        const 结果 = 隔离删除(项.落点, ctx.conversationId)
        if (!结果.ok) throw new Error(结果.说明)
        记录文件版本({ 绝对路径: 项.落点, 会话: ctx.conversationId, 操作: '删除', 前内容: 项.前内容 })
      } else {
        const 结果 = 原子写入(项.落点, 项.内容 || '', ctx.conversationId)
        if (!结果.ok) throw new Error(结果.说明)
        记录文件版本({ 绝对路径: 项.落点, 会话: ctx.conversationId, 操作: '写', 前内容: 项.前内容 })
        if (!项.已存在) 记录新增文件(ctx.conversationId, 项.相对)
      }
    } catch (错误) {
      失败.push(`${项.相对}：${错误 instanceof Error ? 错误.message : String(错误)}`)
      break
    }
  }

  if (失败.length > 0) {
    // 无论本次是否新建版本，只要批量写入中途失败，都放弃整批隔离副本：
    // 已写入的前几个文件也不能留下，否则用户会拿到半套方案。
    const 回滚 = 回滚改造版本(版本id, '批量改造写入失败自动回滚')
    const 收尾 = 回滚.ok ? 结束改造(ctx.conversationId) : { ok: false, message: 回滚.message }
    return {
      ok: false,
      content:
        `❌ 批量改造中断：\n${失败.join('\n')}\n\n` +
        (回滚.ok && 收尾.ok
          ? '已放弃本批隔离副本，源码根没有被改动。'
          : `回滚/清理失败：${收尾.message}。隔离副本可能仍在，活动版本已保留，请重试回滚或手动清理。`)
    }
  }

  return {
    ok: true,
    content:
      `✅ 已写入 ${规划.length} 个文件到${写入根.隔离 ? '隔离副本' : '源码根'}（版本 ${版本id}）。\n` +
      `方案文件：${方案文件}\n` +
      `现在调用 validate_self_modification 校验；校验通过后才会收拢到源码根。`
  }
}

/** 校验：运行 npm run typecheck、npm run build 与 npm run test:unit，失败按设置自动回滚 */
export async function 校验改造工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 指定 = 取文本(参数, 'version')
  const id = 指定 || 取活动版本(ctx.conversationId)
  if (!id) return { ok: false, content: '❌ 当前会话没有进行中的改造版本，请先调用 begin_self_modification' }

  const 结果 = await 校验改造版本(id)
  const 收尾 = 结束改造(ctx.conversationId)
  return {
    ok: 结果.ok && 收尾.ok,
    content:
      `${结果.ok ? (收尾.ok ? '✅ 校验通过' : '⚠️ 校验通过但收尾失败') : '❌ 校验失败'}（版本 ${id}）\n\n${结果.message}` +
      (收尾.ok ? '' : `\n⚠️ ${收尾.message}`)
  }
}

/** 独立实例加载当前构建，导航到指定页面并截图；不是截当前旧窗口。 */
export async function 视觉验证工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 版本 = 取文本(参数, 'version') || 取活动版本(ctx.conversationId)
  if (!版本) return { ok: false, content: '❌ 没有改造版本；请先 begin_self_modification 或 propose_self_modification，并完成校验' }
  const 页面 = 取文本(参数, 'page') || '进化'
  const 选择器 = 取文本(参数, 'selector') || '.x-进化页'
  const 结果 = await 视觉验证.启动视觉验证({ 页面, 选择器 })
  const 文本 = [
    `${结果.ok ? '✅' : '❌'} 运行时视觉验证（版本 ${版本}）`,
    `页面：${结果.页面}${结果.标题 ? `（${结果.标题}）` : ''}`,
    `选择器：${选择器 || '未指定'} · ${结果.选择器存在 ? '已出现' : '未出现'}`,
    `窗口：${结果.尺寸.宽}×${结果.尺寸.高}`,
    `截图：${结果.截图 || '未生成'}`,
    `耗时：${(结果.耗时毫秒 / 1000).toFixed(1)}s`,
    `说明：${结果.说明}`,
    ...(结果.控制台错误.length ? [`控制台错误（${结果.控制台错误.length}）：\n${结果.控制台错误.slice(0, 12).join('\n')}`] : ['控制台错误：无']),
    ...(结果.文本摘要 ? [`\n页面文本摘要：\n${结果.文本摘要}`] : [])
  ].join('\n')
  return { ok: 结果.ok, content: 文本 }
}

/** 回滚到指定版本；不传版本时回滚当前会话的活动版本 */
export async function 回滚改造工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 指定 = 取文本(参数, 'version')
  const id = 指定 || 取活动版本(ctx.conversationId)
  if (!id) return { ok: false, content: '❌ 没有可回滚的版本；请传 version，或先开始一次改造' }
  const 结果 = 回滚改造版本(id)
  if (!结果.ok) return { ok: false, content: `❌ ${结果.message}` }
  const 收尾 = 结束改造(ctx.conversationId)
  return {
    ok: 收尾.ok,
    content: `${收尾.ok ? '✅' : '⚠️'} ${结果.message}` + (收尾.ok ? '' : `\n⚠️ ${收尾.message}`)
  }
}

export function 列出版本工具(): 工具结果 {
  const 列表 = 列出改造版本()
  if (列表.length === 0) return { ok: true, content: '当前没有改造版本' }
  const 文本 = 列表
    .map(
      (版本) =>
        `- ${版本.id}｜${版本.status}｜${版本.files.length} 文件｜${版本.reason}` +
        (版本.message ? `\n  校验：${版本.message.split('\n')[0]}` : '')
    )
    .join('\n')
  return { ok: true, content: `共 ${列表.length} 个改造版本：\n${文本}` }
}

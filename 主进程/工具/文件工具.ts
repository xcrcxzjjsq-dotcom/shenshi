import fs from 'node:fs'
import path from 'node:path'
import type { 工具上下文, 工具结果 } from './类型'
import { 取文本 } from './类型'
import { 解析受限路径, 是否在目录内, 规范化路径 } from './安全'


import { 取能力, 取能力模块 } from '../内核/能力'

const 版本库 = 取能力模块<typeof import('../数据层/版本库')>('数据层.版本库', '工具')
const { 记录文件版本 } = 版本库
const 自改造版本库 = 取能力模块<typeof import('../自改造/版本库')>('自改造.版本库', '工具')
const { 取活动版本, 源码根目录, 路径允许, 记录新增文件, 源码不可用原因, 安全源码写入路径, 改造写入根 } = 自改造版本库

// 设置能力经内核派发，调用方 '工具'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '工具')

// 写入与删除都经内核派发，调用方 '工具' 与沙箱清单一致
const 原子写入 = 取能力<typeof import('../沙箱/提交').原子写入>('沙箱.原子写入', '工具')

const 隔离删除 = 取能力<typeof import('../沙箱/提交').隔离删除>('沙箱.隔离删除', '工具')

const 最大读取字节 = 5 * 1024 * 1024

/**
 * 写/读源码被拒时给出可执行的下一步。
 * 只列“当前允许的根目录”会让模型把原始越界错误直接甩给用户，说不清到底该做什么。
 */
function 源码访问引导(输入: string, ctx: 工具上下文, 模式: '读' | '写' | '删'): string {
  const 文本 = String(输入 || '').trim()
  if (!文本) return ''
  const 设置 = ctx.设置 ?? 读取设置()
  const 根 = 源码根目录(设置)
  if (!根 || 根.includes('app.asar')) return ''
  const 绝对 = path.resolve(path.isAbsolute(文本) ? 文本 : path.join(ctx.工作目录, 文本))
  if (!是否在目录内(绝对, 根)) return ''
  const 相对 = path.relative(规范化路径(根), 规范化路径(绝对)).replace(/\\/g, '/')
  if (相对.startsWith('..') || path.isAbsolute(相对)) return ''
  const 显示相对 = 相对 || '（源码根目录本身）'
  const 步骤: string[] = []
  const 不可用 = 源码不可用原因(设置)
  if (不可用) 步骤.push(`到 设置 → 自动化 → 自我改造 修正源码目录（${不可用}）`)
  if (模式 === '写') {
    if (!取活动版本(ctx.conversationId)) 步骤.push('先调用 begin_self_modification 建立源码快照，再写文件')
    if (!路径允许(相对, 设置)) {
      const 顶层 = 相对.split('/')[0] || 相对
      步骤.push(`把「${顶层}」加入 设置 → 自动化 → 自我改造 → 允许改写的相对路径（也可点「全部添加」）`)
    }
  }
  if (步骤.length === 0) return ''
  const 动作 = 模式 === '写' ? '写' : '读'
  return `\n神识 自己的源码目录受保护，${动作}这里需要满足：${步骤.map((项, 序) => `${序 + 1}) ${项}`).join('；')}。目标相对路径：${显示相对}。`
}

/**
 * 所有路径先由行为规则沙箱判定；进入工具后只校验“是否落在允许根内”。
 * 读取允许工作目录、安装目录；写入允许工作目录、编码根、自改造隔离副本，
 * 以及用户刚刚放行时由规则门追加的临时根（ctx.临时根）。
 */
function 解析路径(输入: string, ctx: 工具上下文, 模式: '读' | '写' | '删'): string {
  const 安装 = String(ctx.安装目录 || '').trim()
  const 设置 = ctx.设置 ?? 读取设置()
  const 根 = 源码根目录(设置)
  const 自改 = 模式 === '写' && 取活动版本(ctx.conversationId) ? 根 : ''
  const 可读源码 = 模式 === '读' && !根.includes('app.asar') && !源码不可用原因(设置) ? 根 : ''
  const 额外 = [
    安装 && 模式 === '读' ? 安装 : '',
    自改,
    可读源码,
    ...(ctx.临时根 || [])
  ].filter(Boolean)

  // 自我改造期间允许用“相对源码根”的路径写文件，例如 主进程/工具/注册.ts；
  // 有隔离副本时落到副本，校验通过后才收拢，避免“写源码根、验副本”的假闭环。
  if (自改 && !path.isAbsolute(String(输入 || '').trim())) {
    const 候选 = String(输入 || '').trim().replace(/\\/g, '/').replace(/^\.\//, '')
    if (路径允许(候选, 设置)) return path.resolve(改造写入根(ctx.conversationId, 设置).根, 候选)
  }

  try {
    return 解析受限路径(输入, ctx.工作目录, 额外)
  } catch (错误) {
    const 引导 = 源码访问引导(输入, ctx, 模式)
    if (引导) throw new Error(`${错误 instanceof Error ? 错误.message : String(错误)}${引导}`)
    throw 错误
  }
}

/** 读取类工具的公开入口：沿用同一套工作目录、安装目录与只读源码边界 */
export function 解析读取路径(输入: string, ctx: 工具上下文): string {
  return 解析路径(输入, ctx, '读')
}

/** 目标是否位于本次自我改造的写入根内；返回相对路径，否则返回空 */
function 源码相对(绝对: string, ctx: 工具上下文): string {
  const 版本 = 取活动版本(ctx.conversationId)
  if (!版本) return ''
  const 设置 = ctx.设置 ?? 读取设置()
  const 根列表 = [改造写入根(ctx.conversationId, 设置).根, 源码根目录(设置)]
  for (const 根 of 根列表) {
    if (!根 || !是否在目录内(绝对, 根)) continue
    // 解析路径返回的是 realpath 规范化结果（Windows 上可能是 8.3 短路径），根也要同样规范化再取相对，
    // 否则同一目录会被算成 ../../../.. 而误判成不在白名单内。
    const 相对 = path.relative(规范化路径(根), 规范化路径(绝对)).replace(/\\/g, '/')
    if (相对 && !相对.startsWith('..') && !path.isAbsolute(相对)) return 相对
  }
  return ''
}

function 显示大小(字节: number): string {
  if (字节 < 1024) return `${字节} B`
  if (字节 < 1024 * 1024) return `${(字节 / 1024).toFixed(1)} KB`
  return `${(字节 / 1024 / 1024).toFixed(2)} MB`
}

/**
 * 解码文本：Windows 上大量 txt/csv 是 GB18030 编码，直接按 UTF-8 会全是乱码。
 * 先按 UTF-8 解码，出现替换字符（\uFFFD）时改用 GB18030 再试一次。
 */
function 解码文本(缓冲: Buffer): { 文本: string; 编码: string } {
  const utf8 = 缓冲.toString('utf-8')
  const 坏字符数 = (utf8.match(/\uFFFD/g) ?? []).length
  if (坏字符数 === 0) return { 文本: utf8, 编码: 'UTF-8' }

  try {
    const gb = new TextDecoder('gb18030').decode(缓冲)
    if (gb && !gb.includes('\uFFFD')) return { 文本: gb, 编码: 'GB18030' }
  } catch {
    // 运行环境不支持 gb18030 时保持 UTF-8 解码结果
  }
  return { 文本: utf8, 编码: 'UTF-8（含无法解码的字节）' }
}

/** 读取文本文件 */
export function 读取文件(参数: Record<string, unknown>, ctx: 工具上下文): 工具结果 {
  const 相对 = 取文本(参数, 'path', true)
  const 路径 = 解析路径(相对, ctx, '读')

  if (!fs.existsSync(路径)) return { ok: false, content: `❌ 文件不存在：${相对}` }
  const 信息 = fs.statSync(路径)
  if (信息.isDirectory()) return { ok: false, content: `❌ ${相对} 是目录，请用 list_directory 查看目录内容` }
  const 缓冲 = fs.readFileSync(路径)
  if (缓冲.includes(0)) return { ok: false, content: `❌ ${相对} 是二进制文件，无法按文本读取` }

  const 解码 = 解码文本(缓冲)
  const 全文 = 解码.文本
  const 上限 = 30000
  const 截断 = 全文.length > 上限
  const 内容 = 截断 ? 全文.slice(0, 上限) + '\n\n……（已截断，文件更长）' : 全文
  const 编码说明 = 解码.编码 === 'UTF-8' ? '' : `，编码 ${解码.编码}`
  return { ok: true, content: `✅ 已读取 ${相对}（${显示大小(信息.size)}，共 ${全文.length} 字符${编码说明}）\n\n${内容}` }
}

/** 写入（覆盖）或新建文件 */
/** 文档类工具复用同一套工作目录/安装目录写边界 */
export function 解析写入路径(输入: string, ctx: 工具上下文): string {
  return 解析路径(输入, ctx, '写')
}

export async function 写入文件(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 相对 = 取文本(参数, 'path', true)
  const 内容 = 取文本(参数, 'content')
  const 路径 = 解析路径(相对, ctx, '写')
  const 自改相对 = 源码相对(路径, ctx)
  if (自改相对) {
    const 设置 = 读取设置()
    if (!路径允许(自改相对, 设置)) {
      const 顶层 = 自改相对.split('/')[0] || 自改相对
      return {
        ok: false,
        content: `⛔ ${自改相对} 不在自我改造允许路径内，本次未写入。把「${顶层}」加入 设置 → 自动化 → 自我改造 → 允许改写的相对路径（也可点「全部添加」）后重试。`
      }
    }
    const 写入根 = 改造写入根(ctx.conversationId, 设置)
    const 落点 = 安全源码写入路径(自改相对, 设置, 写入根.根)
    const 已存在 = fs.existsSync(落点)
    if (已存在 && fs.statSync(落点).isDirectory()) return { ok: false, content: `❌ ${相对} 是目录，不能写入` }
    const 源码前内容 = 已存在 ? fs.readFileSync(落点) : Buffer.alloc(0)
    const 提交 = 原子写入(落点, 内容, ctx.conversationId)
    if (!提交.ok) return { ok: false, content: `❌ 写入未提交：${提交.说明}` }
    if (!已存在) 记录新增文件(ctx.conversationId, 自改相对)
    记录文件版本({ 绝对路径: 落点, 会话: ctx.conversationId, 操作: '写', 前内容: 源码前内容 })
    return {
      ok: true,
      content:
        `✅ 已写入${写入根.隔离 ? '隔离副本' : '源码'} ${自改相对}（${内容.length} 字符）；` +
        `版本 ${取活动版本(ctx.conversationId)}，完成后请调用 validate_self_modification 校验` +
        `${写入根.隔离 ? '；校验通过后才会收拢到源码根' : ''}`
    }
  }

  const 已存在 = fs.existsSync(路径)
  if (已存在) {
    const 信息 = fs.statSync(路径)
    if (信息.isDirectory()) return { ok: false, content: `❌ ${相对} 是目录，不能写入` }
  }

  fs.mkdirSync(path.dirname(路径), { recursive: true })
  const 前内容 = 已存在 && fs.existsSync(路径) ? fs.readFileSync(路径) : Buffer.alloc(0)
  const 提交 = 原子写入(路径, 内容, ctx.conversationId)
  if (!提交.ok) return { ok: false, content: `❌ 写入未提交：${提交.说明}` }
  记录文件版本({ 绝对路径: 路径, 会话: ctx.conversationId, 操作: '写', 前内容 })
  return { ok: true, content: `✅ 已写入 ${相对}（${内容.length} 字符）` }
}

/** 追加内容到文件末尾 */
export async function 追加文件(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 相对 = 取文本(参数, 'path', true)
  const 内容 = 取文本(参数, 'content')
  const 路径 = 解析路径(相对, ctx, '写')
  if (fs.existsSync(路径)) {
    const 信息 = fs.statSync(路径)
    if (信息.isDirectory()) return { ok: false, content: `❌ ${相对} 是目录，不能追加内容` }
  }
  fs.mkdirSync(path.dirname(路径), { recursive: true })
  const 追加前内容 = fs.existsSync(路径) ? fs.readFileSync(路径) : Buffer.alloc(0)
  const 合并后 = 追加前内容.length > 0 ? Buffer.concat([追加前内容, Buffer.from(内容, 'utf8')]) : Buffer.from(内容, 'utf8')
  const 提交 = 原子写入(路径, 合并后, ctx.conversationId)
  if (!提交.ok) return { ok: false, content: `❌ 追加未提交：${提交.说明}` }
  记录文件版本({ 绝对路径: 路径, 会话: ctx.conversationId, 操作: '追加', 前内容: 追加前内容 })
  return { ok: true, content: `✅ 已追加 ${内容.length} 字符到 ${相对}` }
}

/** 列出目录 */
export function 列出目录(参数: Record<string, unknown>, ctx: 工具上下文): 工具结果 {
  const 相对 = 取文本(参数, 'path') || '.'
  const 路径 = 解析路径(相对, ctx, '读')
  if (!fs.existsSync(路径)) return { ok: false, content: `❌ 目录不存在：${相对}` }
  const 信息 = fs.statSync(路径)
  if (!信息.isDirectory()) return { ok: false, content: `❌ ${相对} 不是目录` }

  const 条目 = fs.readdirSync(路径, { withFileTypes: true })
  const 行: string[] = []
  for (const 项 of 条目.slice(0, 300)) {
    const 全路径 = path.join(路径, 项.name)
    let 附加 = ''
    try {
      const 子信息 = fs.statSync(全路径)
      附加 = 项.isDirectory() ? '' : `（${显示大小(子信息.size)}）`
    } catch {
      附加 = ''
    }
    行.push(`- ${项.name}${是目录后缀(项.isDirectory())}${附加 ? ' ' + 附加 : ''}`)
  }

  return {
    ok: true,
    content: `✅ ${相对} 共 ${条目.length} 项${条目.length > 300 ? '（仅显示前 300 项）' : ''}\n${行.join('\n') || '（空目录）'}`
  }
}

function 是目录后缀(是目录: boolean): string {
  return 是目录 ? '/' : ''
}

/** 删除单个文件（需要二次确认，不处理目录） */
export async function 删除文件(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 相对 = 取文本(参数, 'path', true)
  const 路径 = 解析路径(相对, ctx, '删')
  if (!fs.existsSync(路径)) return { ok: false, content: `❌ 文件不存在：${相对}` }
  const 信息 = fs.statSync(路径)
  if (信息.isDirectory()) {
    return { ok: false, content: `❌ ${相对} 是目录；为避免误删，神识 只允许删除单个文件，请先确认目录内容` }
  }

  // 删除前先留一份内容，删完才能一键找回
  记录文件版本({ 绝对路径: 路径, 会话: ctx.conversationId, 操作: '删除' })
  const 提交 = 隔离删除(路径, ctx.conversationId)
  if (!提交.ok) return { ok: false, content: `❌ 删除未提交：${提交.说明}` }
  return { ok: true, content: `✅ 已删除 ${相对}（${提交.说明}）` }
}

/** 创建目录（已存在则直接返回成功） */
export function 创建目录(参数: Record<string, unknown>, ctx: 工具上下文): 工具结果 {
  const 相对 = 取文本(参数, 'path', true)
  const 路径 = 解析路径(相对, ctx, '写')
  if (fs.existsSync(路径)) {
    const 信息 = fs.statSync(路径)
    if (信息.isDirectory()) return { ok: true, content: `✅ 目录已存在：${相对}` }
    return { ok: false, content: `❌ ${相对} 已存在且不是目录` }
  }
  fs.mkdirSync(路径, { recursive: true })
  return { ok: true, content: `✅ 已创建目录 ${相对}` }
}

/** 复制文件（目标已存在需确认；只处理文件） */
export async function 复制文件(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 源相对 = 取文本(参数, 'source', true)
  const 目标相对 = 取文本(参数, 'target', true)
  const 源 = 解析路径(源相对, ctx, '读')
  const 目标 = 解析路径(目标相对, ctx, '写')
  if (!fs.existsSync(源)) return { ok: false, content: `❌ 源文件不存在：${源相对}` }
  const 信息 = fs.statSync(源)
  if (信息.isDirectory()) return { ok: false, content: `❌ ${源相对} 是目录，copy_file 只复制单个文件` }
  if (path.resolve(源) === path.resolve(目标)) return { ok: false, content: '❌ 源与目标是同一个文件' }
  if (信息.size > 100 * 1024 * 1024) {
    return { ok: false, content: `❌ 文件过大（${显示大小(信息.size)}），超过 100MB 复制上限` }
  }

  if (fs.existsSync(目标)) {
    const 目标信息 = fs.statSync(目标)
    if (目标信息.isDirectory()) return { ok: false, content: `❌ 目标 ${目标相对} 是目录` }
  }

  fs.mkdirSync(path.dirname(目标), { recursive: true })
  fs.copyFileSync(源, 目标)
  return { ok: true, content: `✅ 已复制 ${源相对} → ${目标相对}（${显示大小(信息.size)}）` }
}

/** 移动/重命名文件（始终二次确认） */
export async function 移动文件(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 源相对 = 取文本(参数, 'source', true)
  const 目标相对 = 取文本(参数, 'target', true)
  const 源 = 解析路径(源相对, ctx, '写')
  const 目标 = 解析路径(目标相对, ctx, '写')
  if (!fs.existsSync(源)) return { ok: false, content: `❌ 源文件不存在：${源相对}` }
  const 信息 = fs.statSync(源)
  if (信息.isDirectory()) return { ok: false, content: `❌ ${源相对} 是目录，move_file 只移动单个文件` }
  if (path.resolve(源) === path.resolve(目标)) return { ok: false, content: '❌ 源与目标是同一个文件' }

  const 目标已存在 = fs.existsSync(目标)
  if (目标已存在 && fs.statSync(目标).isDirectory()) {
    return { ok: false, content: `❌ 目标 ${目标相对} 是目录` }
  }
  fs.mkdirSync(path.dirname(目标), { recursive: true })
  fs.renameSync(源, 目标)
  return { ok: true, content: `✅ 已移动 ${源相对} → ${目标相对}` }
}

/** 按名称关键字递归查找文件（限制深度与结果数，跳过依赖/版本库目录） */
export function 搜索文件(参数: Record<string, unknown>, ctx: 工具上下文): 工具结果 {
  const 关键字 = 取文本(参数, 'keyword', true)
  const 相对 = 取文本(参数, 'path') || '.'
  const 根 = 解析路径(相对, ctx, '读')
  const 上限 = typeof 参数.limit === 'number' ? Math.max(1, Math.min(200, Math.floor(参数.limit))) : 50
  const 深度上限 = typeof 参数.maxDepth === 'number' ? Math.max(1, Math.min(10, Math.floor(参数.maxDepth))) : 4
  const 跳过目录 = new Set(['node_modules', '.git', 'dist', 'dist-main', 'dist-renderer', '发布包', '__pycache__', '.venv'])

  if (!fs.existsSync(根)) return { ok: false, content: `❌ 目录不存在：${相对}` }
  if (!fs.statSync(根).isDirectory()) return { ok: false, content: `❌ ${相对} 不是目录` }

  const 命中: string[] = []
  let 扫描过 = 0
  const 排队: Array<{ 路径: string; 深度: number }> = [{ 路径: 根, 深度: 0 }]

  while (排队.length > 0 && 命中.length < 上限 && 扫描过 < 20000) {
    const 当前 = 排队.shift()
    if (!当前) break
    let 条目: fs.Dirent[]
    try {
      条目 = fs.readdirSync(当前.路径, { withFileTypes: true })
    } catch {
      continue
    }
    for (const 项 of 条目) {
      扫描过 += 1
      const 全路径 = path.join(当前.路径, 项.name)
      if (项.isDirectory()) {
        if (跳过目录.has(项.name) || 当前.深度 >= 深度上限) continue
        排队.push({ 路径: 全路径, 深度: 当前.深度 + 1 })
        continue
      }
      if (!项.name.toLowerCase().includes(关键字.toLowerCase())) continue
      try {
        const 子信息 = fs.statSync(全路径)
        命中.push(`${path.relative(ctx.工作目录, 全路径).replace(/\\/g, '/')}（${显示大小(子信息.size)}）`)
      } catch {
        命中.push(path.relative(ctx.工作目录, 全路径).replace(/\\/g, '/'))
      }
      if (命中.length >= 上限) break
    }
  }

  if (命中.length === 0) {
    return { ok: true, content: `没有找到名称包含「${关键字}」的文件（扫描 ${扫描过} 项，深度上限 ${深度上限}）` }
  }
  return {
    ok: true,
    content: `✅ 找到 ${命中.length} 个名称包含「${关键字}」的文件${命中.length >= 上限 ? `（已达到 ${上限} 条上限，可能还有更多）` : ''}\n${命中.map((项) => `- ${项}`).join('\n')}`
  }
}

import fs from 'node:fs'
import type { 工具上下文, 工具结果 } from './类型'
import type { 编码批量变更集, 编码批量变更文件, 编码批量撤回结果 } from '../../共享/类型'
import { 取布尔, 取数字, 取文本 } from './类型'
import { 执行命令 } from './命令工具'
import { 读取编码概览, 读取编码文件, 列出编码目录, 搜索编码文件, 保存编码文件, 新建编码文件, 移动编码文件, 删除编码文件 } from '../编码/工作区'
import { 读取编码Git状态, 读取编码Git差异, 读取编码Git历史, 读取编码Git提交详情 } from '../编码/Git'
import { 解析受限路径 } from './安全'
import { 安全门槛启用 } from '../../共享/安全门槛'

function 显示大小(字节: number): string {
  if (字节 < 1024) return `${字节} B`
  if (字节 < 1024 * 1024) return `${(字节 / 1024).toFixed(1)} KB`
  return `${(字节 / 1024 / 1024).toFixed(2)} MB`
}

function 取根(ctx?: 工具上下文) {
  const 概览 = 读取编码概览(ctx?.编码根)
  if (!概览.已选择) throw new Error('尚未选择编码工作区。请先在侧栏「编码 / 本机文件夹编辑」里选择一个本地文件夹')
  return 概览
}

function 失败(错误: unknown): 工具结果 {
  return { ok: false, content: `❌ ${错误 instanceof Error ? 错误.message : String(错误)}` }
}

/** 列出编码工作区目录；只允许用户选中的根目录内部 */
export function 编码列目录工具(参数: Record<string, unknown>, ctx?: 工具上下文): 工具结果 {
  try {
    const 概览 = 取根(ctx)
    const 相对 = 取文本(参数, 'path') || '.'
    const 条目 = 列出编码目录(相对, ctx?.编码根)
    const 显示 = 条目.slice(0, 300)
    const 行 = 显示.map((项) => {
      const 后缀 = 项.类型 === '目录' ? '/' : ''
      const 大小 = 项.类型 === '目录' ? '' : ` ${显示大小(项.大小)}`
      return `- ${项.相对路径}${后缀}${大小}`
    })
    return {
      ok: true,
      content:
        `✅ 编码工作区「${概览.名称}」目录 ${相对}，共 ${条目.length} 项` +
        `${条目.length > 显示.length ? '（仅显示前 300 项，可进入子目录继续查看）' : ''}\n` +
        `根目录：${概览.根目录}\n\n${行.join('\n') || '（空目录）'}`
    }
  } catch (错误) {
    return 失败(错误)
  }
}

/** 读取编码工作区内的文本文件，返回内容、编码、修改时间和编辑能力 */
export function 编码读取工具(参数: Record<string, unknown>, ctx?: 工具上下文): 工具结果 {
  try {
    void 取根(ctx)
    const 相对 = 取文本(参数, 'path', true).trim()
    if (!相对) return { ok: false, content: '❌ 文件路径不能为空' }
    const 文件 = 读取编码文件(相对, ctx?.编码根)
    const 行数组 = 文件.内容.split(/\r?\n/)
    const 总行 = Math.max(1, 行数组.length)
    const 起 = Math.max(1, Math.min(总行, Math.floor(取数字(参数, 'startLine', 1))))
    const 止输入 = Math.floor(取数字(参数, 'endLine', 0))
    const 止 = 止输入 > 0 ? Math.max(起, Math.min(总行, 止输入)) : 总行
    const 片段 = 行数组.slice(起 - 1, 止).join('\n')
    let 内容 = 片段
    if (内容.length > 30000) {
      内容 = `${内容.slice(0, 30000)}\n\n……（已截断，共 ${片段.length} 字符；可用 startLine/endLine 继续读取）`
    }
    const 范围 = 起 === 1 && 止 === 总行 ? '' : `，第 ${起}-${止} 行`
    return {
      ok: true,
      content:
        `✅ 已读取 ${文件.相对路径}（${显示大小(文件.大小)}，${文件.编码}，${文件.可编辑 ? '可编辑' : '只读'}，` +
        `修改时间 ${文件.修改时间}${范围}，全文 ${总行} 行）\n\n${内容}`
    }
  } catch (错误) {
    return 失败(错误)
  }
}

/** 在编码工作区内按文件内容搜索，返回相对路径、行号与命中行 */
export function 编码搜索工具(参数: Record<string, unknown>, ctx?: 工具上下文): 工具结果 {
  try {
    const 概览 = 取根(ctx)
    const 词 = 取文本(参数, 'query', true).trim()
    if (!词) return { ok: false, content: '❌ 搜索关键词不能为空' }
    const 范围 = 取文本(参数, 'path') || '.'
    const 上限 = Math.max(1, Math.min(100, Math.floor(取数字(参数, 'limit', 30))))
    const 命中 = 搜索编码文件(词, 范围, 上限, ctx?.编码根)
    if (命中.length === 0) {
      return {
        ok: true,
        content: `没有在编码工作区「${概览.名称}」找到包含「${词}」的内容（搜索范围 ${范围}）`
      }
    }
    const 行 = 命中.map((项) => `- ${项.相对路径}:${项.行号}  ${项.内容}`)
    return {
      ok: true,
      content:
        `✅ 在编码工作区「${概览.名称}」找到 ${命中.length} 处包含「${词}」的内容` +
        `${命中.length >= 上限 ? `（已达到 ${上限} 条上限，可缩小搜索范围）` : ''}\n` +
        `根目录：${概览.根目录}\n\n${行.join('\n')}`
    }
  } catch (错误) {
    return 失败(错误)
  }
}

function 转LF(文本: string): string {
  return 文本.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

function 换行风格(文本: string): '\n' | '\r\n' {
  const 总数 = (文本.match(/\n/g) || []).length
  const CRLF = (文本.match(/\r\n/g) || []).length
  return CRLF > 0 && CRLF >= 总数 - CRLF ? '\r\n' : '\n'
}

function 行号(文本: string, 索引: number): number {
  let 行 = 1
  for (let i = 0; i < 索引; i += 1) if (文本[i] === '\n') 行 += 1
  return 行
}

function 查找全部(文本: string, 片段: string): number[] {
  const 位置: number[] = []
  let 起点 = 0
  while (起点 <= 文本.length - 片段.length) {
    const 索引 = 文本.indexOf(片段, 起点)
    if (索引 < 0) break
    位置.push(索引)
    起点 = 索引 + Math.max(1, 片段.length)
  }
  return 位置
}

function 截断行(行: string, 上限 = 240): string {
  return 行.length > 上限 ? `${行.slice(0, 上限)}…` : 行
}

function 差异块(旧片段: string, 新片段: string, 起始行: number, 序号: number, 次数: number): string {
  const 旧行 = 旧片段.split('\n')
  const 新行 = 新片段 === '' ? [] : 新片段.split('\n')
  const 行 = [`@@ 替换 ${序号} · 第 ${起始行} 行${次数 > 1 ? ` · 共 ${次数} 处` : ''} @@`]
  const 最多 = 10
  for (const 内容 of 旧行.slice(0, 最多)) 行.push(`- ${截断行(内容)}`)
  if (旧行.length > 最多) 行.push(`- …（省略 ${旧行.length - 最多} 行）`)
  for (const 内容 of 新行.slice(0, 最多)) 行.push(`+ ${截断行(内容)}`)
  if (新行.length > 最多) 行.push(`+ …（省略 ${新行.length - 最多} 行）`)
  if (新行.length === 0) 行.push('+ （删除这段内容）')
  return 行.join('\n')
}

function 解析替换项(参数: Record<string, unknown>): Array<{ 旧: string; 新: string; 全部: boolean }> {
  if (!Array.isArray(参数.replacements)) throw new Error('replacements 必须是数组，每项包含 oldText 与 newText')
  if (参数.replacements.length < 1) throw new Error('replacements 至少需要一项')
  if (参数.replacements.length > 50) throw new Error('一次最多替换 50 项，请拆成多次 coding_patch')
  return 参数.replacements.map((项, 序号) => {
    if (!项 || typeof 项 !== 'object' || Array.isArray(项)) throw new Error(`第 ${序号 + 1} 项不是对象`)
    const 记录 = 项 as Record<string, unknown>
    const 旧 = String(记录.oldText ?? '')
    if (!旧) throw new Error(`第 ${序号 + 1} 项 oldText 不能为空`)
    if (!Object.prototype.hasOwnProperty.call(记录, 'newText')) throw new Error(`第 ${序号 + 1} 项缺少 newText；删除内容也要传空字符串`)
    const 新 = String(记录.newText ?? '')
    if (旧.length > 200000 || 新.length > 200000) throw new Error(`第 ${序号 + 1} 项内容过长，单段最多 200000 字符`)
    return { 旧, 新, 全部: 记录.all === true || 记录.all === 'true' }
  })
}

interface 单文件补丁准备 {
  相对路径: string
  当前修改时间: number
  原内容: string
  待写入: string
  差异: string
  统计: string[]
  原大小: number
  新大小: number
}

/** 只准备一个文件的替换结果，不写盘；单文件和批量补丁共用 */
function 准备单文件补丁(
  相对: string,
  替换: Array<{ 旧: string; 新: string; 全部: boolean }>,
  修订: number,
  根覆盖?: string
): 单文件补丁准备 {
  const 当前 = 读取编码文件(相对, 根覆盖)
  if (!当前.可编辑) {
    throw new Error(`${当前.相对路径} 的编码为 ${当前.编码}，编码工作区不会写回，以免破坏原编码`)
  }
  if (安全门槛启用 && !Number.isFinite(修订)) {
    throw new Error(`修改 ${当前.相对路径} 前请先 coding_read 读取文件，并把返回的修改时间作为 expectedMtime 传入`)
  }
  if (安全门槛启用 && Math.abs(当前.修改时间 - 修订) > 1) {
    throw new Error(`${当前.相对路径} 已被其他程序修改（当前修改时间 ${当前.修改时间}），请重新 coding_read 后再改`)
  }

  const 原风格 = 换行风格(当前.内容)
  let 内容 = 转LF(当前.内容)
  const 预览: string[] = []
  const 统计: string[] = []
  for (let 序号 = 0; 序号 < 替换.length; 序号 += 1) {
    const 项 = 替换[序号]
    const 旧 = 转LF(项.旧)
    const 新 = 转LF(项.新)
    const 位置 = 查找全部(内容, 旧)
    if (位置.length === 0) {
      throw new Error(`第 ${序号 + 1} 项 oldText 在 ${当前.相对路径} 中未找到，未写入任何内容`)
    }
    if (位置.length > 1 && !项.全部) {
      throw new Error(
        `第 ${序号 + 1} 项 oldText 在 ${当前.相对路径} 中出现 ${位置.length} 次，请给更长的唯一片段，或明确设置 all=true`
      )
    }
    const 采用 = 项.全部 ? 位置 : [位置[0]]
    预览.push(差异块(旧, 新, 行号(内容, 采用[0]), 序号 + 1, 采用.length))
    统计.push(`第 ${序号 + 1} 项：${采用.length} 处`)
    if (项.全部) {
      内容 = 内容.split(旧).join(新)
    } else {
      const 起点 = 位置[0]
      内容 = `${内容.slice(0, 起点)}${新}${内容.slice(起点 + 旧.length)}`
    }
  }

  if (内容 === 转LF(当前.内容)) {
    throw new Error(`替换后 ${当前.相对路径} 内容没有变化，未写入`)
  }
  const 待写入 = 原风格 === '\r\n' ? 内容.replace(/\n/g, '\r\n') : 内容
  let 差异 = 预览.join('\n\n')
  if (差异.length > 6000) 差异 = `${差异.slice(0, 6000)}\n…（差异预览已截断，共 ${预览.length} 处替换）`
  return {
    相对路径: 当前.相对路径,
    当前修改时间: 当前.修改时间,
    原内容: 当前.内容,
    待写入,
    差异,
    统计,
    原大小: 当前.大小,
    新大小: Buffer.byteLength(待写入, 'utf8')
  }
}

interface 内部批量变更文件 extends 编码批量变更文件 {
  原内容: string
  写入后内容: string
  已撤回?: boolean
}

interface 内部批量变更集 extends 编码批量变更集 {
  根目录: string
  文件: 内部批量变更文件[]
}

/** 最近一次成功批量修改；只保留当前应用会话，换工作区后拒绝跨根撤回 */
let 最近批量变更: 内部批量变更集 | null = null

function 公开批量变更(集: 内部批量变更集 | null): 编码批量变更集 | null {
  if (!集) return null
  return {
    id: 集.id,
    时间: 集.时间,
    根目录: 集.根目录,
    替换总数: 集.替换总数,
    状态: 集.状态,
    文件: 集.文件.map((项) => {
      const 公开项: 编码批量变更文件 = {
        相对路径: 项.相对路径,
        原大小: 项.原大小,
        新大小: 项.新大小,
        替换: 项.替换,
        差异: 项.差异,
        写入后修改时间: 项.写入后修改时间
      }
      if (项.撤回状态) 公开项.撤回状态 = 项.撤回状态
      if (项.撤回错误) 公开项.撤回错误 = 项.撤回错误
      return 公开项
    })
  }
}

/** 记录一次已完整写入的批量变更，供编码面板审查和撤回 */
function 记录批量变更(根目录: string, 准备列表: 单文件补丁准备[], 已写: Array<{ 相对路径: string; 写入后修改时间: number }>, 替换总数: number): void {
  最近批量变更 = {
    id: String(Date.now()),
    时间: Date.now(),
    根目录,
    替换总数,
    状态: '可撤回',
    文件: 准备列表.map((准备, 序号) => {
      const 差异 = 准备.差异.length > 2500 ? `${准备.差异.slice(0, 2500)}\n…（差异已截断）` : 准备.差异
      return {
        相对路径: 准备.相对路径,
        原大小: 准备.原大小,
        新大小: 准备.新大小,
        替换: 准备.统计.join('；'),
        差异,
        写入后修改时间: 已写[序号].写入后修改时间,
        原内容: 准备.原内容,
        写入后内容: 准备.待写入
      }
    })
  }
}

/** 读取当前会话最近一次成功批量修改，供编码工作区审查 */
export function 读取最近编码批量变更(): 编码批量变更集 | null {
  return 公开批量变更(最近批量变更)
}

/** 撤回最近一次批量修改；逐文件校验写入后修改时间与内容，冲突文件拒绝覆盖 */
export function 撤回最近编码批量变更(): 编码批量撤回结果 {
  const 集 = 最近批量变更
  if (!集) {
    return { ok: false, message: '本会话还没有可撤回的批量修改', 变更: null, 已撤回: [], 失败: [] }
  }
  if (集.状态 === '已撤回') {
    return { ok: false, message: '这次批量修改已经撤回，不需要重复操作', 变更: 公开批量变更(集), 已撤回: [], 失败: [] }
  }
  try {
    const 概览 = 取根()
    if (概览.根目录 !== 集.根目录) {
      return {
        ok: false,
        message: '编码工作区已经切换到其他文件夹，不能跨目录撤回这次批量修改',
        变更: 公开批量变更(集),
        已撤回: [],
        失败: []
      }
    }
  } catch (错误) {
    return {
      ok: false,
      message: 错误 instanceof Error ? 错误.message : String(错误),
      变更: 公开批量变更(集),
      已撤回: [],
      失败: []
    }
  }

  const 已撤回: string[] = []
  const 失败: string[] = []
  for (let 序号 = 集.文件.length - 1; 序号 >= 0; 序号 -= 1) {
    const 项 = 集.文件[序号]
    if (项.已撤回) continue
    try {
      const 当前 = 读取编码文件(项.相对路径)
      if (Math.abs(当前.修改时间 - 项.写入后修改时间) > 1) {
        throw new Error(`写入后已被其他程序修改（当前修改时间 ${当前.修改时间}）`)
      }
      if (当前.内容 !== 项.写入后内容) {
        throw new Error('内容已变化，可能被其他程序改过；为避免覆盖，未撤回')
      }
      保存编码文件(项.相对路径, 项.原内容, 当前.修改时间)
      项.已撤回 = true
      项.撤回状态 = '已撤回'
      delete 项.撤回错误
      已撤回.push(项.相对路径)
    } catch (错误) {
      const 原因 = 错误 instanceof Error ? 错误.message : String(错误)
      项.撤回状态 = '撤回失败'
      项.撤回错误 = 原因
      失败.push(`${项.相对路径}：${原因}`)
    }
  }

  集.状态 = 失败.length === 0 ? '已撤回' : '部分撤回'
  const message =
    失败.length === 0
      ? `已撤回 ${已撤回.length} 个文件，全部恢复为批量修改前的内容`
      : `已撤回 ${已撤回.length} 个文件，${失败.length} 个文件因冲突未撤回：\n${失败.join('\n')}`
  return { ok: 失败.length === 0, message, 变更: 公开批量变更(集), 已撤回, 失败 }
}

/** 用精确文本替换修改编码工作区文件，先给出差异预览，确认后才写入 */
export async function 编码补丁工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  try {
    取根(ctx)
    const 相对 = 取文本(参数, 'path', true).trim()
    if (!相对) return { ok: false, content: '❌ 文件路径不能为空' }
    const 替换 = 解析替换项(参数)
    const 修订 = 取数字(参数, 'expectedMtime', Number.NaN)
    const 准备 = 准备单文件补丁(相对, 替换, 修订, ctx?.编码根)

    if (取布尔(参数, 'previewOnly', false)) {
      return {
        ok: true,
        content:
          `✅ ${准备.相对路径} 补丁预览，尚未写入\n` +
          `原大小：${显示大小(准备.原大小)}；修改后：${显示大小(准备.新大小)}\n` +
          `替换：${准备.统计.join('；')}\n\n${准备.差异}`
      }
    }

    const 同意 = await ctx.请求确认({
      title: 'AI 精确修改编码工作区文件',
      detail:
        `文件：${准备.相对路径}\n` +
        `替换：${准备.统计.join('；')}\n` +
        `原大小：${显示大小(准备.原大小)}\n` +
        `修改后：${显示大小(准备.新大小)}\n\n差异预览：\n${准备.差异}`,
      risk: '只替换匹配到的文本；若文件在读取后被其他程序改过，本次修改会被拒绝。',
      kind: 'file'
    })
    if (!同意) return { ok: false, content: `⛔ 用户拒绝修改 ${准备.相对路径}，本次未写入` }

    const 结果 = 保存编码文件(准备.相对路径, 准备.待写入, 准备.当前修改时间, ctx?.编码根)
    return {
      ok: true,
      content:
        `✅ 已修改 ${结果.相对路径}（${显示大小(结果.大小)}，修改时间 ${结果.修改时间}）\n` +
        `替换：${准备.统计.join('；')}\n\n${准备.差异}`
    }
  } catch (错误) {
    return 失败(错误)
  }
}

/** 一次精确修改多个文件：先全量预检，再按顺序写；中途失败会把已写文件恢复到原内容 */
export async function 编码多文件补丁工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  try {
    const 概览 = 取根(ctx)
    if (!Array.isArray(参数.files)) throw new Error('files 必须是数组，每项包含 path、expectedMtime 与 replacements')
    const 文件数 = 参数.files.length
    if (文件数 < 1) throw new Error('files 至少需要一个文件')
    if (文件数 > 20) throw new Error('一次最多修改 20 个文件，请拆成多次 coding_patch_many')

    const 准备列表: 单文件补丁准备[] = []
    const 去重 = new Set<string>()
    let 替换总数 = 0

    for (let 序号 = 0; 序号 < 文件数; 序号 += 1) {
      const 项 = 参数.files[序号]
      if (!项 || typeof 项 !== 'object' || Array.isArray(项)) throw new Error(`第 ${序号 + 1} 个文件不是对象`)
      const 记录 = 项 as Record<string, unknown>
      const 相对 = String(记录.path ?? '').trim()
      if (!相对) throw new Error(`第 ${序号 + 1} 个文件缺少 path`)
      const 键 = 相对.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
      if (去重.has(键)) throw new Error(`第 ${序号 + 1} 个文件与前面的 path 重复：${相对}`)
      去重.add(键)
      const 替换 = 解析替换项(记录)
      替换总数 += 替换.length
      if (替换总数 > 200) throw new Error('一次最多 200 处替换，请拆成多次 coding_patch_many')
      const 修订 = 取数字(记录, 'expectedMtime', Number.NaN)
      if (!Number.isFinite(修订)) throw new Error(`第 ${序号 + 1} 个文件 ${相对} 缺少 expectedMtime，请先 coding_read 读取`)
      try {
        准备列表.push(准备单文件补丁(相对, 替换, 修订, ctx?.编码根))
      } catch (错误) {
        throw new Error(`第 ${序号 + 1} 个文件「${相对}」：${错误 instanceof Error ? 错误.message : String(错误)}`)
      }
    }

    const 新总字节 = 准备列表.reduce((合计, 项) => 合计 + 项.新大小, 0)
    if (新总字节 > 20 * 1024 * 1024) throw new Error('修改后总内容超过 20 MB，本次未写入')

    const 行: string[] = []
    for (let 序号 = 0; 序号 < 准备列表.length; 序号 += 1) {
      const 准备 = 准备列表[序号]
      let 差异 = 准备.差异
      if (差异.length > 2500) 差异 = `${差异.slice(0, 2500)}\n…（本文件差异已截断）`
      行.push(
        `【${序号 + 1}/${准备列表.length}】${准备.相对路径}\n` +
          `原大小：${显示大小(准备.原大小)}；修改后：${显示大小(准备.新大小)}\n` +
          `替换：${准备.统计.join('；')}\n${差异}`
      )
    }
    let 详情 = 行.join('\n\n')
    if (详情.length > 14000) 详情 = `${详情.slice(0, 14000)}\n…（多文件差异已截断，共 ${准备列表.length} 个文件）`

    if (取布尔(参数, 'previewOnly', false)) {
      return {
        ok: true,
        content:
          `✅ 多文件补丁预览，尚未写入\n` +
          `文件：${准备列表.length} 个；替换：${替换总数} 处；修改后合计：${显示大小(新总字节)}\n\n${详情}`
      }
    }

    const 同意 = await ctx.请求确认({
      title: 'AI 批量精确修改编码工作区文件',
      detail:
        `文件：${准备列表.length} 个\n` +
        `替换：${替换总数} 处\n` +
        `修改后合计：${显示大小(新总字节)}\n\n${详情}`,
      risk: '会按顺序写入；任意文件写入失败会回滚已写文件。若进程被强制结束或断电，可能留下部分修改。',
      kind: 'file'
    })
    if (!同意) return { ok: false, content: `⛔ 用户拒绝批量修改 ${准备列表.length} 个文件，本次未写入` }

    const 已写: Array<{ 相对路径: string; 原内容: string; 写入后修改时间: number }> = []
    let 当前文件 = ''
    try {
      for (const 准备 of 准备列表) {
        当前文件 = 准备.相对路径
        const 结果 = 保存编码文件(准备.相对路径, 准备.待写入, 准备.当前修改时间, ctx?.编码根)
        已写.push({ 相对路径: 准备.相对路径, 原内容: 准备.原内容, 写入后修改时间: 结果.修改时间 })
      }
    } catch (错误) {
      const 回滚失败: string[] = []
      for (let 序号 = 已写.length - 1; 序号 >= 0; 序号 -= 1) {
        const 项 = 已写[序号]
        try {
          保存编码文件(项.相对路径, 项.原内容, 项.写入后修改时间, ctx?.编码根)
        } catch (回滚错误) {
          回滚失败.push(`${项.相对路径}：${回滚错误 instanceof Error ? 回滚错误.message : String(回滚错误)}`)
        }
      }
      const 原因 = `写入 ${当前文件} 时失败：${错误 instanceof Error ? 错误.message : String(错误)}`
      if (回滚失败.length > 0) {
        return {
          ok: false,
          content: `❌ 批量修改失败：${原因}\n⚠️ ${已写.length} 个已写文件中有 ${回滚失败.length} 个回滚失败：\n${回滚失败.join('\n')}`
        }
      }
      return {
        ok: false,
        content:
          `❌ 批量修改失败：${原因}\n` +
          (已写.length > 0 ? `已回滚 ${已写.length} 个已写文件，没有留下部分修改` : '尚未写入任何文件')
      }
    }

    记录批量变更(概览.根目录, 准备列表, 已写, 替换总数)

    const 摘要 = 准备列表.map((准备, 序号) => `${序号 + 1}. ${准备.相对路径}：${准备.统计.join('；')}`).join('\n')
    return {
      ok: true,
      content:
        `✅ 已批量修改 ${准备列表.length} 个文件，共 ${替换总数} 处替换\n` +
        `${摘要}\n\n详情：\n${详情}`
    }
  } catch (错误) {
    return 失败(错误)
  }
}

/** 新建或覆盖编码工作区内的文本文件；覆盖前必须先用编码读取拿到修改时间 */
export async function 编码写入工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  try {
    const 概览 = 取根(ctx)
    const 相对 = 取文本(参数, 'path', true).trim()
    if (!相对) return { ok: false, content: '❌ 文件路径不能为空' }
    if (!Object.prototype.hasOwnProperty.call(参数, 'content')) {
      return { ok: false, content: '❌ 缺少 content：请提供完整文件内容；空文件也要明确传空字符串' }
    }
    const 内容 = 取文本(参数, 'content')
    const 绝对 = 解析受限路径(相对, 概览.根目录)

    if (fs.existsSync(绝对)) {
      const 当前 = 读取编码文件(相对, ctx?.编码根)
      if (!当前.可编辑) {
        return {
          ok: false,
          content: `❌ ${当前.相对路径} 的编码为 ${当前.编码}，编码工作区不会写回，以免破坏原编码`
        }
      }
      const 修订 = 取数字(参数, 'expectedMtime', Number.NaN)
      if (!Number.isFinite(修订)) {
        return {
          ok: false,
          content: `❌ 覆盖 ${当前.相对路径} 前请先 coding_read 读取文件，并把返回的修改时间作为 expectedMtime 传入`
        }
      }
      if (Math.abs(当前.修改时间 - 修订) > 1) {
        return {
          ok: false,
          content: `❌ ${当前.相对路径} 已被其他程序修改（当前修改时间 ${当前.修改时间}），请重新 coding_read 后再写`
        }
      }
      const 预览 = 内容.length > 500 ? `${内容.slice(0, 500)}……` : 内容
      const 同意 = await ctx.请求确认({
        title: 'AI 修改编码工作区文件',
        detail:
          `文件：${当前.相对路径}\n` +
          `原大小：${显示大小(当前.大小)}\n` +
          `新内容：${内容.length} 字符\n\n预览：\n${预览}`,
        risk: '覆盖后原内容不可恢复；若文件在读取后被其他程序改过，本次写入会被拒绝。',
        kind: 'file'
      })
      if (!同意) return { ok: false, content: `⛔ 用户拒绝覆盖 ${当前.相对路径}，本次未写入` }
      const 结果 = 保存编码文件(相对, 内容, 当前.修改时间, ctx?.编码根)
      return {
        ok: true,
        content: `✅ 已写入 ${结果.相对路径}（${显示大小(结果.大小)}，修改时间 ${结果.修改时间}）`
      }
    }

    const 结果 = 新建编码文件(相对, 内容, ctx?.编码根)
    return { ok: true, content: `✅ 已创建 ${结果.相对路径}（${显示大小(结果.大小)}，修改时间 ${结果.修改时间}）` }
  } catch (错误) {
    if (错误 instanceof Error && 错误.message.includes('同名文件或文件夹已存在')) {
      return { ok: false, content: `❌ ${错误.message}，请先 coding_read 读取现有文件，再带 expectedMtime 覆盖` }
    }
    return 失败(错误)
  }
}

/** 在编码工作区根目录执行单条命令，用于构建、测试与 git 状态检查 */
export async function 编码执行工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  try {
    const 概览 = 取根(ctx)
    return await 执行命令(参数, { ...ctx, 工作目录: 概览.根目录 })
  } catch (错误) {
    return 失败(错误)
  }
}

/** 只读查看 Git 状态、差异、历史与单次提交；不暂存、不提交、不切分支 */
export async function 编码Git工具(参数: Record<string, unknown>, _ctx?: 工具上下文): Promise<工具结果> {
  try {
    const 动作 = (取文本(参数, 'action') || 'status').trim().toLowerCase()
    if (!['status', 'diff', 'log', 'show'].includes(动作)) {
      return { ok: false, content: '❌ action 只支持 status（仓库状态）、diff（单文件差异）、log（提交历史）或 show（单次提交详情）' }
    }
    if (动作 === 'status') {
      const 状态 = await 读取编码Git状态()
      const 行 = [`分支：${状态.分支}${状态.上游 ? ` → ${状态.上游}` : ''}`]
      if (状态.领先 || 状态.落后) 行.push(`与上游：领先 ${状态.领先}，落后 ${状态.落后}`)
      行.push(`变更：${状态.修改数} 个修改，${状态.未跟踪数} 个未跟踪`)
      if (!状态.变更.length) {
        行.push('', '工作区干净，没有变更')
      } else {
        行.push('')
        for (const 项 of 状态.变更.slice(0, 300)) {
          行.push(`${项.状态.padEnd(14)} ${项.相对路径}${项.原路径 ? `（原 ${项.原路径}）` : ''}`)
        }
        if (状态.变更.length > 300) 行.push(`…… 共 ${状态.变更.length} 个变更，只显示前 300 个`)
      }
      return { ok: true, content: 行.join('\n') }
    }
    if (动作 === 'log') {
      const 历史 = await 读取编码Git历史()
      if (历史.错误 && !历史.提交.length) return { ok: true, content: `分支：${历史.分支}\n${历史.错误}` }
      const 行 = [`分支：${历史.分支}，最近 ${历史.提交.length} 次提交`]
      for (const 项 of 历史.提交) 行.push(`${项.短哈希}  ${项.时间}  ${项.作者}  ${项.标题}`)
      return { ok: true, content: 行.join('\n') }
    }
    if (动作 === 'show') {
      const 哈希 = 取文本(参数, 'hash', true).trim()
      if (!哈希) return { ok: false, content: '❌ action=show 时必须提供 hash' }
      const 详情 = await 读取编码Git提交详情(哈希)
      if (详情.错误) return { ok: false, content: `❌ ${详情.错误}` }
      const 行 = [
        `提交：${详情.短哈希}  ${详情.时间}`,
        `作者：${详情.作者}`,
        `标题：${详情.标题}`,
        `文件：${详情.文件.length} 个`
      ]
      for (const 项 of 详情.文件.slice(0, 200)) {
        行.push(项.二进制 ? `  二进制  ${项.路径}` : `  +${项.增加} -${项.删除}  ${项.路径}`)
      }
      if (详情.文件.length > 200) 行.push(`  …… 共 ${详情.文件.length} 个文件，只显示前 200 个`)
      行.push('', 详情.差异 || '（没有文本差异）')
      return { ok: true, content: 行.join('\n') }
    }
    const 相对 = 取文本(参数, 'path', true).trim()
    if (!相对) return { ok: false, content: '❌ action=diff 时必须提供 path' }
    const 差异 = await 读取编码Git差异(相对)
    if (差异.错误) return { ok: false, content: `❌ ${差异.错误}` }
    return {
      ok: true,
      content: `Git 差异：${差异.相对路径}${差异.是否截断 ? '（已截断）' : ''}\n\n${差异.内容 || '（没有文本差异）'}`
    }
  } catch (错误) {
    return 失败(错误)
  }
}

/** 移动或重命名编码工作区里的单个文件，写入前必须用户确认 */
export async function 编码移动工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  try {
    const 原路径 = 取文本(参数, 'from', true).trim()
    const 新路径 = 取文本(参数, 'to', true).trim()
    if (!原路径 || !新路径) return { ok: false, content: '❌ 原路径 from 和新路径 to 都不能为空' }
    const 修订 = 参数.expectedMtime === undefined ? undefined : 取数字(参数, 'expectedMtime', Number.NaN)
    const 同意 = await ctx.请求确认({
      title: 'AI 移动编码工作区文件',
      detail: `原路径：${原路径}\n新路径：${新路径}`,
      risk: '移动后原路径不再存在；目标已存在、文件夹、符号链接和越界路径都会被拒绝。',
      kind: 'file'
    })
    if (!同意) return { ok: false, content: `⛔ 用户拒绝移动 ${原路径}，本次未执行` }
    const 结果 = 移动编码文件(原路径, 新路径, 修订, ctx?.编码根)
    return { ok: true, content: `✅ 已移动 ${结果.原路径} → ${结果.相对路径}（${显示大小(结果.大小)}）` }
  } catch (错误) {
    return 失败(错误)
  }
}

/** 删除编码工作区里的单个文件，操作前必须用户确认 */
export async function 编码删除工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  try {
    const 相对路径 = 取文本(参数, 'path', true).trim()
    if (!相对路径) return { ok: false, content: '❌ 文件路径不能为空' }
    const 修订 = 参数.expectedMtime === undefined ? undefined : 取数字(参数, 'expectedMtime', Number.NaN)
    const 同意 = await ctx.请求确认({
      title: 'AI 删除编码工作区文件',
      detail: `文件：${相对路径}`,
      risk: '删除后文件不可恢复；文件夹、符号链接、受保护目录和越界路径都会被拒绝。',
      kind: 'file'
    })
    if (!同意) return { ok: false, content: `⛔ 用户拒绝删除 ${相对路径}，本次未执行` }
    const 结果 = 删除编码文件(相对路径, 修订, ctx?.编码根)
    return { ok: true, content: `✅ 已删除 ${结果.相对路径}（${显示大小(结果.大小)}）` }
  } catch (错误) {
    return 失败(错误)
  }
}

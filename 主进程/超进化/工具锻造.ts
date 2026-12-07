import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { 超进化工具 } from '../../共享/类型'
import { 取能力, 取能力模块 } from '../内核/能力'
import { 追加超进化审计 } from './审计'
import { 读超进化JSON, 数超进化目录, 超进化目录, 写超进化JSON } from './数据'

export type 工具类型 = '文本统计' | '哈希' | 'JSON校验'

export interface 生成工具输入 {
  名称: string
  描述: string
  类型?: 工具类型
}

const 工具类型集: 工具类型[] = ['文本统计', '哈希', 'JSON校验']

function 取文本(输入: unknown): string {
  if (typeof 输入 === 'string') return 输入
  if (输入 && typeof 输入 === 'object' && '文本' in 输入) return String((输入 as { 文本?: unknown }).文本 ?? '')
  return ''
}

/** 声明式工具执行器：不读盘、不联网、不起进程，只做纯函数 */
export function 执行声明式工具(类型: 工具类型, 输入: unknown): unknown {
  const 文本 = 取文本(输入)
  if (类型 === '文本统计') {
    const 词数 = 文本.trim() ? 文本.trim().split(/\s+/).length : 0
    return { 长度: [...文本].length, 词数, 摘要: [...文本].slice(0, 24).join('') }
  }
  if (类型 === '哈希') {
    return { sha256: crypto.createHash('sha256').update(文本).digest('hex'), 长度: [...文本].length }
  }
  try {
    const 值 = JSON.parse(文本)
    return { ok: true, 类型: Array.isArray(值) ? 'array' : typeof 值 }
  } catch (错误) {
    return { ok: false, 错误: 错误 instanceof Error ? 错误.message : String(错误) }
  }
}

function 测试输入(类型: 工具类型): { 输入: { 文本: string }; 期望: unknown } {
  if (类型 === '文本统计') {
    return { 输入: { 文本: '超进化' }, 期望: { 长度: 3, 词数: 1, 摘要: '超进化' } }
  }
  if (类型 === '哈希') {
    const 实际 = 执行声明式工具('哈希', { 文本: '超进化' })
    return { 输入: { 文本: '超进化' }, 期望: 实际 }
  }
  return { 输入: { 文本: '{"ok":true}' }, 期望: { ok: true, 类型: 'object' } }
}

function 读工具目录(目录: string): 超进化工具 | null {
  return 读超进化JSON<超进化工具>(path.join(目录, 'tool.json'))
}

function 列工具(): 超进化工具[] {
  const 根 = 超进化目录('工具')
  try {
    return fs
      .readdirSync(根, { withFileTypes: true })
      .filter((项) => 项.isDirectory())
      .map((项) => 读工具目录(path.join(根, 项.name)))
      .filter((项): 项 is 超进化工具 => Boolean(项))
      .sort((甲, 乙) => 乙.创建时间 - 甲.创建时间)
  } catch {
    return []
  }
}

function 写工具文件(目录: string, 工具: Omit<超进化工具, '目录' | '已入库'>, 类型: 工具类型): void {
  const 测试 = 测试输入(类型)
  fs.mkdirSync(目录, { recursive: true })
  写超进化JSON(path.join(目录, 'tool.json'), { ...工具, 目录, 已入库: false, 类型 })
  写超进化JSON(path.join(目录, 'schema.json'), {
    名称: 工具.名称,
    类型,
    输入: { type: 'object', properties: { 文本: { type: 'string' } }, required: ['文本'] },
    输出: '由声明式执行器返回 JSON'
  })
  写超进化JSON(path.join(目录, 'test.json'), 测试)
  fs.writeFileSync(
    path.join(目录, 'tool.ts'),
    [
      'export interface 工具输入 { 文本: string }',
      '',
      '/** 声明式工具：真正的执行在主进程超进化.工具锻造里，本文件只描述参数与返回值 */',
      'export function 执行(输入: 工具输入): unknown {',
      `  return { 类型: '${类型}', 输入 }`,
      '}',
      ''
    ].join('\n'),
    'utf8'
  )
  fs.writeFileSync(
    path.join(目录, 'README.md'),
    [
      `# ${工具.名称}`,
      '',
      工具.描述,
      '',
      `- 类型：${类型}`,
      '- 执行方式：声明式，不直接读盘/联网/起进程。',
      '- 入库：通过 技能.库 保存静态技能说明，不生成可执行技能脚本。',
      ''
    ].join('\n'),
    'utf8'
  )
}

function 沉淀工具基因(工具: 超进化工具): string {
  try {
    const 基因库 = 取能力<(输入: { 动作: '发布工具'; 工具: 超进化工具 }) => { 基因: { id: string } }>(
      '超进化.基因库',
      '超进化'
    )
    return 基因库({ 动作: '发布工具', 工具 }).基因.id
  } catch (错误) {
    追加超进化审计(
      '超进化.工具锻造',
      工具.id,
      '基因沉淀失败',
      错误 instanceof Error ? 错误.message : String(错误)
    )
    return ''
  }
}

/** L3：生成一个声明式工具目录，并把静态说明登记进技能库 */
export function 生成超进化工具(输入: 生成工具输入): 超进化工具 {
  const 名称 = String(输入?.名称 || '').trim()
  const 描述 = String(输入?.描述 || '').trim()
  const 类型 = 工具类型集.includes(输入?.类型 as 工具类型) ? (输入.类型 as 工具类型) : '文本统计'
  if (!名称 || 名称.length > 70) throw new Error('工具名称不能为空且不超过 70 字')
  if (!描述 || 描述.length > 1000) throw new Error('工具描述不能为空且不超过 1000 字')
  if (名称.includes('/') || 名称.includes('\\') || 名称.includes('..')) throw new Error('工具名称不能包含路径分隔符')

  const id = `tool-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`
  const 目录 = path.join(超进化目录('工具'), id)
  const 创建时间 = Date.now()
  const 基础 = { id, 名称, 描述, 创建时间 }
  写工具文件(目录, 基础, 类型)

  let 技能文件 = ''
  try {
    const 技能库 = 取能力模块<{
      保存技能(
        输入: {
          name: string
          description: string
          tags?: string
          content: string
          file?: string
          allowedTools?: string[]
        },
        选项?: { 拒绝重名?: boolean }
      ): { file: string }
    }>('技能.库', '超进化')
    const 保存 = 技能库.保存技能(
      {
        name: `超进化工具-${名称}`,
        description: `超进化 L3 工具锻造生成的声明式工具：${描述}`,
        tags: '超进化,工具锻造,声明式',
        content: [
          `# 超进化工具：${名称}`,
          '',
          描述,
          '',
          `- 工具目录：设置/数据/超进化/工具/${id}`,
          `- 类型：${类型}`,
          '- 只作静态说明，不包含可执行技能脚本。'
        ].join('\n'),
        file: `超进化工具-${名称}.md`,
        allowedTools: []
      },
      { 拒绝重名: true }
    )
    技能文件 = 保存.file
  } catch (错误) {
    追加超进化审计('超进化.工具锻造', 名称, '失败', 错误 instanceof Error ? 错误.message : String(错误))
    throw new Error(`工具文件已生成，但技能入库失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }

  const 工具: 超进化工具 = { ...基础, 目录, 已入库: true, 技能文件 }
  工具.基因id = 沉淀工具基因(工具)
  写超进化JSON(path.join(目录, 'tool.json'), { ...工具, 类型 })
  追加超进化审计('超进化.工具锻造', 名称, '完成', { id, 类型, 技能文件, 基因id: 工具.基因id || '' })
  return 工具
}

/** L3 能力入口 */
export function 执行工具动作(输入: {
  动作: '列表' | '生成' | '检索'
  名称?: string
  描述?: string
  类型?: 工具类型
  关键词?: string
}): 超进化工具[] | 超进化工具 | { 工具数: number; 工具: 超进化工具[] } {
  if (输入?.动作 === '列表') return 列工具()
  if (输入?.动作 === '检索') {
    const 关键词 = String(输入.关键词 || '').trim().toLowerCase()
    return {
      工具数: 列工具().length,
      工具: 关键词
        ? 列工具().filter((项) => `${项.名称} ${项.描述}`.toLowerCase().includes(关键词))
        : 列工具()
    }
  }
  if (输入?.动作 === '生成') {
    if (!输入.名称 || !输入.描述) throw new Error('生成工具需要名称与描述')
    return 生成超进化工具({ 名称: 输入.名称, 描述: 输入.描述, 类型: 输入.类型 })
  }
  throw new Error(`未知工具动作：${String(输入?.动作 || '空')}`)
}

export function 工具数量(): number {
  return 数超进化目录(超进化目录('工具'))
}

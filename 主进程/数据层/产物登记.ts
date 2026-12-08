/**
 * 工具产物统一解析。
 *
 * 工具成功写出文件时优先由工具自己声明 artifacts；旧工具没有声明时，
 * 只有这里一份兼容推断，避免代理循环、技能运行各维护一套白名单。
 *
 * 本模块只做纯解析与 stat，不写数据库；登记由任务仓库统一完成。
 */
import fs from 'node:fs'
import path from 'node:path'

export interface 产物声明 {
  path: string
  kind?: '文件' | '目录'
  size?: number
}

export interface 产物解析输入 {
  工具: string
  参数文本?: string
  结果: {
    ok: boolean
    content?: string
    artifacts?: 产物声明[]
  }
  工作目录?: string
  编码根?: string
}

const 旧写工具 = /^(write_file|append_file|create_directory|coding_write|coding_patch|coding_patch_many|coding_move)$/i
const 编码工具 = /^coding_/i
const 文档后缀: Record<string, string> = {
  write_docx: '.docx',
  write_xlsx: '.xlsx',
  write_pptx: '.pptx',
  write_pdf: '.pdf'
}

function 补后缀(工具: string, 值: string): string {
  const 后缀 = 文档后缀[工具.toLowerCase()]
  if (!后缀) return 值
  return 值.toLowerCase().endsWith(后缀) ? 值 : `${值}${后缀}`
}

/** 旧工具没有 artifacts 时，只按参数里明确声明的 path/to/files 兼容推断 */
function 兼容声明(工具: string, 参数文本: string): 产物声明[] {
  if (!旧写工具.test(工具)) return []
  try {
    const 参数 = JSON.parse(参数文本 || '{}') as Record<string, unknown>
    if ((工具 === 'coding_patch' || 工具 === 'coding_patch_many') && (参数.previewOnly === true || 参数.previewOnly === 'true')) return []
    const 结果: 产物声明[] = []
    if (工具 === 'coding_patch_many' && Array.isArray(参数.files)) {
      for (const 文件 of 参数.files) {
        if (!文件 || typeof 文件 !== 'object' || Array.isArray(文件)) continue
        const 值 = String((文件 as Record<string, unknown>).path || '').trim()
        if (值) 结果.push({ path: 值, kind: '文件' })
      }
    } else {
      const 值 = typeof 参数.path === 'string' ? 参数.path : typeof 参数.to === 'string' ? 参数.to : ''
      if (值.trim()) 结果.push({ path: 值.trim(), kind: 工具 === 'create_directory' ? '目录' : '文件' })
    }
    return 结果
  } catch {
    return []
  }
}

function 绝对路径(工具: string, 值: string, 输入: 产物解析输入): string {
  const 根 = 编码工具.test(工具) ? 输入.编码根 : 输入.工作目录
  return path.resolve(根 || 输入.工作目录 || process.cwd(), 值)
}

/** 解析一次成功工具调用的产物；不存在的声明直接丢弃，避免产物清单出现幽灵条目 */
export function 解析工具产物(输入: 产物解析输入): 产物声明[] {
  if (!输入.结果.ok) return []
  const 声明 = 输入.结果.artifacts?.length ? 输入.结果.artifacts : 兼容声明(输入.工具, 输入.参数文本 || '')
  const 结果: 产物声明[] = []
  const 已见 = new Set<string>()
  for (const 项 of 声明) {
    const 原路径 = String(项?.path || '').trim()
    if (!原路径) continue
    const 完整 = 绝对路径(输入.工具, 补后缀(输入.工具, 原路径), 输入)
    const 键 = process.platform === 'win32' ? 完整.toLowerCase() : 完整
    if (已见.has(键)) continue
    已见.add(键)
    try {
      const 信息 = fs.statSync(完整)
      if (!信息.isFile() && !信息.isDirectory()) continue
      结果.push({
        path: 完整,
        kind: 信息.isDirectory() ? '目录' : '文件',
        size: 信息.isFile() ? 信息.size : 0
      })
    } catch {
      // 工具已成功但路径当下不可读：不登记，由验收器给出明确失败原因
    }
  }
  return 结果
}

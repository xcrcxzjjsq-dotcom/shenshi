import type { 巡检项, 巡检严重度 } from './巡检'

/** 规则只做文本/语法邻近的启发式判断；宁少报，不把注释和字符串当问题。 */
export interface 文件扫描结果 {
  项: 巡检项[]
  导出: Array<{ 名称: string; 行号: number }>
}

export interface 测试失败项 {
  名称: string
  文件: string
  行号: number
  消息: string
}

/** FNV-1a：只用于跨次扫描去重，不作为安全哈希。 */
export function 巡检指纹(规则: string, 文件: string, 摘要: string): string {
  const 原文 = `${规则}\u0000${文件.replace(/\\/g, '/')}\u0000${摘要}`
  let 值 = 0x811c9dc5
  for (let i = 0; i < 原文.length; i++) {
    值 ^= 原文.charCodeAt(i)
    值 = Math.imul(值, 0x01000193) >>> 0
  }
  return 值.toString(16).padStart(8, '0')
}

function 去字符串(文本: string): string {
  return String(文本 || '')
    .replace(/`(?:\\.|[^`])*`/g, '``')
    .replace(/'(?:\\.|[^'])*'/g, "''")
    .replace(/"(?:\\.|[^"])*"/g, '""')
}

function 是注释行(行: string): boolean {
  const 净 = 去字符串(行).trim()
  return 净.startsWith('//') || 净.startsWith('/*') || 净.startsWith('*') || 净.startsWith('<!--')
}

function 行号(文本: string, 位置: number): number {
  let 行 = 1
  for (let i = 0; i < 位置 && i < 文本.length; i++) if (文本.charCodeAt(i) === 10) 行 += 1
  return 行
}

function 添加(
  项: 巡检项[],
  规则: string,
  类别: 巡检项['类别'],
  文件: string,
  行号值: number,
  摘要: string,
  严重度: 巡检严重度
): void {
  const 指纹 = 巡检指纹(规则, 文件, 摘要)
  项.push({
    id: `巡检-${指纹}`,
    规则,
    类别,
    文件: 文件.replace(/\\/g, '/'),
    行号: 行号值,
    摘要: 摘要.slice(0, 200),
    严重度,
    指纹
  })
}

/** 导出声明名；只覆盖本仓库常见的具名导出。 */
export function 提取导出名(源码: string): Array<{ 名称: string; 行号: number }> {
  const 结果: Array<{ 名称: string; 行号: number }> = []
  const 正则 = /\bexport\s+(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g
  let 匹配: RegExpExecArray | null
  while ((匹配 = 正则.exec(源码))) {
    if (匹配[1] && !匹配[1].startsWith('_')) 结果.push({ 名称: 匹配[1], 行号: 行号(源码, 匹配.index) })
  }
  return 结果
}

/** 扫一个源码文件：TODO、console、空 catch；导出名交给上层做全仓引用计数。 */
export function 扫描源码(文件: string, 源码: string): 文件扫描结果 {
  const 项: 巡检项[] = []
  const 行数组 = String(源码 || '').split(/\r?\n/)
  for (let i = 0; i < 行数组.length; i++) {
    const 行 = 行数组[i]
    const 净 = 去字符串(行)
    if (/(TODO|FIXME|HACK|XXX)/.test(净) && (是注释行(行) || /\/\/|\/\*/.test(净))) {
      添加(项, 'TODO', 'TODO残留', 文件, i + 1, 行.trim(), '低')
    }
    if (/console\.(error|warn)\s*\(/.test(净) && !是注释行(行)) {
      添加(项, 'CONSOLE', '坏味道', 文件, i + 1, `残留 ${净.match(/console\.(error|warn)/)?.[0] || 'console'}`, '中')
    }
  }

  // 空 catch：允许 catch {} / catch (e) {}，跨 1~2 行；注释里的 catch 不处理。
  const 净文 = 去字符串(String(源码 || ''))
  const 空捕获 = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g
  let 捕获: RegExpExecArray | null
  while ((捕获 = 空捕获.exec(净文))) {
    添加(项, 'EMPTY_CATCH', '坏味道', 文件, 行号(净文, 捕获.index), '空 catch 吞掉错误', '中')
  }

  return { 项, 导出: 提取导出名(String(源码 || '')) }
}

/** 统计源码里出现过的标识符；支持中文标识符，用于全仓导出引用计数。 */
export function 统计标识符(文本: string, 结果 = new Map<string, number>()): Map<string, number> {
  const 正则 = /[\p{L}_$][\p{L}\p{N}_$]*/gu
  let 匹配: RegExpExecArray | null
  while ((匹配 = 正则.exec(String(文本 || '')))) {
    const 名 = 匹配[0]
    结果.set(名, (结果.get(名) || 0) + 1)
  }
  return 结果
}

/** 全仓引用计数：出现次数 <= 1（只有声明本身）视为未用导出。 */
export function 未用导出项(
  文件: string,
  导出: Array<{ 名称: string; 行号: number }>,
  引用计数: Map<string, number>
): 巡检项[] {
  const 项: 巡检项[] = []
  for (const 名 of 导出) {
    if ((引用计数.get(名.名称) || 0) <= 1) {
      添加(项, 'UNUSED_EXPORT', '未用导出', 文件, 名.行号, `导出 ${名.名称} 在仓库内没有其他引用`, '低')
    }
  }
  return 项
}

/** 解析 node --test --test-reporter=tap 的失败项；退出码非 0 但没有 TAP 失败时给一条汇总。 */
export function 解析测试输出(
  输出: string,
  退出码: number
): { 失败数: number; 失败列表: 测试失败项[]; 说明: string } {
  const 行们 = String(输出 || '').split(/\r?\n/)
  const 失败列表: 测试失败项[] = []
  let 当前: 测试失败项 | null = null
  for (const 行 of 行们) {
    const 失败 = 行.match(/^\s*not ok\s+\d+\s+-\s+(.+)$/)
    if (失败) {
      if (当前) 失败列表.push(当前)
      当前 = { 名称: 失败[1].trim(), 文件: '', 行号: 0, 消息: '' }
      continue
    }
    if (!当前) continue
    const 位置 = 行.match(/location:\s*['"]?([^'"\n]+?)['"]?\s*$/)
    if (位置) {
      const 文本 = 位置[1]
      const 位置匹配 = 文本.match(/^(.*?):(\d+)(?::\d+)?$/)
      if (位置匹配) {
        当前.文件 = 位置匹配[1].replace(/\\/g, '/')
        const 行号值 = Number(位置匹配[2])
        当前.行号 = Number.isFinite(行号值) ? 行号值 : 0
      }
      continue
    }
    const 错误 = 行.match(/(?:error|message):\s*['"]?(.+?)['"]?\s*$/)
    if (错误 && !当前.消息) 当前.消息 = 错误[1]
  }
  if (当前) 失败列表.push(当前)

  if (失败列表.length > 0) {
    return { 失败数: 失败列表.length, 失败列表, 说明: `测试失败 ${失败列表.length} 个` }
  }
  if (退出码 !== 0) {
    const 尾 = String(输出 || '').trim().split(/\r?\n/).slice(-8).join('\n')
    return {
      失败数: 1,
      失败列表: [{ 名称: '测试命令失败', 文件: '', 行号: 0, 消息: 尾 || `退出码 ${退出码}` }],
      说明: '测试命令失败，未能解析到具体用例'
    }
  }
  return { 失败数: 0, 失败列表: [], 说明: '测试通过' }
}

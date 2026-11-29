import fs from 'node:fs'
import path from 'node:path'

function 是目录内(根: string, 目标: string): boolean {
  const 规范根 = path.resolve(根).toLowerCase()
  const 规范目标 = path.resolve(目标).toLowerCase()
  return 规范目标 === 规范根 || 规范目标.startsWith(`${规范根}${path.sep}`)
}

function 删文件(文件: string): number {
  try {
    if (!fs.existsSync(文件)) return 0
    const 信息 = fs.statSync(文件)
    if (!信息.isFile()) return 0
    fs.unlinkSync(文件)
    return 1
  } catch {
    return 0
  }
}

function 是投影(文件名: string): boolean {
  return /\.gguf$/i.test(文件名) && /mmproj|projector|clip/i.test(文件名)
}

/** 分片 GGUF 的公共前缀，例如 model-00001-of-00003.gguf → model */
function 分片前缀(文件名: string): string | null {
  const 匹配 = 文件名.match(/^(.*)-\d{5}-of-\d{5}\.gguf$/i)
  return 匹配 ? 匹配[1] : null
}

function 是主权重(文件名: string): boolean {
  return /\.gguf$/i.test(文件名) && !是投影(文件名)
}

function 模型分组键(文件名: string): string {
  return (分片前缀(文件名) ?? 文件名.replace(/\.gguf$/i, '')).toLowerCase()
}

/** 投影文件归属前缀：qwen3.5-9b-mmproj-F16.gguf → qwen3.5-9b */
function 投影归属键(文件名: string): string {
  return 文件名
    .replace(/\.gguf$/i, '')
    .split(/[-_.]*(?:mmproj|projector|clip)[-_.]*/i)[0]
    .toLowerCase()
}

/**
 * 删除一个本地模型条目对应的权重与投影文件。
 * - 主权重：删除本文件；如果它是分片 GGUF，删除同组全部分片。
 * - 投影文件：仅当目录里只有一个主模型时清理全部投影；多模型目录只清理文件名与主模型同前缀的投影。
 * - `模型信息.json`：仅当目录里只有一个主模型时清理，避免破坏同目录其它模型。
 * 不递归删除整个目录，避免误删同目录的其它模型。
 */
export function 清理本地模型文件(主文件路径: string, 仓库根: string): { 已删文件: string[]; 已删目录: boolean; 错误: string } {
  const 主文件 = path.resolve(String(主文件路径 || ''))
  const 目录 = path.dirname(主文件)
  const 已删文件: string[] = []
  let 错误 = ''

  if (!fs.existsSync(主文件)) return { 已删文件, 已删目录: false, 错误: '' }

  if (!/\.gguf$/i.test(主文件)) {
    return { 已删文件, 已删目录: false, 错误: '只允许清理 .gguf 模型文件' }
  }
  if (是投影(path.basename(主文件))) {
    return { 已删文件, 已删目录: false, 错误: '登记的主文件是投影文件，拒绝清理' }
  }

  let 目录项: fs.Dirent[] = []
  try {
    目录项 = fs.readdirSync(目录, { withFileTypes: true })
  } catch (读取错误) {
    return { 已删文件, 已删目录: false, 错误: 读取错误 instanceof Error ? 读取错误.message : String(读取错误) }
  }

  const 主模型 = 目录项.filter((项) => 项.isFile() && 是主权重(项.name))
  const 主模型组 = new Set(主模型.map((项) => 模型分组键(项.name)))
  const 目录只有一个模型 = 主模型组.size <= 1
  const 主键 = 模型分组键(path.basename(主文件))
  const 主分片前缀 = 分片前缀(path.basename(主文件))

  for (const 项 of 目录项) {
    if (!项.isFile()) continue
    const 完整 = path.join(目录, 项.name)
    const 小写 = 项.name.toLowerCase()
    let 应删 = false

    if (完整.toLowerCase() === 主文件.toLowerCase()) {
      应删 = true
    } else if (是投影(项.name)) {
      // 只有一个模型时清全部投影；多模型共享目录时只清与主模型同前缀的投影
      const 投影键 = 投影归属键(项.name)
      应删 = 目录只有一个模型 || Boolean(投影键 && (主键.includes(投影键) || 投影键.includes(主键)))
    } else if (主分片前缀 && /\.gguf$/i.test(项.name)) {
      // 同一组分片只认带相同前缀且仍是分片命名的文件
      应删 = 分片前缀(项.name)?.toLowerCase() === 主分片前缀.toLowerCase()
    } else if (小写 === '模型信息.json') {
      // 共享目录里的模型信息可能属于其它模型，只有独占目录才清
      应删 = 目录只有一个模型
    }

    if (应删 && 删文件(完整) > 0) 已删文件.push(完整)
  }

  let 已删目录 = false
  if (是目录内(仓库根, 目录) && path.resolve(目录).toLowerCase() !== path.resolve(仓库根).toLowerCase()) {
    try {
      if (fs.readdirSync(目录).length === 0) {
        fs.rmdirSync(目录)
        已删目录 = true
      }
    } catch (删除错误) {
      错误 = 删除错误 instanceof Error ? 删除错误.message : String(删除错误)
    }
  }

  return { 已删文件, 已删目录, 错误 }
}

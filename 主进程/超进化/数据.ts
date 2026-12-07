import fs from 'node:fs'
import path from 'node:path'
import { 数据子目录 } from '../基础/数据根'

/**
 * 超进化域唯一的数据落点。
 *
 * 所有数据都在「设置/数据/超进化」下，随主数据根一起备份；
 * 这里只做目录与 JSON 读写，不碰数据库、不碰窗口。
 */
export function 超进化目录(...分段: string[]): string {
  return 数据子目录('数据', '超进化', ...分段)
}

/** 原子写 JSON：先写同目录临时文件再改名，中途失败不留半截文件 */
export function 写超进化JSON(文件: string, 值: unknown): void {
  fs.mkdirSync(path.dirname(文件), { recursive: true })
  const 临时 = `${文件}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(临时, JSON.stringify(值, null, 2), 'utf8')
  fs.renameSync(临时, 文件)
}

export function 读超进化JSON<T>(文件: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(文件, 'utf8')) as T
  } catch {
    return null
  }
}

/** 读目录下全部 JSON；坏文件跳过，避免一个损坏条目拖垮整个页面 */
export function 读超进化JSON目录<T>(目录: string): T[] {
  try {
    return fs
      .readdirSync(目录)
      .filter((名) => 名.endsWith('.json'))
      .map((名) => 读超进化JSON<T>(path.join(目录, 名)))
      .filter((项): 项 is T => Boolean(项))
  } catch {
    return []
  }
}

/** 只数目录，不读取内容；用于状态卡计数 */
export function 数超进化目录(目录: string): number {
  try {
    return fs.readdirSync(目录, { withFileTypes: true }).filter((项) => 项.isDirectory()).length
  } catch {
    return 0
  }
}

export function 数超进化文件(目录: string, 后缀 = '.json'): number {
  try {
    return fs.readdirSync(目录).filter((名) => 名.endsWith(后缀)).length
  } catch {
    return 0
  }
}

export function 超进化数据相对路径(绝对: string): string {
  return path.relative(超进化目录(), 绝对).replace(/\\/g, '/')
}

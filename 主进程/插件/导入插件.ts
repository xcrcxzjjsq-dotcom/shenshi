import fs from 'node:fs'
import path from 'node:path'
import { 解析外部插件文本 } from '../../共享/插件配置'
import type { 外部插件配置 } from '../../共享/类型'

const 单文件上限 = 2 * 1024 * 1024
const 文件夹文件上限 = 50

function 是JSON(路径: string): boolean {
  return /\.json$/i.test(路径)
}

function 读取一个文件(路径: string): 外部插件配置[] {
  if (!是JSON(路径)) throw new Error('只支持 .json 格式的 MCP 插件配置')
  const 状态 = fs.statSync(路径)
  if (!状态.isFile()) throw new Error('选择的路径不是文件')
  if (状态.size > 单文件上限) throw new Error(`插件文件不能超过 ${Math.round(单文件上限 / 1024 / 1024)}MB`)
  return 解析外部插件文本(fs.readFileSync(路径, 'utf-8'))
}

function 去重合并(列表: 外部插件配置[]): 外部插件配置[] {
  const 结果: 外部插件配置[] = []
  const 已用 = new Set<string>()
  for (const 项 of 列表) {
    let 名称 = 项.名称
    let 序号 = 2
    while (已用.has(名称.toLowerCase())) {
      名称 = `${项.名称}-${序号}`
      序号 += 1
    }
    已用.add(名称.toLowerCase())
    结果.push({ ...项, 名称 })
  }
  return 结果
}

export function 导入外部插件路径(路径: string): 外部插件配置[] {
  const 目标 = String(路径 || '').trim()
  if (!目标) throw new Error('没有选择插件文件')
  const 状态 = fs.statSync(目标)
  if (状态.isDirectory()) {
    const 文件 = fs
      .readdirSync(目标, { withFileTypes: true })
      .filter((项) => 项.isFile() && 是JSON(项.name))
      .slice(0, 文件夹文件上限)
      .map((项) => path.join(目标, 项.name))
    if (文件.length === 0) throw new Error('文件夹里没有 .json 插件配置')
    const 合并: 外部插件配置[] = []
    const 失败: string[] = []
    for (const 单个 of 文件) {
      try {
        合并.push(...读取一个文件(单个))
      } catch (错误) {
        失败.push(`${path.basename(单个)}：${错误 instanceof Error ? 错误.message : String(错误)}`)
      }
    }
    if (合并.length === 0) throw new Error(`没有可导入的插件。${失败.slice(0, 3).join('；')}`)
    return 去重合并(合并).slice(0, 100)
  }
  return 去重合并(读取一个文件(目标)).slice(0, 100)
}

export function 导入外部插件文本(名称: string, 原文: string): 外部插件配置[] {
  const 文件名 = path.basename(String(名称 || '插件.json'))
  if (!是JSON(文件名)) throw new Error('只支持 .json 格式的 MCP 插件配置')
  if (String(原文 || '').length > 单文件上限) throw new Error('插件文件不能超过 2MB')
  return 去重合并(解析外部插件文本(String(原文 || ''))).slice(0, 100)
}

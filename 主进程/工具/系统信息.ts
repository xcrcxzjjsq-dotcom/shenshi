import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { 工具上下文, 工具结果 } from './类型'

const 异步执行 = promisify(execFile)

interface 显卡信息 {
  名称: string
  显存字节: number
  驱动版本: string
}

interface 磁盘信息 {
  盘符: string
  卷标: string
  总字节: number
  可用字节: number
}

interface 系统补充 {
  系统名称: string
  系统版本: string
  内部版本: string
  系统架构: string
  显卡: 显卡信息[]
  逻辑磁盘: 磁盘信息[]
  物理硬盘: string[]
}

const 空补充: 系统补充 = {
  系统名称: '',
  系统版本: '',
  内部版本: '',
  系统架构: '',
  显卡: [],
  逻辑磁盘: [],
  物理硬盘: []
}

function 数(值: unknown): number {
  const 结果 = Number(值)
  return Number.isFinite(结果) && 结果 > 0 ? 结果 : 0
}

function 文本(值: unknown): string {
  return String(值 ?? '').replace(/\s+/g, ' ').trim()
}

function 吉布(字节: number): string {
  if (!字节) return '未知'
  return `${(字节 / 1024 / 1024 / 1024).toFixed(1)} GB`
}

function 去重(项们: string[]): string[] {
  return [...new Set(项们.map((项) => 项.trim()).filter(Boolean))]
}

/**
 * 固定脚本、无用户输入、无 shell 拼接的 Windows 只读补充信息。
 * 只用于 CPU/内存之外的系统名称、显卡与磁盘；失败时返回空补充，不影响本机基础信息。
 */
async function 读取Windows补充(): Promise<系统补充> {
  if (process.platform !== 'win32') return 空补充
  const 程序 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  if (!fs.existsSync(程序)) return 空补充
  const 脚本 = [
    '[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)',
    '$ErrorActionPreference="SilentlyContinue"',
    '$os=Get-CimInstance Win32_OperatingSystem',
    '$gpu=@(Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion)',
    '$disk=@(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | Select-Object DeviceID,VolumeName,Size,FreeSpace)',
    '$physical=@(Get-CimInstance Win32_DiskDrive | Select-Object Model,Size,MediaType)',
    '[pscustomobject]@{caption=$os.Caption;version=$os.Version;build=$os.BuildNumber;arch=$os.OSArchitecture;gpu=$gpu;disks=$disk;physical=$physical} | ConvertTo-Json -Depth 5 -Compress'
  ].join('; ')
  try {
    const { stdout } = await 异步执行(
      程序,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', 脚本],
      { windowsHide: true, timeout: 15000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' }
    )
    const 原文 = String(stdout || '').trim()
    if (!原文) return 空补充
    const 对象 = JSON.parse(原文) as Record<string, unknown>
    const 显卡 = Array.isArray(对象.gpu) ? 对象.gpu : []
    const 逻辑磁盘 = Array.isArray(对象.disks) ? 对象.disks : []
    const 物理 = Array.isArray(对象.physical) ? 对象.physical : []
    return {
      系统名称: 文本(对象.caption),
      系统版本: 文本(对象.version),
      内部版本: 文本(对象.build),
      系统架构: 文本(对象.arch),
      显卡: 显卡
        .map((项) => {
          const 记录 = 项 as Record<string, unknown>
          return {
            名称: 文本(记录.Name),
            显存字节: 数(记录.AdapterRAM),
            驱动版本: 文本(记录.DriverVersion)
          }
        })
        .filter((项) => 项.名称),
      逻辑磁盘: 逻辑磁盘
        .map((项) => {
          const 记录 = 项 as Record<string, unknown>
          return {
            盘符: 文本(记录.DeviceID),
            卷标: 文本(记录.VolumeName),
            总字节: 数(记录.Size),
            可用字节: 数(记录.FreeSpace)
          }
        })
        .filter((项) => 项.盘符),
      物理硬盘: 物理
        .map((项) => {
          const 记录 = 项 as Record<string, unknown>
          const 型号 = 文本(记录.Model)
          const 容量 = 数(记录.Size)
          return 型号 ? `${型号}${容量 ? `（${吉布(容量)}）` : ''}` : ''
        })
        .filter(Boolean)
    }
  } catch {
    return 空补充
  }
}

/** Node 原生兜底：WMI 被系统策略拦截时仍能列出本机固定磁盘的容量 */
function 读取本地磁盘(): 磁盘信息[] {
  const 盘符们 = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((盘) => `${盘}:\\`)
  const 结果: 磁盘信息[] = []
  for (const 盘符 of 盘符们) {
    try {
      if (!fs.existsSync(盘符)) continue
      const 信息 = fs.statfsSync(盘符)
      const 总字节 = 数(信息.blocks) * 数(信息.bsize)
      const 可用字节 = 数(信息.bavail) * 数(信息.bsize)
      if (总字节) 结果.push({ 盘符, 卷标: '', 总字节, 可用字节 })
    } catch {
      continue
    }
  }
  return 结果
}

function 系统兜底(补充: 系统补充): string {
  if (补充.系统名称) {
    const 版本 = [补充.系统版本, 补充.内部版本 ? `Build ${补充.内部版本}` : ''].filter(Boolean).join(' · ')
    return `${补充.系统名称}${版本 ? `（${版本}）` : ''}`
  }
  return `${os.type()} ${os.release()}（${os.arch()}）`
}

function 显卡文本(补充: 系统补充): string {
  if (!补充.显卡.length) return '未获取（WMI 不可用）'
  return 去重(
    补充.显卡.map((项) => {
      const 显存 = 项.显存字节 ? `，接口报告显存 ${吉布(项.显存字节)}` : ''
      return `${项.名称}${显存}`
    })
  ).join('；')
}

function 硬盘文本(补充: 系统补充, 本地磁盘: 磁盘信息[]): string {
  const 物理 = 去重(补充.物理硬盘)
  const 逻辑源 = 补充.逻辑磁盘.length ? 补充.逻辑磁盘 : 本地磁盘
  const 逻辑 = 逻辑源.map((项) => {
    const 卷标 = 项.卷标 ? ` ${项.卷标}` : ''
    const 剩余 = 项.可用字节 ? `，剩余 ${吉布(项.可用字节)}` : ''
    return `${项.盘符}${卷标} ${吉布(项.总字节)}${剩余}`
  })
  return [物理.length ? 物理.join('；') : '', 逻辑.length ? 逻辑.join('；') : ''].filter(Boolean).join(' / ') || '未获取'
}

/**
 * 本机只读配置检测。
 *
 * 这是一次固定、无参数、无 shell 拼接的检测：CPU/内存走 Node os，
 * Windows 系统名称/显卡/磁盘走固定 PowerShell CIM 脚本；不写文件、不改设置、不联网。
 */
export async function 系统信息工具(_参数: Record<string, unknown>, _ctx: 工具上下文): Promise<工具结果> {
  const 补充 = await 读取Windows补充()
  const 磁盘 = 读取本地磁盘()
  const CPU们 = os.cpus()
  const CPU型号 = 文本(CPU们[0]?.model) || '未知'
  const CPU频率 = CPU们[0]?.speed ? `${CPU们[0].speed} MHz` : ''
  const 内存总量 = os.totalmem()
  const 内存可用 = os.freemem()
  const 主机名 = os.hostname()
  const 运行秒 = Math.max(0, Math.floor(os.uptime()))
  const 天 = Math.floor(运行秒 / 86400)
  const 小时 = Math.floor((运行秒 % 86400) / 3600)
  const 分钟 = Math.floor((运行秒 % 3600) / 60)

  const 行 = [
    '## 电脑配置',
    `- CPU：${CPU型号} · ${CPU们.length} 个逻辑处理器${CPU频率 ? ` · ${CPU频率}` : ''}`,
    `- 内存：${吉布(内存总量)}（当前可用 ${吉布(内存可用)}）`,
    `- 显卡：${显卡文本(补充)}`,
    `- 硬盘：${硬盘文本(补充, 磁盘)}`,
    `- 系统：${系统兜底(补充)}`,
    `- 主机：${主机名} · ${os.arch()}`,
    `- 连续运行：${天 ? `${天} 天 ` : ''}${小时} 小时 ${分钟} 分钟`,
    '',
    '来源：本机只读检测；未修改系统设置、未写入文件、未联网。'
  ]

  return { ok: true, content: 行.join('\n') }
}

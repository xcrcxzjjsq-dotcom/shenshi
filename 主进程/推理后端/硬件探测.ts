import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import type { 后端安装信息, 推理硬件档案, 显卡信息 } from '../../共享/推理'
import { 读取内置后端 } from '../本地模型/后端探测'

const GB = 1024 ** 3
const 缓存毫秒 = 600_000
let 缓存: { 时间: number; 档案: 推理硬件档案 } | null = null
let 探测中: Promise<推理硬件档案> | null = null

function 执行(命令: string, 参数: string[], 超时 = 4000): Promise<string> {
  return new Promise((解决) => {
    try {
      execFile(命令, 参数, { timeout: 超时, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (错误, 标准输出, 标准错误) => {
        const 文本 = String(标准输出 || '') || String(标准错误 || '')
        if (错误 && !文本) {
          解决('')
          return
        }
        解决(文本)
      })
    } catch {
      解决('')
    }
  })
}

function CPU型号(): string {
  const 品牌 = os.cpus()[0]?.model || '未知 CPU'
  return 品牌.replace(/\s+/g, ' ').trim()
}

/** 物理核心：优先读 Windows 的 NumberOfCores，读不到时按逻辑核心减半估算 */
async function 物理核心数(逻辑核心: number): Promise<number> {
  if (process.platform === 'win32') {
    const 文本 = await 执行('powershell', [
      '-NoProfile',
      '-Command',
      '(Get-CimInstance Win32_Processor | Measure-Object -Property NumberOfCores -Sum).Sum'
    ])
    const 数 = Number(文本.trim())
    if (Number.isFinite(数) && 数 > 0) return 数
  }
  return Math.max(1, Math.floor(逻辑核心 / 2))
}

/** 读 NVIDIA 显卡：显存、驱动、已用显存都由 nvidia-smi 给出，最可靠 */
async function 读英伟达显卡(): Promise<显卡信息[]> {
  const 输出 = await 执行('nvidia-smi', [
    '--query-gpu=index,name,memory.total,memory.used,driver_version',
    '--format=csv,noheader,nounits'
  ])
  const 结果: 显卡信息[] = []
  for (const 行 of 输出.split(/\r?\n/)) {
    const 段 = 行.split(',').map((项) => 项.trim())
    if (段.length < 5) continue
    const 显存 = Number(段[2]) / 1024
    const 已用 = Number(段[3]) / 1024
    if (!Number.isFinite(显存)) continue
    结果.push({
      序号: Number(段[0]) || 结果.length,
      名称: 段[1],
      显存GB: Math.round(显存 * 10) / 10,
      已用显存GB: Math.round(已用 * 10) / 10,
      可用显存GB: Math.max(0, Math.round((显存 - 已用) * 10) / 10),
      驱动版本: 段[4],
      计算后端: 'CUDA'
    })
  }
  return 结果
}

/** 非 NVIDIA：用 CIM 拿名称，显存读不到就标 0（不编造数字） */
async function 读通用显卡(): Promise<显卡信息[]> {
  if (process.platform !== 'win32') return []
  const 输出 = await 执行('powershell', [
    '-NoProfile',
    '-Command',
    'Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name'
  ])
  const 名称列表 = 输出
    .split(/\r?\n/)
    .map((项) => 项.trim())
    .filter(Boolean)
  const 真实显卡 = 名称列表.filter((名称) => !/remote|virtual|basic display|idd|parsec|spacedesk/i.test(名称))
  const 采用 = 真实显卡.length > 0 ? 真实显卡 : 名称列表
  return 采用
    .map((名称, 序号) => ({
      序号,
      名称,
      显存GB: 0,
      已用显存GB: 0,
      可用显存GB: 0,
      驱动版本: '',
      计算后端: /intel/i.test(名称) || /amd|radeon/i.test(名称) ? ('Vulkan' as const) : ('未知' as const)
    }))
}

function 磁盘剩余GB(): number {
  try {
    const 状态 = fs.statfsSync(process.env.APPDATA ? path.dirname(process.env.APPDATA) : process.cwd())
    return Math.round(((状态.bavail * 状态.bsize) / GB) * 10) / 10
  } catch {
    return 0
  }
}

/** 探测一次完整硬件档案；10 分钟内复用结果，避免界面反复刷新时反复初始化后端 */
export async function 探测硬件(_设置: { 本地引擎路径?: string; 运行器根目录?: string } = {}, 强制 = false): Promise<推理硬件档案> {
  const 现在 = Date.now()
  if (!强制 && 缓存 && 现在 - 缓存.时间 < 缓存毫秒) return 缓存.档案
  if (探测中) return 探测中

  探测中 = (async () => {
    const 逻辑核心 = Math.max(1, os.cpus().length || 4)
    const 物理核心 = await 物理核心数(逻辑核心)
    const 内存GB = Math.round((os.totalmem() / GB) * 10) / 10
    const 可用内存GB = Math.round((os.freemem() / GB) * 10) / 10

    // 显存和设备名直接问随包内置的 node-llama-cpp：AMD/Intel 的 Vulkan 显存不再依赖外部 llama-server。
    const 内置 = await 读取内置后端()
    const 英伟达 = await 读英伟达显卡()
    let 显卡: 显卡信息[] = 英伟达.length > 0 ? 英伟达 : await 读通用显卡()

    if (内置.显存合计GB > 0) {
      if (显卡.length === 0) {
        显卡 = [
          {
            序号: 0,
            名称: 内置.显卡名称[0] || '内置 GPU',
            显存GB: 内置.显存合计GB,
            已用显存GB: Math.max(0, Math.round((内置.显存合计GB - 内置.可用显存合计GB) * 10) / 10),
            可用显存GB: 内置.可用显存合计GB,
            驱动版本: '',
            计算后端: 内置.计算后端 === 'CUDA' ? 'CUDA' : 内置.计算后端 === 'Vulkan' ? 'Vulkan' : '未知'
          }
        ]
      } else if (显卡.length === 1 || 显卡.every((卡) => 卡.显存GB === 0)) {
        const 目标 = 显卡[0]
        显卡[0] = {
          ...目标,
          名称: 目标.名称 || 内置.显卡名称[0] || '内置 GPU',
          显存GB: 内置.显存合计GB,
          已用显存GB: Math.max(0, Math.round((内置.显存合计GB - 内置.可用显存合计GB) * 10) / 10),
          可用显存GB: 内置.可用显存合计GB,
          计算后端: 内置.计算后端 === 'CUDA' ? 'CUDA' : 内置.计算后端 === 'Vulkan' ? 'Vulkan' : 目标.计算后端
        }
      }
    }

    const 显存合计GB = Math.round(显卡.reduce((和, 项) => 和 + 项.显存GB, 0) * 10) / 10
    const 可用显存合计GB = Math.round(显卡.reduce((和, 项) => 和 + 项.可用显存GB, 0) * 10) / 10
    // 发行包只带 CPU 与 Vulkan；CUDA 不进入安装包，不能把开发机可选依赖算成可用后端。
    const 有CUDA = false
    const 有Vulkan = 内置.包.Vulkan
    const 有GPU后端 = 有Vulkan

    const 后端: 后端安装信息[] = [
      {
        名称: '内置GGUF',
        已安装: 内置.包.CPU,
        可执行: '',
        端口: 0,
        运行中: 内置.可用,
        已加载模型: [],
        版本: 'node-llama-cpp（随安装包）',
        说明: 内置.可用
          ? `进程内直接加载 GGUF，无 HTTP 端口；当前计算后端 ${内置.计算后端}`
          : `内置运行时不可用：${内置.错误 || '缺少原生后端'}`
      }
    ]

    const 警告: string[] = []
    const 建议: string[] = []
    if (显卡.length === 0) {
      警告.push('没有探测到显卡，只能纯 CPU 推理，速度会明显受限。')
    } else if (显存合计GB === 0) {
      警告.push('显卡名称已读到但显存未知，规划只能按 CPU + 内存估算。')
    }
    if (可用显存合计GB === 0 && 显存合计GB > 0) {
      警告.push('显存读取失败，GPU Offload 只能保守取 0 层。')
    }
    if (可用内存GB < 4) 警告.push('可用内存不足 4GB，建议先关闭其他大程序再加载模型。')
    if (逻辑核心 > 物理核心 * 2) 建议.push(`检测到 ${物理核心} 物理核 / ${逻辑核心} 逻辑核，线程数按物理核设置更稳。`)
    if (有Vulkan) 建议.push('安装包已内置 Vulkan 后端，NVIDIA / AMD / Intel 显卡可通过 Vulkan 使用 GPU 加速。')
    if (!有GPU后端 && 显卡.length > 0) 建议.push('本版安装包只内置 CPU 与 Vulkan，当前只能 CPU 推理；请重新安装完整版本。')
    if (内置.可用) 建议.push(`当前实际计算后端：${内置.计算后端}${内置.统一内存GB > 0 ? '（统一内存）' : ''}。`)
    else 警告.push(`内置运行时加载失败：${内置.错误 || '未知错误'}`)

    const 档案: 推理硬件档案 = {
      平台: `${process.platform} ${os.arch()}`,
      CPU型号: CPU型号(),
      物理核心,
      逻辑核心,
      内存GB,
      可用内存GB,
      显卡,
      显存合计GB,
      可用显存合计GB,
      磁盘剩余GB: 磁盘剩余GB(),
      后端,
      生态: { 有CUDA, 有Vulkan, llamaCpp构建: '内置 GGUF（node-llama-cpp 预编译）' },
      警告,
      建议,
      探测时间: Date.now()
    }
    缓存 = { 时间: Date.now(), 档案 }
    return 档案
  })()

  try {
    return await 探测中
  } finally {
    探测中 = null
  }
}

export function 清空硬件缓存(): void {
  缓存 = null
}


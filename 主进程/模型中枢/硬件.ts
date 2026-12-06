import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { execFile } from 'node:child_process'
import type { 中枢硬件 } from '../../共享/模型中枢'
import { 数据子目录 } from '../数据层/数据根'

const GB = 1024 ** 3
const 缓存毫秒 = 10 * 60 * 1000
const 磁盘缓存毫秒 = 7 * 24 * 60 * 60 * 1000
let 缓存: { 时间: number; 档案: 中枢硬件 } | null = null
let 探测中: Promise<中枢硬件> | null = null
let 后台刷新: Promise<void> | null = null

function 缓存文件(): string {
  return path.join(数据子目录('模型中枢'), '硬件档案.json')
}

/** 上次落盘的硬件档案；硬件很少变，跨启动复用能省掉两次 PowerShell 冷启动 */
function 读磁盘缓存(): 中枢硬件 | null {
  try {
    const 档案 = JSON.parse(fs.readFileSync(缓存文件(), 'utf8')) as 中枢硬件 & { 保存时间?: number }
    if (!档案 || typeof 档案.指纹 !== 'string' || !档案.指纹) return null
    if (!档案.保存时间 || Date.now() - 档案.保存时间 > 磁盘缓存毫秒) return null
    const { 保存时间: _忽略, ...本体 } = 档案
    return 本体 as 中枢硬件
  } catch {
    return null
  }
}

function 写磁盘缓存(档案: 中枢硬件): void {
  try {
    fs.mkdirSync(path.dirname(缓存文件()), { recursive: true })
    fs.writeFileSync(缓存文件(), JSON.stringify({ ...档案, 保存时间: Date.now() }), 'utf8')
  } catch {
    // 缓存写失败不影响本次探测结果
  }
}

function 执行(命令: string, 参数: string[], 超时 = 5000): Promise<string> {
  return new Promise((解决) => {
    try {
      execFile(命令, 参数, { timeout: 超时, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (错误, 输出, 错误输出) => {
        const 文本 = String(输出 || '') || String(错误输出 || '')
        解决(错误 && !文本 ? '' : 文本)
      })
    } catch {
      解决('')
    }
  })
}

async function 物理核心(逻辑: number): Promise<number> {
  if (process.platform === 'win32') {
    const 文本 = await 执行('powershell', [
      '-NoProfile',
      '-Command',
      '(Get-CimInstance Win32_Processor | Measure-Object -Property NumberOfCores -Sum).Sum'
    ])
    const 数 = Number(文本.trim())
    if (Number.isFinite(数) && 数 > 0) return 数
  }
  return Math.max(1, Math.floor(逻辑 / 2))
}

interface 显卡结论 {
  名称: string
  显存GB: number
  可用显存GB: number
  计算后端: 中枢硬件['计算后端']
}

const 虚拟显卡 = /remote|virtual|basic display|basic render|idd|parsec|spacedesk|mirage/i

interface 本机显卡 {
  名称: string
  显存GB: number
  已用GB: number
}

/**
 * Windows 非 NVIDIA 显卡：注册表 qwMemorySize 存的是 64 位显存总量，
 * 比 AdapterRAM（4GB 封顶）可靠；占用取 GPU 适配器内存计数器。
 */
async function 读取Windows显卡(): Promise<本机显卡 | null> {
  if (process.platform !== 'win32') return null
  const 脚本 = [
    "$ErrorActionPreference='SilentlyContinue'",
    "Get-CimInstance Win32_VideoController | ForEach-Object { 'CIM:' + $_.Name }",
    "Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' | ForEach-Object { $p = Get-ItemProperty $_.PSPath; if ($p.DriverDesc) { 'REG:' + $p.DriverDesc + '|' + $p.'HardwareInformation.qwMemorySize' } }",
    "Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory | ForEach-Object { 'USE:' + $_.DedicatedUsage }"
  ].join('; ')
  const 输出 = await 执行('powershell', ['-NoProfile', '-Command', 脚本], 9000)

  const 名称们: string[] = []
  const 注册表: Array<{ 名称: string; 字节: number }> = []
  const 用量: number[] = []
  for (const 原始行 of 输出.split(/\r?\n/)) {
    const 行 = 原始行.trim()
    if (行.startsWith('CIM:')) {
      const 名 = 行.slice(4).trim()
      if (名) 名称们.push(名)
    } else if (行.startsWith('REG:')) {
      const [名, 值] = 行.slice(4).split('|')
      const 字节 = Number(String(值 || '').trim())
      if (名?.trim() && Number.isFinite(字节) && 字节 > 0) 注册表.push({ 名称: 名.trim(), 字节 })
    } else if (行.startsWith('USE:')) {
      const 值 = Number(行.slice(4).trim())
      if (Number.isFinite(值) && 值 > 0) 用量.push(值)
    }
  }

  const 真实 = 注册表.filter((项) => !虚拟显卡.test(项.名称)).sort((甲, 乙) => 乙.字节 - 甲.字节)
  const 主 = 真实[0]
  const 名称 = 主?.名称 || 名称们.find((名) => !虚拟显卡.test(名)) || ''
  if (!名称) return null
  const 总字节 = 主?.字节 || 0
  let 已用GB = 0
  // 多显卡时无法把 LUID 计数器稳定对应到具体显卡，只报总量，避免给出错误的可用值
  if (总字节 > 0 && 真实.length <= 1 && 用量.length) {
    const 已用字节 = Math.max(...用量)
    if (已用字节 > 0 && 已用字节 < 总字节) 已用GB = 已用字节 / GB
  }
  return {
    名称,
    显存GB: 总字节 > 0 ? Math.round((总字节 / GB) * 10) / 10 : 0,
    已用GB
  }
}

/** 优先 nvidia-smi；没有 NVIDIA 时读注册表显存与 GPU 内存计数器，读不到就标 0，不编造 */
async function 读取显卡(): Promise<显卡结论> {
  const 英伟达 = await 执行('nvidia-smi', [
    '--query-gpu=index,name,memory.total,memory.used',
    '--format=csv,noheader,nounits'
  ])
  for (const 行 of 英伟达.split(/\r?\n/)) {
    const 段 = 行.split(',').map((项) => 项.trim())
    if (段.length < 4) continue
    const 显存 = Number(段[2]) / 1024
    const 已用 = Number(段[3]) / 1024
    if (!Number.isFinite(显存) || 显存 <= 0) continue
    return {
      名称: 段[1] || 'NVIDIA GPU',
      显存GB: Math.round(显存 * 10) / 10,
      可用显存GB: Math.max(0, Math.round((显存 - (Number.isFinite(已用) ? 已用 : 0)) * 10) / 10),
      计算后端: 'CUDA'
    }
  }

  const 本机 = await 读取Windows显卡()
  if (本机) {
    const 是集显 = /intel|iris|uhd|radeon graphics/i.test(本机.名称)
    const 可算 = 本机.显存GB > 0 || 是集显 || /amd|radeon|nvidia|geforce|rtx|gtx|intel|arc/i.test(本机.名称)
    return {
      名称: 本机.名称,
      显存GB: 本机.显存GB,
      可用显存GB: Math.max(0, Math.round((本机.显存GB - 本机.已用GB) * 10) / 10),
      计算后端: 可算 ? 'Vulkan' : '未知'
    }
  }

  return { 名称: '', 显存GB: 0, 可用显存GB: 0, 计算后端: 'CPU' }
}

function 磁盘剩余GB(): number {
  try {
    const 根 = process.env.APPDATA ? path.dirname(process.env.APPDATA) : process.cwd()
    const 状态 = fs.statfsSync(根)
    return Math.round(((状态.bavail * 状态.bsize) / GB) * 10) / 10
  } catch {
    return 0
  }
}

function 指纹(档案: Omit<中枢硬件, '指纹'>): string {
  return [
    档案.平台,
    档案.CPU型号,
    档案.物理核心,
    档案.内存GB,
    档案.显卡名称,
    档案.显存GB,
    档案.计算后端
  ].join('|')
}

/** 真正起子进程探测；物理核心与显卡并行，省掉一次 PowerShell 冷启动 */
async function 探测真实(): Promise<中枢硬件> {
  const 逻辑 = Math.max(1, os.cpus().length || 4)
  const [物理, 显卡] = await Promise.all([物理核心(逻辑), 读取显卡()])
  const 基础: Omit<中枢硬件, '指纹'> = {
    平台: `${process.platform} ${os.arch()}`,
    CPU型号: (os.cpus()[0]?.model || '未知 CPU').replace(/\s+/g, ' ').trim(),
    物理核心: 物理,
    逻辑核心: 逻辑,
    内存GB: Math.round((os.totalmem() / GB) * 10) / 10,
    可用内存GB: Math.round((os.freemem() / GB) * 10) / 10,
    显卡名称: 显卡.名称,
    显存GB: 显卡.显存GB,
    可用显存GB: 显卡.可用显存GB,
    计算后端: 显卡.计算后端,
    磁盘剩余GB: 磁盘剩余GB()
  }
  const 档案: 中枢硬件 = { ...基础, 指纹: 指纹(基础) }
  写磁盘缓存(档案)
  return 档案
}

function 触发后台刷新(): void {
  if (后台刷新) return
  后台刷新 = 探测真实()
    .then((档案) => {
      缓存 = { 时间: Date.now(), 档案 }
    })
    .catch(() => {
      // 后台刷新失败就继续用磁盘档案
    })
    .finally(() => {
      后台刷新 = null
    })
}

/** 探测本机硬件；有磁盘档案立刻返回并后台刷新，否则并行探测一次 */
export async function 探测中枢硬件(强制 = false): Promise<中枢硬件> {
  const 现在 = Date.now()
  if (!强制 && 缓存 && 现在 - 缓存.时间 < 缓存毫秒) return 缓存.档案
  if (探测中) return 探测中

  if (!强制) {
    const 磁盘 = 读磁盘缓存()
    if (磁盘) {
      缓存 = { 时间: 现在, 档案: 磁盘 }
      触发后台刷新()
      return 磁盘
    }
  }

  探测中 = 探测真实()
  try {
    const 档案 = await 探测中
    缓存 = { 时间: Date.now(), 档案 }
    return 档案
  } finally {
    探测中 = null
  }
}

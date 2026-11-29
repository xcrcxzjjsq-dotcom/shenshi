import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

/**
 * 内置 GGUF 后端探测。
 *
 * 神识 只使用随安装包分发的 node-llama-cpp 预编译后端：
 * Windows x64 CPU 与 Vulkan。CUDA 与 CUDA 回退扩展不进入发行包，
 * 避免安装包体积翻倍；开发机上的可选依赖也不能被当成发行能力。
 * 这里不做任何下载、编译或外部 llama-server 探测，换电脑后仍按同一套逻辑工作。
 */

export interface 内置后端包状态 {
  根目录: string
  CPU: boolean
  Vulkan: boolean
  CUDA: boolean
  CUDA扩展: boolean
}

export interface 内置后端信息 {
  可用: boolean
  计算后端: 'CUDA' | 'Vulkan' | 'CPU' | '未知'
  显卡名称: string[]
  显存合计GB: number
  可用显存合计GB: number
  统一内存GB: number
  包: 内置后端包状态
  错误: string
}

let 引擎缓存: Promise<any> | null = null
let 最近包缓存: { 时间: number; 状态: 内置后端包状态 } | null = null

const 原生导入 = new Function('说明符', 'return import(说明符)') as (说明符: string) => Promise<any>

function 模块根候选(): string[] {
  const 候选: string[] = []
  try {
    const 应用包 = app.getAppPath()
    候选.push(path.join(应用包.replace(/app\.asar$/i, 'app.asar.unpacked'), 'node_modules'))
    候选.push(path.join(应用包, 'node_modules'))
  } catch {
    /* 非 Electron 环境（只读探测脚本）时忽略 */
  }
  try {
    if (process.resourcesPath) {
      候选.push(path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules'))
      候选.push(path.join(process.resourcesPath, 'app', 'node_modules'))
    }
  } catch {
    /* 忽略 */
  }
  候选.push(path.join(process.cwd(), 'node_modules'))
  候选.push(path.join(__dirname, '../../node_modules'))
  return Array.from(new Set(候选.filter(Boolean)))
}

function 找模块根(): string {
  for (const 根 of 模块根候选()) {
    if (fs.existsSync(path.join(根, 'node-llama-cpp', 'package.json'))) return 根
  }
  return 模块根候选()[0] || ''
}

function 有后端文件(根: string, 后端: string, 文件: string): boolean {
  return fs.existsSync(path.join(根, '@node-llama-cpp', 后端, 'bins', 后端, 文件))
}

/**
 * 发行包只承诺 CPU 与 Vulkan。node-llama-cpp 会把 CUDA 作为 optionalDependency
 * 装在开发机 node_modules 里，但 electron-builder 的 files 已把 CUDA 排除；
 * 这里必须按发行策略返回，不能把开发机残留误报成“安装包已内置”。
 */
const 发行后端 = { Vulkan: true, CUDA: false, CUDA扩展: false } as const

/** 同步读取随包分发的后端清单；只检查文件，不加载原生模块 */
export function 内置后端包状态(): 内置后端包状态 {
  const 现在 = Date.now()
  if (最近包缓存 && 现在 - 最近包缓存.时间 < 30_000) return 最近包缓存.状态
  const 根 = 找模块根()
  const 状态: 内置后端包状态 = {
    根目录: 根,
    CPU: 有后端文件(根, 'win-x64', 'llama-addon.node'),
    Vulkan: 发行后端.Vulkan && 有后端文件(根, 'win-x64-vulkan', 'llama-addon.node'),
    CUDA: 发行后端.CUDA && 有后端文件(根, 'win-x64-cuda', 'llama-addon.node'),
    CUDA扩展:
      发行后端.CUDA扩展 &&
      fs.existsSync(
        path.join(根, '@node-llama-cpp', 'win-x64-cuda-ext', 'bins', 'win-x64-cuda', 'fallback', 'ggml-cuda.dll')
      )
  }
  最近包缓存 = { 时间: 现在, 状态 }
  return 状态
}

/** 内置运行时是否具备最基本的加载能力（CPU 是最后兜底，必须有） */
export function 内置运行时可用(): boolean {
  return 内置后端包状态().CPU
}

/**
 * 取得共享 Llama 引擎。
 * - 发行包只有 Vulkan 与 CPU：先强制 Vulkan，失败再纯 CPU；
 * - 不使用 gpu: auto，避免开发机遗留的 CUDA 可选依赖把行为带偏；
 * - build: never + skipDownload：找不到随包后端就报错，绝不在用户机器上下载或编译。
 */
export async function 获取引擎(): Promise<any> {
  if (引擎缓存) return 引擎缓存
  引擎缓存 = (async () => {
    const 模块 = await 原生导入('node-llama-cpp')
    const 尝试: Array<'vulkan' | false> = ['vulkan', false]
    const 错误: string[] = []
    for (const gpu of 尝试) {
      try {
        return await 模块.getLlama({
          gpu,
          build: 'never',
          skipDownload: true
        })
      } catch (错误项) {
        错误.push(`${gpu === false ? 'CPU' : gpu}：${错误项 instanceof Error ? 错误项.message : String(错误项)}`)
      }
    }
    throw new Error(`随安装包的内置后端无法初始化。${错误.join('；')}`)
  })()
  try {
    return await 引擎缓存
  } catch (错误) {
    引擎缓存 = null
    throw 错误
  }
}

function 转GB(字节: number): number {
  return Math.round((Math.max(0, 字节) / 1024 ** 3) * 10) / 10
}

/** 读取内置后端的真实计算设备和显存；不依赖 nvidia-smi 或外部 llama-server */
export async function 读取内置后端(): Promise<内置后端信息> {
  const 包 = 内置后端包状态()
  try {
    const 引擎 = await 获取引擎()
    const 类型 = String(引擎?.gpu || '').toLowerCase()
    const 计算后端: 内置后端信息['计算后端'] =
      类型 === 'cuda' ? 'CUDA' : 类型 === 'vulkan' ? 'Vulkan' : 类型 === 'false' || !类型 ? 'CPU' : '未知'
    let 显卡名称: string[] = []
    let 显存 = { total: 0, free: 0, unifiedSize: 0 }
    try {
      显卡名称 = (await 引擎.getGpuDeviceNames()) || []
    } catch {
      /* 纯 CPU 或驱动不暴露设备名 */
    }
    try {
      显存 = (await 引擎.getVramState()) || 显存
    } catch {
      /* 纯 CPU */
    }
    return {
      可用: true,
      计算后端,
      显卡名称,
      显存合计GB: 转GB(Number(显存.total) || 0),
      可用显存合计GB: 转GB(Number(显存.free) || 0),
      统一内存GB: 转GB(Number(显存.unifiedSize) || 0),
      包,
      错误: ''
    }
  } catch (错误) {
    return {
      可用: false,
      计算后端: '未知',
      显卡名称: [],
      显存合计GB: 0,
      可用显存合计GB: 0,
      统一内存GB: 0,
      包,
      错误: 错误 instanceof Error ? 错误.message : String(错误)
    }
  }
}

/** 供设置页显示后端包是否齐全，不会触发加载 */
export function 内置后端说明(包 = 内置后端包状态()): string {
  const 项 = [
    'CPU',
    ...(包.Vulkan ? ['Vulkan'] : []),
    ...(包.CUDA ? ['CUDA'] : []),
    ...(包.CUDA扩展 ? ['CUDA 回退扩展'] : [])
  ]
  return 项.join(' / ')
}

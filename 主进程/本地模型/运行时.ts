import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { 应用设置, 本地基准记录, 本地基准结果, 本地推理诊断, 本地运行时状态 } from '../../共享/类型'
import type { 补全事件, 消息负载 } from '../模型/客户端'
import { 记录模型用量 } from '../数据层/用量仓库'
import { 追加本地基准记录 } from '../数据层/本地基准仓库'
import { 自动规划设置 } from '../推理后端/规划'
import { 获取引擎, 内置运行时可用 } from './后端探测'

/**
 * 内置 GGUF 运行时。
 *
 * 直接在主进程里用 node-llama-cpp（llama.cpp 原生绑定）加载本地权重，
 * 不依赖 Ollama 或任何本地 HTTP 服务。模型只在真正发消息/测试时加载，
 * 切换、卸载或改性能参数时由调用方显式释放。
 */

interface 运行实例 {
  键: string
  id: string
  名称: string
  文件: string
  大小: number
  修改时间: number
  llama: any
  模型: any
  上下文: any
  序列: any
  聊天: any
  架构: string
  计算后端: string
  KV缓存: string
  上下文长度: number
  GPU层数: number
  线程数: number
  批大小: number
  FlashAttention: boolean
  内存映射: boolean
  加载时间: number
  加载降级: string[]
  /** 真实 KV 前缀缓存：上一轮完整请求 + 引擎返回的评估窗口，不是摘要缓存 */
  提示缓存: {
    请求消息: 消息负载[]
    窗口历史: any[]
  } | null
  提示缓存尝试: number
  提示缓存复用: number
  提示缓存上次输入: number
  提示缓存上次整段: number
  提示缓存上次命中: boolean
  启用提示缓存: boolean
}

/** 共存缓存项：在运行实例上附带最近使用时间，供 LRU 淘汰 */
type 缓存实例 = 运行实例 & { 最近使用: number }

/** 当前活跃实例（正在生成用）；其余驻留实例在 实例缓存 中，实现多模型共存快速切换 */
let 活跃实例: 运行实例 | null = null
const 实例缓存 = new Map<string, 缓存实例>()
/** 同时驻留的模型上限：个人单机单用户只保留当前模型，避免换模型时两个 9B 同时占显存 */
const 缓存上限 = 1
let 加载中的键 = ''
let 加载中的id = ''
let 加载Promise: Promise<运行实例> | null = null
let 生成中 = false
let 生成队列: Promise<void> = Promise.resolve()
let 最近错误 = ''
let 最近吞吐 = 0
let 最近耗时ms = 0

/** Electron 主进程按 CommonJS 编译，动态 import 会被 TypeScript 降级成 require；这里强制保留原生 ESM 导入 */
const 原生导入 = new Function('说明符', 'return import(说明符)') as (说明符: string) => Promise<any>

async function 载入模块(): Promise<any> {
  return 原生导入('node-llama-cpp')
}

function 线程数(设置: 应用设置): number {
  const 值 = Number(设置.本地线程数)
  if (Number.isFinite(值) && 值 > 0) return Math.min(256, Math.round(值))
  return Math.max(1, Math.min(32, os.cpus().length || 4))
}

function 上下文长度(设置: 应用设置): number {
  return Math.min(131072, Math.max(2048, Math.round(Number(设置.本地上下文长度) || 16384)))
}

function GPU层数(设置: 应用设置): number | 'auto' {
  const 值 = Number(设置.本地GPU层数)
  // 0 表示自动：交给 node-llama-cpp 按当前可用显存决定，而不是硬编码成纯 CPU
  if (!Number.isFinite(值) || 值 <= 0) return 'auto'
  return Math.min(999, Math.round(值))
}

function 批大小(设置: 应用设置): number {
  return Math.min(1024, Math.max(1, Math.round(Number(设置.本地批大小) || 128)))
}

function 文件签名(文件: string): { 大小: number; 修改时间: number } {
  const 信息 = fs.statSync(文件)
  if (!信息.isFile()) throw new Error('本地模型路径不是文件')
  return { 大小: 信息.size, 修改时间: 信息.mtimeMs }
}

function 运行键(设置: 应用设置, 文件: string): string {
  return [
    文件,
    Number(设置.本地上下文长度),
    设置.本地GPU层数 === undefined || Number(设置.本地GPU层数) <= 0 ? 'auto' : Number(设置.本地GPU层数),
    Number(设置.本地线程数),
    Number(设置.本地批大小),
    Boolean(设置.本地FlashAttention),
    Boolean(设置.本地内存映射),
    String(设置.本地引擎KV缓存 || 'f16').toLowerCase()
  ].join('|')
}

/** 设置里的 KV 类型映射到 llama.cpp 张量类型；未知值一律按 F16 处理 */
function KV张量类型(设置: 应用设置): 'F16' | 'Q8_0' | 'Q4_0' {
  const 值 = String(设置.本地引擎KV缓存 || 'f16').toLowerCase()
  if (值 === 'q8_0') return 'Q8_0'
  if (值 === 'q4_0') return 'Q4_0'
  return 'F16'
}

function 选包装器(模块: any, 架构: string): any {
  const 小写 = String(架构 || '').toLowerCase()
  if (小写.includes('qwen')) {
    // Qwen3.5 默认包装器会把 token 全用在思考段，正文为空；
    // discourage 让它直接产出正文，同时保留工具调用格式。
    return new 模块.QwenChatWrapper({
      thoughts: 'discourage',
      ...(小写 === 'qwen35' || 小写.includes('3.5') ? { variation: '3.5' } : {})
    })
  }
  return 'auto'
}

async function 读取架构(模块: any, 文件: string): Promise<{ 架构: string; 上下文: number }> {
  try {
    const 信息 = await 模块.readGgufFileInfo(文件)
    const 架构 = String(信息?.metadata?.general?.architecture || '')
    const 架构元数据 = 架构 ? 信息?.metadata?.[架构] : undefined
    const 上下文 = Number(架构元数据?.context_length) || 0
    return { 架构, 上下文 }
  } catch {
    return { 架构: '', 上下文: 0 }
  }
}

async function 创建实例(模块: any, 设置: 应用设置, 文件: string, id: string, 名称: string): Promise<运行实例> {
  const 签名 = 文件签名(文件)
  const 元数据 = await 读取架构(模块, 文件)
  const 上下文长度 = 上下文长度值(设置, 元数据.上下文)
  const 用户gpu = GPU层数(设置)
  const 线程 = 线程数(设置)
  const 批 = 批大小(设置)
  // 发行包只带 CPU / Vulkan：获取引擎先强制 Vulkan，失败再纯 CPU；不使用 auto 以免落到开发机残留的 CUDA。
  // build=never + skipDownload 在 后端探测.ts 里固定，换电脑也不会下载或编译运行工具。
  const llama: any = await 获取引擎()
  const 实际后端 = String(llama?.gpu || '').toLowerCase()
  const 计算后端 = 实际后端 === 'cuda' ? 'CUDA' : 实际后端 === 'vulkan' ? 'Vulkan' : 实际后端 === 'metal' ? 'Metal' : 'CPU'
  const 请求KV = KV张量类型(设置)
  const 请求上下文 = 上下文长度
  // 换到显存更小的机器时，沿用上一个机器的层数可能直接 OOM；按「用户层数 → 自动 → 纯 CPU」逐级退让。
  const 候选GPU: Array<number | 'auto'> = []
  for (const 值 of [用户gpu, 'auto' as const, 0]) {
    if (!候选GPU.includes(值)) 候选GPU.push(值)
  }
  // 上下文也按档退让：显存/内存不足时先缩 KV，而不是直接报「模型加载失败」。
  // 这是加载时的真实降级，成功后会记录在运行时状态里，界面能看到究竟降到了哪一档。
  const 候选上下文 = [1, 0.75, 0.5, 0.25]
    .map((比例) => Math.max(2048, Math.floor(请求上下文 * 比例)))
    .filter((值, 序, 列表) => 列表.indexOf(值) === 序 && 值 <= 请求上下文)
  const 错误记录: string[] = []
  for (const gpu of 候选GPU) {
    const 候选KV: Array<'F16' | 'Q8_0' | 'Q4_0'> = 请求KV === 'F16' ? ['F16'] : [请求KV, 'F16']
    for (const kv of 候选KV) {
      for (const 候选上下文长度 of 候选上下文) {
        let 模型: any = null
        try {
          模型 = await llama.loadModel({
            modelPath: 文件,
            gpuLayers: gpu,
            useMmap: Boolean(设置.本地内存映射),
            // 实验参数只在用户明确选择 q8/q4 时传入；F16 是默认安全路径。
            ...(kv === 'F16'
              ? {}
              : {
                  experimentalDefaultContextKvCacheKeyType: kv,
                  experimentalDefaultContextKvCacheValueType: kv
                })
          })
          const 上下文: any = await 模型.createContext({
            contextSize: 候选上下文长度,
            batchSize: 批,
            threads: 线程,
            flashAttention: Boolean(设置.本地FlashAttention)
          })
          const 序列: any = 上下文.getSequence()
          const 聊天: any = new 模块.LlamaChat({
            contextSequence: 序列,
            chatWrapper: 选包装器(模块, 元数据.架构)
          })
          const 实际层数 = Number(模型?.gpuLayers) || (typeof gpu === 'number' ? gpu : 0)
          const 降级: string[] = []
          if (候选上下文长度 < 请求上下文) 降级.push(`上下文 ${请求上下文} → ${候选上下文长度}`)
          if (kv !== 请求KV) 降级.push(`KV ${请求KV} → ${kv}`)
          if (gpu === 0 && 用户gpu !== 0) 降级.push(`GPU ${用户gpu === 'auto' ? '自动' : `${用户gpu} 层`} → 纯 CPU`)
          return {
            键: 运行键(设置, 文件),
            id,
            名称,
            文件,
            大小: 签名.大小,
            修改时间: 签名.修改时间,
            llama,
            模型,
            上下文,
            序列,
            聊天,
            架构: 元数据.架构,
            计算后端: 实际层数 > 0 ? 计算后端 : 'CPU',
            KV缓存: kv,
            上下文长度: 候选上下文长度,
            GPU层数: 实际层数,
            线程数: 线程,
            批大小: 批,
            FlashAttention: Boolean(设置.本地FlashAttention),
            内存映射: Boolean(设置.本地内存映射),
            加载时间: Date.now(),
            加载降级: 降级,
            提示缓存: null,
            提示缓存尝试: 0,
            提示缓存复用: 0,
            提示缓存上次输入: 0,
            提示缓存上次整段: 0,
            提示缓存上次命中: false,
            启用提示缓存: Boolean(设置.推理缓存)
          }
        } catch (错误) {
          const 说明 = 错误 instanceof Error ? 错误.message : String(错误)
          错误记录.push(`GPU ${gpu === 'auto' ? '自动' : gpu} / KV ${kv} / 上下文 ${候选上下文长度}：${说明}`)
          if (模型) {
            try {
              await 模型.dispose?.()
            } catch {}
          }
        }
      }
    }
  }
  throw new Error(
    `内置运行器无法加载这个模型，已依次尝试 ${候选GPU.map((项) => (项 === 'auto' ? '自动' : 项 === 0 ? '纯 CPU' : `${项} 层`)).join('、')}，` +
      `上下文 ${候选上下文.join('/')}。最后一次错误：${错误记录[错误记录.length - 1] || '未知'}。` +
      `降级建议：${加载失败建议(错误记录[错误记录.length - 1] || '')}`
  )
}

function 加载失败建议(错误: string): string {
  const 文本 = String(错误 || '').toLowerCase()
  if (/out of memory|oom|vram|allocate|allocation|memory|显存|内存/.test(文本)) {
    return '更像显存或内存不足：已自动缩小上下文、减少 GPU 层并回退纯 CPU；仍失败请关闭 FlashAttention、把 KV 改成 q4_0，或结束其他占显存的程序后重试。'
  }
  if (/gguf|magic|corrupt|invalid|tensor|metadata|文件/.test(文本)) {
    return '更像模型文件损坏或格式不完整：请确认 GGUF 已完整下载，重新导入后再加载。'
  }
  if (/vulkan|cuda|driver|device|backend/.test(文本)) {
    return '更像显卡驱动或计算后端不可用：可先把 GPU 层设为 0 走纯 CPU，确认能加载后再逐层加回。'
  }
  return '可先降低上下文、把 KV 改为 q4_0 或切纯 CPU 重试；仍失败请查看网关日志与模型文件完整性。'
}

function 上下文长度值(设置: 应用设置, 模型原生上下文: number): number {
  const 需求 = 上下文长度(设置)
  if (模型原生上下文 > 0) return Math.min(需求, 模型原生上下文)
  return 需求
}

async function 释放(实例: 运行实例 | null): Promise<void> {
  if (!实例) return
  try {
    await 实例.聊天?.dispose?.()
  } catch {}
  try {
    await 实例.上下文?.dispose?.()
  } catch {}
  try {
    await 实例.模型?.dispose?.()
  } catch {}
}

function 提示缓存状态(实例: 运行实例 | null): 本地运行时状态['提示缓存状态'] {
  if (!实例) return '未加载'
  if (!实例.启用提示缓存) return '未启用'
  if (实例.提示缓存尝试 === 0) return 实例.提示缓存 ? '已缓存待复用' : '待首个回答'
  return 实例.提示缓存上次命中 ? '已复用' : '未命中'
}

/** 读取运行时状态；不会为了让状态好看而假装已加载 */
export function 读取本地运行时状态(): 本地运行时状态 {
  const 当前实例 = 活跃实例
  return {
    可用: 内置运行时可用() && (Boolean(活跃实例) || Boolean(加载Promise) || 最近错误 === ''),
    计算后端: 当前实例?.计算后端 || '',
    后端: 当前实例 ? `${当前实例.计算后端} · GPU ${当前实例.GPU层数} 层` : '按需加载',
    KV缓存: 当前实例?.KV缓存 || '',
    已加载id: 当前实例?.id || '',
    已加载名称: 当前实例?.名称 || '',
    已加载文件: 当前实例?.文件 || '',
    上下文长度: 当前实例?.上下文长度 || 0,
    GPU层数: 当前实例?.GPU层数 || 0,
    线程数: 当前实例?.线程数 || 0,
    批大小: 当前实例?.批大小 || 0,
    FlashAttention: 当前实例?.FlashAttention || false,
    内存映射: 当前实例?.内存映射 || false,
    加载中id: 加载中的id,
    错误: 最近错误,
    生成中,
    模型字节: 当前实例?.大小 ?? 0,
    驻留秒数: 当前实例 ? Math.max(0, Math.floor((Date.now() - 当前实例.加载时间) / 1000)) : 0,
    进程内存字节: process.memoryUsage().rss,
    驻留实例数: 实例缓存.size,
    最近吞吐,
    最近耗时ms,
    提示缓存状态: 提示缓存状态(当前实例),
    提示缓存尝试: 当前实例?.提示缓存尝试 || 0,
    提示缓存复用: 当前实例?.提示缓存复用 || 0,
    提示缓存上次输入tokens: 当前实例?.提示缓存上次输入 || 0,
    提示缓存上次整段tokens: 当前实例?.提示缓存上次整段 || 0,
    加载降级: 当前实例?.加载降级 || []
  }
}

/** 标记缓存项最近使用时间 */
function 标记使用(键: string): void {
  const 项 = 实例缓存.get(键)
  if (项) 项.最近使用 = Date.now()
}

/** 缓存超出上限时淘汰最久未使用的非活跃实例（不释放正在生成的活跃实例） */
async function 淘汰缓存(): Promise<void> {
  if (实例缓存.size <= 缓存上限) return
  let 最弱: 缓存实例 | null = null
  for (const 项 of 实例缓存.values()) {
    if (活跃实例 && 项.键 === 活跃实例.键) continue
    if (!最弱 || 项.最近使用 < 最弱.最近使用) 最弱 = 项
  }
  if (最弱) {
    实例缓存.delete(最弱.键)
    await 释放(最弱)
  }
}

/** 确保运行时加载的是目标文件与目标参数；已驻留的模型直接切为活跃，不强制卸载（多模型共存） */
export async function 确保本地运行时(
  设置: 应用设置,
  文件: string,
  id = '',
  名称 = path.basename(文件)
): Promise<运行实例> {
  const 绝对 = path.resolve(文件)
  if (!fs.existsSync(绝对)) throw new Error(`本地模型文件不存在：${绝对}`)
  const 文件字节 = fs.statSync(绝对).size
  if (文件字节 < 10 * 1024 * 1024) {
    throw new Error(
      `本地模型文件不完整：${绝对} 只有 ${文件字节} 字节，像是下载中断或占位文件。` +
        '请重新下载完整 GGUF（一个可用的对话模型通常至少几百 MB）后再加载。'
    )
  }
  const 签名 = 文件签名(绝对)
  // 每次加载前按当前可用显存/内存重新收紧上下文与 GPU 层数；关闭自动调优时保持用户原值
  const 生效设置 = await 自动规划设置(设置, 绝对, '内置GGUF')
  const 目标键 = 运行键(生效设置, 绝对)

  // 活跃实例就是目标：刷新使用时间后直接复用
  if (活跃实例?.键 === 目标键 && 活跃实例.大小 === 签名.大小 && 活跃实例.修改时间 === 签名.修改时间) {
    最近错误 = ''
    标记使用(目标键)
    return 活跃实例
  }

  // 缓存里已有目标：切为活跃，旧实例保留驻留，实现快速切换
  const 缓存项 = 实例缓存.get(目标键)
  if (缓存项 && 缓存项.大小 === 签名.大小 && 缓存项.修改时间 === 签名.修改时间) {
    最近错误 = ''
    缓存项.最近使用 = Date.now()
    活跃实例 = 缓存项
    await 淘汰缓存()
    return 缓存项
  }

  if (生成中) throw new Error('本地模型正在生成，请先停止当前回答再切换或改参数')

  if (加载Promise) {
    if (加载中的键 === 目标键) return 加载Promise
    const 旧 = 加载Promise
    await 旧.catch(() => undefined)
    const 复查 = 实例缓存.get(目标键)
    if (复查 && 复查.大小 === 签名.大小 && 复查.修改时间 === 签名.修改时间) {
      复查.最近使用 = Date.now()
      活跃实例 = 复查
      return 复查
    }
  }

  最近错误 = ''
  加载中的键 = 目标键
  加载中的id = id
  加载Promise = (async () => {
    const 模块 = await 载入模块()
    const 实例 = await 创建实例(模块, 生效设置, 绝对, id, 名称)
    const 缓存实例: 缓存实例 = { ...实例, 最近使用: Date.now() }
    // 把旧活跃实例也收入缓存，便于切回；随后淘汰超限项
    if (活跃实例 && 活跃实例.键 !== 目标键) {
      实例缓存.set(活跃实例.键, { ...(活跃实例 as 缓存实例), 最近使用: Date.now() })
    }
    实例缓存.set(目标键, 缓存实例)
    活跃实例 = 缓存实例
    await 淘汰缓存()
    return 实例
  })()
  try {
    return await 加载Promise
  } catch (错误) {
    最近错误 = 错误 instanceof Error ? 错误.message : String(错误)
    throw 错误
  } finally {
    加载Promise = null
    加载中的键 = ''
    加载中的id = ''
  }
}

/** 显式卸载：释放全部驻留实例（含缓存）；生成中或正在加载时拒绝执行 */
export async function 卸载本地运行时(): Promise<void> {
  if (生成中) throw new Error('本地模型正在生成，请先停止当前回答再卸载')
  if (加载Promise) throw new Error('本地模型正在加载，请稍后再卸载')
  for (const 项 of 实例缓存.values()) await 释放(项)
  实例缓存.clear()
  活跃实例 = null
  最近错误 = ''
}

/** 本地模型测试：真正加载并生成一个短答案；不写用量，不改当前模型 */
export async function 测试本地模型(设置: 应用设置, 文件: string, id: string, 名称: string): Promise<string> {
  const 实例 = await 确保本地运行时(设置, 文件, id, 名称)
  const 模块 = await 载入模块()
  const 结果 = await 实例.聊天.generateResponse(
    构建历史(模块, [
      { role: 'system', content: '你是连接测试助手。' },
      { role: 'user', content: '请只回复两个字：可用' }
    ]),
    { temperature: 0, maxTokens: 16, stopOnAbortSignal: true }
  )
  实例.提示缓存 = null
  return String(结果?.response || '').trim()
}

/** 本地实测结果：首字延迟、总耗时、输出与吞吐（短答，不写用量表） */
export interface 本地实测结果 {
  成功: boolean
  回复: string
  首字ms: number
  耗时ms: number
  输出tokens: number
  吞吐: number
  错误: string
}

/**
 * 本地模型短答实测：真正加载并生成一句短答，计时首字与总耗时。
 * 不写用量、不改当前模型；供模型仓库「实测」面板展示速度。
 */
export async function 实测本地模型(
  设置: 应用设置,
  文件: string,
  id: string,
  名称: string
): Promise<本地实测结果> {
  const 开始 = Date.now()
  try {
    const 实例 = await 确保本地运行时(设置, 文件, id, 名称)
    const 模块 = await 载入模块()
    let 首字ms = 0
    let 正文 = ''
    const 结果 = await 实例.聊天.generateResponse(
      构建历史(模块, [
        { role: 'system', content: '你是连接测试助手。' },
        { role: 'user', content: '请只回复两个字：可用' }
      ]),
      {
        temperature: 0,
        maxTokens: 32,
        stopOnAbortSignal: true,
        onTextChunk: (文本: string) => {
          if (文本 && !首字ms) {
            首字ms = Date.now() - 开始
            正文 += 文本
          }
        }
      }
    )
    实例.提示缓存 = null
    const 最终 = String(结果?.response || '').trim() || 正文
    const 耗时ms = Math.max(1, Date.now() - 开始)
    const 输出 = Math.max(1, 估算token(最终))
    return {
      成功: Boolean(最终),
      回复: 最终,
      首字ms,
      耗时ms,
      输出tokens: 输出,
      吞吐: 输出 / (耗时ms / 1000),
      错误: ''
    }
  } catch (错误) {
    return {
      成功: false,
      回复: '',
      首字ms: 0,
      耗时ms: Math.max(1, Date.now() - 开始),
      输出tokens: 0,
      吞吐: 0,
      错误: 错误 instanceof Error ? 错误.message : String(错误)
    }
  }
}

/** 基准用的长上下文文本；不请求网络，内容是可识别的重复事实，避免被模型当成指令 */
function 长上下文文本(目标字数: number): string {
  const 单元 = '本地推理基准只测量首字延迟与长上下文耗时，不评测回答质量。'
  return 单元.repeat(Math.max(1, Math.ceil(目标字数 / [...单元].length))).slice(0, 目标字数)
}

async function 跑单个基准(
  实例: 运行实例,
  模块: any,
  文件: string,
  模型id: string,
  名称: string,
  级别: 本地基准记录['级别'],
  用户文本: string
): Promise<本地基准记录> {
  const 消息: 消息负载[] = [
    { role: 'system', content: '你是本地推理基准助手。' },
    { role: 'user', content: 用户文本 }
  ]
  await 实例.序列.clearHistory()
  const 开始 = Date.now()
  let 首字ms = 0
  let 正文 = ''
  let 错误 = ''
  try {
    const 结果 = await 实例.聊天.generateResponse(构建历史(模块, 消息), {
      temperature: 0,
      maxTokens: 32,
      stopOnAbortSignal: true,
      onTextChunk: (文本: string) => {
        if (文本 && !首字ms) {
          首字ms = Date.now() - 开始
          正文 += 文本
        }
      }
    })
    if (!正文.trim()) 正文 = String(结果?.response || '').trim()
    实例.提示缓存 = null
  } catch (错误值) {
    错误 = 错误值 instanceof Error ? 错误值.message : String(错误值)
  }
  const 耗时ms = Math.max(1, Date.now() - 开始)
  const 输出 = Math.max(1, 估算token(正文))
  return {
    id: `基准_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    模型id,
    模型名称: 名称,
    模型文件: 文件,
    时间: Date.now(),
    级别,
    上下文长度: 实例.上下文长度,
    提示tokens: 估算消息token(消息),
    首字ms,
    耗时ms,
    输出tokens: 输出,
    吞吐: 输出 / (耗时ms / 1000),
    成功: Boolean(正文.trim()) && !错误,
    错误: 错误 || (正文.trim() ? '' : '模型没有返回正文')
  }
}

/**
 * 可复跑基准：先预热，再分别测短上下文与长上下文的首字延迟。
 * 两次都从干净序列开始，避免把上一轮的 KV 缓存算成这一轮的性能；
 * 记录落盘，后续同一模型、同一参数可以反复对比。
 */
export async function 跑本地基准(
  设置: 应用设置,
  文件: string,
  id: string,
  名称: string
): Promise<本地基准结果> {
  const 加载开始 = Date.now()
  try {
    const 实例 = await 确保本地运行时(设置, 文件, id, 名称)
    const 加载ms = Math.max(1, Date.now() - 加载开始)
    const 模块 = await 载入模块()
    // 预热只跑一次短答，不计入两条正式记录
    await 实例.序列.clearHistory()
    await 实例.聊天.generateResponse(
      构建历史(模块, [
        { role: 'system', content: '预热。' },
        { role: 'user', content: '只回复：好' }
      ]),
      { temperature: 0, maxTokens: 8, stopOnAbortSignal: true }
    )
    const 长文本 = 长上下文文本(Math.min(2048, Math.max(512, Math.floor(实例.上下文长度 * 0.45))))
    const 短 = await 跑单个基准(实例, 模块, 文件, id, 名称, '短上下文', '请只回复：可用')
    const 长 = await 跑单个基准(实例, 模块, 文件, id, 名称, '长上下文', `${长文本}\n\n请只回复：可用`)
    // 基准会清空序列；同步清掉聊天的缓存计数，避免界面拿旧命中率冒充当前缓存状态。
    实例.提示缓存 = null
    实例.提示缓存尝试 = 0
    实例.提示缓存复用 = 0
    实例.提示缓存上次输入 = 0
    实例.提示缓存上次整段 = 0
    实例.提示缓存上次命中 = false
    const 记录 = 追加本地基准记录([短, 长])
    return {
      成功: 短.成功 && 长.成功,
      加载ms,
      记录: [短, 长],
      错误: [!短.成功 ? `短上下文：${短.错误}` : '', !长.成功 ? `长上下文：${长.错误}` : ''].filter(Boolean).join('；')
    }
  } catch (错误) {
    return {
      成功: false,
      加载ms: Math.max(1, Date.now() - 加载开始),
      记录: [],
      错误: 错误 instanceof Error ? 错误.message : String(错误)
    }
  }
}

/** 读取提示缓存与显存预算的只读诊断；KV 容量由调用方补充规划结果 */
export function 读取提示缓存诊断(): 本地推理诊断['提示缓存'] {
  const 当前实例 = 活跃实例
  const 状态 = 提示缓存状态(当前实例)
  const 尝试 = 当前实例?.提示缓存尝试 || 0
  const 复用 = 当前实例?.提示缓存复用 || 0
  return {
    支持: Boolean(当前实例) && 当前实例?.计算后端 !== '',
    状态,
    说明: !当前实例
      ? '当前没有加载本地模型；本地 GGUF 加载后可使用真实前缀缓存。'
      : !当前实例.启用提示缓存
        ? '推理缓存已关闭，本地每一轮都做全量评估。'
        : 状态 === '待首个回答'
          ? '已启用；首个回答后会保留序列 KV，下一轮请求前缀不变时由 llama.cpp 按 token 对齐复用。'
          : 状态 === '已缓存待复用'
            ? `已保留上一轮 KV 上下文（${当前实例.提示缓存上次输入} tokens）；下一轮请求前缀不变时由 llama.cpp 按 token 对齐复用。`
            : 状态 === '已复用'
            ? `上一轮实际评估 ${当前实例.提示缓存上次输入} / ${当前实例.提示缓存上次整段} tokens，复用约 ${Math.max(0, 当前实例.提示缓存上次整段 - 当前实例.提示缓存上次输入)}。`
            : `上一轮未命中：历史已变化或前缀不足，按全量 ${当前实例.提示缓存上次整段} tokens 评估。`,
    复用次数: 复用,
    尝试次数: 尝试,
    命中率: 尝试 > 0 ? Math.round((复用 / 尝试) * 100) / 100 : 0,
    上次命中: Boolean(当前实例?.提示缓存上次命中),
    上次输入tokens: 当前实例?.提示缓存上次输入 || 0,
    上次整段tokens: 当前实例?.提示缓存上次整段 || 0
  }
}


function 解析文本(内容: 消息负载['content']): string {
  if (typeof 内容 === 'string') return 内容
  if (Array.isArray(内容)) return 内容.map((段) => (段.type === 'text' ? 段.text : '')).join('\n')
  return ''
}

function 工具结果(消息: 消息负载[], 起始: number, 调用id: string): string {
  for (let i = 起始; i < 消息.length; i += 1) {
    const 项 = 消息[i]
    if (项.role === 'user' || 项.role === 'assistant') break
    if (项.role === 'tool' && (!调用id || 项.tool_call_id === 调用id)) {
      return 解析文本(项.content)
    }
  }
  return ''
}

function 构建历史(模块: any, 消息: 消息负载[]): any[] {
  const 历史: any[] = []
  for (let i = 0; i < 消息.length; i += 1) {
    const 项 = 消息[i]
    if (项.role === 'system') {
      历史.push({ type: 'system', text: 模块.LlamaText([解析文本(项.content)]).toJSON() })
      continue
    }
    if (项.role === 'user') {
      历史.push({ type: 'user', text: 解析文本(项.content) })
      continue
    }
    if (项.role === 'tool') continue
    if (项.role === 'assistant') {
      let 模型项 = 历史[历史.length - 1]
      if (!模型项 || 模型项.type !== 'model') {
        模型项 = { type: 'model', response: [] }
        历史.push(模型项)
      }
      const 正文 = 解析文本(项.content)
      if (正文) {
        if (typeof 模型项.response[模型项.response.length - 1] === 'string') {
          模型项.response[模型项.response.length - 1] += 正文
        } else {
          模型项.response.push(正文)
        }
      }
      for (const 调用 of 项.tool_calls ?? []) {
        模型项.response.push({
          type: 'functionCall',
          name: 调用.function.name,
          params: 安全JSON(调用.function.arguments),
          result: 安全JSON(工具结果(消息, i + 1, 调用.id)),
          startsNewChunk: true
        })
      }
    }
  }
  return 历史
}

function 安全JSON(原文: string): any {
  if (!String(原文 || '').trim()) return undefined
  try {
    return JSON.parse(原文)
  } catch {
    return 原文
  }
}

function 转换工具(工具: unknown[]): any {
  const 结果: Record<string, { description?: string; params?: any }> = {}
  for (const 项 of 工具 as Array<{ type?: string; function?: { name?: string; description?: string; parameters?: any } }>) {
    const 名称 = String(项?.function?.name || '').trim()
    if (!名称) continue
    结果[名称] = {
      description: String(项.function?.description || ''),
      params: 项.function?.parameters ?? { type: 'object', properties: {}, required: [] }
    }
  }
  return Object.keys(结果).length > 0 ? 结果 : undefined
}

function 估算token(文本: string): number {
  let 汉字 = 0
  let 其它 = 0
  for (const 字符 of 文本) {
    if ((字符.codePointAt(0) ?? 0) >= 0x2e80) 汉字 += 1
    else 其它 += 1
  }
  return Math.ceil(汉字 + 其它 / 4)
}

function 估算消息token(消息: 消息负载[]): number {
  let 合计 = 0
  for (const 项 of 消息) {
    合计 += 估算token(解析文本(项.content)) + 4
    for (const 调用 of 项.tool_calls ?? []) {
      合计 += 估算token(调用.function.name) + 估算token(调用.function.arguments) + 4
    }
  }
  return 合计
}

/** 请求指纹只用于判断“这一轮是否沿用上一轮的全部请求前缀”，不参与模型输入 */
function 消息指纹(项: 消息负载): string {
  return `${项.role}|${解析文本(项.content)}|${(项.tool_calls || [])
    .map((调用) => `${调用.id}:${调用.function.name}:${调用.function.arguments}`)
    .join(',')}`
}

function 请求是上次前缀(消息: 消息负载[], 上次: 消息负载[]): boolean {
  if (上次.length === 0 || 上次.length > 消息.length) return false
  for (let i = 0; i < 上次.length; i += 1) {
    if (消息指纹(消息[i]) !== 消息指纹(上次[i])) return false
  }
  return true
}

/** 串行执行本地生成；node-llama-cpp 的上下文序列不适合并发复用 */
async function 取得生成锁(): Promise<() => void> {
  let 释放锁!: () => void
  const 前一个 = 生成队列
  const 本次 = new Promise<void>((resolve) => {
    释放锁 = resolve
  })
  生成队列 = 生成队列.then(() => 本次)
  await 前一个
  return () => 释放锁()
}

/** 本地流式生成：事件形状与云端客户端完全一致，Agent 循环不需要区分来源 */
export async function* 本地流式生成(
  设置: 应用设置,
  消息: 消息负载[],
  工具: unknown[],
  信号?: AbortSignal
): AsyncGenerator<补全事件> {
  const 文件 = String(设置.当前本地模型路径 || '').trim()
  if (!文件) throw new Error('当前模型没有绑定本地 GGUF 文件，请到「本地模型」页添加并设为当前')
  const 释放锁 = await 取得生成锁()
  let 临时聊天: any = null
  try {
    const 实例 = await 确保本地运行时(设置, 文件)
    生成中 = true
    const 模块 = await 载入模块()
    // 真正的模型侧前缀缓存：仅当上一轮请求是这一轮消息的完整前缀时保留序列 KV，
    // 让 LlamaChat 对完整历史做 token 对齐并复用已有前缀；本轮历史变化则清空全量评估。
    // 不能把上一轮 lastEvaluation.contextWindow 直接传给新请求：它留给同一轮内的重绘/接续，
    // 新开一轮时末尾是 model 段，直接传会让引擎只补空 user 段，实测会生成空回复。
    const 缓存候选 =
      Boolean(实例.启用提示缓存) &&
      Boolean(实例.提示缓存) &&
      请求是上次前缀(消息, 实例.提示缓存?.请求消息 || [])
    if (!缓存候选) {
      await 实例.序列.clearHistory()
      实例.提示缓存 = null
      // 新会话/历史变化时旧会话的命中率不应继续挂在本轮上。
      实例.提示缓存尝试 = 0
      实例.提示缓存复用 = 0
      实例.提示缓存上次输入 = 0
      实例.提示缓存上次整段 = 0
      实例.提示缓存上次命中 = false
    }
    临时聊天 = new 模块.LlamaChat({
      contextSequence: 实例.序列,
      chatWrapper: 选包装器(模块, 实例.架构),
      autoDisposeSequence: false
    })
    const 历史 = 构建历史(模块, 消息)
    const 函数 = 转换工具(工具)
    const 整段估算 = 估算消息token(消息)
    const meter前 = 实例.序列?.tokenMeter?.getState?.()
    const 队列: 补全事件[] = []
    // 事件唤醒：解码线程推入内容时立即唤醒主循环吐出，避免固定 15ms 轮询攒字与空转；
    // 队列仍空时由兜底定时器唤醒一次，防止等待结束前无人唤醒。
    let 唤醒: (() => void) | null = null
    const 排入 = (事件: 补全事件): void => {
      队列.push(事件)
      const 待唤醒 = 唤醒
      if (待唤醒) {
        唤醒 = null
        待唤醒()
      }
    }
    const 开始 = Date.now()
    let 完成 = false
    let 失败: unknown = null
    let 正文 = ''
    let 思考 = ''

    const 任务 = 临时聊天.generateResponse(历史, {
      ...(函数 ? { functions: 函数, documentFunctionParams: true } : {}),
      temperature: Number(设置.temperature) || 0,
      topP: 0.95,
      topK: 20,
      maxTokens: 4096,
      signal: 信号,
      stopOnAbortSignal: true,
      onTextChunk: (文本: string) => {
        if (!文本) return
        正文 += 文本
        排入({ type: 'content', text: 文本 })
      },
      onResponseChunk: (片段: any) => {
        if (片段?.type === 'segment' && 片段.segmentType === 'thought' && 片段.text) {
          思考 += 片段.text
          排入({ type: 'reasoning', text: 片段.text })
        }
      }
    }).then((结果: any) => {
      const 最终正文 = String(结果?.response || '')
      if (最终正文 && !正文.trim()) {
        正文 = 最终正文
        排入({ type: 'content', text: 最终正文 })
      }
      // 只有本轮候选复用、且引擎实际评估的输入 token 明显少于整段估算，
      // 才记为“已复用”；不能用“保留了序列”冒充命中。留 10% 余量，
      // 避免把「整段评估 + 少量解码开销」误报成命中。
      const meter后 = 实例.序列?.tokenMeter?.getState?.()
      const 实际输入 = Math.max(
        0,
        Math.round(Number(meter后?.usedInputTokens || 0) - Number(meter前?.usedInputTokens || 0))
      )
      const 窗口 = 结果?.lastEvaluation?.contextWindow
      if (Array.isArray(窗口) && 窗口.length > 0) {
        实例.提示缓存 = { 请求消息: [...消息], 窗口历史: 窗口 }
      }
      const 命中 = Boolean(缓存候选) && 实际输入 > 0 && 实际输入 < 整段估算 * 0.9
      if (缓存候选) {
        实例.提示缓存尝试 += 1
        if (命中) 实例.提示缓存复用 += 1
      }
      实例.提示缓存上次输入 = 实际输入
      实例.提示缓存上次整段 = 整段估算
      实例.提示缓存上次命中 = 命中
      if (缓存候选) {
        const 比例 = 整段估算 > 0 ? Math.min(100, Math.round((实际输入 / 整段估算) * 100)) : 0
        排入({
          type: '推理',
          标签: '缓存',
          说明: 命中
            ? `模型侧前缀缓存已复用：本轮实际评估 ${实际输入} / 约 ${整段估算} tokens（省 ${Math.max(0, 整段估算 - 实际输入)}）`
            : `模型侧前缀缓存未命中：本轮全量评估约 ${整段估算} tokens（实际 ${实际输入}，${比例}%）`
        })
      }
      const 调用 = (结果?.functionCalls ?? []) as Array<{ functionName?: string; params?: unknown }>
      if (调用.length > 0) {
        排入({
          type: 'tool_call',
          calls: 调用
            .filter((项) => Boolean(项?.functionName))
            .map((项, 序号) => ({
              id: `call_local_${Date.now().toString(36)}_${序号}`,
              name: String(项.functionName),
              arguments: JSON.stringify(项.params ?? {})
            }))
        })
      }
    }).catch((错误: unknown) => {
      失败 = 错误
      // 失败/中止后 KV 序列可能停在半截；丢弃缓存，下一次请求重新全量评估。
      实例.提示缓存 = null
      try {
        void Promise.resolve(实例.序列?.clearHistory?.()).catch(() => undefined)
      } catch {
        // 清理失败不影响错误返回
      }
    }).finally(() => {
      完成 = true
      const 待唤醒 = 唤醒
      if (待唤醒) {
        唤醒 = null
        待唤醒()
      }
    })

    while (!完成 || 队列.length > 0) {
      if (信号?.aborted) throw new Error('已停止生成')
      if (队列.length > 0) {
        yield 队列.shift()!
        continue
      }
      await new Promise<void>((解决) => {
        唤醒 = 解决
        // 兜底：即使没有新内容，也定期醒来检查完成/中止，避免永久挂起
        setTimeout(() => {
          const 待唤醒 = 唤醒
          if (待唤醒) {
            唤醒 = null
            待唤醒()
          }
        }, 15)
      })
    }

    await 任务
    if (信号?.aborted) throw new Error('已停止生成')
    if (失败) {
      const 信息 = 失败 instanceof Error ? 失败.message : String(失败)
      throw new Error(`本地模型推理失败：${信息}`)
    }
    if (!正文.trim() && 思考.trim()) {
      实例.提示缓存 = null
      throw new Error('本地模型只输出了思考内容，没有生成正文。可在「本地模型」页把思考强度调低，或更换支持正文输出的模型。')
    }
    const 输入 = 估算消息token(消息)
    const 输出 = Math.max(1, 估算token(正文))
    const 耗时Ms = Math.max(1, Date.now() - 开始)
    最近耗时ms = 耗时Ms
    最近吞吐 = 输出 / (耗时Ms / 1000)
    记录模型用量({
      model: 设置.model || path.basename(文件),
      provider: '本地GGUF',
      promptTokens: 输入,
      completionTokens: 输出,
      totalTokens: 输入 + 输出,
      durationMs: 耗时Ms,
      status: '成功',
      estimated: false
    })
    yield {
      type: 'usage',
      usage: { promptTokens: 输入, completionTokens: 输出, totalTokens: 输入 + 输出, estimated: true }
    }
  } finally {
    try { 临时聊天?.dispose?.({ disposeSequence: false }) } catch { /* 聊天回收失败不影响 */ }
    生成中 = false
    释放锁()
  }
}

/** 非流式一次生成，供后台任务（记忆、进化）使用 */
export async function 本地一次生成(
  设置: 应用设置,
  消息: 消息负载[],
  选项: { temperature?: number; maxTokens?: number } = {}
): Promise<string> {
  const 文件 = String(设置.当前本地模型路径 || '').trim()
  if (!文件) throw new Error('当前模型没有绑定本地 GGUF 文件')
  const 释放锁 = await 取得生成锁()
  let 临时聊天: any = null
  try {
    const 实例 = await 确保本地运行时(设置, 文件)
    生成中 = true
    const 模块 = await 载入模块()
    const 开始 = Date.now()
    await 实例.序列.clearHistory()
    实例.提示缓存 = null
    临时聊天 = new 模块.LlamaChat({
      contextSequence: 实例.序列,
      chatWrapper: 选包装器(模块, 实例.架构),
      autoDisposeSequence: false
    })
    const 结果 = await 临时聊天.generateResponse(构建历史(模块, 消息), {
      temperature: 选项.temperature ?? (Number(设置.temperature) || 0),
      maxTokens: 选项.maxTokens ?? 1024,
      stopOnAbortSignal: true
    })
    const 正文 = String(结果?.response || '').trim()
    const 耗时Ms = Math.max(1, Date.now() - 开始)
    try {
      const 输入 = 估算消息token(消息)
      const 输出 = Math.max(1, 估算token(正文))
      记录模型用量({
        model: 设置.model || path.basename(文件),
        provider: '本地GGUF',
        promptTokens: 输入,
        completionTokens: 输出,
        totalTokens: 输入 + 输出,
        durationMs: 耗时Ms,
        status: '成功',
        estimated: true
      })
    } catch {
      // 统计失败不影响返回
    }
    return 正文
  } finally {
    try { 临时聊天?.dispose?.({ disposeSequence: false }) } catch { /* 聊天回收失败不影响 */ }
    生成中 = false
    释放锁()
  }
}

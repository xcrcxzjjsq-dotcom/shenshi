import fs from 'node:fs'
import type { 应用设置 } from '../../共享/类型'
import type { 推理参数, 推理后端名, 推理计划, 推理硬件档案, 模型档案 } from '../../共享/推理'
import { 探测硬件 } from './硬件探测'
import { 读取模型档案 } from './GGUF解析'

const GB = 1024 ** 3

/** KV 量化每元素字节 */
function KV字节(类型: string): number {
  if (类型 === 'q8_0') return 1.0625
  if (类型 === 'q4_0') return 0.5625
  return 2
}

/** 每 token 的 KV 缓存字节：2（K+V）× 层数 × KV头 × 头维度 × 元素字节 */
function KV每token字节(模型: 模型档案, kv: string): number {
  if (!模型.可解析 || 模型.层数 <= 0 || 模型.注意力头 <= 0) return 0
  const 头维度 = 模型.隐藏维度 > 0 ? 模型.隐藏维度 / 模型.注意力头 : 128
  const KV头 = 模型.注意力头KV > 0 ? 模型.注意力头KV : 模型.注意力头
  return 2 * 模型.层数 * KV头 * 头维度 * KV字节(kv)
}

function 可选上下文(
  模型: 模型档案,
  权重GB: number,
  kv: string,
  预算: number
): number {
  const 上限训练 = 模型.训练上下文 > 0 ? 模型.训练上下文 : 131072
  const 候选 = [32768, 16384, 12288, 8192, 6144, 4096].filter((项) => 项 <= 上限训练 || 上限训练 === 0)
  for (const 项 of 候选) {
    const KVGB = (KV每token字节(模型, kv) * 项) / GB
    if (权重GB + KVGB <= 预算) return 项
  }
  return Math.min(4096, 上限训练 || 4096)
}

/** 显存里能放下的层数（dense 模型）；返回 0 表示一层都放不下 */
function 可放层数(模型: 模型档案, 权重GB: number, 预算GB: number): number {
  if (模型.层数 <= 0) return 0
  const 每层 = 权重GB / 模型.层数
  if (每层 <= 0) return 0
  return Math.max(0, Math.min(模型.层数, Math.floor(预算GB / 每层)))
}

/**
 * 生成运行计划。全部为容量/参数层面的确定性计算，不含「猜速度」；
 * 速度只给实测入口，不在这里编造数字。
 */
export function 规划运行(硬件: 推理硬件档案, 模型: 模型档案, _设置: 应用设置, 模式: '自动' | '手动' = '自动'): 推理计划 {
  // 本机 GGUF 只有内置运行器一种方式；外部工具是 OpenAI 兼容接口，不参与本地参数规划。
  const 后端: 推理后端名 = '内置GGUF'
  const 权重GB = Math.max(0, 模型.大小GB)
  const 可用显存 = Math.max(0, 硬件.可用显存合计GB)
  // 0.85：留给桌面合成、驱动与显存碎片
  const 显存预算 = Math.max(0, 可用显存 * 0.85 - 0.6)
  // 可用内存同样留出系统与桌面的余量；纯 CPU 或部分卸载时上下文按这个预算计算
  const 内存预算 = Math.max(0, 硬件.可用内存GB * 0.8 - 1)
  const kv: 推理参数['KV缓存'] = 可用显存 >= 权重GB * 1.6 ? 'f16' : 'q8_0'
  const 有GPU = 硬件.显卡.length > 0 && 可用显存 > 0
  // 有 GPU 时先按显存预算定上下文；GPU 一层都放不下再退回 CPU/内存预算，避免把 KV 也算成显存
  let ctx = 可选上下文(模型, 权重GB, kv, 有GPU ? 显存预算 : 内存预算)
  let KVGB = (KV每token字节(模型, kv) * ctx) / GB

  let GPU层数 = 0
  // 内置运行器按整层卸载，不能只把 MoE 的专家层留在 CPU。
  // 因此 MoE 也按完整层权重计算可卸载层数；放不下的层连同专家一起留在 CPU，避免显存溢出。
  const CPU专家层 = 0
  if (有GPU) {
    GPU层数 = 可放层数(模型, 权重GB + KVGB, 显存预算)
  }
  if (有GPU && GPU层数 === 0) {
    ctx = 可选上下文(模型, 权重GB, kv, 内存预算)
    KVGB = (KV每token字节(模型, kv) * ctx) / GB
  }

  const 专家在显存比例 = GPU层数 > 0 && 模型.层数 > 0 ? GPU层数 / 模型.层数 : 0
  const 显存占用GB = Math.round((权重GB * 专家在显存比例 + KVGB) * 100) / 100
  const 内存占用GB = Math.round(
    (权重GB * (1 - 专家在显存比例) + (GPU层数 > 0 ? 0.5 : KVGB + 0.5)) * 100
  ) / 100
  const 显存余量GB = Math.round((可用显存 - 显存占用GB) * 100) / 100
  const 纯CPU = GPU层数 === 0

  const 线程数 = 硬件.物理核心 > 0 ? Math.min(8, Math.max(2, 硬件.物理核心)) : 4
  // 本机对话是单用户串行，多槽只会把上下文摊薄、把 KV 总量放大；固定 1 槽最稳
  const np = 1

  const 参数: 推理参数 = {
    GPU层数,
    CPU专家层,
    上下文长度: ctx,
    线程数,
    批大小: 512,
    并行槽: np,
    KV缓存: kv,
    FlashAttention: true,
    端口: 0,
    附加参数: ''
  }

  const 元数据缺失 = !模型.可解析 || 模型.层数 <= 0
  const 内存溢出 = 纯CPU && 内存占用GB > 内存预算
  const 风险: 推理计划['风险'] = 元数据缺失
    ? '紧张'
    : 内存溢出
      ? '溢出'
      : 纯CPU
        ? (内存预算 - 内存占用GB < 1 ? '紧张' : '安全')
        : 显存占用GB > 可用显存
          ? '溢出'
          : 显存余量GB < 0.8
            ? '紧张'
            : '安全'
  const 风险说明 =
    元数据缺失
      ? `模型元数据没读到层数/头数，无法准确算 GPU 卸载；GPU 层数只能给 0。建议先换一个完整 GGUF，或在「本地运行」页手工设参数。`
      : 内存溢出
        ? `当前模型权重与 ${ctx} 上下文约需 ${内存占用GB}GB 内存，超过可用预算 ${Math.round(内存预算 * 10) / 10}GB；继续加载会挤爆系统，请换更小量化或先关闭其他大程序。`
        : 纯CPU
          ? `按纯 CPU 运行，预计内存占用约 ${内存占用GB}GB，可用内存预算 ${Math.round(内存预算 * 10) / 10}GB；${内存预算 - 内存占用GB < 1 ? '余量偏紧，长上下文可能触发换页。' : '余量足够。'}`
          : 风险 === '安全'
            ? `显存占用约 ${显存占用GB}GB，余量 ${显存余量GB}GB，可稳定运行。`
            : 风险 === '紧张'
              ? `显存占用约 ${显存占用GB}GB，余量仅 ${显存余量GB}GB，长时间生成可能 OOM；建议把上下文或 KV 再降一档。`
              : `按此参数需要约 ${显存占用GB}GB 显存，超过可用 ${可用显存}GB，会 OOM；请用下面的备选方案。`

  const 说明: string[] = []
  说明.push(`可用显存 ${可用显存}GB × 0.85 安全系数后预算 ${Math.round(显存预算 * 10) / 10}GB；可用内存预算 ${Math.round(内存预算 * 10) / 10}GB`)
  说明.push(`上下文 ${ctx}（KV ${kv} 约 ${Math.round(KVGB * 100) / 100}GB），训练上下文上限 ${模型.训练上下文 || '未知'}`)
  if (模型.是否MoE) {
    说明.push(`MoE：内置运行器按整层卸载，${GPU层数}/${模型.层数} 层连同专家放 GPU，其余层与专家留在 CPU`)
  } else {
    说明.push(纯CPU ? 'dense：GPU 层数为 0，全部层走 CPU' : `dense：${GPU层数}/${模型.层数} 层卸载到 GPU`)
  }
  说明.push('速度不做预估：同一模型在同机的实际速度受后端与驱动影响，请用「实测一次」按钮拿真实数据。')

  const 备选: 推理计划['备选'] = []
  const 收紧 = (标签: string, 变: Partial<推理参数>, 描述: string) => {
    const 新参 = { ...参数, ...变 }
    const 新KV = (KV每token字节(模型, 新参.KV缓存) * 新参.上下文长度) / GB
    const 新比例 = 新参.GPU层数 > 0 && 模型.层数 > 0 ? 新参.GPU层数 / 模型.层数 : 0
    const 新占用 = Math.round((权重GB * 新比例 + 新KV) * 100) / 100
    备选.push({ 标签, 参数: { ...新参, GPU层数: Math.max(0, 新参.GPU层数) }, 说明: `${描述}（预计显存 ${新占用}GB）` })
  }
  收紧('省显存：降上下文', { 上下文长度: Math.min(8192, ctx) }, '把上下文降到 8K 以内，KV 缓存直接减半')
  收紧('省显存：KV 换 q4_0', { KV缓存: 'q4_0' }, 'KV 缓存用 4bit 量化，质量略降但缓存再省一半')
  if (模型.是否MoE && GPU层数 > 0) {
    收紧('省显存：减少 GPU 层', { GPU层数: Math.max(0, Math.floor(GPU层数 * 0.75)) }, '把更多整层（含专家）留在 CPU，显存压力下降、速度变慢')
  }
  收紧('最保守：纯 CPU', { GPU层数: 0, CPU专家层: 0, 上下文长度: Math.min(4096, ctx), KV缓存: 'q4_0' }, '完全不用显存，速度最慢但最不容易崩')

  return {
    后端,
    模型路径: 模型.路径,
    模型,
    硬件,
    参数,
    预估: {
      权重GB,
      KV每千tokenGB: Math.round(((KV每token字节(模型, kv) * 1000) / GB) * 100000) / 100000,
      显存占用GB,
      内存占用GB,
      显存余量GB,
      上下文可容纳: ctx,
      说明
    },
    风险,
    风险说明,
    备选,
    模式,
    生成时间: Date.now()
  }
}

/** 取当前模型条目对应的 GGUF 路径；没有本地文件时返回空 */
export function 当前模型文件(设置: 应用设置): string {
  const 路径 = String(设置.当前本地模型路径 || '').trim()
  if (路径 && fs.existsSync(路径)) return 路径
  return ''
}

/** 计划 → 设置补丁：内置运行器只使用容量与性能字段 */
export function 计划转设置(计划: 推理计划): Partial<应用设置> {
  return {
    推理后端: '内置GGUF',
    本地上下文长度: 计划.参数.上下文长度,
    本地GPU层数: 计划.参数.GPU层数,
    本地线程数: 计划.参数.线程数,
    本地批大小: 计划.参数.批大小,
    本地FlashAttention: 计划.参数.FlashAttention,
    本地引擎CPU专家层: 0,
    本地引擎KV缓存: 计划.参数.KV缓存,
    本地引擎并行槽: 1,
    本地引擎附加参数: ''
  }
}

/**
 * 每次真正加载模型前按“此刻”的硬件重新规划一次参数。
 *
 * 不写设置，只返回本次加载用的临时设置：这样切换模型、其他程序占用显存后，
 * 上下文和 GPU 层数会跟着当前可用显存/内存收紧，而不是沿用上一个模型的值。
 * 用户关掉「推理自动调优」时原样返回。
 */
export async function 自动规划设置(
  设置: 应用设置,
  文件: string,
  _后端?: 推理后端名
): Promise<应用设置> {
  if (!设置.推理自动调优 || !文件 || !fs.existsSync(文件)) return 设置
  try {
    const 硬件 = await 探测硬件({})
    const 档案 = 读取模型档案(文件)
    if (!档案.可解析) return 设置
    const 计划 = 规划运行(硬件, 档案, 设置, '自动')
    return {
      ...设置,
      ...计划转设置(计划),
      推理后端: '内置GGUF'
    }
  } catch {
    return 设置
  }
}

import type { 中枢硬件, 中枢模型, 中枢运行时档案, 中枢一键设置 } from '../../共享/模型中枢'

const GB = 1024 ** 3

/** 量化名 → 每 1B 参数占用字节（用于按参数量估算权重体积） */
function 每参数字节(量化: string): number {
  const 名 = String(量化 || '').toUpperCase()
  if (/IQ1/.test(名)) return 0.24
  if (/IQ2|Q2_/.test(名)) return 0.3
  if (/IQ3|Q3_/.test(名)) return 0.39
  if (/Q4_0|Q4_1/.test(名)) return 0.45
  if (/Q4|IQ4/.test(名)) return 0.55
  if (/Q5/.test(名)) return 0.64
  if (/Q6/.test(名)) return 0.75
  if (/Q8/.test(名)) return 0.95
  if (/F16|BF16/.test(名)) return 2
  if (/F32/.test(名)) return 4
  return 0.55
}

/** 按参数规模估算层数，仅用于 GPU 层分配；不参与模型识别 */
function 估算层数(参数量B: number): number {
  if (参数量B <= 0) return 32
  if (参数量B <= 2) return 24
  if (参数量B <= 4) return 32
  if (参数量B <= 9) return 32
  if (参数量B <= 15) return 40
  if (参数量B <= 40) return 60
  return 80
}

export function 估算权重大小GB(模型: 中枢模型): number {
  if (模型.参数量 > 0) return Math.round(模型.参数量 * 每参数字节(模型.量化) * 10) / 10
  return 0
}

function 估算KV占用GB(上下文: number, 层数: number, kv: 中枢运行时档案['KV缓存'], 槽: number): number {
  const 系数 = kv === 'f16' ? 0.01 : kv === 'q4_0' ? 0.0025 : 0.005
  return Math.round(((上下文 / 1024) * 层数 * 系数 * Math.max(1, 槽)) * 100) / 100
}

function 上下文按档位(档: 中枢一键设置['上下文档'], 模型上限: number, 硬件: 中枢硬件): number {
  const 档值: Record<中枢一键设置['上下文档'], number> = {
    自动: 0,
    '8k': 8192,
    '16k': 16384,
    '32k': 32768,
    '64k': 65536
  }
  const 上限 = 模型上限 > 0 ? 模型上限 : 32768
  let 目标 = 档值[档] || Math.min(8192, 上限)
  // 自动档按可用内存收敛：内存小就少开上下文，避免一开始就换页
  if (档 === '自动') {
    const 可用 = 硬件.可用内存GB
    if (可用 < 6) 目标 = Math.min(4096, 上限)
    else if (可用 < 12) 目标 = Math.min(8192, 上限)
    else if (可用 < 24) 目标 = Math.min(16384, 上限)
    else 目标 = Math.min(32768, 上限)
  }
  return Math.max(2048, Math.min(目标, 上限))
}

/**
 * 生成一份可执行的运行时计划。
 * 有档案时以档案为上限，一键设置只调默认值；没有档案时完全按硬件 + 模型 + 一键设置规划。
 */
export function 生成运行时计划(
  硬件: 中枢硬件,
  模型: 中枢模型,
  一键: 中枢一键设置,
  档案?: 中枢运行时档案 | null
): 中枢运行时档案 {
  const 参数量 = 模型.参数量 > 0 ? 模型.参数量 : 0
  const 权重GB = 估算权重大小GB(模型)
  const 层数 = 估算层数(参数量)
  const 档 = 一键.性能模式

  const 线程数 =
   档 === '省内存'
      ? Math.max(1, Math.floor(硬件.物理核心 / 2))
      : 档 === '极速'
        ? Math.max(1, Math.min(硬件.物理核心, 硬件.逻辑核心 - 1))
        : Math.max(1, Math.min(硬件.物理核心, Math.max(2, 硬件.逻辑核心 - 2)))

  const 批大小 = 档 === '省内存' ? 128 : 档 === '极速' ? 1024 : 512
  const KV缓存: 中枢运行时档案['KV缓存'] = 档 === '高质量' ? 'f16' : 档 === '省内存' ? 'q4_0' : 'q8_0'
  const FlashAttention = 档 !== '省内存'
  const 并行槽 = 档 === '极速' && 硬件.内存GB >= 24 ? 2 : 1

  let 上下文长度 = 上下文按档位(一键.上下文档, 模型.上下文输入, 硬件)
  // 档案存在时，上下文不超过档案值
  if (档案?.上下文长度) 上下文长度 = Math.min(上下文长度, 档案.上下文长度)

  // GPU 层：显存扣掉驱动与 KV 后能放多少权重就放多少层
  let GPU层数 = 0
  if (硬件.计算后端 === 'CUDA' || 硬件.计算后端 === 'Vulkan' || 硬件.计算后端 === 'Metal') {
    const 显存预算 = Math.max(0, 硬件.可用显存GB - 1.2)
    const KV = 估算KV占用GB(上下文长度, 层数, KV缓存, 并行槽)
    const 可放权重 = Math.max(0, 显存预算 - KV)
    if (权重GB > 0) {
      GPU层数 = Math.min(层数, Math.floor((可放权重 / 权重GB) * 层数))
    } else {
      GPU层数 = Math.floor(层数 * 0.6)
    }
    if (档 === '省内存') GPU层数 = Math.floor(GPU层数 * 0.6)
    if (GPU层数 < 0) GPU层数 = 0
  }
  if (档案?.GPU层数 !== undefined && 档案.GPU层数 > 0) GPU层数 = Math.min(GPU层数 || 层数, 档案.GPU层数)

  const 后端 = 硬件.计算后端 === 'CPU' ? 'CPU' : 硬件.计算后端 === '未知' ? '自动' : 硬件.计算后端

  return {
    id: 档案?.id || '',
    名称: 档案?.名称 || `${档} · ${一键.上下文档}`,
    后端: 档案?.后端 && 档案.后端 !== '自动' ? 档案.后端 : (后端 as 中枢运行时档案['后端']),
    上下文长度: 档案?.上下文长度 ? Math.min(档案.上下文长度, 上下文长度) : 上下文长度,
    GPU层数,
    线程数: 档案?.线程数 ? 档案.线程数 : 线程数,
    批大小: 档案?.批大小 ? 档案.批大小 : 批大小,
    KV缓存: 档案?.KV缓存 || KV缓存,
    FlashAttention: 档案 ? 档案.FlashAttention : FlashAttention,
    内存映射: 档案 ? 档案.内存映射 : true,
    并行槽: 档案?.并行槽 || 并行槽,
    端口: 档案?.端口 || 0,
    常驻: 一键.常驻,
    附加参数: 档案?.附加参数 || ''
  }
}

/** 按硬件给出适配评级 */
export function 评估适配(硬件: 中枢硬件, 模型: 中枢模型): { 适配: 中枢模型['适配']; 说明: string } {
  if (模型.来源 === '云端') {
    return { 适配: '推荐', 说明: '云端接口，不占用本机显存与内存' }
  }
  const 权重 = 估算权重大小GB(模型)
  if (权重 <= 0) return { 适配: '未知', 说明: '缺少参数规模与量化信息，无法估算占用' }
  const 显存 = 硬件.可用显存GB
  const 内存 = 硬件.可用内存GB
  const 总可用 = 显存 + 内存 * 0.8
  if (权重 * 1.15 <= 显存) {
    return { 适配: '推荐', 说明: `约 ${权重}GB 权重可全部放进显存（可用 ${显存}GB）` }
  }
  if (权重 <= 总可用) {
    return { 适配: '可运行', 说明: `约 ${权重}GB 权重需部分放内存（显存 ${显存}GB / 内存 ${内存}GB）` }
  }
  if (权重 <= 硬件.内存GB * 0.9 + 显存) {
    return { 适配: '吃力', 说明: `约 ${权重}GB 权重超出可用显存与内存，会频繁换页` }
  }
  return { 适配: '不建议', 说明: `约 ${权重}GB 权重超过本机内存，加载会失败或极慢` }
}

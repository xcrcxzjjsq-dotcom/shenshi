import assert from 'node:assert/strict'
import test from 'node:test'
import { 是对话模型标识, type 中枢模型, type 中枢硬件, type 中枢一键设置, type 中枢运行时档案 } from '../../共享/模型中枢'
import { 估算权重大小GB, 生成运行时计划, 评估适配 } from '../../主进程/模型中枢/规划'

function 硬件(部分: Partial<中枢硬件> = {}): 中枢硬件 {
  return {
    平台: 'win32',
    CPU型号: '测试 CPU',
    物理核心: 8,
    逻辑核心: 16,
    内存GB: 32,
    可用内存GB: 24,
    显卡名称: '测试显卡',
    显存GB: 12,
    可用显存GB: 11,
    计算后端: 'Vulkan',
    磁盘剩余GB: 200,
    指纹: '测试',
    ...部分
  }
}

function 模型(部分: Partial<中枢模型> = {}): 中枢模型 {
  return {
    id: '模型_1',
    供应商id: '',
    供应商名称: '',
    名称: '测试模型',
    模型标识: 'test',
    来源: '本地',
    用途: '通用',
    启用: true,
    工具调用: true,
    图片输入: false,
    推理模式: false,
    支持JSON: true,
    支持流式: true,
    上下文输入: 32768,
    上下文输出: 4096,
    参数量: 9,
    量化: 'Q4_K_M',
    架构: 'llama',
    本地文件: 'D:\\模型\\test.gguf',
    投影文件: '',
    本地目录: 'D:\\模型',
    运行时id: '',
    健康: '未检测',
    延迟ms: 0,
    最后检测: 0,
    最后使用: 0,
    适配: '未知',
    适配说明: '',
    今日tokens: 0,
    今日请求: 0,
    接口名: '',
    凭据掩码: '',
    文件存在: true,
    创建时间: 0,
    更新时间: 0,
    ...部分
  }
}

function 一键(部分: Partial<中枢一键设置> = {}): 中枢一键设置 {
  return { 性能模式: '均衡', 上下文档: '自动', 常驻: true, ...部分 }
}

test('供应商同步只保留对话模型，排除图像、嵌入、重排与语音端点', () => {
  assert.equal(是对话模型标识('deepseek-ai/DeepSeek-V3.2'), true)
  assert.equal(是对话模型标识('Qwen/Qwen3-VL-8B-Instruct'), true)
  assert.equal(是对话模型标识('Tongyi-MAI/Z-Image-Turbo'), false)
  assert.equal(是对话模型标识('Qwen/Qwen3-VL-Embedding-8B'), false)
  assert.equal(是对话模型标识('Qwen/Qwen3-VL-Reranker-8B'), false)
  assert.equal(是对话模型标识('XingChenAGI/Xing-Audio4.0-ASR-Preview'), false)
})

test('权重按参数量与量化估算，缺少参数量时为 0', () => {
  assert.equal(估算权重大小GB(模型({ 参数量: 9, 量化: 'Q4_K_M' })), 5)
  assert.equal(估算权重大小GB(模型({ 参数量: 8, 量化: 'Q8_0' })), 7.6)
  assert.equal(估算权重大小GB(模型({ 参数量: 0 })), 0)
})

test('云端模型直接推荐，不占用本机资源', () => {
  const 结果 = 评估适配(硬件(), 模型({ 来源: '云端', 参数量: 0 }))
  assert.equal(结果.适配, '推荐')
  assert.match(结果.说明, /云端/)
})

test('本地模型按显存、内存与总权重给出适配分级', () => {
  assert.equal(评估适配(硬件({ 可用显存GB: 24, 可用内存GB: 24 }), 模型()).适配, '推荐')
  assert.equal(评估适配(硬件({ 可用显存GB: 2, 可用内存GB: 24 }), 模型()).适配, '可运行')
  assert.equal(评估适配(硬件({ 可用显存GB: 0, 可用内存GB: 4, 内存GB: 8 }), 模型()).适配, '吃力')
  assert.equal(评估适配(硬件({ 可用显存GB: 0, 可用内存GB: 1, 内存GB: 4 }), 模型()).适配, '不建议')
})

test('自动上下文按可用内存收敛，并受模型上限约束', () => {
  assert.equal(生成运行时计划(硬件({ 可用内存GB: 4 }), 模型(), 一键()).上下文长度, 4096)
  assert.equal(生成运行时计划(硬件({ 可用内存GB: 8 }), 模型(), 一键()).上下文长度, 8192)
  assert.equal(生成运行时计划(硬件({ 可用内存GB: 16 }), 模型(), 一键()).上下文长度, 16384)
  assert.equal(生成运行时计划(硬件({ 可用内存GB: 32 }), 模型(), 一键()).上下文长度, 32768)
  assert.equal(
    生成运行时计划(硬件({ 可用内存GB: 32 }), 模型({ 上下文输入: 8192 }), 一键()).上下文长度,
    8192
  )
  assert.equal(生成运行时计划(硬件(), 模型(), 一键({ 上下文档: '64k' })).上下文长度, 32768)
})

test('性能模式调整线程、批大小、KV 与 FlashAttention', () => {
  const 省内存 = 生成运行时计划(硬件(), 模型(), 一键({ 性能模式: '省内存' }))
  assert.equal(省内存.线程数, 4)
  assert.equal(省内存.批大小, 128)
  assert.equal(省内存.KV缓存, 'q4_0')
  assert.equal(省内存.FlashAttention, false)

  const 极速 = 生成运行时计划(硬件(), 模型(), 一键({ 性能模式: '极速' }))
  assert.equal(极速.批大小, 1024)
  assert.equal(极速.KV缓存, 'q8_0')
  assert.equal(极速.并行槽, 2)
})

test('CPU 后端不分配 GPU 层，显卡后端按显存分配', () => {
  const 无卡 = 生成运行时计划(硬件({ 计算后端: 'CPU', 可用显存GB: 0 }), 模型(), 一键())
  assert.equal(无卡.GPU层数, 0)
  assert.equal(无卡.后端, 'CPU')

  const 有卡 = 生成运行时计划(硬件(), 模型(), 一键())
  assert.ok(有卡.GPU层数 > 0)
  assert.ok(有卡.GPU层数 <= 32)
  assert.equal(有卡.后端, 'Vulkan')
})

test('运行时档案作为上限覆盖自动规划', () => {
  const 档案: 中枢运行时档案 = {
    id: '档案_1',
    名称: '手动档案',
    后端: 'CPU',
    上下文长度: 8192,
    GPU层数: 4,
    线程数: 6,
    批大小: 256,
    KV缓存: 'f16',
    FlashAttention: true,
    内存映射: false,
    并行槽: 2,
    端口: 18080,
    常驻: false,
    附加参数: '--no-warmup'
  }
  const 计划 = 生成运行时计划(硬件(), 模型(), 一键({ 上下文档: '32k' }), 档案)
  assert.equal(计划.id, '档案_1')
  assert.equal(计划.名称, '手动档案')
  assert.equal(计划.上下文长度, 8192)
  assert.equal(计划.后端, 'CPU')
  assert.equal(计划.GPU层数, 4)
  assert.equal(计划.线程数, 6)
  assert.equal(计划.批大小, 256)
  assert.equal(计划.KV缓存, 'f16')
  assert.equal(计划.FlashAttention, true)
  assert.equal(计划.内存映射, false)
  assert.equal(计划.并行槽, 2)
  assert.equal(计划.端口, 18080)
  assert.equal(计划.附加参数, '--no-warmup')
  assert.equal(计划.常驻, true)
})

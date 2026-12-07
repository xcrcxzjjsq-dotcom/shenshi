/**
 * 统一模型中枢契约。
 *
 * 设计要点：取消「运行模式 / 生效运行器 / 模型来源」三套并行概念，
 * 只保留一条模型注册表。每个模型要么是云端供应商下的接口模型，
 * 要么是本机文件/本地服务上的模型；对话、标题、视觉、嵌入
 * 都从同一张表按用途路由。
 */

/** 供应商协议：决定发现模型、鉴权与启动方式 */
export type 中枢供应商协议 = 'openai' | 'ollama' | 'llama-server' | 'lmstudio' | 'custom'

/** 模型来源只用于界面分组与本地运行时判断，不再参与路由决策 */
export type 中枢模型来源 = '云端' | '本地'

/** 任务级路由用途 */
export type 中枢用途 = '通用' | '标题' | '视觉' | '嵌入' | '重排'

/** 供应商 /models 也返回图像、嵌入等非聊天端点，不能把它们导入成通用对话模型 */
export function 是对话模型标识(模型标识: string): boolean {
  const 标识 = String(模型标识 || '').trim()
  if (!标识) return false
  return !/(?:embedding|rerank|image|audio|speech|transcrib|moderation|(?:^|[-_/])asr(?:[-_.]|$)|(?:^|[-_/])tts(?:[-_.]|$))/i.test(标识)
}

/** 按本机硬件给出的适配结论 */
type 中枢适配 = '推荐' | '可运行' | '吃力' | '不建议' | '未知'

/** 健康检测结论 */
type 中枢健康 = '未检测' | '正常' | '异常'

/** 一键设置的性能档位 */
type 中枢性能模式 = '省内存' | '均衡' | '极速' | '高质量'

/** 一键设置的上下文档位 */
type 中枢上下文档 = '自动' | '8k' | '16k' | '32k' | '64k'

/** 本地运行时后端 */
type 中枢本地后端 = '自动' | 'CUDA' | 'Vulkan' | 'CPU'

/** 本地运行时状态 */
type 中枢运行时状态 = '未启动' | '启动中' | '运行中' | '错误'

/** 一个供应商实体；同一供应商下的模型共享凭据与接口配置 */
export interface 中枢供应商 {
  id: string
  名称: string
  协议: 中枢供应商协议
  baseUrl: string
  /** 供应商预设名，仅界面展示与回填默认值 */
  预设: string
  /** 供应商级自定义请求头 JSON 文本 */
  请求头: string
  /** 聊天路径；留空按协议推断 */
  模型路径: string
  /** 模型列表路径；留空按协议推断 */
  列表路径: string
  启用: boolean
  凭据数: number
  当前凭据id: string
  模型数: number
  创建时间: number
  更新时间: number
}

/** 供应商下的一条独立凭据；密钥明文永不出主进程 */
export interface 中枢凭据 {
  id: string
  供应商id: string
  名称: string
  掩码: string
  启用: boolean
  当前: boolean
  创建时间: number
}

/** 新增/切换凭据输入 */
export interface 中枢凭据输入 {
  /** 二选一定位供应商 */
  供应商id?: string
  baseUrl?: string
  名称: string
  apiKey: string
  设为当前?: boolean
}

/** 一条模型；云端与本地共用同一结构 */
export interface 中枢模型 {
  id: string
  供应商id: string
  供应商名称: string
  名称: string
  /** 发给接口的模型标识；本地为 llama-server / Ollama 的模型名 */
  模型标识: string
  来源: 中枢模型来源
  用途: 中枢用途
  启用: boolean
  工具调用: boolean
  图片输入: boolean
  推理模式: boolean
  /** 接口是否支持 JSON 输出；网关能力表直接使用，不再按用途推断 */
  支持JSON: boolean
  /** 接口是否支持流式输出；网关能力表直接使用 */
  支持流式: boolean
  上下文输入: number
  上下文输出: number
  /** 参数规模（B），本地按文件估算，云端未知为 0 */
  参数量: number
  量化: string
  架构: string
  /** 本地权重文件绝对路径；云端为空 */
  本地文件: string
  /** mmproj 投影文件；视觉模型用 */
  投影文件: string
  本地目录: string
  /** 绑定的运行时档案 id；为空时按一键设置自动规划 */
  运行时id: string
  健康: 中枢健康
  延迟ms: number
  最后检测: number
  最后使用: number
  适配: 中枢适配
  适配说明: string
  今日tokens: number
  今日请求: number
  /** 展示用接口名，例如 ark.cn-beijing.volces.com */
  接口名: string
  凭据掩码: string
  /** 本地文件是否仍然存在 */
  文件存在: boolean
  创建时间: number
  更新时间: number
}

/** 本机硬件画像 */
export interface 中枢硬件 {
  平台: string
  CPU型号: string
  物理核心: number
  逻辑核心: number
  内存GB: number
  可用内存GB: number
  显卡名称: string
  显存GB: number
  可用显存GB: number
  计算后端: 'CUDA' | 'Vulkan' | 'Metal' | 'CPU' | '未知'
  磁盘剩余GB: number
  /** 硬件指纹，用于缓存运行计划 */
  指纹: string
}

/** 一键设置：只暴露三个主开关 */
export interface 中枢一键设置 {
  性能模式: 中枢性能模式
  上下文档: 中枢上下文档
  常驻: boolean
}

/** 运行时档案：由规划器生成，也可在高级里手改 */
export interface 中枢运行时档案 {
  id: string
  名称: string
  后端: 中枢本地后端
  上下文长度: number
  GPU层数: number
  线程数: number
  批大小: number
  KV缓存: 'f16' | 'q8_0' | 'q4_0'
  FlashAttention: boolean
  内存映射: boolean
  并行槽: number
  端口: number
  常驻: boolean
  附加参数: string
}

/** 本地 llama-server 的真实运行快照 */
export interface 中枢本地运行时 {
  状态: 中枢运行时状态
  模型id: string
  模型名称: string
  端口: number
  后端: string
  上下文长度: number
  GPU层数: number
  线程数: number
  KV缓存: string
  FlashAttention: boolean
  并行槽: number
  进程pid: number
  驻留秒数: number
  内存字节: number
  最近吞吐: number
  日志路径: string
  可执行: string
  错误: string
}

/** 中枢总览 */
export interface 中枢概览 {
  当前模型id: string
  当前模型: 中枢模型 | null
  /** 主模型失败且尚未产出内容时，按顺序自动切换的模型 */
  回退模型ids: string[]
  模型列表: 中枢模型[]
  供应商列表: 中枢供应商[]
  本地运行时: 中枢本地运行时
  硬件: 中枢硬件
  一键设置: 中枢一键设置
}

/** 自动发现到的候选模型 */
export interface 中枢发现候选 {
  id: string
  来源: 'Ollama' | 'LM Studio' | 'OpenAI 兼容' | '本地文件'
  名称: string
  模型标识: string
  baseUrl: string
  协议: 中枢供应商协议
  上下文: number
  大小GB: number
  已在库: boolean
  说明: string
}

/** 导入本地 GGUF 的输入 */
export interface 中枢本地导入输入 {
  文件路径: string
  名称?: string
  设为当前?: boolean
  /** 是否把文件复制进中枢模型目录；默认 false 只登记路径 */
  复制到仓库?: boolean
}

/** 保存模型的输入；id 为空时新建 */
export interface 中枢模型保存输入 {
  id?: string
  供应商id?: string
  名称: string
  模型标识: string
  来源?: 中枢模型来源
  用途?: 中枢用途
  启用?: boolean
  工具调用?: boolean
  图片输入?: boolean
  推理模式?: boolean
  支持JSON?: boolean
  支持流式?: boolean
  上下文输入?: number
  上下文输出?: number
  本地文件?: string
  投影文件?: string
  本地目录?: string
  运行时id?: string
}

/** 新建/更新供应商 */
export interface 中枢供应商保存输入 {
  id?: string
  名称: string
  协议: 中枢供应商协议
  baseUrl: string
  请求头?: string
  模型路径?: string
  列表路径?: string
  启用?: boolean
  /** 首次保存时可一并写入凭据 */
  apiKey?: string
  凭据名称?: string
  预设?: string
}

/** 一键体检结果 */
export interface 中枢诊断 {
  时间: number
  硬件: 中枢硬件
  一键设置: 中枢一键设置
  本地运行时: 中枢本地运行时
  模型总数: number
  可用模型: number
  问题: string[]
  建议: string[]
}

/** 通用操作结果 */
export interface 中枢操作结果 {
  ok: boolean
  message: string
  /** 需要刷新界面时带上最新总览 */
  概览?: 中枢概览
}

/** 单次模型连通性/延迟检测结果 */
export interface 中枢探测结果 {
  ok: boolean
  message: string
  延迟ms: number
  上下文输入: number
  /** 供应商 /models 返回的模型标识（发现时用） */
  models: string[]
}

/** 中枢自动发现结果：并行探测本机 Ollama、LM Studio、已配置供应商 */
export interface 中枢发现结果 {
  候选: 中枢发现候选[]
  提示: string[]
}

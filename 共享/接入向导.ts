/**
 * 模型接入向导：把“检测硬件 → 发现云端/本地模型 → 生成并应用运行参数”做成同一条链路。
 *
 * 这里只放跨进程数据契约；真正的探测、规划和落库都在主进程里完成，
 * 界面拿到的每个数字都必须来自真实探测或已保存配置，不做速度/容量猜测。
 */

import type { 推理计划, 推理后端名, 推理硬件档案 } from './推理'
import type { 本地实测结果 } from './类型'

export type 接入运行器 = '内置GGUF' | 'llama.cpp' | 'Ollama' | 'LM Studio' | 'openai'

export interface 接入连接结果 {
  ok: boolean
  message: string
  model?: string
}

export type 接入类型 = '本地' | '云端'

export interface 接入硬件摘要 {
  CPU: string
  物理核心: number
  逻辑核心: number
  内存GB: number
  可用内存GB: number
  显卡: 推理硬件档案['显卡']
  显存GB: number
  可用显存GB: number
  CUDA: boolean
  Vulkan: boolean
  llamaCpp构建: string
}

export type 接入环境状态 = '就绪' | '缺少' | '不适用' | '需准备'

export interface 接入环境项 {
  键: string
  名称: string
  状态: 接入环境状态
  详情: string
  建议: string
}

export interface 接入环境 {
  /** 当前硬件是否已经能跑本地模型 */
  就绪: boolean
  /** 按硬件与模型推荐的运行器 */
  推荐后端: 推理后端名
  后端说明: string
  检查: 接入环境项[]
  内置运行时: boolean
  llama可执行: string
  CUDA可用: boolean
  Vulkan可用: boolean
  编译工具: {
    cmake: boolean
    nvcc: boolean
    编译器: boolean
    git: boolean
  }
  /** 找到 llama.cpp 源码时给出的源码目录；没有则为空 */
  源码目录: string
}

export interface 接入云端候选 {
  id: string
  名称: string
  服务商: string
  baseUrl: string
  model: string
  来源: '已配置' | '环境变量' | '手动填写'
  密钥来源: string
  环境变量: string
  状态: '已配置' | '测试失败' | '未测试'
  最后测试消息: string
  说明: string
}

export interface 接入本地候选 {
  文件路径: string
  名称: string
  大小GB: number
  量化: string
  架构: string
  参数规模: string
  来源: string
  已登记: boolean
  模型库id: string
  推荐: boolean
  评分: number
  推荐理由: string
  预计后端: 推理后端名
  预计GPU层数: number
  预计上下文: number
  风险: 推理计划['风险']
}

export interface 接入最近配置 {
  时间: number
  类型: 接入类型
  名称: string
  模型: string
  运行器: 接入运行器
  后端: 接入运行器
  参数?: {
    GPU层数: number
    上下文长度: number
    线程数: number
    KV缓存: string
    并行槽: number
  }
  硬件?: string
  消息: string
}

export interface 接入向导快照 {
  时间: number
  硬件: 接入硬件摘要
  环境: 接入环境
  云端候选: 接入云端候选[]
  本地候选: 接入本地候选[]
  推荐本地路径: string
  推荐云端id: string
  最近配置: 接入最近配置 | null
  当前: {
    模型名称: string
    运行器: 接入运行器
    运行模式: string
    本地路径: string
    预加载驻留: boolean
    自动保活: boolean
  }
}

export interface 接入方案输入 {
  类型: 接入类型
  /** 本地模型：主权重绝对路径 */
  本地文件?: string
  名称?: string
  模型库id?: string
  /** 云端模型参数 */
  baseUrl?: string
  model?: string
  apiKey?: string
  apiKeyEnv?: string
  服务商?: string
  用途?: string
}

export interface 接入方案 {
  类型: 接入类型
  名称: string
  运行器: 接入运行器
  后端: 接入运行器
  来源: string
  硬件: 接入硬件摘要
  环境: 接入环境
  本地文件: string
  本地目录: string
  模型库id: string
  云端: {
    baseUrl: string
    model: string
    服务商: string
    协议: 'OpenAI 兼容' | 'Anthropic 原生' | 'Gemini 原生' | '未知'
    协议可直连: boolean
    modelPath: string
    modelsPath: string
    密钥来源: string
    说明: string
  } | null
  计划: 推理计划 | null
  参数: {
    GPU层数: number
    上下文长度: number
    线程数: number
    批大小: number
    KV缓存: string
    并行槽: number
    FlashAttention: boolean
  }
  预加载建议: boolean
  自动保活建议: boolean
  风险: 推理计划['风险']
  说明: string[]
  测试建议: string
}

export interface 接入应用输入 extends 接入方案输入 {
  设为当前: boolean
  预加载: boolean
  自动保活: boolean
  环境准备: boolean
}

export interface 接入应用结果 {
  ok: boolean
  message: string
  方案?: 接入方案
  快照: 接入向导快照
  连接?: 接入连接结果
  本地实测?: 本地实测结果
}

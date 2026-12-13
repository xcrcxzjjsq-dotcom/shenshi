/**
 * 推理后端层：本机硬件 → 模型档案 → 运行参数 → 后端引擎 → 兼容接口 / MCP / CDP。
 *
 * 这一层只做「本机能跑什么、该怎么跑、跑起来怎么接」，不承担对话编排；
 * 对话仍走 主进程/模型/客户端 的流式对话，避免出现第二套生成逻辑。
 */

type 推理后端名 = '内置GGUF' | 'llama.cpp' | 'Ollama' | 'LM Studio'

interface 显卡信息 {
  序号: number
  名称: string
  显存GB: number
  已用显存GB: number
  可用显存GB: number
  驱动版本: string
  计算后端: 'CUDA' | 'Vulkan' | 'Metal' | '未知'
}

interface 后端安装信息 {
  名称: 推理后端名
  已安装: boolean
  可执行: string
  端口: number
  运行中: boolean
  已加载模型: string[]
  版本: string
  说明: string
}

interface 推理硬件档案 {
  平台: string
  CPU型号: string
  物理核心: number
  逻辑核心: number
  内存GB: number
  可用内存GB: number
  显卡: 显卡信息[]
  显存合计GB: number
  可用显存合计GB: number
  磁盘剩余GB: number
  后端: 后端安装信息[]
  生态: {
    有CUDA: boolean
    有Vulkan: boolean
    llamaCpp构建: string
  }
  警告: string[]
  建议: string[]
  探测时间: number
}

export interface 模型档案 {
  路径: string
  文件名: string
  大小GB: number
  架构: string
  层数: number
  注意力头: number
  注意力头KV: number
  隐藏维度: number
  训练上下文: number
  专家数: number
  是否MoE: boolean
  量化: string
  可解析: boolean
  说明: string[]
}

interface 推理参数 {
  GPU层数: number
  CPU专家层: number
  上下文长度: number
  线程数: number
  批大小: number
  并行槽: number
  KV缓存: 'f16' | 'q8_0' | 'q4_0'
  FlashAttention: boolean
  端口: number
  附加参数: string
}

interface 推理预估 {
  权重GB: number
  KV每千tokenGB: number
  显存占用GB: number
  内存占用GB: number
  显存余量GB: number
  上下文可容纳: number
  说明: string[]
}

export interface 推理计划 {
  后端: 推理后端名
  模型路径: string
  模型: 模型档案
  硬件: 推理硬件档案
  参数: 推理参数
  预估: 推理预估
  风险: '安全' | '紧张' | '溢出'
  风险说明: string
  备选: Array<{ 标签: string; 参数: 推理参数; 说明: string }>
  模式: '自动' | '手动'
  生成时间: number
}

export interface 推理后端状态 {
  后端: 推理后端名
  运行中: boolean
  端口: number
  模型: string
  上下文长度: number
  GPU层数: number
  CPU专家层: number
  KV缓存: string
  并行槽: number
  线程数: number
  驻留秒数: number
  错误: string
  日志: string[]
}

export interface 并发统计 {
  并发上限: number
  进行中: number
  排队中: number
  累计完成: number
  累计失败: number
  累计取消: number
  首token毫秒P50: number
  首token毫秒P95: number
  平均输出速率: number
}

export interface 兼容服务状态 {
  运行中: boolean
  端口: number
  地址: string
  需要令牌: boolean
  /** 兼容接口当前使用的访问令牌；只在本机设置页展示，用于外部程序接入 */
  令牌: string
  接口: string[]
  错误: string
  统计: 并发统计
}

export interface MCP服务器条目 {
  名称: string
  传输: 'stdio' | 'http'
  命令: string
  参数: string[]
  地址: string
  环境变量: Record<string, string>
  /** HTTP 传输的附加请求头；stdio 条目忽略 */
  请求头?: Record<string, string>
  /** stdio 是否允许访问互联网；默认 false，由用户逐条显式开启 */
  允许互联网?: boolean
  启用: boolean
}

export interface MCP工具条目 {
  服务器: string
  名称: string
  原始名称: string
  描述: string
  参数结构: Record<string, unknown>
}

export interface MCP连接状态 {
  服务器: string
  已连接: boolean
  工具数: number
  错误: string
  提示?: string
}

export interface MCP状态 {
  已连接: MCP连接状态[]
  工具: MCP工具条目[]
  最近错误: string
}

export type MCP日志级别 = '信息' | '成功' | '失败'

/** 一次 MCP 重载或工具调用的连接日志；不记录工具参数 */
export interface MCP连接日志项 {
  时间: number
  服务器: string
  传输: 'stdio' | 'http' | ''
  事件: string
  级别: MCP日志级别
  消息: string
  耗时ms: number
}

interface CDP页面 {
  序号: number
  标题: string
  地址: string
  已选中: boolean
}

export interface CDP状态 {
  已连接: boolean
  端口: number
  浏览器: string
  页面: CDP页面[]
  最近错误: string
}

export interface 多智能体步骤 {
  角色: '规划' | '实现' | '审查'
  标题: string
  正文: string
  状态: '完成' | '失败'
  毫秒: number
}

export interface 推理快照 {
  硬件: 推理硬件档案
  计划: 推理计划 | null
  后端状态: 推理后端状态
  服务: 兼容服务状态
  MCP: MCP状态
  CDP: CDP状态
  设置: {
    自动调优: boolean
    当前后端: 推理后端名
    服务端口: number
    并发上限: number
  }
}

export interface 推理操作结果 {
  成功: boolean
  消息: string
  计划?: 推理计划
  快照?: 推理快照
}

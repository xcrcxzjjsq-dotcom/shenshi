/** 共享类型 · 事件与用量（从 共享/类型.ts 拆出，保持原声明顺序） */

import type { 会话, 消息 } from './对话与任务视图'
import type { 发送请求, 用量快照 } from './进化与发布'
import type { 专家团编排 } from './专家与连接器'

export type 聊天事件 =
  | { type: '开始'; conversationId: string; messageId: string }
  /** 用户消息已落库；所有窗口据此追加或替换本地占位，保证多窗口立即一致 */
  | { type: '用户消息'; conversationId: string; 消息: 消息 }
  | { type: '增量'; conversationId: string; messageId: string; text: string }
  | { type: '思考'; conversationId: string; messageId: string; text: string }
  | { type: '状态'; conversationId: string; text: string }
  /** 本轮推理编排的可见说明：路由、上下文折叠、缓存命中、追问理解、级联与工具 */
  | {
      type: '推理'
      conversationId: string
      标签: '路由' | '折叠' | '缓存' | '理解' | '级联' | '工具' | '思考'
      说明: string
      /** 可选结构化详情，例如“选中模型 · 置信度” */
      详情?: string
    }
  | { type: '用量'; conversationId: string; messageId: string; 本轮: 用量快照 }
  | {
      type: '工具开始'
      conversationId: string
      callId: string
      tool: string
      args: string
    }
  | {
      type: '工具结束'
      conversationId: string
      callId: string
      tool: string
      ok: boolean
      result: string
    }
  | { type: '阶段完成'; conversationId: string; messageId: string; content: string }
  /** 专家团预审进度：成员各给意见，团长最后汇总；界面据此显示团队视图 */
  | {
      type: '专家团'
      conversationId: string
      阶段: '开始' | '成员' | '团长' | '完成' | '失败'
      团队: string
      编排?: 专家团编排
      成员?: string
      角色?: '成员' | '替补' | '团长'
      成功?: boolean
      摘要?: string
      耗时ms?: number
      说明?: string
    }
  | { type: '排队取消'; conversationId: string; message: string }
  | { type: '完成'; conversationId: string; messageId: string; content: string }
  | {
      type: '错误'
      conversationId: string
      message: string
      /** 限流 / 网络 / 停止 / 其他；界面据此显示不同的重试提示 */
      code?: '限流' | '网络' | '停止' | '其他'
      /** 是否值得用“重新生成”再试 */
      retryable?: boolean
      /** 出错前已经生成并落库的部分正文 */
      partial?: boolean
    }
  | {
      /** 模型通过 ask_user_question 工具发起的结构化提问 */
      type: '结构化提问'
      conversationId: string
      id: string
      question: string
      options: string[]
      allow_custom: boolean
      multiple: boolean
      default_text?: string
    }

/** 自改造过程广播事件 */
export interface 自改造事件 {
  type: '开始' | '进度' | '完成' | '失败'
  message: string
  at: number
  /** 0–100 的整体进度；缺省表示这一步不分进度 */
  进度?: number
  /** 当前阶段名，例如“汇总素材”“请求模型”“应用改动” */
  阶段?: string
}

/** 更新检查结果 */
export interface 更新检查结果 {
  ok: boolean
  hasUpdate: boolean
  currentVersion: string
  remoteVersion: string
  notes: string
  message: string
}

/** 通用操作结果 */
export interface 操作结果 {
  ok: boolean
  message: string
}

/** 发送请求的落点：直接开跑，或进入全局对话队列 */
export interface 发送结果 extends 操作结果 {
  状态?: '运行' | '排队'
  /** 1 表示队首；只有状态为排队时返回 */
  排队位?: number
  运行中?: number
  并发上限?: number
  队列长度?: number
}

/** 全局对话队列条目；文本只保留摘要，不把整段提示词暴露给列表 */
export interface 对话队列条目 {
  conversationId: string
  文本: string
  入队时间: number
}

/** 全局对话队列状态；运行中只包含用户手动发起的会话任务 */
export interface 对话队列状态 {
  运行中: string[]
  排队: 对话队列条目[]
  并发上限: number
  排队上限: number
}

/** 启动时恢复重启前尚未启动的排队任务；运行中的任务不重放 */
export interface 对话队列恢复结果 extends 操作结果 {
  恢复数: number
  状态?: 对话队列状态
}

/** 撤回最后一轮提问的结果；恢复消息用于把原文和附件放回输入框 */
export interface 撤回结果 extends 操作结果 {
  已删除: number
  恢复消息?: 消息
}

/** 连接测试结果 */
export interface 连接测试结果 {
  ok: boolean
  message: string
  model?: string
}

/** 多模型并排对比中单个模型的回答 */
export interface 对比回答条目 {
  id: string
  名称: string
  model: string
  ok: boolean
  回答: string
  错误: string
  耗时ms: number
}

/** 供应商接口返回的单个模型；未返回的参数保持空/未知，不做猜测 */
export interface 供应商模型 {
  model: string
  名称: string
  上下文输入: number
  上下文输出: number
  工具调用: boolean | null
  图片输入: boolean | null
  推理模式: boolean | null
  参数来源: '接口' | '未知'
  归属: string
  创建时间: number
}

/** /models 拉取结果 */
export interface 模型列表结果 {
  ok: boolean
  message: string
  models: string[]
  /** 带供应商返回的可用参数；旧调用方可只读 models */
  条目?: 供应商模型[]
}

/** 从指定供应商读取 /models；baseUrl 已有模型时，apiKey 留空会复用该供应商已保存的 Key */
export interface 供应商拉取输入 {
  服务商?: string
  baseUrl: string
  apiKey?: string
  modelHeaders?: string
  modelsPath?: string
}

/** 一组模型用量的汇总 */
export interface 用量汇总 {
  请求: number
  成功: number
  失败: number
  已停止: number
  重试: number
  输入tokens: number
  输出tokens: number
  总tokens: number
  估算请求: number
}

/** 按模型拆分的用量 */
export interface 模型用量 extends 用量汇总 {
  模型: string
  接口: string
  最后使用: number
}

/** 按日拆分的用量 */
export interface 日用量 extends 用量汇总 {
  日期: string
}

/** 一条模型请求的用量记录 */
export interface 用量记录 {
  id: number
  时间: number
  模型: string
  接口: string
  会话id: string
  输入tokens: number
  输出tokens: number
  总tokens: number
  耗时ms: number
  重试: number
  状态: string
  估算: boolean
  错误: string
}

/** 额度使用情况；额度为 0 时百分比为 null（未设上限） */
export interface 额度状态 {
  每日token额度: number
  每月token额度: number
  每日请求额度: number
  提醒阈值: number
  今日token百分比: number | null
  本月token百分比: number | null
  今日请求百分比: number | null
}

/** 模型用量概览 */
export interface 当前模型实时 {
  模型: string
  今日输入tokens: number
  今日输出tokens: number
  今日总tokens: number
  今日请求: number
  最后使用: number
}

export interface 用量概览 {
  今日: 用量汇总
  本月: 用量汇总
  累计: 用量汇总
  按模型: 模型用量[]
  近7天: 日用量[]
  最近: 用量记录[]
  额度: 额度状态
  当前模型实时: 当前模型实时 | null
}

/** 供应商在响应头里返回的剩余额度；没有返回时为 null，不伪造 */
export interface 模型额度快照 {
  剩余tokens: number | null
  总tokens: number | null
  剩余请求: number | null
  总请求: number | null
  重置时间: number
  查询时间: number
  来源: string
}

/** 启动进度：主窗口先出，模型库同步与网关拉起在后台推进 */
export type 启动阶段 = '数据准备' | '界面创建' | '模型库同步' | '网关启动' | '就绪' | '部分失败'

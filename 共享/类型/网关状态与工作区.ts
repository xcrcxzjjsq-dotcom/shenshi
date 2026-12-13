/** 共享类型 · 网关状态与工作区（从 共享/类型.ts 拆出，保持原声明顺序） */

import type { 认知概览, 认知记忆, 认知阶段, 认知阶段记录 } from '../认知'
import type { 会话 } from './对话与任务视图'
import type { 启动阶段 } from './事件与用量'

export interface 启动状态 {
  阶段: 启动阶段
  说明: string
  错误: string
  更新时间: number
}

/** 神识 自有网关（Rust 内核 + Python 插件宿主）运行状态 */
export interface 自有网关状态 {
  运行中: boolean
  启动中: boolean
  地址: string
  进程ID: number
  版本: string
  错误: string
  配置路径: string
  数据目录: string
  /** 意外退出后是否还会自动重启（用户主动停止时为 false） */
  自动重启: boolean
  /** 已连续安排的重启次数；成功启动后归零 */
  重启次数: number
  /** 下一次自动重启的时间戳；0 表示没有排程 */
  下次重启: number
  /** 最近一次退出码或启动错误摘要 */
  最近退出: string
}

/** 神识 自有网关控制面返回的通用结构；各页面按业务字段读取 */
export interface 自有网关控制结果 {
  路径: string
  数据: unknown
}

/** 把模型库同步到网关后的结果（不含密钥） */
export interface 自有网关同步结果 {
  ok: boolean
  模型数: number
  路由: string[]
  错误: string
}

/** 预加载脚本暴露给渲染进程的完整接口 */
/** 认知驾驶舱的单任务投影；只放列表需要的摘要，避免把大片正文送进渲染进程 */
export interface 认知任务卡片 {
  id: string
  conversationId: string
  conversationTitle: string
  goal: string
  status: string
  startedAt: number
  endedAt: number
  complexity: '轻' | '标准' | '复杂'
  verification: { 通过: boolean; 分数: number; 说明: string } | null
  evidenceCount: number
  receiptCount: number
  memoryCount: number
  phases: 认知阶段记录[]
}

/** 认知驾驶舱：概览 + 最近任务 + 记忆库，前端一次请求完成首屏 */
export interface 认知驾驶舱 {
  概览: 认知概览
  最近任务: 认知任务卡片[]
  记忆: 认知记忆[]
  schema: { 版本: number; 证据表: boolean; 验证表: boolean; 记忆表: boolean }
}

/** 跨任务产物总览：工作台产物库使用，避免为了产物去逐条拉任务详情 */
export interface 任务产物总览项 {  id: string
  runId: string
  conversationId: string
  conversationTitle: string
  goal: string
  status: string
  kind: string
  path: string
  size: number
  createdAt: number
}

/** 文件内联预览结果：kind=图片/PDF 时带 dataUrl，kind=文本 时带 text */
export interface 文件预览结果 {
  成功: boolean
  类型: '图片' | '视频' | 'PDF' | '文本' | 'Word' | '表格' | '幻灯片' | '不支持'
  名称?: string
  大小?: number
  数据?: string
  文本?: string
  /** xlsx/xlsm 首个工作表的预览数据；行数/列数已截断 */
  表格?: string[][]
  工作表?: string
  /** pptx 每页可提取的文本；页数与正文字数已截断 */
  幻灯片?: Array<{ 页码: number; 文本: string }>
  说明?: string
}

/** 任务级工作目录设置结果 */
export interface 任务工作区结果 {
  ok: boolean
  目录: string
  message: string
}

/** 单个任务的执行模式：自动用工具办事，规划只出计划，问答不做工具调用 */
export type 任务执行模式 = '自动' | '规划' | '问答'

/** 产品模式：对话只回答，工作做通用任务，编码聚焦代码与终端。 */
export type 工作模式 = '对话' | '工作' | '编码'

export interface 任务模式结果 {
  ok: boolean
  模式: 任务执行模式
  message: string
}

export interface 任务工作模式结果 {
  ok: boolean
  模式: 工作模式
  执行模式: 任务执行模式
  message: string
}

/** 任务工作区文件：只返回展示所需元信息，不返回文件内容 */
export interface 任务工作区文件项 {
  相对路径: string
  名称: string
  目录: boolean
  大小: number
  修改时间: number
}

export interface 任务工作区文件结果 {
  ok: boolean
  目录: string
  文件: 任务工作区文件项[]
  截断: boolean
  message: string
}

/** 右侧工作空间的文件树节点：只列一层，展开时再取下一层 */
export interface 工作区树节点 {
  名称: string
  相对路径: string
  目录: boolean
  大小: number
  修改时间: number
  /** 目录里是否还有可见子项；文件恒为 false */
  有子项: boolean
}

export interface 工作区树结果 {
  ok: boolean
  根目录: string
  相对路径: string
  节点: 工作区树节点[]
  截断: boolean
  message: string
}

export interface 工作区条目结果 {
  ok: boolean
  路径: string
  相对路径: string
  目录: boolean
  message: string
}

/** 任务工作区终端会话的可观察状态，供终端页与后台进程列表使用 */
export interface 工作区终端会话 {
  id: string
  根目录: string
  程序: string
  启动时间: number
  忙碌: boolean
  当前命令: string
}

export interface 工作区终端输出事件 {
  id: string
  文本: string
}

/** 任务工作区的文件变更；前/后内容仅文本文件提供，二进制文件只记变化 */
export interface 任务变更文件 {
  相对路径: string
  类型: '新增' | '修改' | '删除'
  二进制: boolean
  前内容: string | null
  后内容: string | null
  前大小: number | null
  后大小: number | null
  前哈希: string | null
  后哈希: string | null
}

export interface 任务工作区变更结果 {
  ok: boolean
  目录: string
  变更: 任务变更文件[]
  统计: { 新增数: number; 修改数: number; 删除数: number }
  截断: boolean
  message: string
}

export interface 任务变更块结果 {
  ok: boolean
  已拒绝块: number
  message: string
}

/** 一次按块审阅的结果；只暴露可展示元数据，不把文件正文送进渲染进程。 */
export interface 任务变更审阅记录 {
  id: string
  相对路径: string
  保留块数: number
  已拒绝块: number[]
  应用时间: number
  已重做: boolean
  可重做: boolean
  文件已删除: boolean
}

export interface 任务变更重做结果 {
  ok: boolean
  已重做块: number
  message: string
}

export interface 任务回滚结果 {
  ok: boolean
  已恢复: number
  已删除: number
  跳过: number
  message: string
}

export interface 任务保存产物结果 {
  ok: boolean
  复制数: number
  跳过数: number
  目录: string
  message: string
}

/** 任务终态广播；系统通知被关闭时仍可用于界面内提示，但 systemNotification 为 false。 */
export interface 任务状态事件 {
  runId: string
  会话标题: string
  目标: string
  状态: string
  状态文案: string
  摘要: string
  分类: '信息' | '紧急'
  通知键: string
  时间: number
  系统通知: boolean
}

/* ------------------------------ 软件内核审计区 ------------------------------ */

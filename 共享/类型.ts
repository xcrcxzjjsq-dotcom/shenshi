/**
 * 共享类型定义：主进程与渲染进程共用，保证两端数据契约一致。
 */

export type 会话角色 = 'system' | 'user' | 'assistant' | 'tool'

import type {
  任务合同,
  任务预演,
  认知技能,
  认知评估结果,
  认知概览,
  认知技能运行结果,
  认知技能状态,
  认知教训,
  认知阶段,
  认知阶段状态,
  认知阶段记录,
  认知证据,
  认知证据类型,
  认知验证检查,
  认知验证结果,
  上下文收据,
  上下文收据段,
  认知记忆,
  认知记忆作用域,
  认知记忆类型,
  手动记忆输入
} from './认知'

export type {
  任务合同,
  任务预演,
  任务验收标准,
  任务预算,
  任务风险等级,
  任务自主等级,
  认知技能,
  认知技能步骤,
  认知技能状态,
  认知评估结果,
  认知评估检查项,
  认知概览,
  认知教训,
  认知技能运行结果,
  认知阶段,
  认知阶段状态,
  认知阶段记录,
  认知证据,
  认知证据类型,
  认知验证检查,
  认知验证结果,
  上下文收据,
  上下文收据段,
  认知记忆,
  认知记忆作用域,
  认知记忆类型,
  手动记忆输入
} from './认知'

import type {
  中枢概览,
  中枢供应商保存输入,
  中枢凭据输入,
  中枢模型保存输入,
  中枢本地导入输入,
  中枢发现结果,
  中枢操作结果,
  中枢探测结果,
  中枢诊断,
  中枢一键设置
} from './模型中枢'
import type { 巡检选项, 巡检结果 } from './巡检'

import type {
  推理快照,
  推理操作结果,
  推理计划,
  推理后端状态,
  兼容服务状态,
  MCP状态,
  MCP连接日志项,
  CDP状态,
  并发统计,
  多智能体步骤
} from './推理'
import type { 符号索引, 符号引用结果, 测试映射结果, 编码语义跳转结果 } from './符号图'
import type { 智能体事件, 智能体权限决策记录, 智能体检查点, 智能体调用树节点 } from './智能体'
import type { 交互解析结果 } from './交互协议'
import type { 跟进推荐结果, 推荐反馈输入, 推荐统计 } from './跟进推荐'
import type { 提示词增强结果 } from './提示词增强'

/** 模型返回的一次工具调用请求 */
export interface 工具调用请求 {
  id: string
  name: string
  arguments: string
}

/** 单个会话里允许 AI 使用的工具权限 */
export type AI权限 = '只读' | '标准' | '高权限'

/** 对话输入区里可组合引用的本地上下文 */
export type 对话上下文类型 = 'file' | 'folder' | 'gitCommit'
export interface 对话上下文条目 {
  id: string
  类型: 对话上下文类型
  名称: string
  /** 文件/文件夹为相对路径，Git 为完整提交哈希 */
  路径: string
  说明?: string
}

/**
 * AI 操作确认策略（四道门槛）：
 * - 始终：手动审批，每个写/删/执行类操作都先问；
 * - 按需：自动审批，不再弹窗，写删走影子提交、命令进沙箱，全量落账；
 * - 全部：完全访问，零弹窗零限制，但仍拦截 13 类绝对禁止操作；
 * - ROOT：不受任务权限限制，可执行任何操作，跳过绝对禁止清单，只记录不阻断。
 */
export type AI操作询问级别 = '始终' | '按需' | '全部' | 'ROOT'

/** 细粒度工具能力开关；总权限之外再按类别放行或关闭 */
export interface 工具权限开关 {
  /** 读取工作区、安装目录与文件搜索 */
  文件读取: boolean
  /** 新建、覆盖、追加、复制、移动与创建目录 */
  文件写入: boolean
  /** 删除文件 */
  文件删除: boolean
  /** 执行本机命令 */
  执行命令: boolean
  /** 搜索与抓取网页 */
  联网访问: boolean
  /** 桌面截屏、点击、输入和窗口操作 */
  桌面控制: boolean
  /** 列出、使用、创建技能 */
  技能管理: boolean
  /** 运行技能配套脚本 */
  技能脚本: boolean
  /** 创建源码快照、写源码、校验与回滚 */
  自我改造: boolean
  /** 创建子智能体副本、派发子任务并把改动合并回源码根 */
  子智能体: boolean
}

/** 默认能力开关：日常文件与联网可用，桌面接管、技能脚本等高风险能力默认关闭 */
export const 默认工具权限: 工具权限开关 = {
  文件读取: true,
  文件写入: true,
  文件删除: true,
  执行命令: true,
  联网访问: true,
  桌面控制: false,
  技能管理: true,
  技能脚本: false,
  自我改造: true,
  子智能体: true
}

/** 会话（左侧列表一项） */
export interface 会话 {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  pinned: number
  /** 最后一条用户/助手消息的一行预览，用于列表区分同名会话 */
  preview?: string
  /** 是否已归档（归档后默认不出现在主列表） */
  archived?: boolean
  /** 逗号分隔的标签，例如「工作,排期」 */
  tags?: string
  /** 本会话允许 AI 使用的工具范围，默认标准 */
  permission?: AI权限
  /** 所属项目 id；空串表示未归入任何项目 */
  项目id?: string
}

/** 项目：把若干对话归到一个工作分组里（Bionic 式侧栏「项目」） */
export interface 项目 {
  id: string
  name: string
  /** 可选强调色（令牌名），空串表示用默认蓝 */
  color?: string
  /** 工作区图标名，空串表示默认文件夹图标 */
  icon?: string
  /** 是否在创建时建立工作区索引（把文件夹文档切词入知识库） */
  indexOn?: boolean
  /** 项目工作文件夹，空串表示未指定 */
  folder?: string
  createdAt: number
  updatedAt: number
  /** 该项目下未归档对话数量，由主进程列表接口回填 */
  count?: number
}

/** 导出文件格式 */
export type 导出格式 = 'md' | 'docx' | 'pdf'

/** 单条消息 */
export interface 消息 {
  id: string
  conversationId: string
  role: 会话角色
  content: string
  reasoning: string | null
  toolCalls: 工具调用请求[] | null
  toolCallId: string | null
  toolName: string | null
  /** 用户消息携带的附件，用于重新生成和编辑重发时还原 */
  attachments?: 附件内容[]
  /** 助手回答引用的知识库来源（本轮检索命中，供回溯跳转） */
  sources?: 知识来源[]
  createdAt: number
}

/** 待办提醒条目 */
export interface 提醒条目 {
  id: number
  title: string
  note: string
  dueAt: number
  done: number
  createdAt: number
  notified: number
}

/** 任务计划中的一步：状态由模型维护，验收标准用来判断是否真的完成 */
export interface 任务计划项 {
  步骤: string
  状态: 'pending' | 'in_progress' | 'completed' | 'failed'
  验收?: string
}

export interface 任务步骤记录 {
  id: string
  runId: string
  seq: number
  title: string
  tool: string
  status: string
  input: string
  result: string
  error: string
  attempt: number
  startedAt: number
  endedAt: number
}

export interface 任务产物记录 {
  id: string
  runId: string
  stepId: string
  kind: string
  path: string
  size: number
  createdAt: number
}

export interface 任务运行记录 {
  id: string
  conversationId: string
  conversationTitle: string
  goal: string
  status: string
  plan: 任务计划项[]
  summary: string
  model: string
  /** 任务来源：对话 / 技能 / 定时 / 系统 */
  source: string
  /** 任务由哪个编排定义触发；普通对话为空 */
  orchestrationId: string
  /** 执行前冻结的成功标准与边界 */
  contract?: 任务合同 | null
  /** 执行前对影响范围、成本与风险的预演 */
  preflight?: 任务预演 | null
  startedAt: number
  endedAt: number
  stepsCount: number
  failedSteps: number
  artifactsCount: number
  steps?: 任务步骤记录[]
  artifacts?: 任务产物记录[]
  /** Agent Kernel 账本：每一次授权、事件和最近检查点，供任务详情审计与恢复 */
  permissions?: 智能体权限决策记录[]
  agentEvents?: 智能体事件[]
  checkpoint?: 智能体检查点 | null
  /** 认知 OS：最近一次验证、证据链、上下文收据、阶段轨迹与命中记忆 */
  verification?: 认知验证结果 | null
  evidence?: 认知证据[]
  contextReceipts?: 上下文收据[]
  memories?: 认知记忆[]
  phases?: 认知阶段记录[]
}

export interface 任务统计 {
  total: number
  success: number
  failed: number
  stopped: number
  running: number
  successRate: number
  avgDurationMs: number
}

export interface 工具卡片 {
  名称: string
  显示名: string
  说明: string
  风险: '只读' | '写入' | '高风险'
  能力: string
  分类: string
  可自动执行: boolean
  已启用: boolean
}

export interface 任务模板 {
  id: string
  标题: string
  说明: string
  提示词: string
  标签: string[]
  建议权限: '只读' | '标准' | '高权限'
  工具: string[]
}

/** 任务域任务：侧栏「任务域」里的训练悬赏，按计划自动发布 */
export type 任务域任务状态 = '待发布' | '已发布' | '已领取' | '已完成'

export interface 任务域任务 {
  id: string
  标题: string
  说明: string
  提示词: string
  标签: string[]
  难度: '入门' | '进阶' | '高阶'
  /** 这单主要训练哪一类能力，例如 推理 / 工具 / 编排 */
  方向: string
  预计分钟: number
  状态: 任务域任务状态
  计划发布: number
  发布时间: number
  领取时间: number
  会话id: string
  /** 来自情报流水线的任务会带上情报 id，便于回溯来源 */
  来源?: string
  创建时间: number
}

/** 任务域情报：从网络收集、经模型提炼后转成训练任务的素材 */
export type 任务域情报状态 = '新' | '已用' | '忽略'

export interface 任务域情报 {
  id: string
  标题: string
  摘要: string
  来源: string
  链接: string
  标签: string[]
  分数: number
  状态: 任务域情报状态
  采集时间: number
  引用任务数: number
}

export interface 任务域情报概览 {
  列表: 任务域情报[]
  最后采集: number
  最后状态: '成功' | '失败' | '进行中' | ''
  最后说明: string
  采集次数: number
  生成任务数: number
  自动采集: boolean
  需要联网: boolean
}

/** 定时任务：独立后台执行器，到点由一个无窗口进程跑完再退出 */
export type 定时重复 = '一次' | '每天' | '每周' | '每月'
export type 定时能力 = '对话' | '只读' | '标准' | '高权限'
export type 定时运行状态 = '未运行' | '运行中' | '成功' | '失败'

/** 定时任务的单次运行记录；用于详情、失败定位与重跑入口 */
export interface 定时运行记录 {
  id: string
  任务id: string
  时间: number
  状态: '成功' | '失败'
  来源: '手动' | '自动'
  耗时毫秒: number
  摘要: string
  会话id: string
}

export interface 定时任务 {
  id: string
  标题: string
  提示词: string
  重复: 定时重复
  /** 每天/每周/每月 的本地时间，HH:mm */
  时间: string
  /** 每周：1=周一 … 7=周日；其它重复忽略 */
  星期: number
  /** 每月：1–31；其它重复忽略 */
  日期: number
  /** 一次：绝对时间戳；其它重复忽略 */
  一次时间: number
  能力: 定时能力
  /** 该任务自己的四档门槛；空字符串表示跟随全局设置 */
  权限档: AI操作询问级别 | ''
  启用: boolean
  下次运行: number
  上次运行: number
  上次状态: 定时运行状态
  上次结果: string
  会话id: string
  运行次数: number
  失败次数: number
  创建时间: number
}

export interface 定时概览 {
  列表: 定时任务[]
  后台执行器: {
    支持: boolean
    已就绪: boolean
    说明: string
    /** 轻量常驻进程是否在跑；readonly 观测字段，旧调用方可忽略 */
    运行中?: boolean
    进程号?: number
    日志路径?: string
    最后活动?: number
    日志尾部?: string[]
  }
  调度?: 定时调度观测
  任务观测?: {
    总数: number
    启用: number
    到期: number
    最近下次: number
    最近下次标题: string
  }
}

/** 前台定时调度器的内存快照；进程重启后归零，只用于观测，不落库 */
export interface 定时调度观测 {
  已启动: boolean
  运行中: boolean
  扫描次数: number
  最近扫描: number
  下次扫描: number
  最近错误: string
  最近任务: string
  最近结果: string
  最近到期数: number
}

/** 沙箱最近一次命令的摘要；命令文本截断到 300 字 */
export interface 沙箱最近运行 {
  时间: number
  命令: string
  工作目录: string
  退出码: number | null
  超时: boolean
  耗时毫秒: number
  启动失败: string
  输出字节: number
}

/** 沙箱逐步操作日志：每次命令都留一条摘要，不再只保留最后一条 */
export interface 沙箱操作记录 {
  id: string
  时间: number
  命令: string
  工作目录: string
  退出码: number | null
  超时: boolean
  耗时毫秒: number
  启动失败: string
  输出字节: number
  输出摘要: string
}

/** 沙箱运行环境快照：设置项 + 启动器/运行时目录 + 最近一次命令 */
export interface 沙箱可观测 {
  平台: string
  操作系统沙箱: boolean
  命令超时毫秒: number
  最大输出字节: number
  AppContainer: string
  启动器路径: string
  启动器已就绪: boolean
  运行时目录: string
  最近运行: 沙箱最近运行 | null
  最近操作: 沙箱操作记录[]
}

/** 本地语音转写组件的真实安装状态 */
export interface 语音转写状态 {
  二进制已就绪: boolean
  模型已就绪: boolean
  模型档位: 'tiny' | 'base' | 'small' | 'medium' | 'large'
  模型路径: string
  模型字节: number
  运行时: string
  安装中: boolean
  进度: number
  说明: string
}

/** 本机语音合成的真实状态 */
export interface 语音合成状态 {
  可用: boolean
  引擎: string
  音色: string[]
  默认音色: string
  说明: string
}

/** 一次朗读返回的临时 WAV；音频只在本次调用内有效 */
export interface 语音合成结果 {
  ok: boolean
  message: string
  音频?: string
  /** file:// 地址；渲染层优先用它播放，避免 file:// 页面拒绝 data:/blob: 媒体 */
  音频地址?: string
  mimeType?: string
  音色?: string
  字节?: number
  引擎?: string
}

/** 可自定义的系统级快捷键；Electron accelerator 语法 */
export interface 快捷键设置 {
  主窗口: string
  语音输入: string
  打开设置: string
  快速提问: string
}

export interface 快捷键注册项 {
  名称: keyof 快捷键设置
  键: string
  成功: boolean
  错误: string
}


export interface 工具评测结果 {
  id: string
  用例: string
  提示词: string
  期望: string
  实际: string
  正确: boolean
  耗时: number
  错误: string
  时间: number
}

/** 文件夹索引进度：只在主进程回调里用，界面按阶段显示 */
export interface 索引进度 {
  阶段: '扫描完成' | '解析中' | '生成向量' | '完成'
  已处理: number
  总数: number
  当前: string
}

/** 市场条目安装进度：键为「市场id_条目id」，百分比 0-100，阶段用于界面状态文案 */
export interface 市场安装进度 {
  键: string
  百分比: number
  阶段: string
  说明?: string
}

/** 文件夹索引结果 */
export interface 索引结果 {
  根: string
  扫描: number
  入库: number
  /** 内容哈希未变化、直接跳过的文档数 */
  未变?: number
  跳过: Array<{ 路径: string; 原因: string }>
  块数: number
  截断: boolean
}

/** 知识库文档摘要 */
export interface 知识文档摘要 {  title: string
  source: string
  collection: string
  块数: number
  字数: number
  /** 文档级摘要；旧库未生成时为空 */
  摘要?: string
  /** 摘要来源：模型生成或抽取式兜底 */
  摘要来源?: '模型' | '抽取' | ''
  /** 标签 JSON 解析后的数组 */
  标签?: string[]
  /** markdown / pdf / docx / xlsx / code / text / other */
  文档类型?: string
  页数?: number
  导入时间?: number
  文件大小?: number
}

/** 知识库集合摘要 */
export interface 知识集合摘要 {
  name: string
  文档数: number
  块数: number
}

/** 知识片段命中的检索通道 */
export interface 知识命中通道 {
  语义: boolean
  FTS: boolean
  概念: boolean
  字面: boolean
}

/** 各检索通道的原始分 */
export interface 知识通道分 {
  语义: number
  FTS: number
  概念: number
  字面: number
}

/** 知识库检索片段 */
export interface 知识片段 {
  id: number
  title: string
  source: string
  content: string
  score: number
  /** 本地知识库 / 联网搜索 / MCP；当前本地检索固定为「本地知识库」 */
  来源类型?: '本地知识库' | '联网搜索' | 'MCP'
  /** 召回测试用：本片段由哪些通道命中 */
  命中通道?: 知识命中通道
  /** 召回测试用：各通道原始分 */
  通道分?: 知识通道分
  /** Cross-Encoder 重排后的归一化分；未启用重排时为空 */
  重排分?: number
}

/** 本地嵌入运行时状态（知识库语义检索） */
export interface 知识库嵌入状态 {
  可用: boolean
  启用: boolean
  运行中: boolean
  模型id: string
  模型名: string
  维度: number
  缓存数: number
  说明: string
  端口?: number
}

/** 本地重排运行时状态（Cross-Encoder） */
export interface 知识库重排状态 {
  可用: boolean
  启用: boolean
  运行中: boolean
  模型id: string
  模型名: string
  说明: string
  端口?: number
}

/** 外部知识库连接器类型 */
export type 知识连接器类型 = 'obsidian' | 'notion' | 'folder' | 'rss'

/** 外部知识库连接器配置；不同连接器只读取自己需要的字段 */
export interface 知识连接器配置 {
  /** Obsidian 仓库根目录 */
  vaultPath?: string
  /** 监控的本地文件夹 */
  watchPath?: string
  /** RSS / Atom 地址列表 */
  feeds?: string[]
  /** Notion Integration Token */
  integrationToken?: string
  /** Notion 数据库 id 列表 */
  databaseIds?: string[]
  /** 同步间隔，秒；0 或未填按 300 秒 */
  interval?: number
}

/** 外部知识库连接器 */
export interface 知识连接器 {
  id: string
  名称: string
  类型: 知识连接器类型
  说明: string
  启用: boolean
  配置: 知识连接器配置
  上次同步: number
  新增数: number
  状态: '等待' | '同步中' | '完成' | '错误'
  错误: string
}

/** 新建或更新外部知识库连接器的输入 */
export interface 知识连接器输入 {
  id?: string
  名称: string
  类型: 知识连接器类型
  启用: boolean
  配置: 知识连接器配置
}

/** 一次外部知识库同步的状态 */
export interface 知识同步状态 {
  连接器id: string
  名称: string
  状态: '等待' | '同步中' | '完成' | '错误'
  新增数: number
  错误: string
  时间: number
}

/** 知识库首页统计 */
export interface 知识库统计 {
  文档数: number
  块数: number
  集合数: number
  标签数: number
  已向量化: number
  向量模型: string
  外部连接器数: number
}

/** 全量重建向量索引的结果 */
export interface 向量重建结果 {
  总数: number
  成功: number
  失败: number
  模型: string
  耗时毫秒: number
}

/** 助手回答引用的知识库来源（供气泡回溯跳转） */
export interface 知识来源 {
  id: number
  title: string
  source: string
}

/** 内置浏览器的原生视图边界，单位为界面 DIP */
export interface 浏览器边界 {
  x: number
  y: number
  width: number
  height: number
}

/** 内置浏览器的一个标签页 */
export interface 浏览器标签 {
  id: string
  地址: string
  标题: string
  加载中: boolean
  错误: string
  /** 固定标签：关闭其他时保留，标签条上显示固定标识 */
  固定?: boolean
  /** 网页音频是否静音 */
  静音?: boolean
  /** 标签分组 id；空表示未分组 */
  分组?: string
  /** 分组显示名；同一分组的标签共用第一个非空名称 */
  分组名?: string
  /** 当前标签是否处于阅读模式 */
  阅读模式?: boolean
  /** 后台标签的渲染进程已释放；地址与标题保留在标签条上，点击后按需重建 */
  挂起?: boolean
}

/** 内置浏览器的一条历史或书签 */
export interface 浏览器记录 {
  id: string
  地址: string
  标题: string
  时间: number
}

/** 内置浏览器下载任务 */
export interface 浏览器下载项 {
  id: string
  文件名: string
  地址: string
  状态: '下载中' | '已完成' | '已取消' | '失败'
  已收字节: number
  总字节: number
  保存路径: string
  错误?: string
}

/** 已记住的一个站点权限 */
export interface 浏览器权限项 {
  来源: string
  键: string
  名称: string
}

/** 网页向内置浏览器申请的权限 */
export interface 浏览器权限询问 {
  id: string
  来源: string
  权限: string
}

/** 内置浏览器当前页面状态 */
export interface 内置网页状态 {
  地址: string
  标题: string
  加载中: boolean
  可后退: boolean
  可前进: boolean
  错误: string
  标签们: 浏览器标签[]
  活动标签: string
  缩放: number
  查找: { 关键词: string; 当前: number; 总数: number }
  下载们: 浏览器下载项[]
  待授权: 浏览器权限询问 | null
}

/** 从内置浏览器当前页提取的正文 */
export interface 内置网页正文 {
  地址: string
  标题: string
  正文: string
}

/** 编码工作区里的一个文件或目录 */
export interface 编码文件条目 {
  名称: string
  相对路径: string
  类型: '文件' | '目录'
  大小: number
  修改时间: number
}

/** 编码工作区根目录与首层条目 */
export interface 编码工作区概览 {
  根目录: string
  名称: string
  已选择: boolean
  条目: 编码文件条目[]
  提示: string
  取消选择?: boolean
}

/** 编码工作区读取到的文本文件 */
export interface 编码文件内容 {
  相对路径: string
  名称: string
  内容: string
  编码: string
  大小: number
  修改时间: number
  可编辑: boolean
}

/** 编码工作区全文搜索命中 */
export interface 编码搜索命中 {
  相对路径: string
  名称: string
  行号: number
  内容: string
}

/** 编码工作区保存结果 */
export interface 编码保存结果 {
  相对路径: string
  大小: number
  修改时间: number
}

/** 编码工作区移动/重命名结果 */
export interface 编码移动结果 {
  原路径: string
  相对路径: string
  大小: number
  修改时间: number
}

/** 编码工作区删除结果 */
export interface 编码删除结果 {
  相对路径: string
  大小: number
}

/** 批量文件操作里单个文件的失败原因 */
export interface 编码批量文件失败 {
  相对路径: string
  原因: string
}

/** 批量移动/复制/删除文件的结果；部分成功时保留已处理列表 */
export interface 编码批量文件结果 {
  ok: boolean
  message: string
  动作: '移动' | '复制' | '删除'
  目标目录: string
  已处理: string[]
  失败: 编码批量文件失败[]
}

/** 持久终端会话摘要 */
export interface 编码Shell会话 {
  id: string
  根目录: string
  程序: string
  启动时间: number
}

/** 持久终端一次命令的执行结果 */
export interface 编码Shell执行结果 {
  ok: boolean
  id: string
  命令: string
  输出: string
  退出码: number | null
  是否超时: boolean
  耗时毫秒: number
  说明: string
}

/** 批量补丁中的单个文件改动；差异最多保留 2500 字符 */
export interface 编码批量变更文件 {
  相对路径: string
  原大小: number
  新大小: number
  替换: string
  差异: string
  写入后修改时间: number
  撤回状态?: '已撤回' | '撤回失败'
  撤回错误?: string
}

/** 最近一次成功写入的批量补丁，仅保留在当前应用会话内 */
export interface 编码批量变更集 {
  id: string
  时间: number
  根目录: string
  文件: 编码批量变更文件[]
  替换总数: number
  状态: '可撤回' | '已撤回' | '部分撤回'
}

/** 撤回批量补丁的结果；部分失败时保留记录，可修正冲突后重试 */
export interface 编码批量撤回结果 {
  ok: boolean
  message: string
  变更: 编码批量变更集 | null
  已撤回: string[]
  失败: string[]
}

/** Git 工作区中的一个变更条目 */
export interface 编码Git变更 {
  相对路径: string
  原路径: string
  /** porcelain 第一列：暂存区状态码 */
  暂存: string
  /** porcelain 第二列：工作区状态码 */
  工作区: string
  状态: string
}

/** 编码工作区的 Git 只读状态 */
export interface 编码Git状态 {
  是否仓库: boolean
  根目录: string
  仓库根: string
  分支: string
  上游: string
  领先: number
  落后: number
  变更: 编码Git变更[]
  修改数: number
  未跟踪数: number
  刷新时间: number
}

/** 单个文件的 Git 只读差异 */
export interface 编码Git差异 {
  相对路径: string
  内容: string
  是否截断: boolean
  错误: string
}

/** Git 历史中的一次提交摘要 */
export interface 编码Git提交 {
  哈希: string
  短哈希: string
  作者: string
  邮箱: string
  时间: string
  标题: string
}

/** 编码工作区的 Git 只读提交历史 */
export interface 编码Git历史 {
  分支: string
  提交: 编码Git提交[]
  错误: string
}

/** 提交详情里的一次文件变更 */
export interface 编码Git提交文件 {
  路径: string
  增加: number
  删除: number
  二进制: boolean
}

/** 单次 Git 提交的只读详情 */
export interface 编码Git提交详情 {
  哈希: string
  短哈希: string
  作者: string
  时间: string
  标题: string
  文件: 编码Git提交文件[]
  差异: string
  是否截断: boolean
  错误: string
}

/** Git 本地分支摘要 */
export interface 编码Git分支 {
  名称: string
  当前: boolean
  上游: string
  领先: number
  落后: number
}

/** 编码工作区可切换的本地分支列表 */
export interface 编码Git分支列表 {
  分支: string
  列表: 编码Git分支[]
  错误: string
}

/** 一次 Git 提交的结果 */
export interface 编码Git提交结果 extends 操作结果 {
  哈希: string
  短哈希: string
  标题: string
  统计: string
}

/** 联网搜索提供方 */
export type 搜索提供方 = 'ark' | 'bingweb' | 'duckduckgo' | 'searxng' | 'bing' | 'off'

/** 界面主题：只保留浅色与深色两套，跟随系统按 Windows 明暗折算 */
export type 界面主题 = '跟随系统' | '浅色' | '深色'

/**
 * 模型运行模式：
 * - 云端：只用云端模型条目，本地条目完全不参与
 * - 本地：只用本地模型条目，不落任何外网请求
 * - 混合：优先本地；本地服务未就绪或请求失败时自动回落到云端
 */
export type 运行模式 = '云端' | '本地' | '混合'

/** 思考强度：低=直接给答案（关闭思考），中=模型默认，高=显式要求详尽推理 */
export type 思考强度 = '低' | '中' | '高'

/**
 * 模型运行器：一次请求由谁来执行。
 * - 内置GGUF：主进程内 node-llama-cpp 直接加载 GGUF，不经过任何 HTTP 服务
 * - llama.cpp：外部 llama-server HTTP 服务，神识 负责按目录登记与自动起停
 * - openai：OpenAI 兼容接口（云端或其他 HTTP 服务）
 */
export type 模型运行器 = '内置GGUF' | 'llama.cpp' | 'openai'

/** 运行器概览条目（设置界面展示与就绪判断用） */
interface 运行器信息 {
  键: 模型运行器
  名称: string
  说明: string
  /** 该类运行器的文件目录（自动创建在 本地模型/运行器 下） */
  目录: string
  /** 是否需要神识 托管一个本地进程 */
  托管进程: boolean
  /** 是否就绪：内置 GGUF 需要 node-llama-cpp 可用；llama.cpp 需要目录里有 llama-server 可执行文件 */
  就绪: boolean
  就绪说明: string
  /** 托管可执行文件的绝对路径（未找到时为空） */
  可执行文件: string
}

/** 运行器总览 */
interface 运行器概览 {
  根目录: string
  列表: 运行器信息[]
}

/** 一个目录通道：集中展示与修改各类读写/存储/加载/备份目录 */
export interface 目录通道条目 {
  /** 内部键，用于保存时映射到设置字段 */
  键: string
  名称: string
  路径: string
  说明: string
  /** false 表示只读展示（由运行时决定，例如数据库目录） */
  可修改: boolean
}

/** 目录通道总览 */
interface 目录通道概览 {
  条目: 目录通道条目[]
}

/** 数据根目录下的一类落点 */
interface 数据根分类 {
  名称: string
  路径: string
  说明: string
}

/** 统一数据根目录信息 */
export interface 数据根信息 {
  根目录: string
  默认根目录: string
  安装目录: string
  旧版根目录: string
  定位文件: string
  使用回退目录: boolean
  分类: 数据根分类[]
}

/** 一类可清理缓存；只包含可重建数据，不含对话、知识库文档、设置与密钥 */
export interface 缓存分类信息 {
  键: string
  名称: string
  路径: string
  大小: number
  文件数: number
  说明: string
}

export interface 缓存信息 {
  总大小: number
  总文件数: number
  分类: 缓存分类信息[]
  计算时间: number
}

export interface 清除缓存结果 {
  ok: boolean
  message: string
  释放字节: number
  删除文件数: number
  分类: 缓存分类信息[]
}

/** 自有网关同构设置：通知订阅分类 */
interface 自有网关通知分类 {
  健康: boolean
  紧急: boolean
  提醒: boolean
  邮件: boolean
  日历: boolean
  构建: boolean
  股票: boolean
  信息: boolean
  聊天回复: boolean
}

/** 自有网关同构设置：本机可提供给代理的节点能力 */
interface 自有网关节点能力 {
  画布: boolean
  屏幕: boolean
  摄像头: boolean
  位置: boolean
  浏览器: boolean
  系统命令: boolean
  语音转文字: boolean
  文字转语音: boolean
  共享Ollama: boolean
  MCP服务器: boolean
}

/** 沙盒文件夹授权 */
export interface 自有网关文件夹权限 {
  路径: string
  访问: '只读' | '读写' | '禁止'
}

/** 与自有网关设置页同构的扩展设置；全部落在设置库同一个 JSON 内 */
export interface 自有网关设置 {
  常规: {
    自动启动: boolean
    全局热键: boolean
    显示通知: boolean
    通知声音: '默认' | '清脆' | '沉稳' | '柔和' | '关闭'
    通知分类: 自有网关通知分类
    桌面伙伴: boolean
    桌面伙伴缩放: number
    /** 灵宠形象：'默认' 为内置「识」字球，其余对应 资源/桌宠/<形象>.png */
    桌面伙伴形象: '默认' | '脑波团子' | '鹿角持灯' | '御剑萌娘' | '画符萌娘'
    使用网关聊天: boolean
  /** 开启后由网关按信号自动选模型；关闭后固定使用当前模型 */
  网关自动路由: boolean
    聊天显示工具调用: boolean
    聊天显示思考: boolean
    /** 在最后一条回复下方显示纯文字跟进建议（规则生成，不调用模型） */
    聊天显示跟进推荐: boolean
    /** 在聊天区右侧显示随滚动高亮、可点击定位的区块圆点 */
    聊天显示区块导航: boolean
    /** 当前一轮还在生成时，新消息的处理方式：引导=先停下再按新方向继续；队列=等本轮结束后依次发送 */
    多条消息跟进: '引导' | '队列'
    /** 在聊天正文里选中文字后，显示轻量的 AI 操作条 */
    AI划词工具栏: boolean
    /** 划词菜单里显示的动作与顺序；默认解释、翻译、总结、改写、追问、复制 */
    AI划词动作: string[]
    /** 划词动作的结果处理：填输入框=先给可编辑草稿；直接发送=立即发起一轮 */
    AI划词处理: '填输入框' | '直接发送'
    /** 划词最多送入多少字，超出截断，避免把整篇文档塞进一轮 */
    AI划词字数上限: number
    启用诊断: boolean
  }
  网关: {
    模式: '本地' | '远程'
    自动启动本地网关: boolean
    名称: string
    地址: string
    令牌: string
    节点模式: boolean
    节点能力: 自有网关节点能力
    捕获同意超时秒: number
  }
  权限: {
    MCP服务器: boolean
  }
  沙盒: {
    操作系统沙箱: boolean
    文件夹: 自有网关文件夹权限[]
    剪贴板: '禁止' | '只读' | '读写'
    命令超时毫秒: number
    最大输出字节: number
    最大传输字节: number
  }
  语音: {
    模型大小: 'tiny' | 'base' | 'small' | 'medium' | 'large'
    语言: string
    静音超时秒: number
    朗读响应: boolean
    音频反馈: boolean
    使用网关语音: boolean
    提供商: 'kokoro' | 'piper' | 'windows' | 'minimax'
    /** Windows 系统语音音色；空表示用系统默认中文音色 */
    朗读音色: string
    /** -10 到 10，0 为系统默认语速 */
    朗读语速: number
    /** 0 到 100 */
    朗读音量: number
    Kokoro语音: string
    MiniMax模型: string
    MiniMax区域: string
    Piper语音: string
  }
}

/** 默认自有网关同构设置；文件夹由设置仓库按本机用户目录补齐 */
export const 默认自有网关设置: 自有网关设置 = {
  常规: {
    自动启动: false,
    全局热键: true,
    显示通知: true,
    通知声音: '默认',
    通知分类: {
      健康: true,
      紧急: true,
      提醒: true,
      邮件: true,
      日历: true,
      构建: true,
      股票: true,
      信息: true,
      聊天回复: true
    },
    桌面伙伴: false,
    桌面伙伴缩放: 100,
    桌面伙伴形象: '脑波团子',
    使用网关聊天: true,
    网关自动路由: true,
    聊天显示工具调用: true,
    聊天显示思考: true,
    聊天显示跟进推荐: true,
    聊天显示区块导航: true,
    多条消息跟进: '队列',
    AI划词工具栏: true,
    AI划词动作: ['解释', '翻译', '总结', '改写', '追问', '复制'],
    AI划词处理: '填输入框',
    AI划词字数上限: 4000,
    启用诊断: true
  },
  网关: {
    模式: '本地',
    自动启动本地网关: true,
    名称: '神识自有网关',
    地址: 'http://127.0.0.1:18790',
    令牌: '',
    节点模式: true,
    节点能力: {
      画布: true,
      屏幕: true,
      摄像头: false,
      位置: false,
      浏览器: false,
      系统命令: true,
      语音转文字: true,
      文字转语音: true,
      共享Ollama: false,
      MCP服务器: false
    },
    捕获同意超时秒: 120
  },
  权限: {
    MCP服务器: false
  },
  沙盒: {
    操作系统沙箱: true,
    文件夹: [],
    剪贴板: '禁止',
    命令超时毫秒: 30000,
    最大输出字节: 4194304,
    最大传输字节: 52428800
  },
  语音: {
    模型大小: 'base',
    语言: 'zh',
    静音超时秒: 1.5,
    朗读响应: false,
    音频反馈: true,
    使用网关语音: false,
    提供商: 'windows',
    朗读音色: 'Microsoft Huihui Desktop',
    朗读语速: 0,
    朗读音量: 100,
    Kokoro语音: 'af_maple',
    MiniMax模型: 'speech-2.8-hd',
    MiniMax区域: 'global_en',
    Piper语音: 'zh_CN-huayan-medium'
  }
}

/** 自有网关网关连接状态；由主进程真实握手后回填，不做界面假数据 */
interface 自有网关网关状态 {
  已连接: boolean
  连接中: boolean
  地址: string
  名称: string
  令牌来源: '设置' | '自有网关 配置' | '无'
  错误: string
  错误代码: string
  服务器版本: string
  构建号: string
  认证角色: string
  认证范围: string[]
  设备ID: string
  延迟毫秒: number | null
  需要配对: boolean
  最近连接时间: number | null
}

/** 网关代理、会话、模型等运行数据的轻量投影 */
interface 自有网关代理摘要 {
  id: string
  名称: string
  默认: boolean
  模型: string
  工作区: string
}

interface 自有网关会话摘要 {
  key: string
  sessionId: string
  名称: string
  代理: string
  更新时间: number | null
  消息数: number
  归档: boolean
}

interface 自有网关模型摘要 {
  id: string
  名称: string
  提供商: string
  可用: boolean
}

interface 自有网关节点摘要 {
  id: string
  名称: string
  平台: string
  在线: boolean
  能力: string[]
  命令: string[]
}

/** 网关聊天一步的流式回调；与本地聊天事件共用同一套界面事件 */
interface 自有网关聊天回调 {
  增量(文本: string): void
  思考(文本: string): void
  工具开始(名称: string, 参数: string): void
  工具结束(名称: string, 结果: string, 成功: boolean): void
  用量(输入: number, 输出: number, 总: number): void
  完成(全文: string): void
}

/** 应用与运行环境信息，供“关于 / 诊断 / 系统”设置页展示 */
export interface 应用信息 {
  名称: string
  版本: string
  作者: string
  运行时: string
  体系结构: string
  平台: string
  主机名: string
  安装类型: string
  更新通道: string
  数据根: string
  启动时间: number
  运行时长秒: number
  进程id: number
  是否打包: boolean
  CPU核数: number
  内存MB: number
  设备标识: string
}

/** 应用设置（持久化在本地 SQLite） */

export interface 工具权限项 {
  名称: string
  说明: string
  /** 能力类别，无类别时为空 */
  类别: string
  /** 该工具受哪个能力开关控制；空串表示不受能力开关约束（如 MCP 外部工具） */
  能力?: keyof 工具权限开关 | ''
}

/** 权限自检的一层判定：让用户看清每个开关到底拦在哪一层 */
export interface 权限诊断层 {
  层: string
  结果: '通过' | '拦截' | '需确认' | '不适用'
  说明: string
}

export interface 权限诊断结果 {
  工具: string
  会话权限: AI权限
  能力: string
  /** 从会话语义到最终执行，按真实判定顺序排列 */
  层们: 权限诊断层[]
  最终: '可执行' | '需确认' | '被拒绝'
  摘要: string
}

export interface 应用设置 {
  baseUrl: string
  apiKey: string
  model: string
  /** 自定义请求头 JSON，例如 {"x-api-key":"..."}；键值必须是字符串 */
  modelHeaders: string
  temperature: number
  contextMessages: number
  workingDir: string
  /** 「编码工作区」当前打开的本地文件夹；空串表示尚未选择 */
  编码工作区目录?: string
  /** 新建会话默认使用的 AI 权限 */
  defaultPermission: AI权限
  /** AI 工具操作的确认策略 */
  操作询问级别: AI操作询问级别
  /** 仅供界面读取：四个密钥字段是否已经配置；真实值只留在主进程 */
  密钥已配置?: { apiKey: boolean; searchApiKey: boolean; 图像ApiKey: boolean; 视频ApiKey: boolean }
  /** 用户自定义的系统级快捷键 */
  快捷键: 快捷键设置
  /** 按类别放行的工具能力；与三层权限叠加生效 */
  工具权限: 工具权限开关
  /** 当前正在使用的模型库条目 id；空表示尚未迁移或尚未选择 */
  当前模型配置id: string
  /** 运行模式：云端 / 本地 / 混合；切换后下一条消息立即按新模式选模型 */
  运行模式: 运行模式
  /** 思考强度：低（关闭思考）/ 中（模型默认）/ 高（要求详尽推理） */
  思考强度: 思考强度
  /** 本次请求由哪个运行器执行；由当前模型的来源与显式运行器决定 */
  当前模型运行器: 模型运行器
  /** 本地模型上下文长度，同时决定 KV 缓存占用 */
  本地上下文长度: number
  /** 导出（会话导出、诊断包）默认目录；留空用数据目录下的导出文件夹 */
  导出目录: string
  /** 数据备份默认目录；留空用数据目录下的备份文件夹 */
  备份目录: string
  /** 推理服务令牌 */
  推理服务令牌: string
  推理排队上限: number
  /** 整轮并发上限：同时推进的会话任务数量（只统计用户手动发起的会话） */
  对话并发上限: number
  /** 整轮推理排队上限：并发已满时最多排队多少个会话；0 表示队列满后直接拒绝 */
  对话排队上限: number
  /** MCP 服务器配置（JSON：{ "servers": [ ... ] }） */
  推理MCP配置: string
  /** 外部市场接入配置（JSON 数组，包含内置与用户添加的市场） */
  外部市场配置: string
  推理MCP启用: boolean
  /** 神识 自有网关：所有云端模型统一经 Rust 网关调度 */
  自有网关端口: number
  searchProvider: 搜索提供方
  searchEndpoint: string
  searchApiKey: string
  /** 搜索请求超时（毫秒） */
  searchTimeoutMs: number
  /** 搜索默认返回条数（1-10） */
  searchMaxResults: number
  /** 搜索语言，例如 zh-CN / en-US */
  searchLanguage: string
  /** 是否开启搜索安全过滤 */
  searchSafe: boolean
  /** 网页抓取超时（毫秒） */
  fetchTimeoutMs: number
  /** 网页抓取默认最大字符数 */
  fetchMaxChars: number
  /** 文生图 OpenAI 兼容端点（baseUrl，留空则文生图不可用），例如 https://ark.cn-beijing.volces.com/api/v3 */
  图像端点: string
  /** 文生图接口 Key（Bearer），留空则不携带鉴权头 */
  图像ApiKey: string
  /** 文生图模型名，例如 doubao-seedream-4-0 / dall-e-3 */
  图像模型: string
  /** 默认图片尺寸，例如 1024x1024 */
  图像尺寸: string
  /** 视频生成协议：openai = /videos；ark = 火山方舟 /contents/generations/tasks */
  视频协议: 'openai' | 'ark'
  /** 视频生成端点（baseUrl，留空则视频生成不可用） */
  视频端点: string
  /** 视频生成接口 Key（Bearer），留空则不携带鉴权头 */
  视频ApiKey: string
  /** 视频生成模型名，例如 doubao-seedance-1-0-pro-250528 */
  视频模型: string
  /** 默认视频尺寸，例如 1280x720；方舟协议会换算成画幅比例 */
  视频尺寸: string
  /** 默认视频秒数 */
  视频秒数: number
  /** 轮询任务最长等待分钟 */
  视频等待分钟: number
  /** 程序（安装包）更新清单地址，例如 https://example.com/xiaom/latest.json；留空则不检查 */
  程序更新源: string
  systemPromptExtra: string
  /** 改源码前是否必须人工确认 */
  selfModifyRequireApproval: boolean
  /** 允许 AI 自我改造的源码目录；留空默认 app.getAppPath() */
  selfModifySourceDir: string
  /** 允许改写的相对路径，每行一个；留空使用内置白名单 */
  selfModifyAllowedPaths: string
  /** 保留多少个改造版本（1-50） */
  selfModifyMaxVersions: number
  /** 校验失败时是否自动回滚 */
  selfModifyAutoRollback: boolean
  /** 单次请求上下文 token 预算（8000-128000） */
  contextTokenBudget: number
  /** 超出预算时把较早轮次压成要点，而不是整段丢掉 */
  上下文折叠: boolean
  /** 折叠时原样保留最近多少轮用户对话（2-12） */
  上下文折叠保留轮数: number
  /** 复用折叠摘要与路由判定，减少重复本机计算 */
  推理缓存: boolean
  /** 每日 token 额度，0 表示不设上限；只做本机统计与提醒，不代表服务商账户余额 */
  每日token额度: number
  /** 每月 token 额度，0 表示不设上限 */
  每月token额度: number
  /** 每日请求次数额度，0 表示不设上限 */
  每日请求额度: number
  /** 额度使用率达到多少时在用量页标黄提醒（1-100） */
  额度提醒阈值: number
  /** 每次回答自动召回的资料库片段数（1-12，0 或未设置按 4） */
  知识召回条数?: number
  /** 是否启用本地语义向量检索；关闭或模型不可用时退回 FTS/概念检索 */
  知识库嵌入启用?: boolean
  /** 指定用于知识库的本地嵌入模型 id；空表示自动选择第一个启用的本地嵌入模型 */
  知识库嵌入模型id?: string
  /** 是否启用 Cross-Encoder 重排；模型不可用时按融合分排序 */
  知识库重排启用?: boolean
  /** 指定用于知识库的本地重排模型 id；空表示自动选择第一个可用的重排模型 */
  知识库重排模型id?: string
  /** 导入文档时是否用当前模型自动生成摘要；关闭或失败时用抽取式摘要 */
  知识摘要自动生成?: boolean
  /** 搜索工具是否自动抓取前几条结果的正文，减少一次 fetch_url 调用 */
  搜索自动抓正文?: boolean
  /** 自动抓正文的条数（1-5） */
  搜索自动抓正文条数?: number
  /** 对话自动召回限定的知识库集合；空或“全部”表示跨集合召回 */
  知识库集合?: string
  /** 多集合召回范围；空数组表示全部集合；与旧字段同时保存以兼容旧数据 */
  知识库集合列表?: string[]
  主题: 界面主题
  /** 界面圆角：关闭后所有面板、卡片与输入框改为直角 */
  界面圆角?: boolean
  /** 界面动画：关闭后停止全部过渡与微动效 */
  界面动画?: boolean
  /** 界面阴影：关闭后去掉卡片与浮层投影，只保留分隔线 */
  界面阴影?: boolean
  /** Mica 背景效果（Windows 11）；需要非透明窗口，切换后重启生效 */
  Mica效果?: boolean
  /** 锁屏后仍保持后台运行（阻止应用被系统挂起） */
  锁屏运行?: boolean
  /** 运行时阻止系统与显示器休眠 */
  防止系统休眠?: boolean
  /** 网络代理，例如 http://127.0.0.1:7890；留空为直连 */
  网络代理?: string
  /** 代理连接方式：直连 / 跟随系统 / 手动；手动时读取「网络代理」 */
  网络代理模式?: '直连' | '跟随系统' | '手动'
  /** 代理绕过列表，逗号分隔；默认绕过本机与内网地址 */
  网络代理绕过?: string
  /** 代理连接超时（毫秒），超时后按直连重试 */
  网络代理超时毫秒?: number
  /** 知识库默认索引根目录；留空时每次索引弹目录选择 */
  知识库目录?: string
  /** 界面字号偏好：小 / 标准 / 大 */
  界面字号?: '小' | '标准' | '大'
  /** 自有网关同构设置集合（常规 / 网关 / 权限 / 沙盒 / 语音 / 诊断） */
  自有网关: 自有网关设置
  /** 进化内嵌域：开关、自动快照、验证严格度与沙箱网络授权 */
  进化: 进化设置
  /** 认知 OS：记忆、自动验证、上下文收据与记忆容量 */
  认知: 认知设置
}

/** 技能元信息 */
export interface 技能信息 {
  name: string
  description: string
  tags: string
  file: string
  updatedAt: number
  useCount: number
  /** 本轮载入后成功结束的次数（阶段一地基） */
  successCount: number
  /** 本轮载入后失败/中止的次数 */
  failCount: number
  /** 最近一次成败反馈（供复盘归因） */
  lastFeedback: string
  /** 技能目录下 scripts 里的脚本文件名；没有脚本时为空数组 */
  scripts: string[]
  /** SKILL.md 引用的参考资料等文本资源，相对 .resources 目录的路径 */
  resources?: string[]
  /** SKILL.md frontmatter 里声明的依赖工具（allowed-tools） */
  allowedTools?: string[]
  /** 是否已安装到本机技能目录 */
  installed: boolean
  /** 是否已启动（挂载给模型） */
  enabled: boolean
  /** 安装后绑定的程序 */
  program: string
  /** 安装时间 */
  installedAt: number
  /** 安装时沿用的市场头像；用于已安装区与市场卡保持一致 */
  图标?: string
  /** 技能来源：内置模板、技能市场、资源站或用户自行导入/新建 */
  来源?: 技能来源
}

/** 安装时从市场卡带下来的展示信息：保证已安装区与市场看到的一致 */
export interface 安装展示 {
  /** 市场卡当前显示的名称（可能已中文化） */
  名称?: string
  /** 市场卡当前显示的简介 */
  简介?: string
  /** 市场卡头像地址或内联图片 */
  图标?: string
  /** 市场卡上的分类与标签，安装后作为已安装卡片的分类标签 */
  分类?: string[]
}

/** 技能来源标记，用于能力页区分内置、市场与本地导入 */
export type 技能来源 = '内置' | '市场' | '资源站' | '本地'

/** 技能脚本：保存在技能同名目录的 scripts 下，只能由 run_skill_script 执行 */
export interface 技能脚本 {
  name: string
  content: string
}

/** 技能完整内容 */
export interface 技能详情 {
  name: string
  description: string
  tags: string
  content: string
  file: string
  updatedAt: number
  scripts?: string[]
  /** SKILL.md 引用的参考资料等文本资源，相对 .resources 目录的路径 */
  resources?: string[]
  /** SKILL.md frontmatter 里声明的依赖工具（allowed-tools） */
  allowedTools?: string[]
}

/** 本地工具元信息：内置能力包，生命周期与技能一致 */
export interface 本地工具信息 {
  id: string
  name: string
  description: string
  tags: string
  icon: string
  /** 该工具包包含的实际 function calling 名称 */
  tools: string[]
  installed: boolean
  enabled: boolean
  program: string
  installedAt: number
}

/** 编辑本地工具展示资料；工具函数与执行实现保持内置，不允许改 */
export interface 本地工具写入 {
  id: string
  name: string
  description: string
  tags?: string
  icon?: string
}
export interface 外部插件配置 {
  名称: string
  传输: 'stdio' | 'http'
  命令: string
  参数: string[]
  地址: string
  环境变量: Record<string, string>
  /** 远程 MCP 的自定义请求头，例如 Authorization */
  请求头?: Record<string, string>
  启用: boolean
  /** 安装时保存的展示图标；市场条目安装后沿用它，手动填写时可为空 */
  图标?: string
  /** 条目来源：内置、本地或市场 */
  来源?: 技能来源
  /** 从市场安装时记录的市场名称，便于已安装区回溯 */
  市场名称?: string
  /** 市场条目的介绍；已安装区点击卡片时展示 */
  描述?: string
  /** 安装时保存的分类与标签；用于已安装区区分内置、市场与本地 */
  分类?: string[]
}

/** 外部技能市场条目（ClawHub 公共技能源） */
export interface 技能市场条目 {
  id: string
  名称: string
  简介: string
  作者: string
  作者头像?: string
  /** 原站提供的图标或站点图标地址 */
  图标?: string
  分类: string[]
  标签: string[]
  下载量: number
  星标: number
  /** 原站实际提供的热度维度；字段缺省表示原站没有该类数据，界面应完全隐藏该条提示 */
  热度?: { 下载量?: number; 星标?: number }
  版本: string
  来源: string
  来源地址: string
  /** 所属市场，用于多市场标签与安装路由 */
  市场id: string
  市场名称: string
}

export interface 技能市场结果 {
  条目: 技能市场条目[]
  总数: number
  说明?: string
  /** 当前页；支持分页的市场返回 */
  页码?: number
  每页?: number
  /** null 表示没有下一页 */
  下页?: number | null
}

/** 外部插件市场条目（MCP 官方 Registry） */
export interface 插件市场条目 {
  id: string
  名称: string
  简介: string
  作者: string
  版本: string
  /** 原站提供的图标或站点图标地址 */
  图标?: string
  /** remote / npm / pypi / oci / 其他 */
  包类型: string
  传输: 'stdio' | 'http'
  仓库?: string
  官网?: string
  来源: string
  来源地址: string
  市场id: string
  市场名称: string
  内容类型: 市场内容类型
  配置: 外部插件配置
  可添加: boolean
  不可添加原因?: string
  /** 需要用户补充的环境变量名 */
  环境变量: string[]
}

export interface 插件市场结果 {
  条目: 插件市场条目[]
  总数: number
  说明?: string
}

export interface 插件安装结果 {
  ok: boolean
  message: string
  配置: 外部插件配置
  /** 覆盖了同名 MCP 条目 */
  已存在: boolean
}

/** 外接专家市场条目；提示词是安装到客卿库的唯一正文 */
export interface 专家市场条目 {
  id: string
  名称: string
  简介: string
  作者: string
  版本: string
  分类: string[]
  标签: string[]
  下载量: number
  星标: number
  /** 原站实际提供的热度维度；字段缺省表示原站没有该类数据，界面应完全隐藏该条提示 */
  热度?: { 下载量?: number; 星标?: number }
  来源: string
  来源地址: string
  市场id: string
  市场名称: string
  图标?: string
  提示词: string
  可安装: boolean
  不可安装原因?: string
  /** 专家包内可拆成客卿团成员的技能数；大于 0 时界面提供「一键变成客卿团」 */
  成团人数?: number
}

/** 一键把专家包变成客卿团的结果 */
export interface 专家团生成结果 {
  团队: 专家团信息
  成员数: number
  /** 本次新建的客卿数；已在库中复用的不计数 */
  新增客卿: number
}

export interface 专家市场结果 {
  条目: 专家市场条目[]
  总数: number
  说明?: string
}

/** 外部市场条目自动本地化输入；只传展示文本，不传安装凭据 */
export interface 市场本地化输入 {
  名称: string
  简介: string
  分类: string[]
  标签: string[]
}

export interface 市场本地化结果 {
  名称: string
  简介: string
  分类: string[]
  标签: string[]
  已本地化: boolean
}

/**
 * 外部市场接入协议；标准 JSON 是本机定义的可配置市场格式。
 * 网页目录用于 openclaw-easy 这类静态技能卡页面：直接解析页面里的技能卡与 zip 下载链接。
 */
export type 市场接入协议 =
  | 'ClawHub'
  | 'MCP Registry'
  | 'SkillHub'
  | 'AISkillfy'
  | '网页目录'
  | '标准 JSON'

/** 市场内容类型决定市场标签出现在哪个面板；每个页签只认自己的类型，互不串区 */
export type 市场内容类型 = '技能' | '插件' | '工具' | '连接器' | '专家'

/** 市场列表排序；SkillHub 会转换为远端 sortBy，其他市场仍由界面本地排序 */
export type 技能市场排序 = '综合' | '下载量' | '最新' | '收藏'

export interface 技能市场查询 {
  页码?: number
  排序?: 技能市场排序
}

export interface 外部市场配置 {
  id: string
  名称: string
  协议: 市场接入协议
  内容类型: 市场内容类型
  /** ClawHub / MCP Registry 填服务根地址；标准 JSON 填索引地址，可用 {query} 与 {limit} */
  地址: string
  /** 可选访问令牌；默认以 Authorization: Bearer 发送 */
  令牌: string
  /** 自定义请求头 JSON，键值必须为字符串 */
  请求头: string
  备注: string
  创建时间: number
}

export interface 外部市场写入 {
  id?: string
  名称: string
  协议: 市场接入协议
  内容类型: 市场内容类型
  地址: string
  令牌?: string
  请求头?: string
  备注?: string
}

/** 从市场网址直接接入：系统识别协议并校验后写入外部市场配置。 */
export interface 外部市场网址接入 {
  网址: string
  内容类型: 市场内容类型
  名称?: string
  令牌?: string
  请求头?: string
}

export interface 外部市场接入结果 {
  配置: 外部市场配置
  市场: 外部市场配置[]
  测试: 市场接入测试结果
  已存在: boolean
  说明: string
}

export interface 市场接入测试结果 {
  ok: boolean
  说明: string
  条数: number
}

export type 汇聚资源类型 = '技能' | '插件' | '专家' | '专家团' | '连接器'
export type 资源采集协议 = 市场接入协议 | '网页采集'
type 资源任务状态 = '等待' | '运行中' | '完成' | '失败' | '已取消'

export interface 资源版本信息 {
  版本: string
  下载地址: string
  校验值: string
  内容: string
  配置?: 外部插件配置
  发布时间: string
  来源地址: string
  站点id: string
}

export interface 汇聚资源条目 {
  id: string
  类型: 汇聚资源类型
  名称: string
  简介: string
  作者: string
  作者头像: string
  分类: string[]
  标签: string[]
  下载量: number
  星标: number
  版本: string
  版本们: 资源版本信息[]
  来源地址: string
  来源们: string[]
  站点id: string
  站点名称: string
  完整性: { 完整: boolean; 缺失字段: string[] }
  指纹: string
  原始: Record<string, unknown>
  安装?: { 本地标识: string; 版本: string; 校验值: string; 安装时间: number }
}

export interface 爬取规则配置 {
  条目选择器: string
  名称选择器: string
  简介选择器: string
  作者选择器: string
  版本选择器: string
  类型选择器: string
  分类选择器: string
  下载选择器: string
  链接选择器: string
  下一页选择器: string
}

export interface 资源站点信息 {
  id: string
  名称: string
  网址: string
  协议: 资源采集协议
  内容类型: '混合' | 汇聚资源类型
  采集方式: '接口' | '网页'
  规则: 爬取规则配置
  创建时间: number
  更新时间: number
}

interface 资源站点任务 {
  网址: string
  状态: 资源任务状态
  说明: string
  资源数: number
}

export interface 资源采集任务 {
  id: string
  状态: 资源任务状态
  阶段: string
  站点们: 资源站点任务[]
  完成站点数: number
  发现数: number
  入库数: number
  重复数: number
 错误们: string[]
  /** 本次任务新入库或命中的资源 id；旧任务可能没有 */
  资源id们?: string[]
  开始时间: number
  完成时间: number
}

export interface 资源汇聚概览 {
  资源: 汇聚资源条目[]
  站点: 资源站点信息[]
  任务: 资源采集任务[]
}

export interface 资源采集输入 {
  网址们: string[]
  令牌?: string
  请求头?: Record<string, string>
  规则?: Partial<爬取规则配置>
  /** 从某个内库页签发起时限定入库类型；站点的其他类型会被丢弃 */
  限定类型们?: 汇聚资源类型[]
}

export interface 资源安装结果 {
  ok: boolean
  message: string
  本地标识: string
  资源: 汇聚资源条目
}

export type 专家个性类型 = '专家' | '个性'

/** 专家与个性：用户配置的补充视角和表达风格，启用后写入系统提示 */
export interface 专家个性信息 {
  id: string
  类型: 专家个性类型
  名称: string
  描述: string
  提示词: string
  标签: string
  图标: string
  启用: boolean
  /** 条目来源：内置模板、本地新建/导入或市场安装 */
  来源?: 技能来源
  createdAt: number
  updatedAt: number
}

export interface 专家个性写入 {
  id?: string
  类型: 专家个性类型
  名称: string
  描述?: string
  提示词: string
  标签?: string
  图标?: string
  /** 不填时保持新建默认启用；批量导入会显式传 false，避免未经确认就被写入系统提示 */
  启用?: boolean
  /** 不填时新建记为本地、编辑保留原来源 */
  来源?: 技能来源
}

export interface 专家个性导入结果 {
  导入数: number
  跳过数: number
  条目: 专家个性信息[]
  /** 被跳过条目的原因，最多保留前 20 条，便于界面直接展示 */
  说明: string[]
}

export type 专家团编排 = '串行' | '并行'

/* ------------------------------ 连接器 ------------------------------ */

/** 本机连接器类型；全部不依赖第三方应用审核，凭据只保存在本机 */
export type 连接器类型 = 'RSS' | 'WebDAV' | 'CalDAV' | 'IMAP' | 'SMTP' | '自定义HTTP' | '飞书' | 'Slack'

export interface 连接器信息 {
  id: string
  名称: string
  类型: 连接器类型
  /** RSS/WebDAV/CalDAV/HTTP 填完整 URL；IMAP/SMTP 填 host:port */
  地址: string
  用户名?: string
  /** 只告诉界面有没有凭据，绝不回传密码或密文 */
  有密码: boolean
  启用: boolean
  /** 连接器专属参数：WebDAV 远程路径、IMAP 邮箱、HTTP 请求头等 */
  参数?: Record<string, string>
  /** 手动同步间隔；0 表示只在设置页手动同步 */
  同步间隔分钟: number
  创建时间: number
  更新时间: number
  最近同步?: number
  最近结果?: string
  最近错误?: string
  /** 已缓存在本机的条目数 */
  条目数: number
}

export interface 连接器写入 {
  id?: string
  名称: string
  类型: 连接器类型
  地址: string
  用户名?: string
  /** 传新密码才更新；留空并保留凭据时继续使用旧密码 */
  密码?: string
  /** 显式清除已保存的凭据 */
  清空密码?: boolean
  启用?: boolean
  参数?: Record<string, string>
  同步间隔分钟?: number
}

export interface 连接器条目 {
  id: string
  连接器id: string
  标题: string
  摘要: string
  链接?: string
  时间?: number
  来源?: string
  作者?: string
}

export interface 连接器测试结果 {
  ok: boolean
  message: string
  耗时ms: number
  条目数?: number
}

/** SMTP 连接器真实发信；正文按 UTF-8 纯文本编码 */
export interface 连接器发信输入 {
  收件人: string
  主题: string
  正文: string
}

export interface 连接器发信结果 {
  ok: boolean
  message: string
  耗时ms: number
}

export interface 连接器上传输入 {
  /** 本地文件绝对路径；CalDAV 创建事件时忽略 */
  本地路径?: string
  /** WebDAV 远程文件名或相对路径 */
  远程路径?: string
}

export interface 连接器日历事件输入 {
  标题: string
  开始: string
  结束: string
  地点?: string
  说明?: string
}

export interface 连接器动作结果 {
  ok: boolean
  message: string
  耗时ms: number
  地址?: string
}

export interface 连接器同步结果 {
  ok: boolean
  message: string
  新增: number
  总数: number
  条目: 连接器条目[]
}

/** 专家可查证的只读工具；由主进程注册表提供，名称用于真实授权，标签只用于界面 */
export interface 专家工具项 {
  名称: string
  标签: string
  说明: string
  /** 只读 / 写入 / MCP；写入与 MCP 需要对应开关 */
  类别?: '只读' | '写入' | 'MCP'
}

/** 专家团：团长 + 成员，按串行或并行先给出各自意见，再由团长汇总 */
export interface 专家团信息 {
  id: string
  名称: string
  描述: string
  团长id: string
  成员ids: string[]
  /** 成员失败时按顺序顶上的替补专家；不占正式成员名额 */
  替补ids: string[]
  /** 单次专家调用超时；到点中止并记失败，不拖住整轮 */
  成员超时秒: number
  /** 整轮专家团的总时长预算；到点后不再启动新成员，已开始的调用会被中止 */
  团队预算秒: number
  /** 整轮专家团的总 token 预算；0 表示不限制，超出后不再启动新成员并中止正在运行的成员 */
  团队Token预算: number
  /** 按专家 id 分配的单人 token 上限；未列出的专家跟随团队总预算，0 表示不单独限制 */
  成员Token预算?: Record<string, number>
  /** 允许成员在只读影子会话里调用只读工具查证；默认关闭，不能写文件或执行命令 */
  允许只读工具: boolean
  /** 允许成员调用文件写入、文档生成、技能等写工具；默认关闭 */
  允许写入工具?: boolean
  /** 允许成员调用外部 MCP 工具；默认关闭，MCP 来源不可判定为只读 */
  允许MCP工具?: boolean
  /** 允许查证的专家 id；未填表示全部成员和团长都可用，空数组表示一个都不给 */
  工具成员ids?: string[]
  /** 允许查证的只读工具名；未填表示全部只读工具，空数组表示一项都不给 */
  允许工具ids?: string[]
  /** 按专家 id 分配的只读工具；显式空数组表示没有工具，未列出的专家继承团队级白名单 */
  工具分配?: Record<string, string[]>
  编排: 专家团编排
  启用: boolean
  createdAt: number
  updatedAt: number
}

export interface 专家团写入 {
  id?: string
  名称: string
  描述?: string
  团长id?: string
  成员ids?: string[]
  替补ids?: string[]
  成员超时秒?: number
  团队预算秒?: number
  团队Token预算?: number
  成员Token预算?: Record<string, number>
  允许只读工具?: boolean
  允许写入工具?: boolean
  允许MCP工具?: boolean
  工具成员ids?: string[]
  允许工具ids?: string[]
  工具分配?: Record<string, string[]>
  编排?: 专家团编排
  启用?: boolean
}

/** 专家团单次运行里的一位参与者；替补成功时主成员失败记录仍保留 */
export interface 专家团成员记录 {
  专家id: string
  名称: string
  角色: '成员' | '替补' | '团长'
  成功: boolean
  摘要: string
  耗时ms: number
  /** 本轮实际发起的工具调用数；未开启只读工具时为 0 */
  工具数?: number
  /** 本轮实际调用过的工具名，用于核对能力开关 */
  工具列表?: string[]
  /** 本轮该专家消耗的 token；未拿到用量时为 0，记录级 token估算 表示是否估算 */
  tokens?: number
  /** 本轮该专家的单人 token 上限；0 或省略表示没有单独限制 */
  token预算?: number
  错误?: string
}

export interface 专家团运行记录 {
  id: string
  团队id: string
  团队名称: string
  编排: 专家团编排
  会话id: string
  开始时间: number
  结束时间: number
  状态: '完成' | '部分失败' | '失败' | '中止'
  参与者: 专家团成员记录[]
  说明: string
  /** 本轮用户请求原文（最多保留 4000 字），用于回看当时到底让专家团审了什么 */
  请求?: string
  /** 本轮使用的团队总预算与只读工具开关，便于回看为什么中止 */
  预算秒?: number
  /** 本轮使用的团队 token 预算；0 或省略表示不限制 */
  团队Token预算?: number
  /** 本轮使用的逐成员 token 上限；未配置时省略 */
  成员Token预算?: Record<string, number>
  /** 本轮实际消耗的 token 总量 */
  token用量?: number
  /** token用量 是否来自估算（服务商未返回精确 usage） */
  token估算?: boolean
  允许只读工具?: boolean
  允许写入工具?: boolean
  允许MCP工具?: boolean
  /** 本轮实际可查证的专家 id；省略表示当时全部成员和团长都可用 */
  工具成员ids?: string[]
  /** 本轮允许的只读工具名；省略表示当时全部只读工具 */
  允许工具ids?: string[]
  /** 本轮按专家分配的工具；未列出的专家回退团队级白名单，再回退全部只读工具 */
  工具分配?: Record<string, string[]>
}

/** 专家团跨轮累计用量；预算按这里的历史累计扣减，重置后重新起算 */
export interface 专家团累计用量 {
  团队id: string
  token用量: number
  成员: Record<string, number>
  更新: number
}

/** 专家团运行记录导出结果；路径是数据根“导出”目录下的 Markdown 文件 */
interface 专家团导出结果 {
  ok: boolean
  message: string
  条数: number
  路径?: string
}

export type 专家团导出格式 = 'md' | 'csv' | 'json'

export interface 专家团导出选项 {
  格式?: 专家团导出格式
  记录ids?: string[]
  /** 导出时隐藏请求原文，只保留长度提示 */
  隐藏请求?: boolean
}

/** 技能历史版本：技能改写或导入前留存，支持对比与一键回滚 */
export interface 技能版本 {
  id: number
  file: string
  name: string
  content: string
  总分: number
  完整: number
  避坑: number
  简洁: number
  保留: number
  reason: string
  source: string
  createdAt: number
}

/** 手动新增、编辑或导入技能时的写入参数 */
export interface 技能写入 {
  name: string
  description: string
  tags?: string
  content: string
  /** 可选：目标文件名；不填则按名称生成 */
  file?: string
  /** 可选：配套脚本，扩展名只允许 .js/.cjs/.ps1 */
  scripts?: 技能脚本[]
  /** 编辑已存在的技能：允许覆盖原文件，并保留原来的安装/启用状态 */
  编辑?: boolean
}

/** 一次源码改造版本的元信息 */
export interface 改造版本 {
  id: string
  createdAt: number
  reason: string
  /** 待验证 / 验证通过 / 验证失败 / 已回滚 */
  status: '待验证' | '验证通过' | '验证失败' | '已回滚'
  /** 快照内的文件（相对源码根） */
  files: string[]
  /** 本次改造新增的文件，回滚时删除 */
  addedFiles: string[]
  /** 校验输出摘要 */
  message: string
  /** 快照存储方式：内容寻址（sha256 去重 + 硬链接）或整文件复制 */
  存储?: '内容寻址' | '整文件'
  /** 相对上一版源码的行级差异统计 */
  差异?: { 文件: number; 新增行: number; 删除行: number }
}

/** 自改造运行状态 */
export interface 自改造状态 {
  enabled: boolean
  sourceDir: string
  available: boolean
  /** 当前会话正在进行的版本 id；没有则为空 */
  activeVersion: string
  versions: 改造版本[]
  /** 不可用原因 */
  unavailableReason: string
}

/** 进化域设置：本机单用户需要的开关与进化场预算 */
export interface 进化设置 {
  /** 域总开关；关闭后所有进化通道直接拒绝 */
  启用: boolean
  /** 每次闭环前强制创建源码快照 */
  自动快照: boolean
  /** 标准 = 六段确定性门；严格 = 额外调用自改造版本库做类型/构建/测试 */
  验证严格度: '标准' | '严格'
  /** 沙箱网络授权；默认 false，进化域不直接发网络请求 */
  沙箱网络: boolean
  /** 一次进化场最多生成多少个候选；预算越小越省算力 */
  候选预算: number
  /** 闭环在源码副本跑通后，是否把副本差异回写到原始源码根；默认关闭 */
  回写源码根: boolean
}

export const 默认进化设置: 进化设置 = {
  启用: true,
  自动快照: true,
  验证严格度: '标准',
  沙箱网络: false,
  候选预算: 3,
  回写源码根: false
}

/** 认知 OS 开关：偏保守，默认开启记忆与验证，但所有写入都可停用、可审计 */
export interface 认知设置 {
  记忆启用: boolean
  /** 用当前模型生成记忆摘要；失败时自动退回确定性摘要 */
  自动摘要: boolean
  /** 每次任务完成前做确定性验证；只提示，不伪造成功 */
  自动验证: boolean
  /** 记录模型实际看到的系统提示段落与 token 估算 */
  上下文收据: boolean
  最大记忆条数: number
}

export const 默认认知设置: 认知设置 = {
  记忆启用: true,
  自动摘要: true,
  自动验证: true,
  上下文收据: true,
  最大记忆条数: 80
}

/** 进化候选允许落地的层级；L0/L1 永远不在候选范围 */
type 进化层级 = 'L2' | 'L3' | 'L4' | 'L5' | 'L6'

/** 候选自带的最小单测：实际值与期望值相等才算通过 */
export interface 进化单测 {
  名称: string
  实际: unknown
  期望: unknown
}

/** L2 候选：只描述要改什么，不直接写源码根 */
export interface 进化候选 {
  id: string
  标题: string
  描述: string
  层级: 进化层级
  来源: string
  目标路径: string
  源码: string
  最小单测: 进化单测[]
  创建时间: number
  /** 同一轮进化场里的候选组 id；单条闭环为空 */
  候选组?: string
  /** 候选在种群里的变异序号，从 1 开始 */
  变异序号?: number
  /** 候选声明的行为变化；差分门会与同路径上一版比较 */
  行为差分?: 进化行为差分声明
  /** 候选归档状态；只有进化场落选者会写 archived */
  状态?: '活跃' | '归档'
}

/** 候选对“改前/改后行为”的显式声明，防止只改测试不改行为 */
interface 进化行为差分声明 {
  改前: string
  改后: string
  变化: string[]
}

/** 世界模型多步前瞻中的一个节点 */
export interface 进化世界模型节点 {
  深度: number
  节点: string
  风险: number
  价值: number
  说明: string
}

/** 世界模型反事实三问 */
export interface 进化反事实 {
  改前: string
  改后: string
  不改: string
}

/** L4 世界模型的风险评分与副作用清单 */
export interface 进化风险 {
  分数: number
  等级: '低' | '中' | '高' | '禁止'
  原因: string[]
  副作用: string[]
  允许: boolean
  /** 世界模型推演出的改造价值分，0-1；越高越值得进入真改 */
  价值分?: number
  /** 世界模型建议：改 / 不改 */
  建议?: '改' | '不改'
  /** 经验库给出的依据，例如与已发布基因重复 */
  经验依据?: string[]
  /** 多步前瞻收敛后的最深一层风险；旧调用方仍读 分数 */
  最深风险?: number
  /** 改动 → 一阶后果 → 二阶后果 的因果链 */
  因果链?: string[]
}

/** 世界模型读取的只读经验库：已发布基因 + 最近候选 + 蒸馏策略片段 */
export interface 进化世界模型经验 {
  已发布: Array<{ 标题: string; 摘要: string; 创建时间: number }>
  最近候选: Array<{ 标题: string; 目标路径: string; 层级: string }>
  策略片段?: 进化策略片段[]
}

/** 世界模型一次确定性推演的输出 */
export interface 进化世界模型推演 {
  风险: 进化风险
  价值分: number
  建议: '改' | '不改'
  理由: string[]
  经验依据: string[]
  /** beam 前瞻路径，深度 0 是改动本身，深度 2/3 是最深后果 */
  前瞻: 进化世界模型节点[]
  /** 反事实三问 */
  反事实: 进化反事实
}

/** L1 六段验证门中的单门 */
export interface 进化验证门 {
  名称: string
  通过: boolean
  说明: string
}

export interface 进化验证结果 {
  通过: boolean
  通过数: number
  总数: number
  门: 进化验证门[]
  严格: boolean
  报告路径?: string
  /** 改前/改后行为差分摘要；首次改动时说明没有基线 */
  行为差分?: {
    有基线: boolean
    基线候选id?: string
    代码指纹: string
    测试指纹: string
    变化: string[]
  }
}

/** L6 基因：带 Ed25519 签名，可跨实例导出/导入 */
export interface 进化基因 {
  id: string
  标题: string
  摘要: string
  候选id: string
  /** 来源类型；旧候选基因没有该字段，保持原哈希可验证 */
  来源类型?: '候选' | '工具'
  /** 工具基因对应的工具 id；候选基因为空 */
  工具id?: string
  /** 工具基因对应的技能说明文件 */
  技能文件?: string
  /** 生成该基因时所用的强制快照 id */
  快照id?: string
  验证通过: boolean
  创建时间: number
  数据哈希: string
  签名: string
  公钥: string
}

/** L6 哈希记忆链中的一块 */
export interface 进化记忆块 {
  序号: number
  前哈希: string
  本哈希: string
  时间: number
  类型: string
  摘要: string
  基因id?: string
  签名: string
}

export interface 进化基因校验 {
  通过: boolean
  基因数: number
  记忆链长度: number
  说明: string
  失败: string[]
}

/** 进化域只追加审计链的完整性校验结果 */
export interface 进化审计校验 {
  通过: boolean
  条数: number
  断点: string
}

/** 基因适应度：单独记账，不写进已签名基因，避免破坏 Ed25519 数据哈希 */
export interface 进化基因适应度 {
  基因id: string
  采纳次数: number
  回滚次数: number
  存活毫秒: number
  适应度: number
  淘汰: boolean
  最近评估时间: number
  说明: string
}

/** 从成功轨迹蒸馏出的可复用策略片段 */
export interface 进化策略片段 {
  id: string
  /** 与候选标题/目标路径做相似检索的键 */
  标题: string
  目标路径: string
  来源基因id?: string
  来源候选id?: string
  步骤: string[]
  适用条件: string[]
  成功验证: string
  创建时间: number
  引用次数: number
}

/** 自博弈内部排行榜的一项 */
export interface 进化Elo项 {
  角色: '甲' | '乙'
  分数: number
  对局数: number
  胜: number
  负: number
  平: number
  最近变化: number
  更新时间: number
}

/** 自博弈内部排行榜 */
export interface 进化排行榜 {
  甲: 进化Elo项
  乙: 进化Elo项
  更新时间: number
}

/** 自博弈记录中的 Elo 与课程难度 */
export interface 进化自博弈Elo {
  难度: '基础' | '进阶' | '对抗'
  甲Elo前: number
  甲Elo后: number
  乙Elo前: number
  乙Elo后: number
  甲变化: number
  乙变化: number
}

/** 进化场里的一个候选排名 */
export interface 进化候选排名 {
  候选id: string
  标题: string
  风险分: number
  价值分: number
  建议: '改' | '不改'
  综合得分: number
  预检通过: boolean
  说明: string
}

/** 一次并行进化场的结果 */
export interface 进化进化场结果 {
  id: string
  候选数: number
  预算: number
  排名: 进化候选排名[]
  胜者id: string
  结果?: 进化闭环结果
  耗时毫秒: number
  说明: string
}

/** 目标驱动的一轮进化记录 */
export interface 进化目标记录 {
  id: string
  目标: string
  状态: '已接受' | '已拒绝' | '失败'
  课程: string
  预算: number
  进化场id?: string
  胜者id?: string
  说明: string
  创建时间: number
  耗时毫秒: number
}

/** 源码副本状态：安装态闭环的可写工作区 */
export interface 进化源码副本状态 {
  路径: string
  源根: string
  存在: boolean
  可用: boolean
  文件数: number
  字节: number
  创建时间: number
  更新时间: number
  说明: string
}

/** 基因库看板摘要 */
export interface 进化基因看板 {
  总数: number
  活跃: number
  淘汰: number
  平均适应度: number
  最佳?: 进化基因适应度
  策略片段数: number
}

/** L3 工具锻造产物 */
export interface 进化工具 {
  id: string
  名称: string
  描述: string
  创建时间: number
  目录: string
  已入库: boolean
  技能文件?: string
   /** 工具交付后沉淀出的工具基因 id */
  基因id?: string
}

/** L5 自博弈记录 */
export interface 进化自博弈记录 {
  id: string
  课程: string
  甲方案: string
  乙方案: string
  甲评分: number
  乙评分: number
  胜者: '甲' | '乙' | '平'
  时间: number
  说明: string
  /** 本地策略、模型对抗或单侧模型参与的混合模式 */
  模式?: '模型对抗' | '混合' | '本地策略'
  /** 本局课程难度与 Elo 变化 */
  Elo?: 进化自博弈Elo
  /** 记录生成时的内部排行榜快照 */
  排行榜?: 进化排行榜
}

/** 一次完整闭环的返回；失败也必须带阶段和说明 */
export interface 进化闭环结果 {
  ok: boolean
  阶段: '已提交' | '已回滚' | '已拒绝' | '失败'
  说明: string
  快照id: string
  风险?: 进化风险
  候选?: 进化候选
  验证?: 进化验证结果
  基因id?: string
  记忆哈希?: string
  审计哈希?: string
  /** 本次闭环后工作区与快照的差异统计；仅开发态 git 可用时返回 */
  差异?: { 文件: number; 新增行: number; 删除行: number }
  /** 世界模型多步前瞻与反事实链；单条闭环也会带 */
  前瞻?: 进化世界模型节点[]
  反事实?: 进化反事实
  /** 本次来自哪个进化场 */
  进化场id?: string
  /** 是否已把源码副本回写到原始源码根 */
  已回写?: boolean
  回写说明?: string
  耗时毫秒: number
}

export interface 进化状态 {
  启用: boolean
  数据目录: string
  /** 界面与主程序共用的版本号，避免进化页出现第二套版本 */
  版本: string
  快照数: number
  候选数: number
  工具数: number
  基因数: number
  记忆链长度: number
  自博弈数: number
  策略片段数: number
  最近闭环?: 进化闭环结果
  源码副本?: 进化源码副本状态
  基因看板?: 进化基因看板
  排行榜?: 进化排行榜
  最近进化场?: 进化进化场结果
  最近目标?: 进化目标记录
}

/** 用户附加的文件内容 */
export interface 附件内容 {
  name: string
  content: string
  size: number
  /** 图片附件的 data URL（image/png;base64,...）；正文仍是文字占位 */
  图片数据?: string
}

/** 闲聊发送请求 */
export interface 发送请求 {
  conversationId: string
  text: string
  attachments: 附件内容[]
  /** 本轮先召唤的专家团；为空则不召唤 */
  团队id?: string
}

/** 一条可视化推理说明；标签决定颜色，详情用于展示模型、置信度等附加信息 */
export interface 推理行 {
  标签: string
  说明: string
  详情?: string
}

/** 主进程 → 渲染进程 的流式聊天事件 *//** 一次流式请求的实时用量快照；估算=true 表示尚未拿到服务商 usage */
export interface 用量快照 {
  模型: string
  输入tokens: number
  输出tokens: number
  总tokens: number
  估算: boolean
}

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

/** 高风险操作二次确认请求 */
export interface 确认请求 {
  id: string
  title: string
  detail: string
  risk: string
  kind: 'command' | 'file' | 'other'
  /** 这次操作属于哪个会话；停止该会话时只撤回它自己的确认 */
  会话id?: string
  /** 本次操作会写到 / 会改到的路径，界面上必须如实列出 */
  路径?: string[]
  /** 同类操作的归类键（当前按工具名归）；用户选「本会话都允许」时用它做归类 */
  类别?: string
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
interface 对话队列条目 {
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
interface 对比回答条目 {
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
interface 供应商拉取输入 {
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
interface 任务工作区结果 {
  ok: boolean
  目录: string
  message: string
}

/** 单个任务的执行模式：自动用工具办事，规划只出计划，问答不做工具调用 */
export type 任务执行模式 = '自动' | '规划' | '问答'

export interface 任务模式结果 {
  ok: boolean
  模式: 任务执行模式
  message: string
}

/** 任务工作区文件：只返回展示所需元信息，不返回文件内容 */
interface 任务工作区文件项 {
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
}

export interface 任务工作区变更结果 {
  ok: boolean
  目录: string
  变更: 任务变更文件[]
  统计: { 新增数: number; 修改数: number; 删除数: number }
  截断: boolean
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

export type 审计事件类型 = '工具调用' | '权限决定' | '设置变更' | '文件快照' | '临时授权' | '预演' | '系统'

export interface 审计条目 {
  序号: number
  时间: number
  类型: 审计事件类型
  主体: string
  动作: string
  目标: string
  结果: string
  摘要: string
  前哈希: string
  本哈希: string
}

export interface 审计统计 {
  条数: number
  字节: number
  末哈希: string
  首条时间: number
  末条时间: number
  文件: string
  锚条数: number
  锚一致: boolean
}

export interface 审计校验结果 {
  通过: boolean
  条数: number
  末哈希: string
  /** 0 表示没有断点；否则是断裂处的序号 */
  断点: number
  说明: string
  锚条数: number
  锚末哈希: string
  锚一致: boolean
}

export interface 版本事件 {
  序号: number
  时间: number
  会话: string
  路径: string
  相对: string
  操作: '写' | '追加' | '删除'
  前哈希: string
  后哈希: string
  字节: number
  审计序号: number
}

interface 版本回退结果 {
  ok: boolean
  恢复数: number
  跳过数: number
  失败: string[]
  message: string
}

/** 内核命令总线的通道统计；只含计数与耗时，不含参数内容 */
export interface 总线通道统计 {
  通道: string
  /** 所属模块；不在任何已注册模块前缀内时为「未托管」 */
  归属: string
  调用: number
  失败: number
  平均毫秒: number
  最大毫秒: number
}

/** 按模块聚合的通道暴露面与调用量 */
export interface 总线模块汇总 {
  模块: string
  通道数: number
  已调用: number
  调用: number
  失败: number
  最大毫秒: number
}

/**
 * 按通道前缀聚合的 IPC 暴露面。
 * 前缀是注册方自己写的分类，内核不解释含义，只如实分组。
 */
export interface 总线前缀汇总 {
  前缀: string
  通道数: number
  已调用: number
  调用: number
  失败: number
  最大毫秒: number
}

/** 单次调用的现场摘要；不含参数，避免密钥进内存快照 */
export interface 总线调用记录 {
  通道: string
  耗时毫秒: number
  成功: boolean
  错误?: string
  时间: number
}

/** 内核健康快照的渲染层视图；字段与 主进程/内核/健康.ts 保持一致 */
interface 内核健康模块 {
  名称: string
  状态: string
  用时毫秒: number
  错误?: string
  能力数: number
}

interface 内核健康能力 {
  名: string
  模块: string
  风险: string
  允许调用方: string[] | '*'
  幂等: boolean
}

export interface 内核健康快照 {
  模块: 内核健康模块[]
  能力: 内核健康能力[]
  统计: {
    模块数: number
    就绪数: number
    失败数: number
    跳过数: number
    能力数: number
    缺失依赖数: number
    环数: number
    /** 声明了「需要」但无人「提供」的能力条数 */
    需要缺口数: number
  }
  /** 模块六类声明（资源/环境依赖/状态/数据目录/数据表/设置项）的核对结果 */
  声明: {
    环境缺失: Array<{ 模块: string; 变量: string }>
    设置缺失: Array<{ 模块: string; 路径: string }>
    资源: {
      定时器: number
      短命子进程: number
      常驻子进程: number
      窗口: number
      数据库连接: number
      文件句柄: number
    }
    数据目录: Array<{ 模块: string; 名: string; 可清理: boolean }>
    数据表: Array<{ 模块: string; 表: string }>
    状态数: number
  }
}

export interface 神识接口 {
  版本: {
    最近(条数?: number): Promise<版本事件[]>
    /** 单文件回到这条改动之前 */
    回到改动前(序号: number): Promise<版本回退结果>
    /** 把此前所有被改过的文件恢复到这条记录对应的时刻 */
    回到时间点(序号: number): Promise<版本回退结果>
    打开目录(): Promise<boolean>
  }
  审计: {
    统计(): Promise<审计统计>
    最近(条数?: number): Promise<审计条目[]>
    /** 重算整条链的哈希并与双锚比对 */
    校验(): Promise<审计校验结果>
    打开目录(): Promise<boolean>
  }
  设置: {
    读取(): Promise<应用设置>
    保存(部分: Partial<应用设置>): Promise<应用设置>
    清除密钥(键: 'apiKey' | 'searchApiKey' | '图像ApiKey' | '视频ApiKey'): Promise<应用设置>
    选择工作目录(): Promise<string | null>
    测试连接(部分: Partial<应用设置>): Promise<连接测试结果>
    拉取模型(部分: Partial<应用设置>): Promise<模型列表结果>
    测试搜索(部分: Partial<应用设置>): Promise<操作结果>
    /** 出厂默认设置；用于逐项/逐页恢复默认，不会清空密钥仓库 */
    默认值(): Promise<应用设置>
  }
  工具权限: {
    清单(): Promise<工具权限项[]>
    /** 按真实判定链推演「某个工具在当前设置下会不会执行」，用于设置页自检 */
    诊断(工具: string, 会话权限?: AI权限): Promise<权限诊断结果>
  }
  快捷键: {
    状态(): Promise<{ 结果: 快捷键注册项[]; 说明: string }>
  }
  MCP: {
    状态(): Promise<MCP状态>
    /** 按当前设置里的 推理MCP配置 重新拉起全部服务器 */
    重载(): Promise<MCP状态>
    连接日志(): Promise<MCP连接日志项[]>
    清空连接日志(): Promise<number>
  }
  会话: {
    列表(): Promise<会话[]>
    新建(标题?: string, 项目id?: string): Promise<会话>
    重命名(id: string, 标题: string): Promise<void>
    设置权限(id: string, 权限: AI权限): Promise<void>
    删除(id: string): Promise<void>
    删除多个(ids: string[]): Promise<void>
    归档(id: string, 归档: boolean): Promise<void>
    设置标签(id: string, 标签: string): Promise<void>
    置顶(id: string, 置顶: boolean): Promise<void>
    搜索(关键词: string): Promise<会话[]>
    请求打开(id: string): Promise<boolean>
    移到项目(id: string, 项目id: string): Promise<void>
    分叉(id: string, 消息id: string): Promise<{ ok: boolean; 会话id?: string; 复制条数?: number; message?: string }>
  }
  项目: {
    列表(): Promise<项目[]>
    新建(
      名称?: string,
      文件夹?: string,
      选项?: { color?: string; icon?: string; index?: boolean }
    ): Promise<项目>
    重命名(id: string, 名称: string): Promise<void>
    删除(id: string): Promise<void>
  }
  消息: {
    列表(会话id: string, 最近条数?: number): Promise<消息[]>
    总数(会话id: string): Promise<number>
  }
  /** 解析助手正文中的主提问、轮播和动态 UI；主进程与界面使用同一套校验。 */
  交互: {
    解析(文本: string): Promise<交互解析结果>
    /** 用户在交互卡片上主动点击复制；与智能体沙盒剪贴板权限隔离。 */
    复制文本(文本: string): Promise<void>
  }
  /** 基于最近对话与任务状态的本地跟进推荐；反馈只落动作与短标题。 */
  跟进推荐: {
    获取(会话id: string, 刷新轮次?: number): Promise<跟进推荐结果>
    反馈(输入: 推荐反馈输入): Promise<{ ok: boolean; 统计: 推荐统计; message: string }>
    统计(): Promise<推荐统计>
  }
  /** 提示词增强：优先调用当前模型，未配置或失败时本机兜底。 */
  提示词: {
    增强(文本: string): Promise<提示词增强结果>
    /** 读取当前生效的核心提示词（用户覆盖或内置默认） */
    读取核心(): Promise<string>
    /** 保存用户核心提示词，下一轮对话生效 */
    保存核心(文本: string): Promise<操作结果>
    /** 删除用户覆盖，恢复内置核心提示词 */
    重置核心(): Promise<操作结果>
    /** 按当前设置组装一次完整系统提示词，用于预览 */
    预览(): Promise<{ 核心: string; 完整: string }>
  }
  /** 独立对话浮窗；同一时间只保留一个，关闭默认隐藏并保留对话。 */
  浮窗: {
    打开(会话id: string): Promise<{ ok: boolean; message: string; 会话id: string }>
    切换(会话id: string): Promise<{ ok: boolean; message: string }>
    关闭(): Promise<{ ok: boolean; message: string }>
    最小化(): Promise<{ ok: boolean; message: string }>
    置顶(值: boolean): Promise<{ ok: boolean; 置顶: boolean; message: string }>
    状态(): Promise<{ 打开: boolean; 会话id: string; 置顶: boolean }>
    打开主窗口(): Promise<{ ok: boolean; message: string }>
    页面(面: string): Promise<{ ok: boolean; message: string }>
  }
  聊天: {
    发送(请求: 发送请求): Promise<发送结果>
    重新生成(会话id: string): Promise<操作结果>
    编辑重发(会话id: string, 消息id: string, 新内容: string): Promise<操作结果>
    撤回本轮(会话id: string, 消息id: string): Promise<撤回结果>
    删除消息(会话id: string, 消息id: string): Promise<操作结果>
    停止(会话id: string): Promise<void>
    是否生成中(会话id: string): Promise<boolean>
  }
  队列: {
    状态(): Promise<对话队列状态>
    恢复(): Promise<对话队列恢复结果>
    取消(会话id: string): Promise<操作结果>
  }
  用量: {
    概览(): Promise<用量概览>
  }
  /** 统一模型中枢：唯一模型注册表与运行时入口 */
  模型中枢: {
    概览(强制硬件?: boolean): Promise<中枢概览>
    发现(): Promise<中枢发现结果>
    保存供应商(输入: 中枢供应商保存输入): Promise<中枢概览>
    删除供应商(id: string): Promise<中枢概览>
    凭据列表(供应商id: string): Promise<import('./模型中枢').中枢凭据[]>
    保存凭据(输入: 中枢凭据输入): Promise<中枢概览>
    切换凭据(供应商id: string, 凭据id: string): Promise<中枢概览>
    删除凭据(供应商id: string, 凭据id: string): Promise<中枢概览>
    拉取供应商模型(供应商id: string): Promise<string[]>
    保存模型(输入: 中枢模型保存输入): Promise<中枢概览>
    删除模型(id: string): Promise<中枢概览>
    设置启用(id: string, 启用: boolean): Promise<中枢概览>
    设为当前(id: string): Promise<中枢概览>
    保存回退(ids: string[]): Promise<中枢概览>
    导入本地(输入: 中枢本地导入输入): Promise<中枢操作结果>
    登记目录(目录: string, 设为当前?: boolean): Promise<中枢操作结果>
    检测(id: string): Promise<中枢探测结果>
    一键设置(部分: Partial<中枢一键设置>): Promise<中枢操作结果>
    一键优化(id?: string): Promise<中枢操作结果>
    体检(): Promise<中枢诊断>
    诊断包(): Promise<string>
    启动本地(): Promise<中枢操作结果>
    停止本地(): Promise<中枢操作结果>
    设置可执行(路径: string): Promise<中枢操作结果>
    选择模型文件(): Promise<string | null>
    选择目录(指定?: string): Promise<string | null>
    选择可执行(): Promise<string | null>
    打开模型目录(目录?: string): Promise<void>
  }
  启动: {
    /** 主窗口先出之后，模型库同步 / 网关拉起的真实进度 */
    状态(): Promise<启动状态>
  }
  自有网关: {
    状态(): Promise<自有网关状态>
    启动(): Promise<自有网关状态>
    停止(): Promise<自有网关状态>
    /** 读取模型库并重写网关里的 m-* Provider 与路由 */
    同步(): Promise<自有网关同步结果>
    /** 控制面透传；path 以 /control/ 开头，例如 /control/usage */
    读取(path: string): Promise<自有网关控制结果>
    写入(path: string, 方法: string, 内容: unknown): Promise<自有网关控制结果>
  }
  提醒: {
    列表(): Promise<提醒条目[]>
    新增(标题: string, 备注: string, 到期: number): Promise<提醒条目>
    完成(id: number): Promise<void>
    删除(id: number): Promise<void>
  }
  /** 认知运行时：任务合同、预演、技能编译与评估闭环。 */
  认知: {
    合同(runId: string): Promise<任务合同 | null>
    /** 只生成合同不落库，用于输入前预检或设置页示例 */
    生成合同(目标: string, 说明?: string): Promise<任务合同>
    概览(): Promise<认知概览>
    /** 认知驾驶舱：概览、最近任务证据/验证摘要与记忆库 */
    驾驶舱(上限?: number): Promise<认知驾驶舱>
    /** 认知域组装的任务详情；包含验证、证据、收据、记忆与阶段账本 */
    任务详情(runId: string): Promise<任务运行记录 | null>
    /** 用确定性验证器重新核验一次任务；回答省略时用任务摘要 */
    重新验证(runId: string, 回答?: string): Promise<认知验证结果 | null>
    技能列表(): Promise<认知技能[]>
    技能(id: string): Promise<认知技能 | null>
    教训列表(): Promise<认知教训[]>
    编译技能(runId: string): Promise<认知技能>
    评估技能(id: string): Promise<认知评估结果>
    影子验证(id: string): Promise<认知技能运行结果>
    /** 给已编译技能追加一个模型总结节点，形成工具 + 模型的 DAG */
    加模型总结(id: string): Promise<认知技能>
    /** 在目标步骤前插入分支节点；条件命中才执行目标及其下游 */
    加分支(id: string, 条件: import('./认知').认知技能分支条件, 目标步骤?: string): Promise<认知技能>
    设技能状态(id: string, 状态: 认知技能状态, 人工放行?: boolean): Promise<认知技能>
    删除技能(id: string): Promise<void>
    运行技能(id: string, 输入?: string): Promise<认知技能运行结果>
    记忆列表(上限?: number): Promise<认知记忆[]>
    新增记忆(输入: 手动记忆输入): Promise<认知记忆>
    停用记忆(id: string, 停用?: boolean): Promise<boolean>
    删除记忆(id: string): Promise<boolean>
  }
  任务: {
    列表(上限?: number): Promise<任务运行记录[]>
    /** 跨任务产物总览，工作台产物库直接使用 */
    产物总览(上限?: number): Promise<任务产物总览项[]>
    /** 读取本会话的任务工作目录；空串表示跟随全局 */
    取工作区(会话id: string): Promise<string>
    /** 设置本会话任务工作目录；传空串恢复跟随全局 */
    设工作区(会话id: string, 目录: string): Promise<任务工作区结果>
    /** 打开系统文件夹选择器并设置 */
    选工作区(会话id: string): Promise<任务工作区结果>
    /** 读取本会话执行模式；未设置时为自动 */
    取执行模式(会话id: string): Promise<任务执行模式>
    设执行模式(会话id: string, 模式: 任务执行模式): Promise<任务模式结果>
    /** 列出当前会话工作区中的文件（最多 300 条，供右侧文件页使用） */
    工作区文件(会话id: string): Promise<任务工作区文件结果>
    /** 右侧工作空间：按层读取目录树；相对路径为空表示根目录 */
    工作区树(会话id: string, 根目录: string, 相对路径?: string): Promise<工作区树结果>
    /** 在工作区内新建空文件或文件夹，不做删除与覆盖 */
    新建工作区条目(会话id: string, 根目录: string, 相对路径: string, 目录: boolean): Promise<工作区条目结果>
    /** 为当前任务工作区启动持久终端；同一根目录可复用已有会话 */
    终端启动(会话id: string, 根目录: string): Promise<编码Shell会话>
    终端执行(id: string, 命令: string, 超时毫秒?: number): Promise<编码Shell执行结果>
    终端关闭(id: string): Promise<操作结果>
    /** 列出所有仍然存活的终端会话与忙碌状态 */
    终端会话(): Promise<工作区终端会话[]>
    /** 订阅终端实时输出；返回取消订阅函数 */
    终端输出(回调: (事件: 工作区终端输出事件) => void): () => void
    /** 与本轮发送前记录的工作区基线对比；没有基线时返回空变更 */
    工作区变更(会话id: string): Promise<任务工作区变更结果>
    /** 把当前工作区恢复到本轮发送前的基线；二进制文件会跳过并计数 */
    回滚工作区(会话id: string): Promise<任务回滚结果>
    /** 只撤销本轮某个文件的改动；新增文件删除、修改/删除按基线前内容恢复 */
    回滚工作区文件(会话id: string, 相对路径: string): Promise<任务回滚结果>
    /** 把本会话已记录的产物复制到目标文件夹，并切换任务工作目录 */
    保存到工作空间(会话id: string, 目录: string): Promise<任务保存产物结果>
    /** 阶段 4 遗留：按会话取最近任务（运行树用，避免全局最近 N 条漏掉本会话） */
    按会话(会话id: string, 上限?: number): Promise<任务运行记录[]>
    详情(id: string): Promise<任务运行记录 | null>
    统计(): Promise<任务统计>
    模板(): Promise<任务模板[]>
    删除(id: string): Promise<void>
    /** 重新发送该任务所在会话的最后一条用户消息，从对话历史重试 */
    重试(id: string): Promise<操作结果>
    /** 带着已完成/未完成步骤续跑，模型不必从头重做 */
    继续(id: string): Promise<操作结果>
    /** 阶段 4：读取该任务的账本事件流 → JSON 调用树（运行树渲染用） */
    调用树(id: string): Promise<智能体调用树节点>
  }
  定时: {
    概览(): Promise<定时概览>
    保存(输入: Partial<定时任务> & { id?: string }): Promise<定时任务>
    删除(id: string): Promise<操作结果>
    立即运行(id: string): Promise<操作结果>
    /** 读取某条定时任务的每次运行记录，最新的在前 */
    运行记录(id: string, 上限?: number): Promise<定时运行记录[]>
    /** 重新计算下次时间并把单次 Windows 计划任务刷新到该时刻 */
    同步(id?: string): Promise<操作结果>
    /** 手动拉起轻量常驻执行器（不建窗口，只到点拉起 --run-task） */
    启动常驻(): Promise<操作结果>
    /** 手动停止轻量常驻执行器并关闭开机登录项 */
    停止常驻(): Promise<操作结果>
  }
  沙箱: {
    状态(): Promise<沙箱可观测>
  }
  任务域: {
    列表(): Promise<任务域任务[]>
    /** 领取训练任务并绑定新开的对话 */
    领取(id: string, 会话id: string): Promise<任务域任务 | null>
    /** 用户确认这单训练完成后标记 */
    完成(id: string): Promise<任务域任务 | null>
    情报(): Promise<任务域情报概览>
    /** 联网采集 → 模型提炼 → 生成训练任务；返回本次摘要 */
    采集情报(): Promise<操作结果>
    忽略情报(id: string): Promise<void>
    设置自动采集(开启: boolean): Promise<void>
  }
  工具: {
    清单(): Promise<工具卡片[]>
    /** 用当前模型跑一组工具选择用例，只选择不执行，不产生文件或命令副作用 */
    评测(): Promise<工具评测结果[]>
    最近评测(): Promise<工具评测结果[]>
  }
  浏览器: {
    打开(地址?: string, 边界?: 浏览器边界): Promise<内置网页状态>
    设置边界(边界: 浏览器边界): Promise<void>
    设可见(可见: boolean): Promise<void>
    状态(): Promise<内置网页状态>
    /** 原生视图诊断：宿主、挂载、可见与边界 */
    视图诊断(): Promise<{
      宿主: boolean
      活动标签: string
      可见: boolean
      已挂载: boolean
      边界: { x: number; y: number; width: number; height: number } | null
      挂起: boolean
    }>
    /** 订阅主进程推送的完整浏览器状态；返回取消订阅函数 */
    订阅状态(回调: (状态: 内置网页状态) => void): () => void
    后退(): Promise<void>
    前进(): Promise<void>
    刷新(): Promise<void>
    停止(): Promise<void>
    关闭(): Promise<void>
    提取正文(): Promise<内置网页正文>
    打开外部(): Promise<void>
    新建标签(地址?: string): Promise<内置网页状态>
    切换标签(id: string): Promise<内置网页状态>
    关闭标签(id: string): Promise<内置网页状态>
    /** 释放后台标签的渲染进程；地址、标题与前进后退记录保留，点回标签时重建 */
    挂起标签(id: string): Promise<内置网页状态>
    /** 唤醒被挂起的标签并恢复地址、前进后退与滚动位置 */
    唤醒标签(id: string): Promise<内置网页状态>
    /** 关闭除指定标签以外的其他标签；固定标签保留 */
    关闭其他标签(id: string): Promise<内置网页状态>
    /** 把标签移动到指定序号（按当前标签条顺序计算） */
    移动标签(id: string, 目标序: number): Promise<内置网页状态>
    /** 设置固定、静音或分组元数据 */
    设置标签(id: string, 选项: { 固定?: boolean; 静音?: boolean; 分组?: string; 分组名?: string }): Promise<内置网页状态>
    /** 捕获活动标签缩略图，并返回全部标签的最近缩略图（data URL） */
    捕获缩略图(): Promise<Record<string, string>>
    /** 当前活动页进入/退出阅读模式 */
    切换阅读模式(开启: boolean): Promise<内置网页状态>
    查找(关键词: string): Promise<内置网页状态>
    停止查找(): Promise<void>
    设缩放(倍数: number): Promise<内置网页状态>
    打印(): Promise<void>
    导出PDF(): Promise<string>
    历史(): Promise<浏览器记录[]>
    清空历史(): Promise<void>
    书签们(): Promise<浏览器记录[]>
    加书签(): Promise<浏览器记录[]>
    删书签(id: string): Promise<浏览器记录[]>
    答复权限(允许: boolean, 记住: boolean): Promise<void>
    /** 已记住的站点权限，按站点分组展开 */
    权限们(): Promise<浏览器权限项[]>
    /** 撤销某个站点的单个权限；键为空时撤销该站点全部权限 */
    撤销权限(来源: string, 键?: string): Promise<浏览器权限项[]>
    /** 当前下载保存目录 */
    下载目录(): Promise<string>
    /** 选择下载保存目录；取消时返回原目录 */
    选择下载目录(): Promise<string>
    取消下载(id: string): Promise<void>
    打开下载位置(id: string): Promise<void>
    打开下载文件(id: string): Promise<void>
    清空下载(): Promise<void>
  }
  办公: {
    打开窗口(路径: string): Promise<void>
    系统打开(路径: string): Promise<string>
  }
  编码: {
    概览(): Promise<编码工作区概览>
    选择目录(): Promise<编码工作区概览>
    列目录(相对路径: string): Promise<编码文件条目[]>
    读取(相对路径: string): Promise<编码文件内容>
    搜索(关键词: string, 相对路径?: string, 上限?: number): Promise<编码搜索命中[]>
    保存(相对路径: string, 内容: string, 修订: number): Promise<编码保存结果>
    新建(相对路径: string, 内容: string): Promise<编码保存结果>
    移动(原路径: string, 新路径: string, 修订?: number): Promise<编码移动结果>
    删除(相对路径: string, 修订?: number): Promise<编码删除结果>
    批量移动(路径们: string[], 目标目录: string): Promise<编码批量文件结果>
    批量复制(路径们: string[], 目标目录: string): Promise<编码批量文件结果>
    批量删除(路径们: string[]): Promise<编码批量文件结果>
    启动Shell(): Promise<编码Shell会话>
    执行Shell(id: string, 命令: string): Promise<编码Shell执行结果>
    关闭Shell(id: string): Promise<操作结果>
    最近变更(): Promise<编码批量变更集 | null>
    撤回变更(): Promise<编码批量撤回结果>
    Git状态(): Promise<编码Git状态>
    Git差异(相对路径: string): Promise<编码Git差异>
    Git历史(): Promise<编码Git历史>
    Git提交(哈希: string): Promise<编码Git提交详情>
    Git分支列表(): Promise<编码Git分支列表>
    Git暂存(路径们: string[]): Promise<操作结果>
    Git取消暂存(路径们: string[]): Promise<操作结果>
    Git提交变更(消息: string): Promise<编码Git提交结果>
    Git切换分支(分支: string): Promise<操作结果>
    /** 按当前光标位置查询定义与引用；行、列从 1 开始 */
    语义跳转(相对路径: string, 行: number, 列: number): Promise<编码语义跳转结果>
    符号索引(上限?: number): Promise<符号索引>
    符号引用(名称: string): Promise<符号引用结果>
    测试映射(路径们: string[]): Promise<测试映射结果>
  }
  知识库: {
    列表(): Promise<知识文档摘要[]>
    集合列表(): Promise<知识集合摘要[]>
    统计(): Promise<知识库统计>
    新建集合(名称: string): Promise<知识集合摘要>
    设文档集合(标题: string, 集合: string): Promise<number>
    删除集合(名称: string): Promise<number>
    添加(标题: string, 来源: string, 全文: string, 集合?: string): Promise<number>
    删除(标题: string): Promise<void>
    清空(): Promise<void>
    检索(查询: string, 上限?: number, 集合?: string | string[]): Promise<知识片段[]>
    /** 读取一篇文档的片段，供列表内预览 */
    文档片段(标题: string, 上限?: number): Promise<知识片段[]>
    /** 本地嵌入模型与语义检索状态 */
    嵌入状态(): Promise<知识库嵌入状态>
    /** 本地 Cross-Encoder 重排状态 */
    重排状态(): Promise<知识库重排状态>
    /** 用当前模型为指定文档重新生成摘要；不传标题时补齐所有抽取式摘要 */
    生成摘要(标题?: string): Promise<{ 更新: number; 失败: number; 说明: string }>
    /** 覆盖文档标签 */
    设文档标签(标题: string, 标签: string[]): Promise<number>
    /** 外部知识库连接器列表 */
    连接器列表(): Promise<知识连接器[]>
    /** 新建或更新外部知识库连接器 */
    保存连接器(输入: { id?: string; 名称: string; 类型: 知识连接器类型; 启用: boolean; 配置: 知识连接器配置 }): Promise<知识连接器>
    删除连接器(id: string): Promise<void>
    /** 立即同步一个连接器；不传 id 时同步全部启用的连接器 */
    同步连接器(id?: string): Promise<知识同步状态[]>
    /** 订阅连接器同步状态，返回取消订阅函数 */
    订阅同步(回调: (状态: 知识同步状态) => void): () => void
    /** 按当前全部文档重建向量索引 */
    重建向量索引(): Promise<向量重建结果>
    /** 按现有文档全文重建概念索引，返回写入的片段数 */
    重建概念索引(): Promise<number>
    /** 选文件夹并自动扫描入库；传路径时直接索引该目录（自检用），不弹系统选择框 */
    索引文件夹(路径?: string): Promise<索引结果>
    /** 取消当前正在运行的文件夹索引；没有运行时返回 false */
    取消索引(): Promise<{ 已取消: boolean }>
    /** 订阅索引进度，返回取消订阅函数 */
    进度(回调: (状态: 索引进度) => void): () => void
  }
  技能: {
    列表(): Promise<技能信息[]>
    读取(file: string): Promise<技能详情 | null>
    保存(输入: 技能写入): Promise<技能详情>
    导入文件(): Promise<技能详情 | null>
    导入文件夹(): Promise<技能详情 | null>
    /** 拖入 .zip 后按二进制内容导入 */
    导入压缩包(名称: string, 数据: ArrayBuffer): Promise<技能详情>
    /** 拖入 .md 后直接按原文导入 */
    导入文本(名称: string, 原文: string): Promise<技能详情>
    导入网址(网址: string): Promise<技能详情>
    删除(file: string): Promise<void>
    安装(file: string): Promise<技能信息>
    卸载(file: string): Promise<void>
    启用(file: string, 启用: boolean): Promise<技能信息>
    脚本列表(file: string): Promise<string[]>
    运行脚本(file: string, 脚本: string, 参数?: string): Promise<操作结果>
  }
  本地工具: {
    列表(): Promise<本地工具信息[]>
    保存(输入: 本地工具写入): Promise<本地工具信息>
    安装(id: string): Promise<本地工具信息>
    卸载(id: string): Promise<void>
    启用(id: string, 启用: boolean): Promise<本地工具信息>
    删除(id: string): Promise<void>
  }
  插件: {
    /** 选择本地 JSON 或文件夹，返回可合并进设置的外部插件条目 */
    导入文件(): Promise<外部插件配置[]>
    导入文件夹(): Promise<外部插件配置[]>
    /** 拖入 .json 后按原文解析 */
    导入文本(名称: string, 原文: string): Promise<外部插件配置[]>
    /** 读取本机已保存的 MCP 插件配置 */
    列表(): Promise<外部插件配置[]>
    /** 保存单个 MCP 配置；启用为 true 时立即启用 */
    保存(名称: string, 配置: 外部插件配置, 启用?: boolean): Promise<插件安装结果>
    /** 切换已保存 MCP 插件的启用状态 */
    启用(名称: string, 启用: boolean): Promise<插件安装结果>
  }
  内库: {
    /** 用当前模型生成 SKILL.md 并导入功法库，返回已启用的功法详情 */
    生成功法(描述: string): Promise<技能详情>
    /** 用当前模型生成客卿 JSON 并保存到客卿库，默认停用 */
    生成客卿(描述: string): Promise<专家个性信息>
    /** 用当前模型生成 MCP 配置，只返回预览，不落盘 */
    生成法宝(描述: string): Promise<外部插件配置[]>
    /** 把外部市场条目的英文名称、简介、分类和标签本地化为简体中文 */
    本地化(条目们: 市场本地化输入[]): Promise<市场本地化结果[]>
    /** 经主进程安全拉取外部图标并转为 data URL；失败返回空串，由界面回退首字 */
    图标(地址: string): Promise<string>
  }
  市场: {
    列表(): Promise<外部市场配置[]>
    保存(输入: 外部市场写入): Promise<外部市场配置[]>
    /** 从网址识别并接入市场；成功后写入外部市场配置 */
    接入网址(输入: 外部市场网址接入): Promise<外部市场接入结果>
    删除(id: string): Promise<外部市场配置[]>
    测试(输入: 外部市场写入): Promise<市场接入测试结果>
    /** 按市场 id 搜索技能；关键词为空时返回当前页热门技能 */
    技能搜索(市场id: string, 关键词: string, 分类?: string, 选项?: 技能市场查询): Promise<技能市场结果>
    /** 从指定市场安装到本机技能库；默认停用，需用户确认后再启动 */
    技能安装(市场id: string, 条目id: string, 展示?: 安装展示): Promise<技能信息>
    /** 按市场 id 搜索专家；关键词为空时返回热门专家 */
    专家搜索(市场id: string, 关键词: string, 分类?: string): Promise<专家市场结果>
    /** 从指定市场安装到本机客卿库；默认停用，需用户确认后再启用 */
    专家安装(市场id: string, 条目id: string, 展示?: 安装展示): Promise<专家个性信息>
    /** 把 SkillHub 专家包拆成若干客卿并组成客卿团；默认停用 */
    专家团安装(市场id: string, 条目id: string, 展示?: 安装展示): Promise<专家团生成结果>
    /** 按市场 id 搜索插件或工具；关键词为空时返回最新条目 */
    插件搜索(市场id: string, 关键词: string, 筛选?: string): Promise<插件市场结果>
    /** 安装插件到本机 MCP；启用为 true 时安装后立即启用 */
    插件安装(市场id: string, 条目id: string, 启用?: boolean, 条目?: 插件市场条目, 展示?: 安装展示): Promise<插件安装结果>
  }
  资源汇聚: {
    概览(): Promise<资源汇聚概览>
    开始采集(输入: 资源采集输入): Promise<资源采集任务>
    取消采集(任务id: string): Promise<资源采集任务>
    保存规则(站点id: string, 规则: Partial<爬取规则配置>): Promise<资源站点信息>
    安装(资源id: string, 版本?: string): Promise<资源安装结果>
    删除站点(站点id: string): Promise<资源汇聚概览>
    删除资源(资源id: string): Promise<资源汇聚概览>
  }
  专家个性: {
    列表(): Promise<专家个性信息[]>
    保存(输入: 专家个性写入): Promise<专家个性信息>
    启用(id: string, 启用: boolean): Promise<专家个性信息>
    删除(id: string): Promise<void>
    /** 专家与个性分开导入：类型只接受「专家」或「个性」 */
    导入文件(类型: 专家个性类型): Promise<专家个性导入结果>
    导入文件夹(类型: 专家个性类型): Promise<专家个性导入结果>
    导入文本(类型: 专家个性类型, 名称: string, 原文: string): Promise<专家个性导入结果>
  }
  专家团: {
    列表(): Promise<专家团信息[]>
    /** 当前可分配给专家的只读工具；名称是真实授权键，标签只用于界面 */
    工具清单(): Promise<专家工具项[]>
    保存(输入: 专家团写入): Promise<专家团信息>
    删除(id: string): Promise<专家团信息[]>
    运行记录(团队id?: string): Promise<专家团运行记录[]>
    清空运行记录(团队id?: string): Promise<专家团运行记录[]>
    /** 把该团最近记录导出为 Markdown/CSV/JSON，返回数据根“导出”目录下的文件路径 */
    导出运行记录(团队id: string, 选项?: 专家团导出选项): Promise<专家团导出结果>
    /** 跨轮累计 token；未传团队 id 时返回全部团队 */
    累计用量(团队id?: string): Promise<专家团累计用量[]>
    重置累计用量(团队id: string): Promise<专家团累计用量[]>
  }
  连接器: {
    列表(): Promise<连接器信息[]>
    保存(输入: 连接器写入): Promise<连接器信息>
    删除(id: string): Promise<连接器信息[]>
    /** 用表单当前值测试；不传密码时复用已保存凭据 */
    测试(输入: 连接器写入): Promise<连接器测试结果>
    同步(id: string): Promise<连接器同步结果>
    条目(id?: string): Promise<连接器条目[]>
    /** SMTP 连接器真实发信 */
    发信(id: string, 输入: 连接器发信输入): Promise<连接器发信结果>
    /** WebDAV 上传本地文件 */
    上传(id: string, 输入: 连接器上传输入): Promise<连接器动作结果>
    /** CalDAV 创建日历事件 */
    建日历(id: string, 输入: 连接器日历事件输入): Promise<连接器动作结果>
    选择上传文件(): Promise<string | null>
  }
  自改造: {
    状态(会话id?: string): Promise<自改造状态>
    列表(): Promise<改造版本[]>
    创建(原因: string): Promise<改造版本>
    回滚(id: string): Promise<操作结果>
    校验(id?: string): Promise<操作结果>
  }
  进化: {
    状态(): Promise<进化状态>
    跑闭环(选项?: { 严格?: boolean; 失败轨迹?: string; 回写?: boolean }): Promise<进化闭环结果>
    跑进化场(选项?: { 失败轨迹?: string; 候选数?: number; 严格?: boolean; 回写?: boolean }): Promise<进化进化场结果>
    按目标进化(目标: string, 选项?: { 候选数?: number; 严格?: boolean; 回写?: boolean }): Promise<进化目标记录>
    快照(): Promise<改造版本[]>
    回滚(id: string): Promise<操作结果>
    工具库(): Promise<进化工具[]>
    生成工具(名称: string, 描述: string, 类型?: '文本统计' | '哈希' | 'JSON校验'): Promise<进化工具>
    基因校验(): Promise<进化基因校验>
    基因看板(): Promise<进化基因看板>
    清零(): Promise<操作结果>
    自博弈(课程?: string): Promise<进化自博弈记录>
    审计校验(): Promise<进化审计校验>
    巡检(选项?: 巡检选项): Promise<巡检结果>
    巡检最近(): Promise<巡检结果 | null>
  }
  系统: {
    总线统计(): Promise<总线通道统计[]>
    总线最近(条数?: number): Promise<总线调用记录[]>
    总线模块汇总(): Promise<总线模块汇总[]>
  总线前缀汇总(): Promise<总线前缀汇总[]>
    内核健康(): Promise<内核健康快照 | null>
    选择附件(): Promise<附件内容[]>
    选择文件夹附件(): Promise<附件内容[]>
    检索上下文(目录: string, 查询: string, 类型: 对话上下文类型): Promise<对话上下文条目[]>
    读取上下文附件(目录: string, 条目: 对话上下文条目): Promise<附件内容>
    解析拖拽附件(名称: string, 数据: Uint8Array): Promise<附件内容>
    打开路径(路径: string): Promise<void>
    /** 读取任务产物的内联预览；图片/PDF 返回 dataUrl，文本返回源码 */
    读取预览(路径: string): Promise<文件预览结果>
    选择工作目录(当前: string): Promise<string | null>
    版本(): Promise<string>
    /** 版本、运行时、主机、安装类型、数据根与设备标识 */
    应用信息(): Promise<应用信息>
    健康检查(): Promise<操作结果>
    检查程序更新(更新源?: string): Promise<更新检查结果>
    安装程序更新(更新源?: string): Promise<操作结果>
    打开崩溃日志(): Promise<void>
    /** 读取最近日志尾部，供诊断页展示 */
    读取日志(行数?: number): Promise<string>
    /** 发送一条系统通知，验证通知开关与声音设置 */
    测试通知(): Promise<操作结果>
    /** 用当前代理配置做一次真实连通性自检，返回可读结论 */
    网络自检(): Promise<操作结果>
    /** 开关灵宠悬浮窗 */
    设置桌宠(开启: boolean, 缩放?: number, 形象?: string): Promise<操作结果>
    /** 取桌宠形象图片（data URL，空串表示仅默认「识」字球） */
    伙伴形象(形象: string): Promise<{ 图: string }>
    桌宠状态(状态: string, 提示?: string): Promise<void>
    复制文本(文本: string): Promise<void>
    读取剪贴板文本(): Promise<string>
    设置标题栏主题(深色: boolean): Promise<void>
    /** 扩展主窗口左右边界，让神识列表与结果工作区连接在主窗口外侧。 */
    设置外侧面板(左: number, 右: number): Promise<{ 左: number; 右: number }>
    /** 锚定窗口左沿调整神识列表宽度，让拖动分割线时面板跟手 */
    调整左外侧宽(左: number): Promise<{ 左: number; 右: number }>
    /** 锚定窗口右沿调整右侧工作区宽度，让拖动分割线时面板跟手 */
    调整右外侧宽(右: number): Promise<{ 左: number; 右: number }>
    /** 目录通道：列出所有读写/存储/加载/备份目录 */
    目录通道(): Promise<目录通道概览>
    /** 统一数据根目录的当前落点与分类 */
    数据根信息(): Promise<数据根信息>
    /** 每日自动备份的固定落点（系统用户数据目录，不在安装目录内） */
    自动备份目录(): Promise<string>
    /** 更换数据根目录：复制旧数据、校验、写定位文件并重启 */
    切换数据目录(路径: string): Promise<操作结果>
    /** 选择任意目录（导入/导出/备份等），返回绝对路径或 null */
    选择目录(标题: string, 当前: string): Promise<string | null>
    /** 全屏截图并进入框选：返回屏幕位图 dataURL */
    开始截图(): Promise<{ 图片: string; 宽: number; 高: number }>
    /** 结束截图状态，恢复主窗口 */
    退出截图(): Promise<void>
    /** 自绘标题栏的窗口控制；原生标题栏按钮已关闭 */
    窗口控制: {
      最小化(): Promise<void>
      切换最大化(): Promise<boolean>
      关闭(): Promise<void>
      是否最大化(): Promise<boolean>
      /** 自绘拖动：按住标题条时调用，主进程按光标跟随移动窗口 */
      开始拖动(): Promise<void>
      停止拖动(): Promise<void>
    }
  }
  语音: {
    合成(文本: string, 提供商?: string): Promise<语音合成结果>
    合成状态(强制刷新?: boolean): Promise<语音合成状态>
    转写状态(): Promise<语音转写状态>
    安装转写(档位?: 'tiny' | 'base' | 'small' | 'medium' | 'large'): Promise<操作结果>
    识别(音频: string, mimeType?: string, 语言?: string, 时长毫秒?: number): Promise<操作结果 & { 文本?: string }>
  }
  数据: {
    导出会话(会话id: string, 格式?: 导出格式): Promise<操作结果>
    导出全部会话(格式?: 导出格式): Promise<操作结果>
    /** 导出知识库全部文档；Markdown 便于阅读，JSON 保留元数据与完整正文 */
    导出知识库(格式?: 'md' | 'json', 目标?: string): Promise<操作结果>
    /** 各数据库的 schema_version，用于迁移排查 */
    架构版本(): Promise<Array<{ 库: string; 版本: number; 更新时间: number }>>
    备份数据(): Promise<操作结果>
    生成诊断包(): Promise<操作结果>
    恢复备份(): Promise<操作结果>
    /** 统计可清理缓存；只统计可重建数据，不包含对话、知识库文档、设置与密钥 */
    缓存信息(): Promise<缓存信息>
    /** 清理缓存；返回实际释放空间与删除文件数。传入分类键时只清理该分类 */
    清除缓存(键?: string): Promise<清除缓存结果>
  }
  /** 主窗口设置抽屉：打开/定位由主进程转发，设置变更跨窗口广播 */
  设置窗口: {
    打开(选项?: { 页?: string; 模型id?: string }): Promise<{ ok: boolean }>
    关闭(): Promise<void>
    /** 设置写入后通知主窗口重新读取设置（主题、模型库等即时生效） */
    广播变更(): Promise<void>
    /** 主进程要求主窗口打开设置抽屉，并定位到指定页/模型 */
    在打开(回调: (选项: { 页?: string; 模型id?: string }) => void): () => void
    /** 主进程要求主窗口关闭设置抽屉 */
    在关闭(回调: () => void): () => void
    /** 兼容旧设置窗口的定位事件；抽屉模式下通常不再触发 */
    在定位(回调: (选项: { 页?: string; 模型id?: string }) => void): () => void
    /** 设置抽屉内改完设置后，监听主进程广播 */
    在变更(回调: () => void): () => void
    /** 从设置抽屉跳到主窗口的对话 / 成长 / 编码 / 悬赏 / 浏览器页 */
    去主页面(页: string): Promise<void>
  }
  事件: {
    聊天(回调: (事件: 聊天事件) => void): () => void
    通知声音(回调: (声音: string) => void): () => void
    确认(回调: (请求: 确认请求) => void): () => void
    确认取消(回调: (数据: { id: string; 会话id: string }) => void): () => void
    自改造(回调: (事件: 自改造事件) => void): () => void
    快速提问(回调: (文本: string) => void): () => void
    提醒(回调: (条目: 提醒条目) => void): () => void
    会话更新(回调: (数据: { conversationId: string }) => void): () => void
    对话队列(回调: (状态: 对话队列状态) => void): () => void
    任务域(回调: (数据: { 新发布: number }) => void): () => void
    /** 任务成功/失败/停止/中断的终态事件，同一任务同一终态只触发一次 */
    任务状态(回调: (数据: 任务状态事件) => void): () => void
    /** 专家团运行记录落盘后广播；团队 id 与本轮记录 id，用于设置页实时刷新 */
    专家团记录(回调: (数据: { 团队id: string; 记录id: string }) => void): () => void
    /** 后台连接器同步完成；设置页据此更新列表和当前条目，不必手动刷新 */
    连接器更新(回调: (数据: { id: string; ok: boolean; message: string }) => void): () => void
    /** MCP 连接日志写入后广播；设置页据此实时刷新日志列表 */
    MCP日志(回调: (数据: { 时间: number; 服务器: string; 事件: string }) => void): () => void
    /** 从设置窗口请求主窗口切到指定会话 */
    打开会话(回调: (数据: { 会话id: string }) => void): () => void
    /** 市场条目安装进度：下载、解压、写入与失败阶段都会上报 */
    市场安装进度(回调: (进度: 市场安装进度) => void): () => void
  }
  快速窗: {
    提交(文本: string): Promise<{ ok: boolean }>
    关闭(): Promise<{ ok: boolean }>
  }
  确认回复(id: string, 同意: boolean, 范围?: '一次' | '本会话'): Promise<void>
  /** ask_user_question 工具弹窗回传 */
  结构化提问回复(id: string, 回答: string | string[], 自定义输入?: string): Promise<void>
  结构化提问取消(id: string): Promise<void>
}


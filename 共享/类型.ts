/**
 * 共享类型定义：主进程与渲染进程共用，保证两端数据契约一致。
 */

export type 会话角色 = 'system' | 'user' | 'assistant' | 'tool'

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
import type {
  接入应用输入,
  接入应用结果,
  接入方案,
  接入方案输入,
  接入向导快照
} from './接入向导'
import type { 符号索引, 符号引用结果, 测试映射结果 } from './符号图'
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

/** AI 操作确认策略：始终=每个工具都先问；按需=高风险操作才问；全部=不再询问，但仍拦截绝对禁止操作 */
export type AI操作询问级别 = '始终' | '按需' | '全部'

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
  /** 读写长期记忆 */
  长期记忆: boolean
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
  长期记忆: true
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
  /** 可选强调色，空串表示用默认蓝 */
  color?: string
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

/** 长期记忆条目 */
export interface 记忆条目 {
  id: number
  content: string
  category: string
  tags: string
  importance: number
  createdAt: number
  updatedAt: number
  useCount: number
}

/** 记忆召回解释：命中的记忆、得分与可读理由 */
export interface 记忆召回解释 {
  条目: 记忆条目
  得分: number
  命中片段: string[]
  理由: string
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

/** 炼神任务：侧栏「炼神」里的训练悬赏，按计划自动发布 */
export type 炼神任务状态 = '待发布' | '已发布' | '已领取' | '已完成'

export interface 炼神任务 {
  id: string
  标题: string
  说明: string
  提示词: string
  标签: string[]
  难度: '入门' | '进阶' | '高阶'
  /** 这单主要训练哪一类能力，例如 推理 / 工具 / 记忆 */
  方向: string
  预计分钟: number
  状态: 炼神任务状态
  计划发布: number
  发布时间: number
  领取时间: number
  会话id: string
  /** 来自情报流水线的任务会带上情报 id，便于回溯来源 */
  来源?: string
  创建时间: number
}

/** 炼神情报：从网络收集、经模型提炼后转成训练任务的素材 */
export type 炼神情报状态 = '新' | '已用' | '忽略'

export interface 炼神情报 {
  id: string
  标题: string
  摘要: string
  来源: string
  链接: string
  标签: string[]
  分数: number
  状态: 炼神情报状态
  采集时间: number
  引用任务数: number
}

export interface 炼神情报概览 {
  列表: 炼神情报[]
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
  允许互联网: boolean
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
  允许互联网: boolean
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
  允许互联网: boolean
  命令超时毫秒: number
  最大输出字节: number
  安全级别: string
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
  阶段: '扫描完成' | '解析中' | '完成'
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
}

/** 知识库集合摘要 */
export interface 知识集合摘要 {
  name: string
  文档数: number
  块数: number
}

/** 知识库检索片段 */
export interface 知识片段 {
  id: number
  title: string
  source: string
  content: string
  score: number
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

/** 界面主题 */
export type 界面主题 = '跟随系统' | '浅色' | '深色' | '动态' | '数码风' | '漫画风' | '极简风'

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
 * - llama.cpp：外部 llama-server HTTP 服务，小M 负责按目录登记与自动起停
 * - openai：OpenAI 兼容接口（云端或其他 HTTP 服务）
 */
export type 模型运行器 = '内置GGUF' | 'llama.cpp' | 'openai'

/** 运行器概览条目（设置界面展示与就绪判断用） */
export interface 运行器信息 {
  键: 模型运行器
  名称: string
  说明: string
  /** 该类运行器的文件目录（自动创建在 本地模型/运行器 下） */
  目录: string
  /** 是否需要小M 托管一个本地进程 */
  托管进程: boolean
  /** 是否就绪：内置 GGUF 需要 node-llama-cpp 可用；llama.cpp 需要目录里有 llama-server 可执行文件 */
  就绪: boolean
  就绪说明: string
  /** 托管可执行文件的绝对路径（未找到时为空） */
  可执行文件: string
}

/** 运行器总览 */
export interface 运行器概览 {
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
export interface 目录通道概览 {
  条目: 目录通道条目[]
}

/** 数据根目录下的一类落点 */
export interface 数据根分类 {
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

/** OpenClaw 同构设置：通知订阅分类 */
export interface 开放爪通知分类 {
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

/** OpenClaw 同构设置：本机可提供给代理的节点能力 */
export interface 开放爪节点能力 {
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
export interface 开放爪文件夹权限 {
  路径: string
  访问: '只读' | '读写' | '禁止'
}

/** 与 OpenClaw Companion 设置页同构的扩展设置；全部落在设置库同一个 JSON 内 */
export interface 开放爪设置 {
  常规: {
    自动启动: boolean
    全局热键: boolean
    显示通知: boolean
    通知声音: '默认' | '清脆' | '沉稳' | '柔和' | '关闭'
    通知分类: 开放爪通知分类
    桌面伙伴: boolean
    桌面伙伴缩放: number
    使用网关聊天: boolean
    聊天显示工具调用: boolean
    聊天显示思考: boolean
    /** 当前一轮还在生成时，新消息的处理方式：引导=先停下再按新方向继续；队列=等本轮结束后依次发送 */
    多条消息跟进: '引导' | '队列'
    /** 在聊天正文里选中文字后，显示轻量的 AI 操作条 */
    AI划词工具栏: boolean
    启用诊断: boolean
  }
  网关: {
    模式: '本地' | '远程'
    自动启动本地网关: boolean
    名称: string
    地址: string
    令牌: string
    节点模式: boolean
    节点能力: 开放爪节点能力
    捕获同意超时秒: number
  }
  权限: {
    屏幕捕获: boolean
    麦克风: boolean
    摄像头: boolean
    位置: boolean
    默认操作: '询问' | '允许' | '拒绝'
    可执行白名单: string[]
    MCP服务器: boolean
  }
  沙盒: {
    节点沙盒: boolean
    操作系统沙箱: boolean
    安全级别: '严格' | '平衡' | '开放'
    文件夹: 开放爪文件夹权限[]
    剪贴板: '禁止' | '只读' | '读写'
    允许互联网: boolean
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
  诊断: {
    OpenTelemetry协议: 'grpc' | 'http'
    OpenTelemetry端点: string
  }
}

/** 默认 OpenClaw 同构设置；文件夹由设置仓库按本机用户目录补齐 */
export const 默认开放爪设置: 开放爪设置 = {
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
    使用网关聊天: true,
    聊天显示工具调用: true,
    聊天显示思考: true,
    多条消息跟进: '队列',
    AI划词工具栏: true,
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
    屏幕捕获: true,
    麦克风: true,
    摄像头: false,
    位置: false,
    默认操作: '询问',
    可执行白名单: [],
    MCP服务器: false
  },
  沙盒: {
    节点沙盒: true,
    操作系统沙箱: true,
    安全级别: '开放',
    文件夹: [],
    剪贴板: '禁止',
    允许互联网: true,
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
  },
  诊断: {
    OpenTelemetry协议: 'grpc',
    OpenTelemetry端点: ''
  }
}

/** OpenClaw 网关连接状态；由主进程真实握手后回填，不做界面假数据 */
export interface 开放爪网关状态 {
  已连接: boolean
  连接中: boolean
  地址: string
  名称: string
  令牌来源: '设置' | 'OpenClaw 配置' | '无'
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
export interface 开放爪代理摘要 {
  id: string
  名称: string
  默认: boolean
  模型: string
  工作区: string
}

export interface 开放爪会话摘要 {
  key: string
  sessionId: string
  名称: string
  代理: string
  更新时间: number | null
  消息数: number
  归档: boolean
}

export interface 开放爪模型摘要 {
  id: string
  名称: string
  提供商: string
  可用: boolean
}

export interface 开放爪节点摘要 {
  id: string
  名称: string
  平台: string
  在线: boolean
  能力: string[]
  命令: string[]
}

/** 网关聊天一步的流式回调；与本地聊天事件共用同一套界面事件 */
export interface 开放爪聊天回调 {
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
/** 单个工具的授权粒度：按工具名覆盖类别开关 */
export type 工具授权值 = '允许' | '询问' | '拒绝'

export interface 工具权限项 {
  名称: string
  说明: string
  /** 能力类别，无类别时为空 */
  类别: string
  /** 该工具受哪个能力开关控制；空串表示不受能力开关约束（如 MCP 外部工具） */
  能力?: keyof 工具权限开关 | ''
  /** 实际生效值 */
  当前: 工具授权值
  /** 未设置时的默认值 */
  默认: 工具授权值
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
  /** 自定义对话接口路径；可填 chat/completions 或完整 URL，留空用默认 */
  modelPath: string
  /** 自定义请求头 JSON，例如 {"x-api-key":"..."}；键值必须是字符串 */
  modelHeaders: string
  /** 自定义模型列表路径；可填 models 或完整 URL，留空用默认 */
  modelsPath: string
  temperature: number
  maxAgentSteps: number
  /** 单轮运行 token 硬上限；0 表示按上下文预算自动计算 */
  智能体最大Token?: number
  /** 单轮运行墙钟分钟上限；0 表示使用 30 分钟兜底 */
  智能体最大分钟?: number
  contextMessages: number
  workingDir: string
  /** 「编码工作区」当前打开的本地文件夹；空串表示尚未选择 */
  编码工作区目录?: string
  /** 新建会话默认使用的 AI 权限 */
  defaultPermission: AI权限
  /** AI 工具操作的确认策略 */
  操作询问级别: AI操作询问级别
  /** 用户自定义的系统级快捷键 */
  快捷键: 快捷键设置
  /** 按类别放行的工具能力；与三层权限叠加生效 */
  工具权限: 工具权限开关
  /** 按工具名的单点授权；未设置的按只读=允许、其余=询问 */
  工具授权?: Record<string, 工具授权值>
  /** 当前正在使用的模型库条目 id；空表示尚未迁移或尚未选择 */
  当前模型配置id: string
  /** 运行模式：云端 / 本地 / 混合；切换后下一条消息立即按新模式选模型 */
  运行模式: 运行模式
  /** 思考强度：低（关闭思考）/ 中（模型默认）/ 高（要求详尽推理） */
  思考强度: 思考强度
  /** 本次请求由哪个运行器执行；由当前模型的来源与显式运行器决定 */
  当前模型运行器: 模型运行器
  /** 内置 GGUF 运行器当前使用的模型文件绝对路径 */
  当前本地模型路径: string
  /** 本地模型推理批大小，越大吞吐越高但更吃内存 */
  本地批大小: number
  /** 本地模型上下文长度，同时决定 KV 缓存占用 */
  本地上下文长度: number
  /** 卸载到 GPU 的层数；0 表示纯 CPU，99 表示尽量全部卸载 */
  本地GPU层数: number
  /** CPU 推理线程数；0 表示由运行时自动选择 */
  本地线程数: number
  /** 是否启用 Flash Attention；自动由运行时按后端能力决定 */
  本地FlashAttention: boolean
  /** 是否使用 mmap 加载权重，降低启动内存峰值 */
  本地内存映射: boolean
  /** 常驻保留：开启后不主动空闲回收已加载模型，首问不再等待加载 */
  本地常驻保留: boolean
  /** 导出（会话导出、诊断包）默认目录；留空用数据目录下的导出文件夹 */
  导出目录: string
  /** 数据备份默认目录；留空用数据目录下的备份文件夹 */
  备份目录: string
  /** 本地模型唯一仓库目录；默认在安装目录下的“本地模型” */
  本地模型目录: string
  /** llama.cpp 引擎可执行文件（llama-server.exe）绝对路径；留空则到运行器目录里自动查找 */
  本地引擎路径: string
  /** 交给 CPU 的 MoE 专家层数（llama.cpp 的 --n-cpu-moe）；0 表示不启用，适合显存小、跑 MoE 大模型 */
  本地引擎CPU专家层: number
  /** KV 缓存量化类型：f16 / q8_0 / q4_0；q8_0 约省一半缓存内存 */
  本地引擎KV缓存: string
  /** 并行请求槽位（llama.cpp 的 -np）；1 最省内存 */
  本地引擎并行槽: number
  /** 附加启动参数，原样追加到命令行，例如 --no-mmap */
  本地引擎附加参数: string
  /** 启动小M 时自动拉起此前在用的本地引擎 */
  本地引擎自动启动: boolean
  /** 是否把工具定义发给本地引擎（llama-server 编工具语法时可能长时间卡住，默认关闭） */
  本地引擎工具调用: boolean
  /** 推理后端层：是否按硬件与模型自动规划运行参数 */
  推理自动调优: boolean
  /** 最近一次「接入模型」向导落地的配置摘要（JSON 字符串，只用于展示，不参与运行） */
  模型接入最近配置: string
  /** 推理后端层：当前选中的后端引擎（内置GGUF / llama.cpp / Ollama / LM Studio） */
  推理后端: string
  /** 推理后端层：对外提供的 OpenAI 兼容服务 */
  推理服务启用: boolean
  推理服务端口: number
  推理服务令牌: string
  推理并发上限: number
  推理排队上限: number
  /** 整轮推理并发上限：同时推进的会话任务数量（只统计用户手动发起的会话） */
  对话并发上限: number
  /** 整轮推理排队上限：并发已满时最多排队多少个会话；0 表示队列满后直接拒绝 */
  对话排队上限: number
  /** MCP 服务器配置（JSON：{ "servers": [ ... ] }） */
  推理MCP配置: string
  /** 外部市场接入配置（JSON 数组，包含内置与用户添加的市场） */
  外部市场配置: string
  推理MCP启用: boolean
  /** 浏览器自动化：Chrome/Edge 调试端口 */
  推理CDP端口: number
  推理CDP自动连接: boolean
  推理多智能体启用: boolean
  /** 模型运行器根目录：下面按 内置GGUF / llama.cpp / 云端接口 分类存放运行器文件；默认 D:\AI模型\运行器 */
  运行器根目录: string
  /** 小M 自有网关：所有云端模型统一经 Rust 网关调度 */
  自有网关启用: boolean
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
  evolutionEnabled: boolean
  evolutionTime: string
  manifestUrl: string
  /** 程序（安装包）更新清单地址，例如 https://example.com/xiaom/latest.json；留空则不检查 */
  程序更新源: string
  systemPromptExtra: string
  autoMemory: boolean
  /** 自我改造总开关；关闭后 AI 只能改工作目录，不能改源码 */
  selfModifyEnabled: boolean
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
  /** 30 分钟心跳总开关 */
  heartbeatEnabled: boolean
  /** 心跳间隔分钟（10-120） */
  heartbeatIntervalMinutes: number
  /** 心跳时是否允许调用模型做失败复盘（默认关闭，避免持续产生费用） */
  heartbeatModelReview: boolean
  /** 是否在心跳里自动对高失败率技能触发 best-of-N 优化（默认关闭） */
  技能进化自动: boolean
  /** 自动触发的失败率阈值（0-1，失败次数/总使用次数，达到才触发） */
  技能进化失败率阈值: number
  /** 自动触发所需的最小样本数（成功+失败达到才计入，避免偶然失败） */
  技能进化最小样本: number
  /** 同一技能两次自动进化之间的冷却天数 */
  技能进化冷却天: number
  /** 单次请求上下文 token 预算（8000-128000） */
  contextTokenBudget: number
  /** 超出预算时把较早轮次压成要点，而不是整段丢掉 */
  上下文折叠: boolean
  /** 折叠时原样保留最近多少轮用户对话（2-12） */
  上下文折叠保留轮数: number
  /** 复用折叠摘要与路由判定，减少重复本机计算 */
  推理缓存: boolean
  /** 短问句、无工具意图时优先交给轻量模型回答 */
  小模型先答: boolean
  /** 模型库里的轻量模型 id；留空表示未选择 */
  轻量模型id: string
  /** 每日 token 额度，0 表示不设上限；只做本机统计与提醒，不代表服务商账户余额 */
  每日token额度: number
  /** 每月 token 额度，0 表示不设上限 */
  每月token额度: number
  /** 每日请求次数额度，0 表示不设上限 */
  每日请求额度: number
  /** 额度使用率达到多少时在用量页标黄提醒（1-100） */
  额度提醒阈值: number
  /** 每次注入长期记忆的条数（1-20） */
  memoryInjectLimit: number
  /** 每次回答自动召回的资料库片段数（1-12，0 或未设置按 4） */
  知识召回条数?: number
  /** 对话自动召回限定的知识库集合；空或“全部”表示跨集合召回 */
  知识库集合?: string
  /** 多集合召回范围；空数组表示全部集合；与旧字段同时保存以兼容旧数据 */
  知识库集合列表?: string[]
  /** 当前进化版本号，成功应用一次进化后递增 */
  evolutionVersion: number
  主题: 界面主题
  /** 锁屏后仍保持后台运行（阻止应用被系统挂起） */
  锁屏运行?: boolean
  /** 运行时阻止系统与显示器休眠 */
  防止系统休眠?: boolean
  /** 网络代理，例如 http://127.0.0.1:7890；留空为直连 */
  网络代理?: string
  /** 代理连接方式：直连 / 跟随系统 / 手动；手动时读取「网络代理」 */
  网络代理模式?: '直连' | '跟随系统' | '手动'
  /** 知识库默认索引根目录；留空时每次索引弹目录选择 */
  知识库目录?: string
  /** 界面字号偏好：小 / 标准 / 大 */
  界面字号?: '小' | '标准' | '大'
  /** 首启引导是否已完成；完成或跳过后不再自动弹出 */
  首次引导完成: boolean
  /** 引导版本号；以后加新步骤时递增，已完成旧版的用户会再看一次 */
  首次引导版本: number
  /** OpenClaw Companion 同构设置集合（常规 / 网关 / 权限 / 沙盒 / 语音 / 诊断） */
  开放爪: 开放爪设置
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
export type 资源任务状态 = '等待' | '运行中' | '完成' | '失败' | '已取消'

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

export interface 资源站点任务 {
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
  /** 允许成员调用文件写入、文档生成、记忆/技能等写工具；默认关闭 */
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
  /** 本轮实际调用过的工具名，用于核对逐工具授权 */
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
export interface 专家团导出结果 {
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

/** 技能历史版本：技能进化落盘时留存，支持对比与一键回滚 */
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
  /** 快照完整性校验结果 */
  完整性?: '已校验' | '待校验' | '损坏'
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
  /** 当前进化版本号 */
  evolutionVersion: number
  versions: 改造版本[]
  /** 不可用原因 */
  unavailableReason: string
}

/** 进化 / 复盘日志 */
export interface 进化记录 {
  id: number
  createdAt: number
  type: string
  title: string
  content: string
  applied: number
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
  /** 本轮推理编排的可见说明：路由、上下文折叠、缓存命中、追问理解 */
  | { type: '推理'; conversationId: string; 标签: '路由' | '折叠' | '缓存' | '理解'; 说明: string }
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
  /** 同类操作的归类键（当前按工具名归）；用户选「本会话都允许」时用它做记忆 */
  类别?: string
}

/** 进化过程广播事件 */
export interface 进化事件 {
  type: '开始' | '进度' | '完成' | '失败' | '更新可用' | '更新已应用'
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

/** 模型库条目在界面上的运行状态 */
export type 模型库状态 = '停用' | '使用中' | '待机' | '断开'

/** 模型配置来源：云端 OpenAI 兼容接口，或本地模型目录中的 GGUF */
export type 模型来源 = '云端' | '本地'

/** 本地模型在仓库和运行时的状态 */
export type 本地模型状态 = '可加载' | '加载中' | '已加载' | '文件缺失' | '加载失败'

/** 本地模型文件夹里的一个可识别模型文件 */
export interface 本地模型文件 {
  文件名: string
  相对路径: string
  大小: number
  修改时间: number
}

/** 本地模型仓库中的一个模型条目；同一条目同时对应模型库中的一条“本地”模型配置 */
export interface 本地模型条目 {
  /** 模型库条目 id，作为稳定标识 */
  id: string
  名称: string
  文件夹: string
  目录: string
  主文件: string
  主文件路径: string
  文件大小: number
  量化: string
  架构: string
  参数规模: string
  上下文长度: number
  GPU层数: number
  状态: 本地模型状态
  配置存在: boolean
  错误: string
  模型库id: string
  更新时间: number
  文件: 本地模型文件[]
}

/** 仓库里已存在、但还没登记到模型库的 GGUF 文件 */
export interface 本地模型待登记文件 {
  主文件路径: string
  文件名: string
  文件夹: string
  大小: number
  量化: string
  架构: string
  参数规模: string
  修改时间: number
}

/** llama.cpp 引擎（llama-server 进程）的真实状态 */
export interface 本地引擎状态 {
  /** 当前模型是否走 llama.cpp 托管服务；false 时端口、模型文件都不代表实际服务 */
  适用: boolean
  /** 不适用的原因，直接给设置页展示 */
  说明: string
  运行中: boolean
  端口: number
  可执行: string
  模型文件: string
  上下文长度: number
  GPU层数: number
  CPU专家层: number
  KV缓存: string
  并行槽: number
  线程数: number
  FlashAttention: boolean
  进程pid: number
  驻留秒数: number
  日志路径: string
  错误: string
}

/** 内置 GGUF 运行时的真实状态 */
export interface 本地运行时状态 {
  可用: boolean
  /** 实际计算后端：CUDA / Vulkan / CPU；未加载时为空 */
  计算后端: string
  后端: string
  /** 实际生效的 KV 缓存类型；未加载时为空 */
  KV缓存: string
  已加载id: string
  已加载名称: string
  已加载文件: string
  上下文长度: number
  GPU层数: number
  线程数: number
  批大小: number
  FlashAttention: boolean
  内存映射: boolean
  加载中id: string
  错误: string
  /** 当前是否正在生成回答（只读监控，不改生成逻辑） */
  生成中: boolean
  /** 已加载模型文件字节数；未加载为 0 */
  模型字节: number
  /** 已加载实例驻留秒数；未加载为 0 */
  驻留秒数: number
  /** 主进程当前 RSS 内存字节（含模型权重占用） */
  进程内存字节: number
  /** 当前同时驻留的本地模型实例数（含活跃）；多模型共存 */
  驻留实例数: number
  /** 最近一次本地生成吞吐 tok/s；未生成为 0 */
  最近吞吐: number
  /** 最近一次本地生成耗时毫秒；未生成为 0 */
  最近耗时ms: number
  /** 真实模型侧前缀缓存状态；来自当前运行实例的 token 计量，不是折叠摘要缓存 */
  提示缓存状态: '未加载' | '未启用' | '待首个回答' | '已缓存待复用' | '已复用' | '未命中' | '不支持'
  /** 当前实例累计尝试复用次数与真正复用次数 */
  提示缓存尝试: number
  提示缓存复用: number
  /** 最近一次请求的输入 token / 完整历史估算 token；用于判断是否真的少算了前缀 */
  提示缓存上次输入tokens: number
  提示缓存上次整段tokens: number
  /** 加载时实际发生的降级记录（上下文/ KV / GPU 层） */
  加载降级: string[]
}

/** 单次本地生成的速度样本 */
export interface 本地性能样本 {
  时间: number
  耗时ms: number
  输出tokens: number
  吞吐: number
}

/** 本地 GGUF 生成速度/耗时画像（从用量表聚合，不另建表） */
export interface 本地性能画像 {
  样本数: number
  成功数: number
  失败数: number
  平均耗时ms: number
  P50耗时ms: number
  P95耗时ms: number
  平均吞吐: number
  最近: 本地性能样本[]
}

/** 本地模型短答实测结果（首字/耗时/吞吐，不写用量） */
export interface 本地实测结果 {
  成功: boolean
  回复: string
  首字ms: number
  耗时ms: number
  输出tokens: number
  吞吐: number
  错误: string
}

/** 单次可复跑基准：短上下文与长上下文各一条，记录真实首字延迟和吞吐 */
export interface 本地基准记录 {
  id: string
  模型id: string
  模型名称: string
  模型文件: string
  时间: number
  级别: '短上下文' | '长上下文'
  上下文长度: number
  提示tokens: number
  首字ms: number
  耗时ms: number
  输出tokens: number
  吞吐: number
  成功: boolean
  错误: string
}

/** 跑一轮基准的结果；短/长两项分别保留，失败项不会写成成功 */
export interface 本地基准结果 {
  成功: boolean
  加载ms: number
  记录: 本地基准记录[]
  错误: string
}

/** 本地推理深度诊断：提示缓存能力、KV 显存预算与最近基准 */
export interface 本地推理诊断 {
  运行: {
    已加载: boolean
    加载中: boolean
    模型名称: string
    后端: string
    上下文长度: number
    加载降级: string[]
    最近错误: string
    建议: string
  }
  提示缓存: {
    支持: boolean
    状态: '未加载' | '未启用' | '待首个回答' | '已缓存待复用' | '已复用' | '未命中' | '不支持'
    说明: string
    复用次数: number
    尝试次数: number
    命中率: number
    上次命中: boolean
    上次输入tokens: number
    上次整段tokens: number
  }
  KV: {
    可计算: boolean
    上下文长度: number
    KV缓存: string
    KV估算GB: number
    显存预算GB: number
    显存占用GB?: number
    显存余量GB: number
    风险: '安全' | '紧张' | '溢出' | ''
    说明: string
    降级策略: string[]
  }
  基准记录: 本地基准记录[]
}

/** 本机硬件预算推荐（内存口径，不读显存） */
export interface 硬件预算建议 {
  核心数: number
  内存GB: number
  可用内存GB: number
  建议线程数: number
  建议参数量B: number
  建议量化: string
  说明: string[]
}

/** 本地模型仓库与内置运行时状态 */
export interface 本地模型概览 {
  根目录: string
  运行时: 本地运行时状态
  模型: 本地模型条目[]
  待登记: 本地模型待登记文件[]
  错误: string
  性能画像: 本地性能画像
}

/** 用户从文件选择器选中的本地模型文件 */
export interface 本地模型选择结果 {
  文件路径: string
  主文件路径: string
  名称: string
}

/** 新增一个本地模型：按本地路径直接添加，可同时设为当前模型；可编辑字段对标云端模型库条目 */
export interface 本地模型保存输入 {
  文件路径: string
  名称?: string
  设为当前?: boolean
  移入仓库?: boolean
  /** 模型用途说明，可编辑 */
  用途?: string
  /** 是否启用该条目 */
  启用?: boolean
  /** 挂哪个运行器；留空按模型来源自动推断 */
  运行器?: 模型运行器 | ''
  /** llama.cpp 运行器的接口地址；留空用默认 127.0.0.1:8080 */
  接口地址?: string
  /** 发给本地服务的模型标识（llama.cpp 用）；留空按文件名派生 */
  模型标识?: string
}

/** 本地性能参数：只改内置运行时的真实加载与推理参数，不伪造量化或重写模型 */
export interface 本地性能输入 {
  上下文长度?: number
  GPU层数?: number
  线程数?: number
  批大小?: number
  FlashAttention?: boolean
  内存映射?: boolean
  重新加载?: boolean
}

/** 本地模型操作结果 */
export interface 本地模型操作结果 {
  ok: boolean
  message: string
  概览: 本地模型概览
  模型库?: 模型库概览
}

/** 供应商账户余额；只有官方接口或供应商响应头返回时才标为可用，绝不估算 */
export interface 供应商余额 {
  状态: '可用' | '未提供' | '未配置' | '查询失败' | '未查询'
  来源: string
  余额: number | null
  币种: string
  说明: string
  查询时间: number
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

/** 本机实时观测到的模型负载；不是供应商全局负载 */
export interface 模型实时指标 {
  近5分钟tokens: number
  近5分钟请求: number
  消耗速度: number
  请求速度: number
  活跃请求: number
  平均耗时: number
  成功率: number | null
  负载等级: '空闲' | '轻载' | '中载' | '高载'
}

/** 模型库中的一条模型/Key 配置；API Key 永不返回明文 */
export interface 模型库条目 {
  id: string
  名称: string
  服务商: string
  baseUrl: string
  model: string
  modelPath: string
  modelsPath: string
  modelHeaders: string
  用途: string
  启用: boolean
  /** 云端或本地模型；本地条目会额外记录模型文件夹 */
  模型来源: 模型来源
  /** 该模型挂哪个运行器；空字符串表示按模型来源自动推断 */
  运行器: 模型运行器 | ''
  /** 实际生效的运行器（已按全局兜底算好，界面只读展示） */
  生效运行器: 模型运行器
  本地目录: string
  本地文件: string
  每日token上限: number
  每日请求上限: number
  /** 自定义模型能力标记与上下文预算；仅界面与接入配置使用 */
  工具调用: boolean
  图片输入: boolean
  推理模式: boolean
  自定义协议: boolean
  上下文输入: number
  上下文输出: number
  供应商预设: string
  /** 独立供应商实体；同一 baseUrl 的模型共享供应商与凭据 */
  供应商id: string
  凭据id: string
  凭据名称: string
  凭据数量: number
  今日tokens: number
  今日请求: number
  最后使用: number
  /** 本机近 5 分钟实测的消耗速度、请求速度、活跃请求与负载等级 */
  实时: 模型实时指标
  /** 供应商响应头返回的剩余额度；没有返回时为 null */
  额度: 模型额度快照 | null
  /** 本机每日 token 上限减去今日已用；上限为 0 时为 null，不代表供应商余额 */
  本机日剩余: number | null
  /** 该模型所属供应商的账户余额；同一供应商下的模型共享 */
  供应商余额: 供应商余额
  最后测试时间: number
  最后测试成功: boolean | null
  最后测试消息: string
  apiKey掩码: string
  状态: 模型库状态
}

/** 供应商一次保存的模型选择；未启用的模型也保留，方便之后在供应商详情里再打开 */
export interface 供应商模型选择 {
  model: string
  名称?: string
  启用: boolean
  /** 新建模型时可由供应商接口返回参数或用户选择的预设补齐；已有模型不传则保留原值 */
  工具调用?: boolean
  图片输入?: boolean
  推理模式?: boolean
  上下文输入?: number
  上下文输出?: number
}

/** 供应商下的一条独立凭据；密钥明文永不出主进程 */
export interface 供应商凭据信息 {
  id: string
  名称: string
  启用: boolean
  当前: boolean
  密钥掩码: string
  创建时间: number
}

/** 独立供应商实体，不再是按 baseUrl 临时聚合 */
export interface 供应商信息 {
  id: string
  名称: string
  baseUrl: string
  模型数: number
  供应商预设: string
  凭据们: 供应商凭据信息[]
  当前凭据id: string
  /** 官方余额接口或响应头返回的账户余额；未提供时明确显示未提供 */
  余额: 供应商余额
}

/** 新增一条供应商凭据；providerId 或 baseUrl 二选一定位供应商 */
export interface 供应商凭据保存输入 {
  providerId?: string
  baseUrl?: string
  名称: string
  apiKey: string
  设为当前?: boolean
}

/** 切换供应商当前凭据 */
export interface 供应商凭据切换输入 {
  providerId: string
  credentialId: string
}

/** 添加/更新一个供应商：同一 baseUrl 下的模型按 model 去重写入模型库 */
export interface 供应商保存输入 {
  服务商: string
  baseUrl: string
  apiKey?: string
  /** 新 Key 写入哪条凭据；留空写入当前凭据 */
  凭据名称?: string
  /** 供应商级共用配置；留空保留已有值 */
  modelPath?: string
  modelsPath?: string
  modelHeaders?: string
  供应商预设?: string
  模型: 供应商模型选择[]
}

/** 模型库保存输入；id 为空时新建，apiKey 为空时保留旧 Key */
export interface 模型库保存输入 {  id?: string
  名称: string
  服务商: string
  baseUrl: string
  model: string
  modelPath?: string
  modelsPath?: string
  modelHeaders?: string
  用途?: string
  启用?: boolean
  模型来源?: 模型来源
  /** 运行器；留空表示按模型来源自动推断 */
  运行器?: 模型运行器 | ''
  本地目录?: string
  本地文件?: string
  每日token上限?: number
  每日请求上限?: number
  apiKey?: string
  /** 自定义模型能力标记与上下文预算 */
  工具调用?: boolean
  图片输入?: boolean
  推理模式?: boolean
  自定义协议?: boolean
  上下文输入?: number
  上下文输出?: number
  供应商预设?: string
}

/** 启动进度：主窗口先出，模型库同步与网关拉起在后台推进 */
export type 启动阶段 = '数据准备' | '界面创建' | '模型库同步' | '网关启动' | '就绪' | '部分失败'

export interface 启动状态 {
  阶段: 启动阶段
  说明: string
  错误: string
  更新时间: number
}

/** 小M 自有网关（Rust 内核 + Python 插件宿主）运行状态 */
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

/** 小M 自有网关控制面返回的通用结构；各页面按业务字段读取 */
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

/** 模型库与当前模型快照 */
export interface 模型库概览 {
  当前模型id: string
  当前模型: 模型库条目 | null
  模型列表: 模型库条目[]
  /** 独立供应商实体；空数组表示只有本地模型或尚未迁移 */
  供应商列表: 供应商信息[]
}

/** 预加载脚本暴露给渲染进程的完整接口 */
/** 跨任务产物总览：工作台产物库使用，避免为了产物去逐条拉任务详情 */
export interface 任务产物总览项 {
  id: string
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

export interface 任务模式结果 {
  ok: boolean
  模式: 任务执行模式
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

export interface 小M接口 {
  设置: {
    读取(): Promise<应用设置>
    保存(部分: Partial<应用设置>): Promise<应用设置>
    选择工作目录(): Promise<string | null>
    测试连接(部分: Partial<应用设置>): Promise<连接测试结果>
    拉取模型(部分: Partial<应用设置>): Promise<模型列表结果>
    测试搜索(部分: Partial<应用设置>): Promise<操作结果>
    /** 出厂默认设置；用于逐项/逐页恢复默认，不会清空密钥仓库 */
    默认值(): Promise<应用设置>
  }
  工具权限: {
    清单(): Promise<工具权限项[]>
    /** 只改传入的工具，其余保持不变 */
    保存(授权: Record<string, 工具授权值>): Promise<工具权限项[]>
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
  }
  项目: {
    列表(): Promise<项目[]>
    新建(名称?: string, 文件夹?: string): Promise<项目>
    重命名(id: string, 名称: string): Promise<void>
    删除(id: string): Promise<void>
  }
  消息: {
    列表(会话id: string): Promise<消息[]>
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
  }
  聊天: {
    发送(请求: 发送请求): Promise<发送结果>
    重新生成(会话id: string): Promise<操作结果>
    编辑重发(会话id: string, 消息id: string, 新内容: string): Promise<操作结果>
    撤回本轮(会话id: string, 消息id: string): Promise<撤回结果>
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
  模型库: {
    概览(): Promise<模型库概览>
    /** 主动查询供应商官方余额并刷新缓存；不改变当前模型 */
    刷新余额(): Promise<模型库概览>
    保存(输入: 模型库保存输入): Promise<模型库概览>
    /** 按供应商批量保存它拉取到的模型；同一 baseUrl + model 更新而不是重复插入 */
    保存供应商(输入: 供应商保存输入): Promise<模型库概览>
    /** 从供应商的 /models 读取模型与接口实际返回的参数 */
    拉取供应商(输入: 供应商拉取输入): Promise<模型列表结果>
    /** 删除同一 baseUrl 下的全部云端模型及其 Key */
    删除供应商(baseUrl: string): Promise<模型库概览>
    /** 给供应商新增独立凭据；可立刻设为当前 */
    新增凭据(输入: 供应商凭据保存输入): Promise<模型库概览>
    切换凭据(输入: 供应商凭据切换输入): Promise<模型库概览>
    删除凭据(providerId: string, credentialId: string): Promise<模型库概览>
    删除(id: string): Promise<模型库概览>
    /** 从模型仓库移除条目，但保留本地权重文件与投影文件 */
    移除(id: string): Promise<模型库概览>
    设为当前(id: string): Promise<模型库概览>
    设置启用(id: string, 启用: boolean): Promise<模型库概览>
    测试(输入: 模型库保存输入): Promise<连接测试结果>
    /** 把同一个问题并行发给指定的多个云端模型，返回各自回答用于并排对比 */
    对比(问题: string, 模型ids: string[]): Promise<对比回答条目[]>
  }
  模型接入: {
    /** 读取硬件、环境、云端与本地候选、最近一次接入结果 */
    快照(强制检测?: boolean): Promise<接入向导快照>
    /** 针对选中的云端/本地模型生成运行方案（不写设置、不启动） */
    方案(输入: 接入方案输入): Promise<接入方案>
    /** 应用方案：落库、写运行参数、准备环境、按需预加载并开启保活 */
    应用(输入: 接入应用输入): Promise<接入应用结果>
  }
  本地模型: {
    概览(): Promise<本地模型概览>
    /** 打开系统文件选择器，只选 GGUF 主权重；同目录 mmproj 会自动识别 */
    选择文件(): Promise<本地模型选择结果 | null>
    /** 递归扫描用户自选文件夹里的 GGUF 主权重，返回带元数据的候选（已登记的跳过） */
    扫描目录(目录: string): Promise<本地模型待登记文件[]>
    /** 按本地路径直接添加；同一个文件不会重复登记 */
    添加路径(输入: 本地模型保存输入): Promise<本地模型操作结果>
    /** 加载/切换某个本地模型到内置运行时；不写入对话设置 */
    加载(id: string): Promise<本地模型操作结果>
    /** 卸载当前本地模型并释放内存 */
    卸载(): Promise<本地模型操作结果>
    /** 删除本地模型：同时删除模型库配置、权重文件与同目录投影文件 */
    删除(id: string): Promise<本地模型操作结果>
    打开根目录(): Promise<void>
    打开模型目录(文件夹: string): Promise<void>
    /** 应用本地运行时参数；已加载的模型会按新参数重新加载 */
    应用性能参数(输入: 本地性能输入): Promise<本地模型操作结果>
    硬件预算(): Promise<硬件预算建议>
    实测(id: string): Promise<本地实测结果>
    /** 读取当前推理深度状态：真实 prompt 缓存计数、KV 预算与已保存基准 */
    诊断(): Promise<本地推理诊断>
    /** 跑一轮短上下文 + 长上下文基准；结果落盘，可重复对比 */
    基准(): Promise<本地基准结果>
    预热(): Promise<本地模型操作结果>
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
  记忆: {
    列表(): Promise<记忆条目[]>
    检索(关键词: string): Promise<记忆条目[]>
    解释召回(关键词: string): Promise<记忆召回解释[]>
    删除(id: number): Promise<void>
    新增(内容: string, 分类?: string, 标签?: string): Promise<记忆条目>
  }
  提醒: {
    列表(): Promise<提醒条目[]>
    新增(标题: string, 备注: string, 到期: number): Promise<提醒条目>
    完成(id: number): Promise<void>
    删除(id: number): Promise<void>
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
  炼神: {
    列表(): Promise<炼神任务[]>
    /** 领取训练任务并绑定新开的对话 */
    领取(id: string, 会话id: string): Promise<炼神任务 | null>
    /** 用户确认这单训练完成后标记 */
    完成(id: string): Promise<炼神任务 | null>
    情报(): Promise<炼神情报概览>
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
    状态(): Promise<内置网页状态>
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
    符号索引(上限?: number): Promise<符号索引>
    符号引用(名称: string): Promise<符号引用结果>
    测试映射(路径们: string[]): Promise<测试映射结果>
  }
  知识库: {
    列表(): Promise<知识文档摘要[]>
    集合列表(): Promise<知识集合摘要[]>
    新建集合(名称: string): Promise<知识集合摘要>
    设文档集合(标题: string, 集合: string): Promise<number>
    删除集合(名称: string): Promise<number>
    添加(标题: string, 来源: string, 全文: string, 集合?: string): Promise<number>
    删除(标题: string): Promise<void>
    清空(): Promise<void>
    检索(查询: string, 上限?: number, 集合?: string | string[]): Promise<知识片段[]>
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
    列表(): Promise<进化记录[]>
    立即复盘(): Promise<操作结果>
    心跳状态(): Promise<{ 最后心跳: number; 次数: number; 失败案例: number; 进化版本: number }>
    立即心跳(): Promise<操作结果>
    后台心跳状态(): Promise<{ 支持: boolean; 已安装: boolean; 任务名: string; 说明: string }>
    安装后台心跳(): Promise<操作结果>
    卸载后台心跳(): Promise<操作结果>
    检查更新(): Promise<更新检查结果>
    应用更新(): Promise<操作结果>
    全量迭代(): Promise<操作结果>
    优化技能(): Promise<操作结果>
    技能版本列表(file: string): Promise<技能版本[]>
    技能用例列表(file: string): Promise<Array<{ id: number; 场景: string; 要点: string; 来源: string; createdAt: number }>>
    进化基线(file: string): Promise<{ file: string; 基线成功: number; 基线失败: number; 观察成功: number; 观察失败: number; 进化时间: number; 基线失败率: number; 观察失败率: number; 改善: boolean | null } | null>
    归因统计(): Promise<Array<{ 标签: string; 次数: number }>>
    回滚技能版本(id: number): Promise<操作结果>
    打开日志目录(): Promise<void>
  }
  系统: {
    选择附件(): Promise<附件内容[]>
    选择文件夹附件(): Promise<附件内容[]>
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
    /** 开关桌面伙伴悬浮窗 */
    设置桌宠(开启: boolean, 缩放?: number): Promise<操作结果>
    桌宠状态(状态: string, 提示?: string): Promise<void>
    复制文本(文本: string): Promise<void>
    读取剪贴板文本(): Promise<string>
    设置标题栏主题(深色: boolean): Promise<void>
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
    }
  }
  /** OpenClaw 网关：真实握手、运行数据和执行层 */
  开放爪: {
    状态(): Promise<开放爪网关状态>
    导入本机设置(): Promise<{
      ok: boolean
      message: string
      设置?: 应用设置
      说明: string[]
      设置路径: string
      网关路径: string
    }>
    发现(): Promise<{ 地址: string; 令牌来源: string; 有令牌: boolean; 名称: string }>
    连接(): Promise<开放爪网关状态>
    断开(): Promise<开放爪网关状态>
    会话列表(): Promise<开放爪会话摘要[]>
    代理列表(): Promise<开放爪代理摘要[]>
    模型列表(): Promise<开放爪模型摘要[]>
    节点列表(): Promise<开放爪节点摘要[]>
    系统信息(): Promise<Record<string, unknown>>
    自动化(): Promise<Record<string, unknown>>
    自动化创建(输入: { 名称: string; 间隔分钟: number; 指令: string }): Promise<{ ok: boolean; message: string; 结果?: unknown }>
    自动化运行(id: string): Promise<{ ok: boolean; message: string; 结果?: unknown }>
    自动化删除(id: string): Promise<{ ok: boolean; message: string; 结果?: unknown }>
    技能状态(): Promise<Record<string, unknown>>
    用量(): Promise<Record<string, unknown>>
    配置读取(): Promise<Record<string, unknown>>
    配置保存(原始: string, 基准: string, 替换路径?: string[]): Promise<{ ok: boolean; message: string; 结果?: unknown }>
    节点调用(命令: string, 参数?: Record<string, unknown>): Promise<unknown>
    语音状态(): Promise<Record<string, unknown>>
    语音合成(文本: string, 提供商?: string): Promise<语音合成结果>
    /** Windows 系统语音的可用状态与音色清单 */
    语音合成状态(强制刷新?: boolean): Promise<语音合成状态>
    语音识别(音频: string, mimeType?: string, 语言?: string, 时长毫秒?: number): Promise<Record<string, unknown>>
    语音听写(超时毫秒?: number, 语言?: string): Promise<Record<string, unknown>>
    语音模型状态(): Promise<{ ok: boolean; 已下载: boolean; 路径: string; 字节: number; 说明: string }>
    下载语音模型(型号?: string): Promise<{ ok: boolean; message: string; 已下载?: boolean; 路径?: string }>
    /** 当前本地 Whisper 组件（二进制 + 模型）的真实状态 */
    语音转写状态(): Promise<语音转写状态>
    /** 一键安装：复制内置 whisper-cli，并按档位下载 ggml 模型 */
    安装语音转写(档位?: 'tiny' | 'base' | 'small' | 'medium' | 'large'): Promise<操作结果>
    /** 把录音转成文本；音频是 base64 的 WAV/其他浏览器录音格式 */
    识别语音(音频: string, mimeType?: string, 语言?: string, 时长毫秒?: number): Promise<操作结果 & { 文本?: string }>
    打开画布(): Promise<{ ok: boolean; message: string }>
    打开控制台(): Promise<{ ok: boolean; message: string }>
    本机Ollama(): Promise<{ ok: boolean; 地址: string; 模型: string[]; 错误: string }>
    测试通知分类(分类: string): Promise<{ ok: boolean; message: string }>
    导出诊断事件(名称: string, 属性?: Record<string, unknown>): Promise<{ ok: boolean; message: string }>
    诊断导出状态(): Promise<{ 启用: boolean; 协议: string; 端点: string; 说明: string }>
  }
  数据: {
    导出会话(会话id: string, 格式?: 导出格式): Promise<操作结果>
    导出全部会话(格式?: 导出格式): Promise<操作结果>
    备份数据(): Promise<操作结果>
    生成诊断包(): Promise<操作结果>
    恢复备份(): Promise<操作结果>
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
    进化(回调: (事件: 进化事件) => void): () => void
    快速提问(回调: (文本: string) => void): () => void
    提醒(回调: (条目: 提醒条目) => void): () => void
    会话更新(回调: (数据: { conversationId: string }) => void): () => void
    对话队列(回调: (状态: 对话队列状态) => void): () => void
    炼神(回调: (数据: { 新发布: number }) => void): () => void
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
  推理: {
    快照(): Promise<推理快照>
    预校验(): Promise<推理操作结果>
    生成计划(模式?: '自动' | '手动'): Promise<推理计划>
    应用计划(计划: 推理计划): Promise<推理操作结果>
    后端状态(): Promise<推理后端状态>
    拉起后端(): Promise<推理操作结果>
    关掉后端(): Promise<推理操作结果>
    服务状态(): Promise<兼容服务状态>
    重置令牌(): Promise<兼容服务状态>
    打开服务(): Promise<推理操作结果>
    关闭服务(): Promise<推理操作结果>
    MCP状态(): Promise<MCP状态>
    MCP工具(): Promise<unknown[]>
    MCP调用(名称: string, 参数: Record<string, unknown>): Promise<unknown>
    CDP状态(): Promise<CDP状态>
    连接浏览器(端口?: number): Promise<推理操作结果>
    浏览器操作(动作: string, 参数?: Record<string, unknown>): Promise<unknown>
    断开浏览器(): Promise<void>
    并发(): Promise<并发统计>
    多智能体(目标: string): Promise<多智能体步骤[]>
    实测(): Promise<{ 首token毫秒: number; 输出字符数: number; 吞吐字符每秒: number; 文本: string }>
    事件(回调: (事件: unknown) => void): () => void
  }
  确认回复(id: string, 同意: boolean, 范围?: '一次' | '本会话'): Promise<void>
}

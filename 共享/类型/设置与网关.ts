/** 共享类型 · 设置与网关（从 共享/类型.ts 拆出，保持原声明顺序） */

import type { 上下文收据 } from '../认知'
import type { 会话, 消息 } from './对话与任务视图'
import type { 外部市场配置, 技能来源 } from './技能与市场'
import type { 认知设置, 进化设置 } from './进化与发布'
import type { 搜索提供方 } from './浏览器与编码'
import type { 聊天事件 } from './事件与用量'
import type { 快捷键设置 } from './语音评测与知识'
import type { 改造版本 } from './专家与连接器'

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
export interface 运行器信息 {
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
export interface 自有网关通知分类 {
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
export interface 自有网关节点能力 {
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
    /** 把同一轮的工具调用、思考与说明聚合成一条可折叠执行过程 */
    聊天聚合过程: boolean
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

/** 自有网关网关连接状态；由主进程真实握手后回填，不做界面假数据 */
export interface 自有网关网关状态 {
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
export interface 自有网关代理摘要 {
  id: string
  名称: string
  默认: boolean
  模型: string
  工作区: string
}

export interface 自有网关会话摘要 {
  key: string
  sessionId: string
  名称: string
  代理: string
  更新时间: number | null
  消息数: number
  归档: boolean
}

export interface 自有网关模型摘要 {
  id: string
  名称: string
  提供商: string
  可用: boolean
}

export interface 自有网关节点摘要 {
  id: string
  名称: string
  平台: string
  在线: boolean
  能力: string[]
  命令: string[]
}

/** 网关聊天一步的流式回调；与本地聊天事件共用同一套界面事件 */
export interface 自有网关聊天回调 {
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

/** 长会话压缩策略：自动=本机优先、超预算再用模型；仅本机；模型优先；关闭 */
export type 上下文摘要策略 = '自动' | '仅本机' | '模型优先' | '关闭'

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
  /** 仅供界面读取：四个密钥字段是否已经配置；真实值只留在主进程 */
  密钥已配置?: { apiKey: boolean; searchApiKey: boolean; 图像ApiKey: boolean; 视频ApiKey: boolean }
  /** 用户自定义的系统级快捷键 */
  快捷键: 快捷键设置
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
  /** 长会话压缩策略：自动=本机优先、超预算再用模型；仅本机；模型优先；关闭 */
  上下文摘要策略?: 上下文摘要策略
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
  /** 透明效果：窗口与主要面板半透明，透出桌面；与 Mica 互斥，开启时自动关闭 Mica */
  透明效果?: boolean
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

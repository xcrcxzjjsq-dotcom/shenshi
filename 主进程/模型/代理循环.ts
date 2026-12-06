import crypto from 'node:crypto'
import { 取能力, 取能力模块 } from '../内核/能力'


import { 广播全部, 频道 } from '../基础/事件总线'
import { 请求确认 as 发起确认, 取消会话确认, 取消所有确认 } from '../确认管理'
import { 取消会话结构化提问 } from '../结构化提问'
import { 构建系统提示, 构建检索查询 } from './提示词'

import { 流式对话, 解析运行设置, type 消息负载 } from './客户端'
import { 读取当前中枢模型 } from '../模型中枢/仓库'
import { 折叠上下文 } from './上下文折叠'
import { 选择轻量路由 } from './推理路由'
import { 执行工具, 获取可用工具定义, 是只读工具, 精简工具定义 } from '../工具/注册'
import { 建文本工具过滤器 } from './文本工具调用'
import type { 工具上下文, 工具结果 } from '../工具/类型'
import { 自动命名会话 } from './自动标题'
import { 安装目录 } from '../基础/安装路径'
import type { 恢复视图 } from '../智能体/恢复器'
import type { 运行预算快照 } from '../智能体/预算'
import { 提交对话, 清空对话队列 } from '../任务/对话队列'
import type { 智能体事件类型 } from '../../共享/智能体'
import { 判定工具权限动作 } from '../../共享/智能体'
import { 安全门槛启用 } from '../../共享/安全门槛'
import fs from 'node:fs'
import path from 'node:path'
import type { 聊天事件, 发送请求, 工具调用请求, 消息, 附件内容, 用量快照, 应用设置, 任务执行模式 } from '../../共享/类型'

const 消息仓库 = 取能力模块<typeof import('../数据层/消息仓库')>('数据层.消息仓库', '模型')
const { 追加消息, 最近消息, 消息总数, 最后用户消息, 取消息, 删除消息, 取消息之后 } = 消息仓库
const 会话仓库 = 取能力模块<typeof import('../数据层/会话仓库')>('数据层.会话仓库', '模型')
const { 触碰会话, 取会话权限 } = 会话仓库
const 任务仓库 = 取能力模块<typeof import('../数据层/任务仓库')>('数据层.任务仓库', '模型')
const { 开始任务, 更新任务计划, 开始步骤, 结束步骤, 记录任务产物, 结束任务, 取任务, 任务步骤, 刷新任务心跳 } = 任务仓库
const 知识库仓库 = 取能力模块<typeof import('../数据层/知识库仓库')>('数据层.知识库仓库', '模型')
const { 检索知识库 } = 知识库仓库
const 智能体仓库 = 取能力模块<typeof import('../数据层/智能体仓库')>('数据层.智能体仓库', '模型')
const { 追加智能体事件, 保存智能体检查点 } = 智能体仓库
const 权限门 = 取能力模块<typeof import('../智能体/权限门')>('智能体.权限门', '模型')
const { 创建权限门 } = 权限门
const 幂等 = 取能力模块<typeof import('../智能体/幂等')>('智能体.幂等', '模型')
const { 计算幂等键, 是否副作用工具 } = 幂等
const 恢复器 = 取能力模块<typeof import('../智能体/恢复器')>('智能体.恢复器', '模型')
const { 取恢复决定, 工作区指纹, 渲染恢复上下文 } = 恢复器
const 预算 = 取能力模块<typeof import('../智能体/预算')>('智能体.预算', '模型')
const { 创建运行预算 } = 预算
const 执行守卫 = 取能力模块<typeof import('../智能体/执行守卫')>('智能体.执行守卫', '模型')
const { 限时工具执行 } = 执行守卫
const 记忆引擎 = 取能力模块<typeof import('../记忆/记忆引擎')>('记忆.引擎', '模型')
const { 自动提取记忆 } = 记忆引擎
const 记忆规范 = 取能力模块<typeof import('../记忆/规范')>('记忆.规范', '模型')
const { 沉淀规范, 像长期要求 } = 记忆规范
const 技能库 = 取能力模块<typeof import('../技能/技能库')>('技能.库', '模型')
const { 记录技能结果 } = 技能库

// 设置能力经内核派发，调用方 '模型'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '模型')

const 长文档 = 取能力模块<typeof import('../附件/长文档')>('附件.长文档', '模型')
const { 压缩长附件, 有长附件 } = 长文档
const 隔离改造 = 取能力模块<typeof import('../自改造/隔离改造')>('自改造.隔离改造', '模型')
const { 取隔离改造 } = 隔离改造

/** 任务模式下每 30 秒刷新一次任务心跳，避免长任务被判超时 */
const 任务心跳间隔 = 30_000

const 运行中 = new Map<string, AbortController>()

function 发事件(事件: 聊天事件): void {
  广播全部(频道.聊天, 事件)
}

/** 从输入里的 @技能 引用提取路由名；邮箱等前置字母数字的 @ 不算 */
function 解析技能引用(文本: string): string | undefined {
  for (const 匹配 of 文本.matchAll(/@([^\s@，。！？,.;:()（）]{1,40})/g)) {
    const 起始 = 匹配.index ?? 0
    const 前一字 = 起始 > 0 ? 文本[起始 - 1] : ''
    if (/[A-Za-z0-9._%+-]/.test(前一字)) continue
    return 匹配[1].trim() || undefined
  }
  return undefined
}

function 摘要(文本: string, 上限 = 1200): string {
  return String(文本 || '').slice(0, 上限)
}

/**
 * 从工具参数里提取这次会写到 / 会改到的路径，供权限确认条如实列出。
 * 只读参数（解析失败、没有路径字段）返回空数组，界面据此显示「未声明路径」。
 */
export function 提取写入路径(参数文本: string): string[] {
  const 结果: string[] = []
  const 收集 = (值: unknown): void => {
    if (typeof 值 === 'string') {
      if (值.trim()) 结果.push(值.trim())
      return
    }
    if (Array.isArray(值)) {
      值.forEach(收集)
      return
    }
    if (值 && typeof 值 === 'object') {
      const 项 = 值 as Record<string, unknown>
      for (const 键 of ['path', 'paths', '路径', '目标路径', '文件']) {
        if (键 in 项) 收集(项[键])
      }
    }
  }
  try {
    const 参数 = JSON.parse(参数文本 || '{}') as Record<string, unknown>
    for (const 键 of ['path', 'paths', '路径', '目标路径', '目标', '文件', 'files', '目录', 'dir']) {
      if (键 in 参数) 收集(参数[键])
    }
  } catch {
    return []
  }
  return [...new Set(结果)].slice(0, 20)
}

/**
 * 四档门槛优先于会话权限。
 * 完全访问/ROOT 声明「任何操作」，若仍按会话的只读/标准下发工具，档位就名不副实；
 * 只有手动审批/自动审批两档才沿用会话自身的工具边界。
 */
function 按档位取生效权限(
  设置: { 操作询问级别?: string },
  会话权限: '只读' | '标准' | '高权限'
): '只读' | '标准' | '高权限' {
  const 级别 = 设置.操作询问级别
  if (级别 === '全部' || 级别 === 'ROOT') return '高权限'
  return 会话权限
}

/** 工作目录可能在设置后被删除或随安装目录迁移失效；运行前补建，失败则保留原值让工具给出明确错误 */
function 确保工作目录(目录: string): string {
  const 原值 = String(目录 || '').trim()
  if (!原值) return 原值
  try {
    if (!fs.existsSync(原值)) fs.mkdirSync(原值, { recursive: true })
    if (fs.statSync(原值).isDirectory()) return 原值
  } catch {
    // 只读安装目录、离线盘等场景不强行创建，交给工具层报错
  }
  return 原值
}

export function 是否生成中(会话id: string): boolean {
  return 运行中.has(会话id)
}

export function 停止生成(会话id: string): void {
  const 控制器 = 运行中.get(会话id)
  // 先撤回这个会话还没回复的确认和结构化提问，否则工具一直等在 Promise 上
  取消会话确认(会话id)
  取消会话结构化提问(会话id)
  if (控制器) {
    // 只发中止信号，由运行循环的 finally 释放登记；立即 delete 会让旧任务的
    // finally 误删紧接着启动的新任务，造成同一会话并发生成。
    控制器.abort()
  }
}

/** 恢复备份前停止所有会话的生成，避免旧请求在数据库替换后继续写入 */
export function 停止所有生成(): void {
  清空对话队列()
  取消所有确认()
  for (const [, 控制器] of 运行中) {
    控制器.abort()
  }
}

function 转负载(消息项: 消息): 消息负载 {
  if (消息项.role === 'tool') {
    return { role: 'tool', tool_call_id: 消息项.toolCallId ?? '', content: 消息项.content }
  }
  if (消息项.role === 'assistant') {
    if (消息项.toolCalls && 消息项.toolCalls.length > 0) {
      return {
        role: 'assistant',
        content: 消息项.content || null,
        tool_calls: 消息项.toolCalls.map((调用) => ({
          id: 调用.id,
          type: 'function' as const,
          function: { name: 调用.name, arguments: 调用.arguments }
        }))
      }
    }
    return { role: 'assistant', content: 消息项.content }
  }
  if (消息项.role === 'system') return { role: 'system', content: 消息项.content }
  return { role: 'user', content: 消息项.content }
}

/**
 * 清洗历史：只保留能自洽的 assistant(tool_calls) + tool 配对，
 * 避免上次异常中断留下的半截记录让接口报错。
 */
function 清洗历史(列表: 消息[]): 消息负载[] {
  const 结果: 消息负载[] = []
  let 待配对 = new Set<string>()

  for (let 位置 = 0; 位置 < 列表.length; 位置 += 1) {
    const 项 = 列表[位置]

    if (项.role === 'assistant' && 项.toolCalls && 项.toolCalls.length > 0) {
      const 编号 = 项.toolCalls.map((调用) => 调用.id)
      const 已找到 = new Set<string>()
      let 后续位置 = 位置 + 1
      // 向前扫描到下一条 assistant/user 消息为止，不限连续：中间隔了任何消息也认，
      // 凡 toolCallId 属于本轮编号的 tool 消息一律收集配对，避免整轮工具记录被误判降级丢弃
      while (
        后续位置 < 列表.length &&
        列表[后续位置].role !== 'assistant' &&
        列表[后续位置].role !== 'user'
      ) {
        const 工具项 = 列表[后续位置]
        if (工具项.role === 'tool' && 工具项.toolCallId && 编号.includes(工具项.toolCallId)) {
          已找到.add(工具项.toolCallId)
        }
        后续位置 += 1
      }
      if (!编号.every((id) => 已找到.has(id))) {
        结果.push({ role: 'assistant', content: 项.content || '（上一轮工具调用未完成，已省略该记录）' })
        待配对 = new Set<string>()
        continue
      }
      结果.push(转负载(项))
      待配对 = new Set(编号)
      continue
    }

    if (项.role === 'tool') {
      if (项.toolCallId && 待配对.has(项.toolCallId)) {
        结果.push(转负载(项))
        待配对.delete(项.toolCallId)
      }
      continue
    }

    结果.push(转负载(项))
    待配对 = new Set<string>()
  }

  return 结果
}

/** 一次请求的上下文 token 估算预算从设置读取；按条数截断之外的第二道保险，防止长消息把接口撑爆 */

function 估算文本token(文本: string): number {
  let 汉字 = 0
  let 其它 = 0
  for (const 字符 of 文本) {
    const 码点 = 字符.codePointAt(0) ?? 0
    if (码点 >= 0x2e80) 汉字 += 1
    else 其它 += 1
  }
  return Math.ceil(汉字 + 其它 / 4)
}

function 估算消息token(消息项: 消息负载): number {
  let 内容 = ''
  let 图片数 = 0
  if (typeof 消息项.content === 'string') 内容 = 消息项.content
  else if (Array.isArray(消息项.content)) {
    for (const 段 of 消息项.content) {
      if (段.type === 'text') 内容 += 段.text
      else 图片数 += 1
    }
  }
  let 合计 = 估算文本token(内容) + 4 + 图片数 * 1200
  for (const 调用 of 消息项.tool_calls ?? []) {
    合计 += 估算文本token(调用.function.name) + 估算文本token(调用.function.arguments) + 4
  }
  return 合计
}

/** 把一段文本二分截到指定 token 预算内，并保留截断说明 */
function 截断文本到token(文本: string, 预算: number): string {
  const 可用 = Math.max(0, 预算)
  if (可用 <= 0) return '（上下文预算不足，内容已截断）'
  if (估算文本token(文本) <= 可用) return 文本
  let 低 = 0
  let 高 = 文本.length
  while (低 < 高) {
    const 中 = Math.floor((低 + 高 + 1) / 2)
    if (估算文本token(文本.slice(0, 中)) <= 可用) 低 = 中
    else 高 = 中 - 1
  }
  return `${文本.slice(0, 低)}\n\n……（上下文超出预算，已截断）`
}

/** 单条消息超过预算时压缩内容，保留原始角色和工具字段 */
function 压缩单条消息(消息项: 消息负载, 预算: number): 消息负载 {
  const 复制: 消息负载 = { ...消息项 }
  const 文本预算 = 预算 - 4
  if (typeof 消息项.content === 'string') {
    复制.content = 截断文本到token(消息项.content, 文本预算)
    return 复制
  }
  if (Array.isArray(消息项.content)) {
    const 文本段 = 消息项.content.filter((段): 段 is { type: 'text'; text: string } => 段.type === 'text')
    const 图段 = 消息项.content.filter((段) => 段.type === 'image_url')
    const 图预算 = Math.max(0, Math.floor(Math.max(0, 文本预算) / 1200))
    const 保留图 = 图段.slice(0, 图预算)
    const 文字 = 文本段.map((段) => 段.text).join('\n')
    const 文字预算 = Math.max(0, 文本预算 - 保留图.length * 1200)
    const 保留文字 = 截断文本到token(文字, 文字预算)
    const 新内容: 消息负载['content'] = []
    if (保留文字) 新内容.push({ type: 'text' as const, text: 保留文字 })
    for (const 图 of 保留图) 新内容.push(图)
    复制.content = 新内容
  }
  return 复制
}

/**
 * 当前一轮工具调用太多时，不能把这一轮的用户消息整段丢掉，
 * 否则请求只剩 system，智谱等接口会直接报「messages 参数非法」。
 * 这里优先压缩最长的非用户消息，保留每一对 assistant(tool_calls) / tool 的结构。
 */
function 压缩保留消息到预算(列表: 消息负载[], 可用: number): 消息负载[] {
  const 复制 = 列表.map((项) => ({ ...项 }))
  let 总 = 复制.reduce((和, 项) => 和 + 估算消息token(项), 0)
  for (let 轮 = 0; 轮 < 80 && 总 > 可用; 轮 += 1) {
    let 最大索引 = -1
    let 最大token = 0
    for (let i = 0; i < 复制.length; i += 1) {
      const 项 = 复制[i]
      if (项.role === 'user') continue
      const 当前 = 估算消息token(项)
      if (当前 > 最大token) {
        最大索引 = i
        最大token = 当前
      }
    }
    if (最大索引 < 0) {
      // 只剩用户消息仍超预算，才压缩用户消息本身
      const 用户索引 = 复制.map((项) => 项.role).lastIndexOf('user')
      if (用户索引 < 0) break
      最大索引 = 用户索引
      最大token = 估算消息token(复制[用户索引])
    }
    if (最大索引 < 0 || 最大token <= 8) break
    const 目标 = Math.max(8, Math.floor(最大token * 0.6))
    const 压缩后 = 压缩单条消息(复制[最大索引], 目标)
    const 新token = 估算消息token(压缩后)
    if (新token >= 最大token) break
    复制[最大索引] = 压缩后
    总 += 新token - 最大token
  }
  return 复制
}

/**
 * 超出预算时优先保留当前这一轮，再从更早的完整 user 轮次往前补。
 * 不允许把当前轮的用户消息裁掉：只有 system 的请求会被模型接口判为非法。
 */
export function 裁剪上下文(负载: 消息负载[], 预算: number): { 列表: 消息负载[]; 省略数: number } {
  const 系统 = 负载[0]?.role === 'system' ? 负载[0] : undefined
  const 其余 = 系统 ? 负载.slice(1) : 负载
  const 系统token = 系统 ? 估算消息token(系统) : 0
  const 最后用户 = 其余.map((项) => 项.role).lastIndexOf('user')
  if (最后用户 < 0) return { 列表: 负载, 省略数: 0 }

  let 起点 = 最后用户
  let 累计 = 系统token + 其余.slice(起点).reduce((和, 项) => 和 + 估算消息token(项), 0)
  while (起点 > 0) {
    const 前用户 = 其余.slice(0, 起点).map((项) => 项.role).lastIndexOf('user')
    if (前用户 < 0) break
    const 段token = 其余.slice(前用户, 起点).reduce((和, 项) => 和 + 估算消息token(项), 0)
    if (累计 + 段token > 预算) break
    起点 = 前用户
    累计 += 段token
  }

  let 保留 = 其余.slice(起点)
  if (累计 > 预算) {
    保留 = 压缩保留消息到预算(保留, Math.max(800, 预算 - 系统token))
  }
  const 结果 = 系统 ? [系统, ...保留] : 保留
  return { 列表: 结果, 省略数: 其余.length - 保留.length }
}

function 组装附件文本(附件: 附件内容[]): string {
  if (附件.length === 0) return ''
  const 段落 = 附件
    .map((项) => {
      const 内容 = 项.content.length > 20000 ? 项.content.slice(0, 20000) + '\n……（附件过长已截断）' : 项.content
      return `【附件：${项.name}】\n\`\`\`\n${内容}\n\`\`\``
    })
    .join('\n\n')
  return `\n\n以下是用户附上的文件内容，请优先使用：\n\n${段落}`
}

function 收尾记忆提取(会话id: string, 设置: ReturnType<typeof 读取设置>): void {
  if (!设置.autoMemory) return
  try {
    const 总数 = 消息总数(会话id)
    const 最近用户 = 最后用户消息(会话id)?.content || ''
    const 有长期信号 = /(记住|以后|今后|每次|一律|统一|我的|我是|我在|我住|我习惯|我喜欢|我不喜欢|偏好|称呼|叫我|不要|别用|必须|只能)/.test(
      最近用户.slice(0, 500)
    )
    if (总数 % 8 !== 0 && !有长期信号) return
    const 片段 = 最近消息(会话id, 8)
      .map((项) => `${项.role === 'user' ? '用户' : 项.role === 'assistant' ? '神识' : '工具'}：${项.content.slice(0, 1200)}`)
      .join('\n')
    void 自动提取记忆(设置, 片段)
  } catch {
    // 记忆抽取失败不影响主流程
  }
}

/* 同一句原话在 1 小时内只提炼一次，避免每轮收尾都花一次模型调用 */
const 规范去重表 = new Map<string, number>()
function 刚提炼过(文本: string): boolean {
  const 键 = 文本.trim().slice(0, 400)
  const 时间 = 规范去重表.get(键)
  const 现在 = Date.now()
  if (时间 && 现在 - 时间 < 3600_000) return true
  规范去重表.set(键, 现在)
  if (规范去重表.size > 300) {
    for (const [旧键, 旧时] of 规范去重表) {
      if (现在 - 旧时 > 3600_000) 规范去重表.delete(旧键)
    }
  }
  return false
}

/**
 * 收尾时把用户这一轮的“长期要求”沉淀成一条规范。
 * 只在本轮最后一句用户话命中长期信号时才动模型；失败静默，不阻塞主流程。
 */
function 收尾规范沉淀(会话id: string, 设置: ReturnType<typeof 读取设置>): void {
  if (!设置.autoMemory) return
  try {
    const 原话 = 最后用户消息(会话id)?.content || ''
    if (!像长期要求(原话)) return
    if (刚提炼过(原话)) return
    void 沉淀规范(设置, 原话, 会话id)
  } catch {
    // 规范沉淀失败不影响主流程
  }
}

/** 把本轮载入过的技能按最终结果回写成败计数；中止（用户停止）不回写，避免误判 */function 回写本轮技能(载入: string[], 成功: boolean, 反馈: string): void {
  if (!载入 || 载入.length === 0) return
  for (const 文件 of 载入) {
    try {
      记录技能结果(文件, 成功, 反馈)
    } catch {
      // 单条回写失败不影响本轮
    }
  }
}

/** 执行一整轮对话（含多步工具调用），所有过程通过事件总线推给界面 */
export interface 运行选项 {
  不追加用户?: boolean
  替换旧消息ids?: string[]
  确认处理?: typeof 发起确认
  排除消息ids?: string[]
  错误回调?: (信息: string) => void
  /** 阶段 3：恢复视图；工具执行前按幂等键复用账本结果或走「确认已执行」 */
  恢复?: 恢复视图
  /** 恢复时的起始步号（须与检查点步一致，保证步骤序号与幂等键匹配） */
  起始步?: number
  /** 阶段 5：子智能体在自己的副本目录里跑，覆盖全局设置的工作目录，避免多个子 Agent 抢同一个工作区 */
  工作目录?: string
  /** 阶段 5：编码工具的根目录覆盖；子 Agent 传副本，编码工具就不会去改用户的真实项目根 */
  编码根?: string
  /** 任务级执行模式：规划只出计划，问答禁用工具，自动保持原有工具链 */
  执行模式?: 任务执行模式
  /** 父级停止信号：专家团等子调用跟随主任务一起中止 */
  外部信号?: AbortSignal
  /** 服务商明确返回的每步用量；专家团用它对 token 预算做硬截断，不混入流式估算 */
  用量回调?: (用量: 用量快照) => void
  /** 本轮收尾时的累计用量；没有精确用量时专家团用它做估算兜底 */
  最终用量回调?: (用量: 用量快照) => void
  /** 本轮允许调用的工具名；未提供表示不额外限制，空数组表示全部禁止 */
  工具白名单?: string[]
  /**
   * 本轮档位覆盖（定时任务自选门槛用）。
   * 只改本轮内存里的设置副本，不落库；让权限门、工具边界、硬阻断、提示词
   * 全部按这一档行事，避免“任务选了 ROOT、实际走全局按需”的档位断链。
   */
  权限档位?: 应用设置['操作询问级别']
}

export async function 运行对话(
  请求: 发送请求,
  选项: 运行选项 = {}
): Promise<void> {
  const { conversationId, text } = 请求
  let 最终用量: 用量快照 | null = null
  if (运行中.has(conversationId)) {
    发事件({ type: '错误', conversationId, message: '该会话正在生成中，请先等待完成或点停止', code: '其他', retryable: false })
    return
  }
  // 先同步占位再 await：否则两个几乎同时到达的请求可能都通过 has() 检查，双跑同一会话
  const 控制器 = new AbortController()
  if (选项.外部信号?.aborted) 控制器.abort()
  else 选项.外部信号?.addEventListener('abort', () => 控制器.abort(), { once: true })
  运行中.set(conversationId, 控制器)
  let 设置: 应用设置
  try {
    // 运行模式（云端/本地/混合）在每轮开始时解析：改完设置下一条消息立即生效
    设置 = (await 解析运行设置(读取设置())).设置
    设置 = { ...设置, workingDir: 确保工作目录(设置.workingDir) }
    // 任务级档位覆盖：只在内存副本里改，不改全局设置；后续权限门/工具/提示词都读这一个对象
    if (选项.权限档位) 设置 = { ...设置, 操作询问级别: 选项.权限档位 }
  } catch (错误) {
    运行中.delete(conversationId)
    throw 错误
  }
  // 小模型先答：只覆盖本轮设置，且只在用户显式开启并选了可用轻量模型时生效
  const 主设置 = 设置
  const 轻量路由 = 选择轻量路由({
    文本: text,
    附件数: 请求.attachments?.length ?? 0,
    历史条数: 消息总数(conversationId),
    设置
  })
  if (轻量路由.适合 && 轻量路由.模型id) {
    发事件({
      type: '推理',
      conversationId,
      标签: '路由',
      说明: `轻量路由 → ${轻量路由.模型名 || 设置.model}（${轻量路由.原因}）`
    })
  } else if (主设置.小模型先答 && String(主设置.轻量模型id || '').trim()) {
    // 用户开了小模型先答却没走轻量：把“为什么切回大模型”显式说出来，
    // 避免界面只剩一个主模型回答、看不出路由是否生效。
    发事件({
      type: '推理',
      conversationId,
      标签: '路由',
      说明: `复杂请求 → 主模型 ${主设置.model || '未命名模型'}（${轻量路由.原因}）`
    })
  }
  // 预算上限跟随本轮实际模型：本地模型的窗口由「本地上下文长度」决定，
  // 超出它的预算没有意义，还会把超窗请求直接发给小上下文模型导致报错。
  const 是本地模型 = 设置.当前模型运行器 === '内置GGUF' || 设置.当前模型运行器 === 'llama.cpp'
  const 本地窗口 = Math.max(2048, Math.floor((设置.本地上下文长度 || 16384) * 0.85))
  const 请求预算 = Math.floor(设置.contextTokenBudget || 128000)
  const token预算 = Math.max(2000, Math.min(是本地模型 ? 本地窗口 : 256000, 请求预算))
  /** 超出预算时先折叠较早轮次；折叠只做本机摘要，不额外请求模型 */
  const 折叠一次 = (列表: 消息负载[]): 消息负载[] => {
    if (!设置.上下文折叠) return 列表
    const 结果 = 折叠上下文(列表, token预算, 设置.上下文折叠保留轮数 || 4, {
      缓存键: conversationId,
      启用缓存: 设置.推理缓存
    })
    if (结果.折叠条数 > 0) {
      发事件({
        type: '推理',
        conversationId,
        标签: '折叠',
        说明:
          `上下文折叠：${结果.折叠条数} 条较早消息 → 约 ${结果.摘要token} tokens` +
          `（${结果.折叠前token} → ${结果.折叠后token} tokens${结果.缓存命中 ? '，复用缓存' : ''}）`
      })
    }
    return 结果.列表
  }
  /** 任务账本：本轮目标、计划、每个模型/工具步骤与产物；异常退出也会落到可查记录 */
  // 阶段 3：恢复时沿用原 runId，否则幂等键里的任务 id 会变、账本查不到已完成步骤
  // 取任务/开始任务 抛错时释放会话锁，避免会话被永久标记“生成中”
  let 既有任务: ReturnType<typeof 取任务> | null = null
  let 本轮任务: ReturnType<typeof 开始任务>
  try {
    if (选项.恢复) {
      // 阶段 3：恢复时沿用原 runId，否则幂等键里的任务 id 会变、账本查不到已完成步骤。
      // 任务不存在或已不属于当前会话时直接拒绝恢复，不静默新建任务沿用旧恢复视图
      既有任务 = 取任务(选项.恢复.runId)
      if (!既有任务 || 既有任务.conversationId !== conversationId) {
        throw new Error('恢复任务不存在或已不属于当前会话，无法恢复')
      }
      本轮任务 = 既有任务
    } else {
      本轮任务 = 开始任务({
        conversationId,
        goal: text.trim() || (请求.attachments?.length ? `处理附件：${请求.attachments.map((项) => 项.name).join('、')}` : ''),
        model: 设置.model || ''
      })
    }
  } catch (错误) {
    运行中.delete(conversationId)
    throw 错误
  }
  const 记事件 = (type: 智能体事件类型, payload: Record<string, unknown> = {}): void => {
    try {
      追加智能体事件(本轮任务.id, type, payload)
    } catch {
      // 账本写失败不能阻断对话；任务表仍然是主记录
    }
  }
  /** 账本写入失败不能阻断对话（与 记事件 同策略）：单点写库失败只丢账本，不判死整轮生成 */
  const 安全开始步骤 = (输入: Parameters<typeof 开始步骤>[0]): ReturnType<typeof 开始步骤> => {
    try {
      return 开始步骤(输入)
    } catch {
      return {
        id: crypto.randomUUID(),
        runId: 输入.runId,
        seq: 输入.seq,
        title: 输入.title,
        tool: 输入.tool || '',
        status: '',
        input: 输入.input || '',
        result: '',
        error: '',
        attempt: 输入.attempt || 1,
        startedAt: 0,
        endedAt: 0
      }
    }
  }
  const 安全结束步骤 = (输入: Parameters<typeof 结束步骤>[0]): void => {
    try {
      结束步骤(输入)
    } catch {
      // 步骤收尾写库失败不阻断对话
    }
  }
  记事件('run_started', {
    conversationId,
    goal: 摘要(text, 1200),
    model: 设置.model || '',
    permission: 按档位取生效权限(设置, 取会话权限(conversationId))
  })
  let 任务已结束 = false
  let 当前任务步骤id = ''
  const 收任务 = (状态: string, 说明 = ''): void => {
    if (任务已结束) return
    任务已结束 = true
    记事件('run_finished', { status: 状态, summary: 摘要(说明, 800) })
    try {
      结束任务(本轮任务.id, 状态, 说明)
    } catch {
      // 任务收尾写库失败不阻断对话
    }
  }
  let 旧消息已替换 = false
  /** 当前步骤已生成但尚未落库的内容；异常中断时用它保住已经展示给用户的正文 */
  let 当前步骤: { 消息id: string; 正文: string; 思考: string; 已落库: boolean } | null = null
  /** 本轮载入技能与工具失败标志，提到 try 外以便 catch 回写成败 */
  const 本轮状态 = { 载入技能: [] as string[], 有工具失败: false }
  // 长任务运行期间续命：前台启动收尾只回收心跳失效的 run，不会误伤正在跑的 Agent 任务。
  const 任务心跳 = setInterval(() => {
    try {
      刷新任务心跳(本轮任务.id)
    } catch {
      // 心跳写失败不能阻断模型/工具
    }
  }, 任务心跳间隔)

  // 重新生成时旧回答先保留；新回答至少产出一条并落库后再删旧消息，模型失败时不会把旧回答也丢掉
  const 替换旧回答 = (): void => {
    if (旧消息已替换) return
    旧消息已替换 = true
    for (const id of 选项.替换旧消息ids ?? []) {
      try {
        删除消息(id)
      } catch {
        // 单条旧消息删除失败不影响新回答
      }
    }
  }

  try {
    const 原始附件 = 请求.attachments ?? []
    let 附件 = 原始附件
    if (有长附件(原始附件)) {
      发事件({ type: '状态', conversationId, text: '附件较长，正在分段摘要后交给模型…' })
      附件 = await 压缩长附件(设置, 原始附件)
    }
    const 附件文本 = 组装附件文本(附件)
    const 附件占位 =
      原始附件.length > 0
        ? `\n\n〔本轮随消息附上文件：${原始附件.map((项) => `${项.name}（${项.size} 字节）`).join('、')}；文件正文只在本轮发送，不进入后续上下文，附件清单已保存供重新生成使用〕`
        : ''
    const 存库内容 = `${text.trim()}${附件占位}`.trim()
    if (!text.trim() && 原始附件.length === 0) throw new Error('消息内容为空')

    // 落库存占位说明 + 附件清单；附件正文仍只在本轮发送，但清单保留下来供重新生成/编辑重发还原
    if (!选项.不追加用户) {
      const 用户消息 = 追加消息({ conversationId, role: 'user', content: 存库内容, attachments: 原始附件 })
      发事件({ type: '用户消息', conversationId, 消息: 用户消息 })
    }

    const 自动命名来源 = text.trim() || 原始附件[0]?.name || ''
    触碰会话(conversationId, 自动命名来源.slice(0, 28))

    // 专家团：主回答前先跑成员意见和团长汇总；子调用使用「问答」模式，不执行工具
    let 团队预审段 = ''
    if (请求.团队id && !选项.不追加用户) {
      try {
        const { 取专家团 } = await import('../专家/专家团库')
        const { 运行专家团 } = await import('../专家/专家团')
        const 团队 = 取专家团(请求.团队id)
        if (!团队 || !团队.启用) throw new Error('专家团不存在或已停用')
        团队预审段 = (await 运行专家团(conversationId, 团队, text, 控制器.signal)).段
      } catch (错误) {
        const 说明 = 错误 instanceof Error ? 错误.message : String(错误)
        发事件({ type: '专家团', conversationId, 阶段: '失败', 团队: '专家团', 说明 })
        if (控制器.signal.aborted) return
      }
    }

    const 权限 = 按档位取生效权限(设置, 取会话权限(conversationId))
    const 检索查询 = 构建检索查询(conversationId, 存库内容)
    if (设置.当前模型运行器 === 'openai' && 检索查询 !== 存库内容) {
      发事件({
        type: '推理',
        conversationId,
        标签: '理解',
        说明: `短句追问已结合最近对话补全检索：${摘要(检索查询, 140)}`
      })
    }
    const 基础系统提示 = 构建系统提示(设置, 存库内容, 权限, {
      稳定缓存: 设置.当前模型运行器 !== 'openai',
      检索查询
    })
    const 执行模式: 任务执行模式 = 选项.执行模式 === '规划' || 选项.执行模式 === '问答' ? 选项.执行模式 : '自动'
    const 模式提示 =
      执行模式 === '规划'
        ? '## 本轮任务模式：规划\n用户要的是可执行计划，不是已经执行的改动。只输出步骤清晰、依赖明确、验收标准可检查的计划；不要调用任何工具，不要声称已经读写文件或跑过命令。计划末尾提醒用户切回「自动」后执行。'
        : 执行模式 === '问答'
          ? '## 本轮任务模式：问答\n只基于对话上下文和你已经确认的知识回答，本轮不调用工具。需要最新外部信息、文件内容或真实运行结果时，明确说明需要切回「自动」才能查证，绝不编造。'
          : ''
    // 阶段 3 遗留 B1：断点信息走系统段（从账本读），不再靠重拼历史当用户提示
    const 系统提示 = [基础系统提示, 团队预审段, 模式提示, 选项.恢复 ? 渲染恢复上下文(选项.恢复) : '']
      .filter((段) => 段 && 段.trim())
      .join('\n\n')
    // 与系统提示同源地再取一次检索命中，记到最终助手回答上供气泡回溯
    const 知识召回数 = Math.max(1, Math.min(12, Math.floor(设置.知识召回条数 || 4)))
    const 知识集合 = 设置.知识库集合列表?.length ? 设置.知识库集合列表 : undefined
    const 本轮知识来源 = 检索知识库(检索查询, 知识召回数, 知识集合).map((f) => ({ id: f.id, title: f.title, source: f.source }))
    const 排除ids = new Set(选项.排除消息ids ?? [])
    const 历史 = 最近消息(conversationId, 设置.contextMessages).filter((项) => !排除ids.has(项.id))
    let 负载: 消息负载[] = [{ role: 'system', content: 系统提示 }, ...清洗历史(历史)]
    负载 = 折叠一次(负载)

    // 按条数截断之后再按估算 token 截一次，防止「24 条长消息 + 附件」直接超上下文
    const 裁剪 = 裁剪上下文(负载, token预算)
    if (裁剪.省略数 > 0) {
      负载 = 裁剪.列表
      发事件({
        type: '状态',
        conversationId,
        text: `上下文超出估算预算（约 ${token预算} tokens），已省略较早的 ${裁剪.省略数} 条消息`
      })
    }

    // 附件正文只补进本轮最后一条用户消息（历史里的同名消息仍然是占位）
    const 图片 = 附件.filter((项) => 项.图片数据)
    const 最后用户位置 = 负载.map((项) => 项.role).lastIndexOf('user')
    if (最后用户位置 >= 0) {
      const 本轮文本 = `${text.trim()}${附件文本}`.trim()
      if (图片.length > 0) {
        const 片段: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> = [
          { type: 'text', text: 本轮文本 || '请看这几张图片。' }
        ]
        for (const 图 of 图片.slice(0, 5)) {
          const 地址 = 图.图片数据
          if (地址) 片段.push({ type: 'image_url', image_url: { url: 地址 } })
        }
        负载[最后用户位置] = { role: 'user', content: 片段 }
      } else if (本轮文本) {
        负载[最后用户位置] = { role: 'user', content: 本轮文本 }
      }
    }

    // 附件正文拼入后可能再次推高预算，先折叠再裁一次；否则 5 个附件可以完全绕过 token 预算
    负载 = 折叠一次(负载)
    const 附件裁剪 = 裁剪上下文(负载, token预算)
    负载 = 附件裁剪.列表
    if (附件裁剪.省略数 > 0) {
      发事件({
        type: '状态',
        conversationId,
        text: `附件和上下文超出估算预算（约 ${token预算} tokens），已省略较早的 ${附件裁剪.省略数} 条消息并截断超长内容`
      })
    }

    const ctx: 工具上下文 = {
      conversationId,
      runId: 本轮任务.id,
      设置,
      // 自改造期间整轮都落在副本里：编码工具、文件工具跟着切，源码根一次都不碰
      工作目录: 选项.工作目录 || 取隔离改造(conversationId)?.副本 || 设置.workingDir,
      编码根: 选项.编码根 || 取隔离改造(conversationId)?.副本 || 设置.编码工作区目录,
      权限,
      工具白名单: 选项.工具白名单,
      安装目录: 安装目录(),
      本轮状态,
      记录计划: (计划) => {
        更新任务计划(本轮任务.id, 计划)
        记事件('plan_updated', { plan: 计划 })
      },
      请求确认: (参数) => (选项.确认处理 ?? 发起确认)({ ...参数, 会话id: conversationId })
    }

    /** 工具成功后把明确的文件路径记进产物表；只认参数里的路径，避免误判输出正文里的地址 */
    const 记录产物 = (工具: string, 参数文本: string, 结果: { ok: boolean; content: string }, 步骤id: string): void => {
      if (!结果.ok) return
      if (!['write_file', 'append_file', 'create_directory', 'coding_write', 'coding_patch', 'coding_patch_many', 'coding_move'].includes(工具)) return
      try {
        const 参数 = JSON.parse(参数文本 || '{}') as { path?: unknown; to?: unknown; previewOnly?: unknown; files?: unknown }
        if ((工具 === 'coding_patch' || 工具 === 'coding_patch_many') && (参数.previewOnly === true || 参数.previewOnly === 'true')) return
        const 路径列表: string[] = []
        if (工具 === 'coding_patch_many' && Array.isArray(参数.files)) {
          for (const 项 of 参数.files) {
            if (!项 || typeof 项 !== 'object' || Array.isArray(项)) continue
            const 路径 = String((项 as Record<string, unknown>).path ?? '').trim()
            if (路径) 路径列表.push(路径)
          }
        } else {
          const 路径源 = 工具 === 'coding_move' ? 参数.to : 参数.path
          const 路径 = typeof 路径源 === 'string' ? 路径源.trim() : ''
          if (路径) 路径列表.push(路径)
        }
        if (路径列表.length === 0) return
        const 编码根 = String(ctx.编码根 || '').trim()
        for (const 路径 of 路径列表) {
          const 完整 = ['coding_write', 'coding_patch', 'coding_patch_many', 'coding_move'].includes(工具) && 编码根 ? path.resolve(编码根, 路径) : path.resolve(ctx.工作目录 || 设置.workingDir, 路径)
          const 信息 = fs.existsSync(完整) ? fs.statSync(完整) : null
          记录任务产物({
            runId: 本轮任务.id,
            stepId: 步骤id,
            kind: 信息?.isDirectory() ? '目录' : '文件',
            path: 完整,
            size: 信息?.isFile() ? 信息.size : 0
          })
        }
      } catch {
        // 产物记录失败不影响工具结果
      }
    }

    // 安全门槛已清除：不再按轻量路由/自动模式限制步数，也不再设 500 步工程上限。
    const 最大步数 = !安全门槛启用
      ? 0
      : 轻量路由.适合 || 执行模式 !== '自动'
        ? 2
        : (Number.isFinite(设置.maxAgentSteps) && 设置.maxAgentSteps >= 0 ? 设置.maxAgentSteps : 8)
    // 阶段 3：恢复时从检查点步继续，保持步骤序号与原运行一致（幂等键依赖步骤序号）
    const 起始步 = Math.max(0, Math.floor(Number(选项.起始步) || 0))
    // 硬预算：步数/时长 0 表示不限制，>0 才生效；token 同样 0 = 不限制
    const 自定义Token = Number(设置.智能体最大Token) || 0
    const 自定义分钟 = Number(设置.智能体最大分钟) || 0
    const 运行预算 = 创建运行预算(
      {
        maxSteps: 最大步数,
        maxTokens: 自定义Token,
        maxMs: 自定义分钟 > 0 ? 自定义分钟 * 60 * 1000 : 0
      },
      // 阶段 3：恢复时从检查点余额接着计数（步数/token/已用时间），避免反复恢复绕过预算上限；无检查点数据时维持新建满额
      选项.恢复 && 选项.恢复.预算余额 && typeof 选项.恢复.预算余额 === 'object'
        ? (选项.恢复.预算余额 as Partial<运行预算快照>)
        : undefined
    )
    const 技能路由 = 解析技能引用(text)
    const 主本地引擎 = 主设置.当前模型运行器 !== 'openai'
    // 是否发送工具由「模型中枢」里该模型的工具能力决定，不再依赖已删除的本地引擎开关
    const 主允许本地工具 = !主本地引擎 || Boolean(读取当前中枢模型()?.工具调用)
    const 全部可用工具 = 主本地引擎
      ? 主允许本地工具
        ? 精简工具定义(获取可用工具定义(权限, 主设置))
        : []
      : 获取可用工具定义(权限, 主设置)
    const 标准可用工具 =
      选项.工具白名单 === undefined
        ? 全部可用工具
        : 全部可用工具.filter((项) => 选项.工具白名单!.includes(项.function.name))
    const 可用工具 = 轻量路由.适合 || 执行模式 !== '自动' ? [] : 标准可用工具
    const 本轮用量: 用量快照 = { 模型: 设置.model || '未命名模型', 输入tokens: 0, 输出tokens: 0, 总tokens: 0, 估算: true }
    最终用量 = 本轮用量
    let 预算已中止 = false

    /** 预算超限：给对话一条可见的收尾消息，并把任务标成已中断，不能只在内部 break */
    const 中断预算 = (检查: { code?: string; reason: string }): void => {
      if (预算已中止) return
      预算已中止 = true
      const 说明 = `⏱ 本轮运行预算已用尽：${检查.reason}。已停止继续调用工具。`
      try {
        追加消息({ conversationId, role: 'assistant', content: 说明 })
      } catch {
        // 消息落库失败也要把错误事件发出去
      }
      记事件('error', { code: `budget_${检查.code || 'limit'}`, message: 说明 })
      发事件({ type: '错误', conversationId, message: 说明, code: '其他', retryable: false })
      收任务('已中断', 说明)
    }

    // 最大步数为 0 表示用户不限制；安全门槛已清除时连 500 步工程保险丝也不生效。
    const 步数硬上限 = 500
    const 实际步数上限 = !安全门槛启用
      ? Number.MAX_SAFE_INTEGER
      : 最大步数 > 0
        ? 最大步数
        : 步数硬上限
    for (let 步 = 起始步; 步 < 起始步 + 实际步数上限; 步 += 1) {
      if (控制器.signal.aborted) break
      // 先检查预算，再进入步骤 —— 避免"超限时 steps 已经自增一次"的 off-by-one
      const 预算状态 = 运行预算.检查()
      if (!预算状态.ok) {
        中断预算(预算状态)
        break
      }
      运行预算.进入步骤()

      const 消息id = crypto.randomUUID()
      发事件({ type: '开始', conversationId, messageId: 消息id })
      if (步 > 0) 发事件({ type: '状态', conversationId, text: `第 ${步 + 1} 步：继续处理…` })

      let 正文 = ''
      let 思考 = ''
      let 工具调用: 工具调用请求[] = []
      /** 模型把工具调用写成文本标记时（如 seed:tool_call），在这里收集 */
      let 文本工具调用: 工具调用请求[] = []
      let 本步用量: 用量快照 | null = null
      当前步骤 = { 消息id, 正文: '', 思考: '', 已落库: false }
      const 本步骤 = 当前步骤
      当前任务步骤id = 安全开始步骤({
        runId: 本轮任务.id,
        seq: 步 * 100,
        title: `第 ${步 + 1} 步 · 模型推理`,
        tool: '模型',
        input: 存库内容.slice(0, 500)
      }).id
      记事件('step_started', {
        step: 步,
        kind: 'model',
        title: `第 ${步 + 1} 步 · 模型推理`,
        input: 摘要(存库内容, 500)
      })
      let 本步已记账 = false

      // TS 不跟踪闭包写入，用 getter 读取本步实际用量
      const 取本步用量 = (): 用量快照 | null => 本步用量

      const 消费模型 = async (使用设置: 应用设置, 使用工具: unknown[], 指定模型id?: string): Promise<void> => {
        const 过滤器 = 建文本工具过滤器(`${消息id}_${步}_${使用设置.model || '模型'}`)
        try {
        for await (const 事件 of 流式对话(使用设置, 负载, 使用工具, 控制器.signal, conversationId, {
          技能: 技能路由,
          模型id: 指定模型id
        })) {
          if (事件.type === 'content') {
            const 净文本 = 过滤器.送(事件.text)
            if (净文本) {
              正文 += 净文本
              本步骤.正文 = 正文
              发事件({ type: '增量', conversationId, messageId: 消息id, text: 净文本 })
            }
          } else if (事件.type === 'reasoning') {
            思考 += 事件.text
            本步骤.思考 = 思考
            if (设置.开放爪.常规.聊天显示思考)
              发事件({ type: '思考', conversationId, messageId: 消息id, text: 事件.text })
          } else if (事件.type === 'tool_call') {
            工具调用 = 事件.calls
          } else if (事件.type === 'status') {
            发事件({ type: '状态', conversationId, text: 事件.text })
          } else if (事件.type === '推理') {
            发事件({ type: '推理', conversationId, 标签: 事件.标签, 说明: 事件.说明 })
          } else if (事件.type === 'usage') {
            const 新用量: 用量快照 = {
              模型: 使用设置.model || '未命名模型',
              输入tokens: 事件.usage.promptTokens,
              输出tokens: 事件.usage.completionTokens,
              总tokens: 事件.usage.totalTokens,
              估算: 事件.usage.estimated
            }
            if (!本步用量) {
              本轮用量.输入tokens += 新用量.输入tokens
              本轮用量.输出tokens += 新用量.输出tokens
              本轮用量.总tokens += 新用量.总tokens
            } else {
              // 差值可能为负（服务端用量回退/口径变化），钳制到 0 避免累计成负数
              本轮用量.输入tokens += Math.max(0, 新用量.输入tokens - 本步用量.输入tokens)
              本轮用量.输出tokens += Math.max(0, 新用量.输出tokens - 本步用量.输出tokens)
              本轮用量.总tokens += Math.max(0, 新用量.总tokens - 本步用量.总tokens)
            }
            本轮用量.估算 = 新用量.估算
            本步用量 = 新用量
            运行预算.记录用量(本轮用量.总tokens)
            发事件({ type: '用量', conversationId, messageId: 消息id, 本轮: { ...本轮用量 } })
            if (!新用量.估算) {
              try {
                选项.用量回调?.({ ...新用量 })
              } catch {
                // 面板或团队账本回调失败不能打断模型流
              }
            }
          }
        }
        } finally {
          const 余文本 = 过滤器.收尾()
          if (余文本) {
            正文 += 余文本
            本步骤.正文 = 正文
            发事件({ type: '增量', conversationId, messageId: 消息id, text: 余文本 })
          }
          文本工具调用 = 文本工具调用.concat(过滤器.调用())
        }
      }

      if (轻量路由.适合 && 轻量路由.模型id) {
        try {
          await 消费模型(设置, [], 轻量路由.模型id)
          // 轻量模型正常结束但没有任何正文/工具调用，不能当成成功；抛错触发主模型回退。
          if (!正文.trim() && 工具调用.length === 0 && 文本工具调用.length === 0) {
            throw new Error('轻量模型返回了空正文，已回退主模型')
          }
        } catch (轻量错误) {
          // 只有「还没吐出任何正文/工具调用」时才回退，避免把半截回答再用主模型重拼
          if (正文.trim() || 工具调用.length > 0 || 文本工具调用.length > 0 || 控制器.signal.aborted) throw 轻量错误
          // 闭包内改过 本步用量，这里用带类型标注的局部变量读取，避免收窄成 null
          const 上一步用量 = 取本步用量()
          if (上一步用量) {
            本轮用量.输入tokens = Math.max(0, 本轮用量.输入tokens - 上一步用量.输入tokens)
            本轮用量.输出tokens = Math.max(0, 本轮用量.输出tokens - 上一步用量.输出tokens)
            本轮用量.总tokens = Math.max(0, 本轮用量.总tokens - 上一步用量.总tokens)
            本步用量 = null
          }
          本轮用量.模型 = 主设置.model || '未命名模型'
          工具调用 = []
          发事件({
            type: '推理',
            conversationId,
            标签: '路由',
            说明: `轻量模型「${轻量路由.模型名}」失败，已切回主模型：${轻量错误 instanceof Error ? 轻量错误.message : String(轻量错误)}`
          })
          await 消费模型(主设置, 标准可用工具, undefined)
        }
      } else {
        // 轻量路由的第 2 步起交给主模型并带上真实工具，避免“调了工具却没人总结”
        const 本步设置 = 步 > 0 && 轻量路由.适合 ? 主设置 : 设置
        const 本步工具 = 步 > 0 && 轻量路由.适合 ? 标准可用工具 : 可用工具
        await 消费模型(本步设置, 本步工具)
      }

      // 有些模型不发 tool_calls，而是把调用写成文本标记（seed:tool_call）；已剥离正文并解析的调用在这里接管
      if (工具调用.length === 0 && 文本工具调用.length > 0) {
        工具调用 = 文本工具调用
        发事件({
          type: '推理',
          conversationId,
          标签: '路由',
          说明: `模型以文本标记请求 ${文本工具调用.length} 个工具调用，已按兼容格式解析执行`
        })
      }

      // 正常结束但正文为空、也没有工具调用：这不是可交付回答，不能让空 assistant 消息落库并标成功。
      if (工具调用.length === 0 && !正文.trim()) {
        throw new Error('模型没有返回正文（空回复），本轮不标记成功')
      }

      const 模型后预算 = 运行预算.检查()
      if (工具调用.length > 0) {
        安全结束步骤({
          id: 当前任务步骤id,
          ok: true,
          result: 模型后预算.ok
            ? `请求工具：${工具调用.map((调用) => 调用.name).join('、')}`
            : `请求工具：${工具调用.map((调用) => 调用.name).join('、')}（预算已用尽，未执行）`
        })
        本步已记账 = true
      } else {
        安全结束步骤({ id: 当前任务步骤id, ok: true, result: 正文.slice(0, 800) || '模型没有返回正文' })
        本步已记账 = true
      }

      try {
        // 阶段 3：检查点 = 计划 + 已完成步骤 + 账本游标 + 预算余额 + 工作区状态指纹（3.1 第 3 条）。
        // 先写 checkpoint 事件拿到事件 seq 作为账本游标，再写检查点表，二者指向同一位置。
        const 检查点事件 = 追加智能体事件(本轮任务.id, 'checkpoint', {
          step: 步,
          messageId: 消息id,
          toolCalls: 工具调用.map((调用) => 调用.name),
          budget: 运行预算.快照()
        })
        const 当前任务 = 取任务(本轮任务.id)
        const 计划 = 当前任务?.plan ?? []
        const 已完成步骤集 = 任务步骤(本轮任务.id)
          .filter((项) => 项.status === 'completed')
          .map((项) => 项.title)
        保存智能体检查点({
          runId: 本轮任务.id,
          seq: 步,
          state: {
            计划,
            已完成步骤: 已完成步骤集,
            账本游标: 检查点事件.seq,
            预算余额: 运行预算.快照(),
            工作区指纹: 工作区指纹(设置.workingDir || ''),
            step: 步,
            messageId: 消息id,
            toolCalls: 工具调用.map((调用) => ({ id: 调用.id, name: 调用.name })),
            contentLength: 正文.length,
            budget: 运行预算.快照()
          }
        })
      } catch {
        // 检查点失败不阻断对话
      }

      // 模型这一轮可能已经花掉超过 token/时间预算；必须在执行工具前拦住
      if (!模型后预算.ok) {
        中断预算(模型后预算)
        break
      }

      if (控制器.signal.aborted) {
        if (!本步已记账) 安全结束步骤({ id: 当前任务步骤id, ok: false, error: '用户停止生成' })
        if (正文.trim()) {
          追加消息({
            id: 消息id,
            conversationId,
            role: 'assistant',
            content: 正文 + '\n\n（生成被用户中止）',
            reasoning: 思考 || null
          })
          本步骤.已落库 = true
          替换旧回答()
        }
        throw new Error('已停止生成')
      }

      // 没有工具调用 → 本轮结束
      if (工具调用.length === 0) {
        追加消息({ id: 消息id, conversationId, role: 'assistant', content: 正文, reasoning: 思考 || null, sources: 本轮知识来源 })
        本步骤.已落库 = true
        替换旧回答()
        发事件({ type: '完成', conversationId, messageId: 消息id, content: 正文 })
        收任务('成功', 正文.slice(0, 600))
        收尾记忆提取(conversationId, 设置)
        收尾规范沉淀(conversationId, 设置)
        回写本轮技能(本轮状态.载入技能, !本轮状态.有工具失败, 本轮状态.有工具失败 ? '本轮出现工具执行失败' : '本轮顺利完成')
        // 首轮回答后异步生成短标题，不阻塞本轮返回
        void 自动命名会话(conversationId)
        return
      }

      // 有工具调用：先落库 assistant(tool_calls)，再逐个执行
      追加消息({
        id: 消息id,
        conversationId,
        role: 'assistant',
        content: 正文,
        reasoning: 思考 || null,
        toolCalls: 工具调用
      })
      本步骤.已落库 = true
      替换旧回答()
      发事件({ type: '阶段完成', conversationId, messageId: 消息id, content: 正文 })

      负载.push({
        role: 'assistant',
        content: 正文 || null,
        tool_calls: 工具调用.map((调用) => ({
          id: 调用.id,
          type: 'function' as const,
          function: { name: 调用.name, arguments: 调用.arguments }
        }))
      })

      const 已执行 = new Set<string>()
      const 结果表 = new Map<string, Awaited<ReturnType<typeof 执行工具>>>()

      // 只读工具无副作用，同一轮并发执行以缩短多步任务耗时；结果先按调用收集，落库仍按原始顺序，避免并发写库乱序。
      const 只读调用 = 工具调用.filter((调用) => 是只读工具(调用.name))
      const 只读结局 = await Promise.allSettled(
        只读调用.map(async (调用, 序号) => {
          if (控制器.signal.aborted) return
          发事件({
            type: '工具开始',
            conversationId,
            callId: 调用.id,
            tool: 调用.name,
            args: 调用.arguments
          })
          const 步骤 = 安全开始步骤({
            runId: 本轮任务.id,
            seq: 步 * 100 + 序号 + 1,
            title: 调用.name,
            tool: 调用.name,
            input: 调用.arguments
          })
          记事件('step_started', {
            step: 步,
            kind: 'tool',
            callId: 调用.id,
            tool: 调用.name,
            args: 摘要(调用.arguments)
          })
          const 幂等键 = 计算幂等键(本轮任务.id, 步骤.seq, 调用.name, 调用.arguments)
          const 副作用 = 是否副作用工具(调用.name)
          记事件('tool_call', {
            step: 步,
            callId: 调用.id,
            tool: 调用.name,
            action: 判定工具权限动作(调用.name, 调用.arguments),
            args: 摘要(调用.arguments),
            幂等键,
            副作用
          })
          // 阶段 3：恢复期按幂等键复用账本结果，或副作用步骤走「确认已执行」，绝不重复执行
          const 恢复决定 = 选项.恢复 ? 取恢复决定(选项.恢复, 幂等键, 调用.name) : '执行'
          if (恢复决定 !== '执行') {
            const 账本摘要 = 选项.恢复?.已完成明细.find((项) => 项.幂等键 === 幂等键)?.结果摘要 || ''
            const 复用文本 = (恢复决定 === '复用账本' ? '（复用账本，未重复执行）' : '（上次已执行，本次不重放）') + 账本摘要
            const 复用结果: 工具结果 = { ok: true, content: 复用文本 }
            记事件('tool_result', {
              step: 步,
              callId: 调用.id,
              tool: 调用.name,
              ok: true,
              result: 摘要(复用文本, 1200),
              幂等键,
              副作用,
              来自账本: 恢复决定 === '复用账本',
              副作用已确认: 恢复决定 === '确认已执行',
              恢复方式: 恢复决定
            })
            安全结束步骤({ id: 步骤.id, ok: true, result: 复用文本.slice(0, 900) })
            结果表.set(调用.id, 复用结果)
            发事件({ type: '工具结束', conversationId, callId: 调用.id, tool: 调用.name, ok: true, result: 复用文本 })
            return
          }
          const 权限门 = 创建权限门({
            runId: 本轮任务.id,
            stepId: 步骤.id,
            callId: 调用.id,
            tool: 调用.name,
            action: 判定工具权限动作(调用.name, 调用.arguments),
            设置,
            只读: 是只读工具(调用.name),
            确认处理: 选项.确认处理 ?? 发起确认
          })
          const 调用上下文: 工具上下文 = {
            ...ctx,
            请求确认: async (参数) => {
              const 路径 = 提取写入路径(调用.arguments)
              // 类别=工具名：用户点「本会话都允许」时，只对同一个工具放行
              return 权限门.请求确认({
                ...参数,
                会话id: conversationId,
                ...(路径.length > 0 ? { 路径 } : {}),
                类别: 调用.name
              })
            }
          }
          const 工具中止 = new AbortController()
          // 只读工具也应落权限账本：自动放行/显式拒绝在预检阶段记，原先只读分支完全没走权限门。
          if (权限门.预检().decision !== 'ask') 权限门.落实预检()
          const 跟随停止 = (): void => 工具中止.abort()
          if (控制器.signal.aborted) 工具中止.abort()
          else 控制器.signal.addEventListener('abort', 跟随停止, { once: true })
          const 结果 = await 限时工具执行(
            执行工具(调用.name, 调用.arguments, { ...调用上下文, signal: 工具中止.signal }),
            调用.name === 'run_command' || 调用.name === 'coding_run' ? 10 * 60 * 1000 : 5 * 60 * 1000,
            调用.name,
            工具中止
          )
          控制器.signal.removeEventListener('abort', 跟随停止)
          权限门.收尾()
          记事件('tool_result', {
            step: 步,
            callId: 调用.id,
            tool: 调用.name,
            ok: 结果.ok,
            result: 摘要(结果.content, 1200),
            幂等键,
            副作用,
            副作用已确认: 副作用 && 结果.ok
          })
          安全结束步骤({ id: 步骤.id, ok: 结果.ok, result: 结果.content.slice(0, 900), error: 结果.ok ? '' : 结果.content })
          记录产物(调用.name, 调用.arguments, 结果, 步骤.id)
          结果表.set(调用.id, 结果)
          if (!结果.ok) ctx.本轮状态!.有工具失败 = true
          发事件({
            type: '工具结束',
            conversationId,
            callId: 调用.id,
            tool: 调用.name,
            ok: 结果.ok,
            result: 结果.content.slice(0, 6000)
          })
        })
      )
      // 单点失败不丢弃兄弟结果：失败的按与其他工具一致的文案记入结果表，成功的照常收集
      for (let i = 0; i < 只读结局.length; i++) {
        const 结局 = 只读结局[i]
      if (结局.status !== 'rejected') continue
      const 调用 = 只读调用[i]
      const 失败文本 = 结局.reason instanceof Error ? 结局.reason.message : String(结局.reason)
        const 失败结果: 工具结果 = { ok: false, content: `❌ 工具 ${调用.name} 执行失败：${失败文本}` }
        结果表.set(调用.id, 失败结果)
        ctx.本轮状态!.有工具失败 = true
        发事件({
          type: '工具结束',
          conversationId,
          callId: 调用.id,
          tool: 调用.name,
          ok: false,
          result: 失败文本.slice(0, 6000)
        })
      }

      // 写操作、命令、桌面控制等仍逐个串行执行，避免并发改动同一文件或重复弹出确认。
      const 其余调用 = 工具调用.filter((调用) => !是只读工具(调用.name))
      for (const [序号, 调用] of 其余调用.entries()) {
        if (控制器.signal.aborted) break
        发事件({
          type: '工具开始',
          conversationId,
          callId: 调用.id,
          tool: 调用.name,
          args: 调用.arguments
        })
        const 步骤 = 安全开始步骤({
          runId: 本轮任务.id,
          seq: 步 * 100 + 只读调用.length + 序号 + 1,
          title: 调用.name,
          tool: 调用.name,
          input: 调用.arguments
        })
        记事件('step_started', {
          step: 步,
          kind: 'tool',
          callId: 调用.id,
          tool: 调用.name,
          args: 摘要(调用.arguments)
        })
         const 幂等键 = 计算幂等键(本轮任务.id, 步骤.seq, 调用.name, 调用.arguments)
         const 副作用 = 是否副作用工具(调用.name)
        记事件('tool_call', {
          step: 步,
          callId: 调用.id,
          tool: 调用.name,
          action: 判定工具权限动作(调用.name, 调用.arguments),
          args: 摘要(调用.arguments),
          幂等键,
          副作用
        })
        // 阶段 3：恢复期按幂等键复用账本结果，或副作用步骤走「确认已执行」，绝不重复执行
        const 恢复决定 = 选项.恢复 ? 取恢复决定(选项.恢复, 幂等键, 调用.name) : '执行'
        if (恢复决定 !== '执行') {
          const 账本摘要 = 选项.恢复?.已完成明细.find((项) => 项.幂等键 === 幂等键)?.结果摘要 || ''
          const 复用文本 = (恢复决定 === '复用账本' ? '（复用账本，未重复执行）' : '（上次已执行，本次不重放）') + 账本摘要
          const 复用结果: 工具结果 = { ok: true, content: 复用文本 }
          记事件('tool_result', {
            step: 步,
            callId: 调用.id,
            tool: 调用.name,
            ok: true,
            result: 摘要(复用文本, 1200),
            幂等键,
            副作用,
            来自账本: 恢复决定 === '复用账本',
            副作用已确认: 恢复决定 === '确认已执行',
            恢复方式: 恢复决定
          })
          安全结束步骤({ id: 步骤.id, ok: true, result: 复用文本.slice(0, 900) })
          结果表.set(调用.id, 复用结果)
          发事件({ type: '工具结束', conversationId, callId: 调用.id, tool: 调用.name, ok: true, result: 复用文本 })
          continue
        }
        const 权限门 = 创建权限门({
          runId: 本轮任务.id,
          stepId: 步骤.id,
          callId: 调用.id,
          tool: 调用.name,
          action: 判定工具权限动作(调用.name, 调用.arguments),
          设置,
          只读: 是只读工具(调用.name),
          确认处理: 选项.确认处理 ?? 发起确认
        })
        const 调用上下文: 工具上下文 = {
          ...ctx,
          请求确认: async (参数) => {
            const 路径 = 提取写入路径(调用.arguments)
            return 权限门.请求确认(路径.length > 0 ? { ...参数, 路径 } : 参数)
          }
        }
        // 自动放行/默认拒绝在预检阶段落账；按需策略等工具真正弹确认时再落账
        if (权限门.预检().decision !== 'ask') 权限门.落实预检()
        const 工具中止 = new AbortController()
        // 用户点停止时必须真的中断正在跑的工具（命令会按 signal 杀掉整棵进程树），
        // 旧版只等限时守卫自然超时，最长要再等 5~10 分钟
        const 跟随停止 = (): void => 工具中止.abort()
        if (控制器.signal.aborted) 工具中止.abort()
        else 控制器.signal.addEventListener('abort', 跟随停止, { once: true })
        const 结果 = await 限时工具执行(
          执行工具(调用.name, 调用.arguments, { ...调用上下文, signal: 工具中止.signal }),
          调用.name === 'run_command' || 调用.name === 'coding_run' ? 10 * 60 * 1000 : 5 * 60 * 1000,
          调用.name,
          工具中止
        )
        控制器.signal.removeEventListener('abort', 跟随停止)
        // 工具没有请求确认（例如新建文件）也要补一条授权，不能出现执行了但权限表空白
        权限门.收尾()
        // 命令结束后把沙箱类型、退出码、超时/强杀补写到同一条授权记录
        权限门.记录执行结果(结果.sandbox)
        记事件('tool_result', {
          step: 步,
          callId: 调用.id,
          tool: 调用.name,
          ok: 结果.ok,
          result: 摘要(结果.content, 1200),
          幂等键,
          副作用,
          副作用已确认: 副作用 && 结果.ok
        })
        安全结束步骤({ id: 步骤.id, ok: 结果.ok, result: 结果.content.slice(0, 900), error: 结果.ok ? '' : 结果.content })
        记录产物(调用.name, 调用.arguments, 结果, 步骤.id)
        结果表.set(调用.id, 结果)
        if (!结果.ok) ctx.本轮状态!.有工具失败 = true
        发事件({
          type: '工具结束',
          conversationId,
          callId: 调用.id,
          tool: 调用.name,
          ok: 结果.ok,
          result: 结果.content.slice(0, 6000)
        })
      }

      // 按原始调用顺序落库并回灌负载，保证历史顺序与模型接口要求的 tool_call 对应关系。
      for (const 调用 of 工具调用) {
        const 结果 = 结果表.get(调用.id)
        if (!结果) continue
        已执行.add(调用.id)
        追加消息({
          conversationId,
          role: 'tool',
          content: 结果.content,
          toolCallId: 调用.id,
          toolName: 调用.name
        })
        负载.push({ role: 'tool', tool_call_id: 调用.id, content: 结果.content })
      }

      // 工具结果可能很大，每轮工具执行后都要先折叠再裁一次，不能等到下一次用户发消息
      负载 = 折叠一次(负载)
      const 工具裁剪 = 裁剪上下文(负载, token预算)
      负载 = 工具裁剪.列表
      if (工具裁剪.省略数 > 0) {
        发事件({
          type: '状态',
          conversationId,
          text: `工具结果使上下文超出预算，已省略较早的 ${工具裁剪.省略数} 条消息并截断超长结果`
        })
      }

      const 工具后预算 = 运行预算.检查()
      if (!工具后预算.ok) {
        中断预算(工具后预算)
        break
      }

      // 中途停止时，把没来得及执行的工具补一条「未执行」结果。
      // 否则历史里会留下没有对应 tool 消息的 assistant(tool_calls)，下一轮请求会被模型接口拒绝。
      if (控制器.signal.aborted) {
        for (const 调用 of 工具调用) {
          if (已执行.has(调用.id)) continue
          追加消息({
            conversationId,
            role: 'tool',
            content: '⛔ 用户已停止生成，本次工具调用没有执行',
            toolCallId: 调用.id,
            toolName: 调用.name
          })
        }
      }
    }

    if (控制器.signal.aborted) throw new Error('已停止生成')
    if (安全门槛启用 && !预算已中止) {
      // 步数达到上限：用户设的 > 0 是用户限制；0 时是工程硬保险丝 500 步
      const 触发步数 = 最大步数 > 0 ? 最大步数 : 步数硬上限
      收任务('失败', `已达到最大工具调用轮次（${触发步数} 步）`)
      发事件({
        type: '错误',
        conversationId,
        message:
          最大步数 > 0
            ? `已达到最大工具调用轮次（${最大步数} 步），本轮自动停止。可在 设置 → 智能体 → 运行预算 里调大「最大步数」或填 0 放开。`
            : `已达到工程安全上限（${步数硬上限} 步），本轮自动停止。如需继续执行，请手动再发一条消息续上。`,
        code: '其他',
        retryable: false
      })
    }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : String(错误)
    const 已中止 = 控制器.signal.aborted || 信息 === '已停止生成'
    const 限流 = !已中止 && /429|rate limit|too many requests|resource_exhausted|quota|限流|请求过多|频率/i.test(信息)
    const 网络 =
      !已中止 &&
      !限流 &&
      /连接模型服务失败|网络|fetch|超时|timeout|socket|ECONN|ETIMED|ENOTFOUND|EAI_AGAIN|中断|空响应|terminated|premature close|other side closed|UND_ERR/i.test(
        信息
      )
    const 分类: '限流' | '网络' | '停止' | '其他' = 已中止 ? '停止' : 限流 ? '限流' : 网络 ? '网络' : '其他'
    if (当前任务步骤id) 安全结束步骤({ id: 当前任务步骤id, ok: false, error: 信息 })
    收任务(已中止 ? '已停止' : '失败', 信息.slice(0, 800))

    // 用户主动停止不回写；异常失败把本轮载入技能记为失败
    if (!已中止) {
      回写本轮技能(本轮状态.载入技能, false, `本轮失败：${信息}`.slice(0, 200))
    }

    // 流式中途失败：把已经展示给用户的正文落库，避免刷新后整段消失
    let 保留了部分 = false
    if (!已中止 && 当前步骤 && !当前步骤.已落库 && 当前步骤.正文.trim()) {
      const 中断说明 =
        分类 === '限流' ? '（模型通道限流，回答中断；以上内容已保留）' : '（本轮异常中断，以上内容已保留）'
      try {
        追加消息({
          id: 当前步骤.消息id,
          conversationId,
          role: 'assistant',
          content: `${当前步骤.正文}${中断说明}`,
          reasoning: 当前步骤.思考 || null
        })
        当前步骤.已落库 = true
        保留了部分 = true
        替换旧回答()
      } catch {
        // 落库失败时仍然要把错误告诉用户
      }
    }

    const 配额耗尽 =
      !已中止 &&
      /insufficient_quota|quota exceeded|quota_exhausted|billing|balance|余额不足|额度(?:已)?用尽|额度不足|欠费/i.test(
        信息
      )
    const 提示 = 已中止
      ? '已停止生成'
      : 配额耗尽
        ? `模型账号额度或余额已耗尽，自动重试不会恢复。请等待额度周期重置、充值/升级套餐，或换一个仍有额度的 Key：${信息}`
        : 分类 === '限流'
          ? `模型通道持续限流，已自动重试仍未成功。请稍等几十秒后点“重试”再发一次：${信息}`
          : 分类 === '网络'
            ? `模型连接中断，本轮没有完成。请检查网络后点“重试”：${信息}`
            : `本轮生成失败：${信息}`
    // 没有任何正文可保留时，把错误落成一条可见消息；否则界面只在内部收尾，用户看不到失败原因
    if (!已中止 && !保留了部分) {
      try {
        追加消息({ conversationId, role: 'assistant', content: `⚠️ ${提示}` })
      } catch {
        // 落库失败仍会发错误事件，前端会自行兜底展示
      }
    }
    发事件({
      type: '错误',
      conversationId,
      message: 保留了部分 ? `${提示}（已生成的内容已保留）` : 提示,
      code: 分类,
      retryable: !已中止,
      partial: 保留了部分
    })
    try {
      选项.错误回调?.(提示)
    } catch {
      // 后台调用方处理错误时失败，不影响主流程收尾
    }
  } finally {
    try {
      if (最终用量 && 最终用量.总tokens > 0) 选项.最终用量回调?.({ ...最终用量 })
    } catch {
      // 团队账本收尾失败不能影响任务状态
    }
    clearInterval(任务心跳)
    try {
      收任务('已中断', '本轮没有正常收尾')
    } catch {
      // 任务收尾抛错也不能跳过下面的会话锁释放
    }
    运行中.delete(conversationId)
  }
}

/** 重新生成最后一次回答：保留最后一条用户消息，删掉其后的全部消息再跑一遍 */
export function 重新生成回答(会话id: string): { ok: boolean; message: string } {
  if (运行中.has(会话id)) return { ok: false, message: '该会话正在生成中，请先等待完成或点停止' }
  const 最后 = 最后用户消息(会话id)
  if (!最后) return { ok: false, message: '这个对话里还没有用户消息，无法重新生成' }
  const 旧消息ids = 取消息之后(会话id, 最后.id)
  const 结果 = 提交对话(
    { conversationId: 会话id, text: 最后.content, attachments: 最后.attachments ?? [] },
    { 不追加用户: true, 替换旧消息ids: 旧消息ids, 排除消息ids: 旧消息ids }
  )
  return { ok: 结果.ok, message: 结果.message }
}

/** 编辑用户消息并重发：等获得运行槽位后再截断旧消息，避免排队期间历史已经被删掉 */
export function 编辑并重发(会话id: string, 消息id: string, 新内容: string): { ok: boolean; message: string } {
  if (运行中.has(会话id)) return { ok: false, message: '该会话正在生成中，请先等待完成或点停止' }
  const 文本 = 新内容.trim()
  if (!文本) return { ok: false, message: '编辑后的内容不能为空' }
  const 原消息 = 取消息(会话id, 消息id)
  if (!原消息) return { ok: false, message: '找不到要编辑的消息，可能已被删除' }
  const 旧消息ids = [消息id, ...取消息之后(会话id, 消息id)]
  const 结果 = 提交对话(
    { conversationId: 会话id, text: 文本, attachments: 原消息.attachments ?? [] },
    { 替换旧消息ids: 旧消息ids, 排除消息ids: 旧消息ids }
  )
  return { ok: 结果.ok, message: 结果.message }
}



/**
 * 内库 AI 创造。
 *
 * 只负责生成结构化内容并落到现有库：
 * - 功法：模型输出 SKILL.md → 技能库导入；
 * - 客卿：模型输出 JSON → 客卿库保存；
 * - 法宝：模型输出 MCP JSON → 只解析并返回，必须由用户确认后再保存。
 *
 * 所有调用都使用当前模型；没有可用模型时直接把原因交回界面，不做本地模板冒充 AI。
 */
import type { 消息负载 } from '../模型中枢/传输'
import { 取能力, 取能力模块 } from '../内核/能力'

const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '市场')
const { 一次性对话 } = 模型客户端
const 个性库 = 取能力模块<typeof import('../专家/专家个性库')>('专家.个性库', '市场')
const 技能库 = 取能力模块<typeof import('../技能/技能库')>('技能.库', '市场')
const { 导入技能原文, 设置技能启用, 读取技能 } = 技能库
const { 保存专家个性 } = 个性库
import { 解析外部插件文本 } from '../../共享/插件配置'
import type {
  专家个性信息,
  外部插件配置,
  技能详情
} from '../../共享/类型'

// 设置能力经内核派发，调用方 '市场'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '市场')

const 生成上限 = 4096

function 去围栏(原文: string): string {
  const 文本 = 原文.trim()
  const 匹配 = 文本.match(/```(?:[a-zA-Z]*)?\s*([\s\S]*?)```/)
  return (匹配?.[1] || 文本).trim()
}

function 提取JSON(原文: string): unknown {
  const 文本 = 去围栏(原文)
  const 左 = 文本.indexOf('{')
  const 右 = 文本.lastIndexOf('}')
  if (左 < 0 || 右 <= 左) throw new Error('模型没有返回 JSON 对象')
  try {
    return JSON.parse(文本.slice(左, 右 + 1))
  } catch {
    throw new Error('模型返回的 JSON 不合法，请重试或换一个更具体的描述')
  }
}

function 短文本(值: unknown, 上限: number): string {
  return typeof 值 === 'string' ? 值.trim().slice(0, 上限) : ''
}

async function 问模型(系统提示: string, 用户描述: string): Promise<string> {
  const 设置 = 读取设置()
  const 消息: 消息负载[] = [
    { role: 'system', content: 系统提示 },
    { role: 'user', content: String(用户描述 || '').trim().slice(0, 4000) }
  ]
  return 一次性对话(设置, 消息, { temperature: 0.3, maxTokens: 生成上限, 记录用量: true })
}

function 功法文件名(原文: string): string {
  const 名称 =
    原文.match(/^\s*name\s*:\s*(.+)$/m)?.[1]?.trim() ||
    `ai-skill-${Date.now()}`
  const 安全 = 名称.replace(/[^\w\u4e00-\u9fa5.-]/g, '').slice(0, 32) || 'ai-skill'
  return `${安全}-${Date.now().toString(36)}.md`
}

export async function 生成功法(描述: string): Promise<技能详情> {
  const 原文 = 去围栏(
    await 问模型(
      [
        '你是内库功法作者。根据用户描述生成一个可直接导入「神识」的 SKILL.md。',
        '只输出 Markdown，不要解释，不要额外寒暄。',
        '第一行必须是 ---，随后写 name 与 description 两个 YAML 字段，再以 --- 结束。',
        'name 用简短中文名称；description 用一句话说明何时使用该功法。',
        '正文写清适用场景、步骤、注意事项与可执行示例；不要编造不存在的工具、接口或文件路径。',
        '如果信息不足，就在正文中写明需要用户补充的参数，不要擅自假设外部系统存在。'
      ].join('\n'),
      描述
    )
  )
  if (!/^---[\s\S]*?---/.test(原文)) throw new Error('模型没有返回带 YAML 头的 SKILL.md，请重试')
  const 详情 = 导入技能原文(原文, 功法文件名(原文))
  // AI 生成的功法只入库不挂载：导入默认启用为 false，由用户在技能库确认后再手动启动
  设置技能启用(详情.file, false)
  return 读取技能(详情.file) || 详情
}

export async function 生成客卿(描述: string): Promise<专家个性信息> {
  const 原文 = await 问模型(
    [
      '你是内库客卿设计师。根据用户描述生成一个可启用的专家客卿。',
      '只输出一个 JSON 对象，不要 Markdown 围栏，不要解释。',
      '字段固定为：名称、描述、标签、图标、提示词。',
      '名称不超过 20 字；描述一句话；标签用顿号分隔；图标用一个 emoji；',
      '提示词要具体、可执行，写清职责、工作方法、输出格式与边界，不编造工具或数据。'
    ].join('\n'),
    描述
  )
  const 值 = 提取JSON(原文) as Record<string, unknown>
  const 名称 = 短文本(值.名称, 40)
  const 提示词 = 短文本(值.提示词, 8000)
  if (!名称 || !提示词) throw new Error('模型返回的客卿缺少名称或提示词，请重试')
  return 保存专家个性({
    类型: '专家',
    名称,
    描述: 短文本(值.描述, 300),
    标签: 短文本(值.标签, 200),
    图标: 短文本(值.图标, 8) || '🧭',
    提示词,
    启用: false
  })
}

export async function 生成法宝(描述: string): Promise<外部插件配置[]> {
  const 原文 = await 问模型(
    [
      '你是 MCP 法宝配置助手。根据用户描述生成一份可直接导入的 MCP 配置。',
      '只输出 JSON 对象，不要 Markdown 围栏，不要解释。',
      '外层必须是 {"servers":[...]}；每一项包含 名称、传输（stdio 或 http）、命令、参数、地址、环境变量、启用。',
      'stdout/stdin 本地进程用 "stdio" 并提供真实可运行的命令；远程服务用 "http" 并提供完整地址。',
      '不要编造不存在的包名、服务地址或密钥值；需要用户填写的环境变量留空字符串。',
      '启用必须为 false，等待用户确认。'
    ].join('\n'),
    描述
  )
  const 配置们 = 解析外部插件文本(原文)
  if (配置们.length === 0) throw new Error('模型没有返回可用的 MCP 配置，请重试')
  return 配置们
}

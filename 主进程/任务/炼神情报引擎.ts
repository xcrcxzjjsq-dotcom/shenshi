import { 取能力, 取能力模块 } from '../内核/能力'
import type { 消息负载 } from '../模型中枢/传输'

const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '任务')
const { 一次性对话 } = 模型客户端
const 网页搜索 = 取能力模块<typeof import('../搜索/网页搜索')>('搜索.网页搜索', '任务')
const { 搜索网页 } = 网页搜索
import { 创建情报任务 } from './炼神仓库'
import type { 操作结果 } from '../../共享/类型'
import { 列出情报, 保存情报, 记录情报采集, 标记情报已用, 情报概览 } from './情报表'

const 自改造版本库 = 取能力模块<typeof import('../自改造/版本库')>('自改造.版本库', '任务')
const { 列出改造版本 } = 自改造版本库

// 设置能力经内核派发，调用方 '任务'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '任务')

// 数据库能力经内核派发，调用方 '任务'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '任务')

/** 针对神识自身短板的情报主题：本地模型、语音、工具安全、任务编排、记忆、桌面交互 */
const 默认主题 = [
  '本地桌面 AI 助手 架构 性能优化 2026',
  'LLM agent tool calling safety sandbox best practices',
  'whisper.cpp realtime speech recognition optimization',
  'AI agent long-term memory architecture 2026',
  'Electron desktop AI assistant UX patterns',
  'AI agent task planning self improvement 2026'
]

let 采集进行中 = false

function 去重(结果: Array<{ title: string; url: string; snippet: string }>): Array<{ title: string; url: string; snippet: string }> {
  const 已见 = new Set<string>()
  return 结果.filter((项) => {
    const 链接 = String(项.url || '').trim()
    if (!/^https?:\/\//i.test(链接) || 已见.has(链接)) return false
    已见.add(链接)
    return Boolean(String(项.title || '').trim() || String(项.snippet || '').trim())
  })
}

function 相关度(项: { title: string; snippet: string }): number {
  const 文本 = `${项.title} ${项.snippet}`.toLowerCase()
  const 关键词 = [
    'agent',
    'tool',
    'memory',
    'context',
    'whisper',
    'speech',
    'voice',
    'electron',
    'local',
    'llm',
    'model',
    'sandbox',
    'security',
    'planning',
    'skill',
    'prompt',
    'latency',
    '推理',
    '工具',
    '记忆',
    '语音',
    '本地',
    '安全',
    '任务',
    '技能'
  ]
  const 命中 = 关键词.filter((词) => 文本.includes(词)).length
  return Math.min(100, 35 + 命中 * 9 + Math.min(20, Math.floor(String(项.snippet || '').length / 40)))
}

function 来源(链接: string): string {
  try {
    return new URL(链接).hostname
  } catch {
    return ''
  }
}

/** 本机真实短板：失败任务、低分工具、校验失败的自改造版本。只读聚合，不抓全文、不加载模型。 */
function 收集本地短板(): string[] {
  const 结果: string[] = []
  const 库 = 获取数据库()
  const 两週前 = Date.now() - 14 * 24 * 60 * 60 * 1000
  try {
    const 失败任务 = 库
      .prepare(
        "SELECT goal, summary FROM 任务运行表 WHERE status IN ('失败','已停止') AND started_at >= ? ORDER BY started_at DESC LIMIT 6"
      )
      .all(两週前) as Array<{ goal?: string; summary?: string }>
    for (const 项 of 失败任务) {
      const 说明 = String(项.summary || '').trim()
      if (!说明) continue
      结果.push(`任务失败：${String(项.goal || '').replace(/^〔定时任务[^〕]*〕\n?/, '').slice(0, 80)} → ${说明.slice(0, 160)}`)
    }
  } catch {
    // 表不存在或查询失败时跳过，不影响联网采集
  }
  try {
    const 失败评测 = 库
      .prepare('SELECT case_name, error FROM 工具评测表 WHERE ok = 0 ORDER BY created_at DESC LIMIT 6')
      .all() as Array<{ case_name?: string; error?: string }>
    for (const 项 of 失败评测) {
      结果.push(`工具评测失败：${String(项.case_name || '')} → ${String(项.error || '没有记录原因').slice(0, 160)}`)
    }
  } catch {
    // 工具评测表字段可能随版本变化，读不到就跳过
  }
  try {
    const 坏版本 = 列出改造版本().filter((项) => 项.status === '验证失败').slice(0, 3)
    for (const 项 of 坏版本) {
      结果.push(`自我改造失败：${项.id} → ${String(项.message || '').split('\n')[0].slice(0, 160)}`)
    }
  } catch {
    // 版本库读不到时跳过
  }
  return 结果.slice(0, 10)
}

function 提取JSON(文本: string): Record<string, unknown> | null {
  const 清理 = String(文本 || '')
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim()
  const 开始 = 清理.indexOf('{')
  const 结束 = 清理.lastIndexOf('}')
  if (开始 < 0 || 结束 <= 开始) return null
  try {
    const 值 = JSON.parse(清理.slice(开始, 结束 + 1)) as unknown
    return 值 && typeof 值 === 'object' && !Array.isArray(值) ? (值 as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function 字符串数组(值: unknown): string[] {
  return Array.isArray(值)
    ? 值.map((项) => String(项 || '').trim()).filter(Boolean).slice(0, 8)
    : []
}

function 生成模型提示(
  候选: Array<{ title: string; url: string; snippet: string }>,
  本地短板: string[]
): 消息负载[] {
  const 资料 = 候选
    .slice(0, 8)
    .map((项, 序号) => `${序号 + 1}. ${项.title}\n链接：${项.url}\n摘要：${项.snippet || '（无摘要）'}`)
    .join('\n\n')
  const 本机 = 本地短板.length
    ? 本地短板.map((项, 序号) => `${序号 + 1}. ${项}`).join('\n')
    : '（本机最近没有采集到明确失败记录；不要凭空编造短板）'
  return [
    {
      role: 'system',
      content:
        '你是神识的情报分析官。只依据给出的搜索摘要和本机短板提炼，不得编造事实或链接。' +
        '目标是找出能直接改善“本地桌面 AI 助手”的能力短板：语音转写、工具调用、记忆、任务编排、安全沙箱、界面交互、性能。' +
        '优先让每条任务对应一个本机真实短板；搜索资料用来提供解决方向。' +
        '严格输出一个 JSON 对象，不要 Markdown：' +
        '{"情报":[{"链接":"必须与输入完全一致","标题":"不超过30字","摘要":"不超过120字，必须来自输入摘要","标签":["标签"],"分数":0到100}],' +
        '"任务":[{"链接":"必须与某条情报的链接完全一致","标题":"不超过40字","说明":"为什么值得练，不超过120字","提示词":"交给神识执行的完整任务，要求读链接并产出可落地改进，不超过1200字","标签":["标签"],"难度":"入门|进阶|高阶","方向":"语音|工具|记忆|编排|安全|界面|性能","预计分钟":10到60}]}。' +
        '情报最多 6 条，任务最多 3 个；任务必须引用其中某条情报的链接。宁缺毋滥。'
    },
    {
      role: 'user',
      content: `本机最近的真实短板：\n${本机}\n\n本次搜索到的候选资料：\n\n${资料}`
    }
  ]
}

function 回退任务(候选: Array<{ title: string; url: string; snippet: string }>): Array<{
  标题: string
  说明: string
  提示词: string
  标签: string[]
  难度: '入门' | '进阶' | '高阶'
  方向: string
  预计分钟: number
}> {
  return 候选.slice(0, 3).map((项, 序号) => ({
    标题: `情报研读：${String(项.title || '新资料').slice(0, 26)}`,
    说明: `围绕“${String(项.snippet || 项.title).slice(0, 80)}”提炼可落地改进。`,
    提示词:
      `阅读这条资料：${项.url}\n\n` +
      `任务：\n1. 提炼 3 条与神识（本地桌面 AI 助手）直接相关的事实或方法，注明出处；\n` +
      `2. 对照神识现状，指出 2 个可能不足，区分“已确认”和“待验证”；\n` +
      `3. 给出 1 个最小可实施方案（改哪个模块、如何验证、失败怎么回退）；\n` +
      `4. 不要编造资料中没有的内容；读不到页面就明确说明。`,
    标签: ['情报', '研读', 序号 === 0 ? '优先' : '备选'],
    难度: 序号 === 0 ? '进阶' : '入门',
    方向: '情报',
    预计分钟: 20
  }))
}

/** 采集一次情报。串行搜索、只取摘要、单次模型提炼，控制内存与网络开销。 */
export async function 采集炼神情报(): Promise<操作结果> {
  if (采集进行中) return { ok: false, message: '情报采集正在进行，请等待本轮结束' }
  采集进行中 = true
  记录情报采集('进行中', '正在联网搜索并提炼…')
  try {
    const 设置 = 读取设置()
    if (设置.searchProvider === 'off') {
      记录情报采集('失败', '联网搜索已关闭，请先在 设置 → 联网与数据 里启用搜索')
      return { ok: false, message: '联网搜索已关闭，请先在 设置 → 联网与数据 里启用搜索' }
    }
    const 候选: Array<{ title: string; url: string; snippet: string }> = []
    const 错误: string[] = []
    for (const 主题 of 默认主题) {
      try {
        const 结果 = await 搜索网页(设置, 主题, 4)
        候选.push(...结果)
      } catch (错误值) {
        错误.push(`${主题}：${错误值 instanceof Error ? 错误值.message : String(错误值)}`)
      }
      if (候选.length >= 16) break
    }
    const 去重后 = 去重(候选)
      .map((项) => ({ ...项, 分数: 相关度(项) }))
      .sort((甲, 乙) => 乙.分数 - 甲.分数)
      .slice(0, 10)
    if (去重后.length === 0) {
      const 原因 = 错误[0] || '搜索没有返回带链接的结果'
      记录情报采集('失败', 原因)
      return { ok: false, message: `没有采集到可用情报：${原因}` }
    }

    const 本地短板 = 收集本地短板()
    let 提炼: Record<string, unknown> | null = null
    let 模型错误 = ''
    try {
      提炼 = 提取JSON(
        await 一次性对话(设置, 生成模型提示(去重后, 本地短板), {
          temperature: 0.2,
          maxTokens: 2400,
          超时毫秒: 180_000
        })
      )
    } catch (错误) {
      模型错误 = 错误 instanceof Error ? 错误.message : String(错误)
    }

    let 保存数 = 0
    const 模型情报 = Array.isArray(提炼?.情报) ? 提炼?.情报 : []
    for (const 值 of 模型情报.slice(0, 6)) {
      if (!值 || typeof 值 !== 'object') continue
      const 项 = 值 as Record<string, unknown>
      const 链接 = String(项.链接 || '').trim()
      const 原 = 去重后.find((候选项) => 候选项.url === 链接)
      if (!原) continue
      const 结果 = 保存情报({
        标题: String(项.标题 || 原.title),
        摘要: String(项.摘要 || 原.snippet),
        来源: 来源(链接),
        链接,
        标签: 字符串数组(项.标签),
        分数: Math.max(Number(项.分数) || 0, 原.分数)
      })
      if (结果) 保存数 += 1
    }
    // 模型失败或没给出有效情报时，至少把原始搜索摘要入库，后续仍可人工研读
    if (保存数 === 0) {
      for (const 项 of 去重后.slice(0, 6)) {
        const 结果 = 保存情报({
          标题: 项.title,
          摘要: 项.snippet,
          来源: 来源(项.url),
          链接: 项.url,
          标签: ['原始情报'],
          分数: 项.分数
        })
        if (结果) 保存数 += 1
      }
    }

    let 新建任务 = 0
    const 模型任务 = Array.isArray(提炼?.任务) ? 提炼?.任务 : []
    const 可用情报 = 列出情报(12).filter((项) => 项.状态 === '新')
    const 已用情报 = new Set<string>()
    for (const 值 of 模型任务.slice(0, 3)) {
      if (!值 || typeof 值 !== 'object') continue
      const 项 = 值 as Record<string, unknown>
      const 链接 = String(项.链接 || '').trim()
      const 情报 =
        可用情报.find((候选项) => 候选项.链接 === 链接 && !已用情报.has(候选项.id)) ||
        可用情报.find((候选项) => !已用情报.has(候选项.id))
      if (!情报) break
      const 提示词 = String(项.提示词 || '').trim()
      if (!提示词) continue
      try {
        创建情报任务(
          {
            标题: String(项.标题 || '情报训练'),
            说明: String(项.说明 || ''),
            提示词,
            标签: [...字符串数组(项.标签), '情报'],
            难度: (['入门', '进阶', '高阶'].includes(String(项.难度)) ? String(项.难度) : '进阶') as '入门' | '进阶' | '高阶',
            方向: String(项.方向 || '情报'),
            预计分钟: Math.max(5, Math.min(120, Number(项.预计分钟) || 20))
          },
          情报.id
        )
        已用情报.add(情报.id)
        标记情报已用(情报.id)
        新建任务 += 1
      } catch {
        // 单条任务格式不合格就跳过，不让整轮采集失败
      }
    }
    if (新建任务 === 0 && 保存数 > 0) {
      const 回退候选 = 回退任务(去重后)
      for (let i = 0; i < Math.min(3, 可用情报.length, 回退候选.length); i += 1) {
        const 情报 = 可用情报.find((项) => !已用情报.has(项.id))
        if (!情报) break
        try {
          创建情报任务(回退候选[i], 情报.id)
          已用情报.add(情报.id)
          标记情报已用(情报.id)
          新建任务 += 1
        } catch {
          // 回退任务也失败时保留情报，下次再生成
        }
      }
    }

    const 说明 =
      `采集 ${去重后.length} 条候选，识别 ${本地短板.length} 条本机短板，入库 ${保存数} 条，生成 ${新建任务} 个训练任务` +
      (模型错误 ? `；模型提炼失败：${模型错误.slice(0, 120)}` : '')
    记录情报采集(保存数 > 0 ? '成功' : '失败', 说明, 新建任务)
    return {
      ok: 保存数 > 0,
      message: 说明
    }
  } catch (错误) {
    const 说明 = `情报采集失败：${错误 instanceof Error ? 错误.message : String(错误)}`
    记录情报采集('失败', 说明)
    return { ok: false, message: 说明 }
  } finally {
    采集进行中 = false
  }
}

/** 每天 06:00 左右自动采集一次；应用没开时会在下次启动补做 */
export function 启动炼神情报调度(): () => void {
  let 正在 = false
  const 检查 = async (): Promise<void> => {
    if (正在) return
    const 概览 = 情报概览()
    if (!概览.自动采集) return
    const 间隔 = 20 * 60 * 60 * 1000
    if (概览.最后采集 > 0 && Date.now() - 概览.最后采集 < 间隔) return
    正在 = true
    try {
      await 采集炼神情报()
    } finally {
      正在 = false
    }
  }
  setTimeout(() => void 检查(), 20_000)
  const 定时器 = setInterval(() => void 检查(), 6 * 60 * 60 * 1000)
  return () => clearInterval(定时器)
}

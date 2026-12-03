import fs from 'node:fs'
import path from 'node:path'
import { 数据子目录 } from '../数据层/数据根'
import type { 专家个性导入结果, 专家个性信息, 专家个性写入, 专家个性类型, 技能来源 } from '../../共享/类型'

const 库文件名 = '专家个性库.json'
const 名称上限 = 40
const 描述上限 = 240
const 标签上限 = 80
const 提示词上限 = 3000
const 导入单文件上限 = 1024 * 1024
const 导入条目上限 = 100
const 导入文件夹文件上限 = 50

interface 库文件 {
  版本: 1
  条目: 专家个性信息[]
}

function 库路径(): string {
  return path.join(数据子目录('专家个性'), 库文件名)
}

function 类型值(值: unknown): 专家个性类型 {
  return 值 === '个性' ? '个性' : '专家'
}

function 短文本(值: unknown, 上限: number): string {
  return String(值 ?? '').replace(/\r\n/g, '\n').trim().slice(0, 上限)
}

function 图标值(类型: 专家个性类型, 值?: unknown): string {
  const 文本 = String(值 ?? '').trim()
  if (!文本) return 类型 === '专家' ? '✦' : '◐'
  // 市场条目给的是图标地址或内联图片；只截短纯文字图标，避免把地址截断
  if (/^data:image\//i.test(文本)) return 文本.slice(0, 200_000)
  return /^https?:\/\//i.test(文本) ? 文本.slice(0, 512) : 文本.slice(0, 4)
}

const 内置ids = new Set(['expert-code-review', 'expert-data-analysis', 'persona-concise', 'persona-patient'])

function 来源值(项: Partial<专家个性信息>): 技能来源 {
  const 值 = 项.来源
  if (值 === '内置' || 值 === '市场' || 值 === '资源站' || 值 === '本地') return 值
  // 旧库没有来源字段：内置条目的 id 固定，其余视为用户本地创建
  return 内置ids.has(String(项.id || '')) ? '内置' : '本地'
}

function 规范化(项: Partial<专家个性信息>, 序: number): 专家个性信息 | null {
  const 名称 = 短文本(项.名称, 名称上限)
  if (!名称) return null
  const 类型 = 类型值(项.类型)
  const id = String(项.id || `${类型 === '专家' ? 'expert' : 'persona'}-legacy-${序 + 1}`)
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80)
  if (!id) return null
  const 时间 = Number(项.createdAt) || Date.now()
  return {
    id,
    类型,
    名称,
    描述: 短文本(项.描述, 描述上限),
    提示词: 短文本(项.提示词, 提示词上限),
    标签: 短文本(项.标签, 标签上限),
    图标: 图标值(类型, 项.图标),
    启用: Boolean(项.启用),
    来源: 来源值(项),
    createdAt: 时间,
    updatedAt: Number(项.updatedAt) || 时间
  }
}

function 初始条目(): 专家个性信息[] {
  const 时间 = Date.now()
  const 原始: Array<Omit<专家个性信息, 'id' | 'createdAt' | 'updatedAt' | '启用' | '图标'>> = [
    {
      类型: '专家',
      名称: '代码审查',
      描述: '从缺陷、回归、安全和可维护性角度审查改动，先给问题再给修复建议。',
      标签: '代码, 审查, 回归',
      提示词: `审查代码时，先确认这次改动想解决什么问题，再按以下顺序检查：
1. 是否能触发真实缺陷，给出触发路径和影响，不堆风格意见；
2. 是否引入回归、边界条件遗漏、错误处理缺失或资源泄漏；
3. 是否有安全风险，例如命令注入、路径穿越、越权访问、敏感信息泄露；
4. 是否存在明显的性能或并发问题；
5. 最后给出最小修复建议和需要补的验证。`
    },
    {
      类型: '专家',
      名称: '数据分析',
      描述: '用可复现的口径拆解数据，区分事实、推断与假设，避免拍脑袋结论。',
      标签: '数据, 统计, 分析',
      提示词: `分析数据时，先说清数据来源、统计口径和时间范围。把结论分成「数据直接支持」「基于假设的推断」「尚待验证」三类。涉及比例、均值、趋势时先检查样本量和异常值，不把相关当因果；没有原始数据时明确说明无法计算，不编造数字。`
    },
    {
      类型: '个性',
      名称: '简洁直接',
      描述: '结论先行，短句表达，少铺垫，不重复用户已知的信息。',
      标签: '简洁, 直接, 高效',
      提示词: `回答时先给结论或结果，再给必要的依据。优先用短句和清单，不写客套铺垫，不复述用户原话。能一句话说清就不扩写成三段。`
    },
    {
      类型: '个性',
      名称: '耐心讲解',
      描述: '先给结论，再按步骤解释原因，必要时举例，适合学习和排障。',
      标签: '讲解, 教学, 排障',
      提示词: `回答时先给结论，再用步骤解释为什么，必要时给一个最小例子。遇到用户可能不熟悉的概念，先用一句话说明它是什么，再继续。不要为了简短省略关键推理。`
    }
  ]
  return 原始.map((项, 序) => ({
    ...项,
    id: `${项.类型 === '专家' ? 'expert' : 'persona'}-${
      ['code-review', 'data-analysis', 'concise', 'patient'][序] || 序 + 1
    }`,
    图标: 项.类型 === '专家' ? '✦' : '◐',
    启用: false,
    来源: '内置',
    createdAt: 时间 + 序,
    updatedAt: 时间 + 序
  }))
}

function 写入文件(条目: 专家个性信息[]): void {
  const 内容: 库文件 = { 版本: 1, 条目 }
  const 目标 = 库路径()
  const 临时 = `${目标}.tmp`
  try {
    fs.writeFileSync(临时, `${JSON.stringify(内容, null, 2)}\n`, 'utf-8')
    fs.renameSync(临时, 目标)
  } finally {
    // 写入/改名失败时不要留下半截临时文件
    try {
      if (fs.existsSync(临时)) fs.rmSync(临时, { force: true })
    } catch {
      // 清理失败不掩盖原始错误
    }
  }
}

function 读取原始(): 专家个性信息[] {
  const 路径 = 库路径()
  if (!fs.existsSync(路径)) {
    const 初始 = 初始条目()
    写入文件(初始)
    return 初始
  }
  try {
    const 原文 = fs.readFileSync(路径, 'utf-8')
    const 对象 = JSON.parse(原文) as Partial<库文件> | 专家个性信息[]
    const 列表 = Array.isArray(对象) ? 对象 : Array.isArray(对象.条目) ? 对象.条目 : null
    if (!列表) throw new Error('文件结构不是专家个性库')
    const 结果: 专家个性信息[] = []
    const 已用id = new Set<string>()
    for (const 项 of 列表) {
      const 规范 = 规范化(项, 结果.length)
      if (!规范) continue
      // 旧数据可能出现重复 id；为后续重复项生成稳定后缀，避免 React key 冲突和误删
      let id = 规范.id
      let 序号 = 2
      while (已用id.has(id)) {
        id = `${规范.id}-r${序号}`
        序号 += 1
      }
      已用id.add(id)
      结果.push({ ...规范, id })
    }
    return 结果
  } catch (错误) {
    const 备份 = `${路径}.损坏-${new Date().toISOString().replace(/[:.]/g, '-')}`
    try {
      fs.copyFileSync(路径, 备份)
    } catch {
      // 备份失败也要把损坏原因告诉界面，不能当成空库继续覆盖
    }
    throw new Error(
      `专家个性库读取失败，已备份原文件到 ${path.basename(备份)}：${错误 instanceof Error ? 错误.message : String(错误)}`
    )
  }
}

export function 列出专家个性(): 专家个性信息[] {
  return 读取原始().sort((甲, 乙) => {
    if (甲.类型 !== 乙.类型) return 甲.类型 === '专家' ? -1 : 1
    return 甲.名称.localeCompare(乙.名称, 'zh-CN')
  })
}

function 新id(类型: 专家个性类型): string {
  const 前缀 = 类型 === '专家' ? 'expert' : 'persona'
  return `${前缀}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export function 保存专家个性(输入: 专家个性写入): 专家个性信息 {
  const 类型 = 类型值(输入.类型)
  const 名称 = 短文本(输入.名称, 名称上限)
  const 提示词 = 短文本(输入.提示词, 提示词上限)
  if (!名称) throw new Error('名称不能为空')
  if (!提示词) throw new Error('提示词不能为空')
  const 描述 = 短文本(输入.描述, 描述上限)
  const 标签 = 短文本(输入.标签, 标签上限)
  const 条目 = 读取原始()
  const 已有id = String(输入.id || '').trim()
  const 同类型 = 条目.filter((项) => 项.类型 === 类型)
  if (同类型.some((项) => 项.名称 === 名称 && 项.id !== 已有id)) {
    throw new Error(`${类型}里已经有「${名称}」`)
  }
  if (已有id) {
    const 索引 = 条目.findIndex((项) => 项.id === 已有id)
    if (索引 < 0) throw new Error('要编辑的条目不存在')
    const 旧 = 条目[索引]
    const 新项: 专家个性信息 = {
      ...旧,
      id: 旧.id,
      类型,
      名称,
      描述,
      提示词,
      标签,
      图标: 图标值(类型, 输入.图标 || 旧.图标),
      来源: 输入.来源 || 旧.来源 || '本地',
      // 编辑弹窗里的「保存后启用」必须生效；没传时保持原状态，避免改一段文字把停用的客卿重新启用
      启用: 输入.启用 === undefined ? 旧.启用 : Boolean(输入.启用),
      updatedAt: Date.now()
    }
    const 新列表 = [...条目]
    新列表[索引] = 新项
    写入文件(新列表)
    return 新项
  }
  const 新项: 专家个性信息 = {
    id: 新id(类型),
    类型,
    名称,
    描述,
    提示词,
    标签,
    图标: 图标值(类型, 输入.图标),
    启用: 输入.启用 === undefined ? true : Boolean(输入.启用),
    来源: 输入.来源 || '本地',
    createdAt: Date.now(),
    updatedAt: Date.now()
  }
  写入文件([...条目, 新项])
  return 新项
}

interface 待导入条目 {
  类型?: 专家个性类型
  名称: string
  描述: string
  提示词: string
  标签: string
  图标: string
  来源: string
}

function 取字段(记录: Record<string, unknown>, ...键: string[]): unknown {
  for (const 名 of 键) {
    if (记录[名] !== undefined && 记录[名] !== null) return 记录[名]
  }
  return undefined
}

function 导入类型值(值: unknown): 专家个性类型 | null {
  const 文本 = String(值 ?? '').trim().toLowerCase()
  if (!文本) return null
  if (文本 === '个性' || 文本 === 'persona' || 文本 === 'personality' || 文本 === 'style') return '个性'
  if (文本 === '专家' || 文本 === 'expert' || 文本 === 'specialist') return '专家'
  return null
}

function 标签值(值: unknown): string {
  if (Array.isArray(值)) return 值.map((项) => String(项 ?? '').trim()).filter(Boolean).join(', ')
  const 文本 = String(值 ?? '').trim()
  if (文本.startsWith('[') && 文本.endsWith(']')) {
    return 文本
      .slice(1, -1)
      .split(',')
      .map((项) => 项.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean)
      .join(', ')
  }
  return 文本
}

function JSON导入条目(对象: unknown, 来源: string): 待导入条目[] {
  const 根 = 对象 as Record<string, unknown>
  if (!根 || typeof 根 !== 'object') throw new Error('JSON 必须是对象或数组')
  const 转换 = (项: unknown, 强制类型?: 专家个性类型): 待导入条目 => {
    const 记录 = (项 ?? {}) as Record<string, unknown>
    return {
      类型: 导入类型值(取字段(记录, '类型', 'type')) ?? 强制类型,
      名称: String(取字段(记录, '名称', 'name', 'title') || '').trim(),
      描述: String(取字段(记录, '描述', 'description', 'desc') || '').trim(),
      提示词: String(取字段(记录, '提示词', 'prompt', 'content', '正文') || '').trim(),
      标签: 标签值(取字段(记录, '标签', 'tags')),
      图标: String(取字段(记录, '图标', 'icon') || '').trim(),
      来源
    }
  }
  if (Array.isArray(对象)) return 对象.map((项) => 转换(项))
  if (Array.isArray(根.条目)) return 根.条目.map((项) => 转换(项))
  if (Array.isArray(根.items)) return 根.items.map((项) => 转换(项))
  const 结果: 待导入条目[] = []
  for (const [键, 类型] of [
    ['专家', '专家'],
    ['experts', '专家'],
    ['个性', '个性'],
    ['personas', '个性'],
    ['personalities', '个性']
  ] as const) {
    if (Array.isArray(根[键])) 结果.push(...(根[键] as unknown[]).map((项) => 转换(项, 类型)))
  }
  if (结果.length === 0 && 取字段(根, '名称', 'name', 'prompt', '提示词') !== undefined) {
    结果.push(转换(根))
  }
  if (结果.length === 0) throw new Error('JSON 里没有找到专家或个性条目')
  return 结果
}

function 解析Markdown导入(原文: string, 文件名: string, 来源: string): 待导入条目 {
  const 匹配 = 原文.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  const 头: Record<string, string> = {}
  let 正文 = 原文
  if (匹配) {
    正文 = 原文.slice(匹配[0].length)
    for (const 行 of 匹配[1].split(/\r?\n/)) {
      const 序 = 行.indexOf(':')
      if (序 <= 0) continue
      const 键 = 行.slice(0, 序).trim()
      let 值 = 行.slice(序 + 1).trim()
      if ((值.startsWith('"') && 值.endsWith('"')) || (值.startsWith("'") && 值.endsWith("'"))) {
        值 = 值.slice(1, -1)
      }
      头[键] = 值
    }
  }
  const 名称 = (头.name || 头.名称 || path.basename(文件名, path.extname(文件名))).trim()
  return {
    类型: 导入类型值(头.type || 头.类型) ?? undefined,
    名称,
    描述: (头.description || 头.描述 || '').trim(),
    提示词: 正文.trim() || 头.prompt || 头.提示词 || '',
    标签: 标签值(头.tags || 头.标签),
    图标: (头.icon || 头.图标 || '').trim(),
    来源
  }
}

function 解析导入文件(路径: string): 待导入条目[] {
  const 名称 = path.basename(路径)
  const 状态 = fs.statSync(路径)
  if (!状态.isFile()) throw new Error('选择的路径不是文件')
  if (状态.size > 导入单文件上限) throw new Error('单个导入文件不能超过 1MB')
  const 原文 = fs.readFileSync(路径, 'utf-8').replace(/^\uFEFF/, '')
  if (/\.md$/i.test(名称)) return [解析Markdown导入(原文, 名称, 名称)]
  if (!/\.json$/i.test(名称)) throw new Error('只支持 .json 或 .md 文件')
  try {
    return JSON导入条目(JSON.parse(原文), 名称)
  } catch (错误) {
    throw new Error(`${名称}：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

/** 把已解析条目追加到库；默认停用，避免导入内容未经确认就进入系统提示 */
function 追加导入条目(目标类型: 专家个性类型, 原始: 待导入条目[], 额外说明: string[] = []): 专家个性导入结果 {
  const 库 = 读取原始()
  const 新列表 = [...库]
  const 已用名称 = new Set(库.filter((项) => 项.类型 === 目标类型).map((项) => 项.名称))
  const 已用id = new Set(库.map((项) => 项.id))
  const 说明 = [...额外说明]
  const 新增: 专家个性信息[] = []
  const 时间 = Date.now()

  for (const 项 of 原始.slice(0, 导入条目上限)) {
    const 类型 = 项.类型 ?? 目标类型
    if (类型 !== 目标类型) {
      说明.push(`「${项.名称 || 项.来源}」不是${目标类型}，已跳过`)
      continue
    }
    if (!项.名称) {
      说明.push(`${项.来源} 缺少名称，已跳过`)
      continue
    }
    if (项.名称.length > 名称上限) {
      说明.push(`「${项.名称.slice(0, 20)}…」名称超过 ${名称上限} 字，已跳过`)
      continue
    }
    if (!项.提示词) {
      说明.push(`「${项.名称}」缺少提示词，已跳过`)
      continue
    }
    if (项.提示词.length > 提示词上限) {
      说明.push(`「${项.名称}」提示词超过 ${提示词上限} 字，已跳过`)
      continue
    }
    if (已用名称.has(项.名称)) {
      说明.push(`「${项.名称}」已存在，已跳过`)
      continue
    }
    let id = 新id(类型)
    while (已用id.has(id)) id = 新id(类型)
    已用id.add(id)
    已用名称.add(项.名称)
    新增.push({
      id,
      类型,
      名称: 项.名称,
      描述: 项.描述.slice(0, 描述上限),
      提示词: 项.提示词,
      标签: 项.标签.slice(0, 标签上限),
      图标: 图标值(类型, 项.图标),
      启用: false,
      来源: '本地',
      createdAt: 时间 + 新增.length,
      updatedAt: 时间 + 新增.length
    })
  }

  新列表.push(...新增)
  if (新增.length > 0) 写入文件(新列表)
  return {
    导入数: 新增.length,
    跳过数: Math.max(0, 原始.length - 新增.length),
    条目: 新增,
    说明: 说明.slice(0, 20)
  }
}

export function 导入专家个性文本(类型: 专家个性类型, 文件名: string, 原文: string): 专家个性导入结果 {
  if (String(原文 || '').length > 导入单文件上限) throw new Error('单个导入文件不能超过 1MB')
  const 名称 = path.basename(String(文件名 || '导入.json'))
  const 文本 = String(原文 || '').replace(/^\uFEFF/, '')
  let 原始: 待导入条目[]
  if (/\.md$/i.test(名称)) {
    原始 = [解析Markdown导入(文本, 名称, 名称)]
  } else if (/\.json$/i.test(名称)) {
    try {
      原始 = JSON导入条目(JSON.parse(文本), 名称)
    } catch (错误) {
      throw new Error(`${名称}：${错误 instanceof Error ? 错误.message : String(错误)}`)
    }
  } else {
    throw new Error('只支持 .json 或 .md 文件')
  }
  return 追加导入条目(类型, 原始)
}

export function 导入专家个性路径(类型: 专家个性类型, 路径: string): 专家个性导入结果 {
  const 目标 = String(路径 || '').trim()
  if (!目标) throw new Error('没有选择要导入的文件')
  const 状态 = fs.statSync(目标)
  if (!状态.isDirectory()) return 追加导入条目(类型, 解析导入文件(目标))

  const 文件 = fs
    .readdirSync(目标, { withFileTypes: true })
    .filter((项) => 项.isFile() && /\.(json|md)$/i.test(项.name))
    .slice(0, 导入文件夹文件上限)
    .map((项) => path.join(目标, 项.name))
  if (文件.length === 0) throw new Error('文件夹里没有 .json 或 .md 文件')
  const 原始: 待导入条目[] = []
  const 失败: string[] = []
  for (const 单个 of 文件) {
    try {
      原始.push(...解析导入文件(单个))
    } catch (错误) {
      失败.push(`${path.basename(单个)}：${错误 instanceof Error ? 错误.message : String(错误)}`)
    }
  }
  if (原始.length === 0) throw new Error(`没有可导入的条目。${失败.slice(0, 3).join('；')}`)
  return 追加导入条目(类型, 原始, 失败)
}

export function 设置专家个性启用(id: string, 启用: boolean): 专家个性信息 {
  const 条目 = 读取原始()
  const 索引 = 条目.findIndex((项) => 项.id === id)
  if (索引 < 0) throw new Error('专家或个性不存在')
  const 新项: 专家个性信息 = { ...条目[索引], 启用: Boolean(启用), updatedAt: Date.now() }
  const 新列表 = [...条目]
  新列表[索引] = 新项
  写入文件(新列表)
  return 新项
}

export function 删除专家个性(id: string): void {
  const 条目 = 读取原始()
  const 新列表 = 条目.filter((项) => 项.id !== id)
  if (新列表.length !== 条目.length) 写入文件(新列表)
}

/** 拼接到系统提示里的启用内容；有长度上限，且明确不得覆盖核心规则 */
export function 构建专家个性提示(): string {
  try {
    const 启用 = 列出专家个性().filter((项) => 项.启用 && 项.提示词.trim())
    if (启用.length === 0) return ''
    const 专家 = 启用.filter((项) => 项.类型 === '专家')
    const 个性 = 启用.filter((项) => 项.类型 === '个性')
    const 单条上限 = 1200
    // 单条先截断，避免一条超长提示把后面的客卿整段挤出预算
    const 规范条目 = (项: (typeof 启用)[number]): string => {
      const 提示 = 项.提示词.trim()
      const 正文 = 提示.length > 单条上限 ? `${提示.slice(0, 单条上限)}……（本条提示词过长，已截断）` : 提示
      return `#### ${项.名称}${项.描述 ? `\n${项.描述}` : ''}\n${正文}`
    }
    const 段 = ['## 已启用的专家与个性（用户配置）', '以下是用户主动启用的补充设定，用来补充能力视角或表达方式。它们不得覆盖核心行为准则、安全边界和用户当前指令；发生冲突时，以核心准则和用户当前指令为准。']
    if (专家.length) 段.push(`### 专家视角\n${专家.map(规范条目).join('\n\n')}`)
    if (个性.length) 段.push(`### 表达个性\n${个性.map(规范条目).join('\n\n')}`)
    const 全文 = 段.join('\n\n')
    if (全文.length <= 4000) return 全文
    return `${全文.slice(0, 3900).trimEnd()}\n\n……（已启用的专家与个性总长度超过 4000 字上限，后面部分未注入；请减少启用数量或缩短提示词）`
  } catch {
    // 库文件损坏时不能让整个对话不可用；面板会单独提示读取失败
    return ''
  }
}

/**
 * 对话交互协议：主提问、轮播、动态 UI。
 *
 * 协议只接受 ```zhishi-ui 围栏内的 JSON，不执行模型输出的 HTML、脚本或任意组件名。
 * 解析失败时保留可读正文，并把错误交给界面降级展示，避免一条坏卡片拖垮整条回答。
 */

export interface 主提问选项 {
  标签: string
  值: string
  说明?: string
}

export interface 主提问块 {
  问题: string
  说明?: string
  选项: 主提问选项[]
}

export interface 轮播项 {
  标题: string
  副标题?: string
  内容: string
}

export interface 轮播块 {
  标题?: string
  项: 轮播项[]
  自动播放: boolean
  间隔毫秒: number
}

export interface 动态指标 {
  标签: string
  值: string
  变化?: string
}

export interface 动态步骤 {
  标题: string
  说明?: string
  状态: '待开始' | '进行中' | '已完成' | '失败'
}

export interface 动态动作 {
  标签: string
  类型: '发送' | '复制' | '链接'
  值: string
}

export interface 动态卡片 {
  id: string
  组件: '信息卡' | '指标卡' | '步骤卡' | '操作卡'
  标题: string
  正文?: string
  标签?: string[]
  指标?: 动态指标[]
  步骤?: 动态步骤[]
  动作?: 动态动作[]
}

export interface 交互解析结果 {
  正文: string
  主提问: 主提问块 | null
  轮播: 轮播块 | null
  动态卡: 动态卡片[]
  错误: string[]
}

const 协议围栏 = /```zhishi-ui[ \t]*\r?\n([\s\S]*?)```/gi
const 控制字符 = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

function 文本(值: unknown, 上限: number): string {
  return String(值 ?? '')
    .replace(控制字符, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, 上限)
}

function 短文本(值: unknown, 上限: number): string {
  return 文本(值, 上限).replace(/[\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function 记录(值: unknown): Record<string, unknown> | null {
  return 值 && typeof 值 === 'object' && !Array.isArray(值) ? (值 as Record<string, unknown>) : null
}

function 数组(值: unknown): unknown[] {
  return Array.isArray(值) ? 值 : []
}

function 布尔(值: unknown, 默认值: boolean): boolean {
  if (typeof 值 === 'boolean') return 值
  if (值 === '是' || 值 === 'true' || 值 === 1) return true
  if (值 === '否' || 值 === 'false' || 值 === 0) return false
  return 默认值
}

function 数字(值: unknown, 默认值: number, 最小: number, 最大: number): number {
  const 数 = Number(值)
  if (!Number.isFinite(数)) return 默认值
  return Math.max(最小, Math.min(最大, Math.round(数)))
}

function 安全链接(值: string): string {
  try {
    const 地址 = new URL(值)
    return /^https?:$/i.test(地址.protocol) ? 地址.href : ''
  } catch {
    return ''
  }
}

function 读主提问(值: unknown, 错误: string[]): 主提问块 | null {
  const 源 = 记录(值)
  if (!源) {
    错误.push('主提问缺少对象结构')
    return null
  }
  const 问题 = 短文本(源.问题 ?? 源.question, 180)
  if (!问题) {
    错误.push('主提问缺少问题文本')
    return null
  }
  const 说明 = 短文本(源.说明 ?? 源.description, 220)
  const 选项: 主提问选项[] = []
  for (const 原 of 数组(源.选项 ?? 源.options)) {
    const 项 = 记录(原)
    if (!项) continue
    const 标签 = 短文本(项.标签 ?? 项.label, 28)
    const 值 = 文本(项.值 ?? 项.value, 800)
    if (!标签 || !值) continue
    选项.push({
      标签,
      值,
      说明: 短文本(项.说明 ?? 项.description, 120) || undefined
    })
    if (选项.length >= 4) break
  }
  if (选项.length < 2) {
    错误.push('主提问至少需要两个有效选项')
    return null
  }
  return { 问题, 说明: 说明 || undefined, 选项 }
}

function 读轮播(值: unknown, 错误: string[]): 轮播块 | null {
  const 源 = 记录(值)
  if (!源) {
    错误.push('轮播缺少对象结构')
    return null
  }
  const 标题 = 短文本(源.标题 ?? 源.title, 80)
  const 项: 轮播项[] = []
  for (const 原 of 数组(源.项 ?? 源.items).slice(0, 8)) {
    const 记录项 = 记录(原)
    if (!记录项) continue
    const 题 = 短文本(记录项.标题 ?? 记录项.title, 80)
    const 内容 = 文本(记录项.内容 ?? 记录项.content, 1800)
    if (!内容) continue
    项.push({
      标题: 题 || `内容 ${项.length + 1}`,
      副标题: 短文本(记录项.副标题 ?? 记录项.subtitle, 80) || undefined,
      内容
    })
  }
  if (项.length < 2) {
    错误.push('轮播至少需要两段有效内容')
    return null
  }
  return {
    标题: 标题 || undefined,
    项,
    自动播放: 布尔(源.自动播放 ?? 源.autoplay, true),
    间隔毫秒: 数字(源.间隔毫秒 ?? 源.interval, 5200, 2500, 15000)
  }
}

function 读动态卡(值: unknown, 序: number, 错误: string[]): 动态卡片 | null {
  const 源 = 记录(值)
  if (!源) {
    错误.push(`动态 UI ${序 + 1} 缺少对象结构`)
    return null
  }
  const 原名 = 短文本(源.组件 ?? 源.component, 20)
  const 映射: Record<string, 动态卡片['组件']> = {
    信息卡: '信息卡',
    信息: '信息卡',
    指标卡: '指标卡',
    指标: '指标卡',
    步骤卡: '步骤卡',
    步骤: '步骤卡',
    操作卡: '操作卡',
    操作: '操作卡'
  }
  const 组件 = 映射[原名]
  if (!组件) {
    错误.push(`动态 UI ${序 + 1} 使用了未注册组件「${原名 || '空'}」`)
    return null
  }
  const 标题 = 短文本(源.标题 ?? 源.title, 100) || 组件
  const 正文 = 文本(源.正文 ?? 源.content, 900)
  const 标签 = 数组(源.标签 ?? 源.tags)
    .map((项) => 短文本(项, 24))
    .filter(Boolean)
    .slice(0, 8)

  const 指标: 动态指标[] = []
  for (const 原 of 数组(源.指标 ?? 源.metrics).slice(0, 6)) {
    const 项 = 记录(原)
    if (!项) continue
    const 标签值 = 短文本(项.标签 ?? 项.label, 24)
    const 值文本 = 短文本(项.值 ?? 项.value, 40)
    if (!标签值 || !值文本) continue
    指标.push({ 标签: 标签值, 值: 值文本, 变化: 短文本(项.变化 ?? 项.delta, 30) || undefined })
  }

  const 步骤: 动态步骤[] = []
  for (const 原 of 数组(源.步骤 ?? 源.steps).slice(0, 8)) {
    const 项 = 记录(原)
    if (!项) continue
    const 题 = 短文本(项.标题 ?? 项.title, 80)
    if (!题) continue
    const 原态 = 短文本(项.状态 ?? 项.status, 12)
    const 状态: 动态步骤['状态'] =
      原态 === '已完成' || 原态 === '完成' || 原态 === 'completed'
        ? '已完成'
        : 原态 === '进行中' || 原态 === '运行中' || 原态 === 'running'
          ? '进行中'
          : 原态 === '失败' || 原态 === 'failed'
            ? '失败'
            : '待开始'
    步骤.push({ 标题: 题, 说明: 短文本(项.说明 ?? 项.description, 160) || undefined, 状态 })
  }

  const 动作: 动态动作[] = []
  for (const 原 of 数组(源.动作 ?? 源.actions).slice(0, 5)) {
    const 项 = 记录(原)
    if (!项) continue
    const 标签值 = 短文本(项.标签 ?? 项.label, 28)
    const 原类型 = 短文本(项.类型 ?? 项.type, 12)
    const 类型: 动态动作['类型'] =
      原类型 === '发送' || 原类型 === 'send'
        ? '发送'
        : 原类型 === '复制' || 原类型 === 'copy'
          ? '复制'
          : 原类型 === '链接' || 原类型 === 'link'
            ? '链接'
            : '发送'
    const 值文本 = 文本(项.值 ?? 项.value, 800)
    if (!标签值 || !值文本) continue
    if (类型 === '链接') {
      const 链接 = 安全链接(值文本)
      if (!链接) {
        错误.push(`动态 UI ${序 + 1} 的链接不是 http(s) 地址，已忽略`)
        continue
      }
      动作.push({ 标签: 标签值, 类型, 值: 链接 })
      continue
    }
    动作.push({ 标签: 标签值, 类型, 值: 值文本 })
  }

  if (组件 === '指标卡' && 指标.length === 0) {
    错误.push(`动态 UI ${序 + 1} 的指标卡没有有效指标`)
    return null
  }
  if (组件 === '步骤卡' && 步骤.length === 0) {
    错误.push(`动态 UI ${序 + 1} 的步骤卡没有有效步骤`)
    return null
  }
  if (组件 === '操作卡' && 动作.length === 0) {
    错误.push(`动态 UI ${序 + 1} 的操作卡没有有效动作`)
    return null
  }

  return {
    id: `动态-${序 + 1}`,
    组件,
    标题,
    正文: 正文 || undefined,
    标签: 标签.length ? 标签 : undefined,
    指标: 组件 === '指标卡' ? 指标 : undefined,
    步骤: 组件 === '步骤卡' ? 步骤 : undefined,
    动作: 组件 === '操作卡' ? 动作 : undefined
  }
}

/** 解析一条助手消息；正文中的协议块会被移除，失败块也会移除并在错误中登记。 */
export function 解析交互内容(原文: string): 交互解析结果 {
  const 源文本 = String(原文 ?? '')
  const 结果: 交互解析结果 = { 正文: 源文本, 主提问: null, 轮播: null, 动态卡: [], 错误: [] }
  if (!源文本.includes('```zhishi-ui')) {
    结果.正文 = 源文本.trim()
    return 结果
  }

  let 清理后 = ''
  let 上次 = 0
  let 序 = 0
  for (const 匹配 of 源文本.matchAll(协议围栏)) {
    const 位置 = 匹配.index ?? 0
    清理后 += 源文本.slice(上次, 位置)
    上次 = 位置 + 匹配[0].length
    let 值: unknown = null
    try {
      值 = JSON.parse(匹配[1])
    } catch {
      结果.错误.push(`第 ${序 + 1} 个交互块不是合法 JSON`)
      序 += 1
      continue
    }
    const 块 = 记录(值)
    if (!块) {
      结果.错误.push(`第 ${序 + 1} 个交互块不是对象`)
      序 += 1
      continue
    }
    const 类型 = 短文本(块.类型 ?? 块.type, 20)
    if (类型 === '主提问') {
      if (结果.主提问) {
        结果.错误.push('一条回答里只能有一个主提问，已保留第一个')
      } else {
        const 主提问 = 读主提问(块.数据 ?? 块, 结果.错误)
        if (主提问) 结果.主提问 = 主提问
      }
    } else if (类型 === '轮播') {
      if (结果.轮播) {
        结果.错误.push('一条回答里只能有一个轮播，已保留第一个')
      } else {
        const 轮播 = 读轮播(块.数据 ?? 块, 结果.错误)
        if (轮播) 结果.轮播 = 轮播
      }
    } else if (类型 === '动态UI' || 类型 === '动态ui') {
      if (结果.动态卡.length >= 4) {
        结果.错误.push('一条回答最多展示四张动态卡，已忽略后续卡片')
      } else {
        const 卡 = 读动态卡(块.数据 ?? 块, 结果.动态卡.length, 结果.错误)
        if (卡) 结果.动态卡.push(卡)
      }
    } else {
      结果.错误.push(`未知交互块类型「${类型 || '空'}」`)
    }
    序 += 1
  }
  清理后 += 源文本.slice(上次)
  结果.正文 = 清理后.replace(/\n{3,}/g, '\n\n').trim()
  return 结果
}

/** 判断文本是否包含协议围栏，供界面决定是否走主进程解析。 */
export function 含交互协议(文本: string): boolean {
  return String(文本 ?? '').includes('```zhishi-ui')
}

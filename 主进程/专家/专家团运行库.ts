import fs from 'node:fs'
import path from 'node:path'
import { 数据子目录 } from '../数据层/数据根'
import { 取专家团 } from './专家团库'
import type { 专家团运行记录, 专家团成员记录, 专家团导出格式 } from '../../共享/类型'

const 库文件名 = '运行记录.json'
const 记录上限 = 200
const 请求上限 = 4000

interface 库文件 {
  版本: 1
  条目: 专家团运行记录[]
}

function 库路径(): string {
  return path.join(数据子目录('专家团'), 库文件名)
}

function 文本(值: unknown, 上限: number): string {
  return String(值 ?? '').replace(/\r\n/g, '\n').trim().slice(0, 上限)
}

/** 工具名只保留可读短名；未提供返回 undefined，显式空数组保留为空 */
function 工具名列表(值: unknown): string[] | undefined {
  if (!Array.isArray(值)) return undefined
  return [...new Set(值.map((项) => 文本(项, 80)).filter(Boolean))].slice(0, 30)
}

function 工具分配(值: unknown): Record<string, string[]> | undefined {
  if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return undefined
  const 结果: Record<string, string[]> = {}
  for (const [原id, 原工具] of Object.entries(值 as Record<string, unknown>).slice(0, 20)) {
    const id = 文本(原id, 80)
    if (!id) continue
    const 工具 = 工具名列表(原工具)
    if (工具) 结果[id] = 工具
  }
  return Object.keys(结果).length > 0 ? 结果 : undefined
}

function 成员Token预算(值: unknown): Record<string, number> | undefined {
  if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return undefined
  const 结果: Record<string, number> = {}
  for (const [原id, 原数] of Object.entries(值 as Record<string, unknown>).slice(0, 20)) {
    const id = 文本(原id, 80)
    const 数 = Math.max(0, Math.min(2_000_000, Math.round(Number(原数) || 0)))
    if (id && 数 > 0) 结果[id] = 数
  }
  return Object.keys(结果).length > 0 ? 结果 : undefined
}

function 参与者(值: unknown): 专家团成员记录[] {
  if (!Array.isArray(值)) return []
  const 结果: 专家团成员记录[] = []
  for (const 项 of 值) {
    if (!项 || typeof 项 !== 'object') continue
    const 原 = 项 as Partial<专家团成员记录>
    const 名称 = 文本(原.名称, 40)
    if (!名称) continue
    结果.push({
      专家id: 文本(原.专家id, 80),
      名称,
      角色: 原.角色 === '团长' ? '团长' : 原.角色 === '替补' ? '替补' : '成员',
      成功: Boolean(原.成功),
      摘要: 文本(原.摘要, 1200),
      耗时ms: Math.max(0, Math.round(Number(原.耗时ms) || 0)),
      工具数: Math.max(0, Math.round(Number(原.工具数) || 0)),
      工具列表: 工具名列表(原.工具列表) ?? [],
      tokens: Math.max(0, Math.round(Number(原.tokens) || 0)),
      ...(Number(原.token预算) > 0
        ? { token预算: Math.min(2_000_000, Math.round(Number(原.token预算))) }
        : {}),
      错误: 文本(原.错误, 300) || undefined
    })
  }
  return 结果.slice(0, 24)
}

function 规范化(值: unknown): 专家团运行记录 | null {
  if (!值 || typeof 值 !== 'object') return null
  const 原 = 值 as Partial<专家团运行记录>
  const id = 文本(原.id, 80)
  const 团队id = 文本(原.团队id, 80)
  const 团队名称 = 文本(原.团队名称, 40)
  if (!id || !团队名称) return null
  const 状态 =
    原.状态 === '完成' || 原.状态 === '部分失败' || 原.状态 === '失败' || 原.状态 === '中止'
      ? 原.状态
      : '失败'
  const 工具成员ids = Array.isArray(原.工具成员ids)
    ? 原.工具成员ids
        .map((项) => 文本(项, 80))
        .filter(Boolean)
        .filter((项, 位置, 全部) => 全部.indexOf(项) === 位置)
        .slice(0, 15)
    : undefined
  const 允许工具ids = 工具名列表(原.允许工具ids)
  const 按成员分配 = 工具分配(原.工具分配)
  const 按成员Token = 成员Token预算(原.成员Token预算)
  return {
    id,
    团队id,
    团队名称,
    编排: 原.编排 === '串行' ? '串行' : '并行',
    会话id: 文本(原.会话id, 100),
    开始时间: Math.max(0, Number(原.开始时间) || 0),
    结束时间: Math.max(0, Number(原.结束时间) || 0),
    状态,
    参与者: 参与者(原.参与者),
    说明: 文本(原.说明, 300),
    请求: 文本(原.请求, 请求上限) || undefined,
    预算秒: Math.max(0, Math.min(600, Math.round(Number(原.预算秒) || 0))) || undefined,
    团队Token预算: Math.max(0, Math.min(2_000_000, Math.round(Number(原.团队Token预算) || 0))) || undefined,
    ...(按成员Token ? { 成员Token预算: 按成员Token } : {}),
    token用量: Math.max(0, Math.round(Number(原.token用量) || 0)),
    token估算: Boolean(原.token估算),
    允许只读工具: Boolean(原.允许只读工具),
    ...(按成员分配
      ? { 工具分配: 按成员分配 }
      : {
          ...(工具成员ids ? { 工具成员ids } : {}),
          ...(允许工具ids ? { 允许工具ids } : {})
        })
  }
}

function 写入文件(条目: 专家团运行记录[]): void {
  const 目标 = 库路径()
  const 临时 = `${目标}.tmp`
  try {
    fs.writeFileSync(临时, `${JSON.stringify({ 版本: 1, 条目 } satisfies 库文件, null, 2)}\n`, 'utf-8')
    fs.renameSync(临时, 目标)
  } finally {
    try {
      if (fs.existsSync(临时)) fs.rmSync(临时, { force: true })
    } catch {
      // 临时文件清理失败不影响主文件
    }
  }
}

function 读取原文件(): 库文件 {
  const 目标 = 库路径()
  if (!fs.existsSync(目标)) return { 版本: 1, 条目: [] }
  try {
    const 原文 = JSON.parse(fs.readFileSync(目标, 'utf-8')) as Partial<库文件>
    const 条目 = Array.isArray(原文.条目) ? 原文.条目.map(规范化).filter((项): 项 is 专家团运行记录 => Boolean(项)) : []
    return { 版本: 1, 条目: 条目.slice(0, 记录上限) }
  } catch {
    const 备份 = `${目标}.损坏-${Date.now()}`
    try {
      fs.copyFileSync(目标, 备份)
    } catch {
      // 备份失败也要继续返回空库，不能阻塞设置窗口
    }
    throw new Error(`专家团运行记录读取失败，已备份原文件到 ${备份}`)
  }
}

export function 列出专家团运行记录(团队id?: string): 专家团运行记录[] {
  const 目标 = 文本(团队id, 80)
  const 全部 = 读取原文件().条目
  return 目标 ? 全部.filter((项) => 项.团队id === 目标) : 全部
}

export function 追加专家团运行记录(记录: 专家团运行记录): 专家团运行记录 {
  const 规范 = 规范化(记录)
  if (!规范) throw new Error('专家团运行记录不完整')
  const 已有 = 读取原文件().条目.filter((项) => 项.id !== 规范.id)
  const 新列表 = [规范, ...已有].slice(0, 记录上限)
  写入文件(新列表)
  return 规范
}

export function 清空专家团运行记录(团队id?: string): 专家团运行记录[] {
  const 目标 = 文本(团队id, 80)
  const 剩余 = 目标 ? 读取原文件().条目.filter((项) => 项.团队id !== 目标) : []
  写入文件(剩余)
  return 剩余
}

function 两位(值: number): string {
  return String(值).padStart(2, '0')
}

function 时间文本(毫秒: number): string {
  const 时间 = new Date(毫秒)
  return `${时间.getFullYear()}-${两位(时间.getMonth() + 1)}-${两位(时间.getDate())} ${两位(时间.getHours())}:${两位(时间.getMinutes())}:${两位(时间.getSeconds())}`
}

function 文件名时间(毫秒: number): string {
  const 时间 = new Date(毫秒)
  return `${时间.getFullYear()}${两位(时间.getMonth() + 1)}${两位(时间.getDate())}-${两位(时间.getHours())}${两位(时间.getMinutes())}${两位(时间.getSeconds())}-${String(时间.getMilliseconds()).padStart(3, '0')}`
}

function 安全文件名(值: string): string {
  return 文本(值, 40)
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32) || '专家团'
}

function 单行(值: unknown, 上限 = 1200): string {
  return 文本(值, 上限).replace(/\r?\n/g, ' ').trim()
}

/** 导出脱敏：开启后请求、说明、成员摘要与错误只留长度提示 */
function 导出文本(值: unknown, 隐藏: boolean, 上限 = 1200, 空文本 = ''): string {
  const 原文 = 单行(值, 上限)
  if (!原文) return 空文本
  return 隐藏 ? `[已隐藏] 原文 ${原文.length} 字` : 原文
}

/** 导出时隐藏请求原文，只保留长度提示；默认导出原文 */
function 请求导出文本(项: 专家团运行记录, 隐藏请求: boolean): string {
  if (!项.请求) return ''
  return 导出文本(项.请求, 隐藏请求, 4000)
}

function 记录工具文本(项: 专家团运行记录): string {
  if (项.工具分配) {
    const 名称表 = new Map(项.参与者.map((人) => [人.专家id, 人.名称]))
    const 分配 = Object.entries(项.工具分配)
      .map(([id, 工具]) => `${名称表.get(id) || id}：${工具.length ? 工具.join('、') : '无工具'}`)
      .join('；')
    return `逐成员（${分配}）`
  }
  if (项.工具成员ids?.length || 项.允许工具ids?.length) {
    return `团队级（专家 ${项.工具成员ids?.join('、') || '无'}；工具 ${项.允许工具ids?.join('、') || '全部只读工具'}）`
  }
  return 项.允许只读工具 ? '全部内置只读工具' : '未开放只读工具'
}

function 导出正文(团队名: string, 团队id: string, 记录: 专家团运行记录[], 隐藏请求: boolean): string {
  const 标题团队 = 单行(团队名, 40) || '专家团'
  const 行: string[] = [
    `# 专家团运行记录 · ${标题团队}`,
    '',
    `- 团队 id：${团队id}`,
    `- 导出时间：${时间文本(Date.now())}`,
    `- 记录数：${记录.length} 条（按开始时间倒序）`,
    ...(隐藏请求 ? ['- 正文脱敏：请求、说明、成员摘要与错误原文已隐藏，只保留原文长度'] : []),
    ''
  ]

 记录.forEach((项, 序) => {
    行.push(`## ${序 + 1}. ${项.状态} · ${时间文本(项.开始时间)}`, '')
    行.push(`- 编排：${项.编排}`)
    行.push(`- 会话 id：${项.会话id || '无'}`)
    行.push(`- 耗时：${Math.max(0, 项.结束时间 - 项.开始时间)}ms`)
    行.push(`- 预算：${项.预算秒 ?? 180}s`)
    行.push(
      `- Token：${项.token用量}${项.token估算 ? '（约）' : ''}${项.团队Token预算 ? ` / ${项.团队Token预算}` : ' / 不限'}` +
        (项.成员Token预算 && Object.keys(项.成员Token预算).length > 0
          ? ` · 逐成员上限 ${Object.keys(项.成员Token预算).length} 位`
          : '')
    )
    行.push(`- 工具：${记录工具文本(项)}`)
    行.push(`- 说明：${导出文本(项.说明, 隐藏请求, 300, '已结束')}`)
    if (项.请求) 行.push(`- 请求：${请求导出文本(项, 隐藏请求)}`)
    行.push('', '### 参与者', '')
    if (项.参与者.length === 0) {
      行.push('- 没有参与者记录')
    } else {
      for (const 人 of 项.参与者) {
        const 工具 = 人.工具列表 ?? []
        行.push(
          `- ${单行(人.名称, 40) || '未命名'}（${人.角色}）${人.成功 ? '成功' : '失败'} · ${Math.max(0, 人.耗时ms)}ms · Token ${人.tokens}${人.token预算 ? `/${人.token预算}` : ''}` +
            (工具.length ? ` · 工具 ${工具.join('、')}` : '')
        )
        行.push(`  - 摘要：${导出文本(人.摘要, 隐藏请求, 1200, '无')}`)
        if (人.错误) 行.push(`  - 错误：${导出文本(人.错误, 隐藏请求, 300)}`)
      }
    }
    行.push('')
  })

  return `${行.join('\n').trim()}\n`
}

function 导出CSV(团队名: string, 团队id: string, 记录: 专家团运行记录[], 隐藏请求: boolean): string {
  const 行: string[] = [
    [
      '团队id',
      '团队名称',
      '记录id',
      '状态',
      '编排',
      '会话id',
      '开始时间',
      '结束时间',
      '耗时ms',
      '预算秒',
      '团队Token预算',
      '成员Token预算',
      'Token用量',
      'Token估算',
      '工具配置',
      '说明',
      '请求',
      '参与者名称',
      '参与者角色',
      '参与者成功',
      '参与者耗时ms',
      '参与者Token',
      '参与者Token预算',
      '参与者工具',
      '参与者摘要',
      '参与者错误'
    ].join(',')
  ]
  const 字段 = (值: unknown): string => `"${String(值 ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ').trim()}"`
  for (const 项 of 记录) {
    const 工具 = 记录工具文本(项)
    const 公共 = [
      团队id,
      团队名,
      项.id,
      项.状态,
      项.编排,
      项.会话id,
      时间文本(项.开始时间),
      时间文本(项.结束时间),
      Math.max(0, 项.结束时间 - 项.开始时间),
      项.预算秒 ?? 180,
      项.团队Token预算 || '不限',
      项.成员Token预算 ? Object.entries(项.成员Token预算).map(([id, 数]) => `${id}:${数}`).join('；') : '无',
      项.token用量,
      项.token估算 ? '是' : '否',
      工具,
      导出文本(项.说明, 隐藏请求, 300),
      请求导出文本(项, 隐藏请求)
    ]
    if (项.参与者.length === 0) {
      行.push([...公共, '', '', '', '', '', '', '', '', ''].map(字段).join(','))
      continue
    }
    for (const 人 of 项.参与者) {
      const 人工具 = 人.工具列表 ?? []
      行.push(
        [
          ...公共,
          单行(人.名称, 40),
          人.角色,
          人.成功 ? '是' : '否',
          Math.max(0, 人.耗时ms),
          人.tokens,
          人.token预算 || '不限',
          人工具.join('、'),
          导出文本(人.摘要, 隐藏请求, 1200),
          导出文本(人.错误, 隐藏请求, 300)
        ]
          .map(字段)
          .join(',')
      )
    }
  }
  return `\uFEFF${行.join('\r\n')}\r\n`
}

function 导出JSON(团队名: string, 团队id: string, 记录: 专家团运行记录[], 隐藏请求: boolean): string {
  const 输出记录 = 隐藏请求
    ? 记录.map((项) => ({
        ...项,
        ...(项.请求 ? { 请求: 请求导出文本(项, true) } : {}),
        ...(项.说明 ? { 说明: 导出文本(项.说明, true, 300) } : {}),
        参与者: 项.参与者.map((人) => ({
          ...人,
          ...(人.摘要 ? { 摘要: 导出文本(人.摘要, true, 1200) } : {}),
          ...(人.错误 ? { 错误: 导出文本(人.错误, true, 300) } : {})
        }))
      }))
    : 记录
  return `${JSON.stringify(
    {
      团队id,
      团队名称: 团队名,
      导出时间: 时间文本(Date.now()),
      记录数: 记录.length,
      ...(隐藏请求
        ? { 正文脱敏: true, 请求原文已隐藏: true, 脱敏字段: ['请求', '说明', '参与者摘要', '参与者错误'] }
        : {}),
      记录: 输出记录
    },
    null,
    2
  )}\n`
}

export interface 导出运行记录结果 {
  ok: boolean
  message: string
  条数: number
  路径?: string
}

export function 导出专家团运行记录(
  团队id: string,
  选项: { 格式?: 专家团导出格式; 记录ids?: string[]; 隐藏请求?: boolean } = {}
): 导出运行记录结果 {
  const 目标 = 文本(团队id, 80)
  if (!目标) return { ok: false, message: '请先选择一个专家团', 条数: 0 }
  const 团队 = 取专家团(目标)
  if (!团队) return { ok: false, message: '找不到这个专家团', 条数: 0 }
  const 全部 = 列出专家团运行记录(目标)
  const 指定 = Array.isArray(选项.记录ids) ? new Set(选项.记录ids.map((id) => 文本(id, 80)).filter(Boolean)) : null
  const 记录 = 指定 ? 全部.filter((项) => 指定.has(项.id)) : 全部
  if (记录.length === 0) {
    return { ok: false, message: 指定 ? '当前筛选没有可导出的运行记录' : '这个团还没有运行记录', 条数: 0 }
  }

  const 格式: 专家团导出格式 = 选项.格式 === 'csv' || 选项.格式 === 'json' ? 选项.格式 : 'md'
  const 隐藏请求 = Boolean(选项.隐藏请求)
  const 团队名 = 团队.名称 || 记录[0].团队名称 || 目标
  const 目录 = 数据子目录('导出')
  const 扩展名 = 格式 === 'csv' ? 'csv' : 格式 === 'json' ? 'json' : 'md'
  const 文件名 = `专家团运行记录-${安全文件名(团队名)}-${文件名时间(Date.now())}${隐藏请求 ? '-已脱敏正文' : ''}.${扩展名}`
  const 目标路径 = path.join(目录, 文件名)
  const 临时路径 = `${目标路径}.tmp`
  const 正文 =
    格式 === 'csv'
      ? 导出CSV(团队名, 目标, 记录, 隐藏请求)
      : 格式 === 'json'
        ? 导出JSON(团队名, 目标, 记录, 隐藏请求)
        : 导出正文(团队名, 目标, 记录, 隐藏请求)
  try {
    fs.writeFileSync(临时路径, 正文, 'utf-8')
    fs.renameSync(临时路径, 目标路径)
    const 格式名 = 格式 === 'csv' ? 'CSV' : 格式 === 'json' ? 'JSON' : 'Markdown'
    return {
      ok: true,
      message: `已导出 ${记录.length} 条运行记录（${格式名}${隐藏请求 ? '，请求/说明/摘要/错误已脱敏' : ''}）`,
      条数: 记录.length,
      路径: 目标路径
    }
  } catch (错误) {
    try {
      if (fs.existsSync(临时路径)) fs.rmSync(临时路径, { force: true })
    } catch {
      // 清理失败不改变导出结论
    }
    return {
      ok: false,
      message: `导出失败：${错误 instanceof Error ? 错误.message : String(错误)}`,
      条数: 0
    }
  }
}


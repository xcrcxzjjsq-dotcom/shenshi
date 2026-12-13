import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { app } from 'electron'
import { 数据目录 } from '../基础/路径'
import { 取能力, 取能力模块 } from '../内核/能力'
import { 场景技能包, 场景技能原文 } from './场景技能包'


import type { 技能详情, 技能信息, 技能脚本, 技能来源 } from '../../共享/类型'

const 技能版本仓库 = 取能力模块<typeof import('../数据层/技能版本仓库')>('数据层.技能版本仓库', '技能')
const { 取技能版本, 记录技能版本 } = 技能版本仓库

// 数据库能力经内核派发，调用方 '技能'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '技能')

const 执行文件 = promisify(execFile)

/** 技能来源表：技能源目录下的 .来源.json，键为文件名；不改数据库，换数据根时随技能一起搬走 */
function 来源表文件(): string {
  return path.join(技能源目录(), '.来源.json')
}

function 读来源表(): Record<string, 技能来源> {
  try {
    const 值: unknown = JSON.parse(fs.readFileSync(来源表文件(), 'utf-8'))
    if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return {}
    return 值 as Record<string, 技能来源>
  } catch {
    return {}
  }
}

function 写来源表(表: Record<string, 技能来源>): void {
  const 临时 = `${来源表文件()}.tmp`
  try {
    fs.writeFileSync(临时, JSON.stringify(表, null, 2), 'utf-8')
    fs.renameSync(临时, 来源表文件())
  } catch {
    try {
      fs.rmSync(临时, { force: true })
    } catch {}
  }
}

/** 记录一条技能的来源；市场安装、导入和新建都会调用，后写的覆盖先写的 */
export function 记录技能来源(文件名: string, 来源: 技能来源): void {
  const 表 = 读来源表()
  if (表[文件名] === 来源) return
  表[文件名] = 来源
  写来源表(表)
}

/** 技能图标表：与来源表同目录，保存安装时的市场头像，换取已安装区与市场卡一致 */
function 图标表文件(): string {
  return path.join(技能源目录(), '.图标.json')
}

function 读图标表(): Record<string, string> {
  try {
    const 值: unknown = JSON.parse(fs.readFileSync(图标表文件(), 'utf-8'))
    if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return {}
    const 表: Record<string, string> = {}
    for (const [键, 值项] of Object.entries(值 as Record<string, unknown>)) {
      if (typeof 值项 === 'string' && 值项.trim()) 表[键] = 值项.trim().slice(0, 2048)
    }
    return 表
  } catch {
    return {}
  }
}

function 写图标表(表: Record<string, string>): void {
  const 临时 = `${图标表文件()}.tmp`
  try {
    fs.writeFileSync(临时, JSON.stringify(表, null, 2), 'utf-8')
    fs.renameSync(临时, 图标表文件())
  } catch {
    try {
      fs.rmSync(临时, { force: true })
    } catch {}
  }
}

/** 记录安装时的市场头像；data:image 需要完整保留，超长地址才截断 */
function 图标长度(值: string): string {
  return 值.slice(0, /^data:image\//i.test(值) ? 200_000 : 2048)
}

/** 记录安装时的市场头像；空值表示清除 */
export function 记录技能图标(文件名: string, 图标?: string): void {
  const 值 = 图标长度(String(图标 || '').trim())
  const 表 = 读图标表()
  if (!值) {
    if (!表[文件名]) return
    delete 表[文件名]
    写图标表(表)
    return
  }
  if (表[文件名] === 值) return
  表[文件名] = 值
  写图标表(表)
}

function 内置技能文件名(): Set<string> {
  const 名 = new Set([...内置兜底技能.map((项) => 项.文件名), '截图.md'])
  for (const 技能 of 场景技能包) 名.add(技能.文件名)
  // 真实内置模板可能来自模板目录，文件名未必在兜底清单里，一并算内置
  for (const 候选 of 模板目录候选()) {
    try {
      if (!fs.existsSync(候选)) continue
      for (const 文件 of fs.readdirSync(候选)) {
        if (文件.endsWith('.md')) 名.add(文件)
      }
    } catch {
      continue
    }
  }
  return 名
}


/** 技能目录：<用户数据>/数据/技能（已安装、可挂载的技能） */
export function 技能目录(): string {
  const dir = path.join(数据目录(), '技能')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** 技能源目录：<用户数据>/数据/技能库（技能始终保留在这里，卸载后仍可再次安装） */
export function 技能源目录(): string {
  const dir = path.join(数据目录(), '技能库')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function 技能源标记(): string {
  const 新标记 = path.join(技能源目录(), '.已初始化')
  const 旧标记 = path.join(数据目录(), '.技能库已初始化')
  if (fs.existsSync(新标记)) return 新标记
  if (fs.existsSync(旧标记)) {
    try {
      fs.copyFileSync(旧标记, 新标记)
      return 新标记
    } catch {
      // 迁移失败时继续用旧标记判断，避免重复初始化覆盖技能源
      return 旧标记
    }
  }
  return 新标记
}

function 复制技能包(源文件: string, 目标文件名: string): void {
  const 源目录 = 技能源目录()
  const 目标目录 = 技能目录()
  const 源路径 = path.join(源目录, 源文件)
  if (!fs.existsSync(源路径)) return
  fs.copyFileSync(源路径, path.join(目标目录, 目标文件名))
  const 源脚本 = path.join(源目录, `${path.basename(源文件, '.md')}.scripts`)
  const 目标脚本 = path.join(目标目录, `${path.basename(目标文件名, '.md')}.scripts`)
  if (fs.existsSync(源脚本)) {
    fs.rmSync(目标脚本, { recursive: true, force: true })
    fs.cpSync(源脚本, 目标脚本, { recursive: true, force: true })
  }
  // SKILL.md 里引用 references/、assets/ 等文件时必须一起搬过去，否则载入后按说明找不到文件
  const 源资源 = path.join(源目录, `${path.basename(源文件, '.md')}.resources`)
  const 目标资源 = path.join(目标目录, `${path.basename(目标文件名, '.md')}.resources`)
  if (fs.existsSync(源资源)) {
    fs.rmSync(目标资源, { recursive: true, force: true })
    fs.cpSync(源资源, 目标资源, { recursive: true, force: true })
  }
}

function 写入源副本(文件名: string): void {
  const 安装路径 = path.join(技能目录(), 文件名)
  if (!fs.existsSync(安装路径)) return
  const 源路径 = path.join(技能源目录(), 文件名)
  if (!fs.existsSync(源路径)) fs.copyFileSync(安装路径, 源路径)
  const 安装脚本 = 技能脚本目录(文件名)
  const 源脚本 = path.join(技能源目录(), `${path.basename(文件名, '.md')}.scripts`)
  if (fs.existsSync(安装脚本) && !fs.existsSync(源脚本)) {
    fs.cpSync(安装脚本, 源脚本, { recursive: true, force: true })
  }
  const 安装资源 = 技能资源目录(文件名)
  const 源资源 = path.join(技能源目录(), `${path.basename(文件名, '.md')}.resources`)
  if (fs.existsSync(安装资源) && !fs.existsSync(源资源)) {
    fs.cpSync(安装资源, 源资源, { recursive: true, force: true })
  }
}

/** 首次运行时建立技能源：已有安装的技能复制进源，没有则放入内置模板；之后源只由用户增删 */
function 确保技能源(): void {
  const 标记 = 技能源标记()
  const 已初始化 = fs.existsSync(标记)
  if (已初始化) return

  const 安装目录 = 技能目录()
  const 已安装 = fs.existsSync(安装目录) ? fs.readdirSync(安装目录).filter((名) => 名.endsWith('.md')) : []

  if (已安装.length === 0) {
    let 已复制模板 = false
    for (const 候选 of 模板目录候选()) {
      try {
        if (!fs.existsSync(候选)) continue
        const 文件 = fs.readdirSync(候选).filter((名) => 名.endsWith('.md'))
        for (const 名 of 文件) {
          fs.copyFileSync(path.join(候选, 名), path.join(安装目录, 名))
        }
        if (文件.length > 0) {
          已复制模板 = true
          break
        }
      } catch {
        continue
      }
    }
    if (!已复制模板) {
      for (const 技能 of 内置兜底技能) {
        fs.writeFileSync(path.join(安装目录, 技能.文件名), 技能.内容, 'utf-8')
      }
    }
  }

  for (const 文件名 of fs.readdirSync(安装目录).filter((名) => 名.endsWith('.md'))) {
    写入源副本(文件名)
  }
  fs.writeFileSync(标记, String(Date.now()), 'utf-8')
}

/** 内置截图技能：只安装一次；彻底删除后不会自动复活 */
const 截图技能内容 = `---
name: 截图
description: 需要把屏幕内容发给神识看时，用输入框附件菜单里的「截图」框选区域，截图会作为图片附件加入本轮对话
tags: 截图, 屏幕, 视觉
---
# 截图

## 适用场景
- 用户让你看屏幕上的报错、界面、表格、聊天记录或网页内容。
- 需要对比两张界面截图，或指出界面里某个按钮的位置。

## 怎么用
1. 点输入框左下角的「+」，选择「截图」。
2. 屏幕会进入框选模式，按住左键拖出要发送的区域，点「完成」。
3. 截图会作为图片附件出现在输入框上方，随本轮消息一起发给我。
4. 按 Esc 或点「取消」可以退出截图。

## 注意
- 截图前神识窗口会暂时隐藏，截到的是屏幕真实内容，不会把神识自己截进去。
- 单张截图最大 5MB；需要更大范围时请分几张截。
`

function 确保截图技能(): void {
  const 标记 = path.join(技能源目录(), '.截图已初始化')
  const 旧标记 = path.join(数据目录(), '.截图技能已初始化')
  if (fs.existsSync(标记) || fs.existsSync(旧标记)) {
    if (!fs.existsSync(标记) && fs.existsSync(旧标记)) {
      try {
        fs.copyFileSync(旧标记, 标记)
      } catch {
        // 迁移失败不影响技能本身
      }
    }
    return
  }
  const 源路径 = path.join(技能源目录(), '截图.md')
  const 安装路径 = path.join(技能目录(), '截图.md')
  if (!fs.existsSync(源路径)) fs.writeFileSync(源路径, 截图技能内容, 'utf-8')
  if (!fs.existsSync(安装路径)) fs.writeFileSync(安装路径, 截图技能内容, 'utf-8')
  fs.writeFileSync(标记, String(Date.now()), 'utf-8')
}

/**
 * 办公场景技能包：升级时补装一次。
 *
 * 与首次安装的内置技能不同，这里必须照顾已经使用过一段时间的用户：
 * 技能源目录的 `.已初始化` 早已存在，不能靠它判断。用独立标记保证
 * 只补装一次；用户之后删除或停用，不会在下次启动时复活。
 */
function 确保场景技能(): void {
  const 标记 = path.join(技能源目录(), '.场景技能包-v1')
  if (fs.existsSync(标记)) return
  const 库 = 获取数据库()
  let 全部成功 = true
  for (const 技能 of 场景技能包) {
    try {
      const 源路径 = path.join(技能源目录(), 技能.文件名)
      const 安装路径 = path.join(技能目录(), 技能.文件名)
      if (!fs.existsSync(源路径)) fs.writeFileSync(源路径, 场景技能原文(技能), 'utf-8')
      const 行 = 库
        .prepare('SELECT installed FROM 技能安装表 WHERE file = ?')
        .get(技能.文件名) as { installed: number } | undefined
      if (!行) {
        if (!fs.existsSync(安装路径)) fs.copyFileSync(源路径, 安装路径)
        同步统计(解析技能(fs.readFileSync(安装路径, 'utf-8'), 技能.文件名))
        设置安装状态(技能.文件名, {
          installed: true,
          enabled: true,
          program: '神识',
          installedAt: Date.now()
        })
      } else if (行.installed && !fs.existsSync(安装路径)) {
        fs.copyFileSync(源路径, 安装路径)
      }
    } catch {
      全部成功 = false
    }
  }
  // 有任一失败时保留标记不写，下次启动重试；已成功的条目靠安装记录避免重复。
  if (全部成功) fs.writeFileSync(标记, String(Date.now()), 'utf-8')
}

/** 首次运行时把内置模板复制到技能源和安装目录（之后卸载不会自动复活） */
export function 确保技能目录(): void {
  技能目录()
  确保技能源()
  确保截图技能()
  确保场景技能()
}

function 模板目录候选(): string[] {
  return [
    path.join(app.getAppPath(), '技能模板'),
    path.join(process.resourcesPath, '技能模板'),
    path.join(process.cwd(), '技能模板')
  ]
}

const 内置兜底技能: Array<{ 文件名: string; 内容: string }> = [
  {
    文件名: '文档总结.md',
    内容: [
      '---',
      'name: 文档总结',
      'description: 把长文、会议记录、代码仓库说明整理成结构化摘要，输出要点、结论与待办。',
      'tags: 总结, 文档, 提炼',
      '---',
      '',
      '# 文档总结',
      '',
      '执行步骤：',
      '1. 先通读全文，识别主题、读者与目的。',
      '2. 按「背景 / 关键信息 / 结论 / 待办」四段输出，每段不超过 5 条。',
      '3. 保留原文中的数字、人名、时间等硬信息，不做推测。',
      '4. 若信息缺失，明确写「原文未提及」。',
      ''
    ].join('\n')
  },
  {
    文件名: '代码审查.md',
    内容: [
      '---',
      'name: 代码审查',
      'description: 对给定代码做缺陷导向的审查，输出问题位置、触发条件、影响与修复建议。',
      'tags: 代码, 审查, 缺陷',
      '---',
      '',
      '# 代码审查',
      '',
      '执行步骤：',
      '1. 先读入口与调用链，确认改动的影响面。',
      '2. 只报告本次改动引入或放大的、可触发且有证据的问题；不评价风格偏好。',
      '3. 每条问题给出：文件与行号、触发条件、后果、修复建议。',
      '4. 没有发现问题时直接说明「未发现阻断性问题」，并列出仍未验证的部分。',
      ''
    ].join('\n')
  },
  {
    文件名: '数据分析.md',
    内容: [
      '---',
      'name: 数据分析',
      'description: 读取本地数据文件，做清洗、统计与结论输出，图表的数值必须来自真实计算。',
      'tags: 数据, 分析, 表格',
      '---',
      '',
      '# 数据分析',
      '',
      '执行步骤：',
      '1. 用 list_directory 找到文件，read_file 读前 100 行确认表头与分隔符；字段含义不明先问用户，不要猜。',
      '2. 数据清洗：统计行数、缺失值、重复行、异常值，并写清判定规则。',
      '3. 核心指标计算：先写公式再算，例如「转化率 = 完成数 / 触发数」。',
      '4. 结论按「现象 → 数据依据 → 可能原因 → 建议」四段输出，每条结论后附支撑数字。',
      '5. 缺失值与异常值必须显式说明，不得静默丢弃。',
      ''
    ].join('\n')
  }
]

/**
 * 解析技能文件（简易 front matter，不依赖 YAML 库）。
 * 除单行 `键: 值` 外，还要支持真实技能包里常见的 `description: >` / `|` 折行写法，
 * 否则导入后描述会变成 ">"，技能索引里等于没有说明。
 */
export function 解析技能(原文: string, 文件: string): 技能详情 {
  const 行 = 原文.split(/\r?\n/)
  let 名称 = path.basename(文件, '.md')
  let 描述 = ''
  let 标签 = ''
  let 更新时间 = Date.now()
  let 依赖工具: string[] = []
  let 正文起点 = 0

  if (行[0]?.trim() === '---') {
    let 结束 = -1
    for (let i = 1; i < 行.length; i += 1) {
      if (行[i].trim() === '---') {
        结束 = i
        break
      }
    }
    if (结束 > 0) {
      const 字段: Record<string, string> = {}
      for (let i = 1; i < 结束; i += 1) {
        const 原始行 = 行[i]
        if (/^\s/.test(原始行)) continue
        const 冒号 = 原始行.indexOf(':')
        if (冒号 <= 0) continue
        const 键 = 原始行.slice(0, 冒号).trim().toLowerCase()
        let 值 = 原始行.slice(冒号 + 1).trim()
        // YAML 折行/保行写法：后续缩进行都属于当前字段（空行也计入，避免块被首个空行截断）
        if (/^[>|][-+]?$/.test(值)) {
          const 是保行 = 值.startsWith('|')
          const 片段: string[] = []
          let 游标 = i + 1
          for (; 游标 < 结束; 游标 += 1) {
            if (行[游标] !== '' && !/^\s/.test(行[游标])) break
            片段.push(行[游标].trim())
          }
          // 块内容为空时保留原文标记，字段不被当成缺失丢弃
          值 = 片段.length ? 片段.join(是保行 ? '\n' : ' ').trim() : 值
          i = 游标 - 1
        }
        字段[键] = 值
      }
      if (字段.name) 名称 = 去引号(字段.name) || 名称
      if (字段.description) 描述 = 去引号(字段.description)
      if (字段.tags) 标签 = 去引号(字段.tags)
      if (字段.updatedat) {
        const 数字 = Number(字段.updatedat)
        if (Number.isFinite(数字) && 数字 > 0) 更新时间 = 数字
      }
      依赖工具 = 解析工具清单(字段['allowed-tools'] || 字段.allowed_tools || 字段.tools || '')
      正文起点 = 结束 + 1
    }
  }

  const 正文 = 行.slice(正文起点).join('\n').trim()
  return {
    name: 名称,
    description: 描述,
    tags: 标签,
    content: 正文,
    file: 文件,
    updatedAt: 更新时间,
    ...(依赖工具.length ? { allowedTools: 依赖工具 } : {})
  }
}

function 去引号(值: string): string {
  const 文本 = String(值 || '').trim()
  if (文本.length >= 2 && /^(['"]).*\1$/s.test(文本)) {
    // 双引号包裹的值：把 \n \" \\ 还原，保证多行值重往返不丢内容
    return 文本
      .slice(1, -1)
      .replace(/\\(n|r|"|\\)/g, (_, 转义) => (转义 === 'n' ? '\n' : 转义 === 'r' ? '\r' : 转义))
      .trim()
  }
  return 文本
}

/** 把 `Bash, Read(git:*)`、`["Read", "Write"]` 这类声明拆成工具名清单 */
function 解析工具清单(值: string): string[] {
  const 文本 = String(值 || '').trim()
  if (!文本) return []
  const 去掉括号 = /^\[(.*)\]$/s.exec(文本)?.[1] ?? 文本
  return 去掉括号
    .split(/[,，、\s]+/)
    .map((项) => 去引号(项).replace(/\(.*$/, '').trim())
    .filter(Boolean)
    .slice(0, 20)
}

/** front matter 值安全化：含换行/冒号/引号/反斜杠时用双引号包裹并转义，多行值重往返不丢内容、不注入字段 */
function frontMatter值(值: string): string {
  const 文本 = String(值 ?? '')
  if (/[\r\n:"\\]/.test(文本)) {
    return `"${文本
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n')}"`
  }
  return 文本
}

export function 序列化技能(技能: 技能详情): string {
  const 依赖 = 技能.allowedTools?.filter(Boolean) ?? []
  return [
    '---',
    `name: ${frontMatter值(技能.name)}`,
    `description: ${frontMatter值(技能.description)}`,
    `tags: ${frontMatter值(技能.tags)}`,
    ...(依赖.length ? [`allowed-tools: ${依赖.join(', ')}`] : []),
    `updatedAt: ${技能.updatedAt}`,
    '---',
    '',
    技能.content.trim(),
    ''
  ].join('\n')
}

function 安全文件名(名称: string): string {
  const 清理 = 名称
    .replace(/[\\/:*?"<>|\r\n]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  return `${清理 || '未命名技能'}.md`
}

/**
 * 技能文件名清洗：只保留最后一段（basename），去掉扩展名后重新拼 .md。
 * 这样 `../../越界.md`、`C:\x\y.md` 之类都无法写到技能目录之外。
 */
function 清洗文件名(候选: string): string {
  const 原文 = String(候选 || '')
  const 末段 = 原文.split(/[\\/]/).pop() ?? ''
  const 去扩展 = 末段.replace(/\.md$/i, '')
  return 安全文件名(去扩展)
}

/** 技能脚本目录：<技能目录>/<技能文件名>.scripts */
export function 技能脚本目录(文件名: string): string {
  const 基础 = 清洗文件名(文件名).replace(/\.md$/i, '')
  return path.join(技能目录(), `${基础}.scripts`)
}

function 安全脚本名(名称: string): string {
  const 原文 = String(名称 || '').trim()
  const 扩展 = /\.(js|cjs|ps1)$/i.exec(原文)?.[1]?.toLowerCase() || 'js'
  const 主名 = 原文
    .replace(/\.(js|cjs|ps1)$/i, '')
    .replace(/[\\/:*?"<>|\r\n]/g, '-')
    .replace(/\s+/g, '-')
    .trim()
    .slice(0, 40)
  return `${主名 || '脚本'}.${扩展}`
}

/** 列出某个技能的配套脚本文件名 */
export function 列出技能脚本(文件名: string): string[] {
  const 目录 = 技能脚本目录(文件名)
  if (!fs.existsSync(目录)) return []
  try {
    return fs
      .readdirSync(目录)
      .filter((名) => /\.(js|cjs|ps1)$/i.test(名))
      .sort()
  } catch {
    return []
  }
}

/** 保存配套脚本；脚本只允许 .js/.cjs/.ps1，单文件 200KB。传入数组时整体覆盖，避免删掉的旧脚本仍能执行 */
export function 保存技能脚本(文件名: string, 脚本: 技能脚本[] | undefined): void {
  if (脚本 === undefined) return
  if (脚本.length > 技能脚本数量上限) throw new Error(`技能脚本超过 ${技能脚本数量上限} 个上限`)
  const 目录 = 技能脚本目录(文件名)
  // 先整体校验（含数量与大小上限），全部通过才动旧目录，避免校验失败时旧脚本已被删掉
  const 清单: Array<{ 名称: string; 正文: string }> = []
  for (const 项 of 脚本) {
    const 名称 = 安全脚本名(项.name)
    const 内容 = String(项.content || '')
    if (!内容.trim()) throw new Error(`脚本 ${名称} 内容为空`)
    if (内容.length > 技能脚本单文件上限) throw new Error(`脚本 ${名称} 超过 200KB 上限`)
    if (内容.includes('\u0000')) throw new Error(`脚本 ${名称} 包含非法字符`)
    // Windows PowerShell 5 读取无 BOM 的 UTF-8 脚本时会把中文按 ANSI 解码；.ps1 统一写入 BOM
    清单.push({ 名称, 正文: (/\.ps1$/i.test(名称) ? `\uFEFF${内容}` : 内容).replace(/\r\n/g, '\n') })
  }
  if (清单.length === 0) {
    fs.rmSync(目录, { recursive: true, force: true })
    return
  }
  const 备份 = `${目录}.bak`
  try {
    if (fs.existsSync(目录)) fs.renameSync(目录, 备份)
    fs.mkdirSync(目录, { recursive: true })
    for (const 项 of 清单) fs.writeFileSync(path.join(目录, 项.名称), 项.正文, 'utf-8')
  } catch (错误) {
    // 写入失败时尽力恢复旧目录
    try {
      fs.rmSync(目录, { recursive: true, force: true })
      if (fs.existsSync(备份)) fs.renameSync(备份, 目录)
    } catch {}
    throw 错误
  }
  try {
    fs.rmSync(备份, { recursive: true, force: true })
  } catch {}
}

/** 技能资源目录：<技能目录>/<技能文件名>.resources；保存 SKILL.md 引用的 references、assets 等文本文件 */
export function 技能资源目录(文件名: string): string {
  const 基础 = 清洗文件名(文件名).replace(/\.md$/i, '')
  return path.join(技能目录(), `${基础}.resources`)
}

/** 可作为技能资源保存的文本扩展名；js/cjs/ps1 走脚本目录，不进资源 */
const 技能资源类型 = /\.(md|markdown|txt|json|jsonl|ya?ml|toml|ini|csv|tsv|html?|xml|css|py|sh|bash|mjs|ts|sql|conf|cfg|properties|env)$/i
/** 图片、字体等二进制资源：原样落盘，SKILL.md 引用它们时不会缺文件 */
const 技能二进制类型 = /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|pdf|zip|woff2?|ttf|otf|mp3|wav|ogg|mp4|webm)$/i
const 技能资源单文件上限 = 400000
const 技能二进制单文件上限 = 2_000_000

/** 导入时的资源载体：文本走 content，二进制走 二进制 */
export interface 技能资源输入 {
  name: string
  content?: string
  二进制?: Uint8Array
}

/** 列出某个技能的参考资源（相对 .resources 目录的路径） */
export function 列出技能资源(文件名: string): string[] {
  const 目录 = 技能资源目录(文件名)
  const 结果: string[] = []
  const 走 = (当前: string, 前缀: string): void => {
    let 项组: fs.Dirent[]
    try {
      项组 = fs.readdirSync(当前, { withFileTypes: true })
    } catch {
      return
    }
    for (const 项 of 项组.slice(0, 500)) {
      const 相对 = 前缀 ? `${前缀}/${项.name}` : 项.name
      if (项.isDirectory()) {
        走(path.join(当前, 项.name), 相对)
        continue
      }
      if (项.isFile()) 结果.push(相对)
    }
  }
  走(目录, '')
  return 结果.sort()
}

/** 资源相对路径清洗：禁止绝对路径和 .. 越界，保留 references/xxx.md 这类子目录 */
function 安全资源路径(名称: string): string {
  const 原文 = String(名称 || '').replace(/\\/g, '/').replace(/^\.\/+/, '')
  const 段 = 原文.split('/').filter((项) => 项 && 项 !== '.')
  if (!段.length) throw new Error('技能资源路径为空')
  if (段.some((项) => 项 === '..' || /[:*?"<>|\r\n]/.test(项))) throw new Error(`技能资源路径不合法：${名称}`)
  return 段.slice(0, 6).join('/')
}

/** 保存技能包里的参考资源；传入 undefined 表示保持原样，传空数组表示清空 */
export function 保存技能资源(文件名: string, 资源: 技能资源输入[] | undefined): void {
  if (资源 === undefined) return
  if (资源.length > 200) throw new Error('技能资源超过 200 个上限')
  const 目录 = 技能资源目录(文件名)
  // 先整体校验（含数量与大小上限），全部通过才动旧目录，避免校验失败时旧资源已被删掉
  const 清单: Array<{ 目标: string; 内容: string | Buffer }> = []
  const 已写 = new Set<string>()
  for (const 项 of 资源) {
    const 相对 = 安全资源路径(项.name)
    if (已写.has(相对.toLowerCase())) continue
    已写.add(相对.toLowerCase())
    const 目标 = path.join(目录, ...相对.split('/'))
    if (项.二进制) {
      if (项.二进制.byteLength > 技能二进制单文件上限) throw new Error(`技能资源「${相对}」超过 2MB 上限`)
      if (项.二进制.byteLength === 0) continue
      清单.push({ 目标, 内容: Buffer.from(项.二进制) })
      continue
    }
    const 内容 = String(项.content || '')
    if (!内容.trim()) continue
    if (内容.length > 技能资源单文件上限) throw new Error(`技能资源「${相对}」超过 400KB 上限`)
    if (内容.includes('\u0000')) throw new Error(`技能资源「${相对}」包含非法字符`)
    清单.push({ 目标, 内容: 内容.replace(/\r\n/g, '\n') })
  }
  if (清单.length === 0) {
    fs.rmSync(目录, { recursive: true, force: true })
    return
  }
  const 备份 = `${目录}.bak`
  try {
    if (fs.existsSync(目录)) fs.renameSync(目录, 备份)
    fs.mkdirSync(目录, { recursive: true })
    for (const 项 of 清单) {
      fs.mkdirSync(path.dirname(项.目标), { recursive: true })
      fs.writeFileSync(项.目标, 项.内容, typeof 项.内容 === 'string' ? 'utf-8' : undefined)
    }
  } catch (错误) {
    // 写入失败时尽力恢复旧目录
    try {
      fs.rmSync(目录, { recursive: true, force: true })
      if (fs.existsSync(备份)) fs.renameSync(备份, 目录)
    } catch {}
    throw 错误
  }
  try {
    fs.rmSync(备份, { recursive: true, force: true })
  } catch {}
}

/** 把命令行参数拆成 execFile 的参数数组；不经过 shell，避免注入 */
function 拆分参数(文本: string): string[] {
  const 结果: string[] = []
  const 规则 = /"([^"]*)"|'([^']*)'|([^\s]+)/g
  let 匹配: RegExpExecArray | null
  while ((匹配 = 规则.exec(String(文本 || ''))) !== null) {
    const 值 = 匹配[1] ?? 匹配[2] ?? 匹配[3] ?? ''
    if (值) 结果.push(值)
    if (结果.length >= 20) break
  }
  return 结果
}

/** 粗粒度风险特征提示：只用于把危险点讲清楚，是否运行仍由用户确认 */
export function 技能脚本风险(文件名: string, 脚本名: string): string[] {
  try {
    const 路径 = path.join(技能脚本目录(清洗文件名(文件名)), path.basename(String(脚本名 || '')))
    if (!fs.existsSync(路径)) return []
    const 正文 = fs.readFileSync(路径, 'utf-8')
    const 规则: Array<[RegExp, string]> = [
      [/Invoke-WebRequest|Invoke-RestMethod|Start-BitsTransfer|\bcurl\b|\bwget\b/i, '会从网络下载内容'],
      [/Remove-Item|\brmdir\b|\bdel\b|\brm\s+-|fs\.rmSync|fs\.rm\b/i, '可能删除文件或目录'],
      [/Start-Process|Start-Job|schtasks|CreateProcess|child_process|\bexecFile?\b|\bspawn\b/i, '可能启动其它进程'],
      [/Set-ItemProperty|reg\s+add|New-ItemProperty|HKEY_|HKLM:|HKCU:/i, '可能修改注册表或系统设置'],
      [/FromBase64String|-EncodedCommand|Invoke-Expression|\biex\b/i, '包含解码后执行/动态执行'],
      [/Set-MpPreference|Add-MpExclusion|Defender|防火墙|netsh\s+advfirewall/i, '可能改动安全软件或防火墙'],
      [/net\s+user|New-LocalUser|net\s+localgroup|whoami\s+\/priv/i, '可能改动本机账户或权限'],
      [/-ExecutionPolicy\s+Bypass/i, '脚本自身会绕过 PowerShell 执行策略']
    ]
    return 规则.filter(([匹配]) => 匹配.test(正文)).map(([, 提示]) => 提示).slice(0, 6)
  } catch {
    return []
  }
}

/** 运行技能脚本：js/cjs 用 node，ps1 用 Windows PowerShell；不经过 shell */
export async function 运行技能脚本(
  文件名: string,
  脚本名: string,
  参数文本 = ''
): Promise<{ ok: boolean; message: string }> {
  const 技能文件 = 清洗文件名(文件名)
  const 目录 = 技能脚本目录(技能文件)
  const 安全名 = path.basename(String(脚本名 || ''))
  if (!/\.(js|cjs|ps1)$/i.test(安全名)) throw new Error('脚本扩展名只允许 .js/.cjs/.ps1')
  const 脚本路径 = path.join(目录, 安全名)
  if (!fs.existsSync(脚本路径)) throw new Error(`脚本不存在：${安全名}`)

  const 参数 = 拆分参数(参数文本)
  const 是PowerShell = /\.ps1$/i.test(安全名)
  // 安装版用户机器上通常没有 Node，直接用 Electron 自带的 Node 运行 JS，避免依赖外部 PATH
  const 命令 = 是PowerShell ? 'powershell.exe' : process.execPath
  const 参数组 = 是PowerShell
    ? [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        [
          '$OutputEncoding = [System.Text.Encoding]::UTF8',
          '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
          '$参数 = @()',
          'if ($env:XIAOM_PS1_ARGS) { $参数 = @($env:XIAOM_PS1_ARGS -split [Environment]::NewLine) }',
          '& $env:XIAOM_PS1_PATH @参数',
          'exit $LASTEXITCODE'
        ].join('; ')
      ]
    : [脚本路径, ...参数]
  const 环境: NodeJS.ProcessEnv = 是PowerShell
    ? {
        ...process.env,
        XIAOM_PS1_PATH: 脚本路径,
        XIAOM_PS1_ARGS: 参数.join('\r\n')
      }
    : { ...process.env, ELECTRON_RUN_AS_NODE: '1' }

  try {
    const 结果 = await 执行文件(命令, 参数组, {
      cwd: 数据目录(),
      timeout: 120000,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
      env: 环境
    })
    const 输出 = `${结果.stdout || ''}${结果.stderr || ''}`.trim()
    return { ok: true, message: 输出 ? 输出.slice(-20000) : '脚本执行成功，没有输出' }
  } catch (错误) {
    const 对象 = 错误 as { stdout?: string; stderr?: string; message?: string; code?: number | string }
    const 输出 = `${对象.stdout || ''}${对象.stderr || ''}`.trim()
    return {
      ok: false,
      message: `脚本执行失败（退出码 ${String(对象.code ?? '未知')}）\n${输出 || 对象.message || String(错误)}`.slice(-20000)
    }
  }
}

function 同步统计(技能: 技能详情): void {
  获取数据库()
    .prepare(
      `INSERT INTO 技能统计表 (file, name, description, tags, updated_at, use_count)
       VALUES (?, ?, ?, ?, ?, 0)
       ON CONFLICT(file) DO UPDATE SET
         name = excluded.name,
         description = excluded.description,
         tags = excluded.tags,
         updated_at = excluded.updated_at`
    )
    .run(技能.file, 技能.name, 技能.description, 技能.tags, 技能.updatedAt)
}

interface 技能安装状态 {
  installed: boolean
  enabled: boolean
  program: string
  installedAt: number
}

function 读取安装状态(文件名: string, 已安装: boolean): 技能安装状态 {
  const 库 = 获取数据库()
  const 行 = 库
    .prepare('SELECT installed, enabled, program, installed_at FROM 技能安装表 WHERE file = ?')
    .get(文件名) as { installed: number; enabled: number; program: string; installed_at: number } | undefined
  if (行) {
    return {
      installed: Boolean(行.installed),
      enabled: Boolean(行.enabled),
      program: 行.program || '',
      installedAt: 行.installed_at
    }
  }
  // 老版本升级上来的技能没有安装记录：按技能目录里是否存在视为已安装、已启用
  const 状态: 技能安装状态 = {
    installed: 已安装,
    enabled: 已安装,
    program: 已安装 ? '神识' : '',
    installedAt: 已安装 ? Date.now() : 0
  }
  库
    .prepare(
      `INSERT INTO 技能安装表 (file, installed, enabled, program, installed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(文件名, 状态.installed ? 1 : 0, 状态.enabled ? 1 : 0, 状态.program, 状态.installedAt, Date.now())
  return 状态
}

function 设置安装状态(文件名: string, 状态: 技能安装状态): void {
  获取数据库()
    .prepare(
      `INSERT INTO 技能安装表 (file, installed, enabled, program, installed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(file) DO UPDATE SET
         installed = excluded.installed,
         enabled = excluded.enabled,
         program = excluded.program,
         installed_at = excluded.installed_at,
         updated_at = excluded.updated_at`
    )
    .run(
      文件名,
      状态.installed ? 1 : 0,
      状态.enabled ? 1 : 0,
      状态.program,
      状态.installedAt,
      Date.now()
    )
}

export function 列出技能(): 技能信息[] {
  确保技能目录()
  const 安装目录 = 技能目录()
  const 源目录 = 技能源目录()
  const 库 = 获取数据库()
  const 结果: 技能信息[] = []
  const 来源表 = 读来源表()
  const 图标表 = 读图标表()
  const 内置名 = 内置技能文件名()

  // 源目录是技能本体；安装目录里多出来的旧技能也补一份到源里，保证卸载后还能再装
  const 文件名集合 = new Set<string>()
  for (const 名 of fs.readdirSync(源目录)) if (名.endsWith('.md')) 文件名集合.add(名)
  for (const 名 of fs.readdirSync(安装目录)) {
    if (!名.endsWith('.md')) continue
    文件名集合.add(名)
    写入源副本(名)
  }

  for (const 文件名 of 文件名集合) {
    try {
      const 安装路径 = path.join(安装目录, 文件名)
      const 源路径 = path.join(源目录, 文件名)
      const 读取路径 = fs.existsSync(安装路径) ? 安装路径 : 源路径
      if (!fs.existsSync(读取路径)) continue
      const 原文 = fs.readFileSync(读取路径, 'utf-8')
      const 技能 = 解析技能(原文, 文件名)
      同步统计(技能)
      const 统计 = 库.prepare('SELECT use_count, success_count, fail_count, last_feedback FROM 技能统计表 WHERE file = ?').get(文件名) as
        | { use_count: number; success_count: number; fail_count: number; last_feedback: string }
        | undefined
      const 安装 = 读取安装状态(文件名, fs.existsSync(安装路径))
      结果.push({
        name: 技能.name,
        description: 技能.description,
        tags: 技能.tags,
        file: 文件名,
        updatedAt: 技能.updatedAt,
        useCount: 统计?.use_count ?? 0,
        successCount: 统计?.success_count ?? 0,
        failCount: 统计?.fail_count ?? 0,
        lastFeedback: 统计?.last_feedback ?? '',
        scripts: 列出技能脚本(文件名),
        resources: 列出技能资源(文件名),
        allowedTools: 技能.allowedTools,
        installed: 安装.installed,
        enabled: 安装.enabled,
        program: 安装.program,
        installedAt: 安装.installedAt,
        图标: 图标表[文件名] || undefined,
        来源: 来源表[文件名] ?? (内置名.has(文件名) ? '内置' : '本地')
      })
    } catch {
      continue
    }
  }

  结果.sort((甲, 乙) => 乙.updatedAt - 甲.updatedAt)
  return 结果
}

/** 真正挂载给模型的技能：已安装且已启动 */
export function 列出已挂载技能(): 技能信息[] {
  return 列出技能().filter((项) => 项.installed && 项.enabled)
}


/** 按文件名或技能名读取技能全文 */
export function 读取技能(标识: string): 技能详情 | null {
  确保技能目录()
  const 目录 = 技能目录()
  const 文本 = String(标识 || '').trim()
  if (!文本) return null

  const 候选文件 = 清洗文件名(文本)
  const 候选基名 = path.basename(候选文件, '.md')
  const 直接路径 = path.join(目录, 候选文件)
  if (fs.existsSync(直接路径)) {
    const 技能 = 解析技能(fs.readFileSync(直接路径, 'utf-8'), 候选文件)
    技能.scripts = 列出技能脚本(候选文件)
    技能.resources = 列出技能资源(候选文件)
    return 技能
  }

  for (const 文件名 of [...new Set([...fs.readdirSync(目录), ...fs.readdirSync(技能源目录())])]) {
    if (!文件名.endsWith('.md')) continue
    try {
      const 读取路径 = fs.existsSync(path.join(目录, 文件名)) ? path.join(目录, 文件名) : path.join(技能源目录(), 文件名)
      if (!fs.existsSync(读取路径)) continue
      const 技能 = 解析技能(fs.readFileSync(读取路径, 'utf-8'), 文件名)
      if (技能.name === 文本 || path.basename(文件名, '.md') === 文本 || path.basename(文件名, '.md') === 候选基名) {
        技能.scripts = 列出技能脚本(文件名)
        技能.resources = 列出技能资源(文件名)
        return 技能
      }
    } catch {
      // 单个技能文件损坏时跳过，不影响其它技能
      continue
    }
  }
  return null
}

/** 技能 .md 原子写：先写同目录临时文件再改名，中途失败不留半截技能文件 */
function 原子写技能文本(文件: string, 内容: string): void {
  const 临时 = `${文件}.tmp`
  fs.writeFileSync(临时, 内容, 'utf-8')
  fs.renameSync(临时, 文件)
}

export function 保存技能(输入: {
  name: string
  description: string
  tags?: string
  content: string
  file?: string
  scripts?: 技能脚本[]
  资源?: 技能资源输入[]
  allowedTools?: string[]
  编辑?: boolean
}, 选项: { 拒绝重名?: boolean } = {}): 技能详情 {
  确保技能目录()
  const 名称 = 输入.name.trim()
  if (!名称) throw new Error('技能名称不能为空')
  if (!输入.content.trim()) throw new Error('技能内容不能为空')

  const 文件名 = 清洗文件名(输入.file || 名称)
  const 目标路径 = path.join(技能目录(), 文件名)
  const 源路径 = path.join(技能源目录(), 文件名)
  const 是编辑 = 输入.编辑 === true
  if (是编辑 && !fs.existsSync(目标路径) && !fs.existsSync(源路径)) {
    throw new Error('要编辑的技能不存在')
  }
  if (选项.拒绝重名 && (fs.existsSync(目标路径) || fs.existsSync(源路径))) {
    throw new Error(`技能「${文件名}」已存在，未覆盖；请换一个文件名`)
  }
  // 编辑时保留原来的安装/启用状态，避免改一段文字就顺带启动或安装技能
  const 原状态 = 是编辑 ? 读取安装状态(文件名, fs.existsSync(目标路径)) : null
  // 编辑没有显式给依赖工具时沿用原文件的 allowed-tools，避免中文化/改写时把依赖声明丢掉
  let 依赖工具 = 输入.allowedTools
  if (依赖工具 === undefined && 是编辑) {
    const 旧路径 = fs.existsSync(目标路径) ? 目标路径 : fs.existsSync(源路径) ? 源路径 : ''
    if (旧路径) {
      try {
        依赖工具 = 解析技能(fs.readFileSync(旧路径, 'utf-8'), 文件名).allowedTools
      } catch {
        依赖工具 = undefined
      }
    }
  }
  const 技能: 技能详情 = {
    name: 名称,
    description: 输入.description.trim(),
    tags: (输入.tags ?? '').trim(),
    content: 输入.content.trim(),
    file: 文件名,
    updatedAt: Date.now(),
    scripts: 列出技能脚本(文件名),
    ...(依赖工具?.length ? { allowedTools: 依赖工具.slice(0, 20) } : {})
  }
  原子写技能文本(目标路径, 序列化技能(技能))
  保存技能脚本(文件名, 输入.scripts)
  保存技能资源(文件名, 输入.资源)
  技能.scripts = 列出技能脚本(文件名)
  技能.resources = 列出技能资源(文件名)

  // 源目录始终保留一份可再次安装的副本
  原子写技能文本(源路径, 序列化技能(技能))
  const 安装脚本 = 技能脚本目录(文件名)
  const 源脚本 = path.join(技能源目录(), `${path.basename(文件名, '.md')}.scripts`)
  fs.rmSync(源脚本, { recursive: true, force: true })
  if (fs.existsSync(安装脚本)) fs.cpSync(安装脚本, 源脚本, { recursive: true, force: true })
  const 安装资源 = 技能资源目录(文件名)
  const 源资源 = path.join(技能源目录(), `${path.basename(文件名, '.md')}.resources`)
  fs.rmSync(源资源, { recursive: true, force: true })
  if (fs.existsSync(安装资源)) fs.cpSync(安装资源, 源资源, { recursive: true, force: true })

  同步统计(技能)
  if (原状态) {
    // 未安装的技能只更新源副本，不因编辑而出现在安装目录
    if (!原状态.installed) {
      fs.rmSync(目标路径, { force: true })
      fs.rmSync(安装脚本, { recursive: true, force: true })
      fs.rmSync(安装资源, { recursive: true, force: true })
    }
    设置安装状态(文件名, 原状态)
  } else {
    设置安装状态(文件名, { installed: true, enabled: true, program: '神识', installedAt: Date.now() })
  }
  // 新建的技能默认算本地；市场安装会在调用方覆盖为「市场」
  if (!是编辑 && !读来源表()[文件名]) 记录技能来源(文件名, '本地')
  return 技能
}

const 技能正文上限 = 1000000
const 技能包上限 = 10 * 1024 * 1024
/** 解压后按实际字节复检的硬上限：声明值检查只作快速路径 */
const 技能包解压硬上限 = 100 * 1024 * 1024
const 技能包条目上限 = 500
const 技能脚本单文件上限 = 200000
const 技能脚本数量上限 = 20

/** 导入来源：市场与资源站的下载不得静默覆盖用户自己写的或内置的同名功法 */
export interface 技能导入选项 {
  来源?: 技能来源
}

function 检查覆盖(文件名: string, 选项?: 技能导入选项): void {
  const 新来源 = 选项?.来源
  if (!新来源) return
  const 旧来源 = 读来源表()[文件名]
  if (!旧来源 || 旧来源 === 新来源 || 旧来源 === '市场') return
  if (旧来源 === '内置' || 旧来源 === '本地') {
    throw new Error(`已存在同名${旧来源}功法「${文件名}」；请先在已安装里改名或删除，再安装这个下载包`)
  }
}

/** 把外部 Markdown 原文导入技能库；有 front matter 时沿用名称/描述/标签与 allowed-tools */
export function 导入技能原文(
  原文: string,
  建议文件名: string,
  脚本?: 技能脚本[],
  资源?: 技能资源输入[],
  选项?: 技能导入选项
): 技能详情 {
  const 文本 = String(原文 || '').replace(/\r\n/g, '\n').trim()
  if (!文本) throw new Error('技能原文为空')
  if (文本.length > 技能正文上限) throw new Error('技能原文超过 1MB 上限')
  if (文本.includes('\u0000')) throw new Error('技能原文包含非法字符')

  const 文件名 = 清洗文件名(建议文件名 || `导入技能-${Date.now()}`)
  检查覆盖(文件名, 选项)
  const 解析 = 解析技能(文本, 文件名)
  return 保存技能({
    name: 解析.name || path.basename(文件名, '.md'),
    description: 解析.description,
    tags: 解析.tags,
    content: 解析.content || 文本,
    file: 文件名,
    scripts: 脚本,
    资源,
    allowedTools: 解析.allowedTools
  })
}

function 加入技能脚本(脚本: 技能脚本[], 名称: string, 内容: string, 大小: number): void {
  if (脚本.length >= 技能脚本数量上限) throw new Error(`技能脚本超过 ${技能脚本数量上限} 个上限`)
  if (大小 > 技能脚本单文件上限) throw new Error(`技能脚本「${名称}」超过 200KB 上限`)
  if (!内容.trim()) throw new Error(`技能脚本「${名称}」内容为空`)
  if (内容.includes('\u0000')) throw new Error(`技能脚本「${名称}」包含非法字符`)
  const 基名 = path.basename(名称.replace(/\\/g, '/'))
  if (脚本.some((项) => 项.name.toLowerCase() === 基名.toLowerCase())) {
    throw new Error(`技能包内存在重名脚本：${基名}`)
  }
  脚本.push({ name: 基名, content: 内容.replace(/\r\n/g, '\n') })
}

/** 收集技能包里的参考资料；保留 references/xxx.md 这类相对路径，文本 400KB、二进制 2MB */
function 加入技能资源(资源: 技能资源输入[], 名称: string, 内容: string | Uint8Array, 大小: number): void {
  if (资源.length >= 200) throw new Error('技能资源超过 200 个上限')
  const 相对 = 安全资源路径(名称)
  if (资源.some((项) => 项.name.toLowerCase() === 相对.toLowerCase())) return
  if (typeof 内容 !== 'string') {
    if (大小 > 技能二进制单文件上限) throw new Error(`技能资源「${相对}」超过 2MB 上限`)
    if (内容.byteLength === 0) return
    资源.push({ name: 相对, 二进制: 内容 })
    return
  }
  if (大小 > 技能资源单文件上限) throw new Error(`技能资源「${相对}」超过 400KB 上限`)
  if (!内容.trim()) return
  if (内容.includes('\u0000')) throw new Error(`技能资源「${相对}」包含非法字符`)
  资源.push({ name: 相对, content: 内容.replace(/\r\n/g, '\n') })
}

function 规范包内路径(原名: string): string {
  const 名 = String(原名 || '').replace(/\\/g, '/').replace(/^\.\/+/, '')
  if (名.startsWith('/') || /^[a-zA-Z]:/.test(名)) throw new Error('压缩包内含绝对路径')
  const 段 = 名.split('/').filter((项) => 项 && 项 !== '.')
  if (段.some((项) => 项 === '..')) throw new Error('压缩包内含越界路径')
  return 段.join('/')
}

function 包内压缩大小(项: unknown): number {
  const 内部 = 项 as { _data?: { uncompressedSize?: number } }
  const 值 = 内部?._data?.uncompressedSize
  return Number.isFinite(值) ? Number(值) : 0
}

/**
 * 包内可能有多个 SKILL.md（示例、子技能或文档目录）。
 * 不直接报错：优先取层级最浅、且目录名与包名一致的那一个，其余当普通文件忽略。
 */
function 选择主技能文件<T>(候选: T[], 包名提示: string, 取路径: (项: T) => string): T {
  const 包名根 = String(包名提示 || '')
    .replace(/\.(zip|md)$/i, '')
    .split(/[\\/]/)
    .pop()!
    .toLowerCase()
  const 层级 = (项: T): number => 取路径(项).split('/').length
  const 父目录名 = (项: T): string => {
    const 值 = 取路径(项)
    const 位置 = 值.lastIndexOf('/')
    return 位置 > 0 ? 值.slice(0, 位置).split('/').pop()!.toLowerCase() : ''
  }
  return [...候选].sort((甲, 乙) => {
    const 深浅 = 层级(甲) - 层级(乙)
    if (深浅) return 深浅
    const 命中甲 = Boolean(包名根) && 父目录名(甲) === 包名根
    const 命中乙 = Boolean(包名根) && 父目录名(乙) === 包名根
    if (命中甲 !== 命中乙) return 命中甲 ? -1 : 1
    return 取路径(甲).length - 取路径(乙).length || 取路径(甲).localeCompare(取路径(乙))
  })[0]
}

/** 从 zip 二进制导入技能包；包内需包含 SKILL.md */
export async function 导入技能压缩包(
  名称: string,
  数据: ArrayBuffer | Uint8Array,
  选项?: 技能导入选项
): Promise<技能详情> {
  if (!数据) throw new Error('压缩包内容为空')
  const 缓冲 = Buffer.isBuffer(数据)
    ? 数据
    : 数据 instanceof ArrayBuffer
      ? Buffer.from(new Uint8Array(数据))
      : Buffer.from(数据)
  if (缓冲.byteLength === 0) throw new Error('压缩包内容为空')
  if (缓冲.byteLength > 技能包上限) throw new Error('压缩包超过 10MB 上限')

  const JSZip = (await import('jszip')).default
  let 压缩包: Awaited<ReturnType<typeof JSZip.loadAsync>>
  try {
    压缩包 = await JSZip.loadAsync(缓冲)
  } catch {
    throw new Error('压缩包无法读取，可能已损坏或不是 zip 格式')
  }

  const 文件项: Array<{ 路径: string; 读文本: () => Promise<string>; 读二进制: () => Promise<Uint8Array>; 大小: number }> = []
  let 解压总大小 = 0
  let 解压实际累计 = 0
  /** 解压后按实际字节复检：声明值只作快速路径，防声明值撒谎的 zip bomb */
  const 复检解压 = (数据: Uint8Array, 声明: number, 名称: string): void => {
    解压实际累计 += 数据.byteLength
    if (解压实际累计 > 技能包解压硬上限) throw new Error('压缩包解压后累计超过 100MB 上限')
    if (数据.byteLength > 技能包解压硬上限) throw new Error(`压缩包条目「${名称}」解压后超过 100MB 上限`)
    if (声明 > 0 && 数据.byteLength > 声明 * 2 + 65536) throw new Error(`压缩包条目「${名称}」实际大小与声明不符`)
  }
  const 复检文本 = async (读: () => Promise<string>, 声明: number, 名称: string): Promise<string> => {
    const 文本 = await 读()
    复检解压(Buffer.from(文本, 'utf-8'), 声明, 名称)
    return 文本
  }
  const 复检二进制 = async (读: () => Promise<Uint8Array>, 声明: number, 名称: string): Promise<Uint8Array> => {
    const 数据 = await 读()
    复检解压(数据, 声明, 名称)
    return 数据
  }
  let 条目数 = 0
  for (const [原始名, 项] of Object.entries(压缩包.files)) {
    if (项.dir) continue
    条目数 += 1
    if (条目数 > 技能包条目上限) throw new Error(`压缩包内条目超过 ${技能包条目上限} 条上限`)
    const 路径 = 规范包内路径(原始名)
    if (!路径) continue
    const 段 = 路径.split('/')
    if (段.includes('__MACOSX') || 段[段.length - 1].startsWith('._')) continue
    const 大小 = 包内压缩大小(项)
    解压总大小 += 大小
    if (解压总大小 > 技能包上限) throw new Error('压缩包解压后超过 10MB 上限')
    文件项.push({ 路径, 读文本: () => 项.async('string'), 读二进制: () => 项.async('uint8array'), 大小 })
  }

  const 技能候选 = 文件项.filter(
    (项) =>
      path.posix.basename(项.路径).toLowerCase() === 'skill.md' &&
      !项.路径.split('/').some((段) => 段.toLowerCase() === 'node_modules')
  )
  if (技能候选.length === 0) throw new Error('压缩包内未找到 SKILL.md')
  const 技能项 = 选择主技能文件(技能候选, 名称, (项) => 项.路径)
  const 技能路径 = 技能项.路径
  const 根 = 技能路径.includes('/') ? 技能路径.slice(0, 技能路径.lastIndexOf('/')) : ''
  const 包名 = 根 ? path.posix.basename(根) : String(名称 || '导入技能.zip').replace(/\.zip$/i, '')

  const 技能原文 = await 复检文本(技能项.读文本, 技能项.大小, 技能路径)
  const 原文 = 技能原文.replace(/\r\n/g, '\n').trim()
  if (!原文) throw new Error('SKILL.md 内容为空')
  if (原文.length > 技能正文上限) throw new Error('SKILL.md 超过 1MB 上限')

  const 脚本: 技能脚本[] = []
  const 资源: 技能资源输入[] = []
  for (const 项 of 文件项) {
    if (项.路径 === 技能路径) continue
    const 相对根 = 根 ? (项.路径.startsWith(`${根}/`) ? 项.路径.slice(根.length + 1) : '') : 项.路径
    if (!相对根) continue
    const 段 = 相对根.split('/')
    if (段.some((项) => 项.toLowerCase() === 'node_modules')) continue
    const 基名 = 段[段.length - 1]
    if (/\.(js|cjs|ps1)$/i.test(基名)) {
      if (!(段.length === 1 || 段[0].toLowerCase() === 'scripts')) continue
      const 脚本正文 = await 复检文本(项.读文本, 项.大小, 相对根)
      加入技能脚本(脚本, 相对根, 脚本正文, Buffer.byteLength(脚本正文, 'utf-8'))
      continue
    }
    // references/、assets/ 等资源原样保留（含图片等二进制），否则 SKILL.md 里的引用会指向不存在的文件
    if (基名.toLowerCase() === 'skill.md') continue
    if (技能二进制类型.test(基名)) {
      const 二进制数据 = await 复检二进制(项.读二进制, 项.大小, 相对根)
      加入技能资源(资源, 相对根, 二进制数据, 二进制数据.byteLength)
      continue
    }
    if (!技能资源类型.test(基名)) continue
    const 资源正文 = await 复检文本(项.读文本, 项.大小, 相对根)
    加入技能资源(资源, 相对根, 资源正文, Buffer.byteLength(资源正文, 'utf-8'))
  }

  return 导入技能原文(原文, `${包名}.md`, 脚本, 资源, 选项)
}

interface 文件夹文件 {
  相对: string
  绝对: string
  大小: number
}

function 收集技能文件夹(根: string): 文件夹文件[] {
  const 结果: 文件夹文件[] = []
  const 走 = (目录: string, 前缀: string, 深度: number): void => {
    if (深度 > 8) return
    let 项组: fs.Dirent[]
    try {
      项组 = fs.readdirSync(目录, { withFileTypes: true })
    } catch {
      throw new Error(`无法读取文件夹：${目录}`)
    }
    for (const 项 of 项组) {
      const 名 = 项.name
      if (!名 || 名.startsWith('.') || 名 === 'node_modules' || 名 === '__MACOSX') continue
      const 绝对 = path.join(目录, 名)
      let 信息: fs.Stats
      try {
        信息 = fs.lstatSync(绝对)
      } catch {
        continue
      }
      if (信息.isSymbolicLink()) continue
      const 相对 = 前缀 ? `${前缀}/${名}` : 名
      if (信息.isDirectory()) {
        走(绝对, 相对, 深度 + 1)
        continue
      }
      if (!信息.isFile()) continue
      if (名.toLowerCase() !== 'skill.md' && !/\.(js|cjs|ps1)$/i.test(名) && !技能资源类型.test(名) && !技能二进制类型.test(名)) continue
      结果.push({ 相对, 绝对, 大小: 信息.size })
      if (结果.length > 5000) throw new Error('文件夹内技能文件过多')
    }
  }
  走(根, '', 0)
  return 结果
}

/** 从本地文件夹导入技能包；文件夹内需包含 SKILL.md */
export function 导入技能文件夹(来源路径: string): 技能详情 {
  const 路径 = String(来源路径 || '').trim()
  if (!路径) throw new Error('没有选择技能文件夹')
  let 信息: fs.Stats
  try {
    信息 = fs.statSync(路径)
  } catch {
    throw new Error(`技能文件夹不存在：${路径}`)
  }
  if (!信息.isDirectory()) throw new Error('选择的路径不是文件夹')

  const 文件列表 = 收集技能文件夹(路径)
  const 技能候选 = 文件列表.filter(
    (项) =>
      path.basename(项.相对).toLowerCase() === 'skill.md' &&
      !项.相对.split('/').some((段) => 段.toLowerCase() === 'node_modules')
  )
  if (技能候选.length === 0) throw new Error('文件夹内未找到 SKILL.md')
  const 技能项 = 选择主技能文件(技能候选, path.basename(路径), (项) => 项.相对)
  if (技能项.大小 > 技能正文上限) throw new Error('SKILL.md 超过 1MB 上限')
  const 目录段 = 技能项.相对.split('/').slice(0, -1)
  const 根相对 = 目录段.join('/')
  const 包根 = 根相对 ? path.join(路径, ...目录段) : 路径
  const 包名 = 根相对 ? path.basename(包根) : path.basename(路径)

  const 原文 = fs.readFileSync(技能项.绝对, 'utf-8').replace(/\r\n/g, '\n').trim()
  if (!原文) throw new Error('SKILL.md 内容为空')
  if (原文.length > 技能正文上限) throw new Error('SKILL.md 超过 1MB 上限')

  const 脚本: 技能脚本[] = []
  const 资源: 技能资源输入[] = []
  let 总计 = 技能项.大小
  for (const 项 of 文件列表) {
    if (项.相对 === 技能项.相对) continue
    const 相对根 = 根相对 ? (项.相对.startsWith(`${根相对}/`) ? 项.相对.slice(根相对.length + 1) : '') : 项.相对
    if (!相对根) continue
    const 段 = 相对根.split('/')
    if (段.some((项) => 项.toLowerCase() === 'node_modules')) continue
    const 基名 = 段[段.length - 1]
    const 是脚本 = /\.(js|cjs|ps1)$/i.test(基名)
    const 是二进制 = !是脚本 && 技能二进制类型.test(基名)
    if (!是脚本 && !是二进制 && (!技能资源类型.test(基名) || 基名.toLowerCase() === 'skill.md')) continue
    总计 += 项.大小
    if (总计 > 技能包上限) throw new Error('文件夹内技能包超过 10MB 上限')
    if (是脚本) {
      if (!(段.length === 1 || 段[0].toLowerCase() === 'scripts')) continue
      加入技能脚本(脚本, 相对根, fs.readFileSync(项.绝对, 'utf-8'), 项.大小)
    } else {
      加入技能资源(资源, 相对根, 是二进制 ? fs.readFileSync(项.绝对) : fs.readFileSync(项.绝对, 'utf-8'), 项.大小)
    }
  }

  return 导入技能原文(原文, `${包名}.md`, 脚本, 资源)
}

/** 导入本地技能：支持 .md、.zip 或包含 SKILL.md 的文件夹 */
export async function 导入技能路径(来源路径: string): Promise<技能详情> {
  const 路径 = String(来源路径 || '').trim()
  if (!路径) throw new Error('没有选择技能文件')
  let 信息: fs.Stats
  try {
    信息 = fs.statSync(路径)
  } catch {
    throw new Error(`技能文件不存在：${路径}`)
  }
  if (信息.isDirectory()) return 导入技能文件夹(路径)
  if (!信息.isFile()) throw new Error('选择的路径不是文件或文件夹')
  if (/\.zip$/i.test(路径)) {
    if (信息.size > 技能包上限) throw new Error('压缩包超过 10MB 上限')
    return 导入技能压缩包(path.basename(路径), fs.readFileSync(路径))
  }
  if (!/\.md$/i.test(路径)) throw new Error('只能导入 .md、.zip 文件或技能文件夹')
  if (信息.size > 技能正文上限) throw new Error('技能文件超过 1MB 上限')
  return 导入技能原文(fs.readFileSync(路径, 'utf-8'), path.basename(路径))
}

/** 从本地 .md 文件导入技能；只接受 .md，单文件最大 1MB */
export function 导入技能文件(来源路径: string): 技能详情 {
  const 路径 = String(来源路径 || '').trim()
  if (!路径) throw new Error('没有选择技能文件')
  if (!/\.md$/i.test(路径)) throw new Error('只能导入 .md 技能文件')
  let 信息: fs.Stats
  try {
    信息 = fs.statSync(路径)
  } catch {
    throw new Error(`技能文件不存在：${路径}`)
  }
  if (!信息.isFile()) throw new Error('选择的路径不是文件')
  if (信息.size > 技能正文上限) throw new Error('技能文件超过 1MB 上限')
  const 原文 = fs.readFileSync(路径, 'utf-8')
  return 导入技能原文(原文, path.basename(路径))
}

function 规范文件名(文件名: string): string {
  const 安全 = path.basename(String(文件名 || ''))
  if (!安全.endsWith('.md')) throw new Error('只能操作 .md 技能文件')
  return 安全
}

/** 安装技能：把源目录里的技能复制到安装目录，绑定到神识并启动挂载 */
export function 安装技能(文件名: string): 技能信息 {
  const 安全 = 规范文件名(文件名)
  const 源路径 = path.join(技能源目录(), 安全)
  if (!fs.existsSync(源路径)) throw new Error(`技能源文件不存在：${安全}`)
  复制技能包(安全, 安全)
  同步统计(解析技能(fs.readFileSync(源路径, 'utf-8'), 安全))
  设置安装状态(安全, { installed: true, enabled: true, program: '神识', installedAt: Date.now() })
  const 项 = 列出技能().find((技能) => 技能.file === 安全)
  if (!项) throw new Error('安装后读取技能失败')
  return 项
}

/** 启动/停用：只切换是否挂载给模型，不动文件 */
export function 设置技能启用(文件名: string, 启用: boolean): 技能信息 {
  const 安全 = 规范文件名(文件名)
  const 项 = 列出技能().find((技能) => 技能.file === 安全)
  if (!项) throw new Error(`技能不存在：${安全}`)
  if (!项.installed) throw new Error('技能尚未安装，不能启动')
  设置安装状态(安全, {
    installed: true,
    enabled: 启用,
    program: 项.program || '神识',
    installedAt: 项.installedAt || Date.now()
  })
  return 列出技能().find((技能) => 技能.file === 安全)!
}

/** 卸载技能：删除安装文件、脚本和挂载状态；源目录保留，可再次安装 */
export function 卸载技能(文件名: string): void {
  const 安全 = 规范文件名(文件名)
  const 安装路径 = path.join(技能目录(), 安全)
  if (fs.existsSync(安装路径)) fs.unlinkSync(安装路径)
  fs.rmSync(技能脚本目录(安全), { recursive: true, force: true })
  fs.rmSync(技能资源目录(安全), { recursive: true, force: true })
  设置安装状态(安全, { installed: false, enabled: false, program: '', installedAt: 0 })
}

/** 彻底删除技能：连同源目录副本、安装文件、脚本、统计一起删除，右键菜单调用 */
export function 删除技能(文件名: string): void {
  const 安全 = 规范文件名(文件名)
  const 安装路径 = path.join(技能目录(), 安全)
  const 源路径 = path.join(技能源目录(), 安全)
  if (fs.existsSync(安装路径)) fs.unlinkSync(安装路径)
  if (fs.existsSync(源路径)) fs.unlinkSync(源路径)
  try {
    fs.rmSync(技能脚本目录(安全), { recursive: true, force: true })
  } catch {
    // 脚本目录删除失败不影响技能文件删除
  }
  try {
    fs.rmSync(path.join(技能源目录(), `${path.basename(安全, '.md')}.scripts`), { recursive: true, force: true })
  } catch {
    // 源脚本目录删除失败不影响技能文件删除
  }
  try {
    fs.rmSync(技能资源目录(安全), { recursive: true, force: true })
    fs.rmSync(path.join(技能源目录(), `${path.basename(安全, '.md')}.resources`), { recursive: true, force: true })
  } catch {
    // 资源目录删除失败不影响技能文件删除
  }
  获取数据库().prepare('DELETE FROM 技能统计表 WHERE file = ?').run(安全)
  获取数据库().prepare('DELETE FROM 技能安装表 WHERE file = ?').run(安全)
  const 表 = 读来源表()
  if (表[安全]) {
    delete 表[安全]
    写来源表(表)
  }
  const 图标表 = 读图标表()
  if (图标表[安全]) {
    delete 图标表[安全]
    写图标表(图标表)
  }
}

export function 记录技能使用(文件名: string): void {
  获取数据库()
    .prepare('UPDATE 技能统计表 SET use_count = use_count + 1 WHERE file = ?')
    .run(path.basename(文件名))
}

/**
 * 本轮载入技能后，按最终结果回写成败计数。
 * 成功 → success_count+1；失败 → fail_count+1；同时记录一句反馈供复盘定位。
 */
export function 记录技能结果(文件名: string, 成功: boolean, 反馈 = ''): void {
  const 基础 = path.basename(文件名)
  const 文本 = 反馈.trim().slice(0, 200)
  获取数据库()
    .prepare(
      `UPDATE 技能统计表
       SET ${成功 ? 'success_count' : 'fail_count'} = ${成功 ? 'success_count' : 'fail_count'} + 1,
           last_feedback = ?
       WHERE file = ?`
    )
    .run(文本, 基础)
}

/** 注入系统提示词的技能索引：只收录已安装且已启动的技能 */
export function 技能索引(): string {
  const 列表 = 列出已挂载技能()
  if (列表.length === 0) return '（当前没有已启动的技能）'
  const 场景名 = new Set(场景技能包.map((技能) => 技能.名称))
  // 场景技能固定排在前面：本地引擎只截取前 10 行时，不会因为用户装得多而消失。
  const 排序 = [...列表].sort(
    (甲, 乙) => Number(场景名.has(乙.name)) - Number(场景名.has(甲.name))
  )
  // 市场来的描述可能带换行或列表符号，压成一行，避免把技能索引顶成多条指令
  const 压一行 = (值: string): string => String(值 || '').replace(/\s+/g, ' ').trim()
  return 排序
    .map((技能) => {
      const 脚本说明 = 技能.scripts?.length ? `（含 ${技能.scripts.length} 个配套脚本，运行由行为规则沙箱确认）` : ''
      return `- ${压一行(技能.name)}：${压一行(技能.description) || '无描述'}（标签：${压一行(技能.tags) || '无'}）${脚本说明}`
    })
    .join('\n')
}

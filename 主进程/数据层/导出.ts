import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow } from 'electron'
import { 列出会话 } from './会话仓库'
import { 列出消息 } from './消息仓库'
import { 数据目录, 数据库文件列表, 落盘全部数据库 } from './数据库'
import type { 导出格式, 消息 } from '../../共享/类型'

function 补零(值: number): string {
  return String(值).padStart(2, '0')
}

function 时间文本(时间: number): string {
  const 日期 = new Date(时间)
  return `${日期.getFullYear()}-${补零(日期.getMonth() + 1)}-${补零(日期.getDate())} ${补零(日期.getHours())}:${补零(日期.getMinutes())}`
}

function 文件时间戳(): string {
  const 日期 = new Date()
  return `${日期.getFullYear()}${补零(日期.getMonth() + 1)}${补零(日期.getDate())}-${补零(日期.getHours())}${补零(日期.getMinutes())}${补零(日期.getSeconds())}`
}

/** 去掉 Windows 文件名非法字符 */
function 清洗文件名(名称: string): string {
  const 结果 = String(名称 || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\.+$/g, '')
    .trim()
    .slice(0, 80)
  return 结果 || '未命名对话'
}

/** 把一条会话渲染成 Markdown */
function 会话转Markdown(标题: string, 消息列表: 消息[]): string {
  const 行: string[] = [`# ${标题}`, '', `> 导出时间：${时间文本(Date.now())}`, '']
  for (const 消息 of 消息列表) {
    const 时刻 = 时间文本(消息.createdAt)
    if (消息.role === 'user') {
      行.push(`## 我 · ${时刻}`, '', 消息.content.trim(), '')
    } else if (消息.role === 'assistant') {
      if (消息.content.trim()) 行.push(`## 神识 · ${时刻}`, '', 消息.content.trim(), '')
      if (消息.toolCalls && 消息.toolCalls.length > 0) {
        for (const 调用 of 消息.toolCalls) {
          行.push(`- 调用工具 \`${调用.name}\`：\`${调用.arguments.slice(0, 500)}\``)
        }
        行.push('')
      }
    } else if (消息.role === 'tool') {
      const 结果 = 消息.content.replace(/```/g, '``\u200b`').slice(0, 2000)
      行.push(`<details><summary>工具结果 · ${消息.toolName || '工具'}</summary>`, '', '```text', 结果, '```', '', '</details>', '')
    }
  }
  return 行.join('\n')
}

function 写入文件(路径: string, 内容: string): void {
  fs.mkdirSync(path.dirname(路径), { recursive: true })
  fs.writeFileSync(路径, 内容, 'utf-8')
}

/** 去掉 Markdown 标记，供 Word / PDF 排版时当作纯文本使用 */
function 去标记(文本: string): string {
  return 文本
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[(.*?)\]\((.*?)\)/g, '$1（$2）')
}

/** 生成 Word：按标题层级、代码块和普通段落排版 */
async function 生成Word(文本: string): Promise<Buffer> {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = require('docx') as typeof import('docx')
  const 子项: Array<import('docx').Paragraph> = []
  let 代码中 = false
  for (const 行 of 文本.split('\n')) {
    if (行.trim().startsWith('```')) {
      代码中 = !代码中
      continue
    }
    if (代码中) {
      子项.push(
        new Paragraph({
          children: [new TextRun({ text: 行 || ' ', font: 'Consolas', size: 18 })],
          spacing: { after: 0 },
          shading: { fill: 'F3F5F9' }
        })
      )
      continue
    }
    const 标题 = 行.match(/^(#{1,3})\s+(.*)$/)
    if (标题) {
      const 级别 = 标题[1].length === 1 ? HeadingLevel.HEADING_1 : 标题[1].length === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3
      子项.push(new Paragraph({ text: 去标记(标题[2]), heading: 级别, spacing: { before: 220, after: 100 } }))
      continue
    }
    if (!行.trim()) {
      子项.push(new Paragraph({ text: '', spacing: { after: 40 } }))
      continue
    }
    const 列表 = 行.match(/^\s*[-*]\s+(.*)$/)
    子项.push(
      new Paragraph({
        children: [new TextRun({ text: 去标记(列表 ? `• ${列表[1]}` : 行), font: 'Microsoft YaHei', size: 21 })],
        spacing: { after: 80, line: 300 },
        alignment: AlignmentType.LEFT,
        indent: 列表 ? { left: 360 } : undefined
      })
    )
  }
  const 文档 = new Document({
    creator: '神识',
    title: '神识 对话导出',
    sections: [{ properties: {}, children: 子项 }]
  })
  return Packer.toBuffer(文档)
}

function 转义HTML(文本: string): string {
  return 文本
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 用隐藏窗口把纯文本渲染成 PDF（保留换行与代码等宽，A4 分页） */
async function 生成PDF(文本: string): Promise<Buffer> {
  const 页面 = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" />
  <style>
    @page { size: A4; margin: 18mm 16mm; }
    body { font-family: "Microsoft YaHei", "Segoe UI", sans-serif; font-size: 11.5pt; line-height: 1.75; color: #1b1f2a; }
    pre { white-space: pre-wrap; word-break: break-word; font-family: Consolas, "Microsoft YaHei", monospace; font-size: 10pt; line-height: 1.6; margin: 0; }
  </style></head><body><pre>${转义HTML(文本)}</pre></body></html>`
  const 窗口 = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: { sandbox: true, javascript: false, contextIsolation: true }
  })
  // 不再把全文塞进 data URL：超长对话会超过 Chromium 的 URL 长度限制，导出空白或直接失败
  const 临时目录 = fs.mkdtempSync(path.join(app.getPath('temp'), 'xiaom-pdf-'))
  const 页面文件 = path.join(临时目录, '导出.html')
  try {
    fs.writeFileSync(页面文件, 页面, 'utf-8')
    await 窗口.loadFile(页面文件)
    return await 窗口.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.7, bottom: 0.7, left: 0.65, right: 0.65 }
    })
  } finally {
    窗口.destroy()
    try {
      fs.rmSync(临时目录, { recursive: true, force: true })
    } catch {
      // 临时目录清理失败不影响已生成的 PDF
    }
  }
}

/** 按目标格式写出内容：md 直接写，docx 走 docx 库，pdf 走隐藏窗口打印 */
async function 写出格式(目标文件: string, 文本: string, 格式: 导出格式): Promise<string> {
  if (格式 === 'md') {
    写入文件(目标文件, 文本)
    return 目标文件
  }
  fs.mkdirSync(path.dirname(目标文件), { recursive: true })
  if (格式 === 'docx') {
    fs.writeFileSync(目标文件, await 生成Word(文本))
    return 目标文件
  }
  fs.writeFileSync(目标文件, await 生成PDF(文本))
  return 目标文件
}

/** 导出单个会话，返回实际写入的路径 */
export async function 导出会话(会话id: string, 目标文件: string, 格式: 导出格式 = 'md'): Promise<string> {
  const 会话 = 列出会话().find((项) => 项.id === 会话id)
  if (!会话) throw new Error('会话不存在')
  const 内容 = 会话转Markdown(会话.title, 列出消息(会话id))
  return 写出格式(目标文件, 内容, 格式)
}

/** 导出全部会话到一个文件，返回实际写入的路径 */
export async function 导出全部会话(目标文件: string, 格式: 导出格式 = 'md'): Promise<string> {
  const 会话列表 = 列出会话()
  const 段: string[] = [`# 神识 全部对话导出`, '', `> 导出时间：${时间文本(Date.now())}，共 ${会话列表.length} 个对话`, '']
  for (const 会话 of 会话列表) {
    段.push('---', '', 会话转Markdown(会话.title, 列出消息(会话.id)), '')
  }
  return 写出格式(目标文件, 段.join('\n'), 格式)
}

/** 自动备份的固定落点：放在系统用户数据目录，避免覆盖安装或清理安装目录时被一起删掉 */
export function 自动备份目录(): string {
  return path.join(app.getPath('userData'), '自动备份')
}

/** 备份数据库、技能、进化日志与提示词到目标目录，返回备份目录 */
export function 备份数据(目标根目录: string, 前缀 = '神识备份'): string {
  const 源 = 数据目录()
  // WAL 模式下最新事务还在 -wal 文件里，直接复制主库会丢数据；先把每个库都落盘并截断
  let 检查点: Array<{ busy?: number; log?: number; checkpointed?: number }>
  try {
    检查点 = 落盘全部数据库()
  } catch (错误) {
    throw new Error(`备份前无法完成 WAL 落盘：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
  if (检查点.some((项) => Number(项.busy ?? 0) !== 0)) {
    throw new Error('数据库仍在被其他操作占用，请先等待生成结束或退出神识 后再备份')
  }

  const 备份目录 = path.join(目标根目录, `${前缀}-${文件时间戳()}`)
  fs.mkdirSync(备份目录, { recursive: true })

  const 数据库项目 = 数据库文件列表().flatMap((项) => [
    { 源: 项.路径, 名: 项.名称 },
    { 源: `${项.路径}-wal`, 名: `${项.名称}-wal` },
    { 源: `${项.路径}-shm`, 名: `${项.名称}-shm` }
  ])

  const 项目: Array<{ 源: string; 名: string }> = [
    ...数据库项目,
    { 源: path.join(源, '技能'), 名: '技能' },
    { 源: path.join(源, '技能库'), 名: '技能库' },
    { 源: path.join(源, '专家个性'), 名: '专家个性' },
    { 源: path.join(源, '插件'), 名: '插件' },
    { 源: path.join(源, '进化日志'), 名: '进化日志' },
    { 源: path.join(源, '崩溃日志'), 名: '崩溃日志' },
    { 源: path.join(源, '自改造'), 名: '自改造' },
    { 源: path.join(源, '系统提示核心.md'), 名: '系统提示核心.md' },
    { 源: path.join(源, '提示词补丁.md'), 名: '提示词补丁.md' },
    { 源: path.join(源, '提示词补丁待审核.md'), 名: '提示词补丁待审核.md' },
    { 源: path.join(源, '版本.json'), 名: '版本.json' }
  ]

  for (const 项 of 项目) {
    if (!fs.existsSync(项.源)) continue
    const 目标 = path.join(备份目录, 项.名)
    if (fs.statSync(项.源).isDirectory()) {
      fs.cpSync(项.源, 目标, { recursive: true })
    } else {
      fs.copyFileSync(项.源, 目标)
    }
  }

  const 说明 = [
    '神识 数据备份',
    '',
    `备份时间：${时间文本(Date.now())}`,
    `来源目录：${源}`,
    `应用版本：${app.getVersion()}`,
    '',
    '数据库：小M.db（主库）、对话.db、记忆.db、设置.db、密钥.db（分类库）。',
    '恢复方式：在神识 设置 → 诊断 → 数据与迁移里点「从备份恢复」，选择本目录即可。',
    ''
  ].join('\n')
  写入文件(path.join(备份目录, '备份说明.txt'), 说明)
  return 备份目录
}

/**
 * 每天首次启动自动备份一次；同一自然日已有时直接跳过。
 * 自动备份单独放一个前缀，保留最近若干份，不碰用户手动备份。
 */
export function 自动备份数据(目标根目录 = 自动备份目录(), 保留份数 = 7): string | null {
  fs.mkdirSync(目标根目录, { recursive: true })
  const 日期 = new Date()
  const 今日前缀 = `自动备份-${日期.getFullYear()}${补零(日期.getMonth() + 1)}${补零(日期.getDate())}-`
  const 已有今日 = fs
    .readdirSync(目标根目录)
    .some((项) => 项.startsWith(今日前缀) && fs.statSync(path.join(目标根目录, 项)).isDirectory())
  if (已有今日) return null

  const 目录 = 备份数据(目标根目录, '自动备份')
  const 全部 = fs
    .readdirSync(目标根目录)
    .filter((项) => 项.startsWith('自动备份-') && fs.statSync(path.join(目标根目录, 项)).isDirectory())
    .sort()
  for (const 旧 of 全部.slice(0, Math.max(0, 全部.length - Math.max(1, 保留份数)))) {
    try {
      fs.rmSync(path.join(目标根目录, 旧), { recursive: true, force: true })
    } catch {
      // 清理旧备份失败不影响本次备份；下次启动会再尝试
    }
  }
  return 目录
}

/** 生成默认导出文件名 */
export function 默认导出文件名(前缀: string, 格式: 导出格式 = 'md'): string {
  const 后缀 = 格式 === 'docx' ? 'docx' : 格式 === 'pdf' ? 'pdf' : 'md'
  return `${清洗文件名(前缀)}-${文件时间戳()}.${后缀}`
}

import fs from 'node:fs'
import path from 'node:path'
import iconv from 'iconv-lite'
import { 取能力, 取能力模块 } from '../内核/能力'

import { 解析受限路径, 规范化路径 } from '../工具/安全'
import type { 编码文件条目, 编码工作区概览, 编码文件内容, 编码保存结果, 编码搜索命中, 编码移动结果, 编码删除结果 } from '../../共享/类型'
import { 安全门槛启用 } from '../../共享/安全门槛'

const 版本库 = 取能力模块<typeof import('../数据层/版本库')>('数据层.版本库', '编码')
const { 记录文件版本 } = 版本库

// 设置能力经内核派发，调用方 '编码'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '编码')

const 最大读取字节 = 3 * 1024 * 1024
const 最大写入字节 = 5 * 1024 * 1024
const 最多条目 = 4000
const 最大搜索文件字节 = 1024 * 1024
const 最大搜索深度 = 8
const 最多扫描文件 = 5000
const 最多扫描字节 = 20 * 1024 * 1024

const 忽略目录 = new Set([
  '.git',
  '.svn',
  '.hg',
  'node_modules',
  'dist',
  'dist-main',
  'dist-renderer',
  '发布包',
  '.skills',
  '__pycache__',
  '.venv',
  'venv',
  '.next',
  '.cache',
  'coverage'
])

function 根目录(覆盖?: string): string {
  const 指定 = String(覆盖 ?? '').trim()
  if (指定) {
    if (!fs.existsSync(指定)) throw new Error('指定的编码工作区目录不存在')
    if (!fs.statSync(指定).isDirectory()) throw new Error('指定的编码工作区路径不是文件夹')
    return 规范化路径(指定)
  }
  const 设置 = 读取设置()
  const 根 = String(设置.编码工作区目录 ?? '').trim()
  if (!根) return ''
  if (!fs.existsSync(根)) throw new Error('编码工作区目录不存在，请重新选择')
  if (!fs.statSync(根).isDirectory()) throw new Error('编码工作区路径不是文件夹，请重新选择')
  return 规范化路径(根)
}

function 根名称(根: string): string {
  return path.basename(根) || 根
}

function 相对显示(根: string, 绝对: string): string {
  const 相对 = path.relative(根, 绝对).replace(/\\/g, '/')
  return 相对 || '.'
}

function 显示大小(字节: number): string {
  if (字节 < 1024) return `${字节} B`
  if (字节 < 1024 * 1024) return `${(字节 / 1024).toFixed(1)} KB`
  return `${(字节 / 1024 / 1024).toFixed(2)} MB`
}

function 解码文本(缓冲: Buffer): { 文本: string; 编码: string; 可编辑: boolean } {
  const utf8 = 缓冲.toString('utf-8')
  if (!utf8.includes('\uFFFD')) return { 文本: utf8, 编码: 'UTF-8', 可编辑: true }
  try {
    const gb = iconv.decode(缓冲, 'gb18030')
    if (gb && !gb.includes('\uFFFD')) return { 文本: gb, 编码: 'GB18030', 可编辑: true }
  } catch {
    // 运行环境不支持 gb18030 时按未知编码处理
  }
  return { 文本: utf8, 编码: '未知编码', 可编辑: false }
}

/** 按文件打开时识别出的编码写回，避免中文变成乱码 */
function 编码写回(目标: string, 内容: string, 编码: string): void {
  if (编码 === 'UTF-8') {
    fs.writeFileSync(目标, 内容, 'utf8')
    return
  }
  if (编码 === 'GB18030') {
    const 数据 = iconv.encode(内容, 'gb18030')
    if (iconv.decode(数据, 'gb18030') !== 内容) {
      throw new Error('内容包含 GB18030 无法表示的字符，本次未写入')
    }
    fs.writeFileSync(目标, 数据)
    return
  }
  throw new Error(`该文件编码为 ${编码}，暂不支持写回`)
}

function 列目录绝对(根: string, 目录: string): 编码文件条目[] {
  const 结果: 编码文件条目[] = []
  for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
    if (结果.length >= 最多条目) break
    if (项.isSymbolicLink()) continue
    if (项.isDirectory() && 忽略目录.has(项.name)) continue
    if (!项.isDirectory() && !项.isFile()) continue
    const 绝对 = path.join(目录, 项.name)
    let 信息: fs.Stats
    try {
      信息 = fs.statSync(绝对)
    } catch {
      continue
    }
    结果.push({
      名称: 项.name,
      相对路径: 相对显示(根, 绝对),
      类型: 项.isDirectory() ? '目录' : '文件',
      大小: 项.isDirectory() ? 0 : 信息.size,
      修改时间: 信息.mtimeMs
    })
  }
  结果.sort((甲, 乙) => {
    if (甲.类型 !== 乙.类型) return 甲.类型 === '目录' ? -1 : 1
    return 甲.名称.localeCompare(乙.名称, 'zh-CN')
  })
  return 结果
}

export function 读取编码概览(根覆盖?: string): 编码工作区概览 {
  const 设置 = 读取设置()
  const 原始根 = String(根覆盖 ?? 设置.编码工作区目录 ?? '').trim()
  if (!原始根) {
    return { 根目录: '', 名称: '', 已选择: false, 条目: [], 提示: '尚未选择编码工作区，请选择一个本地文件夹' }
  }
  try {
    const 根 = 根目录(根覆盖)
    return {
      根目录: 根,
      名称: 根名称(根),
      已选择: true,
      条目: 列目录绝对(根, 根),
      提示: ''
    }
  } catch (错误) {
    return {
      根目录: 原始根,
      名称: path.basename(原始根) || 原始根,
      已选择: false,
      条目: [],
      提示: 错误 instanceof Error ? 错误.message : '编码工作区不可用'
    }
  }
}

export function 列出编码目录(相对路径: string, 根覆盖?: string): 编码文件条目[] {
  const 根 = 根目录(根覆盖)
  const 目标 = 解析受限路径(相对路径 || '.', 根)
  if (!fs.existsSync(目标)) throw new Error('目录不存在')
  if (!fs.statSync(目标).isDirectory()) throw new Error('目标不是文件夹')
  return 列目录绝对(根, 目标)
}

export function 读取编码文件(相对路径: string, 根覆盖?: string): 编码文件内容 {
  const 根 = 根目录(根覆盖)
  const 目标 = 解析受限路径(相对路径, 根)
  if (!fs.existsSync(目标)) throw new Error('文件不存在')
  const 信息 = fs.statSync(目标)
  if (信息.isDirectory()) throw new Error('目标是文件夹，不能按文件打开')
  if (信息.size > 最大读取字节) {
    throw new Error(`文件过大（${显示大小(信息.size)}），编码工作区最多读取 ${显示大小(最大读取字节)}`)
  }
  const 缓冲 = fs.readFileSync(目标)
  if (缓冲.includes(0)) throw new Error('这是二进制文件，编码工作区只支持文本编辑')
  const 解码 = 解码文本(缓冲)
  return {
    相对路径: 相对显示(根, 目标),
    名称: path.basename(目标),
    内容: 解码.文本,
    编码: 解码.编码,
    大小: 信息.size,
    修改时间: 信息.mtimeMs,
    可编辑: 解码.可编辑
  }
}

export function 保存编码文件(相对路径: string, 内容: string, 修订: number, 根覆盖?: string): 编码保存结果 {
  const 根 = 根目录(根覆盖)
  const 目标 = 解析受限路径(相对路径, 根)
  if (!fs.existsSync(目标)) throw new Error('文件已不存在，请刷新文件树')
  const 信息 = fs.statSync(目标)
  if (信息.isDirectory()) throw new Error('目标是文件夹，不能保存为文件')
  if (Math.abs(信息.mtimeMs - Number(修订)) > 1) {
    throw new Error('文件已被其他程序修改，请重新打开后再编辑')
  }
  if (Buffer.byteLength(内容, 'utf8') > 最大写入字节) {
    throw new Error(`保存内容超过 ${显示大小(最大写入字节)}，本次未写入`)
  }
  const 当前 = 读取编码文件(相对路径, 根覆盖)
  if (!当前.可编辑) throw new Error(`该文件编码为 ${当前.编码}，编码工作区暂不支持写回，以免破坏原编码`)
  const 写前内容 = fs.readFileSync(目标)
  编码写回(目标, 内容, 当前.编码)
  记录文件版本({ 绝对路径: 目标, 操作: '写', 前内容: 写前内容 })
  const 新信息 = fs.statSync(目标)
  return { 相对路径: 相对显示(根, 目标), 大小: 新信息.size, 修改时间: 新信息.mtimeMs }
}

export function 新建编码文件(相对路径: string, 内容: string, 根覆盖?: string): 编码保存结果 {
  const 根 = 根目录(根覆盖)
  const 目标 = 解析受限路径(相对路径, 根)
  if (目标 === 根) throw new Error('文件名不能为空')
  if (fs.existsSync(目标)) throw new Error('同名文件或文件夹已存在')
  if (Buffer.byteLength(内容, 'utf8') > 最大写入字节) {
    throw new Error(`新文件内容超过 ${显示大小(最大写入字节)}，本次未创建`)
  }
  fs.mkdirSync(path.dirname(目标), { recursive: true })
  fs.writeFileSync(目标, 内容, 'utf8')
  记录文件版本({ 绝对路径: 目标, 操作: '写', 前内容: Buffer.alloc(0) })
  const 信息 = fs.statSync(目标)
  return { 相对路径: 相对显示(根, 目标), 大小: 信息.size, 修改时间: 信息.mtimeMs }
}

/** 禁止通过文件移动/删除直接操作仓库元数据目录；按解析后的相对路径判断，避免 ../ 绕过 */
function 检查受保护路径(相对路径: string): void {
  if (!安全门槛启用) return
  const 首段 = 相对路径.replace(/\\/g, '/').split('/')[0]
  if (['.git', '.svn', '.hg', '.skills'].includes(首段)) {
    throw new Error(`不允许移动或删除受保护目录 ${首段} 里的内容`)
  }
}

function 检查预期修改时间(信息: fs.Stats, 修订: number | undefined, 相对路径: string): void {
  if (!Number.isFinite(Number(修订))) return
  if (Math.abs(信息.mtimeMs - Number(修订)) > 1) {
    throw new Error(`${相对路径} 已被其他程序修改，请刷新文件树后再操作`)
  }
}

/** 移动或重命名编码工作区里的单个文件；不覆盖已存在目标 */
export function 移动编码文件(原路径: string, 新路径: string, 修订?: number, 根覆盖?: string): 编码移动结果 {
  const 根 = 根目录(根覆盖)
  const 源文本 = String(原路径 ?? '').trim()
  const 标文本 = String(新路径 ?? '').trim()
  if (!源文本 || !标文本) throw new Error('原路径和新路径都不能为空')
  const 源 = 解析受限路径(源文本, 根)
  const 目标 = 解析受限路径(标文本, 根)
  检查受保护路径(相对显示(根, 源))
  检查受保护路径(相对显示(根, 目标))
  if (源 === 根) throw new Error('不能移动编码工作区根目录')
  if (目标 === 根) throw new Error('新路径不能是编码工作区根目录')
  if (!fs.existsSync(源)) throw new Error('原文件已不存在，请刷新文件树')
  const 源信息 = fs.lstatSync(源)
  if (源信息.isSymbolicLink()) throw new Error('不支持移动符号链接')
  if (!源信息.isFile()) throw new Error('当前只支持移动单个文件，不支持移动文件夹')
  检查预期修改时间(源信息, 修订, 原路径)
  if (fs.existsSync(目标)) throw new Error('目标路径已存在，移动不会覆盖已有文件')
  const 目标父 = path.dirname(目标)
  if (!fs.existsSync(目标父) || !fs.statSync(目标父).isDirectory()) {
    throw new Error('目标所在文件夹不存在或不是文件夹，请先创建文件夹')
  }
  记录文件版本({ 绝对路径: 源, 操作: '删除' })
  fs.renameSync(源, 目标)
  记录文件版本({ 绝对路径: 目标, 操作: '写', 前内容: Buffer.alloc(0) })
  const 信息 = fs.statSync(目标)
  return { 原路径: 源文本.replace(/\\/g, '/'), 相对路径: 相对显示(根, 目标), 大小: 信息.size, 修改时间: 信息.mtimeMs }
}

/** 删除编码工作区里的单个文件；不递归删除文件夹 */
export function 删除编码文件(相对路径: string, 修订?: number, 根覆盖?: string): 编码删除结果 {
  const 根 = 根目录(根覆盖)
  const 文本 = String(相对路径 ?? '').trim()
  if (!文本) throw new Error('文件路径不能为空')
  const 目标 = 解析受限路径(文本, 根)
  检查受保护路径(相对显示(根, 目标))
  if (目标 === 根) throw new Error('不能删除编码工作区根目录')
  if (!fs.existsSync(目标)) throw new Error('文件已不存在，请刷新文件树')
  const 信息 = fs.lstatSync(目标)
  if (信息.isSymbolicLink()) throw new Error('不支持删除符号链接')
  if (!信息.isFile()) throw new Error('当前只支持删除单个文件，不支持删除文件夹')
  检查预期修改时间(信息, 修订, 相对路径)
  记录文件版本({ 绝对路径: 目标, 操作: '删除' })
  fs.unlinkSync(目标)
  return { 相对路径: 相对显示(根, 目标), 大小: 信息.size }
}

/** 按文本内容搜索编码工作区，返回文件、行号和命中行片段。 */
export function 搜索编码文件(关键词: string, 相对路径 = '', 上限 = 50, 根覆盖?: string): 编码搜索命中[] {
  const 词 = String(关键词 ?? '').trim()
  if (!词) throw new Error('搜索关键词不能为空')
  const 根 = 根目录(根覆盖)
  const 起点 = 解析受限路径(相对路径 || '.', 根)
  if (!fs.existsSync(起点)) throw new Error('搜索目录不存在')
  if (!fs.statSync(起点).isDirectory()) throw new Error('搜索范围必须是文件夹')

  const 条数上限 = Math.max(1, Math.min(200, Math.floor(Number(上限) || 50)))
  const 小写词 = 词.toLowerCase()
  const 结果: 编码搜索命中[] = []
  let 扫描文件 = 0
  let 扫描字节 = 0
  const 队列: Array<{ 路径: string; 深度: number }> = [{ 路径: 起点, 深度: 0 }]

  while (队列.length > 0 && 结果.length < 条数上限) {
    const 当前 = 队列.shift()
    if (!当前) break
    let 条目: fs.Dirent[]
    try {
      条目 = fs.readdirSync(当前.路径, { withFileTypes: true })
    } catch {
      continue
    }

    for (const 项 of 条目) {
      if (结果.length >= 条数上限 || 扫描文件 >= 最多扫描文件 || 扫描字节 >= 最多扫描字节) break
      if (项.isSymbolicLink()) continue
      const 绝对 = path.join(当前.路径, 项.name)
      if (项.isDirectory()) {
        if (忽略目录.has(项.name) || 当前.深度 >= 最大搜索深度) continue
        队列.push({ 路径: 绝对, 深度: 当前.深度 + 1 })
        continue
      }
      if (!项.isFile()) continue

      let 信息: fs.Stats
      try {
        信息 = fs.statSync(绝对)
      } catch {
        continue
      }
      if (信息.size > 最大搜索文件字节) continue
      扫描文件 += 1
      扫描字节 += 信息.size

      let 缓冲: Buffer
      try {
        缓冲 = fs.readFileSync(绝对)
      } catch {
        continue
      }
      if (缓冲.includes(0)) continue
      const 解码 = 解码文本(缓冲)

      const 行数组 = 解码.文本.split(/\r?\n/)
      for (let 序号 = 0; 序号 < 行数组.length; 序号 += 1) {
        const 原文 = 行数组[序号]
        const 索引 = 原文.toLowerCase().indexOf(小写词)
        if (索引 < 0) continue
        const 左 = Math.max(0, 索引 - 70)
        const 右 = Math.min(原文.length, 索引 + 词.length + 90)
        const 片段 = `${左 > 0 ? '…' : ''}${原文.slice(左, 右).trim()}${右 < 原文.length ? '…' : ''}`
        结果.push({
          相对路径: 相对显示(根, 绝对),
          名称: 项.name,
          行号: 序号 + 1,
          内容: 片段 || 原文.trim()
        })
        if (结果.length >= 条数上限) break
      }
    }
  }

  return 结果
}

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { exec } from 'node:child_process'
import { app } from 'electron'
import { 数据目录 } from '../基础/路径'
import { 取能力 } from '../内核/能力'
import { 本地时间戳 } from '../基础/本地日期'
import { 广播, 频道 } from '../基础/事件总线'
import {
  准备隔离改造,
  校验并收拢,
  注册隔离改造,
  取隔离改造,
  取隔离改造按版本,
  结束隔离改造,
  放弃隔离改造
} from './隔离改造'
import type { 应用设置, 改造版本, 自改造状态 } from '../../共享/类型'

// 设置能力经内核派发，调用方 '自改造'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '自改造')

const 保存设置 = 取能力<typeof import('../数据层/设置仓库').保存设置>('数据层.保存设置', '自改造')

interface 清单文件 {
  路径: string
  大小: number
  哈希: string
}

interface 版本清单 {
  id: string
  createdAt: number
  reason: string
  status: 改造版本['status']
  files: 清单文件[]
  addedFiles: string[]
  message: string
  /** 内容寻址（sha256 去重 + 硬链接）或旧版的整文件复制 */
  存储?: 改造版本['存储']
  完整性?: 改造版本['完整性']
  差异?: 改造版本['差异']
}

/** 造改进度统一从这里推给界面：进度面板读的是同一个事件通道 */
function 发进度(类型: '开始' | '进度' | '完成' | '失败', 消息: string, 进度?: number, 阶段?: string): void {
  广播(频道.进化, { type: 类型, message: 消息, at: Date.now(), 进度, 阶段 })
}

/** 当前会话正在进行的改造版本；应用重启后丢失，但磁盘上的版本仍可回滚 */
const 活动版本 = new Map<string, string>()

/** 默认禁止触碰的目录/文件，避免把依赖、构建产物、安装包或数据库写坏 */
const 受保护目录 = new Set([
  'node_modules',
  'dist-main',
  'dist-renderer',
  '发布包',
  '测试数据',
  '测试工作区',
  '技能模板',
  '资源',
  '.git',
  '.skills',
  '数据',
  'output',
  'build',
  'release'
])

const 受保护文件 = new Set(['小M.db', '小M.db-wal', '小M.db-shm', 'package-lock.json'])

function 是源码根(目录: string): boolean {
  try {
    return (
      fs.existsSync(path.join(目录, '主进程')) &&
      fs.existsSync(path.join(目录, '渲染进程')) &&
      fs.existsSync(path.join(目录, 'package.json'))
    )
  } catch {
    return false
  }
}

/**
 * 安装包运行时 app.getAppPath() 指向 resources/app.asar，源码不在里面。
 * 从安装位置向上最多 6 层找「同时含 主进程、渲染进程、package.json」的目录：
 * 开发机上的 发布包\神念 通常向上 3~4 层正好是源码根；找不到就返回空，仍按安装包状态提示手填。
 */
function 探测源码根(): string {
  const 基 = app.getAppPath()
  if (!基.includes('app.asar')) return ''
  let 当前 = path.dirname(基)
  for (let 层 = 0; 层 < 6; 层 += 1) {
    if (是源码根(当前)) return 当前
    const 上级 = path.dirname(当前)
    if (!上级 || 上级 === 当前) break
    当前 = 上级
  }
  return ''
}

export function 源码根目录(设置: 应用设置 = 读取设置()): string {
  const 手填 = String(设置.selfModifySourceDir || '').trim()
  if (手填) return path.resolve(手填)
  const 探测 = 探测源码根()
  return path.resolve(探测 || app.getAppPath())
}

/** 返回不可用原因；可用时返回空字符串 */
export function 源码不可用原因(设置: 应用设置 = 读取设置()): string {
  if (!设置.工具权限.自我改造) return '「自我改造源码」能力已关闭'
  const 根 = 源码根目录(设置)
  if (根.includes('app.asar')) return '当前是安装包运行状态，源码在 app.asar 内不可写；请从源码目录启动或把源码目录指向可写副本'
  try {
    if (!fs.statSync(根).isDirectory()) return `源码目录不是文件夹：${根}`
    fs.accessSync(根, fs.constants.R_OK | fs.constants.W_OK)
  } catch (错误) {
    return `源码目录不可读写：${根}（${错误 instanceof Error ? 错误.message : String(错误)}）`
  }
  return ''
}

export function 允许路径列表(设置: 应用设置 = 读取设置()): string[] {
  return String(设置.selfModifyAllowedPaths || '')
    .split(/\r?\n/)
    .map((行) => 行.trim().replace(/\\/g, '/').replace(/^\.\//, ''))
    .filter((行) => 行 && !path.isAbsolute(行) && !行.split('/').includes('..'))
    .slice(0, 200)
}

function 相对路径安全(相对: string): boolean {
  const 文本 = String(相对 || '').replace(/\\/g, '/').replace(/^\.\//, '')
  if (!文本 || 文本.startsWith('/') || /^[a-zA-Z]:/.test(文本)) return false
  const 段 = 文本.split('/')
  if (段.some((项) => !项 || 项 === '..' || 项 === '.')) return false
  // Windows 禁止：ADS 冒号、通配符、尾部空格/点、控制字符、保留设备名
  if (/[<>:"|?*\u0000-\u001f]/.test(文本)) return false
  if (段.some((项) => /[. ]$/.test(项))) return false
  if (段.some((项) => /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i.test(项))) return false
  return true
}

function 受保护(相对: string): boolean {
  const 段 = 相对.replace(/\\/g, '/').split('/')
  if (段.some((项) => 受保护目录.has(项))) return true
  return 受保护文件.has(段[段.length - 1] || '')
}

/** 路径是否在用户配置的白名单内，并且不在内置保护名单内 */
export function 路径允许(相对: string, 设置: 应用设置 = 读取设置()): boolean {
  if (!相对路径安全(相对)) return false
  const 统一 = 相对.replace(/\\/g, '/').replace(/^\.\//, '')
  if (受保护(统一)) return false
  const 白名单 = 允许路径列表(设置)
  return 白名单.some((规则) => {
    const 清理规则 = 规则.replace(/\/+$/, '')
    return 统一 === 清理规则 || 统一.startsWith(`${清理规则}/`)
  })
}

function 在目录内(目标: string, 根: string): boolean {
  const 相对 = path.relative(根, 目标).replace(/\\/g, '/')
  return !相对.startsWith('../') && 相对 !== '..' && !path.isAbsolute(相对)
}

/**
 * 真正写源码前的路径闸门：白名单之外还要挡住符号链接/联接点越界。
 * 只检查文本路径不够——源码目录里可能存在指向系统文件的链接，写入会跟到链接目标。
 */
export function 安全源码写入路径(相对: string, 设置: 应用设置 = 读取设置()): string {
  if (!路径允许(相对, 设置)) throw new Error(`${相对} 不在自我改造允许路径内`)
  const 根 = 源码根目录(设置)
  const 目标 = path.resolve(根, 相对)
  if (!在目录内(目标, 根)) throw new Error(`${相对} 越出源码根目录`)
  const 根真实 = fs.realpathSync(根)
  let 祖先 = 目标
  while (!fs.existsSync(祖先)) {
    const 上级 = path.dirname(祖先)
    if (上级 === 祖先) break
    祖先 = 上级
  }
  const 祖先真实 = fs.realpathSync(祖先)
  if (!在目录内(祖先真实, 根真实)) throw new Error(`${相对} 的真实路径越出源码根目录`)
  if (fs.existsSync(目标)) {
    const 信息 = fs.lstatSync(目标)
    if (信息.isSymbolicLink()) throw new Error(`${相对} 是符号链接，拒绝写入`)
    if (!信息.isFile()) throw new Error(`${相对} 不是普通文件`)
  }
  return 目标
}

function 收集文件(根: string, 设置: 应用设置): string[] {
  const 结果: string[] = []
  let 总字节 = 0
  const 上限文件 = 2000
  const 上限字节 = 120 * 1024 * 1024

  const 加入 = (绝对: string): void => {
    const 相对 = path.relative(根, 绝对).replace(/\\/g, '/')
    if (!路径允许(相对, 设置)) return
    const 信息 = fs.lstatSync(绝对)
    if (!信息.isFile() || 信息.isSymbolicLink()) return
    if (信息.size > 10 * 1024 * 1024) return
    if (结果.length >= 上限文件 || 总字节 + 信息.size > 上限字节) return
    结果.push(相对)
    总字节 += 信息.size
  }

  const 遍历 = (绝对: string, 深度: number): void => {
    if (深度 > 20) return
    let 信息: fs.Stats
    try {
      信息 = fs.lstatSync(绝对)
    } catch {
      return
    }
    if (信息.isSymbolicLink()) return
    if (信息.isFile()) {
      加入(绝对)
      return
    }
    if (!信息.isDirectory()) return

    let 条目: fs.Dirent[]
    try {
      条目 = fs.readdirSync(绝对, { withFileTypes: true })
    } catch {
      return
    }
    for (const 项 of 条目) {
      if (项.isSymbolicLink()) continue
      if (项.isDirectory() && 受保护目录.has(项.name)) continue
      if (项.isFile() && 受保护文件.has(项.name)) continue
      const 子 = path.join(绝对, 项.name)
      if (项.isDirectory()) 遍历(子, 深度 + 1)
      else if (项.isFile()) 加入(子)
    }
  }

  for (const 规则 of 允许路径列表(设置)) {
    const 绝对 = path.resolve(根, 规则)
    if (!绝对.startsWith(根 + path.sep) && 绝对 !== 根) continue
    if (绝对 === 根) {
      遍历(根, 0)
    } else {
      遍历(绝对, 0)
    }
    if (结果.length >= 上限文件) break
  }

  return Array.from(new Set(结果)).sort()
}

export function 版本目录(): string {
  const 目录 = path.join(数据目录(), '自改造', '版本')
  fs.mkdirSync(目录, { recursive: true })
  return 目录
}

function 版本路径(id: string): string {
  if (!/^[0-9]{8}-[0-9]{6}-[a-f0-9]{6}$/.test(String(id || ''))) throw new Error('版本 id 非法')
  return path.join(版本目录(), id)
}

/** 内容寻址库：同一份内容只存一份，版本目录里只放硬链接，快照既去重也可校验 */
export function 内容目录(): string {
  const 目录 = path.join(数据目录(), '自改造', '内容')
  fs.mkdirSync(目录, { recursive: true })
  return 目录
}

function 内容路径(哈希: string): string {
  return path.join(内容目录(), 哈希.slice(0, 2), 哈希)
}

/** 写内容库：已存在且大小一致就复用；先写临时文件再改名，避免半截内容 */
function 保存内容(字节: Buffer, 哈希: string): string {
  const 目标 = 内容路径(哈希)
  fs.mkdirSync(path.dirname(目标), { recursive: true })
  if (fs.existsSync(目标)) {
    try {
      if (fs.statSync(目标).size === 字节.length) return 目标
    } catch {
      // 读不到就重写
    }
  }
  const 临时 = `${目标}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  fs.writeFileSync(临时, 字节)
  fs.renameSync(临时, 目标)
  return 目标
}

/** 读内容库并重算 sha256，发现被篡改就不用于回滚 */
function 内容完好(哈希: string): boolean {
  try {
    const 字节 = fs.readFileSync(内容路径(哈希))
    return crypto.createHash('sha256').update(字节).digest('hex') === 哈希
  } catch {
    return false
  }
}

/** 清理内容库里没有任何版本引用的孤儿内容，避免长期堆积 */
export function 清理孤儿内容(): { 删除: number; 保留: number } {
  const 引用 = new Set<string>()
  // 直接枚举版本目录而不是列出改造版本：后者会跳过清单损坏的版本，
  // 那些版本引用的内容会被当成孤儿误删
  let 有清单损坏 = false
  for (const 名 of fs.readdirSync(版本目录())) {
    try {
      if (!fs.statSync(path.join(版本目录(), 名)).isDirectory()) continue
      for (const 项 of 读清单(名).files) 引用.add(项.哈希)
    } catch {
      // 清单读不出来：无法确认哪些内容被引用，保守保留全部内容
      有清单损坏 = true
      break
    }
  }
  const 文件列表 = (目录: string): string[] => {
    const 结果: string[] = []
    for (const 名 of fs.readdirSync(目录, { withFileTypes: true })) {
      if (名.isDirectory()) 结果.push(...文件列表(path.join(目录, 名.name)))
      else if (名.isFile()) 结果.push(path.join(目录, 名.name))
    }
    return 结果
  }
  if (有清单损坏) return { 删除: 0, 保留: 文件列表(内容目录()).length }
  let 删除 = 0
  let 保留 = 0
  for (const 文件 of 文件列表(内容目录())) {
    const 哈希 = path.basename(文件)
    if (引用.has(哈希) || 内容完好(哈希) === false) {
      保留 += 1
      continue
    }
    try {
      fs.unlinkSync(文件)
      删除 += 1
    } catch {
      保留 += 1
    }
  }
  return { 删除, 保留 }
}

/** 快照落盘：优先硬链接到内容库（零拷贝 + 自动去重），失败再复制 */
function 落快照(目标: string, 字节: Buffer, 哈希: string): void {
  fs.mkdirSync(path.dirname(目标), { recursive: true })
  const 内容 = 保存内容(字节, 哈希)
  try {
    if (fs.existsSync(目标)) fs.unlinkSync(目标)
    fs.linkSync(内容, 目标)
  } catch {
    fs.copyFileSync(内容, 目标)
  }
}

/** 原子写：先写同目录临时文件再改名，回滚中途断电也不会留下半截源码 */
function 原子写入(目标: string, 字节: Buffer): void {
  fs.mkdirSync(path.dirname(目标), { recursive: true })
  const 临时 = `${目标}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  fs.writeFileSync(临时, 字节)
  fs.renameSync(临时, 目标)
}

/** 与上一版快照做逐行对比，给界面一个“这一版改了多少”的真实数字 */
function 计算差异(当前: 版本清单, 上一版: 版本清单 | null, 快照根: string): 改造版本['差异'] {
  if (!上一版) return { 文件: 当前.files.length, 新增行: 0, 删除行: 0 }
  const 上一快照 = path.join(版本路径(上一版.id), '文件')
  let 文件 = 0
  let 新增行 = 0
  let 删除行 = 0
  for (const 项 of 当前.files) {
    let 新文本 = ''
    try {
      新文本 = fs.readFileSync(path.join(快照根, 项.路径), 'utf-8')
    } catch {
      continue
    }
    let 旧文本 = ''
    try {
      旧文本 = fs.readFileSync(path.join(上一快照, 项.路径), 'utf-8')
    } catch {
      旧文本 = ''
    }
    if (新文本 === 旧文本) continue
    文件 += 1
    const 新行 = 新文本.split(/\r?\n/)
    const 旧行 = 旧文本.split(/\r?\n/)
    const 较短 = Math.min(新行.length, 旧行.length)
    for (let i = 0; i < 较短; i += 1) {
      if (新行[i] !== 旧行[i]) {
        新增行 += 1
        删除行 += 1
      }
    }
    if (新行.length > 较短) 新增行 += 新行.length - 较短
    if (旧行.length > 较短) 删除行 += 旧行.length - 较短
  }
  return { 文件, 新增行, 删除行 }
}

function 读清单(id: string): 版本清单 {
  const 文件 = path.join(版本路径(id), '清单.json')
  if (!fs.existsSync(文件)) throw new Error(`版本不存在或清单丢失：${id}`)
  return JSON.parse(fs.readFileSync(文件, 'utf-8')) as 版本清单
}

function 写清单(清单: 版本清单): void {
  const 目录 = 版本路径(清单.id)
  fs.mkdirSync(目录, { recursive: true })
  原子写入(path.join(目录, '清单.json'), Buffer.from(JSON.stringify(清单, null, 2), 'utf-8'))
}

function 转版本(清单: 版本清单): 改造版本 {
  return {
    id: 清单.id,
    createdAt: 清单.createdAt,
    reason: 清单.reason,
    status: 清单.status,
    files: 清单.files.map((项) => 项.路径),
    addedFiles: 清单.addedFiles,
    message: 清单.message,
    存储: 清单.存储 || '整文件',
    完整性: 清单.完整性 || (清单.存储 === '内容寻址' ? '已校验' : '待校验'),
    差异: 清单.差异
  }
}

function 清理旧版本(设置: 应用设置): void {
  const 全部 = 列出改造版本()
  const 上限 = Math.max(1, Math.min(50, 设置.selfModifyMaxVersions || 10))
  let 删除了 = 0
  for (const 版本 of 全部.slice(上限)) {
    try {
      fs.rmSync(版本路径(版本.id), { recursive: true, force: true })
      删除了 += 1
    } catch {
      // 清理失败不影响新版本创建
    }
  }
  if (删除了 > 0) {
    try {
      清理孤儿内容()
    } catch {
      // 孤儿清理失败不影响新版本创建
    }
  }
}

export function 创建改造版本(原因: string): 改造版本 {
  const 设置 = 读取设置()
  if (!设置.工具权限.自我改造) throw new Error('「自我改造源码」能力已关闭，不能创建源码快照')
  const 不可用 = 源码不可用原因(设置)
  if (不可用) throw new Error(不可用)

  const 根 = 源码根目录(设置)
  const 文件 = 收集文件(根, 设置)
  if (文件.length === 0) throw new Error('白名单内没有可快照的源码文件，请检查自我改造允许路径')

  发进度('开始', `准备快照：${文件.length} 个文件`, 0, '快照')
  const id = `${本地时间戳()}-${crypto.randomBytes(3).toString('hex')}`
  const 目录 = 版本路径(id)
  const 快照根 = path.join(目录, '文件')
  fs.mkdirSync(快照根, { recursive: true })

  const 清单文件: 清单文件[] = []
  let 已处理 = 0
  for (const 相对 of 文件) {
    const 源 = path.join(根, 相对)
    const 字节 = fs.readFileSync(源)
    const 哈希 = crypto.createHash('sha256').update(字节).digest('hex')
    落快照(path.join(快照根, 相对), 字节, 哈希)
    清单文件.push({ 路径: 相对, 大小: 字节.length, 哈希 })
    已处理 += 1
    if (已处理 % 50 === 0 || 已处理 === 文件.length) {
      发进度('进度', `已写入 ${已处理}/${文件.length} 个文件`, Math.round((已处理 / 文件.length) * 90), '快照')
    }
  }

  const 清单: 版本清单 = {
    id,
    createdAt: Date.now(),
    reason: String(原因 || 'AI 自我改造').trim().slice(0, 300),
    status: '待验证',
    files: 清单文件,
    addedFiles: [],
    message: '',
    存储: '内容寻址',
    完整性: '已校验'
  }
  try {
    const 上一版 = 列出改造版本()[0] || null
    if (上一版) 清单.差异 = 计算差异(清单, 读清单(上一版.id), 快照根)
  } catch {
    // 差异只是展示信息，算不出来不影响快照
  }
  写清单(清单)
  清理旧版本(设置)
  发进度('完成', `快照 ${id} 完成：${清单文件.length} 个文件，内容寻址去重`, 100, '快照')
  return 转版本(清单)
}

export function 开始改造(会话id: string, 原因: string): 改造版本 {
  const 版本 = 创建改造版本(原因)
  活动版本.set(会话id, 版本.id)
  发进度('进度', '正在准备隔离改造副本，本次改造不会直接写源码根', 50, '快照')
  try {
    const 设置 = 读取设置()
    const 准备 = 准备隔离改造({ 源码根: 源码根目录(设置), 副本目录: path.join(数据目录(), '自改造副本', 版本.id) })
    注册隔离改造({ 会话id, 版本id: 版本.id, 副本: 准备.副本, 基线: 准备.基线 })
    发进度('完成', `隔离副本就绪：${准备.复制文件数} 个文件，依赖 ${准备.依赖链接}`, 100, '快照')
  } catch (错误) {
    活动版本.delete(会话id)
    throw new Error(`隔离副本创建失败，本次改造没有开始：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
  return 版本
}

export function 取活动版本(会话id: string): string {
  return 活动版本.get(会话id) || ''
}

export function 结束改造(会话id: string): void {
  const 隔离 = 取隔离改造(会话id)
  if (隔离) {
    放弃隔离改造(隔离.副本)
    结束隔离改造(会话id)
  }
  活动版本.delete(会话id)
}

/** 记录 AI 在本次改造中新创建的文件，回滚时删除它们 */
export function 记录新增文件(会话id: string, 相对: string): void {
  const id = 取活动版本(会话id)
  if (!id) return
  const 清单 = 读清单(id)
  const 统一 = 相对.replace(/\\/g, '/').replace(/^\.\//, '')
  if (清单.files.some((项) => 项.路径 === 统一)) return
  if (!清单.addedFiles.includes(统一)) {
    清单.addedFiles.push(统一)
    写清单(清单)
  }
}

export function 列出改造版本(): 改造版本[] {
  const 目录 = 版本目录()
  const 结果: 改造版本[] = []
  for (const 名 of fs.readdirSync(目录)) {
    try {
      if (!fs.statSync(path.join(目录, 名)).isDirectory()) continue
      const 清单 = 读清单(名)
      结果.push(转版本(清单))
    } catch {
      continue
    }
  }
  return 结果.sort((甲, 乙) => 乙.createdAt - 甲.createdAt)
}

export function 自改造状态(会话id = ''): 自改造状态 {
  const 设置 = 读取设置()
  const 原因 = 源码不可用原因(设置)
  return {
    enabled: 设置.工具权限.自我改造,
    sourceDir: 源码根目录(设置),
    available: !原因,
    activeVersion: 会话id ? 取活动版本(会话id) : '',
    evolutionVersion: 设置.evolutionVersion,
    versions: 列出改造版本(),
    unavailableReason: 原因
  }
}

export function 回滚改造版本(id: string, 原因 = '手动回滚'): { ok: boolean; message: string } {
  const 隔离 = 取隔离改造按版本(id)
  if (隔离) {
    // 副本还没收拢：源码根根本没被写过，直接丢副本即可
    放弃隔离改造(隔离.副本)
    结束隔离改造(隔离.会话id)
    活动版本.delete(隔离.会话id)
    发进度('完成', '已放弃隔离副本，源码根没有被改动', 100, '回滚')
    return { ok: true, message: '已放弃隔离副本，源码根没有被改动' }
  }
  const 设置 = 读取设置()
  const 不可用 = 源码不可用原因(设置)
  if (不可用) return { ok: false, message: `无法回滚：${不可用}` }

  const 清单 = 读清单(id)
  const 快照根 = path.join(版本路径(id), '文件')
  let 恢复 = 0
  let 删除 = 0
  const 失败: string[] = []

  // 回滚前先把当前源码按版本机制留一版「回滚前快照」：万一回滚结果不对，还能再滚回来
  try {
    创建改造版本('回滚前快照')
    发进度('进度', '已留存回滚前快照', 5, '回滚')
  } catch (错误) {
    // 快照失败不阻断回滚本身
    发进度('进度', `回滚前快照失败（不影响回滚）：${错误 instanceof Error ? 错误.message : String(错误)}`, 5, '回滚')
  }
  if (!fs.existsSync(path.join(版本路径(id), '清单.json'))) {
    // 快照创建时的旧版本清理可能把目标版本挤出保留范围，此时回滚会缺快照文件
    return { ok: false, message: '回滚前快照把目标版本挤出了保留范围，请先调整自我改造版本保留数再回滚' }
  }

  发进度('开始', `回滚到 ${id}：先校验 ${清单.files.length} 个快照文件`, 0, '回滚')

  for (const 项 of 清单.files) {
    if (!路径允许(项.路径, 设置)) {
      失败.push(`${项.路径}（当前白名单不允许）`)
      continue
    }
    const 源 = path.join(快照根, 项.路径)
    let 目标 = ''
    try {
      目标 = 安全源码写入路径(项.路径, 设置)
      if (!fs.existsSync(源)) throw new Error('快照文件缺失')
      const 字节 = fs.readFileSync(源)
      // 先重算哈希：快照被篡改就拒绝写回，避免把坏内容覆盖进源码
      const 实际 = crypto.createHash('sha256').update(字节).digest('hex')
      if (实际 !== 项.哈希) throw new Error('快照内容与清单哈希不一致，已跳过')
      原子写入(目标, 字节)
      恢复 += 1
    } catch (错误) {
      失败.push(`${项.路径}（${错误 instanceof Error ? 错误.message : String(错误)}）`)
    }
    if ((恢复 + 失败.length) % 50 === 0) {
      发进度('进度', `已恢复 ${恢复}/${清单.files.length} 个文件`, Math.round(((恢复 + 失败.length) / 清单.files.length) * 80), '回滚')
    }
  }

  for (const 相对 of 清单.addedFiles) {
    if (!路径允许(相对, 设置)) {
      失败.push(`${相对}（新增文件不在白名单，未删除）`)
      continue
    }
    const 目标 = (() => {
      try {
        return 安全源码写入路径(相对, 设置)
      } catch (错误) {
        失败.push(`${相对}（${错误 instanceof Error ? 错误.message : String(错误)}）`)
        return ''
      }
    })()
    if (!目标) continue
    try {
      if (fs.existsSync(目标)) {
        fs.unlinkSync(目标)
        删除 += 1
      }
    } catch (错误) {
      失败.push(`${相对}（${错误 instanceof Error ? 错误.message : String(错误)}）`)
    }
  }

  const 成功 = 失败.length === 0
  清单.status = 成功 ? '已回滚' : '验证失败'
  清单.完整性 = 成功 ? '已校验' : '损坏'
  清单.message = `${原因}：恢复 ${恢复} 个文件，删除 ${删除} 个新增文件${失败.length ? `，失败 ${失败.length} 项` : ''}\n${失败.join('\n')}`
  写清单(清单)
  for (const [会话, 版本] of 活动版本) {
    if (版本 === id) 活动版本.delete(会话)
  }
  发进度(成功 ? '完成' : '失败', 成功 ? `回滚完成：恢复 ${恢复} 个文件` : `回滚部分失败：${失败.length} 项`, 100, '回滚')
  return { ok: 成功, message: 清单.message }
}

/** 校验版本完整性：逐文件重算 sha256，不通过就标记损坏，回滚前会再校验一次 */
export function 校验完整性(id: string): { ok: boolean; message: string } {
  const 清单 = 读清单(id)
  const 快照根 = path.join(版本路径(id), '文件')
  const 坏: string[] = []
  let 通过 = 0
  for (const 项 of 清单.files) {
    try {
      const 字节 = fs.readFileSync(path.join(快照根, 项.路径))
      if (crypto.createHash('sha256').update(字节).digest('hex') !== 项.哈希) 坏.push(项.路径)
      else 通过 += 1
    } catch {
      坏.push(项.路径)
    }
  }
  清单.完整性 = 坏.length === 0 ? '已校验' : '损坏'
  写清单(清单)
  return {
    ok: 坏.length === 0,
    message: 坏.length === 0 ? `${通过} 个快照文件哈希全部通过` : `${坏.length} 个快照文件校验失败：${坏.slice(0, 5).join('、')}`
  }
}

function 运行命令(命令: string, 工作目录: string, 超时: number): Promise<{ code: number; 输出: string }> {
  return new Promise((resolve) => {
    exec(
      命令,
      { cwd: 工作目录, timeout: 超时, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (错误, 标准输出, 标准错误) => {
        const 输出 = `${标准输出 || ''}${标准错误 || ''}`.trim()
        const 代码 =
          错误 && typeof (错误 as NodeJS.ErrnoException & { code?: number }).code === 'number'
            ? Number((错误 as NodeJS.ErrnoException & { code?: number }).code)
            : 错误
              ? 1
              : 0
        resolve({ code: 代码, 输出 })
      }
    )
  })
}

/** 隔离副本里的三门槛：类型检查 → 完整构建 → 自动测试 */
async function 跑隔离门槛(目录: string): Promise<{ ok: boolean; message: string }> {
  const 类型检查 = await 运行命令('npm run typecheck', 目录, 180000)
  if (类型检查.code !== 0) return { ok: false, message: `类型检查失败（退出码 ${类型检查.code}）\n${类型检查.输出.slice(-6000)}` }
  const 构建 = await 运行命令('npm run build', 目录, 240000)
  if (构建.code !== 0) return { ok: false, message: `构建失败（退出码 ${构建.code}）\n${构建.输出.slice(-8000)}` }
  const 测试 = await 运行命令('node 脚本/自动测试.mjs', 目录, 240000)
  if (测试.code !== 0) return { ok: false, message: `自动测试失败（退出码 ${测试.code}）\n${测试.输出.slice(-8000)}` }
  return { ok: true, message: `类型检查、完整构建与自动测试均通过\n${测试.输出.slice(-3000)}` }
}

/** 校验源码：先类型检查，再完整构建；失败时按设置自动回滚 */
export async function 校验改造版本(id: string): Promise<{ ok: boolean; message: string }> {
  const 设置 = 读取设置()
  const 不可用 = 源码不可用原因(设置)
  if (不可用) return { ok: false, message: `无法校验：${不可用}` }
  const 清单 = 读清单(id)
  const 根 = 源码根目录(设置)

  const 隔离 = 取隔离改造按版本(id)
  if (隔离) {
    发进度('开始', `校验 ${id}：在隔离副本里跑三项门槛`, 5, '校验')
    const 结果 = await 校验并收拢({
      源码根: 根,
      副本: 隔离.副本,
      基线: 隔离.基线,
      备份根: path.join(数据目录(), '合并备份'),
      校验器: 跑隔离门槛,
      冲突时保留副本: true
    })
    清单.status = 结果.ok ? '验证通过' : '验证失败'
    清单.message = 结果.message
    写清单(清单)
    结束隔离改造(隔离.会话id)
    发进度(结果.ok ? '完成' : '失败', 结果.message.split('\n')[0], 100, '校验')
    return { ok: 结果.ok, message: 结果.message }
  }

  发进度('开始', `校验 ${id}：先核对快照完整性`, 5, '校验')
  const 完整 = 校验完整性(id)
  if (!完整.ok) {
    清单.status = '验证失败'
    清单.message = 完整.message
    写清单(清单)
    发进度('失败', 完整.message, 100, '校验')
    return { ok: false, message: 完整.message }
  }
  发进度('进度', '快照完整性通过，开始类型检查', 15, '校验')

  const 类型检查 = await 运行命令('npm run typecheck', 根, 180000)
  if (类型检查.code !== 0) {
    const 摘要 = `类型检查失败（退出码 ${类型检查.code}）\n${类型检查.输出.slice(-6000)}`
    清单.status = '验证失败'
    清单.message = 摘要
    写清单(清单)
    if (设置.selfModifyAutoRollback) {
      发进度('进度', '类型检查失败，正在自动回滚', 60, '自动回滚')
      const 回滚 = 回滚改造版本(id, '类型检查失败自动回滚')
      发进度('失败', `类型检查失败并已回滚：${回滚.message.split('\n')[0]}`, 100, '校验')
      return { ok: false, message: `${摘要}\n\n${回滚.message}` }
    }
    发进度('失败', '类型检查失败', 100, '校验')
    return { ok: false, message: 摘要 }
  }
  发进度('进度', '类型检查通过，开始完整构建', 45, '校验')

  const 构建 = await 运行命令('npm run build', 根, 240000)
  if (构建.code !== 0) {
    const 摘要 = `构建失败（退出码 ${构建.code}）\n${构建.输出.slice(-8000)}`
    清单.status = '验证失败'
    清单.message = 摘要
    写清单(清单)
    if (设置.selfModifyAutoRollback) {
      发进度('进度', '构建失败，正在自动回滚', 70, '自动回滚')
      const 回滚 = 回滚改造版本(id, '构建失败自动回滚')
      发进度('失败', `构建失败并已回滚：${回滚.message.split('\n')[0]}`, 100, '校验')
      return { ok: false, message: `${摘要}\n\n${回滚.message}` }
    }
    发进度('失败', '构建失败', 100, '校验')
    return { ok: false, message: 摘要 }
  }

  发进度('进度', '构建通过，开始自动测试', 75, '校验')

  const 自动测试 = await 运行命令('node 脚本/自动测试.mjs', 根, 240000)
  if (自动测试.code !== 0) {
    const 摘要 = `自动测试失败（退出码 ${自动测试.code}）\n${自动测试.输出.slice(-8000)}`
    清单.status = '验证失败'
    清单.message = 摘要
    写清单(清单)
    if (设置.selfModifyAutoRollback) {
      发进度('进度', '自动测试失败，正在自动回滚', 85, '自动回滚')
      const 回滚 = 回滚改造版本(id, '自动测试失败自动回滚')
      发进度('失败', `自动测试失败并已回滚：${回滚.message.split('\n')[0]}`, 100, '校验')
      return { ok: false, message: `${摘要}\n\n${回滚.message}` }
    }
    发进度('失败', '自动测试失败', 100, '校验')
    return { ok: false, message: 摘要 }
  }

  清单.status = '验证通过'
  清单.message = `类型检查、完整构建与自动测试均通过\n${自动测试.输出.slice(-3000)}`
  写清单(清单)
  发进度('完成', `校验通过：${id}`, 100, '校验')
  return { ok: true, message: 清单.message }
}

/** 完成一次成功的进化后递增版本号，供界面和日志追溯 */
export function 提升进化版本(): number {
  const 设置 = 读取设置()
  const 新版本 = Math.max(1, 设置.evolutionVersion || 1) + 1
  保存设置({ evolutionVersion: 新版本 })
  return 新版本
}

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { app } from 'electron'
import type {
  应用设置,
  发布决策,
  发布效果,
  发布金丝雀,
  发布指标,
  发布状态,
  发布触发输入,
  操作结果
} from '../../共享/类型'
import { 数据子目录 } from '../基础/数据根'
import { 取能力 } from '../内核/能力'
import { 计算发布效果, 效果归属当前版本, 应自动回滚 } from '../../共享/发布判定'
import { 设为只读, 解除只读, 遍历发布文件 } from './只读'

/**
 * L1 发布层：候选源码 → 构建 → 独立 release → 清单校验 → 金丝雀 → 切换/回滚。
 *
 * 这一层不生成候选、不改源码；候选由进化域产出。发布决策全部落在
 * 设置/数据/进化/发布 下，账本只追加，失败也保留。
 */

interface 发布指针 {
  版本: string
  版本id: string
  清单: string
  清单哈希: string
  入口: string
  创建时间: string
}

interface 清单文件 {
  版本: string
  版本id: string
  创建时间: string
  源目录: string
  入口: string
  应用包: string
  文件数: number
  总字节: number
  文件哈希: Record<string, { 大小: number; sha256: string }>
}

interface 命令结果 {
  code: number | null
  超时: boolean
  输出: string
}

const 禁止进入发布 = new Set(['设置', '知识库', '数据位置.json', '发布包'])
const 决策日志上限 = 80
const 构建超时毫秒 = 15 * 60_000
const 金丝雀超时毫秒 = 150_000

let 监视定时器: NodeJS.Timeout | null = null
let 运行中 = false
const 观察定时器 = new Map<string, NodeJS.Timeout>()

function 发布数据目录(): string {
  return 数据子目录('数据', '进化', '发布')
}

function 账本目录(): string {
  return path.join(发布数据目录(), '账本')
}

function 效果目录(): string {
  return path.join(发布数据目录(), '效果')
}

function 待触发目录(): string {
  return path.join(发布数据目录(), '待触发')
}

function 已接收目录(): string {
  return path.join(发布数据目录(), '已接收')
}

function 日志目录(): string {
  return path.join(发布数据目录(), '日志')
}

function 候选目录(根: string): string {
  return path.join(根, '候选')
}

function 读取设置(): 应用设置 {
  try {
    return 取能力<() => 应用设置>('数据层.读取设置', '发布')()
  } catch {
    return { 进化: { 发布自治: '建议', 发布观察秒: 600, 发布每日预算: 3, 发布自动回滚: true, 发布根: '', 发布源码根: '' } } as 应用设置
  }
}

function 指标(): 发布指标 {
  try {
    const 统计任务 = 取能力<() => {
      total: number
      success: number
      failed: number
      stopped: number
      running: number
      successRate: number
      avgDurationMs: number
    }>('数据层.任务统计', '发布')
    const 统计 = 统计任务()
    return {
      total: Number(统计.total) || 0,
      success: Number(统计.success) || 0,
      failed: Number(统计.failed) || 0,
      stopped: Number(统计.stopped) || 0,
      running: Number(统计.running) || 0,
      successRate: Number(统计.successRate) || 0,
      avgDurationMs: Number(统计.avgDurationMs) || 0,
      at: Date.now()
    }
  } catch {
    return { total: 0, success: 0, failed: 0, stopped: 0, running: 0, successRate: 0, avgDurationMs: 0, at: Date.now() }
  }
}

function 应用根(): string {
  return app.isPackaged ? path.dirname(process.execPath) : app.getAppPath()
}

/** 发布根：显式设置优先；否则找项目/安装目录旁的发布包/自治 */
export function 解析发布根(设置 = 读取设置()): string {
  const 环境根 = String(process.env.XM_RELEASE_ROOT || '').trim()
  if (环境根) return path.resolve(环境根)
  const 显式 = String(设置.进化?.发布根 || '').trim()
  if (显式) return path.resolve(显式)
  const 候选 = [
    path.join(应用根(), '发布包', '自治'),
    path.join(path.dirname(应用根()), '自治'),
    path.join(app.getPath('userData'), '发布', '自治'),
    path.join(app.getPath('userData'), '自治')
  ]
  return 候选.find((项) => fs.existsSync(path.join(项, '当前.json')) || fs.existsSync(path.join(项, 'releases'))) || 候选[0]
}

/** 默认源码根：进化源码副本/当前；显式设置可指向开发源码根 */
export function 解析源码根(输入?: 发布触发输入, 设置 = 读取设置()): string {
  const 显式 = String(输入?.源码根 || '').trim()
  if (显式) return path.resolve(显式)
  if (输入?.来源 !== '进化' && String(设置.进化?.发布源码根 || '').trim()) {
    return path.resolve(String(设置.进化.发布源码根).trim())
  }
  return path.join(数据子目录('数据', '进化', '源码副本'), '当前')
}

function 写JSON(文件: string, 值: unknown): void {
  fs.mkdirSync(path.dirname(文件), { recursive: true })
  const 临时 = `${文件}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(临时, JSON.stringify(值, null, 2), 'utf8')
  fs.renameSync(临时, 文件)
}

function 读JSON<T>(文件: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(文件, 'utf8')) as T
  } catch {
    return null
  }
}

function 读指针(文件: string): 发布指针 | null {
  const 值 = 读JSON<发布指针>(文件)
  if (!值 || !String(值.版本id || '').trim()) return null
  return 值
}

function 写指针(文件: string, 值: 发布指针): void {
  写JSON(文件, 值)
}

function 哈希文件(文件: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const 哈希 = crypto.createHash('sha256')
    const 流 = fs.createReadStream(文件)
    流.on('data', (块) => 哈希.update(块))
    流.on('error', reject)
    流.on('end', () => resolve(哈希.digest('hex')))
  })
}

function 目录内(父: string, 子: string): boolean {
  const 一 = path.resolve(父).toLowerCase()
  const 二 = path.resolve(子).toLowerCase()
  return 二 === 一 || 二.startsWith(`${一}${path.sep}`)
}

function 是硬链接(文件: string): boolean {
  try {
    const 输出 = execFileSync('fsutil', ['hardlink', 'list', 文件], { encoding: 'utf8' })
    return 输出.split(/\r?\n/).map((项) => 项.trim()).filter(Boolean).length > 1
  } catch {
    return false
  }
}

function 版本号(源码根: string): string {
  try {
    const 包 = JSON.parse(fs.readFileSync(path.join(源码根, 'package.json'), 'utf8')) as { version?: string }
    return String(包.version || app.getVersion()).trim() || app.getVersion()
  } catch {
    return app.getVersion()
  }
}

function 新ID(前缀: string): string {
  return `${前缀}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`
}

function 新版本id(版本: string): string {
  const 安全版本 = 版本.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 30) || 'release'
  return `${安全版本}-r${Date.now().toString(36)}`
}

function 追加日志(决策: 发布决策, 行: string): void {
  决策.日志.push(`[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${行}`)
  if (决策.日志.length > 决策日志上限) 决策.日志 = 决策.日志.slice(-决策日志上限)
  决策.更新时间 = Date.now()
}

function 读账本(上限 = 60): 发布决策[] {
  try {
    return fs
      .readdirSync(账本目录())
      .filter((名) => 名.endsWith('.json'))
      .map((名) => 读JSON<发布决策>(path.join(账本目录(), 名)))
      .filter((项): 项 is 发布决策 => Boolean(项))
      .sort((甲, 乙) => 乙.更新时间 - 甲.更新时间)
      .slice(0, 上限)
  } catch {
    return []
  }
}

function 读决策(id: string): 发布决策 | null {
  if (!/^[\p{L}\p{N}._-]{1,120}$/u.test(String(id || ''))) return null
  return 读JSON<发布决策>(path.join(账本目录(), `${id}.json`))
}

function 写决策(决策: 发布决策): void {
  决策.更新时间 = Date.now()
  写JSON(path.join(账本目录(), `${决策.id}.json`), 决策)
}

function 今日已用(账本 = 读账本(200)): number {
  const 开始 = new Date()
  开始.setHours(0, 0, 0, 0)
  return 账本.filter((项) => 项.创建时间 >= 开始.getTime() && 项.阶段 !== '已拒绝').length
}

function 计算效果(决策: 发布决策, 发布后: 发布指标): 发布效果 {
  return 计算发布效果(决策.id, 决策.版本id, 决策.基线, 发布后)
}

function 写效果(效果: 发布效果): void {
  写JSON(path.join(效果目录(), `${效果.id}.json`), 效果)
  写JSON(path.join(效果目录(), '最近效果.json'), 效果)
}

function 最近效果(): 发布效果 | null {
  return 读JSON<发布效果>(path.join(效果目录(), '最近效果.json'))
}

function 当前指针(根: string): 发布指针 | null {
  return 读指针(path.join(根, '当前.json'))
}

function 上一个指针(根: string): 发布指针 | null {
  return 读指针(path.join(根, '上一个.json'))
}

export function 读取发布状态(): 发布状态 {
  return 发布状态()
}

function 发布状态(): 发布状态 {
  const 设置 = 读取设置()
  const 根 = 解析发布根(设置)
  const 源码根 = 解析源码根(undefined, 设置)
  const 账本 = 读账本()
  const 当前 = 当前指针(根)
  const 上一个 = 上一个指针(根)
  const 待确认 = 账本.find((项) => 项.阶段 === '待确认')
  return {
    启用: Boolean(设置.进化?.启用),
    自治等级: 设置.进化?.发布自治 || '建议',
    发布根: 根,
    源码根,
    当前版本: 当前?.版本id || '',
    上一个版本: 上一个?.版本id || '',
    观察秒: Number(设置.进化?.发布观察秒) || 600,
    每日预算: Number(设置.进化?.发布每日预算) || 3,
    今日已用: 今日已用(账本),
    最近决策: 账本[0],
    待确认,
    账本,
    最近效果: 最近效果() || undefined,
    说明: fs.existsSync(根)
      ? 当前
        ? `当前 ${当前.版本id}；上一个 ${上一个?.版本id || '无'}`
        : '发布根存在，但当前指针为空'
      : `发布根不存在：${根}`
  }
}

function 新决策(输入: 发布触发输入, 源码根: string, 根: string): 发布决策 {
  const 版本 = 版本号(源码根)
  return {
    id: 新ID('发布'),
    版本,
    版本id: 新版本id(版本),
    阶段: '构建中',
    来源: 输入.来源 || '手动',
    目标: String(输入.目标 || '').trim() || undefined,
    候选id: String(输入.候选id || '').trim() || undefined,
    快照id: String(输入.快照id || '').trim() || undefined,
    源码根,
    发布根: 根,
    基线: 指标(),
    说明: '等待构建',
    创建时间: Date.now(),
    更新时间: Date.now(),
    日志: []
  }
}

function 写拒绝(输入: 发布触发输入, 源码根: string, 根: string, 原因: string): 发布决策 {
  const 决策 = 新决策(输入, 源码根, 根)
  决策.阶段 = '已拒绝'
  决策.说明 = 原因
  决策.结束时间 = Date.now()
  追加日志(决策, 原因)
  写决策(决策)
  return 决策
}

function 今日预算检查(设置: 应用设置): void {
  const 已用 = 今日已用()
  const 预算 = Math.max(1, Number(设置.进化?.发布每日预算) || 3)
  if (已用 >= 预算) throw new Error(`今日发布预算已用完（${已用}/${预算}），拒绝继续构建`)
}

function 校验源码根(源码根: string): void {
  if (!fs.existsSync(path.join(源码根, 'package.json'))) throw new Error(`源码根没有 package.json：${源码根}`)
  if (!fs.existsSync(path.join(源码根, 'node_modules'))) {
    throw new Error(`源码根没有 node_modules，无法构建：${源码根}`)
  }
}

/**
 * release 由主进程复制，ACL 不会继承构建目录里的 AppContainer 读取权限。
 * 不补这一层时，Electron 的沙箱子进程打不开 app.asar，表现为主进程卡死或
 * “Cannot find module”；所以复制完成后必须显式给应用包 SID 读执行权限。
 */
function 授权应用包读取(目录: string): void {
  try {
    execFileSync('icacls', [目录, '/grant', '*S-1-15-2-1:(OI)(CI)(RX)', '/T', '/C'], {
      windowsHide: true,
      stdio: 'ignore'
    })
  } catch (错误) {
    throw new Error(`给 release 授权应用包读取失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

/**
 * release 是运行期只读资产：运行数据、缓存、日志、崩溃转储都必须落在数据根。
 * 具体 ACL 在 只读.ts，那里有真实目录级测试。
 */

function 杀进程树(进程: ChildProcess): void {  if (!进程.pid) return
  try {
    const 信息 = spawn('taskkill', ['/PID', String(进程.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    信息.on('error', () => undefined)
  } catch {
    try {
      进程.kill()
    } catch {
      // 已经退出
    }
  }
}

function 运行命令(命令: string, 参数: string[], cwd: string, 日志文件: string, 超时毫秒: number): Promise<命令结果> {
  return new Promise((resolve) => {
    fs.mkdirSync(path.dirname(日志文件), { recursive: true })
    const 流 = fs.createWriteStream(日志文件, { flags: 'a' })
    const 子 = spawn(命令, 参数, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let 输出 = ''
    let 超时 = false
    const 记 = (块: unknown): void => {
      const 文本 = String(块)
      输出 = `${输出}${文本}`.slice(-20_000)
      流.write(文本)
    }
    子.stdout?.on('data', 记)
    子.stderr?.on('data', 记)
    const 定时 = setTimeout(() => {
      超时 = true
      杀进程树(子)
    }, Math.max(5_000, 超时毫秒))
    子.once('close', (代码) => {
      clearTimeout(定时)
      流.end()
      resolve({ code: 代码, 超时, 输出 })
    })
    子.once('error', (错误) => {
      记(`\n启动失败：${错误.message}\n`)
    })
  })
}

function 克隆依赖目录(源: string, 目标: string): void {
  const 原noAsar = process.noAsar
  process.noAsar = true
  try {
    fs.mkdirSync(目标, { recursive: true })
    for (const 项 of fs.readdirSync(源, { withFileTypes: true })) {
      const 从 = path.join(源, 项.name)
      const 到 = path.join(目标, 项.name)
      let 信息: fs.Stats
      try {
        信息 = fs.statSync(从)
      } catch {
        continue
      }
      if (信息.isDirectory()) {
        克隆依赖目录(从, 到)
        continue
      }
      if (!信息.isFile()) continue
      try {
        fs.copyFileSync(从, 到)
      } catch {
        // 单个依赖文件复制失败让构建器报缺依赖，不在发布层吞掉
      }
    }
  } finally {
    process.noAsar = 原noAsar
  }
}

/**
 * 源码副本用 junction 复用主项目 node_modules 时，electron-builder 只收集直接依赖，
 * 不会跟进 junction 里的传递依赖（setimmediate/safer-buffer 等会漏进 app.asar）。
 * 而且 app-builder 对硬链接目录会报 EISDIR；这里构建前把 junction 换成真实复制目录，
 * 保证打包器看到完整、普通的依赖树。763MB 级复制只在每次重建源码副本后的首次发布发生。
 */
function 准备真实依赖(源码根: string): void {
  const 依赖 = path.join(源码根, 'node_modules')
  let 信息: fs.Stats
  try {
    信息 = fs.lstatSync(依赖)
  } catch {
    return
  }
  if (!信息.isSymbolicLink()) return
  const 真实 = fs.realpathSync(依赖)
  const 临时 = `${依赖}.真实-${process.pid}-${Date.now()}`
  fs.rmSync(临时, { recursive: true, force: true })
  克隆依赖目录(真实, 临时)
  try {
    fs.rmdirSync(依赖)
  } catch {
    fs.unlinkSync(依赖)
  }
  fs.renameSync(临时, 依赖)
}

const 构建静态资源: Array<{ 相对: string; 目录: boolean }> = [
  { 相对: '技能模板', 目录: true },
  { 相对: '资源/运行时', 目录: true },
  { 相对: '资源/模型', 目录: true },
  { 相对: '资源/whisper', 目录: true },
  { 相对: '资源/定时常驻.js', 目录: false },
  { 相对: '资源/图标.ico', 目录: false },
  { 相对: '资源/安装保留数据.nsh', 目录: false },
  { 相对: '资源/发布', 目录: true },
  { 相对: '资源/桌宠', 目录: true },
  { 相对: '网关/target/release/xiaom-gateway.exe', 目录: false },
  { 相对: '网关/python', 目录: true }
]

function 找静态资源根(): string {
  const 候选 = [app.getAppPath(), path.resolve(app.getAppPath(), '..'), process.resourcesPath]
  for (const 根 of 候选) {
    if (根 && fs.existsSync(path.join(根, '资源', '运行时'))) return 根
  }
  return app.getAppPath()
}

function 实体化目录(源: string, 目标: string): void {
  if (fs.existsSync(目标)) {
    const 信息 = fs.lstatSync(目标)
    if (!信息.isSymbolicLink()) return
    fs.rmdirSync(目标)
  }
  克隆依赖目录(源, 目标)
}

/**
 * 源码副本只复制代码白名单，不含运行时/模型/whisper/网关等构建静态资源。
 * 发布构建前把这些目录硬链接回源码副本：electron-builder 不会跟随 junction，
 * 直接挂 junction 会在打包阶段报 EISDIR；硬链接内容相同且不复制大文件。
 */
function 链接构建静态资源(源码根: string): void {
  const 静态根 = 找静态资源根()
  for (const 项 of 构建静态资源) {
    const 源 = path.join(静态根, 项.相对)
    const 目标 = path.join(源码根, 项.相对)
    if (!fs.existsSync(源)) continue
    try {
      fs.mkdirSync(path.dirname(目标), { recursive: true })
      if (项.目录) {
        实体化目录(源, 目标)
      } else if (!fs.existsSync(目标)) {
        try {
          fs.linkSync(源, 目标)
        } catch {
          fs.copyFileSync(源, 目标)
        }
      }
    } catch (错误) {
      throw new Error(`挂载构建静态资源失败：${项.相对}；${错误 instanceof Error ? 错误.message : String(错误)}`)
    }
  }
}

async function 构建源码(决策: 发布决策): Promise<void> {
  const 源码根 = 决策.源码根
  校验源码根(源码根)
  链接构建静态资源(源码根)
  准备真实依赖(源码根)
  const 输出目录 = path.join(源码根, '发布包', 'win-unpacked')
  try {
    fs.rmSync(输出目录, { recursive: true, force: true })
  } catch {
    // 构建器自己会覆盖；删不掉时继续，让构建错误暴露
  }
  追加日志(决策, `开始构建：${源码根}`)
  写决策(决策)
  const 日志 = path.join(日志目录(), `${决策.id}-构建.log`)
  const 命令 = process.env.ComSpec || 'cmd.exe'
  const 结果 = await 运行命令(命令, ['/d', '/s', '/c', 'npm run dist:dir'], 源码根, 日志, 构建超时毫秒)
  if (结果.超时) throw new Error('构建超时（15 分钟）')
  if (结果.code !== 0) throw new Error(`构建失败，退出码 ${结果.code}；日志 ${日志}`)
  if (!fs.existsSync(path.join(输出目录, '神识.exe'))) throw new Error('构建完成但没有 神识.exe')
  if (!fs.existsSync(path.join(输出目录, 'resources', 'app.asar'))) throw new Error('构建完成但没有 resources/app.asar')
  追加日志(决策, `构建完成：${输出目录}`)
  写决策(决策)
}

async function 复制发布(决策: 发布决策): Promise<void> {
  const 源 = path.join(决策.源码根, '发布包', 'win-unpacked')
  const 根 = 决策.发布根
  const 目标 = path.join(根, 'releases', 决策.版本id)
  if (!目录内(根, 目标)) throw new Error('发布目标越界')
  if (!fs.existsSync(path.join(源, '神识.exe'))) throw new Error(`构建输出缺少入口：${源}`)
  if (!fs.existsSync(path.join(源, 'resources', 'app.asar'))) throw new Error(`构建输出缺少 app.asar：${源}`)
  解除只读(目标)
  fs.rmSync(目标, { recursive: true, force: true })
  fs.mkdirSync(目标, { recursive: true })

  // Electron 的 asar 文件系统钩子会把 app.asar 当目录展开；复制/哈希必须临时关闭 asar，
  // 否则 release 里会得到 app.asar/ 目录而不是 electron-builder 生成的归档文件。
  const 原noAsar = process.noAsar
  process.noAsar = true
  try {
    // 用系统级递归复制代替逐文件 copyFileSync：构建产物里可能短暂出现同名目录/文件，
    // 逐文件分支会把目录误判成文件并在 hash 阶段报 EISDIR。cpSync 先完整落盘，再统一哈希。
    fs.cpSync(源, 目标, {
      recursive: true,
      force: true,
      errorOnExist: false,
      filter: (源路径) => {
        const 相对 = path.relative(源, 源路径)
        if (!相对) return true
        const 段 = 相对.split(path.sep)
        if (段.length === 1 && 禁止进入发布.has(段[0])) return false
        return path.basename(源路径) !== 'debug.log' && path.basename(源路径) !== '.DS_Store'
      }
    })

    授权应用包读取(目标)

    const 文件哈希: Record<string, { 大小: number; sha256: string }> = {}
    let 文件数 = 0
    let 总字节 = 0
    for (const 相对 of 遍历发布文件(目标)) {
      const 文件 = path.join(目标, 相对)
      const 信息 = fs.statSync(文件)
      if (!信息.isFile()) continue
      文件哈希[相对] = { 大小: 信息.size, sha256: await 哈希文件(文件) }
      文件数 += 1
      总字节 += 信息.size
    }

    const 应用包 = path.join(目标, 'resources', 'app.asar')
    if (!fs.statSync(应用包).isFile()) throw new Error(`release 的 app.asar 不是文件：${应用包}`)

    // 哈希完成后再上只读 ACL，避免复制/哈希阶段被自己的 deny 规则拦住。
    设为只读(目标)

    const 清单: 清单文件 = {
      版本: 决策.版本,
      版本id: 决策.版本id,
      创建时间: new Date().toISOString(),
      源目录: 源,
      入口: '神识.exe',
      应用包: 'resources/app.asar',
      文件数,
      总字节,
      文件哈希
    }
    const 清单文件路径 = path.join(根, '元数据', `${决策.版本id}.json`)
    写JSON(清单文件路径, 清单)
    const 指针: 发布指针 = {
      版本: 决策.版本,
      版本id: 决策.版本id,
      清单: `元数据/${决策.版本id}.json`,
      清单哈希: await 哈希文件(清单文件路径),
      入口: `releases/${决策.版本id}/神识.exe`,
      创建时间: new Date().toISOString()
    }
    写指针(path.join(根, '候选', `${决策.版本id}.json`), 指针)
    追加日志(决策, `独立 release 已生成：${文件数} 个文件，${总字节} 字节`)
    写决策(决策)
  } finally {
    process.noAsar = 原noAsar
  }
}

async function 原生文件系统<T>(任务: () => Promise<T> | T): Promise<T> {
  const 原noAsar = process.noAsar
  process.noAsar = true
  try {
    return await 任务()
  } finally {
    process.noAsar = 原noAsar
  }
}

async function 校验发布(根: string, 版本id: string): Promise<void> {
  return 原生文件系统(async () => {
  const 指针 = 读指针(path.join(根, '候选', `${版本id}.json`))
  if (!指针) throw new Error(`候选指针不存在：${版本id}`)
  const 清单路径 = path.resolve(根, 指针.清单)
  if (!目录内(path.join(根, '元数据'), 清单路径)) throw new Error('清单路径越界')
  if (!fs.existsSync(清单路径)) throw new Error(`清单不存在：${清单路径}`)
  const 清单哈希 = await 哈希文件(清单路径)
  if (清单哈希.toLowerCase() !== String(指针.清单哈希).toLowerCase()) throw new Error('清单哈希不一致')
  const 清单 = 读JSON<清单文件>(清单路径)
  if (!清单 || 清单.版本id !== 版本id) throw new Error('清单版本id不一致')
  const 版本目录 = path.join(根, 'releases', 版本id)
  const 入口 = path.join(版本目录, 清单.入口)
  const 应用包 = path.join(版本目录, 清单.应用包)
  if (!目录内(版本目录, 入口) || !fs.existsSync(入口)) throw new Error('入口不存在')
  if (!目录内(版本目录, 应用包) || !fs.existsSync(应用包)) throw new Error('应用包不存在')
  if (是硬链接(入口)) throw new Error('入口是硬链接')
  if (是硬链接(应用包)) throw new Error('应用包是硬链接')
  // 先拒绝运行期数据目录，再遍历文件；否则 ACL 受限的“知识库”会以 EPERM 掩盖真实原因。
  for (const 顶层 of ['设置', '知识库', '数据位置.json']) {
    if (fs.existsSync(path.join(版本目录, 顶层))) throw new Error(`release 混入用户数据：${顶层}`)
  }
  const 文件哈希 = 清单.文件哈希
  const 实际 = 遍历发布文件(版本目录).filter((项) => 项 !== 'debug.log').sort()
  const 清单项 = Object.keys(文件哈希).sort()
  if (实际.length !== 清单项.length) throw new Error(`文件数不一致：清单 ${清单项.length}，实际 ${实际.length}`)
  for (const 相对 of 清单项) {
    if (!实际.includes(相对)) throw new Error(`清单记录的文件不存在：${相对}`)
    const 信息 = fs.statSync(path.join(版本目录, 相对))
    const 记录 = 文件哈希[相对]
    if (Number(记录?.大小) !== 信息.size) throw new Error(`文件大小不一致：${相对}`)
    if ((await 哈希文件(path.join(版本目录, 相对))).toLowerCase() !== String(记录?.sha256).toLowerCase()) {
      throw new Error(`文件哈希不一致：${相对}`)
    }
  }
  for (const 相对 of 实际) {
    if (!Object.prototype.hasOwnProperty.call(文件哈希, 相对)) throw new Error(`清单外文件：${相对}`)
  }
  for (const 顶层 of ['设置', '知识库', '数据位置.json']) {
    if (fs.existsSync(path.join(版本目录, 顶层))) throw new Error(`release 混入用户数据：${顶层}`)
  }
  })
}

function 等待进程(子: ChildProcess, 毫秒: number, 日志: string): Promise<{ code: number | null; 超时: boolean; 错误: string }> {
  return new Promise((resolve) => {
    let 已结束 = false
    let 错误 = ''
    const 定时 = setTimeout(() => {
      if (已结束) return
      已结束 = true
      杀进程树(子)
      resolve({ code: null, 超时: true, 错误 })
    }, Math.max(5_000, 毫秒))
    子.stderr?.on('data', (块) => {
      错误 = `${错误}${String(块)}`.slice(-4000)
    })
    子.once('close', (代码) => {
      if (已结束) return
      已结束 = true
      clearTimeout(定时)
      resolve({ code: 代码, 超时: false, 错误 })
    })
    子.once('error', (错误对象) => {
      错误 = `${错误}${错误对象.message}`.slice(-4000)
    })
    void 日志
  })
}

async function 运行金丝雀(决策: 发布决策): Promise<发布金丝雀> {
  const 根 = 决策.发布根
  const 运行根 = path.join(根, '运行', `金丝雀-${决策.id}`)
  const 数据根 = path.join(运行根, '设置')
  const 结果文件 = path.join(运行根, '结果.json')
  const 结果图 = path.join(根, '运行', `金丝雀-${决策.id}.png`)
  fs.rmSync(运行根, { recursive: true, force: true })
  fs.mkdirSync(数据根, { recursive: true })
  const 入口 = path.join(根, 'releases', 决策.版本id, '神识.exe')
  const 开始 = Date.now()
  const 子 = spawn(入口, ['--self-verify'], {
    cwd: path.dirname(入口),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      XM_DATA_ROOT: 数据根,
      XM_RELEASE_ROOT: 根,
      XM_RELEASE_ID: 决策.版本id,
      XM_VERIFY_RESULT: 结果文件,
      XM_VERIFY_OUT: 结果图,
      XM_VERIFY_PAGE: '进化',
      XM_VERIFY_TIMEOUT: '60000'
    }
  })
  const 退出 = await 等待进程(子, 金丝雀超时毫秒, path.join(日志目录(), `${决策.id}-金丝雀.log`))
  let 结果: {
    ok?: boolean
    截图?: string
    控制台错误?: string[]
    说明?: string
    耗时毫秒?: number
  } | null = null
  try {
    结果 = JSON.parse(fs.readFileSync(结果文件, 'utf8')) as {
      ok?: boolean
      截图?: string
      控制台错误?: string[]
      说明?: string
      耗时毫秒?: number
    }
  } catch {
    结果 = null
  }
  try {
    fs.rmSync(数据根, { recursive: true, force: true })
  } catch {
    // 金丝雀数据清不掉不影响判据
  }
  try {
    fs.rmSync(path.join(根, 'releases', 决策.版本id, 'debug.log'), { force: true })
  } catch {
    // Crashpad 日志是运行期文件，清不掉由清单豁免
  }
  const 控制台错误 = Array.isArray(结果?.控制台错误) ? 结果.控制台错误.slice(0, 20).map(String) : []
  const ok = Boolean(结果?.ok) && 退出.code === 0 && !退出.超时 && 控制台错误.length === 0
  return {
    ok,
    说明: 退出.超时
      ? `金丝雀超时（${金丝雀超时毫秒}ms）`
      : 结果
        ? String(结果.说明 || (ok ? '自验证通过' : '自验证未通过'))
        : `金丝雀没有结果文件，退出码 ${退出.code}${退出.错误 ? `：${退出.错误.slice(0, 300)}` : ''}`,
    耗时毫秒: Date.now() - 开始,
    截图: fs.existsSync(结果图) ? 结果图 : String(结果?.截图 || ''),
    控制台错误,
    退出码: 退出.code
  }
}

function 重启到启动器(): void {
  const 根 = 解析发布根()
  const 启动器 = path.join(根, '神识启动器.exe')
  if (!fs.existsSync(启动器)) throw new Error(`启动器不存在：${启动器}`)
  app.relaunch({ execPath: 启动器, args: [] })
  setTimeout(() => app.exit(0), 500)
}

async function 应用决策(决策: 发布决策): Promise<操作结果> {
  const 根 = 决策.发布根
  const 候选 = 读指针(path.join(根, '候选', `${决策.版本id}.json`))
  if (!候选) return { ok: false, message: `候选指针不存在：${决策.版本id}` }
  await 校验发布(根, 决策.版本id)
  const 当前 = 当前指针(根)
  if (当前?.版本id === 决策.版本id) return { ok: false, message: '候选已经是当前版本' }
  if (当前) 写指针(path.join(根, '上一个.json'), 当前)
  写指针(path.join(根, '当前.json'), 候选)
  const 设置 = 读取设置()
  写JSON(path.join(根, '发布配置.json'), {
    版本id: 决策.版本id,
    观察秒: Math.max(0, Number(设置.进化?.发布观察秒) || 600),
    自动回滚: Boolean(设置.进化?.发布自动回滚),
    观察截止: Date.now() + Math.max(0, Number(设置.进化?.发布观察秒) || 600) * 1000
  })
  决策.阶段 = '观察中'
  决策.观察截止 = Date.now() + Math.max(0, Number(设置.进化?.发布观察秒) || 600) * 1000
  决策.说明 = `金丝雀通过，已切换到 ${决策.版本id}，进入观察窗口`
  追加日志(决策, 决策.说明)
  写决策(决策)
  重启到启动器()
  return { ok: true, message: 决策.说明 }
}

async function 执行回滚(原因: string): Promise<操作结果> {
  const 根 = 解析发布根()
  const 当前 = 当前指针(根)
  const 上一个 = 上一个指针(根)
  if (!上一个) return { ok: false, message: '没有上一版 release 可回滚' }
  // 安装器内置基线没有 候选/<id>.json，只有应用根入口；回滚到它不能走候选校验。
  if (!String(上一个.版本id).endsWith('-内置')) {
    await 校验发布(根, 上一个.版本id)
  }
  写指针(path.join(根, '当前.json'), 上一个)
  try {
    fs.rmSync(path.join(根, '上一个.json'), { force: true })
  } catch {
    // 指针删除失败下次仍能用同一版回滚，不阻断本次切换
  }
  写JSON(path.join(根, '发布配置.json'), {
    版本id: 上一个.版本id,
    观察秒: 0,
    自动回滚: false,
    观察截止: 0
  })
  const 账本 = 读账本(200)
  const 对应 = 账本.find((项) => 项.版本id === 当前?.版本id)
  if (对应) {
    对应.阶段 = '已回滚'
    对应.回滚原因 = 原因
    对应.说明 = 原因
    对应.结束时间 = Date.now()
    追加日志(对应, `回滚：${原因}`)
    写决策(对应)
  }
  重启到启动器()
  return { ok: true, message: `已回滚到 ${上一个.版本id}：${原因}` }
}

async function 记录效果(id: string): Promise<发布效果 | null> {
  const 决策 = 读决策(id)
  if (!决策) return null
  const 当前 = 当前指针(决策.发布根)
  if (!效果归属当前版本(当前?.版本id, 决策.版本id)) {
    if (决策.阶段 === '观察中') {
      决策.阶段 = '已回滚'
      决策.回滚原因 = '记录效果时当前指针已不是该版本'
      决策.说明 = `记录效果作废：当前 release 是 ${当前?.版本id || '空'}`
      决策.结束时间 = Date.now()
      追加日志(决策, 决策.说明)
      写决策(决策)
    }
    return null
  }
  const 发布后 = 指标()
  const 效果 = 计算效果(决策, 发布后)
  决策.发布后 = 发布后
  决策.效果 = 效果
  决策.阶段 = '已发布'
  决策.结束时间 = Date.now()
  决策.说明 = 效果.说明
  追加日志(决策, `效果：${效果.结论}；${效果.说明}`)
  写决策(决策)
  写效果(效果)
  const 设置 = 读取设置()
  if (应自动回滚(效果, Boolean(设置.进化?.发布自动回滚), 决策.来源)) {
    const 当前 = 当前指针(决策.发布根)
    if (效果归属当前版本(当前?.版本id, 决策.版本id)) {
      决策.阶段 = '已回滚'
      决策.回滚原因 = '发布后效果变差'
      决策.说明 = '发布后新样本成功率明显下降，自动回滚'
      写决策(决策)
      await 执行回滚('发布后效果变差')
    }
  }
  return 效果
}

function 安排观察(决策: 发布决策): void {
  if (观察定时器.has(决策.id)) return
  const 剩余 = Math.max(0, Number(决策.观察截止 || 0) - Date.now())
  const 定时 = setTimeout(() => {
    观察定时器.delete(决策.id)
    void 记录效果(决策.id).catch((错误) => {
      决策.阶段 = '失败'
      决策.说明 = `效果采集失败：${错误 instanceof Error ? 错误.message : String(错误)}`
      写决策(决策)
    })
  }, 剩余 + 800)
  观察定时器.set(决策.id, 定时)
}

function 恢复观察(): void {
  const 当前 = 当前指针(解析发布根())
  for (const 决策 of 读账本(200)) {
    if (决策.阶段 !== '观察中') continue
    if (当前?.版本id !== 决策.版本id) {
      决策.阶段 = '已回滚'
      决策.回滚原因 = '启动后发现当前指针不是该版本，观察作废'
      决策.说明 = `观察作废：当前 release 是 ${当前?.版本id || '空'}，不是 ${决策.版本id}`
      决策.结束时间 = Date.now()
      追加日志(决策, 决策.说明)
      写决策(决策)
      continue
    }
    安排观察(决策)
  }
}

/**
 * 启动器在“观察窗口内崩溃”时会自行回滚并写 运行/回滚.json。
 * 应用下次启动把这次回滚补进决策账本，避免账本停留在“观察中”而指针已经回退。
 */
function 回收启动器回滚(): void {
  const 文件 = path.join(解析发布根(), '运行', '回滚.json')
  const 记录 = 读JSON<{ 失败版本id?: string; 回退版本id?: string; 原因?: string; 时间?: string }>(文件)
  if (!记录 || !String(记录.失败版本id || '').trim()) return
  try {
    const 决策 = 读账本(200).find((项) => 项.版本id === 记录.失败版本id)
    if (决策) {
      决策.阶段 = '已回滚'
      决策.回滚原因 = String(记录.原因 || '启动器在观察窗口内回滚')
      决策.说明 = `启动器回滚到 ${记录.回退版本id || '上一版'}：${决策.回滚原因}`
      决策.结束时间 = Date.now()
      追加日志(决策, 决策.说明)
      写决策(决策)
    }
  } catch {
    // 账本写入失败不阻断启动，回滚.json 仍保留原始证据
  }
  try {
    fs.renameSync(文件, `${文件}.${Date.now()}.已处理`)
  } catch {
    // 归档失败下次启动会重复补账，但不会改变指针
  }
}

function 恢复中断(): void {
  for (const 决策 of 读账本(200)) {
    if (决策.阶段 === '构建中' || 决策.阶段 === '金丝雀中') {
      决策.阶段 = '失败'
      决策.说明 = '进程重启，发布流程中断；没有切换当前指针'
      决策.结束时间 = Date.now()
      追加日志(决策, 决策.说明)
      写决策(决策)
    }
  }
}

async function 执行发布(决策: 发布决策, 立即应用: boolean): Promise<void> {
  try {
    决策.阶段 = '构建中'
    决策.说明 = '正在构建候选源码'
    写决策(决策)
    await 构建源码(决策)
    决策.阶段 = '金丝雀中'
    决策.说明 = '构建完成，正在生成独立 release 并跑金丝雀'
    写决策(决策)
    await 复制发布(决策)
    await 校验发布(决策.发布根, 决策.版本id)
    const 金丝雀 = await 运行金丝雀(决策)
    决策.金丝雀 = 金丝雀
    追加日志(决策, `金丝雀：${金丝雀.ok ? '通过' : '失败'}；${金丝雀.说明}`)
    if (!金丝雀.ok) {
      决策.阶段 = '失败'
      决策.说明 = `金丝雀失败，未切换：${金丝雀.说明}`
      决策.结束时间 = Date.now()
      写决策(决策)
      return
    }
    if (立即应用) {
      await 应用决策(决策)
      return
    }
    决策.阶段 = '待确认'
    决策.说明 = '金丝雀通过，等待人工确认应用'
    写决策(决策)
  } catch (错误) {
    决策.阶段 = '失败'
    决策.说明 = 错误 instanceof Error ? 错误.message : String(错误)
    决策.结束时间 = Date.now()
    追加日志(决策, `失败：${决策.说明}`)
    写决策(决策)
  } finally {
    运行中 = false
  }
}

async function 触发发布(输入: 发布触发输入 = {}): Promise<发布决策> {
  const 设置 = 读取设置()
  if (!设置.进化?.启用) throw new Error('进化域未启用，不能发布')
  if (运行中) throw new Error('已有发布正在运行，稍后再试')
  const 源码根 = 解析源码根(输入, 设置)
  const 根 = 解析发布根(设置)
  if (!fs.existsSync(根)) throw new Error(`发布根不存在：${根}`)
  校验源码根(源码根)
  try {
    今日预算检查(设置)
  } catch (错误) {
    const 决策 = 写拒绝(输入, 源码根, 根, 错误 instanceof Error ? 错误.message : String(错误))
    return 决策
  }
  if (运行中) throw new Error('已有发布正在运行，稍后再试')
  运行中 = true
  const 决策 = 新决策(输入, 源码根, 根)
  const 立即应用 =
    Boolean(输入.立即应用) || (输入.来源 === '进化' && 设置.进化?.发布自治 === '自动')
  决策.说明 = 立即应用 ? '已排队：金丝雀通过后自动应用' : '已排队：金丝雀通过后等待确认'
  追加日志(决策, 决策.说明)
  写决策(决策)
  void 执行发布(决策, 立即应用)
  return 决策
}

async function 收取待触发(): Promise<void> {
  if (运行中) return
  let 文件们: string[] = []
  try {
    文件们 = fs.readdirSync(待触发目录()).filter((名) => 名.endsWith('.json')).sort()
  } catch {
    return
  }
  if (!文件们.length) return
  const 文件 = path.join(待触发目录(), 文件们[0])
  const 输入 = 读JSON<发布触发输入>(文件)
  try {
    fs.mkdirSync(已接收目录(), { recursive: true })
    fs.renameSync(文件, path.join(已接收目录(), path.basename(文件)))
  } catch {
    return
  }
  if (!输入) return
  try {
    await 触发发布({ ...输入, 来源: '进化' })
  } catch (错误) {
    const 根 = 解析发布根()
    const 源码根 = 解析源码根({ ...输入, 来源: '进化' })
    写拒绝({ ...输入, 来源: '进化' }, 源码根, 根, 错误 instanceof Error ? 错误.message : String(错误))
  }
}

export function 启动发布监视(): void {
  回收启动器回滚()
  恢复中断()
  恢复观察()
  if (监视定时器) return
  监视定时器 = setInterval(() => void 收取待触发(), 5_000)
  void 收取待触发()
}

export function 停止发布监视(): void {
  if (监视定时器) clearInterval(监视定时器)
  监视定时器 = null
  for (const 定时 of 观察定时器.values()) clearTimeout(定时)
  观察定时器.clear()
}

export type 发布动作 =
  | { 动作: '状态' }
  | { 动作: '触发'; 输入?: 发布触发输入 }
  | { 动作: '应用'; id: string }
  | { 动作: '取消'; id: string }
  | { 动作: '回滚'; 原因?: string }
  | { 动作: '记录效果'; id: string }

export async function 执行发布动作(动作: 发布动作): Promise<发布状态 | 发布决策 | 操作结果 | 发布效果 | null> {
  switch (动作.动作) {
    case '状态':
      return 发布状态()
    case '触发':
      return 触发发布(动作.输入 || {})
    case '应用': {
      const 决策 = 读决策(String(动作.id || ''))
      if (!决策) return { ok: false, message: '发布决策不存在' }
      if (决策.阶段 !== '待确认') return { ok: false, message: `当前阶段是 ${决策.阶段}，不能应用` }
      return 应用决策(决策)
    }
    case '取消': {
      const 决策 = 读决策(String(动作.id || ''))
      if (!决策) return { ok: false, message: '发布决策不存在' }
      if (决策.阶段 !== '待确认') return { ok: false, message: `当前阶段是 ${决策.阶段}，不能取消` }
      决策.阶段 = '已拒绝'
      决策.说明 = '用户取消应用'
      决策.结束时间 = Date.now()
      写决策(决策)
      return { ok: true, message: '已取消待确认发布' }
    }
    case '回滚':
      return 执行回滚(String(动作.原因 || '用户手动回滚'))
    case '记录效果':
      return 记录效果(String(动作.id || ''))
    default:
      throw new Error('未知发布动作')
  }
}

/** 供进化闭环写入待发布队列；只在自治等级不是手动时由调用方调用 */
export function 写待触发(输入: 发布触发输入): string {
  const id = 新ID('待发布')
  const 文件 = path.join(待触发目录(), `${id}.json`)
  写JSON(文件, { ...输入, 创建时间: Date.now() })
  return 文件
}

/** 状态页用的纯函数：把累计值做差，避免把历史成功率当成发布后结果 */
export function 发布效果预览(基线: 发布指标, 发布后: 发布指标): 发布效果 {
  return 计算效果(
    {
      id: '预览',
      版本: '',
      版本id: '',
      阶段: '观察中',
      来源: '手动',
      源码根: '',
      发布根: '',
      基线,
      说明: '',
      创建时间: 0,
      更新时间: 0,
      日志: []
    },
    发布后
  )
}


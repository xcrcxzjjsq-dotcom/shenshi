import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { 进化源码副本状态 } from '../../共享/类型'
import { 取能力模块 } from '../内核/能力'
import { 追加进化审计 } from './审计'
import { 读进化JSON, 进化目录, 写进化JSON } from './数据'

/**
 * 进化源码副本。
 *
 * 安装态源码在 app.asar 里不可写，闭环不能直接改安装目录。首次使用进化时，
 * 把可构建的源码白名单复制到「设置/数据/进化/源码副本/当前」，闭环默认在副本上跑；
 * 副本通过验证后，是否回写原始源码根由设置显式决定，默认不回写。
 *
 * 这不是第二套自改造：副本只作为 自改造.版本库 的工作根，快照、回滚、严格校验仍由它执行。
 */

const 副本根目录 = (): string => 进化目录('源码副本')
const 当前目录 = (): string => path.join(副本根目录(), '当前')
const 状态文件 = (): string => path.join(副本根目录(), '状态.json')
const 基线文件 = (): string => path.join(副本根目录(), '基线.json')

/**
 * 副本顶层允许存在的东西 = 子工作区白名单的顶层段 + 依赖链接 + 构建配置。
 * 旧版本副本是整树复制（发布包/资源/网关/技能模板 全进），复用前必须按这张表清掉，
 * 否则一个副本能占 3 GB，而且 状态.json 只统计白名单，账面和磁盘对不上。
 */
const 副本允许顶层 = new Set([
  '主进程',
  '渲染进程',
  '共享',
  '脚本',
  '测试',
  '资源',
  'node_modules',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.main.json',
  'tsconfig.test.json',
  'vite.config.ts',
  'vite.config.mts'
])

/** 删除时不跟随 junction / 符号链接，避免递归穿透到真实依赖目录 */
function 安全删除项(路径: string): void {
  let 信息: fs.Stats
  try {
    信息 = fs.lstatSync(路径)
  } catch {
    return
  }
  if (信息.isSymbolicLink()) {
    try {
      fs.rmdirSync(路径)
    } catch {
      fs.unlinkSync(路径)
    }
    return
  }
  fs.rmSync(路径, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
}

/** 资源只带构建/校验真正会用到的子目录；整包 资源 有 300 MB+ 模型和运行时 */
const 副本允许资源子目录 = new Set(['沙箱', '语法'])

/** 把副本收敛回白名单；返回被清掉的顶层项名，失败项单独列出 */
function 清理非白名单项(目录: string): { 已清理: string[]; 失败: string[] } {
  let 条目: fs.Dirent[]
  try {
    条目 = fs.readdirSync(目录, { withFileTypes: true })
  } catch {
    return { 已清理: [], 失败: [] }
  }
  const 已清理: string[] = []
  const 失败: string[] = []
  for (const 项 of 条目) {
    if (!副本允许顶层.has(项.name)) {
      try {
        安全删除项(path.join(目录, 项.name))
        已清理.push(项.name)
      } catch {
        失败.push(项.name)
      }
      continue
    }
    if (项.name !== '资源' || !项.isDirectory()) continue
    // 资源下面只留 沙箱/语法，模型、运行时、图标一律不进副本
    let 子项: fs.Dirent[] = []
    try {
      子项 = fs.readdirSync(path.join(目录, '资源'), { withFileTypes: true })
    } catch {
      continue
    }
    for (const 子 of 子项) {
      if (副本允许资源子目录.has(子.name)) continue
      try {
        安全删除项(path.join(目录, '资源', 子.name))
        已清理.push(`资源/${子.name}`)
      } catch {
        失败.push(`资源/${子.name}`)
      }
    }
  }
  return { 已清理, 失败 }
}

interface 副本元数据 {
  源根: string
  创建时间: number
  更新时间: number
  文件数: number
  字节: number
  说明: string
}

interface 副本基线 {
  源根: string
  创建时间: number
  哈希: Record<string, string>
}

const 源码目录 = ['主进程', '渲染进程', '共享', '脚本']
const 源码文件 = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.main.json',
  'tsconfig.test.json',
  'vite.config.ts',
  'vite.config.mts',
  '资源/神识标识.svg',
  '资源/神识标识.png'
]
const 额外目录 = ['docs/audit', '测试', '资源/沙箱', '资源/语法']
const 额外文件 = ['资源/神识标识.svg']
const 不复制 = new Set(['node_modules', '.git', 'dist-main', 'dist-renderer', '发布包', '设置', '数据', '测试数据', '测试工作区'])

function 错误文本(错误: unknown): string {
  return 错误 instanceof Error ? 错误.message : String(错误)
}

function 安全长度(值: number): number {
  return Number.isFinite(值) && 值 >= 0 ? Math.trunc(值) : 0
}

/** 计算目录哈希基线；跳过依赖、构建产物与数据目录，避免把 junction 跟进去 */
function 扫描哈希(根: string): { 哈希: Record<string, string>; 文件数: number; 字节: number } {
  const 哈希: Record<string, string> = {}
  let 文件数 = 0
  let 字节 = 0
  const 遍历 = (当前: string, 深度: number): void => {
    if (深度 > 24 || 文件数 >= 5000) return
    let 条目: fs.Dirent[]
    try {
      条目 = fs.readdirSync(当前, { withFileTypes: true })
    } catch {
      return
    }
    for (const 项 of 条目) {
      if (不复制.has(项.name)) continue
      const 完整 = path.join(当前, 项.name)
      if (项.isSymbolicLink()) continue
      if (项.isDirectory()) {
        遍历(完整, 深度 + 1)
        continue
      }
      if (!项.isFile()) continue
      try {
        const 信息 = fs.statSync(完整)
        if (信息.size > 12 * 1024 * 1024) continue
        const 相对 = path.relative(根, 完整).replace(/\\/g, '/')
        const 内容 = fs.readFileSync(完整)
        哈希[相对] = crypto.createHash('sha256').update(内容).digest('hex')
        文件数 += 1
        字节 += 信息.size
      } catch {
        // 单个文件读不到不影响基线整体
      }
    }
  }
  遍历(根, 0)
  return { 哈希, 文件数, 字节 }
}

function 读元数据(): 副本元数据 | null {
  return 读进化JSON<副本元数据>(状态文件())
}

function 写元数据(源根: string, 扫描: { 文件数: number; 字节: number }, 创建时间?: number): 副本元数据 {
  const 旧 = 读元数据()
  const 元数据: 副本元数据 = {
    源根,
    创建时间: 创建时间 || 旧?.创建时间 || Date.now(),
    更新时间: Date.now(),
    文件数: 安全长度(扫描.文件数),
    字节: 安全长度(扫描.字节),
    说明: '闭环默认在副本上跑；回写原始源码根由设置显式开启'
  }
  写进化JSON(状态文件(), 元数据)
  return 元数据
}

/** 只扫描会进入源码副本的白名单路径，用来判断源根是否已变化 */
function 源码当前哈希(源根: string): Record<string, string> {
  const 哈希: Record<string, string> = {}
  const 收目录 = (相对: string): void => {
    const 部分 = 扫描哈希(path.join(源根, 相对))
    for (const [文件, 值] of Object.entries(部分.哈希)) 哈希[`${相对.replace(/\\/g, '/')}/${文件}`] = 值
  }
  const 收文件 = (相对: string): void => {
    const 完整 = path.join(源根, 相对)
    try {
      const 信息 = fs.statSync(完整)
      if (!信息.isFile() || 信息.size > 12 * 1024 * 1024) return
      const 内容 = fs.readFileSync(完整)
      哈希[相对.replace(/\\/g, '/')] = crypto.createHash('sha256').update(内容).digest('hex')
    } catch {
      // 缺失文件由基线比对发现
    }
  }
  for (const 相对 of 源码目录) 收目录(相对)
  for (const 相对 of 源码文件) 收文件(相对)
  for (const 相对 of 额外目录) 收目录(相对)
  for (const 相对 of 额外文件) 收文件(相对)
  return 哈希
}

/** 源根白名单内容与副本基线不一致时需要重建副本 */
function 源码副本已过期(源根: string): boolean {
  const 基线 = 读进化JSON<副本基线>(基线文件())
  if (!基线?.哈希 || 基线.源根 !== 源根) return true
  const 当前 = 源码当前哈希(源根)
  const 基线键 = Object.keys(基线.哈希)
  if (基线键.length !== Object.keys(当前).length) return true
  return 基线键.some((相对) => 当前[相对] !== 基线.哈希[相对])
}

function 复制额外文件(副本: string): void {
  for (const 相对 of 额外目录) {
    const 源 = path.join(读取源根(), 相对)
    if (!fs.existsSync(源)) continue
    try {
      fs.cpSync(源, path.join(副本, 相对), { recursive: true })
    } catch {
      // 额外文件只服务严格校验，复制失败时由校验器给出明确错误
    }
  }
  for (const 相对 of 额外文件) {
    const 源 = path.join(读取源根(), 相对)
    if (!fs.existsSync(源)) continue
    try {
      fs.mkdirSync(path.dirname(path.join(副本, 相对)), { recursive: true })
      fs.copyFileSync(源, path.join(副本, 相对))
    } catch {
      // 同上
    }
  }
}

/** 断开副本 node_modules junction，避免递归删除旧副本时穿透到真实依赖目录 */
function 断开依赖链接(目录: string): void {
  const 链接 = path.join(目录, 'node_modules')
  try {
    const 信息 = fs.lstatSync(链接)
    if (!信息.isSymbolicLink()) return
    try {
      fs.rmdirSync(链接)
    } catch {
      try {
        fs.unlinkSync(链接)
      } catch {
        // 删不掉时保留 junction；调用方会先改名，仍不阻塞新副本
      }
    }
  } catch {
    // 没有依赖链接
  }
}

function 清理旧副本残留(): void {
  const 根 = 副本根目录()
  let 条目: fs.Dirent[]
  try {
    条目 = fs.readdirSync(根, { withFileTypes: true })
  } catch {
    return
  }
  for (const 项 of 条目) {
    if (!项.isDirectory() || !项.name.startsWith('当前.旧-')) continue
    const 旧目录 = path.join(根, 项.name)
    断开依赖链接(旧目录)
    try {
      fs.rmSync(旧目录, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    } catch {
      // 清理旧残留失败不影响当前副本
    }
  }
}

/** 尽量移走旧副本；Windows 下含 junction 的目录直接 rm 可能 EPERM，先断链接再改名清理 */
function 移除旧副本(目录: string): string | null {
  if (!fs.existsSync(目录)) return null
  断开依赖链接(目录)
  const 旧目录 = `${目录}.旧-${Date.now()}`
  try {
    fs.renameSync(目录, 旧目录)
  } catch (改名错误) {
    try {
      fs.rmSync(目录, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
      return null
    } catch (删除错误) {
      return `旧源码副本清理失败：${错误文本(改名错误)} / ${错误文本(删除错误)}`
    }
  }
  断开依赖链接(旧目录)
  try {
    fs.rmSync(旧目录, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  } catch {
    // 旧副本已移出当前路径，清理失败不再阻塞新副本创建；残留目录不影响基线
  }
  return null
}

let 当前源根缓存 = ''

function 读取源根(): string {
  if (当前源根缓存) return 当前源根缓存
  try {
    const 版本库 = 取能力模块<{ 源码根目录(): string }>('自改造.版本库', '进化')
    当前源根缓存 = 版本库.源码根目录()
  } catch {
    当前源根缓存 = ''
  }
  return 当前源根缓存
}

/** 读取副本状态；不创建、不扫描大目录，页面频繁刷新也不会拖慢 */
export function 读取源码副本状态(): 进化源码副本状态 {
  const 目录 = 当前目录()
  const 元数据 = 读元数据()
  const 存在 = fs.existsSync(path.join(目录, 'package.json')) && fs.existsSync(path.join(目录, '主进程'))
  const 源根 = 元数据?.源根 || 读取源根()
  const 不可用 =
    !源根 || 源根.includes('app.asar')
      ? '当前没有可写源码根；安装包请从源码目录启动，或在设置中把源码目录指向可写副本'
      : !存在
        ? '源码副本尚未创建；首次跑闭环会自动创建'
        : ''
  return {
    路径: 目录,
    源根,
    存在,
    可用: !不可用 && Boolean(存在),
    文件数: 安全长度(元数据?.文件数 || 0),
    字节: 安全长度(元数据?.字节 || 0),
    创建时间: 元数据?.创建时间 || 0,
    更新时间: 元数据?.更新时间 || 0,
    说明: 不可用 || 元数据?.说明 || '闭环默认在副本上跑'
  }
}

/** 首次使用时创建源码副本；已存在且结构完整时直接复用 */
export function 确保源码副本(强制 = false): 进化源码副本状态 {
  const 现有 = 读取源码副本状态()
  if (现有.存在 && !强制) {
    // 旧版本副本是整树复制，复用前先收敛到白名单，避免几百 MB 的发布包/模型一直躺着
    const 清理 = 清理非白名单项(当前目录())
    if (清理.已清理.length > 0 || 清理.失败.length > 0) {
      追加进化审计('进化.源码副本', '收敛白名单', 清理.失败.length ? '部分失败' : '完成', {
        已清理: 清理.已清理.join('、'),
        失败: 清理.失败.join('、')
      })
      return {
        ...现有,
        说明:
          `复用副本；已清理白名单外残留 ${清理.已清理.length} 项` +
          (清理.失败.length ? `，${清理.失败.length} 项被占用未清（${清理.失败.join('、')}）` : '')
      }
    }
    return 现有
  }
  const 源根 = 读取源根()
  if (!源根 || 源根.includes('app.asar')) {
    return {
      ...现有,
      可用: false,
      说明: '当前是安装包运行状态，app.asar 内没有可写源码；请从源码目录启动，或在设置中指定可写源码根'
    }
  }
  try {
    const 信息 = fs.statSync(源根)
    if (!信息.isDirectory()) throw new Error('源码根不是目录')
    fs.accessSync(源根, fs.constants.R_OK | fs.constants.W_OK)
  } catch (错误) {
    return { ...现有, 可用: false, 说明: `源码根不可读写：${错误文本(错误)}` }
  }

  const 目录 = 当前目录()
  const 清理失败 = 移除旧副本(目录)
  if (清理失败) return { ...现有, 可用: false, 说明: 清理失败 }
  try {
    const 子工作区 = 取能力模块<{
      创建子工作区(源码根: string, 目标目录: string): {
        目录: string
        复制文件数: number
        复制字节: number
        依赖链接: 'junction' | '源不存在' | '创建失败'
      }
    }>('智能体.子工作区', '进化')
    const 复制 = 子工作区.创建子工作区(源根, 目录)
    复制额外文件(目录)
    // 子工作区白名单之外的东西一律不进副本；这一步同时兜住旧副本遗留
    清理非白名单项(目录)
    const 扫描 = 扫描哈希(目录)
    const 元数据 = 写元数据(源根, 扫描, 强制 ? Date.now() : undefined)
    写进化JSON(基线文件(), {
      源根,
      创建时间: 元数据.创建时间,
      哈希: 扫描.哈希
    } satisfies 副本基线)
    清理旧副本残留()
    return {
      路径: 目录,
      源根,
      存在: true,
      可用: true,
      文件数: 安全长度(扫描.文件数),
      字节: 安全长度(扫描.字节),
      创建时间: 元数据.创建时间,
      更新时间: 元数据.更新时间,
      说明: `源码副本已创建：${复制.依赖链接 === 'junction' ? '依赖用 junction 复用' : '依赖链接未建立，严格构建可能缺依赖'}`
    }
  } catch (错误) {
    return { ...现有, 可用: false, 说明: `源码副本创建失败：${错误文本(错误)}` }
  }
}

/** 显式从当前生产源码重建副本；会丢弃副本内未回写的候选补丁，调用方必须先确认。 */
export function 重建源码副本(): 进化源码副本状态 {
  const 结果 = 确保源码副本(true)
  追加进化审计('进化.源码副本', '重建', 结果.可用 ? '完成' : '失败', {
    源根: 结果.源根,
    文件数: 结果.文件数,
    字节: 结果.字节,
    说明: 结果.说明
  })
  return 结果
}

/** 闭环前使用：副本存在但基线已落后当前源码时，自动重建到当前源码 */
export function 确保源码副本最新(): 进化源码副本状态 {
  const 现有 = 读取源码副本状态()
  if (!现有.存在) return 确保源码副本()
  if (!现有.可用) return 现有
  const 源根 = 现有.源根 || 读取源根()
  if (!源根 || 源根.includes('app.asar')) return 现有
  try {
    if (!源码副本已过期(源根)) return 现有
  } catch {
    // 基线损坏或源根暂时不可读时重建；失败原因由重建结果返回
  }
  return 确保源码副本(true)
}

/** 副本相对基线的变化；只统计文件数，行数用于页面展示 */
export function 计算源码副本差异(): { 文件: number; 新增行: number; 删除行: number } | undefined {
  const 目录 = 当前目录()
  if (!fs.existsSync(目录)) return undefined
  const 基线 = 读进化JSON<副本基线>(基线文件())
  if (!基线?.哈希) return undefined
  const 现在 = 扫描哈希(目录)
  let 文件 = 0
  let 新增行 = 0
  let 删除行 = 0
  for (const [相对, 哈希] of Object.entries(现在.哈希)) {
    if (基线.哈希[相对] === 哈希) continue
    文件 += 1
    try {
      const 文本 = fs.readFileSync(path.join(目录, 相对), 'utf8')
      新增行 += 文本.split(/\r?\n/).length
    } catch {
      新增行 += 1
    }
  }
  for (const 相对 of Object.keys(基线.哈希)) {
    if (!(相对 in 现在.哈希)) {
      文件 += 1
      删除行 += 1
    }
  }
  return { 文件, 新增行, 删除行 }
}

/** 重新统计副本文件数与字节数；清理候选后同步看板，避免显示旧的测试产物计数 */
export function 刷新源码副本元数据(): void {
  const 状态 = 读取源码副本状态()
  if (!状态.存在 || !状态.源根) return
  const 扫描 = 扫描哈希(当前目录())
  写元数据(状态.源根, 扫描, 状态.创建时间)
}

/** 把副本里胜者候选的目标文件回写原始源码根；只回写这一个安全相对路径 */
export function 回写源码副本(候选?: { 目标路径: string }): { ok: boolean; message: string; 应用: number; 冲突: number } {
  const 状态 = 读取源码副本状态()
  if (!状态.存在 || !状态.源根) return { ok: false, message: '源码副本不存在，无法回写', 应用: 0, 冲突: 0 }
  if (!状态.可用) return { ok: false, message: 状态.说明 || '源码副本当前不可用', 应用: 0, 冲突: 0 }
  if (状态.源根.includes('app.asar')) return { ok: false, message: '原始源码根在 app.asar 内，不能回写', 应用: 0, 冲突: 0 }
  try {
    if (!fs.statSync(状态.源根).isDirectory()) return { ok: false, message: `原始源码根不是目录：${状态.源根}`, 应用: 0, 冲突: 0 }
  } catch (错误) {
    return { ok: false, message: `原始源码根不可访问：${错误文本(错误)}`, 应用: 0, 冲突: 0 }
  }
  const 相对 = String(候选?.目标路径 || '').replace(/\\/g, '/').trim()
  if (
    !相对 ||
    相对.startsWith('/') ||
    /^[a-zA-Z]:/.test(相对) ||
    相对.split('/').some((段) => !段 || 段 === '..' || 段 === '.') ||
    /[<>:"|?*\u0000-\u001f]/.test(相对) ||
    相对.split('/').some((段) => /[. ]$/.test(段))
  ) {
    return { ok: false, message: '回写目标不是安全的相对路径', 应用: 0, 冲突: 0 }
  }
  const 根 = path.resolve(状态.源根)
  const 源 = path.resolve(状态.路径, ...相对.split('/'))
  const 目标 = path.resolve(根, ...相对.split('/'))
  if (目标 !== 根 && !目标.startsWith(`${根}${path.sep}`)) {
    return { ok: false, message: '回写目标越出原始源码根', 应用: 0, 冲突: 0 }
  }
  try {
    if (!fs.statSync(源).isFile()) return { ok: false, message: `副本目标不是普通文件：${相对}`, 应用: 0, 冲突: 0 }
    try {
      if (fs.lstatSync(目标).isSymbolicLink()) {
        return { ok: false, message: `原始源码目标是符号链接，拒绝覆盖：${相对}`, 应用: 0, 冲突: 0 }
      }
    } catch {
      // 目标不存在时继续；其他 lstat 错误交给下面的写入错误处理
    }
    fs.mkdirSync(path.dirname(目标), { recursive: true })
    const 临时 = `${目标}.${process.pid}.${Date.now()}.tmp`
    fs.copyFileSync(源, 临时)
    fs.renameSync(临时, 目标)
    追加回写审计(相对)
    return { ok: true, message: `已回写 1 个文件到 ${状态.源根}：${相对}`, 应用: 1, 冲突: 0 }
  } catch (错误) {
    return { ok: false, message: `回写失败：${错误文本(错误)}`, 应用: 0, 冲突: 0 }
  }
}

function 追加回写审计(相对: string): void {
  try {
    追加进化审计('进化.回写', 相对, '完成', { 相对 })
  } catch {
    // 审计失败不撤回已写入文件；调用方会在结果里看到成功
  }
}

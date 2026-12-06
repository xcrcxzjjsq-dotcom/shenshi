import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { 数据子目录 } from '../基础/数据根'
import { 脱敏文本 } from '../../共享/脱敏'
import type { 审计条目, 审计统计, 审计校验结果, 审计事件类型 } from '../../共享/类型'
import { 安全门槛启用 } from '../../共享/安全门槛'

/**
 * 软件内核审计区（只追加、哈希链、双锚定）。
 *
 * 定位：神识自己的“不可篡改分区”——不是操作系统内核分区，而是软件内核里
 * 独立于业务库的一层：任何工具调用、权限决定、设置变更都只往这里追加一条，
 * 记录之间用 SHA-256 串联，任何一行被改动/删除，链校验都会立刻报断点。
 *
 * 三道防线：
 * 1. 只追加：本模块不提供任何 UPDATE / DELETE 接口，写入用 O_APPEND + fsync。
 * 2. 哈希链：每条含“前哈希”，本哈希 = SHA256(序号|时间|类型|主体|动作|目标|结果|摘要|前哈希)。
 * 3. 双锚：条数与末哈希同时写进「审计/锚.json」和「数据/审计锚-副本.json」，
 *    单处被抹掉时另一处仍能指出“少了多少条、末哈希应该是多少”。
 *
 * 诚实的边界：用户态无法阻止有人在软件外直接改文件（Windows 没有内核不可篡改分区）。
 * 这里做到的是“改了一定能被发现、且能定位到第几条”，而不是“物理上改不动”。
 */

const 条目上限字符 = 2400
const 全量校验字节上限 = 64 * 1024 * 1024
/** 单段超过 32MB 就归档，校验不再依赖“尾部 64MB”的降级路径；环境变量仅供自测压低阈值 */
const 分段字节上限 = Number(process.env.XIAOM_AUDIT_SEGMENT_BYTES) || 32 * 1024 * 1024

let 缓存: { 条数: number; 末哈希: string } | null = null

export function 审计目录(): string {
  return 数据子目录('审计')
}

export function 审计链文件(): string {
  return path.join(审计目录(), '审计链.ndjson')
}

/** 已归档的段文件，按段号升序（审计链-001.ndjson …） */
export function 审计段文件们(): string[] {
  const 目录 = 审计目录()
  try {
    return fs
      .readdirSync(目录)
      .filter((名) => /^审计链-\d{3,}\.ndjson$/.test(名))
      .sort()
      .map((名) => path.join(目录, 名))
  } catch {
    return []
  }
}

/**
 * 当前段超过阈值时换段：旧文件改名归档，新段从空文件继续。
 * 返回换段前的“全局条数 + 末哈希”（追加那一侧要接着写，不能把序号重置回 1）。
 */
function 需要换段(): { 条数: number; 末哈希: string } | null {
  try {
    const 当前文件 = 审计链文件()
    if (!fs.existsSync(当前文件)) return null
    if (fs.statSync(当前文件).size < 分段字节上限) return null
    const 尾 = 扫描链尾()
    const 段号 = String(审计段文件们().length + 1).padStart(3, '0')
    fs.renameSync(当前文件, path.join(审计目录(), `审计链-${段号}.ndjson`))
    return { 条数: 尾.条数, 末哈希: 尾.末哈希 }
  } catch {
    return null
  }
}

export function 审计锚文件(): string {
  return path.join(审计目录(), '锚.json')
}

/** 第二份锚放在「数据」子目录，和一个可随意删除的日志目录分开 */
export function 审计锚副本文件(): string {
  return path.join(数据子目录('数据'), '审计锚-副本.json')
}

/**
 * 第三份锚故意放在软件数据之外的公共目录（默认 C:\ProgramData\XiaoM），
 * 与数据盘分开，单删数据目录里的链和两份锚不会让校验“归零”。
 */
export function 审计锚外部文件(): string {
  const 根 = process.env.ProgramData || 'C:\\ProgramData'
  return path.join(根, 'XiaoM', '审计锚.json')
}

function 规范化摘要(值: unknown): string {
  try {
    const 文本 = JSON.stringify(值 ?? {})
    if (!文本 || 文本 === 'null') return '{}'
    return 文本.length <= 条目上限字符 ? 文本 : `${文本.slice(0, 条目上限字符)}…(截断)`
  } catch {
    return '{"序列化失败":true}'
  }
}

function 计算哈希(字段: {
  序号: number
  时间: number
  类型: string
  主体: string
  动作: string
  目标: string
  结果: string
  摘要: string
  前哈希: string
}): string {
  const 原文 = [
    字段.序号,
    字段.时间,
    字段.类型,
    字段.主体,
    字段.动作,
    字段.目标,
    字段.结果,
    字段.摘要,
    字段.前哈希
  ].join('\u001f')
  return crypto.createHash('sha256').update(原文, 'utf8').digest('hex')
}

interface 锚内容 {
  条数: number
  末哈希: string
  更新时间: number
  文件: string
  /** 锚内容里记录的是它对应的哪条审计链（跨数据根时不采信别的根） */
  数据链文件: string
}

function 读锚(文件: string): 锚内容 | null {
  try {
    if (!fs.existsSync(文件)) return null
    const 值 = JSON.parse(fs.readFileSync(文件, 'utf-8')) as Partial<锚内容>
    const 条数 = Number(值.条数)
    if (!Number.isFinite(条数) || 条数 <= 0) return null
    return {
      条数: Math.max(0, Math.trunc(条数)),
      末哈希: String(值.末哈希 || ''),
      更新时间: Number(值.更新时间) || 0,
      文件,
      数据链文件: String((值 as { 文件?: string }).文件 || '')
    }
  } catch {
    return null
  }
}

/**
 * 只采信“属于当前这条链”的锚：锚里记着它对应的链路径，
 * 换过数据根或跑测试数据根时，不能被别的根的锚当成“文件被删了”。
 */
function 有效锚(锚: 锚内容 | null, 链文件: string): 锚内容 | null {
  if (!锚) return null
  if (锚.数据链文件 && 锚.数据链文件 !== 链文件) return null
  return 锚
}

function 写锚(内容: 锚内容): void {
  // 锚文件里统一用 "文件" 记录它对应的链路径，读到别的根的锚会自动失效
  const 落盘 = {
    条数: 内容.条数,
    末哈希: 内容.末哈希,
    更新时间: 内容.更新时间,
    文件: 内容.数据链文件 || 内容.文件
  }
  for (const 文件 of [审计锚文件(), 审计锚副本文件(), 审计锚外部文件()]) {
    try {
      fs.mkdirSync(path.dirname(文件), { recursive: true })
      fs.writeFileSync(文件, JSON.stringify(落盘, null, 2), 'utf-8')
    } catch {
      // 锚写失败不阻断业务；校验时会因锚缺失降级为“仅链内校验”
    }
  }
}

/** 扫描链尾，得到真实条数与末哈希（锚缺失或不可信时使用） */
function 扫描链尾(): { 条数: number; 末哈希: string; 末时间: number } {
  const 文件 = 审计链文件()
  if (!fs.existsSync(文件)) return { 条数: 0, 末哈希: '', 末时间: 0 }
  try {
    const 全部 = fs.readFileSync(文件, 'utf-8')
    const 行们 = 全部.split('\n').filter((行) => 行.trim())
    if (!行们.length) return { 条数: 0, 末哈希: '', 末时间: 0 }
    const 末条 = JSON.parse(行们[行们.length - 1]) as Partial<审计条目>
    return {
      条数: Number(末条.序号) || 行们.length,
      末哈希: String(末条.本哈希 || ''),
      末时间: Number(末条.时间) || 0
    }
  } catch {
    return { 条数: 0, 末哈希: '', 末时间: 0 }
  }
}

/** 进程内缓存：优先信锚，锚缺失再扫链尾；当前段被换走后回落到最后一个归档段 */
function 取当前(): { 条数: number; 末哈希: string } {
  if (缓存) return 缓存
  const 链文件 = 审计链文件()
  const 甲 = 有效锚(读锚(审计锚文件()), 链文件)
  const 乙 = 有效锚(读锚(审计锚副本文件()), 链文件)
  const 丙 = 有效锚(读锚(审计锚外部文件()), 链文件)
  const 锚们 = [甲, 乙, 丙].filter((项): 项 is 锚内容 => Boolean(项))
  let 最优 = 锚们.length ? 锚们.reduce((大, 项) => (项.条数 > 大.条数 ? 项 : 大)) : null
  const 真实 = fs.existsSync(审计链文件()) ? 扫描链尾() : 读归档链尾()
  if (最优) {
    if (真实.条数 < 最优.条数) {
      // 文件被截短：以文件为准，让下一次追加把断点如实记进链里
      缓存 = { 条数: 真实.条数, 末哈希: 真实.末哈希 }
      return 缓存
    }
    缓存 = { 条数: 真实.条数, 末哈希: 真实.末哈希 }
    return 缓存
  }
  缓存 = { 条数: 真实.条数, 末哈希: 真实.末哈希 }
  return 缓存
}

/** 当前段还是空的（刚换段）时，从最后一个归档段取全局末尾 */
function 读归档链尾(): { 条数: number; 末哈希: string; 末时间: number } {
  const 段们 = 审计段文件们()
  if (!段们.length) return { 条数: 0, 末哈希: '', 末时间: 0 }
  try {
    const 文本 = fs.readFileSync(段们[段们.length - 1], 'utf-8')
    const 行们 = 文本.split('\n').filter((行) => 行.trim())
    if (!行们.length) return { 条数: 0, 末哈希: '', 末时间: 0 }
    const 末条 = JSON.parse(行们[行们.length - 1]) as Partial<审计条目>
    return { 条数: Number(末条.序号) || 行们.length, 末哈希: String(末条.本哈希 || ''), 末时间: Number(末条.时间) || 0 }
  } catch {
    return { 条数: 0, 末哈希: '', 末时间: 0 }
  }
}

/**
 * 往审计区追加一条。永不抛错：审计失败不能把正在执行的任务打断，
 * 但会返回 ok=false，调用方可以据此在日志里留痕。
 */
export function 追加审计(input: {
  类型: 审计事件类型
  主体?: string
  动作: string
  目标?: string
  结果?: string
  摘要?: unknown
}): { ok: boolean; 条目?: 审计条目; 错误?: string } {
  // 安全门槛已清除：不再追加新的审计记录；历史链保留可读。
  if (!安全门槛启用) return { ok: true }
  try {
    // 先判断是否需要换段：换段前的末条信息必须继续沿用，序号不能重置
    const 换段 = 需要换段()
    const 当前 = 换段 ?? 取当前()
    const 序号 = 当前.条数 + 1
    const 时间 = Date.now()
    const 字段 = {
      序号,
      时间,
      类型: input.类型,
      主体: String(input.主体 || '系统').slice(0, 120),
      动作: String(input.动作 || '未命名动作').slice(0, 200),
      目标: String(input.目标 || '').slice(0, 600),
      结果: String(input.结果 || '完成').slice(0, 60),
      摘要: 规范化摘要(input.摘要),
      前哈希: 当前.末哈希
    }
    const 条目: 审计条目 = { ...字段, 本哈希: 计算哈希(字段) }
    const 行 = `${JSON.stringify(条目)}\n`
    const 句柄 = fs.openSync(审计链文件(), 'a')
    try {
      fs.writeSync(句柄, 行, undefined, 'utf-8')
      fs.fsyncSync(句柄)
    } finally {
      fs.closeSync(句柄)
    }
    缓存 = { 条数: 序号, 末哈希: 条目.本哈希 }
    写锚({ 条数: 序号, 末哈希: 条目.本哈希, 更新时间: 时间, 文件: 审计链文件(), 数据链文件: 审计链文件() })
    return { ok: true, 条目 }
  } catch (错误) {
    return { ok: false, 错误: 错误 instanceof Error ? 错误.message : String(错误) }
  }
}

/** 读最近若干条；分段后按“归档段 + 当前段”拼成一条逻辑链再取尾 */
export function 读取审计(条数 = 20): 审计条目[] {
  const 文件 = 审计链文件()
  const 段们 = [...审计段文件们(), 文件].filter((段) => fs.existsSync(段))
  if (!段们.length) return []
  const 上限 = Math.max(1, Math.min(500, 条数))
  const 行们: string[] = []
  try {
    for (const 段 of 段们) {
      const 文本 = fs.readFileSync(段, 'utf-8')
      for (const 行 of 文本.split('\n')) if (行.trim()) 行们.push(行)
    }
  } catch {
    return []
  }
  return 行们
    .slice(-上限)
    .map((行) => {
      try {
        return JSON.parse(行) as 审计条目
      } catch {
        return null
      }
    })
    .filter((项): 项 is 审计条目 => Boolean(项 && 项.序号))
}

export function 审计统计(): 审计统计 {
  const 文件 = 审计链文件()
  const 当前字节 = fs.existsSync(文件) ? fs.statSync(文件).size : 0
  const 归档字节 = 审计段文件们().reduce((和, 段) => {
    try {
      return 和 + fs.statSync(段).size
    } catch {
      return 和
    }
  }, 0)
  const 字节 = 当前字节 + 归档字节
  const 当前 = 取当前()
  const 最近 = 读取审计(1)[0]
  const 首条 = 读取审计(50)[0]
  const 链文件 = 审计链文件()
  const 甲 = 有效锚(读锚(审计锚文件()), 链文件)
  const 乙 = 有效锚(读锚(审计锚副本文件()), 链文件)
  const 丙 = 有效锚(读锚(审计锚外部文件()), 链文件)
  const 锚条数 = Math.max(甲?.条数 || 0, 乙?.条数 || 0, 丙?.条数 || 0)
  return {
    条数: 当前.条数,
    字节,
    末哈希: 当前.末哈希,
    首条时间: Number(首条?.时间) || 0,
    末条时间: Number(最近?.时间) || 0,
    文件,
    锚条数,
    锚一致: 锚条数 === 当前.条数
  }
}

/** 逐行重算哈希并核对前后衔接；同时核对双锚 */
export function 校验审计链(): 审计校验结果 {
  const 文件 = 审计链文件()
  const 链文件 = 审计链文件()
  const 甲 = 有效锚(读锚(审计锚文件()), 链文件)
  const 乙 = 有效锚(读锚(审计锚副本文件()), 链文件)
  const 丙 = 有效锚(读锚(审计锚外部文件()), 链文件)
  const 锚条数 = Math.max(甲?.条数 || 0, 乙?.条数 || 0, 丙?.条数 || 0)
  if (!fs.existsSync(文件) && 审计段文件们().length === 0) {
    return {
      通过: 锚条数 === 0,
      条数: 0,
      末哈希: '',
      断点: 0,
      说明: 锚条数 === 0 ? '审计链尚未写入任何条目' : `锚记录 ${锚条数} 条，但审计链文件不存在`,
      锚条数,
      锚末哈希: 甲?.末哈希 || 乙?.末哈希 || '',
      锚一致: 锚条数 === 0
    }
  }
  const 行们: string[] = []
  try {
    // 分段校验：归档段按段号在前、当前段最后；拼成一条逻辑链逐条重算，段间由哈希自然串上
    const 段们 = [...审计段文件们(), 文件].filter((段) => fs.existsSync(段))
    for (const 段 of 段们) {
      const 字节 = fs.statSync(段).size
      let 文本 = fs.readFileSync(段, 'utf-8')
      if (字节 > 全量校验字节上限) {
        // 单段超限时只校验尾部，属降级路径；32MB 换段后正常不会走到这里
        文本 = 文本.slice(-全量校验字节上限)
        const 首换行 = 文本.indexOf('\n')
        文本 = 首换行 >= 0 ? 文本.slice(首换行 + 1) : ''
      }
      for (const 行 of 文本.split('\n')) {
        if (行.trim()) 行们.push(行)
      }
    }
  } catch (错误) {
    return {
      通过: false,
      条数: 0,
      末哈希: '',
      断点: 0,
      说明: `审计链读取失败：${错误 instanceof Error ? 错误.message : String(错误)}`,
      锚条数,
      锚末哈希: '',
      锚一致: false
    }
  }
  let 上一条哈希 = ''
  let 期望序号 = 1
  let 末哈希 = ''
  for (let 下标 = 0; 下标 < 行们.length; 下标 += 1) {
    let 条目: 审计条目
    try {
      条目 = JSON.parse(行们[下标]) as 审计条目
    } catch {
      return {
        通过: false,
        条数: 下标,
        末哈希,
        断点: 下标 + 1,
        说明: `第 ${下标 + 1} 行不是合法 JSON，审计链在此断裂`,
        锚条数,
        锚末哈希: 甲?.末哈希 || 乙?.末哈希 || '',
        锚一致: false
      }
    }
    if (下标 === 0 && 条目.前哈希 && 上一条哈希 === '' && 行们.length < 锚条数) {
      上一条哈希 = 条目.前哈希
      期望序号 = Number(条目.序号) || 1
    }
    if (Number(条目.序号) !== 期望序号) {
      return {
        通过: false,
        条数: 下标,
        末哈希,
        断点: 条目.序号,
        说明: `序号断裂：期望第 ${期望序号} 条，实际第 ${条目.序号} 条`,
        锚条数,
        锚末哈希: 甲?.末哈希 || 乙?.末哈希 || '',
        锚一致: false
      }
    }
    if (String(条目.前哈希 || '') !== 上一条哈希) {
      return {
        通过: false,
        条数: 下标,
        末哈希,
        断点: 条目.序号,
        说明: `第 ${条目.序号} 条的前哈希与上一条不衔接，内容被改动过`,
        锚条数,
        锚末哈希: 甲?.末哈希 || 乙?.末哈希 || '',
        锚一致: false
      }
    }
    const 重算 = 计算哈希({
      序号: Number(条目.序号),
      时间: Number(条目.时间),
      类型: String(条目.类型),
      主体: String(条目.主体),
      动作: String(条目.动作),
      目标: String(条目.目标),
      结果: String(条目.结果),
      摘要: String(条目.摘要),
      前哈希: String(条目.前哈希)
    })
    if (重算 !== String(条目.本哈希 || '')) {
      return {
        通过: false,
        条数: 下标,
        末哈希,
        断点: 条目.序号,
        说明: `第 ${条目.序号} 条的本哈希与内容不符，该条被改动过`,
        锚条数,
        锚末哈希: 甲?.末哈希 || 乙?.末哈希 || '',
        锚一致: false
      }
    }
    上一条哈希 = 条目.本哈希
    末哈希 = 条目.本哈希
    期望序号 = Number(条目.序号) + 1
  }
  const 条数 = 期望序号 - 1
  const 锚一致 = 锚条数 === 条数
  const 锚末哈希 = 甲?.末哈希 || 乙?.末哈希 || ''
  const 末哈希一致 = !锚末哈希 || 锚末哈希 === 末哈希
  return {
    通过: 锚一致 && 末哈希一致,
    条数,
    末哈希,
    断点: 0,
    说明: 锚一致
      ? 末哈希一致
        ? `审计链完整：${条数} 条，哈希全部衔接，双锚一致`
        : '链内自洽，但末哈希与锚不一致：文件末尾可能被追加了伪造条目'
      : `链内自洽，但锚记录 ${锚条数} 条、文件只有 ${条数} 条：文件被整段删除或截断过`,
    锚条数,
    锚末哈希,
    锚一致: 锚一致 && 末哈希一致
  }
}

/** 供其它模块使用的三类快捷写入 */
export function 审计工具调用(input: {
  工具: string
  会话: string
  成功: boolean
  耗时毫秒: number
  参数摘要: string
  结果摘要?: string
}): void {
  追加审计({
    类型: '工具调用',
    主体: input.会话 || '未知会话',
    动作: input.工具,
    目标: 脱敏文本(input.参数摘要).slice(0, 600),
    结果: input.成功 ? '成功' : '失败',
    摘要: {
      耗时毫秒: input.耗时毫秒,
      参数: 脱敏文本(input.参数摘要).slice(0, 1200),
      返回: 脱敏文本(String(input.结果摘要 || '')).slice(0, 1000)
    }
  })
}

export function 审计权限决定(input: {
  会话: string
  动作: string
  目标: string
  决定: string
  原因?: string
}): void {
  追加审计({
    类型: '权限决定',
    主体: input.会话 || '系统',
    动作: input.动作,
    目标: input.目标,
    结果: input.决定,
    摘要: { 原因: input.原因 || '' }
  })
}

export function 审计设置变更(input: {
  变更键: string[]
  变更明细?: Record<string, { 旧: string; 新: string }>
  说明?: string
}): void {
  const 明细 = input.变更明细 && Object.keys(input.变更明细).length > 0 ? input.变更明细 : undefined
  追加审计({
    类型: '设置变更',
    主体: '用户',
    动作: '设置:保存',
    目标: 明细
      ? Object.keys(明细).slice(0, 40).join('、')
      : input.变更键.slice(0, 40).join('、'),
    结果: '已保存',
    摘要: {
      变更键: input.变更键.slice(0, 200),
      变更值: 明细 ? 明细 : undefined,
      说明: input.说明 || ''
    }
  })
}

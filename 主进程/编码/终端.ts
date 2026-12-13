/**
 * 编码工作区的持久 Shell。
 *
 * 每条会话是一个长期存活的 PowerShell / bash 子进程，cd、环境变量和函数在命令之间保留。
 * 命令通过唯一结束标记与输出对齐；超时或会话退出时立即结束等待，避免 Promise 悬挂。
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import iconv from 'iconv-lite'
import { app } from 'electron'
import type { IPty } from '@homebridge/node-pty-prebuilt-multiarch'
import { 广播全部 } from '../基础/事件总线'
import { 读取编码概览 } from './工作区'
import type { 编码Shell会话, 编码Shell执行结果, 操作结果, 工作区终端会话 } from '../../共享/类型'

const 最多会话 = 8
const 空闲毫秒 = 30 * 60 * 1000
const 默认超时毫秒 = 120 * 1000
const 最长超时毫秒 = 30 * 60 * 1000
const 输出上限 = 200 * 1024

/** 终端实时输出监听：UI 用它边跑边看，最终结果仍以执行返回值为准 */
type 输出监听 = (id: string, 文本: string) => void
const 输出监听们 = new Set<输出监听>()

export function 订阅Shell输出(监听: 输出监听): () => void {
  输出监听们.add(监听)
  return () => 输出监听们.delete(监听)
}

function 发输出(id: string, 文本: string): void {
  if (!文本) return
  for (const 监听 of 输出监听们) {
    try {
      监听(id, 文本)
    } catch {
      // 单个订阅者异常不能打断终端读取
    }
  }
}

/** 标记只用于对齐结束位置，不展示给用户 */
function 清标记(文本: string): string {
  return 文本.replace(/__XM_SHELL_[a-f0-9]+__-?\d*/g, '')
}

interface 待执行 {
  标记: string
  命令: string
  输出: string
  错误: string
  开始: number
  计时器: NodeJS.Timeout
  解决: (结果: 编码Shell执行结果) => void
}

interface 会话 {
  id: string
  根目录: string
  程序: string
  启动时间: number
  子进程: ChildProcess
  标准输出: string
  标准错误: string
  待执行: 待执行 | null
  已结束: boolean
}

const 会话表 = new Map<string, 会话>()

interface 交互会话 {
  id: string
  根目录: string
  程序: string
  启动时间: number
  进程: IPty
  后端: 'ConPTY' | 'winpty'
  已结束: boolean
}

const 交互表 = new Map<string, 交互会话>()
let 退出钩子已挂 = false

function 挂退出钩子(): void {
  if (退出钩子已挂) return
  退出钩子已挂 = true
  app.on('before-quit', () => {
    for (const 会话 of [...会话表.values()]) 关闭会话(会话)
    for (const 会话 of [...交互表.values()]) 关闭交互会话(会话)
  })
}

function 解码(块: Buffer): string {
  const utf8 = 块.toString('utf-8')
  if (!utf8.includes('\uFFFD')) return utf8
  try {
    const gb = iconv.decode(块, 'gb18030')
    if (gb && !gb.includes('\uFFFD')) return gb
  } catch {
    // 环境不支持 gb18030 时保持 UTF-8
  }
  return utf8
}

function 截断(文本: string): string {
  if (文本.length <= 输出上限) return 文本
  return 文本.slice(0, 输出上限) + `\n……（输出过长，已截断，原始长度 ${文本.length} 字符）`
}

function 杀进程树(子进程: ChildProcess): void {
  const pid = 子进程.pid
  if (!pid) {
    try {
      子进程.kill()
    } catch {
      //
    }
    return
  }
  if (process.platform === 'win32') {
    try {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }).on('error', () => {
        //
      })
    } catch {
      try {
        子进程.kill()
      } catch {
        //
      }
    }
    return
  }
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    try {
      子进程.kill('SIGKILL')
    } catch {
      //
    }
  }
}

function 结束会话(会话: 会话, 说明: string): void {
  会话.已结束 = true
  const 待 = 会话.待执行
  会话.待执行 = null
  if (待) {
    clearTimeout(待.计时器)
    待.解决({
      ok: false,
      id: 会话.id,
      命令: 待.命令,
      输出: 截断([待.输出, 待.错误].filter(Boolean).join('\n')),
      退出码: null,
      是否超时: false,
      耗时毫秒: Date.now() - 待.开始,
      说明
    })
  }
  会话表.delete(会话.id)
  广播终端变化()
}

function 关闭会话(会话: 会话): void {
  if (!会话.已结束) {
    结束会话(会话, '终端已关闭')
    杀进程树(会话.子进程)
  }
}

function 关闭交互会话(会话: 交互会话): void {
  if (会话.已结束) return
  会话.已结束 = true
  交互表.delete(会话.id)
  广播终端变化()
  try {
    会话.进程.kill()
  } catch {
    // 进程可能已经退出
  }
}

function 清理空闲(): void {
  const 现在 = Date.now()
  for (const 会话 of [...会话表.values()]) {
    if (会话.待执行) continue
    if (现在 - 会话.启动时间 > 空闲毫秒) 关闭会话(会话)
  }
  for (const 会话 of [...交互表.values()]) {
    if (现在 - 会话.启动时间 > 空闲毫秒) 关闭交互会话(会话)
  }
}

function 取会话(id: string): 会话 {
  const 会话 = 会话表.get(String(id ?? ''))
  if (!会话) throw new Error('终端会话不存在，请重新打开终端')
  if (会话.已结束) throw new Error('终端会话已结束，请重新打开终端')
  return 会话
}

/** 读取当前编码工作区并启动一个持久终端会话；根覆盖仅用于自检 */
export function 启动编码Shell(根覆盖?: string): 编码Shell会话 {
  const 概览 = 读取编码概览(根覆盖)
  if (!概览.已选择 || !概览.根目录) throw new Error('请先选择编码工作区')
  return 启动目录Shell(概览.根目录)
}

/** 启动一个绑定到指定目录的持久终端；根目录必须已经校验存在 */
export function 启动目录Shell(根目录: string): 编码Shell会话 {
  const 根 = String(根目录 || '').trim()
  if (!根) throw new Error('缺少终端工作目录')
  if (!fs.existsSync(根) || !fs.statSync(根).isDirectory()) {
    throw new Error('终端工作目录不可用')
  }
  挂退出钩子()
  清理空闲()
  if (会话表.size >= 最多会话) {
    const 最旧 = [...会话表.values()].sort((甲, 乙) => 甲.启动时间 - 乙.启动时间)[0]
    if (最旧) 关闭会话(最旧)
  }
  const Windows = process.platform === 'win32'
  const 程序 = Windows ? 'powershell.exe' : 'bash'
  const 参数 = Windows
    ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-']
    : ['--noprofile', '--norc']
  const 子进程 = spawn(程序, 参数, {
    cwd: 根,
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: ['pipe', 'pipe', 'pipe']
  })
  const id = randomUUID()
  const 会话: 会话 = {
    id,
    根目录: 根,
    程序,
    启动时间: Date.now(),
    子进程,
    标准输出: '',
    标准错误: '',
    待执行: null,
    已结束: false
  }
  会话表.set(id, 会话)
  广播终端变化()

  子进程.stdout?.on('data', (块: Buffer) => {
    const 文本 = 解码(块)
    会话.标准输出 += 文本
    const 待 = 会话.待执行
    if (!待) return
    发输出(会话.id, 清标记(文本))
    const 标记位置 = 会话.标准输出.indexOf(待.标记)
    if (标记位置 < 0) {
      if (会话.标准输出.length > 输出上限 * 2) {
        会话.标准输出 = 会话.标准输出.slice(-输出上限)
      }
      return
    }
    const 输出 = 会话.标准输出.slice(0, 标记位置)
    const 剩余 = 会话.标准输出.slice(标记位置 + 待.标记.length)
    const 代码匹配 = 剩余.match(/^(-?\d+)/)
    会话.标准输出 = ''
    会话.待执行 = null
    clearTimeout(待.计时器)
    广播终端变化()
    待.解决({
      ok: true,
      id: 会话.id,
      命令: 待.命令,
      输出: 截断([输出, 待.错误].filter(Boolean).join('\n')),
      退出码: 代码匹配 ? Number(代码匹配[1]) : null,
      是否超时: false,
      耗时毫秒: Date.now() - 待.开始,
      说明: '命令完成'
    })
  })

  子进程.stderr?.on('data', (块: Buffer) => {
    const 文本 = 解码(块)
    会话.标准错误 += 文本
    const 待 = 会话.待执行
    if (待) {
      待.错误 += 文本
      发输出(会话.id, 清标记(文本))
    }
    if (会话.标准错误.length > 输出上限 * 2) 会话.标准错误 = 会话.标准错误.slice(-输出上限)
  })

  子进程.on('error', (错误) => {
    const 待 = 会话.待执行
    if (待) {
      结束会话(会话, `终端启动或运行失败：${错误.message}`)
    } else {
      会话.已结束 = true
      会话表.delete(会话.id)
    }
  })

  子进程.on('exit', (代码) => {
    if (!会话.已结束) 结束会话(会话, `终端已退出（退出码 ${代码 ?? '未知'}）`)
  })

  return { id, 根目录, 程序, 启动时间: 会话.启动时间, 模式: '命令' }
}

/** 启动一个真正的 PTY 交互终端；ConPTY 不可用时给出可操作的错误，不回退成假 PTY */
export function 启动交互Shell(根覆盖?: string): 编码Shell会话 {
  const 概览 = 读取编码概览(根覆盖)
  if (!概览.已选择 || !概览.根目录) throw new Error('请先选择编码工作区')
  return 启动目录交互Shell(概览.根目录)
}

export function 启动目录交互Shell(根目录: string): 编码Shell会话 {
  const 根 = String(根目录 || '').trim()
  if (!根) throw new Error('缺少终端工作目录')
  if (!fs.existsSync(根) || !fs.statSync(根).isDirectory()) throw new Error('终端工作目录不可用')
  挂退出钩子()
  清理空闲()
  if (交互表.size >= 最多会话) {
    const 最旧 = [...交互表.values()].sort((甲, 乙) => 甲.启动时间 - 乙.启动时间)[0]
    if (最旧) 关闭交互会话(最旧)
  }
  const Windows = process.platform === 'win32'
  const 程序 = Windows ? 'powershell.exe' : 'bash'
  const 参数 = Windows ? ['-NoLogo', '-NoProfile', '-NoExit'] : ['--noprofile', '--norc']
  const 选项 = {
    name: 'xterm-256color',
    cols: 100,
    rows: 30,
    cwd: 根,
    env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
  }
  let 进程: IPty
  let 后端: 'ConPTY' | 'winpty' = 'ConPTY'
  try {
    // 懒加载：PTY 原生模块缺失时不能拖垮整个主进程启动
    const pty = require('@homebridge/node-pty-prebuilt-multiarch') as typeof import('@homebridge/node-pty-prebuilt-multiarch')
    try {
      进程 = pty.spawn(程序, 参数, { ...选项, useConpty: true })
    } catch (错误) {
      // 某些远程桌面/受限会话无法创建 ConPTY；退回 winpty，仍然是真实 PTY，不是假终端
      if (!Windows || !/conpty/i.test(错误 instanceof Error ? 错误.message : String(错误))) throw 错误
      进程 = pty.spawn(程序, 参数, { ...选项, useConpty: false })
      后端 = 'winpty'
    }
  } catch (错误) {
    const 原因 = 错误 instanceof Error ? 错误.message : String(错误)
    throw new Error(`完整 PTY 启动失败：${原因}。Windows 需要 ConPTY（Windows 10 1809+ / Windows 11）或 winpty 组件；可尝试在设置中修复 PTY 组件，或使用普通终端模式。`)
  }
  const id = randomUUID()
  const 会话: 交互会话 = {
    id,
    根目录: 根,
    程序,
    启动时间: Date.now(),
    进程,
    后端,
    已结束: false
  }
  交互表.set(id, 会话)
  广播终端变化()
  进程.onData((文本) => {
    if (!会话.已结束) 发输出(id, 文本)
  })
  进程.onExit(() => {
    会话.已结束 = true
    交互表.delete(id)
    广播终端变化()
    发输出(id, '\r\n[终端已退出]\r\n')
  })
  // PowerShell 默认代码页会破坏中文；交互终端启动后先切 UTF-8，后续用户命令不受影响
  if (Windows) {
    try {
      进程.write('chcp 65001 > $null; [Console]::OutputEncoding = [Text.Encoding]::UTF8; [Console]::InputEncoding = [Text.Encoding]::UTF8\r')
    } catch {
      // 某些旧 PowerShell 不支持 InputEncoding，忽略即可
    }
  }
  return { id, 根目录, 程序, 启动时间: 会话.启动时间, 模式: '交互', pty后端: 后端 }
}

function 取交互会话(id: string): 交互会话 {
  const 会话 = 交互表.get(String(id ?? ''))
  if (!会话 || 会话.已结束) throw new Error('交互终端不存在或已退出，请重新打开')
  return 会话
}

/** 向 PTY 原样写入按键/命令；支持方向键、Ctrl+C 等控制序列 */
export function 写入交互Shell(id: string, 数据: string): 操作结果 {
  const 会话 = 取交互会话(id)
  const 文本 = String(数据 ?? '')
  if (文本.length > 20000) throw new Error('单次写入过长（最多 20000 字符）')
  if (!文本) return { ok: true, message: '没有需要写入的内容' }
  try {
    会话.进程.write(文本)
    return { ok: true, message: '已写入终端' }
  } catch (错误) {
    throw new Error(`写入终端失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

export function 调整交互Shell(id: string, 列: number, 行: number): 操作结果 {
  const 会话 = 取交互会话(id)
  const 新列 = Math.max(20, Math.min(400, Math.round(Number(列) || 100)))
  const 新行 = Math.max(5, Math.min(200, Math.round(Number(行) || 30)))
  try {
    会话.进程.resize(新列, 新行)
    return { ok: true, message: `终端已调整为 ${新列}×${新行}` }
  } catch (错误) {
    throw new Error(`调整终端大小失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

/** 在持久终端里执行一条命令；同一会话同时只允许一条命令 */
export function 执行编码Shell(id: string, 命令: string, 超时毫秒?: number): Promise<编码Shell执行结果> {
  if (交互表.has(String(id ?? ''))) {
    throw new Error('这是完整 PTY 交互终端，请直接在终端里输入命令；不要调用命令执行接口')
  }
  const 会话 = 取会话(id)
  const 文本 = String(命令 ?? '').trim()
  if (!文本) throw new Error('命令不能为空')
  if (文本.length > 20000) throw new Error('单条命令过长（最多 20000 字符）')
  if (会话.待执行) throw new Error('上一条命令还在执行，请等待完成或关闭终端')
  const 输入 = 会话.子进程.stdin
  if (!输入 || 输入.destroyed) throw new Error('终端输入不可用，请重新打开终端')

  const 限时 = Math.min(最长超时毫秒, Math.max(5000, Number(超时毫秒) || 默认超时毫秒))
  const 标记 = `__XM_SHELL_${randomUUID().replace(/-/g, '')}__`
  const 开始 = Date.now()
  const 脚本 =
    process.platform === 'win32'
      ? '$global:LASTEXITCODE = 0\n' +
        `${文本}\n` +
        '$__xm_code = 0\n' +
        'if ($LASTEXITCODE -ne $null -and $LASTEXITCODE -ne 0) { $__xm_code = $LASTEXITCODE } elseif (-not $?) { $__xm_code = 1 }\n' +
        `Write-Output ("${标记}" + $__xm_code)\n`
      : `${文本}\n__xm_code=$?\nprintf "%s%s\\n" "${标记}" "$__xm_code"\n`
  // Windows PowerShell 从标准输入读脚本时按控制台代码页解码，直接写 UTF-8 会让中文命令变乱码。
  // 这里把整段脚本转成纯 ASCII 的 Base64，再在持久会话里按 UTF-8 还原执行，中文路径/参数与命令本身都不会被代码页破坏。
  const 输入行 =
    process.platform === 'win32'
      ? `Invoke-Expression ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(脚本, 'utf8').toString('base64')}')))\n`
      : 脚本

  return new Promise<编码Shell执行结果>((解决) => {
    const 待: 待执行 = {
      标记,
      命令: 文本,
      输出: '',
      错误: '',
      开始,
      计时器: setTimeout(() => {
        if (会话.待执行 !== 待) return
        会话.待执行 = null
        const 输出 = 截断([待.输出, 待.错误].filter(Boolean).join('\n'))
        解决({
          ok: false,
          id: 会话.id,
          命令: 待.命令,
          输出,
          退出码: null,
          是否超时: true,
          耗时毫秒: Date.now() - 待.开始,
          说明: `命令超过 ${限时 / 1000}s，终端已关闭`
        })
        关闭会话(会话)
      }, 限时),
      解决
    }
    会话.待执行 = 待
    会话.标准输出 = ''
    会话.标准错误 = ''
    广播终端变化()
    try {
      输入.write(输入行, 'ascii')
    } catch (错误) {
      会话.待执行 = null
      clearTimeout(待.计时器)
      广播终端变化()
      解决({
        ok: false,
        id: 会话.id,
        命令: 文本,
        输出: '',
        退出码: null,
        是否超时: false,
        耗时毫秒: Date.now() - 开始,
        说明: 错误 instanceof Error ? 错误.message : '写入终端失败'
      })
    }
  })
}

/** 关闭终端会话；不存在时也返回成功，便于界面幂等清理 */
export function 关闭编码Shell(id: string): 操作结果 {
  const 交互 = 交互表.get(String(id ?? ''))
  if (交互) {
    关闭交互会话(交互)
    return { ok: true, message: '交互终端已关闭' }
  }
  const 会话 = 会话表.get(String(id ?? ''))
  if (!会话) return { ok: true, message: '终端已关闭' }
  关闭会话(会话)
  return { ok: true, message: '终端已关闭' }
}

/** 收集终端会话；广播时不做空闲清理，避免清理过程反向触发新广播 */
function 收集Shell会话(清理: boolean): 工作区终端会话[] {
  if (清理) 清理空闲()
  const 命令会话 = [...会话表.values()]
    .filter((会话) => !会话.已结束)
    .map((会话) => ({
      id: 会话.id,
      根目录: 会话.根目录,
      程序: 会话.程序,
      启动时间: 会话.启动时间,
      忙碌: Boolean(会话.待执行),
      当前命令: 会话.待执行?.命令 || ''
    }))
  const 交互会话 = [...交互表.values()]
    .filter((会话) => !会话.已结束)
    .map((会话) => ({
      id: 会话.id,
      根目录: 会话.根目录,
      程序: 会话.程序,
      启动时间: 会话.启动时间,
      忙碌: false,
      当前命令: '完整 PTY 交互'
    }))
  return [...命令会话, ...交互会话].sort((甲, 乙) => 乙.启动时间 - 甲.启动时间)
}

/** 终端变化直接带上当前会话列表，右栏无需再拉一次任务通道 */
function 广播终端变化(): void {
  广播全部('运行时:变化', {
    键: '终端',
    时间: Date.now(),
    终端: 收集Shell会话(false)
  })
}

/** 列出仍存活的终端会话；忙碌与当前命令用于右侧“后台进程” */
export function 列出Shell会话(): 工作区终端会话[] {
  return 收集Shell会话(true)
}

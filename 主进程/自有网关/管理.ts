import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { 安装目录, 数据子目录 } from '../数据层/数据根'
import { 取能力 } from '../内核/能力'

// 设置能力经内核派发，调用方 '自有网关'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '自有网关')

/**
 * 神识 自有网关的进程生命周期。
 *
 * 数据面是独立 Rust 进程，Python 插件宿主由 Rust 内核拉起。
 * Electron 只负责启动、健康检查、控制面调用和退出清理，不再连接
 * OpenClaw 的 18789 WebSocket 网关。
 */

export const 网关默认端口 = 18790
export const 网关服务名 = 'xiaom-gateway'
export const 网关版本 = '0.2.0'

function 当前端口(): number {
  try {
    const 端口 = Number(读取设置().自有网关端口)
    if (Number.isFinite(端口) && 端口 >= 1024 && 端口 <= 65535) return Math.round(端口)
  } catch {
    // 数据库尚未就绪时使用默认端口
  }
  return 网关默认端口
}

interface 运行状态 {
  running: boolean
  starting: boolean
  baseUrl: string
  pid: number
  version: string
  localKey: string
  error: string
  lastCheck: number
  configPath: string
  dataDir: string
  autoRestart: boolean
  restartCount: number
  nextRestartAt: number
  lastExit: string
}

let 子进程: ChildProcess | null = null
let 正在启动 = false
let 正在停止 = false
let 用户已停止 = false
let 自动重启已启用 = true
let 重启次数 = 0
let 下次重启时间 = 0
let 重启计时: NodeJS.Timeout | null = null
let 最近退出 = ''
const 最大自动重启次数 = 6
const 重启退避毫秒 = [1000, 2000, 5000, 10000, 30000, 60000]

let 当前状态: 运行状态 = {
  running: false,
  starting: false,
  baseUrl: `http://127.0.0.1:${当前端口()}`,
  pid: 0,
  version: 网关版本,
  localKey: '',
  error: '',
  lastCheck: 0,
  configPath: '',
  dataDir: '',
  autoRestart: true,
  restartCount: 0,
  nextRestartAt: 0,
  lastExit: ''
}

function 网关目录(): string {
  if (!app.isPackaged) return path.join(安装目录(), '网关')
  const 资源候选 = [
    path.join(process.resourcesPath, '网关'),
    path.join(app.getAppPath(), '资源', '网关'),
    path.join(path.dirname(app.getPath('exe')), '资源', '网关')
  ]
  for (const 候选 of 资源候选) {
    if (fs.existsSync(候选)) return 候选
  }
  return 资源候选[0]
}

export function 网关数据目录(): string {
  return 数据子目录('设置', '网关')
}

export function 网关配置路径(): string {
  return path.join(网关数据目录(), '网关.json')
}

function 网关运行目录(): string {
  return 数据子目录('设置', '网关', '运行')
}

export function 网关工作区(): string {
  return 数据子目录('网关工作区')
}

function 可执行文件(): string {
  const 目录 = 网关目录()
  const 候选 = app.isPackaged
    ? [path.join(目录, 'xiaom-gateway.exe')]
    : [
        path.join(目录, 'target', 'release', 'xiaom-gateway.exe'),
        path.join(目录, 'target', 'debug', 'xiaom-gateway.exe')
      ]
  for (const 文件 of 候选) {
    if (fs.existsSync(文件)) return 文件
  }
  return 候选[0]
}

function 查找Python(): string {
  const 捆绑 = path.join(网关目录(), 'python', 'python.exe')
  if (fs.existsSync(捆绑)) return 捆绑
  const 运行时 = String(process.env.XM_PYTHON ?? '').trim()
  if (运行时 && fs.existsSync(运行时)) return 运行时
  return 'python'
}

function 追加日志(文本: string): void {
  try {
    const 文件 = path.join(网关运行目录(), '网关进程.log')
    fs.appendFileSync(文件, `[${new Date().toISOString()}] ${文本}\n`, 'utf-8')
  } catch {
    // 日志失败不能阻断网关启动
  }
}

async function 探测健康(baseUrl: string): Promise<{ ok: boolean; service: string; version: string }> {
  try {
    const 响应 = await fetch(`${baseUrl}/healthz`, { signal: AbortSignal.timeout(1500) })
    if (!响应.ok) return { ok: false, service: '', version: '' }
    const 内容 = (await 响应.json()) as { ok?: boolean; service?: string; version?: string }
    return { ok: 内容.ok === true, service: 内容.service ?? '', version: 内容.version ?? '' }
  } catch {
    return { ok: false, service: '', version: '' }
  }
}

function 读取运行文件(): void {
  try {
    const 文件 = path.join(网关数据目录(), '运行', 'runtime.json')
    const 内容 = JSON.parse(fs.readFileSync(文件, 'utf-8')) as {
      pid?: number
      baseUrl?: string
      localKey?: string
      version?: string
      configPath?: string
      dataDir?: string
    }
    当前状态.pid = Number(内容.pid ?? 0)
    当前状态.baseUrl = String(内容.baseUrl ?? 当前状态.baseUrl)
    当前状态.localKey = String(内容.localKey ?? '')
    当前状态.version = String(内容.version ?? 网关版本)
    当前状态.configPath = String(内容.configPath ?? 网关配置路径())
    当前状态.dataDir = String(内容.dataDir ?? 网关数据目录())
  } catch {
    // 状态文件还没写出来时保持旧值
  }
}

function 更新状态(部分: Partial<运行状态>): 运行状态 {
  当前状态 = { ...当前状态, ...部分, lastCheck: Date.now() }
  return 当前状态
}

async function 确认运行(): Promise<boolean> {
  const 配置地址 = 当前状态.baseUrl
  const 配置令牌 = 当前状态.localKey
  读取运行文件()
  let 健康 = await 探测健康(当前状态.baseUrl)
  if (!健康.ok && 当前状态.baseUrl !== 配置地址) {
    当前状态.baseUrl = 配置地址
    当前状态.localKey = 配置令牌
    健康 = await 探测健康(当前状态.baseUrl)
  }
  if (!健康.ok || 健康.service !== 网关服务名) {
    更新状态({ running: false, starting: false, pid: 0, error: 当前状态.error || '网关健康检查失败' })
    return false
  }
  更新状态({
    running: true,
    starting: false,
    error: '',
    version: 健康.version || 当前状态.version,
    configPath: 网关配置路径(),
    dataDir: 网关运行目录()
  })
  return true
}

/** 启动网关；已有同服务实例时直接接管状态，不重复拉进程。 */
export async function 启动自有网关(): Promise<运行状态> {
  用户已停止 = false
  自动重启已启用 = true
  重启次数 = 0
  下次重启时间 = 0
  清空重启计时()
  更新状态({ autoRestart: true, restartCount: 0, nextRestartAt: 0 })
  return 启动网关()
}

/** 内部启动入口；自动重启复用，不重置监督计数 */
async function 启动网关(): Promise<运行状态> {
  if (await 确认运行()) {
    if (!用户已停止) {
      重启次数 = 0
      下次重启时间 = 0
      更新状态({ autoRestart: true, restartCount: 0, nextRestartAt: 0, lastExit: 最近退出 })
    }
    return 当前状态
  }
  if (正在启动) return 当前状态
  if (!fs.existsSync(可执行文件())) {
    const 错误 = `网关内核不存在：${可执行文件()}。请先构建 网关/target/release/xiaom-gateway.exe`
    最近退出 = 错误
    更新状态({ running: false, starting: false, pid: 0, error: 错误, lastExit: 错误 })
    追加日志(错误)
    return 当前状态
  }
  正在启动 = true
  fs.mkdirSync(网关运行目录(), { recursive: true })
  fs.mkdirSync(网关工作区(), { recursive: true })
  更新状态({
    starting: true,
    running: false,
    error: '',
    baseUrl: `http://127.0.0.1:${当前端口()}`,
    configPath: 网关配置路径(),
    dataDir: 网关运行目录(),
    nextRestartAt: 0
  })
  const 程序 = 可执行文件()
  const 参数 = [
    '--config',
    网关配置路径(),
    '--data',
    网关运行目录(),
    '--workspace',
    网关工作区(),
    '--port',
    String(当前端口())
  ]
  const 进程 = spawn(程序, 参数, {
    cwd: 网关目录(),
    windowsHide: true,
    env: {
      ...process.env,
      XM_WORKSPACE: 网关工作区(),
      XM_PYTHON: 查找Python(),
      XM_GATEWAY_CONFIG: 网关配置路径(),
      XM_GATEWAY_DATA: 网关运行目录(),
      RUST_LOG: 'xiaom_gateway=info,plugins=info'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  子进程 = 进程
  进程.stdout?.on('data', (数据: Buffer) => 追加日志(`[stdout] ${数据.toString('utf-8').trimEnd()}`))
  进程.stderr?.on('data', (数据: Buffer) => 追加日志(`[stderr] ${数据.toString('utf-8').trimEnd()}`))
  进程.on('exit', (代码, 信号) => {
    const 原因 = `code=${代码 ?? ''} signal=${信号 ?? ''}`
    最近退出 = 原因
    追加日志(`网关进程退出 ${原因}`)
    子进程 = null
    if (正在停止 || 用户已停止) {
      更新状态({ running: false, starting: false, pid: 0, lastExit: 原因 })
      return
    }
    更新状态({
      running: false,
      starting: false,
      pid: 0,
      lastExit: 原因,
      error: 代码 ? `网关异常退出（退出码 ${代码}）` : '网关进程意外结束'
    })
    安排自动重启(原因)
  })
  进程.on('error', (错误) => {
    最近退出 = 错误.message
    追加日志(`网关进程启动失败 ${错误.message}`)
    更新状态({ running: false, starting: false, error: 错误.message, lastExit: 错误.message })
    if (!正在停止 && !用户已停止) 安排自动重启(错误.message)
  })
  for (let 次数 = 0; 次数 < 40; 次数 += 1) {
    await new Promise((解决) => setTimeout(解决, 500))
    if (await 确认运行()) {
      正在启动 = false
      重启次数 = 0
      下次重启时间 = 0
      更新状态({
        autoRestart: 自动重启已启用,
        restartCount: 0,
        nextRestartAt: 0
      })
      追加日志(`网关已启动 pid=${当前状态.pid} ${当前状态.baseUrl}`)
      return 当前状态
    }
    if (!子进程) break
  }
  正在启动 = false
  更新状态({ running: false, starting: false, error: '网关启动超时或进程已退出' })
  if (!用户已停止 && !正在停止) 安排自动重启('网关启动超时或进程已退出')
  return 当前状态
}

function 清空重启计时(): void {
  if (重启计时) {
    clearTimeout(重启计时)
    重启计时 = null
  }
  下次重启时间 = 0
}

/** 网关异常退出后的有上限退避重启；用户手动停止或退出应用后不再排程 */
function 安排自动重启(原因: string): void {
  if (用户已停止 || !自动重启已启用) return
  if (重启计时) return
  if (重启次数 >= 最大自动重启次数) {
    自动重启已启用 = false
    更新状态({
      autoRestart: false,
      nextRestartAt: 0,
      error: `网关已连续异常 ${最大自动重启次数} 次，自动重启已暂停：${原因}。请检查网关内核或日志后手动启动。`
    })
    追加日志('网关连续重启达到上限，已暂停自动重启')
    return
  }
  const 延迟 = 重启退避毫秒[Math.min(重启次数, 重启退避毫秒.length - 1)]
  重启次数 += 1
  下次重启时间 = Date.now() + 延迟
  清空重启计时()
  更新状态({
    running: false,
    starting: true,
    pid: 0,
    autoRestart: true,
    restartCount: 重启次数,
    nextRestartAt: 下次重启时间,
    error: `网关异常退出（${原因}），${Math.round(延迟 / 1000)} 秒后自动重启（第 ${重启次数} 次）`
  })
  重启计时 = setTimeout(() => {
    重启计时 = null
    下次重启时间 = 0
    if (用户已停止 || !自动重启已启用) return
    void 启动网关().catch((错误) => {
      const 说明 = 错误 instanceof Error ? 错误.message : String(错误)
      追加日志(`自动重启网关失败 ${说明}`)
      更新状态({ running: false, starting: false, error: 说明 })
      安排自动重启(说明)
    })
  }, 延迟)
}

export async function 停止自有网关(): Promise<void> {
  用户已停止 = true
  自动重启已启用 = false
  清空重启计时()
  更新状态({ running: false, starting: false, autoRestart: false, nextRestartAt: 0 })
  const 进程 = 子进程
  子进程 = null
  正在停止 = true
  if (!进程) {
    正在停止 = false
    更新状态({ running: false, starting: false, pid: 0 })
    return
  }
  try {
    进程.kill()
  } catch {
    // 进程可能已退出
  }
  await new Promise<void>((解决) => {
    const 计时 = setTimeout(() => {
      try {
        进程.kill('SIGKILL')
      } catch {
        // 已退出
      }
      解决()
    }, 5000)
    进程.once('exit', () => {
      clearTimeout(计时)
      解决()
    })
  })
  正在停止 = false
  更新状态({ running: false, starting: false, pid: 0 })
  追加日志('网关已停止')
}

export function 网关状态(): 运行状态 {
  return { ...当前状态 }
}

export async function 刷新网关状态(): Promise<运行状态> {
  // 手动停止后运行文件里可能还留着旧 PID；不要再读它，否则界面会显示一个已经死掉的进程号
  if (用户已停止) return { ...当前状态 }
  await 确认运行()
  return { ...当前状态 }
}

export async function 网关控制请求<T = unknown>(
  路径: string,
  选项: { method?: string; body?: unknown; timeoutMs?: number } = {}
): Promise<T> {
  if (!(await 确认运行())) throw new Error(当前状态.error || '网关未运行')
  const 地址 = `${当前状态.baseUrl}${路径.startsWith('/') ? 路径 : `/${路径}`}`
  const 响应 = await fetch(地址, {
    method: 选项.method ?? 'GET',
    headers: {
      authorization: `Bearer ${当前状态.localKey}`,
      'content-type': 'application/json'
    },
    body: 选项.body === undefined ? undefined : JSON.stringify(选项.body),
    signal: AbortSignal.timeout(选项.timeoutMs ?? 30000)
  })
  const 文本 = await 响应.text()
  if (!响应.ok) throw new Error(`网关控制面 HTTP ${响应.status}: ${文本.slice(0, 500)}`)
  return JSON.parse(文本) as T
}

export function 网关鉴权头(): Record<string, string> {
  return {
    authorization: `Bearer ${当前状态.localKey}`,
    'content-type': 'application/json'
  }
}

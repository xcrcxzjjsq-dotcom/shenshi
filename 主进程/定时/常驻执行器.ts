import fs from 'node:fs'
import path from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { app } from 'electron'
import { 数据目录, 数据库路径 } from '../数据层/数据库'

const 标记名 = '定时常驻执行器.pid'

function 标记路径(): string {
  return path.join(数据目录(), 标记名)
}

function 进程在跑(pid: number): boolean {
  if (!pid || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

let 运行缓存: { 进程号: number; 运行中: boolean; 时间: number } | null = null
const 缓存有效期 = 30_000

/** 异步校验 PID 是否被别的进程复用；不阻塞主进程，结果回写缓存 */
function 校验守护命令行(pid: number): void {
  const 命令 = `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`
  execFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', 命令],
    { encoding: 'utf8', timeout: 8000, windowsHide: true },
    (错误, 标准输出) => {
      if (错误) return // 查询失败时不否定一个仍存活的 PID，避免误判后重复拉起
      const 是守护 = /--shenshi-daemon|--executor-daemon/.test(String(标准输出 || ''))
      if (是守护) {
        运行缓存 = { 进程号: pid, 运行中: true, 时间: Date.now() }
      } else {
        运行缓存 = { 进程号: pid, 运行中: false, 时间: Date.now() }
      }
    }
  )
}

export function 常驻执行器运行中(): boolean {
  try {
    const pid = Number(fs.readFileSync(标记路径(), 'utf8').trim())
    if (!进程在跑(pid)) {
      运行缓存 = null
      return false
    }
    if (运行缓存 && 运行缓存.进程号 === pid && Date.now() - 运行缓存.时间 < 缓存有效期) {
      return 运行缓存.运行中
    }
    // 先给同步调用一个快速结果；命令行校验交给后台异步进程，避免设置抽屉/主进程被 PowerShell 阻塞数秒
    运行缓存 = { 进程号: pid, 运行中: true, 时间: Date.now() }
    校验守护命令行(pid)
    return true
  } catch {
    运行缓存 = null
    return false
  }
}

/** 安装版登录项开关；没有启用任务时由同步逻辑关闭，避免永久开机自启 */
export function 设置常驻登录项(启用: boolean): void {
  if (!app.isPackaged) return
  try {
    app.setLoginItemSettings({ openAtLogin: 启用, path: process.execPath, args: ['--executor-launch'] })
  } catch {
    // 开机项写不进去不影响任务执行
  }
}

/** 停止常驻执行器并清理 PID/登录项；供“无启用任务”时收口使用 */
export function 停止常驻执行器(): void {
  try {
    const pid = Number(fs.readFileSync(标记路径(), 'utf8').trim())
    if (pid > 0 && 进程在跑(pid)) process.kill(pid)
  } catch {
    // 没有标记或进程已退出
  }
  try {
    fs.rmSync(标记路径(), { force: true })
  } catch {
    // 标记清理失败不影响状态
  }
  运行缓存 = null
  设置常驻登录项(false)
}

export interface 常驻执行器状态 {
  运行中: boolean
  进程号: number
  日志路径: string
  最后活动: number
  日志尾部: string[]
}

function 读日志尾部(日志路径: string): { 最后活动: number; 行: string[] } {
  try {
    if (!fs.existsSync(日志路径)) return { 最后活动: 0, 行: [] }
    const 文本 = fs.readFileSync(日志路径, 'utf8')
    const 行 = 文本.split(/\r?\n/).filter((项) => 项.trim()).slice(-20)
    let 最后活动 = 0
    for (const 项 of 行) {
      const 时间 = Date.parse(项.slice(0, 24))
      if (Number.isFinite(时间)) 最后活动 = 时间
    }
    return { 最后活动, 行 }
  } catch {
    return { 最后活动: 0, 行: [] }
  }
}

/** 观测快照：只读标记、进程命令行和日志尾部，不启动/停止任何进程 */
export function 常驻执行器状态(): 常驻执行器状态 {
  const 日志 = path.join(path.dirname(数据库路径()), '定时常驻执行器.log')
  let 进程号 = 0
  try {
    进程号 = Number(fs.readFileSync(标记路径(), 'utf8').trim()) || 0
  } catch {
    // 没有标记文件就是没登记过
  }
  const 运行中 = 进程号 > 0 && 常驻执行器运行中()
  const 尾部 = 读日志尾部(日志)
  return { 运行中, 进程号, 日志路径: 日志, 最后活动: 尾部.最后活动, 日志尾部: 尾部.行 }
}

/** 等一个短窗口确认守护真的活着，避免 spawn 拿到 PID 就宣布成功 */
function 等待守护启动(子进程: ReturnType<typeof spawn>, pid: number): Promise<{ ok: boolean; message: string }> {
  return new Promise((解决) => {
    let 已决 = false
    const 完成 = (结果: { ok: boolean; message: string }): void => {
      if (已决) return
      已决 = true
      clearTimeout(计时器)
      子进程.removeListener('error', 失败)
      子进程.removeListener('exit', 退出)
      解决(结果)
    }
    const 失败 = (错误: Error): void => {
      完成({ ok: false, message: `常驻后台执行器启动失败：${错误.message}` })
    }
    const 退出 = (代码: number | null): void => {
      完成({ ok: false, message: `常驻后台执行器启动后立即退出（退出码 ${代码 ?? '未知'}）` })
    }
    const 计时器 = setTimeout(() => {
      if (!进程在跑(pid)) {
        完成({ ok: false, message: '常驻后台执行器启动失败：进程已退出' })
        return
      }
      完成({ ok: true, message: '已启动轻量常驻后台执行器（不依赖系统计划任务）' })
    }, 1000)
    子进程.once('error', 失败)
    子进程.once('exit', 退出)
  })
}

/** 应用内拉起轻量常驻进程：Node 模式，不建窗口、不加载 Chromium，只负责到点拉起 --run-task。 */
export async function 确保常驻执行器(): Promise<{ ok: boolean; message: string }> {
  // 不信任乐观缓存：直接读标记文件并同步校验进程存活，避免守护进程已死时误判
  try {
    const pid = Number(fs.readFileSync(标记路径(), 'utf8').trim())
    if (pid > 0 && 进程在跑(pid)) return { ok: true, message: '常驻后台执行器已在运行' }
  } catch {
    // 没有标记文件或读取失败，继续走 spawn 流程
  }
  try {
    const 脚本 = app.isPackaged
      ? path.join(process.resourcesPath, '定时常驻.js')
      : path.join(app.getAppPath(), '资源', '定时常驻.js')
    if (!fs.existsSync(脚本)) return { ok: false, message: `常驻执行器脚本不存在：${脚本}` }
    const 参数 = [
      脚本,
      '--shenshi-daemon',
      `--db=${数据库路径()}`,
      `--exe=${process.execPath}`,
      `--cwd=${app.isPackaged ? path.dirname(process.execPath) : app.getAppPath()}`,
      `--packaged=${app.isPackaged ? '1' : '0'}`
    ]
    const 子进程 = spawn(process.execPath, 参数, {
      cwd: path.dirname(process.execPath),
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    })
    if (!子进程.pid) return { ok: false, message: '常驻后台执行器启动失败：没有拿到进程号' }
    const 存活 = await 等待守护启动(子进程, 子进程.pid)
    if (!存活.ok) {
      try {
        fs.rmSync(标记路径(), { force: true })
      } catch {
        // 清标记失败不影响返回真实错误
      }
      return 存活
    }
    // 1 秒窗口之后、写标记之前再核一次，避免进程刚好在这几毫秒退出却被登记成成功。
    if (!进程在跑(子进程.pid)) {
      try {
        fs.rmSync(标记路径(), { force: true })
      } catch {
        // 清标记失败不影响返回真实错误
      }
      return { ok: false, message: '常驻后台执行器启动失败：进程在登记前已退出' }
    }
    子进程.unref()
    fs.mkdirSync(path.dirname(标记路径()), { recursive: true })
    fs.writeFileSync(标记路径(), String(子进程.pid), 'utf8')
    if (app.isPackaged) 设置常驻登录项(true)
    return 存活
  } catch (错误) {
    return { ok: false, message: `常驻后台执行器启动失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

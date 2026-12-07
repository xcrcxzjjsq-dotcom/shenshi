import { spawn, execFile, execFileSync, type ChildProcess } from 'node:child_process'
import net from 'node:net'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { 数据目录 } from '../基础/路径'
import { 读取运行时可执行路径, 保存运行时可执行路径 } from './仓库'
import type { 中枢本地运行时, 中枢模型, 中枢运行时档案 } from '../../共享/模型中枢'

let 子进程: ChildProcess | null = null
/** 主动停止时忽略子进程退出码，避免界面把正常停止显示成错误 */
let 主动停止 = false
let 启动中: Promise<{ ok: boolean; message: string }> | null = null
let 启动模型id = ''
let 空闲计时: ReturnType<typeof setTimeout> | null = null
let 启动时间 = 0
let 最近吞吐 = 0
let 内存缓存 = { 时间: 0, 值: 0, pid: 0 }
let 日志路径 = ''
let 可执行路径 = ''

let 状态: 中枢本地运行时 = {
  状态: '未启动',
  模型id: '',
  模型名称: '',
  端口: 0,
  后端: '',
  上下文长度: 0,
  GPU层数: 0,
  线程数: 0,
  KV缓存: '',
  FlashAttention: false,
  并行槽: 1,
  进程pid: 0,
  驻留秒数: 0,
  内存字节: 0,
  最近吞吐: 0,
  日志路径: '',
  可执行: '',
  错误: ''
}

export function 读取本地运行时(): 中枢本地运行时 {
  if (子进程 && 子进程.pid) {
    状态.进程pid = 子进程.pid
    状态.驻留秒数 = 启动时间 ? Math.max(0, Math.round((Date.now() - 启动时间) / 1000)) : 0
    状态.最近吞吐 = 最近吞吐
    // 进程内存查询要起 PowerShell，缓存 15 秒，避免界面轮询拖慢设置页
    if (内存缓存.pid !== 子进程.pid || Date.now() - 内存缓存.时间 > 15_000) {
      内存缓存 = { 时间: Date.now(), 值: 读取进程内存(子进程.pid), pid: 子进程.pid }
    }
    状态.内存字节 = 内存缓存.值
  } else {
    状态.进程pid = 0
    状态.驻留秒数 = 0
  }
  状态.日志路径 = 日志路径
  状态.可执行 = 可执行路径 || 读取运行时可执行路径()
  return { ...状态 }
}

function 读取进程内存(pid: number): number {
  if (process.platform !== 'win32') return 0
  try {
    const 输出 = execFileSync(
      'powershell',
      ['-NoProfile', '-Command', `(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).WorkingSet64`],
      { timeout: 2500, windowsHide: true }
    ) as Buffer
    const 值 = Number(String(输出).trim())
    return Number.isFinite(值) ? 值 : 0
  } catch {
    return 0
  }
}

export function 记录生成吞吐(每秒token: number): void {
  if (Number.isFinite(每秒token) && 每秒token > 0) 最近吞吐 = Math.round(每秒token * 10) / 10
}

/** 常见位置探测 llama-server；不做全盘搜索 */
export function 探测可执行文件(): string {
  const 已保存 = 读取运行时可执行路径()
  if (已保存 && fs.existsSync(已保存)) return 已保存
  const 候选: string[] = []
  const 资源 = (process as unknown as { resourcesPath?: string }).resourcesPath
  if (资源) 候选.push(path.join(资源, '运行时', 'llama-server.exe'))
  const 应用目录 = (process as unknown as { resourcesPath?: string }).resourcesPath
    ? path.dirname((process as unknown as { resourcesPath: string }).resourcesPath)
    : process.cwd()
  候选.push(
    path.join(应用目录, '资源', '运行时', 'llama-server.exe'),
    path.join(process.cwd(), '资源', '运行时', 'llama-server.exe'),
    path.join(process.env.APPDATA || '', '神识', 'runtime', 'llama-server.exe')
  )
  for (const 文件 of 候选) {
    try {
      if (文件 && fs.existsSync(文件)) return 文件
    } catch {
      // 忽略不可读路径
    }
  }
  return ''
}

function 空闲端口(起始: number): Promise<number> {
  return new Promise((解决) => {
    const 尝试 = (端口: number): void => {
      const 服务器 = net.createServer()
      服务器.once('error', () => 尝试(端口 + 1))
      服务器.once('listening', () => {
        服务器.close(() => 解决(端口))
      })
      服务器.listen(端口, '127.0.0.1')
    }
    尝试(Math.max(1024, 起始))
  })
}

async function 等待健康(端口: number, 毫秒: number): Promise<boolean> {
  const 截止 = Date.now() + 毫秒
  while (Date.now() < 截止) {
    if (!子进程) return false
    try {
      const 响应 = await fetch(`http://127.0.0.1:${端口}/health`, { signal: AbortSignal.timeout(2500) })
      if (响应.ok) return true
    } catch {
      // 服务尚未就绪
    }
    await new Promise((解决) => setTimeout(解决, 600))
  }
  return false
}

/** 重置空闲计时；常驻关闭时，空闲到点自动释放显存 */
export function 重置空闲计时(常驻: boolean, 空闲秒 = 300): void {
  if (空闲计时) clearTimeout(空闲计时)
  空闲计时 = null
  if (常驻) return
  空闲计时 = setTimeout(() => {
    void 停止本地运行时().catch(() => undefined)
  }, Math.max(60, 空闲秒) * 1000)
  空闲计时.unref?.()
}

export function 本地服务地址(): string {
  if (!子进程 || !状态.端口) return ''
  return `http://127.0.0.1:${状态.端口}/v1`
}

let 帮助缓存 = { 路径: '', 文本: '' }

/** 读取 llama-server 参数帮助，用于兼容不同版本的参数写法；按可执行路径缓存 */
function 读取参数帮助(可执行: string): string {
  if (帮助缓存.路径 === 可执行) return 帮助缓存.文本
  let 文本 = ''
  try {
    文本 = String(
      execFileSync(可执行, ['--help'], {
        timeout: 8000,
        windowsHide: true,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      })
    )
  } catch (错误) {
    const 失败 = 错误 as { stdout?: string | Buffer; stderr?: string | Buffer }
    文本 = String(失败.stdout || '') + String(失败.stderr || '')
  }
  帮助缓存 = { 路径: 可执行, 文本 }
  return 文本
}

/** 启动失败时按 GPU 层数 → CPU → 上下文逐级回退 */
function 生成候选档案(原: 中枢运行时档案): Array<{ 档案: 中枢运行时档案; 说明: string }> {
  const 候选: Array<{ 档案: 中枢运行时档案; 说明: string }> = [{ 档案: 原, 说明: '原始规划' }]
  const 添加 = (档案: 中枢运行时档案, 说明: string): void => {
    const 已存在 = 候选.some(
      (项) =>
        项.档案.上下文长度 === 档案.上下文长度 &&
        项.档案.GPU层数 === 档案.GPU层数 &&
        项.档案.后端 === 档案.后端
    )
    if (!已存在) 候选.push({ 档案, 说明 })
  }
  if (原.后端 !== 'CPU' && 原.GPU层数 > 0) {
    const 半 = Math.max(1, Math.floor(原.GPU层数 / 2))
    if (半 < 原.GPU层数) 添加({ ...原, GPU层数: 半 }, `GPU 层数降到 ${半}`)
    添加({ ...原, 后端: 'CPU', GPU层数: 0 }, '退回 CPU')
  }
  if (原.上下文长度 > 4096) 添加({ ...原, 上下文长度: 4096 }, '上下文降到 4096')
  return 候选
}

/** 就绪后发一条极小请求预热，降低首条消息的首字延迟 */
function 预热模型(端口: number): void {
  void fetch(`http://127.0.0.1:${端口}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'local',
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 1,
      temperature: 0,
      stream: false
    }),
    signal: AbortSignal.timeout(60_000)
  }).catch(() => undefined)
}

/**
 * 确保某个本地模型正在运行；模型或参数变化会重启。
 * 找不到 llama-server 时给出可执行的提示，而不是静默失败。
 * GPU 加载失败会自动降低 GPU 层数、退回 CPU 或缩小上下文后重试。
 */
export async function 确保本地运行时(
  模型: 中枢模型,
  档案: 中枢运行时档案
): Promise<{ ok: boolean; message: string }> {
  if (!模型.本地文件) return { ok: false, message: '该模型没有本地权重文件' }
  if (!fs.existsSync(模型.本地文件)) return { ok: false, message: `模型文件不存在：${模型.本地文件}` }
  const 运行参数一致 =
    状态.上下文长度 === 档案.上下文长度 &&
    状态.GPU层数 === (档案.后端 === 'CPU' ? 0 : 档案.GPU层数) &&
    状态.后端 === 档案.后端 &&
    状态.线程数 === 档案.线程数 &&
    状态.KV缓存 === 档案.KV缓存 &&
    状态.FlashAttention === 档案.FlashAttention &&
    状态.并行槽 === 档案.并行槽
  if (子进程 && 状态.模型id === 模型.id && 状态.状态 === '运行中' && 运行参数一致) {
    重置空闲计时(档案.常驻)
    return { ok: true, message: '本地运行时已就绪' }
  }
  if (启动中) {
    if (启动模型id === 模型.id) return 启动中
    // 等另一个模型启动结束后重新校验，不能把它的就绪结果误用于刚切换的模型
    await 启动中
    return 确保本地运行时(模型, 档案)
  }
  启动模型id = 模型.id
  启动中 = (async () => {
    await 停止本地运行时().catch(() => undefined)
    const 可执行 = 探测可执行文件()
    if (!可执行) {
      状态 = {
        ...状态,
        状态: '错误',
        错误: '未找到 llama-server 可执行文件。请把 llama-server.exe 放到「资源/运行时/」，或在高级设置里指定路径。'
      }
      return { ok: false, message: 状态.错误 }
    }
    可执行路径 = 可执行
    保存运行时可执行路径(可执行)

    const 端口 = 档案.端口 > 0 ? 档案.端口 : await 空闲端口(18080)
    const 日志目录 = path.join(数据目录(), '日志')
    try {
      fs.mkdirSync(日志目录, { recursive: true })
    } catch {
      // 日志目录不可写时仍尝试启动
    }
    const 日志基名 = path.join(日志目录, `llama-server-${Date.now()}`)
    const 帮助 = 读取参数帮助(可执行)
    const 闪存需要值 = 帮助.includes('--flash-attn [on|off|auto]')
    const 支持加载模式 = 帮助.includes('--load-mode')
    const 候选 = 生成候选档案(档案)
    const 尝试记录: string[] = []
    let 最后错误 = ''

    for (let 序 = 0; 序 < 候选.length; 序 += 1) {
      const { 档案: 计划, 说明 } = 候选[序]
      if (序 > 0) {
        await 停止本地运行时().catch(() => undefined)
        await new Promise((解决) => setTimeout(解决, 600))
      }
      日志路径 = 候选.length > 1 ? `${日志基名}-${序 + 1}.log` : `${日志基名}.log`
      const GPU层 = 计划.后端 === 'CPU' ? 0 : 计划.GPU层数

      const 参数 = [
        '-m',
        模型.本地文件,
        '--host',
        '127.0.0.1',
        '--port',
        String(端口),
        '-c',
        String(计划.上下文长度),
        '-ngl',
        String(GPU层),
        '-t',
        String(计划.线程数),
        '-b',
        String(计划.批大小),
        '--parallel',
        String(计划.并行槽),
        '--cache-type-k',
        计划.KV缓存,
        '--cache-type-v',
        计划.KV缓存
      ]
      if (计划.FlashAttention) {
        if (闪存需要值) 参数.push('--flash-attn', 'on')
        else 参数.push('--flash-attn')
      }
      if (支持加载模式) 参数.push('--load-mode', 计划.内存映射 ? 'mmap' : 'none')
      else if (计划.内存映射) 参数.push('--mmap')
      else 参数.push('--no-mmap')
      if (模型.投影文件 && fs.existsSync(模型.投影文件)) 参数.push('--mmproj', 模型.投影文件)
      if (计划.附加参数.trim()) 参数.push(...计划.附加参数.trim().split(/\s+/))

      状态 = {
        状态: '启动中',
        模型id: 模型.id,
        模型名称: 模型.名称,
        端口,
        后端: 计划.后端,
        上下文长度: 计划.上下文长度,
        GPU层数: GPU层,
        线程数: 计划.线程数,
        KV缓存: 计划.KV缓存,
        FlashAttention: 计划.FlashAttention,
        并行槽: 计划.并行槽,
        进程pid: 0,
        驻留秒数: 0,
        内存字节: 0,
        最近吞吐: 0,
        日志路径,
        可执行,
        错误: ''
      }

      主动停止 = false
      try {
        const 流 = fs.createWriteStream(日志路径, { flags: 'a' })
        子进程 = spawn(可执行, 参数, {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        })
        启动时间 = Date.now()
        子进程.stdout?.pipe(流)
        子进程.stderr?.pipe(流)
        const 本进程 = 子进程
        子进程.on('exit', (代码) => {
          // 已被新进程替换或被主动停止时，旧进程的退出事件不应覆盖当前状态
          if (子进程 !== 本进程) return
          子进程 = null
          启动时间 = 0
          const 正常 = 主动停止 || 代码 === 0
          状态 = {
            ...状态,
            状态: 正常 ? '未启动' : '错误',
            进程pid: 0,
            错误: 正常 ? '' : `llama-server 退出，代码 ${代码}；日志：${日志路径}`
          }
        })
      } catch (错误) {
        const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
        最后错误 = `启动 llama-server 失败：${文本}`
        尝试记录.push(`${说明}：${文本}`)
        continue
      }

      const 就绪 = await 等待健康(端口, 150_000)
      if (!就绪) {
        最后错误 = `llama-server 在 150 秒内没有就绪；查看日志 ${日志路径}`
        尝试记录.push(`${说明}：健康检查超时`)
        continue
      }

      状态 = { ...状态, 状态: '运行中', 进程pid: 子进程?.pid || 0, 错误: '' }
      重置空闲计时(计划.常驻)
      预热模型(端口)
      const 回退说明 = 序 > 0 ? `（已回退：${说明}）` : ''
      return { ok: true, message: `本地运行时已启动，端口 ${端口}${回退说明}` }
    }

    await 停止本地运行时().catch(() => undefined)
    状态 = {
      ...状态,
      状态: '错误',
      错误: `本地模型启动失败：${最后错误}${尝试记录.length > 1 ? `；尝试记录：${尝试记录.join('；')}` : ''}`
    }
    return { ok: false, message: 状态.错误 }
  })()

  try {
    return await 启动中
  } finally {
    启动中 = null
    启动模型id = ''
  }
}

/** 等子进程真正退出；kill 之后必须确认，否则旧 llama-server 还占着显存 */
function 等进程退出(进程: ChildProcess, 毫秒: number): Promise<boolean> {
  return new Promise((解决) => {
    if (进程.exitCode !== null || 进程.signalCode !== null) return 解决(true)
    const 超时 = setTimeout(() => {
      进程.removeListener('exit', 退出)
      解决(false)
    }, 毫秒)
    const 退出 = (): void => {
      clearTimeout(超时)
      解决(true)
    }
    进程.once('exit', 退出)
  })
}

export async function 停止本地运行时(): Promise<void> {
  if (空闲计时) clearTimeout(空闲计时)
  空闲计时 = null
  主动停止 = true
  const 进程 = 子进程
  子进程 = null
  if (进程 && 进程.pid) {
    try {
      进程.kill()
    } catch {
      // 进程已退出
    }
    // kill 可能没生效（进程卡死/权限问题）：轮询确认，2 秒没退就再强杀一次并记日志。
    // 否则旧进程继续占着显存，且它的 exit 事件会被新进程覆盖而永远无人处理。
    if (!(await 等进程退出(进程, 2000))) {
      console.error(`llama-server（pid ${进程.pid}）2 秒内未退出，强制结束`)
      try {
        进程.kill('SIGKILL')
      } catch {
        // 忽略
      }
      await 等进程退出(进程, 2000)
    }
    // Windows 上子进程可能还有孙进程，补一刀
    if (process.platform === 'win32') {
      try {
        execFile('taskkill', ['/pid', String(进程.pid), '/t', '/f'], { windowsHide: true }, () => undefined)
      } catch {
        // 忽略
      }
    }
  }
  启动时间 = 0
  最近吞吐 = 0
  内存缓存 = { 时间: 0, 值: 0, pid: 0 }
  状态 = {
    ...状态,
    状态: '未启动',
    模型id: '',
    模型名称: '',
    端口: 0,
    进程pid: 0,
    驻留秒数: 0,
    内存字节: 0,
    最近吞吐: 0,
    错误: ''
  }
}

/** 退出时同时停掉对话运行时与知识库嵌入运行时；嵌入服务按需加载，未启动时为空操作 */
export async function 停止全部本地运行时(): Promise<void> {
  await 停止本地运行时()
  try {
    const 嵌入 = await import('./嵌入')
    await 嵌入.停止嵌入运行时()
  } catch {
    // 嵌入模块未加载或没有运行进程
  }
  try {
    const 重排 = await import('./重排')
    await 重排.停止重排运行时()
  } catch {
    // 重排模块未加载或没有运行进程
  }
}

/** 生成进程日志尾部，诊断时用 */export function 读取运行时日志(行数 = 80): string {
  if (!日志路径) return ''
  try {
    const 文本 = fs.readFileSync(日志路径, 'utf8')
    return 文本.split(/\r?\n/).slice(-行数).join('\n')
  } catch {
    return ''
  }
}

export function 运行时宿主信息(): { 平台: string; 内存GB: number; 线程: number } {
  return {
    平台: `${process.platform} ${os.arch()}`,
    内存GB: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
    线程: Math.max(1, os.cpus().length)
  }
}

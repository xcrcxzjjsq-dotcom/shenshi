import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { 检查绝对禁止, 评估命令风险 } from './安全'
import type { 工具上下文, 工具结果 } from './类型'
import type { 智能体权限沙箱 } from '../../共享/智能体'
import { 取数字, 取文本 } from './类型'
import { 读取设置 } from '../数据层/设置仓库'
import { 运行沙箱命令, 沙箱运行时目录 } from '../沙箱/进程沙箱'

const 输出上限 = 20000
const 缓冲上限字节 = 输出上限 * 4

/** Windows 下把 Git for Windows 常见安装目录补进 PATH，避免系统已装 Git 但 PATH 没配时 coding_run 找不到 git */
function 补充Git环境(): NodeJS.ProcessEnv {
  const 环境 = { ...process.env }
  if (process.platform !== 'win32') return 环境
  const 目录们 = [
    path.join(String(环境.ProgramFiles ?? ''), 'Git', 'cmd'),
    path.join(String(环境.ProgramFiles ?? ''), 'Git', 'bin'),
    path.join(String(环境['ProgramFiles(x86)'] ?? ''), 'Git', 'cmd'),
    path.join(String(环境.LOCALAPPDATA ?? ''), 'Programs', 'Git', 'cmd')
  ].filter((目录) => 目录 && fs.existsSync(目录))
  if (!目录们.length) return 环境
  const 现有键 = Object.keys(环境).find((键) => 键.toLowerCase() === 'path') || 'Path'
  const 原值 = String(环境[现有键] ?? '')
  const 分段 = 原值.split(path.delimiter).filter(Boolean)
  const 缺失 = 目录们.filter((目录) => !分段.some((项) => 项.toLowerCase() === 目录.toLowerCase()))
  if (!缺失.length) return 环境
  环境[现有键] = [...缺失, ...分段].join(path.delimiter)
  return 环境
}

/** 从一条 shell 命令里提取会实际启动的程序名，用于可执行白名单比对 */
function 提取程序(命令: string): string[] {
  const 结果: string[] = []
  for (const 段 of 命令.split(/\s*(?:\|\||&&|\||;)\s*/)) {
    const 清理 = 段.trim().replace(/^[&]\s*/, '')
    if (!清理) continue
    const 匹配 = 清理.match(/^(?:"([^"]+)"|'([^']+)'|([^\s]+))/)
    const 程序 = (匹配?.[1] || 匹配?.[2] || 匹配?.[3] || '').trim()
    if (!程序) continue
    if (/^[A-Za-z_][\w.-]*$/.test(程序) && !/\.exe$/i.test(程序)) {
      // PowerShell 命令或 cmd 内建命令：按可执行名同样纳入白名单
      结果.push(程序.toLowerCase())
    } else {
      结果.push(程序.replace(/^.*[\\/]/, '').toLowerCase())
      结果.push(程序.toLowerCase())
    }
  }
  return [...new Set(结果)]
}

function 命中联网命令(命令: string): string {
  const 规则: Array<[RegExp, string]> = [
    [/\b(?:curl|wget|httpie|aria2c|bitsadmin|ftp|sftp|scp)\b/i, '下载/传输工具'],
    [/\b(?:ssh|telnet|rdesktop|mstsc)\b/i, '远程连接工具'],
    [/\b(?:ping|nslookup|tracert|tracepath|test-netconnection|tnc)\b/i, '网络探测'],
    [/\b(?:invoke-webrequest|iwr|invoke-restmethod|irm|start-bitstransfer)\b/i, 'PowerShell 联网请求'],
    [/\b(?:git\s+(?:clone|fetch|pull|push)|npm\s+(?:install|i|update|view|publish)|pnpm\s+(?:add|install|update)|yarn\s+(?:add|install|upgrade)|pip\s+install|winget|choco|scoop)\b/i, '包管理器联网'],
    [/https?:\/\//i, '命令中出现网络地址']
  ]
  for (const [正则, 名称] of 规则) {
    if (正则.test(命令)) return 名称
  }
  return ''
}

function 截断(文本: string, 上限 = 输出上限): string {
  if (文本.length <= 上限) return 文本
  return 文本.slice(0, 上限) + `\n……（输出过长，已截断，原始长度 ${文本.length} 字符）`
}

/**
 * 命令输出解码：中文 Windows 的 cmd / 部分 PowerShell 输出是 GBK（代码页 936），
 * 直接按 UTF-8 解码会满屏“������”，模型还会据此误判“目录名乱码”。
 * 先按 UTF-8 解，出现替换字符再按 GB18030 解一次。
 */
function 解码命令输出(缓冲: Buffer): string {
  const utf8 = 缓冲.toString('utf-8')
  if (!utf8.includes('\uFFFD')) return utf8
  try {
    const gb = new TextDecoder('gb18030').decode(缓冲)
    if (gb && !gb.includes('\uFFFD')) return gb
  } catch {
    // 运行环境不支持 gb18030 时保持 UTF-8 结果
  }
  return utf8
}

/**
 * 杀掉整棵进程树。
 * Windows 下 shell:true 启动的是 cmd.exe 外壳，只 kill 外壳时真正的子进程（ping / node / python）会残留，
 * 所以用 taskkill /T /F 按 pid 杀整棵树；其它平台用进程组（需要 detached 启动）。
 */
function 杀进程树(子进程: ChildProcess): void {
  const pid = 子进程.pid
  if (!pid) {
    try {
      子进程.kill('SIGKILL')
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

function 运行命令(
  命令: string,
  超时毫秒: number,
  工作目录: string,
  输出字符上限 = 输出上限,
  缓冲字节上限 = 缓冲上限字节,
  外部信号?: AbortSignal
): Promise<工具结果> {
  return new Promise<工具结果>((解决) => {
    const 开始 = Date.now()
    let 标准输出 = ''
    let 标准错误 = ''
    const 输出块: Buffer[] = []
    const 错误块: Buffer[] = []
    let 输出字节 = 0
    let 错误字节 = 0
    let 已超时 = false
    let 已结束 = false
    let 外部已中止 = false
    let 主计时器: NodeJS.Timeout | null = null
    let 兜底计时器: NodeJS.Timeout | null = null

    const 子进程 = spawn(命令, {
      cwd: 工作目录,
      shell: true,
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: 补充Git环境()
    })

    const 组装输出 = (): string => {
      if (!标准输出 && 输出块.length > 0) 标准输出 = 解码命令输出(Buffer.concat(输出块))
      if (!标准错误 && 错误块.length > 0) 标准错误 = 解码命令输出(Buffer.concat(错误块))
      const 耗时 = ((Date.now() - 开始) / 1000).toFixed(1)
      const 输出段 = [
        标准输出.trim() ? `标准输出：\n${截断(标准输出.trim(), 输出字符上限)}` : '标准输出：（空）',
        标准错误.trim() ? `标准错误：\n${截断(标准错误.trim(), 输出字符上限)}` : ''
      ]
        .filter(Boolean)
        .join('\n\n')
      return `耗时：${耗时}s\n\n${输出段}`
    }

    /** 只允许结束一次，保证 Promise 不会悬挂 */
    const 收尾 = (结果: 工具结果): void => {
      if (已结束) return
      已结束 = true
      if (主计时器) clearTimeout(主计时器)
      if (兜底计时器) clearTimeout(兜底计时器)
      解决(结果)
    }

    const 沙箱事实 = (
      退出码: number | null,
      超时: boolean,
      强制终止: boolean
    ): 智能体权限沙箱 => ({
      命令,
      是否沙箱: false,
      AppContainer: '',
      退出码,
      超时,
      强制终止
    })

    const 超时结果 = (代码: number | null | undefined, 已强制返回: boolean): 工具结果 => {
      const 耗时 = ((Date.now() - 开始) / 1000).toFixed(1)
      return {
        ok: false,
        sandbox: 沙箱事实(代码 ?? null, true, 已强制返回),
        content:
          `❌ 命令执行超时（${超时毫秒 / 1000}s），已终止${已强制返回 ? '（未等到进程完全退出，按当前输出返回）' : ''}\n` +
          `退出码：${代码 ?? '未知'}，已等待 ${耗时}s\n\n${组装输出()}`
      }
    }

    主计时器 = setTimeout(() => {
      已超时 = true
      杀进程树(子进程)
      // 兜底：残留子进程可能仍然占着管道，close 不触发，5 秒后按当前输出返回，避免整轮 Agent 卡死
      兜底计时器 = setTimeout(() => {
        收尾(超时结果(null, true))
      }, 5000)
    }, 超时毫秒)

    /** 上层限时守卫超时后会 abort；这里必须杀整棵进程树，不能让命令在后台继续写文件 */
    const 外部中止 = (): void => {
      if (已结束 || 外部已中止) return
      外部已中止 = true
      杀进程树(子进程)
      if (兜底计时器) clearTimeout(兜底计时器)
      兜底计时器 = setTimeout(() => {
        收尾({
          ok: false,
          stillRunning: true,
          sandbox: 沙箱事实(null, false, true),
          content: `❌ 命令已被上层取消（超时或用户中止），进程树已请求终止；5 秒内仍未完全退出，请先检查残留进程。\n\n${组装输出()}`
        })
      }, 5000)
    }
    if (外部信号) {
      if (外部信号.aborted) 外部中止()
      else 外部信号.addEventListener('abort', 外部中止, { once: true })
    }

    子进程.stdout?.on('data', (数据: Buffer) => {
      if (输出字节 >= 缓冲字节上限) return
      输出块.push(数据)
      输出字节 += 数据.length
    })
    子进程.stderr?.on('data', (数据: Buffer) => {
      if (错误字节 >= 缓冲字节上限) return
      错误块.push(数据)
      错误字节 += 数据.length
    })

    子进程.on('error', (错误) => {
      收尾({ ok: false, sandbox: 沙箱事实(null, false, false), content: `❌ 命令启动失败：${错误.message}` })
    })

    子进程.on('close', (代码) => {
      const 耗时 = ((Date.now() - 开始) / 1000).toFixed(1)
      if (外部已中止) {
        收尾({
          ok: false,
          stillRunning: false,
          sandbox: 沙箱事实(typeof 代码 === 'number' ? 代码 : null, false, true),
          content: `❌ 命令已被上层取消（超时或用户中止），进程树已终止（耗时 ${耗时}s）\n命令：${命令}\n\n${组装输出()}`
        })
        return
      }
      if (已超时) {
        收尾(超时结果(代码, false))
        return
      }
      const 成功 = 代码 === 0
      收尾({
        ok: 成功,
        sandbox: 沙箱事实(typeof 代码 === 'number' ? 代码 : null, false, false),
        content: `${成功 ? '✅' : '❌'} 命令执行${成功 ? '成功' : '失败'}（退出码 ${代码 ?? '未知'}，耗时 ${耗时}s）\n命令：${命令}\n\n${组装输出()}`
      })
    })
  })
}

/** AppContainer 路径：启动器负责 Job/ACL/超时，这里只做输出格式化与中文错误收敛。 */
async function 运行沙箱命令包装(
  命令: string,
  超时毫秒: number,
  工作目录: string,
  允许互联网: boolean,
  安装目录: string,
  输出字符上限 = 输出上限,
  缓冲字节上限 = 缓冲上限字节
): Promise<工具结果> {
  const 开始 = Date.now()
  const 结果 = await 运行沙箱命令(命令, 工作目录, 超时毫秒, 允许互联网, 安装目录, 缓冲字节上限)
  const 耗时 = ((Date.now() - 开始) / 1000).toFixed(1)
  const 沙箱事实 = (
    退出码: number | null,
    超时: boolean,
    强制终止: boolean
  ): 智能体权限沙箱 => ({
    命令,
    是否沙箱: true,
    AppContainer: 'XiaoM.Sandbox',
    退出码,
    超时,
    强制终止
  })
  if (结果.启动失败) return { ok: false, sandbox: 沙箱事实(null, false, false), content: 结果.启动失败 }

  const 标准输出 = 结果.标准输出.length ? 解码命令输出(结果.标准输出) : ''
  const 标准错误 = 结果.标准错误.length ? 解码命令输出(结果.标准错误) : ''
  const 输出段 = [
    标准输出.trim() ? `标准输出：\n${截断(标准输出.trim(), 输出字符上限)}` : '标准输出：（空）',
    标准错误.trim() ? `标准错误：\n${截断(标准错误.trim(), 输出字符上限)}` : ''
  ]
    .filter(Boolean)
    .join('\n\n')

  if (结果.超时 || 结果.代码 === 124) {
    return {
      ok: false,
      sandbox: 沙箱事实(typeof 结果.代码 === 'number' ? 结果.代码 : null, true, true),
      content: `❌ 命令执行超时（${超时毫秒 / 1000}s），AppContainer Job 已终止\n耗时：${耗时}s\n\n${输出段}`
    }
  }

  const 成功 = 结果.代码 === 0
  return {
    ok: 成功,
    sandbox: 沙箱事实(typeof 结果.代码 === 'number' ? 结果.代码 : null, false, false),
    content: `${成功 ? '✅' : '❌'} 命令执行${成功 ? '成功' : '失败'}（退出码 ${结果.代码 ?? '未知'}，耗时 ${耗时}s）\n命令：${命令}\n\n${输出段}`
  }
}

/** 以工作目录为起点执行 shell 命令（全部需二次确认；命令本身可访问目录之外的路径） */
export async function 执行命令(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 命令 = 取文本(参数, 'command', true).trim()
  if (!命令) return { ok: false, content: '❌ 命令不能为空' }

  const 禁止原因 = 检查绝对禁止(命令)
  if (禁止原因) {
    return { ok: false, content: `⛔ 该命令命中绝对禁止清单（${禁止原因}），神识 不会执行。` }
  }

  const 沙盒 = 读取设置().开放爪.沙盒
  const 白名单 = 读取设置().开放爪.权限.可执行白名单.map((项: string) => 项.trim().toLowerCase()).filter(Boolean)
  if (白名单.length > 0) {
    const 程序们 = 提取程序(命令)
    const 未允许 = 程序们.find((程序) => !白名单.includes(程序) && !白名单.includes(程序.replace(/^.*[\\/]/, '')))
    if (未允许) {
      return {
        ok: false,
        content: `⛔ 可执行白名单未允许「${未允许}」，本次未执行。可在 设置 → 工具权限 → 可执行白名单 添加程序名或完整路径。`
      }
    }
  }
  if (!沙盒.允许互联网) {
    const 联网 = 命中联网命令(命令)
    if (联网) {
      return {
        ok: false,
        content: `⛔ 安全边界已关闭「允许互联网」：命令命中${联网}，本次未执行。可在 设置 → 安全边界 → 允许互联网 中临时允许联网。`
      }
    }
  }
  const 默认超时 = Math.min(600000, Math.max(1000, 沙盒.命令超时毫秒 || 120000))
  const 超时毫秒 = Math.min(600000, Math.max(1000, 取数字(参数, 'timeoutMs', 默认超时)))
  const 缓冲字节上限 = Math.max(4096, Math.min(64 * 1024 * 1024, 沙盒.最大输出字节 || 缓冲上限字节))
  const 输出字符上限 = Math.max(2000, Math.floor(缓冲字节上限 / 4))
  const 风险 = 评估命令风险(命令)
  const 使用操作系统沙箱 = 沙盒.操作系统沙箱 || process.env.XIAOM_OS_SANDBOX === '1'
  const 执行说明 = 使用操作系统沙箱
    ? '本次命令在 AppContainer 沙箱中执行：默认不能访问工作区外用户文件；关闭“允许互联网”时子进程无网络。'
    : '⚠️ 不安全模式：命令以当前用户权限执行，可以访问工作目录之外的路径，请先看清完整命令。'

  const 同意 = await ctx.请求确认({
    title: '执行本地命令',
    detail: `命令：${命令}\n执行目录：${ctx.工作目录}\n超时：${超时毫秒 / 1000} 秒`,
    risk:
      `风险等级：${风险.等级}${风险.原因.length > 0 ? `（${风险.原因.join('、')}）` : '（未发现明显危险特征）'}` +
      `\n${执行说明}`,
    kind: 'command'
  })

  if (!同意) return { ok: false, content: '⛔ 用户拒绝执行该命令，本次未运行' }

  if (使用操作系统沙箱) {
    // 只把 node.exe 所在运行时目录作为窄授权，解决 AppContainer 内 npm/node 被拒；
    // 需要额外安装目录时用 XIAOM_SANDBOX_INSTALL_DIR 显式覆盖。
    return 运行沙箱命令包装(
      命令,
      超时毫秒,
      ctx.工作目录,
      沙盒.允许互联网,
      沙箱运行时目录(),
      输出字符上限,
      缓冲字节上限
    )
  }

  return 运行命令(命令, 超时毫秒, ctx.工作目录, 输出字符上限, 缓冲字节上限, ctx.signal)
}

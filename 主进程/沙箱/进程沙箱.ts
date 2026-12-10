import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'

export interface 沙箱运行结果 {
  代码: number | null
  标准输出: Buffer
  标准错误: Buffer
  超时: boolean
  中止?: boolean
  启动失败?: string
}

export interface 沙箱最近运行 {
  时间: number
  命令: string
  工作目录: string
  退出码: number | null
  超时: boolean
  耗时毫秒: number
  启动失败: string
  输出字节: number
}

export interface 沙箱操作记录 extends 沙箱最近运行 {
  id: string
  输出摘要: string
}

let 最近运行: 沙箱最近运行 | null = null

const 最大操作记录 = 60
let 操作记录: 沙箱操作记录[] = []

/** 读最近一次沙箱命令；只保留摘要，不保留完整输出 */
export function 沙箱最近运行(): 沙箱最近运行 | null {
  return 最近运行 ? { ...最近运行 } : null
}

/** 读沙箱逐步操作日志，最新的在前；只给摘要，不把完整输出带回界面 */
export function 沙箱最近操作(): 沙箱操作记录[] {
  return 操作记录.map((项) => ({ ...项 }))
}

function 截断输出摘要(标准输出: Buffer, 标准错误: Buffer): string {
  const 输出 = 标准输出.toString('utf-8').trim()
  const 错误 = 标准错误.toString('utf-8').trim()
  const 合并 = [输出, 错误].filter(Boolean).join('\n--- stderr ---\n')
  return 合并.slice(0, 500)
}

/** 沙箱运行环境快照（不含设置项，设置由 IPC 层叠加） */
export function 沙箱环境快照(): {
  平台: string
  AppContainer: string
  启动器路径: string
  启动器已就绪: boolean
  运行时目录: string
  最近运行: 沙箱最近运行 | null
  最近操作: 沙箱操作记录[]
} {
  const 启动器 = 沙箱启动器路径()
  return {
    平台: process.platform,
    AppContainer: 'XiaoM.Sandbox',
    启动器路径: 启动器,
    启动器已就绪: Boolean(启动器 && fs.existsSync(启动器)),
    运行时目录: 沙箱运行时目录(),
    最近运行: 沙箱最近运行(),
    最近操作: 沙箱最近操作()
  }
}

/** 沙箱工作目录只接受本机绝对目录；UNC、网络盘和不存在目录直接拒绝，不回退旧路径。 */
export function 检查沙箱目录(目录: string): string {
  const 文本 = String(目录 || '').trim()
  if (!文本) return '❌ 沙箱工作目录为空，本次未执行命令。'
  if (文本.startsWith('\\\\')) {
    return '❌ 工作目录是 UNC/网络路径，AppContainer 沙箱不支持；请切换到本机目录，或显式关闭操作系统沙箱。'
  }
  try {
    const 绝对 = path.resolve(文本)
    const 信息 = fs.statSync(绝对)
    if (!信息.isDirectory()) return '❌ 工作目录不是目录：' + 绝对
  } catch {
    return '❌ 工作目录不存在或不可访问：' + 文本
  }
  return ''
}

let 缓存运行时目录: string | undefined

/**
 * Node/npm 的窄授权目录。
 *
 * AppContainer 默认读不到用户目录里的 node.exe；把 node.exe 所在目录作为
 * `--install-dir` 传给启动器，只授 RX，不把整个源码根/安装根塞进去。
 * 显式设置 XIAOM_SANDBOX_INSTALL_DIR 时优先使用调用者指定的目录。
 */
export function 沙箱运行时目录(): string {
  if (缓存运行时目录 !== undefined) return 缓存运行时目录
  缓存运行时目录 = ''
  const 显式 = String(process.env.XIAOM_SANDBOX_INSTALL_DIR || '').trim()
  if (显式) {
    try {
      if (fs.statSync(显式).isDirectory()) 缓存运行时目录 = path.resolve(显式)
    } catch {
      // 显式目录不存在时不回退猜测，保持空值并让调用方按原逻辑执行
    }
    return 缓存运行时目录
  }
  if (process.platform !== 'win32') return 缓存运行时目录

  const 候选 = String(process.env.PATH || '')
    .split(path.delimiter)
    .map((项) => 项.trim().replace(/^"|"$/g, ''))
    .filter(Boolean)
  for (const 目录 of 候选) {
    try {
      if (!fs.existsSync(path.join(目录, 'node.exe'))) continue
      // 只授 node 安装目录；盘符根、Windows、用户根这类大目录不自动授权。
      const 规范化 = path.resolve(目录)
      const 小写 = 规范化.toLowerCase()
      if (['c:\\', 'c:\\windows', 'c:\\program files', 'c:\\program files (x86)'].includes(小写)) continue
      缓存运行时目录 = 规范化
      return 缓存运行时目录
    } catch {
      // PATH 中某个目录不可访问时继续找下一个
    }
  }
  return 缓存运行时目录
}

/** 找到随包的沙箱启动器；开发态按 dist-main 相对路径回退。 */
export function 沙箱启动器路径(): string {
  const 覆盖 = String(process.env.XIAOM_SANDBOX_HELPER || '').trim()
  if (覆盖 && fs.existsSync(覆盖)) return 覆盖

  const 打包 = path.join(String(process.resourcesPath || ''), '沙箱', '沙箱启动器.exe')
  if (fs.existsSync(打包)) return 打包

  const 开发 = path.join(__dirname, '../../../资源/沙箱/沙箱启动器.exe')
  if (fs.existsSync(开发)) return 开发

  return ''
}

/**
 * 通过 AppContainer 启动器执行命令。
 * 注意：这里只负责启动和收集原始字节；退出码/超时/中文错误由调用方解释。
 */
export function 运行沙箱命令(
  命令: string,
  工作目录: string,
  超时毫秒: number,
  允许互联网: boolean,
  安装目录 = '',
  最大输出字节 = 64 * 1024 * 1024,
  signal?: AbortSignal
): Promise<沙箱运行结果> {
  return new Promise((原始解决) => {
    const 开始 = Date.now()
    const 解决 = (结果: 沙箱运行结果): void => {
      const 结束 = Math.max(0, Date.now() - 开始)
      最近运行 = {
        时间: 开始,
        命令: String(命令 || '').slice(0, 300),
        工作目录,
        退出码: 结果.代码 ?? null,
        超时: Boolean(结果.超时),
        耗时毫秒: 结束,
        启动失败: String(结果.启动失败 || '').slice(0, 400),
        输出字节: 结果.标准输出.length + 结果.标准错误.length
      }
      操作记录.unshift({
        id: crypto.randomUUID(),
        ...最近运行,
        输出摘要: 截断输出摘要(结果.标准输出, 结果.标准错误)
      })
      if (操作记录.length > 最大操作记录) 操作记录 = 操作记录.slice(0, 最大操作记录)
      原始解决(结果)
    }
    const 启动器 = 沙箱启动器路径()
    if (!启动器) {
      解决({
        代码: null,
        标准输出: Buffer.alloc(0),
        标准错误: Buffer.alloc(0),
        超时: false,
        启动失败: `❌ 找不到沙箱启动器（资源/沙箱/沙箱启动器.exe）。请重新构建或检查安装包，本次未执行命令。`
      })
      return
    }

    const 目录错误 = 检查沙箱目录(工作目录)
    if (目录错误) {
      解决({
        代码: null,
        标准输出: Buffer.alloc(0),
        标准错误: Buffer.alloc(0),
        超时: false,
        启动失败: 目录错误
      })
      return
    }
    const 实际工作目录 = path.resolve(工作目录)

    const 参数 = [
      '--cwd',
      实际工作目录,
      '--timeout-ms',
      String(超时毫秒),
      '--allow-internet',
      允许互联网 ? '1' : '0'
    ]
    if (安装目录) 参数.push('--install-dir', 安装目录)
    参数.push('--', 命令)

    let 子进程: ChildProcess
    try {
      子进程 = spawn(启动器, 参数, {
        windowsHide: true,
        env: {
          ...process.env,
          // AppContainer 没有 C:\ 根的遍历权，Node 的 realpath 会 lstat C:\。
          // 这两个开关让 Node 跳过 realpath，避免脚本启动直接 EPERM。
          NODE_OPTIONS: [process.env.NODE_OPTIONS, '--preserve-symlinks', '--preserve-symlinks-main']
            .filter(Boolean)
            .join(' ')
        },
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (错误) {
      解决({
        代码: null,
        标准输出: Buffer.alloc(0),
        标准错误: Buffer.alloc(0),
        超时: false,
        启动失败: `❌ 沙箱启动器启动失败：${错误 instanceof Error ? 错误.message : String(错误)}`
      })
      return
    }

    const 输出块: Buffer[] = []
    const 错误块: Buffer[] = []
    let 输出字节 = 0
    let 错误字节 = 0
    let 超时 = false
    let 已结束 = false
    let 兜底计时器: NodeJS.Timeout | null = null

    const 收尾 = (代码: number | null, 启动失败?: string): void => {
      if (已结束) return
      已结束 = true
      if (兜底计时器) clearTimeout(兜底计时器)
      解决({
        代码,
        标准输出: Buffer.concat(输出块),
        标准错误: Buffer.concat(错误块),
        超时,
        启动失败
      })
    }

    let 已中止 = false
    const 中止 = (): void => {
      if (已结束 || 已中止) return
      已中止 = true
      try {
        子进程.kill()
      } catch {
        // 启动器已退出时忽略
      }
      // 给启动器 3 秒清理 Job，再按“已中止”收尾，避免命令工具一直等
      setTimeout(() => {
        if (已结束) return
        已结束 = true
        if (兜底计时器) clearTimeout(兜底计时器)
        解决({
          代码: null,
          标准输出: Buffer.concat(输出块),
          标准错误: Buffer.concat(错误块),
          超时: true,
          中止: true,
          启动失败: '命令已被用户停止'
        })
      }, 3000)
    }
    if (signal) {
      if (signal.aborted) 中止()
      else signal.addEventListener('abort', 中止, { once: true })
    }

    子进程.stdout?.on('data', (块: Buffer) => {
      if (输出字节 >= 最大输出字节) return
      const 剩余 = 最大输出字节 - 输出字节
      输出块.push(块.length > 剩余 ? 块.subarray(0, 剩余) : 块)
      输出字节 += Math.min(块.length, 剩余)
    })
    子进程.stderr?.on('data', (块: Buffer) => {
      if (错误字节 >= 最大输出字节) return
      const 剩余 = 最大输出字节 - 错误字节
      错误块.push(块.length > 剩余 ? 块.subarray(0, 剩余) : 块)
      错误字节 += Math.min(块.length, 剩余)
    })
    子进程.on('error', (错误) => {
      收尾(null, `❌ 沙箱启动器异常：${错误.message}`)
    })
    子进程.on('close', (代码) => {
      收尾(typeof 代码 === 'number' ? 代码 : null)
    })

    // 启动器自己会按超时杀 Job；这里只防启动器本身卡死。
    兜底计时器 = setTimeout(() => {
      超时 = true
      try {
        子进程.kill()
      } catch {
        //
      }
    }, Math.max(1000, 超时毫秒) + 5000)
  })
}

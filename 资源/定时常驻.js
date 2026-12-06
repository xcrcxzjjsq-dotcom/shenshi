/* 神识轻量定时守护（Node 模式运行，不创建窗口、不占用渲染进程）。
   它只做三件事：读本机任务表、到点拉起一次 --run-task、等子进程退出后继续待命。 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { spawn } = require('child_process')

function 取参数(名) {
  const 前缀 = `--${名}=`
  const 命中 = process.argv.find((x) => x.startsWith(前缀))
  return 命中 ? 命中.slice(前缀.length) : ''
}

const 数据库路径 = 取参数('db')
const 主程序 = 取参数('exe')
const 工作目录 = 取参数('cwd')
const 是否安装版 = 取参数('packaged') === '1'
const 日志路径 = path.join(path.dirname(数据库路径), '定时常驻执行器.log')
const 租约目录 = path.join(path.dirname(数据库路径), '..', '调度租约')

function 租约文件(scope) {
  const hash = crypto.createHash('sha256').update(scope).digest('hex')
  return path.join(租约目录, `${hash}.json`)
}

function 租约有效(scope) {
  try {
    const lease = JSON.parse(fs.readFileSync(租约文件(scope), 'utf-8'))
    return Boolean(lease && lease.scope === scope && Number(lease.expiresAt) > Date.now())
  } catch {
    return false
  }
}

function 写日志(文本) {
  try {
    fs.mkdirSync(path.dirname(日志路径), { recursive: true })
    fs.appendFileSync(日志路径, `${new Date().toISOString()} ${文本}\n`)
  } catch {
    // 日志失败不影响执行
  }
}

function 找驱动() {
  if (process.env.SHENSHI_SQLITE) return require(process.env.SHENSHI_SQLITE)
  const 资源根 = process.resourcesPath || path.join(path.dirname(主程序), 'resources')
  const 候选 = [
    path.join(资源根, 'app.asar', 'node_modules', 'better-sqlite3'),
    path.join(资源根, 'app.asar.unpacked', 'node_modules', 'better-sqlite3'),
    path.join(工作目录, 'node_modules', 'better-sqlite3')
  ]
  for (const 路径 of 候选) {
    try {
      if (路径 && fs.existsSync(路径)) return require(路径)
    } catch {
      // 试下一个
    }
  }
  return require('better-sqlite3')
}

let 库
try {
  // 需要写租约失效的“运行中”任务，不能再用 readonly；异常退出后由守护自己回收。
  库 = 找驱动()(数据库路径, { fileMustExist: true, timeout: 5_000 })
} catch (错误) {
  写日志(`打开数据库失败：${错误 && 错误.message}`)
  process.exit(1)
}

/** 回收租约失效的“运行中”任务；把状态置失败并保留原 next_run，下一次循环会重新到期执行 */
function 回收僵死任务() {
  try {
    const 行 = 库.prepare("select id from 定时任务表 where last_status = '运行中'").all()
    for (const 项 of 行) {
      if (租约有效(`timed:${String(项.id)}`)) continue
      const 更新 = 库
        .prepare(
          `update 定时任务表 set last_status = '失败', last_result = ?, fail_count = fail_count + 1
           where id = ? and last_status = '运行中'`
        )
        .run('上次执行被中断（常驻执行器回收失效租约）', String(项.id))
      if (Number(更新.changes) > 0) 写日志(`回收失效租约任务 ${项.id}`)
    }
  } catch (错误) {
    写日志(`回收失效租约任务失败：${错误 && 错误.message}`)
  }
}

function 取到期任务() {
  try {
    回收僵死任务()
    const 现在 = Date.now()
    const 行 = 库
      .prepare(
        "select id from 定时任务表 where enabled = 1 and next_run > 0 and next_run <= ? and coalesce(last_status, '') <> '运行中'"
      )
      .all(现在)
    return 行.map((x) => String(x.id))
  } catch (错误) {
    写日志(`读取任务失败：${错误 && 错误.message}`)
    return []
  }
}

/** 是否还有启用且待执行的定时任务；全部删除/停用后守护不应永久占着进程 */
function 有启用任务() {
  try {
    const 行 = 库.prepare('select count(*) as n from 定时任务表 where enabled = 1 and next_run > 0').get()
    return Number(行 && 行.n) > 0
  } catch {
    return true // 读失败时保守不退，避免数据库临时故障导致守护误退
  }
}

function 退出守护() {
  try {
    const 标记 = path.join(path.dirname(数据库路径), '定时常驻执行器.pid')
    fs.rmSync(标记, { force: true })
  } catch {
    // 标记删除失败不影响退出
  }
  try {
    库.close()
  } catch {
    // 已关闭时忽略
  }
  写日志('无启用定时任务，常驻执行器退出')
  process.exit(0)
}

const 排队中 = new Set()
const 队列 = []
let 正在执行 = false

function 入队(id) {
  if (排队中.has(id)) return
  排队中.add(id)
  队列.push(id)
}

function 清理目录(目录) {
  try {
    fs.rmSync(目录, { recursive: true, force: true, maxRetries: 3 })
  } catch {
    // 临时目录留给系统清理
  }
}

// 一次只跑一个任务：避免多个 --run-task 抢同一把单实例锁，也避免同时拉起多份模型占内存。
function 执行队列() {
  if (正在执行) return
  const id = 队列.shift()
  if (!id) return
  正在执行 = true
  const 用户目录 = path.join(os.tmpdir(), 'shenshi-run-task', `${id}-${Date.now()}`)
  const 环境 = { ...process.env }
  delete 环境.ELECTRON_RUN_AS_NODE
  const 参数 = 是否安装版 ? [] : ['.']
  参数.push('--run-task', id, `--user-data-dir=${用户目录}`)
  写日志(`启动任务 ${id}`)
  let 子
  const 收尾 = (说明) => {
    if (说明) 写日志(说明)
    排队中.delete(id)
    正在执行 = false
    清理目录(用户目录)
    setTimeout(执行队列, 400)
  }
  try {
    子 = spawn(主程序, 参数, { cwd: 工作目录, env: 环境, stdio: 'ignore', windowsHide: true })
  } catch (错误) {
    收尾(`启动失败 ${id}：${错误 && 错误.message}`)
    return
  }
  子.on('exit', (代码) => 收尾(`任务结束 ${id}，退出码 ${代码}`))
  子.on('error', (错误) => 收尾(`子进程错误 ${id}：${错误 && 错误.message}`))
}

写日志(`常驻执行器启动 pid=${process.pid}`)
function 循环() {
  for (const id of 取到期任务()) 入队(id)
  执行队列()
  if (!正在执行 && 队列.length === 0 && !有启用任务()) {
    退出守护()
    return
  }
  setTimeout(循环, 30_000)
}
循环()

process.on('uncaughtException', (错误) => 写日志(`未捕获异常：${错误 && 错误.stack}`))
process.on('unhandledRejection', (错误) => 写日志(`未处理拒绝：${错误 && 错误.message}`))

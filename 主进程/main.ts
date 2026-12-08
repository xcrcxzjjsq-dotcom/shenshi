import { app, BrowserWindow, dialog, Menu, nativeTheme } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { 组装内核, 内核就绪 } from './启动装配'
import { 内核宿主 } from './内核/实例'
import { 取能力 } from './内核/能力'
import { 收尾遗留任务 } from './数据层/任务仓库'
import { 自动备份数据 } from './数据层/导出'
import { 注册IPC, 应用自有网关设置 } from './ipc'
import { 注册快速窗Ipc } from './快速窗'
import { 注册浮窗Ipc } from './浮窗'
import { 注册页面浮窗Ipc } from './页面浮窗'
import { 启动检查更新 } from './更新/启动检查'
import { 同步原生主题 } from './界面/原生主题'
import { 写崩溃日志 } from './诊断/诊断'
import { 转中文错误 } from '../共享/中文错误'
import { 设置启动状态 } from './启动状态'
import { 停止全部本地运行时 } from './模型中枢/运行时'
import { 收尾遗留定时任务 } from './定时/定时仓库'
import { 同步全部后台任务 } from './定时/Windows计划任务'
import { 运行后台模式 } from './启动/后台入口'
import {
  创建主窗口,
  创建托盘,
  界面是否就绪,
  注册全局热键,
  显示主窗口,
  释放界面资源,
  准备会话缓存目录,
  设正在退出
} from './启动/主窗口'

// 设置能力经内核派发，调用方 '内核'
const 读取设置 = 取能力<typeof import('./数据层/设置仓库').读取设置>('数据层.读取设置', '内核')

// 数据库能力经内核派发，调用方 '内核'
const 关闭数据库 = 取能力<typeof import('./数据层/数据库').关闭数据库>('数据层.关闭', '内核')

// 上次运行中无法释放的缓存，启动时再删；同样走能力派发
const 清理待清理缓存 = 取能力<typeof import('./数据层/缓存清理').清理待清理缓存>('数据层.清理待清理缓存', '内核')

// 网关启停走能力派发，调用方固定为 '内核'（main.ts 是内核宿主）。
// typeof import 只为拿签名，编译后不留运行时依赖。
const 启动自有网关 = 取能力<typeof import('./自有网关/管理').启动自有网关>('自有网关.启动', '内核')

const 停止自有网关 = 取能力<typeof import('./自有网关/管理').停止自有网关>('自有网关.停止', '内核')

const 后台守护 = process.argv.includes('--executor-daemon')
const 开机拉活 = process.argv.includes('--executor-launch')
const 自验证 = process.argv.includes('--self-verify')
if (自验证) {
  const 临时根 = String(process.env.XM_DATA_ROOT || '').trim()
  if (临时根 && path.isAbsolute(临时根)) {
    app.setPath('userData', path.join(临时根, 'Electron用户数据'))
  }
}
if (后台守护) app.disableHardwareAcceleration()
const 后台任务id = (() => {
  const 位置 = process.argv.indexOf('--run-task')
  return 位置 >= 0 ? String(process.argv[位置 + 1] || '').trim() : ''
})()
const 仅后台任务 = Boolean(后台任务id)

// Chromium 沙箱保留默认开启；渲染进程与网页视图分别声明 sandbox，避免全局关闭后
// 连内置浏览器的 sandbox:true 也一起失效。

// Chromium 的 Cache / Code Cache / GPU 缓存都挂在 sessionData 下；
// 在单实例锁与 app ready 之前改到软件数据目录，保证打包后默认缓存不落 AppData。
准备会话缓存目录()

const 单实例锁 = 后台守护 || 开机拉活 || 自验证 ? true : app.requestSingleInstanceLock()
if (!单实例锁) {
  app.quit()
} else {
  if (仅后台任务) {
    // 无窗口任务拿到锁后立刻释放，避免用户在任务运行的几十秒内打不开前台窗口。
    // 释放后若前台程序启动，SQLite 的 WAL 与忙等待会处理两边短暂的并发写入；
    // 前台调度看到 last_status=运行中 会跳过同一条任务。
    app.releaseSingleInstanceLock()
  }
  if (!后台守护) {
    app.on('second-instance', () => {
      // 首次启动还没注册 IPC / 建数据库时，第二次启动不能抢先创建窗口
      if (!界面是否就绪()) return
      显示主窗口()
    })
  }

  app.whenReady().then(async () => {
    try {
      // 数据根 / 数据库 / 密钥迁移 / 任务域表初始化都已进内核，按依赖图排序启动；
      // 数据层是关键模块，失败会由 组装内核() 抛错，落到本函数的 catch 里弹框退出
      await 组装内核()
      // 上次运行中锁住的缓存目录，趁本次启动尚未创建窗口时再试一次
      if (!仅后台任务 && !后台守护 && !开机拉活) 清理待清理缓存()
      // 这两个收尾动作要读数据库，必须排在内核启动之后
      if (!开机拉活 && !后台守护 && !仅后台任务) 收尾遗留任务()
      if (!仅后台任务 && !后台守护 && !开机拉活) 收尾遗留定时任务()
    } catch (错误) {
      const 信息 = 转中文错误(错误)
      if (!仅后台任务 && !后台守护 && !自验证) dialog.showErrorBox('神识 启动失败', 信息)
      app.quit()
      return
    }

    if (自验证) {
      try {
        注册IPC()
        const { 运行视觉验证 } = await import('./自改造/视觉验证')
        const 结果 = await 运行视觉验证()
        app.exit(结果.ok ? 0 : 1)
      } catch (错误) {
        const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
        const 结果文件 = String(process.env.XM_VERIFY_RESULT || '').trim()
        if (结果文件) {
          try {
            fs.mkdirSync(path.dirname(结果文件), { recursive: true })
            fs.writeFileSync(
              结果文件,
              JSON.stringify({ ok: false, 说明: `自验证启动失败：${文本}`, 截图: '', 控制台错误: [] }, null, 2),
              'utf8'
            )
          } catch {
            // 父进程只能看到退出码
          }
        }
        app.exit(1)
      }
      return
    }

    if (await 运行后台模式({ 后台守护, 开机拉活, 仅后台任务, 后台任务id })) return

    注册IPC()
    Menu.setApplicationMenu(null)
    同步原生主题()
    nativeTheme.on('updated', () => 同步原生主题())
    创建主窗口()
    设置启动状态('网关启动', '主窗口已打开，正在拉起自有网关')
    void (async () => {
      let 网关错误 = ''
      try {
        const 状态 = await 启动自有网关()
        if (!状态.running) {
          网关错误 = 状态.error || '网关未运行'
          写崩溃日志('神识 自有网关启动失败', 网关错误)
        }
      } catch (错误) {
        网关错误 = 错误 instanceof Error ? 错误.message : String(错误)
        写崩溃日志('神识 自有网关启动异常', 网关错误)
      }
      设置启动状态(
        网关错误 ? '部分失败' : '就绪',
        网关错误 ? '主窗口可用；自有网关启动失败，可在设置里查看并重试' : '主窗口与自有网关已就绪',
        网关错误
      )
    })()
    创建托盘()
    注册全局热键()
    ;(app as unknown as NodeJS.EventEmitter).on('自有网关:重设热键', 注册全局热键)
    注册快速窗Ipc()
    注册浮窗Ipc()
    注册页面浮窗Ipc()
    // 窗口已建好，把内核里的调度模块推到「就绪」：提醒/任务域/连接器/定时/情报从此刻开始
    await 内核就绪()
    try {
      const 内核快照 = 内核宿主.当前?.健康()
      if (内核快照 && 内核快照.统计.失败数 > 0) {
        设置启动状态(
          '部分失败',
          `内核 ${内核快照.统计.就绪数}/${内核快照.统计.模块数} 个模块就绪，${内核快照.统计.失败数} 个失败；可在 设置 → 运行环境 → 内核健康 查看`,
          内核快照.模块
            .filter((项) => 项.状态 === '失败')
            .map((项) => `${项.名称}：${项.错误 || '未知错误'}`)
            .join('；')
        )
      }
    } catch (错误) {
      写崩溃日志('读取内核健康失败', 错误 instanceof Error ? 错误.message : String(错误))
    }
    setTimeout(() => {
      void 同步全部后台任务()
        .then((结果) => {
          if (!结果.ok && 结果.失败.length > 0) {
            写崩溃日志('定时任务登记未全部成功', 结果.失败.join('\n'))
          }
        })
        .catch((错误) => 写崩溃日志('同步定时任务失败', 错误 instanceof Error ? 错误.message : String(错误)))
    }, 2500)
    void 启动检查更新(读取设置())

    // 每天首次启动在后台留一份快照，放到系统用户数据目录，部署或清理安装目录都带不走。
    setTimeout(() => {
      try {
        自动备份数据()
      } catch (错误) {
        写崩溃日志('启动自动备份失败', 错误 instanceof Error ? 错误.message : String(错误))
      }
    }, 30000)

    // 本地运行时：由保活调度按「常驻保留」和当前硬件按需加载，不再拉起外部 llama-server
    try {
      应用自有网关设置(读取设置())
    } catch (错误) {
      写崩溃日志('读取本地运行时设置失败', 错误 instanceof Error ? 错误.message : String(错误))
    }

    // 设置保存成功后由注册层发信号，应用级副作用回到这里统一执行
    app.on('设置:应用自有网关' as never, (...参数: unknown[]) => {
      try {
        应用自有网关设置(参数[0] as Parameters<typeof 应用自有网关设置>[0])
      } catch (错误) {
        写崩溃日志('应用自有网关设置失败', 错误 instanceof Error ? 错误.message : String(错误))
      }
    })

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) 创建主窗口()
      else 显示主窗口()
    })
  })
}

app.on('window-all-closed', () => {
  // 主窗口关闭时已隐藏到托盘，不会真正走到这里；保留空处理器是为了防止 Electron 默认退出。
})

let 退出清理已开始 = false
let 退出清理已完成 = false

async function 执行退出清理(): Promise<void> {
  释放界面资源()
  try {
    const { 关闭语义服务 } = await import('./编码/语义')
    关闭语义服务()
  } catch {
    // 语义服务未启动或已随子进程退出
  }
  // 内核逆序停止全部模块（调度在这里统一收手），不再逐个调各域的停止函数
  if (内核宿主.当前) await 内核宿主.当前.停止().catch(() => undefined)
  await 停止自有网关()
  await 停止全部本地运行时().catch(() => undefined)
  关闭数据库()
}

app.on('before-quit', (事件) => {
  设正在退出(true)
  if (退出清理已完成) return
  事件.preventDefault()
  if (退出清理已开始) return
  退出清理已开始 = true
  void 执行退出清理()
    .catch((错误) => 写崩溃日志('退出清理失败', 错误 instanceof Error ? 错误.message : String(错误)))
    .finally(() => {
      退出清理已完成 = true
      app.quit()
    })
})

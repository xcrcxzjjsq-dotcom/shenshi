/**
 * 主窗口、托盘与全局热键。
 *
 * main.ts 只保留进程生命周期；窗口创建、权限、导航、托盘和热键集中在这里，
 * 避免启动流程和界面细节继续堆在一个文件里。
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, Menu, shell, Tray, globalShortcut } from 'electron'
import { 打开设置窗口 } from '../设置窗口'
import { 显示快速窗 } from '../快速窗'
import { 安全门槛启用 } from '../../共享/安全门槛'
import { 初始化快捷键 } from '../界面/快捷键'
import { 标记透明窗口 } from '../界面/原生主题'
import { 写崩溃日志 } from '../诊断/诊断'
import { 取能力 } from '../内核/能力'
import { 绑定主窗口 } from '../基础/事件总线'

const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '内核')

let 主窗口: BrowserWindow | null = null
let 托盘: Tray | null = null
let 界面已就绪 = false
let 已提示托盘 = false
let 正在退出 = false

// 开发模式以 VITE_DEV_SERVER_URL 是否存在为准：electron 在本工程结构下 isPackaged 会误报 true
const 是否开发 = !!process.env.VITE_DEV_SERVER_URL

export function 取主窗口(): BrowserWindow | null {
  return 主窗口
}

export function 界面是否就绪(): boolean {
  return 界面已就绪
}

export function 设正在退出(值: boolean): void {
  正在退出 = 值
}

export function 销毁托盘(): void {
  托盘?.destroy()
  托盘 = null
}

function 图标路径(): string {
  return path.join(app.getAppPath(), '资源', '神识标识.png')
}

/** 开发模式下只允许停留在 Vite 服务的同源地址，不能用 startsWith 放过 localhost.evil.com */
function 同源地址(甲: string, 乙: string): boolean {
  try {
    return new URL(甲).origin === new URL(乙).origin
  } catch {
    return false
  }
}

function 进程地址(): string {
  return process.env.VITE_DEV_SERVER_URL ?? 'file://'
}

/** 从托盘恢复主窗口；窗口被真正销毁时重新创建 */
export function 显示主窗口(): void {
  if (!主窗口 || 主窗口.isDestroyed()) {
    创建主窗口()
    return
  }
  if (主窗口.isMinimized()) 主窗口.restore()
  主窗口.show()
  主窗口.focus()
}

/** 呼出主窗口并打开设置抽屉（OpenClaw 的 Ctrl+Alt+; 行为） */
function 打开设置界面(): void {
  显示主窗口()
  setTimeout(() => 打开设置窗口({ 页: '通用' }), 120)
}

/** 全局热键/托盘用：窗口已可见则隐藏，否则呼出并聚焦 */
function 切换主窗口(): void {
  if (!主窗口 || 主窗口.isDestroyed()) {
    创建主窗口()
    return
  }
  if (主窗口.isVisible() && 主窗口.isFocused()) {
    主窗口.hide()
    return
  }
  显示主窗口()
}

function 显示并派发语音事件(): void {
  显示主窗口()
  const 窗口 = 主窗口
  if (!窗口 || 窗口.isDestroyed()) return
  setTimeout(() => {
    if (窗口.isDestroyed()) return
    void 窗口.webContents
      .executeJavaScript("window.dispatchEvent(new Event('神识:语音快捷键')); true", true)
      .catch(() => {})
  }, 320)
}

/** 注册全局呼出热键；重复注册前先清空，避免热键残留 */
export function 注册全局热键(): void {
  初始化快捷键({
    切换主窗口: () => 切换主窗口(),
    语音输入: () => 显示并派发语音事件(),
    打开设置: () => 打开设置界面(),
    快速提问: () => 显示快速窗()
  })
}

export function 创建托盘(): void {
  if (托盘) return
  try {
    托盘 = new Tray(图标路径())
  } catch (错误) {
    写崩溃日志('托盘创建失败', 错误 instanceof Error ? 错误.message : String(错误))
    return
  }
  托盘.setToolTip('神识 · 本地 AI 助手')
  托盘.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开神识', click: 显示主窗口 },
      { label: '快速提问', click: 显示快速窗 },
      { label: '显示 / 隐藏（Ctrl+Alt+Space）', click: 切换主窗口 },
      { type: 'separator' },
      {
        label: '退出神识',
        click: () => {
          正在退出 = true
          app.quit()
        }
      }
    ])
  )
  托盘.on('click', 显示主窗口)
  托盘.on('double-click', 显示主窗口)
}

export function 创建主窗口(): void {
  界面已就绪 = false
  const 窗口 = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    show: false,
    title: '神识',
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    autoHideMenuBar: true,
    icon: 图标路径(),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: 安全门槛启用,
      webviewTag: true,
      spellcheck: false,
      webSecurity: 安全门槛启用
    }
  })
  标记透明窗口(窗口)
  窗口.setMenuBarVisibility(false)

  // 硬件权限由内核统一放行：本机单用户，界面自身能力不再单独设开关；通知与剪贴板仍受对应功能设置约束
  窗口.webContents.session.setPermissionRequestHandler((_内容, 权限, 回调, _详情) => {
    if (!安全门槛启用) return 回调(true)
    const 权限名: string = 权限
    const 设置 = 读取设置().开放爪
    if (权限名 === 'media') return 回调(true)
    if (权限名 === 'geolocation') return 回调(true)
    if (权限名 === 'notifications') return 回调(Boolean(设置.常规.显示通知))
    if (权限名 === 'display-capture') return 回调(true)
    if (权限名 === 'clipboard-read' || 权限名 === 'clipboard-sanitized-write') {
      return 回调(设置.沙盒.剪贴板 !== '禁止')
    }
    if (权限名 === 'fullscreen' || 权限名 === 'pointerLock') return 回调(true)
    return 回调(false)
  })
  窗口.webContents.session.setPermissionCheckHandler((_内容, 权限, _来源, _详情) => {
    if (!安全门槛启用) return true
    const 权限名: string = 权限
    const 设置 = 读取设置().开放爪
    if (权限名 === 'media') return true
    if (权限名 === 'geolocation') return true
    if (权限名 === 'notifications') return Boolean(设置.常规.显示通知)
    if (权限名 === 'display-capture') return true
    if (权限名 === 'clipboard-read' || 权限名 === 'clipboard-sanitized-write') {
      return 设置.沙盒.剪贴板 !== '禁止'
    }
    if (权限名 === 'fullscreen' || 权限名 === 'pointerLock') return true
    return false
  })
  主窗口 = 窗口
  绑定主窗口(窗口)

  窗口.once('ready-to-show', () => {
    界面已就绪 = true
    窗口.show()
  })

  // 外链一律交给系统浏览器，避免在应用内打开未知页面
  窗口.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  窗口.webContents.on('will-navigate', (事件, url) => {
    if (!安全门槛启用) return
    // 只允许停留在应用自己的页面：开发模式限定为 Vite 地址，打包后限定为入口 index.html
    const 允许地址 = 是否开发 ? 进程地址() : pathToFileURL(path.join(app.getAppPath(), 'dist-renderer', 'index.html')).href
    const 允许停留 = 是否开发
      ? 同源地址(url, 允许地址)
      : url === 允许地址 || url.startsWith(`${允许地址}?`) || url.startsWith(`${允许地址}#`)
    if (允许停留) return
    事件.preventDefault()
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  })

  // 点窗口右上角关闭时不退出进程，只隐藏到系统托盘；托盘菜单「退出神识」或 app.quit 才真正退出。
  窗口.on('close', (事件) => {
    if (正在退出) return
    事件.preventDefault()
    窗口.hide()
    创建托盘()
    if (!已提示托盘 && process.platform === 'win32') {
      已提示托盘 = true
      try {
        托盘?.displayBalloon({ title: '神识 仍在后台运行', content: '需要时点系统托盘图标即可恢复窗口。' })
      } catch {
        // 部分系统不支持气泡通知，忽略即可
      }
    }
  })

  窗口.on('closed', () => {
    主窗口 = null
  })

  窗口.webContents.on('render-process-gone', (_事件, 详情) => {
    写崩溃日志('界面进程退出', `${详情.reason}（exitCode ${详情.exitCode}）`, { 窗口: String(窗口.id) })
    if (窗口.isDestroyed()) return
    void dialog.showMessageBox(窗口, {
      type: 'error',
      title: '界面进程异常',
      message: '界面进程已退出，可重新加载窗口恢复。',
      buttons: ['重新加载', '关闭']
    }).then((结果) => {
      if (结果.response === 0 && !窗口.isDestroyed()) 窗口.reload()
    })
  })

  const 开发地址 = process.env.VITE_DEV_SERVER_URL
  if (是否开发 && 开发地址) {
    void 窗口.loadURL(开发地址)
  } else {
    void 窗口.loadFile(path.join(app.getAppPath(), 'dist-renderer', 'index.html'))
  }
}

/** 退出时释放托盘与全局热键 */
export function 释放界面资源(): void {
  globalShortcut.unregisterAll()
  销毁托盘()
}

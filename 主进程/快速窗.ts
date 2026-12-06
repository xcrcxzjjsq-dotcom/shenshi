import path from 'node:path'
import { app, BrowserWindow, ipcMain, screen, type IpcMainInvokeEvent } from 'electron'
import { 广播, 频道, 获取主窗口 } from './基础/事件总线'
import { 注册通道 } from './注册/基础'

/**
 * 快速窗是独立的 资源/快速窗.html，不是 dist-renderer/index.html，
 * 全局来源校验认不出它，所以单独给这两个通道开一个判据。
 */
function 是快速窗页(事件: IpcMainInvokeEvent): boolean {
  const 地址 = 事件.senderFrame?.url ?? ''
  if (!地址) return false
  try {
    return decodeURIComponent(地址).includes('/资源/快速窗.html')
  } catch {
    return false
  }
}

let 窗口: BrowserWindow | null = null

/** 懒创建顶部居中的快速提问小窗；失焦自动隐藏，避免遮挡 */
function 获取窗口(): BrowserWindow {
  if (窗口 && !窗口.isDestroyed()) return 窗口
  const 显示 = screen.getPrimaryDisplay().workAreaSize
  const 宽 = 640
  const 高 = 96
  const 新建 = new BrowserWindow({
    width: 宽,
    height: 高,
    x: Math.round((显示.width - 宽) / 2),
    y: 24,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#f7f7f8',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  })
  新建.loadFile(path.join(app.getAppPath(), '资源', '快速窗.html'))
  新建.on('blur', () => 新建.hide())
  新建.on('closed', () => {
    窗口 = null
  })
  窗口 = 新建
  return 新建
}

/** 呼出快速提问窗并聚焦输入框 */
export function 显示快速窗(): void {
  const 窗 = 获取窗口()
  窗.show()
  窗.focus()
}

export function 隐藏快速窗(): void {
  if (窗口 && !窗口.isDestroyed()) 窗口.hide()
}

/** 注册快速窗专用 IPC：提交后把文本广播给主窗口当前会话，随即收起小窗 */
export function 注册快速窗Ipc(): void {
  注册通道('快速窗:提交', (_事件, 文本: unknown) => {
    const 内容 = String(文本 ?? '').trim()
    if (内容) {
      // 先把主窗口带到前台；否则提交成功但用户看不到输入/发送结果。
      const 主 = 获取主窗口()
      if (主 && !主.isDestroyed()) {
        if (主.isMinimized()) 主.restore()
        主.show()
        主.focus()
      }
      广播(频道.快速提问, 内容)
    }
    隐藏快速窗()
    return { ok: true }
  }, 是快速窗页)
  注册通道('快速窗:关闭', () => {
    隐藏快速窗()
    return { ok: true }
  }, 是快速窗页)
}

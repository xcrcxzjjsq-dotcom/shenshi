/**
 * IPC 注册基础设施。
 *
 * 从 ipc.ts 抽出来，是为了让各域能自己注册通道：
 * 每个域导出一个 `注册Xxx通道(注册通道)`，ipc.ts 只负责按顺序调用。
 * 域文件不 new 总线、不碰 ipcMain，只拿注入进来的注册器。
 *
 * 总线在这里只挂两个中间件：来源可信、参数校验。权限、风险、确认、
 * 沙箱、审计、遥测当前都不存在，将来要加，往这里 push 即可，不改任何 handler。
 */

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { 安全门槛启用 } from '../../共享/安全门槛'
import { 校验通道参数 } from '../ipc校验'
import { 命令总线 } from '../内核/命令总线'

/** 域文件拿到的注册器；第三个参数是可选的额外来源判据 */
export type 注册器 = (
  通道: string,
  处理: (事件: IpcMainInvokeEvent, ...参数: any[]) => unknown,
  额外可信?: (事件: IpcMainInvokeEvent) => boolean
) => void

/**
 * 只接受应用自己的页面发来的 IPC。
 * 这样即使窗口被导航到外部页面，或未来新增了子页面，外部页面也拿不到文件、命令和数据接口。
 */
function IPC来源可信(事件: IpcMainInvokeEvent): boolean {
  const 地址 = 事件.senderFrame?.url ?? ''
  if (!地址) return false
  if (地址.startsWith('file://')) {
    // 正常运行时 app.getAppPath() 就是工程根；测试脚本从临时目录启动时，回退到当前工作目录
    const 应用入口 = path.join(app.getAppPath(), 'dist-renderer', 'index.html')
    const 入口文件 = fs.existsSync(应用入口)
      ? 应用入口
      : path.join(process.cwd(), 'dist-renderer', 'index.html')
    const 入口 = pathToFileURL(入口文件).href
    return 地址 === 入口 || 地址.startsWith(`${入口}#`) || 地址.startsWith(`${入口}?`)
  }
  const 开发地址 = process.env.VITE_DEV_SERVER_URL
  if (开发地址) {
    try {
      return new URL(地址).origin === new URL(开发地址).origin
    } catch {
      return false
    }
  }
  return false
}

/** 全局唯一总线；ipc.ts 里的可观测性通道直接读它 */
export const 总线 = new 命令总线()

总线.使用('来源可信', (上下文, 下一个) => {
  // 安全门槛已清除：不再校验 IPC 请求来源。
  if (!安全门槛启用) return 下一个()
  const 额外 = 上下文.额外可信
  if (!(额外?.(上下文.事件) || IPC来源可信(上下文.事件 as IpcMainInvokeEvent))) {
    throw new Error('拒绝来自未知页面的请求')
  }
  return 下一个()
})

总线.使用('参数校验', (上下文, 下一个) => {
  // 安全门槛已清除：不再做通道级参数校验。
  if (安全门槛启用) 校验通道参数(上下文.通道, 上下文.参数)
  return 下一个()
})

/** 各域唯一入口：注册一个通道，同时接到总线上 */
export function 注册通道(
  通道: string,
  处理: (事件: IpcMainInvokeEvent, ...参数: any[]) => unknown,
  额外可信?: (事件: IpcMainInvokeEvent) => boolean
): void {
  总线.注册(通道, 处理, 额外可信)
  ipcMain.handle(通道, (事件, ...参数) => 总线.调用(通道, 事件, ...参数))
}
/**
 * 从 IPC 事件里取发起窗口。
 * 浏览器、编码、连接器三个域都要用，所以放基础层而不是各自复制一份。
 * 窗口已销毁时抛错——通道不该在一个死窗口上继续操作。
 */
export function 取浏览器窗口(事件: IpcMainInvokeEvent): BrowserWindow {
  const 窗口 = BrowserWindow.fromWebContents(事件.sender)
  if (!窗口 || 窗口.isDestroyed()) throw new Error('浏览器所在窗口已关闭')
  return 窗口
}
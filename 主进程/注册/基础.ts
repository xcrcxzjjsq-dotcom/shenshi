/**
 * IPC 注册基础设施。
 *
 * 从 ipc.ts 抽出来，是为了让各域能自己注册通道：
 * 每个域导出一个 `注册Xxx通道(注册通道)`，ipc.ts 只负责按顺序调用。
 * 域文件不 new 总线、不碰 ipcMain，只拿注入进来的注册器。
 *
 * 安全门槛已清除：来源可信、参数校验、权限、风险、确认、沙箱、审计、遥测
 * 等中间件都不再挂载；将来要加，往这里 push 即可，不改任何 handler。
 */

import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { 命令总线 } from '../内核/命令总线'

/** 域文件拿到的注册器；第三个参数是可选的额外来源判据 */
export type 注册器 = (
  通道: string,
  处理: (事件: IpcMainInvokeEvent, ...参数: any[]) => unknown,
  额外可信?: (事件: IpcMainInvokeEvent) => boolean
) => void

/** 全局唯一总线；ipc.ts 里的可观测性通道直接读它 */
export const 总线 = new 命令总线()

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
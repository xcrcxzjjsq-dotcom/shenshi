/**
 * 审计域通道注册。
 *
 * 从 ipc.ts 拆出来的第一批：依赖只有审计链本身和 shell，
 * 不碰 ipc.ts 的任何顶层状态，所以可以整块搬走。
 */

import { shell } from 'electron'
import { 审计统计, 读取审计, 校验审计链, 审计目录 } from '../数据层/审计链'
import type { 注册器 } from './基础'

export function 注册审计通道(注册通道: 注册器): void {
  // ---------- 软件内核审计区（只追加 + 哈希链 + 双锚） ----------
  注册通道('审计:统计', () => 审计统计())
  注册通道('审计:最近', (_事件, 条数?: number) => 读取审计(Number(条数) || 20))
  注册通道('审计:校验', () => 校验审计链())
  注册通道('审计:打开目录', async () => {
    try {
      await shell.openPath(审计目录())
      return true
    } catch {
      return false
    }
  })
}

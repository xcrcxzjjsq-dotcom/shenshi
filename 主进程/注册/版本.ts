/**
 * 文件版本与时间点回溯通道注册。
 *
 * 和审计同批拆出：只依赖版本库与 shell，不碰 ipc.ts 的顶层状态。
 */

import { shell } from 'electron'
import { 最近版本, 回到改动前, 回到时间点, 版本目录 } from '../数据层/版本库'
import type { 注册器 } from './基础'

export function 注册版本通道(注册通道: 注册器): void {
  // ---------- 文件版本与时间点回溯 ----------
  注册通道('版本:最近', (_事件, 条数?: number) => 最近版本(Number(条数) || 20))
  注册通道('版本:回到改动前', (_事件, 序号: number) => 回到改动前(Number(序号)))
  注册通道('版本:回到时间点', (_事件, 序号: number) => 回到时间点(Number(序号)))
  注册通道('版本:打开目录', async () => {
    try {
      await shell.openPath(版本目录())
      return true
    } catch {
      return false
    }
  })
}

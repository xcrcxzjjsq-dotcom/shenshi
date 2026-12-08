import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { 数据根目录 } from '../基础/数据根'

/**
 * 启动前把 Chromium 的 sessionData 指到数据根下的「缓存」。
 * 必须在 app ready 之前调用；目录不可写时保持 Electron 默认位置，避免启动失败。
 */
export function 准备会话缓存目录(): void {
  if (app.isReady()) return
  try {
    const 目标 = path.join(数据根目录(), '缓存')
    fs.mkdirSync(目标, { recursive: true })
    app.setPath('sessionData', 目标)
  } catch {
    // 安装目录不可写时沿用 Electron 默认缓存位置
  }
}

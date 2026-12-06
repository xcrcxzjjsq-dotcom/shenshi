import { app } from 'electron'

/**
 * 延迟重启。
 *
 * 改数据根、恢复备份之后都要重启；如果用户在这个窗口里主动退出，
 * 不能再触发 relaunch，否则会变成「关不掉、一直重开」。
 */
let 挂起的重启定时器: ReturnType<typeof setTimeout> | null = null
let 正在退出 = false

export function 取消挂起的重启(): void {
  if (挂起的重启定时器) {
    clearTimeout(挂起的重启定时器)
    挂起的重启定时器 = null
  }
}

app.on('before-quit', () => {
  正在退出 = true
  取消挂起的重启()
})

/** 延迟重启，给界面留出提示时间 */
export function 安排重启(延迟毫秒 = 300): void {
  取消挂起的重启()
  挂起的重启定时器 = setTimeout(() => {
    挂起的重启定时器 = null
    if (正在退出) return
    app.relaunch()
    app.exit(0)
  }, 延迟毫秒)
}

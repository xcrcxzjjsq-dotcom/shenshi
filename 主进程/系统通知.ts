import { BrowserWindow, Notification } from 'electron'
import { 取能力 } from './内核/能力'

// 设置能力经内核派发，调用方 '内核'
const 读取设置 = 取能力<typeof import('./数据层/设置仓库').读取设置>('数据层.读取设置', '内核')

export type 通知分类 = keyof ReturnType<typeof 读取设置>['自有网关']['常规']['通知分类']

/** 按神识 的通知设置弹出真实系统通知；与任何网关实现无关。 */
export function 发送分类通知(分类: 通知分类, 标题: string, 正文: string): { ok: boolean; message: string } {
  const 设置 = 读取设置()
  if (!设置.自有网关.常规.显示通知) return { ok: false, message: '系统通知总开关已关闭' }
  if (!设置.自有网关.常规.通知分类[分类]) return { ok: false, message: `通知分类「${分类}」已关闭` }
  const 声音 = 设置.自有网关.常规.通知声音
  try {
    const 通知 = new Notification({
      title: 标题,
      body: 正文,
      // 全部由渲染层播放，避免和系统 toast 音叠在一起；Windows 的通知音受系统勿扰影响，靠不住
      silent: true
    })
    通知.show()
    if (声音 !== '关闭') {
      for (const 窗 of BrowserWindow.getAllWindows()) {
        try {
          窗.webContents.send('通知:声音', 声音)
        } catch {
          // 窗口正在销毁时跳过
        }
      }
    }
    return { ok: true, message: `已按「${分类}」分类弹出系统通知${声音 === '关闭' ? '（声音已关闭）' : ''}` }
  } catch (错误) {
    return { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误) }
  }
}

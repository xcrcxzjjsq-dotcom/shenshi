/**
 * 应用级行为接线。
 *
 * 有些设置不是「某个域」的事，而是直接改变应用进程自身的行为：
 * 开机自启、锁屏运行、防止休眠、网络代理、桌宠悬浮窗。
 *
 * 它们原先写在 `ipc.ts` 里，跟着通道注册一起被执行。搬到这里，
 * 是为了让 `ipc.ts` 只剩「注册」这一件事，而不是既管注册又管进程行为。
 *
 * 注意：这里只负责把设置落到进程上，不负责持久化。
 * 写入数据库仍然是 `数据层/设置仓库` 的事。
 */

import { app, powerSaveBlocker, session } from 'electron'
import type { 应用设置 } from '../../共享/类型'
import { 应用桌宠窗口 } from '../桌宠/状态'

/** 让自有网关同构的常规设置真正生效：开机启动与灵宠 */
let 阻止挂起id: number | null = null
let 阻止休眠id: number | null = null

/** 锁屏运行 / 防止系统休眠 / 网络代理：保存设置后即时生效 */
function 应用电源与代理(设置: 应用设置): void {
  try {
    if (设置.锁屏运行) {
      if (阻止挂起id === null) 阻止挂起id = powerSaveBlocker.start('prevent-app-suspension')
    } else if (阻止挂起id !== null) {
      if (powerSaveBlocker.isStarted(阻止挂起id)) powerSaveBlocker.stop(阻止挂起id)
      阻止挂起id = null
    }
    if (设置.防止系统休眠) {
      if (阻止休眠id === null) 阻止休眠id = powerSaveBlocker.start('prevent-display-sleep')
    } else if (阻止休眠id !== null) {
      if (powerSaveBlocker.isStarted(阻止休眠id)) powerSaveBlocker.stop(阻止休眠id)
      阻止休眠id = null
    }
  } catch {
    // 电源策略受系统权限限制时只影响节能行为，不阻断设置保存
  }

  const 代理 = String(设置.网络代理 || '').trim()
  const 模式 = 设置.网络代理模式 || (代理 ? '手动' : '直连')
  const 绕过 = String(设置.网络代理绕过 || 'localhost,127.0.0.1,::1')
    .split(/[,;\s]+/)
    .map((项) => 项.trim())
    .filter(Boolean)
    .join(',')
  const 代理配置 =
    模式 === '跟随系统'
      ? ({ mode: 'system', proxyBypassRules: 绕过 } as const)
      : 模式 === '手动' && 代理
        ? ({ proxyRules: 代理, proxyBypassRules: 绕过 } as const)
        : ({ mode: 'direct' } as const)
  void session.defaultSession
    .setProxy(代理配置)
    .then(() => session.defaultSession.closeAllConnections())
    .catch(() => {
      // 代理不可用时保持原网络配置，设置页会在下次保存时再试
    })
}

/**
 * 把设置落到应用级行为上：开机自启、电源与代理、桌宠窗口。
 * 由 main.ts 在启动时调用，并在 设置:保存 之后通过 app 事件再次触发。
 */
export function 应用自有网关设置(设置: 应用设置): void {
  if (app.isPackaged) {
    try {
      app.setLoginItemSettings({
        openAtLogin: Boolean(设置.自有网关.常规.自动启动),
        path: process.execPath,
        args: []
      })
    } catch {
      // 便携版或权限受限时不阻断设置保存
    }
  }
  应用电源与代理(设置)
  app.emit('自有网关:重设热键' as never)
  try {
    应用桌宠窗口(Boolean(设置.自有网关.常规.桌面伙伴), 设置.自有网关.常规.桌面伙伴缩放, 设置.自有网关.常规.桌面伙伴形象)
  } catch {
    // 桌宠启动失败只影响悬浮窗，不影响主设置
  }
}

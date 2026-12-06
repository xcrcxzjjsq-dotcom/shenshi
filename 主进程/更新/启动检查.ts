import type { 应用设置 } from '../../共享/类型'
import { 检查程序更新 } from './程序更新'

/** 启动时检查安装包更新；未配置程序更新源时静默跳过。 */
export async function 启动检查更新(设置: 应用设置): Promise<void> {
  if (!String(设置.程序更新源 || '').trim()) return
  try {
    await 检查程序更新(设置)
  } catch {
    // 静默失败，不打扰启动
  }
}

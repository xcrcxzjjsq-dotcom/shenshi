import { BrowserWindow } from 'electron'
import { 获取主窗口 } from './基础/事件总线'

/**
 * 设置不再创建独立窗口：统一转成主窗口内抽屉的打开/定位事件。
 * 主窗口已在运行时直接发送；如果还在首屏加载，则等加载完成再补发。
 */
export function 打开设置窗口(选项?: { 页?: string; 模型id?: string }): void {
  const 主 = 获取主窗口()
  if (!主 || 主.isDestroyed()) return
  if (主.isMinimized()) 主.restore()
  主.show()
  主.focus()
  const 页 = String(选项?.页 || '通用').trim() || '通用'
  const 模型id = String(选项?.模型id || '').trim()
  const 发送 = () => {
    if (主.isDestroyed()) return
    try {
      主.webContents.send('设置窗口:打开抽屉', { 页, 模型id })
      // 抽屉内的页面可能已经打开；定位事件负责把当前页/子页切过去，避免只打开首页。
      主.webContents.send('设置窗口:定位', { 页, 模型id })
    } catch {
      // 窗口销毁中，不阻塞调用方
    }
  }
  if (主.webContents.isLoadingMainFrame()) {
    主.webContents.once('did-finish-load', 发送)
  } else {
    发送()
  }
}

/** 让主窗口关闭设置抽屉。 */
export function 关闭设置窗口(): void {
  const 主 = 获取主窗口()
  if (!主 || 主.isDestroyed()) return
  try {
    主.webContents.send('设置窗口:关闭抽屉')
  } catch {
    // 窗口销毁中，不阻塞调用方
  }
}

/** 设置写入后广播给所有窗口，让主题、模型库等立即重新读取 */
export function 广播设置变更(): void {
  for (const 窗口 of BrowserWindow.getAllWindows()) {
    if (窗口.isDestroyed()) continue
    try {
      窗口.webContents.send('设置窗口:变更')
    } catch {
      // 个别窗口正在销毁，跳过即可
    }
  }
}

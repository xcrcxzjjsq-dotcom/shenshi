import { BrowserWindow, nativeTheme } from 'electron'
import { 读取设置 } from '../数据层/设置仓库'

/** 与聊天应用主题底色一致：浅色 #f5f5f5、深色 #1e1e1e，标题栏和窗口边缘不再出现第二条颜色 */
export const 深色窗口底 = '#1e1e1e'
export const 浅色窗口底 = '#ffffff'

const 透明窗口集 = new WeakSet<BrowserWindow>()

/** 主窗口用 CSS 圆角裁切透明窗体，切换主题时不能把底色改回不透明，否则圆角外会露出白块 */
export function 标记透明窗口(窗口: BrowserWindow): void {
  透明窗口集.add(窗口)
}

export function 标题栏配色(深色: boolean): { color: string; symbolColor: string } {
  return 深色
    ? { color: 深色窗口底, symbolColor: '#e7edf7' }
    : { color: 浅色窗口底, symbolColor: '#253247' }
}

/** 标题栏按钮由界面自绘，窗口只保留系统底色；不要让系统再画出第二套原生按钮 */
export function 应用标题栏主题(窗口: BrowserWindow, 深色: boolean): void {
  if (窗口.isDestroyed()) return
  if (透明窗口集.has(窗口)) return
  const 底色 = 深色 ? 深色窗口底 : 浅色窗口底
  窗口.setBackgroundColor(底色)
}

/**
 * 把界面主题同步给系统层：标题栏、系统菜单、原生对话框和窗口外框都会跟着变深或变浅。
 * BrowserWindow 的 backgroundColor 只在创建时生效一次，切换主题时必须手动同步，
 * 否则深色主题下窗口边缘和加载间隙仍是浅色。
 */
export function 同步原生主题(): void {
  try {
    const 主题 = 读取设置().主题
    const 固定深色 = 主题 === '深色' || 主题 === '数码风'
    const 固定浅色 = 主题 === '浅色' || 主题 === '漫画风' || 主题 === '极简风'
    nativeTheme.themeSource = 固定深色 ? 'dark' : 固定浅色 ? 'light' : 'system'
    const 深色 = 固定深色 || (主题 === '跟随系统' && nativeTheme.shouldUseDarkColors)
    for (const 窗口 of BrowserWindow.getAllWindows()) {
      if (!窗口.isDestroyed()) 应用标题栏主题(窗口, 深色)
    }
  } catch {
    // 设置还没初始化完成时保持系统默认，不影响启动
  }
}


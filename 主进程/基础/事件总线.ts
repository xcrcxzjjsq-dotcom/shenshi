import { BrowserWindow } from 'electron'

let 主窗口: BrowserWindow | null = null

export function 绑定主窗口(窗口: BrowserWindow): void {
  主窗口 = 窗口
}

export function 获取主窗口(): BrowserWindow | null {
  return 主窗口
}

/** 向渲染进程广播事件（窗口销毁后安全忽略） */
export function 广播(频道: string, 数据: unknown): void {
  if (!主窗口) return
  if (主窗口.isDestroyed()) return
  try {
    主窗口.webContents.send(频道, 数据)
  } catch {
    // 渲染进程尚未就绪时忽略
  }
}

/** 向所有窗口广播；设置窗口、快速窗等独立窗口也能收到 */
export function 广播全部(频道: string, 数据: unknown): void {
  for (const 窗口 of BrowserWindow?.getAllWindows?.() ?? []) {
    if (窗口.isDestroyed()) continue
    try {
      窗口.webContents.send(频道, 数据)
    } catch {
      // 个别窗口正在销毁，跳过即可
    }
  }
}

export const 频道 = {
  聊天: '聊天:事件',
  用户确认: '用户确认:请求',
  用户确认取消: '用户确认:取消',
  自改造: '自改造:事件',
  快速提问: '快速提问',
  提醒: '提醒:到期',
  会话更新: '会话:更新',
  对话队列: '对话:队列',
  任务域: '任务域:事件',
  专家团记录: '专家团:记录变更',
  连接器更新: '连接器:更新',
  MCP日志: 'MCP:日志变更',
  打开会话: '会话:打开',
  任务状态: '任务:状态',
  Agent运行: '任务:Agent变化',
  市场安装进度: '市场:安装进度',
  维护更新: '维护:更新'
} as const

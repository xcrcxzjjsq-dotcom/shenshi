import { globalShortcut } from 'electron'
import { 取能力 } from '../内核/能力'
import type { 快捷键设置, 快捷键注册项 } from '../../共享/类型'

// 设置能力经内核派发，调用方 '界面'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '界面')

type 快捷键动作 = {
  切换主窗口: () => void
  语音输入: () => void
  打开设置: () => void
  快速提问: () => void
}

let 动作: 快捷键动作 | null = null
let 最近结果: 快捷键注册项[] = []
let 最近说明 = '尚未注册'

const 名称顺序: Array<{ 名称: keyof 快捷键设置; 标签: string }> = [
  { 名称: '主窗口', 标签: '呼出 / 隐藏主窗口' },
  { 名称: '语音输入', 标签: '语音输入' },
  { 名称: '打开设置', 标签: '打开设置' },
  { 名称: '快速提问', 标签: '快速提问' }
]

export function 初始化快捷键(调用: 快捷键动作): void {
  动作 = 调用
  重新注册快捷键()
}

export function 取快捷键状态(): { 结果: 快捷键注册项[]; 说明: string } {
  return { 结果: [...最近结果], 说明: 最近说明 }
}

/**
 * 按当前设置重新注册全部系统级快捷键。
 * 先清空再逐个注册，任一失败只记录该键，不影响其他键；调用方可据此提示冲突。
 */
export function 重新注册快捷键(设置?: 快捷键设置): { ok: boolean; 结果: 快捷键注册项[]; 说明: string } {
  globalShortcut.unregisterAll()
  最近结果 = []
  if (!动作) {
    最近说明 = '快捷键模块尚未初始化'
    return { ok: false, 结果: [], 说明: 最近说明 }
  }
  let 配置: 快捷键设置
  try {
    配置 = 设置 || 读取设置().快捷键
  } catch {
    最近说明 = '读取快捷键设置失败'
    return { ok: false, 结果: [], 说明: 最近说明 }
  }
  let 开启 = true
  try {
    开启 = Boolean(读取设置().开放爪.常规.全局热键)
  } catch {
    // 设置未建库时保持默认
  }
  if (!开启) {
    最近说明 = '全局热键总开关已关闭'
    return { ok: true, 结果: [], 说明: 最近说明 }
  }

  const 已占用 = new Map<string, string>()
  const 回调: Record<keyof 快捷键设置, () => void> = {
    主窗口: 动作.切换主窗口,
    语音输入: 动作.语音输入,
    打开设置: 动作.打开设置,
    快速提问: 动作.快速提问
  }
  for (const 项 of 名称顺序) {
    const 键 = String(配置[项.名称] || '').trim()
    if (!键) {
      最近结果.push({ 名称: 项.名称, 键: '', 成功: false, 错误: '未设置' })
      continue
    }
    const 同键 = 已占用.get(键.toLowerCase())
    if (同键) {
      最近结果.push({ 名称: 项.名称, 键, 成功: false, 错误: `与「${同键}」重复` })
      continue
    }
    try {
      const 成功 = globalShortcut.register(键, 回调[项.名称])
      if (成功) 已占用.set(键.toLowerCase(), 项.标签)
      最近结果.push({
        名称: 项.名称,
        键,
        成功,
        错误: 成功 ? '' : `注册失败：${键} 可能被其他程序占用，或格式不是 Electron 支持的快捷键`
      })
    } catch (错误) {
      最近结果.push({
        名称: 项.名称,
        键,
        成功: false,
        错误: `注册异常：${错误 instanceof Error ? 错误.message : String(错误)}`
      })
    }
  }
  const 失败 = 最近结果.filter((项) => 项.键 && !项.成功)
  最近说明 = 失败.length
    ? `${失败.length} 个快捷键未注册：${失败.map((项) => `${项.键}（${项.错误}）`).join('；')}`
    : `已注册 ${最近结果.filter((项) => 项.成功).length} 个系统快捷键`
  return { ok: 失败.length === 0, 结果: [...最近结果], 说明: 最近说明 }
}

export function 注销快捷键(): void {
  globalShortcut.unregisterAll()
  最近结果 = []
  最近说明 = '已注销全部系统快捷键'
}

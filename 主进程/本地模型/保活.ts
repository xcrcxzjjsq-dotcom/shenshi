/**
 * 本地模型进程保活。
 *
 * 目标不是“无条件重启”：只在用户明确开启「本地常驻保留」、当前模型确实是本地、
 * 且按当前硬件规划不会溢出时，才把被释放/崩溃的内置运行时恢复回来。
 * 失败走退避，不刷屏、不反复抢资源。
 */

import fs from 'node:fs'
import path from 'node:path'
import type { 应用设置 } from '../../共享/类型'
import { 读取设置 } from '../数据层/设置仓库'
import { 探测硬件 } from '../推理后端/硬件探测'
import { 读取模型档案 } from '../推理后端/GGUF解析'
import { 规划运行 } from '../推理后端/规划'
import { 读取本地运行时状态, 确保本地运行时 } from './运行时'
import { 读取模型库 } from '../数据层/模型配置仓库'

const 巡检间隔毫秒 = 30_000
const 失败退避毫秒 = 5 * 60_000
let 定时器: NodeJS.Timeout | null = null
let 巡检中 = false
let 上次失败 = 0
let 最近消息 = ''

export function 读取保活状态(): { 运行中: boolean; 最近消息: string; 上次失败: number } {
  return { 运行中: Boolean(定时器), 最近消息, 上次失败 }
}

function 当前条目(设置: 应用设置) {
  try {
    return 读取模型库().模型列表.find((项) => 项.id === 设置.当前模型配置id)
  } catch {
    return undefined
  }
}

async function 巡检(): Promise<void> {
  if (巡检中) return
  巡检中 = true
  try {
    const 设置 = 读取设置()
    if (!设置.本地常驻保留) return
    if (设置.运行模式 === '云端') return
    if (String(设置.当前模型运行器) !== '内置GGUF') return
    const 文件 = String(设置.当前本地模型路径 || '').trim()
    if (!文件 || !fs.existsSync(文件)) {
      最近消息 = '当前本地模型路径不存在，保活跳过'
      return
    }
    if (Date.now() - 上次失败 < 失败退避毫秒) return

    const 运行时 = 读取本地运行时状态()
    const 条目 = 当前条目(设置)
    const 目标id = 条目?.id || 设置.当前模型配置id || path.basename(文件, path.extname(文件))
    if (运行时.已加载id === 目标id) return
    if (运行时.加载中id) return
    if (运行时.生成中) return

    // 预加载前用“此刻”的硬件再算一次；风险溢出时宁可不驻留，也不把系统挤爆
    const 硬件 = await 探测硬件({})
    const 计划 = 规划运行(硬件, 读取模型档案(文件), 设置, '自动')
    if (计划.风险 === '溢出') {
      最近消息 = `保活跳过：${计划.风险说明}`
      return
    }
    await 确保本地运行时(设置, 文件, 目标id, 条目?.名称 || path.basename(文件, path.extname(文件)))
    最近消息 = `已重新加载 ${条目?.名称 || path.basename(文件)}（ctx ${计划.参数.上下文长度}，GPU ${计划.参数.GPU层数} 层）`
  } catch (错误) {
    上次失败 = Date.now()
    最近消息 = `保活失败：${错误 instanceof Error ? 错误.message : String(错误)}`
  } finally {
    巡检中 = false
  }
}

/** 主进程启动后调用；重复调用不会叠加定时器 */
export function 启动模型保活(): void {
  if (定时器) return
  定时器 = setInterval(() => {
    void 巡检()
  }, 巡检间隔毫秒)
  // 启动后稍等，让窗口、设置库和运行时模块先就绪，再按常驻设置预加载
  setTimeout(() => {
    void 巡检()
  }, 4000)
}

export function 停止模型保活(): void {
  if (定时器) clearInterval(定时器)
  定时器 = null
}

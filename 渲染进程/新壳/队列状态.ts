import { useEffect, useState } from 'react'
import type { 对话队列状态 } from '../../共享/类型'
import { 桥 } from '../接口/桥接'

/**
 * 全局队列状态单例：主窗口里对话面和外壳都需要队列角标，
 * 之前各订阅一次 IPC 且各初始化一次，属于重复订阅/重复拉取。
 * 这里只保留一条 IPC 监听和一次初始读取，多个组件共享同一份状态。
 */
const 初始: 对话队列状态 = { 运行中: [], 排队: [], 并发上限: 3, 排队上限: 20 }

let 当前 = 初始
let 已启动 = false
const 听众 = new Set<(值: 对话队列状态) => void>()

function 发布(值: 对话队列状态) {
  当前 = 值
  for (const 回调 of 听众) 回调(值)
}

export function 更新全局队列(值: 对话队列状态 | ((旧: 对话队列状态) => 对话队列状态)) {
  const 新值 = typeof 值 === 'function' ? 值(当前) : 值
  发布(新值)
}

function 启动() {
  if (已启动) return
  已启动 = true
  void 桥.队列.状态().then(发布).catch(() => {})
  桥.事件.对话队列(发布)
}

export function use全局队列(): [对话队列状态, typeof 更新全局队列] {
  const [值, 设值] = useState(当前)
  useEffect(() => {
    启动()
    设值(当前)
    听众.add(设值)
    return () => {
      听众.delete(设值)
    }
  }, [])
  return [值, 更新全局队列]
}

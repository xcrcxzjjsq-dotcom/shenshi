import React from 'react'
import { createRoot } from 'react-dom/client'
import { 新壳应用 } from './新壳/应用'
import { 浮窗应用 } from './新壳/浮窗应用'
import { 页浮窗应用 } from './新壳/页浮窗应用'
import { 当前动效偏好, 应用动效偏好, type 动效偏好 } from './新壳/设置窗口-共享'
import { 错误边界 } from './组件/错误边界'
import { 确认框宿主 } from './组件/确认框'
import { 提示宿主, 提示 } from './组件/提示框'
import './新壳/新壳-外壳.css'
import './新壳/新壳-工作区.css'
import './新壳/新壳-编码与能力.css'
import './新壳/新壳-浏览器.css'
import './新壳/新壳-模型库.css'
import './新壳/新壳-视觉与设置.css'
import './新壳/新壳-对话与专家团.css'
import './新壳/新壳-工作台与能力.css'
import './新壳/新壳-信息架构收口.css'
import './新壳/新壳-视觉基准.css'
import './新壳/新壳-导航与抽屉.css'
import './新壳/新壳-模型中枢.css'
import './新壳/新壳-工作台收尾.css'
import './新壳/新壳-字体.css'
import './新壳/新壳-分区.css'
import './新壳/新壳-打磨.css'
import './新壳/新壳-交互.css'
import './新壳/新壳-统一.css'
import './新壳/内库.css'
import './新壳/新壳-对话输入.css'
import './新壳/新壳-调色板.css'
import './新壳/新壳-色值令牌.css'
import './新壳/新壳-语义令牌.css'
import './新壳/新壳-设置重排.css'
import './新壳/新壳-进化.css'
import './新壳/新壳-知识库.css'
import './新壳/新壳-重构界面.css'
import './新壳/新壳-高级调色板.css'
import './新壳/新壳-高级界面.css'
import './新壳/新壳-十一重做.css'
import './新壳/新壳-自适应.css'
import './新壳/新壳-能力重排.css'
import './新壳/新壳-侧栏重排.css'
import './新壳/新壳-个性化.css'
import './新壳/新壳-结果区.css'
import './新壳/新壳-工作台稳定.css'
import './新壳/新壳-侧栏收件箱.css'
import './新壳/新壳-窗口控制.css'
import './新壳/新壳-设置Win11-调色板.css'
import './新壳/新壳-设置Win11.css'
import './新壳/新壳-知识库Win11.css'

const 容器 = document.getElementById('root')
const 参数 = new URLSearchParams(window.location.search)
const 是浮窗 = 参数.get('浮窗') === '1'
const 是页浮窗 = 参数.get('页浮窗') === '1'

/* 动态效果是全局偏好：每个窗口启动时先落实一次，并跟随设置窗口的切换 */
function 接上动效偏好(): void {
  应用动效偏好(当前动效偏好())
  try {
    const 通道 = new BroadcastChannel('x-动态效果')
    通道.onmessage = (事件: MessageEvent) => {
      const 值 = 事件.data as 动效偏好
      if (值 === '跟随系统' || 值 === '始终开启' || 值 === '省电') 应用动效偏好(值)
    }
  } catch {
    // 不支持 BroadcastChannel 时只保留本窗口的偏好
  }
  window.addEventListener('storage', (事件) => {
    if (事件.key === 'x-动态效果') 应用动效偏好(当前动效偏好())
  })
}

接上动效偏好()

/**
 * 全局异步异常兜底：错误边界只接渲染期异常，接不住没写 catch 的 Promise。
 * 这里统一记诊断、限频提示，避免一个后台轮询失败就刷满一屏 Toast。
 */
function 接上全局错误兜底(): void {
  let 上次提示 = 0
  const 报 = (前缀: string, 文: string): void => {
    const 净 = String(文 || '').replace(/\s+/g, ' ').trim()
    if (!净) return
    console.error(`[诊断] ${前缀}`, 净)
    const 现在 = Date.now()
    if (现在 - 上次提示 < 1600) return
    上次提示 = 现在
    提示(`${前缀}：${净.slice(0, 120)}`, '错')
  }
  window.addEventListener('unhandledrejection', (事件) => {
    const 原因 = 事件.reason as { message?: string; name?: string } | string | undefined
    if (typeof 原因 === 'object' && 原因?.name === 'AbortError') return
    报('操作失败', String((原因 as { message?: string })?.message || 原因 || '未知错误'))
  })
  window.addEventListener('error', (事件) => {
    if (!(事件 instanceof ErrorEvent)) return
    const 信息 = String(事件.message || '')
    if (!信息 || /ResizeObserver|Script error/i.test(信息)) return
    报('界面异常', 信息)
  })
}

接上全局错误兜底()

if (容器) {
  createRoot(容器).render(
    <React.StrictMode>
      <错误边界>
        {是浮窗 ? <浮窗应用 /> : 是页浮窗 ? <页浮窗应用 /> : <新壳应用 />}
        <确认框宿主 />
        <提示宿主 />
      </错误边界>
    </React.StrictMode>
  )
}

import React from 'react'
import { createRoot } from 'react-dom/client'
import { 新壳应用 } from './新壳/应用'
import { 浮窗应用 } from './新壳/浮窗应用'
import { 页浮窗应用 } from './新壳/页浮窗应用'
import { 当前动效偏好, 应用动效偏好, type 动效偏好 } from './新壳/设置窗口-共享'
import { 错误边界 } from './组件/错误边界'
import { 确认框宿主 } from './组件/确认框'
import { 提示宿主 } from './组件/提示框'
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
import './新壳/新壳-皮肤.css'
import './新壳/新壳-超进化.css'
import './新壳/新壳-知识库.css'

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

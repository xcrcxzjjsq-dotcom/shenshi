import React from 'react'
import { createRoot } from 'react-dom/client'
import { 新壳应用 } from './新壳/应用'
import { 浮窗应用 } from './新壳/浮窗应用'
import { 错误边界 } from './组件/错误边界'
import './新壳/新壳.css'
import './新壳/新壳-对话输入.css'
import './新壳/新壳-字体.css'
import './新壳/新壳-分区.css'
import './新壳/新壳-打磨.css'

const 容器 = document.getElementById('root')
const 是浮窗 = new URLSearchParams(window.location.search).get('浮窗') === '1'

if (容器) {
  createRoot(容器).render(
    <React.StrictMode>
      <错误边界>
        {是浮窗 ? <浮窗应用 /> : <新壳应用 />}
      </错误边界>
    </React.StrictMode>
  )
}

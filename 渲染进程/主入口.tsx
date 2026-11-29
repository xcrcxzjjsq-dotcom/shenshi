import React from 'react'
import { createRoot } from 'react-dom/client'
import { 新壳应用 } from './新壳/应用'
import { 设置窗口 } from './新壳/设置窗口'
import { 错误边界 } from './组件/错误边界'
import './新壳/新壳.css'

const 容器 = document.getElementById('root')
const 参数 = new URLSearchParams(location.search)
const 是设置窗口 = 参数.get('设置') === '1'

if (容器) {
  createRoot(容器).render(
    <React.StrictMode>
      <错误边界>
        {是设置窗口 ? (
          <设置窗口 初始页={参数.get('页') || '通用'} 初始模型id={参数.get('模型id') || ''} />
        ) : (
          <新壳应用 />
        )}
      </错误边界>
    </React.StrictMode>
  )
}

import { Component, type ErrorInfo, type ReactNode } from 'react'

interface 属性 {
  children: ReactNode
  回退: ReactNode
}

interface 状态 {
  失败: boolean
}

/** CodeMirror 初始化失败时退回原 textarea，保证文件仍能打开和保存 */
export class 编辑器兜底 extends Component<属性, 状态> {
  state: 状态 = { 失败: false }

  static getDerivedStateFromError(): 状态 {
    return { 失败: true }
  }

  componentDidCatch(错误: Error, 信息: ErrorInfo): void {
    console.error('编码编辑器初始化失败，已退回文本框', 错误, 信息.componentStack)
  }

  render(): ReactNode {
    return this.state.失败 ? this.props.回退 : this.props.children
  }
}

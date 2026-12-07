import type { 神识接口 } from '../../共享/类型'
import type { 编排接口 } from '../../共享/编排'

declare global {
  interface Window {
    神识: 神识接口
    编排: 编排接口
  }
}

export {}

import type { 小M接口 } from '../../共享/类型'
import type { 编排接口 } from '../../共享/编排'

declare global {
  interface Window {
    小M: 小M接口
    编排: 编排接口
  }
}

export {}

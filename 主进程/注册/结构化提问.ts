/**
 * 结构化提问 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import type { 注册器 } from './基础'

export function 注册结构化提问通道(注册通道: 注册器): void {
注册通道(
    '结构化提问:回复',
    (_事件, id: string, 回答: string | string[], 自定义输入?: string) => {
      const { 处理结构化提问回答 } = require('../结构化提问') as typeof import('../结构化提问')
      处理结构化提问回答({ id, 回答, 自定义输入 })
    }
  )
  注册通道('结构化提问:取消', (_事件, id: string) => {
    const { 处理结构化提问回答 } = require('../结构化提问') as typeof import('../结构化提问')
    处理结构化提问回答({ id, 回答: [] })
  })
}

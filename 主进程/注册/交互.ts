/**
 * 交互 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 解析交互内容 } from '../../共享/交互协议'
import { clipboard } from 'electron'
import type { 注册器 } from './基础'

export function 注册交互通道(注册通道: 注册器): void {
  注册通道('交互:解析', (_事件, 文本: string) => 解析交互内容(String(文本 ?? '')))
  注册通道('交互:复制文本', (_事件, 文本: string) => {
    clipboard.writeText(String(文本 ?? ''))
  })
}

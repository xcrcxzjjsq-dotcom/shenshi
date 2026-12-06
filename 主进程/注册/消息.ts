/**
 * 消息 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 列出消息, 消息总数 } from '../数据层/消息仓库'
import type { 注册器 } from './基础'

export function 注册消息通道(注册通道: 注册器): void {
  注册通道('消息:列表', (_事件, 会话id: string, 最近条数?: number) => 列出消息(会话id, 最近条数))
  注册通道('消息:总数', (_事件, 会话id: string) => 消息总数(会话id))
}

/**
 * 确认 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 回复确认 } from '../确认管理'
import type { 注册器 } from './基础'

export function 注册确认通道(注册通道: 注册器): void {
注册通道('确认:回复', (_事件, id: string, 同意: boolean, 范围?: '一次' | '本会话') => {
    回复确认(id, 同意, 范围 ?? '一次')
  })
}

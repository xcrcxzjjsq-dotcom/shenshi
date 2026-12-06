/**
 * 开放爪 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 导出诊断事件, 诊断导出状态 } from '../诊断/遥测'
import type { 注册器 } from './基础'

export function 注册开放爪通道(注册通道: 注册器): void {
注册通道('开放爪:导出诊断事件', (_事件, 名称: string, 属性?: Record<string, unknown>) =>
    导出诊断事件(String(名称 || '').slice(0, 80), 属性 && typeof 属性 === 'object' ? 属性 : {})
  )
  注册通道('开放爪:诊断导出状态', () => 诊断导出状态())
}

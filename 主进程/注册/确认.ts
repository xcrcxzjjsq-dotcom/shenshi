/**
 * 用户确认域通道注册。
 *
 * 安全规则门与市场安装都通过同一个 broker 请求用户确认；
 * 渲染层只负责展示与答复，不参与判定。
 */

import { 注册通道 } from './基础'
import { 答复用户确认 } from '../确认管理'
import type { 注册器 } from './基础'
import type { 用户确认答复 } from '../../共享/安全'

export function 注册确认通道(_注册通道: 注册器): void {
  _注册通道('用户确认:答复', (_事件, id: string, 答复: 用户确认答复) => {
    答复用户确认(id, 答复)
  })
}

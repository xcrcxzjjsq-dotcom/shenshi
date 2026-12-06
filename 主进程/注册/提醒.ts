/**
 * 提醒 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 列表提醒, 删除提醒, 完成提醒, 新增提醒 } from '../数据层/提醒仓库'
import type { 注册器 } from './基础'

export function 注册提醒通道(注册通道: 注册器): void {
  注册通道('提醒:列表', () => 列表提醒())
  注册通道('提醒:新增', (_事件, 标题: string, 备注: string, 到期: number) =>
    新增提醒(String(标题 || ''), String(备注 || ''), Number(到期) || Date.now())
  )
  注册通道('提醒:完成', (_事件, id: number) => 完成提醒(Number(id)))
  注册通道('提醒:删除', (_事件, id: number) => 删除提醒(Number(id)))
}

/**
 * 用量 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 读取设置 } from '../数据层/设置仓库'
import { 读取用量概览 } from '../模型中枢/用量仓库'
import type { 注册器 } from './基础'

export function 注册用量通道(注册通道: 注册器): void {
  注册通道('用量:概览', () => {
    const 设置 = 读取设置()
    return 读取用量概览(设置, 设置.model)
  })
}

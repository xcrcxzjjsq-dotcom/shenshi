/**
 * 项目 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 列出项目, 删除项目, 新建项目, 重命名项目 } from '../数据层/会话仓库'
import type { 注册器 } from './基础'

export function 注册项目通道(注册通道: 注册器): void {
  注册通道('项目:列表', () => 列出项目())
  注册通道(
    '项目:新建',
    (_事件, 名称?: string, 文件夹?: string, 选项?: { color?: string; icon?: string; index?: boolean }) =>
      新建项目(名称, 文件夹, 选项)
  )
  注册通道('项目:重命名', (_事件, id: string, 名称: string) => {
    重命名项目(id, String(名称 || ''))
  })
  注册通道('项目:删除', (_事件, id: string) => {
    删除项目(id)
  })
}

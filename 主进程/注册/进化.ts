/**
 * 进化 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 列出进化记录 } from '../进化/进化仓库'
import { 执行全量迭代, 执行每日复盘, 进化日志目录 } from '../进化/进化引擎'
import { 应用更新, 检查更新 } from '../进化/自更新'
import { 优化失败技能 } from '../进化/技能进化'
import { 列出技能版本 } from '../数据层/技能版本仓库'
import { 取回归用例 } from '../进化/回归用例'
import { 取进化基线 } from '../数据层/进化基线仓库'
import { 归因统计 } from '../进化/失败归因仓库'
import { 回滚技能版本 } from '../技能/技能库'
import { dialog, shell } from 'electron'
import type { 注册器 } from './基础'

export function 注册进化通道(注册通道: 注册器): void {
  注册通道('进化:列表', () => 列出进化记录(100))
  注册通道('进化:立即复盘', () => 执行每日复盘('手动'))
  注册通道('进化:检查更新', () => 检查更新())
  注册通道('进化:应用更新', () => 应用更新())
  注册通道('进化:全量迭代', () => 执行全量迭代())
  注册通道('进化:优化技能', () => 优化失败技能())
  注册通道('进化:技能版本列表', (_事件, 文件: string) => 列出技能版本(String(文件 || '')))
  注册通道('进化:技能用例列表', (_事件, 文件: string) => 取回归用例(String(文件 || '')))
  注册通道('进化:进化基线', (_事件, 文件: string) => 取进化基线(String(文件 || '')))
  注册通道('进化:归因统计', () => 归因统计())
  注册通道('进化:回滚技能版本', async (_事件, id: number) => {
    const 版本Id = Number(id)
    const 同意 = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['确认回滚', '取消'],
      defaultId: 1,
      cancelId: 1,
      title: '回滚技能版本',
      message: '确定要把该技能内容恢复到选中的历史版本吗？',
      detail: '当前内容会先另存留档，可再次回滚；描述与标签保持不变。'
    })
    if (同意.response !== 0) return { ok: false, message: '用户取消回滚' }
    return 回滚技能版本(版本Id)
  })
  注册通道('进化:打开日志目录', async () => {
    await shell.openPath(进化日志目录())
  })
}

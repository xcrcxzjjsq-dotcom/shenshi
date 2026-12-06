/**
 * 定时 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 删除后台任务, 同步全部后台任务, 同步单条后台任务, 后台执行器支持 } from '../定时/Windows计划任务'
import { 保存定时任务, 删除定时任务, 定时列表, 读取定时运行记录 } from '../定时/定时仓库'
import { 停止常驻执行器, 常驻执行器状态, 确保常驻执行器 } from '../定时/常驻执行器'
import { 执行定时任务, 读取定时调度观测 } from '../定时/定时执行器'
import type { 注册器 } from './基础'

export function 注册定时通道(注册通道: 注册器): void {
  注册通道('定时:概览', () => {
    const 支持 = 后台执行器支持()
    const 列表 = 定时列表()
    const 常驻 = 常驻执行器状态()
    const 调度 = 读取定时调度观测()
    const 已登记 = 列表.filter((项) => 项.启用 && 项.下次运行 > 0)
    const 最近 = 已登记.slice().sort((甲, 乙) => 甲.下次运行 - 乙.下次运行)[0]
    return {
      列表,
      后台执行器: {
        ...支持,
        已就绪: Boolean(支持.支持),
        说明: 常驻.运行中
          ? `轻量常驻执行器正在后台待命；关闭应用后仍会按时间执行。已启用 ${已登记.length} 条。`
          : 支持.支持
            ? `安装版优先使用 Windows 计划任务；账户策略拒绝时会自动启用轻量常驻执行器。已启用 ${已登记.length} 条。`
            : 支持.说明,
        运行中: 常驻.运行中,
        进程号: 常驻.进程号,
        日志路径: 常驻.日志路径,
        最后活动: 常驻.最后活动,
        日志尾部: 常驻.日志尾部
      },
      调度,
      任务观测: {
        总数: 列表.length,
        启用: 已登记.length,
        到期: 列表.filter((项) => 项.启用 && 项.下次运行 > 0 && 项.下次运行 <= Date.now()).length,
        最近下次: 最近?.下次运行 ?? 0,
        最近下次标题: 最近?.标题 ?? ''
      }
    }
  })
  注册通道('定时:启动常驻', async () => {
    const 结果 = await 确保常驻执行器()
    return { ok: 结果.ok, message: 结果.message }
  })
  注册通道('定时:停止常驻', async () => {
    停止常驻执行器()
    return { ok: true, message: '常驻执行器已停止，开机登录项已关闭；启用中的任务下次保存时会重新拉起' }
  })
  注册通道('定时:保存', (_事件, 输入: Partial<import('../../共享/类型').定时任务> & { id?: string }) => 保存定时任务(输入 || {}))
  注册通道('定时:删除', async (_事件, id: string) => {
    删除定时任务(String(id || ''))
    let 结果: { ok: boolean; message: string }
    try {
      结果 = await 删除后台任务(String(id || ''))
    } catch (错误) {
      // 系统计划清理抛错时走失败分支：配置已删除，但明确告知用户计划清理失败
      return {
        ok: false,
        message: `任务配置已删除，但系统计划清理失败：${错误 instanceof Error ? 错误.message : String(错误)}`
      }
    }
    return 结果.ok
      ? { ok: true, message: '已删除定时任务及其系统计划' }
      : { ok: false, message: `任务配置已删除，但系统计划清理失败：${结果.message}` }
  })
  注册通道('定时:立即运行', (_事件, id: string) => 执行定时任务(String(id || ''), { 手动: true, 来源: '前台' }))
  注册通道('定时:运行记录', (_事件, id: string, 上限?: number) => 读取定时运行记录(String(id || ''), Number(上限) || 20))
  注册通道('定时:同步', async (_事件, id?: string) => {
    if (id) return 同步单条后台任务(String(id))
    const 结果 = await 同步全部后台任务()
    return { ok: 结果.ok, message: 结果.message + (结果.失败.length ? `\n${结果.失败.join('\n')}` : '') }
  })
}

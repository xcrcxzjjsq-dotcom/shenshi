/**
 * 无界面启动模式：开机拉活、旧后台守护、单条后台定时任务。
 *
 * 这些分支不需要 Chromium 窗口，单独放在这里，main.ts 只负责判断走哪条路。
 */
import { app, Notification } from 'electron'
import { 取能力 } from '../内核/能力'
import { 写崩溃日志 } from '../诊断/诊断'
import { 取定时任务 } from '../定时/定时仓库'
import { 执行定时任务 } from '../定时/定时执行器'
import { 同步单条后台任务 } from '../定时/Windows计划任务'
import { 确保常驻执行器 } from '../定时/常驻执行器'

const 关闭数据库 = 取能力<typeof import('../数据层/数据库').关闭数据库>('数据层.关闭', '内核')
const 启动自有网关 = 取能力<typeof import('../自有网关/管理').启动自有网关>('自有网关.启动', '内核')
const 停止自有网关 = 取能力<typeof import('../自有网关/管理').停止自有网关>('自有网关.停止', '内核')

export interface 后台启动参数 {
  后台守护: boolean
  开机拉活: boolean
  仅后台任务: boolean
  后台任务id: string
}

/** 处理无界面模式；返回 true 表示当前进程已经进入后台分支，调用方不要再建窗口 */
export async function 运行后台模式(参数: 后台启动参数): Promise<boolean> {
  if (参数.开机拉活) {
    // 登录时由 Windows 拉起：本进程只负责把轻量常驻执行器唤起来，然后立刻退出，不建窗口、不进托盘。
    const 结果 = await 确保常驻执行器()
    写崩溃日志('开机拉起常驻执行器', 结果.message)
    关闭数据库()
    app.quit()
    return true
  }

  if (参数.后台守护) {
    // 兼容旧的开机项参数：不再常驻完整 Chromium，只把轻量 Node 执行器唤起来就退出。
    const 结果 = await 确保常驻执行器()
    写崩溃日志('后台守护转轻量执行器', 结果.message)
    关闭数据库()
    app.quit()
    return true
  }

  if (!参数.仅后台任务) return false

  // 独立后台执行器：Windows 计划任务按单条任务的下次时间唤起本进程。
  // 这里不创建窗口，跑完这一条就把系统里的下一次登记刷新好，然后退出。
  写崩溃日志('后台任务启动', `id=${参数.后台任务id} exe=${process.execPath}`)
  void (async () => {
    let 成功 = false
    let 已续登 = false
    try {
      const 网关 = await 启动自有网关().catch((错误) => {
        写崩溃日志('定时任务启动网关失败', 错误 instanceof Error ? 错误.message : String(错误))
        return { running: false, error: String(错误) }
      })
      if (!网关.running) 写崩溃日志('定时任务无网关', '网关未运行，按直连模型继续')
      写崩溃日志('后台任务执行', `id=${参数.后台任务id} 网关=${网关.running ? 'running' : 'off'}`)
      const 结果 = await 执行定时任务(参数.后台任务id, { 来源: '后台' })
      成功 = 结果.ok
      // 应用关闭时只有后台进程存在，这里补一条系统通知，任务失败/完成用户能立刻看见
      try {
        if (Notification.isSupported()) {
          const 任务 = 取定时任务(参数.后台任务id)
          new Notification({
            title: `神识定时 · ${任务?.标题 || '任务'}${成功 ? '已完成' : '失败'}`,
            body: String(结果.message || '').replace(/\s+/g, ' ').slice(0, 220),
            silent: 成功
          }).show()
        }
      } catch (错误) {
        写崩溃日志('定时任务通知失败', 错误 instanceof Error ? 错误.message : String(错误))
      }
      const 续登 = await 同步单条后台任务(参数.后台任务id)
      已续登 = 续登.ok
    } catch (错误) {
      写崩溃日志('后台定时任务失败', 错误 instanceof Error ? 错误.message : String(错误))
    } finally {
      // 即使执行/通知/续登抛出，也要把下一次系统任务补上；否则应用关闭时循环任务会断链。
      if (!已续登) {
        try {
          await 同步单条后台任务(参数.后台任务id)
        } catch (错误) {
          写崩溃日志('后台任务续登失败', 错误 instanceof Error ? 错误.message : String(错误))
        }
      }
      try {
        await 停止自有网关()
      } catch {
        // 退出阶段停止网关失败不阻断
      }
      关闭数据库()
      app.exit(成功 ? 0 : 1)
    }
  })()
  return true
}

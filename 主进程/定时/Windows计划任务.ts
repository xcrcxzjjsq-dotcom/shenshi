import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { app } from 'electron'
import { 定时列表, 取定时任务 } from './定时仓库'
import { 确保常驻执行器, 停止常驻执行器 } from './常驻执行器'
import type { 定时任务 } from '../../共享/类型'

const 执行 = promisify(execFile)

function 任务名(id: string): string {
  return `神识定时_${String(id || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 36)}`
}

function 程序路径(): string {
  return process.execPath
}

function 命令参数(id: string): string {
  return `"${程序路径()}" --run-task ${id}`
}

function 两位(值: number): string {
  return String(值).padStart(2, '0')
}

function 计划日期(时间: number): { 日期: string; 时间: string } {
  // Windows 计划任务只精确到分钟：向上取整到下一分钟，保证创建时不会已经过期
  const 最早 = Math.max(时间, Date.now() + 60_000)
  const 目标 = new Date(Math.ceil(最早 / 60_000) * 60_000)
  return {
    日期: `${目标.getFullYear()}/${两位(目标.getMonth() + 1)}/${两位(目标.getDate())}`,
    时间: `${两位(目标.getHours())}:${两位(目标.getMinutes())}`
  }
}

async function 调用(参数: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const 结果 = await 执行('schtasks.exe', 参数, {
      windowsHide: true,
      timeout: 20_000,
      encoding: 'utf8'
    })
    return { ok: true, stdout: 结果.stdout || '', stderr: 结果.stderr || '' }
  } catch (错误) {
    const 记录 = 错误 as { stdout?: string; stderr?: string; message?: string }
    return {
      ok: false,
      stdout: 记录.stdout || '',
      stderr: 记录.stderr || 记录.message || 'schtasks 执行失败'
    }
  }
}

/** 这台机器是否支持独立后台执行器。开发版不注册，避免把 electron.exe 写进系统任务。 */
export function 后台执行器支持(): { 支持: boolean; 说明: string } {
  if (!app.isPackaged) {
    return { 支持: false, 说明: '开发版不注册 Windows 计划任务；安装版会自动获得独立后台执行能力。' }
  }
  if (process.platform !== 'win32') {
    return { 支持: false, 说明: '独立后台执行器目前针对 Windows 计划任务实现。' }
  }
  return { 支持: true, 说明: '安装版优先登记 Windows 计划任务；若账户策略拒绝，会自动启用常驻后台执行器。' }
}

export async function 注册单次后台任务(任务: 定时任务): Promise<{ ok: boolean; message: string }> {
  const 支持 = 后台执行器支持()
  if (!支持.支持) return { ok: false, message: 支持.说明 }
  if (!任务.启用 || 任务.下次运行 <= 0) {
    return 删除后台任务(任务.id)
  }
  const { 日期, 时间 } = 计划日期(任务.下次运行)
  const 创建 = await 调用([
    '/Create',
    '/TN',
    任务名(任务.id),
    '/TR',
    命令参数(任务.id),
    '/SC',
    'ONCE',
    '/SD',
    日期,
    '/ST',
    时间,
    '/F',
    '/RL',
    'LIMITED'
  ])
  if (!创建.ok) {
    const 错误文本 = `${创建.stderr || ''}\n${创建.stdout || ''}`.trim().split(/\r?\n/).slice(-1)[0] || '未知错误'
    // schtasks 在中文系统输出 GBK，错误文本可能乱码，无法稳定匹配“拒绝访问”；
    // 任何登记失败都先尝试常驻执行器，能把任务按时跑起来比区分错误原因更重要。
    const 常驻 = await 确保常驻执行器()
    if (常驻.ok) {
      return { ok: true, message: `系统计划任务不可用；${常驻.message}，到点会自动执行` }
    }
    return { ok: false, message: `写入 Windows 计划任务失败：${错误文本}；${常驻.message}` }
  }
  return { ok: true, message: `已登记 ${日期} ${时间} 的后台执行` }
}

/** 没有启用任务时收掉常驻进程与登录项；还有任务时保持现状 */
function 收口空闲常驻(): void {
  const 启用数 = 定时列表().filter((任务) => 任务.启用 && 任务.下次运行 > 0).length
  if (启用数 === 0) 停止常驻执行器()
}

export async function 删除后台任务(id: string): Promise<{ ok: boolean; message: string }> {
  const 删除 = await 调用(['/Delete', '/TN', 任务名(id), '/F'])
  if (删除.ok) {
    收口空闲常驻()
    return { ok: true, message: '已移除系统计划任务' }
  }
  // schtasks 在中文系统返回 GBK，错误文本会乱码；用 /Query 复核更可靠。
  const 仍存在 = await 查询后台任务(id)
  if (!仍存在) {
    收口空闲常驻()
    return { ok: true, message: '系统计划任务原本不存在' }
  }
  const 文本 = `${删除.stderr} ${删除.stdout}`
  if (/找不到|cannot find|does not exist|ERROR: The system cannot find/i.test(文本)) {
    收口空闲常驻()
    return { ok: true, message: '系统计划任务原本不存在' }
  }
  return { ok: false, message: `移除系统计划任务失败：${文本.trim().split(/\r?\n/).slice(-1)[0] || '未知错误'}` }
}

export async function 查询后台任务(id: string): Promise<boolean> {
  const 查询 = await 调用(['/Query', '/TN', 任务名(id), '/FO', 'CSV', '/NH'])
  return 查询.ok
}

/** 把一条任务的下次时间写入系统；成功返回可展示说明 */
export async function 同步单条后台任务(id: string): Promise<{ ok: boolean; message: string }> {
  const 任务 = 取定时任务(id)
  if (!任务) return { ok: false, message: '任务不存在' }
  return 注册单次后台任务(任务)
}

/** 启动/保存设置后把全部任务刷新一遍；逐条返回失败原因，不隐藏 */
export async function 同步全部后台任务(): Promise<{ ok: boolean; message: string; 失败: string[] }> {
  const 支持 = 后台执行器支持()
  if (!支持.支持) return { ok: false, message: 支持.说明, 失败: [] }
  const 启用数 = 定时列表().filter((任务) => 任务.启用 && 任务.下次运行 > 0).length
  if (启用数 === 0) {
    停止常驻执行器()
    return { ok: true, message: '没有启用中的定时任务，常驻执行器与开机登录项已关闭', 失败: [] }
  }
  const 失败: string[] = []
  let 常驻 = false
  for (const 任务 of 定时列表()) {
    const 结果 = await 注册单次后台任务(任务)
    if (结果.ok && 结果.message.includes('常驻')) 常驻 = true
    if (!结果.ok) 失败.push(`${任务.标题}：${结果.message}`)
  }
  return {
    ok: 失败.length === 0,
    message:
      失败.length > 0
        ? `${失败.length} 条任务登记失败`
        : 常驻
          ? '定时任务已交由常驻后台执行器，应用关闭后仍会按时执行'
          : '全部定时任务已登记到 Windows 计划任务',
    失败
  }
}

/** 供诊断页使用的路径文案 */
export function 后台任务名(id: string): string {
  return 任务名(id)
}

export function 程序目录(): string {
  return path.dirname(程序路径())
}

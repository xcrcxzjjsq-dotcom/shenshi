import path from 'node:path'
import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { app, shell } from 'electron'
import { 数据子目录 } from '../数据层/数据根'

const 执行文件 = promisify(execFile)
const 任务名 = '小M后台心跳'

interface 后台心跳状态 {
  支持: boolean
  已安装: boolean
  任务名: string
  说明: string
}

function 用户数据目录(): string {
  return app.getPath('userData')
}

function 守护目录(): string {
  return 数据子目录('数据', '后台心跳')
}

function 守护脚本路径(): string {
  return path.join(守护目录(), '心跳守护.ps1')
}

function 停止标记路径(): string {
  return path.join(守护目录(), '停止.flag')
}

function 启动目录(): string {
  const 漫游 = process.env.APPDATA
  if (!漫游) return path.join(用户数据目录(), '启动')
  return path.join(漫游, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup')
}

function 快捷方式路径(): string {
  return path.join(启动目录(), '小M后台心跳.lnk')
}

function PowerShell程序(): string {
  const 系统盘 = process.env.SystemRoot || 'C:\\Windows'
  return path.join(系统盘, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

function 单引号(文本: string): string {
  return `'${文本.replace(/'/g, "''")}'`
}

async function 查询任务(): Promise<boolean> {
  try {
    await 执行文件('schtasks.exe', ['/Query', '/TN', 任务名], {
      windowsHide: true,
      timeout: 20000
    })
    return true
  } catch {
    return false
  }
}

function 登录自启已安装(): boolean {
  return fs.existsSync(快捷方式路径()) && fs.existsSync(守护脚本路径())
}

/** 数据根目录迁移后，旧启动快捷方式仍指向旧脚本；这里把脚本和快捷方式重写到当前位置 */
export function 修复后台心跳路径(): void {
  if (!fs.existsSync(快捷方式路径())) return
  try {
    写守护脚本()
    写启动快捷方式()
  } catch {
    // 修复失败不阻断启动；用户下次点「安装后台心跳」会重建
  }
}

function 写守护脚本(): void {
  fs.mkdirSync(守护目录(), { recursive: true })
  const 程序路径 = process.execPath
  const 脚本 = [
    '# 神识 后台心跳守护：登录后常驻，每 30 分钟运行一次无窗口心跳。',
    '# 由神识生成；删除本文件或点击“卸载后台心跳”即可停止。',
    `$程序 = ${单引号(程序路径)}`,
    `$停止标记 = ${单引号(停止标记路径())}`,
    'while (-not (Test-Path -LiteralPath $停止标记)) {',
    '  if (-not (Test-Path -LiteralPath $程序)) { break }',
    '  $进程 = Start-Process -FilePath $程序 -ArgumentList \'--heartbeat-only\' -WindowStyle Hidden -Wait -PassThru',
    '  for ($秒 = 0; $秒 -lt 1800; $秒++) {',
    '    if (Test-Path -LiteralPath $停止标记) { exit }',
    '    Start-Sleep -Seconds 1',
    '  }',
    '}',
    'exit',
    ''
  ].join('\r\n')
  // Windows PowerShell 5 需要 BOM 才能稳定按 UTF-8 读取中文路径
  fs.writeFileSync(守护脚本路径(), Buffer.from(`\uFEFF${脚本}`, 'utf8'))
}

function 写启动快捷方式(): void {
  fs.mkdirSync(启动目录(), { recursive: true })
  const 结果 = shell.writeShortcutLink(快捷方式路径(), 'create', {
    target: PowerShell程序(),
    args: `-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${守护脚本路径()}"`,
    cwd: 守护目录(),
    description: '神识 后台心跳：每 30 分钟运行一次无窗口心跳',
    icon: process.execPath,
    iconIndex: 0
  })
  if (!结果) throw new Error('创建启动快捷方式失败')
}

async function 启动守护(): Promise<void> {
  const 结果 = await shell.openPath(快捷方式路径())
  if (结果) throw new Error(`启动登录自启守护失败：${结果}`)
}

function 清理登录自启(): void {
  if (fs.existsSync(快捷方式路径())) fs.unlinkSync(快捷方式路径())
  if (fs.existsSync(守护脚本路径())) fs.unlinkSync(守护脚本路径())
  const 目录 = 守护目录()
  if (fs.existsSync(目录)) {
    try {
      fs.rmdirSync(目录)
    } catch {
      // 守护进程仍在收尾时目录可能非空，留着不影响下次安装
    }
  }
}

async function 卸载计划任务(): Promise<{ ok: boolean; message: string }> {
  if (!(await 查询任务())) return { ok: true, message: '计划任务本来就不存在' }
  try {
    await 执行文件('schtasks.exe', ['/Delete', '/TN', 任务名, '/F'], {
      windowsHide: true,
      timeout: 20000
    })
    return { ok: true, message: `已删除计划任务「${任务名}」` }
  } catch (错误) {
    const 对象 = 错误 as { stdout?: string; stderr?: string; message?: string }
    const 输出 = `${对象.stdout || ''}${对象.stderr || ''}`.trim()
    return { ok: false, message: `删除计划任务失败：${输出 || 对象.message || String(错误)}` }
  }
}

export async function 后台心跳状态(): Promise<后台心跳状态> {
  if (process.platform !== 'win32') {
    return { 支持: false, 已安装: false, 任务名, 说明: '只有 Windows 支持后台心跳' }
  }
  if (!app.isPackaged) {
    return {
      支持: false,
      已安装: false,
      任务名,
      说明: '开发模式下不安装后台心跳；打包后的安装版才能注册登录自启守护'
    }
  }
  const 计划任务 = await 查询任务()
  const 登录自启 = 登录自启已安装()
  const 已安装 = 计划任务 || 登录自启
  let 说明 = '未安装：关闭神识 后不会自动心跳，点“安装后台心跳”可注册当前用户的登录自启守护'
  if (计划任务) {
    说明 = '已安装计划任务：神识 关闭后每 30 分钟自动运行一次无窗口心跳'
  } else if (登录自启) {
    说明 = '已安装登录自启守护：登录 Windows 后常驻后台，每 30 分钟运行一次无窗口心跳'
  }
  return { 支持: true, 已安装, 任务名, 说明 }
}

export async function 安装后台心跳(): Promise<{ ok: boolean; message: string }> {
  if (process.platform !== 'win32') return { ok: false, message: '只有 Windows 支持后台心跳' }
  if (!app.isPackaged) {
    return { ok: false, message: '开发模式不注册后台心跳；请先打包安装，再在安装版里点这个按钮' }
  }
  if (await 查询任务()) {
    return { ok: true, message: `计划任务「${任务名}」已存在，无需重复安装` }
  }
  if (登录自启已安装()) {
    return { ok: true, message: '登录自启守护已存在，无需重复安装' }
  }

  fs.mkdirSync(守护目录(), { recursive: true })
  if (fs.existsSync(停止标记路径())) fs.unlinkSync(停止标记路径())

  const 程序 = process.execPath
  const 命令 = `"${程序}" --heartbeat-only`
  try {
    await 执行文件(
      'schtasks.exe',
      ['/Create', '/TN', 任务名, '/TR', 命令, '/SC', 'MINUTE', '/MO', '30', '/F', '/RL', 'LIMITED'],
      { windowsHide: true, timeout: 30000 }
    )
    清理登录自启()
    return { ok: true, message: `已安装计划任务「${任务名}」：每 30 分钟运行一次无窗口心跳` }
  } catch (计划任务错误) {
    const 对象 = 计划任务错误 as { stdout?: string; stderr?: string; message?: string }
    const 原始输出 = `${对象.stdout || ''}${对象.stderr || ''}`.trim()
    const 是权限问题 = /access is denied|拒绝访问|ERROR:.*denied/i.test(原始输出)
    try {
      写守护脚本()
      写启动快捷方式()
      await 启动守护()
      const 补充 = 是权限问题
        ? '当前账户无权创建计划任务，已自动改为登录自启守护'
        : `计划任务创建失败（${原始输出 || 对象.message || String(计划任务错误)}），已自动改为登录自启守护`
      return {
        ok: true,
        message: `已安装后台心跳：${补充}。登录 Windows 后常驻，每 30 分钟运行一次无窗口心跳`
      }
    } catch (降级错误) {
      return {
        ok: false,
        message: `安装后台心跳失败：${降级错误 instanceof Error ? 降级错误.message : String(降级错误)}${
          原始输出 ? `；计划任务错误：${原始输出}` : ''
        }`
      }
    }
  }
}

export async function 卸载后台心跳(): Promise<{ ok: boolean; message: string }> {
  if (process.platform !== 'win32') return { ok: false, message: '只有 Windows 支持后台心跳' }
  const 消息: string[] = []
  const 计划任务 = await 卸载计划任务()
  if (!计划任务.ok) 消息.push(计划任务.message)

  if (登录自启已安装() || fs.existsSync(守护目录())) {
    fs.mkdirSync(守护目录(), { recursive: true })
    fs.writeFileSync(停止标记路径(), '停止', 'utf8')
    await new Promise((完成) => setTimeout(完成, 2200))
    清理登录自启()
    if (fs.existsSync(停止标记路径())) fs.unlinkSync(停止标记路径())
    消息.push('已删除登录自启守护')
  }

  if (计划任务.ok && 消息.length === 0) return { ok: true, message: 计划任务.message }
  if (消息.length > 0) return { ok: true, message: 消息.join('；') }
  return { ok: true, message: '后台心跳本来就没有安装' }
}

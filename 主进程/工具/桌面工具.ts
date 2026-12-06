import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { 数据目录 } from '../基础/路径'
import { 取能力 } from '../内核/能力'
import { 本地时间戳 } from '../基础/本地日期'
import type { 工具上下文, 工具结果 } from './类型'
import { 安全门槛启用 } from '../../共享/安全门槛'

// 设置能力经内核派发，调用方 '工具'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '工具')

const 执行文件 = promisify(execFile)

/**
 * 桌面接管只通过固定的 PowerShell 脚本执行，具体参数全部走环境变量传入，
 * 不拼接命令行字符串，避免模型给出的文本变成任意命令。
 */
const 桌面脚本 = `
$ErrorActionPreference = 'Stop'
$OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$动作 = $env:XIAOM_DESKTOP_ACTION

function 输出文本($文本) {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  Write-Output $文本
}

function 保存屏幕截图($目标) {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $区域 = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $图 = New-Object System.Drawing.Bitmap $区域.Width, $区域.Height
  $画 = [System.Drawing.Graphics]::FromImage($图)
  $画.CopyFromScreen($区域.Left, $区域.Top, 0, 0, $图.Size)
  $目录 = Split-Path -Parent $目标
  if (-not (Test-Path -LiteralPath $目录)) { New-Item -ItemType Directory -Path $目录 -Force | Out-Null }
  $图.Save($目标, [System.Drawing.Imaging.ImageFormat]::Png)
  $画.Dispose()
  $图.Dispose()
  return $区域
}

if ($动作 -eq 'screenshot') {
  $区域 = 保存屏幕截图 $env:XIAOM_DESKTOP_OUT
  输出文本 ('已截取屏幕：' + $env:XIAOM_DESKTOP_OUT + '（' + $区域.Width + '×' + $区域.Height + '）')
  exit 0
}

if ($动作 -eq 'ocr') {
  $图片 = $env:XIAOM_DESKTOP_IMAGE
  if (-not $图片) {
    $图片 = $env:XIAOM_DESKTOP_OUT
    保存屏幕截图 $图片 | Out-Null
  }
  if (-not (Test-Path -LiteralPath $图片)) { throw ('图片不存在：' + $图片) }

  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $作为任务 = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*'
  })[0]
  if (-not $作为任务) { throw '当前系统不支持 WinRT 异步任务转换' }

  function 等待结果($操作, $类型) {
    $任务 = $作为任务.MakeGenericMethod($类型).Invoke($null, @($操作))
    $任务.Wait(-1) | Out-Null
    return $任务.Result
  }

  [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
  [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
  [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
  [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType = WindowsRuntime] | Out-Null

  $文件 = 等待结果 ([Windows.Storage.StorageFile]::GetFileFromPathAsync($图片)) ([Windows.Storage.StorageFile])
  $流 = 等待结果 ($文件.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $解码 = 等待结果 ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($流)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $位图 = 等待结果 ($解码.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $引擎 = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if (-not $引擎) { throw '系统没有可用的 OCR 语言包，请在 Windows 设置里安装中文或英文语言' }
  $识别 = 等待结果 ($引擎.RecognizeAsync($位图)) ([Windows.Media.Ocr.OcrResult])
  $文本 = $识别.Text
  if (-not $文本) { $文本 = '（没有识别到文字）' }
  输出文本 ('已识别屏幕文字（' + $图片 + '）：' + [Environment]::NewLine + $文本)
  exit 0
}

if ($动作 -eq 'windows') {
  $列表 = @(Get-Process | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle.Trim() -ne '' } | ForEach-Object {
    [PSCustomObject]@{
      pid = $_.Id
      process = $_.ProcessName
      title = $_.MainWindowTitle
    }
  })
  输出文本 ($列表 | ConvertTo-Json -Compress -Depth 4)
  exit 0
}

if ($动作 -eq 'activate') {
  Add-Type @'
using System;
using System.Runtime.InteropServices;
public class XiaoMWindow {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
'@
  $进程 = Get-Process -Id ([int]$env:XIAOM_DESKTOP_PID) -ErrorAction Stop
  if (-not $进程.MainWindowHandle -or $进程.MainWindowHandle -eq 0) { throw '该进程没有可见主窗口' }
  [XiaoMWindow]::ShowWindow($进程.MainWindowHandle, 9) | Out-Null
  $结果 = [XiaoMWindow]::SetForegroundWindow($进程.MainWindowHandle)
  输出文本 ('已激活窗口：' + $进程.MainWindowTitle + '（pid ' + $进程.Id + '，SetForegroundWindow=' + $结果 + '）')
  exit 0
}

if ($动作 -eq 'open') {
  $参数 = @()
  if ($env:XIAOM_DESKTOP_ARGS) {
    $参数 = @($env:XIAOM_DESKTOP_ARGS -split [Environment]::NewLine)
  }
  $进程 = Start-Process -FilePath $env:XIAOM_DESKTOP_PATH -ArgumentList $参数 -PassThru
  输出文本 ('已启动：' + $env:XIAOM_DESKTOP_PATH + '（pid ' + $进程.Id + '）')
  exit 0
}

if ($动作 -eq 'click') {
  Add-Type @'
using System;
using System.Runtime.InteropServices;
public class XiaoMMouse {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
}
'@
  $x = [int]$env:XIAOM_DESKTOP_X
  $y = [int]$env:XIAOM_DESKTOP_Y
  $按钮 = $env:XIAOM_DESKTOP_BUTTON
  $次数 = [int]$env:XIAOM_DESKTOP_COUNT
  if (-not [XiaoMMouse]::SetCursorPos($x, $y)) { throw '鼠标移动失败，坐标可能超出屏幕' }
  $按下 = 0x0002
  $抬起 = 0x0004
  if ($按钮 -eq 'right') { $按下 = 0x0008; $抬起 = 0x0010 }
  if ($按钮 -eq 'middle') { $按下 = 0x0020; $抬起 = 0x0040 }
  for ($i = 0; $i -lt $次数; $i++) {
    [XiaoMMouse]::mouse_event($按下, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 40
    [XiaoMMouse]::mouse_event($抬起, 0, 0, 0, [UIntPtr]::Zero)
    if ($i -lt ($次数 - 1)) { Start-Sleep -Milliseconds 80 }
  }
  输出文本 ('已点击 (' + $x + ', ' + $y + ')，按钮 ' + $按钮 + '，次数 ' + $次数)
  exit 0
}

if ($动作 -eq 'type') {
  Add-Type -AssemblyName System.Windows.Forms
  $旧剪贴板 = ''
  try { $旧剪贴板 = Get-Clipboard -Raw -ErrorAction SilentlyContinue } catch { }
  Set-Clipboard -Value $env:XIAOM_DESKTOP_TEXT
  [System.Windows.Forms.SendKeys]::SendWait('^v')
  Start-Sleep -Milliseconds 350
  try { Set-Clipboard -Value $旧剪贴板 } catch { }
  输出文本 ('已输入 ' + $env:XIAOM_DESKTOP_TEXT.Length + ' 个字符（通过剪贴板粘贴，支持中文）')
  exit 0
}

if ($动作 -eq 'keys') {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.SendKeys]::SendWait($env:XIAOM_DESKTOP_KEYS)
  输出文本 ('已发送按键：' + $env:XIAOM_DESKTOP_KEYS)
  exit 0
}

throw ('未知桌面动作：' + $动作)
`

function 文本(值: unknown): string {
  return typeof 值 === 'string' ? 值 : ''
}

function 整数(值: unknown): number {
  const 数 = Number(值)
  return Number.isFinite(数) ? Math.trunc(数) : 0
}

/** 允许启动真实存在的文件、常见可执行名和系统协议，其他文本一律拒绝 */
function 启动目标合法(目标: string): boolean {
  if (!目标) return false
  if (/^(https?:\/\/|mailto:|ms-settings:|shell:)/i.test(目标)) return true
  try {
    if (fs.statSync(目标).isFile()) return true
  } catch {
    // 允许 notepad.exe、calc.exe 这类由系统解析的可执行名
  }
  return /^[a-zA-Z0-9._-]+\.(exe|cmd|bat|lnk)$/i.test(目标)
}

export async function 桌面工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  if (安全门槛启用 && ctx.权限 !== '高权限') {
    return { ok: false, content: '⛔ 桌面接管只允许在「高权限」会话使用。请先在对话窗口右上角切换权限。' }
  }

  const 动作 = 文本(参数.action).trim().toLowerCase()
  if (安全门槛启用 && 动作 === 'type' && 读取设置().开放爪.沙盒.剪贴板 !== '读写') {
    return { ok: false, content: '⛔ 安全边界里的剪贴板权限不是「读写」，无法通过剪贴板输入中文。请到 设置 → 安全边界 → 剪贴板 调整。' }
  }
  const 允许动作 = ['screenshot', 'windows', 'activate', 'open', 'click', 'type', 'keys', 'ocr']
  if (!允许动作.includes(动作)) {
    return {
      ok: false,
      content: `❌ 不支持的桌面动作：${动作 || '（空）'}。可用动作：screenshot、windows、activate、open、click、type、keys、ocr`
    }
  }

  const 环境: NodeJS.ProcessEnv = {
    ...process.env,
    XIAOM_DESKTOP_ACTION: 动作
  }

  if (动作 === 'screenshot' || 动作 === 'ocr') {
    const 指定图片 = 文本(参数.path).trim()
    if (动作 === 'ocr' && 指定图片) {
      const 绝对 = path.resolve(指定图片)
      if (!fs.existsSync(绝对) || !fs.statSync(绝对).isFile()) {
        return { ok: false, content: `❌ OCR 图片不存在：${绝对}` }
      }
      环境.XIAOM_DESKTOP_IMAGE = 绝对
    } else {
      const 目录 = path.join(数据目录(), '桌面截图')
      fs.mkdirSync(目录, { recursive: true })
      const 目标 = path.join(目录, `${本地时间戳()}-${Math.random().toString(16).slice(2, 8)}.png`)
      环境.XIAOM_DESKTOP_OUT = 目标
    }
  }

  if (动作 === 'activate') {
    const pid = 整数(参数.pid)
    if (pid <= 0) return { ok: false, content: '❌ activate 需要正整数 pid；可先调用 action=windows 获取窗口列表。' }
    环境.XIAOM_DESKTOP_PID = String(pid)
  }

  if (动作 === 'open') {
    const 目标 = 文本(参数.path).trim()
    if (!启动目标合法(目标)) {
      return { ok: false, content: `❌ 启动目标不存在或不是可执行文件：${目标 || '（空）'}` }
    }
    环境.XIAOM_DESKTOP_PATH = 目标
    const 参数组 = 参数.args
    if (Array.isArray(参数组)) {
      环境.XIAOM_DESKTOP_ARGS = 参数组.map((项) => String(项)).slice(0, 20).join('\n')
    } else if (typeof 参数组 === 'string' && 参数组.trim()) {
      环境.XIAOM_DESKTOP_ARGS = 参数组.trim()
    }
  }

  if (动作 === 'click') {
    const x = 整数(参数.x)
    const y = 整数(参数.y)
    if (x < 0 || y < 0) return { ok: false, content: '❌ click 需要非负的 x、y 屏幕坐标。' }
    const 按钮 = ['left', 'right', 'middle'].includes(文本(参数.button)) ? 文本(参数.button) : 'left'
    const 次数 = Math.max(1, Math.min(2, 整数(参数.count) || 1))
    环境.XIAOM_DESKTOP_X = String(x)
    环境.XIAOM_DESKTOP_Y = String(y)
    环境.XIAOM_DESKTOP_BUTTON = 按钮
    环境.XIAOM_DESKTOP_COUNT = String(次数)
  }

  if (动作 === 'type') {
    环境.XIAOM_DESKTOP_TEXT = 文本(参数.text).slice(0, 20000)
    if (!环境.XIAOM_DESKTOP_TEXT) return { ok: false, content: '❌ type 需要 text 参数。' }
  }

  if (动作 === 'keys') {
    环境.XIAOM_DESKTOP_KEYS = 文本(参数.keys).slice(0, 500)
    if (!环境.XIAOM_DESKTOP_KEYS) return { ok: false, content: '❌ keys 需要 keys 参数，例如 ^c、%{F4}、{ENTER}。' }
  }

  try {
    const 结果 = await 执行文件(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 桌面脚本],
      {
        env: 环境,
        timeout: 30000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true
      }
    )
    const 输出 = `${结果.stdout || ''}${结果.stderr || ''}`.trim()
    return { ok: true, content: 输出 || '桌面操作已完成，没有输出' }
  } catch (错误) {
    const 对象 = 错误 as { stdout?: string; stderr?: string; message?: string; code?: number | string }
    const 输出 = `${对象.stdout || ''}${对象.stderr || ''}`.trim()
    return {
      ok: false,
      content: `❌ 桌面操作失败（退出码 ${String(对象.code ?? '未知')}）\n${输出 || 对象.message || String(错误)}`.slice(-20000)
    }
  }
}

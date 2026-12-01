import { app } from 'electron'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { 语音合成结果, 语音合成状态 } from '../../共享/类型'

const 状态缓存毫秒 = 5 * 60_000
let 状态缓存: { 时间: number; 值: 语音合成状态 } | null = null

function 电源Shell(): string {
  const 系统盘 = process.env.SystemRoot || 'C:\\Windows'
  return path.join(系统盘, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

function 临时目录(): string {
  const 目录 = path.join(os.tmpdir(), 'ShenShiTTS')
  fs.mkdirSync(目录, { recursive: true })
  return 目录
}

/** 朗读音频留在 userData，返回 file:// 地址；file:// 页面只允许同源文件播放。 */
function 朗读缓存目录(): string {
  const 目录 = path.join(app.getPath('userData'), '朗读缓存')
  fs.mkdirSync(目录, { recursive: true })
  return 目录
}

function 清理朗读缓存(): void {
  try {
    const 目录 = 朗读缓存目录()
    const 保留时间 = Date.now() - 24 * 60 * 60_000
    const 文件们 = fs
      .readdirSync(目录)
      .filter((名) => /\.wav$/i.test(名))
      .map((名) => {
        const 完整 = path.join(目录, 名)
        return { 完整, 时间: fs.statSync(完整).mtimeMs }
      })
    for (const 项 of 文件们.filter((项) => 项.时间 < 保留时间)) fs.rmSync(项.完整, { force: true })
    const 剩余 = 文件们.filter((项) => 项.时间 >= 保留时间).sort((甲, 乙) => 乙.时间 - 甲.时间)
    for (const 项 of 剩余.slice(30)) fs.rmSync(项.完整, { force: true })
  } catch {
    // 缓存清理失败不影响合成
  }
}

function 跑脚本(脚本: string, 参数: string[], 超时毫秒: number): Promise<string> {
  return new Promise((完成, 失败) => {
    const 脚本路径 = path.join(临时目录(), `tts-${randomUUID()}.ps1`)
    fs.writeFileSync(脚本路径, 脚本, 'utf-8')
    execFile(
      电源Shell(),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', 脚本路径, ...参数],
      { windowsHide: true, timeout: 超时毫秒, maxBuffer: 8 * 1024 * 1024 },
      (错误, 标准输出, 标准错误) => {
        try {
          fs.rmSync(脚本路径, { force: true })
        } catch {
          // 临时脚本清理失败不影响合成结果
        }
        if (错误) {
          失败(new Error(String(标准错误 || 错误.message || '系统语音执行失败').trim()))
          return
        }
        完成(String(标准输出 || ''))
      }
    )
  })
}

// 这段脚本只用 ASCII 标识符；中文文本从独立 UTF-8 文件读入，避免命令行转义破坏内容。
const 状态脚本 = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
foreach ($voice in $synth.GetInstalledVoices()) {
  if ($voice.Enabled) {
    $info = $voice.VoiceInfo
    Write-Output ($info.Name + "|" + $info.Culture.Name)
  }
}
$synth.Dispose()
`

function 解析音色(输出: string): Array<{ 名称: string; 区域: string }> {
  return String(输出 || '')
    .split(/\r?\n/)
    .map((行) => 行.trim())
    .filter((行) => 行.includes('|'))
    .map((行) => {
      const [名称, 区域] = 行.split('|')
      return { 名称: String(名称 || '').trim(), 区域: String(区域 || '').trim() }
    })
    .filter((项) => 项.名称)
}

function 选默认音色(音色: Array<{ 名称: string; 区域: string }>): string {
  const 中文 = 音色.filter((项) => /^zh/i.test(项.区域))
  const 优先 = 中文.find((项) => /Huihui|Yaoyao|Kangkang/i.test(项.名称)) || 中文[0] || 音色[0]
  return 优先?.名称 || ''
}

export function 取语音合成状态(强制 = false): Promise<语音合成状态> {
  if (!强制 && 状态缓存 && Date.now() - 状态缓存.时间 < 状态缓存毫秒) {
    return Promise.resolve(状态缓存.值)
  }
  if (process.platform !== 'win32') {
    const 值: 语音合成状态 = {
      可用: false,
      引擎: 'Windows 系统语音',
      音色: [],
      默认音色: '',
      说明: '当前系统不支持 Windows 系统语音，朗读响应不可用。'
    }
    return Promise.resolve(值)
  }
  return 跑脚本(状态脚本, [], 8000)
    .then((输出) => {
      const 音色 = 解析音色(输出)
      const 值: 语音合成状态 = {
        可用: 音色.length > 0,
        引擎: 'Windows 系统语音',
        音色: 音色.map((项) => 项.名称),
        默认音色: 选默认音色(音色),
        说明: 音色.length > 0 ? `已发现 ${音色.length} 个系统音色；朗读只在本机完成。` : '系统没有安装可用语音音色。'
      }
      状态缓存 = { 时间: Date.now(), 值 }
      return 值
    })
    .catch((错误) => ({
      可用: false,
      引擎: 'Windows 系统语音',
      音色: [],
      默认音色: '',
      说明: `Windows 系统语音不可用：${错误 instanceof Error ? 错误.message : String(错误)}`
    }))
}

const 合成脚本 = `
param(
  [Parameter(Mandatory=$true)][string]$TextFile,
  [Parameter(Mandatory=$true)][string]$OutFile,
  [string]$Voice = '',
  [int]$Rate = 0,
  [int]$Volume = 100
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$text = [IO.File]::ReadAllText($TextFile, [Text.Encoding]::UTF8)
if ([string]::IsNullOrWhiteSpace($text)) { throw '没有可朗读的文本' }
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  if (-not [string]::IsNullOrWhiteSpace($Voice)) {
    try { $synth.SelectVoice($Voice) } catch { }
  }
  $synth.Rate = [Math]::Min(10, [Math]::Max(-10, $Rate))
  $synth.Volume = [Math]::Min(100, [Math]::Max(0, $Volume))
  $synth.SetOutputToWaveFile($OutFile)
  $synth.Speak($text)
} finally {
  $synth.Dispose()
}
`

function 清理朗读文本(文本: string): string {
  return String(文本 || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 12000)
}

export async function 合成语音(
  文本: string,
  音色?: string,
  语速?: number,
  音量?: number
): Promise<语音合成结果> {
  const 原文 = 清理朗读文本(文本)
  if (!原文) return { ok: false, message: '没有可朗读的文本' }
  const 状态 = await 取语音合成状态()
  if (!状态.可用) return { ok: false, message: 状态.说明, 引擎: 状态.引擎 }
  const 目录 = 临时目录()
  const 缓存 = 朗读缓存目录()
  const id = randomUUID()
  const 文本路径 = path.join(目录, `text-${id}.txt`)
  const 音频路径 = path.join(缓存, `voice-${id}.wav`)
  清理朗读缓存()
  fs.writeFileSync(文本路径, 原文, 'utf-8')
  try {
    const 选音色 = String(音色 || '').trim() || 状态.默认音色
    const 合法语速 = Math.max(-10, Math.min(10, Math.round(Number(语速) || 0)))
    const 合法音量 = Math.max(0, Math.min(100, Math.round(Number(音量) || 100)))
    const 输出 = await 跑脚本(
      合成脚本,
      [
        '-TextFile',
        文本路径,
        '-OutFile',
        音频路径,
        '-Voice',
        选音色,
        '-Rate',
        String(合法语速),
        '-Volume',
        String(合法音量)
      ],
      30000
    )
    if (!fs.existsSync(音频路径)) {
      return { ok: false, message: 输出.trim() || '系统语音没有生成音频文件', 引擎: 状态.引擎 }
    }
    const 字节 = fs.statSync(音频路径).size
    const 音频 = fs.readFileSync(音频路径).toString('base64')
    return {
      ok: true,
      message: `已用「${选音色 || '系统默认音色'}」朗读 ${原文.length} 字`,
      音频,
      音频地址: pathToFileURL(音频路径).href,
      mimeType: 'audio/wav',
      音色: 选音色,
      字节,
      引擎: 状态.引擎
    }
  } catch (错误) {
    return {
      ok: false,
      message: `语音合成失败：${错误 instanceof Error ? 错误.message : String(错误)}`,
      引擎: 状态.引擎
    }
  } finally {
    try {
      fs.rmSync(文本路径, { force: true })
    } catch {
      // 文本清理失败不影响结果
    }
  }
}

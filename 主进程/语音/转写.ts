import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { app } from 'electron'
import JSZip from 'jszip'
import { 数据目录 } from '../数据层/数据库'
import { 取能力 } from '../内核/能力'
import type { 语音转写状态 } from '../../共享/类型'

// 设置能力经内核派发，调用方 '语音'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '语音')

const 模型文件: Record<语音转写状态['模型档位'], string> = {
  tiny: 'ggml-tiny-q5_1.bin',
  base: 'ggml-base-q5_1.bin',
  small: 'ggml-small-q5_1.bin',
  medium: 'ggml-medium-q5_0.bin',
  large: 'ggml-large-v3-turbo-q5_0.bin'
}
const 模型最小字节: Record<语音转写状态['模型档位'], number> = {
  tiny: 25 * 1024 * 1024,
  base: 50 * 1024 * 1024,
  small: 175 * 1024 * 1024,
  medium: 450 * 1024 * 1024,
  large: 500 * 1024 * 1024
}

/** whisper.cpp Windows CPU 运行包；按顺序尝试，前一个失败再换下一个 */
const 运行时地址 = [
  'https://ghproxy.net/https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip',
  'https://ghfast.top/https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip',
  'https://gh-proxy.com/https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip',
  'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip'
]
const 运行时最小字节 = 6 * 1024 * 1024

const 状态 = {
  安装中: false,
  进度: 0,
  说明: '尚未检查'
}
let 最近说明 = ''

export function 语音模型档位(): 语音转写状态['模型档位'] {
  const 值 = 读取设置().开放爪.语音.模型大小
  return ['tiny', 'base', 'small', 'medium', 'large'].includes(值) ? 值 : 'small'
}

function 资源目录(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'whisper') : path.join(app.getAppPath(), '资源', 'whisper')
}

function 安装目录(): string {
  const 目录 = path.join(数据目录(), '语音转写')
  fs.mkdirSync(目录, { recursive: true })
  return 目录
}

function 模型目录(): string {
  const 目录 = path.join(数据目录(), '语音模型')
  fs.mkdirSync(目录, { recursive: true })
  return 目录
}

function 找可执行(目录 = 资源目录()): string {
  for (const 名 of ['whisper-cli.exe', 'main.exe']) {
    const 路径 = path.join(目录, 名)
    if (fs.existsSync(路径)) return 路径
  }
  return ''
}

/** 已安装的 whisper 目录：优先用数据目录里的副本，其次用随包资源 */
function 运行时目录(): string {
  const 已装 = path.join(安装目录(), 'whisper')
  if (找可执行(已装)) return 已装
  const 资源 = 资源目录()
  if (找可执行(资源)) return 资源
  return ''
}

export function 取语音转写状态(): 语音转写状态 {
  const 档位 = 语音模型档位()
  const 目录 = 运行时目录()
  const 二进制已就绪 = Boolean(目录)
  const 模型路径 = path.join(模型目录(), 模型文件[档位])
  let 模型字节 = 0
  try {
    模型字节 = fs.statSync(模型路径).size
  } catch {
    模型字节 = 0
  }
  const 模型已就绪 = 模型字节 >= 模型最小字节[档位]
  const 说明 = 状态.安装中
    ? 状态.说明
    : 最近说明 ||
      (二进制已就绪 && 模型已就绪
        ? '本地 Whisper 已就绪，录音只在本机转写'
        : !二进制已就绪 && !模型已就绪
          ? '语音转写组件尚未安装：点“安装语音转写”会优先复制随包 whisper.cpp，缺失时自动下载运行包，并按档位下载模型'
          : !二进制已就绪
            ? '缺少 whisper.cpp 运行文件，请重新安装神识或点“安装语音转写”'
            : `缺少 ${档位} 模型，点“安装语音转写”下载 ${模型文件[档位]}`)
  return {
    二进制已就绪,
    模型已就绪,
    模型档位: 档位,
    模型路径,
    模型字节,
    运行时: 'whisper.cpp',
    安装中: 状态.安装中,
    进度: Math.max(0, Math.min(100, 状态.进度)),
    说明
  }
}

async function 下载文件(地址: string, 目标: string, 预期最小: number, 名称 = '模型'): Promise<number> {
  const 临时 = `${目标}.下载中`
  fs.mkdirSync(path.dirname(目标), { recursive: true })
  try {
    if (fs.existsSync(临时)) fs.unlinkSync(临时)
  } catch {
    // 删不掉就覆盖写
  }
  const 响应 = await fetch(地址, {
    headers: { 'User-Agent': 'Shenshi-STT/1.3.0' },
    signal: AbortSignal.timeout(30 * 60_000)
  })
  if (!响应.ok || !响应.body) throw new Error(`HTTP ${响应.status}`)
  const 总字节 = Number(响应.headers.get('content-length')) || 0
  let 已写 = 0
  let 上次刷新 = 0
  const 文件 = fs.createWriteStream(临时)
  try {
    for await (const 块 of 响应.body as unknown as AsyncIterable<Uint8Array>) {
      const 缓冲 = Buffer.from(块)
      已写 += 缓冲.length
      状态.进度 = 总字节 > 0 ? Math.min(99, Math.round((已写 / 总字节) * 100)) : Math.min(95, Math.round(状态.进度 + 1))
      状态.说明 = `下载${名称} ${(已写 / 1024 / 1024).toFixed(1)} MB${总字节 ? ` / ${(总字节 / 1024 / 1024).toFixed(1)} MB` : ''}`
      // @types/node 22.12+ 收紧了 once 的监听签名：resolve 带一个 value 参数，不能直接当 () => void 传
      if (!文件.write(缓冲)) await new Promise<void>((解决) => 文件.once('drain', () => 解决()))
      const 现在 = Date.now()
      if (现在 - 上次刷新 > 500) 上次刷新 = 现在
    }
  } finally {
    文件.end()
    await new Promise<void>((解决) => 文件.once('close', () => 解决()))
  }
  if (已写 < 预期最小 || (总字节 > 0 && 已写 < 总字节)) {
    try {
      fs.unlinkSync(临时)
    } catch {
      // 忽略
    }
    throw new Error(`下载内容不完整（${(已写 / 1024 / 1024).toFixed(1)} MB${总字节 ? ` / ${(总字节 / 1024 / 1024).toFixed(1)} MB` : ''}）`)
  }
  fs.renameSync(临时, 目标)
  return 已写
}

async function 解压运行时(压缩包: string, 目标: string): Promise<void> {
  const 数据 = await JSZip.loadAsync(await fs.promises.readFile(压缩包))
  fs.mkdirSync(目标, { recursive: true })
  let 写入 = 0
  for (const [名称, 项] of Object.entries(数据.files)) {
    if (项.dir) continue
    const 基础 = path.basename(名称.replace(/\\/g, '/')).toLowerCase()
    if (!基础.endsWith('.exe') && !基础.endsWith('.dll')) continue
    const 字节 = await 项.async('nodebuffer')
    const 落点 = path.join(目标, path.basename(名称.replace(/\\/g, '/')))
    fs.writeFileSync(落点, 字节)
    写入 += 1
  }
  if (写入 === 0) throw new Error('运行包内没有 exe/dll 文件')
  if (!找可执行(目标)) throw new Error('运行包解压后仍找不到 whisper-cli.exe / main.exe')
}

/** 没有随包运行文件时，从官方 release 镜像下载约 9MB 的 whisper.cpp CPU 运行包 */
async function 下载运行时(目标: string): Promise<string> {
  const 压缩包 = path.join(安装目录(), 'whisper-bin-x64.zip')
  let 最后错误 = ''
  for (const 地址 of 运行时地址) {
    try {
      状态.说明 = `下载 whisper.cpp 运行包：${地址.includes('ghfast') ? '镜像 2' : 地址.includes('gh-proxy.com') ? '镜像 3' : 地址.includes('ghproxy.net') ? '镜像 1' : '官方源'}`
      await 下载文件(地址, 压缩包, 运行时最小字节, '运行包')
      状态.说明 = '正在解压 whisper.cpp…'
      await 解压运行时(压缩包, 目标)
      try {
        fs.unlinkSync(压缩包)
      } catch {
        // 压缩包清不掉不影响运行
      }
      return 目标
    } catch (错误) {
      最后错误 = 错误 instanceof Error ? 错误.message : String(错误)
      try {
        fs.rmSync(压缩包, { force: true })
      } catch {
        // 清理半截包后继续换源
      }
    }
  }
  throw new Error(`下载 whisper.cpp 运行包失败：${最后错误}`)
}

async function 确保运行时(): Promise<string> {
  const 已装 = path.join(安装目录(), 'whisper')
  if (找可执行(已装)) return 已装
  const 源 = 资源目录()
  const 源程序 = 找可执行(源)
  if (源程序) {
    fs.mkdirSync(已装, { recursive: true })
    for (const 项 of fs.readdirSync(源, { withFileTypes: true })) {
      const 从 = path.join(源, 项.name)
      const 到 = path.join(已装, 项.name)
      if (项.isDirectory()) {
        fs.cpSync(从, 到, { recursive: true, force: true })
      } else {
        fs.copyFileSync(从, 到)
      }
    }
    if (!找可执行(已装)) throw new Error('复制 whisper.cpp 后仍找不到可执行文件')
    return 已装
  }
  // 安装包未内置运行文件时，在线安装到数据目录；换电脑后点一次即可恢复，不依赖源码仓库
  return 下载运行时(已装)
}

/** 一键安装：内置二进制复制到数据目录，模型按档位下载；模型持久化，换电脑重装后点一次即可 */
export async function 安装语音转写(档位?: 语音转写状态['模型档位']): Promise<{ ok: boolean; message: string }> {
  if (状态.安装中) return { ok: false, message: '语音转写组件正在安装，请等待完成' }
  状态.安装中 = true
  状态.进度 = 1
  状态.说明 = '准备安装…'
  try {
    await 确保运行时()
    状态.进度 = 10
    状态.说明 = '运行文件已就绪，检查模型…'
    const 目标档位 = 档位 || 语音模型档位()
    const 目标 = path.join(模型目录(), 模型文件[目标档位])
    let 已有 = 0
    try {
      已有 = fs.statSync(目标).size
    } catch {
      已有 = 0
    }
    if (已有 >= 模型最小字节[目标档位]) {
      最近说明 = `语音转写已安装（${目标档位}，${(已有 / 1024 / 1024).toFixed(0)} MB）`
      return { ok: true, message: 最近说明 }
    }
    const 文件名 = 模型文件[目标档位]
    const 镜像 = `https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/${文件名}`
    const 官方 = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${文件名}`
    let 最后错误 = ''
    for (const 地址 of [镜像, 官方]) {
      try {
        状态.进度 = 12
        await 下载文件(地址, 目标, 模型最小字节[目标档位])
        状态.进度 = 100
        最近说明 = `语音转写安装完成：${目标档位}（${(fs.statSync(目标).size / 1024 / 1024).toFixed(0)} MB）`
        return { ok: true, message: 最近说明 }
      } catch (错误) {
        最后错误 = 错误 instanceof Error ? 错误.message : String(错误)
      }
    }
    throw new Error(`模型下载失败：${最后错误}`)
  } catch (错误) {
    最近说明 = `语音转写安装失败：${错误 instanceof Error ? 错误.message : String(错误)}`
    return { ok: false, message: 最近说明 }
  } finally {
    状态.安装中 = false
  }
}

function 解码音频(音频: string): Buffer {
  const 文本 = String(音频 || '').trim()
  if (!文本) throw new Error('没有收到录音数据')
  const 逗号 = 文本.indexOf(',')
  const 内容 = 文本.startsWith('data:') && 逗号 >= 0 ? 文本.slice(逗号 + 1) : 文本
  const 缓冲 = Buffer.from(内容, 'base64')
  if (缓冲.length < 64) throw new Error('录音数据太短')
  return 缓冲
}

function 清理识别文本(文本: string): string {
  return 文本
    .replace(/\[BLANK_AUDIO\]/gi, '')
    .replace(/\(音乐\)|（音乐）|\[音乐\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function 准备转写文件(模型: string, 音频: Buffer): { 目录: string; 模型: string; 音频: string } {
  // whisper.cpp 的 Windows 构建按窄字符 argv 打开文件，中文/非 ASCII 路径会让模型加载直接抛异常。
  // 统一把模型和待转写音频放到纯 ASCII 的临时目录，程序仍从原运行目录启动。
  const 根 = path.join(os.tmpdir(), 'shenshi-stt')
  fs.mkdirSync(根, { recursive: true })
  const 信息 = fs.statSync(模型)
  const 模型目标 = path.join(根, `model-${Math.round(信息.mtimeMs)}-${信息.size}.bin`)
  // 换模型/重复转写会让 model-*.bin 副本一直堆在临时目录：清掉历史副本，只留本次要用的这份
  try {
    for (const 名 of fs.readdirSync(根)) {
      if (/^model-.*\.bin$/.test(名) && path.join(根, 名) !== 模型目标) {
        try {
          fs.unlinkSync(path.join(根, 名))
        } catch {
          // 删不掉就留着，不影响本次转写
        }
      }
    }
  } catch {
    // 目录读不到时跳过清理
  }
  if (!fs.existsSync(模型目标) || fs.statSync(模型目标).size !== 信息.size) {
    const 临时 = `${模型目标}.${Math.random().toString(16).slice(2)}.part`
    try {
      if (fs.existsSync(临时)) fs.unlinkSync(临时)
    } catch {
      // 忽略
    }
    try {
      fs.linkSync(模型, 临时)
    } catch {
      fs.copyFileSync(模型, 临时)
    }
    try {
      fs.renameSync(临时, 模型目标)
    } catch (错误) {
      try {
        fs.unlinkSync(临时)
      } catch {
        // 忽略
      }
      if (!fs.existsSync(模型目标)) throw 错误
    }
  }
  const 音频文件 = path.join(根, `audio-${Date.now()}-${Math.random().toString(16).slice(2)}.wav`)
  fs.writeFileSync(音频文件, 音频)
  return { 目录: 根, 模型: 模型目标, 音频: 音频文件 }
}

function 执行转写(程序目录: string, 程序: string, 模型: string, 音频: string, 语言: string): Promise<string> {
  const 输出前缀 = 音频.replace(/\.wav$/i, '')
  const 线程 = Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2)))
  const 参数 = ['-m', 模型, '-f', 音频, '-l', String(语言 || 'zh'), '-nt', '-otxt', '-of', 输出前缀, '-t', String(线程)]
  return new Promise((解决, 拒绝) => {
    const 子进程 = spawn(程序, 参数, {
      cwd: 程序目录,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let 错误文本 = ''
    let 标准文本 = ''
    子进程.stdout?.on('data', (块) => {
      标准文本 += String(块)
    })
    子进程.stderr?.on('data', (块) => {
      错误文本 += String(块)
    })
    const 超时 = setTimeout(() => {
      try {
        子进程.kill()
      } catch {
        // 忽略
      }
      拒绝(new Error('语音转写超时（120 秒），请缩短录音或换更小的模型'))
    }, 120_000)
    子进程.on('error', (错误) => {
      clearTimeout(超时)
      拒绝(new Error(`启动 whisper.cpp 失败：${错误.message}`))
    })
    子进程.on('close', (代码) => {
      clearTimeout(超时)
      const 文本路径 = `${输出前缀}.txt`
      let 文本 = ''
      try {
        文本 = fs.readFileSync(文本路径, 'utf-8')
      } catch {
        文本 = 标准文本
      }
      try {
        fs.unlinkSync(文本路径)
      } catch {
        // 忽略
      }
      if (代码 !== 0 && !文本.trim()) {
        拒绝(new Error(`whisper.cpp 退出码 ${代码}：${(错误文本 || 标准文本).trim().slice(0, 400)}`))
        return
      }
      解决(清理识别文本(文本))
    })
  })
}

/** 识别 base64 音频。当前只接受 WAV（输入框录音器直接产出 16k 单声道 WAV）。 */
export async function 识别语音(音频: string, _mimeType?: string, 语言?: string, _时长毫秒?: number): Promise<{ ok: boolean; message: string; 文本?: string }> {
  const 状态值 = 取语音转写状态()
  if (!状态值.二进制已就绪) return { ok: false, message: 状态值.说明 }
  if (!状态值.模型已就绪) return { ok: false, message: `语音模型未安装：${状态值.说明}` }
  let 临时 = ''
  try {
    const 缓冲 = 解码音频(音频)
    if (缓冲.length < 44 || 缓冲.toString('ascii', 0, 4) !== 'RIFF' || 缓冲.toString('ascii', 8, 12) !== 'WAVE') {
      return { ok: false, message: '录音不是 WAV 格式；当前本地转写只接受 16k 单声道 WAV' }
    }
    const 目录 = 运行时目录()
    const 程序 = 找可执行(目录)
    if (!程序) return { ok: false, message: '语音运行文件缺失，请重新安装语音转写' }
    const 工作 = 准备转写文件(状态值.模型路径, 缓冲)
    临时 = 工作.音频
    const 文本 = await 执行转写(工作.目录, 程序, 工作.模型, 工作.音频, String(语言 || 读取设置().开放爪.语音.语言 || 'zh'))
    if (!文本) return { ok: false, message: '没有识别到可读的语音，请靠近麦克风重试' }
    return { ok: true, message: `已识别 ${文本.length} 字`, 文本 }
  } catch (错误) {
    return { ok: false, message: `语音转写失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  } finally {
    if (临时) {
      try {
        fs.unlinkSync(临时)
      } catch {
        // 忽略
      }
    }
  }
}

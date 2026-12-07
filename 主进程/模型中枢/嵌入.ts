/**
 * 本地嵌入运行时（知识库语义检索专用）。
 *
 * 与对话运行时完全隔离：单独拉起一个 llama-server --embedding 子进程，
 * 不抢占正在服务的聊天模型，也不把聊天进程重启成嵌入模式。
 * 模型来自模型中枢里「用途 = 嵌入、来源 = 本地」的 GGUF；没有模型时调用方应降级。
 */
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { 数据目录 } from '../基础/路径'
import type { 中枢模型 } from '../../共享/模型中枢'
import type { 知识库嵌入状态 } from '../../共享/类型'
import { 读取模型列表 } from './仓库'
import { 探测可执行文件 } from './运行时'

interface 嵌入候选 {
  id: string
  名称: string
  模型标识: string
  本地文件: string
}

interface 嵌入运行时 {
  子进程: ChildProcess | null
  模型id: string
  模型名: string
  模型文件: string
  端口: number
  维度: number
  日志路径: string
  启动中: Promise<void> | null
  主动停止: boolean
}

const 运行时: 嵌入运行时 = {
  子进程: null,
  模型id: '',
  模型名: '',
  模型文件: '',
  端口: 0,
  维度: 0,
  日志路径: '',
  启动中: null,
  主动停止: false
}

const 向量缓存 = new Map<string, Float32Array>()
const 缓存上限 = 10_000
let 最近错误 = ''

/** 随安装包分发的默认中文嵌入模型；用户没有安装任何本地嵌入模型时直接使用 */
export function 内置嵌入模型文件(): string {
  const 文件名 = 'bge-small-zh-v1.5-q4_k_m.gguf'
  const 资源 = (process as unknown as { resourcesPath?: string }).resourcesPath || ''
  const 应用目录 = 资源 ? path.dirname(资源) : process.cwd()
  const 候选 = [
    资源 ? path.join(资源, '模型', '嵌入', 文件名) : '',
    path.join(应用目录, '资源', '模型', '嵌入', 文件名),
    path.join(process.cwd(), '资源', '模型', '嵌入', 文件名)
  ]
  for (const 文件 of 候选) {
    try {
      if (文件 && fs.existsSync(文件) && fs.statSync(文件).isFile()) return 文件
    } catch {
      // 忽略不可读路径
    }
  }
  return ''
}

function 内置嵌入候选(): 嵌入候选 | null {
  const 文件 = 内置嵌入模型文件()
  if (!文件) return null
  return {
    id: '内置-bge-small-zh-v1.5',
    名称: 'BGE Small 中文 v1.5（内置）',
    模型标识: 'bge-small-zh-v1.5',
    本地文件: 文件
  }
}

function 候选模型(指定id = ''): 嵌入候选 | null {
  let 列表: 中枢模型[] = []
  try {
    列表 = 读取模型列表()
  } catch {
    列表 = []
  }
  const 本地嵌入 = 列表.filter(
    (项) => 项.用途 === '嵌入' && 项.来源 === '本地' && 项.启用 && String(项.本地文件 || '').trim()
  )
  if (指定id) {
    const 命中 = 本地嵌入.find((项) => 项.id === 指定id)
    return 命中 ? { id: 命中.id, 名称: 命中.名称, 模型标识: 命中.模型标识, 本地文件: 命中.本地文件 } : null
  }
  const 已安装 = 本地嵌入.find((项) => fs.existsSync(String(项.本地文件 || '')))
  if (已安装) {
    return { id: 已安装.id, 名称: 已安装.名称, 模型标识: 已安装.模型标识, 本地文件: 已安装.本地文件 }
  }
  const 内置 = 内置嵌入候选()
  if (内置) return 内置
  const 兜底 = 本地嵌入[0]
  return 兜底 ? { id: 兜底.id, 名称: 兜底.名称, 模型标识: 兜底.模型标识, 本地文件: 兜底.本地文件 } : null
}

function 模型可用(模型: 嵌入候选 | null): 模型 is 嵌入候选 {
  if (!模型) return false
  const 文件 = String(模型.本地文件 || '').trim()
  if (!文件) return false
  try {
    return fs.existsSync(文件) && fs.statSync(文件).isFile()
  } catch {
    return false
  }
}

function 缓存写入(键: string, 值: Float32Array): void {
  if (向量缓存.size >= 缓存上限) {
    const 最早 = 向量缓存.keys().next().value
    if (最早 !== undefined) 向量缓存.delete(最早)
  }
  向量缓存.set(键, 值)
}

function 空闲端口(起始: number): Promise<number> {
  return new Promise((解决) => {
    const 尝试 = (端口: number): void => {
      const 服务器 = net.createServer()
      服务器.once('error', () => 尝试(端口 + 1))
      服务器.once('listening', () => {
        服务器.close(() => 解决(端口))
      })
      服务器.listen(端口, '127.0.0.1')
    }
    尝试(Math.max(1024, 起始))
  })
}

function 写日志(消息: string): void {
  try {
    const 目录 = path.join(数据目录(), '日志')
    fs.mkdirSync(目录, { recursive: true })
    if (!运行时.日志路径 || 运行时.日志路径.startsWith(目录) === false) {
      运行时.日志路径 = path.join(目录, `嵌入运行时-${new Date().toISOString().slice(0, 10)}.log`)
    }
    fs.appendFileSync(运行时.日志路径, `[${new Date().toISOString()}] ${消息}\n`, 'utf8')
  } catch {
    // 日志失败不影响嵌入
  }
}

async function 等待健康(端口: number, 毫秒: number): Promise<boolean> {
  const 截止 = Date.now() + 毫秒
  while (Date.now() < 截止) {
    if (!运行时.子进程) return false
    try {
      const 响应 = await fetch(`http://127.0.0.1:${端口}/health`, { signal: AbortSignal.timeout(2000) })
      if (响应.ok) return true
    } catch {
      // 尚未就绪
    }
    await new Promise((解决) => setTimeout(解决, 500))
  }
  return false
}

function 停止进程(): void {
  运行时.主动停止 = true
  const 子 = 运行时.子进程
  运行时.子进程 = null
  运行时.端口 = 0
  if (!子) return
  try {
    子.kill()
  } catch {
    // 已退出
  }
}

async function 启动(模型: 嵌入候选): Promise<void> {
  if (运行时.子进程 && 运行时.模型id === 模型.id) return
  停止进程()
  运行时.主动停止 = false
  运行时.模型id = 模型.id
  运行时.模型名 = 模型.名称 || 模型.模型标识 || 模型.id
  运行时.模型文件 = String(模型.本地文件 || '')
  最近错误 = ''

  const 可执行 = 探测可执行文件()
  if (!可执行) throw new Error('没有找到 llama-server；无法启动本地嵌入运行时')
  const 端口 = await 空闲端口(18180)
  const 目录 = path.join(数据目录(), '日志')
  fs.mkdirSync(目录, { recursive: true })
  运行时.日志路径 = path.join(目录, `嵌入运行时-${new Date().toISOString().slice(0, 10)}.log`)
  const 日志句柄 = fs.openSync(运行时.日志路径, 'a')
  const 参数 = [
    '-m',
    运行时.模型文件,
    '--host',
    '127.0.0.1',
    '--port',
    String(端口),
    '--embedding',
    '--pooling',
    'mean',
    '-c',
    '2048',
    '-b',
    '512',
    '-ngl',
    '0',
    '--parallel',
    '1',
    '--no-webui'
  ]
  写日志(`启动嵌入运行时：${可执行} ${参数.join(' ')}`)
  const 子 = spawn(可执行, 参数, {
    windowsHide: true,
    stdio: ['ignore', 日志句柄, 日志句柄]
  })
  运行时.子进程 = 子
  运行时.端口 = 端口
  子.once('exit', (代码, 信号) => {
    if (运行时.子进程 === 子) {
      运行时.子进程 = null
      运行时.端口 = 0
      if (!运行时.主动停止) 最近错误 = `嵌入运行时退出（code=${代码 ?? 'null'}, signal=${信号 ?? 'null'}）`
    }
    try {
      fs.closeSync(日志句柄)
    } catch {
      // 忽略
    }
  })
  子.once('error', (错误) => {
    最近错误 = `嵌入运行时启动失败：${错误.message}`
    写日志(最近错误)
    if (运行时.子进程 === 子) {
      运行时.子进程 = null
      运行时.端口 = 0
    }
  })

  const 就绪 = await 等待健康(端口, 120_000)
  if (!就绪) {
    最近错误 = 最近错误 || '嵌入模型加载超时（120 秒）'
    停止进程()
    throw new Error(最近错误)
  }
  写日志(`嵌入运行时就绪：${运行时.模型名}，端口 ${端口}`)
}

/** 确保嵌入运行时已就绪；指定 id 时只接受该模型 */
export async function 确保嵌入模型(指定id = ''): Promise<{ 模型id: string; 模型名: string; 维度: number }> {
  const 模型 = 候选模型(指定id)
  if (!模型可用(模型)) {
    最近错误 = 指定id
      ? `指定的嵌入模型不可用：${指定id}`
      : '没有可用的本地嵌入模型：安装包缺少内置模型，且「设置 → 模型」中未安装本地嵌入模型'
    throw new Error(最近错误)
  }
  if (运行时.子进程 && 运行时.模型id === 模型.id) {
    return { 模型id: 模型.id, 模型名: 运行时.模型名, 维度: 运行时.维度 }
  }
  if (!运行时.启动中) {
    运行时.启动中 = 启动(模型).finally(() => {
      运行时.启动中 = null
    })
  }
  await 运行时.启动中
  return { 模型id: 运行时.模型id, 模型名: 运行时.模型名, 维度: 运行时.维度 }
}

/** 单条文本向量；失败抛错，由调用方决定是否降级 */
export async function 文本嵌入(文本: string, 指定id = ''): Promise<Float32Array> {
  const 原文 = String(文本 || '').trim()
  if (!原文) return new Float32Array(0)
  const 键 = `${指定id || 'auto'}\u0000${原文.slice(0, 8000)}`
  const 缓存 = 向量缓存.get(键)
  if (缓存) return 缓存

  await 确保嵌入模型(指定id)
  const 端口 = 运行时.端口
  if (!端口) throw new Error('嵌入运行时未就绪')
  const 响应 = await fetch(`http://127.0.0.1:${端口}/v1/embeddings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'local', input: 原文.slice(0, 8000) }),
    signal: AbortSignal.timeout(60_000)
  })
  if (!响应.ok) {
    const 详情 = (await 响应.text().catch(() => '')).slice(0, 300)
    throw new Error(`嵌入接口返回 ${响应.status}${详情 ? `：${详情}` : ''}`)
  }
  const 数据 = (await 响应.json()) as
    | { data?: Array<{ embedding?: number[] }>; embedding?: number[] }
    | undefined
  const 原始 = 数据?.data?.[0]?.embedding || 数据?.embedding
  if (!Array.isArray(原始) || 原始.length === 0) throw new Error('嵌入接口没有返回向量')
  const 向量 = Float32Array.from(原始.map((项) => Number(项) || 0))
  运行时.维度 = 向量.length
  缓存写入(键, 向量)
  return 向量
}

/** 批量嵌入；逐条串行，避免小模型被并发请求压垮 */
export async function 批量嵌入(文本们: string[], 指定id = ''): Promise<Float32Array[]> {
  const 结果: Float32Array[] = []
  for (const 文本 of 文本们) 结果.push(await 文本嵌入(文本, 指定id))
  return 结果
}

export function 读取嵌入状态(指定id = ''): 知识库嵌入状态 {
  const 模型 = 候选模型(指定id)
  const 存在 = 模型可用(模型)
  if (运行时.子进程 && 运行时.模型id && 指定id && 运行时.模型id !== 指定id) {
    // 指定模型与当前进程不一致：状态按指定模型报，进程会在下次调用时切换
  }
  const 运行中 = Boolean(运行时.子进程 && 运行时.端口)
  const 说明 = !存在
    ? 指定id
      ? `指定的嵌入模型不可用：${指定id}`
      : '没有可用的嵌入模型；当前使用 FTS5 + 概念索引降级检索'
    : 运行中
      ? `本地嵌入运行中 · ${运行时.模型名}`
      : '嵌入模型已配置；首次检索或导入时自动加载'
  return {
    可用: 存在,
    启用: Boolean(存在),
    运行中,
    模型id: 模型?.id || '',
    模型名: 模型?.名称 || 模型?.模型标识 || '',
    维度: 运行时.模型id === 模型?.id ? 运行时.维度 : 0,
    缓存数: 向量缓存.size,
    说明: 最近错误 && !存在 ? 最近错误 : 说明,
    端口: 运行中 ? 运行时.端口 : undefined
  }
}

/** 取当前已配置的嵌入模型 id，用于写入向量时区分模型 */
export function 当前嵌入模型标识(指定id = ''): string {
  const 模型 = 候选模型(指定id)
  return 模型?.id || ''
}

export async function 停止嵌入运行时(): Promise<void> {
  停止进程()
  运行时.模型id = ''
  运行时.模型名 = ''
  运行时.模型文件 = ''
  运行时.维度 = 0
  向量缓存.clear()
}

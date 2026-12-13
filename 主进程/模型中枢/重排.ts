/**
 * 本地 Cross-Encoder 重排运行时（知识库精排专用）。
 *
 * 与嵌入/对话运行时完全隔离：单独拉起 llama-server --rerank，
 * 用 bge-reranker 对粗召回片段重新打分，不抢占聊天模型。
 */
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { 数据目录 } from '../基础/路径'
import type { 中枢模型 } from '../../共享/模型中枢'
import type { 知识库重排状态 } from '../../共享/类型'
import { 读取模型列表 } from './仓库'
import { 探测可执行文件 } from './运行时'

interface 重排候选 {
  id: string
  名称: string
  模型标识: string
  本地文件: string
}

interface 重排运行时 {
  子进程: ChildProcess | null
  模型id: string
  模型名: string
  模型文件: string
  端口: number
  日志路径: string
  启动中: Promise<void> | null
  主动停止: boolean
}

const 运行时: 重排运行时 = {
  子进程: null,
  模型id: '',
  模型名: '',
  模型文件: '',
  端口: 0,
  日志路径: '',
  启动中: null,
  主动停止: false
}

let 最近错误 = ''

/** 下载/安装的重排模型统一放数据目录，换机器后重新下载一次即可恢复 */
export function 重排模型目录(): string {
  const 目录 = path.join(数据目录(), '模型', '重排')
  fs.mkdirSync(目录, { recursive: true })
  return 目录
}

/** 随安装包分发的默认中文重排模型；没有安装其它重排模型时直接使用 */
export function 内置重排模型文件(): string {
  const 文件名 = 'bge-reranker-base-q4_k_m.gguf'
  const 资源 = (process as unknown as { resourcesPath?: string }).resourcesPath || ''
  const 应用目录 = 资源 ? path.dirname(资源) : process.cwd()
  const 候选 = [
    // 设置页按需下载到数据目录的副本优先于随包资源
    path.join(重排模型目录(), 文件名),
    资源 ? path.join(资源, '模型', '重排', 文件名) : '',
    path.join(应用目录, '资源', '模型', '重排', 文件名),
    path.join(process.cwd(), '资源', '模型', '重排', 文件名)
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

function 内置重排候选(): 重排候选 | null {
  const 文件 = 内置重排模型文件()
  if (!文件) return null
  return {
    id: '内置-bge-reranker-base',
    名称: 'BGE Reranker Base（本机）',
    模型标识: 'bge-reranker-base',
    本地文件: 文件
  }
}

function 候选模型(指定id = ''): 重排候选 | null {
  let 列表: 中枢模型[] = []
  try {
    列表 = 读取模型列表()
  } catch {
    列表 = []
  }
  const 本地重排 = 列表.filter(
    (项) => 项.用途 === '重排' && 项.来源 === '本地' && 项.启用 && String(项.本地文件 || '').trim()
  )
  if (指定id) {
    const 命中 = 本地重排.find((项) => 项.id === 指定id)
    return 命中 ? { id: 命中.id, 名称: 命中.名称, 模型标识: 命中.模型标识, 本地文件: 命中.本地文件 } : null
  }
  const 已安装 = 本地重排.find((项) => fs.existsSync(String(项.本地文件 || '')))
  if (已安装) {
    return { id: 已安装.id, 名称: 已安装.名称, 模型标识: 已安装.模型标识, 本地文件: 已安装.本地文件 }
  }
  return 内置重排候选()
}

function 模型可用(模型: 重排候选 | null): 模型 is 重排候选 {
  if (!模型) return false
  const 文件 = String(模型.本地文件 || '').trim()
  if (!文件) return false
  try {
    return fs.existsSync(文件) && fs.statSync(文件).isFile()
  } catch {
    return false
  }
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
      运行时.日志路径 = path.join(目录, `重排运行时-${new Date().toISOString().slice(0, 10)}.log`)
    }
    fs.appendFileSync(运行时.日志路径, `[${new Date().toISOString()}] ${消息}\n`, 'utf8')
  } catch {
    // 日志失败不影响重排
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

async function 启动(模型: 重排候选): Promise<void> {
  if (运行时.子进程 && 运行时.模型id === 模型.id) return
  停止进程()
  运行时.主动停止 = false
  运行时.模型id = 模型.id
  运行时.模型名 = 模型.名称 || 模型.模型标识 || 模型.id
  运行时.模型文件 = String(模型.本地文件 || '')
  最近错误 = ''

  const 可执行 = 探测可执行文件()
  if (!可执行) throw new Error('没有找到 llama-server；无法启动本地重排运行时')
  const 端口 = await 空闲端口(18181)
  const 目录 = path.join(数据目录(), '日志')
  fs.mkdirSync(目录, { recursive: true })
  运行时.日志路径 = path.join(目录, `重排运行时-${new Date().toISOString().slice(0, 10)}.log`)
  const 日志句柄 = fs.openSync(运行时.日志路径, 'a')
  const 参数 = [
    '-m',
    运行时.模型文件,
    '--host',
    '127.0.0.1',
    '--port',
    String(端口),
    '--rerank',
    '--pooling',
    'rank',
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
  写日志(`启动重排运行时：${可执行} ${参数.join(' ')}`)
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
      if (!运行时.主动停止) 最近错误 = `重排运行时退出（code=${代码 ?? 'null'}, signal=${信号 ?? 'null'}）`
    }
    try {
      fs.closeSync(日志句柄)
    } catch {
      // 忽略
    }
  })
  子.once('error', (错误) => {
    最近错误 = `重排运行时启动失败：${错误.message}`
    写日志(最近错误)
    if (运行时.子进程 === 子) {
      运行时.子进程 = null
      运行时.端口 = 0
    }
  })

  const 就绪 = await 等待健康(端口, 120_000)
  if (!就绪) {
    最近错误 = 最近错误 || '重排模型加载超时（120 秒）'
    停止进程()
    throw new Error(最近错误)
  }
  写日志(`重排运行时就绪：${运行时.模型名}，端口 ${端口}`)
}

/** 确保重排运行时已就绪；指定 id 时只接受该模型 */
export async function 确保重排模型(指定id = ''): Promise<{ 模型id: string; 模型名: string }> {
  const 模型 = 候选模型(指定id)
  if (!模型可用(模型)) {
    最近错误 = 指定id
      ? `指定的重排模型不可用：${指定id}`
      : '没有可用的重排模型：点开「设置 → 模型组件」下载 BGE Reranker，或在「设置 → 本地AI」导入本地重排模型'
    throw new Error(最近错误)
  }
  if (运行时.子进程 && 运行时.模型id === 模型.id) return { 模型id: 运行时.模型id, 模型名: 运行时.模型名 }
  if (!运行时.启动中) {
    运行时.启动中 = 启动(模型).finally(() => {
      运行时.启动中 = null
    })
  }
  await 运行时.启动中
  return { 模型id: 运行时.模型id, 模型名: 运行时.模型名 }
}

/**
 * 对查询与一批正文做 Cross-Encoder 打分，返回与输入同序的 0-1 分。
 * raw logits 经 sigmoid 归一化，仅用于展示和稳定排序，不改变相对顺序。
 */
export async function 重排打分(查询: string, 文本们: string[], 指定id = ''): Promise<number[]> {
  const 词 = String(查询 || '').trim()
  const 文档 = 文本们.map((项) => String(项 || '').trim().slice(0, 8000))
  if (!词 || 文档.length === 0) return 文档.map(() => 0)
  await 确保重排模型(指定id)
  const 端口 = 运行时.端口
  if (!端口) throw new Error('重排运行时未就绪')
  const 响应 = await fetch(`http://127.0.0.1:${端口}/v1/rerank`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'local', query: 词, documents: 文档 }),
    signal: AbortSignal.timeout(120_000)
  })
  if (!响应.ok) {
    const 详情 = (await 响应.text().catch(() => '')).slice(0, 300)
    throw new Error(`重排接口返回 ${响应.status}${详情 ? `：${详情}` : ''}`)
  }
  const 数据 = (await 响应.json()) as {
    results?: Array<{ index?: number; relevance_score?: number }>
  }
  const 结果 = 文档.map(() => 0)
  for (const 项 of 数据.results || []) {
    const 序 = Number(项.index)
    if (!Number.isInteger(序) || 序 < 0 || 序 >= 结果.length) continue
    const 原始 = Number(项.relevance_score)
    结果[序] = Number.isFinite(原始) ? 1 / (1 + Math.exp(-原始)) : 0
  }
  return 结果
}

export function 读取重排状态(指定id = ''): 知识库重排状态 {
  const 模型 = 候选模型(指定id)
  const 存在 = 模型可用(模型)
  const 运行中 = Boolean(运行时.子进程 && 运行时.端口 && 运行时.模型id === 模型?.id)
  const 说明 = !存在
    ? 指定id
      ? `指定的重排模型不可用：${指定id}`
      : '没有可用的重排模型；当前按融合分排序'
    : 运行中
      ? `本地重排运行中 · ${运行时.模型名}`
      : '重排模型已配置；首次检索时自动加载'
  return {
    可用: 存在,
    启用: Boolean(存在),
    运行中,
    模型id: 模型?.id || '',
    模型名: 模型?.名称 || 模型?.模型标识 || '',
    说明: 最近错误 && !存在 ? 最近错误 : 说明,
    端口: 运行中 ? 运行时.端口 : undefined
  }
}

export async function 停止重排运行时(): Promise<void> {
  停止进程()
  运行时.模型id = ''
  运行时.模型名 = ''
  运行时.模型文件 = ''
}

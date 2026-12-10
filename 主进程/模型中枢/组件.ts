/**
 * 可下载的本地模型组件（设置 → 模型组件）。
 *
 * 安装包只内置体积小的嵌入模型；精排模型改为按需下载：
 * - 下载到「数据目录/模型/重排」，与随包资源同名的文件会被重排运行时优先使用；
 * - 双源（hf-mirror → huggingface），边下边写临时文件，校验字节数与 SHA256 后再原子换名；
 * - 删除前先停掉重排运行时，避免 Windows 上文件被占用。
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { 数据目录 } from '../基础/路径'
import type { 模型组件概览, 模型组件项, 操作结果 } from '../../共享/类型'
import { 停止重排运行时, 重排模型目录 } from './重排'

interface 组件定义 {
  id: string
  名称: string
  类别: '精排' | '嵌入'
  说明: string
  文件: string
  字节: number
  哈希: string
  来源: string[]
  /** 随包内置文件的读取函数；返回空串表示当前安装包没有内置 */
  内置文件: () => string
  下载目录: (() => string) | null
}

const 重排文件 = 'bge-reranker-base-q4_k_m.gguf'
const 重排字节 = 219_068_576
const 重排哈希 = '954e09a08ae26f39497aad78ede79349dd2097cd7887dc68124df9dc6e8d1ac6'
const 重排镜像 = `https://hf-mirror.com/sinjab/bge-reranker-base-Q4_K_M-GGUF/resolve/main/bge-reranker-base-Q4_K_M.gguf`
const 重排官方 = `https://huggingface.co/sinjab/bge-reranker-base-Q4_K_M-GGUF/resolve/main/bge-reranker-base-Q4_K_M.gguf`

/** 内置嵌入模型定位；与 嵌入.ts 保持同一套候选路径 */
function 内置嵌入文件(): string {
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

const 定义表: 组件定义[] = [
  {
    id: '精排-bge-reranker-base',
    名称: 'BGE Reranker Base（中文精排）',
    类别: '精排',
    说明: '知识库检索的精排模型，约 209 MB；未安装时检索按融合分排序。',
    文件: 重排文件,
    字节: 重排字节,
    哈希: 重排哈希,
    来源: [重排镜像, 重排官方],
    内置文件: () => '',
    下载目录: () => 重排模型目录()
  },
  {
    id: '嵌入-bge-small-zh-v1.5',
    名称: 'BGE Small 中文 v1.5（语义检索）',
    类别: '嵌入',
    说明: '随安装包内置的向量模型，约 15 MB；删除后语义检索会退回关键词检索。',
    文件: 'bge-small-zh-v1.5-q4_k_m.gguf',
    字节: 15_448_256,
    哈希: '',
    来源: [],
    内置文件: () => 内置嵌入文件(),
    下载目录: null
  }
]

const 下载状态 = new Map<string, { 进度: number; 下载中: boolean }>()

function 取状态(id: string): { 进度: number; 下载中: boolean } {
  const 现有 = 下载状态.get(id)
  if (现有) return 现有
  const 新值 = { 进度: 0, 下载中: false }
  下载状态.set(id, 新值)
  return 新值
}

function 本地副本(定义: 组件定义): string {
  if (!定义.下载目录) return ''
  const 文件 = path.join(定义.下载目录(), 定义.文件)
  try {
    return fs.existsSync(文件) && fs.statSync(文件).isFile() ? 文件 : ''
  } catch {
    return ''
  }
}

function 已安装文件(定义: 组件定义): string {
  return 本地副本(定义) || 定义.内置文件()
}

function 有效文件(文件: string, 定义: 组件定义): boolean {
  try {
    if (!文件 || !fs.existsSync(文件)) return false
    const 信息 = fs.statSync(文件)
    if (!信息.isFile()) return false
    // 允许量化文件与声明值有几个字节的差异，但不能是半截文件
    return 信息.size >= Math.floor(定义.字节 * 0.9)
  } catch {
    return false
  }
}

function 组装项(定义: 组件定义): 模型组件项 {
  const 内置 = 定义.内置文件()
  const 本地 = 本地副本(定义)
  const 文件 = 本地 || 内置
  const 已安装 = 有效文件(文件, 定义)
  const 状态 = 取状态(定义.id)
  const 状态文本 = 状态.下载中
    ? `下载中 ${状态.进度}%`
    : 已安装
      ? 本地
        ? '已下载'
        : '随包内置'
      : 定义.下载目录
        ? '未下载'
        : '未检测到'
  return {
    id: 定义.id,
    名称: 定义.名称,
    类别: 定义.类别,
    说明: 定义.说明,
    文件: 定义.文件,
    字节: 定义.字节,
    路径: 文件,
    已安装,
    随包内置: Boolean(内置 && !本地),
    可删除: Boolean(本地) && !状态.下载中,
    下载中: 状态.下载中,
    进度: 状态.进度,
    状态: 状态文本
  }
}

export function 取模型组件概览(): 模型组件概览 {
  const 项 = 定义表.map(组装项)
  const 下载中 = 项.some((单) => 单.下载中)
  const 缺精排 = !项.find((单) => 单.id === '精排-bge-reranker-base')?.已安装
  return {
    项,
    下载中,
    说明: 下载中
      ? '正在下载模型，完成后自动生效'
      : 缺精排
        ? '精排模型未安装；下载后知识库检索会自动启用'
        : '模型组件已就绪'
  }
}

async function 下载文件(定义: 组件定义, 目标: string): Promise<void> {
  const 状态 = 取状态(定义.id)
  const 临时 = `${目标}.下载中`
  fs.mkdirSync(path.dirname(目标), { recursive: true })
  try {
    if (fs.existsSync(临时)) fs.unlinkSync(临时)
  } catch {
    // 删不掉就覆盖写
  }
  let 最后错误 = ''
  for (const 地址 of 定义.来源) {
    let 已写 = 0
    const 哈希 = crypto.createHash('sha256')
    let 静默超时 = false
    let 总超时 = false
    let 静默计时: ReturnType<typeof setTimeout> | undefined
    let 总计时: ReturnType<typeof setTimeout> | undefined
    try {
      状态.进度 = 1
      const 控制 = new AbortController()
      const 静默设定 = () => {
        静默计时 = setTimeout(() => {
          静默超时 = true
          控制.abort()
        }, 30_000)
      }
      静默设定()
      总计时 = setTimeout(() => {
        总超时 = true
        控制.abort()
      }, 60 * 60_000)
      const 续命 = () => {
        if (静默计时) clearTimeout(静默计时)
        静默设定()
      }
      const 响应 = await fetch(地址, {
        headers: { 'User-Agent': 'Shenshi-ModelPack/1.19.0' },
        signal: 控制.signal
      })
      if (!响应.ok || !响应.body) throw new Error(`HTTP ${响应.status}`)
      const 总字节 = Number(响应.headers.get('content-length')) || 0
      const 文件 = fs.createWriteStream(临时)
      try {
        for await (const 块 of 响应.body as unknown as AsyncIterable<Uint8Array>) {
          续命()
          const 缓冲 = Buffer.from(块)
          已写 += 缓冲.length
          哈希.update(缓冲)
          状态.进度 = 总字节 > 0 ? Math.min(99, Math.round((已写 / 总字节) * 100)) : Math.min(95, 状态.进度 + 1)
          if (!文件.write(缓冲)) await new Promise<void>((解决) => 文件.once('drain', () => 解决()))
        }
      } finally {
        文件.end()
        await new Promise<void>((解决) => 文件.once('close', () => 解决()))
      }
      if (已写 !== 定义.字节 || (总字节 > 0 && 已写 !== 总字节)) {
        throw new Error(`文件大小不符（${已写} / ${定义.字节} 字节）`)
      }
      const 摘要 = 哈希.digest('hex')
      if (定义.哈希 && 摘要 !== 定义.哈希) throw new Error('SHA256 校验失败，下载内容与官方文件不一致')
      fs.renameSync(临时, 目标)
      状态.进度 = 100
      return
    } catch (错误) {
      最后错误 = 静默超时
        ? '连接 30 秒没有收到数据，已切换下载源'
        : 总超时
          ? '下载超过 60 分钟，已停止'
          : 错误 instanceof Error
            ? 错误.message
            : String(错误)
      try {
        if (fs.existsSync(临时)) fs.unlinkSync(临时)
      } catch {
        // 清不掉半截文件时下一次覆盖写
      }
    } finally {
      if (静默计时) clearTimeout(静默计时)
      if (总计时) clearTimeout(总计时)
    }
  }
  throw new Error(`下载失败：${最后错误}`)
}

export async function 下载模型组件(id: string): Promise<操作结果> {
  const 定义 = 定义表.find((单) => 单.id === String(id || ''))
  if (!定义) return { ok: false, message: '没有这个模型组件' }
  if (!定义.下载目录 || 定义.来源.length === 0) return { ok: false, message: '这个组件随安装包提供，不需要下载' }
  const 状态 = 取状态(定义.id)
  if (状态.下载中) return { ok: false, message: '这个模型正在下载，请等待完成' }
  if (有效文件(本地副本(定义), 定义)) return { ok: true, message: '模型已经下载过了' }
  状态.下载中 = true
  状态.进度 = 0
  try {
    await 下载文件(定义, path.join(定义.下载目录(), 定义.文件))
    const 大小 = (定义.字节 / 1024 / 1024).toFixed(0)
    return { ok: true, message: `已下载 ${定义.名称}（${大小} MB），知识库检索会自动使用` }
  } catch (错误) {
    return { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误) }
  } finally {
    状态.下载中 = false
  }
}

export async function 删除模型组件(id: string): Promise<操作结果> {
  const 定义 = 定义表.find((单) => 单.id === String(id || ''))
  if (!定义) return { ok: false, message: '没有这个模型组件' }
  if (!定义.下载目录) return { ok: false, message: '随安装包内置的模型不能在这里删除' }
  if (取状态(定义.id).下载中) return { ok: false, message: '正在下载，先等下载结束' }
  const 文件 = 本地副本(定义)
  if (!文件) return { ok: false, message: '没有找到已下载的模型文件' }
  if (定义.类别 === '精排') await 停止重排运行时()
  try {
    fs.unlinkSync(文件)
  } catch (错误) {
    return { ok: false, message: `删除失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
  return { ok: true, message: `已删除 ${定义.名称}` }
}

/** 模型组件占用的数据目录（用于设置页提示） */
export function 模型组件目录(): string {
  return path.join(数据目录(), '模型')
}

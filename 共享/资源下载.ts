import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { 校验外联地址, 剥离跨域敏感头 } from './资源安全'

export interface 下载资源选项 {
  地址: string
  目标路径: string
  校验值?: string
  请求头?: Record<string, string>
  最大字节?: number
  重试次数?: number
  超时毫秒?: number
  重试等待毫秒?: number
  信号?: AbortSignal
  fetch实现?: typeof fetch
  进度?: (已下载: number, 总字节: number, 第几次尝试: number) => void
  /** 资源站点根地址；跨源下载时拒绝目标指向本机或内网 */
  基准地址?: string
}

export interface 下载资源结果 {
  路径: string
  字节: number
  SHA256: string
  续传次数: number
  重试次数: number
}

class 下载失败 extends Error {
  constructor(message: string, readonly 可重试: boolean, readonly 清理部分文件 = false) {
    super(message)
  }
}

function 延迟(毫秒: number, 信号?: AbortSignal): Promise<void> {
  if (毫秒 <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const 计时 = setTimeout(resolve, 毫秒)
    信号?.addEventListener('abort', () => {
      clearTimeout(计时)
      reject(new Error('下载已取消'))
    }, { once: true })
  })
}

async function 文件摘要(文件: string): Promise<{ 字节: number; SHA256: string }> {
  const 哈希 = createHash('sha256')
  let 字节 = 0
  const 输入 = fs.createReadStream(文件)
  for await (const 分块 of 输入) {
    const 数据 = Buffer.isBuffer(分块) ? 分块 : Buffer.from(分块)
    字节 += 数据.byteLength
    哈希.update(数据)
  }
  return { 字节, SHA256: 哈希.digest('hex') }
}

function 解析校验值(输入: string): { 类型: 'hex' | 'base64'; 值: string } | null {
  const 值 = String(输入 || '').trim()
  if (!值) return null
  const sha256 = /^sha256-([a-zA-Z0-9+/]+={0,2})$/i.exec(值)
  if (sha256) return { 类型: 'base64', 值: sha256[1] }
  const 十六进制 = /^(?:sha256:)?([a-f0-9]{64})$/i.exec(值)
  if (十六进制) return { 类型: 'hex', 值: 十六进制[1].toLowerCase() }
  throw new 下载失败('只支持 SHA-256 校验值（64 位十六进制、sha256: 或 sha256- 格式）', false)
}

function 校验摘要(实际: string, 期望: { 类型: 'hex' | 'base64'; 值: string } | null): boolean {
  if (!期望) return true
  const 计算 = 期望.类型 === 'hex' ? 实际 : Buffer.from(实际, 'hex').toString('base64')
  return 计算.toLowerCase() === 期望.值.toLowerCase()
}

function 请求地址(输入: string, 基准地址?: string): string {
  try {
    return 校验外联地址(输入, { 基准: 基准地址, 允许内网: !基准地址 }).toString()
  } catch (错误) {
    throw new 下载失败(错误 instanceof Error ? 错误.message : String(错误), false)
  }
}

async function 取下载响应(
  地址: string,
  请求头: Record<string, string>,
  信号: AbortSignal,
  选项: 下载资源选项,
  fetch实现: typeof fetch
): Promise<Response> {
  let 当前 = 地址
  let 当前头 = 请求头
  for (let 跳 = 0; 跳 <= 5; 跳 += 1) {
    const 响应 = await fetch实现(当前, { headers: 当前头, signal: 信号, redirect: 'manual' })
    if (![301, 302, 303, 307, 308].includes(响应.status)) return 响应
    if (跳 >= 5) throw new 下载失败('下载重定向次数超过 5 次', false)
    const 位置 = 响应.headers.get('location')
    if (!位置) return 响应
    const 下一 = 请求地址(new URL(位置, 当前).toString(), 选项.基准地址)
    当前头 = 剥离跨域敏感头(当前头, 当前, 下一)
    当前 = 下一
  }
  throw new 下载失败('下载重定向次数超过 5 次', false)
}

async function 检查磁盘空间(目录: string, 最大字节: number): Promise<void> {
  try {
    const 盘 = await fs.promises.statfs(目录)
    const 可用 = Number(盘.bavail) * Number(盘.bsize)
    if (Number.isFinite(可用) && 可用 > 0 && 可用 < 最大字节) {
      throw new 下载失败(`磁盘剩余空间不足：需要约 ${Math.ceil(最大字节 / 1024 / 1024)}MB`, false)
    }
  } catch (错误) {
    if (错误 instanceof 下载失败) throw 错误
    // 某些文件系统不支持 statfs；不能因为探测失败阻止正常下载。
  }
}

async function 写入响应(
  响应: Response,
  部分文件: string,
  续传位置: number,
  最大字节: number,
  选项: 下载资源选项,
  尝试: number
): Promise<void> {
  const 声明 = Number(响应.headers.get('content-length') || 0)
  const 起点 = 响应.status === 206 ? 续传位置 : 0
  if (声明 > 0 && 起点 + 声明 > 最大字节) throw new 下载失败('下载文件超过大小上限', false, true)
  if (!响应.body) throw new 下载失败('下载响应没有内容', true)
  const 文件 = await fs.promises.open(部分文件, 响应.status === 206 && 续传位置 > 0 ? 'a' : 'w')
  const 读取器 = 响应.body.getReader()
  let 已下载 = 起点
  let 写入位置 = 起点
  try {
    while (true) {
      const { done, value } = await 读取器.read()
      if (done) break
      if (!value) continue
      已下载 += value.byteLength
      if (已下载 > 最大字节) {
        await 读取器.cancel().catch(() => undefined)
        throw new 下载失败('下载文件超过大小上限', false, true)
      }
      const 数据 = Buffer.from(value)
      if (响应.status === 206 && 续传位置 > 0) await 文件.appendFile(数据)
      else {
        let 偏移 = 0
        while (偏移 < 数据.byteLength) {
          const { bytesWritten } = await 文件.write(数据, 偏移, 数据.byteLength - 偏移, 写入位置 + 偏移)
          偏移 += bytesWritten
        }
      }
      写入位置 = 已下载
      选项.进度?.(已下载, 声明 > 0 ? 起点 + 声明 : 0, 尝试)
    }
  } finally {
    读取器.releaseLock()
    await 文件.close()
  }
  if (已下载 === 0) throw new 下载失败('下载文件为空', true, true)
  if (声明 > 0 && 已下载 !== 起点 + 声明) throw new 下载失败('下载连接中断，已保留部分文件供续传', true)
}

export async function 下载资源(选项: 下载资源选项): Promise<下载资源结果> {
  const 地址 = 请求地址(选项.地址, 选项.基准地址)
  const 目标路径 = path.resolve(选项.目标路径)
  const 部分文件 = `${目标路径}.part`
  const 最大字节 = Math.max(1, 选项.最大字节 || 100 * 1024 * 1024)
  const 重试次数 = Math.max(0, Math.min(10, Math.floor(选项.重试次数 ?? 3)))
  const 期望 = 解析校验值(选项.校验值 || '')
  await fs.promises.mkdir(path.dirname(目标路径), { recursive: true })

  if (fs.existsSync(目标路径)) {
    const 摘要 = await 文件摘要(目标路径)
    if (摘要.字节 <= 最大字节 && 校验摘要(摘要.SHA256, 期望)) return { 路径: 目标路径, ...摘要, 续传次数: 0, 重试次数: 0 }
    await fs.promises.rm(目标路径, { force: true })
  }
  await 检查磁盘空间(path.dirname(目标路径), 最大字节)

  let 续传次数 = 0
  let 最后错误: unknown = null
  for (let 尝试 = 1; 尝试 <= 重试次数 + 1; 尝试 += 1) {
    let 清理部分文件 = false
    try {
      const 状态 = await fs.promises.stat(部分文件).catch(() => null)
      const 已有字节 = 状态?.isFile() ? Math.min(状态.size, 最大字节 + 1) : 0
      if (已有字节 > 最大字节) throw new 下载失败('部分文件已超过大小上限', false, true)
      const 请求头: Record<string, string> = { Accept: '*/*', 'User-Agent': 'XiaomResourceHub/1.0', ...(选项.请求头 || {}) }
      if (已有字节 > 0) {
        请求头.Range = `bytes=${已有字节}-`
        续传次数 += 1
      }
      const 信号们 = [AbortSignal.timeout(选项.超时毫秒 || 30_000), ...(选项.信号 ? [选项.信号] : [])]
      const 响应 = await 取下载响应(地址, 请求头, AbortSignal.any(信号们), 选项, 选项.fetch实现 || fetch)
      if (响应.status === 416 && 已有字节 > 0) {
        清理部分文件 = true
        throw new 下载失败('服务器不接受已有部分文件，将重新下载', true, true)
      }
      if (!响应.ok) {
        const 可重试 = 响应.status === 408 || 响应.status === 429 || 响应.status >= 500
        throw new 下载失败(`下载失败（HTTP ${响应.status}）`, 可重试)
      }
      if (响应.status === 206) {
        const 范围 = 响应.headers.get('content-range') || ''
        const 匹配 = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(范围)
        if (已有字节 === 0 || !匹配 || Number(匹配[1]) !== 已有字节) {
          清理部分文件 = true
          throw new 下载失败('服务器返回了不匹配的 Content-Range，已丢弃无效部分文件', true, true)
        }
        if (匹配[3] !== '*' && Number(匹配[3]) > 最大字节) throw new 下载失败('下载文件超过大小上限', false, true)
      }
      if (响应.status !== 200 && 响应.status !== 206) throw new 下载失败('下载服务器未返回可写入的内容', true)
      if (响应.status === 200 && 已有字节 > 0) {
        // 服务器忽略 Range 时从头写入，不能把新内容追加到旧分块后。
        await fs.promises.rm(部分文件, { force: true })
      }
      await 写入响应(响应, 部分文件, 响应.status === 206 ? 已有字节 : 0, 最大字节, 选项, 尝试)
      const 摘要 = await 文件摘要(部分文件)
      if (摘要.字节 > 最大字节) throw new 下载失败('下载文件超过大小上限', false, true)
      if (!校验摘要(摘要.SHA256, 期望)) throw new 下载失败('SHA-256 校验不一致，文件未安装', true, true)
      await fs.promises.rm(目标路径, { force: true })
      await fs.promises.rename(部分文件, 目标路径)
      return { 路径: 目标路径, ...摘要, 续传次数, 重试次数: 尝试 - 1 }
    } catch (错误) {
      最后错误 = 错误
      清理部分文件 ||= 错误 instanceof 下载失败 && 错误.清理部分文件
      if (清理部分文件) await fs.promises.rm(部分文件, { force: true }).catch(() => undefined)
      if (选项.信号?.aborted) throw new Error('下载已取消')
      if (错误 instanceof 下载失败 && !错误.可重试) throw 错误
      if (尝试 > 重试次数) break
      await 延迟((选项.重试等待毫秒 ?? 250) * 尝试, 选项.信号)
    }
  }
  throw 最后错误 instanceof Error ? 最后错误 : new Error(String(最后错误 || '下载失败'))
}

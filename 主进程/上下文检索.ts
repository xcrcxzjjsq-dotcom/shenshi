import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { 解析附件文件 } from './附件/解析附件'
import type { 附件内容, 对话上下文条目 } from '../共享/类型'
import { 安全门槛启用 } from '../共享/安全门槛'

const 忽略目录 = new Set(['.git', 'node_modules', 'dist', 'dist-main', 'dist-renderer', 'build', 'coverage', '.next', '.cache', '发布包'])
const 最大扫描条目 = 5000
const 最大结果 = 40

function 规范根目录(原文: string): string {
  const 根 = path.resolve(String(原文 || '').trim())
  if (!fs.existsSync(根) || !fs.statSync(根).isDirectory()) throw new Error('工作目录不存在，请重新选择')
  return fs.realpathSync(根)
}

function 在根内(根: string, 目标: string): boolean {
  const 相对 = path.relative(根, 目标)
  return 相对 === '' || (!相对.startsWith('..') && !path.isAbsolute(相对))
}

function 相对路径(根: string, 目标: string): string {
  return path.relative(根, 目标).replace(/\\/g, '/')
}

function 检索文件(根: string, 查询: string, 类型: 'file' | 'folder'): 对话上下文条目[] {
  const 词 = 查询.trim().toLowerCase()
  const 结果: 对话上下文条目[] = []
  const 队列 = [{ 目录: 根, 深度: 0 }]
  let 扫描 = 0
  while (队列.length && 扫描 < 最大扫描条目) {
    const 当前 = 队列.shift()
    if (!当前) break
    let 条目们: fs.Dirent[]
    try {
      条目们 = fs.readdirSync(当前.目录, { withFileTypes: true })
    } catch {
      continue
    }
    for (const 项 of 条目们) {
      if (++扫描 > 最大扫描条目) break
      if (项.isSymbolicLink()) continue
      const 绝对 = path.join(当前.目录, 项.name)
      const 相对 = 相对路径(根, 绝对)
      const 是目录 = 项.isDirectory()
      if (是目录 && 忽略目录.has(项.name)) continue
      if ((类型 === 'folder' && 是目录) || (类型 === 'file' && 项.isFile())) {
        if (!词 || 相对.toLowerCase().includes(词)) {
          结果.push({ id: `${类型}:${相对}`, 类型, 名称: 项.name, 路径: 相对, 说明: 相对 })
          if (结果.length >= 最大结果) return 结果.sort((甲, 乙) => 甲.路径.localeCompare(乙.路径, 'zh-CN'))
        }
      }
      if (是目录 && 当前.深度 < 8) 队列.push({ 目录: 绝对, 深度: 当前.深度 + 1 })
    }
  }
  return 结果.sort((甲, 乙) => 甲.路径.localeCompare(乙.路径, 'zh-CN'))
}

function 执行Git(根: string, 参数: string[]): Promise<string> {
  return new Promise((解决, 拒绝) => {
    execFile('git', 参数, { cwd: 根, timeout: 12_000, windowsHide: true, maxBuffer: 6 * 1024 * 1024, encoding: 'utf8' }, (错误, 输出) => {
      if (错误) 拒绝(错误)
      else 解决(String(输出))
    })
  })
}

async function 检索提交(根: string, 查询: string): Promise<对话上下文条目[]> {
  try {
    const 输出 = await 执行Git(根, ['log', '-n', '50', '--pretty=format:%H%x1f%h%x1f%s%x1f%an%x1f%cI'])
    const 词 = 查询.trim().toLowerCase()
    return 输出.split(/\r?\n/).filter(Boolean).map((行) => {
      const [哈希 = '', 短哈希 = '', 标题 = '', 作者 = '', 时间 = ''] = 行.split('\x1f')
      return { id: `gitCommit:${哈希}`, 类型: 'gitCommit' as const, 名称: `${短哈希} ${标题}`, 路径: 哈希, 说明: `${作者} · ${时间.slice(0, 10)}` }
    }).filter((项) => !词 || `${项.名称} ${项.路径} ${项.说明}`.toLowerCase().includes(词)).slice(0, 最大结果)
  } catch {
    return []
  }
}

/** 只检索任务目录内的文件、文件夹或 Git 提交，不读取任意系统路径 */
export async function 检索对话上下文(根原文: string, 查询: string, 类型: 'file' | 'folder' | 'gitCommit'): Promise<对话上下文条目[]> {
  const 根 = 规范根目录(根原文)
  if (类型 === 'gitCommit') return 检索提交(根, 查询)
  return 检索文件(根, 查询, 类型)
}

/** 把选中的上下文变成现有发送链路可直接使用的附件 */
export async function 读取上下文附件(根原文: string, 条目: 对话上下文条目): Promise<附件内容> {
  const 根 = 规范根目录(根原文)
  if (条目.类型 === 'gitCommit') {
    if (!/^[0-9a-f]{7,40}$/i.test(条目.路径)) throw new Error('Git 提交哈希无效')
    const 内容 = await 执行Git(根, ['show', '--format=fuller', '--stat', '--patch', '--no-ext-diff', 条目.路径])
    const 截断 = 内容.length > 400_000 ? `${内容.slice(0, 400_000)}\n\n……（提交内容过长，已截断）` : 内容
    return { name: `gitCommit-${条目.路径.slice(0, 10)}.patch`, content: 截断, size: Buffer.byteLength(内容) }
  }
  const 目标 = fs.realpathSync(path.resolve(根, 条目.路径))
  if (安全门槛启用 && !在根内(根, 目标)) throw new Error('上下文路径超出当前工作目录')
  if (条目.类型 === 'folder' && !fs.statSync(目标).isDirectory()) throw new Error('所选文件夹不存在')
  if (条目.类型 === 'file' && !fs.statSync(目标).isFile()) throw new Error('所选文件不存在')
  return 解析附件文件(目标)
}

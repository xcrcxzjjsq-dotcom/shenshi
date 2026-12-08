/**
 * 可重建缓存清理。
 *
 * 只处理缓存、索引、朗读临时文件；对话、知识库文档、设置、密钥和备份不在这里删。
 * 删除前先让 Electron 释放缓存句柄，再清空知识库内存索引，最后删文件。
 */
import fs from 'node:fs'
import path from 'node:path'
import { app, session } from 'electron'
import { 数据目录 } from '../基础/路径'
import { 清空向量索引缓存 } from './知识库仓库'
import type { 缓存分类信息, 缓存信息, 清除缓存结果 } from '../../共享/类型'

interface 缓存定义 {
  键: string
  名称: string
  目录: string
  说明: string
}

let 清理中 = false

function 会话缓存目录(): string {
  return app.getPath('sessionData')
}

function 待清理文件(): string {
  const 新文件 = path.join(会话缓存目录(), '待清理缓存.json')
  fs.mkdirSync(path.dirname(新文件), { recursive: true })
  const 旧文件 = path.join(app.getPath('userData'), '待清理缓存.json')
  if (!fs.existsSync(新文件) && fs.existsSync(旧文件)) {
    try {
      fs.copyFileSync(旧文件, 新文件)
    } catch {
      // 旧待清理记录复制失败就从空清单开始，不影响本次清理
    }
  }
  return 新文件
}

function 允许清理(目录: string): boolean {
  const 规范 = path.resolve(目录).toLowerCase()
  // 只允许缓存清单里的固定目录，避免待清理文件被改写后误删设置、数据库或知识库文档。
  return 缓存定义们().some((定义) => path.resolve(定义.目录).toLowerCase() === 规范)
}

function 读取待清理(): string[] {
  try {
    const 文件 = 待清理文件()
    if (!fs.existsSync(文件)) return []
    const 数据 = JSON.parse(fs.readFileSync(文件, 'utf-8')) as { 目录?: unknown }
    return Array.isArray(数据.目录) ? 数据.目录.map(String).filter(允许清理) : []
  } catch {
    return []
  }
}

function 写入待清理(目录们: string[]): void {
  const 文件 = 待清理文件()
  const 去重 = Array.from(new Set(目录们.filter(允许清理)))
  if (去重.length === 0) {
    try {
      fs.rmSync(文件, { force: true })
    } catch {
      // 删不掉就留着，下次启动再试
    }
    return
  }
  fs.writeFileSync(文件, JSON.stringify({ 目录: 去重, 更新时间: Date.now() }, null, 2), 'utf-8')
}

/** 启动时清理上次运行中无法删除的缓存；仍被占用就继续留到下次 */
export function 清理待清理缓存(): void {
  const 目录们 = 读取待清理()
  if (目录们.length === 0) return
  const 剩余: string[] = []
  for (const 目录 of 目录们) {
    try {
      fs.rmSync(目录, { recursive: true, force: true })
    } catch {
      剩余.push(目录)
    }
  }
  写入待清理(剩余)
}

function 缓存目录(...段: string[]): string {
  return path.join(会话缓存目录(), ...段)
}

function 缓存定义们(): 缓存定义[] {
  return [
    { 键: 'electron-cache', 名称: 'Electron 网络缓存', 目录: 缓存目录('Cache'), 说明: '网页与网络请求缓存，可重新下载' },
    { 键: 'electron-code-cache', 名称: '脚本编译缓存', 目录: 缓存目录('Code Cache'), 说明: 'JavaScript 编译缓存，可重新生成' },
    { 键: 'electron-gpu-cache', 名称: 'GPU 缓存', 目录: 缓存目录('GPUCache'), 说明: '图形着色器与 GPU 缓存，可重新生成' },
    { 键: 'electron-dawn-cache', 名称: 'Dawn WebGPU 缓存', 目录: 缓存目录('DawnWebGPUCache'), 说明: 'WebGPU 编译缓存，可重新生成' },
    { 键: 'electron-dawn-graphite-cache', 名称: 'Dawn Graphite 缓存', 目录: 缓存目录('DawnGraphiteCache'), 说明: 'Dawn Graphite 编译缓存，可重新生成' },
    { 键: 'electron-shader-cache', 名称: '着色器缓存', 目录: 缓存目录('ShaderCache'), 说明: '着色器缓存，可重新生成' },
    { 键: 'electron-gr-shader-cache', 名称: 'GrShader 缓存', 目录: 缓存目录('GrShaderCache'), 说明: 'Skia 着色器缓存，可重新生成' },
    { 键: 'read-aloud-cache', 名称: '朗读缓存', 目录: 缓存目录('朗读缓存'), 说明: '语音合成临时音频，可重新生成' },
    { 键: 'browser-cache', 名称: '内置浏览器缓存', 目录: 缓存目录('Partitions', '神识内置浏览器', 'Cache'), 说明: '内置浏览器网页缓存，可重新下载' },
    { 键: 'knowledge-index', 名称: '知识库索引', 目录: path.join(数据目录(), '索引'), 说明: 'HNSW 向量索引，可重建；不会删除知识库文档' }
  ]
}

function 统计目录(目录: string): { 大小: number; 文件数: number } {
  let 大小 = 0
  let 文件数 = 0
  const 遍历 = (当前: string): void => {
    let 项们: fs.Dirent[]
    try {
      项们 = fs.readdirSync(当前, { withFileTypes: true })
    } catch {
      return
    }
    for (const 项 of 项们) {
      const 完整 = path.join(当前, 项.name)
      if (项.isSymbolicLink()) continue
      if (项.isDirectory()) {
        遍历(完整)
        continue
      }
      if (!项.isFile()) continue
      try {
        const 信息 = fs.statSync(完整)
        大小 += 信息.size
        文件数 += 1
      } catch {
        // 统计期间被删掉或无权访问，不计入
      }
    }
  }
  遍历(目录)
  return { 大小, 文件数 }
}

function 分类信息(定义: 缓存定义): 缓存分类信息 {
  const 统计 = 统计目录(定义.目录)
  return {
    键: 定义.键,
    名称: 定义.名称,
    路径: 定义.目录,
    大小: 统计.大小,
    文件数: 统计.文件数,
    说明: 定义.说明
  }
}

export function 读取缓存信息(): 缓存信息 {
  const 分类 = 缓存定义们().map(分类信息)
  return {
    总大小: 分类.reduce((和, 项) => 和 + 项.大小, 0),
    总文件数: 分类.reduce((和, 项) => 和 + 项.文件数, 0),
    分类,
    计算时间: Date.now()
  }
}

function 错误文本(错误: unknown): string {
  return 错误 instanceof Error ? 错误.message : String(错误)
}

export async function 清除缓存(键?: string): Promise<清除缓存结果> {
  if (清理中) throw new Error('缓存清理正在进行，请稍候')
  const 目标键 = String(键 || '').trim()
  const 全部定义 = 缓存定义们()
  const 目标定义 = 目标键 ? 全部定义.filter((定义) => 定义.键 === 目标键) : 全部定义
  if (目标键 && 目标定义.length === 0) throw new Error('未知的缓存分类')
  const 清理全部 = !目标键
  const 清理默认会话 = 清理全部 || 目标键 === 'electron-cache'

  清理中 = true
  try {
    const 前 = 读取缓存信息()
    const 错误: string[] = []
    const 待清理: string[] = []

    // 先让 Chromium 自己释放缓存句柄；直接删目录在 Windows 上容易被占用。
    // 单项清理只触碰对应分类，避免清理一个缓存时顺手清掉另一个分类。
    if (清理默认会话) {
      try {
        await session.defaultSession.clearCache()
      } catch (错误项) {
        错误.push(`默认会话缓存：${错误文本(错误项)}`)
      }
    }
    if (清理全部 || 目标键 === 'browser-cache') {
      try {
        await session.fromPartition('persist:神识内置浏览器').clearCache()
      } catch (错误项) {
        错误.push(`内置浏览器缓存：${错误文本(错误项)}`)
      }
    }
    if (清理全部) {
      try {
        await session.defaultSession.clearStorageData({ storages: ['cachestorage', 'shadercache'] })
      } catch (错误项) {
        错误.push(`存储缓存：${错误文本(错误项)}`)
      }
    }

    if (清理全部 || 目标键 === 'knowledge-index') {
      try {
        清空向量索引缓存()
      } catch {
        // 内存索引清空失败不影响文件删除；下次检索会按新签名重建
      }
    }

    for (const 定义 of 目标定义) {
      if (!fs.existsSync(定义.目录)) continue
      try {
        fs.rmSync(定义.目录, { recursive: true, force: true })
      } catch (错误项) {
        const 码 = (错误项 as NodeJS.ErrnoException).code || ''
        // 运行中的 Chromium 会锁住 Cache/GPUCache/ShaderCache；登记到下次启动再删，
        // 不把“正在使用”当成清理失败，否则用户每次点都会看到红色错误。
        if (['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY'].includes(码)) {
          待清理.push(定义.目录)
        } else {
          错误.push(`${定义.名称}：${错误文本(错误项)}`)
        }
      }
    }

    if (待清理.length > 0) {
      try {
        写入待清理([...读取待清理(), ...待清理])
      } catch (错误项) {
        错误.push(`登记下次清理：${错误文本(错误项)}`)
      }
    }

    const 后 = 读取缓存信息()
    const 释放字节 = Math.max(0, 前.总大小 - 后.总大小)
    const 删除文件数 = Math.max(0, 前.总文件数 - 后.总文件数)
    const 延后提示 = 待清理.length > 0 ? `；${待清理.length} 个运行中缓存已登记，下次启动自动清理` : ''
    const 范围 = 目标键 ? `「${目标定义[0].名称}」` : '缓存'
    return {
      ok: 错误.length === 0,
      message:
        错误.length === 0
          ? `已清理${范围}，释放 ${Math.round(释放字节 / 1024 / 1024 * 10) / 10} MB，删除 ${删除文件数} 个文件${延后提示}。`
          : `${范围}已尽量清理，释放 ${Math.round(释放字节 / 1024 / 1024 * 10) / 10} MB；${错误.slice(0, 3).join('；')}${延后提示}`,
      释放字节,
      删除文件数,
      分类: 后.分类
    }
  } finally {
    清理中 = false
  }
}

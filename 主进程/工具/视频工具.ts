import fs from 'node:fs'
import path from 'node:path'
import type { 工具上下文, 工具结果 } from './类型'
import { 取文本, 取数字 } from './类型'

type 视频协议 = 'openai' | 'ark'

interface 视频任务 {
  状态: string
  错误?: string
  下载地址?: string
  taskId?: string
}

function 安全文件名(原文: string): string {
  const 干净 = 原文
    .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 36)
  return 干净 || '生成视频'
}

function 时间戳(): string {
  const 时间 = new Date()
  return `${时间.getFullYear()}${String(时间.getMonth() + 1).padStart(2, '0')}${String(时间.getDate()).padStart(2, '0')}-${String(时间.getHours()).padStart(2, '0')}${String(时间.getMinutes()).padStart(2, '0')}${String(时间.getSeconds()).padStart(2, '0')}`
}

function 取错误文本(文本: string): string {
  try {
    const 解析 = JSON.parse(文本) as { error?: { message?: string } | string; message?: string }
    if (typeof 解析.error === 'string') return 解析.error
    if (解析.error && typeof 解析.error === 'object' && 解析.error.message) return 解析.error.message
    if (解析.message) return 解析.message
  } catch {
    // 保留原始文本
  }
  return 文本.slice(0, 500)
}

function 画幅比例(尺寸: string): string {
  const 匹配 = 尺寸.match(/(\d+)\D+(\d+)/)
  if (!匹配) return '16:9'
  const 宽 = Number(匹配[1])
  const 高 = Number(匹配[2])
  if (!宽 || !高) return '16:9'
  const 比例 = 宽 / 高
  const 候选: Array<[string, number]> = [
    ['16:9', 16 / 9],
    ['9:16', 9 / 16],
    ['1:1', 1],
    ['4:3', 4 / 3],
    ['3:4', 3 / 4],
    ['21:9', 21 / 9]
  ]
  let 最接近 = 候选[0][0]
  let 差 = Infinity
  for (const [名, 值] of 候选) {
    const 当前 = Math.abs(比例 - 值)
    if (当前 < 差) {
      差 = 当前
      最接近 = 名
    }
  }
  return 最接近
}

function 参考图地址(原文: string, 工作目录: string): string {
  const 文本 = 原文.trim()
  if (!文本) return ''
  if (/^https?:\/\//i.test(文本)) return 文本
  const 候选 = path.resolve(工作目录, 文本)
  if (!fs.existsSync(候选)) throw new Error(`参考图不存在：${文本}`)
  if (!fs.statSync(候选).isFile()) throw new Error(`参考图不是文件：${文本}`)
  const 大小 = fs.statSync(候选).size
  if (大小 > 20 * 1024 * 1024) throw new Error('参考图超过 20MB')
  const 后缀 = path.extname(候选).toLowerCase()
  const 类型: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif'
  }
  const mime = 类型[后缀]
  if (!mime) throw new Error('参考图只支持 PNG / JPG / WEBP / GIF')
  return `data:${mime};base64,${fs.readFileSync(候选).toString('base64')}`
}

function 读取任务状态(协议: 视频协议, 响应: Record<string, unknown>): 视频任务 {
  const 状态 = String(响应.status ?? 响应.state ?? '').toLowerCase()
  const 错误 =
    typeof 响应.error === 'string'
      ? 响应.error
      : 响应.error && typeof 响应.error === 'object'
        ? String((响应.error as { message?: string }).message ?? '')
        : ''
  const 内容 = 响应.content
  if (协议 === 'ark' && 内容 && typeof 内容 === 'object') {
    const 对象 = 内容 as Record<string, unknown>
    const 地址 = 对象.video_url ?? 对象.url
    if (typeof 地址 === 'string' && 地址) return { 状态: 'succeeded', 下载地址: 地址 }
  }
  const 直接地址 = 响应.video_url ?? 响应.url ?? 响应.output_url
  if (typeof 直接地址 === 'string' && 直接地址 && /^https?:\/\//i.test(直接地址)) {
    return { 状态: 状态 || 'succeeded', 下载地址: 直接地址 }
  }
  const 数据 = 响应.data
  if (Array.isArray(数据) && 数据.length > 0) {
    const 第一 = 数据[0] as Record<string, unknown>
    const 地址 = 第一.url ?? 第一.video_url
    if (typeof 地址 === 'string' && 地址) return { 状态: 'succeeded', 下载地址: 地址 }
  }
  return { 状态, 错误 }
}

function 是视频类型(类型: string): boolean {
  return /video\/|application\/octet-stream|application\/mp4|application\/x-matroska|application\/webm/.test(类型)
}

/** 用二进制响应直接落盘，兼容直接返回视频流的服务 */
async function 保存视频响应(响应: Response, 目录: string, 前缀: string, 提示词: string): Promise<string> {
  const 类型 = 响应.headers.get('content-type') || ''
  if (!是视频类型(类型)) throw new Error(`返回类型不是视频：${类型 || '未知'}`)
  const 缓冲 = Buffer.from(await 响应.arrayBuffer())
  if (缓冲.length === 0) throw new Error('视频响应为空')
  const 后缀 = /webm|matroska/.test(类型) ? '.webm' : '.mp4'
  const 文件 = path.join(目录, `${前缀}-${安全文件名(提示词)}${后缀}`)
  fs.writeFileSync(文件, 缓冲)
  return 文件
}

/**
 * 视频生成：支持 OpenAI `/videos` 与火山方舟 `/contents/generations/tasks` 两种协议。
 * 只做真实请求与真实落盘；未配置端点/模型时明确失败，不伪造成功。
 */
export async function 文生视频工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 提示词 = 取文本(参数, 'prompt', true).trim()
  if (!提示词) return { ok: false, content: '❌ 画面描述（prompt）不能为空' }

  const 协议: 视频协议 = ctx.设置.视频协议 === 'openai' ? 'openai' : 'ark'
  const 端点 = ctx.设置.视频端点.trim()
  const 模型 = ctx.设置.视频模型.trim()
  if (!端点 || !模型) {
    return {
      ok: false,
      content:
        '⛔ 视频生成尚未配置。请在 设置 → 云模型 → 图像与视频生成 填写「视频端点」「视频模型」，有 Key 时再填「接口 Key」。\n' +
        '支持两种协议：OpenAI `/videos`（Sora 等）与火山方舟 `/contents/generations/tasks`（Seedance 等）。未配置前不会发起任何请求。'
    }
  }

  let 关键 = ''
  const 头: Record<string, string> = {}
  if (ctx.设置.视频ApiKey.trim()) 头.Authorization = `Bearer ${ctx.设置.视频ApiKey.trim()}`

  const 尺寸 = 取文本(参数, 'size').trim() || ctx.设置.视频尺寸.trim() || '1280x720'
  const 秒数 = Math.max(1, Math.min(30, Math.floor(取数字(参数, 'seconds', ctx.设置.视频秒数))))

  let 参考图 = ''
  try {
    参考图 = 参考图地址(取文本(参数, 'image').trim(), ctx.工作目录)
  } catch (错误) {
    return { ok: false, content: `❌ 参考图不可用：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }

  let 创建地址 = ''
  let 查询基础 = ''
  if (协议 === 'openai') {
    创建地址 = /\/videos$/i.test(端点) ? 端点 : `${端点}/videos`
    查询基础 = 创建地址
  } else {
    创建地址 = /\/contents\/generations\/tasks$/i.test(端点) ? 端点 : `${端点}/contents/generations/tasks`
    查询基础 = 创建地址
  }

  let 创建响应: Response
  try {
    if (协议 === 'openai') {
      const 表单 = new FormData()
      表单.append('model', 模型)
      表单.append('prompt', 提示词)
      表单.append('size', 尺寸)
      表单.append('seconds', String(秒数))
      if (参考图) {
        if (/^https?:\/\//i.test(参考图)) {
          表单.append('input_reference_url', 参考图)
        } else {
          const 逗号 = 参考图.indexOf(',')
          const 头段 = 参考图.slice(5, 逗号)
          const mime = 头段.split(';')[0] || 'image/png'
          const 缓冲 = Buffer.from(参考图.slice(逗号 + 1), 'base64')
          表单.append('input_reference', new Blob([new Uint8Array(缓冲)], { type: mime }), 'reference.png')
        }
      }
      创建响应 = await fetch(创建地址, {
        method: 'POST',
        headers: 头,
        body: 表单,
        signal: AbortSignal.timeout(120_000)
      })
    } else {
      const 内容: Array<Record<string, unknown>> = [{ type: 'text', text: 提示词 }]
      if (参考图) 内容.push({ type: 'image_url', image_url: { url: 参考图 } })
      const 体: Record<string, unknown> = {
        model: 模型,
        content: 内容,
        ratio: 画幅比例(尺寸),
        duration: 秒数
      }
      创建响应 = await fetch(创建地址, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...头 },
        body: JSON.stringify(体),
        signal: AbortSignal.timeout(120_000)
      })
    }
  } catch (错误) {
    return { ok: false, content: `❌ 视频生成请求失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }

  const 类型 = 创建响应.headers.get('content-type') || ''
  if (创建响应.ok && 是视频类型(类型)) {
    const 目录 = path.join(ctx.工作目录, '生成视频')
    fs.mkdirSync(目录, { recursive: true })
    try {
      const 文件 = await 保存视频响应(创建响应, 目录, 时间戳(), 提示词)
      return { ok: true, content: `✅ 视频已生成（${秒数} 秒，${尺寸}），保存到：\n${文件}\n\n画面描述：${提示词}` }
    } catch (错误) {
      return { ok: false, content: `❌ 视频保存失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }
  }

  const 创建文本 = await 创建响应.text()
  if (!创建响应.ok) return { ok: false, content: `❌ 视频接口返回 ${创建响应.status}：${取错误文本(创建文本)}` }

  let 创建数据: Record<string, unknown>
  try {
    创建数据 = JSON.parse(创建文本) as Record<string, unknown>
  } catch {
    return { ok: false, content: `❌ 视频接口返回不是合法 JSON：${创建文本.slice(0, 300)}` }
  }

  const 任务号 = String(创建数据.id ?? 创建数据.task_id ?? 创建数据.taskId ?? '').trim()
  if (!任务号) {
    const 状态 = 读取任务状态(协议, 创建数据)
    if (状态.下载地址) {
      const 目录 = path.join(ctx.工作目录, '生成视频')
      fs.mkdirSync(目录, { recursive: true })
      return await 下载并保存(状态.下载地址, 目录, 提示词, 秒数, 尺寸, 协议, 头)
    }
    return { ok: false, content: `❌ 视频接口没有返回任务号：${创建文本.slice(0, 300)}` }
  }

  关键 = `${查询基础}/${任务号}`
  const 截止 = Date.now() + Math.max(1, ctx.设置.视频等待分钟) * 60_000
  let 最后状态 = 'queued'
  let 最后错误 = ''
  while (Date.now() < 截止) {
    await new Promise((完成) => setTimeout(完成, 5000))
    let 查询响应: Response
    try {
      查询响应 = await fetch(关键, { headers: 头, signal: AbortSignal.timeout(60_000) })
    } catch (错误) {
      最后错误 = 错误 instanceof Error ? 错误.message : String(错误)
      continue
    }
    const 文本 = await 查询响应.text()
    if (!查询响应.ok) {
      最后错误 = `查询返回 ${查询响应.status}：${取错误文本(文本)}`
      continue
    }
    let 数据: Record<string, unknown>
    try {
      数据 = JSON.parse(文本) as Record<string, unknown>
    } catch {
      return { ok: false, content: `❌ 视频任务查询返回不是合法 JSON：${文本.slice(0, 300)}` }
    }
    const 状态 = 读取任务状态(协议, 数据)
    最后状态 = 状态.状态 || 最后状态
    if (状态.错误) 最后错误 = 状态.错误
    if (状态.下载地址) {
      const 目录 = path.join(ctx.工作目录, '生成视频')
      fs.mkdirSync(目录, { recursive: true })
      return await 下载并保存(状态.下载地址, 目录, 提示词, 秒数, 尺寸, 协议, 头)
    }
    if (协议 === 'openai' && ['completed', 'succeeded', 'success'].includes(最后状态)) {
      let 内容响应: Response
      try {
        内容响应 = await fetch(`${关键}/content`, { headers: 头, signal: AbortSignal.timeout(300_000) })
      } catch (错误) {
        return { ok: false, content: `❌ 视频内容下载失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
      }
      if (!内容响应.ok) {
        const 文本 = await 内容响应.text()
        return { ok: false, content: `❌ 视频内容返回 ${内容响应.status}：${文本.slice(0, 300)}` }
      }
      const 目录 = path.join(ctx.工作目录, '生成视频')
      fs.mkdirSync(目录, { recursive: true })
      try {
        const 文件 = await 保存视频响应(内容响应, 目录, 时间戳(), 提示词)
        return { ok: true, content: `✅ 视频已生成（${秒数} 秒，${尺寸}），保存到：\n${文件}\n\n画面描述：${提示词}` }
      } catch (错误) {
        return { ok: false, content: `❌ 视频保存失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
      }
    }
    if (['failed', 'failure', 'error', 'cancelled', 'canceled'].includes(最后状态)) {
      return { ok: false, content: `❌ 视频任务失败（${最后状态}）${最后错误 ? `：${最后错误}` : ''}` }
    }
  }

  return {
    ok: false,
    content: `⏳ 视频任务在 ${ctx.设置.视频等待分钟} 分钟内未完成，当前状态：${最后状态}${最后错误 ? `\n最后错误：${最后错误}` : ''}\n任务号：${任务号}`
  }
}

async function 下载并保存(
  地址: string,
  目录: string,
  提示词: string,
  秒数: number,
  尺寸: string,
  协议: 视频协议,
  头: Record<string, string>
): Promise<工具结果> {
  let 响应: Response
  try {
    响应 = await fetch(地址, {
      headers: 协议 === 'ark' ? 头 : {},
      signal: AbortSignal.timeout(300_000)
    })
  } catch (错误) {
    return { ok: false, content: `❌ 视频下载失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
  if (!响应.ok) {
    const 文本 = await 响应.text()
    return { ok: false, content: `❌ 视频下载返回 ${响应.status}：${文本.slice(0, 300)}` }
  }
  try {
    const 文件 = await 保存视频响应(响应, 目录, 时间戳(), 提示词)
    return { ok: true, content: `✅ 视频已生成（${秒数} 秒，${尺寸}），保存到：\n${文件}\n\n画面描述：${提示词}` }
  } catch (错误) {
    return { ok: false, content: `❌ 视频保存失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

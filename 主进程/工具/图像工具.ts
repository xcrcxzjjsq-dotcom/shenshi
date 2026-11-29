import fs from 'node:fs'
import path from 'node:path'
import type { 工具上下文, 工具结果 } from './类型'
import { 取文本, 取数字 } from './类型'

/** 文件名安全化：去掉 Windows 非法字符 */
function 安全文件名(原文: string): string {
  const 干净 = 原文
    .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
  return 干净 || '生成图片'
}

/**
 * OpenAI 兼容文生图：POST {端点}/images/generations
 * 未配置端点或模型时返回明确的不可用提示，不硬调用。
 */
export async function 文生图工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 提示词 = 取文本(参数, 'prompt', true).trim()
  if (!提示词) return { ok: false, content: '❌ 画面描述（prompt）不能为空' }

  const 端点 = ctx.设置.图像端点.trim()
  const 模型 = ctx.设置.图像模型.trim()
  if (!端点 || !模型) {
    return {
      ok: false,
      content:
        '⛔ 文生图尚未配置。请在 设置 → 联网与数据 → 联网与搜索 → 文生图 填写「图像端点」「图像模型」，有 Key 时再填「图像ApiKey」。\n' +
        '兼容 OpenAI images 接口，例如端点 https://ark.cn-beijing.volces.com/api/v3、模型 doubao-seedream-4-0。'
    }
  }

  const 尺寸 = 取文本(参数, 'size').trim() || ctx.设置.图像尺寸.trim() || '1024x1024'
  const 数量 = Math.min(4, Math.max(1, Math.floor(取数字(参数, 'n', 1))))
  const 鉴权 = ctx.设置.图像ApiKey.trim()

  const 头: Record<string, string> = { 'Content-Type': 'application/json' }
  if (鉴权) 头.Authorization = `Bearer ${鉴权}`

  let 响应: Response
  try {
    响应 = await fetch(`${端点}/images/generations`, {
      method: 'POST',
      headers: 头,
      body: JSON.stringify({ model: 模型, prompt: 提示词, size: 尺寸, n: 数量 }),
      signal: AbortSignal.timeout(120_000)
    })
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : String(错误)
    return { ok: false, content: `❌ 文生图请求失败：${信息}` }
  }

  const 文本 = await 响应.text()
  if (!响应.ok) {
    let 错误信息 = 文本.slice(0, 500)
    try {
      const 解析 = JSON.parse(文本) as { error?: { message?: string } }
      if (解析.error?.message) 错误信息 = 解析.error.message
    } catch {
      // 保留原始文本
    }
    return { ok: false, content: `❌ 文生图接口返回 ${响应.status}：${错误信息}` }
  }

  let 数据: Array<{ url?: string; b64_json?: string }>
  try {
    const 解析 = JSON.parse(文本) as { data?: Array<{ url?: string; b64_json?: string }> }
    数据 = Array.isArray(解析.data) ? 解析.data : []
  } catch {
    return { ok: false, content: `❌ 文生图返回不是合法 JSON：${文本.slice(0, 300)}` }
  }
  if (数据.length === 0) return { ok: false, content: '❌ 文生图接口没有返回图片' }

  const 输出目录 = path.join(ctx.工作目录, '生成图片')
  fs.mkdirSync(输出目录, { recursive: true })
  const 时间戳 = new Date()
  const 戳 = `${时间戳.getFullYear()}${String(时间戳.getMonth() + 1).padStart(2, '0')}${String(时间戳.getDate()).padStart(2, '0')}-${String(时间戳.getHours()).padStart(2, '0')}${String(时间戳.getMinutes()).padStart(2, '0')}${String(时间戳.getSeconds()).padStart(2, '0')}`
  const 名 = 安全文件名(提示词)

  const 已存: string[] = []
  for (const [序号, 项] of 数据.entries()) {
    const 后缀 = 数据.length > 1 ? `-${序号 + 1}` : ''
    const 文件 = path.join(输出目录, `${戳}${后缀}-${名}.png`)
    try {
      if (项.b64_json) {
        fs.writeFileSync(文件, Buffer.from(项.b64_json, 'base64'))
      } else if (项.url) {
        const 图 = await fetch(项.url, { signal: AbortSignal.timeout(120_000) })
        if (!图.ok) throw new Error(`图片下载返回 ${图.status}`)
        const 缓冲 = Buffer.from(await 图.arrayBuffer())
        fs.writeFileSync(文件, 缓冲)
      } else {
        continue
      }
      已存.push(文件)
    } catch (错误) {
      const 信息 = 错误 instanceof Error ? 错误.message : String(错误)
      return { ok: false, content: `❌ 第 ${序号 + 1} 张图片保存失败：${信息}` }
    }
  }

  if (已存.length === 0) return { ok: false, content: '❌ 返回项里既没有 url 也没有 b64_json，无法保存' }
  return {
    ok: true,
    content: `✅ 已生成 ${已存.length} 张图片（${尺寸}），保存到：\n${已存.join('\n')}\n\n画面描述：${提示词}`
  }
}

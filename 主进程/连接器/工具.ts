import {
  列出连接器,
  读取连接器条目,
  发送连接器邮件,
  创建连接器日历事件,
  同步连接器,
  搜索连接器条目
} from './服务'
import {
  选择启用连接器,
  是邮箱地址,
  解析时间范围,
  解析事件起止,
  取日程上限,
  筛选日程,
  格式化日程,
  校验邮件正文
} from './邮件日历规则'
import type { 工具结果 } from '../工具/类型'

export { 搜索连接器条目 }

function 取文本(参数: Record<string, unknown>, 键: string, 必填 = false): string {
  const 值 = 参数[键]
  if (值 === undefined || 值 === null) {
    if (必填) throw new Error(`缺少参数：${键}`)
    return ''
  }
  return String(值)
}

function 取数字(参数: Record<string, unknown>, 键: string, 默认值: number): number {
  const 值 = Number(参数[键])
  return Number.isFinite(值) ? 值 : 默认值
}

function 取布尔(参数: Record<string, unknown>, 键: string, 默认值 = false): boolean {
  const 值 = 参数[键]
  if (typeof 值 === 'boolean') return 值
  if (值 === 'true' || 值 === '1') return true
  if (值 === 'false' || 值 === '0') return false
  return 默认值
}

function 秒数(毫秒: number): string {
  return `${(Math.max(0, 毫秒) / 1000).toFixed(1)} 秒`
}

function 时间文案(时间: number | undefined): string {
  return 时间 ? new Date(时间).toLocaleString('zh-CN', { hour12: false }) : '不限'
}

function 邮件字段(参数: Record<string, unknown>): { 收件人: string; 主题: string; 正文: string } {
  const 收件人 = 取文本(参数, 'to', true).trim()
  if (!是邮箱地址(收件人)) throw new Error('收件人邮箱格式不正确')
  const 主题 = 取文本(参数, 'subject', true).replace(/[\r\n]+/g, ' ').trim()
  if (!主题) throw new Error('邮件主题不能为空')
  return { 收件人, 主题, 正文: 校验邮件正文(取文本(参数, 'body', false)) }
}

export function 起草邮件工具(参数: Record<string, unknown>): 工具结果 {
  try {
    const { 收件人, 主题, 正文 } = 邮件字段(参数)
    const 指定 = 取文本(参数, 'connector').trim()
    let 发件人 = ''
    let 连接器名称 = ''
    try {
      const 连接器 = 选择启用连接器(列出连接器(), 'SMTP', 指定)
      发件人 = String(连接器.用户名 || '').trim()
      连接器名称 = 连接器.名称
    } catch (错误) {
      // 起草不需要真的连上邮箱；没有可用连接器时仍然给出正文，只把发件人留空
      if (指定) throw 错误
    }
    const 头 = [
      '草稿（未发送）',
      连接器名称 ? `连接器：${连接器名称}` : '',
      发件人 ? `发件人：${发件人}` : '',
      `收件人：${收件人}`,
      `主题：${主题}`
    ].filter(Boolean)
    return {
      ok: true,
      content: `${头.join('\n')}\n\n${正文 || '（正文为空）'}`
    }
  } catch (错误) {
    return { ok: false, content: `❌ 起草失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

export async function 发送邮件工具(参数: Record<string, unknown>): Promise<工具结果> {
  try {
    const { 收件人, 主题, 正文 } = 邮件字段(参数)
    const 连接器 = 选择启用连接器(列出连接器(), 'SMTP', 取文本(参数, 'connector').trim())
    const 结果 = await 发送连接器邮件(连接器.id, { 收件人, 主题, 正文 })
    if (!结果.ok) return { ok: false, content: `❌ ${结果.message}` }
    return {
      ok: true,
      content: `✅ 已通过「${连接器.名称}」发送给 ${收件人}（${秒数(结果.耗时ms)}）\n主题：${主题}`
    }
  } catch (错误) {
    return { ok: false, content: `❌ 发送失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

export async function 列出日程工具(参数: Record<string, unknown>): Promise<工具结果> {
  try {
    const 连接器 = 选择启用连接器(列出连接器(), 'CalDAV', 取文本(参数, 'connector').trim())
    const 范围 = 解析时间范围(取文本(参数, 'from'), 取文本(参数, 'to'))
    const 上限 = 取日程上限(取数字(参数, 'limit', 20))
    const 刷新 = 取布尔(参数, 'refresh', true)
    let 刷新提示 = ''
    if (刷新) {
      try {
        const 同步 = await 同步连接器(连接器.id)
        if (!同步.ok) {
          const 已有 = 读取连接器条目(连接器.id)
          if (已有.length === 0) return { ok: false, content: `❌ ${同步.message}` }
          刷新提示 = `⚠️ ${同步.message}；以下为上次同步结果。\n\n`
        }
      } catch (错误) {
        const 已有 = 读取连接器条目(连接器.id)
        if (已有.length === 0) throw 错误
        刷新提示 = `⚠️ 刷新失败：${错误 instanceof Error ? 错误.message : String(错误)}；以下为上次同步结果。\n\n`
      }
    }
    const 全部 = 读取连接器条目(连接器.id)
    const 事件 = 筛选日程(全部, 范围, 上限)
    const 范围文案 = `${时间文案(范围.起)} 至 ${时间文案(范围.止)}`
    if (事件.length === 0) {
      return {
        ok: true,
        content: `${刷新提示}日历「${连接器.名称}」在 ${范围文案} 没有日程；已同步条目 ${全部.length} 条。`
      }
    }
    const 正文 = 事件.map((项) => 格式化日程(项, 连接器.名称)).join('\n\n')
    return {
      ok: true,
      content: `${刷新提示}日历「${连接器.名称}」在 ${范围文案} 有 ${事件.length} 项日程：\n\n${正文}`
    }
  } catch (错误) {
    return { ok: false, content: `❌ 读取日程失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

export async function 创建日程工具(参数: Record<string, unknown>): Promise<工具结果> {
  try {
    const 连接器 = 选择启用连接器(列出连接器(), 'CalDAV', 取文本(参数, 'connector').trim())
    const 标题 = 取文本(参数, 'title', true).replace(/[\r\n]+/g, ' ').trim()
    if (!标题) throw new Error('事件标题不能为空')
    const { 开始, 结束 } = 解析事件起止(取文本(参数, 'start', true), 取文本(参数, 'end'))
    const 结果 = await 创建连接器日历事件(连接器.id, {
      标题,
      开始: new Date(开始).toISOString(),
      结束: new Date(结束).toISOString(),
      地点: 取文本(参数, 'location').trim() || undefined,
      说明: 取文本(参数, 'description').trim() || undefined
    })
    if (!结果.ok) return { ok: false, content: `❌ ${结果.message}` }
    return {
      ok: true,
      content: `✅ 已通过「${连接器.名称}」创建日程「${标题}」\n${时间文案(开始)} 至 ${时间文案(结束)}${结果.地址 ? `\n${结果.地址}` : ''}`
    }
  } catch (错误) {
    return { ok: false, content: `❌ 创建日程失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

import type { 上下文收据段 } from '../../共享/认知'
import type { 消息负载 } from './客户端'
import { 估算文本token } from './上下文裁剪'
import { 拆分提示段 } from './提示词'

type 阶段 = '历史' | '本轮'
type 累计段 = {
  名称: string
  字符数: number
  估算token: number
  截断: boolean
  来源: string
  次数: number
}

function 内容文本(内容: 消息负载['content']): string {
  if (typeof 内容 === 'string') return 内容
  if (!Array.isArray(内容)) return ''
  return 内容
    .filter((段): 段 is { type: 'text'; text: string } => 段.type === 'text')
    .map((段) => 段.text)
    .join('\n')
}

function 图片数(内容: 消息负载['content']): number {
  return Array.isArray(内容) ? 内容.filter((段) => 段.type === 'image_url').length : 0
}

function 有截断标记(文本: string): boolean {
  return /（上下文超出预算，已截断）|（上下文预算不足，内容已截断）/.test(文本)
}

/**
 * 把真正发给模型的负载拆成可审计段。
 *
 * 系统提示按现有章节拆分；历史/本轮消息按角色聚合；工具调用参数与工具结果按工具名聚合。
 * 统计的是本次模型调用看到的负载，而不是另做一次查询；旧收据没有消息段时保持可读。
 */
export function 拆分上下文段(负载: 消息负载[], 系统提示: string): 上下文收据段[] {
  const 系统段 = 拆分提示段(系统提示)
  const 最后用户 = 负载.map((项) => 项.role).lastIndexOf('user')
  const 调用名 = new Map<string, string>()
  for (const 项 of 负载) {
    for (const 调用 of 项.tool_calls ?? []) 调用名.set(调用.id, 调用.function.name)
  }

  const 累计 = new Map<string, 累计段>()
  const 加入 = (
    键: string,
    名称: string,
    字符数: number,
    估算token: number,
    截断: boolean,
    来源: string
  ): void => {
    const 已有 = 累计.get(键)
    if (已有) {
      已有.字符数 += Math.max(0, 字符数)
      已有.估算token += Math.max(0, 估算token)
      已有.截断 = 已有.截断 || 截断
      已有.次数 += 1
      return
    }
    累计.set(键, {
      名称,
      字符数: Math.max(0, 字符数),
      估算token: Math.max(0, 估算token),
      截断,
      来源,
      次数: 1
    })
  }

  for (let 序 = 1; 序 < 负载.length; 序 += 1) {
    const 消息 = 负载[序]
    if (!消息 || 消息.role === 'system') continue
    const 阶段: 阶段 = 最后用户 >= 0 && 序 < 最后用户 ? '历史' : '本轮'
    const 文本 = 内容文本(消息.content)

    if (消息.role === 'user') {
      const 图 = 图片数(消息.content)
      加入(
        `${阶段}|用户`,
        `${阶段} · 用户消息${图 ? ` · ${图} 张图` : ''}`,
        文本.length,
        估算文本token(文本) + (图 ? 图 * 1200 : 0) + 4,
        有截断标记(文本),
        阶段
      )
      continue
    }

    if (消息.role === 'assistant') {
      if (文本.trim()) {
        加入(`${阶段}|助手`, `${阶段} · 助手内容`, 文本.length, 估算文本token(文本), 有截断标记(文本), 阶段)
      }
      for (const 调用 of 消息.tool_calls ?? []) {
        const 参数 = String(调用.function.arguments || '')
        const 名 = String(调用.function.name || '工具')
        加入(
          `${阶段}|工具调用|${名}`,
          `${阶段} · 工具调用 · ${名}`,
          名.length + 参数.length,
          估算文本token(`${名}\n${参数}`) + 4,
          有截断标记(参数),
          '工具调用'
        )
      }
      continue
    }

    if (消息.role === 'tool') {
      const 名 = 消息.name || 调用名.get(消息.tool_call_id || '') || '工具'
      加入(
        `${阶段}|工具结果|${名}`,
        `${阶段} · 工具结果 · ${名}`,
        文本.length,
        估算文本token(文本) + 4,
        有截断标记(文本),
        '工具结果'
      )
    }
  }

  const 消息段 = [...累计.values()].map((项) => ({
    名称: 项.次数 > 1 ? `${项.名称} ×${项.次数}` : 项.名称,
    字符数: 项.字符数,
    估算token: 项.估算token,
    截断: 项.截断,
    来源: 项.来源
  }))
  return [...系统段, ...消息段]
}

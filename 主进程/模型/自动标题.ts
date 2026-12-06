import { 取能力, 取能力模块 } from '../内核/能力'
import { 一次性对话 } from './客户端'


import { 广播, 频道 } from '../基础/事件总线'

const 消息仓库 = 取能力模块<typeof import('../数据层/消息仓库')>('数据层.消息仓库', '模型')
const { 最后用户消息 } = 消息仓库
const 会话仓库 = 取能力模块<typeof import('../数据层/会话仓库')>('数据层.会话仓库', '模型')
const { 触碰会话 } = 会话仓库

// 设置能力经内核派发，调用方 '模型'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '模型')

// 数据库能力经内核派发，调用方 '模型'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '模型')

/** 会话是否仍是「新对话 N」默认名；已被用户手动改名就不再自动覆盖 */
function 仍是默认名(会话id: string): boolean {
  const 行 = 获取数据库()
    .prepare('SELECT title FROM 会话表 WHERE id = ?')
    .get(会话id) as { title: string } | undefined
  return Boolean(行 && /^新对话\s*\d*$/.test(行.title))
}

/**
 * 首轮回答后异步生成短标题：仅当会话仍是默认名时才调用模型并改名，
 * 任何失败都静默，不影响正常对话。
 */
export async function 自动命名会话(会话id: string): Promise<void> {
  try {
    if (!仍是默认名(会话id)) return
    const 用户 = 最后用户消息(会话id)
    const 正文 = (用户?.content || '').trim()
    if (!正文) return

    const 设置 = 读取设置()
    const 回复 = await 一次性对话(
      设置,
      [
        {
          role: 'system',
          content: '你是会话标题生成器。只输出一个不超过12个字的中文短标题概括用户问题，不要标点、引号、序号或解释。'
        },
        { role: 'user', content: 正文.slice(0, 500) }
      ],
      { 直连: true, 记录用量: false, temperature: 0, maxTokens: 24, 用途: '标题' }
    )
    const 标题 = 回复
      .trim()
      .replace(/[\s\r\n"'“”‘’。！？!?.，,、：:；;]/g, '')
      .slice(0, 12)
    if (标题) {
      触碰会话(会话id, 标题)
      广播(频道.会话更新, { conversationId: 会话id })
    }
  } catch {
    // 标题生成失败不影响对话本身，保持默认名即可
  }
}

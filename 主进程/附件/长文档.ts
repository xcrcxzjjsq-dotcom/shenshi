import type { 附件内容, 应用设置 } from '../../共享/类型'
import { 取能力模块 } from '../内核/能力'

const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '附件')
const { 一次性对话 } = 模型客户端

/** 超过这个字符数的附件会自动分块摘要，避免单轮请求超出上下文 */
const 摘要阈值 = 18000
const 每块字符 = 10000
const 最多块数 = 9

async function 摘要一段(设置: 应用设置, 文本: string, 序号: number, 总块数: number, 名称: string): Promise<string> {
  const 结果 = await 一次性对话(
    设置,
    [
      {
        role: 'system',
        content:
          '你是严谨的文档摘要助手。只根据给定原文提炼，不得添加原文没有的信息。保留关键事实、数字、时间、人名、结论和结构，省略重复与客套。用中文输出，不超过 900 字。'
      },
      {
        role: 'user',
        content: `文件「${名称}」的第 ${序号}/${总块数} 段原文如下：\n\n${文本}`
      }
    ],
    { temperature: 0.1, maxTokens: 1600 }
  )
  return 结果.trim()
}

/**
 * 长文档自动摘要：把超长附件分块交给模型提炼，再合并成一份摘要附件。
 * 摘要失败时退回原文截断，绝不阻断本轮对话。
 */
export async function 压缩长附件(设置: 应用设置, 附件: 附件内容[]): Promise<附件内容[]> {
  const 结果: 附件内容[] = []
  for (const 项 of 附件) {
    if (项.图片数据 || 项.content.length <= 摘要阈值) {
      结果.push(项)
      continue
    }

    const 块: string[] = []
    for (let 起 = 0; 起 < 项.content.length && 块.length < 最多块数; 起 += 每块字符) {
      块.push(项.content.slice(起, 起 + 每块字符))
    }
    const 原文长度 = 项.content.length
    const 摘要: string[] = []
    let 失败 = false
    for (let 序 = 0; 序 < 块.length; 序 += 1) {
      try {
        const 一段 = await 摘要一段(设置, 块[序], 序 + 1, 块.length, 项.name)
        if (一段) 摘要.push(一段)
      } catch {
        失败 = true
        break
      }
    }

    if (失败 || 摘要.length === 0) {
      结果.push({
        name: 项.name,
        size: 项.size,
        content: `${项.content.slice(0, 摘要阈值)}\n\n……（原文 ${原文长度} 字，自动摘要失败，已截断保留前 ${摘要阈值} 字）`
      })
      continue
    }

    let 合并 = 摘要.join('\n\n')
    if (合并.length > 摘要阈值) {
      try {
        合并 = await 摘要一段(设置, 合并, 1, 1, `${项.name}（各段摘要合并）`)
      } catch {
        // 合并失败就保留各段摘要
      }
    }

    const 覆盖说明 =
      块.length < Math.ceil(原文长度 / 每块字符)
        ? `（原文 ${原文长度} 字，超过 ${最多块数} 块上限，只摘要了前 ${块.length * 每块字符} 字）`
        : `（原文 ${原文长度} 字，已分 ${块.length} 段摘要）`
    const 头部 = `【长文档自动摘要】${项.name} ${覆盖说明}\n如需精确引用原文，请让用户提供相关片段。`
    结果.push({
      name: `${项.name}（摘要）`,
      size: 项.size,
      content: `${头部}\n\n${合并}`
    })
  }
  return 结果
}

/** 是否存在需要摘要的长附件（用于决定是否提示用户） */
export function 有长附件(附件: 附件内容[]): boolean {
  return 附件.some((项) => !项.图片数据 && 项.content.length > 摘要阈值)
}

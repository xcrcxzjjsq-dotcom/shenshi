/**
 * 知识库文档摘要：优先用当前对话模型生成，失败时保留导入时的抽取式摘要。
 *
 * 自动摘要只在新增或内容变化时执行；批量补齐只处理还没有模型摘要的文档。
 */
import { 取能力模块 } from '../内核/能力'
import type { 应用设置 } from '../../共享/类型'

// 摘要属于知识域：只通过能力边界调用模型与知识库仓库，避免把模型客户端耦合进数据层
const 模型 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '知识')
const 仓库 = 取能力模块<typeof import('../数据层/知识库仓库')>('数据层.知识库仓库', '知识')

const 摘要提示 = `你是文档摘要器。请用 120 到 180 个汉字概括下面这篇文档的主题、关键结论和适用场景。
要求：只输出摘要正文；不要 Markdown、不要标题、不要“这篇文档”之类的套话；不要编造文档里没有的信息。`

function 清理摘要(文本: string): string {
  return String(文本 || '')
    .replace(/^```[\s\S]*?\n|```$/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["“]|["”]$/g, '')
    .slice(0, 400)
}

/** 调当前模型生成单篇摘要；没有可用模型时抛错 */
export async function 模型摘要(
  设置: 应用设置,
  标题: string,
  正文: string
): Promise<string> {
  const 内容 = String(正文 || '').trim().slice(0, 16_000)
  if (!内容) throw new Error('文档没有可摘要的正文')
  const 输出 = await 模型.一次性对话(
    设置,
    [
      { role: 'system', content: 摘要提示 },
      { role: 'user', content: `文档标题：${标题}\n\n${内容}` }
    ],
    { temperature: 0.2, maxTokens: 320, 用途: '通用', 超时毫秒: 90_000, 允许思考: false, 记录用量: true }
  )
  const 摘要 = 清理摘要(输出)
  if (摘要.length < 20) throw new Error('模型返回的摘要过短')
  return 摘要
}

/** 构造索引时使用的自动摘要器；关闭自动摘要或没有模型时返回 null */
export function 构造自动摘要器(设置: 应用设置): ((标题: string, 正文: string) => Promise<string>) | null {
  if (!设置.知识摘要自动生成) return null
  return async (标题, 正文) => 模型摘要(设置, 标题, 正文)
}

/** 手动为单篇或全部缺失摘要的文档生成模型摘要 */
export async function 生成文档摘要(
  设置: 应用设置,
  标题?: string
): Promise<{ 更新: number; 失败: number; 说明: string }> {
  const 目标 = 标题
    ? 仓库.列文档().filter((项) => 项.title === 标题)
    : 仓库.列文档().filter((项) => 项.摘要来源 !== '模型')
  if (目标.length === 0) return { 更新: 0, 失败: 0, 说明: '没有需要生成摘要的文档' }
  let 更新 = 0
  let 失败 = 0
  let 最近错误 = ''
  for (const 文档 of 目标) {
    try {
      const 正文 = 仓库.读取文档正文(文档.title)
      if (!正文) throw new Error('文档正文为空')
      const 摘要 = await 模型摘要(设置, 文档.title, 正文.全文)
      仓库.更新文档摘要(文档.title, 摘要, '模型')
      更新 += 1
    } catch (错误) {
      失败 += 1
      最近错误 = 错误 instanceof Error ? 错误.message : String(错误)
    }
  }
  return {
    更新,
    失败,
    说明: 失败 === 0 ? `已生成 ${更新} 篇摘要` : `已生成 ${更新} 篇，${失败} 篇失败${最近错误 ? `：${最近错误}` : ''}`
  }
}

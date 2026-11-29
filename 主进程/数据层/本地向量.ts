/**
 * 纯本地字符 n-gram 稀疏向量相似度（不引外部 embedding、不建向量表）。
 *
 * 说明：在没有加载 bge 类本地 embedding 模型时，用字符二元组 + 英文词的稀疏特征做余弦相似，
 * 作为 FTS5 / 双字片段之外的本地兜底召回。它不是真语义向量，无法理解同义改写，
 * 只补充字面邻近度；将来接入本地 embedding GGUF 后可整体替换本模块。
 */

/** 提取文本特征：中文按字符二元组，英文/数字按词，归一为小写 */
function 特征(文本: string): Map<string, number> {
  const 映射 = new Map<string, number>()
  const 原文 = String(文本 || '').toLowerCase()
  // 英文/数字词
  const 英文词 = 原文.match(/[a-z0-9]+/g) ?? []
  for (const 词 of 英文词) 映射.set(词, (映射.get(词) || 0) + 1)
  // 中文及连续字符的二元组
  const 汉字串 = 原文.match(/[一-龥]+/g) ?? []
  for (const 串 of 汉字串) {
    for (let i = 0; i < 串.length - 1; i += 1) {
      const 双字 = 串.slice(i, i + 2)
      映射.set(双字, (映射.get(双字) || 0) + 1)
    }
    if (串.length === 1) 映射.set(串, (映射.get(串) || 0) + 1)
  }
  return 映射
}

function 模(向量: Map<string, number>): number {
  let 平方 = 0
  for (const 值 of 向量.values()) 平方 += 值 * 值
  return Math.sqrt(平方)
}

/** 两段文本的稀疏余弦相似度，返回 0..1；空文本返回 0 */
export function 文本相似度(提问: string, 目标: string): number {
  const a = 特征(提问)
  const b = 特征(目标)
  if (a.size === 0 || b.size === 0) return 0
  // 让小向量遍历，减少交集查找
  const [小, 大] = a.size <= b.size ? [a, b] : [b, a]
  let 点积 = 0
  for (const [键, 值] of 小) {
    const 另一 = 大.get(键)
    if (另一) 点积 += 值 * 另一
  }
  const 分母 = 模(a) * 模(b)
  return 分母 > 0 ? 点积 / 分母 : 0
}

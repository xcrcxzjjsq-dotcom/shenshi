/** 从模型回复中抽出 JSON 文本（兼容 ```json 代码块与前后废话） */
export function 抽取JSON文本(原文: string): string | null {
  if (!原文) return null
  const 去围栏 = 原文.replace(/```(?:json)?/gi, '```')
  const 段落 = 去围栏.split('```').filter((段) => 段.trim().startsWith('{'))
  const 候选 = 段落.length > 0 ? 段落[0] : 去围栏
  const 起点 = 候选.indexOf('{')
  const 终点 = 候选.lastIndexOf('}')
  if (起点 === -1 || 终点 <= 起点) return null
  return 候选.slice(起点, 终点 + 1)
}

/** 安全解析：失败返回 null，不抛异常 */
export function 尝试解析JSON<T>(原文: string): T | null {
  const 文本 = 抽取JSON文本(原文)
  if (!文本) return null
  try {
    return JSON.parse(文本) as T
  } catch {
    try {
      // 处理尾逗号等常见小瑕疵
      return JSON.parse(文本.replace(/,\s*([}\]])/g, '$1')) as T
    } catch {
      return null
    }
  }
}

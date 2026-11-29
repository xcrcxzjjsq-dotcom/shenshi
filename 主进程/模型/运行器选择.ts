import type { 模型运行器 } from '../../共享/类型'

export function 合法运行器值(值: unknown): 模型运行器 {
  if (值 === '内置GGUF' || 值 === 'openai') return 值
  // 旧数据里的 llama.cpp 本地条目统一迁移为内置 GGUF；外部工具改走 OpenAI 兼容通道。
  if (值 === 'llama.cpp') return '内置GGUF'
  return 'openai'
}

/**
 * 算出某条模型实际生效的运行器：
 * 有本地 GGUF 文件就一律内置运行；其余走 OpenAI 兼容接口（云端或外部工具）。
 */
export function 解析生效运行器(
  条目运行器: string | undefined,
  本地文件: string | undefined,
  _接口地址: string | undefined = ''
): 模型运行器 {
  if (String(本地文件 || '').trim()) return '内置GGUF'
  if (条目运行器 === 'openai' || 条目运行器 === 'llama.cpp') return 'openai'
  return 'openai'
}

/**
 * 流式断点续传的纯函数：只做地址拼接与回放去重，不依赖 Electron / 网络，
 * 方便在单元测试里锁定协议细节。
 */

/** 从 chat/completions 地址回退到网关会话续传地址 */
export function 网关续传地址(补全后的地址: string, 会话id: string): string {
  const 地址 = new URL(补全后的地址)
  地址.pathname = `${地址.pathname.replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '')}/xiaom/streams/${encodeURIComponent(会话id)}/resume`
  地址.search = '?from_seq=0'
  地址.hash = ''
  return 地址.toString()
}

/**
 * 网关 resume 从 seq=0 回放时，按已经显示给用户的字符数裁掉前缀。
 * 回放会整段重发，所以只取「回放累计长度超过已发长度」的那一段；
 * 旧回放长度用于避免同一段回放被重复计算。
 */
export function 续接回放(已发: string, 回放: string, 旧回放长度: number): string {
  const 起点 = Math.max(旧回放长度, 已发.length)
  return 回放.slice(起点)
}

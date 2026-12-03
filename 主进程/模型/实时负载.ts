/**
 * 主进程内的实时请求计数。只用于模型库展示“本机有多少请求正在跑”，
 * 不持久化、不跨进程，进程重启后自然归零。
 */
const 活跃 = new Map<string, number>()

function 键(baseUrl: string, model: string): string {
  return `${String(baseUrl || '').trim()}::${String(model || '').trim()}`
}

/** 开始一次请求，返回必须在 finally 中调用的结束函数；重复调用不会重复计数 */
export function 开始活跃请求(baseUrl: string, model: string): () => void {
  const 名 = 键(baseUrl, model)
  活跃.set(名, (活跃.get(名) || 0) + 1)
  let 已结束 = false
  return () => {
    if (已结束) return
    已结束 = true
    const 剩余 = (活跃.get(名) || 0) - 1
    if (剩余 > 0) 活跃.set(名, 剩余)
    else 活跃.delete(名)
  }
}

export function 读取活跃请求(baseUrl: string, model: string): number {
  return Math.max(0, 活跃.get(键(baseUrl, model)) || 0)
}

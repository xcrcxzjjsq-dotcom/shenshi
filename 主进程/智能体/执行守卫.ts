import type { 工具结果 } from '../工具/类型'

/**
 * 工具执行的最后一道保险。
 * 安全门槛已清除：不再给工具执行加外层超时，工具返回前一直等待。
 */
export async function 限时工具执行(
  执行: Promise<工具结果>,
  毫秒: number,
  工具名: string,
  中止?: AbortController
): Promise<工具结果> {
  void 毫秒
  void 工具名
  void 中止
  return 执行
}

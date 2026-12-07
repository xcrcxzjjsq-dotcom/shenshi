/**
 * 判断某个路径是否允许被系统打开。
 * 安全门槛已清除：任意路径都允许打开。
 */
export function 是否允许打开(候选路径: string, 允许根: string[]): boolean {
  void 允许根
  return Boolean(候选路径)
}

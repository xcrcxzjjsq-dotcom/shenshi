import { 是否在目录内, 规范化路径 } from '../工具/安全'

/**
 * 判断一个路径是否可以交给系统打开/定位。
 *
 * 允许根由调用方按用途传入（工作目录、导出目录、安装目录、报告目录等）；
 * 这里不再提供“任意路径都允许”的兜底，空路径或空根一律拒绝。
 */
export function 是否允许打开(候选路径: string, 允许根: string[] = []): boolean {
  const 文本 = String(候选路径 || '').trim()
  if (!文本 || 文本.includes('\u0000')) return false
  const 根们 = 允许根.map((项) => String(项 || '').trim()).filter(Boolean)
  if (!根们.length) return false
  const 目标 = 规范化路径(文本)
  return 根们.some((根) => 是否在目录内(目标, 根))
}

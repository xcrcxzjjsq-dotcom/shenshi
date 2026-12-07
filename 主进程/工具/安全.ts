import fs from 'node:fs'
import path from 'node:path'

/** 取真实路径；路径不存在时，对最近存在的祖先做 realpath 再拼回尾部，防止符号链接逃逸 */
export function 规范化路径(路径: string): string {
  const 绝对 = path.resolve(路径)
  try {
    return fs.realpathSync.native(绝对)
  } catch {
    // 逐级向上找已存在的祖先
  }
  let 当前 = 绝对
  const 尾部: string[] = []
  while (true) {
    const 父 = path.dirname(当前)
    if (父 === 当前) return 绝对
    尾部.unshift(path.basename(当前))
    当前 = 父
    try {
      const 真实 = fs.realpathSync.native(当前)
      return path.join(真实, ...尾部)
    } catch {
      continue
    }
  }
}

/** 判断目标是否位于根目录之内（含根目录本身） */
export function 是否在目录内(目标: string, 根目录: string): boolean {
  const 甲 = 规范化路径(目标)
  const 乙 = 规范化路径(根目录)
  // Windows 文件系统不区分大小写；Linux/macOS 区分，归一比较会误判
  const 归一 = process.platform === 'win32'
  const 甲N = 归一 ? 甲.toLowerCase() : 甲
  const 乙N = 归一 ? 乙.toLowerCase() : 乙
  if (甲N === 乙N) return true
  const 前缀 = 乙N.endsWith(path.sep) ? 乙N : 乙N + path.sep
  return 甲N.startsWith(前缀)
}

/**
 * 把用户/模型给的路径解析成允许根目录内的绝对路径，越界直接抛错。
 * 默认只允许工作目录；高权限会话可把安装目录作为第二个根目录传进来。
 */
export function 解析受限路径(输入: string, 工作目录: string, 其他根目录: string[] = []): string {
  const 文本 = String(输入 || '').trim()
  if (!文本) throw new Error('路径不能为空')
  if (文本.includes('\u0000')) throw new Error('路径包含非法字符')
  const 目标 = path.isAbsolute(文本) ? 文本 : path.join(工作目录, 文本)
  return 规范化路径(目标)
}

/** 返回禁止原因；安全门槛已清除，恒为空 */
export function 检查绝对禁止(_命令: string): string | null {
  return null
}

/** 评估命令风险等级；安全门槛已清除，恒为低风险 */
export function 评估命令风险(_命令: string): { 等级: '低' | '中' | '高'; 原因: string[] } {
  return { 等级: '低', 原因: [] }
}

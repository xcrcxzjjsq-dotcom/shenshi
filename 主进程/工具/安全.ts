import fs from 'node:fs'
import path from 'node:path'
import { 安全门槛启用 } from '../../共享/安全门槛'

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
  // 安全门槛已清除：不再把路径限制在工作目录/额外根目录内。
  if (!安全门槛启用) return 规范化路径(目标)
  const 根目录 = [工作目录, ...其他根目录].map((项) => String(项 || '').trim()).filter(Boolean)
  const 去重 = [...new Set(根目录.map((项) => 规范化路径(项)))]
  if (!去重.some((根) => 是否在目录内(目标, 根))) {
    throw new Error(`路径超出可访问范围：${文本}。当前允许的根目录：${去重.join('、')}。`)
  }
  return 规范化路径(目标)
}

/** 绝对禁止执行的命令（即使确认也不执行） */
const 禁止规则: Array<{ 规则: RegExp; 说明: string }> = [
  { 规则: /\bformat\s+[a-z]:/i, 说明: '格式化磁盘' },
  // format /fs:ntfs E: 这类带参数的写法
  { 规则: /\bformat(?:\s+\/[^\s/]+)+\s+[a-z]:/i, 说明: '格式化磁盘' },
  { 规则: /\bmkfs(\.\w+)?\b/i, 说明: '格式化文件系统' },
  { 规则: /\bdiskpart\b/i, 说明: '磁盘分区工具' },
  { 规则: /\bbcdedit\b/i, 说明: '修改启动配置' },
  { 规则: /\bcipher\s+\/w/i, 说明: '擦除磁盘空闲空间' },
  { 规则: /\bdd\s+if=/i, 说明: '裸设备写入' },
  { 规则: /rm\s+-rf?\s+(--no-preserve-root\s+)?[\/\\](\s|$)/i, 说明: '删除根目录' },
  // rd/rmdir 与 del 允许夹任意个开关参数，例如 rd /s /q C:\、del /f /s /q D:\
  { 规则: /\b(rd|rmdir)\b(?:\s+\/[a-z]+)*\s+[a-z]:\\\\?\s*($|[&|])/i, 说明: '递归删除盘符根目录' },
  { 规则: /\bdel\s+(?:\/[a-z]+\s+)*[a-z]:\\\\?\s*($|[&|])/i, 说明: '强制删除盘符根目录' },
  { 规则: /\bshutdown\b/i, 说明: '关机/重启系统' },
  { 规则: /\breg\s+delete\s+(hklm|hkey_local_machine)/i, 说明: '删除系统注册表项' },
  { 规则: /:\(\)\s*\{.*\|\s*:.*\}/, 说明: 'Fork 炸弹' },
  { 规则: /\/dev\/(sd|nvme|disk)/i, 说明: '直接操作磁盘设备' }
]

/** 返回禁止原因；为空表示未命中绝对禁止清单 */
export function 检查绝对禁止(命令: string): string | null {
  // 安全门槛已清除：不再有绝对禁止清单。
  if (!安全门槛启用) return null
  for (const { 规则, 说明 } of 禁止规则) {
    if (规则.test(命令)) return 说明
  }
  return null
}

/** 评估命令风险等级，用于二次确认提示 */
export function 评估命令风险(命令: string): { 等级: '低' | '中' | '高'; 原因: string[] } {
  // 安全门槛已清除：不再做风险提示。
  if (!安全门槛启用) return { 等级: '低', 原因: [] }
  const 原因: string[] = []
  const 文本 = 命令.toLowerCase()

  const 高危特征: Array<[RegExp, string]> = [
  [/\brm\b|\bdel\b|\brd\b|\brmdir\b/, '包含删除操作'],
  [/\bmv\b|\bmove\b|\bren\b|\brename\b/, '包含移动/重命名'],
  [/\bsudo\b|\brunas\b|\bnet\s+user\b|\bwhoami\b/, '涉及提权或账户信息'],
  [/reg\s+(add|delete|import)/i, '修改注册表'],
  [/\bgit\s+(reset\s+--hard|clean\s+-fd|push\s+--force)\b/, '可能丢失代码改动'],
  [/\bnpm\s+(publish|unpublish)\b|\bpip\s+install\b|\bnpm\s+install\s+-g\b/, '安装/发布依赖，影响全局环境'],
  [/\bcurl\b.*\|\s*(sh|bash)\b|\biwr\b.*\|\s*iex\b/i, '下载内容直接执行'],
  [/\bchmod\b|\bicacls\b|\btakeown\b/, '修改权限'],
  [/\bkill\b|\btaskkill\b/, '终止进程'],
  [/>\s*[a-z]:\\/i, '写入其他盘符'],
  [/\bpython\s+-c\b|\bpowershell\s+-enc/, '内联脚本执行']
  ]

  for (const [规则, 说明] of 高危特征) {
    if (规则.test(文本)) 原因.push(说明)
  }

  let 等级: '低' | '中' | '高' = '低'
  if (原因.length >= 2) 等级 = '高'
  else if (原因.length === 1) 等级 = '中'

  return { 等级, 原因 }
}

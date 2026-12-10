import fs from 'node:fs'
import path from 'node:path'

/**
 * 子进程环境变量最小白名单。
 *
 * 命令与 MCP 只需要 PATH、系统目录、临时目录和用户目录；API Key、令牌、
 * 代理口令等一律不继承，避免第三方脚本或 MCP 直接读走。
 */
const 允许键 = [
  'PATH',
  'PATHEXT',
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'TEMP',
  'TMP',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'LOCALAPPDATA',
  'APPDATA',
  'PROGRAMDATA',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'COMMONPROGRAMFILES',
  'USERNAME',
  'USERDOMAIN',
  'LANG',
  'LC_ALL',
  'TERM',
  'SHELL'
]

function 取实际键(环境: NodeJS.ProcessEnv, 键: string): string {
  return Object.keys(环境).find((项) => 项.toLowerCase() === 键.toLowerCase()) || 键
}

export function 最小命令环境(额外路径: string[] = [], 额外变量: Record<string, string> = {}): NodeJS.ProcessEnv {
  const 源 = process.env
  const 出: NodeJS.ProcessEnv = {}
  for (const 键 of 允许键) {
    const 实际 = 取实际键(源, 键)
    const 值 = 源[实际]
    if (值 !== undefined && 值 !== '') 出[实际] = 值
  }
  const 路径键 = 取实际键(出, 'PATH')
  const 分段 = String(出[路径键] || '')
    .split(path.delimiter)
    .filter(Boolean)
  const 额外 = 额外路径
    .map((项) => String(项 || '').trim())
    .filter((项) => 项 && fs.existsSync(项))
  for (const 项 of 额外) {
    if (!分段.some((已有) => 已有.toLowerCase() === 项.toLowerCase())) 分段.unshift(项)
  }
  if (分段.length) 出[路径键] = [...new Set(分段)].join(path.delimiter)
  for (const [键, 值] of Object.entries(额外变量 || {})) {
    if (值 !== undefined && 值 !== '') 出[键] = String(值)
  }
  return 出
}

/** Windows 下把 Git for Windows 常见安装目录补进 PATH，避免系统已装 Git 但 PATH 没配 */
export function 带Git的命令环境(): NodeJS.ProcessEnv {
  if (process.platform !== 'win32') return 最小命令环境()
  const 候选 = [
    path.join(String(process.env.ProgramFiles || ''), 'Git', 'cmd'),
    path.join(String(process.env.ProgramFiles || ''), 'Git', 'bin'),
    path.join(String(process.env['ProgramFiles(x86)'] || ''), 'Git', 'cmd'),
    path.join(String(process.env.LOCALAPPDATA || ''), 'Programs', 'Git', 'cmd')
  ]
  return 最小命令环境(候选)
}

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
 * 默认只允许工作目录；额外根目录由调用方按用途传入（安装目录只读、编码根等）。
 */
export function 解析受限路径(输入: string, 工作目录: string, 其他根目录: string[] = []): string {
  const 文本 = String(输入 || '').trim()
  if (!文本) throw new Error('路径不能为空')
  if (文本.includes('\u0000')) throw new Error('路径包含非法字符')
  const 根 = String(工作目录 || '').trim() || process.cwd()
  const 目标 = path.isAbsolute(文本) ? 文本 : path.join(根, 文本)
  const 真 = 规范化路径(目标)
  const 根们 = [根, ...其他根目录].map((项) => String(项 || '').trim()).filter(Boolean)
  if (!根们.some((项) => 是否在目录内(真, 项))) {
    throw new Error(`路径越界：${文本} 不在允许目录内（${根们.join('；')}）`)
  }
  return 真
}

const 绝对禁止规则: Array<{ 正则: RegExp; 原因: string }> = [
  // 只拦真正的格式化/分区命令；不能误伤 PowerShell 的 Format-List / Format-Table。
  { 正则: /(?<![-\w])format(?:\.com)?(?![-\w])/i, 原因: '格式化属于不可逆系统操作' },
  { 正则: /\b(diskpart|bcdedit)\b/i, 原因: '分区/启动配置属于不可逆系统操作' },
  { 正则: /\b(Format-Volume|Clear-Disk|Initialize-Disk|New-Partition|Remove-Partition|Set-Partition|Resize-Partition)\b/i, 原因: '格式化/分区/启动配置属于不可逆系统操作' },
  { 正则: /\b(vssadmin\s+delete|wbadmin\s+delete)\b/i, 原因: '删除系统备份/卷影副本属于不可逆操作' },
  { 正则: /\breg(\.exe)?\s+delete\s+(HKLM|HKEY_LOCAL_MACHINE)\b/i, 原因: '删除本机注册表项属于不可逆系统操作' },
  { 正则: /\b(shutdown|Restart-Computer|Stop-Computer)\b/i, 原因: '关机/重启会影响用户当前工作' },
  { 正则: /\b(rd|rmdir)\s+\/s\s+\/q\s+[a-z]:\\?\s*($|[&|])/i, 原因: '递归删除盘符根目录' },
  { 正则: /\bdel\s+\/[fsq]\s+[a-z]:\\?\s*($|[&|])/i, 原因: '强制删除盘符根目录' },
  { 正则: /\b(Remove-Item|rm)\b[^\n]{0,80}\b[a-z]:\\?\s*($|[;|])/i, 原因: '递归删除盘符根目录' },
  { 正则: /\b(cipher(\.exe)?\s+\/w|takeown\s+\/f\s+[a-z]:\\Windows|icacls\s+[a-z]:\\Windows)/i, 原因: '擦除/夺取系统目录权限属于不可逆系统操作' }
]

/** 返回硬拒绝原因；这是不可由用户放行的系统级破坏命令 */
export function 检查绝对禁止(命令: string): string | null {
  const 文本 = String(命令 || '')
  for (const 项 of 绝对禁止规则) if (项.正则.test(文本)) return 项.原因
  return null
}

const 高风险模式: Array<{ 正则: RegExp; 原因: string }> = [
  { 正则: /\b(curl|wget|Invoke-WebRequest|iwr)\b[^\n]{0,120}\|\s*(sh|bash|powershell|pwsh|iex|Invoke-Expression)/i, 原因: '从网络下载后直接执行' },
  { 正则: /\b(iex|Invoke-Expression)\b/i, 原因: '动态执行字符串代码' },
  { 正则: /\b(rm|Remove-Item|del|rd|rmdir)\b[^\n]{0,100}(-Recurse|\/s|\/q|--force)/i, 原因: '递归/强制删除' },
  { 正则: /\b(reg(\.exe)?\s+(add|delete)|New-ItemProperty|Set-ItemProperty)\b[^\n]{0,100}\bHK(LM|EY_LOCAL_MACHINE|CU|EY_CURRENT_USER)\b/i, 原因: '修改注册表' },
  { 正则: /\b(net\s+user|net\s+localgroup|New-LocalUser|Add-LocalGroupMember)\b/i, 原因: '修改本机账户/用户组' },
  { 正则: /\b(schtasks|Register-ScheduledTask|New-Service|sc(\.exe)?\s+create)\b/i, 原因: '创建计划任务/系统服务' },
  { 正则: /\b(git\s+push|npm\s+publish|pnpm\s+publish|yarn\s+publish)\b/i, 原因: '向外部仓库发布内容' },
  { 正则: />\s*[a-z]:\\(Windows|Program Files)/i, 原因: '写入系统目录' }
]

/** 评估命令风险等级；供规则门与确认框展示，不代替逐条确认 */
export function 评估命令风险(命令: string): { 等级: '低' | '中' | '高'; 原因: string[] } {
  const 文本 = String(命令 || '')
  const 原因: string[] = []
  for (const 项 of 高风险模式) if (项.正则.test(文本)) 原因.push(项.原因)
  const 硬 = 检查绝对禁止(文本)
  if (硬) return { 等级: '高', 原因: [硬] }
  return { 等级: 原因.length ? '高' : '低', 原因 }
}

/** 明确的写/改/删/启动词；即使藏在 PowerShell 子表达式里也不自动放行 */
const 只读命令禁词 =
  /(?:^|[^\w-])(?:Set-|New-|Remove-|Add-|Clear-|Start-|Stop-|Restart-|Register-|Unregister-|Enable-|Disable-|Invoke-|iex|Out-File|Set-Content|Add-Content|Remove-Item|Copy-Item|Move-Item|New-Item|mkdir|md|rmdir|del|erase|format(?:\.com)?(?![-\w])|Format-Volume|diskpart|shutdown|Restart-Computer|Stop-Computer)\b/i

const 只读首段 =
  /^(?:Get-(?:CimInstance|WmiObject|ComputerInfo|Process|Service|Volume|Disk|Partition|PhysicalDisk|NetAdapter|NetIPConfiguration|NetIPAddress|NetRoute|DnsClientServerAddress|Counter|EventLog|WinEvent|HotFix|TimeZone|Date|Culture|UICulture|Host|PSVersion|PSDrive|Command|Module|Help|Location|MpComputerStatus|BitLockerVolume|SmbShare)|Test-Path|Measure-Object|Resolve-Path|systeminfo\b|hostname\b|whoami\b|ipconfig\b|getmac\b|ver\b|wmic\b|dir\b|echo\b|Write-Output\b|Write-Host\b)/i

const 只读后续段 =
  /^(?:Select-|Where-|Sort-|Group-|Measure-|Format-(?:List|Table|Wide|Custom)|Out-String|ConvertTo-Json|ConvertFrom-Json|Write-Output|Write-Host)/i

/** 去掉 powershell/cmd 外壳，只检查真正的命令正文 */
function 命令正文(原文: string): string {
  let 文本 = String(原文 || '').trim()
  for (let 轮 = 0; 轮 < 3; 轮 += 1) {
    const 外壳 = 文本.match(/^(?:powershell(?:\.exe)?|pwsh)(?:\s+[^\s]+)*\s+-(?:command|c)\s+([\s\S]+)$/i)
    const cmd = 文本.match(/^cmd(?:\.exe)?\s+\/c\s+([\s\S]+)$/i)
    const 内层 = 外壳?.[1] || cmd?.[1]
    if (!内层) break
    文本 = 内层.trim().replace(/^['"]|['"]$/g, '').trim()
  }
  return 文本
}

/**
 * 只自动放行只读诊断命令：Get-* 系统信息、systeminfo、ipconfig 等。
 * 写文件、改注册表、删文件、启动程序、下载执行、重定向和未知命令一律返回 false，
 * 继续走“询问用户”或“硬拒绝”，不会因为本函数而降低原有安全边界。
 */
export function 是只读诊断命令(命令: string): boolean {
  const 文本 = 命令正文(命令)
  if (!文本 || /[>`]/.test(文本)) return false
  if (只读命令禁词.test(文本)) return false
  if (/\bipconfig\b[^\n]*\/(?:release|renew|flushdns|registerdns|setclassid)\b/i.test(文本)) return false
  if (/\bwmic\b/i.test(文本) && !/\bget\b/i.test(文本)) return false
  const 段们 = 文本
    .split(/\|\||&&|[|;]|(?<!\|)&/g)
    .map((项) => 项.trim())
    .filter(Boolean)
  if (!段们.length) return false
  return 段们.every((段, 序) => (序 === 0 ? 只读首段.test(段) : 只读后续段.test(段)))
}

/**
 * 只读系统配置查询：这些命令在 AppContainer 里访问 WMI/CIM 会被拒绝，
 * 由固定的 system_info 工具代执行，既保留只读事实，又不让模型反复失败重试。
 * 只匹配电脑配置类 WMI 类，不匹配进程、服务、网络、文件等其它只读查询。
 */
export function 是系统配置查询(命令: string): boolean {
  const 文本 = 命令正文(命令)
  if (!是只读诊断命令(文本)) return false
  if (/^\s*systeminfo\b/i.test(文本)) return true
  if (/^\s*Get-ComputerInfo\b/i.test(文本)) return true
  const 配置类 =
    /Win32_(?:ComputerSystem|Processor|PhysicalMemory|PhysicalMemoryArray|VideoController|DiskDrive|LogicalDisk|BIOS|BaseBoard|OperatingSystem|SystemEnclosure|SystemProductInformation)/i
  if (/\b(?:Get-CimInstance|Get-WmiObject)\b/i.test(文本) && 配置类.test(文本)) return true
  if (/\bwmic\b/i.test(文本) && /(?:computersystem|cpu|memorychip|videocontroller|diskdrive|logicaldisk|os|baseboard|bios)\b/i.test(文本)) {
    return true
  }
  return false
}

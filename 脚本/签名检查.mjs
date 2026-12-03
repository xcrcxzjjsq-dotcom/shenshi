#!/usr/bin/env node
/**
 * Authenticode 签名自检
 *
 * 发布包里的主程序 exe 与安装包 exe 必须是「已验证的有效签名」才算可发布。
 * 签名本身由 electron-builder 在打包时完成，证书来自环境变量：
 *   CSC_LINK          pfx 证书路径或 base64 数据
 *   CSC_KEY_PASSWORD  证书口令
 * 打包机配好这两个变量后，npm run dist 会自动签名；
 * 没配则产出未签名包，本脚本会明确报出来。
 *
 * 用法：
 *   node 脚本/签名检查.mjs                列出签名状态（未签名也只提示，退出码 0）
 *   XIAOM_REQUIRE_SIGNATURE=1 node 脚本/签名检查.mjs   未签名/签名无效即退出码 1（发布前置检查）
 */

import { readdirSync, statSync, existsSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const 根 = join(dirname(fileURLToPath(import.meta.url)), '..')
const 发布目录 = join(根, '发布包')
const 必须有效 = process.env.XIAOM_REQUIRE_SIGNATURE === '1'

if (!existsSync(发布目录)) {
  console.error('找不到 发布包 目录，请先执行 npm run dist')
  process.exit(2)
}

function 找可执行文件(目录, 深度 = 1) {
  const 结果 = []
  for (const 名 of readdirSync(目录)) {
    const 全 = join(目录, 名)
    const 状态 = statSync(全)
    if (状态.isDirectory()) {
      if (深度 > 0) 结果.push(...找可执行文件(全, 深度 - 1))
    } else if (名.endsWith('.exe')) {
      结果.push(全)
    }
  }
  return 结果
}

// 只查发布门面：安装包 exe 与 win-unpacked 下的主程序，不查 resources 里的第三方工具
const 目标 = []
for (const 名 of readdirSync(发布目录)) {
  const 全 = join(发布目录, 名)
  if (名.endsWith('.exe')) 目标.push(全)
  else if (名 === 'win-unpacked') {
    for (const 子 of readdirSync(全)) if (子.endsWith('.exe')) 目标.push(join(全, 子))
  }
}

if (目标.length === 0) {
  console.error('发布包里没有找到 exe，先执行 npm run dist')
  process.exit(2)
}

const 脚本 = [
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  '$r = @()',
  'foreach ($p in @(' + 目标.map((项) => `"${项.replace(/"/g, '""')}"`).join(',') + ')) {',
  '  try {',
  '    $s = Get-AuthenticodeSignature -LiteralPath $p',
  '    $r += [pscustomobject]@{ path = $p; status = [int]$s.Status; signer = if ($s.SignerCertificate) { $s.SignerCertificate.Subject } else { "" } }',
  '  } catch { $r += [pscustomobject]@{ path = $p; status = -1; signer = $_.Exception.Message } }',
  '}',
  '$r | ConvertTo-Json -Depth 3 -Compress',
].join('\n')

// 用系统自带 Windows PowerShell 5.1：Get-AuthenticodeSignature 属于 Microsoft.PowerShell.Security 模块，
// pwsh 7 在部分受限环境里加载不到该模块。
const 系统Powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const 子环境 = { ...process.env }
// 不能把当前 shell 的 PSModulePath 传进去：受限环境里它会指向一套 pwsh 模块路径，
// 导致系统 PowerShell 找不到 Microsoft.PowerShell.Security。
delete 子环境.PSModulePath
delete 子环境.POWERSHELL_DISTRIBUTION_CHANNEL

const 结果 = spawnSync(系统Powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 脚本], {
  encoding: 'utf8',
  windowsHide: true,
  env: 子环境,
})

if (结果.status !== 0) {
  console.error('调用 PowerShell 读取签名失败：' + (结果.stderr || '').trim())
  process.exit(2)
}

let 列表
try {
  列表 = JSON.parse(结果.stdout.trim())
} catch {
  console.error('签名结果解析失败：' + 结果.stdout.slice(0, 200))
  process.exit(2)
}
if (!Array.isArray(列表)) 列表 = [列表]

const 状态名 = { 0: '有效签名', 1: '签名状态未知（错误）', 2: '未签名', 3: '哈希不匹配（已被篡改）', 4: '证书不受信任', 5: '文件格式不支持验签' }

let 不合格 = 0
for (const 项 of 列表) {
  const 相对 = resolve(项.path).replace(根 + '\\', '')
  const 有效 = 项.status === 0
  if (!有效) 不合格 += 1
  console.log(`- ${相对}：${有效 ? '有效' : '未签名/无效'}（${状态名[项.status] ?? '读取失败：' + 项.signer}）${项.signer ? ' 签名者：' + 项.signer : ''}`)
}

if (不合格 > 0) {
  if (必须有效) {
  console.error(`发布前置检查失败：${不合格} 个文件没有有效 Authenticode 签名，请配置 CSC_LINK / CSC_KEY_PASSWORD 后重新打包`)
    process.exit(1)
  }
  console.log(`提示：${不合格} 个文件未签名。正式发布前请配置 CSC_LINK / CSC_KEY_PASSWORD 重新打包，并设置 XIAOM_REQUIRE_SIGNATURE=1 复检。`)
}

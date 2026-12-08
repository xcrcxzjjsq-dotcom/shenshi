# 发布更新清单：生成 latest.json -> 私钥签名 -> 公钥验签
# 用法：
#   .\脚本\发布更新.ps1 -BaseUrl 'https://你的域名/shenshi'
#   .\脚本\发布更新.ps1 -BaseUrl '...' -Notes '本次更新说明'
#
# 前置：先 npm run dist，发布包里已有 ShenShi-Setup-<版本>.exe
# 私钥/公钥默认取仓库上一级的「更新签名」目录，可用 -私钥 / -公钥 指定

param(
  [Parameter(Mandatory = $false)][string]$BaseUrl = "",
  [string]$Notes = "",
  [string]$私钥 = "",
  [string]$公钥 = ""
)

$ErrorActionPreference = 'Stop'
$根 = Split-Path -Parent $PSScriptRoot

if ([string]::IsNullOrWhiteSpace($私钥)) { $私钥 = Join-Path (Split-Path -Parent $根) '更新签名\私钥.pem' }
if ([string]::IsNullOrWhiteSpace($公钥)) { $公钥 = Join-Path (Split-Path -Parent $根) '更新签名\公钥.pem' }

if (-not (Test-Path -LiteralPath $私钥)) {
  Write-Output "找不到私钥：$私钥"
  exit 2
}
if (-not (Test-Path -LiteralPath $公钥)) {
  Write-Output "找不到公钥：$公钥"
  exit 2
}

$清单 = Join-Path $根 '发布包\latest.json'

# 1. 生成清单（installer 的文件名与发布包里真实安装包一致）
& (Join-Path $根 '脚本\生成更新清单.ps1') -BaseUrl $BaseUrl -Notes $Notes
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 2. 签名
Push-Location -LiteralPath $根
try {
  & node '脚本\更新签名.mjs' sign $清单 $私钥
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  # 3. 验签（必须与程序内嵌公钥一致才算通过）
  & node '脚本\更新签名.mjs' verify $清单 $公钥
  if ($LASTEXITCODE -ne 0) {
    Write-Output '验签失败：私钥与公钥不匹配，或与程序内嵌公钥不一致，这个清单会被神识拒绝。'
    exit 3
  }
} finally {
  Pop-Location
}

Write-Output "完成：$清单 已生成、签名并验签通过。"
Write-Output '把发布包里的安装包和 latest.json 放到同一个地址即可；安装包不要改名。'
exit 0

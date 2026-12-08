# 生成程序更新清单 latest.json（配合设置里的「程序更新源」使用）
# 用法：
#   .\脚本\生成更新清单.ps1 -BaseUrl 'https://你的域名/shenshi'
# 输出：发布包\latest.json，installer 的文件名与发布包里真实的安装包完全一致
# 上传时保持安装包文件名不变，和 latest.json 放在同一目录即可。

param(
  [Parameter(Mandatory = $false)][string]$BaseUrl = "",
  [Parameter(Mandatory = $false)][string]$Installer = "",
  [Parameter(Mandatory = $false)][string]$Notes = ""
)

$根 = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($BaseUrl)) {
  $BaseUrl = [Environment]::GetEnvironmentVariable('SHENSHI_UPDATE_BASE_URL')
}
if ([string]::IsNullOrWhiteSpace($BaseUrl)) {
  # 默认走 GitHub Releases 的 latest/download；发布时把安装包与 latest.json 上传到同一个 Release 即可。
  $BaseUrl = 'https://github.com/xcrcxzjjsq-dotcom/xiaom-desktop/releases/latest/download'
}
$包 = Get-Content -LiteralPath (Join-Path $根 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$版本 = [string]$包.version

if ([string]::IsNullOrWhiteSpace($Installer)) {
  $包目录 = Join-Path $根 '发布包'
  $首选 = Join-Path $包目录 "ShenShi-Setup-$版本.exe"
  if (Test-Path -LiteralPath $首选) {
    $Installer = $首选
  } else {
    $候选 = Get-ChildItem -LiteralPath $包目录 -Filter '*Setup*.exe' |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($null -eq $候选) {
      Write-Output "发布包里没有安装包，请先执行 npm run dist。"
      exit 2
    }
    $Installer = $候选.FullName
  }
}
if (-not (Test-Path -LiteralPath $Installer)) {
  Write-Output "找不到安装包：$Installer"
  exit 2
}

$信息 = Get-Item -LiteralPath $Installer
$哈希 = (Get-FileHash -LiteralPath $Installer -Algorithm SHA256).Hash.ToLowerInvariant()
$地址 = $BaseUrl.TrimEnd('/')
$文件名 = $信息.Name
$下载地址 = "$地址/$文件名"

$清单 = [ordered]@{
  version = $版本
  notes = if ([string]::IsNullOrWhiteSpace($Notes)) { "神识 $版本" } else { $Notes }
  installer = $下载地址
  sha256 = $哈希
  size = $信息.Length
}
$目标 = Join-Path $根 '发布包\latest.json'
$内容 = $清单 | ConvertTo-Json -Depth 4
# PowerShell 5.1 的 -Encoding utf8 会写 BOM；更新清单用无 BOM UTF-8，避免严格 JSON 解析器拒绝
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($目标, $内容, $utf8)

Write-Output "已生成：$目标"
Write-Output "版本：$版本"
Write-Output "大小：$($信息.Length) 字节"
Write-Output "SHA-256：$哈希"
Write-Output "安装包下载地址：$下载地址"
Write-Output "上传时保持文件名 $文件名 不变，与 latest.json 同目录即可。"
exit 0

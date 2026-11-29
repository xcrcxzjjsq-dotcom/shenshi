# 生成程序更新清单 latest.json（配合设置里的「程序更新源」使用）
# 用法：
#   .\脚本\生成更新清单.ps1 -BaseUrl 'https://你的域名/shenshi'
# 输出：发布包\latest.json，其中 installer 指向 $BaseUrl/ShenShi-Setup-版本.exe
# 你需要把安装包按这个文件名上传到同一地址（或直接改 latest.json 里的 installer）。

param(
  [Parameter(Mandatory = $true)][string]$BaseUrl,
  [Parameter(Mandatory = $false)][string]$Installer = "",
  [Parameter(Mandatory = $false)][string]$Notes = ""
)

$根 = Split-Path -Parent $PSScriptRoot
$包 = Get-Content -LiteralPath (Join-Path $根 'package.json') -Raw | ConvertFrom-Json
$版本 = [string]$包.version

if ([string]::IsNullOrWhiteSpace($Installer)) {
  $候选 = Get-ChildItem -LiteralPath (Join-Path $根 '发布包') -Filter '神识 Setup *.exe' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($null -eq $候选) {
    Write-Output "发布包里没有安装包，请先执行 npm run dist。"
    exit 2
  }
  $Installer = $候选.FullName
}
if (-not (Test-Path -LiteralPath $Installer)) {
  Write-Output "找不到安装包：$Installer"
  exit 2
}

$信息 = Get-Item -LiteralPath $Installer
$哈希 = (Get-FileHash -LiteralPath $Installer -Algorithm SHA256).Hash.ToLowerInvariant()
$地址 = $BaseUrl.TrimEnd('/')
$文件名 = "ShenShi-Setup-$版本.exe"
$下载地址 = "$地址/$文件名"

$清单 = [ordered]@{
  version = $版本
  notes = if ([string]::IsNullOrWhiteSpace($Notes)) { "神识 $版本" } else { $Notes }
  installer = $下载地址
  sha256 = $哈希
  size = $信息.Length
}
$目标 = Join-Path $根 '发布包\latest.json'
$清单 | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $目标 -Encoding utf8

Write-Output "已生成：$目标"
Write-Output "版本：$版本"
Write-Output "大小：$($信息.Length) 字节"
Write-Output "SHA-256：$哈希"
Write-Output "安装包下载地址：$下载地址"
Write-Output "请把 $($信息.Name) 重命名为 $文件名 后上传到该地址。"
exit 0

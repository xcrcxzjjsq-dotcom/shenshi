# 给小M 安装包做 Authenticode 签名（需要提前准备 .pfx 代码签名证书）
# 用法：
#   $env:XIAOM_PFX_PASSWORD = '证书密码'
#   .\脚本\签名安装包.ps1 -Pfx 'D:\证书\xiaom.pfx' -Installer 'D:\软件建设\小M（创造）\原始软件\发布包\小M Setup 1.0.0.exe'
# 没有证书时脚本会明确退出，不会假装签名成功。

param(
  [Parameter(Mandatory = $true)][string]$Pfx,
  [Parameter(Mandatory = $false)][string]$Installer = "",
  [Parameter(Mandatory = $false)][string]$Timestamp = "http://timestamp.digicert.com"
)

$错误 = $false
if (-not (Test-Path -LiteralPath $Pfx)) {
  Write-Output "找不到证书文件：$Pfx"
  exit 2
}
if ([string]::IsNullOrWhiteSpace($env:XIAOM_PFX_PASSWORD)) {
  Write-Output "没有设置环境变量 XIAOM_PFX_PASSWORD（证书密码），已停止。"
  exit 2
}

if ([string]::IsNullOrWhiteSpace($Installer)) {
  $候选 = Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot '..\发布包') -Filter '神识 Setup *.exe' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($null -eq $候选) {
    Write-Output "发布包里没有找到可签名的安装包，请先执行 npm run dist。"
    exit 2
  }
  $Installer = $候选.FullName
}
if (-not (Test-Path -LiteralPath $Installer)) {
  Write-Output "找不到安装包：$Installer"
  exit 2
}

$签名工具 = Get-Command signtool.exe -ErrorAction SilentlyContinue
if ($null -eq $签名工具) {
  $SDK = @(
    "$env:ProgramFiles(x86)\Windows Kits\10\bin",
    "$env:ProgramFiles\Windows Kits\10\bin"
  ) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if ($SDK) {
    $候选工具 = Get-ChildItem -LiteralPath $SDK -Recurse -Filter 'signtool.exe' -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match 'x64' } | Sort-Object FullName -Descending | Select-Object -First 1
    if ($候选工具) { $签名工具 = $候选工具.FullName }
  }
}
if ($null -eq $签名工具) {
  Write-Output "没有找到 signtool.exe，请安装 Windows SDK 的签名工具。"
  exit 2
}

$工具路径 = if ($签名工具 -is [System.Management.Automation.CommandInfo]) { $签名工具.Source } else { [string]$签名工具 }
Write-Output "使用签名工具：$工具路径"
Write-Output "签名文件：$Installer"

& $工具路径 sign /f $Pfx /p $env:XIAOM_PFX_PASSWORD /fd SHA256 /tr $Timestamp /td SHA256 $Installer
if ($LASTEXITCODE -ne 0) {
  Write-Output "签名失败，退出码 $LASTEXITCODE。"
  exit $LASTEXITCODE
}

& $工具路径 verify /pa /v $Installer
if ($LASTEXITCODE -ne 0) {
  Write-Output "签名验证未通过，退出码 $LASTEXITCODE。"
  exit $LASTEXITCODE
}

Write-Output "签名与验证均通过。"
exit 0

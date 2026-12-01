$ErrorActionPreference = 'Stop'
$根 = Split-Path -Parent $PSScriptRoot
$日志目录 = Join-Path $根 '验证记录\七项功能'
$日志 = Join-Path $日志目录 'CI结果.log'
New-Item -ItemType Directory -Force $日志目录 | Out-Null
Set-Content -LiteralPath $日志 -Value "神识 1.10.0 本地 CI · $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')" -Encoding utf8

function 运行([string]$名称, [string]$命令) {
  Write-Host "== $名称 =="
  Add-Content -LiteralPath $日志 -Value "== $名称 ==" -Encoding utf8
  & npm.cmd run $命令 2>&1 | Tee-Object -FilePath $日志 -Append
  if ($LASTEXITCODE -ne 0) { throw "$名称 失败，退出码 $LASTEXITCODE" }
}

Push-Location $根
try {
  运行 '类型检查' 'typecheck'
  运行 '单元测试与覆盖率' 'test:unit'
  运行 '生产构建' 'build'
  Add-Content -LiteralPath $日志 -Value 'CI 通过' -Encoding utf8
  Write-Host 'CI 通过'
} finally {
  Pop-Location
}


param(
  [string]$数据根 = '',
  [string]$输出 = ''
)
$ErrorActionPreference = 'Stop'
$根 = Split-Path -Parent $PSScriptRoot
if (-not $数据根) {
  $定位 = Join-Path $根 '数据位置.json'
  if (Test-Path -LiteralPath $定位) {
    $数据根 = (Get-Content -LiteralPath $定位 -Raw -Encoding UTF8 | ConvertFrom-Json).数据根目录
  } else {
    $数据根 = Join-Path $根 '设置'
  }
}
if (-not $输出) {
  $输出 = Join-Path $根 '验证记录\七项功能\监控结果.json'
}
$结果 = [ordered]@{
  时间 = (Get-Date).ToString('o')
  数据根 = $数据根
  进程 = @()
  数据库 = @()
  台账 = @{}
  推荐 = @{}
  崩溃 = @()
  告警 = @()
}
$结果.进程 = Get-CimInstance Win32_Process |
  Where-Object { $_.Name -eq 'electron.exe' -and $_.CommandLine -notmatch '--type=' } |
  Select-Object ProcessId, Name, CommandLine
if (-not $结果.进程) { $结果.告警 += '未检测到 Electron 主进程' }

foreach ($相对 in @('数据\小M.db', '对话\对话.db', '记忆\记忆.db', '设置\设置.db', 'API Key\密钥.db')) {
  $文件 = Join-Path $数据根 $相对
  $结果.数据库 += [ordered]@{ 文件 = $相对; 存在 = (Test-Path -LiteralPath $文件); 字节 = $(if (Test-Path -LiteralPath $文件) { (Get-Item -LiteralPath $文件).Length } else { 0 }) }
  if (-not (Test-Path -LiteralPath $文件)) { $结果.告警 += "缺少数据库 $相对" }
}

$通知台账 = Join-Path $数据根 '任务\通知台账.json'
if (Test-Path -LiteralPath $通知台账) {
  try {
    $内容 = Get-Content -LiteralPath $通知台账 -Raw -Encoding UTF8 | ConvertFrom-Json
    $结果.台账 = [ordered]@{ 存在 = $true; 版本 = $内容.版本; 键数 = @($内容.键).Count }
    if (@($内容.键).Count -gt 500) { $结果.告警 += '通知台账超过 500 键' }
  } catch { $结果.告警 += '通知台账不是合法 JSON' }
} else {
  $结果.台账 = [ordered]@{ 存在 = $false; 版本 = $null; 键数 = 0 }
}

$推荐反馈 = Join-Path $数据根 '推荐\反馈.json'
if (Test-Path -LiteralPath $推荐反馈) {
  try {
    $内容 = Get-Content -LiteralPath $推荐反馈 -Raw -Encoding UTF8 | ConvertFrom-Json
    $结果.推荐 = [ordered]@{ 存在 = $true; 反馈数 = @($内容.反馈).Count }
    if (@($内容.反馈).Count -gt 5000) { $结果.告警 += '推荐反馈超过 5000 条' }
  } catch { $结果.告警 += '推荐反馈不是合法 JSON' }
} else {
  $结果.推荐 = [ordered]@{ 存在 = $false; 反馈数 = 0 }
}

$崩溃目录 = Join-Path $数据根 '崩溃日志'
if (Test-Path -LiteralPath $崩溃目录) {
  $最近 = Get-ChildItem -LiteralPath $崩溃目录 -File | Where-Object { $_.LastWriteTime -gt (Get-Date).AddHours(-24) } | Select-Object Name, Length, LastWriteTime
  $结果.崩溃 = $最近
  if ($最近) { $结果.告警 += "最近 24 小时有 $($最近.Count) 个崩溃文件" }
}

New-Item -ItemType Directory -Force (Split-Path -Parent $输出) | Out-Null
$结果 | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $输出 -Encoding UTF8
$结果 | ConvertTo-Json -Depth 6
if ($结果.告警.Count -gt 0) { exit 2 }



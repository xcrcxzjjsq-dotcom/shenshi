param(
  [string]$项目根 = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
$源码 = Join-Path $项目根 '资源\沙箱\沙箱启动器.cs'
$目标 = Join-Path $项目根 '资源\沙箱\沙箱启动器.exe'
$编译器 = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (-not (Test-Path -LiteralPath $源码)) { throw "找不到沙箱启动器源码：$源码" }
if (-not (Test-Path -LiteralPath $编译器)) { throw "找不到 .NET Framework csc.exe：$编译器" }

$临时目录 = Join-Path ([System.IO.Path]::GetTempPath()) 'shenshi-sandbox-build'
New-Item -ItemType Directory -Force -Path $临时目录 | Out-Null
$临时产物 = Join-Path $临时目录 '沙箱启动器.exe'

& $编译器 /nologo /codepage:65001 /platform:x64 /target:winexe /optimize+ /out:$临时产物 $源码
if ($LASTEXITCODE -ne 0) { throw "沙箱启动器编译失败，csc 退出码 $LASTEXITCODE" }
if (-not (Test-Path -LiteralPath $临时产物)) { throw '沙箱启动器编译后没有产物' }

try {
  Move-Item -LiteralPath $临时产物 -Destination $目标 -Force
} catch {
  throw "无法写入 $目标。请先关闭占用该文件的程序，例如正在运行的沙箱命令、MCP 服务器或神识。原始错误：$($_.Exception.Message)"
}

$项 = Get-Item -LiteralPath $目标
Write-Output "沙箱启动器已编译：$($项.FullName) · $($项.Length) B"

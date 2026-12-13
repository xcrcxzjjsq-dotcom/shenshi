param(
  [string]$项目根 = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
$源码 = Join-Path $项目根 '资源\发布\启动器.cs'
$目标 = Join-Path $项目根 '资源\发布\神识启动器.exe'
$编译器 = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$框架 = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319'

if (-not (Test-Path -LiteralPath $源码)) { throw "找不到发布启动器源码：$源码" }
if (-not (Test-Path -LiteralPath $编译器)) { throw "找不到 .NET Framework csc.exe：$编译器" }
$WebExtensions = Join-Path $框架 'System.Web.Extensions.dll'
$WinForms = Join-Path $框架 'System.Windows.Forms.dll'
foreach ($引用 in @($WebExtensions, $WinForms)) {
  if (-not (Test-Path -LiteralPath $引用)) { throw "找不到编译引用：$引用" }
}

$临时目录 = Join-Path ([System.IO.Path]::GetTempPath()) 'shenshi-release-launcher-build'
New-Item -ItemType Directory -Force -Path $临时目录 | Out-Null
$临时产物 = Join-Path $临时目录 '神识启动器.exe'

& $编译器 /nologo /codepage:65001 /platform:x64 /target:winexe /optimize+ `
  /win32icon:"$项目根\资源\图标.ico" `
  /r:"$WebExtensions" /r:"$WinForms" /out:$临时产物 $源码
if ($LASTEXITCODE -ne 0) { throw "发布启动器编译失败，csc 退出码 $LASTEXITCODE" }
if (-not (Test-Path -LiteralPath $临时产物)) { throw '发布启动器编译后没有产物' }

Move-Item -LiteralPath $临时产物 -Destination $目标 -Force
$项 = Get-Item -LiteralPath $目标
Write-Output "发布启动器已编译：$($项.FullName) · $($项.Length) B"

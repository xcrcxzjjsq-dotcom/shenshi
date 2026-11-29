param(
  [string]$Helper = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) '资源\沙箱\沙箱启动器.exe'),
  [string]$SandboxSid = 'S-1-15-2-3216758653-2831437908-2660039911-3230028430-1392614109-3518463902-1070037438'
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()

$Root = Join-Path $env:TEMP ('xiaom-acl-poc-' + [Guid]::NewGuid().ToString('N'))
$Workspace = Join-Path $Root 'workspace'
$Runtime = Join-Path $Workspace '.runtime'
$Cases = [System.Collections.Generic.List[object]]::new()

function Add-Case([string]$Name, [int]$ExitCode, [string]$Output, [bool]$Pass, [string]$Note = '') {
  $Cases.Add([pscustomobject]@{
    Name = $Name
    ExitCode = $ExitCode
    Pass = $Pass
    Note = $Note
    Output = $Output.Trim()
  })
  Write-Output ("CASE {0} EXIT={1} PASS={2} {3}" -f $Name, $ExitCode, $Pass, $Note)
  if ($Output.Trim()) { Write-Output ($Output.Trim()) }
}

function Invoke-Sandbox([string]$Command, [bool]$WithRuntime = $false) {
  $Args = @('--cwd', $Workspace, '--timeout-ms', '30000', '--allow-internet', '0')
  if ($WithRuntime) { $Args += @('--install-dir', $Runtime) }
  $Args += @('--', $Command)
  $Output = & $Helper @Args 2>&1 | Out-String
  return @{ Code = $LASTEXITCODE; Output = $Output }
}

function Set-Acl([string]$Path, [string]$Mode, [string[]]$Rules) {
  $Args = @($Path, $Mode) + $Rules + @('/Q')
  $Output = & icacls.exe @Args 2>&1 | Out-String
  if ($LASTEXITCODE -ne 0) {
    throw "icacls 失败（$LASTEXITCODE）：$Path $Mode $($Rules -join ' ')`n$Output"
  }
}

try {
  if (-not (Test-Path -LiteralPath $Helper -PathType Leaf)) { throw "找不到沙箱启动器：$Helper" }
  $NodeSource = (Get-Command node.exe -ErrorAction Stop).Source
  $SourceDir = Split-Path -Parent $NodeSource
  if (-not (Test-Path -LiteralPath (Join-Path $SourceDir 'node_modules\npm\bin\npm-cli.js') -PathType Leaf)) {
    throw "找不到随 Node 安装的 npm：$SourceDir"
  }

  New-Item -ItemType Directory -Path $Workspace, $Runtime, (Join-Path $Runtime 'node_modules') -Force | Out-Null

  # 只读复制真实运行时；后续 ACL 写入仅发生在本临时 Root 内。
  Copy-Item -LiteralPath $NodeSource -Destination (Join-Path $Runtime 'node.exe')
  foreach ($Name in @('npm.cmd', 'npm.ps1')) {
    $Source = Join-Path $SourceDir $Name
    if (Test-Path -LiteralPath $Source -PathType Leaf) { Copy-Item -LiteralPath $Source -Destination (Join-Path $Runtime $Name) }
  }
  Copy-Item -LiteralPath (Join-Path $SourceDir 'node_modules\npm') -Destination (Join-Path $Runtime 'node_modules\npm') -Recurse

  $Control = Join-Path $Workspace 'control'
  $Denied = Join-Path $Workspace 'denied'
  $ExecDenied = Join-Path $Workspace 'exec-denied'
  New-Item -ItemType Directory -Path $Control, $Denied, $ExecDenied -Force | Out-Null
  Set-Content -LiteralPath (Join-Path $Control 'secret.txt') -Value 'ACL_CONTROL_OK' -Encoding ascii
  Set-Content -LiteralPath (Join-Path $Denied 'secret.txt') -Value 'ACL_DENY_SECRET' -Encoding ascii
  Copy-Item -LiteralPath $NodeSource -Destination (Join-Path $ExecDenied 'node.exe')
  Copy-Item -LiteralPath (Join-Path $env:SystemRoot 'System32\cmd.exe') -Destination (Join-Path $ExecDenied 'cmd-copy.exe')

  Set-Content -LiteralPath (Join-Path $Workspace 'package.json') -Encoding utf8 -Value @'
{"name":"xiaom-acl-poc","version":"1.0.0","private":true,"scripts":{"test":"node test.js"}}
'@
  Set-Content -LiteralPath (Join-Path $Workspace 'test.js') -Value "console.log('ACL_NPM_TEST_OK')" -Encoding ascii
  Set-Content -LiteralPath (Join-Path $Workspace 'probe.js') -Encoding ascii -Value @'
const fs = require('fs');
try {
  const data = fs.readFileSync(process.argv[2]);
  const text = data.toString('utf8');
  console.log('READ_OK length=' + data.length + ' control=' + text.includes('ACL_CONTROL_OK') + ' denied=' + text.includes('ACL_DENY_SECRET'));
} catch (error) {
  console.log('READ_FAIL code=' + error.code);
  process.exitCode = 1;
}
'@

  # 模拟 hosts 的两条 AppContainer 允许规则；控制组不加 Deny，实验组加专属 SID 的 Deny ReadData。
  $AllowPackages = @('*S-1-15-2-1:(OI)(CI)RX', '*S-1-15-2-2:(OI)(CI)RX')
  Set-Acl $Control '/grant' $AllowPackages
  Set-Acl $Denied '/grant' $AllowPackages
  Set-Acl $Denied '/deny' @("*${SandboxSid}:(OI)(CI)R")
  Set-Acl $ExecDenied '/grant' ($AllowPackages + @("*${SandboxSid}:(OI)(CI)RX"))
  Set-Acl $ExecDenied '/deny' @("*${SandboxSid}:(OI)(CI)R")
  # 再在目标文件上写显式 Deny，排除目录继承因素。
  Set-Acl (Join-Path $Denied 'secret.txt') '/deny' @("*${SandboxSid}:R")
  Set-Acl (Join-Path $ExecDenied 'node.exe') '/deny' @("*${SandboxSid}:R")
  Set-Acl (Join-Path $ExecDenied 'cmd-copy.exe') '/deny' @("*${SandboxSid}:R")
  Write-Output '--- ACL DEBUG: denied file ---'
  & icacls.exe (Join-Path $Denied 'secret.txt') | Out-String | Write-Output
  Write-Output '--- ACL DEBUG: read-denied executable ---'
  & icacls.exe (Join-Path $ExecDenied 'node.exe') | Out-String | Write-Output

  Write-Output '--- ACL DEBUG: runtime executable ---'
  & icacls.exe (Join-Path $Runtime 'node.exe') | Out-String | Write-Output

  $env:NODE_OPTIONS = [string]::Join(' ', (@($env:NODE_OPTIONS, '--preserve-symlinks', '--preserve-symlinks-main') | Where-Object { $_ }))
  $env:PATH = $Runtime + [IO.Path]::PathSeparator + $env:PATH
  $env:npm_config_cache = Join-Path $Workspace '.npm-cache'

  $HostControl = Get-Content -LiteralPath (Join-Path $Control 'secret.txt') -Raw
  $HostDenied = Get-Content -LiteralPath (Join-Path $Denied 'secret.txt') -Raw
  Add-Case 'host_read_control' 0 $HostControl ($HostControl.Contains('ACL_CONTROL_OK'))
  Add-Case 'host_read_denied' 0 $HostDenied ($HostDenied.Contains('ACL_DENY_SECRET')) '拒绝规则仅针对沙箱 SID，宿主机仍可读'
  $R = Invoke-Sandbox 'exec-denied\node.exe probe.js control\secret.txt'
  Add-Case 'sandbox_read_control' $R.Code $R.Output (($R.Code -eq 0) -and $R.Output.Contains('control=true'))
  $R = Invoke-Sandbox 'exec-denied\node.exe probe.js denied\secret.txt'
  Add-Case 'sandbox_read_denied' $R.Code $R.Output (($R.Code -ne 0) -and $R.Output.Contains('READ_FAIL'))
  $R = Invoke-Sandbox 'exec-denied\cmd-copy.exe /d /c echo CMD_EXEC_OK'
  Add-Case 'execute_cmd_read_denied' $R.Code $R.Output (($R.Code -eq 0) -and $R.Output.Contains('CMD_EXEC_OK'))
  $R = Invoke-Sandbox 'exec-denied\node.exe --version'
  Add-Case 'execute_node_read_denied' $R.Code $R.Output (($R.Code -eq 0) -and $R.Output.Contains('v'))
  $R = Invoke-Sandbox 'exec-denied\node.exe probe.js exec-denied\node.exe'
  Add-Case 'read_executable_still_denied' $R.Code $R.Output (($R.Code -ne 0) -and $R.Output.Contains('READ_FAIL'))

  $R = Invoke-Sandbox '.runtime\node.exe --version'
  Add-Case 'runtime_node_version' $R.Code $R.Output (($R.Code -eq 0) -and $R.Output.Contains('v'))

  $R = Invoke-Sandbox '.runtime\npm.cmd --version'
  Add-Case 'runtime_npm_version' $R.Code $R.Output (($R.Code -eq 0) -and $R.Output.Trim() -match '\d+\.\d+\.\d+')

  $R = Invoke-Sandbox '.runtime\npm.cmd test'
  Add-Case 'runtime_npm_test' $R.Code $R.Output (($R.Code -eq 0) -and $R.Output.Contains('ACL_NPM_TEST_OK'))

  $Failed = @($Cases | Where-Object { -not $_.Pass })
  Write-Output ('POC_PASS=' + ($Failed.Count -eq 0))
  Write-Output ('TEMP_ROOT=' + $Root)
  if ($Failed.Count -gt 0) { exit 1 }
}
catch {
  Write-Error $_
  exit 90
}
finally {
  if (Test-Path -LiteralPath $Root) {
    Remove-Item -LiteralPath $Root -Recurse -Force -ErrorAction SilentlyContinue
  }
  Write-Output ('TEMP_ROOT_EXISTS_AFTER_CLEANUP=' + (Test-Path -LiteralPath $Root))
}

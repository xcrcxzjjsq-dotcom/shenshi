$ErrorActionPreference = 'Stop'
$根 = 'D:\软件建设\小M（创造）\原始软件\渲染进程\样式'
$文件们 = @('全局.css', '主题皮肤.css')

$百分比 = {
  param([string]$十六)
  $值 = [Convert]::ToInt32($十六, 16)
  $量 = [Math]::Round($值 / 255 * 100)
  if ($量 -le 0) { 'transparent' } else { "color-mix(in srgb, var(--主色) $量%, transparent)" }
}

foreach ($名 in $文件们) {
  $路径 = Join-Path $根 $名
  if (-not (Test-Path "$路径.bak-青色归一")) { Copy-Item $路径 "$路径.bak-青色归一" -Force }
  $行们 = Get-Content $路径
  $新行们 = foreach ($行 in $行们) {
    $当前 = $行
    if ($当前 -notmatch '^\s*--(主色|主色深|信息)(\s*):') {
      $当前 = [regex]::Replace($当前, '#0dd7f2([0-9a-fA-F]{2})', {
        param($m)
        $量 = & $百分比 $m.Groups[1].Value
        if ($量 -eq 'transparent') { 'transparent' } else { $量 }
      })
      $当前 = [regex]::Replace($当前, '#0dd7f2(?![0-9a-fA-F])', 'var(--主色)')
      $当前 = [regex]::Replace($当前, 'rgba\(\s*47,\s*107,\s*255,\s*([0-9.]+)\)', {
        param($m)
        $比 = [Math]::Round([double]$m.Groups[1].Value * 100)
        "color-mix(in srgb, var(--主色) $比%, transparent)"
      })
      $当前 = $当前 -replace '#eaf0ff', 'var(--主色浅)' -replace '#edf3ff', 'var(--主色浅)' -replace '#eef3ff', 'var(--主色浅)'
      $当前 = $当前 -replace '#c9d8ff', 'var(--主色边)' -replace '#d5e1ff', 'var(--主色边)' -replace '#cddaff', 'var(--主色边)'
    }
    $当前
  }
  Set-Content -Path $路径 -Value $新行们 -Encoding UTF8
  $剩 = ([regex]::Matches((Get-Content $路径 -Raw), '#0dd7f2')).Count
  "$名 完成，剩余 #0dd7f2：$剩"
}

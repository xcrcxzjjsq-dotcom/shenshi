# 神识 后台心跳守护：登录后常驻，每 30 分钟运行一次无窗口心跳。
# 由神识生成；删除本文件或点击“卸载后台心跳”即可停止。
$程序 = 'D:\软件建设\神识\原始软件\发布包-新\win-unpacked\神识.exe'
$停止标记 = 'D:\软件建设\神识\原始软件\发布包-新\win-unpacked\设置\数据\后台心跳\停止.flag'
while (-not (Test-Path -LiteralPath $停止标记)) {
  if (-not (Test-Path -LiteralPath $程序)) { break }
  $进程 = Start-Process -FilePath $程序 -ArgumentList '--heartbeat-only' -WindowStyle Hidden -Wait -PassThru
  for ($秒 = 0; $秒 -lt 1800; $秒++) {
    if (Test-Path -LiteralPath $停止标记) { exit }
    Start-Sleep -Seconds 1
  }
}
exit

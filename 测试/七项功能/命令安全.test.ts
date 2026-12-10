import test from 'node:test'
import assert from 'node:assert/strict'
import { 是只读诊断命令, 是系统配置查询, 评估命令风险, 检查绝对禁止 } from '../../主进程/工具/安全'

test('只读诊断：系统信息、硬件查询与格式化输出不触发确认', () => {
  const 命令 = [
    'systeminfo',
    'ipconfig /all',
    'powershell -NoProfile -Command "Get-ComputerInfo -Property CsTotalPhysicalMemory | Format-List"',
    'powershell -NoProfile -Command "Get-CimInstance Win32_PhysicalMemoryArray | Select-Object MaxCapacity,MemoryDevices | Format-List"',
    'powershell -NoProfile -Command "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM"',
    'powershell -Command "Get-Process | Select-Object Name,Id | Format-Table"'
  ]
  for (const 项 of 命令) assert.equal(是只读诊断命令(项), true, 项)
})

test('只读诊断：写文件、删文件、读敏感内容和重定向仍不自动放行', () => {
  const 命令 = [
    'Remove-Item C:\\temp\\x',
    'powershell -Command "Get-Process; Remove-Item C:\\temp\\x"',
    'Get-Content C:\\Users\\Administrator\\secret.txt',
    'Get-Process > C:\\temp\\out.txt',
    'Set-Content C:\\temp\\x 1',
    'ipconfig /release'
  ]
  for (const 项 of 命令) assert.equal(是只读诊断命令(项), false, 项)
})

test('Format-List 不再被误判为格式化磁盘', () => {
  const 命令 = 'Get-CimInstance Win32_LogicalDisk | Format-List DeviceID,Size,FreeSpace'
  assert.equal(检查绝对禁止(命令), null)
  assert.equal(评估命令风险(命令).等级, '低')
})

test('系统配置查询交给 system_info 代执行，普通只读查询不误路由', () => {
  assert.equal(是系统配置查询('systeminfo'), true)
  assert.equal(是系统配置查询('Get-CimInstance Win32_ComputerSystem'), true)
  assert.equal(是系统配置查询('Get-CimInstance Win32_PhysicalMemoryArray | Format-List'), true)
  assert.equal(是系统配置查询('Get-ComputerInfo -Property CsTotalPhysicalMemory'), true)
  assert.equal(是系统配置查询('Get-Process | Select-Object Name'), false)
  assert.equal(是系统配置查询('Get-CimInstance Win32_Process'), false)
  assert.equal(是系统配置查询('Remove-Item C:\\temp\\x'), false)
})

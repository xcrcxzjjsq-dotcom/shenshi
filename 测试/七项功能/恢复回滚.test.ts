import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { 恢复回滚目录项 } from '../../主进程/诊断/恢复路径'

test('恢复失败的回滚清单覆盖连接器、审计、版本和网关备份', () => {
  const 根 = path.resolve('恢复回滚测试数据')
  const 表 = Object.fromEntries(恢复回滚目录项(根).map((项) => [项.名称, 项.路径]))
  for (const 名称 of ['连接器', '审计', '版本', '网关备份']) {
    assert.ok(表[名称], `回滚清单缺少 ${名称}`)
  }
  assert.equal(表['网关备份'], path.join(根, '设置', '网关', '运行', '备份'))
})

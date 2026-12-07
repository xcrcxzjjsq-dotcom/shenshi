import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 按Markdown标题分段, 智能切块 } from '../../主进程/数据层/知识库仓库'

test('Markdown 标题进入块前缀，正文不丢', () => {
  const 全文 = ['# 部署', '', '## 网关', '', '网关负责统一出口。', '', '## 数据库', '', '数据库保存会话与知识。'].join('\n')
  const 分段 = 按Markdown标题分段(全文)
  assert.equal(分段.length, 2)
  assert.deepEqual(分段[0].标题, ['部署', '网关'])

  const 块 = 智能切块(全文)
  assert.ok(块.length >= 2)
  assert.ok(块.some((项) => 项.includes('【部署 › 网关】')))
  assert.ok(块.some((项) => 项.includes('数据库保存会话与知识')))
})

test('代码围栏里的 # 不会被当成标题，代码块保持完整', () => {
  const 全文 = ['# 示例', '', '```bash', '# 这行是注释', 'echo hello', '```'].join('\n')
  const 分段 = 按Markdown标题分段(全文)
  assert.equal(分段.length, 1)
  assert.ok(分段[0].正文.includes('# 这行是注释'))
  const 块 = 智能切块(全文)
  assert.equal(块.length, 1)
  assert.ok(块[0].includes('echo hello'))
})

test('超长正文会被切成多块，且每块不超过上限太多', () => {
  const 段 = Array.from({ length: 80 }, (_, i) => `第 ${i + 1} 段说明。这里是用于测试切块的正文，长度足够触发分块。`).join('')
  const 块 = 智能切块(`# 长文\n\n${段}`)
  assert.ok(块.length > 1)
  for (const 项 of 块) assert.ok(项.length <= 1100, `块过长：${项.length}`)
})

test('空文本返回空数组，不产生空块', () => {
  assert.deepEqual(智能切块(''), [])
  assert.deepEqual(智能切块('   \n\n'), [])
})

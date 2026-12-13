import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 计算三方合并 } from '../../主进程/编码/三方合并'

test('三方合并：不相邻修改自动合并，不产生冲突', () => {
  const 结果 = 计算三方合并('a\nb\nkeep\nc\n', 'a\nB\nkeep\nc\n', 'a\nb\nkeep\nC\n')
  assert.equal(结果.冲突数, 0)
  assert.equal(结果.自动结果, 'a\nB\nkeep\nC\n')
  assert.ok(结果.块.every((块) => 块.类型 === '自动'))
})

test('三方合并：同一行修改生成冲突块，保留两侧内容', () => {
  const 结果 = 计算三方合并('a\nb\nc\n', 'a\n我的\nc\n', 'a\n对方\nc\n')
  assert.equal(结果.冲突数, 1)
  const 冲突 = 结果.块.find((块) => 块.类型 === '冲突')
  assert.ok(冲突)
  assert.equal(冲突.我方, '我的')
  assert.equal(冲突.对方, '对方')
  assert.match(结果.自动结果, /<<<<<<< 我方/)
  assert.match(结果.自动结果, /=======/)
})

test('三方合并：双方改成同一内容按无冲突处理', () => {
  const 结果 = 计算三方合并('a\nb\n', 'a\n相同\n', 'a\n相同\n')
  assert.equal(结果.冲突数, 0)
  assert.equal(结果.自动结果, 'a\n相同\n')
})

test('三方合并：CRLF 文件保持 CRLF', () => {
  const 结果 = 计算三方合并('a\r\nb\r\nkeep\r\nc\r\n', 'a\r\nB\r\nkeep\r\nc\r\n', 'a\r\nb\r\nkeep\r\nC\r\n')
  assert.equal(结果.冲突数, 0)
  assert.equal(结果.自动结果, 'a\r\nB\r\nkeep\r\nC\r\n')
})

test('三方合并：一侧删除、另一侧修改时给出冲突而不是静默丢弃', () => {
  const 结果 = 计算三方合并('a\nb\nc\n', 'a\nc\n', 'a\nB\nc\n')
  assert.ok(结果.冲突数 >= 1)
  assert.equal(结果.块.some((块) => 块.类型 === '冲突'), true)
})

test('三方合并：空基准、双方新增同一行不崩溃', () => {
  const 结果 = 计算三方合并('', '新增\n', '新增\n')
  assert.equal(结果.冲突数, 0)
  assert.equal(结果.自动结果, '新增\n')
})

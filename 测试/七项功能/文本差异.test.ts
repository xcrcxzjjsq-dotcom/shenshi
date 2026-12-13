import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 划分差异块, 拒绝差异块, 计算文本差异, 文本差异为文本 } from '../../共享/文本差异'

test('文本差异：输出上下文、删除、新增行和双行号', () => {
  const 差异 = 计算文本差异(
    'const a = 1\nconst b = 2\nconst c = 3',
    'const a = 1\nconst b = 20\nconst d = 4\nconst c = 3'
  )
  assert.deepEqual(差异.统计, { 新增行: 2, 删除行: 1, 不变行: 2, 旧行数: 3, 新行数: 4, 旧总行数: 3, 新总行数: 4 })
  assert.equal(差异.截断, false)
  assert.deepEqual(
    差异.行.map((项) => [项.类型, 项.旧行号, 项.新行号, 项.文本]),
    [
      ['上下文', 1, 1, 'const a = 1'],
      ['删除', 2, null, 'const b = 2'],
      ['新增', null, 2, 'const b = 20'],
      ['新增', null, 3, 'const d = 4'],
      ['上下文', 3, 4, 'const c = 3']
    ]
  )
})

test('文本差异：前/后为 null 时按新增或删除处理', () => {
  const 新增 = 计算文本差异(null, '第一行\n第二行\n')
  assert.equal(新增.统计.新增行, 2)
  assert.equal(新增.统计.删除行, 0)
  assert.equal(新增.统计.旧行数, 0)
  assert.equal(新增.统计.新行数, 2)
  assert.deepEqual(新增.行.map((项) => 项.类型), ['新增', '新增'])
  assert.deepEqual(新增.行.map((项) => 项.新行号), [1, 2])

  const 删除 = 计算文本差异('第一行\n第二行', null)
  assert.equal(删除.统计.新增行, 0)
  assert.equal(删除.统计.删除行, 2)
  assert.deepEqual(删除.行.map((项) => 项.类型), ['删除', '删除'])
  assert.deepEqual(删除.行.map((项) => 项.旧行号), [1, 2])
})

test('文本差异：统一换行符并去掉末尾换行产生的伪空行', () => {
  const 差异 = 计算文本差异('a\r\nb\r\n', 'a\nb\nc\n')
  assert.equal(差异.统计.旧行数, 2)
  assert.equal(差异.统计.新行数, 3)
  assert.deepEqual(差异.行.map((项) => [项.类型, 项.文本]), [
    ['上下文', 'a'],
    ['上下文', 'b'],
    ['新增', 'c']
  ])
})

test('文本差异：超出行数或字符上限时截断并标记', () => {
  const 行数截断 = 计算文本差异('1\n2\n3\n4', '1\n2\n3\n4', { 最大行数: 2 })
  assert.equal(行数截断.截断, true)
  assert.equal(行数截断.统计.旧行数, 2)
  assert.equal(行数截断.统计.新行数, 2)
  assert.equal(行数截断.统计.旧总行数, 4)
  assert.equal(行数截断.统计.新总行数, 4)

  const 字符截断 = 计算文本差异('abcdef', 'abcdef', { 最大字符: 3 })
  assert.equal(字符截断.截断, true)
  assert.equal(字符截断.统计.旧行数, 1)
  assert.equal(字符截断.统计.旧总行数, 1)
  assert.equal(字符截断.行[0]?.文本, 'abc')
})

test('文本差异：复制文本带路径头和逐行前缀', () => {
  const 差异 = 计算文本差异('a\nb', 'a\nc')
  assert.equal(文本差异为文本('src/a.ts', 差异), [
    '--- src/a.ts',
    '+++ src/a.ts',
    ' a',
    '-b',
    '+c'
  ].join('\n'))
})

test('差异块：按上下文切块并记录新旧行范围', () => {
  const 差异 = 计算文本差异('a\nb\nc\nd\ne\nf\ng', 'a\nB\nc\nd\ne\nF\ng')
  const 块们 = 划分差异块(差异.行)
  assert.equal(块们.length, 2)
  assert.deepEqual(
    块们.map((块) => [块.序号, 块.行索引起, 块.行索引止, 块.旧起, 块.旧止, 块.新起, 块.新止, 块.旧行数, 块.新行数]),
    [
      [1, 1, 3, 2, 2, 2, 2, 1, 1],
      [2, 6, 8, 6, 6, 6, 6, 1, 1]
    ]
  )
})

test('差异块：拒绝指定块时保留修改前内容，其它块保持修改后内容', () => {
  const 差异 = 计算文本差异('a\nb\nc\nd\ne\nf\ng', 'a\nB\nc\nd\ne\nF\ng')
  assert.deepEqual(拒绝差异块(差异, [1]), {
    行: ['a', 'b', 'c', 'd', 'e', 'F', 'g'],
    拒绝块数: 1
  })
  assert.deepEqual(拒绝差异块(差异, [1, 2]), {
    行: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
    拒绝块数: 2
  })
  assert.deepEqual(拒绝差异块(差异, [99]), {
    行: ['a', 'B', 'c', 'd', 'e', 'F', 'g'],
    拒绝块数: 0
  })
})

test('差异块：新增块拒绝后删除该段，删除块拒绝后恢复原行', () => {
  const 新增 = 计算文本差异('a\nb', 'a\nx\nb\nc')
  assert.deepEqual(拒绝差异块(新增, [1]).行, ['a', 'b', 'c'])
  assert.deepEqual(拒绝差异块(新增, [2]).行, ['a', 'x', 'b'])

  const 删除 = 计算文本差异('a\nb\nc', 'a\nc')
  assert.deepEqual(拒绝差异块(删除, [1]).行, ['a', 'b', 'c'])
})

test('差异块：拒绝块时保留空行原文', () => {
  const 差异 = 计算文本差异('a\n\nb\n', 'a\nX\nb\n')
  assert.deepEqual(拒绝差异块(差异, [1]).行, ['a', '', 'b'])
})

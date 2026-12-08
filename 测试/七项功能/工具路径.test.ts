import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 提取写入路径 } from '../../主进程/模型/工具路径'

test('工具路径：抽取 path / paths / 中文路径并去重', () => {
  const 路径 = 提取写入路径(
    JSON.stringify({
      path: ' C:\\工作\\a.txt ',
      paths: ['C:\\工作\\b.txt', 'C:\\工作\\a.txt'],
      目标路径: 'C:\\工作\\c.txt',
      文件: ['C:\\工作\\d.txt']
    })
  )
  assert.deepEqual(路径, ['C:\\工作\\a.txt', 'C:\\工作\\b.txt', 'C:\\工作\\c.txt', 'C:\\工作\\d.txt'])
})

test('工具路径：嵌套对象只收集声明过的路径字段', () => {
  const 路径 = 提取写入路径(
    JSON.stringify({
      path: { path: 'C:\\工作\\嵌套.txt', note: '不应收集' },
      files: [{ 路径: 'C:\\工作\\数组.txt' }]
    })
  )
  assert.deepEqual(路径, ['C:\\工作\\嵌套.txt', 'C:\\工作\\数组.txt'])
})

test('工具路径：非法 JSON、空文本和无路径参数返回空数组', () => {
  assert.deepEqual(提取写入路径(''), [])
  assert.deepEqual(提取写入路径('{oops'), [])
  assert.deepEqual(提取写入路径('null'), [])
  assert.deepEqual(提取写入路径(JSON.stringify({ query: '只读搜索' })), [])
})

test('工具路径：空白路径被忽略且最多保留 20 条', () => {
  const 路径们 = Array.from({ length: 30 }, (_, i) => `C:\\工作\\${i}.txt`)
  const 结果 = 提取写入路径(JSON.stringify({ paths: ['  ', ...路径们] }))
  assert.equal(结果.length, 20)
  assert.equal(结果[0], 'C:\\工作\\0.txt')
  assert.equal(结果[19], 'C:\\工作\\19.txt')
})

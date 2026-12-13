import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 汇总上下文构成, 对比上下文 } from '../../共享/上下文对比'
import type { 上下文收据, 上下文收据段 } from '../../共享/认知'

function 段(名称: string, 来源: string, 字符数: number, 估算token: number, 截断 = false): 上下文收据段 {
  return { 名称, 来源, 字符数, 估算token, 截断 }
}

function 收据(id: string, 段们: 上下文收据段[], 消息数 = 2, 省略数 = 0): 上下文收据 {
  return {
    id,
    runId: `run-${id}`,
    step: 1,
    stepId: `step-${id}`,
    段落: 段们,
    消息数,
    省略数,
    总字符: 段们.reduce((和, 项) => 和 + 项.字符数, 0),
    估算token: 段们.reduce((和, 项) => 和 + 项.估算token, 0),
    创建时间: 1
  }
}

test('上下文对比：按来源分组汇总，并计算 token、字符、消息和省略差', () => {
  const 当前 = 收据('a', [
    段('身份', '系统提示', 100, 10),
    段('历史 · 用户消息', '历史', 50, 5),
    段('本轮 · 用户消息', '本轮', 20, 2),
    段('本轮 · 工具调用 · read_file', '工具调用', 30, 3),
    段('本轮 · 工具结果 · read_file', '工具结果', 40, 4)
  ], 6, 2)
  const 基线 = 收据('b', [
    段('身份', '系统提示', 80, 8),
    段('历史 · 用户消息', '历史', 50, 5),
    段('本轮 · 用户消息', '本轮', 10, 1),
    段('本轮 · 工具结果 · read_file', '工具结果', 25, 2)
  ], 3, 1)

  const 构成 = 汇总上下文构成(当前)
  assert.deepEqual(
    构成.map((项) => [项.键, 项.估算token, 项.段数]),
    [['系统', 10, 1], ['历史', 5, 1], ['本轮', 2, 1], ['工具', 7, 2]]
  )

  const 结果 = 对比上下文(当前, 基线)
  assert.equal(结果.差token, 8)
  assert.equal(结果.差字符, 75)
  assert.equal(结果.差消息, 3)
  assert.equal(结果.差省略, 1)
  assert.equal(结果.新增段数, 1)
  assert.equal(结果.消失段数, 0)
  assert.equal(结果.变化段数, 3)
})

test('上下文对比：标出新增、消失、增大、缩小与截断变化，并跳过完全相同的段', () => {
  const 当前 = 收据('a', [
    段('身份', '系统提示', 100, 10),
    段('本轮 · 用户消息', '本轮', 20, 2),
    段('本轮 · 工具调用 · read_file', '工具调用', 30, 3),
    段('本轮 · 工具结果 · read_file', '工具结果', 40, 4, true)
  ])
  const 基线 = 收据('b', [
    段('身份', '系统提示', 80, 8),
    段('旧索引', '系统提示', 15, 1),
    段('本轮 · 用户消息', '本轮', 30, 3),
    段('本轮 · 工具结果 · read_file', '工具结果', 20, 2)
  ])

  const 结果 = 对比上下文(当前, 基线)
  const 状态 = new Map(结果.段差.map((项) => [项.名称, 项]))
  assert.equal(状态.get('身份')?.状态, '增大')
  assert.equal(状态.get('旧索引')?.状态, '消失')
  assert.equal(状态.get('本轮 · 用户消息')?.状态, '缩小')
  assert.equal(状态.get('本轮 · 工具调用 · read_file')?.状态, '新增')
  assert.equal(状态.get('本轮 · 工具结果 · read_file')?.状态, '增大')
  assert.equal(状态.get('本轮 · 工具结果 · read_file')?.截断变化, true)
  assert.equal(状态.has('不存在的段'), false)
})

test('上下文对比：没有基线时，当前段全部视为新增，统计不出现负数', () => {
  const 当前 = 收据('a', [段('身份', '系统提示', 10, 2), 段('本轮 · 用户消息', '本轮', 5, 1)])
  const 结果 = 对比上下文(当前, null)

  assert.equal(结果.差token, 3)
  assert.equal(结果.新增段数, 2)
  assert.equal(结果.消失段数, 0)
  assert.equal(结果.段差.every((项) => 项.状态 === '新增'), true)
})

test('上下文对比：未知来源不会被丢掉，单独进入其他来源', () => {
  const 当前 = 收据('a', [段('身份', '系统提示', 10, 2), 段('新来源', '自定义来源', 5, 1)])
  const 基线 = 收据('b', [段('身份', '系统提示', 10, 2)])

  const 构成 = 汇总上下文构成(当前)
  const 结果 = 对比上下文(当前, 基线)

  assert.equal(构成.some((项) => 项.键 === '其他' && 项.估算token === 1), true)
  assert.equal(结果.段差.some((项) => 项.来源 === '自定义来源'), true)
})

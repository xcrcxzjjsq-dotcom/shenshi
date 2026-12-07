import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  创建运行预算,
  工程Token上限,
  工程步数上限,
  工程时长上限毫秒
} from '../../主进程/智能体/预算'

test('预算为 0 时回落到工程上限，而不是无限', () => {
  const 预算 = 创建运行预算({ maxSteps: 0, maxTokens: 0, maxMs: 0 })
  const 快照 = 预算.快照()
  assert.equal(快照.maxSteps, 工程步数上限)
  assert.equal(快照.maxTokens, 工程Token上限)
  assert.equal(快照.maxMs, 工程时长上限毫秒)
  assert.equal(预算.检查().ok, true)
})

test('用户设置只能收紧，不能超过工程上限', () => {
  const 预算 = 创建运行预算({ maxSteps: 9999, maxTokens: 9_999_999, maxMs: 999 * 60 * 1000 })
  const 快照 = 预算.快照()
  assert.equal(快照.maxSteps, 工程步数上限)
  assert.equal(快照.maxTokens, 工程Token上限)
  assert.equal(快照.maxMs, 工程时长上限毫秒)
})

test('步数超限返回 steps，并给出上限值', () => {
  const 预算 = 创建运行预算({ maxSteps: 2, maxTokens: 1000, maxMs: 60_000 })
  预算.进入步骤()
  预算.进入步骤()
  assert.equal(预算.检查().ok, true)
  预算.进入步骤()
  const 结果 = 预算.检查()
  assert.equal(结果.ok, false)
  assert.equal(结果.code, 'steps')
  assert.match(结果.reason, /2 步/)
})

test('token 超限返回 tokens', () => {
  const 预算 = 创建运行预算({ maxSteps: 10, maxTokens: 100, maxMs: 60_000 })
  预算.记录用量(100)
  assert.equal(预算.检查().ok, true)
  预算.记录用量(101)
  const 结果 = 预算.检查()
  assert.equal(结果.ok, false)
  assert.equal(结果.code, 'tokens')
})

test('时长超限返回 time，断点恢复的初始耗时也计入', () => {
  const 预算 = 创建运行预算(
    { maxSteps: 10, maxTokens: 1000, maxMs: 5 * 60 * 1000 },
    { elapsedMs: 5 * 60 * 1000 + 1 }
  )
  const 结果 = 预算.检查()
  assert.equal(结果.ok, false)
  assert.equal(结果.code, 'time')
  assert.match(结果.reason, /5 分钟/)
})

test('断点恢复从已有步数和 token 继续，不重置余额', () => {
  const 预算 = 创建运行预算(
    { maxSteps: 10, maxTokens: 1000, maxMs: 60_000 },
    { steps: 9, tokens: 990 }
  )
  预算.进入步骤()
  assert.equal(预算.检查().code, undefined)
  预算.进入步骤()
  assert.equal(预算.检查().code, 'steps')
  assert.equal(预算.快照().tokens, 990)
})

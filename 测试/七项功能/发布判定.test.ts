import test from 'node:test'
import assert from 'node:assert/strict'
import {
  发布效果最小样本,
  发布效果显著差,
  效果归属当前版本,
  应自动回滚,
  计算发布效果
} from '../../共享/发布判定'
import type { 发布指标 } from '../../共享/类型'

function 指标(total: number, success: number, successRate: number): 发布指标 {
  return {
    total,
    success,
    failed: Math.max(0, total - success),
    stopped: 0,
    running: 0,
    successRate,
    avgDurationMs: 1000,
    at: 1_700_000_000_000
  }
}

test('发布判定：少于最小样本时明确返回样本不足', () => {
  const 效果 = 计算发布效果('d1', '1.2.3', 指标(100, 90, 90), 指标(104, 94, 90.4))
  assert.equal(效果.新样本, 4)
  assert.equal(效果.结论, '样本不足')
  assert.match(效果.说明, /样本不足/)
  assert.equal(效果.基线成功率, 90)
})

test('发布判定：新增样本成功率达到显著差才判定改善', () => {
  const 效果 = 计算发布效果('d2', '1.2.3', 指标(100, 90, 90), 指标(105, 95, 90.48))
  assert.equal(效果.新样本, 5)
  assert.equal(效果.发布后成功率, 100)
  assert.equal(效果.成功率差, 10)
  assert.equal(效果.结论, '改善')
})

test('发布判定：成功率下降达到显著差才判定变差', () => {
  const 效果 = 计算发布效果('d3', '1.2.3', 指标(100, 90, 90), 指标(105, 91, 86.67))
  assert.equal(效果.新样本, 5)
  assert.equal(效果.发布后成功率, 20)
  assert.equal(效果.成功率差, -70)
  assert.equal(效果.结论, '变差')
})

test('发布判定：差异不足显著差时判定持平', () => {
  const 效果 = 计算发布效果('d4', '1.2.3', 指标(100, 60, 60), 指标(105, 63, 60))
  assert.equal(效果.新样本, 5)
  assert.equal(效果.成功率差, 0)
  assert.equal(效果.结论, '持平')
})

test('发布判定：发布后总量回退时不产生负样本', () => {
  const 效果 = 计算发布效果('d5', '1.2.3', 指标(100, 90, 90), 指标(80, 70, 87.5))
  assert.equal(效果.新样本, 0)
  assert.equal(效果.发布后成功率, 0)
  assert.equal(效果.结论, '样本不足')
})

test('发布判定：自动回滚需要变差、开关开启且不是手动发布', () => {
  assert.equal(应自动回滚({ 结论: '变差' }, true, '进化'), true)
  assert.equal(应自动回滚({ 结论: '变差' }, false, '进化'), false)
  assert.equal(应自动回滚({ 结论: '变差' }, true, '手动'), false)
  assert.equal(应自动回滚({ 结论: '改善' }, true, '进化'), false)
  assert.equal(应自动回滚({ 结论: '样本不足' }, true, '进化'), false)
})

test('发布判定：效果只能记到当前指针仍指向的版本', () => {
  assert.equal(效果归属当前版本('1.2.3', '1.2.3'), true)
  assert.equal(效果归属当前版本('1.2.2', '1.2.3'), false)
  assert.equal(效果归属当前版本(undefined, '1.2.3'), false)
})

test('发布判定：门槛常量保持可解释', () => {
  assert.equal(发布效果最小样本, 5)
  assert.equal(发布效果显著差, 5)
})

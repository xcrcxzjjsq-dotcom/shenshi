import { test } from 'node:test'
import assert from 'node:assert/strict'
import { 令牌授权通过, 提取请求令牌 } from '../../共享/推理鉴权'

test('空令牌一律拒绝，不再把未配置当成免鉴权', () => {
  assert.equal(令牌授权通过({}, ''), false)
  assert.equal(令牌授权通过({ authorization: 'Bearer ' }, ''), false)
  assert.equal(令牌授权通过({ authorization: 'Bearer 任意' }, '   '), false)
})

test('没带令牌的请求被拒绝', () => {
  assert.equal(令牌授权通过({}, 'abc123'), false)
  assert.equal(令牌授权通过({ authorization: 'Bearer' }, 'abc123'), false)
  assert.equal(令牌授权通过({ 'x-api-key': '   ' }, 'abc123'), false)
})

test('Bearer 与 x-api-key 两种方式都能通过', () => {
  assert.equal(令牌授权通过({ authorization: 'Bearer abc123' }, 'abc123'), true)
  assert.equal(令牌授权通过({ authorization: 'bearer abc123' }, 'abc123'), true)
  assert.equal(令牌授权通过({ 'x-api-key': 'abc123' }, 'abc123'), true)
})

test('前缀相同但内容不同的令牌被拒绝', () => {
  assert.equal(令牌授权通过({ authorization: 'Bearer abc124' }, 'abc123'), false)
  assert.equal(令牌授权通过({ authorization: 'Bearer abc12' }, 'abc123'), false)
  assert.equal(令牌授权通过({ authorization: 'Bearer abc1234' }, 'abc123'), false)
})

test('提取请求令牌保留两条通道的优先级', () => {
  assert.equal(提取请求令牌({ authorization: 'Bearer abc123', 'x-api-key': 'other' }), 'abc123')
  assert.equal(提取请求令牌({ 'x-api-key': 'other' }), 'other')
  assert.equal(提取请求令牌({}), '')
})

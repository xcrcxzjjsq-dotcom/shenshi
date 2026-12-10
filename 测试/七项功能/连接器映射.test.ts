import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 转连接器 } from '../../主进程/数据层/连接器映射'

test('连接器映射：合法行保留类型、配置、状态与计数', () => {
  const 连接器 = 转连接器({
    id: 'c1',
    name: '我的 RSS',
    type: 'rss',
    config: '{"feeds":["https://example.com/feed.xml"],"interval":600}',
    enabled: 1,
    last_sync: 1234,
    last_count: 7,
    last_status: '完成',
    last_error: '',
    created_at: 1,
    updated_at: 2
  })
  assert.equal(连接器.id, 'c1')
  assert.equal(连接器.名称, '我的 RSS')
  assert.equal(连接器.类型, 'rss')
  assert.equal(连接器.启用, true)
  assert.equal(连接器.上次同步, 1234)
  assert.equal(连接器.新增数, 7)
  assert.equal(连接器.状态, '完成')
  assert.deepEqual(连接器.配置.feeds, ['https://example.com/feed.xml'])
  assert.equal(连接器.配置.interval, 600)
})

test('连接器映射：未知类型回退文件夹，未知状态回退等待，坏配置回退空对象', () => {
  const 连接器 = 转连接器({
    id: 'c2',
    name: '',
    type: 'unknown',
    config: '{坏 JSON',
    enabled: 0,
    last_sync: Number.NaN,
    last_count: Number.NaN,
    last_status: '爆炸',
    last_error: '旧错误',
    created_at: 0,
    updated_at: 0
  })
  assert.equal(连接器.类型, 'folder')
  assert.equal(连接器.状态, '等待')
  assert.deepEqual(连接器.配置, {})
  assert.equal(连接器.启用, false)
  assert.equal(连接器.上次同步, 0)
  assert.equal(连接器.新增数, 0)
  assert.equal(连接器.错误, '旧错误')
})

test('连接器映射：IMA 类型保留，密钥密文不回传渲染层', () => {
  const 连接器 = 转连接器({
    id: 'c3',
    name: '我的 IMA',
    type: 'ima',
    config: JSON.stringify({
      imaClientId: 'client',
      imaApiKeyCipher: 'cipher',
      imaApiKey: 'should-not-leak',
      imaKnowledgeBaseIds: ['kb1'],
      interval: 3600
    }),
    enabled: 1,
    last_sync: 0,
    last_count: 0,
    last_status: '等待',
    last_error: '',
    created_at: 0,
    updated_at: 0
  })
  assert.equal(连接器.类型, 'ima')
  assert.equal(连接器.配置.imaClientId, 'client')
  assert.deepEqual(连接器.配置.imaKnowledgeBaseIds, ['kb1'])
  assert.equal(连接器.配置.imaHasKey, true)
  assert.equal(连接器.配置.imaApiKey, undefined)
  assert.equal(连接器.配置.imaApiKeyCipher, undefined)
})

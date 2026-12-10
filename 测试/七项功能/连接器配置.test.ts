import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 解析配置, 规范配置 } from '../../主进程/数据层/连接器配置'

test('连接器配置：非法或非对象 JSON 退回空配置', () => {
  assert.deepEqual(解析配置(''), {})
  assert.deepEqual(解析配置('{oops'), {})
  assert.deepEqual(解析配置('null'), {})
  assert.deepEqual(解析配置('"文本"'), {})
  assert.deepEqual(解析配置('{"vaultPath":"/v"}'), { vaultPath: '/v' })
})

test('连接器配置：缺省间隔为 300 秒，越界被夹紧', () => {
  assert.equal(规范配置(undefined).interval, 300)
  assert.equal(规范配置({}).interval, 300)
  assert.equal(规范配置({ interval: 1 }).interval, 60)
  assert.equal(规范配置({ interval: 999_999 }).interval, 86_400)
  assert.equal(规范配置({ interval: Number.NaN }).interval, 300)
  assert.equal(规范配置({ interval: 600.4 }).interval, 600)
})

test('连接器配置：路径与令牌去空格并截断', () => {
  const 配置 = 规范配置({
    vaultPath: '  /vault  ',
    watchPath: '  /watch ',
    integrationToken: `  ${'t'.repeat(600)}  `
  })
  assert.equal(配置.vaultPath, '/vault')
  assert.equal(配置.watchPath, '/watch')
  assert.equal(配置.integrationToken?.length, 500)
})

test('连接器配置：订阅地址去空、去重空格并限量 50 条', () => {
  const feeds = Array.from({ length: 60 }, (_, i) => ` https://e.example/${i} `)
  const 配置 = 规范配置({ feeds: ['', '  ', ...feeds] as string[] })
  assert.equal(配置.feeds?.length, 50)
  assert.equal(配置.feeds?.[0], 'https://e.example/0')
})

test('连接器配置：Notion 数据库 id 清洗并限量', () => {
  const 配置 = 规范配置({ databaseIds: [' db1 ', '', 'db2'] })
  assert.deepEqual(配置.databaseIds, ['db1', 'db2'])
})

test('连接器配置：IMA 字段清洗、限量且不保留内部密文字段', () => {
  const 配置 = 规范配置({
    imaClientId: '  client-id  ',
    imaApiKey: '  secret  ',
    imaApiKeyCipher: 'cipher',
    imaHasKey: true,
    imaKnowledgeBaseIds: [' kb1 ', '', 'kb2', 'kb1']
  })
  assert.equal(配置.imaClientId, 'client-id')
  assert.equal(配置.imaApiKey, 'secret')
  assert.deepEqual(配置.imaKnowledgeBaseIds, ['kb1', 'kb2', 'kb1'])
  assert.equal(配置.imaApiKeyCipher, undefined)
  assert.equal(配置.imaHasKey, undefined)
})

test('连接器配置：未知字段不会写进规范配置', () => {
  const 配置 = 规范配置({ vaultPath: '/v', 未知字段: 'x' } as never)
  assert.deepEqual(Object.keys(配置).sort(), ['interval', 'vaultPath'])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { 脱敏文本, 脱敏值, 脱敏设置 } from '../../共享/脱敏'

test('文本脱敏覆盖 Bearer、sk- 密钥与 URL 查询参数', () => {
  const 原文 = [
    'Authorization: Bearer sk-abcdefghijklmnop',
    'apiKey=super-secret-value',
    'password: hunter2hunter2',
    'https://example.com/cb?token=abc123secret&x=1'
  ].join('\n')
  const 结果 = 脱敏文本(原文)
  assert.ok(!结果.includes('sk-abcdefghijklmnop'))
  assert.ok(!结果.includes('super-secret-value'))
  assert.ok(!结果.includes('hunter2hunter2'))
  assert.ok(!结果.includes('abc123secret'))
  assert.ok(结果.includes('[已隐藏]'))
})

test('对象脱敏掩码敏感键并隐藏请求头/环境变量', () => {
  const 结果 = 脱敏值({
    apiKey: 'sk-1234567890abcdef',
    视频ApiKey: 'video-secret-123456',
    自有网关: { 网关: { 令牌: 'gateway-token-123456' } },
    推理MCP配置: JSON.stringify({ env: { CUSTOM_SECRET: 'abc' }, headers: { 'X-Token': 'xyz' } }),
    普通字段: '保留'
  }) as Record<string, any>
  assert.ok(String(结果.apiKey).includes('****'))
  assert.ok(String(结果.视频ApiKey).includes('****'))
  assert.ok(String(结果.自有网关.网关.令牌).includes('****'))
  assert.equal(结果.推理MCP配置.env.CUSTOM_SECRET, '[已隐藏]')
  assert.equal(结果.推理MCP配置.headers['X-Token'], '[已隐藏]')
  assert.equal(结果.普通字段, '保留')
})

test('外部市场配置字符串会被解析并隐藏令牌', () => {
  const 设置 = {
    外部市场配置: JSON.stringify({ items: [{ 名称: '市场', 令牌: 'market-token-123456', 请求头: { Authorization: 'Bearer abc' } }] })
  }
  const 结果 = 脱敏设置(设置) as Record<string, any>
  const 市场 = 结果.外部市场配置
  assert.ok(String(市场.items[0].令牌).includes('****'))
  assert.equal(市场.items[0].请求头.Authorization, '[已隐藏]')
})

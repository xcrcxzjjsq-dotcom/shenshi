import { test } from 'node:test'
import assert from 'node:assert/strict'
import { 供应商地址键 } from '../../共享/供应商地址'

test('供应商地址键忽略末尾斜杠与首尾空白', () => {
  assert.equal(供应商地址键(' https://ark.cn-beijing.volces.com/api/v3/ '), 'https://ark.cn-beijing.volces.com/api/v3')
  assert.equal(供应商地址键('https://ark.cn-beijing.volces.com/api/v3'), 'https://ark.cn-beijing.volces.com/api/v3')
})

test('供应商地址键忽略域名大小写，保留路径大小写', () => {
  assert.equal(供应商地址键('HTTPS://API.Example.COM/V1'), 'https://api.example.com/V1')
})

test('供应商地址键统一根地址与默认端口', () => {
  assert.equal(供应商地址键('https://api.example.com:443/'), 供应商地址键('https://api.example.com'))
})

test('供应商地址键对空值与非法地址安全降级', () => {
  assert.equal(供应商地址键('   '), '')
  assert.equal(供应商地址键('not a url///'), 'not a url')
})

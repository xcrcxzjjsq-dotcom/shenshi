import assert from 'node:assert/strict'
import test from 'node:test'
import { 格式token, 计算消耗速度, 计算成功率, 计算负载等级, 格式余额, 额度标签 } from '../../共享/模型指标'

test('token 数按 K/M 展示，非法值归零', () => {
  assert.equal(格式token(0), '0')
  assert.equal(格式token(999), '999')
  assert.equal(格式token(1200), '1.2K')
  assert.equal(格式token(12500), '13K')
  assert.equal(格式token(1_500_000), '1.5M')
  assert.equal(格式token(Number.NaN), '0')
  assert.equal(格式token(-100), '0')
})

test('近 5 分钟 token 换算为每分钟速度', () => {
  assert.equal(计算消耗速度(0), 0)
  assert.equal(计算消耗速度(50), 10)
  assert.equal(计算消耗速度(123, 5), 24.6)
  assert.equal(计算消耗速度(-50), 0)
})

test('成功率只按已完成请求计算，没有请求时为未知', () => {
  assert.equal(计算成功率(0, 0), null)
  assert.equal(计算成功率(5, 5), 100)
  assert.equal(计算成功率(3, 5), 60)
  assert.equal(计算成功率(9, 5), 100)
})

test('本机负载按活跃请求、近期请求和本机日上限分级', () => {
  assert.equal(计算负载等级(0, 0, 0, 0), '空闲')
  assert.equal(计算负载等级(0, 1, 1, 0), '轻载')
  assert.equal(计算负载等级(1, 0, 0, 0), '中载')
  assert.equal(计算负载等级(0, 10, 0, 0), '中载')
  assert.equal(计算负载等级(0, 50, 0, 0), '高载')
  assert.equal(计算负载等级(3, 0, 0, 0), '高载')
  assert.equal(计算负载等级(0, 1, 60, 100), '中载')
  assert.equal(计算负载等级(0, 1, 80, 100), '高载')
})

test('余额按币种显示，未提供不编造数值', () => {
  assert.equal(格式余额(null, 'CNY'), '未提供')
  assert.equal(格式余额(110, 'CNY'), '¥110.00')
  assert.equal(格式余额(49.5, 'USD'), '$49.50')
  assert.equal(格式余额(1200, 'USD'), '$1200')
  assert.equal(格式余额(20, 'credits'), '20.00 credits')
  assert.equal(格式余额(20, 'EUR'), '20.00 EUR')
})

test('额度来源标签明确区分供应商与本机', () => {
  assert.equal(额度标签('响应头'), '供应商响应头')
  assert.equal(额度标签('官方接口'), '供应商官方接口')
  assert.equal(额度标签('本机额度'), '本机额度')
  assert.equal(额度标签(''), '未提供')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  默认维护自动设置,
  规范维护自动设置,
  规范维护状态,
  是活动维护工单,
  是合法维护跳转,
  候选属于维护版本,
  追加维护处理记录
} from '../../共享/维护规则'

test('维护调度默认保守：自动巡检开，自动验证和自动发布关', () => {
  assert.deepEqual(默认维护自动设置, {
    启用: true,
    间隔小时: 6,
    首次延迟秒: 45,
    自动验证: false,
    自动发布: false
  })
})

test('维护调度收口：非法值回默认，周期夹在 1–24 小时', () => {
  assert.deepEqual(规范维护自动设置(null), 默认维护自动设置)
  assert.deepEqual(
    规范维护自动设置({ 启用: '是', 间隔小时: 0, 首次延迟秒: 1, 自动验证: 1, 自动发布: '否' }),
    { 启用: true, 间隔小时: 1, 首次延迟秒: 5, 自动验证: false, 自动发布: false }
  )
  assert.deepEqual(
    规范维护自动设置({ 启用: false, 间隔小时: 99, 首次延迟秒: 9999, 自动验证: true, 自动发布: true }),
    { 启用: false, 间隔小时: 24, 首次延迟秒: 600, 自动验证: true, 自动发布: true }
  )
  assert.equal(
    规范维护自动设置({ 自动验证: false, 自动发布: true }).自动发布,
    false,
    '自动发布不能在未开启自动验证时单独打开'
  )
})

test('工单状态收口：未知状态不污染状态机', () => {
  assert.equal(规范维护状态('待验证'), '待验证')
  assert.equal(规范维护状态('已发布'), '待处理')
  assert.equal(规范维护状态(undefined), '待处理')
})

test('工单状态机：只允许向前推进或回到待处理，已解决不能偷偷回到分析中', () => {
  assert.equal(是合法维护跳转('待处理', '分析中'), true)
  assert.equal(是合法维护跳转('待处理', '待验证'), true)
  assert.equal(是合法维护跳转('待验证', '已解决'), true)
  assert.equal(是合法维护跳转('待发布', '已解决'), true)
  assert.equal(是合法维护跳转('已解决', '待处理'), true)
  assert.equal(是合法维护跳转('已忽略', '待处理'), true)
  assert.equal(是合法维护跳转('已解决', '分析中'), false)
  assert.equal(是合法维护跳转('已忽略', '待发布'), false)
  assert.equal(是合法维护跳转('待处理', '待处理'), true, '相同状态是幂等更新，不算非法跳转')
})

test('活动工单只排除已解决和已忽略', () => {
  assert.equal(是活动维护工单({ 状态: '待处理' }), true)
  assert.equal(是活动维护工单({ 状态: '待验证' }), true)
  assert.equal(是活动维护工单({ 状态: '已解决' }), false)
  assert.equal(是活动维护工单({ 状态: '已忽略' }), false)
})

test('自动发布候选必须和工单绑定的改造版本一致', () => {
  assert.equal(候选属于维护版本('v-1', { 版本id: 'v-1' }), true)
  assert.equal(候选属于维护版本('v-1', { 版本id: 'v-2' }), false)
  assert.equal(候选属于维护版本('v-1', {}), false, '旧候选没有版本id时不能自动发布')
  assert.equal(候选属于维护版本('', { 版本id: '' }), false)
  assert.equal(候选属于维护版本(undefined, null), false)
})

test('处理记录追加：动作和说明限长，只保留最近 20 条', () => {
  let 记录 = 追加维护处理记录(undefined, '  创建  ', '  由维护台同步生成  ')
  assert.equal(记录.length, 1)
  assert.equal(记录[0].动作, '创建')
  assert.equal(记录[0].说明, '由维护台同步生成')

  记录 = 追加维护处理记录(记录, '', '空动作不写')
  assert.equal(记录.length, 1)

  for (let 序 = 0; 序 < 25; 序 += 1) {
    记录 = 追加维护处理记录(记录, `动作${序}`.repeat(30), `说明${序}`.repeat(80))
  }
  assert.equal(记录.length, 20)
  assert.equal(记录[记录.length - 1].动作.length, 40)
  assert.equal(记录[记录.length - 1].说明?.length, 300)
})

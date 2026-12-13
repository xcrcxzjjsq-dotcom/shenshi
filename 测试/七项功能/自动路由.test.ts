import { test } from 'node:test'
import assert from 'node:assert/strict'
import { 判断自动路由, 解析网关路由头, 路由意图中文, 路由模式中文, 路由说明, 修复网关头文本 } from '../../共享/自动路由'

test('自动路由：网关聊天、网关运行和云端模型缺一不可，并给出可处理原因', () => {
  assert.deepEqual(判断自动路由({ 使用网关聊天: false, 网关运行中: true, 云端模型数: 1 }), {
    可用: false,
    原因: '先在设置 → 模型 → 网关聊天里开启「使用网关聊天」'
  })
  assert.deepEqual(判断自动路由({ 使用网关聊天: true, 网关运行中: false, 云端模型数: 1 }), {
    可用: false,
    原因: '自有网关未运行，请先在设置 → 模型 → 网关聊天启动'
  })
  assert.deepEqual(判断自动路由({ 使用网关聊天: true, 网关运行中: true, 云端模型数: 0 }), {
    可用: false,
    原因: '没有启用的云端对话模型'
  })
  assert.deepEqual(判断自动路由({ 使用网关聊天: true, 网关运行中: true, 云端模型数: 2 }), {
    可用: true,
    原因: ''
  })
})

test('自动路由：意图和模式翻成中文，未知值保留原样', () => {
  assert.equal(路由意图中文('code'), '代码')
  assert.equal(路由意图中文('REASONING'), '推理')
  assert.equal(路由意图中文('simple'), '轻量')
  assert.equal(路由意图中文('unknown-intent'), 'unknown-intent')
  assert.equal(路由意图中文(''), '未提供')
  assert.equal(路由模式中文('auto'), '自动')
  assert.equal(路由模式中文('fixed'), '固定')
  assert.equal(路由模式中文('explicit'), '指定')
})

test('自动路由：回复旁的说明包含选中模型、意图、置信度、级联和回退', () => {
  assert.equal(
    路由说明({ 模式: 'auto', 选中: 'qwen3.8-max', 意图: 'code', 置信度: 0.92, 级联: true }),
    '网关自动 → qwen3.8-max｜意图 代码 92% · 级联'
  )
  assert.equal(
    路由说明({ 模式: 'auto', 选中: 'qwen3.8-max', 意图: 'reasoning', 回退: true }),
    '网关自动 → qwen3.8-max｜意图 推理 · 已回退'
  )
  assert.equal(
    路由说明({ 模式: 'auto', 选中: '', 意图: '', 影子: 'simple' }),
    '网关自动 → 未选定｜意图 未提供 · 影子 simple'
  )
})

test('自动路由：只解析带意图的网关头，并识别级联标记', () => {
  const 头 = new Headers({
    'x-xiaom-route-mode': 'auto',
    'x-xiaom-route-intent': 'code',
    'x-xiaom-route-confidence': '0.86',
    'x-xiaom-route-selected': 'kimi-k3',
    'x-xiaom-route-cascade': 'true',
    'x-xiaom-route-shadow': 'simple'
  })
  assert.deepEqual(解析网关路由头(头), {
    模式: 'auto',
    意图: 'code',
    选中: 'kimi-k3',
    置信度: 0.86,
    级联: true,
    影子: 'simple'
  })
  assert.equal(解析网关路由头(new Headers({ 'x-xiaom-route-selected': 'kimi-k3' })), null)
  assert.deepEqual(
    解析网关路由头(new Headers({ 'x-xiaom-route-intent': 'reasoning', 'x-xiaom-route-cascade': '0' })),
    { 模式: 'auto', 意图: 'reasoning', 选中: '', 置信度: NaN, 级联: false, 影子: '' }
  )
})

test('自动路由：中文模型 id 按字节还原，ASCII 保持不变', () => {
  const 原文 = '模型_2c2edf7dd97c405c/Qwen3.8-Flash-Next'
  const 字节 = new TextEncoder().encode(原文)
  const 乱码 = String.fromCharCode(...字节)
  assert.notEqual(乱码, 原文)
  assert.equal(修复网关头文本(乱码), 原文)
  assert.equal(修复网关头文本('kimi-k3'), 'kimi-k3')
  assert.equal(修复网关头文本('已经正常的中文'), '已经正常的中文')
})

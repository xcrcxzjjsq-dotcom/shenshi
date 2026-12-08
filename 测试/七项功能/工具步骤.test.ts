import assert from 'node:assert/strict'
import test from 'node:test'
import { 是否真实工具步骤 } from '../../主进程/模型/工具步骤'

test('模型推理步骤不算工具步骤', () => {
  assert.equal(是否真实工具步骤({ tool: '模型' }), false)
  assert.equal(是否真实工具步骤({ tool: ' 模型 ' }), false)
  assert.equal(是否真实工具步骤({ tool: '' }), false)
  assert.equal(是否真实工具步骤({ tool: null }), false)
})

test('真实工具调用算工具步骤，包含失败调用', () => {
  assert.equal(是否真实工具步骤({ tool: 'read_file' }), true)
  assert.equal(是否真实工具步骤({ tool: '终端执行' }), true)
  assert.equal(是否真实工具步骤({ tool: 'write_file' }), true)
})

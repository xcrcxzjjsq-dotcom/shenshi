import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  保留手工Provider,
  清理应用托管路由,
  是应用托管Provider
} from '../../主进程/自有网关/同步策略'

test('网关同步：剔除 m-* 与 模型_* 两类应用托管 Provider', () => {
  const 列表 = [
    { id: 'openai', notes: '内置预设' },
    { id: 'm-f60820ad', notes: '' },
    { id: '模型_740ee9eb2b884144', notes: '' },
    { id: '自定义', notes: '神识模型库同步：某模型' },
    { id: 'manual', notes: '我手工加的' }
  ]
  assert.deepEqual(
    保留手工Provider(列表).map((项) => 项.id),
    ['openai', 'manual']
  )
})

test('网关同步：应用托管判定同时覆盖 id 前缀与同步备注', () => {
  assert.equal(是应用托管Provider({ id: 'm-abc' }), true)
  assert.equal(是应用托管Provider({ id: '模型_abc' }), true)
  assert.equal(是应用托管Provider({ id: '自定义', notes: '神识模型库同步：模型' }), true)
  assert.equal(是应用托管Provider({ id: 'openai', notes: '内置预设' }), false)
})

test('网关同步：清理应用托管旧路由，保留手工与稳定别名', () => {
  const 路由 = {
    'openai': ['openai/gpt-4o'],
    'm-f60820ad': ['m-f60820ad/mock-stream'],
    '模型_740ee9eb2b884144': ['模型_740ee9eb2b884144/glm-4'],
    'app-current': ['m-f60820ad/mock-stream'],
    'xiaom-current': ['m-f60820ad/mock-stream'],
    '手工路由': ['manual/demo']
  }
  assert.deepEqual(Object.keys(清理应用托管路由(路由)).sort(), [
    'app-current',
    'openai',
    'xiaom-current',
    '手工路由'
  ].sort())
})

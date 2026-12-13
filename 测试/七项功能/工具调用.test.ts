import assert from 'node:assert/strict'
import test from 'node:test'
import { 从消息取工具调用 } from '../../共享/工具调用'
import type { 消息 } from '../../共享/类型'

function 造消息(补: Partial<消息> & Pick<消息, 'id' | 'role' | 'createdAt'>): 消息 {
  return {
    conversationId: '会话-1',
    content: '',
    reasoning: null,
    toolCalls: null,
    toolCallId: null,
    toolName: null,
    ...补
  }
}

test('按 toolCallId 配对助手调用与工具结果，耗时取两条消息的真实时刻', () => {
  const 结果 = 从消息取工具调用([
    造消息({
      id: 'a1',
      role: 'assistant',
      createdAt: 1000,
      toolCalls: [
        { id: 'c1', name: 'use_skill', arguments: '{}' },
        { id: 'c2', name: 'read_file', arguments: '{}' }
      ]
    }),
    造消息({ id: 't1', role: 'tool', createdAt: 1111, toolCallId: 'c1', toolName: 'use_skill', content: '已载入技能' }),
    造消息({ id: 't2', role: 'tool', createdAt: 1210, toolCallId: 'c2', toolName: 'read_file', content: '已读取 12 行' })
  ])
  assert.equal(结果.length, 2)
  assert.deepEqual(
    结果.map((项) => [项.name, 项.status, 项.durationMs, 项.summary]),
    [
      ['use_skill', 'done', 111, '已载入技能'],
      ['read_file', 'done', 210, '已读取 12 行']
    ]
  )
})

test('失败结果按失败态收口，且不把同名未配对调用错配到已结束项', () => {
  const 结果 = 从消息取工具调用([
    造消息({ id: 'a1', role: 'assistant', createdAt: 2000, toolCalls: [{ id: 'c1', name: 'write_docx', arguments: '{}' }] }),
    造消息({ id: 't1', role: 'tool', createdAt: 2050, toolName: 'write_docx', content: '⛔ 目标目录不可写' }),
    造消息({ id: 't2', role: 'tool', createdAt: 2060, toolName: 'write_docx', content: '迟到结果' })
  ])
  assert.equal(结果.length, 1)
  assert.equal(结果[0].status, 'failed')
  assert.equal(结果[0].durationMs, 50)
  assert.equal(结果[0].summary, '⛔ 目标目录不可写')
})

test('没有 toolCallId 时按同名顺序配对，孤立结果被忽略', () => {
  const 结果 = 从消息取工具调用([
    造消息({ id: 'a1', role: 'assistant', createdAt: 3000, toolCalls: [{ id: '', name: 'read_file', arguments: '{}' }] }),
    造消息({ id: 't0', role: 'tool', createdAt: 3010, toolName: 'write_docx', content: '孤立结果' }),
    造消息({ id: 't1', role: 'tool', createdAt: 3040, toolName: 'read_file', content: '正文' })
  ])
  assert.equal(结果.length, 1)
  assert.equal(结果[0].id, 'read_file:0')
  assert.equal(结果[0].durationMs, 40)
})

test('单次运行最多保留 80 条调用，超出部分不进入快照', () => {
  const 调用 = Array.from({ length: 90 }, (_, 序) => ({ id: `c${序}`, name: 'read_file', arguments: '{}' }))
  const 结果 = 从消息取工具调用([造消息({ id: 'a1', role: 'assistant', createdAt: 4000, toolCalls: 调用 })])
  assert.equal(结果.length, 80)
  assert.equal(结果[79].id, 'c79')
})

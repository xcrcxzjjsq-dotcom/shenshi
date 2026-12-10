import assert from 'node:assert/strict'
import test from 'node:test'
import { 构建对话渲染项, 过程工具数, 过程耗时毫秒, 美化过程文本 } from '../../共享/过程聚合'
import type { 消息 } from '../../共享/类型'

function 造消息(补: Partial<消息> & Pick<消息, 'id' | 'role' | 'createdAt'>): 消息 {
  return {
    conversationId: '会话',
    content: '',
    reasoning: null,
    toolCalls: null,
    toolCallId: null,
    toolName: null,
    ...补
  }
}

const 选项 = { 显示工具: true, 显示思考: true }

test('过程文本只格式化完整 JSON，命令输出保持原样', () => {
  assert.equal(美化过程文本('{"a":1,"b":[2,3]}'), '{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}')
  assert.equal(美化过程文本('not json'), 'not json')
  assert.equal(美化过程文本('  '), '')
})

test('同一轮的工具、思考与说明聚合成一条过程，最终回答保留在末尾', () => {
  const 消息们: 消息[] = [
    造消息({ id: 'u1', role: 'user', content: '查一下配置', createdAt: 1000, runId: 'run-1' }),
    造消息({
      id: 'a1',
      role: 'assistant',
      content: '我先看一下配置文件。',
      reasoning: '需要先确认路径',
      createdAt: 1100,
      toolCalls: [{ id: 't1', name: 'read_file', arguments: '{"path":"a.json"}' }]
    }),
    造消息({ id: 'r1', role: 'tool', toolCallId: 't1', toolName: 'read_file', content: '{"ok":true}', createdAt: 1300 }),
    造消息({ id: 'a2', role: 'assistant', content: '配置正常。', reasoning: '结果没有异常', createdAt: 1400 })
  ]

  const 项 = 构建对话渲染项(消息们, 选项)
  assert.deepEqual(项.map((条目) => 条目.类型), ['消息', '过程组', '消息'])
  const 过程项 = 项[1]
  assert.equal(过程项.类型, '过程组')
  if (过程项.类型 !== '过程组') return
  assert.deepEqual(过程项.过程.步骤.map((步骤) => 步骤.类型), ['思考', '说明', '工具', '思考'])
  assert.equal(过程工具数(过程项.过程), 1)
  assert.equal(过程耗时毫秒(过程项.过程), 300)
  assert.equal(过程项.过程.状态, '完成')
  assert.equal(过程项.过程.运行id, 'run-1')
  const 答案 = 项[2]
  assert.equal(答案.类型, '消息')
  if (答案.类型 !== '消息') return
  assert.equal(答案.消息.content, '配置正常。')
  assert.equal(答案.消息.reasoning, '')
})

test('工具没有结果或结果以禁止符开头时标记为未执行', () => {
  const 消息们: 消息[] = [
    造消息({ id: 'u1', role: 'user', content: '跑一下', createdAt: 1 }),
    造消息({
      id: 'a1',
      role: 'assistant',
      createdAt: 2,
      toolCalls: [
        { id: 't1', name: '终端执行', arguments: '{}' },
        { id: 't2', name: '终端执行', arguments: '{}' }
      ]
    }),
    造消息({ id: 'r1', role: 'tool', toolCallId: 't1', content: '⛔ 已被规则拦截', createdAt: 3 })
  ]

  const 项 = 构建对话渲染项(消息们, 选项)
  const 过程项 = 项.find((条目) => 条目.类型 === '过程组')
  assert.ok(过程项 && 过程项.类型 === '过程组')
  if (!过程项 || 过程项.类型 !== '过程组') return
  assert.deepEqual(过程项.过程.步骤.map((步骤) => (步骤.类型 === '工具' ? 步骤.状态 : 步骤.类型)), ['未执行', '未执行'])
  assert.equal(过程项.过程.状态, '失败')
})

test('关闭工具或思考后对应步骤不进入过程组', () => {
  const 消息们: 消息[] = [
    造消息({ id: 'u1', role: 'user', content: '查', createdAt: 1 }),
    造消息({
      id: 'a1',
      role: 'assistant',
      content: '处理中',
      reasoning: '想一想',
      createdAt: 2,
      toolCalls: [{ id: 't1', name: 'read_file', arguments: '{}' }]
    }),
    造消息({ id: 'r1', role: 'tool', toolCallId: 't1', content: 'ok', createdAt: 3 }),
    造消息({ id: 'a2', role: 'assistant', content: '完成', createdAt: 4 })
  ]

  const 只看工具 = 构建对话渲染项(消息们, { 显示工具: true, 显示思考: false })
  const 工具组 = 只看工具.find((条目) => 条目.类型 === '过程组')
  assert.ok(工具组 && 工具组.类型 === '过程组')
  if (!工具组 || 工具组.类型 !== '过程组') return
  assert.deepEqual(工具组.过程.步骤.map((步骤) => 步骤.类型), ['说明', '工具'])

  const 只看思考 = 构建对话渲染项(消息们, { 显示工具: false, 显示思考: true })
  const 思考组 = 只看思考.find((条目) => 条目.类型 === '过程组')
  assert.ok(思考组 && 思考组.类型 === '过程组')
  if (!思考组 || 思考组.类型 !== '过程组') return
  assert.deepEqual(思考组.过程.步骤.map((步骤) => 步骤.类型), ['思考', '说明'])
})

test('两个用户轮次分别聚合，不串到同一条过程卡', () => {
  const 消息们: 消息[] = [
    造消息({ id: 'u1', role: 'user', content: '第一轮', createdAt: 1 }),
    造消息({ id: 'a1', role: 'assistant', content: '第一轮回答', createdAt: 2 }),
    造消息({ id: 'u2', role: 'user', content: '第二轮', createdAt: 3 }),
    造消息({ id: 'a2', role: 'assistant', content: '第二轮回答', createdAt: 4 })
  ]
  const 项 = 构建对话渲染项(消息们, 选项)
  assert.deepEqual(项.map((条目) => 条目.类型), ['消息', '消息', '消息', '消息'])
})

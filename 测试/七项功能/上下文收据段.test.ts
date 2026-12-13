import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 拆分上下文段 } from '../../主进程/模型/上下文收据段'
import type { 消息负载 } from '../../主进程/模型/客户端'

function 消息(role: 消息负载['role'], 内容: string, 额外: Partial<消息负载> = {}): 消息负载 {
  return { role, content: 内容, ...额外 }
}

test('上下文收据段：系统章节之外，还按历史/本轮与工具输入输出归因', () => {
  const 负载: 消息负载[] = [
    消息('system', '## 身份\n你是助手'),
    消息('user', '旧问题'),
    消息('assistant', '旧回答'),
    消息('user', '当前问题'),
    消息('assistant', '准备调用', {
      tool_calls: [
        {
          id: 'c1',
          type: 'function',
          function: { name: 'read_file', arguments: '{"path":"a.txt"}' }
        }
      ]
    }),
    消息('tool', '文件内容……（上下文超出预算，已截断）', { tool_call_id: 'c1' })
  ]
  const 段 = 拆分上下文段(负载, '## 身份\n你是助手')
  const 名称 = 段.map((项) => 项.名称)

  assert.ok(名称.some((项) => 项 === '身份'))
  assert.ok(名称.includes('历史 · 用户消息'))
  assert.ok(名称.includes('本轮 · 用户消息'))
  assert.ok(名称.some((项) => 项.startsWith('本轮 · 工具调用 · read_file')))
  const 工具结果 = 段.find((项) => 项.名称.startsWith('本轮 · 工具结果 · read_file'))
  assert.ok(工具结果)
  assert.equal(工具结果?.截断, true)
  assert.equal(工具结果?.来源, '工具结果')
  assert.ok(段.every((项) => 项.字符数 >= 0 && 项.估算token >= 0))
})

test('上下文收据段：同名工具重复调用合并计数，且不重复统计 system 消息', () => {
  const 负载: 消息负载[] = [
    消息('system', '## 身份\n你是助手'),
    消息('user', '当前问题'),
    消息('assistant', '', {
      tool_calls: [
        { id: 'c1', type: 'function', function: { name: 'fetch_url', arguments: '{"url":"a"}' } },
        { id: 'c2', type: 'function', function: { name: 'fetch_url', arguments: '{"url":"b"}' } }
      ]
    }),
    消息('tool', '结果 A', { tool_call_id: 'c1' }),
    消息('tool', '结果 B', { tool_call_id: 'c2' })
  ]
  const 段 = 拆分上下文段(负载, '## 身份\n你是助手')
  const 调用参数 = 段.find((项) => 项.名称.includes('工具调用 · fetch_url'))
  const 工具结果 = 段.find((项) => 项.名称.includes('工具结果 · fetch_url'))

  assert.equal(调用参数?.名称, '本轮 · 工具调用 · fetch_url ×2')
  assert.equal(工具结果?.名称, '本轮 · 工具结果 · fetch_url ×2')
  assert.equal(段.filter((项) => 项.来源 === '系统提示').length, 1)
})

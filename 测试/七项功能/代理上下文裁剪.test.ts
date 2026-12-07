import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 估算文本token, 估算消息token, 裁剪上下文 } from '../../主进程/模型/上下文裁剪'
import type { 消息负载 } from '../../主进程/模型/客户端'

function 消息(role: 消息负载['role'], 内容: string): 消息负载 {
  return { role, content: 内容 }
}

test('上下文裁剪：token 估算按汉字与四分之一字符计', () => {
  assert.equal(估算文本token('abcd'), 1)
  assert.equal(估算文本token('中文'), 2)
  assert.equal(估算文本token('中a'), 2)
  assert.equal(估算文本token(''), 0)
  assert.equal(估算消息token(消息('user', '你好')), 6)
})

test('上下文裁剪：预算充足时原样保留，省略数为 0', () => {
  const 负载: 消息负载[] = [
    消息('system', '你是助手'),
    消息('user', '第一问'),
    消息('assistant', '第一答'),
    消息('user', '第二问'),
    消息('assistant', '第二答'),
    消息('user', '第三问')
  ]
  const 结果 = 裁剪上下文(负载, 100_000)
  assert.equal(结果.省略数, 0)
  assert.deepEqual(
    结果.列表.map((项) => 项.content),
    负载.map((项) => 项.content)
  )
})

test('上下文裁剪：预算不足时保留 system 与当前轮，丢弃更早轮次', () => {
  const 长答 = '旧'.repeat(4000)
  const 负载: 消息负载[] = [
    消息('system', '你是助手'),
    消息('user', '第一问'),
    消息('assistant', 长答),
    消息('user', '第二问'),
    消息('assistant', 长答),
    消息('user', '当前问题')
  ]
  const 结果 = 裁剪上下文(负载, 200)
  assert.equal(结果.列表[0].role, 'system')
  assert.equal(结果.列表[结果.列表.length - 1].role, 'user')
  assert.equal(结果.列表[结果.列表.length - 1].content, '当前问题')
  assert.ok(结果.省略数 > 0)
  assert.ok(结果.列表.length < 负载.length)
})

test('上下文裁剪：当前轮自身超预算时压缩但绝不丢弃', () => {
  const 负载: 消息负载[] = [
    消息('system', '你是助手'),
    消息('user', '长'.repeat(3000))
  ]
  const 结果 = 裁剪上下文(负载, 100)
  const 末条 = 结果.列表[结果.列表.length - 1]
  assert.equal(末条.role, 'user')
  assert.match(String(末条.content), /已截断/)
  assert.equal(结果.省略数, 0)
})

test('上下文裁剪：没有 user 消息时原样返回', () => {
  const 负载: 消息负载[] = [消息('system', '你是助手'), 消息('assistant', '你好')]
  const 结果 = 裁剪上下文(负载, 10)
  assert.equal(结果.省略数, 0)
  assert.equal(结果.列表.length, 2)
})

test('上下文裁剪：图片消息按固定预算估算', () => {
  const 带图: 消息负载 = {
    role: 'user',
    content: [
      { type: 'text', text: '看图' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,xxx' } }
    ]
  }
  assert.ok(估算消息token(带图) >= 1200)
})

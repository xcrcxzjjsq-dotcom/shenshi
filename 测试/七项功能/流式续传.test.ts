import { test } from 'node:test'
import assert from 'node:assert/strict'
import { 网关续传地址, 续接回放 } from '../../主进程/模型中枢/流式续传'

test('网关续传地址：从 /v1 与 /v1/chat/completions 都落到 /v1/xiaom/streams/{id}/resume', () => {
  assert.equal(
    网关续传地址('http://127.0.0.1:19000/v1', 'abc'),
    'http://127.0.0.1:19000/v1/xiaom/streams/abc/resume?from_seq=0'
  )
  assert.equal(
    网关续传地址('http://127.0.0.1:19000/v1/chat/completions?x=1', 'a b'),
    'http://127.0.0.1:19000/v1/xiaom/streams/a%20b/resume?from_seq=0'
  )
})

test('续接回放：跳过已经显示的正文，只返回新增部分', () => {
  assert.equal(续接回放('你好', '你好', 0), '')
  assert.equal(续接回放('你好', '你好，世界', '你好'.length), '，世界')
  assert.equal(续接回放('你好，', '你好，世界', '你好，'.length), '世界')
  // 回放块边界与首轮不同，但按字符数续接仍然只追加尾部
  assert.equal(续接回放('你好，世', '你好，世界', '你好，'.length), '界')
})

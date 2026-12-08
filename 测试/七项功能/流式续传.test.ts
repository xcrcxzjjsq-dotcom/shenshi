import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  网关续传地址,
  续接回放,
  SSE解析器,
  解析SSE块,
  解析事件序号
} from '../../主进程/模型中枢/流式续传'

test('网关续传地址：从 /v1 与 /v1/chat/completions 都落到 /v1/xiaom/streams/{id}/resume', () => {
  assert.equal(
    网关续传地址('http://127.0.0.1:19000/v1', 'abc'),
    'http://127.0.0.1:19000/v1/xiaom/streams/abc/resume?from_seq=0'
  )
  assert.equal(
    网关续传地址('http://127.0.0.1:19000/v1/chat/completions?x=1', 'a b'),
    'http://127.0.0.1:19000/v1/xiaom/streams/a%20b/resume?from_seq=0'
  )
  assert.equal(
    网关续传地址('http://127.0.0.1:19000/v1/chat/completions', 'abc', 42),
    'http://127.0.0.1:19000/v1/xiaom/streams/abc/resume?from_seq=42'
  )
})

test('续接回放：跳过已经显示的正文，只返回新增部分', () => {
  assert.equal(续接回放('你好', '你好', 0), '')
  assert.equal(续接回放('你好', '你好，世界', '你好'.length), '，世界')
  assert.equal(续接回放('你好，', '你好，世界', '你好，'.length), '世界')
  // 回放块边界与首轮不同，但按字符数续接仍然只追加尾部
  assert.equal(续接回放('你好，世', '你好，世界', '你好，'.length), '界')
})

test('SSE 解析：支持 id、event、多行 data、注释与 CRLF', () => {
  const 解析器 = new SSE解析器()
  const 第一批 = 解析器.push('id: 7\r\nevent: message\r\ndata: {"a":1}\r\n\r\n')
  assert.deepEqual(第一批, [{ id: '7', event: 'message', data: '{"a":1}', retry: undefined }])

  const 第二批 = 解析器.push(': keepalive\nid: 8\ndata: 第一行\ndata: 第二行\n\n')
  assert.deepEqual(第二批, [{ id: '8', event: undefined, data: '第一行\n第二行', retry: undefined }])
})

test('SSE 解析：跨网络分片与末尾未闭合帧', () => {
  const 解析器 = new SSE解析器()
  assert.deepEqual(解析器.push('id: 1\ndata: {"x"'), [])
  assert.deepEqual(解析器.push(':1}\n\n'), [{ id: '1', event: undefined, data: '{"x":1}', retry: undefined }])
  assert.deepEqual(解析器.push('id: 2\ndata: tail', true), [
    { id: '2', event: undefined, data: 'tail', retry: undefined }
  ])
})

test('解析 SSE 块与事件序号', () => {
  assert.deepEqual(解析SSE块('retry: 1500\ndata: x'), {
    id: undefined,
    event: undefined,
    data: 'x',
    retry: 1500
  })
  assert.equal(解析事件序号('12'), 12)
  assert.equal(解析事件序号(''), null)
  assert.equal(解析事件序号('abc'), null)
  assert.equal(解析事件序号('-1'), null)
})

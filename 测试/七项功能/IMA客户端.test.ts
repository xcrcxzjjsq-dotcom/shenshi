import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { IMA客户端 } from '../../主进程/知识/IMA客户端'

let 服务: http.Server
let 根: string
const 收到的请求: Array<{ 路径: string; 头: http.IncomingHttpHeaders; 体: Record<string, unknown> }> = []

before(async () => {
  服务 = http.createServer((请求, 响应) => {
    let 原文 = ''
    请求.on('data', (块) => { 原文 += String(块) })
    请求.on('end', () => {
      let 体: Record<string, unknown> = {}
      try {
        体 = JSON.parse(原文 || '{}') as Record<string, unknown>
      } catch {
        体 = {}
      }
      收到的请求.push({ 路径: String(请求.url || ''), 头: 请求.headers, 体 })
      if (请求.url === '/openapi/wiki/v1/search_knowledge_base') {
        const 第二页 = 体.cursor === 'next'
        响应.writeHead(200, { 'content-type': 'application/json' })
        响应.end(JSON.stringify({
          code: 0,
          msg: 'ok',
          data: {
            info_list: 第二页 ? [{ id: 'kb2', name: '第二库' }] : [{ id: 'kb1', name: '第一库' }],
            is_end: 第二页,
            next_cursor: 第二页 ? '' : 'next'
          }
        }))
        return
      }
      if (请求.url === '/openapi/wiki/v1/get_knowledge_base') {
        响应.writeHead(200, { 'content-type': 'application/json' })
        响应.end(JSON.stringify({ code: 0, data: { infos: { kb1: { name: '第一库' } } } }))
        return
      }
      if (请求.url === '/openapi/wiki/v1/get_knowledge_list') {
        响应.writeHead(200, { 'content-type': 'application/json' })
        响应.end(JSON.stringify({
          code: 0,
          data: {
            knowledge_list: [
              { media_id: 'm1', title: '文档一', folder_id: 'f1' },
              { folder_id: 'f1', name: '子目录' }
            ],
            is_end: true,
            next_cursor: ''
          }
        }))
        return
      }
      if (请求.url === '/openapi/wiki/v1/get_media_info') {
        if (体.media_id === 'bad') {
          响应.writeHead(200, { 'content-type': 'application/json' })
          响应.end(JSON.stringify({ code: 110030, msg: '无权限' }))
          return
        }
        响应.writeHead(200, { 'content-type': 'application/json' })
        响应.end(JSON.stringify({
          code: 0,
          data: { media_type: 1, url_info: { url: `${根}/file`, headers: { token: 't' } } }
        }))
        return
      }
      if (请求.url === '/openapi/note/v1/get_doc_content') {
        响应.writeHead(200, { 'content-type': 'application/json' })
        响应.end(JSON.stringify({ code: 0, data: { content: '笔记正文' } }))
        return
      }
      if (请求.url === '/file') {
        响应.writeHead(200, { 'content-type': 'application/pdf', 'content-length': '4' })
        响应.end(Buffer.from('%PDF'))
        return
      }
      if (请求.url === '/error') {
        响应.writeHead(200, { 'content-type': 'application/json' })
        响应.end(JSON.stringify({ code: 110030, msg: '无权限' }))
        return
      }
      响应.writeHead(404)
      响应.end()
    })
  })
  await new Promise<void>((解决) => 服务.listen(0, '127.0.0.1', 解决))
  const 地址 = 服务.address()
  if (!地址 || typeof 地址 === 'string') throw new Error('测试服务没有拿到端口')
  根 = `http://127.0.0.1:${地址.port}`
})

after(async () => {
  await new Promise<void>((解决) => 服务.close(() => 解决()))
})

test('IMA 客户端：分页搜索全部知识库并携带认证头', async () => {
  收到的请求.length = 0
  const 客户端 = new IMA客户端({ clientId: 'cid', apiKey: 'key' }, { baseUrl: 根, timeoutMs: 5_000 })
  const 结果 = await 客户端.搜索知识库('')
  assert.deepEqual(结果, [{ id: 'kb1', name: '第一库' }, { id: 'kb2', name: '第二库' }])
  assert.equal(收到的请求.length, 2)
  assert.equal(收到的请求[0].头['ima-openapi-clientid'], 'cid')
  assert.equal(收到的请求[0].头['ima-openapi-apikey'], 'key')
  assert.equal(收到的请求[0].体.query, '')
  assert.equal(收到的请求[0].体.limit, 20)
  assert.equal(收到的请求[1].体.cursor, 'next')
})

test('IMA 客户端：目录、媒体信息、笔记正文与原文下载', async () => {
  const 客户端 = new IMA客户端({ clientId: 'cid', apiKey: 'key' }, { baseUrl: 根, timeoutMs: 5_000 })
  const 列表 = await 客户端.列知识('kb1', '', '')
  assert.equal(列表.文档们[0].mediaId, 'm1')
  assert.equal(列表.文件夹们[0].folderId, 'f1')

  const 信息 = await 客户端.取媒体信息('m1')
  assert.equal(信息.媒体类型, 1)
  assert.equal(信息.原文地址, `${根}/file`)

  const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), 'ima-client-test-'))
  const 文件 = path.join(目录, 'a.pdf')
  try {
    await 客户端.下载文件(信息.原文地址, 信息.原文请求头, 文件)
    assert.equal(fs.readFileSync(文件, 'utf8'), '%PDF')
  } finally {
    fs.rmSync(目录, { recursive: true, force: true })
  }

  assert.equal(await 客户端.取笔记正文('n1'), '笔记正文')
})

test('IMA 客户端：业务错误码转为可读中文错误', async () => {
  const 客户端 = new IMA客户端({ clientId: 'cid', apiKey: 'key' }, { baseUrl: 根, timeoutMs: 5_000 })
  await assert.rejects(() => 客户端.取媒体信息('bad'), /无权限/)
})

test('IMA 客户端：缺少凭据时不发请求', async () => {
  const 客户端 = new IMA客户端({ clientId: '', apiKey: '' }, { baseUrl: 根 })
  await assert.rejects(() => 客户端.搜索知识库(''), /Client ID/)
})

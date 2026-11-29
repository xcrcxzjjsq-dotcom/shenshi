/* B5 捕获：起 HTTP 服务记录 Claude Code 发来的 Anthropic /v1/messages 真实请求体与头，返回最小合法 Anthropic 响应。纯 node。 */
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const 端口 = Number(process.env.PROBE_PORT || 8098)
const 日志文件 = path.join(os.tmpdir(), 'xiaom-b5-capture.jsonl')
fs.writeFileSync(日志文件, '')
const 服务 = http.createServer((req, res) => {
  let 体 = ''
  req.on('data', d => { 体 += d })
  req.on('end', () => {
    const 地址 = (req.url || '').split('?')[0]
    const 记录 = { method: req.method, url: req.url, headers: req.headers, body: 体.slice(0, 20000) }
    fs.appendFileSync(日志文件, JSON.stringify(记录) + '\n')
    console.log('[capture] ' + req.method + ' ' + req.url + ' bodyLen=' + 体.length)
    if (地址 === '/v1/messages') {
      let  parsed = {}; try { parsed = JSON.parse(体) } catch {}
      console.log('[capture] model=' + parsed.model + ' stream=' + parsed.stream + ' max_tokens=' + parsed.max_tokens + ' tools=' + (Array.isArray(parsed.tools) ? parsed.tools.length : 0) + ' msgs=' + (Array.isArray(parsed.messages) ? parsed.messages.length : 0))
      if (parsed.stream) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        const id = 'msg_capture'
        const ev = (e, d) => res.write('event: ' + e + '\ndata: ' + JSON.stringify(d) + '\n\n')
        ev('message_start', { type: 'message_start', message: { id, type: 'message', role: 'assistant', model: parsed.model, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } })
        ev('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
        ev('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '你好' } })
        ev('content_block_stop', { type: 'content_block_stop', index: 0 })
        ev('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } })
        ev('message_stop', { type: 'message_stop' })
        res.end()
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ id: 'msg_capture', type: 'message', role: 'assistant', model: parsed.model, content: [{ type: 'text', text: '你好' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }))
      }
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true }))
  })
})
服务.listen(端口, '127.0.0.1', () => console.log('[capture] 监听 ' + 端口 + ' 日志=' + 日志文件))
setTimeout(() => { 服务.close(); process.exit(0) }, (Number(process.env.CAPTURE_SEC || 60)) * 1000)
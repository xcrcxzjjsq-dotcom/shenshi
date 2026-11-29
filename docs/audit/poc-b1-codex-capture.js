/**
 * B1 捕获探针：起一个本地 HTTP 捕获服务，记录 codex 真实发出的请求路径与请求体，
 * 证明 0.172.0 走 Responses API（/v1/responses），并采集契约形状。
 * 纯 node：node poc-b1-codex-capture.js
 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const http = require('node:http')
const { spawn } = require('node:child_process')

const CODEX = 'C:/Users/Administrator/AppData/Local/DoubaoWork/User Data/sandbox_runtime/bases/fa694f517e5995233c80a9a8db5212c2/node/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe'
const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-b1-cap-'))
const home = path.join(根, 'codex-home')
const 工作区 = path.join(根, 'workspace')
fs.mkdirSync(home, { recursive: true })
fs.mkdirSync(工作区, { recursive: true })
fs.writeFileSync(path.join(home, 'config.toml'), `model = "qwen3.5-9b-Q4_K_M"
model_provider = "shenshi"
approval_policy = "on-request"
sandbox_mode = "danger-full-access"

[model_providers.shenshi]
name = "Capture"
base_url = "http://127.0.0.1:8091/v1"
wire_api = "responses"
`)

const 捕获 = []
const 服务 = http.createServer((req, res) => {
  let body = ''
  req.on('data', d => body += d)
  req.on('end', () => {
    const 记 = { method: req.method, url: req.url, headers: req.headers, body: body }
    捕获.push(记)
    console.log('[CAPTURE] ' + req.method + ' ' + req.url)
    console.log('[BODY] ' + body.slice(0, 2500))
    // 返回最小 Responses 错误，观察 codex 反应
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.write('data: ' + JSON.stringify({ type: 'response.completed', response: { id: 'resp_cap', object: 'response', status: 'completed', output: [{ type: 'message', id: 'msg_cap', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: '完成', annotations: [] }] }], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } }) + '\n\n')
    res.end()
  })
})
服务.listen(8091, '127.0.0.1', () => {
  console.log('CAPTURE_LISTEN=8091')
  const 子 = spawn(CODEX, ['app-server', '--stdio'], { cwd: 工作区, env: { ...process.env, CODEX_HOME: home }, stdio: ['pipe', 'pipe', 'pipe'] })
  console.log('CODEX_PID=' + 子.pid)
  let 缓冲 = '', 序号 = 1
  const 待 = new Map()
  const 发送 = (方法, 参数) => new Promise((解, 拒) => {
    const id = 序号++
    const t = setTimeout(() => { 待.delete(id); 拒(new Error('超时 ' + 方法)) }, 60000)
    待.set(id, { 解, 拒, t })
    子.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 方法, params: 参数 }) + '\n')
  })
  子.stderr.on('data', d => { const t = d.toString().trim(); if (t) console.log('[stderr] ' + t.slice(0, 400)) })
  子.stdout.on('data', d => {
    缓冲 += d.toString()
    for (;;) {
      const i = 缓冲.indexOf('\n'); if (i < 0) break
      const 行 = 缓冲.slice(0, i).trim(); 缓冲 = 缓冲.slice(i + 1)
      if (!行) continue
      let m; try { m = JSON.parse(行) } catch { continue }
      if (m.id !== undefined && 待.has(m.id)) { const x = 待.get(m.id); clearTimeout(x.t); 待.delete(m.id); m.error ? x.拒(new Error(JSON.stringify(m.error))) : x.解(m.result); continue }
      if (m.id !== undefined && m.method) { 子.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { decision: 'accept' } }) + '\n'); continue }
      if (m.method) {
        if (m.method === 'turn/completed') { console.log('[turn/completed] ' + JSON.stringify(m.params.turn && m.params.turn.status)); 结束() }
        else if (m.method === 'error') console.log('[error] ' + JSON.stringify(m.params).slice(0, 500))
        else if (m.method === 'item/completed' && m.params.item) console.log('[item] ' + m.params.item.type + ' ' + (m.params.item.text || '').slice(0, 100))
      }
    }
  })
  let 完 = false
  function 结束() {
    if (完) return; 完 = true
    console.log('捕获请求数=' + 捕获.length)
    fs.writeFileSync(path.join(根, 'capture.json'), JSON.stringify(捕获, null, 2))
    console.log('CAPTURE_SAVED=' + path.join(根, 'capture.json'))
    try { 子.kill() } catch {}
    服务.close()
    setTimeout(() => process.exit(0), 500)
  }
  ;(async () => {
    try {
      await 发送('initialize', { clientInfo: { name: 'cap', version: '1.0' }, capabilities: { experimentalApi: true } })
      const th = await 发送('thread/start', { cwd: 工作区, model: 'qwen3.5-9b-Q4_K_M', modelProvider: 'shenshi', approvalPolicy: 'on-request', sandbox: 'danger-full-access' })
      console.log('threadId=' + (th.thread && th.thread.id))
      await 发送('turn/start', { threadId: th.thread.id, input: [{ type: 'text', text: '只回复完成' }], sandboxPolicy: { type: 'externalSandbox', networkAccess: 'enabled' } })
    } catch (e) { console.log('FAIL=' + e.message); 结束() }
  })()
  setTimeout(() => { console.log('TIMEOUT'); 结束() }, 90000)
})

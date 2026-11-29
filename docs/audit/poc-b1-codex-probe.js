/**
 * B1 Codex 宿主探针（未沙箱）：证明 app-server 协议 + 自定义 provider 接神识网关可行。
 * 纯 node 运行：node poc-b1-codex-probe.js
 * 前提：poc-b1-gateway.js 已在 127.0.0.1:8099 常驻。
 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn } = require('node:child_process')

const CODEX = 'C:/Users/Administrator/AppData/Local/DoubaoWork/User Data/sandbox_runtime/bases/fa694f517e5995233c80a9a8db5212c2/node/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe'
const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-b1-codex-'))
const home = path.join(根, 'codex-home')
const 工作区 = path.join(根, 'workspace')
fs.mkdirSync(home, { recursive: true })
fs.mkdirSync(工作区, { recursive: true })

const config = `model = "qwen3.5-9b-Q4_K_M"
model_provider = "shenshi"
approval_policy = "on-request"
sandbox_mode = "danger-full-access"

[model_providers.shenshi]
name = "Shenshi Local Gateway"
base_url = "http://127.0.0.1:8099/v1"
wire_api = "responses"
`
fs.writeFileSync(path.join(home, 'config.toml'), config)
console.log('CODEX_HOME=' + home)
console.log('WORKSPACE=' + 工作区)

const 子 = spawn(CODEX, ['app-server', '--stdio'], {
  cwd: 工作区,
  env: { ...process.env, CODEX_HOME: home },
  stdio: ['pipe', 'pipe', 'pipe']
})
console.log('CODEX_PID=' + 子.pid)

let 缓冲 = ''
let 序号 = 1
const 待回复 = new Map()
let threadId = ''
let turnId = ''
let 最终文本 = ''
const 事件计数 = {}

function 发送(方法, 参数) {
  return new Promise((解决, 拒绝) => {
    const id = 序号++
    const 定时 = setTimeout(() => { 待回复.delete(id); 拒绝(new Error('超时 ' + 方法)) }, 120000)
    待回复.set(id, { 解决, 拒绝, 定时 })
    子.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 方法, params: 参数 }) + '\n')
  })
}
function 回应(id, 结果) {
  子.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, result: 结果 }) + '\n')
}

子.stderr.on('data', d => {
  const t = d.toString('utf8').trim()
  if (t) console.log('[stderr] ' + t.slice(0, 500))
})
子.stdout.on('data', d => {
  缓冲 += d.toString('utf8')
  for (;;) {
    const i = 缓冲.indexOf('\n')
    if (i < 0) break
    const 行 = 缓冲.slice(0, i).trim()
    缓冲 = 缓冲.slice(i + 1)
    if (!行) continue
    let msg
    try { msg = JSON.parse(行) } catch { console.log('[non-json] ' + 行.slice(0, 200)); continue }
    处理(msg)
  }
})

function 处理(msg) {
  // 响应
  if (msg.id !== undefined && 待回复.has(msg.id)) {
    const 项 = 待回复.get(msg.id)
    clearTimeout(项.定时); 待回复.delete(msg.id)
    if (msg.error) 项.拒绝(new Error(JSON.stringify(msg.error)))
    else 项.解决(msg.result)
    return
  }
  // 服务端请求（审批等）
  if (msg.id !== undefined && msg.method) {
    console.log('[server-request] ' + msg.method + ' params=' + JSON.stringify(msg.params).slice(0, 400))
    if (msg.method === 'item/commandExecution/requestApproval') {
      回应(msg.id, { decision: 'accept' })
    } else if (msg.method === 'item/fileChange/requestApproval') {
      回应(msg.id, { decision: 'accept' })
    } else if (msg.method === 'applyPatchApproval' || msg.method === 'execCommandApproval') {
      回应(msg.id, { decision: 'approved' })
    } else {
      回应(msg.id, {})
    }
    return
  }
  // 通知
  if (msg.method) {
    事件计数[msg.method] = (事件计数[msg.method] || 0) + 1
    const p = msg.params || {}
    if (msg.method === 'item/agentMessage/delta') { 最终文本 += p.delta || '' }
    else if (msg.method === 'item/completed' && p.item && p.item.type === 'agentMessage') { 最终文本 = p.item.text || 最终文本 }
    else if (msg.method === 'turn/completed') {
      console.log('[turn/completed] status=' + (p.turn && p.turn.status))
      收尾(0)
    } else if (msg.method === 'error') {
      console.log('[error] ' + JSON.stringify(p).slice(0, 600))
    } else if (['thread/started','turn/started','item/started','item/completed'].includes(msg.method)) {
      const it = p.item ? (p.item.type + ':' + (p.item.command || p.item.text || '').slice(0,80)) : ''
      console.log('[' + msg.method + '] ' + it)
    }
  }
}

let 已收尾 = false
function 收尾(码) {
  if (已收尾) return
  已收尾 = true
  console.log('最终文本=' + 最终文本.slice(0, 500))
  console.log('事件计数=' + JSON.stringify(事件计数))
  console.log('工作区文件=' + JSON.stringify(fs.readdirSync(工作区)))
  const hello = path.join(工作区, 'hello.txt')
  if (fs.existsSync(hello)) console.log('hello.txt=' + fs.readFileSync(hello, 'utf8'))
  try { 子.kill() } catch {}
  setTimeout(() => process.exit(码), 500)
}

子.on('exit', (码) => { console.log('CODEX_EXIT=' + 码); if (!已收尾) 收尾(码 || 0) })

;(async () => {
  try {
    const init = await 发送('initialize', { clientInfo: { name: 'shenshi-probe', version: '1.4.11' }, capabilities: { experimentalApi: true } })
    console.log('initialize结果=' + JSON.stringify(init).slice(0, 400))
    const th = await 发送('thread/start', { cwd: 工作区, model: 'qwen3.5-9b-Q4_K_M', modelProvider: 'shenshi', approvalPolicy: 'on-request', sandbox: 'danger-full-access' })
    threadId = th.thread && th.thread.id
    console.log('threadId=' + threadId + ' model=' + th.model + ' provider=' + th.modelProvider)
    const tu = await 发送('turn/start', {
      threadId,
      input: [{ type: 'text', text: '在当前目录创建文件 hello.txt，内容写 SHENSHI_B1，然后只回复"完成"两个字。' }],
      sandboxPolicy: { type: 'externalSandbox', networkAccess: 'enabled' }
    })
    turnId = tu.turn && tu.turn.id
    console.log('turnId=' + turnId + ' status=' + (tu.turn && tu.turn.status))
  } catch (e) {
    console.log('PROBE_FAIL=' + e.message)
    收尾(1)
  }
})()

setTimeout(() => { console.log('PROBE_TIMEOUT'); 收尾(1) }, 180000)

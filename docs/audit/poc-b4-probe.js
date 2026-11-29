/* B4 探针：以 workspace-write/untrusted 配置起 codex app-server，捕获 stderr 与协议响应，定位启动退出根因。纯 node。 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn } = require('node:child_process')
const BIN = process.env.XIAOM_CODEX_BIN || 'C:/Users/Administrator/AppData/Local/DoubaoWork/User Data/sandbox_runtime/bases/fa694f517e5995233c80a9a8db5212c2/node/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe'
const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-b4probe-'))
const 工作区 = path.join(根, 'ws'); fs.mkdirSync(工作区, { recursive: true })
const home = path.join(工作区, '.codex-home'); fs.mkdirSync(home, { recursive: true })
const 模式 = process.env.PROBE_SANDBOX || 'workspace-write'
const 审批 = process.env.PROBE_APPROVAL || 'untrusted'
fs.writeFileSync(path.join(home, 'config.toml'), `model = "qwen3.5-9b-Q4_K_M"
model_provider = "shenshi"
approval_policy = "${审批}"
sandbox_mode = "${模式}"

[model_providers.shenshi]
name = "神识本地网关"
base_url = "http://127.0.0.1:8099/v1"
wire_api = "responses"
`, 'utf8')
console.log('[probe] sandbox=' + 模式 + ' approval=' + 审批 + ' home=' + home)
const 子 = spawn(BIN, ['app-server', '--stdio'], { cwd: 工作区, env: { ...process.env, CODEX_HOME: home }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
let 序 = 1
const 待 = new Map()
子.stderr.on('data', d => console.log('[stderr] ' + d.toString('utf8').trim()))
let 缓冲 = ''
子.stdout.on('data', d => {
  缓冲 += d.toString('utf8')
  let i
  while ((i = 缓冲.indexOf('\n')) >= 0) {
    const 行 = 缓冲.slice(0, i); 缓冲 = 缓冲.slice(i + 1)
    if (!行.trim()) continue
    let m; try { m = JSON.parse(行) } catch { console.log('[raw] ' + 行.slice(0, 200)); continue }
    if (m.id !== undefined && 待.has(m.id)) { 待.get(m.id)(m); 待.delete(m.id) }
    else console.log('[notify] ' + JSON.stringify(m).slice(0, 300))
  }
})
子.on('exit', c => { console.log('[exit] code=' + c); process.exit(0) })
function 发(method, params) {
  const id = 序++
  return new Promise(res => { 待.set(id, res); 子.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); setTimeout(() => { if (待.has(id)) { 待.delete(id); res({ timeout: true }) } }, 15000) })
}
;(async () => {
  const init = await 发('initialize', { clientInfo: { name: 'probe', version: '1.0' }, capabilities: { experimentalApi: true } })
  console.log('[initialize] ' + JSON.stringify(init).slice(0, 300))
  const th = await 发('thread/start', { cwd: 工作区, model: 'qwen3.5-9b-Q4_K_M', modelProvider: 'shenshi', approvalPolicy: 审批, sandbox: 模式 })
  console.log('[thread/start] ' + JSON.stringify(th).slice(0, 400))
  setTimeout(() => { 子.kill(); process.exit(0) }, 3000)
})()
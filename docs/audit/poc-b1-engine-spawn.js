const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const helper = 'D:/软件建设/小M（创造）/原始软件/资源/沙箱/沙箱启动器.exe'
const codex = 'C:\\Users\\Administrator\\AppData\\Local\\DoubaoWork\\User Data\\sandbox_runtime\\bases\\fa694f517e5995233c80a9a8db5212c2\\node\\node_modules\\@openai\\codex\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe'
const vendor = process.env.PROBE_INSTALL_DIR || path.dirname(path.dirname(codex))
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-eng-spawn-'))
const home = path.join(ws, '.神识引擎', 'codex-home')
fs.mkdirSync(home, { recursive: true })
fs.writeFileSync(path.join(home, 'config.toml'), 'model = "qwen3.5-9b-Q4_K_M"\nmodel_provider = "shenshi"\napproval_policy = "on-request"\nsandbox_mode = "danger-full-access"\n\n[model_providers.shenshi]\nname = "神识本地网关"\nbase_url = "http://127.0.0.1:8099/v1"\nwire_api = "responses"\n')
const cmd = process.env.PROBE_CMD || ('"' + codex + '" ' + (process.argv[2] || '--version'))
const args = process.env.PROBE_MODE === 'restricted'
  ? ['--restricted', '--stdio', '--cwd', ws, '--timeout-ms', '25000', '--', cmd]
  : ['--profile', 'XiaoM.Engine', '--stdio', '--cwd', ws, '--install-dir', vendor, '--timeout-ms', '25000', '--allow-internet', '0', '--', cmd]
console.log('WS=' + ws)
console.log('CMD=' + cmd)
const child = spawn(helper, args, { cwd: ws, env: { ...process.env, CODEX_HOME: home }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
let out = '', err = ''
child.stdout.on('data', d => { out += d.toString('utf8') })
child.stderr.on('data', d => { err += d.toString('utf8') })
child.on('exit', code => {
  console.log('EXIT=' + code)
  console.log('---OUT---\n' + out.slice(0, 2000))
  console.log('---ERR---\n' + err.slice(0, 8000))
  process.exit(0)
})
// app-server 模式：发 initialize 看响应
if ((process.argv[2] || '').includes('app-server')) {
  setTimeout(() => {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'probe', version: '1.0' }, capabilities: { experimentalApi: true } } }) + '\n')
  }, 1500)
}
setTimeout(() => { console.log('TIMEOUT_KILL'); try { child.kill() } catch {}; }, 30000)

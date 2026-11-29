const path = require('node:path')
const fs = require('node:fs')
const { spawn } = require('node:child_process')

const root = process.env.XIAOM_B1_MCP_ROOT
const helper = process.env.XIAOM_SANDBOX_HELPER
const nodeExe = process.env.XIAOM_NODE_EXE
if (!root || !helper || !nodeExe) {
  console.log('FATAL missing env XIAOM_B1_MCP_ROOT / XIAOM_SANDBOX_HELPER / XIAOM_NODE_EXE')
  process.exit(2)
}

const ws = path.join(root, 'workspace')
fs.mkdirSync(ws, { recursive: true })
fs.copyFileSync(nodeExe, path.join(ws, 'node.exe'))
fs.writeFileSync(
  path.join(ws, 'server.js'),
  `
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  let req;
  try { req = JSON.parse(line); } catch { return; }
  if (req.id === undefined) return;
  if (req.method === 'initialize') {
    console.log(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'poc-mcp', version: '1.0.0' } } }));
  } else if (req.method === 'tools/list') {
    console.log(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { tools: [{ name: 'echo', description: 'echo', inputSchema: { type: 'object', properties: {} } }] } }));
  } else {
    console.log(JSON.stringify({ jsonrpc: '2.0', id: req.id, error: { message: 'unsupported' } }));
  }
});
`,
  'utf8'
)

const 子 = spawn(
  helper,
  ['--stdio', '--cwd', ws, '--timeout-ms', '0', '--allow-internet', '0', '--', 'node.exe --preserve-symlinks --preserve-symlinks-main server.js'],
  { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
)
let 输出 = ''
let 错误 = ''
子.stdout.on('data', (b) => (输出 += b.toString('utf8')))
子.stderr.on('data', (b) => (错误 += b.toString('utf8')))
子.on('error', (e) => console.log('FATAL ' + e.message))

const 发送 = (对象) => 子.stdin.write(JSON.stringify(对象) + '\n')
const 等待 = async (毫秒) => new Promise((r) => setTimeout(r, 毫秒))

async function 主() {
  await 等待(2000)
  console.log('SPAWNED pid=' + 子.pid)
  发送({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, clientInfo: { name: 'poc', version: '1' } } })
  await 等待(2000)
  console.log('INIT_OUT=' + 输出.replace(/\r?\n/g, ' | ').slice(0, 400))
  发送({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
  await 等待(2000)
  console.log('TOOLS_OUT=' + 输出.replace(/\r?\n/g, ' | ').slice(0, 400))
  console.log('STDERR=' + 错误.replace(/\r?\n/g, ' | ').slice(0, 200))
  子.kill()
  await 等待(300)
  console.log('ALIVE_AFTER_KILL=' + (子.exitCode === null && !子.killed))
  子.kill('SIGKILL')
  await 等待(500)
}

主().then(() => process.exit(0)).catch((e) => { console.log('FATAL ' + (e && e.stack ? e.stack : e)); process.exit(1) })

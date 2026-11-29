const path = require('node:path')
const fs = require('node:fs')
const { app } = require('electron')

const root = process.env.XIAOM_B1_MCP_INT_ROOT
const repo = 'D:\\软件建设\\小M（创造）\\原始软件'
app.setPath('userData', path.join(root, 'userdata'))
app.setPath('sessionData', path.join(root, 'userdata'))

app.whenReady().then(async () => {
  const { 读取设置, 保存设置 } = require(path.join(repo, 'dist-main', '主进程', '数据层', '设置仓库.js'))
  const { 重载MCP, 读取MCP状态, 关闭MCP } = require(path.join(repo, 'dist-main', '主进程', '推理后端', 'MCP.js'))
  const ws = path.join(root, 'workspace')
  fs.mkdirSync(ws, { recursive: true })
  fs.writeFileSync(
    path.join(ws, 'server.js'),
    `
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  let req;
  try { req = JSON.parse(line); } catch { return; }
  if (req.id === undefined) return;
  if (req.method === 'initialize') console.log(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'poc', version: '1' } } }));
  else if (req.method === 'tools/list') console.log(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { tools: [{ name: 'echo', description: 'echo', inputSchema: { type: 'object', properties: {} } }] } }));
});
`,
    'utf8'
  )
  const 当前 = 读取设置()
  const 新设置 = 保存设置({
    ...当前,
    workingDir: ws,
    推理MCP启用: true,
    推理MCP配置: JSON.stringify({ servers: [{ name: 'poc', command: 'node', args: ['server.js'] }] }),
    开放爪: {
      ...当前.开放爪,
      权限: { ...当前.开放爪.权限, MCP服务器: true },
      沙盒: { ...当前.开放爪.沙盒, 操作系统沙箱: true }
    }
  })
  console.log('SETTING_OS=' + 新设置.开放爪.沙盒.操作系统沙箱 + ' MCP=' + 新设置.开放爪.权限.MCP服务器)
  const 状态 = await 重载MCP(新设置)
  console.log('MCP_STATUS=' + JSON.stringify(状态).slice(0, 600))
  await 关闭MCP()
  app.quit()
}).catch((e) => {
  console.log('FATAL ' + (e && e.stack ? e.stack : String(e)))
  app.quit()
})

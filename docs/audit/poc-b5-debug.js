/* B5 调试：复刻适配器 exact args（host），记录全部 stdout/stderr 时间戳，2s 后发 user，观察 init 时机与 MCP 是否挂起。 */
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { randomUUID } = require('node:crypto')
const CLAUDE = process.env.XIAOM_CLAUDE_BIN
const 工作区 = path.join(os.tmpdir(), 'xiaom-b5-dbg-' + Date.now())
fs.mkdirSync(工作区, { recursive: true })
const 引擎目录 = path.join(工作区, '.神识引擎')
fs.mkdirSync(引擎目录, { recursive: true })
const 脚本 = `const http=require('node:http');const port=process.env.SHENSHI_PERM_PORT;let buf='';process.stdin.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\\n'))>=0){const line=buf.slice(0,i).trim();buf=buf.slice(i+1);if(!line)continue;let m;try{m=JSON.parse(line)}catch{continue}handle(m);}});function send(o){process.stdout.write(JSON.stringify(o)+'\\n')}function handle(m){if(m.method==='initialize'){send({jsonrpc:'2.0',id:m.id,result:{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'shenshi-perm',version:'1.0'}}});}else if(m.method==='tools/list'){send({jsonrpc:'2.0',id:m.id,result:{tools:[{name:'permission',description:'p',inputSchema:{type:'object',properties:{tool_name:{type:'string'},input:{type:'object'}}}}]}});}else if(m.method==='tools/call'){const a=(m.params&&m.params.arguments)||{};const body=JSON.stringify({tool_name:a.tool_name,input:a.input});const req=http.request({host:'127.0.0.1',port,path:'/permission',method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},res=>{let b='';res.on('data',c=>b+=c);res.on('end',()=>{let r;try{r=JSON.parse(b)}catch{r={behavior:'deny'}}send({jsonrpc:'2.0',id:m.id,result:{content:[{type:'text',text:JSON.stringify(r)}],structuredContent:r}});});});req.on('error',e=>send({jsonrpc:'2.0',id:m.id,result:{content:[{type:'text',text:JSON.stringify({behavior:'deny',message:e.message})}]}}));req.write(body);req.end();}else if(m.id!==undefined){send({jsonrpc:'2.0',id:m.id,result:{}});}}`
const 脚本路径 = path.join(引擎目录, 'perm.cjs')
fs.writeFileSync(脚本路径, 脚本)
const mcp路径 = path.join(引擎目录, 'mcp.json')
fs.writeFileSync(mcp路径, JSON.stringify({ mcpServers: { 'shenshi-perm': { type: 'stdio', command: process.execPath, args: [脚本路径], env: { SHENSHI_PERM_PORT: '18099', ELECTRON_RUN_AS_NODE: '1' } } } }))
const sid = randomUUID()
const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--session-id', sid, '--model', 'qwen3.5-9b-Q4_K_M', '--system-prompt', '你是测试助手。', '--tools', 'Bash,Read,Write,Edit,Glob,Grep', '--permission-mode', 'default', '--permission-prompt-tool', 'mcp__shenshi-perm__permission', '--mcp-config', mcp路径, '--strict-mcp-config', '--setting-sources', '']
const env = { ...process.env, ANTHROPIC_BASE_URL: 'http://127.0.0.1:8099', ANTHROPIC_API_KEY: 'test', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', SHENSHI_PERM_PORT: '18099' }
const t0 = Date.now()
const ts = () => '+' + (Date.now() - t0) + 'ms'
const child = spawn(CLAUDE, args, { env, cwd: 工作区, stdio: ['pipe', 'pipe', 'pipe'] })
console.log(ts() + ' spawn PID=' + child.pid)
child.stdout.on('data', d => { for (const l of d.toString('utf8').split('\n')) { if (!l.trim()) continue; let m; try { m = JSON.parse(l) } catch { console.log(ts() + ' [out-raw] ' + l.slice(0, 150)); continue } console.log(ts() + ' [out] ' + m.type + '/' + (m.subtype || '') + (m.type === 'result' ? ' result=' + JSON.stringify(m.result) : '')) } })
child.stderr.on('data', d => console.log(ts() + ' [err] ' + d.toString('utf8').trim().slice(0, 200)))
child.on('exit', (c, s) => console.log(ts() + ' [exit] ' + c + '/' + s))
setTimeout(() => { console.log(ts() + ' >>> 发 user'); child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '只回复数字 1' }] } }) + '\n') }, 2000)
setTimeout(() => { console.log(ts() + ' === 结束 存活=' + (child.exitCode === null)); try { child.stdin.end() } catch {}; setTimeout(() => { try { child.kill() } catch {}; process.exit(0) }, 1500) }, 30000)
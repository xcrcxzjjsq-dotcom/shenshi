/* B5 探针：claude.exe -p --input-format stream-json 常驻协议。发 2 个 user 回合经 stdin，验证 PID 复用与事件。host 模式学协议。 */
const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const CLAUDE = 'C:\\Users\\Administrator\\AppData\\Local\\DoubaoWork\\User Data\\sandbox_runtime\\bases\\fa694f517e5995233c80a9a8db5212c2\\node\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe'
const BASE = 'http://127.0.0.1:8099'
const MODEL = process.env.XIAOM_MODEL || 'qwen3.5-9b-Q4_K_M'
const sid = randomUUID()
const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--session-id', sid, '--model', MODEL, '--system-prompt', '你是测试助手，只回复用户要求的数字。', '--tools', '', '--permission-mode', 'acceptEdits']
const env = { ...process.env, ANTHROPIC_BASE_URL: BASE, ANTHROPIC_API_KEY: 'test-key', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1' }
const child = spawn(CLAUDE, args, { env, stdio: ['pipe', 'pipe', 'pipe'] })
console.log('claude PID=' + child.pid + ' session=' + sid)
let buf = ''
const 事件 = []
child.stdout.on('data', d => {
  buf += d.toString('utf8')
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
    if (!line) continue
    let m; try { m = JSON.parse(line) } catch { continue }
    事件.push(m)
    if (m.type === 'system') console.log('[system] ' + m.subtype)
    else if (m.type === 'assistant') { const c = (m.message && m.message.content) || []; console.log('[assistant] ' + c.map(b => b.type === 'text' ? ('text:' + b.text) : b.type).join(',')) }
    else if (m.type === 'result') console.log('[result] ' + m.subtype + ' result=' + JSON.stringify(m.result) + ' turns=' + m.num_turns)
    else console.log('[' + m.type + '] ' + (m.subtype || ''))
  }
})
child.stderr.on('data', d => { const s = d.toString('utf8').trim(); if (s) console.log('[stderr] ' + s.slice(0, 200)) })
child.on('exit', (c, s) => console.log('[exit] code=' + c + ' sig=' + s))
function 发回合(text) {
  const msg = { type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } }
  console.log('>>> 发送: ' + text)
  child.stdin.write(JSON.stringify(msg) + '\n')
}
setTimeout(() => 发回合('只回复数字 1'), 1500)
setTimeout(() => { console.log('--- 第二回合前 PID 存活=' + (child.exitCode === null)); 发回合('只回复数字 2') }, 20000)
setTimeout(() => {
  console.log('=== 结束 PID 存活=' + (child.exitCode === null) + ' 事件数=' + 事件.length)
  const results = 事件.filter(e => e.type === 'result')
  console.log('result 数=' + results.length + ' 文本=' + JSON.stringify(results.map(r => r.result)))
  try { child.stdin.end() } catch {}
  setTimeout(() => { try { child.kill() } catch {}; process.exit(0) }, 2000)
}, 40000)
/* B5 /v1/messages Anthropic 翻译层探针：非流式 + 流式 + 工具格式。纯 node。需网关已加载 Messages.ts。 */
const BASE = 'http://127.0.0.1:8099'
const MODEL = process.env.XIAOM_MODEL || 'qwen3.5-9b-Q4_K_M'
const results = []
function check(name, cond, extra) { results.push({ name, pass: !!cond }); console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (extra ? '  ' + JSON.stringify(extra) : '')) }
async function post(体) {
  const r = await fetch(BASE + '/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': 'test', 'anthropic-version': '2023-06-01' }, body: JSON.stringify(体), signal: AbortSignal.timeout(120000) })
  return r
}
async function main() {
  // 非流式
  const r1 = await post({ model: MODEL, max_tokens: 256, system: '你是测试助手。', messages: [{ role: 'user', content: '只回复两个字：你好' }], stream: false })
  const j1 = await r1.json()
  console.log('非流式: ' + JSON.stringify(j1).slice(0, 300))
  check('非流式 type=message', j1.type === 'message' && j1.role === 'assistant')
  check('非流式 content 含 text 你好', Array.isArray(j1.content) && j1.content.some(b => b.type === 'text' && /你好/.test(b.text)))
  check('非流式 stop_reason=end_turn', j1.stop_reason === 'end_turn')
  // 流式
  const r2 = await post({ model: MODEL, max_tokens: 256, messages: [{ role: 'user', content: [{ type: 'text', text: '只回复两个字：你好' }] }], stream: true })
  check('流式 content-type=event-stream', /text\/event-stream/.test(r2.headers.get('content-type') || ''))
  const 文本 = await r2.text()
  const 事件 = 文本.split('\n').filter(l => l.startsWith('data: ')).map(l => { try { return JSON.parse(l.slice(6)) } catch { return null } }).filter(Boolean)
  const 类型 = 事件.map(e => e.type)
  console.log('流式事件类型: ' + JSON.stringify(类型))
  let 重组 = ''
  for (const e of 事件) if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta') 重组 += e.delta.text
  check('流式含 message_start', 类型.includes('message_start'))
  check('流式含 content_block_start/stop', 类型.includes('content_block_start') && 类型.includes('content_block_stop'))
  check('流式含 message_delta+message_stop', 类型.includes('message_delta') && 类型.includes('message_stop'))
  check('流式重组文本含你好', /你好/.test(重组), { 重组 })
  const md = 事件.find(e => e.type === 'message_delta')
  check('流式 message_delta stop_reason=end_turn', md && md.delta && md.delta.stop_reason === 'end_turn')
  const 失败 = results.filter(r => !r.pass)
  console.log('\n==== B5 Messages 翻译层: ' + (results.length - 失败.length) + '/' + results.length + ' PASS ====')
  process.exit(失败.length ? 1 : 0)
}
main().catch(e => { console.log('ERR ' + (e && e.message)); process.exit(1) })
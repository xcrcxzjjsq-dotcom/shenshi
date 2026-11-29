/* B5 契约测试（纯 node）：守卫 Claude Code stream-json 事件格式 + Anthropic Messages 翻译契约。
 * CLI 格式变动时此测试失败兜底。依据 Claude Code 2.1.332 实测捕获。 */
const path = require('node:path')
const 根 = process.cwd()
const { 转Anthropic输入, 转Anthropic工具 } = require(path.join(根, 'dist-main/主进程/推理后端/Messages.js'))
const { ClaudeCode适配器 } = require(path.join(根, 'dist-main/主进程/引擎/ClaudeCode适配器.js'))
let 失败 = 0
const 断言 = (c, s) => { if (c) console.log('PASS ' + s); else { 失败++; console.log('FAIL ' + s) } }

// === Anthropic Messages 翻译契约 ===
const 消息 = 转Anthropic输入(
  [{ type: 'text', text: '系统提示' }],
  [
    { role: 'user', content: [{ type: 'text', text: '你好' }] },
    { role: 'assistant', content: [{ type: 'text', text: '思考' }, { type: 'tool_use', id: 'toolu_1', name: 'Write', input: { file_path: 'a.txt', content: 'X' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '创建成功' }] }
  ]
)
断言(消息[0].role === 'system' && 消息[0].content === '系统提示', 'system 块→system 消息')
断言(消息[1].role === 'user' && 消息[1].content === '你好', 'user text→user 消息')
const assistant = 消息.find(m => m.role === 'assistant')
断言(assistant && assistant.content === '思考', 'assistant text 保留')
断言(assistant && assistant.tool_calls && assistant.tool_calls[0].function.name === 'Write', 'tool_use→assistant.tool_calls')
断言(assistant && assistant.tool_calls[0].id === 'toolu_1', 'tool_use id 透传')
断言(assistant && JSON.parse(assistant.tool_calls[0].function.arguments).file_path === 'a.txt', 'tool_use input→arguments JSON')
const tool = 消息.find(m => m.role === 'tool')
断言(tool && tool.tool_call_id === 'toolu_1' && tool.content === '创建成功', 'tool_result→tool 消息')
const 工具 = 转Anthropic工具([{ name: 'Write', description: '写文件', input_schema: { type: 'object', properties: { file_path: { type: 'string' } } } }])
断言(工具[0].type === 'function' && 工具[0].function.name === 'Write', 'Anthropic tool→function')
断言(工具[0].function.parameters.properties.file_path.type === 'string', 'input_schema→parameters')

// === Claude Code stream-json 事件映射契约 ===
const 适 = new ClaudeCode适配器()
const 事件 = []
适['选项'] = { runId: 'r', conversationId: 'c', 工作区: 'C:/tmp/ws', 设置: { 操作询问级别: '全部', 开放爪: { 权限: { 默认操作: '允许' } } }, 网关地址: 'http://127.0.0.1:8099/v1', 模型: 'm', 预算: { maxSteps: 30, maxMs: 60000 }, 记事件: (t, p) => 事件.push({ t, p }), 确认处理: async () => true, 增量: () => {} }
适['会话id'] = 'sess-1'
适['隔离'] = 'host'
let 回合结果 = null
适['回合待'] = { 解决: r => { 回合结果 = r }, 拒绝: () => {} }
适['当前回合id'] = 'turn_x'
const 处理 = 适['处理消息'].bind(适)
// system/init
处理({ type: 'system', subtype: 'init', session_id: 'sess-1' })
// assistant text + tool_use（Claude Code 2.1.332 格式）
处理({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: '我来创建' }, { type: 'tool_use', id: 'call_1', name: 'Write', input: { file_path: 'C:/tmp/ws/a.txt', content: 'X' } }] } })
断言(事件.some(e => e.t === 'tool_call' && e.p.tool === 'Write' && e.p.itemId === 'call_1'), 'assistant tool_use→tool_call 内核事件')
// user tool_result
处理({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_1', content: 'File created successfully' }] } })
断言(事件.some(e => e.t === 'tool_result' && e.p.itemId === 'call_1' && e.p.sandbox && e.p.sandbox.是否沙箱 === false), 'user tool_result→tool_result 事件含沙箱事实')
// result success
处理({ type: 'result', subtype: 'success', is_error: false, result: '完成', num_turns: 2, session_id: 'sess-1' })
断言(回合结果 && 回合结果.状态 === 'completed', 'result success→回合 completed')
断言(回合结果 && 回合结果.文本 === '完成', 'result.result→回合文本')
断言(事件.some(e => e.t === 'checkpoint' && e.p.状态 === 'completed'), 'result→checkpoint 内核事件')
// result error→failed
适['回合待'] = { 解决: r => { 回合结果 = r }, 拒绝: () => {} }
处理({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'API Error' })
断言(回合结果 && 回合结果.状态 === 'failed', 'result error→回合 failed')
// 中断标记→interrupted
适['中断标记'] = true
适['回合待'] = { 解决: r => { 回合结果 = r }, 拒绝: () => {} }
处理({ type: 'result', subtype: 'success', is_error: false, result: 'x' })
断言(回合结果 && 回合结果.状态 === 'interrupted', '中断标记→回合 interrupted')

console.log('\n==== B5 契约测试: ' + (失败 === 0 ? '全部 PASS' : 失败 + ' 失败') + ' ====')
process.exit(失败 ? 1 : 0)
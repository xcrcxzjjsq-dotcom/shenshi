/* B5 聚焦：单文件回合，记录原始 stream-json + 权限回调，定位模型未发工具/failed 根因。host。 */
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const 根 = path.join(os.tmpdir(), 'xiaom-b5-file-' + Date.now())
const 数据根 = path.join(根, 'data'); const 工作区 = path.join(根, 'workspace')
fs.mkdirSync(数据根, { recursive: true }); fs.mkdirSync(工作区, { recursive: true })
process.env.XM_DATA_ROOT = 数据根
app.setPath('userData', path.join(根, 'electron'))
process.env.XIAOM_CLAUDE_BIN = 'C:/Users/Administrator/AppData/Local/DoubaoWork/User Data/sandbox_runtime/bases/fa694f517e5995233c80a9a8db5212c2/node/node_modules/@anthropic-ai/claude-code/bin/claude.exe'
const 日志 = (...a) => console.log('[b5f]', ...a)
app.whenReady().then(async () => {
  let 适配器 = null
  try {
    const { 初始化数据库, 关闭数据库 } = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    const { ClaudeCode适配器 } = require(path.join(process.cwd(), 'dist-main/主进程/引擎/ClaudeCode适配器.js'))
    初始化数据库()
    适配器 = new ClaudeCode适配器()
    const 原处理 = 适配器['处理消息'].bind(适配器)
    适配器['处理消息'] = function (msg) {
      const t = msg.type
      if (t === 'assistant') { const c = (msg.message && msg.message.content) || []; 日志('[raw assistant] ' + c.map(b => b.type === 'text' ? ('text:' + String(b.text).slice(0, 80)) : (b.type + ':' + (b.name || '') + ' ' + JSON.stringify(b.input || {}).slice(0, 120))).join(' | ')) }
      else if (t === 'user') { const c = (msg.message && msg.message.content) || []; 日志('[raw user] ' + c.map(b => b.type === 'tool_result' ? ('tool_result:' + String(typeof b.content === 'string' ? b.content : JSON.stringify(b.content)).slice(0, 150)) : b.type).join(' | ')) }
      else if (t === 'result') 日志('[raw result] subtype=' + msg.subtype + ' is_error=' + msg.is_error + ' result=' + JSON.stringify(msg.result).slice(0, 200))
      else if (t === 'system') 日志('[raw system] ' + msg.subtype)
      else 日志('[raw ' + t + '] ' + JSON.stringify(msg).slice(0, 150))
      return 原处理(msg)
    }
    const 原权限 = 适配器['处理权限请求'].bind(适配器)
    适配器['处理权限请求'] = function (体, res) { 日志('[权限回调] ' + String(体).slice(0, 200)); return 原权限(体, res) }
    const 设置 = { 操作询问级别: '全部', 开放爪: { 权限: { 默认操作: '允许' } } }
    await 适配器.启动({ runId: 'b5f-' + Date.now(), conversationId: 'c', 工作区, 设置, 网关地址: 'http://127.0.0.1:8099/v1', 模型: 'qwen3.5-9b-Q4_K_M', 预算: { maxSteps: 30, maxTokens: 300000, maxMs: 120000 }, 隔离模式: 'host', 记事件: () => {}, 确认处理: async () => true, 增量: () => {} })
    日志('启动 PID=' + (适配器.会话信息() && 适配器.会话信息().进程号))
    const r = await 适配器.回合('用 Write 工具在当前目录创建文件 hello.txt，内容写 SHENSHI_B5，然后只回复完成。')
    日志('结果 状态=' + r.状态 + ' 文本=' + JSON.stringify(r.文本) + ' 错误=' + JSON.stringify(r.错误) + ' 工具步数=' + r.工具步数)
    日志('hello.txt 存在=' + fs.existsSync(path.join(工作区, 'hello.txt')))
    await 适配器.停止()
    关闭数据库(); app.quit()
  } catch (e) { 日志('ERR ' + (e && e.stack || e)); try { if (适配器) await 适配器.停止() } catch {}; app.exit(1) }
})
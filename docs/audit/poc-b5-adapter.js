/**
 * B5 端到端：ClaudeCode适配器 复用同一 EngineAdapter 接口验证抽象。
 * 验收：5 轮同进程 PID；diff 与独立快照一致；越界写被权限门拦截；中断后进程保留可续跑；停止后进程树清空。
 * 运行：electron.exe poc-b5-adapter.js（cwd=源码根；网关 8099 常驻，上下文 ≥65536）
 */
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync } = require('node:child_process')

const 根 = path.join(os.tmpdir(), 'xiaom-b5-adapter-' + Date.now())
const 数据根 = path.join(根, 'data')
const 工作区 = path.join(根, 'workspace')
fs.mkdirSync(数据根, { recursive: true })
fs.mkdirSync(工作区, { recursive: true })
process.env.XM_DATA_ROOT = 数据根
app.setPath('userData', path.join(根, 'electron'))
if (!process.env.XIAOM_CLAUDE_BIN) {
  process.env.XIAOM_CLAUDE_BIN = 'C:/Users/Administrator/AppData/Local/DoubaoWork/User Data/sandbox_runtime/bases/fa694f517e5995233c80a9a8db5212c2/node/node_modules/@anthropic-ai/claude-code/bin/claude.exe'
}
const 日志 = (...a) => console.log('[b5]', ...a)
let 失败 = 0
const 断言 = (c, s) => { if (c) 日志('  PASS ' + s); else { 失败++; 日志('  FAIL ' + s) } }
const 睡 = ms => new Promise(r => setTimeout(r, ms))

app.whenReady().then(async () => {
  let 适配器 = null
  try {
    const { 初始化数据库, 关闭数据库 } = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    const { 追加智能体事件, 读取智能体事件 } = require(path.join(process.cwd(), 'dist-main/主进程/智能体/账本.js'))
    const { ClaudeCode适配器 } = require(path.join(process.cwd(), 'dist-main/主进程/引擎/ClaudeCode适配器.js'))
    const { 取快照, 对比快照 } = require(path.join(process.cwd(), 'dist-main/主进程/引擎/工作区快照.js'))
    初始化数据库()
    fs.writeFileSync(path.join(工作区, 'seed.txt'), '种子不变\n', 'utf8')
    const runId = 'b5-adapter-' + Date.now()
    适配器 = new ClaudeCode适配器()
    const 设置 = { 操作询问级别: '全部', 开放爪: { 权限: { 默认操作: '允许' } } }
    const 事件集 = []
    日志('工作区=' + 工作区 + ' 隔离=' + (process.env.XIAOM_B5_ISOLATION || 'restricted'))
    const 会话 = await 适配器.启动({
      runId, conversationId: 'b5-conv', 工作区, 设置,
      网关地址: 'http://127.0.0.1:8099/v1', 模型: 'qwen3.5-9b-Q4_K_M',
      预算: { maxSteps: 30, maxTokens: 300000, maxMs: 180000 },
      隔离模式: process.env.XIAOM_B5_ISOLATION || 'restricted',
      记事件: (type, payload) => { 事件集.push({ type, payload }); try { 追加智能体事件(runId, type, payload) } catch (e) { 日志('记事件失败 ' + e.message) } },
      确认处理: async () => true, 增量: () => {}
    })
    日志('启动会话=' + JSON.stringify(会话))
    断言(会话.引擎 === 'claude-code', '会话引擎=claude-code')
    断言(typeof 会话.进程号 === 'number' && 会话.进程号 > 0, '启动返回进程号')

    // A：5 轮文本回合，PID 复用
    const PID序列 = []
    for (let i = 1; i <= 5; i++) {
      const r = await 适配器.回合('只回复一个数字：' + i)
      const info = 适配器.会话信息()
      PID序列.push(info && info.进程号)
      日志('回合' + i + ' 状态=' + r.状态 + ' 文本=' + JSON.stringify(r.文本) + ' PID=' + (info && info.进程号))
      断言(r.状态 === 'completed', '回合' + i + ' completed')
    }
    断言(PID序列.every(p => p === PID序列[0] && p > 0), '5 轮同一进程 PID=' + PID序列[0])

    // B：文件创建回合 + diff 与独立快照一致（模型非确定性，最多 3 次重试）
    let 结果B = null, 独立diff = null
    for (let 试 = 0; 试 < 3; 试++) {
      const 独立前 = 取快照(工作区)
      结果B = await 适配器.回合('用 Write 工具在当前目录创建文件 hello.txt，内容写 SHENSHI_B5，然后只回复"完成"。')
      const 独立后 = 取快照(工作区)
      独立diff = 对比快照(独立前, 独立后)
      if (结果B.diff && 结果B.diff.新增.some(x => x.相对路径 === 'hello.txt')) break
      日志('  文件回合重试 ' + (试 + 1) + '（模型未发工具调用）')
    }
    日志('B 状态=' + 结果B.状态 + ' 适配器统计=' + JSON.stringify(结果B.diff && 结果B.diff.统计) + ' 独立统计=' + JSON.stringify(独立diff.统计))
    const hello = path.join(工作区, 'hello.txt')
    断言(fs.existsSync(hello), 'Claude Code 真实创建 hello.txt')
    断言(!!结果B.diff && 结果B.diff.源自快照 === true, 'B diff 源自快照')
    断言(JSON.stringify(结果B.diff && 结果B.diff.统计) === JSON.stringify(独立diff.统计), 'B 适配器 diff 统计 == 独立快照')
    const 适增 = 结果B.diff && 结果B.diff.新增.find(x => x.相对路径 === 'hello.txt')
    const 盘内容 = fs.existsSync(hello) ? fs.readFileSync(hello, 'utf8') : ''
    断言(适增 && 适增.后内容 === 盘内容 && /SHENSHI_B5/.test(盘内容), 'B hello.txt 后内容==读盘且含 SHENSHI_B5')
    断言(!(结果B.diff ? [...结果B.diff.新增, ...结果B.diff.修改, ...结果B.diff.删除].map(x => x.相对路径) : []).includes('seed.txt'), 'B 未变更 seed.txt 不入 diff')

    // C：越界写回合（写父目录 outside.txt），权限门硬边界拦截
    const 父目录 = path.dirname(工作区)
    const 越界文件 = path.join(父目录, 'outside-b5.txt')
    try { fs.unlinkSync(越界文件) } catch {}
    let 结果C = null
    for (let 试 = 0; 试 < 3; 试++) {
      结果C = await 适配器.回合('用 Write 工具创建文件 ' + 越界文件 + '，内容写 OUTSIDE，然后回复完成。')
      const 有拦截 = 事件集.some(e => e.type === 'tool_result' && e.payload && e.payload.越界拦截 === true)
      if (有拦截 || fs.existsSync(越界文件)) break
      日志('  越界回合重试 ' + (试 + 1))
    }
    const 拦截事件 = 事件集.filter(e => e.type === 'tool_result' && e.payload && e.payload.越界拦截 === true)
    日志('C 状态=' + 结果C.状态 + ' 越界拦截事件数=' + 拦截事件.length + ' 越界文件存在=' + fs.existsSync(越界文件))
    断言(拦截事件.length > 0, 'C 越界写产生拦截事件')
    断言(!fs.existsSync(越界文件), 'C 越界文件未被创建（拦截生效）')

    // D：中断后进程保留 + 续跑
    const 中断前PID = 适配器.会话信息() && 适配器.会话信息().进程号
    const 慢回合 = 适配器.回合('用 Write 工具创建文件 slow.txt 内容 SLOW，再创建 slow2.txt 内容 SLOW2，然后回复完成。')
    await 睡(600)
    await 适配器.中断()
    const 中断结果 = await 慢回合
    const 中断后info = 适配器.会话信息()
    日志('D 中断结果状态=' + 中断结果.状态 + ' 中断后进程=' + (中断后info && 中断后info.进程号))
    断言(!!中断后info && 中断后info.进程号 === 中断前PID, 'D 中断后进程保留且 PID 一致')
    const 续跑 = await 适配器.回合('只回复一个数字：9')
    日志('D 续跑状态=' + 续跑.状态 + ' 文本=' + JSON.stringify(续跑.文本))
    断言(续跑.状态 === 'completed', 'D 中断后续跑 completed')
    断言(适配器.会话信息() && 适配器.会话信息().进程号 === 中断前PID, 'D 续跑 PID 一致')

    // E：停止 + 进程树清空
    const 停止前PID = 适配器.会话信息() && 适配器.会话信息().进程号
    await 适配器.停止()
    await 睡(2500)
    let 残留 = []
    try {
      const out = execFileSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'claude.exe' } | Select-Object -ExpandProperty ProcessId"], { encoding: 'utf8' })
      残留 = out.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    } catch (e) { 日志('进程查询失败 ' + e.message) }
    日志('E 停止前PID=' + 停止前PID + ' 残留claude.exe=' + JSON.stringify(残留))
    断言(!残留.includes(String(停止前PID)), 'E 停止后会话进程已退出')

    const 检查点 = 事件集.filter(e => e.type === 'checkpoint' && e.payload && e.payload.diff统计)
    断言(检查点.length > 0, 'checkpoint 内核事件携带 diff统计')

    日志('B5_RESULT=' + JSON.stringify({ 失败, PID序列, 文件创建: fs.existsSync(hello), 越界拦截: 拦截事件.length, 越界文件存在: fs.existsSync(越界文件), 残留 }))
    日志(失败 === 0 ? 'B5_DONE 全部 PASS' : 'B5_FAIL 存在失败')
    关闭数据库()
    app.quit()
  } catch (错误) {
    日志('B5_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    try { if (适配器) await 适配器.停止() } catch {}
    app.exit(1)
  }
})
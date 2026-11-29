/**
 * B3 端到端：真实 codex 回合写文件，适配器回合结果.diff 须与独立工作区快照对比一致。
 * 运行：electron.exe poc-b3-adapter.js（cwd=源码根；网关 harness 需先在 8099 常驻）
 */
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

const 根 = path.join(os.tmpdir(), 'xiaom-b3-adapter-' + Date.now())
const 数据根 = path.join(根, 'data')
const 工作区 = path.join(根, 'workspace')
fs.mkdirSync(数据根, { recursive: true })
fs.mkdirSync(工作区, { recursive: true })
process.env.XM_DATA_ROOT = 数据根
app.setPath('userData', path.join(根, 'electron'))
if (!process.env.XIAOM_CODEX_BIN) {
  process.env.XIAOM_CODEX_BIN = 'C:/Users/Administrator/AppData/Local/DoubaoWork/User Data/sandbox_runtime/bases/fa694f517e5995233c80a9a8db5212c2/node/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe'
}
const 日志 = (...a) => console.log('[b3a]', ...a)
let 失败 = 0
const 断言 = (c, s) => { if (c) 日志('  PASS ' + s); else { 失败++; 日志('  FAIL ' + s) } }

app.whenReady().then(async () => {
  let 适配器 = null
  try {
    const { 初始化数据库, 关闭数据库 } = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    const { 追加智能体事件, 读取智能体事件 } = require(path.join(process.cwd(), 'dist-main/主进程/智能体/账本.js'))
    const { Codex适配器 } = require(path.join(process.cwd(), 'dist-main/主进程/引擎/Codex适配器.js'))
    const { 取快照, 对比快照 } = require(path.join(process.cwd(), 'dist-main/主进程/引擎/工作区快照.js'))
    初始化数据库()
    // 预置一个不变文件，验证未变更文件不入 diff
    fs.writeFileSync(path.join(工作区, 'seed.txt'), '种子不变\n', 'utf8')
    const runId = 'b3-adapter-' + Date.now()
    适配器 = new Codex适配器()
    const 设置 = { 操作询问级别: '全部', 开放爪: { 权限: { 默认操作: '允许' } } }
    日志('工作区=' + 工作区)
    await 适配器.启动({
      runId, conversationId: 'b3-conv', 工作区, 设置,
      网关地址: 'http://127.0.0.1:8099/v1', 模型: 'qwen3.5-9b-Q4_K_M',
      预算: { maxSteps: 20, maxTokens: 200000, maxMs: 180000 },
      隔离模式: process.env.XIAOM_B1_ISOLATION || 'restricted',
      记事件: (type, payload) => { try { 追加智能体事件(runId, type, payload) } catch (e) { 日志('记事件失败 ' + e.message) } },
      确认处理: async () => true, 增量: () => {}
    })

    // 独立前快照（与适配器内部前快照同刻）
    const 独立前 = 取快照(工作区)
    const 结果 = await 适配器.回合('在当前目录创建文件 hello.txt，内容写 SHENSHI_B3，然后只回复"完成"两个字。')
    const 独立后 = 取快照(工作区)
    const 独立diff = 对比快照(独立前, 独立后)
    await 适配器.停止()

    日志('回合状态=' + 结果.状态 + ' 工具步数=' + 结果.工具步数 + ' 错误=' + JSON.stringify(结果.错误 || ''))
    日志('适配器diff统计=' + JSON.stringify(结果.diff && 结果.diff.统计))
    日志('独立diff统计=' + JSON.stringify(独立diff.统计))

    断言(结果.状态 === 'completed', '回合 completed')
    断言(!!结果.diff, '回合结果携带 diff')
    断言(结果.diff && 结果.diff.源自快照 === true, '适配器 diff 源自快照')
    断言(JSON.stringify(结果.diff && 结果.diff.统计) === JSON.stringify(独立diff.统计), '适配器 diff 统计 == 独立快照对比统计')

    const hello = path.join(工作区, 'hello.txt')
    断言(fs.existsSync(hello), 'codex 真实创建 hello.txt')
    const 盘内容 = fs.existsSync(hello) ? fs.readFileSync(hello, 'utf8') : ''
    const 适增 = 结果.diff && 结果.diff.新增.find(x => x.相对路径 === 'hello.txt')
    断言(!!适增, '适配器 diff 新增含 hello.txt')
    断言(适增 && 适增.后内容 === 盘内容, '适配器 diff hello.txt 后内容 == 独立读盘')
    断言(适增 && 适增.后内容 && 适增.后内容.includes('SHENSHI_B3'), 'hello.txt 内容含 SHENSHI_B3')
    const 独增 = 独立diff.新增.find(x => x.相对路径 === 'hello.txt')
    断言(独增 && 适增 && 独增.后哈希 === 适增.后哈希, '适配器与独立快照 hello.txt 后哈希一致')
    const 全部 = 结果.diff ? [...结果.diff.新增, ...结果.diff.修改, ...结果.diff.删除].map(x => x.相对路径) : []
    断言(!全部.includes('seed.txt'), '未变更 seed.txt 不入 diff')

    // checkpoint 事件须携带 diff（映射进内核）
    const 事件 = 读取智能体事件(runId, 400)
    for (const e of 事件.filter(x => x.type === 'error')) 日志('  [error事件] ' + JSON.stringify(e.payload).slice(0, 500))
    const 检查点 = 事件.filter(e => e.type === 'checkpoint' && e.payload && e.payload.diff统计)
    断言(检查点.length > 0, 'checkpoint 内核事件携带 diff统计')

    日志('B3A_RESULT=' + JSON.stringify({ 失败, 回合状态: 结果.状态, 适配器统计: 结果.diff && 结果.diff.统计, 独立统计: 独立diff.统计, 文件创建: fs.existsSync(hello) }))
    日志(失败 === 0 ? 'B3A_DONE 全部 PASS' : 'B3A_FAIL 存在失败')
    关闭数据库()
    app.quit()
  } catch (错误) {
    日志('B3A_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    try { if (适配器) await 适配器.停止() } catch {}
    app.exit(1)
  }
})
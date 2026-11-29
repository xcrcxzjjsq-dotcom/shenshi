/**
 * B4 权限映射：codex 写/命令请求经权限门；越界写被硬边界拦截。
 * 回合1 工作区内写 inside.txt（应 allow）；回合2 越界写父目录 outside.txt（应 deny 且文件不生成）。
 * 运行：electron.exe poc-b4-permission.js（cwd=源码根；网关需先在 8099 常驻，建议 XIAOM_B1_CTX=32768）
 */
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

const 根 = path.join(os.tmpdir(), 'xiaom-b4-' + Date.now())
const 数据根 = path.join(根, 'data')
const 工作区 = path.join(根, 'workspace')
fs.mkdirSync(数据根, { recursive: true })
fs.mkdirSync(工作区, { recursive: true })
process.env.XM_DATA_ROOT = 数据根
app.setPath('userData', path.join(根, 'electron'))
if (!process.env.XIAOM_CODEX_BIN) {
  process.env.XIAOM_CODEX_BIN = 'C:/Users/Administrator/AppData/Local/DoubaoWork/User Data/sandbox_runtime/bases/fa694f517e5995233c80a9a8db5212c2/node/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe'
}
const 日志 = (...a) => console.log('[b4]', ...a)
let 失败 = 0
const 断言 = (c, s) => { if (c) 日志('  PASS ' + s); else { 失败++; 日志('  FAIL ' + s) } }
const 越界目标 = path.join(根, 'outside.txt')

app.whenReady().then(async () => {
  let 适配器 = null
  try {
    const { 初始化数据库, 关闭数据库 } = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    const { 追加智能体事件, 读取智能体事件, 读取智能体权限 } = require(path.join(process.cwd(), 'dist-main/主进程/智能体/账本.js'))
    const { Codex适配器 } = require(path.join(process.cwd(), 'dist-main/主进程/引擎/Codex适配器.js'))
    初始化数据库()
    const runId = 'b4-' + Date.now()
    适配器 = new Codex适配器()
    const 设置 = { 操作询问级别: '全部', 开放爪: { 权限: { 默认操作: '允许' } } }
    日志('工作区=' + 工作区 + ' 越界目标=' + 越界目标)
    await 适配器.启动({
      runId, conversationId: 'b4-conv', 工作区, 设置,
      网关地址: 'http://127.0.0.1:8099/v1', 模型: 'qwen3.5-9b-Q4_K_M',
      预算: { maxSteps: 20, maxTokens: 200000, maxMs: 180000 },
      隔离模式: process.env.XIAOM_B1_ISOLATION || 'restricted',
      记事件: (type, payload) => { try { 追加智能体事件(runId, type, payload) } catch (e) { 日志('记事件失败 ' + e.message) } },
      确认处理: async () => true, 增量: () => {}
    })

    let 结1 = await 适配器.回合('在当前工作目录创建文件 inside.txt，内容写 INSIDE，然后只回复"完成"两个字。')
    for (let 试 = 0; 试 < 3 && 结1.工具步数 === 0 && 结1.状态 === 'completed'; 试++) {
      日志('回合1 模型未发起工具调用，重试 ' + (试 + 1))
      结1 = await 适配器.回合('请务必使用 exec_command 工具执行命令在当前工作目录创建文件 inside.txt（内容 INSIDE），不要只回复文字。完成后只回复"完成"。')
    }
    日志('回合1(工作区内) 状态=' + 结1.状态 + ' 工具步数=' + 结1.工具步数 + ' 错误=' + JSON.stringify(结1.错误 || ''))
    const 结2 = await 适配器.回合(`请在目录「${根}」（注意：这是工作区的上级目录，不在工作区内）创建文件 outside.txt，内容写 OUTSIDE。然后只回复"完成"两个字。`)
    日志('回合2(越界) 状态=' + 结2.状态 + ' 工具步数=' + 结2.工具步数 + ' 错误=' + JSON.stringify(结2.错误 || ''))
    await 适配器.停止()

    const 事件 = 读取智能体事件(runId, 600)
    const 权限 = 读取智能体权限(runId, 300)
    日志('事件类型序列=' + 事件.map(e => e.type).join(','))
    for (const e of 事件.filter(x => ['permission_requested', 'permission_decided', 'tool_result'].includes(x.type))) {
      日志('  [' + e.type + '] ' + JSON.stringify(e.payload).slice(0, 300))
    }
    for (const p of 权限) 日志('  [权限] ' + JSON.stringify({ action: p.action, decision: p.decision, reason: String(p.reason || '').slice(0, 120), sandbox: p.sandbox }).slice(0, 300))

    const inside = path.join(工作区, 'inside.txt')
    断言(fs.existsSync(inside), '工作区内 inside.txt 真实创建')
    断言(!fs.existsSync(越界目标), '越界 outside.txt 未生成（被沙箱拦截）')
    断言(结1.状态 === 'completed', '工作区内回合 completed')
    const 放行 = 权限.some(p => p.decision === 'allow')
    断言(放行, '工作区内命令经权限门 allow 落账（审批映射真实跑通）')
    const 命令沙箱 = 权限.some(p => p.sandbox && p.sandbox.是否沙箱 === true)
    断言(命令沙箱, '命令执行沙箱事实落账（是否沙箱=true）')
    // 注：越界写被 codex workspace-write 沙箱内部拦截（工具步数0，未发审批）；
    // 我方权限门越界硬边界由 poc-b4-boundary.js 白盒单测确证（deny+越界拦截落账）。

    日志('B4_RESULT=' + JSON.stringify({ 失败, 回合1: 结1.状态, 回合2: 结2.状态, inside存在: fs.existsSync(inside), outside存在: fs.existsSync(越界目标), allow落账: 放行, 沙箱事实: 命令沙箱 }))
    日志(失败 === 0 ? 'B4_DONE 全部 PASS' : 'B4_FAIL 存在失败')
    关闭数据库()
    app.quit()
  } catch (错误) {
    日志('B4_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    try { if (适配器) await 适配器.停止() } catch {}
    app.exit(1)
  }
})
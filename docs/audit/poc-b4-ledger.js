const { app } = require('electron')
const path = require('node:path')

app.whenReady().then(() => {
  try {
    const { 初始化数据库, 关闭数据库 } = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    const { 记录智能体权限, 更新智能体权限沙箱, 读取智能体权限 } = require(
      path.join(process.cwd(), 'dist-main/主进程/智能体/账本.js')
    )
    const { 创建权限门 } = require(path.join(process.cwd(), 'dist-main/主进程/智能体/权限门.js'))
    初始化数据库()
    const runId = 'b4-ledger-' + Date.now()
    const 记录 = 记录智能体权限({
      runId,
      stepId: 'step-1',
      action: 'execute',
      target: 'run_command: 执行本地命令',
      scope: 'once',
      decision: 'allow',
      reason: 'B4 权限账本测试'
    })
    更新智能体权限沙箱(记录.id, {
      命令: 'echo B4_LEDGER',
      是否沙箱: true,
      AppContainer: 'XiaoM.Sandbox',
      退出码: 0,
      超时: false,
      强制终止: false
    })
    const 读回 = 读取智能体权限(runId)

    // 走真实权限门：自动允许 → 执行后补写沙箱事实，验证不是只测 SQL。
    const gateRun = 'b4-gate-' + Date.now()
    const 权限门 = 创建权限门({
      runId: gateRun,
      stepId: 'step-gate',
      callId: 'call-gate',
      tool: 'run_command',
      action: 'execute',
      设置: { 开放爪: { 权限: { 默认操作: '允许' } }, 操作询问级别: '按需' },
      确认处理: async () => true
    })
    权限门.落实预检()
    权限门.记录执行结果({
      命令: 'echo B4_GATE',
      是否沙箱: true,
      AppContainer: 'XiaoM.Sandbox',
      退出码: 124,
      超时: true,
      强制终止: true
    })
    const 读回权限门 = 读取智能体权限(gateRun)

    console.log('B4_LEDGER=' + JSON.stringify(读回))
    console.log('B4_GATE=' + JSON.stringify(读回权限门))
    关闭数据库()
    app.quit()
  } catch (错误) {
    console.error('B4_LEDGER_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(1)
  }
})

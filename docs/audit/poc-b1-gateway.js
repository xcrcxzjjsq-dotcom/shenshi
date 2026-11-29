/**
 * B1 网关测试进程：用真实设置的副本启动神识推理网关，证明本地 qwen3.5-9b 通路。
 * 数据根用副本隔离，不碰用户真实数据。常驻等待 stdin 'quit' 或超时退出。
 * 运行：electron.exe poc-b1-gateway.js  （cwd=源码根）
 */
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

const 源数据根 = 'C:/Users/Administrator/AppData/Roaming/xiaom-desktop'
const 临时根 = process.env.XIAOM_B1_DATA_ROOT || path.join(os.tmpdir(), 'xiaom-b1-data-' + Date.now())
const 临时用户 = path.join(临时根, '_electron')
fs.mkdirSync(path.join(临时根, '数据'), { recursive: true })
fs.mkdirSync(临时用户, { recursive: true })
for (const 后缀 of ['', '-wal', '-shm']) {
  const 源 = path.join(源数据根, '数据', '小M.db' + 后缀)
  if (fs.existsSync(源)) fs.copyFileSync(源, path.join(临时根, '数据', '小M.db' + 后缀))
}
process.env.XM_DATA_ROOT = 临时根
app.setPath('userData', 临时用户)

const 日志 = (...a) => console.log('[gateway]', ...a)

app.whenReady().then(async () => {
  try {
    const { 初始化数据库, 关闭数据库 } = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    const { 启动兼容服务, 停止兼容服务 } = require(path.join(process.cwd(), 'dist-main/主进程/推理后端/服务.js'))
    const { 读取设置, 保存设置 } = require(path.join(process.cwd(), 'dist-main/主进程/数据层/设置仓库.js'))
    初始化数据库()
    // 测试专用：env XIAOM_B1_CTX 覆盖副本设置的本地上下文长度（codex 大提示需要更大上下文；不碰用户真实数据）
    if (process.env.XIAOM_B1_CTX) {
      const 值 = Math.max(2048, Math.min(131072, Number(process.env.XIAOM_B1_CTX) || 0))
      保存设置({ 本地上下文长度: 值 })
      日志('测试上下文覆盖 本地上下文长度=' + 值)
    }
    const 设置 = 读取设置()
    日志('数据根=' + 临时根)
    日志('model=' + 设置.model + ' runner=' + 设置.当前模型运行器 + ' 本地路径=' + 设置.当前本地模型路径)
    日志('推理服务启用=' + 设置.推理服务启用 + ' 端口=' + 设置.推理服务端口 + ' 令牌=' + (设置.推理服务令牌 ? '有' : '无'))
    const 状态 = await 启动兼容服务()
    日志('服务状态=' + JSON.stringify(状态))
    if (!状态.运行中) { 日志('GATEWAY_FAIL=服务未运行 ' + 状态.错误); app.exit(1); return }

    const 基址 = 'http://127.0.0.1:' + 状态.端口
    const 健康 = await fetch(基址 + '/healthz').then(r => r.json())
    日志('healthz=' + JSON.stringify(健康))

    日志('开始真实模型热身（首次加载 GGUF，可能 30s+）...')
    const 开始 = Date.now()
    const 体 = { model: 设置.model, stream: false, messages: [{ role: 'user', content: '只回复两个汉字：你好' }] }
    const 响应 = await fetch(基址 + '/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(体)
    })
    const 文本 = await 响应.text()
    日志('热身耗时ms=' + (Date.now() - 开始) + ' HTTP=' + 响应.status)
    日志('热身响应=' + 文本.slice(0, 800))
    if (响应.status !== 200) { 日志('GATEWAY_FAIL=模型响应非200'); app.exit(1); return }
    日志('GATEWAY_READY 端口=' + 状态.端口 + ' 数据根=' + 临时根)

    // 常驻，供 codex 探针连接；stdin quit 或 10 分钟超时退出
    const 超时 = setTimeout(() => { 日志('超时退出'); 收尾() }, (Number(process.env.XIAOM_B1_TIMEOUT_MIN) || 30) * 60 * 1000)
    process.stdin.resume()
    process.stdin.on('data', (d) => { if (String(d).includes('quit')) { clearTimeout(超时); 收尾() } })
    async function 收尾() {
      try { await 停止兼容服务(); 关闭数据库() } catch (e) { 日志('收尾错误 ' + e.message) }
      app.quit()
    }
  } catch (错误) {
    日志('GATEWAY_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(1)
  }
})

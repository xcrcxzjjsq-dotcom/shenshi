// 真实模型流式对话 → 用量事件 → 当前模型实时统计 链路验证。
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const http = require('node:http')
const { app } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '用量实时')
fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试数据, { recursive: true })
app.setPath('userData', 测试数据)

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 结果 = []
function 记(名称, 通过, 细节) {
  结果.push({ 名称, 通过: Boolean(通过), 细节 })
  console.log(`${通过 ? '✅' : '❌'}  ${名称} —— ${细节}`)
}
function 监听(服务) {
  return new Promise((解决, 拒绝) => {
    服务.once('error', 拒绝)
    服务.listen(0, '127.0.0.1', () => 解决(服务.address().port))
  })
}

app.whenReady().then(async () => {
  let 上游
  let 数据库
  try {
    上游 = http.createServer((请求, 响应) => {
      let 原文 = ''
      请求.on('data', (块) => { 原文 += 块.toString('utf8') })
      请求.on('end', async () => {
        if (请求.url !== '/v1/chat/completions') {
          响应.writeHead(404, { 'Content-Type': 'application/json' })
          响应.end('{}')
          return
        }
        const 体 = (() => { try { return JSON.parse(原文 || '{}') } catch { return {} } })()
        响应.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' })
        const 片段 = [
          { choices: [{ delta: { content: '实时' } }] },
          { choices: [{ delta: { content: '用量' } }] },
          { choices: [{ delta: { content: '测试' } }], usage: { prompt_tokens: 30, completion_tokens: 10, total_tokens: 40 } }
        ]
        for (let i = 0; i < 片段.length; i += 1) {
          响应.write('data: ' + JSON.stringify(片段[i]) + '\n\n')
          if (i < 片段.length - 1) await 等(240)
        }
        响应.end('data: [DONE]\n\n')
      })
    })
    const 端口 = await 监听(上游)

    数据库 = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
    数据库.初始化数据库()
    const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
    const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
    const 用量仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '用量仓库.js'))
    const 事件总线 = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
    const { 确保技能目录 } = require(path.join(根, 'dist-main', '主进程', '技能', '技能库.js'))
    const { 运行对话 } = require(path.join(根, 'dist-main', '主进程', '模型', '代理循环.js'))
    确保技能目录()
    设置仓库.保存设置({
      baseUrl: `http://127.0.0.1:${端口}/v1`,
      apiKey: 'sk-usage-test',
      model: 'mock-usage-model',
      modelPath: '',
      modelHeaders: '',
      modelsPath: '',
      聚合网关启用: false,
      操作询问级别: '全部',
      contextMessages: 6,
      contextTokenBudget: 16000
    })

    const 事件 = []
    事件总线.绑定主窗口({
      isDestroyed: () => false,
      webContents: {
        send: (频道, 数据) => {
          if (频道 === '聊天:事件') 事件.push(数据)
        }
      }
    })
    const 会话 = 会话仓库.新建会话('实时用量验证')
    await 运行对话({ conversationId: 会话.id, text: '请流式回复实时用量测试' })

    const 用量事件 = 事件.filter((项) => 项.type === '用量')
    const 最终事件 = 用量事件[用量事件.length - 1]
    const 部分事件 = 用量事件.find((项) => 项.本轮?.估算 === true)
    记('流式过程中发出用量事件', 用量事件.length >= 2, `${用量事件.length} 次`)
    记('生成中有本地估算用量', Boolean(部分事件), 部分事件 ? JSON.stringify(部分事件.本轮) : '没有估算事件')
    记(
      '流式结束后用接口真实 usage 覆盖',
      最终事件?.本轮?.估算 === false && 最终事件?.本轮?.总tokens === 40,
      最终事件 ? JSON.stringify(最终事件.本轮) : '没有最终用量'
    )
    const 完成 = 事件.find((项) => 项.type === '完成')
    记('对话正常完成并落库正文', Boolean(完成) && String(完成.content || '').includes('实时用量测试'), 完成 ? String(完成.content) : '无完成事件')

    const 概览 = 用量仓库.读取用量概览(设置仓库.读取设置(), 'mock-usage-model')
    记(
      '当前模型实时统计自动累加',
      概览.当前模型实时 && 概览.当前模型实时.今日总tokens >= 40 && 概览.当前模型实时.今日请求 >= 1,
      JSON.stringify(概览.当前模型实时)
    )
  } catch (错误) {
    记('测试执行', false, 错误 && 错误.stack ? 错误.stack : String(错误))
  } finally {
    try { if (上游) 上游.close() } catch {}
    try { if (数据库) 数据库.关闭数据库() } catch {}
    const 通过 = 结果.filter((项) => 项.通过).length
    console.log(`\n=== 实时用量验证：${通过}/${结果.length} 通过 ===`)
    process.exitCode = 通过 === 结果.length ? 0 : 1
    app.quit()
  }
})

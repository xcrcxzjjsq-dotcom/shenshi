// 聚合网关真实 HTTP 验证：独立临时 userData，不读取也不修改用户正式配置。
const { app } = require('electron')
const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const 临时目录 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-gateway-'))
app.setPath('userData', 临时目录)

const 结果 = []
function 记(名称, 通过, 细节) {
  结果.push({ 名称, 通过: Boolean(通过), 细节 })
  console.log(`${通过 ? '✅' : '❌'} ${名称} —— ${细节}`)
}

function 监听(服务) {
  return new Promise((解决, 拒绝) => {
    服务.once('error', 拒绝)
    服务.listen(0, '127.0.0.1', () => 解决(服务.address().port))
  })
}

app.whenReady().then(async () => {
  let 网关端口 = 0
  let 上游端口 = 0
  let 停止网关
  let 上游服务
  let 数据库模块
  try {
    上游服务 = http.createServer((请求, 响应) => {
      let 原文 = ''
      请求.on('data', (块) => { 原文 += 块.toString('utf8') })
      请求.on('end', () => {
        const 授权 = String(请求.headers.authorization || '')
        const 体 = (() => { try { return JSON.parse(原文 || '{}') } catch { return {} } })()
        if (请求.url !== '/v1/chat/completions') {
          响应.writeHead(404, { 'Content-Type': 'application/json' })
          响应.end(JSON.stringify({ error: { message: 'not found' } }))
          return
        }
        if (授权.includes('sk-bad')) {
          响应.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '1' })
          响应.end(JSON.stringify({ error: { message: 'mock rate limited' } }))
          return
        }
        if (!授权.includes('sk-good')) {
          响应.writeHead(401, { 'Content-Type': 'application/json' })
          响应.end(JSON.stringify({ error: { message: 'mock unauthorized' } }))
          return
        }
        if (体.stream) {
          响应.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store'
          })
          响应.write('data: ' + JSON.stringify({ choices: [{ delta: { content: '你' } }] }) + '\n\n')
          响应.write('data: ' + JSON.stringify({ choices: [{ delta: { content: '好' } }] }) + '\n\n')
          响应.write('data: ' + JSON.stringify({
            choices: [{ delta: {} }],
            usage: { prompt_tokens: 3, completion_tokens: 5, total_tokens: 8 }
          }) + '\n\n')
          响应.end('data: [DONE]\n\n')
          return
        }
        响应.writeHead(200, { 'Content-Type': 'application/json' })
        响应.end(JSON.stringify({
          id: 'mock-' + Date.now(),
          object: 'chat.completion',
          model: 体.model || 'mock-model',
          choices: [{ index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 3, completion_tokens: 5, total_tokens: 8 }
        }))
      })
    })
    上游端口 = await 监听(上游服务)

    数据库模块 = require('../dist-main/主进程/数据层/数据库.js')
    数据库模块.初始化数据库()
    const 设置仓库 = require('../dist-main/主进程/数据层/设置仓库.js')
    const 模型仓库 = require('../dist-main/主进程/数据层/模型配置仓库.js')
    const 网关模块 = require('../dist-main/主进程/模型/聚合网关.js')
    停止网关 = 网关模块.停止聚合网关

    const 令牌 = 'xm-gateway-test-' + Date.now()
    设置仓库.保存设置({
      聚合网关启用: true,
      聚合网关端口: 0,
      聚合网关访问令牌: 令牌,
      聚合每分钟请求上限: 0,
      聚合每分钟token上限: 0,
      聚合并发上限: 2
    })
    // 端口 0 会被归一化规则拒绝；改成固定高位端口后再启动
    设置仓库.保存设置({ 聚合网关端口: 17979 })

    const 基础 = {
      baseUrl: `http://127.0.0.1:${上游端口}/v1`,
      model: 'mock-model',
      modelPath: '/chat/completions',
      modelsPath: '',
      modelHeaders: '',
      用途: '网关验证',
      启用: true,
      参与聚合: true,
      每日token上限: 2_000_000,
      每日请求上限: 0
    }
    const 库1 = 模型仓库.保存模型配置({ ...基础, 名称: '坏 Key', 服务商: 'mock', apiKey: 'sk-bad' })
    const id1 = 库1.当前模型id
    const 库2 = 模型仓库.保存模型配置({ ...基础, 名称: '好 Key', 服务商: 'mock', apiKey: 'sk-good' })
    const id2 = 库2.模型列表.find((项) => 项.名称 === '好 Key').id

    const 状态 = await 网关模块.启动聚合网关()
    网关端口 = 状态.端口
    记('网关启动并监听', 状态.运行中 && 状态.端口 > 0, JSON.stringify(状态))

    const 基址 = `http://127.0.0.1:${网关端口}`
    const 健康 = await fetch(`${基址}/health`)
    const 健康体 = await 健康.json()
    记('健康检查无需令牌', 健康.status === 200 && 健康体.ok === true, `HTTP ${健康.status}`)

    const 未授权 = await fetch(`${基址}/v1/models`)
    记('模型列表拒绝无令牌', 未授权.status === 401, `HTTP ${未授权.status}`)

    const 模型列表 = await fetch(`${基址}/v1/models`, { headers: { Authorization: `Bearer ${令牌}` } })
    const 模型列表体 = await 模型列表.json()
    记(
      '模型列表返回聚合模型',
      模型列表.status === 200 && Array.isArray(模型列表体.data) && 模型列表体.data.length === 2,
      `HTTP ${模型列表.status}，${Array.isArray(模型列表体.data) ? 模型列表体.data.length : '?'} 条`
    )

    const 请求头 = { Authorization: `Bearer ${令牌}`, 'Content-Type': 'application/json' }
    const 发对话 = (体, 额外头 = {}) => fetch(`${基址}/v1/chat/completions`, {
      method: 'POST',
      headers: { ...请求头, ...额外头 },
      body: JSON.stringify(体)
    })
    const 非流式 = await 发对话(
      { model: 'mock-model', messages: [{ role: 'user', content: 'ping' }], max_tokens: 10 },
      { 'x-xiaom-model-config': id1 }
    )
    const 非流式原文 = await 非流式.text()
    let 非流式体 = {}
    try { 非流式体 = JSON.parse(非流式原文) } catch {}
    const 上游标识 = 非流式.headers.get('x-xiaom-upstream') || ''
    const 命中Key = 非流式.headers.get('x-xiaom-key') || ''
    记(
      '坏 Key 429 自动切到好 Key',
      非流式.status === 200 && 非流式体.choices?.[0]?.message?.content === 'pong' && 命中Key === id2,
      `HTTP ${非流式.status}，x-xiaom-key=${命中Key}，上游=${上游标识}，正文=${非流式原文.slice(0, 300)}`
    )
    记('响应头暴露上游但不暴露 Key', 上游标识.length > 0 && !上游标识.includes('sk-'), 上游标识 || '空')

    const 流式 = await 发对话(
      { model: 'mock-model', stream: true, messages: [{ role: 'user', content: 'stream' }], max_tokens: 10 },
      { 'x-xiaom-model-config': id2 }
    )
    const 流式文本 = await 流式.text()
    记(
      'SSE 流式透传完整',
      流式.status === 200 && 流式文本.includes('"content":"你"') && 流式文本.includes('"content":"好"') && 流式文本.includes('[DONE]'),
      `HTTP ${流式.status}，${流式文本.length} 字节，${流式文本.slice(0, 300)}`
    )
    记('流式响应带上游标识', (流式.headers.get('x-xiaom-key') || '') === id2, 流式.headers.get('x-xiaom-upstream') || '空')

    设置仓库.保存设置({ 聚合每分钟请求上限: 1 })
    const 限速 = await 发对话({ model: 'mock-model', messages: [{ role: 'user', content: 'again' }], max_tokens: 10 })
    const 限速体 = await 限速.json()
    记('全局每分钟请求上限生效', 限速.status === 429 && String(限速体.error?.message || '').includes('上限'), `HTTP ${限速.status}：${限速体.error?.message || ''}`)
    设置仓库.保存设置({ 聚合每分钟请求上限: 0 })

    // 只保留好 Key 参与聚合，再把它的每日 token 上限压到 1，验证单 Key 日上限
    模型仓库.保存模型配置({ ...基础, id: id1, 名称: '坏 Key', apiKey: '', 参与聚合: false, 每日token上限: 2_000_000 })
    模型仓库.保存模型配置({ ...基础, id: id2, 名称: '好 Key', apiKey: '', 参与聚合: true, 每日token上限: 1 })
    const 日上限 = await 发对话(
      { model: 'mock-model', messages: [{ role: 'user', content: 'cap' }], max_tokens: 10 },
      { 'x-xiaom-model-config': id2 }
    )
    const 日上限体 = await 日上限.json()
    记(
      '单 Key 每日 token 上限拦截',
      日上限.status === 429 && String(日上限体.error?.message || '').includes('token 上限'),
      `HTTP ${日上限.status}：${日上限体.error?.message || ''}`
    )
  } catch (错误) {
    记('测试执行', false, 错误 && 错误.stack ? 错误.stack : String(错误))
  } finally {
    try { if (停止网关) await 停止网关() } catch {}
    try { if (上游服务) 上游服务.close() } catch {}
    try { if (数据库模块) 数据库模块.关闭数据库() } catch {}
    const 通过 = 结果.filter((项) => 项.通过).length
    console.log(`\n=== 聚合网关验证：${通过}/${结果.length} 通过 ===`)
    console.log('临时目录：' + 临时目录)
    process.exitCode = 通过 === 结果.length ? 0 : 1
    app.quit()
  }
})

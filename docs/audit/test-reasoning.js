/**
 * 批 J 自检：上下文折叠（确定性摘要 + 缓存）、小模型先答路由、轻量失败回退。
 * 临时数据目录；模型用 mock 的 流式对话 替换，不发真实网络请求。
 *   node_modules\electron\dist\electron.exe docs\audit\test-reasoning.js --no-sandbox
 */
const { app } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = path.resolve(__dirname, '..', '..')
const 临时 = path.join(os.tmpdir(), 'xiaom-reasoning-test')
fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(临时, { recursive: true })
process.env.XM_DATA_ROOT = path.join(临时, '数据')

const 载 = (相对) => require(path.join(根, 'dist-main', '主进程', 相对))
const 检查点 = []
function 查(名, 实际, 期望) {
  const 过 = JSON.stringify(实际) === JSON.stringify(期望)
  检查点.push({ 名, 过, 实际, 期望 })
  console.log(`${过 ? '通过' : '失败'} · ${名}：实际=${JSON.stringify(实际)}`)
}

function 造长历史(会话仓库, 消息仓库, 会话id, 轮数) {
  for (let 序 = 0; 序 < 轮数; 序 += 1) {
    const 长文 = `第${序 + 1}轮细节：` + '这是一段用于推高上下文预算的较早对话内容，包含方案、约束和结论。'.repeat(80)
    消息仓库.追加消息({ conversationId: 会话id, role: 'user', content: 长文 })
    消息仓库.追加消息({ conversationId: 会话id, role: 'assistant', content: 长文 + '（回答）' })
  }
}

app.whenReady().then(async () => {
  try {
    const 折叠模块 = 载('模型/上下文折叠.js')
    const 路由模块 = 载('模型/推理路由.js')
    const 设置仓库 = 载('数据层/设置仓库.js')
    const 模型仓库 = 载('数据层/模型配置仓库.js')
    const 会话仓库 = 载('数据层/会话仓库.js')
    const 消息仓库 = 载('数据层/消息仓库.js')
    const 客户端 = 载('模型/客户端.js')
    const 代理循环 = 载('模型/代理循环.js')

    // ---------- 1. 折叠纯函数 ----------
    折叠模块.清空折叠缓存()
    const 长轮 = (标签) => `第${标签}轮目标：` + '需要保留结论但可以省略细节的较长历史内容。'.repeat(40)
    const 负载 = [{ role: 'system', content: '你是神识。' }]
    for (let 序 = 1; 序 <= 10; 序 += 1) {
      负载.push({ role: 'user', content: 长轮(序) })
      负载.push({ role: 'assistant', content: `答${序}：`, tool_calls: [{ id: `c${序}`, type: 'function', function: { name: 'read_file', arguments: '{}' } }] })
      负载.push({ role: 'tool', tool_call_id: `c${序}`, name: 'read_file', content: '工具结果占位' })
    }
    const 折叠 = 折叠模块.折叠上下文(负载, 8000, 4, { 缓存键: 'conv-fold', 启用缓存: true })
    查('折叠触发', 折叠.折叠条数 > 0, true)
    查('折叠后 token 少于折叠前', 折叠.折叠后token < 折叠.折叠前token, true)
    const 保留用户 = 折叠.列表.filter((项) => 项.role === 'user').length
    查('保留最近 4 轮用户消息', 保留用户, 4)
    查('摘要写入系统消息', String(折叠.列表[0].content).includes('更早上下文已折叠'), true)
    const 配对完整 = 折叠.列表.every((项, 位置) => {
      if (项.role !== 'tool') return true
      return 折叠.列表[位置 - 1]?.role === 'assistant'
    })
    查('tool 结果仍紧跟 assistant', 配对完整, true)

    const 再折 = 折叠模块.折叠上下文(负载, 8000, 4, { 缓存键: 'conv-fold', 启用缓存: true })
    查('相同前缀命中折叠缓存', 再折.缓存命中, true)
    查('缓存摘要与首次一致', 再折.摘要token, 折叠.摘要token)

    const 少轮 = 折叠模块.折叠上下文([{ role: 'system', content: 's' }, { role: 'user', content: 长轮(1) }, { role: 'assistant', content: 长轮(1) }], 8000, 4)
    查('轮数不足不折叠', 少轮.折叠条数, 0)

    // 二次折叠：旧摘要应被吸收进新摘要，而不是每折一次就多堆一段标题
    const 二次输入 = [...折叠.列表]
    for (let 序 = 11; 序 <= 14; 序 += 1) {
      二次输入.push({ role: 'user', content: 长轮(序) })
      二次输入.push({ role: 'assistant', content: 长轮(序) })
    }
    const 二次 = 折叠模块.折叠上下文(二次输入, 8000, 4, { 缓存键: 'conv-fold', 启用缓存: true })
    const 标题数 = (String(二次.列表[0].content).match(/【更早上下文已折叠/g) || []).length
    查('二次折叠仍触发', 二次.折叠条数 > 0, true)
    查('系统里只保留一个折叠标题', 标题数, 1)

    // ---------- 2. 路由纯判定 ----------
    const 默认 = 设置仓库.默认设置()
    const 主模型 = 模型仓库.保存模型配置({
      名称: '主模型', 服务商: 'mock', baseUrl: 'http://127.0.0.1:1/v1', model: 'main-model', apiKey: 'k', 启用: true
    }).模型列表.find((项) => 项.名称 === '主模型')
    const 轻模型 = 模型仓库.保存模型配置({
      名称: '轻量模型', 服务商: 'mock', baseUrl: 'http://127.0.0.1:1/v1', model: 'tiny-model', apiKey: 'k', 启用: true
    }).模型列表.find((项) => 项.名称 === '轻量模型')
    模型仓库.设为当前模型(主模型.id)
    const 开 = 设置仓库.保存设置({ 小模型先答: true, 轻量模型id: 轻模型.id, 上下文折叠: true, 上下文折叠保留轮数: 4, 推理缓存: true, contextTokenBudget: 8000 })
    const 判定 = (文本, 附件数 = 0, 历史 = 0) => 路由模块.判断轻量请求(文本, 附件数, 历史, 开)
    查('短问候适走轻量', 判定('你好').适合, true)
    查('工具意图不走轻量', 判定('帮我读取 D:\\a.txt').适合, false)
    查('附件不走轻量', 判定('看看这个', 1).适合, false)
    查('长文本不走轻量', 判定('啊'.repeat(81)).适合, false)
    查('网址不走轻量', 判定('总结 https://example.com').适合, false)
    查('较长历史不走轻量', 判定('继续', 0, 7).适合, false)
    查('关闭时一律不走轻量', 路由模块.判断轻量请求('你好', 0, 0, { ...开, 小模型先答: false }).适合, false)

    // ---------- 3. 端到端：短句走轻量、复杂句走主模型 ----------
    const 调用 = []
    客户端.流式对话 = async function* (设置, 负载, 工具) {
      调用.push({ model: 设置.model, 工具数: 工具.length, 负载 })
      yield { type: 'content', text: `来自 ${设置.model}` }
    }
    const 短会话 = 会话仓库.新建会话('路由-短句')
    await 代理循环.运行对话({ conversationId: 短会话.id, text: '你好', attachments: [] })
    查('短句只在轻量模型上调用一次', 调用.map((项) => 项.model), ['tiny-model'])
    查('轻量调用不带工具', 调用[0].工具数, 0)

    调用.length = 0
    const 复杂会话 = 会话仓库.新建会话('路由-复杂')
    await 代理循环.运行对话({ conversationId: 复杂会话.id, text: '帮我读取 D:\\软件建设\\a.txt 并总结', attachments: [] })
    查('复杂句走主模型', 调用.map((项) => 项.model), ['main-model'])
    查('主模型带工具', 调用[0].工具数 > 0, true)

    // ---------- 4. 轻量失败回退主模型 ----------
    调用.length = 0
    客户端.流式对话 = async function* (设置, 负载, 工具) {
      调用.push({ model: 设置.model, 工具数: 工具.length })
      if (设置.model === 'tiny-model') throw new Error('轻量通道 503')
      yield { type: 'content', text: '主模型兜底完成' }
    }
    const 回退会话 = 会话仓库.新建会话('路由-回退')
    await 代理循环.运行对话({ conversationId: 回退会话.id, text: '你好', attachments: [] })
    查('轻量失败后切主模型', 调用.map((项) => 项.model), ['tiny-model', 'main-model'])
    查('回退调用带主模型工具', 调用[1].工具数 > 0, true)
    const 回答 = 消息仓库.列出消息(回退会话.id).filter((项) => 项.role === 'assistant').pop()
    查('回退回答已落库', String(回答?.content || '').includes('主模型兜底完成'), true)

    // ---------- 5. 端到端：长历史触发折叠 ----------
    调用.length = 0
    客户端.流式对话 = async function* (设置, 负载) {
      调用.push({ model: 设置.model, 负载 })
      yield { type: 'content', text: '收到长历史' }
    }
    const 长会话 = 会话仓库.新建会话('折叠-长历史')
    造长历史(会话仓库, 消息仓库, 长会话.id, 12)
    await 代理循环.运行对话({ conversationId: 长会话.id, text: '继续说说下一步', attachments: [] })
    const 系统段 = String(调用[0]?.负载?.[0]?.content || '')
    查('长历史请求只调主模型', 调用.map((项) => 项.model), ['main-model'])
    查('模型收到折叠摘要', 系统段.includes('更早上下文已折叠'), true)
    查('折叠后仍保留最近轮次', 调用[0].负载.filter((项) => 项.role === 'user').length >= 1, true)

    const 失败 = 检查点.filter((项) => !项.过)
    console.log(`\n结果：${检查点.length - 失败.length}/${检查点.length} 通过`)
    app.exit(失败.length === 0 ? 0 : 2)
  } catch (错误) {
    console.log('[异常] ' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(3)
  }
})

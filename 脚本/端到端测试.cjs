/**
 * 端到端自检：用本地假 OpenAI 兼容服务驱动真实 Agent 循环，
 * 验证流式解析、function calling、工具执行、记忆写入与技能落盘。
 * 运行：npx electron 脚本/端到端测试.cjs
 */

const path = require('node:path')
const fs = require('node:fs')
const http = require('node:http')
const crypto = require('node:crypto')
const { app } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据目录 = path.join(根, '验证记录', '端到端')
const 测试工作区 = path.join(根, '验证记录', '测试工作区')
const 端口 = 18099

fs.rmSync(测试数据目录, { recursive: true, force: true })
fs.rmSync(测试工作区, { recursive: true, force: true })
fs.mkdirSync(测试数据目录, { recursive: true })
fs.mkdirSync(测试工作区, { recursive: true })
// 测试必须写进自己的数据根，不能因为 app.getAppPath() 是脚本目录而落到 脚本\设置。
process.env.XM_DATA_ROOT = 测试数据目录
app.setPath('userData', 测试数据目录)
// 导出 PDF 会创建并销毁隐藏窗口；测试进程没有主窗口，阻止 Electron 因“窗口全关”自动退出
app.on('window-all-closed', () => {})

const 结果 = []
function 断言(名称, 条件, 细节) {
  结果.push({ 名称, 通过: Boolean(条件), 细节: 细节 ?? '' })
  console.log(`${条件 ? '✅' : '❌'} ${名称}${细节 ? ' —— ' + 细节 : ''}`)
}

function 流块(delta, finish) {
  return {
    id: 'chatcmpl-mock',
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish ?? null }]
  }
}

function 写SSE(res, 块列表) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive'
  })
  for (const 块 of 块列表) res.write('data: ' + JSON.stringify(块) + '\n\n')
  res.write('data: [DONE]\n\n')
  res.end()
}

let 第几次请求 = 0
const 请求记录 = []

const 服务 = http.createServer((req, res) => {
  if (!req.url.includes('/chat/completions')) {
    res.writeHead(404).end('not found')
    return
  }
  let 正文 = ''
  req.on('data', (块) => {
    正文 += 块
  })
  req.on('end', () => {
    第几次请求 += 1
    let 负载 = {}
    try {
      负载 = JSON.parse(正文)
    } catch {
      // 忽略
    }
    请求记录.push({ 序号: 第几次请求, messages: Array.isArray(负载.messages) ? 负载.messages : [] })
    const 消息条数 = Array.isArray(负载.messages) ? 负载.messages.length : 0
    console.log(`  · 第 ${第几次请求} 次模型请求：messages=${消息条数}，tools=${(负载.tools || []).length}`)

    const 最后用户文本 = Array.isArray(负载.messages)
      ? [...负载.messages].reverse().find((项) => 项 && 项.role === 'user')?.content
      : ''
    if (typeof 最后用户文本 === 'string' && 最后用户文本.includes('慢响应')) {
      setTimeout(() => 写SSE(res, [流块({ content: '慢响应完成' }), 流块({}, 'stop')]), 1200)
      return
    }
    if (typeof 最后用户文本 === 'string' && 最后用户文本.includes('第二次')) {
      setTimeout(() => 写SSE(res, [流块({ content: '第二次完成' }), 流块({}, 'stop')]), 600)
      return
    }

    if (第几次请求 === 1) {
      // 第一轮：一次性要三类工具（写文件 / 存记忆 / 存技能）
      写SSE(res, [
        流块({
          tool_calls: [
            {
              index: 0,
              id: 'call_write',
              type: 'function',
              function: {
                name: 'write_file',
                arguments: JSON.stringify({
                  path: '测试输出/自检.txt',
                  content: '第一行：小M 端到端自检\n第二行：工具调用链路正常'
                })
              }
            },
            {
              index: 1,
              id: 'call_memory',
              type: 'function',
              function: {
                name: 'save_memory',
                arguments: JSON.stringify({
                  content: '用户偏好：回答问题先给结论，再给细节',
                  category: '偏好',
                  tags: '偏好,结论',
                  importance: 5
                })
              }
            },
            {
              index: 2,
              id: 'call_skill',
              type: 'function',
              function: {
                name: 'create_skill',
                arguments: JSON.stringify({
                  name: '端到端自检流程',
                  description: '写文件、读回校验、沉淀技能的最小闭环',
                  tags: '测试,自检',
                  content: '## 适用场景\n需要验证工具链路时。\n\n## 步骤\n1. 写入文件\n2. 读回比对\n3. 记录结论'
                })
              }
            }
          ]
        }, 'tool_calls')
      ])
      return
    }

    if (第几次请求 === 2) {
      // 第二轮：读回文件，验证工具结果能回流给模型
      写SSE(res, [
        流块({
          tool_calls: [
            {
              index: 0,
              id: 'call_read',
              type: 'function',
              function: { name: 'read_file', arguments: JSON.stringify({ path: '测试输出/自检.txt' }) }
            }
          ]
        }, 'tool_calls')
      ])
      return
    }

    // 第 4 轮起：附件测试等后续场景，直接给一个简单答复
    if (第几次请求 >= 4) {
      写SSE(res, [流块({ content: '收到，已读取附件内容。' }), 流块({}, 'stop')])
      return
    }

    // 第三轮：流式输出最终答复（拆成多块，验证增量解析）
    const 答复 = [
      '已完成三件事：',
      '写入 `测试输出/自检.txt`，',
      '记录一条长期记忆，',
      '并沉淀技能「端到端自检流程」。'
    ]
    写SSE(res, [...答复.map((段) => 流块({ content: 段 })), 流块({}, 'stop')])
  })
})

app.whenReady().then(async () => {
  const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
  const 消息仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '消息仓库.js'))
  const 记忆仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '记忆仓库.js'))
  const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
  const 数据库 = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
  const 技能库 = require(path.join(根, 'dist-main', '主进程', '技能', '技能库.js'))
  const 事件总线 = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
  const 安全 = require(path.join(根, 'dist-main', '主进程', '工具', '安全.js'))
  const 代理循环 = require(path.join(根, 'dist-main', '主进程', '模型', '代理循环.js'))
  const 对话队列 = require(path.join(根, 'dist-main', '主进程', '任务', '对话队列.js'))
  const 提示词 = require(path.join(根, 'dist-main', '主进程', '模型', '提示词.js'))
  const 任务仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '任务仓库.js'))
  const 工具清单 = require(path.join(根, 'dist-main', '主进程', '工具', '清单.js'))

  const 事件记录 = []
  事件总线.绑定主窗口({
    isDestroyed: () => false,
    webContents: { send: (频道, 数据) => 事件记录.push({ 频道, 数据 }) }
  })

  数据库.初始化数据库()
  技能库.确保技能目录()

  设置仓库.保存设置({
    baseUrl: `http://127.0.0.1:${端口}/v1`,
    apiKey: 'test-key',
    model: 'mock-model',
    workingDir: 测试工作区,
    autoMemory: true,
    maxAgentSteps: 6
  })
  // 超时用例验证命令本身能被终止；AppContainer 会拦截 ping 的 ICMP，测试环境显式关闭系统沙箱
  const 基础设置 = 设置仓库.读取设置()
  设置仓库.保存设置({
    开放爪: {
      ...基础设置.开放爪,
      沙盒: { ...基础设置.开放爪.沙盒, 操作系统沙箱: false }
    }
  })
  // 重新生成走真实对话队列；测试进程不会加载 ipc，需要自己注册执行器
  对话队列.设置对话执行器((请求, 选项) => 代理循环.运行对话(请求, 选项), 代理循环.停止生成)

  await new Promise((完成) => 服务.listen(端口, '127.0.0.1', 完成))
  console.log('假模型服务已就绪：http://127.0.0.1:' + 端口)

  const 会话 = 会话仓库.新建会话()
  console.log('新建会话：' + 会话.id)

  await 代理循环.运行对话({
    conversationId: 会话.id,
    text: '帮我写一个文件，把结论记进记忆，再沉淀成技能'
  }, { 确认处理: async () => true })

  console.log('事件类型序列：' + JSON.stringify(事件记录.map((项) => 项.数据 && 项.数据.type)))
  const 错误事件 = 事件记录.find((项) => 项.数据 && 项.数据.type === '错误')
  if (错误事件) console.log('错误事件：' + 错误事件.数据.message)

  // ---------- 断言 ----------
  const 消息 = 消息仓库.列出消息(会话.id)
  const 角色序 = 消息.map((项) => 项.role)
  console.log('消息角色序列：' + 角色序.join(' → '))

  断言('模型只请求了 3 轮（工具调用被正确回灌）', 第几次请求 === 3, `实际 ${第几次请求} 轮`)
  断言('消息落库完整（user → assistant(tool) → tool ×3 → assistant(tool) → tool → assistant）',
    消息.length === 8,
    `实际 ${消息.length} 条：${角色序.join(',')}`)
  断言('消息表里有 4 条工具消息',
    消息.filter((项) => 项.role === 'tool').length === 4,
    `实际 ${消息.filter((项) => 项.role === 'tool').length} 条`)

  const 文件 = path.join(测试工作区, '测试输出', '自检.txt')
  断言('write_file 真的落地到工作区', fs.existsSync(文件), 文件)
  断言('文件内容正确', fs.existsSync(文件) && fs.readFileSync(文件, 'utf-8').includes('工具调用链路正常'))

  const 记忆 = 记忆仓库.检索记忆('用户偏好', 10)
  断言('记忆写入并可被 FTS5/LIKE 检索到', 记忆.length >= 1, 记忆.map((项) => 项.content).join(' | '))

  const 技能文件 = 技能库.列出技能().find((项) => 项.name === '端到端自检流程')
  断言('create_skill 把技能写成了磁盘文件',
    Boolean(技能文件),
    path.join(测试数据目录, '数据', '技能') + ' 下共 ' + 技能库.列出技能().length + ' 个技能')

  const 最终正文 = 消息.filter((项) => 项.role === 'assistant').pop()
  const 增量数 = 事件记录.filter((项) => 项.数据 && 项.数据.type === '增量').length
  断言('流式输出被拆成多块增量推送到界面', 增量数 >= 4, `增量事件 ${增量数} 次`)
  断言('最终答复内容正确',
    Boolean(最终正文 && 最终正文.content.includes('并沉淀技能')),
    最终正文 ? 最终正文.content : '（无）')
  断言('工具事件成对推送（开始/结束各 4 次）',
    事件记录.filter((项) => 项.数据 && 项.数据.type === '工具开始').length === 4 &&
      事件记录.filter((项) => 项.数据 && 项.数据.type === '工具结束').length === 4)

  const 系统提示 = 提示词.构建系统提示(设置仓库.读取设置(), '我的偏好是先给结论吗')
  断言('系统提示里带上了检索到的记忆', 系统提示.includes('先给结论'), `提示词 ${系统提示.length} 字`)
  断言('系统提示里带上了技能索引', 系统提示.includes('端到端自检流程'))

  // 可靠性：任务账本必须记录计划/步骤/产物，且状态可查询
  const 任务列表 = 任务仓库.任务列表(10)
  const 首个任务 = 任务列表.find((项) => 项.goal.includes('写一个文件'))
  断言('任务账本记录运行状态与步骤数',
    Boolean(首个任务) && 首个任务.status === '成功' && 首个任务.stepsCount >= 5 && 首个任务.failedSteps === 0,
    首个任务 ? `${首个任务.status} · ${首个任务.stepsCount} 步 · ${首个任务.failedSteps} 失败` : '（无任务）')
  const 首任务详情 = 首个任务 ? 任务仓库.取任务(首个任务.id) : null
  断言('任务账本可回看步骤与产物',
    Boolean(首任务详情 && 首任务详情.steps.length >= 5 && 首任务详情.artifacts.length >= 1),
    首任务详情 ? `步骤 ${首任务详情.steps.length} · 产物 ${首任务详情.artifacts.length}` : '（无）')
  断言('任务账本统计可读', 任务仓库.任务统计().total >= 1, JSON.stringify(任务仓库.任务统计()))
  const 卡片 = 工具清单.读取工具卡片()
  断言('工具卡片清单包含 update_plan 且标记只读',
    Boolean(卡片.find((项) => 项.名称 === 'update_plan' && 项.风险 === '只读' && 项.已启用)),
    `共 ${卡片.length} 个工具`)

  // 安全边界
  let 越界拦截 = false
  try {
    安全.解析受限路径('../越界.txt', 测试工作区)
  } catch {
    越界拦截 = true
  }
  断言('路径越界被拒绝', 越界拦截)

  const 禁止原因 = 安全.检查绝对禁止('rm -rf /')
  断言('危险命令命中绝对禁止清单', Boolean(禁止原因), String(禁止原因))
  const 普通命令 = 安全.评估命令风险('dir')
  断言('普通查询命令为低风险', 普通命令 && 普通命令.等级 === '低', 普通命令 && 普通命令.等级)

  // ---------- 本轮审计修复的回归断言 ----------
  const 工具注册 = require(path.join(根, 'dist-main', '主进程', '工具', '注册.js'))
  const 记忆引擎 = require(path.join(根, 'dist-main', '主进程', '记忆', '记忆引擎.js'))
  const 本地日期 = require(path.join(根, 'dist-main', '主进程', '本地日期.js'))
  const 进化引擎 = require(path.join(根, 'dist-main', '主进程', '进化', '进化引擎.js'))

  // 1) 技能文件名不允许写出技能目录
  const 技能目录 = path.join(测试数据目录, '技能')
  const 目录外目标 = path.join(测试数据目录, '越界证明.md')
  fs.rmSync(目录外目标, { force: true })
  技能库.保存技能({
    name: '越界测试',
    description: '测试',
    content: 'test',
    file: '../../越界证明.md'
  })
  断言(
    'create_skill 的 file 参数无法写出技能目录',
    !fs.existsSync(目录外目标) && fs.existsSync(path.join(技能目录, '越界证明.md')),
    `目录外存在=${fs.existsSync(目录外目标)}，目录内存在=${fs.existsSync(path.join(技能目录, '越界证明.md'))}`
  )

  // 2) 命令超时必须终止并按时返回（不挂死）
  const 命令开始 = Date.now()
  const 命令结果 = await 工具注册.执行工具(
    'run_command',
    JSON.stringify({ command: 'ping -n 6 127.0.0.1', timeoutMs: 1200 }),
    {
      conversationId: 会话.id,
      设置: 设置仓库.读取设置(),
      工作目录: 测试工作区,
      请求确认: async () => true
    }
  )
  const 命令耗时 = Date.now() - 命令开始
  断言(
    'run_command 超时会终止并返回（不挂死）',
    命令结果.ok === false && String(命令结果.content).includes('超时') && 命令耗时 < 8000,
    `耗时 ${命令耗时}ms，内容首行：${String(命令结果.content).split('\n')[0]}`
  )

  // 3) 系统提示里的工具数量与实际工具清单一致
  const 系统提示2 = 提示词.构建系统提示(设置仓库.读取设置(), '随便问一句')
  断言(
    '系统提示的工具数量与实际清单一致',
    系统提示2.includes(`可用的工具：${工具注册.工具定义.length} 个`),
    `工具定义 ${工具注册.工具定义.length} 个`
  )

  // 4) 记忆相关性：中文提问能命中字面相关的记忆
  记忆引擎.记住({ content: '用户写代码偏好 TypeScript，回答要给完整代码', category: '偏好', importance: 4 })
  const 相关 = 记忆仓库.相关记忆('帮我用 TypeScript 写个脚本', 6)
  断言(
    '中文提问能命中字面相关的记忆',
    相关.some((项) => 项.content.includes('TypeScript')),
    相关.map((项) => 项.content).join(' | ') || '（0 条）'
  )

  // 5) 日期口径按本地时区
  设置仓库.写入元数据('最后复盘日期', 本地日期.本地日期())
  断言(
    '今日是否已复盘 使用本地日期',
    进化引擎.今日是否已复盘(),
    `本地日期 ${本地日期.本地日期()}`
  )

  // 6) 附件正文只在本轮发送，不写进历史
  const 附件正文标记 = '这是附件里的独特标记文本-ABC123'
  const 附件会话 = 会话仓库.新建会话('附件测试')
  await 代理循环.运行对话({
    conversationId: 附件会话.id,
    text: '请阅读附件',
    attachments: [{ name: '笔记.txt', content: 附件正文标记, size: 附件正文标记.length }]
  }, { 确认处理: async () => true })
  const 附件消息 = 消息仓库.列出消息(附件会话.id)
  const 落库用户消息 = 附件消息.find((项) => 项.role === 'user')
  // 第 4 次请求可能是自动命名/记忆提取（tools=0），所以按内容找而不是按序号找
  const 带附件的请求 = 请求记录.find((项) =>
    项.messages.some((消息项) => String(消息项.content ?? '').includes(附件正文标记))
  )
  断言(
    '附件正文只在当轮上下文出现，不写进历史消息',
    Boolean(落库用户消息) &&
      !落库用户消息.content.includes(附件正文标记) &&
      落库用户消息.content.includes('本轮随消息附上文件') &&
      Boolean(带附件的请求),
    `落库含正文=${Boolean(落库用户消息 && 落库用户消息.content.includes(附件正文标记))}，当轮请求含正文=${Boolean(
      带附件的请求
    )}，落库内容=${落库用户消息 ? 落库用户消息.content : '（无）'}`
  )

  // 7) fetch_url 拒绝本机 / 内网地址
  const 抓取 = require(path.join(根, 'dist-main', '主进程', '搜索', '网页抓取.js'))
  let 内网拦截 = false
  let 内网消息 = ''
  try {
    await 抓取.抓取网页('http://127.0.0.1:8099/secret')
  } catch (错误) {
    内网拦截 = true
    内网消息 = 错误 instanceof Error ? 错误.message : String(错误)
  }
  断言('fetch_url 拒绝本机/内网地址', 内网拦截 && 内网消息.includes('内网'), 内网消息)

  // 8) 上下文超出估算预算时会从 user 边界裁剪，且不留下孤立的 tool 消息
  const 大负载 = [{ role: 'system', content: '系统提示' }]
  for (let i = 0; i < 12; i += 1) {
    大负载.push({ role: 'user', content: '中'.repeat(4000) + i })
    大负载.push({ role: 'assistant', content: '好'.repeat(200) })
  }
  const 裁剪结果 = 代理循环.裁剪上下文(大负载, 32000)
  const 首条非系统 = 裁剪结果.列表[1]
  断言(
    '上下文超出 token 预算时按 user 边界裁剪',
    裁剪结果.省略数 > 0 &&
      裁剪结果.列表[0].role === 'system' &&
      Boolean(首条非系统) &&
      首条非系统.role === 'user' &&
      裁剪结果.列表.length < 大负载.length,
    `省略 ${裁剪结果.省略数} 条，剩余 ${裁剪结果.列表.length} 条，首条非系统=${首条非系统 ? 首条非系统.role : '（无）'}`
  )

  // 8.1) 单轮工具结果把预算撑爆时，必须保留当前 user，不能只剩 system
  const 长工具轮 = [
    { role: 'system', content: '系统提示'.repeat(300) },
    { role: 'user', content: '检查软件UIBUG' }
  ]
  const 调用列表 = []
  const 工具消息 = []
  for (let i = 0; i < 20; i += 1) {
    const id = `call-${i}`
    调用列表.push({ id, type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: `文件-${i}.ts` }) } })
    工具消息.push({ role: 'tool', tool_call_id: id, content: `第 ${i} 个工具结果：` + '内容'.repeat(3000) })
  }
  长工具轮.push({ role: 'assistant', content: null, tool_calls: 调用列表 }, ...工具消息)
  const 单轮裁剪 = 代理循环.裁剪上下文(长工具轮, 32000)
  const 单轮首条 = 单轮裁剪.列表[1]
  断言(
    '单轮工具结果超预算时仍保留当前 user 消息',
    单轮裁剪.列表[0].role === 'system' &&
      Boolean(单轮首条) &&
      单轮首条.role === 'user' &&
      单轮首条.content.includes('检查软件UIBUG') &&
      单轮裁剪.列表.some((项) => 项.role === 'tool'),
    `剩余 ${单轮裁剪.列表.length} 条，首条非系统=${单轮首条 ? 单轮首条.role : '（无）'}`
  )

  // 9) 提示词补丁超长时按完整段落轮转，并在文件头记账
  for (let i = 0; i < 15; i += 1) {
    提示词.追加提示词补丁(`第 ${i} 条规则：` + '内容'.repeat(250))
  }
  const 补丁文件 = 提示词.提示词补丁路径()
  const 补丁正文 = fs.existsSync(补丁文件) ? fs.readFileSync(补丁文件, 'utf-8') : ''
  断言(
    '提示词补丁超长会轮转并注明丢弃条数',
    补丁正文.length <= 4300 && 补丁正文.includes('已因超出'),
    `文件 ${补丁正文.length} 字，末尾包含记账=${补丁正文.includes('已因超出')}`
  )

  // 10) 打开路径白名单：只允许工作目录/数据目录内路径
  const 白名单 = require(path.join(根, 'dist-main', '主进程', '安全', '路径白名单.js'))
  断言(
    '路径白名单放行工作目录内路径、拒绝目录外路径',
    白名单.是否允许打开(path.join(测试工作区, '测试输出', '自检.txt'), [测试工作区]) === true &&
      白名单.是否允许打开('C:\\Windows\\System32\\calc.exe', [测试工作区]) === false &&
      白名单.是否允许打开(测试工作区, [测试工作区]) === true,
    '工作目录内=true，系统目录=false'
  )

  // 11) 新增文件工具：建目录 / 复制 / 移动 / 按名称搜索
  const 工具上下文 = {
    conversationId: 会话.id,
    设置: 设置仓库.读取设置(),
    工作目录: 测试工作区,
    请求确认: async () => true
  }
  const 建目录 = await 工具注册.执行工具('create_directory', JSON.stringify({ path: '测试输出/新目录' }), 工具上下文)
  const 复制结果 = await 工具注册.执行工具(
    'copy_file',
    JSON.stringify({ source: '测试输出/自检.txt', target: '测试输出/新目录/副本.txt' }),
    工具上下文
  )
  const 移动结果 = await 工具注册.执行工具(
    'move_file',
    JSON.stringify({ source: '测试输出/新目录/副本.txt', target: '测试输出/新目录/改名.txt' }),
    工具上下文
  )
  const 搜索 = await 工具注册.执行工具('search_files', JSON.stringify({ keyword: '改名', path: '测试输出' }), 工具上下文)
  断言(
    'create_directory / copy_file / move_file / search_files 全部可用',
    建目录.ok &&
      复制结果.ok &&
      移动结果.ok &&
      搜索.ok &&
      fs.existsSync(path.join(测试工作区, '测试输出', '新目录', '改名.txt')) &&
      !fs.existsSync(path.join(测试工作区, '测试输出', '新目录', '副本.txt')) &&
      String(搜索.content).includes('改名.txt'),
    `建目录=${建目录.ok}，复制=${复制结果.ok}，移动=${移动结果.ok}，搜索=${搜索.ok}`
  )

  // 12) 图片附件生成 data URL，并且只以占位形式落库
  const 图片路径 = path.join(测试工作区, '测试输出', '像素.png')
  // 1×1 透明 PNG
  fs.writeFileSync(
    图片路径,
    Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  )
  const 解析图片 = await require(path.join(根, 'dist-main', '主进程', '附件', '解析附件.js')).解析附件文件(图片路径)
  const 图片会话 = 会话仓库.新建会话('图片测试')
  await 代理循环.运行对话({
    conversationId: 图片会话.id,
    text: '这张图是什么',
    attachments: [解析图片]
  }, { 确认处理: async () => true })
  const 图片用户消息 = 消息仓库.列出消息(图片会话.id).find((项) => 项.role === 'user')
  const 图片请求 = 请求记录.find((项) =>
    项.messages.some((消息项) => Array.isArray(消息项.content) && 消息项.content.some((段) => 段.type === 'image_url'))
  )
  断言(
    '图片附件转成 data URL 发给模型，历史只留占位',
    String(解析图片.图片数据 || '').startsWith('data:image/png;base64,') &&
      Boolean(图片请求) &&
      Boolean(图片用户消息) &&
      !String(图片用户消息.content).includes('data:image'),
    `dataUrl=${String(解析图片.图片数据 || '').slice(0, 22)}，当轮请求含图片=${Boolean(图片请求)}`
  )
  const 图片落库用户 = 消息仓库.最后用户消息(图片会话.id)
  断言(
    '图片附件清单已随用户消息落库',
    图片落库用户?.attachments?.length === 1 &&
      Boolean(图片落库用户.attachments[0].图片数据) &&
      !String(图片落库用户.content).includes('data:image'),
    `attachments=${图片落库用户?.attachments?.length ?? 0}，正文含 base64=${String(图片落库用户?.content || '').includes('data:image')}`
  )

  // 13) Office / 压缩包 / 文件夹附件解析
  const ExcelJS = require(path.join(根, 'node_modules', 'exceljs'))
  const JSZip = require(path.join(根, 'node_modules', 'jszip'))
  const 附件目录 = path.join(测试工作区, '附件样例')
  fs.mkdirSync(附件目录, { recursive: true })
  const 工作簿 = new ExcelJS.Workbook()
  const 表 = 工作簿.addWorksheet('销售数据')
  表.addRow(['月份', '销售额'])
  表.addRow(['一月', 1200])
  await 工作簿.xlsx.writeFile(path.join(附件目录, '表格.xlsx'))
  const 演示 = new JSZip()
  演示.file('ppt/slides/slide1.xml', '<p:sld xmlns:p="x" xmlns:a="y"><a:t>季度目标</a:t><a:t>增长 20%</a:t></p:sld>')
  fs.writeFileSync(path.join(附件目录, '演示.pptx'), await 演示.generateAsync({ type: 'nodebuffer' }))
  const 压缩包 = new JSZip()
  压缩包.file('说明.txt', '压缩包里的说明')
  fs.writeFileSync(path.join(附件目录, '打包.zip'), await 压缩包.generateAsync({ type: 'nodebuffer' }))
  const 资料夹 = path.join(附件目录, '资料夹')
  fs.mkdirSync(path.join(资料夹, '子目录'), { recursive: true })
  fs.writeFileSync(path.join(资料夹, '总览.md'), '# 总览\n文件夹说明')
  fs.writeFileSync(path.join(资料夹, '子目录', '明细.txt'), '明细三条')
  const 附件解析 = require(path.join(根, 'dist-main', '主进程', '附件', '解析附件.js'))
  const 表格结果 = await 附件解析.解析附件文件(path.join(附件目录, '表格.xlsx'))
  const 演示结果 = await 附件解析.解析附件文件(path.join(附件目录, '演示.pptx'))
  const 压缩结果 = await 附件解析.解析附件文件(path.join(附件目录, '打包.zip'))
  const 文件夹结果 = await 附件解析.解析附件文件(资料夹)
  const 拖拽结果 = await 附件解析.解析附件缓冲('拖拽.txt', Buffer.from('拖拽进来的内容', 'utf-8'))
  断言(
    'xlsx / pptx / zip / 文件夹 / 拖拽解析全部可用',
    String(表格结果.content).includes('销售数据') &&
      String(表格结果.content).includes('1200') &&
      String(演示结果.content).includes('增长 20%') &&
      String(压缩结果.content).includes('压缩包里的说明') &&
      String(文件夹结果.content).includes('明细三条') &&
      String(文件夹结果.content).includes('子目录/明细.txt') &&
      String(拖拽结果.content).includes('拖拽进来的内容'),
    `xlsx=${String(表格结果.content).slice(0, 28)}；pptx=${String(演示结果.content).slice(0, 22)}；zip含说明=${String(压缩结果.content).includes('压缩包里的说明')}；文件夹文件数=${(String(文件夹结果.content).match(/## 文件：/g) || []).length}`
  )

  // 14) 会话归档、标签、批量删除
  const 归档会话 = 会话仓库.新建会话('归档测试')
  会话仓库.归档会话(归档会话.id, true)
  会话仓库.设置会话标签(归档会话.id, ' 工作，排期 ,工作, ')
  const 归档后 = 会话仓库.列出会话().find((项) => 项.id === 归档会话.id)
  const 待批量甲 = 会话仓库.新建会话('批量甲')
  const 待批量乙 = 会话仓库.新建会话('批量乙')
  会话仓库.删除多个会话([待批量甲.id, 待批量乙.id])
  断言(
    '归档、标签去重、批量删除生效',
    Boolean(归档后 && 归档后.archived === true) &&
      归档后.tags === '工作,排期' &&
      !会话仓库.列出会话().some((项) => 项.id === 待批量甲.id || 项.id === 待批量乙.id),
    `archived=${归档后 && 归档后.archived}，tags=${归档后 && 归档后.tags}`
  )

  // 15) 重新生成与编辑重发（沿用假模型）
  const 图片消息前 = 消息仓库.列出消息(图片会话.id)
  const 旧助手id = 图片消息前.filter((项) => 项.role === 'assistant').pop()?.id
  代理循环.重新生成回答(图片会话.id)
  for (let 次 = 0; 次 < 60 && 代理循环.是否生成中(图片会话.id); 次 += 1) {
    await new Promise((完成) => setTimeout(完成, 100))
  }
  const 重生成后 = 消息仓库.列出消息(图片会话.id)
  const 用户消息 = 重生成后.find((项) => 项.role === 'user')
  代理循环.编辑并重发(图片会话.id, 用户消息.id, '编辑后的新提问')
  for (let 次 = 0; 次 < 60 && 代理循环.是否生成中(图片会话.id); 次 += 1) {
    await new Promise((完成) => setTimeout(完成, 100))
  }
  const 编辑后 = 消息仓库.列出消息(图片会话.id)
  断言(
    '重新生成 replaced 旧回答，编辑重发生成新提问与回答',
    重生成后.length === 图片消息前.length &&
      重生成后.filter((项) => 项.role === 'assistant').pop()?.id !== 旧助手id &&
      编辑后.length === 2 &&
      编辑后[0].content.startsWith('编辑后的新提问') &&
      编辑后[1].role === 'assistant',
    `重生成后条数=${重生成后.length}，旧助手被替换=${重生成后.filter((项) => 项.role === 'assistant').pop()?.id !== 旧助手id}，编辑后条数=${编辑后.length}`
  )

  // 16) Word / PDF 导出真实文件头与体积
  const 导出模块 = require(path.join(根, 'dist-main', '主进程', '数据层', '导出.js'))
  const 导出目录 = path.join(测试工作区, '导出测试')
  fs.mkdirSync(导出目录, { recursive: true })
  const Word路径 = path.join(导出目录, '对话.docx')
  const PDF路径 = path.join(导出目录, '对话.pdf')
  await 导出模块.导出会话(图片会话.id, Word路径, 'docx')
  await 导出模块.导出会话(图片会话.id, PDF路径, 'pdf')
  const Word头 = fs.readFileSync(Word路径).subarray(0, 2).toString('latin1')
  const PDF头 = fs.readFileSync(PDF路径).subarray(0, 4).toString('latin1')
  断言(
    'Word 导出是合法 docx，PDF 导出是合法 PDF',
    Word头 === 'PK' &&
      PDF头 === '%PDF' &&
      fs.statSync(Word路径).size > 3000 &&
      fs.statSync(PDF路径).size > 1000,
    `docx=${fs.statSync(Word路径).size}B 头=${Word头}，pdf=${fs.statSync(PDF路径).size}B 头=${PDF头}`
  )

  // 17) 诊断包：包含摘要与崩溃日志目录，不包含对话数据库
  const 诊断 = require(path.join(根, 'dist-main', '主进程', '诊断', '诊断.js'))
  诊断.写崩溃日志('自检模拟错误', new Error('这是端到端测试写入的模拟崩溃日志'))
  const 诊断路径 = path.join(导出目录, '诊断.zip')
  await 诊断.生成诊断包(诊断路径)
  const 诊断包 = await JSZip.loadAsync(fs.readFileSync(诊断路径))
  const 诊断文件 = Object.keys(诊断包.files)
  const 脱敏设置 = JSON.parse((await 诊断包.file('设置-脱敏.json')?.async('string')) || '{}')
  断言(
    '诊断包可打开，含脱敏摘要且不含对话数据库',
    Boolean(诊断包.file('诊断摘要.txt')) &&
      诊断文件.some((项) => 项.startsWith('崩溃日志/')) &&
      诊断文件.some((项) => 项 === '设置-脱敏.json') &&
      !诊断文件.some((项) => /小M\.db/.test(项)) &&
      String(脱敏设置.apiKey || '').includes('****') &&
      String(脱敏设置.apiKey || '').length < 30,
    `文件数=${诊断文件.length}，含崩溃日志=${诊断文件.some((项) => 项.startsWith('崩溃日志/'))}，密钥=${脱敏设置.apiKey}`
  )

  // 18) 每日自动备份：当天只留一份、文件齐全、保留策略不碰手动备份
  fs.writeFileSync(path.join(测试数据目录, '提示词补丁待审核.md'), '# 待审核补丁\n自动备份必须带上未提交的提示词补丁', 'utf-8')
  const 自动备份根 = path.join(测试工作区, '自动备份测试')
  const 首份 = 导出模块.自动备份数据(自动备份根, 2)
  const 同日第二次 = 导出模块.自动备份数据(自动备份根, 2)
  const 自动目录 = 首份 && fs.existsSync(path.join(首份, '小M.db')) && fs.existsSync(path.join(首份, '备份说明.txt'))
  const 待审核已备份 = Boolean(首份 && fs.existsSync(path.join(首份, '提示词补丁待审核.md')))
  断言(
    '每日自动备份当天只做一次，包含主库、待审核补丁与说明',
    自动目录 && 待审核已备份 && 同日第二次 === null,
    `首份=${首份}，待审核补丁=${待审核已备份}，同日第二次=${同日第二次}`
  )

  // 19) 402 与余额不足必须给中文可操作提示
  const 错误映射 = require(path.join(根, 'dist-main', '共享', '中文错误.js'))
  const 余额错误 = 错误映射.转中文错误(
    'HTTP 402: {"error":{"message":"account balance is insufficient","code":"payment_required"}}'
  )
  断言(
    '402 余额不足映射为中文充值提示',
    余额错误.indexOf('余额不足') >= 0 && 余额错误.indexOf('402') >= 0,
    余额错误
  )

  // 20) 停止后立即重发：旧任务的 finally 不能误删新任务的运行登记
  const 竞态会话 = 会话仓库.新建会话('停止重发竞态')
  事件记录.length = 0
  const 首跑 = 代理循环.运行对话({ conversationId: 竞态会话.id, text: '慢响应' })
  await new Promise((完成) => setTimeout(完成, 250))
  代理循环.停止生成(竞态会话.id)
  await 代理循环.运行对话({ conversationId: 竞态会话.id, text: '第二次' })
  await new Promise((完成) => setTimeout(完成, 150))
  const 拒绝重复 = 事件记录.some(
    (项) => 项.数据 && 项.数据.type === '错误' && String(项.数据.message || '').includes('正在生成中')
  )
  const 用户消息数 = 消息仓库.列出消息(竞态会话.id).filter((项) => 项.role === 'user').length
  断言(
    '停止后立即重发不会并发生成，旧任务不会误删新登记',
    拒绝重复 && 用户消息数 === 1,
    `拒绝重复=${拒绝重复}，用户消息数=${用户消息数}`
  )
  await 首跑
  await new Promise((完成) => setTimeout(完成, 100))
  断言('停止后运行状态最终释放', !代理循环.是否生成中(竞态会话.id), `仍生成中=${代理循环.是否生成中(竞态会话.id)}`)

  // 21) 自动分流目标选择：按用途分配，且保留用户手工设置的有效分类目标
  const 同步模块 = require(path.join(根, 'dist-main', '主进程', '自有网关', '同步.js'))
  const 分流候选 = [
    { 目标: 'm-default/DeepSeek-V3', 名称: '默认模型', 模型: 'DeepSeek-V3', 用途: '日常对话', 服务商: 'deepseek' },
    { 目标: 'm-code/Qwen3.8-27B', 名称: '代码模型', 模型: 'Qwen3.8-27B', 用途: '代码编写与重构', 服务商: 'qwen' },
    { 目标: 'm-reason/Reasoner', 名称: '推理模型', 模型: 'Reasoner', 用途: '深度推理', 服务商: 'reason' },
    { 目标: 'm-flash/Flash', 名称: '轻量模型', 模型: 'Flash', 用途: '日常快速回答', 服务商: 'flash' }
  ]
  const 分流 = 同步模块.选择分流目标(分流候选, 'm-default/DeepSeek-V3', {
    default_targets: ['m-default/DeepSeek-V3'],
    code_targets: ['m-default/DeepSeek-V3'],
    reasoning_targets: ['m-reason/Reasoner'],
    simple_targets: ['m-default/DeepSeek-V3']
  })
  断言(
    '自动分流按用途选择代码/推理/日常模型，并保留手工分类目标',
    分流.code_targets[0] === 'm-code/Qwen3.8-27B' &&
      分流.simple_targets[0] === 'm-flash/Flash' &&
      分流.reasoning_targets[0] === 'm-reason/Reasoner' &&
      分流.default_targets[0] === 'm-default/DeepSeek-V3' &&
      分流.code_targets[1] === 'm-default/DeepSeek-V3' &&
      分流.simple_targets[1] === 'm-default/DeepSeek-V3',
    `code=${分流.code_targets.join(' → ')}，reasoning=${分流.reasoning_targets.join(' → ')}，simple=${分流.simple_targets.join(' → ')}`
  )
  const 手选 = 同步模块.选择分流目标(分流候选, 'm-default/DeepSeek-V3', {
    default_targets: ['m-default/DeepSeek-V3'],
    code_targets: ['m-reason/Reasoner'],
    auto_targets: ['m-default/DeepSeek-V3']
  })
  const 二次同步 = 同步模块.选择分流目标(分流候选, 'm-default/DeepSeek-V3', 手选)
  断言(
    '手工分类目标连续两次同步后仍保留，且不会被标记成自动值',
    手选.code_targets[0] === 'm-reason/Reasoner' &&
      二次同步.code_targets[0] === 'm-reason/Reasoner' &&
      !手选.auto_targets.includes('m-reason/Reasoner') &&
      !二次同步.auto_targets.includes('m-reason/Reasoner') &&
      二次同步.auto_targets.includes('m-default/DeepSeek-V3'),
    `首次=${手选.code_targets.join(' → ')}，第二次=${二次同步.code_targets.join(' → ')}，auto=${二次同步.auto_targets.join('、')}`
  )

  // 22) 更新清单独立签名：正确签名通过，缺失或篡改失败
  const 更新模块 = require(path.join(根, 'dist-main', '主进程', '更新', '程序更新.js'))
  const 签名密钥 = crypto.generateKeyPairSync('ed25519')
  const 测试公钥 = 签名密钥.publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
  const 清单 = {
    version: '1.0.1',
    installer: 'https://example.com/神识-Setup-1.0.1.exe',
    sha256: 'a'.repeat(64),
    size: 123456,
    notes: '签名回归'
  }
  const 有效签名 = crypto.sign(null, Buffer.from(更新模块.更新签名文本(清单)), 签名密钥.privateKey).toString('base64')
  断言(
    '更新清单签名正确时通过，篡改或缺失时拒绝',
    更新模块.校验更新签名({ ...清单, signature: 有效签名 }, 测试公钥) === true &&
      更新模块.校验更新签名({ ...清单, notes: '被篡改', signature: 有效签名 }, 测试公钥) === false &&
      更新模块.校验更新签名(清单, 测试公钥) === false,
    'valid=true，tampered=false，missing=false'
  )

  const 失败数 = 结果.filter((项) => !项.通过).length
  console.log('\n=== 自检汇总：' + (结果.length - 失败数) + '/' + 结果.length + ' 通过 ===')
  服务.close()
  app.exit(失败数 === 0 ? 0 : 1)
})

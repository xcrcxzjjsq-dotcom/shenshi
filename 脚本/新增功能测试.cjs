/**
 * 本轮新增功能验证：会话权限边界、安装目录写入、自定义模型接口、联网参数、技能导入。
 * 运行：npx electron C:\Users\Administrator\AppData\Local\Temp\xiaom_new_features_test.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const http = require('node:http')
const { app } = require('electron')

const 根 = 'D:\\软件建设\\小M（创造）\\原始软件'
const 临时 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-新功能-'))
const 用户数据 = path.join(临时, 'userData')
const 工作区 = path.join(临时, '工作区')
const 安装区 = path.join(临时, '安装区')
fs.mkdirSync(用户数据, { recursive: true })
fs.mkdirSync(工作区, { recursive: true })
fs.mkdirSync(安装区, { recursive: true })
fs.writeFileSync(path.join(安装区, '已存在.txt'), '安装目录原文件', 'utf-8')
fs.writeFileSync(path.join(安装区, '待删除.txt'), '可删除', 'utf-8')
app.setPath('userData', 用户数据)
app.on('window-all-closed', () => {})

const 结果 = []
function 断言(名称, 条件, 细节) {
  结果.push({ 名称, 通过: Boolean(条件), 细节: 细节 ?? '' })
  console.log(`${条件 ? '✅' : '❌'} ${名称}${细节 ? ' —— ' + 细节 : ''}`)
}

function 启动服务() {
  return new Promise((解决) => {
    const 记录 = { 模型头: null, 模型路径: null, 列表头: null, 搜索地址: null }
    const 服务 = http.createServer((req, res) => {
      const 地址 = new URL(req.url, 'http://127.0.0.1')
      if (地址.pathname === '/custom/models') {
        记录.模型路径 = 地址.pathname
        记录.列表头 = req.headers
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: [{ id: 'm1' }, { id: 'image-1' }] }))
        return
      }
      if (地址.pathname === '/custom/chat') {
        记录.模型路径 = 地址.pathname
        记录.模型头 = req.headers
        let 正文 = ''
        req.on('data', (块) => (正文 += 块))
        req.on('end', () => {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' })
          res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: '自定义接口正常' }, finish_reason: null }] }) + '\n\n')
          res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\n\n')
          res.end('data: [DONE]\n\n')
        })
        return
      }
      if (地址.pathname === '/search') {
        记录.搜索地址 = req.url
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          results: [
            { title: '结果一', url: 'https://example.com/1', content: '摘要一' },
            { title: '结果二', url: 'https://example.com/2', content: '摘要二' },
            { title: '结果三', url: 'https://example.com/3', content: '摘要三' }
          ]
        }))
        return
      }
      res.writeHead(404).end('not found')
    })
    服务.listen(0, '127.0.0.1', () => {
      解决({ 服务, 端口: 服务.address().port, 记录 })
    })
  })
}

app.whenReady().then(async () => {
  const 数据库 = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
  const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
  const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
  const 技能库 = require(path.join(根, 'dist-main', '主进程', '技能', '技能库.js'))
  const 注册 = require(path.join(根, 'dist-main', '主进程', '工具', '注册.js'))
  const 客户端 = require(path.join(根, 'dist-main', '主进程', '模型', '客户端.js'))
  const 网页搜索 = require(path.join(根, 'dist-main', '主进程', '搜索', '网页搜索.js'))

  数据库.初始化数据库()
  技能库.确保技能目录()

  // ---------- 1. 会话权限持久化与默认值 ----------
  设置仓库.保存设置({ defaultPermission: '高权限' })
  断言('新会话默认权限跟随设置', 设置仓库.读取设置().defaultPermission === '高权限')
  const 会话 = 会话仓库.新建会话('权限验证', 设置仓库.读取设置().defaultPermission)
  断言('新建会话带权限字段', 会话.permission === '高权限', `实际=${会话.permission}`)
  会话仓库.设置会话权限(会话.id, '只读')
  断言('会话权限可改并持久化', 会话仓库.取会话权限(会话.id) === '只读')
  会话仓库.设置会话权限(会话.id, '标准')
  断言('非法权限回落为标准', 会话仓库.取会话权限(会话.id) === '标准')

  // ---------- 2. 只读 / 标准 / 高权限 工具边界 ----------
  const 基础ctx = { 工作目录: 工作区, 安装目录: 安装区, 请求确认: async () => true }
  const 调用 = (名称, 参数, 权限) =>
    注册.执行工具(名称, JSON.stringify(参数), { ...基础ctx, 权限 })

  const 只读写 = await 调用('write_file', { path: path.join(工作区, '只读.txt'), content: 'x' }, '只读')
  断言('只读会话拒绝写入', 只读写.ok === false && 只读写.content.includes('只读'), 只读写.content.slice(0, 50))

  const 只读写安装 = await 调用('read_file', { path: path.join(安装区, '已存在.txt') }, '只读')
  断言('只读仍可读安装目录', 只读写安装.ok === true && 只读写安装.content.includes('安装目录原文件'))

  const 标准写安装 = await 调用('write_file', { path: path.join(安装区, '标准越界.txt'), content: 'x' }, '标准')
  断言('标准权限不能写安装目录', 标准写安装.ok === false && 标准写安装.content.includes('超出可访问范围'), 标准写安装.content.slice(0, 80))

  const 标准写工作区 = await 调用('write_file', { path: '标准.txt', content: '标准可写' }, '标准')
  断言('标准权限可写工作目录', 标准写工作区.ok === true && fs.existsSync(path.join(工作区, '标准.txt')))

  const 高写安装 = await 调用('write_file', { path: path.join(安装区, '高权限.txt'), content: '安装目录可写' }, '高权限')
  断言('高权限可写安装目录', 高写安装.ok === true && fs.existsSync(path.join(安装区, '高权限.txt')), 高写安装.content.slice(0, 60))

  const 高删安装 = await 调用('delete_file', { path: path.join(安装区, '待删除.txt') }, '高权限')
  断言('高权限删除安装目录仍走确认', 高删安装.ok === true && !fs.existsSync(path.join(安装区, '待删除.txt')), 高删安装.content.slice(0, 60))

  const 只读技能 = await 调用('create_skill', { name: '只读技能', content: '正文' }, '只读')
  断言('只读会话拒绝写入技能', 只读技能.ok === false && 只读技能.content.includes('只读'), 只读技能.content.slice(0, 60))

  // ---------- 3. 自定义模型接口 ----------
  const { 服务, 端口, 记录 } = await 启动服务()
  const 模型设置 = {
    ...设置仓库.读取设置(),
    baseUrl: `http://127.0.0.1:${端口}`,
    apiKey: '自动Key',
    model: 'm1',
    modelPath: 'custom/chat',
    modelsPath: '/custom/models',
    modelHeaders: JSON.stringify({ 'X-Custom': 'yes', Authorization: 'Token custom' })
  }
  const 列表 = await 客户端.拉取模型列表(模型设置)
  断言('自定义模型列表路径生效', 列表.ok === true && 列表.models.includes('m1') && 记录.模型路径 === '/custom/models', `models=${列表.models.join(',')}`)
  断言('自定义请求头合并并覆盖 Authorization', 记录.列表头 && 记录.列表头['x-custom'] === 'yes' && 记录.列表头.authorization === 'Token custom')

  let 正文 = ''
  for await (const 事件 of 客户端.流式对话(模型设置, [{ role: 'user', content: '测试' }], [])) {
    if (事件.type === 'content') 正文 += 事件.text
  }
  断言('自定义对话接口路径生效', 正文 === '自定义接口正常' && 记录.模型路径 === '/custom/chat', `正文=${正文}`)
  断言('流式请求带自定义头', 记录.模型头 && 记录.模型头['x-custom'] === 'yes' && 记录.模型头.authorization === 'Token custom')

  const 非法头 = await 客户端.拉取模型列表({ ...模型设置, modelHeaders: '{"X-Test":"中文"}' })
  断言('自定义请求头拒绝中文值并给出明确提示', 非法头.ok === false && /ASCII/.test(非法头.message), 非法头.message)

  // ---------- 4. 联网参数 ----------
  const 搜索设置 = {
    ...设置仓库.读取设置(),
    searchProvider: 'searxng',
    searchEndpoint: `http://127.0.0.1:${端口}`,
    searchMaxResults: 2,
    searchLanguage: 'en-US',
    searchSafe: true,
    searchTimeoutMs: 3000
  }
  const 搜索结果 = await 网页搜索.搜索网页(搜索设置, '小M 测试')
  断言('搜索默认条数使用设置', 搜索结果.length === 2, `实际=${搜索结果.length}`)
  断言('搜索语言与安全过滤传给 SearXNG', /language=en-US/.test(记录.搜索地址) && /safesearch=1/.test(记录.搜索地址), 记录.搜索地址)

  // ---------- 5. 技能导入 ----------
  const 原文 = ['---', 'name: 导入测试技能', 'description: 来自原文', 'tags: 测试,导入', '---', '', '# 正文', '执行步骤：先读后写。'].join('\n')
  const 技能1 = 技能库.导入技能原文(原文, '导入测试.md')
  断言('导入技能原文写盘成功', fs.existsSync(path.join(技能库.技能目录(), 技能1.file)) && 技能1.name === '导入测试技能', 技能1.file)
  const 本地文件 = path.join(临时, '本地技能.md')
  fs.writeFileSync(本地文件, 原文.replace('导入测试技能', '本地导入技能'), 'utf-8')
  const 技能2 = 技能库.导入技能文件(本地文件)
  断言('导入本地 .md 技能成功', fs.existsSync(path.join(技能库.技能目录(), 技能2.file)) && 技能2.name === '本地导入技能', 技能2.file)
  let 非md被拒 = false
  try {
    const txt = path.join(临时, '不是技能.txt')
    fs.writeFileSync(txt, 'x', 'utf-8')
    技能库.导入技能文件(txt)
  } catch (错误) {
    非md被拒 = /只能导入 \.md/.test(String(错误))
  }
  断言('非 .md 本地文件被拒绝', 非md被拒)

  // ---------- 6. 设置归一化 ----------
  设置仓库.保存设置({ maxAgentSteps: 200, searchMaxResults: 99, fetchMaxChars: 99999 })
  const 归一 = 设置仓库.读取设置()
  断言('工具轮次上限归一到 100', 归一.maxAgentSteps === 100, `实际=${归一.maxAgentSteps}`)
  断言('搜索条数归一到 10', 归一.searchMaxResults === 10, `实际=${归一.searchMaxResults}`)
  断言('抓取字符归一到 60000', 归一.fetchMaxChars === 60000, `实际=${归一.fetchMaxChars}`)

  服务.close()
  数据库.关闭数据库()
  const 通过 = 结果.filter((项) => 项.通过).length
  console.log(`\n=== 新增功能验证：${通过}/${结果.length} 通过 ===`)
  app.exit(通过 === 结果.length ? 0 : 1)
}).catch((错误) => {
  console.error('测试异常：', 错误)
  app.exit(2)
})

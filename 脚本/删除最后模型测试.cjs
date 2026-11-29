/**
 * 删除最后一条本地模型：配置、文件、当前模型字段都必须清空。
 * 运行：npx electron 脚本/删除最后模型测试.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '删除最后模型')
fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试数据, { recursive: true })
app.setPath('userData', 测试数据)
app.on('window-all-closed', () => {})

const { 初始化数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
const 模型仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '模型配置仓库.js'))
const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 结果 = []

function 记(名称, 条件, 细节) {
  结果.push({ 名称, 通过: Boolean(条件), 细节 })
  console.log(`${条件 ? '✅' : '❌'} ${名称} —— ${细节}`)
}

async function 主流程() {
  初始化数据库()
  const 文件 = path.join(测试数据, '唯一模型.gguf')
  fs.writeFileSync(文件, Buffer.concat([Buffer.from('GGUF'), Buffer.alloc(2048)]))
  const 库 = 模型仓库.保存模型配置({
    名称: '唯一模型',
    服务商: '内置 GGUF',
    baseUrl: 'local://内置GGUF',
    model: '唯一模型',
    模型来源: '本地',
    本地文件: 文件,
    设为当前: true
  })
  const 条目 = 库.模型列表.find((项) => 项.本地文件 === 文件)
  记('测试库只有一条本地模型', 库.模型列表.length === 1 && Boolean(条目), JSON.stringify(库.模型列表.map((项) => 项.名称)))
  记('当前模型指向该本地条目', 库.当前模型id === 条目.id, JSON.stringify({ 当前: 库.当前模型id }))

  模型仓库.删除模型配置(条目.id)
  const 新库 = 模型仓库.读取模型库()
  const 新设置 = 设置仓库.读取设置()
  记('可以删除唯一本地模型，不再报至少保留一条', 新库.模型列表.every((项) => 项.模型来源 !== '本地'), JSON.stringify({ 剩余: 新库.模型列表.map((项) => [项.名称, 项.模型来源]) }))
  记('删除唯一本地模型后回退到默认云端条目', 新库.当前模型?.模型来源 === '云端', JSON.stringify({ 当前: 新库.当前模型?.名称, 来源: 新库.当前模型?.模型来源 }))
  记('删除最后一条后本地文件清除', !fs.existsSync(文件), JSON.stringify({ 文件存在: fs.existsSync(文件) }))
  记('删除最后一条后运行器与本地路径清空', 新设置.当前模型运行器 === 'openai' && 新设置.当前本地模型路径 === '', JSON.stringify({ 运行器: 新设置.当前模型运行器, 路径: 新设置.当前本地模型路径 }))

  const 通过 = 结果.filter((项) => 项.通过).length
  console.log(`\n结果：${通过}/${结果.length}`)
  fs.writeFileSync(path.join(测试数据, '结果.json'), JSON.stringify({ 通过, 总数: 结果.length, 结果 }, null, 2))
  关闭数据库()
  await 等(100)
  app.quit()
  process.exitCode = 通过 === 结果.length ? 0 : 1
}

app.whenReady().then(() => {
  主流程().catch((错误) => {
    console.error(错误)
    process.exitCode = 1
    app.quit()
  })
})

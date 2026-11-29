/**
 * 模型运行器验证：目录自动创建、数据库列迁移、生效运行器解析与设置同步。
 * 运行：npx electron 脚本/运行器验证.cjs
 * 使用隔离的 userData 与临时本地模型目录，不触碰真实数据。
 */
const path = require('node:path')
const fs = require('node:fs')
const { app } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '运行器')
const 测试模型根 = path.join(测试数据, '本地模型根')
const 测试运行器根 = path.join(测试数据, '运行器根')

fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试模型根, { recursive: true })
app.setPath('userData', 测试数据)

const 结果 = []
function 断言(名称, 条件, 细节) {
  结果.push(Boolean(条件))
  console.log(`${条件 ? '✅' : '❌'} ${名称}${细节 ? ' —— ' + 细节 : ''}`)
}

async function 主流程() {
  const { 初始化数据库, 获取数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
  初始化数据库()
  const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
  const 模型仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '模型配置仓库.js'))
  const 运行器 = require(path.join(根, 'dist-main', '主进程', '本地模型', '运行器.js'))

  const 初始 = 设置仓库.读取设置()
  断言('设置含默认模型运行器且已落库', 初始.默认模型运行器 === 'openai', String(初始.默认模型运行器))
  断言('默认运行器根目录 = D:\\AI模型\\运行器', 初始.运行器根目录 === 'D:\\AI模型\\运行器', 初始.运行器根目录)

  设置仓库.保存设置({ 本地模型目录: 测试模型根, 运行器根目录: 测试运行器根, 默认模型运行器: 'llama.cpp' })
  const 保存后 = 设置仓库.读取设置()
  断言('保存默认运行器 = llama.cpp', 保存后.默认模型运行器 === 'llama.cpp', 保存后.默认模型运行器)
  断言('保存非默认本地模型目录', 保存后.本地模型目录 === 测试模型根)
  断言('运行器根目录可独立于本地模型目录', 保存后.运行器根目录 === 测试运行器根, 保存后.运行器根目录)

  const 概览 = 运行器.读取运行器概览()
  断言('运行器根目录来自设置', 概览.根目录 === 测试运行器根, 概览.根目录)
  断言('三个运行器条目', 概览.列表.length === 3, String(概览.列表.length))
  for (const 项 of 概览.列表) {
    断言(`目录已创建：${项.名称}`, fs.existsSync(项.目录), 项.目录)
    断言(`说明文件已写入：${项.名称}`, fs.existsSync(path.join(项.目录, '说明.txt')))
  }
  const llama条目 = 概览.列表.find((项) => 项.键 === 'llama.cpp')
  断言('llama.cpp 未放可执行时未就绪', llama条目 && llama条目.就绪 === false, llama条目 && llama条目.就绪说明)

  获取数据库().prepare('SELECT * FROM 模型配置表').all()
  const 列 = 获取数据库().prepare('PRAGMA table_info(模型配置表)').all().map((项) => 项.name)
  断言('模型配置表有 runner 列', 列.includes('runner'), 列.filter((项) => 项 === 'runner').length.toString())

  const 保存 = 模型仓库.保存模型配置({
    名称: '测试云端模型',
    baseUrl: 'https://example.com/v1',
    model: 'demo-model',
    服务商: '自定义',
    模型来源: '云端',
    参与聚合: false
  })
  const 条目 = 保存.模型列表.find((项) => 项.名称 === '测试云端模型')
  断言('新模型默认运行器为空（跟随全局）', 条目 && 条目.运行器 === '', 条目 && 条目.运行器)
  断言('全局 llama.cpp 生效', 条目 && 条目.生效运行器 === 'llama.cpp', 条目 && 条目.生效运行器)

  模型仓库.保存模型配置({
    id: 条目.id,
    名称: '测试云端模型',
    baseUrl: 'https://example.com/v1',
    model: 'demo-model',
    服务商: '自定义',
    模型来源: '云端',
    参与聚合: false,
    运行器: 'openai'
  })
  const 更新后 = 模型仓库.读取模型库().模型列表.find((项) => 项.名称 === '测试云端模型')
  断言('单模型设置 openai 优先于全局', 更新后 && 更新后.生效运行器 === 'openai', 更新后 && 更新后.生效运行器)

  模型仓库.设为当前模型(条目.id)
  const 当前设置 = 设置仓库.读取设置()
  断言('设为当前后 当前模型运行器=openai', 当前设置.当前模型运行器 === 'openai', 当前设置.当前模型运行器)
  断言('云端模型不同步本地路径', 当前设置.当前本地模型路径 === '', 当前设置.当前本地模型路径)

  模型仓库.保存模型配置({
    id: 条目.id,
    名称: '测试云端模型',
    baseUrl: 'https://example.com/v1',
    model: 'demo-model',
    服务商: '自定义',
    模型来源: '云端',
    参与聚合: false,
    运行器: ''
  })
  模型仓库.设为当前模型(条目.id)
  断言('改回跟随全局后 当前模型运行器=llama.cpp', 设置仓库.读取设置().当前模型运行器 === 'llama.cpp')

  const 本地文件 = path.join(测试模型根, '留档模型.gguf')
  fs.writeFileSync(本地文件, 'dummy')
  const 本地保存 = 模型仓库.保存模型配置({
    名称: '待移除本地模型',
    baseUrl: 'local://内置GGUF',
    model: '留档模型',
    服务商: '本地',
    模型来源: '本地',
    本地文件,
    运行器: '内置GGUF'
  })
  const 本地条目 = 本地保存.模型列表.find((项) => 项.名称 === '待移除本地模型')
  断言('本地模型按所选运行器登记', 本地条目 && 本地条目.运行器 === '内置GGUF', 本地条目 && 本地条目.运行器)
  模型仓库.移除模型配置(本地条目.id)
  const 移除后 = 模型仓库.读取模型库().模型列表.some((项) => 项.id === 本地条目.id)
  断言('移除后仓库不再有该条', !移除后)
  断言('移除不删除模型文件', fs.existsSync(本地文件), 本地文件)
  const 待删文件 = path.join(测试模型根, '待删模型.gguf')
  fs.writeFileSync(待删文件, 'dummy')
  const 待删 = 模型仓库.保存模型配置({
    名称: '待删除本地模型',
    baseUrl: 'local://内置GGUF',
    model: '待删模型',
    服务商: '本地',
    模型来源: '本地',
    本地文件: 待删文件,
    运行器: '内置GGUF'
  }).模型列表.find((项) => 项.名称 === '待删除本地模型')
  模型仓库.删除模型配置(待删.id)
  断言('删除才清掉模型文件', !fs.existsSync(待删文件), 待删文件)

  运行器.停止托管服务()
  关闭数据库()
  const 通过 = 结果.every(Boolean)
  console.log(`\n${通过 ? '全部通过' : '存在失败'}：${结果.filter(Boolean).length}/${结果.length}`)
  app.exit(通过 ? 0 : 1)
}

app.whenReady().then(() =>
  主流程().catch((错误) => {
    console.log('❌ 探针异常：', 错误)
    app.exit(1)
  })
)

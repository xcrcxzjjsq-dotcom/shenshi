/**
 * 本地模型目录与 Ollama 导入验证。
 * 运行：npx electron 脚本/本地模型验证.cjs
 *
 * 使用隔离的 userData 与临时本地模型根目录，不会扫描真实模型目录；
 * 仅会用 all-minilm 的 45MB GGUF 副本向本机 Ollama 注册一个临时模型，结束后删除。
 */
const path = require('node:path')
const fs = require('node:fs')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const { app } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '本地模型')
const 测试模型根 = path.join(测试数据, '本地模型根')
const Ollama程序 = 'D:\\工具软件\\Ollama\\ollama.exe'
const 小模型源 = 'D:\\工具软件\\Ollama\\models\\blobs\\sha256-797b70c4edf85907fe0a49eb85811256f65fa0f7bf52166b147fd16be2be4662'
const 导入名称 = `xiaom-local-test-${crypto.randomBytes(4).toString('hex')}`

fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试模型根, { recursive: true })
app.setPath('userData', 测试数据)

const 结果 = []
function 断言(名称, 条件, 细节) {
  结果.push({ 名称, 通过: Boolean(条件), 细节: 细节 ?? '' })
  console.log(`${条件 ? '✅' : '❌'} ${名称}${细节 ? ' —— ' + 细节 : ''}`)
}

function 写文件(路径, 内容) {
  fs.mkdirSync(path.dirname(路径), { recursive: true })
  fs.writeFileSync(路径, 内容)
}

async function 主流程() {
  const { 初始化数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
  初始化数据库()
  const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
  const 模型仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '模型配置仓库.js'))
  const 管理器 = require(path.join(根, 'dist-main', '主进程', '本地模型', '管理器.js'))

  设置仓库.保存设置({ 本地模型目录: 测试模型根, 本地模型服务地址: 'http://127.0.0.1:11434/v1' })
  const 设置 = 设置仓库.读取设置()
  断言(
    '本地模型服务地址归一化为 origin',
    设置.本地模型服务地址 === 'http://127.0.0.1:11434',
    设置.本地模型服务地址
  )
  断言('本地模型根目录为隔离测试目录', 管理器.本地模型根目录() === fs.realpathSync.native(测试模型根))

  // 1) 扫描：未配置但有 GGUF 的文件夹、mmproj 排除、自动选择主文件
  const 未配置目录 = path.join(测试模型根, '未配置模型')
  fs.mkdirSync(未配置目录, { recursive: true })
  写文件(path.join(未配置目录, 'mmproj-vision.gguf'), Buffer.alloc(1024, 1))
  写文件(path.join(未配置目录, '主模型.gguf'), Buffer.alloc(4096, 2))
  let 概览 = await 管理器.读取本地模型概览()
  const 未配置 = 概览.模型.find((项) => 项.文件夹 === '未配置模型')
  断言('扫描到未配置的 GGUF 文件夹', Boolean(未配置) && 未配置.状态 === '待配置', 未配置?.状态)
  断言('自动跳过 mmproj 并选择最大 GGUF', 未配置?.主文件 === '主模型.gguf', 未配置?.主文件)

  // 2) 保存配置：模型.json、Modelfile、导入名称生成
  const 保存结果 = 管理器.保存本地模型配置({
    文件夹: '未配置模型',
    名称: '测试模型甲',
    主文件: '主模型.gguf',
    上下文长度: 4096,
    GPU层数: 0,
    导入名称: ''
  })
  const 配置目录 = path.join(测试模型根, '未配置模型')
  const 清单 = JSON.parse(fs.readFileSync(path.join(配置目录, '模型.json'), 'utf8'))
  断言('保存后生成 模型.json', 清单.名称 === '测试模型甲' && 清单.主文件 === '主模型.gguf', JSON.stringify(清单))
  断言('中文文件夹生成合法 Ollama 名称', /^xiaom-model-[a-f0-9]{8}$/.test(清单.导入名称), 清单.导入名称)
  断言('保存后生成 Modelfile', fs.readFileSync(path.join(配置目录, 'Modelfile'), 'utf8').includes('FROM "主模型.gguf"'))
  概览 = await 管理器.读取本地模型概览()
  const 已配置 = 概览.模型.find((项) => 项.文件夹 === '未配置模型')
  断言('配置后状态为待导入', 已配置?.状态 === '待导入' && 已配置.配置存在, 已配置?.状态)

  // 3) 路径边界
  let 拒绝 = ''
  try {
    管理器.保存本地模型配置({ 文件夹: '../逃逸', 名称: '逃逸', 主文件: '', 上下文长度: 1024 })
  } catch (错误) {
    拒绝 = 错误.message
  }
  await 管理器.读取本地模型概览()
  断言('拒绝目录穿越文件夹', 拒绝.includes('路径分隔符'), 拒绝)
  let 绝对拒绝 = ''
  try {
    管理器.保存本地模型配置({
      文件夹: '未配置模型',
      名称: '测试模型甲',
      主文件: 'D:/系统/模型.gguf',
      上下文长度: 1024
    })
  } catch (错误) {
    绝对拒绝 = 错误.message
  }
  断言('拒绝绝对路径主文件', 绝对拒绝.includes('相对路径'), 绝对拒绝)

  // 4) 移除配置保留文件
  管理器.移除本地模型配置('未配置模型')
  断言('移除配置删除 模型.json', !fs.existsSync(path.join(配置目录, '模型.json')))
  断言('移除配置保留 GGUF', fs.existsSync(path.join(配置目录, '主模型.gguf')))

  // 5) 真实导入：复制 all-minilm 的 GGUF 到模型文件夹，注册到 Ollama
  if (!fs.existsSync(小模型源)) {
    断言('真实导入所依赖的 all-minilm GGUF 存在', false, 小模型源)
  } else {
    const 导入目录名 = '导入测试-minilm'
    const 导入目录 = path.join(测试模型根, 导入目录名)
    fs.mkdirSync(导入目录, { recursive: true })
    fs.copyFileSync(小模型源, path.join(导入目录, 'minilm.gguf'))
    // 追加 1 字节让摘要不同于 Ollama 已有 blob，强制走真实上传分支
    fs.appendFileSync(path.join(导入目录, 'minilm.gguf'), Buffer.from([0]))
    管理器.保存本地模型配置({
      文件夹: 导入目录名,
      名称: '本地导入测试',
      主文件: 'minilm.gguf',
      上下文长度: 512,
      GPU层数: 0,
      导入名称
    })
    const 导入前 = await 管理器.读取本地模型概览()
    const 条目 = 导入前.模型.find((项) => 项.文件夹 === 导入目录名)
    断言('真实导入前状态为待导入', 条目?.状态 === '待导入', 条目?.状态)

    const 导入 = await 管理器.导入本地模型(导入目录名)
    断言('Ollama 实际导入成功', 导入.ok, 导入.message)
    const 导入后 = 管理器 ? await 管理器.读取本地模型概览() : null
    const 导入条目 = 导入后?.模型.find((项) => 项.文件夹 === 导入目录名)
    断言('导入后状态为已导入', 导入条目?.状态 === '已导入', 导入条目?.状态)
    断言('导入后 模型.json 记录导入时间与模型库 id', 导入条目?.模型库id.length > 0 && 导入条目.更新时间 > 0, 导入条目?.模型库id)

    const 库 = 模型仓库.读取模型库()
    const 库条目 = 库.模型列表.find((项) => 项.model === 导入名称)
    断言(
      '模型库新增本地来源条目',
      库条目 && 库条目.模型来源 === '本地' && 库条目.baseUrl === 'http://127.0.0.1:11434/v1',
      JSON.stringify(库条目 && { 来源: 库条目.模型来源, 地址: 库条目.baseUrl })
    )
    断言('模型库记录本地目录与文件', 库条目?.本地目录 === 导入目录 && 库条目?.本地文件.endsWith('minilm.gguf'), 库条目?.本地文件)

    const 标签 = spawnSync(Ollama程序, ['list'], { encoding: 'utf8', windowsHide: true })
    断言('Ollama 模型列表包含导入名称', 标签.stdout.includes(导入名称), 标签.stdout.split(/\r?\n/).slice(0, 8).join(' | '))
    const 删除 = spawnSync(Ollama程序, ['rm', 导入名称], { encoding: 'utf8', windowsHide: true })
    断言('清理临时 Ollama 模型', 删除.status === 0, 删除.stderr || 删除.stdout)
    管理器.移除本地模型配置(导入目录名)
  }

  const 通过 = 结果.filter((项) => 项.通过).length
  console.log(`\n=== 本地模型验证：${通过}/${结果.length} 通过 ===`)
  关闭数据库()
  if (通过 !== 结果.length) process.exitCode = 1
}

app.whenReady().then(async () => {
  try {
    await 主流程()
  } catch (错误) {
    console.error('❌ 本地模型验证异常：', 错误)
    process.exitCode = 1
  }
  app.quit()
})

app.on('window-all-closed', () => {})

/**
 * 新增能力自检：桌面接管、技能脚本、心跳、记忆去重、源码快照回滚。
 * 运行：npx electron 脚本/新增能力测试.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { app } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '新增能力')
fs.rmSync(测试数据, { recursive: true, force: true })
app.setPath('userData', 测试数据)

const 结果 = []
function 断言(名称, 条件, 细节) {
  结果.push({ 名称, 通过: Boolean(条件), 细节: 细节 ?? '' })
  console.log(`${条件 ? '✅' : '❌'} ${名称}${细节 ? ' —— ' + 细节 : ''}`)
}

async function 主流程() {
  const { 初始化数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
  初始化数据库()
  const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
  const 记忆仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '记忆仓库.js'))
  const 技能库 = require(path.join(根, 'dist-main', '主进程', '技能', '技能库.js'))
  const 进化引擎 = require(path.join(根, 'dist-main', '主进程', '进化', '进化引擎.js'))
  const 版本库 = require(path.join(根, 'dist-main', '主进程', '自改造', '版本库.js'))
  const { 执行工具 } = require(path.join(根, 'dist-main', '主进程', '工具', '注册.js'))

  const 设置 = 设置仓库.读取设置()
  const ctx = {
    conversationId: 'test',
    设置,
    工作目录: 根,
    权限: '高权限',
    安装目录: 根,
    请求确认: async () => true
  }

  // 1) 桌面接管：窗口列表、截屏
  const 窗口结果 = await 执行工具('desktop_control', JSON.stringify({ action: 'windows' }), ctx)
  断言('桌面窗口列表可读取', 窗口结果.ok && 窗口结果.content.includes('pid'), 窗口结果.content.slice(0, 160))
  const 截图结果 = await 执行工具('desktop_control', JSON.stringify({ action: 'screenshot' }), ctx)
  const 截图目录 = path.join(测试数据, '数据', '桌面截图')
  const 截图文件 = fs.existsSync(截图目录)
    ? fs.readdirSync(截图目录).filter((名) => 名.endsWith('.png'))
    : []
  断言('桌面截屏落盘', 截图结果.ok && 截图文件.length === 1, 截图结果.content.slice(0, 160))
  const 识别结果 = await 执行工具('desktop_control', JSON.stringify({ action: 'ocr' }), ctx)
  断言('桌面屏幕文字可识别', 识别结果.ok && 识别结果.content.includes('已识别屏幕文字'), 识别结果.content.slice(0, 220))
  const 标准桌面 = await 执行工具('desktop_control', JSON.stringify({ action: 'windows' }), { ...ctx, 权限: '标准' })
  断言('标准权限拒绝桌面接管', !标准桌面.ok && 标准桌面.content.includes('高权限'), 标准桌面.content.slice(0, 120))

  // 2) 技能脚本：JS 用 Electron 自带 Node，不依赖 PATH 里的 node
  const 技能写入 = {
    name: '脚本自检技能',
    description: '验证技能脚本可执行',
    content: '# 脚本自检技能\n\n用于验证脚本执行。',
    tags: '测试,脚本',
    scripts: [
      {
        name: '检查.js',
        content: "console.log('技能脚本运行成功', process.argv.slice(2).join(','))"
      },
      {
        name: '检查.ps1',
        content: "Write-Output ('PowerShell 脚本运行成功 ' + $args[0])"
      }
    ]
  }
  技能库.保存技能(技能写入)
  const 技能 = 技能库.读取技能('脚本自检技能.md')
  断言('技能配套脚本写入磁盘', Array.isArray(技能.scripts) && 技能.scripts.length === 2, JSON.stringify(技能.scripts))
  const js结果 = await 技能库.运行技能脚本('脚本自检技能.md', '检查.js', '甲 乙')
  断言('JS 技能脚本可执行（不依赖外部 node）', js结果.ok && js结果.message.includes('甲,乙'), js结果.message.slice(0, 160))
  const ps结果 = await 技能库.运行技能脚本('脚本自检技能.md', '检查.ps1', '丙')
  断言('PowerShell 技能脚本可执行', ps结果.ok && ps结果.message.includes('PowerShell 脚本运行成功 丙'), ps结果.message.slice(0, 160))
  技能库.删除技能('脚本自检技能.md')
  断言('删除技能同时清理脚本目录', !fs.existsSync(path.join(测试数据, '数据', '技能', '脚本自检技能.scripts')))

  // 3) 记忆去重：只删除完全重复内容
  记忆仓库.清理冗余记忆()
  记忆仓库.新增记忆({ content: '重复记忆测试', category: '事实', tags: '', importance: 1 })
  记忆仓库.新增记忆({ content: '重复记忆测试', category: '事实', tags: '', importance: 1 })
  记忆仓库.新增记忆({ content: '唯一记忆测试', category: '事实', tags: '', importance: 1 })
  const 清理前 = 记忆仓库.记忆条数()
  const 清理 = 记忆仓库.清理冗余记忆()
  const 清理后 = 记忆仓库.记忆条数()
  断言('重复记忆被合并，唯一记忆保留', 清理前 === 3 && 清理.删除 === 1 && 清理后 === 2, `清理前=${清理前}，删除=${清理.删除}，剩余=${清理后}`)

  // 4) 心跳：写日志、更新元数据
  const 心跳前 = 进化引擎.读取心跳状态()
  const 心跳 = await 进化引擎.执行心跳('手动')
  const 心跳后 = 进化引擎.读取心跳状态()
  断言('手动心跳执行成功', 心跳.ok !== false && 心跳.message.includes('心跳'), 心跳.message.slice(0, 160))
  断言('心跳累计次数递增', 心跳后.次数 > 心跳前.次数, `${心跳前.次数} → ${心跳后.次数}`)
  const 心跳日志 = path.join(测试数据, '数据', '进化日志')
  const 日志文件 = fs.existsSync(心跳日志) ? fs.readdirSync(心跳日志).filter((名) => 名.endsWith('.md')) : []
  断言('心跳写入当天进化日志', 日志文件.length > 0, 日志文件.join(','))

  // 5) 自改造：临时源码目录创建快照、改文件、回滚
  const 临时源码 = path.join(测试数据, '临时源码')
  fs.mkdirSync(path.join(临时源码, '源码'), { recursive: true })
  fs.writeFileSync(path.join(临时源码, '源码', 'a.txt'), '原始内容 A', 'utf-8')
  fs.writeFileSync(path.join(临时源码, '源码', 'b.txt'), '原始内容 B', 'utf-8')
  设置仓库.保存设置({ selfModifySourceDir: 临时源码, selfModifyAllowedPaths: '源码', selfModifyAutoRollback: false })
  const 新设置 = 设置仓库.读取设置()
  断言('临时源码目录可用', 版本库.源码不可用原因(新设置) === '', 版本库.源码不可用原因(新设置))
  const 版本 = 版本库.开始改造('test', '新增能力测试')
  断言('源码快照创建成功', 版本.files.length === 2, `版本=${版本.id}，文件=${版本.files.join(',')}`)
  fs.writeFileSync(path.join(临时源码, '源码', 'a.txt'), '被改造后的内容', 'utf-8')
  fs.writeFileSync(path.join(临时源码, '源码', 'c.txt'), '新增文件', 'utf-8')
  版本库.记录新增文件('test', '源码/c.txt')
  const 回滚 = 版本库.回滚改造版本(版本.id, '测试回滚')
  断言('回滚恢复原文件', 回滚.ok && fs.readFileSync(path.join(临时源码, '源码', 'a.txt'), 'utf-8') === '原始内容 A', 回滚.message)
  断言('回滚删除新增文件', !fs.existsSync(path.join(临时源码, '源码', 'c.txt')))
  断言('路径穿越被拒绝', 版本库.路径允许('../系统文件', 新设置) === false)

  const 通过 = 结果.filter((项) => 项.通过).length
  console.log(`\n=== 新增能力自检：${通过}/${结果.length} 通过 ===`)
  关闭数据库()
  if (通过 !== 结果.length) process.exitCode = 1
}

app.whenReady().then(async () => {
  try {
    await 主流程()
  } catch (错误) {
    console.error('❌ 新增能力测试异常：', 错误)
    process.exitCode = 1
  }
  app.quit()
})

app.on('window-all-closed', () => {})

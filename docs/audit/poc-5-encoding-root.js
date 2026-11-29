/**
 * S5-4b 验收：编码工具的根目录覆盖。
 * 关键事实：编码工具原先只认设置里的 编码工作区目录，子 Agent 会写到用户真实项目根；
 * 覆盖后 ctx.编码根 指向副本，读写都落在副本里。
 */
const path = require('path')
const fs = require('fs')
const os = require('os')

const 临时根 = fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-encroot-'))
process.env.XM_DATA_ROOT = 临时根

const { app } = require('electron')
const 项 = []
const 断言 = (名, 条件, 附加) => {
  项.push({ 名, 过: !!条件 })
  console.log(`  ${条件 ? 'PASS' : 'FAIL'} ${名}  ${附加 === undefined ? '' : JSON.stringify(附加)}`)
}

app.whenReady().then(async () => {
  const 主进程根 = path.join(__dirname, '..', '..', 'dist-main', '主进程')
  const 注册 = require(path.join(主进程根, '工具', '注册.js'))
  const { 创建子工作区 } = require(path.join(主进程根, '智能体', '子工作区.js'))

  try {
    const 源 = path.join(临时根, '真实项目')
    fs.mkdirSync(path.join(源, '主进程'), { recursive: true })
    fs.writeFileSync(path.join(源, '主进程', '入口.ts'), 'export const n = 1\n', 'utf8')

    const 副本 = path.join(临时根, '副本')
    创建子工作区(源, 副本)

    const 写 = await 注册.执行工具(
      'coding_write',
      JSON.stringify({ path: '主进程/新增.ts', content: 'export const 新增 = true\n' }),
      { conversationId: 'poc', 设置: {}, 工作目录: 副本, 编码根: 副本, 权限: '标准', 请求确认: async () => true }
    )
    断言('在副本里写入成功', 写.ok === true, 写.content.slice(0, 120))

    const 副本文件 = path.join(副本, '主进程', '新增.ts')
    const 真实文件 = path.join(源, '主进程', '新增.ts')
    断言('新文件落在副本里', fs.existsSync(副本文件) && fs.readFileSync(副本文件, 'utf8').includes('新增'))
    断言('用户真实项目根没有被写', !fs.existsSync(真实文件))

    const 工作区 = require(path.join(主进程根, '编码', '工作区.js'))
    const 信息 = 工作区.读取编码文件('主进程/入口.ts', 副本)
    const 改 = await 注册.执行工具(
      'coding_patch',
      JSON.stringify({
        path: '主进程/入口.ts',
        replacements: [{ oldText: 'n = 1', newText: 'n = 2' }],
        expectedMtime: 信息.修改时间
      }),
      { conversationId: 'poc', 设置: {}, 工作目录: 副本, 编码根: 副本, 权限: '标准', 请求确认: async () => true }
    )
    断言('在副本里改文件成功', 改.ok === true, 改.content.slice(0, 120))
    断言('副本里的改动生效', fs.readFileSync(path.join(副本, '主进程', '入口.ts'), 'utf8').includes('n = 2'))
    断言('真实项目根仍是 n = 1', fs.readFileSync(path.join(源, '主进程', '入口.ts'), 'utf8').includes('n = 1'))

    const 读 = await 注册.执行工具(
      'coding_read',
      JSON.stringify({ path: '主进程/入口.ts' }),
      { conversationId: 'poc', 设置: {}, 工作目录: 副本, 编码根: 副本, 权限: '标准', 请求确认: async () => true }
    )
    断言('读也走副本（读到 n = 2）', 读.ok === true && 读.content.includes('n = 2'), 读.content.slice(0, 80))

    const 无根 = await 注册.执行工具(
      'coding_list',
      JSON.stringify({ path: '.' }),
      { conversationId: 'poc', 设置: {}, 工作目录: 副本, 权限: '标准', 请求确认: async () => true }
    )
    断言('未选编码工作区时中文提示', 无根.ok === false && /尚未选择编码工作区|编码工作区/.test(无根.content), 无根.content.slice(0, 80))
  } catch (错误) {
    项.push({ 名: '脚本异常', 过: false })
    console.log('  FAIL 脚本异常', 错误 && 错误.stack || 错误)
  }

  const 过 = 项.filter((项) => 项.过).length
  console.log(`\n合计 ${项.length} 项，通过 ${过}，失败 ${项.length - 过}`)
  try { fs.rmSync(临时根, { recursive: true, force: true }) } catch { /* 临时目录清理失败不影响判定 */ }
  app.exit(过 === 项.length ? 0 : 1)
})

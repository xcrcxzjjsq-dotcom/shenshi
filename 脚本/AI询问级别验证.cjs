// AI 操作询问等级（始终 / 按需 / 全部）真实工具执行链路验证。
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { app } = require('electron')

const 根 = path.join(__dirname, '..')
const 临时 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-ask-level-'))
app.setPath('userData', path.join(临时, 'user-data'))
fs.mkdirSync(app.getPath('userData'), { recursive: true })

const 结果 = []
function 记(名称, 通过, 细节) {
  结果.push({ 名称, 通过: Boolean(通过), 细节 })
  console.log(`${通过 ? '✅' : '❌'}  ${名称} —— ${细节}`)
}

app.whenReady().then(async () => {
  try {
    const { 初始化数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
    const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
    const { 执行工具 } = require(path.join(根, 'dist-main', '主进程', '工具', '注册.js'))
    初始化数据库()
    const 工作目录 = path.join(临时, 'work')
    fs.mkdirSync(工作目录, { recursive: true })
    const 目标 = path.join(工作目录, '已有文件.txt')
    fs.writeFileSync(目标, '旧内容', 'utf8')
    const 只读目标 = path.join(工作目录, '只读文件.txt')
    fs.writeFileSync(只读目标, '应当可读', 'utf8')

    const 基础设置 = { ...设置仓库.默认设置(), workingDir: 工作目录 }
    const 调用 = async (名称, 参数, 级别, 确认返回) => {
      let 次数 = 0
      const ctx = {
        conversationId: 'ask-level-test',
        设置: { ...基础设置, 操作询问级别: 级别 },
        工作目录,
        权限: '标准',
        请求确认: async () => {
          次数 += 1
          return 确认返回
        }
      }
      const 结果 = await 执行工具(名称, JSON.stringify(参数), ctx)
      return { ...结果, 次数 }
    }

    let 运行 = await 调用('read_file', { path: '只读文件.txt' }, '始终', true)
    记('始终：读文件也先询问一次', 运行.ok && 运行.次数 === 1 && 运行.content.includes('应当可读'), `确认 ${运行.次数} 次，${运行.content.slice(0, 80)}`)

    运行 = await 调用('read_file', { path: '只读文件.txt' }, '始终', false)
    记('始终：拒绝后不执行', !运行.ok && 运行.次数 === 1 && 运行.content.includes('用户拒绝'), `确认 ${运行.次数} 次，${运行.content}`)

    运行 = await 调用('read_file', { path: '只读文件.txt' }, '按需', true)
    记('按需：普通读文件不打扰', 运行.ok && 运行.次数 === 0, `确认 ${运行.次数} 次`)

    运行 = await 调用('write_file', { path: '已有文件.txt', content: '按需覆盖' }, '按需', true)
    记('按需：覆盖文件仍保留内部确认', 运行.ok && 运行.次数 === 1 && fs.readFileSync(目标, 'utf8') === '按需覆盖', `确认 ${运行.次数} 次，内容 ${fs.readFileSync(目标, 'utf8')}`)

    fs.writeFileSync(目标, '旧内容2', 'utf8')
    运行 = await 调用('write_file', { path: '已有文件.txt', content: '始终覆盖' }, '始终', true)
    记('始终：入口只确认一次，内部不重复确认', 运行.ok && 运行.次数 === 1 && fs.readFileSync(目标, 'utf8') === '始终覆盖', `确认 ${运行.次数} 次，内容 ${fs.readFileSync(目标, 'utf8')}`)

    fs.writeFileSync(目标, '旧内容3', 'utf8')
    运行 = await 调用('write_file', { path: '已有文件.txt', content: '全部覆盖' }, '全部', true)
    记('全部：不再询问但写入成功', 运行.ok && 运行.次数 === 0 && fs.readFileSync(目标, 'utf8') === '全部覆盖', `确认 ${运行.次数} 次，内容 ${fs.readFileSync(目标, 'utf8')}`)

    运行 = await 调用('read_file', { path: 'C:\\Windows\\System32\\drivers\\etc\\hosts' }, '全部', true)
    记('全部：路径越界等硬拦截仍生效', !运行.ok && 运行.次数 === 0, `确认 ${运行.次数} 次，${运行.content.slice(0, 120)}`)

    关闭数据库()
  } catch (错误) {
    记('测试执行', false, 错误 && 错误.stack ? 错误.stack : String(错误))
  } finally {
    const 通过 = 结果.filter((项) => 项.通过).length
    console.log(`\n=== AI 询问等级验证：${通过}/${结果.length} 通过 ===`)
    process.exitCode = 通过 === 结果.length ? 0 : 1
    app.quit()
  }
})

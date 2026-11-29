/**
 * 批 L 自检：定时任务增删改查、启用/停用、立即运行失败路径。
 * 临时数据目录；不登记 Windows 计划任务，不拉起常驻。
 *   node_modules\electron\dist\electron.exe docs\audit\test-timer-manage.js --no-sandbox
 */
const { app } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = path.resolve(__dirname, '..', '..')
if (typeof app.setAppPath === 'function') app.setAppPath(根)
const 临时 = path.join(os.tmpdir(), 'xiaom-timer-manage-test')
fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(临时, { recursive: true })
process.env.XM_DATA_ROOT = 临时

const 载 = (相对) => require(path.join(根, 'dist-main', '主进程', 相对))
const 检查点 = []
function 查(名, 实际, 期望) {
  const 过 = JSON.stringify(实际) === JSON.stringify(期望)
  检查点.push({ 名, 过 })
  console.log(`${过 ? '通过' : '失败'} · ${名}：实际=${JSON.stringify(实际)}`)
}
const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))

app.whenReady().then(async () => {
  try {
    const 仓库 = 载('定时/定时仓库.js')
    const 执行器 = 载('定时/定时执行器.js')
    const 设置仓 = 载('数据层/设置仓库.js')

    const 新建 = 仓库.保存定时任务({
      标题: '批L自检任务',
      提示词: '只执行一次 echo 自检，不应触碰文件',
      重复: '每天',
      时间: '08:30',
      能力: '对话',
      启用: true
    })
    查('新建后返回 id', Boolean(新建.id), true)
    查('新建后启用', 新建.启用, true)
    查('每天任务已排下次', 新建.下次运行 > Date.now(), true)
    const 下次 = new Date(新建.下次运行)
    查('下次小时是 08', 下次.getHours(), 8)
    查('下次分钟是 30', 下次.getMinutes(), 30)

    const 修改 = 仓库.保存定时任务({ ...新建, 时间: '09:15', 标题: '批L自检任务-改' })
    查('修改保留 id', 修改.id, 新建.id)
    查('修改后标题更新', 修改.标题, '批L自检任务-改')
    查('修改后下次小时是 09', new Date(修改.下次运行).getHours(), 9)
    查('修改后下次分钟是 15', new Date(修改.下次运行).getMinutes(), 15)

    const 停 = 仓库.保存定时任务({ ...修改, 启用: false })
    查('停用后清空下次运行', 停.下次运行, 0)
    查('停用状态落库', 停.启用, false)
    const 启 = 仓库.保存定时任务({ ...停, 启用: true })
    查('重新启用后恢复下次运行', 启.下次运行 > Date.now(), true)

    let 过去报错 = ''
    try {
      仓库.保存定时任务({
        标题: '过去的一次任务',
        提示词: '不会被保存',
        重复: '一次',
        一次时间: Date.now() - 60_000,
        启用: true
      })
    } catch (错误) {
      过去报错 = String(错误 && 错误.message ? 错误.message : 错误)
    }
    查('过去的一次性任务被拒绝', 过去报错.includes('必须晚于当前时间'), true)

    // 立即运行：把临时设置指向必然拒绝连接的地址，验证失败被如实记录
    设置仓.保存设置({
      当前模型运行器: 'openai',
      自有网关启用: false,
      baseUrl: 'http://127.0.0.1:9/v1',
      modelPath: '',
      model: 'poc-unreachable',
      apiKey: 'poc'
    })
    const 运行 = await 执行器.执行定时任务(启.id, { 手动: true, 来源: '前台' })
    const 运行后 = 仓库.取定时任务(启.id)
    console.log('立即运行：' + JSON.stringify({ ok: 运行.ok, message: 运行.message.slice(0, 160) }))
    console.log('运行后状态：' + JSON.stringify({ 状态: 运行后.上次状态, 失败次数: 运行后.失败次数, 结果: 运行后.上次结果.slice(0, 120) }))
    查('不可达模型立即运行失败', 运行.ok, false)
    查('失败信息非空', 运行.message.length > 0, true)
    查('失败状态落库', 运行后.上次状态, '失败')
    查('失败次数加一', 运行后.失败次数, 1)
    查('失败结果落库', 运行后.上次结果.includes('失败'), true)

    const 删除结果 = 仓库.删除定时任务(启.id)
    查('删除函数返回 void', 删除结果, undefined)
    查('任务已从列表移除', 仓库.定时列表().some((项) => 项.id === 启.id), false)

    const 列表 = 仓库.定时列表()
    查('列表里没有残留测试任务', 列表.filter((项) => 项.标题.startsWith('批L自检') || 项.标题 === '过去的一次任务').length, 0)

    const 失败 = 检查点.filter((项) => !项.过)
    console.log(`\n结果：${检查点.length - 失败.length}/${检查点.length} 通过`)
    app.exit(失败.length === 0 ? 0 : 2)
  } catch (错误) {
    console.log('[异常] ' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(3)
  }
})

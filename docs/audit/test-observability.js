/**
 * 批 K 自检：定时执行器与命令沙箱的可观测快照。
 * 临时数据目录；沙箱命令真实走 资源/沙箱/沙箱启动器.exe，不碰真实定时配置。
 *   node_modules\electron\dist\electron.exe docs\audit\test-observability.js --no-sandbox
 */
const { app } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = path.resolve(__dirname, '..', '..')
// Electron 直接跑脚本时 getAppPath() 指向 docs/audit；这里按真实开发态指回项目根
if (typeof app.setAppPath === 'function') app.setAppPath(根)
const 临时 = path.join(os.tmpdir(), 'xiaom-observability-test')
fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(path.join(临时, '工作区'), { recursive: true })
process.env.XM_DATA_ROOT = path.join(临时, '数据')

const 载 = (相对) => require(path.join(根, 'dist-main', '主进程', 相对))
const 检查点 = []
function 查(名, 实际, 期望) {
  const 过 = JSON.stringify(实际) === JSON.stringify(期望)
  检查点.push({ 名, 过, 实际, 期望 })
  console.log(`${过 ? '通过' : '失败'} · ${名}：实际=${JSON.stringify(实际)}`)
}
const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))

app.whenReady().then(async () => {
  try {
    const 沙箱 = 载('沙箱/进程沙箱.js')
    const 定时仓库 = 载('定时/定时仓库.js')
    const 定时执行器 = 载('定时/定时执行器.js')
    const 常驻 = 载('定时/常驻执行器.js')

    // ---------- 沙箱环境快照 ----------
    const 快照 = 沙箱.沙箱环境快照()
    console.log('沙箱快照：' + JSON.stringify({ 平台: 快照.平台, 启动器: 快照.启动器已就绪, 运行时: 快照.运行时目录, 最近: 快照.最近运行 }))
    查('平台是 win32', 快照.平台, 'win32')
    查('沙箱启动器已就绪', 快照.启动器已就绪, true)
    查('启动器路径存在', fs.existsSync(快照.启动器路径), true)

    const 真跑 = await 沙箱.运行沙箱命令('cmd.exe /c echo 神识沙箱观测', path.join(临时, '工作区'), 8000, false)
    const 运行后 = 沙箱.沙箱环境快照()
    console.log(
      '沙箱实跑：' +
        JSON.stringify({
          代码: 真跑.代码,
          超时: 真跑.超时,
          启动失败: 真跑.启动失败 || '',
          标准输出: 真跑.标准输出.toString('utf8').trim().slice(0, 80),
          最近: 运行后.最近运行
        })
    )
    查('最近运行已记录', Boolean(运行后.最近运行), true)
    查('最近运行目录正确', 运行后.最近运行?.工作目录, path.join(临时, '工作区'))
    查('最近运行命令已截断保存', String(运行后.最近运行?.命令 || '').includes('echo 神识沙箱观测'), true)
    查('最近运行耗时非负', (运行后.最近运行?.耗时毫秒 ?? -1) >= 0, true)
    if (真跑.启动失败) {
      console.log('注意：沙箱实跑启动失败，保留真实错误：' + 真跑.启动失败)
    } else {
      查('沙箱实跑成功', 真跑.代码, 0)
      查('沙箱输出非空', 真跑.标准输出.length > 0, true)
      查('最近运行记录输出字节', 运行后.最近运行?.输出字节 > 0, true)
    }

    const 坏目录 = await 沙箱.运行沙箱命令('cmd.exe /c echo nope', path.join(临时, '不存在'), 8000, false)
    const 坏后 = 沙箱.沙箱环境快照()
    查('坏目录被拒绝', Boolean(坏目录.启动失败), true)
    查('坏目录错误是中文', String(坏目录.启动失败 || '').includes('工作目录不存在'), true)
    查('失败也刷新最近运行', 坏后.最近运行?.启动失败, 坏目录.启动失败)

    // ---------- 定时调度观测 ----------
    const 任务 = 定时仓库.保存定时任务({
      标题: '观测任务',
      提示词: '只用于观测，不应被触发',
      重复: '一次',
      一次时间: Date.now() + 60 * 60 * 1000,
      能力: '只读',
      启用: true
    })
    查('任务已入库且未到期', 任务.下次运行 > Date.now(), true)

    const 停 = 定时执行器.启动定时调度()
    await 等(2200)
    const 调度 = 定时执行器.读取定时调度观测()
    console.log('调度快照：' + JSON.stringify(调度))
    查('前台调度已启动', 调度.已启动, true)
    查('已至少扫描一次', 调度.扫描次数 >= 1, true)
    查('有下次扫描时间', 调度.下次扫描 > Date.now(), true)
    查('当前没有到期任务', 调度.最近到期数, 0)
    查('没有误触发任务', 定时仓库.取定时任务(任务.id)?.上次状态, '未运行')

    const 常驻状态 = 常驻.常驻执行器状态()
    console.log('常驻快照：' + JSON.stringify({ 运行中: 常驻状态.运行中, 进程号: 常驻状态.进程号, 日志: 常驻状态.日志路径 }))
    查('临时目录没有常驻进程', 常驻状态.运行中, false)
    查('没有标记进程号', 常驻状态.进程号, 0)
    查('日志路径指向数据库所在目录', 常驻状态.日志路径.includes(path.join('数据', '定时常驻执行器.log')), true)

    const 拉起 = await 常驻.确保常驻执行器()
    console.log('拉起常驻：' + JSON.stringify(拉起))
    查('拉起常驻成功', 拉起.ok, true)
    await 等(1600)
    const 活 = 常驻.常驻执行器状态()
    console.log('常驻活动：' + JSON.stringify({ 运行中: 活.运行中, 进程号: 活.进程号, 最后活动: 活.最后活动, 日志: 活.日志尾部.slice(-3) }))
    查('常驻进程已登记并校验通过', 活.运行中, true)
    查('常驻进程号有效', 活.进程号 > 0, true)
    查('常驻日志已有内容', 活.日志尾部.length > 0, true)
    if (活.进程号 > 0) {
      try {
        process.kill(活.进程号)
      } catch {
        // 已退出时忽略
      }
      await 等(800)
    }
    查('测试结束后常驻已退出', 常驻.常驻执行器状态().运行中, false)

    停()
    await 等(100)
    查('停止后状态归位', 定时执行器.读取定时调度观测().已启动, false)

    const 失败 = 检查点.filter((项) => !项.过)
    console.log(`\n结果：${检查点.length - 失败.length}/${检查点.length} 通过`)
    app.exit(失败.length === 0 ? 0 : 2)
  } catch (错误) {
    console.log('[异常] ' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(3)
  }
})

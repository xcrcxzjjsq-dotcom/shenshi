/* 临时验证：设置布尔/损坏备份、停用模型不当当前模型、密钥明文回落 */
const { app } = require('electron')
const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs')

const 根 = path.join(os.tmpdir(), 'shenshi-data-' + Date.now())
process.env.XM_DATA_ROOT = 根

function 断言(条件, 文本) {
  if (!条件) throw new Error(文本)
  console.log('OK ' + 文本)
}

app.whenReady().then(() => {
  try {
    const 数据库 = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    数据库.初始化数据库()
    const db = 数据库.获取数据库()
    const 设置仓库 = require(path.join(process.cwd(), 'dist-main/主进程/数据层/设置仓库.js'))
    const 模型仓库 = require(path.join(process.cwd(), 'dist-main/主进程/数据层/模型配置仓库.js'))
    const 密钥仓库 = require(path.join(process.cwd(), 'dist-main/主进程/数据层/密钥仓库.js'))

    // 1. Boolean("false") 陷阱
    db.prepare("INSERT OR REPLACE INTO 设置表 (key, value) VALUES ('settings', ?)").run(
      JSON.stringify({ 首次引导完成: 'false' })
    )
    断言(设置仓库.读取设置().首次引导完成 === false, '字符串 "false" 按 false 处理，不再变成 true')

    // 2. 损坏 JSON 先备份再回默认
    db.prepare("INSERT OR REPLACE INTO 设置表 (key, value) VALUES ('settings', ?)").run('{bad json')
    设置仓库.读取设置()
    const 备份 = fs.readdirSync(数据库.数据目录()).filter((名) => 名.startsWith('设置.损坏-'))
    断言(备份.length === 1, '损坏设置已备份 1 份')

    // 3. 当前模型停用后不偷偷回退到停用模型
    const now = Date.now()
    const 插模型 = (id, enabled) =>
      db
        .prepare(
          `INSERT INTO 模型配置表 (id, name, provider, base_url, model, source_kind, enabled, created_at, updated_at)
           VALUES (?, ?, '测试', 'https://example.com/v1', 'm', '云端', ?, ?, ?)`
        )
        .run(id, id, enabled, now, now)
    插模型('停用一', 0)
    插模型('启用二', 1)
    插模型('停用三', 0)
    db.prepare("INSERT OR REPLACE INTO 设置表 (key, value) VALUES ('settings', ?)").run(
      JSON.stringify({ 当前模型配置id: '停用一', 运行模式: '云端' })
    )
    const 概览 = 模型仓库.读取模型库()
    断言(概览.当前模型id === '启用二', '当前模型停用时自动切到唯一启用模型')
    断言(概览.当前模型 && 概览.当前模型.启用 === true, '当前模型一定是启用状态')

    db.prepare("UPDATE 模型配置表 SET enabled = 0 WHERE id = '启用二'").run()
    const 空概览 = 模型仓库.读取模型库()
    断言(空概览.当前模型id === '', '全部停用时清空当前模型 id')
    断言(空概览.当前模型 === null, '全部停用时当前模型为 null，不拿停用项顶替')

    // 4. 密文存在但解不开时回同行明文
    断言(密钥仓库.解密密钥材料('', '明文密钥') === '明文密钥', '只有明文时正常返回')
    断言(
      密钥仓库.解密密钥材料('这不是合法密文', '兜底明文') === '兜底明文',
      '密文解不开时回落同行明文，不静默变空'
    )

    // 5. 常驻状态检查不能同步跑 PowerShell 阻塞主进程
    const 常驻 = require(path.join(process.cwd(), 'dist-main/主进程/定时/常驻执行器.js'))
    fs.writeFileSync(path.join(数据库.数据目录(), '定时常驻执行器.pid'), String(process.pid), 'utf8')
    const 开始 = Date.now()
    断言(常驻.常驻执行器运行中() === true, '标记 PID 存活时先快速返回运行中')
    断言(Date.now() - 开始 < 1000, '常驻状态检查未同步阻塞超过 1 秒')

    数据库.关闭数据库()
    console.log('P2_DATA_OK')
    app.quit()
  } catch (错误) {
    console.error('P2_DATA_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(1)
  }
})

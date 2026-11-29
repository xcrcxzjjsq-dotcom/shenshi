/* 临时验证：模型库全停用时解析运行设置不会继续拿旧模型请求 */
const { app } = require('electron')
const path = require('node:path')
const os = require('node:os')

const 根 = path.join(os.tmpdir(), 'shenshi-mode-' + Date.now())
process.env.XM_DATA_ROOT = 根

function 断言(条件, 文本) {
  if (!条件) throw new Error(文本)
  console.log('OK ' + 文本)
}

app.whenReady().then(async () => {
  try {
    const 数据库 = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    数据库.初始化数据库()
    const db = 数据库.获取数据库()
    const now = Date.now()
    db.prepare(
      `INSERT INTO 模型配置表 (id, name, provider, base_url, model, source_kind, enabled, created_at, updated_at)
       VALUES ('停用模型', '停用模型', '测试', 'https://example.com/v1', 'old-model', '云端', 0, ?, ?)`
    ).run(now, now)
    db.prepare("INSERT OR REPLACE INTO 设置表 (key, value) VALUES ('settings', ?)").run(
      JSON.stringify({
        当前模型配置id: '停用模型',
        baseUrl: 'https://example.com/v1',
        apiKey: 'old-key',
        model: 'old-model'
      })
    )
    const 设置仓库 = require(path.join(process.cwd(), 'dist-main/主进程/数据层/设置仓库.js'))
    const 运行模式 = require(path.join(process.cwd(), 'dist-main/主进程/模型/运行模式.js'))
    const 解析 = await 运行模式.解析运行设置(设置仓库.读取设置())
    断言(解析.设置.model === '', '全停用时解析结果清空 model')
    断言(解析.设置.apiKey === '', '全停用时解析结果清空 apiKey')
    断言(解析.设置.baseUrl === '', '全停用时解析结果清空 baseUrl')
    断言(解析.说明.includes('没有启用模型'), '说明明确提示没有启用模型')
    数据库.关闭数据库()
    console.log('P2_MODE_OK')
    app.quit()
  } catch (错误) {
    console.error('P2_MODE_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(1)
  }
})

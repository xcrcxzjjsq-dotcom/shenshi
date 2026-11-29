/* 临时验证：旧设置 JSON 的图像 API Key 迁移时走系统凭据加密，而不是明文落库 */
const { app } = require('electron')
const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs')

const 根 = path.join(os.tmpdir(), 'shenshi-key-' + Date.now())
process.env.XM_DATA_ROOT = 根

function 断言(条件, 文本) {
  if (!条件) throw new Error(文本)
  console.log('OK ' + 文本)
}

app.whenReady().then(() => {
  try {
    const 数据库 = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    const Database = require('better-sqlite3')
    const 库路径 = path.join(根, '数据', '小M.db')
    fs.mkdirSync(path.dirname(库路径), { recursive: true })
    const 旧库 = new Database(库路径)
    旧库.exec('CREATE TABLE 设置表 (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
    旧库
      .prepare('INSERT INTO 设置表 (key, value) VALUES (?, ?)')
      .run('settings', JSON.stringify({ 图像ApiKey: 'img-secret', 首次引导完成: true }))
    旧库.close()

    数据库.初始化数据库()
    const db = 数据库.获取数据库()
    const 行 = db.prepare("SELECT 密文, 明文 FROM miyao.密钥表 WHERE 键 = '设置.图像ApiKey'").get()
    断言(Boolean(行), '图像密钥已迁移到密钥表')
    断言(String(行.密文 || '').length > 0, '图像密钥迁移后密文非空')
    断言(String(行.明文 || '') === '', '图像密钥迁移后不保留同行明文')

    const 设置 = require(path.join(process.cwd(), 'dist-main/主进程/数据层/设置仓库.js')).读取设置()
    断言(设置.图像ApiKey === 'img-secret', '读取设置仍能还原图像密钥')

    数据库.关闭数据库()
    console.log('P2_KEY_OK')
    app.quit()
  } catch (错误) {
    console.error('P2_KEY_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(1)
  }
})

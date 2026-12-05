/**
 * 影子预演 + 文件版本库的 Electron 级冒烟测试。
 * 运行：npx electron 脚本/沙箱与版本.e2e.cjs
 *
 * 用临时 XM_DATA_ROOT，避免碰真实数据；验证：
 * 1) 影子里改/新增的文件能同步回工作区；
 * 2) 写入前内容能进版本库，并能回到改动前；
 * 3) 影子删除后清理不报错。
 */
const { app } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')

const 临时根 = fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-sandbox-e2e-'))
process.env.XM_DATA_ROOT = 临时根

app.whenReady().then(() => {
  try {
    const { 准备数据根 } = require('../dist-main/主进程/数据层/数据根.js')
    const { 初始化数据库, 关闭数据库 } = require('../dist-main/主进程/数据层/数据库.js')
    const { 准备影子, 同步差异, 丢弃影子 } = require('../dist-main/主进程/沙箱/影子预演.js')
    const { 记录文件版本, 最近版本, 回到改动前 } = require('../dist-main/主进程/数据层/版本库.js')

    准备数据根()
    初始化数据库()

    const 工作区 = path.join(临时根, '工作区')
    fs.mkdirSync(工作区, { recursive: true })
    fs.writeFileSync(path.join(工作区, 'a.txt'), 'one')

    const 准备 = 准备影子(工作区, 'e2e')
    assert.equal(准备.ok, true, '影子准备应成功')
    fs.writeFileSync(path.join(准备.影子, 'a.txt'), 'two')
    fs.writeFileSync(path.join(准备.影子, 'b.txt'), 'new')

    const 同步 = 同步差异(准备.影子, 工作区, 'e2e')
    assert.equal(同步.ok, true, `同步应成功：${同步.说明}`)
    assert.equal(fs.readFileSync(path.join(工作区, 'a.txt'), 'utf8'), 'two')
    assert.equal(fs.readFileSync(path.join(工作区, 'b.txt'), 'utf8'), 'new')

    const 版本 = 记录文件版本({
      绝对路径: path.join(工作区, 'a.txt'),
      会话: 'e2e',
      操作: '写',
      前内容: Buffer.from('one')
    })
    assert.ok(版本 && 版本.序号 > 0, '版本记录应写入')
    assert.ok(最近版本(10).some((项) => 项.序号 === 版本.序号))

    const 回退 = 回到改动前(版本.序号, 'e2e')
    assert.equal(回退.ok, true, `回退应成功：${回退.message}`)
    assert.equal(fs.readFileSync(path.join(工作区, 'a.txt'), 'utf8'), 'one', '回退后应恢复写入前内容')

    丢弃影子(准备.影子)
    assert.equal(fs.existsSync(准备.影子), false, '影子目录应被清理')
    关闭数据库()
    console.log('影子预演与版本库 E2E 通过')
    app.exit(0)
  } catch (错误) {
    console.error(错误)
    尝试关闭数据库()
    app.exit(1)
  }
})

function 尝试关闭数据库() {
  try {
    require('../dist-main/主进程/数据层/数据库.js').关闭数据库()
  } catch {
    // 已关闭或初始化失败
  }
}

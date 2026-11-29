/**
 * 安装包依赖烟测：直接从打包后的 app.asar 里加载启动链路会碰到的模块。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\test-packaged-deps.js --no-sandbox
 */
const { app } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const asar = path.join(根, '发布包', 'win-unpacked', 'resources', 'app.asar')
const 临时 = path.join(os.tmpdir(), 'xiaom-packaged-deps-test')
process.env.XM_DATA_ROOT = 临时

app.whenReady().then(() => {
  try {
    if (!fs.existsSync(asar)) throw new Error('找不到 ' + asar)

    const 扫描 = require(path.join(asar, 'dist-main', '主进程', '知识', '扫描.js'))
    console.log('扫描模块已加载：' + typeof 扫描)

    const 附件 = require(path.join(asar, 'dist-main', '主进程', '附件', '解析附件.js'))
    console.log('附件模块已加载：' + typeof 附件)

    const ExcelJS = require(path.join(asar, 'node_modules', 'exceljs'))
    const 簿 = new ExcelJS.Workbook()
    簿.addWorksheet('烟测').getCell('A1').value = 'ok'
    console.log('exceljs 可实例化：' + typeof ExcelJS.Workbook)

    require(path.join(asar, 'dist-main', '主进程', 'ipc.js'))
    console.log('ipc 模块已加载')

    console.log('结果：通过')
    app.exit(0)
  } catch (错误) {
    console.error('结果：失败')
    console.error(错误 && 错误.stack ? 错误.stack : String(错误))
    app.exit(1)
  }
})

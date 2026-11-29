/**
 * 批 H 自检：文件夹自动索引（md/txt/html/csv/pdf/docx/xlsx）+ 三个高频工具真实执行。
 * 临时数据目录 + 临时文件夹，不碰真实库与用户文件。
 *   node_modules\electron\dist\electron.exe docs\audit\test-knowledge-tools.js
 */
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = path.resolve(__dirname, '..', '..')
const 临时 = path.join(os.tmpdir(), 'xiaom-knowledge-tools-test')
const 资料夹 = path.join(临时, '资料夹')
fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(资料夹, { recursive: true })
process.env.XM_DATA_ROOT = path.join(临时, '数据')

const 检查点 = []
function 查(名, 实际, 期望) {
  const 过 = JSON.stringify(实际) === JSON.stringify(期望)
  检查点.push({ 名, 过, 实际, 期望 })
  console.log(`${过 ? '通过' : '失败'} · ${名}：实际=${JSON.stringify(实际)}`)
}

fs.writeFileSync(
  path.join(资料夹, '神识说明.md'),
  '# 神识\n\n神识是本地单机 AI 助手，支持工具调用、编排与悬赏。\n\n## 沙箱\n删除文件需要二次确认。'
)
fs.writeFileSync(path.join(资料夹, '笔记.txt'), '本地文件夹自动索引：选一个文件夹，自动扫描并切片入库。')
fs.writeFileSync(
  path.join(资料夹, '页面.html'),
  '<html><body><h1>抓取网页</h1><p>fetch_url 会把网页转成纯文本。</p><script>var x=1</script></body></html>'
)
fs.writeFileSync(path.join(资料夹, '数据.csv'), '工具,用途\nwrite_file,写文件\nrun_command,执行命令\nnotify_user,发通知')

async function 造样本文件() {
  const { Document, Packer, Paragraph, TextRun } = require('docx')
  const 文档 = new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun('这是 Word 文档里的正文：悬赏通过验收后计入修为。')] })] }] })
  fs.writeFileSync(path.join(资料夹, '说明.docx'), await Packer.toBuffer(文档))

  const ExcelJS = require('exceljs')
  const 簿 = new ExcelJS.Workbook()
  const 表 = 簿.addWorksheet('工具清单')
  表.addRow(['工具', '说明'])
  表.addRow(['read_file', '读取本地文件'])
  表.addRow(['run_command', '执行命令'])
  await 簿.xlsx.writeFile(path.join(资料夹, '清单.xlsx'))

  fs.copyFileSync(
    path.join(根, 'node_modules', 'pdf-parse', 'test', 'data', '01-valid.pdf'),
    path.join(资料夹, '样例.pdf')
  )
}

async function 主流程() {
  await 造样本文件()

  const 扫描 = require(path.join(根, 'dist-main', '主进程', '知识', '扫描.js'))
  const 知识仓 = require(path.join(根, 'dist-main', '主进程', '数据层', '知识库仓库.js'))
  const 结果 = await 扫描.索引文件夹(资料夹, () => {})
  console.log('索引结果：' + JSON.stringify({ 扫描: 结果.扫描, 入库: 结果.入库, 块数: 结果.块数, 跳过: 结果.跳过 }))
  查('扫描到 7 个文件', 结果.扫描, 7)
  查('入库 7 篇', 结果.入库, 7)
  查('有切片', 结果.块数 > 0, true)
  const 文档们 = 知识仓.列文档()
  查('文档列表含 docx', 文档们.some((项) => 项.title === '说明.docx'), true)
  查('文档列表含 pdf', 文档们.some((项) => 项.title === '样例.pdf'), true)
  查('文档列表含 xlsx', 文档们.some((项) => 项.title === '清单.xlsx'), true)
  const 命中 = 知识仓.检索知识库('沙箱 删除文件', 3)
  查('检索命中 md', 命中.some((项) => 项.title === '神识说明.md'), true)
  const 表格命中 = 知识仓.检索知识库('run_command 执行命令', 3)
  查('检索命中 xlsx 内容', 表格命中.some((项) => 项.title === '清单.xlsx'), true)
  console.log('检索首条：' + (命中[0] ? `${命中[0].title} · ${命中[0].content.slice(0, 40)}` : '无'))

  // 重复索引应覆盖不新增
  const 二轮 = await 扫描.索引文件夹(资料夹, () => {})
  查('二轮仍 7 篇（覆盖不叠加）', 知识仓.列文档().length, 7)
  查('二轮入库仍 7', 二轮.入库, 7)

  // 三个高频工具真实执行
  const 注册 = require(path.join(根, 'dist-main', '主进程', '工具', '注册.js'))
  const 设置 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
  const 工作目录 = path.join(临时, '工作区')
  fs.mkdirSync(工作目录, { recursive: true })
  const ctx = {
    conversationId: '自检',
    设置: 设置.读取设置(),
    工作目录,
    权限: '高权限',
    请求确认: async () => true
  }
  const 写结果 = await 注册.执行工具('write_file', JSON.stringify({ path: '工具链.txt', content: '写文件已跑通' }), ctx)
  查('write_file 成功', 写结果.ok, true)
  查('write_file 真落盘', fs.readFileSync(path.join(工作目录, '工具链.txt'), 'utf8'), '写文件已跑通')
  const 读结果 = await 注册.执行工具('read_file', JSON.stringify({ path: '工具链.txt' }), ctx)
  查('read_file 读到', 读结果.ok && 读结果.content.includes('写文件已跑通'), true)

  const 命结果 = await 注册.执行工具('run_command', JSON.stringify({ command: 'echo 工具链OK', timeoutMs: 30000 }), ctx)
  console.log('run_command：' + 命结果.content.slice(0, 120))
  查('run_command 成功', 命结果.ok, true)
  查('run_command 有回显', 命结果.content.includes('工具链OK'), true)

  const 通知结果 = await 注册.执行工具('notify_user', JSON.stringify({ title: '神识自检', body: '三件工具已跑通' }), ctx)
  console.log('notify_user：' + 通知结果.content)
  查('notify_user 成功', 通知结果.ok, true)
}

主流程()
  .then(() => {
    const 失败数 = 检查点.filter((项) => !项.过).length
    console.log(`结果：${检查点.length - 失败数}/${检查点.length} 通过`)
    process.exit(失败数 ? 1 : 0)
  })
  .catch((错误) => {
    console.error('中断：' + (错误 && 错误.stack ? 错误.stack : 错误))
    process.exit(1)
  })

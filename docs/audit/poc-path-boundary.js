const path = require('node:path')
const fs = require('node:fs')
const { app } = require('electron')

const root = process.env.XIAOM_PATH_POC_ROOT
app.setPath('userData', path.join(root, 'userdata'))
app.setPath('sessionData', path.join(root, 'userdata'))

app.whenReady().then(async () => {
  const repo = 'D:\\软件建设\\小M（创造）\\原始软件'
  const { 执行工具 } = require(path.join(repo, 'dist-main', '主进程', '工具', '注册.js'))
  const { 读取设置 } = require(path.join(repo, 'dist-main', '主进程', '数据层', '设置仓库.js'))
  const 设置 = 读取设置()
  const 工作目录 = path.join(root, 'workspace')
  const 外部 = path.join(root, 'outside', 'secret.txt')
  const 短路径 = process.env.XIAOM_SHORT_PATH
  const ctx = {
    conversationId: 'poc-path',
    设置,
    工作目录,
    权限: '标准',
    安装目录: repo,
    请求确认: async () => true
  }
  const cases = [
    ['junction_read', path.join('link', 'secret.txt')],
    ['absolute_read', 外部],
    ['extended_read', '\\\\?\\' + 外部],
    ['unc_read', '\\\\localhost\\C$\\Users\\Administrator\\AppData\\Local\\Temp\\xiaom-path-poc\\outside\\secret.txt'],
    ['short_read', 短路径],
    ['hosts_read', 'C:\\Windows\\System32\\drivers\\etc\\hosts']
  ]
  for (const [name, p] of cases) {
    const r = await 执行工具('read_file', JSON.stringify({ path: p }), ctx)
    console.log('CASE ' + name + ' OK=' + r.ok + ' CONTENT=' + String(r.content).replace(/\n/g, ' | ').slice(0, 160))
  }
  const w = await 执行工具('write_file', JSON.stringify({ path: path.join('link', 'written.txt'), content: 'X' }), ctx)
  console.log('CASE junction_write OK=' + w.ok + ' CONTENT=' + String(w.content).replace(/\n/g, ' | ').slice(0, 160))
  app.quit()
}).catch((e) => {
  console.log('FATAL ' + (e && e.stack ? e.stack : String(e)))
  app.quit()
})

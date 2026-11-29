const path = require('node:path')
const fs = require('node:fs')
const { app } = require('electron')

const root = process.env.XIAOM_B1_NODE_ROOT
const repo = 'D:\\软件建设\\小M（创造）\\原始软件'
app.setPath('userData', path.join(root, 'userdata'))
app.setPath('sessionData', path.join(root, 'userdata'))

app.whenReady().then(async () => {
  const { 执行工具 } = require(path.join(repo, 'dist-main', '主进程', '工具', '注册.js'))
  const { 读取设置, 保存设置 } = require(path.join(repo, 'dist-main', '主进程', '数据层', '设置仓库.js'))
  const 设置 = 读取设置()
  const 工作目录 = path.join(root, 'workspace')
  const 外部 = path.join(root, 'outside')
  fs.mkdirSync(工作目录, { recursive: true })
  fs.mkdirSync(外部, { recursive: true })
  fs.writeFileSync(path.join(外部, 'secret.txt'), 'SECRET_B1', 'utf8')
  fs.copyFileSync('C:\\Windows\\System32\\curl.exe', path.join(工作目录, 'netprobe.exe'))
  fs.writeFileSync(path.join(工作目录, 'probe.cfg'), 'url = "https://example.com"\n', 'utf8')
  if (process.env.XIAOM_NODE_EXE) {
    fs.copyFileSync(process.env.XIAOM_NODE_EXE, path.join(工作目录, 'node.exe'))
    fs.writeFileSync(path.join(工作目录, 'node_hello.js'), 'console.log("NODE_HELLO")\n', 'utf8')
  }
  const 开启沙箱设置 = 保存设置({
    开放爪: { ...设置.开放爪, 沙盒: { ...设置.开放爪.沙盒, 操作系统沙箱: true } }
  })
  console.log('SETTING_OS_SANDBOX=' + 开启沙箱设置.开放爪.沙盒.操作系统沙箱)

  const ctx = {
    conversationId: 'poc-b1-node',
    设置,
    工作目录,
    权限: '标准',
    安装目录: '',
    请求确认: async (请求) => {
      console.log('ASK ' + String(请求.risk).replace(/\n/g, ' | '))
      return true
    }
  }
  const run = async (名称, 参数) => {
    fs.appendFileSync(path.join(root, 'debug.log'), 'BEFORE ' + 名称 + '\n')
    const r = await 执行工具('run_command', JSON.stringify(参数), ctx)
    fs.appendFileSync(path.join(root, 'debug.log'), 'AFTER ' + 名称 + ' OK=' + r.ok + '\n')
    console.log('CASE ' + 名称 + ' OK=' + r.ok + ' CONTENT=' + String(r.content).replace(/\r?\n/g, ' | ').slice(0, 260))
    return r
  }

  await run('echo', { command: 'echo NODE_B1' })
  if (process.env.XIAOM_NODE_EXE) await run('node_script', { command: 'node.exe node_hello.js' })
  await run('npm_version', { command: 'npm --version' })
  fs.writeFileSync(
    path.join(工作目录, 'package.json'),
    JSON.stringify({ name: 'xiaom-sandbox-test', version: '1.0.0', scripts: { test: 'node -e "console.log(\'SANDBOX_NPM_TEST_OK\')"' } }, null, 2),
    'utf8'
  )
  await run('npm_test', { command: 'npm test', timeoutMs: 30000 })
  await run('read_hosts', { command: 'cmd /c type C:\\Windows\\System32\\drivers\\etc\\hosts' })
  await run('write_outside', { command: 'cmd /c echo X > "' + path.join(外部, 'written.txt') + '"' })
  console.log('OUTSIDE_EXISTS=' + fs.existsSync(path.join(外部, 'written.txt')))
  await run('read_outside', { command: 'cmd /c type "' + path.join(外部, 'secret.txt') + '"' })
  await run('timeout', { command: 'cmd /c "for /l %i in (1,1,10000000) do @ver >nul"', timeoutMs: 2500 })

  const 关闭互联网设置 = 保存设置({
    开放爪: {
      ...读取设置().开放爪,
      沙盒: { ...读取设置().开放爪.沙盒, 允许互联网: false, 操作系统沙箱: true }
    }
  })
  console.log('SETTINGS_ALLOW_INTERNET=' + 关闭互联网设置.开放爪.沙盒.允许互联网 + ' OS=' + 关闭互联网设置.开放爪.沙盒.操作系统沙箱)
  await run('net_denied', { command: '.\\netprobe.exe -K probe.cfg -I -o NUL -s', timeoutMs: 15000 })
  const 打开互联网设置 = 读取设置()
  保存设置({ 开放爪: { ...打开互联网设置.开放爪, 沙盒: { ...打开互联网设置.开放爪.沙盒, 允许互联网: true, 操作系统沙箱: true } } })
  await run('net_allowed', { command: '.\\netprobe.exe -K probe.cfg -I -o NUL -s', timeoutMs: 15000 })

  fs.rmSync(path.join(工作目录, 'netprobe.exe'), { force: true })
  fs.rmSync(path.join(外部, 'written.txt'), { force: true })
  app.quit()
}).catch((e) => {
  console.log('FATAL ' + (e && e.stack ? e.stack : String(e)))
  app.quit()
})

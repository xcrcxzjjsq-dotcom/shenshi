/* 临时验证：编辑 A 时切换 B 的开关，不应重置 A 的草稿；能力风险提示可见 */
const { app, BrowserWindow } = require('electron')
const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs')

const 根 = path.join(os.tmpdir(), 'shenshi-p3-ui-' + Date.now())
process.env.XM_DATA_ROOT = 根

function 断言(条件, 文本) {
  if (!条件) throw new Error(文本)
  console.log('OK ' + 文本)
}

function 等(毫秒) {
  return new Promise((解决) => setTimeout(解决, 毫秒))
}

async function 取窗口() {
  for (let 次 = 0; 次 < 60; 次 += 1) {
    const 窗口 = BrowserWindow.getAllWindows()[0]
    if (窗口) return 窗口
    await 等(250)
  }
  throw new Error('等待主窗口超时')
}

app.whenReady().then(async () => {
  let 数据库 = null
  let 窗口 = null
  try {
    数据库 = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    数据库.初始化数据库()
    const db = 数据库.获取数据库()
    db.prepare("INSERT OR REPLACE INTO 设置表 (key, value) VALUES ('settings', ?)").run(
      JSON.stringify({ 首次引导完成: true })
    )
    const 定时仓库 = require(path.join(process.cwd(), 'dist-main/主进程/定时/定时仓库.js'))
    定时仓库.保存定时任务({
      id: 'task-a',
      标题: '任务 A',
      提示词: 'A 的提示词',
      重复: '每天',
      时间: '09:00',
      能力: '标准',
      启用: true
    })
    定时仓库.保存定时任务({
      id: 'task-b',
      标题: '任务 B',
      提示词: 'B 的提示词',
      重复: '每天',
      时间: '10:00',
      能力: '只读',
      启用: true
    })

    require(path.join(process.cwd(), 'dist-main/主进程/main.js'))
    窗口 = await 取窗口()
    await new Promise((解决) => {
      if (!窗口.webContents.isLoading()) return 解决()
      窗口.webContents.once('did-finish-load', 解决)
    })
    await 等(500)

    const 打开面板 = await 窗口.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')]
      const 设置 = 按钮.find((项) => 项.textContent.trim() === '设置')
      if (!设置) return 'NO_SETTINGS'
      设置.click()
      return 'OK'
    })()`)
    断言(打开面板 === 'OK', '找到设置入口')
    await 等(300)
    const 打开定时 = await 窗口.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')]
      const 项 = 按钮.find((按钮) => ['定时执行', '管理任务'].includes(按钮.textContent.trim()))
      if (!项) return 'NO_TIMER_BUTTON|' + 按钮.map((按钮) => 按钮.textContent.trim()).filter(Boolean).join('|')
      项.click()
      return 'OK'
    })()`)
    断言(打开定时 === 'OK', '打开定时任务面板')
    await 等(500)

    const 初始文本 = await 窗口.webContents.executeJavaScript(`JSON.stringify({
      条目数: document.querySelectorAll('.x-定时条目').length,
      标题值: document.querySelector('.x-定时右 input.x-输入小')?.value || '',
      风险文案: [...document.querySelectorAll('.x-定时右 .x-小字')].map((项) => 项.textContent).join('\\n')
    })`)
    const 初始 = JSON.parse(初始文本)
    断言(初始.条目数 === 2, '列表显示两条任务')
    断言(初始.标题值 === '任务 A', '默认选中任务 A')
    断言(初始.风险文案.includes('无人值守执行'), '标准能力显示无人值守风险文案')

    const 编辑后 = await 窗口.webContents.executeJavaScript(`(() => {
      const A = [...document.querySelectorAll('.x-定时条目')].find((项) => 项.textContent.includes('任务 A'))
      A?.click()
      const 输入 = document.querySelector('.x-定时右 input.x-输入小')
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(输入, 'A-未保存标题')
      输入.dispatchEvent(new Event('input', { bubbles: true }))
      return 输入.value
    })()`)
    await 等(300)
    断言(编辑后 === 'A-未保存标题', '任务 A 标题已改成未保存值')
    const 编辑值 = await 窗口.webContents.executeJavaScript(`(() => {
      const B = [...document.querySelectorAll('.x-定时条目')].find((项) => 项.textContent.includes('任务 B'))
      B?.querySelector('button.x-开关')?.click()
      return document.querySelector('.x-定时右 input.x-输入小')?.value || ''
    })()`)
    await 等(600)
    const 切换后文本 = await 窗口.webContents.executeJavaScript(`JSON.stringify({
      标题值: document.querySelector('.x-定时右 input.x-输入小')?.value || '',
      B开关: [...document.querySelectorAll('.x-定时条目')].find((项) => 项.textContent.includes('任务 B'))?.querySelector('button.x-开关')?.getAttribute('data-开') || '',
      风险文案: [...document.querySelectorAll('.x-定时右 .x-小字')].map((项) => 项.textContent).join('\\n')
    })`)
    const 切换后 = JSON.parse(切换后文本)
    断言(编辑值 === 'A-未保存标题', '点击 B 开关的瞬间 A 草稿仍在')
    断言(切换后.标题值 === 'A-未保存标题', '切换 B 开关后 A 的未保存草稿没有被重置')
    断言(切换后.B开关 === '否', 'B 开关已切换为停用')
    断言(切换后.风险文案.includes('无人值守执行'), '切换 B 后 A 的风险文案仍在')

    const 高权限 = await 窗口.webContents.executeJavaScript(`(() => {
      const 能力标签 = [...document.querySelectorAll('.x-定时右 label')].find((项) => 项.textContent.includes('能力'))
      const 选择 = 能力标签?.querySelector('select')
      if (!选择) return 'NO_SELECT'
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
      setter.call(选择, '高权限')
      选择.dispatchEvent(new Event('change', { bubbles: true }))
      return 'OK'
    })()`)
    断言(高权限 === 'OK', '找到能力选择框')
    await 等(300)
    const 高权限文案 = await 窗口.webContents.executeJavaScript(
      `([...document.querySelectorAll('.x-定时右 .x-小字')].map((项) => 项.textContent).join('\\n'))`
    )
    断言(高权限文案.includes('安装目录写入'), '高权限能力显示安装目录写入风险')

    const 截图 = await 窗口.capturePage()
    fs.writeFileSync(path.join(process.cwd(), 'docs/audit/p3-定时面板.png'), 截图.toPNG())
    console.log('P3_TIMER_UI_OK')
    app.exit(0)
  } catch (错误) {
    console.error('P3_TIMER_UI_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    try {
      if (数据库) 数据库.关闭数据库()
    } catch {}
    app.exit(1)
  }
})

/**
 * 界面预览：启动真实渲染窗口，截取主界面、豆包式设置、模型弹窗与技能库。
 * 运行：npx electron 脚本/界面预览测试.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '界面预览')
fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试数据, { recursive: true })
app.setPath('userData', 测试数据)

const { 初始化数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
const { 绑定主窗口 } = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
const { 确保技能目录, 列出技能, 读取技能 } = require(path.join(根, 'dist-main', '主进程', '技能', '技能库.js'))
const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
const 消息仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '消息仓库.js'))

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))

function 创建窗口() {
  const 窗口 = new BrowserWindow({
    width: 1280,
    height: 860,
    show: true,
    backgroundColor: '#f2f4f8',
    webPreferences: {
      preload: path.join(根, 'dist-main', '主进程', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false
    }
  })
  绑定主窗口(窗口)
  void 窗口.loadFile(path.join(根, 'dist-renderer', 'index.html'))
  return 窗口
}

async function 截图(窗口, 名称) {
  const 图 = await 窗口.webContents.capturePage()
  fs.writeFileSync(path.join(测试数据, 名称), 图.toPNG())
}

async function 点按钮(窗口, 文字) {
  return 窗口.webContents.executeJavaScript(`
    (() => {
      const 按钮 = Array.from(document.querySelectorAll('button')).find((项) => (项.textContent || '').includes(${JSON.stringify(文字)}))
      if (!按钮) return false
      按钮.click()
      return true
    })()
  `)
}

async function 主流程() {
  const 窗口 = 创建窗口()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1400)
  const 会话 = 会话仓库.列出会话()[0] || 会话仓库.新建会话('界面预览')
  if (会话.title !== '界面预览') 会话仓库.重命名会话(会话.id, '界面预览')
  for (let i = 1; i <= 8; i += 1) {
    消息仓库.追加消息({
      conversationId: 会话.id,
      role: i % 2 ? 'user' : 'assistant',
      content:
        i % 2
          ? `第 ${i} 个问题：帮我把这轮界面改造成豆包风格。`
          : `已处理第 ${i} 项：设置左侧分类、模型弹窗、技能卡片、导出弹窗和托盘常驻。这里放一段稍长的回答，用来检查消息气泡的宽度、行高和滚动区域是否正常。`
    })
  }
  设置仓库.保存设置({
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    apiKey: 'qa-old-provider-key',
    model: 'doubao-seed-2-1-pro-260915'
  })
  窗口.reload()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1800)
  await 截图(窗口, '01-主界面.png')

  await 点按钮(窗口, '导出')
  await 等(500)
  const 有导出弹窗 = await 窗口.webContents.executeJavaScript(`Boolean(document.querySelector('.小弹窗 .导出格式组'))`)
  await 截图(窗口, '01b-导出弹窗.png')
  await 窗口.webContents.executeJavaScript(`
    (() => {
      const 弹窗 = document.querySelector('.小弹窗')
      const 取消 = 弹窗 && Array.from(弹窗.querySelectorAll('button')).find((项) => (项.textContent || '').includes('取消'))
      if (取消) 取消.click()
    })()
  `)
  await 等(300)

  await 点按钮(窗口, '设置')
  await 等(700)
  const 设置界面 = await 窗口.webContents.executeJavaScript(`
    ({
      导航项: document.querySelectorAll('.设置导航项').length,
      旧横向标签: document.querySelectorAll('.标签页').length,
      当前模型卡: Boolean(document.querySelector('.当前模型卡')),
      模型库卡: Boolean(document.querySelector('.模型库卡')),
      新增模型: Array.from(document.querySelectorAll('button')).some((项) => (项.textContent || '').includes('新增模型'))
    })
  `)
  await 截图(窗口, '02-设置-模型.png')

  const 打开编辑 = await 点按钮(窗口, '编辑配置')
  await 等(500)
  const 切换预设结果 = await 窗口.webContents.executeJavaScript(`
    (() => {
      const 弹窗 = document.querySelector('.设置子弹窗')
      const 选择 = 弹窗 && 弹窗.querySelector('select')
      if (!选择) return { ok: false }
      const 目标 = Array.from(选择.options).find((项) => 项.value.includes('DeepSeek'))
      if (!目标) return { ok: false }
      const 设值 = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
      设值.call(选择, 目标.value)
      选择.dispatchEvent(new Event('change', { bubbles: true }))
      return { ok: true, value: 选择.value }
    })()
  `)
  await 等(400)
  const 旧密钥清空 = await 窗口.webContents.executeJavaScript(`
    (() => {
      const 弹窗 = document.querySelector('.设置子弹窗')
      const 输入 = 弹窗 ? 弹窗.querySelector('input[type="password"]') : null
      return 输入 ? 输入.value === '' : false
    })()
  `)
  const 有高级配置 = await 窗口.webContents.executeJavaScript(`Boolean(document.querySelector('.设置子弹窗 .模型高级'))`)
  await 截图(窗口, '03-编辑模型弹窗.png')
  await 窗口.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await 等(500)
  const Esc层级 = await 窗口.webContents.executeJavaScript(`
    ({ 设置面板: Boolean(document.querySelector('.设置弹窗')), 子弹窗: Boolean(document.querySelector('.设置子弹窗')) })
  `)

  await 点按钮(窗口, '外观')
  await 等(500)
  const 导出按钮状态 = await 窗口.webContents.executeJavaScript(`
    (() => {
      const 按钮 = Array.from(document.querySelectorAll('button')).find((项) => (项.textContent || '').includes('导出全部对话'))
      if (!按钮) return { 找到: false }
      按钮.scrollIntoView({ block: 'center' })
      return { 找到: true, 禁用: 按钮.disabled, 文本: (按钮.textContent || '').trim() }
    })()
  `)
  const 导出点击 = await 点按钮(窗口, '导出全部对话')
  await 等(500)
  const 有设置导出弹窗 = await 窗口.webContents.executeJavaScript(`Boolean(document.querySelector('.小弹窗 .导出格式组'))`)
  await 截图(窗口, '06b-设置-导出全部弹窗.png')
  await 窗口.webContents.executeJavaScript(`
    (() => {
      const 弹窗 = document.querySelector('.小弹窗')
      const 取消 = 弹窗 && Array.from(弹窗.querySelectorAll('button')).find((项) => (项.textContent || '').includes('取消'))
      if (取消) 取消.click()
    })()
  `)
  await 等(300)

  await 点按钮(窗口, '自我改造')
  await 等(500)
  const 白名单初始行数 = await 窗口.webContents.executeJavaScript(`
    (() => {
      const 区域 = document.querySelector('.设置内容 textarea')
      if (!区域) return -1
      const 设值 = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
      设值.call(区域, '主进程\\n渲染进程')
      区域.dispatchEvent(new Event('input', { bubbles: true }))
      return 2
    })()
  `)
  await 等(300)
  await 点按钮(窗口, '全部添加')
  await 等(300)
  const 白名单添加后行数 = await 窗口.webContents.executeJavaScript(`
    (() => {
      const 区域 = document.querySelector('.设置内容 textarea')
      return 区域 ? 区域.value.split(/\\r?\\n/).filter(Boolean).length : -1
    })()
  `)
  await 截图(窗口, '06-设置-自我改造.png')
  await 窗口.webContents.executeJavaScript(`
    (() => {
      const 遮罩 = document.querySelector('.设置弹窗')
      const 关闭 = 遮罩 && 遮罩.querySelector('.图标按钮')
      if (关闭) 关闭.click()
    })()
  `)
  await 等(500)

  await 点按钮(窗口, '技能库')
  await 等(900)
  const 技能卡片数 = await 窗口.webContents.executeJavaScript(`document.querySelectorAll('.技能卡片').length`)
  await 截图(窗口, '07-技能库.png')
  await 点按钮(窗口, '新增技能')
  await 等(500)
  const 技能表单字段数 = await 窗口.webContents.executeJavaScript(`document.querySelectorAll('.技能编辑弹窗 .技能表单字段').length`)
  await 截图(窗口, '08-新增技能弹窗.png')

  const 填技能表单 = async (名称, 文件, 正文) => {
    return 窗口.webContents.executeJavaScript(`
      (() => {
        const 弹窗 = document.querySelector('.技能编辑弹窗')
        if (!弹窗) return false
        const 输入 = Array.from(弹窗.querySelectorAll('input'))
        const 正文框 = 弹窗.querySelector('textarea')
        if (输入.length < 4 || !正文框) return false
        const 设输入 = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        const 设正文 = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
        const 填 = (元素, 值) => { 元素.value = ''; 设输入.call(元素, 值); 元素.dispatchEvent(new Event('input', { bubbles: true })) }
        填(输入[0], ${JSON.stringify(名称)})
        填(输入[1], ${JSON.stringify(文件)})
        填(输入[2], '界面回归测试描述')
        填(输入[3], '界面,回归')
        设正文.call(正文框, ${JSON.stringify(正文)})
        正文框.dispatchEvent(new Event('input', { bubbles: true }))
        return true
      })()
    `)
  }
  const 第一次填写 = await 填技能表单('界面技能一', 'QA界面同名.md', '# 第一版\n\n第一版正文。')
  await 等(300)
  await 点按钮(窗口, '保存技能')
  await 等(1400)
  const 技能一 = 列出技能().find((项) => 项.file === 'QA界面同名.md')
  const 第一次保存 = Boolean(技能一 && 技能一.name === '界面技能一')

  await 点按钮(窗口, '新增技能')
  await 等(400)
  const 第二次填写 = await 填技能表单('界面技能二', 'QA界面同名.md', '# 第二版\n\n第二版正文。')
  await 等(300)
  await 点按钮(窗口, '保存技能')
  await 等(1200)
  const 同名后 = 读取技能('QA界面同名.md')
  const 重名被拒绝 = Boolean(同名后 && 同名后.name === '界面技能一' && 同名后.content.includes('第一版正文'))
  await 点按钮(窗口, '取消')
  await 等(300)

  const 断言 = [
    ['设置左侧导航 8 项', 设置界面.导航项 === 8, 设置界面.导航项],
    ['旧横向标签已移除', 设置界面.旧横向标签 === 0, 设置界面.旧横向标签],
    ['模型页显示当前模型、模型库和新增按钮', 设置界面.当前模型卡 && 设置界面.模型库卡 && 设置界面.新增模型, JSON.stringify(设置界面)],
    ['编辑模型弹窗保留高级接口配置', 有高级配置, 有高级配置],
    ['对话导出弹窗可打开', 有导出弹窗, 有导出弹窗],
    ['设置导出弹窗可打开', 有设置导出弹窗, 有设置导出弹窗],
    ['切换服务商清空旧 API Key', 切换预设结果.ok && 旧密钥清空, `预设=${切换预设结果.value} 清空=${旧密钥清空}`],
    ['Esc 只关闭模型弹窗、保留设置面板', Esc层级.设置面板 && !Esc层级.子弹窗, JSON.stringify(Esc层级)],
    ['全部添加补齐白名单', 白名单添加后行数 >= 16 && 白名单添加后行数 >= 白名单初始行数, 白名单初始行数 + '→' + 白名单添加后行数],
    ['技能卡片布局', 技能卡片数 >= 4, 技能卡片数],
    ['新增技能弹窗字段完整', 技能表单字段数 >= 5, 技能表单字段数],
    ['同名技能文件拒绝覆盖', 第一次填写 && 第一次保存 && 第二次填写 && 重名被拒绝, `首存=${第一次保存} 重名拒绝=${重名被拒绝}`]
  ]
  for (const [名称, 通过, 细节] of 断言) console.log((通过 ? '✅ ' : '❌ ') + 名称 + ' —— ' + 细节)
  const 通过数 = 断言.filter((项) => 项[1]).length
  console.log('\n=== 界面交互：' + 通过数 + '/' + 断言.length + ' 通过 ===')
  if (通过数 !== 断言.length) process.exitCode = 1

  console.log('界面预览已保存：' + 测试数据)
}

app.whenReady().then(async () => {
  try {
    初始化数据库()
    确保技能目录()
    注册IPC()
    await 主流程()
    关闭数据库()
    app.quit()
  } catch (错误) {
    console.error(错误)
    app.quit()
    process.exitCode = 1
  }
})
app.on('window-all-closed', () => {})

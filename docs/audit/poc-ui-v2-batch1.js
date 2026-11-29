/**
 * UI/UX 重构批 1 验收：真实离屏渲染 → 点功能轨 → 切深浅 → 三档宽度截图 + DOM 断言。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-ui-v2-batch1.js
 */
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 输出 = path.join(os.tmpdir(), 'xiaom-ui-v2-shots')
const 临时 = path.join(os.tmpdir(), 'xiaom-ui-v2-data')

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 结果 = []
const 断言 = (名称, 通过, 详情 = '') => {
  结果.push({ 名称, 通过, 详情 })
  console.log(`  ${通过 ? '✓' : '✗'} ${名称}${详情 ? ' — ' + 详情 : ''}`)
}

if (!fs.existsSync(输出)) fs.mkdirSync(输出, { recursive: true })
if (fs.existsSync(临时)) fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(临时, { recursive: true })
const 真实数据 = path.join(process.env.APPDATA || '', 'xiaom-desktop', '数据')
if (fs.existsSync(真实数据)) fs.cpSync(真实数据, path.join(临时, '数据'), { recursive: true })
process.env.XM_DATA_ROOT = 临时

async function 跳过引导(窗) {
  return 窗.webContents.executeJavaScript(`(() => {
    const 按钮 = [...document.querySelectorAll('button')].find((项) => 项.textContent && 项.textContent.includes('跳过'))
    if (!按钮) return '没有引导'
    按钮.click()
    return '已跳过引导'
  })()`)
}

async function 截图(窗, 名称) {
  const 图 = await 窗.webContents.capturePage()
  const 路径 = path.join(输出, `${名称}.png`)
  fs.writeFileSync(路径, 图.toPNG())
  console.log('  截图 ' + 路径)
  return 路径
}

async function 点轨(窗, 名称) {
  return 窗.webContents.executeJavaScript(`(() => {
    const 按钮 = [...document.querySelectorAll('.v2轨按钮')].find((项) => 项.getAttribute('aria-label') === ${JSON.stringify(名称)})
    if (!按钮) return '未找到 ' + ${JSON.stringify(名称)}
    按钮.click()
    return '已点击 ' + ${JSON.stringify(名称)}
  })()`)
}

app.whenReady().then(async () => {
  try {
    const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
    注册IPC()

    const 窗 = new BrowserWindow({
      show: false,
      width: 1440,
      height: 900,
      webPreferences: {
        preload: path.join(根, 'dist-main', '主进程', 'preload.js'),
        offscreen: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    await 窗.loadFile(path.join(根, 'dist-renderer', 'index.html'))
    await 等(4500)
    console.log('[引导] ' + (await 跳过引导(窗)))
    await 窗.webContents.executeJavaScript(`(() => {
      window.localStorage.setItem('神识:外观', '深色')
      return true
    })()`)
    await 窗.reload()
    await 等(4000)
    await 跳过引导(窗)
    await 等(1200)

    console.log('\n[1] 默认进入对话页')
    const 默认 = await 窗.webContents.executeJavaScript(`(() => {
      const 轨 = document.querySelector('.v2功能轨')
      const 按钮 = [...document.querySelectorAll('.v2轨按钮')].map((项) => 项.getAttribute('aria-label'))
      const 侧栏 = document.querySelector('.侧栏')
      const 标题 = document.querySelector('.v2顶栏标题')
      const 选中 = document.querySelector('.v2轨按钮[data-选中="是"]')
      return {
        有功能轨: Boolean(轨),
        轨按钮数: 按钮.length,
        轨按钮: 按钮,
        有会话栏: Boolean(侧栏),
        顶栏标题: 标题 ? 标题.textContent : '',
        当前轨: 选中 ? 选中.getAttribute('aria-label') : '',
        界面标记: document.documentElement.dataset.界面 || '',
        外观标记: document.documentElement.dataset.外观 || ''
      }
    })()`)
    console.log('  ' + JSON.stringify(默认))
    断言('外壳已挂 data-界面=v2', 默认.界面标记 === 'v2', 默认.界面标记)
    断言('功能轨 10 个一级入口', 默认.轨按钮数 === 10, 默认.轨按钮.join(','))
    断言('默认停在对话页（会话栏可见）', 默认.有会话栏 && 默认.当前轨 === '对话', `${默认.当前轨}/${默认.顶栏标题}`)
    await 截图(窗, 'v2-01-对话-深色')

    console.log('\n[2] 点「概览」')
    console.log('  ' + (await 点轨(窗, '概览')))
    await 等(900)
    const 概览 = await 窗.webContents.executeJavaScript(`(() => {
      const 头图 = document.querySelector('.v2概览头图')
      const 头像 = document.querySelector('.v2头像盘')
      const 光环 = document.querySelector('.v2光环')
      const 卡 = document.querySelectorAll('.v2状态卡').length
      const 快捷 = document.querySelectorAll('.v2快捷卡').length
      const 侧栏 = document.querySelector('.侧栏')
      const 标题 = document.querySelector('.v2顶栏标题')
      const 选中 = document.querySelector('.v2轨按钮[data-选中="是"]')
      return {
        有头图: Boolean(头图),
        有头像: Boolean(头像),
        有光环: Boolean(光环),
        状态卡: 卡,
        快捷卡: 快捷,
        会话栏已隐藏: !侧栏,
        顶栏标题: 标题 ? 标题.textContent : '',
        当前轨: 选中 ? 选中.getAttribute('aria-label') : ''
      }
    })()`)
    console.log('  ' + JSON.stringify(概览))
    断言('概览页挂载（头像+光环）', 概览.有头图 && 概览.有头像 && 概览.有光环)
    断言('概览页 4 张状态卡 / 6 张快捷卡', 概览.状态卡 === 4 && 概览.快捷卡 === 6, `${概览.状态卡}/${概览.快捷卡}`)
    断言('进概览后会话栏收起、顶栏改标题', 概览.会话栏已隐藏 && 概览.顶栏标题 === '概览', 概览.顶栏标题)
    断言('功能轨高亮跟随当前页', 概览.当前轨 === '概览', 概览.当前轨)
    await 截图(窗, 'v2-02-概览-深色')

    console.log('\n[2b] 概览三列（批 2）')
    await 等(900)
    const 三列 = await 窗.webContents.executeJavaScript(`(() => {
      const 区 = document.querySelector('.v2三列')
      const 卡 = document.querySelectorAll('.v2列卡').length
      const 列 = 区 ? getComputedStyle(区).gridTemplateColumns.split(' ').length : 0
      const 列头 = [...document.querySelectorAll('.v2列卡 .v2列头 span')].map((项) => 项.textContent)
      const 行 = document.querySelectorAll('.v2行').length
      const 空 = [...document.querySelectorAll('.v2列卡 .v2列空')].map((项) => 项.textContent)
      const 摘要 = document.querySelector('.v2列摘要') ? document.querySelector('.v2列摘要').textContent : ''
      return {
        有区: Boolean(区),
        卡,
        列,
        列头,
        行,
        空,
        摘要,
        横向溢出: document.documentElement.scrollWidth - document.documentElement.clientWidth
      }
    })()`)
    console.log('  ' + JSON.stringify(三列))
    断言('概览三列已挂载', 三列.有区 && 三列.卡 === 3 && 三列.列 === 3, `卡 ${三列.卡} / 列 ${三列.列}`)
    断言('三列标题正确', 三列.列头.join('|') === '最近对话|最近改动|运行队列', 三列.列头.join('|'))
    断言(
      '三列都有数据或明确空态',
      三列.行 >= 1 || 三列.空.length >= 1,
      `行 ${三列.行} / 空 ${三列.空.length}${三列.摘要 ? ' / 摘要 ' + 三列.摘要 : ''}`
    )
    断言('三列不撑出横向滚动', 三列.横向溢出 <= 1, String(三列.横向溢出))
    await 截图(窗, 'v2-07-概览-三列-深色')

    console.log('\n[3] 切浅色')
    const 切浅 = await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.v2图标按钮')].find((项) => (项.getAttribute('aria-label') || '').includes('浅色'))
      if (!按钮) return '没找到切换按钮'
      按钮.click()
      return '已切换'
    })()`)
    console.log('  ' + 切浅)
    await 等(900)
    const 浅色 = await 窗.webContents.executeJavaScript(`(() => {
      const 根样式 = getComputedStyle(document.documentElement)
      return {
        外观: document.documentElement.dataset.外观 || '',
        底: 根样式.getPropertyValue('--v2-底').trim(),
        字: 根样式.getPropertyValue('--v2-字').trim()
      }
    })()`)
    console.log('  ' + JSON.stringify(浅色))
    断言('浅色令牌生效', 浅色.外观 === '浅色' && 浅色.底.startsWith('#') && 浅色.底 !== '#070b10', `${浅色.底}/${浅色.字}`)
    await 截图(窗, 'v2-03-概览-浅色')

    console.log('\n[4] 1024 与 900 窄屏')
    窗.setSize(1024, 820)
    await 等(900)
    const 窄1 = await 窗.webContents.executeJavaScript(`(() => {
      const 网格 = document.querySelector('.v2状态网格')
      const 列 = 网格 ? getComputedStyle(网格).gridTemplateColumns.split(' ').length : 0
      const 三 = document.querySelector('.v2三列')
      const 三列 = 三 ? getComputedStyle(三).gridTemplateColumns.split(' ').length : 0
      return { 网格列: 列, 三列, 宽: window.innerWidth, 溢出: document.documentElement.scrollWidth - document.documentElement.clientWidth }
    })()`)
    console.log('  ' + JSON.stringify(窄1))
    断言('1024 宽状态卡变 2 列', 窄1.网格列 === 2, String(窄1.网格列))
    断言('1024 宽概览三列变 2 列', 窄1.三列 === 2, String(窄1.三列))
    await 截图(窗, 'v2-04-概览-1024')

    窗.setSize(900, 780)
    await 等(900)
    const 窄2 = await 窗.webContents.executeJavaScript(`(() => {
      const 头图 = document.querySelector('.v2概览头图')
      const 轨 = document.querySelector('.v2功能轨')
      const 框 = 头图 ? 头图.getBoundingClientRect() : null
      const 按钮 = 头图 ? [...头图.querySelectorAll('.v2按钮')] : []
      const 按钮底 = 按钮.length ? Math.max(...按钮.map((项) => 项.getBoundingClientRect().bottom)) - (框 ? 框.top : 0) : 0
      const 三 = document.querySelector('.v2三列')
      return {
        宽: window.innerWidth,
        轨宽: 轨 ? Math.round(轨.getBoundingClientRect().width) : 0,
        头图网格列: 头图 ? getComputedStyle(头图).gridTemplateColumns.split(' ').length : 0,
        头图高: 框 ? Math.round(框.height) : 0,
        按钮底: Math.round(按钮底),
        三列: 三 ? getComputedStyle(三).gridTemplateColumns.split(' ').length : 0,
        横向溢出: document.documentElement.scrollWidth - document.documentElement.clientWidth
      }
    })()`)
    console.log('  ' + JSON.stringify(窄2))
    断言('900 宽无横向溢出', 窄2.横向溢出 <= 1, String(窄2.横向溢出))
    断言('900 宽头图改单列', 窄2.头图网格列 === 1, String(窄2.头图网格列))
    断言('900 宽概览三列收成单列', 窄2.三列 === 1, String(窄2.三列))
    断言('窄屏头图按钮没被裁切', 窄2.按钮底 > 0 && 窄2.头图高 >= 窄2.按钮底, `高 ${窄2.头图高} / 按钮底 ${窄2.按钮底}`)
    await 截图(窗, 'v2-05-概览-900')

    console.log('\n[5] 切炼神页与回对话')
    窗.setSize(1440, 900)
    await 等(700)
    console.log('  ' + (await 点轨(窗, '炼神')))
    await 等(900)
    const 炼神 = await 窗.webContents.executeJavaScript(`(() => {
      const 页 = document.querySelector('.v2页头标题')
      const 列表 = document.querySelector('.炼神列表') || document.querySelector('[class*="炼神"]')
      return { 页标题: 页 ? 页.textContent : '', 有列表: Boolean(列表) }
    })()`)
    console.log('  ' + JSON.stringify(炼神))
    断言('炼神页渲染悬赏列表', 炼神.页标题 === '炼神悬赏' && 炼神.有列表, 炼神.页标题)

    console.log('  ' + (await 点轨(窗, '对话')))
    await 等(900)
    const 回对话 = await 窗.webContents.executeJavaScript(`(() => {
      const 侧栏 = document.querySelector('.侧栏')
      const 标题 = document.querySelector('.v2顶栏标题')
      return { 会话栏回来了: Boolean(侧栏), 顶栏标题: 标题 ? 标题.textContent : '' }
    })()`)
    console.log('  ' + JSON.stringify(回对话))
    断言('切回对话页会话栏恢复', 回对话.会话栏回来了)
    await 截图(窗, 'v2-06-对话-浅色')
  } catch (错误) {
    console.log('[异常] ' + (错误 && 错误.stack ? 错误.stack : 错误))
    断言('脚本未抛异常', false, String(错误 && 错误.message))
  } finally {
    const 失败 = 结果.filter((项) => !项.通过).length
    console.log(`\n通过 ${结果.length - 失败}，失败 ${失败}`)
    app.exit(失败 ? 1 : 0)
  }
})

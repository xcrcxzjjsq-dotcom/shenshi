const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 临时 = path.join(os.tmpdir(), 'xiaom-probe-data')
const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))

if (fs.existsSync(临时)) fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(临时, { recursive: true })
process.env.XM_DATA_ROOT = 临时

app.whenReady().then(async () => {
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
  await 窗.webContents.executeJavaScript(`(() => {
    const 按钮 = [...document.querySelectorAll('button')].find((项) => 项.textContent && 项.textContent.includes('跳过'))
    if (按钮) 按钮.click()
    return 'ok'
  })()`)
  await 等(800)
  await 窗.webContents.executeJavaScript(`(() => {
    const 按钮 = [...document.querySelectorAll('.v2轨按钮')].find((项) => 项.getAttribute('aria-label') === '插件')
    if (按钮) 按钮.click()
    return 'ok'
  })()`)
  await 等(900)

  const 结果 = await 窗.webContents.executeJavaScript(`(() => {
    const 采 = (选择器) => {
      const 元素 = document.querySelector(选择器)
      if (!元素) return { 选择器, 无: true }
      const 样式 = getComputedStyle(元素)
      return {
        选择器,
        类: 元素.className,
        背景: 样式.backgroundColor,
        背景图: 样式.backgroundImage,
        色: 样式.color,
        边框: 样式.borderColor,
        主色: 样式.getPropertyValue('--主色').trim(),
        主色浅: 样式.getPropertyValue('--主色浅').trim()
      }
    }
    const 结果 = ['.开关', '.开关.开', '.插件分区条', '.插件分区条 [data-选中="是"]', '.插件分区条 .选中', '.v2轨按钮[data-选中="是"]', '.v2概览头图', '.xm设置侧栏', '.xm导航.选中']
    const 输出 = 结果.map(采)
    const 根样式 = getComputedStyle(document.documentElement)
    输出.push({ 选择器: ':根', 主色: 根样式.getPropertyValue('--主色').trim(), 皮肤: document.documentElement.dataset.皮肤 })
    const 面板 = document.querySelector('.v2面板嵌')
    if (面板) 输出.push({ 选择器: '.v2面板嵌', 类: 面板.className, 子: [...面板.children].map((项) => 项.className) })
    return 输出
  })()`)

  console.log(JSON.stringify(结果, null, 2))
  app.quit()
})

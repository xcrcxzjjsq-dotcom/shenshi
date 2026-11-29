const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 临时 = path.join(os.tmpdir(), 'xiaom-probe-data3')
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
  await 窗.webContents.executeJavaScript(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent&&x.textContent.includes('跳过')); if(b)b.click(); return 1 })()`)
  await 等(800)
  await 窗.webContents.executeJavaScript(`(() => {
    const 按钮 = [...document.querySelectorAll('.v2轨按钮')]
    console.log(按钮.map((项) => 项.getAttribute('aria-label')).join('|'))
    const 设置 = 按钮.find((项) => (项.getAttribute('aria-label') || '').includes('设置'))
    if (设置) 设置.click()
    return 1
  })()`)
  await 等(1500)

  const 结果 = await 窗.webContents.executeJavaScript(`(() => {
    const 元素们 = [...document.querySelectorAll('[class*="xm"]')].slice(0, 40)
    return 元素们.map((项) => ({ 标签: 项.tagName, 类: 项.className, 文本: (项.textContent || '').slice(0, 12), 背景: getComputedStyle(项).backgroundColor, 边框: getComputedStyle(项).borderTopWidth + ' ' + getComputedStyle(项).borderTopColor, 阴影: getComputedStyle(项).boxShadow }))
  })()`)
  console.log(JSON.stringify(结果, null, 1))
  app.quit()
})

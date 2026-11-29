/** 调试：两次点击停靠入口时，localStorage 与段数的实际变化 */
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 临时 = path.join(os.tmpdir(), 'xiaom-ui4-data-debug')
const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))

if (fs.existsSync(临时)) fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(临时, { recursive: true })
const 真实数据 = path.join(process.env.APPDATA || '', 'xiaom-desktop', '数据')
if (fs.existsSync(真实数据)) fs.cpSync(真实数据, path.join(临时, '数据'), { recursive: true })
process.env.XM_DATA_ROOT = 临时

app.whenReady().then(async () => {
  const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
  注册IPC()
  const 窗 = new BrowserWindow({
    show: false,
    width: 1440,
    height: 900,
    webPreferences: {
      preload: path.join(根, 'dist-main', '主进程', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: true
    }
  })
  await 窗.loadFile(path.join(根, 'dist-renderer', 'index.html'))
  await 等(4000)
  await 窗.webContents.executeJavaScript(`(() => {
    const 按钮 = [...document.querySelectorAll('button')].find((项) => 项.textContent && 项.textContent.includes('跳过'))
    if (按钮) 按钮.click()
    return true
  })()`)
  await 等(800)

  const 探 = async (标签) => {
    const 结果 = await 窗.webContents.executeJavaScript(`(() => ({
      存储: window.localStorage.getItem('神识:停靠面板'),
      段: [...document.querySelectorAll('.停靠段')].map((项) => 项.getAttribute('aria-label')),
      按钮: [...document.querySelectorAll('.停靠入口按钮')].map((项) => 项.textContent + '/' + 项.getAttribute('aria-pressed'))
    }))()`)
    console.log('[' + 标签 + '] ' + JSON.stringify(结果))
  }

  await 探('初始')
  await 窗.webContents.executeJavaScript(`(() => {
    [...document.querySelectorAll('.停靠入口按钮')].find((项) => 项.textContent.includes('运行树')).click()
    return true
  })()`)
  await 等(1000)
  await 探('点运行树')

  await 窗.webContents.executeJavaScript(`(() => {
    [...document.querySelectorAll('.停靠入口按钮')].find((项) => 项.textContent.includes('改动')).click()
    return true
  })()`)
  await 等(1000)
  await 探('点改动')
  app.exit(0)
})

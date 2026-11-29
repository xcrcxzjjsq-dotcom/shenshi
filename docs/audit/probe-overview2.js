const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 临时 = path.join(os.tmpdir(), 'xiaom-probe-data4')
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
  await 窗.webContents.executeJavaScript(`(() => { const b=[...document.querySelectorAll('.v2轨按钮')].find(x=>x.getAttribute('aria-label')==='概览'); if(b)b.click(); return 1 })()`)
  await 等(1200)
  await 窗.webContents.executeJavaScript(`(() => { const b=[...document.querySelectorAll(".v2图标按钮")].find(x=>(x.getAttribute("aria-label")||"").includes("切换")); if(b)b.click(); return 1 })()`)
  await 等(900)

  const 结果 = await 窗.webContents.executeJavaScript(`(() => {
    const 采 = (选择器) => {
      const 元素 = document.querySelector(选择器)
      if (!元素) return { 选择器, 无: true }
      const 样式 = getComputedStyle(元素)
      return { 选择器, 类: 元素.className, 背景: 样式.backgroundColor, 背景图: 样式.backgroundImage, 边框: 样式.borderTopWidth + ' ' + 样式.borderTopColor, 圆角: 样式.borderRadius, 色: 样式.color, 字号: 样式.fontSize }
    }
    return ['.v2概览头图', '.v2头像盘', '.v2头像字', '.v2概览动作 .v2按钮', '.v2概览动作 .v2按钮[data-主="是"]', '.v2状态卡', '.v2快捷卡'].map(采)
  })()`)
  console.log(JSON.stringify(结果, null, 1))
  app.quit()
})

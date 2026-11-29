const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 临时 = path.join(os.tmpdir(), 'xiaom-probe-data2')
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
  await 窗.webContents.executeJavaScript(`(() => { const b=[...document.querySelectorAll('.v2轨按钮')].find(x=>x.getAttribute('aria-label')==='设置中心'); if(b)b.click(); return 1 })()`)
  await 等(1200)

  const 结果 = await 窗.webContents.executeJavaScript(`(() => {
    const 采 = (选择器) => {
      const 元素 = document.querySelector(选择器)
      if (!元素) return { 选择器, 无: true }
      const 样式 = getComputedStyle(元素)
      return { 选择器, 类: 元素.className, 背景: 样式.backgroundColor, 边框: 样式.border, 圆角: 样式.borderRadius, 阴影: 样式.boxShadow, 轮廓: 样式.outline, 色: 样式.color }
    }
    const 输出 = ['.xm设置面板', '.xm设置侧栏', '.xm设置主区', '.xm导航.选中', '.xm页头已存'].map(采)
    const 标记 = [...document.querySelectorAll('.xm设置主区 *')].filter((项) => 项.textContent && 项.textContent.trim() === '本地模型')
    for (const 项 of 标记) 输出.push({ 选择器: '本地模型标记', 类: 项.className, 背景: getComputedStyle(项).backgroundColor, 色: getComputedStyle(项).color, 边框: getComputedStyle(项).border })
    return 输出
  })()`)
  console.log(JSON.stringify(结果, null, 2))
  app.quit()
})

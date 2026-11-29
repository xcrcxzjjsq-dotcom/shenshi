const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 临时 = path.join(os.tmpdir(), 'xiaom-probe-data6')
const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
if (fs.existsSync(临时)) fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(临时, { recursive: true })
process.env.XM_DATA_ROOT = 临时

app.whenReady().then(async () => {
  const 窗 = new BrowserWindow({
    show: false, width: 1440, height: 900,
    webPreferences: { preload: path.join(根, 'dist-main', '主进程', 'preload.js'), offscreen: true, contextIsolation: true, nodeIntegration: false }
  })
  await 窗.loadFile(path.join(根, 'dist-renderer', 'index.html'))
  await 等(4500)
  await 窗.webContents.executeJavaScript(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent&&x.textContent.includes('跳过')); if(b)b.click(); return 1 })()`)
  await 等(800)
  await 窗.webContents.executeJavaScript(`(() => { const b=[...document.querySelectorAll('.v2轨按钮')].find(x=>x.getAttribute('aria-label')==='技能'); if(b)b.click(); return 1 })()`)
  await 等(1200)
  const 结果 = await 窗.webContents.executeJavaScript(`(() => {
    const 标 = [...document.querySelectorAll('*')].find(x => x.children.length === 0 && x.textContent.trim() === '本地技能')
    const 链 = []
    let 节点 = 标
    while (节点 && 链.length < 6) { 链.push({ 标签: 节点.tagName, 类: 节点.className && 节点.className.toString(), 背景: getComputedStyle(节点).backgroundColor, 圆角: getComputedStyle(节点).borderRadius, 内边: getComputedStyle(节点).padding }) ; 节点 = 节点.parentElement }
    const 嵌 = document.querySelector('.v2面板嵌')
    return { 链, 嵌子: 嵌 ? [...嵌.children].map(x => x.className.toString() + ' | ' + getComputedStyle(x).backgroundColor + ' | ' + getComputedStyle(x).borderRadius) : null }
  })()`)
  console.log(JSON.stringify(结果, null, 1))
  app.quit()
})

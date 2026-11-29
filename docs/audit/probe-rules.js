const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 临时 = path.join(os.tmpdir(), 'xiaom-probe-data5')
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
  await 等(600)
  await 窗.webContents.executeJavaScript(`(() => { if (document.documentElement.dataset.外观 === '浅色') return 1; const b=[...document.querySelectorAll('.v2图标按钮')].find(x=>(x.getAttribute('aria-label')||'').includes('切换')); if(b)b.click(); return 1 })()`)
  await 等(900)

  const 结果 = await 窗.webContents.executeJavaScript(`(() => {
    const 元素 = document.querySelector('.v2头像盘')
    const 命中 = []
    for (const 表 of document.styleSheets) {
      let 规则们 = []
      try { 规则们 = 表.cssRules || [] } catch (错误) { continue }
      for (const 规则 of 规则们) {
        if (!规则.selectorText) continue
        if (!规则.selectorText.includes('v2头像盘') && !规则.selectorText.includes('v2按钮')) continue
        try {
          if (元素.matches(规则.selectorText)) 命中.push({ 选择器: 规则.selectorText, 背景: 规则.style && 规则.style.background, 边框: 规则.style && 规则.style.border, 表: 表.href ? 表.href.split('/').pop() : 'inline#' + [...document.styleSheets].indexOf(表) })
        } catch (错误) {}
      }
    }
    return { 皮肤: document.documentElement.dataset.皮肤, 外观: document.documentElement.dataset.外观, 命中: 命中.slice(-12) }
  })()`)
  console.log(JSON.stringify(结果, null, 1))
  app.quit()
})

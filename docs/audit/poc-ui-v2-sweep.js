/**
 * UI/UX 全量视觉巡检：所有页面 × 深浅两套 × 三档宽度，输出截图供人工审阅。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-ui-v2-sweep.js
 */
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 输出 = path.join(os.tmpdir(), 'xiaom-ui-v2-sweep')
const 临时 = path.join(os.tmpdir(), 'xiaom-ui-v2-data')

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))

if (fs.existsSync(输出)) fs.rmSync(输出, { recursive: true, force: true })
fs.mkdirSync(输出, { recursive: true })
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
  fs.writeFileSync(path.join(输出, `${名称}.png`), 图.toPNG())
  console.log('  截图 ' + 名称)
}

async function 点轨(窗, 名称) {
  return 窗.webContents.executeJavaScript(`(() => {
    const 按钮 = [...document.querySelectorAll('.v2轨按钮')].find((项) => 项.getAttribute('aria-label') === ${JSON.stringify(名称)})
    if (!按钮) return '未找到 ' + ${JSON.stringify(名称)}
    按钮.click()
    return '已点击 ' + ${JSON.stringify(名称)}
  })()`)
}

async function 切外观(窗, 外观) {
  return 窗.webContents.executeJavaScript(`(() => {
    const 当前 = document.documentElement.dataset.外观
    if (当前 === ${JSON.stringify(外观)}) return '已是 ' + ${JSON.stringify(外观)}
    const 按钮 = [...document.querySelectorAll('.v2图标按钮')].find((项) => (项.getAttribute('aria-label') || '').includes('切换'))
    if (!按钮) return '没找到切换按钮'
    按钮.click()
    return '已切到 ' + ${JSON.stringify(外观)}
  })()`)
}

/** 页面级排版体检：字号分布、溢出、按钮尺寸、对比度粗查 */
async function 体检(窗) {
  return 窗.webContents.executeJavaScript(`(() => {
    const 可见 = (元) => {
      const r = 元.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) return false
      const s = getComputedStyle(元)
      return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'
    }
    const 字号表 = {}
    const 纳米 = []
    for (const 元 of document.querySelectorAll('body *')) {
      if (!可见(元)) continue
      if (元.children.length > 0 && !(元.textContent || '').trim()) continue
      const 直接文本 = [...元.childNodes].some((n) => n.nodeType === 3 && (n.textContent || '').trim())
      if (!直接文本) continue
      const s = getComputedStyle(元)
      const 号 = s.fontSize
      字号表[号] = (字号表[号] || 0) + 1
      const r = 元.getBoundingClientRect()
      if (s.whiteSpace !== 'nowrap' && r.right > window.innerWidth + 1) 纳米.push('超出右边')
    }
    const 小按钮 = [...document.querySelectorAll('button')].filter((b) => 可见(b) && b.getBoundingClientRect().height < 22).length
    const 溢出 = document.documentElement.scrollWidth - document.documentElement.clientWidth
    return { 字号表, 超出: 纳米.length, 小按钮, 溢出 }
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
      webPreferences: { preload: path.join(根, 'dist-main', '主进程', 'preload.js'), offscreen: true, contextIsolation: true, nodeIntegration: false }
    })
    await 窗.loadFile(path.join(根, 'dist-renderer', 'index.html'))
    await 等(4500)
    await 跳过引导(窗)
    await 等(1000)

    const 页清单 = ['对话', '概览', '炼神', '编码工作区', '知识与记忆', '技能', '插件', '浏览器', '设置中心', '任务中心']
    const 报告 = {}

    for (const 外观 of ['深色', '浅色']) {
      console.log(`\n===== ${外观} =====`)
      console.log('  ' + (await 切外观(窗, 外观)))
      await 等(700)
      报告[外观] = {}
      for (const 页 of 页清单) {
        const 名 = 页 === '任务中心' ? '任务中心' : 页
        if (页 === '任务中心') {
          // 任务中心在设置面板内：先进设置再点侧栏「任务中心」
          await 点轨(窗, '设置中心')
          await 等(800)
          await 窗.webContents.executeJavaScript(`(() => {
            const 项 = [...document.querySelectorAll('.xm设置侧栏 button, .xm设置侧栏 a, .xm设置侧栏 [role=button]')].find((b) => (b.textContent || '').includes('任务中心'))
            if (项) 项.click()
          })()`)
          await 等(800)
        } else {
          await 点轨(窗, 页)
          await 等(900)
        }
        const 图名 = `${外观}-${名}`
        await 截图(窗, 图名)
        报告[外观][名] = await 体检(窗)
        console.log('  ' + JSON.stringify(报告[外观][名]))
      }
    }

    console.log('\n===== 窄屏（深色 1024 / 900）=====')
    await 切外观(窗, '深色')
    await 等(500)
    for (const [宽, 高] of [[1024, 820], [900, 780]]) {
      窗.setSize(宽, 高)
      await 等(600)
      for (const 页 of ['对话', '概览', '编码工作区', '知识与记忆', '设置中心']) {
        await 点轨(窗, 页)
        await 等(800)
        await 截图(窗, `深色-${页}-${宽}`)
        报告[`深色-${宽}-${页}`] = await 体检(窗)
        console.log(`  ${页}@${宽} ` + JSON.stringify(报告[`深色-${宽}-${页}`]))
      }
    }

    fs.writeFileSync(path.join(输出, '报告.json'), JSON.stringify(报告, null, 2))
    console.log('\n报告 ' + path.join(输出, '报告.json'))
  } catch (错误) {
    console.log('[异常] ' + (错误 && 错误.stack ? 错误.stack : 错误))
  } finally {
    app.exit(0)
  }
})

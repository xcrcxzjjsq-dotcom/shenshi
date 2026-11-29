/**
 * 阶段 4 遗留 A1/A2 界面验收：仓库图停靠面板（离屏真实渲染 + 真实 IPC）。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-4-repotree-ui.js
 */
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 输出 = path.join(os.tmpdir(), 'xiaom-ui4-shots')
const 临时 = path.join(os.tmpdir(), 'xiaom-ui4-repotree')
const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))

let 通过 = 0
let 失败 = 0
const 断言 = (名, 条件, 详情) => {
  if (条件) {
    通过 += 1
    console.log('[PASS] ' + 名)
  } else {
    失败 += 1
    console.log('[FAIL] ' + 名 + (详情 ? ' — ' + 详情 : ''))
  }
}

if (!fs.existsSync(输出)) fs.mkdirSync(输出, { recursive: true })
if (fs.existsSync(临时)) fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(临时, { recursive: true })
const 真实数据 = path.join(process.env.APPDATA || '', 'xiaom-desktop', '数据')
if (fs.existsSync(真实数据)) fs.cpSync(真实数据, path.join(临时, '数据'), { recursive: true })
process.env.XM_DATA_ROOT = 临时

app.whenReady().then(async () => {
  try {
    const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
    注册IPC()

    // 真实数据里可能没设编码工作区；这里把它指向源码根，索引才有内容
    const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
    设置仓库.保存设置({ 编码工作区目录: 根 })
    console.log('[工作区] ' + 设置仓库.读取设置().编码工作区目录)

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
      return true
    })()`)
    await 窗.webContents.executeJavaScript(`(() => {
      window.localStorage.removeItem('神识:停靠面板')
      window.localStorage.setItem('神识:停靠宽', '380')
      return true
    })()`)
    await 窗.reload()
    await 等(4000)
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => 项.textContent && 项.textContent.includes('跳过'))
      if (按钮) 按钮.click()
      return true
    })()`)
    await 等(900)

    const 入口 = await 窗.webContents.executeJavaScript(`(() => [...document.querySelectorAll('.停靠入口按钮')].map((项) => 项.textContent))()`)
    console.log('[入口] ' + JSON.stringify(入口))
    断言('停靠入口里有仓库图', 入口.includes('仓库图'))

    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.停靠入口按钮')].find((项) => 项.textContent.includes('仓库图'))
      if (按钮) 按钮.click()
      return Boolean(按钮)
    })()`)

    let 就绪 = false
    for (let i = 0; i < 40; i += 1) {
      await 等(500)
      const 状态 = await 窗.webContents.executeJavaScript(`(() => ({
        有面板: Boolean(document.querySelector('.仓库图')),
        有空态: (document.querySelector('.仓库图空态') || {}).textContent || ''
      }))()`)
      if (状态.有面板 || (状态.有空态 && !状态.有空态.includes('正在建立'))) {
        就绪 = true
        if (!状态.有面板) console.log('[空态] ' + 状态.有空态.slice(0, 120))
        break
      }
    }
    断言('仓库图索引在 20 秒内就绪', 就绪)

    const 概览 = await 窗.webContents.executeJavaScript(`(() => {
      const 面板 = document.querySelector('.仓库图')
      const 摘要 = document.querySelector('.仓库图摘要')
      const 符号 = [...document.querySelectorAll('.仓库图符号')]
      const 文件 = [...document.querySelectorAll('.仓库图文件')]
      const 标题 = document.querySelector('.停靠标题')
      return {
        面板标题: 标题 ? 标题.textContent : '',
        摘要文本: 摘要 ? 摘要.textContent : '',
        文件数: 文件.length,
        符号数: 符号.length,
        前三个符号: 符号.slice(0, 3).map((项) => 项.textContent),
        有面板: Boolean(面板)
      }
    })()`)
    console.log('[仓库图] ' + JSON.stringify(概览))
    断言('面板标题是仓库图', 概览.面板标题.includes('仓库图'))
    断言('摘要给出文件数/符号数/耗时', /个文件/.test(概览.摘要文本) && /个符号/.test(概览.摘要文本) && /ms/.test(概览.摘要文本))
    断言('渲染出文件卡片', 概览.文件数 >= 3, `${概览.文件数}`)
    断言('渲染出可点符号', 概览.符号数 >= 20, `${概览.符号数}`)

    // 点第一个符号查引用
    await 窗.webContents.executeJavaScript(`(() => {
      const 符号 = document.querySelector('.仓库图符号')
      if (符号) 符号.click()
      return Boolean(符号)
    })()`)
    await 等(1500)
    const 引用 = await 窗.webContents.executeJavaScript(`(() => {
      const 块 = document.querySelector('.仓库图引用')
      return { 有引用块: Boolean(块), 文本: 块 ? 块.textContent.slice(0, 200) : '' }
    })()`)
    console.log('[引用块] ' + JSON.stringify(引用))
    断言('点符号后出现引用结果', 引用.有引用块)
    断言('引用结果给中文说明', 引用.文本.includes('定义在') || 引用.文本.includes('没有名为'))

    // 过滤
    await 窗.webContents.executeJavaScript(`(() => {
      const 输入 = document.querySelector('.仓库图搜索')
      if (!输入) return false
      const 设值 = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      设值.call(输入, '代理循环')
      输入.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`)
    await 等(700)
    const 过滤 = await 窗.webContents.executeJavaScript(`(() => {
      const 文件 = [...document.querySelectorAll('.仓库图文件名')].map((项) => 项.textContent)
      return { 数量: 文件.length, 前两个: 文件.slice(0, 2) }
    })()`)
    console.log('[过滤] ' + JSON.stringify(过滤))
    断言('过滤后只留下匹配文件', 过滤.数量 >= 1 && 过滤.数量 <= 6, `${过滤.数量}`)
    断言('过滤命中文件名含关键词', 过滤.前两个.join('').includes('代理循环'), JSON.stringify(过滤.前两个))

    const 图 = await 窗.webContents.capturePage()
    const 路径 = path.join(输出, '仓库图.png')
    fs.writeFileSync(路径, 图.toPNG())
    console.log('截图：' + 路径)
    console.log(`\n合计 ${通过 + 失败} 项，通过 ${通过}，失败 ${失败}`)
    try {
      fs.rmSync(临时, { recursive: true, force: true })
    } catch {}
    app.exit(失败 === 0 ? 0 : 1)
  } catch (错误) {
    console.log('[FATAL] ' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    console.log(`\n合计 ${通过 + 失败} 项，通过 ${通过}，失败 ${失败}`)
    app.exit(2)
  }
})

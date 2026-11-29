/**
 * UI/UX 重构批 3 验收：六处覆盖层改页面容器 + 侧栏重复入口清理。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-ui-v2-batch3.js
 */
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 输出 = path.join(os.tmpdir(), 'xiaom-ui-v2-b3-shots')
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
}

async function 点轨(窗, 名称) {
  return 窗.webContents.executeJavaScript(`(() => {
    const 按钮 = [...document.querySelectorAll('.v2轨按钮')].find((项) => 项.getAttribute('aria-label') === ${JSON.stringify(名称)})
    if (!按钮) return '未找到 ' + ${JSON.stringify(名称)}
    按钮.click()
    return '已点击 ' + ${JSON.stringify(名称)}
  })()`)
}

/** 读一个面板页的通用形态 */
async function 读面板(窗) {
  return 窗.webContents.executeJavaScript(`(() => {
    const 嵌 = document.querySelector('.v2面板嵌')
    const 遮罩 = 嵌 ? 嵌.querySelector('.遮罩') : null
    const 弹窗 = 嵌 ? 嵌.querySelector('.遮罩 > .弹窗') : null
    const 浮层 = 嵌 ? 嵌.querySelector('.浏览器面板, .编码工作区面板') : null
    const 体 = 弹窗 || 浮层
    const 框 = 体 ? 体.getBoundingClientRect() : null
    const 嵌框 = 嵌 ? 嵌.getBoundingClientRect() : null
    const 样式 = 弹窗 ? getComputedStyle(弹窗) : 浮层 ? getComputedStyle(浮层) : null
    return {
      有嵌: Boolean(嵌),
      面板名: 嵌 ? 嵌.getAttribute('data-面板') : '',
      有弹窗: Boolean(弹窗),
      有浮层: Boolean(浮层),
      主体位置: 样式 ? 样式.position : '',
      主体宽: 框 ? Math.round(框.width) : 0,
      主体高: 框 ? Math.round(框.height) : 0,
      内容宽: 嵌框 ? Math.round(嵌框.width) : 0,
      内容高: 嵌框 ? Math.round(嵌框.height) : 0,
      页面高: Math.round(window.innerHeight),
      顶栏: document.querySelector('.v2顶栏标题') ? document.querySelector('.v2顶栏标题').textContent : '',
      有会话栏: Boolean(document.querySelector('.侧栏')),
      遮罩固定: 遮罩 ? getComputedStyle(遮罩).position : '',
      溢出: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      全屏残留: document.querySelectorAll('.应用').length
    }
  })()`)
}

const 六页 = [
  ['编码工作区', '编码', false],
  ['知识与记忆', '知识', true],
  ['技能', '技能', true],
  ['插件', '插件', true],
  ['浏览器', '浏览器', false]
]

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
    await 跳过引导(窗)
    await 窗.webContents.executeJavaScript(`window.localStorage.setItem('神识:外观', '深色')`)
    await 窗.reload()
    await 等(4000)
    await 跳过引导(窗)
    await 等(1200)

    for (const [轨名, 页名, 弹窗型] of 六页) {
      console.log(`\n[面板页] ${页名}`)
      console.log('  ' + (await 点轨(窗, 轨名)))
      await 等(1200)
      const 读 = await 读面板(窗)
      console.log('  ' + JSON.stringify(读))
      断言(
        `${页名}页：面板已进入内容区`,
        读.有嵌 && 读.面板名 === 页名 && 读.有会话栏 === false,
        `嵌 ${读.有嵌} / 名 ${读.面板名}`
      )
      断言(
        `${页名}页：不再 fixed 覆盖层`,
        读.有嵌 && (弹窗型 ? 读.有弹窗 && 读.主体位置 === 'static' : 读.有浮层 && 读.主体位置 === 'static') && 读.遮罩固定 !== 'fixed',
        `pos ${读.主体位置} / 遮罩 ${读.遮罩固定}`
      )
      断言(
        `${页名}页：铺满内容区（不是 88vh 小弹窗）`,
        读.主体高 >= 读.内容高 - 26 && 读.主体宽 >= 读.内容宽 - 30,
        `体 ${读.主体宽}×${读.主体高} / 内容区 ${读.内容宽}×${读.内容高}`
      )
      断言(`${页名}页：无横向溢出`, 读.溢出 <= 1, String(读.溢出))
      断言(`${页名}页：没有旧外壳残留`, 读.全屏残留 === 0, String(读.全屏残留))
      await 截图(窗, `v2b3-${页名}`)
      if (页名 === '编码') {
        const 按钮 = await 窗.webContents.executeJavaScript(`(() => {
          const b = document.querySelector('.编码主按钮')
          if (!b) return null
          const s = getComputedStyle(b)
          return {
            bg: s.backgroundColor,
            color: s.color,
            主色: getComputedStyle(document.documentElement).getPropertyValue('--主色').trim(),
            面: getComputedStyle(document.documentElement).getPropertyValue('--面').trim(),
            文字: b.textContent,
            禁用: b.disabled
          }
        })()`)
        console.log('  编码主按钮 ' + JSON.stringify(按钮))
        断言(
          '编码页主按钮文字可见（不是白底白字）',
          Boolean(按钮) && 按钮.color !== 'rgb(255, 255, 255)',
          `bg ${按钮 && 按钮.bg} / color ${按钮 && 按钮.color}`
        )
      }
    }

    console.log('\n[设置中心]')
    console.log('  ' + (await 点轨(窗, '设置中心')))
    await 等(1400)
    const 设置读 = await 窗.webContents.executeJavaScript(`(() => {
      const 面板 = document.querySelector('.xm设置面板.内嵌') || document.querySelector('.xm设置面板')
      const 框 = 面板 ? 面板.getBoundingClientRect() : null
      return {
        有面板: Boolean(面板),
        宽: 框 ? Math.round(框.width) : 0,
        高: 框 ? Math.round(框.height) : 0,
        顶栏: document.querySelector('.v2顶栏标题') ? document.querySelector('.v2顶栏标题').textContent : '',
        有会话栏: Boolean(document.querySelector('.侧栏')),
        溢出: document.documentElement.scrollWidth - document.documentElement.clientWidth
      }
    })()`)
    console.log('  ' + JSON.stringify(设置读))
    断言('设置页：面板挂载且铺满', 设置读.有面板 && 设置读.高 > 500, `${设置读.宽}×${设置读.高}`)
    断言('设置页：顶栏标题与收侧栏', 设置读.顶栏 === '设置中心' && 设置读.有会话栏 === false, 设置读.顶栏)
    await 截图(窗, 'v2b3-设置中心')

    console.log('\n[关闭回对话]')
    console.log('  ' + (await 点轨(窗, '技能')))
    await 等(1000)
    const 关闭结果 = await 窗.webContents.executeJavaScript(`(() => {
      const 嵌 = document.querySelector('.v2面板嵌')
      const 按钮 = 嵌 ? [...嵌.querySelectorAll('.弹窗头 button, .技能库头 button')].find((项) => (项.title || 项.getAttribute('aria-label') || '').includes('关闭')) : null
      if (!按钮) return '没找到关闭按钮'
      按钮.click()
      return '已点关闭'
    })()`)
    console.log('  ' + 关闭结果)
    await 等(900)
    const 回对话 = await 窗.webContents.executeJavaScript(`(() => ({
      有会话栏: Boolean(document.querySelector('.侧栏')),
      有嵌: Boolean(document.querySelector('.v2面板嵌')),
      顶栏: document.querySelector('.v2顶栏标题') ? document.querySelector('.v2顶栏标题').textContent : ''
    }))()`)
    console.log('  ' + JSON.stringify(回对话))
    断言('面板内关闭按钮回到对话页', 回对话.有会话栏 && 回对话.有嵌 === false, 回对话.顶栏)

    console.log('\n[侧栏入口清理]')
    const 侧栏 = await 窗.webContents.executeJavaScript(`(() => {
      const 资源 = [...document.querySelectorAll('.侧栏资源项')].map((项) => 项.textContent.replace(/\\s+/g, ''))
      const 标题 = document.querySelector('.侧栏区标题 span') ? document.querySelector('.侧栏区标题 span').textContent : ''
      return { 数量: 资源.length, 资源, 标题 }
    })()`)
    console.log('  ' + JSON.stringify(侧栏))
    断言('侧栏重复入口已删（只留专家/个性）', 侧栏.数量 === 2, `${侧栏.数量}：${侧栏.资源.join('/')}`)
    // 批 4-2 起：侧栏底不再有「个性与专家」区块标题和说明，只剩两个轻入口
    断言('侧栏区块标题已移除（批 4-2 轻入口）', 侧栏.标题 === '', 侧栏.标题)

    console.log('\n[窄屏]')
    窗.setSize(900, 780)
    await 等(700)
    console.log('  ' + (await 点轨(窗, '知识与记忆')))
    await 等(900)
    const 窄 = await 读面板(窗)
    console.log('  ' + JSON.stringify(窄))
    断言('900 宽知识页无横向溢出', 窄.溢出 <= 1, String(窄.溢出))
    断言('900 宽知识页仍铺满', 窄.主体高 > 300 && 窄.有弹窗, `${窄.主体宽}×${窄.主体高}`)
    await 截图(窗, 'v2b3-知识-900')
    console.log('\n[浅色]')
    窗.setSize(1440, 900)
    await 等(700)
    const 切浅 = await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.v2图标按钮')].find((项) => (项.getAttribute('aria-label') || '').includes('浅色'))
      if (!按钮) return '没找到切换按钮'
      按钮.click()
      return '已切浅色'
    })()`)
    console.log('  ' + 切浅)
    await 等(900)
    断言('顶栏切换后外观标记=浅色', await 窗.webContents.executeJavaScript(`document.documentElement.dataset.外观`) === '浅色')
    console.log('  ' + (await 点轨(窗, '编码工作区')))
    await 等(900)
    const 浅色面板 = await 窗.webContents.executeJavaScript(`(() => {
      const 面 = document.querySelector('.编码工作区面板')
      if (!面) return null
      const 色 = getComputedStyle(面).backgroundColor
      const 数 = 色.match(/\\d+/g)
      const 亮 = 数 ? (Number(数[0]) * 299 + Number(数[1]) * 587 + Number(数[2]) * 114) / 1000 : 0
      return { 色, 亮: Math.round(亮), 主题: document.documentElement.dataset.主题 }
    })()`)
    console.log('  ' + JSON.stringify(浅色面板))
    断言('浅色下旧面板跟随变浅', Boolean(浅色面板) && 浅色面板.亮 > 150 && 浅色面板.主题 === '浅色', `${浅色面板 && 浅色面板.色}`)
    const 浅色按钮 = await 窗.webContents.executeJavaScript(`(() => {
      const b = document.querySelector('.编码主按钮')
      if (!b) return null
      const s = getComputedStyle(b)
      return { bg: s.backgroundColor, color: s.color }
    })()`)
    console.log('  ' + JSON.stringify(浅色按钮))
    断言('浅色下编码主按钮仍是白字黑底（可读）', Boolean(浅色按钮) && 浅色按钮.color === 'rgb(255, 255, 255)', `${浅色按钮 && 浅色按钮.bg}/${浅色按钮 && 浅色按钮.color}`)
    await 截图(窗, 'v2b3-编码-浅色')
  } catch (错误) {
    console.log('[异常] ' + (错误 && 错误.stack ? 错误.stack : 错误))
    断言('脚本未抛异常', false, String(错误 && 错误.message))
  } finally {
    const 失败 = 结果.filter((项) => !项.通过).length
    console.log(`\n通过 ${结果.length - 失败}，失败 ${失败}`)
    app.exit(失败 ? 1 : 0)
  }
})

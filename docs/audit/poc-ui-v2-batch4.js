/**
 * UI/UX 重构批 4 验收：令牌映射 / 字号归一 / 去蓝 / 对话页重做 / 页面细节收口。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-ui-v2-batch4.js
 */
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 输出 = path.join(os.tmpdir(), 'xiaom-ui-v2-b4-shots')
const 临时 = path.join(os.tmpdir(), 'xiaom-ui-v2-data-b4')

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

/** 字号体系，批 4-1 归一目标 */
const 字号集 = [11, 12, 13, 14, 16, 18, 20, 24, 28, 32]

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
}

async function 点轨(窗, 名称) {
  return 窗.webContents.executeJavaScript(`(() => {
    const 按钮 = [...document.querySelectorAll('.v2轨按钮')].find((项) => 项.getAttribute('aria-label') === ${JSON.stringify(名称)})
    if (!按钮) return '未找到 ' + ${JSON.stringify(名称)}
    按钮.click()
    return '已点击 ' + ${JSON.stringify(名称)}
  })()`)
}

/** 扫描当前页可见文本的 computed 字号是否都在体系内 */
async function 读字号(窗) {
  return 窗.webContents.executeJavaScript(`(() => {
     const 集 = ${JSON.stringify(字号集)}
    const 越界 = []
    const 全部 = document.querySelectorAll('body *')
    for (const 元 of 全部) {
      if (元.closest('.v2顶栏')) continue
      const 文 = [...元.childNodes].filter((项) => 项.nodeType === 3 && 项.textContent.trim()).length
      if (!文) continue
      const 框 = 元.getBoundingClientRect()
      if (框.width < 2 || 框.height < 2) continue
      const 号 = Math.round(parseFloat(getComputedStyle(元).fontSize))
      if (!集.includes(号)) 越界.push(号 + 'px:' + 元.textContent.trim().slice(0, 14))
    }
    return { 越界: 越界.slice(0, 8), 总数: 越界.length }
  })()`)
}

async function 读溢出(窗) {
  return 窗.webContents.executeJavaScript(
    `document.documentElement.scrollWidth - document.documentElement.clientWidth`
  )
}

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
    await 等(1500)

    /* ------------------------------ 顶栏 ------------------------------ */
    console.log('\n[顶栏]')
    console.log('  ' + (await 点轨(窗, '概览')))
    await 等(1100)
    const 顶 = await 窗.webContents.executeJavaScript(`(() => {
      const 眉 = document.querySelector('.v2顶栏眉标')
      const 题 = document.querySelector('.v2顶栏标题')
      const 副 = document.querySelector('.v2顶栏副标题')
      const 控 = document.querySelectorAll('.v2窗口按钮')
      return {
        眉: 眉 ? 眉.textContent.trim() : '',
        题: 题 ? 题.textContent.trim() : '',
        副: 副 ? 副.textContent.trim() : '',
        窗控: 控.length,
        拖动: getComputedStyle(document.querySelector('.v2顶栏')).getPropertyValue('-webkit-app-region') || getComputedStyle(document.querySelector('.v2顶栏')).appRegion,
        旧热区: document.querySelector('.窗口控制热区') ? getComputedStyle(document.querySelector('.窗口控制热区')).display : '无'
      }
    })()`)
    console.log('  ' + JSON.stringify(顶))
    断言('顶栏眉标只剩品牌名（不与页面标题重复）', 顶.眉 === '神识', 顶.眉)
    断言('顶栏标题是页面名', 顶.题 === '概览', 顶.题)
    断言('顶栏有窗口控制三键', 顶.窗控 === 3, String(顶.窗控))
    断言('顶栏可拖动', 顶.拖动 === 'drag', 顶.拖动)
    断言('旧的悬停窗口热区已隐藏', 顶.旧热区 === '无' || 顶.旧热区 === 'none', 顶.旧热区)

    /* ------------------------------ 概览 ------------------------------ */
    console.log('\n[概览页]')
    const 概 = await 窗.webContents.executeJavaScript(`(() => {
      const 卡 = [...document.querySelectorAll('.v2快捷卡')]
      const 左 = new Set(卡.map((项) => Math.round(项.getBoundingClientRect().left)))
      const 上 = new Set(卡.map((项) => Math.round(项.getBoundingClientRect().top)))
      const 注 = 卡.map((项) => {
        const 元 = 项.querySelector('.v2快捷注')
        return 元 ? { 文: 元.textContent.trim(), 换行: 元.getBoundingClientRect().height > 22 } : null
      })
      const 行 = [...document.querySelectorAll('.v2状态卡')].map((项) => Math.round(项.getBoundingClientRect().top))
      return {
        数: 卡.length,
        列: 左.size,
        行: 上.size,
        注换行: 注.filter((项) => 项 && 项.换行).map((项) => 项.文),
        数据卡行: new Set(行).size,
        标题: [...document.querySelectorAll('.v2区标题')].map((项) => 项.textContent.trim())
      }
    })()`)
    console.log('  ' + JSON.stringify(概))
    断言('概览有 6 张一级入口卡', 概.数 === 6, String(概.数))
    断言('一级入口固定三列两行', 概.列 === 3 && 概.行 === 2, `${概.列} 列 / ${概.行} 行`)
    断言('快捷卡说明都不换行', 概.注换行.length === 0, 概.注换行.join(' | '))
    断言('数据卡一行四列', 概.数据卡行 === 1, String(概.数据卡行))
    const 概字号 = await 读字号(窗)
    断言('概览字号全在体系内', 概字号.总数 === 0, 概字号.越界.join(' | '))
    await 截图(窗, 'b4-概览-深色')

    /* ------------------------------ 对话页 ------------------------------ */
    console.log('\n[对话页]')
    console.log('  ' + (await 点轨(窗, '对话')))
    await 等(1200)
    const 聊 = await 窗.webContents.executeJavaScript(`(() => {
      const 应 = document.querySelector('.微信聊天应用')
      const 流 = document.querySelector('.微信消息流')
      const 卡 = document.querySelector('.微信输入卡')
      const 应框 = 应 ? 应.getBoundingClientRect() : null
      const 卡框 = 卡 ? 卡.getBoundingClientRect() : null
      const 新建 = [...document.querySelectorAll('.新建对话按钮')]
      const 侧 = document.querySelector('.侧栏')
      const 侧框 = 侧 ? 侧.getBoundingClientRect() : null
      const 侧底 = [...document.querySelectorAll('.侧栏资源项')].map((项) => 项.textContent.replace(/\\s+/g, ''))
      const 分区 = [...document.querySelectorAll('.侧栏区标题, .侧栏分组标题')].map((项) => 项.textContent.replace(/\\s+/g, ''))
      /* 变量是 #101821，computed 是 rgb(16, 24, 33)，统一折算成 rgb 再比 */
      const 折算 = (值) => {
        const 六 = 值.trim().replace('#', '')
        if (六.length !== 6) return ''
        return 'rgb(' + [0, 2, 4].map((位) => parseInt(六.slice(位, 位 + 2), 16)).join(', ') + ')'
      }
      const 面 = getComputedStyle(document.documentElement).getPropertyValue('--v2-面')
      return {
        应用高: 应框 ? Math.round(应框.height) : 0,
        页面高: window.innerHeight,
        流底: 流 ? getComputedStyle(流).backgroundColor : '',
        面: 折算(面) || 面.trim(),
        输入卡底: 卡 ? getComputedStyle(卡).backgroundColor : '',
        输入卡底距: 卡框 ? Math.round(window.innerHeight - 卡框.bottom) : -1,
        新建按钮: 新建.length,
        侧栏: Boolean(侧),
        侧栏宽: 侧框 ? Math.round(侧框.width) : 0,
        侧底入口: 侧底,
        分区: 分区,
        气泡圆角: (() => {
          const 泡 = document.querySelector('.气泡用户')
          return 泡 ? getComputedStyle(泡).borderRadius : '无气泡'
        })()
      }
    })()`)
    console.log('  ' + JSON.stringify(聊))
    断言('对话页容器不再溢出顶栏', 聊.应用高 <= 聊.页面高 - 45 && 聊.应用高 > 0, `${聊.应用高} / ${聊.页面高}`)
    断言('消息区底 = --面（不再是灰渐变）', 聊.流底 === 聊.面, `${聊.流底} vs ${聊.面}`)
    断言('输入卡底部不贴边（不被裁）', 聊.输入卡底距 >= 8 && 聊.输入卡底距 <= 120, String(聊.输入卡底距))
    断言('侧栏有「新建对话」按钮', 聊.新建按钮 === 1, String(聊.新建按钮))
    断言('侧栏只剩两个轻入口', 聊.侧底入口.length === 2, 聊.侧底入口.join('/'))
    断言('侧栏没有重复的区块标题', !聊.分区.some((项) => 项.includes('个性与专家')), 聊.分区.join('/'))
    const 聊字号 = await 读字号(窗)
    断言('对话页字号全在体系内', 聊字号.总数 === 0, 聊字号.越界.join(' | '))
    await 截图(窗, 'b4-对话-深色')

    /* ---------------------------- 炼神 ---------------------------- */
    console.log('\n[炼神页]')
    console.log('  ' + (await 点轨(窗, '炼神')))
    await 等(1200)
    const 炼 = await 窗.webContents.executeJavaScript(`(() => {
      const 区 = document.querySelector('.v2页面 .炼神区')
      const 条 = document.querySelector('.炼神修为条')
      const 节奏 = document.querySelector('.炼神节奏')
      const 页头 = document.querySelector('.炼神悬赏') || document.querySelector('.v2页头标题')
      const 整页 = document.querySelector('.v2页面')
      const 区框 = 区 ? 区.getBoundingClientRect() : null
      const 页框 = 整页 ? 整页.getBoundingClientRect() : null
      return {
        区宽: 区框 ? Math.round(区框.width) : 0,
        页宽: 页框 ? Math.round(页框.width) : 0,
        条宽: 条 ? Math.round(条.getBoundingClientRect().width) : 0,
        节奏存在: Boolean(节奏),
        节奏文: 节奏 ? 节奏.textContent.trim() : '',
        页头文: 页头 ? 页头.textContent.trim() : '',
        空态: document.querySelector('.炼神空') ? document.querySelector('.炼神空').textContent.trim() : ''
      }
    })()`)
    console.log('  ' + JSON.stringify(炼))
    断言('炼神区铺满内容区（不再右侧留空）', 炼.区宽 >= 炼.页宽 - 60, `${炼.区宽} / ${炼.页宽}`)
    断言('修为条不再满宽（数字不甩到两端）', 炼.条宽 > 0 && 炼.条宽 <= 560, String(炼.条宽))
    断言('「暂无新单」不再重复出现', !炼.节奏文.includes('暂无新单'), 炼.节奏文)
    断言('页头不重复「炼神悬赏」', !炼.空态.includes('炼神悬赏'), 炼.空态)
    const 炼字号 = await 读字号(窗)
    断言('炼神字号全在体系内', 炼字号.总数 === 0, 炼字号.越界.join(' | '))
    await 截图(窗, 'b4-炼神-深色')

    /* ------------------------- 知识与记忆 ------------------------- */
    console.log('\n[知识与记忆]')
    console.log('  ' + (await 点轨(窗, '知识与记忆')))
    await 等(1200)
    const 知 = await 窗.webContents.executeJavaScript(`(() => {
      const 页 = document.querySelector('.知识库页')
      const 卡 = [...document.querySelectorAll('.知识卡')]
      const 召回 = document.querySelector('.知识召回')
      const 卡头 = 卡[1] ? 卡[1].querySelector('.知识卡头') : null
      const 关 = [...document.querySelectorAll('.v2面板嵌 .弹窗头 button, .v2面板嵌 .图标按钮')]
        .filter((项) => (项.title || '').includes('关闭') && 项.getBoundingClientRect().width > 0)
      const 提示 = document.querySelector('.知识提示')
      return {
        有页: Boolean(页),
        卡数: 卡.length,
        召回在卡头: Boolean(召回 && 卡头 && 卡头.contains(召回)),
        可见关闭: 关.length,
        提示文: 提示 ? 提示.textContent.trim() : '',
        溢出: document.documentElement.scrollWidth - document.documentElement.clientWidth
      }
    })()`)
    console.log('  ' + JSON.stringify(知))
    断言('知识库页是两张卡', 知.有页 && 知.卡数 === 2, String(知.卡数))
    断言('召回条数选择器在「已收录」卡头内', 知.召回在卡头, String(知.召回在卡头))
    断言('页面里没有残留的关闭按钮', 知.可见关闭 === 0, String(知.可见关闭))
    断言('知识库无横向溢出', 知.溢出 <= 1, String(知.溢出))
    await 截图(窗, 'b4-知识-深色')

    /* ---------------------------- 编码 ---------------------------- */
    console.log('\n[编码工作区]')
    console.log('  ' + (await 点轨(窗, '编码工作区')))
    await 等(1200)
    const 编 = await 窗.webContents.executeJavaScript(`(() => {
      const 面 = document.querySelector('.编码工作区面板')
      const 侧 = document.querySelector('.编码侧栏')
      const 空 = document.querySelector('.编码欢迎')
      const 关 = document.querySelector('.编码关闭按钮')
      const 顶 = document.querySelector('.编码顶栏')
      return {
        有面: Boolean(面),
        侧栏已隐藏: !侧 || getComputedStyle(侧).display === 'none',
        空态宽: 空 ? Math.round(空.getBoundingClientRect().width) : 0,
        面宽: 面 ? Math.round(面.getBoundingClientRect().width) : 0,
        关闭可见: 关 ? getComputedStyle(关).display !== 'none' : false,
        顶高: 顶 ? Math.round(顶.getBoundingClientRect().height) : 0,
        溢出: document.documentElement.scrollWidth - document.documentElement.clientWidth
      }
    })()`)
    console.log('  ' + JSON.stringify(编))
    断言('未选文件夹时左栏不占位', 编.有面 && 编.侧栏已隐藏, String(编.侧栏已隐藏))
    断言('引导空态占满主区', 编.空态宽 >= 编.面宽 - 80, `${编.空态宽} / ${编.面宽}`)
    断言('编码页没有页面级关闭按钮', 编.关闭可见 === false, String(编.关闭可见))
    断言('编码页头高 52', 编.顶高 === 52, String(编.顶高))

    /* ------------------------ 插件 / 技能 ------------------------ */
    for (const 名 of ['插件', '技能']) {
      console.log(`\n[${名}页]`)
      console.log('  ' + (await 点轨(窗, 名)))
      await 等(1200)
      const 读 = await 窗.webContents.executeJavaScript(`(() => {
        const 嵌 = document.querySelector('.v2面板嵌')
        const 关 = [...(嵌 ? 嵌.querySelectorAll('button') : [])]
          .filter((项) => (项.title || 项.getAttribute('aria-label') || '') === '关闭' && 项.getBoundingClientRect().width > 0)
        const 图标 = [...(嵌 ? 嵌.querySelectorAll('.插件行图标, .色调-0, .色调-1, .色调-2, .色调-3') : [])]
          .map((项) => getComputedStyle(项).backgroundColor)
        const 副题 = document.querySelector('.v2顶栏副标题')
        return {
          可见关闭: 关.length,
          图标底色种类: [...new Set(图标)].length,
          图标数: 图标.length,
          副题: 副题 ? 副题.textContent.trim() : '',
          溢出: document.documentElement.scrollWidth - document.documentElement.clientWidth
        }
      })()`)
      console.log('  ' + JSON.stringify(读))
      断言(`${名}页没有残留关闭按钮`, 读.可见关闭 === 0, String(读.可见关闭))
      断言(`${名}页图标只有一套主色（不是五套彩色）`, 读.图标数 === 0 || 读.图标底色种类 <= 1, `${读.图标数} 个 / ${读.图标底色种类} 种`)
      断言(`${名}页无横向溢出`, 读.溢出 <= 1, String(读.溢出))
      await 截图(窗, `b4-${名}-深色`)
    }

    /* ---------------------------- 设置中心 ---------------------------- */
    console.log('\n[设置中心]')
    console.log('  ' + (await 点轨(窗, '设置中心')))
    await 等(1400)
    const 设 = await 窗.webContents.executeJavaScript(`(() => {
      const 面板 = document.querySelector('.xm设置面板')
      const 图标 = document.querySelector('.xm页头图标')
      const 滚动 = document.querySelector('.xm滚动')
      const 首块 = 滚动 ? 滚动.querySelector(':scope > *') : null
      const 图框 = 图标 ? 图标.getBoundingClientRect() : null
      const 首框 = 首块 ? 首块.getBoundingClientRect() : null
      const 模 = document.querySelector('.xm-model-title h2')
      const 大字 = [...document.querySelectorAll('.xm设置面板 *')]
        .filter((项) => [...项.childNodes].some((子) => 子.nodeType === 3 && 子.textContent.trim()))
        .map((项) => ({ 号: Math.round(parseFloat(getComputedStyle(项).fontSize)), 文: 项.textContent.trim().slice(0, 12) }))
        .filter((项) => 项.号 >= 25)
      return {
        有面板: Boolean(面板),
        图标左: 图框 ? Math.round(图框.left) : 0,
        首块左: 首框 ? Math.round(首框.left) : 0,
        模型名号: 模 ? Math.round(parseFloat(getComputedStyle(模).fontSize)) : 0,
        超大字: 大字.slice(0, 4),
        溢出: document.documentElement.scrollWidth - document.documentElement.clientWidth
      }
    })()`)
    console.log('  ' + JSON.stringify(设))
    断言('设置页挂载', 设.有面板)
    断言('设置页头与首块左缘对齐', Math.abs(设.图标左 - 设.首块左) <= 2, `${设.图标左} / ${设.首块左}`)
    断言('设置页没有 ≥25px 文本', 设.超大字.length === 0, JSON.stringify(设.超大字))
    断言('设置页无横向溢出', 设.溢出 <= 1, String(设.溢出))
    const 设字号 = await 读字号(窗)
    断言('设置页字号全在体系内', 设字号.总数 === 0, 设字号.越界.join(' | '))
    await 截图(窗, 'b4-设置-深色')

    /* --------------------------- 浅色 + 窄屏 --------------------------- */
    console.log('\n[浅色]')
    const 切浅 = await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.v2图标按钮')].find((项) => (项.getAttribute('aria-label') || '').includes('浅色'))
      if (!按钮) return '没找到切换按钮'
      按钮.click()
      return '已切浅色'
    })()`)
    console.log('  ' + 切浅)
    await 等(1000)
    const 浅 = await 窗.webContents.executeJavaScript(`(() => {
      const 根样 = getComputedStyle(document.documentElement)
      const 流 = document.querySelector('.微信消息流')
      return {
        外观: document.documentElement.dataset.外观 || '',
        主题: document.documentElement.dataset.主题 || '',
        主: 根样.getPropertyValue('--v2-主').trim(),
        底: 根样.getPropertyValue('--v2-底').trim(),
        字: 根样.getPropertyValue('--v2-字').trim(),
        流底: 流 ? getComputedStyle(流).backgroundColor : ''
      }
    })()`)
    console.log('  ' + JSON.stringify(浅))
    断言('切浅色只切 v2 外观（主题不跟着乱）', 浅.外观 === '浅色' && 浅.主题 === '浅色', `${浅.外观}/${浅.主题}`)
    断言('浅色主色是青（#0e7f9a）', 浅.主.toLowerCase() === '#0e7f9a', 浅.主)
    await 截图(窗, 'b4-设置-浅色')

    console.log('  ' + (await 点轨(窗, '概览')))
    await 等(1000)
    断言('浅色概览无横向溢出', (await 读溢出(窗)) <= 1)
    await 截图(窗, 'b4-概览-浅色')

    console.log('\n[窄屏 900]')
    窗.setSize(900, 780)
    await 等(900)
    断言('900 宽概览无横向溢出', (await 读溢出(窗)) <= 1)
    const 窄概 = await 窗.webContents.executeJavaScript(`(() => {
      const 卡 = [...document.querySelectorAll('.v2快捷卡')]
      return { 列: new Set(卡.map((项) => Math.round(项.getBoundingClientRect().left))).size }
    })()`)
    断言('900 宽快捷卡收成两列', 窄概.列 === 2, String(窄概.列))
    await 截图(窗, 'b4-概览-900')

    console.log('  ' + (await 点轨(窗, '对话')))
    await 等(1100)
    断言('900 宽对话页无横向溢出', (await 读溢出(窗)) <= 1)
    await 截图(窗, 'b4-对话-900')
  } catch (错误) {
    console.log('[异常] ' + (错误 && 错误.stack ? 错误.stack : 错误))
    断言('脚本未抛异常', false, String(错误 && 错误.message))
  } finally {
    const 失败 = 结果.filter((项) => !项.通过).length
    console.log(`\n通过 ${结果.length - 失败}，失败 ${失败}`)
    app.exit(失败 ? 1 : 0)
  }
})

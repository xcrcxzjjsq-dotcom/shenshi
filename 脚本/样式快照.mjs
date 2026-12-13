#!/usr/bin/env node
/**
 * 样式回归快照：通过 CDP 读取当前窗口每个元素的真实计算样式与盒模型。
 *
 * 用法：
 *   node 脚本/样式快照.mjs 标签 [输出目录]
 *
 * 只读，不改页面。输出 `<输出目录>/<标签>.json` 与 `<标签>.png`。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const 标签 = process.argv[2] || 'current'
const 输出目录 = path.resolve(process.argv[3] || '样式基线')
const 端口 = Number(process.env.CDP_PORT || 9223)

mkdirSync(输出目录, { recursive: true })

const 页面们 = await (await fetch(`http://127.0.0.1:${端口}/json/list`)).json()
const 页面 = 页面们.find((项) => 项.type === 'page' && 项.url.includes('5273')) || 页面们.find((项) => 项.type === 'page')
if (!页面?.webSocketDebuggerUrl) throw new Error('没有找到可调试页面')

const 套接字 = new WebSocket(页面.webSocketDebuggerUrl)
await new Promise((解决, 拒绝) => {
  套接字.addEventListener('open', 解决, { once: true })
  套接字.addEventListener('error', 拒绝, { once: true })
})

let 序号 = 0
const 等 = new Map()
套接字.addEventListener('message', (事件) => {
  let 数据
  try {
    数据 = JSON.parse(String(事件.data))
  } catch {
    return
  }
  const 回调 = 等.get(数据.id)
  if (回调) {
    等.delete(数据.id)
    回调(数据)
  }
})

function 发(方法, 参数 = {}) {
  const id = ++序号
  const 完成 = new Promise((解决) => 等.set(id, 解决))
  套接字.send(JSON.stringify({ id, method: 方法, params: 参数 }))
  return 完成
}

const 表达式 = String.raw`
(() => {
  const 属性 = [
    'display','position','boxSizing','width','height','minWidth','maxWidth','minHeight','maxHeight',
    'marginTop','marginRight','marginBottom','marginLeft','paddingTop','paddingRight','paddingBottom','paddingLeft',
    'borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth','borderTopStyle','borderTopColor',
    'borderRadius','overflowX','overflowY','opacity','visibility','zIndex','transform','filter','boxShadow',
    'color','backgroundColor','backgroundImage','fontFamily','fontSize','fontWeight','fontStyle','lineHeight',
    'letterSpacing','textAlign','textOverflow','whiteSpace','wordBreak','flexDirection','flexWrap','justifyContent',
    'alignItems','alignSelf','flexGrow','flexShrink','flexBasis','gap','rowGap','columnGap','gridTemplateColumns',
    'gridTemplateRows','gridColumn','gridRow','cursor','pointerEvents','userSelect','outlineStyle','outlineWidth',
    'outlineColor','textDecorationLine','verticalAlign'
  ]
  const 路径 = (元素) => {
    const 段 = []
    let 当前 = 元素
    while (当前 && 当前.nodeType === 1 && 当前 !== document.documentElement) {
      let 名 = 当前.tagName.toLowerCase()
      if (当前.id) {
        名 += '#' + 当前.id
      } else {
        const 父 = 当前.parentElement
        if (父) {
          const 同类 = [...父.children].filter((项) => 项.tagName === 当前.tagName)
          if (同类.length > 1) 名 += ':' + (同类.indexOf(当前) + 1)
        }
      }
      const 类 = [...当前.classList].filter((项) => 项.startsWith('x-')).sort()
      if (类.length) 名 += '.' + 类.slice(0, 4).join('.')
      段.unshift(名)
      当前 = 当前.parentElement
    }
    return 段.join('>')
  }
  const 结果 = []
  for (const 元素 of document.querySelectorAll('*')) {
    const 样式 = getComputedStyle(元素)
    const 盒 = 元素.getBoundingClientRect()
    const 值 = {
      键: 路径(元素),
      标签: 元素.tagName.toLowerCase(),
      文本: (元素.childElementCount === 0 ? (元素.textContent || '') : '').replace(/\s+/g, ' ').trim().slice(0, 80),
      盒: { x: Math.round(盒.x * 10) / 10, y: Math.round(盒.y * 10) / 10, w: Math.round(盒.width * 10) / 10, h: Math.round(盒.height * 10) / 10 }
    }
    for (const 名 of 属性) 值[名] = 样式[名]
    结果.push(值)
    if (结果.length >= 2600) break
  }
  return { 标题: document.title, 地址: location.href, 视口: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio }, 元素: 结果 }
})()
`

const 结果 = await 发('Runtime.evaluate', {
  expression: 表达式,
  returnByValue: true,
  awaitPromise: false,
  userGesture: true
})
if (结果.result?.exceptionDetails) {
  console.error(JSON.stringify(结果.result.exceptionDetails, null, 2))
  process.exit(1)
}
const 数据 = 结果.result?.result?.value
if (!数据) throw new Error('没有读到计算样式')

await 发('Page.enable')
const 截图 = await 发('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
if (截图.result?.data) writeFileSync(path.join(输出目录, `${标签}.png`), Buffer.from(截图.result.data, 'base64'))
writeFileSync(path.join(输出目录, `${标签}.json`), `${JSON.stringify(数据, null, 1)}\n`, 'utf8')
console.log(`快照：${标签} · ${数据.元素.length} 个元素 · ${数据.视口.w}×${数据.视口.h}`)
套接字.close()

/**
 * 开发实例探针：通过 Electron 的 CDP 端口求值或截图。
 *
 * 用法：
 *   node 脚本/界面探针.mjs eval "await window.神识.会话.列表()"
 *   node 脚本/界面探针.mjs shot m16-shot.png
 */
import { writeFileSync } from 'node:fs'

const 端口 = Number(process.env.CDP_PORT || 9223)
const 模式 = process.argv[2] || 'eval'
const 值 = process.argv.slice(3).join(' ')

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

if (模式 === 'shot') {
  await 发('Page.enable')
  const 结果 = await 发('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  if (!结果.result?.data) throw new Error(JSON.stringify(结果))
  writeFileSync(值 || 'm16-shot.png', Buffer.from(结果.result.data, 'base64'))
  console.log(`已截图：${值 || 'm16-shot.png'}`)
} else {
  const 表达式 = `(async () => (${值}))()`
  const 结果 = await 发('Runtime.evaluate', {
    expression: 表达式,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true
  })
  if (结果.result?.exceptionDetails) {
    console.error(JSON.stringify(结果.result.exceptionDetails, null, 2))
    process.exitCode = 1
  } else {
    console.log(JSON.stringify(结果.result?.result?.value ?? null, null, 2))
  }
}

套接字.close()

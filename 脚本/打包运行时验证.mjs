/**
 * 打包产物运行时验证：通过 CDP 调用渲染进程桥，让打包后的主进程真正加载 qwen GGUF。
 * 运行前需先启动 发布包/win-unpacked/小M.exe --remote-debugging-port=9333 --user-data-dir=...
 */
const 端口 = Number(process.env.XIAOM_CDP_PORT || 9333)
const 模型 = 'D:\\软件建设\\小M（创造）\\原始软件\\本地模型\\qwen3.59b\\qwen3.5-9b-Q4_K_M.gguf'
const 仓库 = 'D:\\软件建设\\小M（创造）\\原始软件\\本地模型'

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))

async function 找页面() {
  for (let i = 0; i < 30; i += 1) {
    try {
      const 列表 = await (await fetch(`http://127.0.0.1:${端口}/json`)).json()
      const 页面 = 列表.find((项) => 项.type === 'page' && /index\.html/.test(项.url))
      if (页面?.webSocketDebuggerUrl) return 页面
    } catch {
      // 等应用启动
    }
    await 等(1000)
  }
  throw new Error('没有找到打包应用的调试页面')
}

async function 主流程() {
  const 页面 = await 找页面()
  const 套接字 = new WebSocket(页面.webSocketDebuggerUrl)
  await new Promise((解决, 拒绝) => {
    套接字.addEventListener('open', 解决, { once: true })
    套接字.addEventListener('error', 拒绝, { once: true })
  })
  let 编号 = 0
  const 待回 = new Map()
  套接字.addEventListener('message', (事件) => {
    const 消息 = JSON.parse(String(事件.data))
    if (消息.id && 待回.has(消息.id)) {
      待回.get(消息.id)(消息)
      待回.delete(消息.id)
    }
  })
  const 调用 = (方法, 参数) =>
    new Promise((解决) => {
      编号 += 1
      const id = 编号
      待回.set(id, 解决)
      套接字.send(JSON.stringify({ id, method: 方法, params: 参数 }))
    })

  const 表达式 = `(async () => {
    const 设置 = await window.小M.设置.保存({ 本地模型目录: ${JSON.stringify(仓库)} })
    const 添加 = await window.小M.本地模型.添加路径({
      文件路径: ${JSON.stringify(模型)},
      名称: 'qwen3.5:9b',
      设为当前: true,
      移入仓库: false
    })
    const 条目 = 添加.概览?.模型?.find((项) => 项.主文件路径 === ${JSON.stringify(模型)})
    if (!条目) return { ok: false, 阶段: '添加后未找到条目', 添加, 设置 }
    const 加载 = await window.小M.本地模型.加载(条目.id)
    const 状态 = await window.小M.本地模型.概览()
    const 卸载 = await window.小M.本地模型.卸载()
    return {
      ok: Boolean(加载.ok),
      添加: 添加.message,
      加载: 加载.message,
      加载状态: 状态.运行时,
      卸载: 卸载.message,
      模型库: 添加.模型库?.模型列表?.map((项) => ({ 名称: 项.名称, 来源: 项.模型来源, 状态: 项.状态 })) ?? []
    }
  })()`

  const 回包 = await 调用('Runtime.evaluate', {
    expression: 表达式,
    awaitPromise: true,
    returnByValue: true,
    timeout: 180000
  })
  const 结果 = 回包.result?.result?.value
  console.log(JSON.stringify(结果, null, 2))
  套接字.close()
  if (!结果?.ok) throw new Error('打包运行时加载失败')
}

主流程().catch((错误) => {
  console.error('❌', 错误)
  process.exitCode = 1
})


/**
 * 阶段 4 遗留 D5 扫描发现项验收：运行树按会话取任务。
 * 原实现取「全局最近 20 条任务」再筛当前会话，会话一多就误判「这个会话还没有执行记录」。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-4-run-tree-query.js
 */
const { app } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()

app.whenReady().then(() => {
  const 临时 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-runquery-'))
  const 真实数据 = path.join(process.env.APPDATA || '', 'xiaom-desktop', '数据')
  fs.mkdirSync(临时, { recursive: true })
  if (fs.existsSync(真实数据)) fs.cpSync(真实数据, path.join(临时, '数据'), { recursive: true })
  process.env.XM_DATA_ROOT = 临时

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

  try {
    const 仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '任务仓库.js'))
    const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
    const 会话们 = 会话仓库.列出会话() || []
    if (会话们.length < 2) {
      // 真实库里会话不够：自己建两个测试会话（临时数据根，不影响真实库）
      const 补 = 2 - 会话们.length
      for (let i = 0; i < 补; i += 1) 会话们.push(会话仓库.新建会话(`验收会话-${i + 1}`))
    }
    console.log('[会话] ' + 会话们.length + ' 个')
    const 会话甲 = 会话们[0].id
    const 会话乙 = 会话们[1].id

    const 甲任务 = 仓库.开始任务({ conversationId: 会话甲, goal: '甲会话的旧任务' })
    // 之后造 25 条乙会话任务，把甲任务挤出全局最近 20 条
    for (let i = 0; i < 25; i += 1) 仓库.开始任务({ conversationId: 会话乙, goal: `乙会话任务 ${i}` })

    const 全局 = 仓库.任务列表(20)
    console.log('[全局20条] 含甲任务=' + 全局.some((项) => 项.id === 甲任务.id) + ' 条数=' + 全局.length)
    断言('复现原缺陷：全局最近 20 条里已经没有甲任务', !全局.some((项) => 项.id === 甲任务.id))

    const 甲的 = 仓库.会话任务列表(会话甲, 20)
    console.log('[会话任务] ' + JSON.stringify(甲的.map((项) => 项.goal)))
    断言('按会话查能拿到甲任务', 甲的.length >= 1 && 甲的[0].id === 甲任务.id)
    断言('按会话查不混入乙任务', 甲的.every((项) => 项.conversationId === 会话甲))

    const 乙的 = 仓库.会话任务列表(会话乙, 5)
    断言('乙会话只取最近 5 条', 乙的.length === 5, `${乙的.length}`)

    const 空 = 仓库.会话任务列表('', 20)
    断言('空会话 id 返回空数组而不是报错', Array.isArray(空) && 空.length === 0)
  } catch (错误) {
    console.log('[FATAL] ' + (错误 && 错误.stack ? 错误.stack : String(错误)))
  }

  console.log(`\n合计 ${通过 + 失败} 项，通过 ${通过}，失败 ${失败}`)
  try {
    fs.rmSync(临时, { recursive: true, force: true })
  } catch {}
  app.exit(失败 === 0 ? 0 : 1)
})

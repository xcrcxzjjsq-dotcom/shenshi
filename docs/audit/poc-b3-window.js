/**
 * 阶段 3 遗留 B3 验收：事件窗口截断语义（恢复视图在长任务里不能丢最新记账）。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-b3-window.js
 * 背景：读取智能体事件原来 `ORDER BY seq ASC LIMIT 2000`，长任务只看到开头 2000 条，
 *      检查点之后的最新 tool_call/tool_result 全被切掉，恢复时会把已执行的写操作当没做过重放一次。
 */
const { app } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()

app.whenReady().then(() => {
  const 临时 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-b3win-'))
  process.env.XM_DATA_ROOT = 临时
  const 账本 = require(path.join(根, 'dist-main', '主进程', '智能体', '账本.js'))
  const 恢复 = require(path.join(根, 'dist-main', '主进程', '智能体', '恢复器.js'))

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

  const runId = 'run-b3-window'
  账本.追加智能体事件(runId, 'run_started', { 状态: '运行中' })
  let seq = 1
  // 一条 tool_call + 一条 tool_result 算一个已完成只读步，连续灌到接近上限
  for (let i = 0; i < 1249; i += 1) {
    const 键 = `k-${i}`
    账本.追加智能体事件(runId, 'tool_call', {
      step: i + 1,
      callId: `c-${i}`,
      tool: 'read_file',
      ok: undefined,
      幂等键: 键,
      副作用: false,
      args: { 路径: `f-${i}.ts` }
    })
    seq += 1
    账本.追加智能体事件(runId, 'tool_result', {
      step: i + 1,
      callId: `c-${i}`,
      tool: 'read_file',
      ok: true,
      result: `内容-${i}`,
      幂等键: 键,
      副作用: false
    })
    seq += 1
  }
  // 最末一条是「有意图、无结果」的写操作：只在最新窗口里出现，丢了就会被重放
  账本.追加智能体事件(runId, 'tool_call', {
    step: 1251,
    callId: 'c-last',
    tool: 'write_file',
    ok: undefined,
    幂等键: 'k-last-write',
    副作用: true,
    args: { 路径: 'tail.txt' }
  })
  seq += 1
  const 总条数 = seq
  断言('造出超过 2000 条事件', 总条数 > 2000, `实际 ${总条数}`)

  const 窗口 = 账本.读取智能体事件(runId, 2000)
  断言('窗口按 seq 升序', 窗口.every((项, i) => i === 0 || 项.seq > 窗口[i - 1].seq))
  断言('窗口未丢最新事件', 窗口[窗口.length - 1].seq === 总条数, `末条 seq=${窗口[窗口.length - 1].seq}，应=${总条数}`)
  断言('窗口保留了开头一段', 窗口[0].seq === 1, `首条 seq=${窗口[0].seq}`)
  断言('窗口不超过上限+头部补偿', 窗口.length <= 2050, `实际 ${窗口.length}`)
  断言('窗口里有尾部附近的只读结果', 窗口.some((项) => 项.type === 'tool_result' && 项.payload.幂等键 === 'k-1248'))

  const 视图 = 恢复.建立恢复视图(runId, 2000)
  断言('恢复视图读到最新写意图（待确认副作用）', 视图.待确认副作用.includes('k-last-write'))
  断言('恢复视图认得尾部的已完成只读步', 视图.已完成幂等.has('k-1248'))
  断言('恢复视图认得开头的已完成只读步', 视图.已完成幂等.has('k-0'))
  断言('账本游标与事件数自洽', 视图.事件总数 === 窗口.length, `${视图.事件总数} vs ${窗口.length}`)
  断言('检查点缺失时游标为 -1', 视图.账本游标 === -1, `${视图.账本游标}`)

  const 树 = 恢复.构建调用树(runId, 2000)
  断言('调用树有步骤节点', 树.children.length > 0, `${树.children.length}`)
  const 成功节点 = 树.children.filter((项) => 项.status === '成功').length
  断言('调用树包含成功的旧步骤（来自头部补偿）', 成功节点 > 0, `${成功节点}`)

  console.log(`\n合计 ${通过 + 失败} 项，通过 ${通过}，失败 ${失败}`)
  try {
    fs.rmSync(临时, { recursive: true, force: true })
  } catch {}
  app.exit(失败 === 0 ? 0 : 1)
})

/**
 * 阶段 3 端到端验收：真实「运行对话」+ 真实工具执行 + 真实杀进程，验证恢复后同一条写操作只发生一次。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-b3-replay-loop.js
 * 做法：用 mock 的 流式对话（不依赖真实模型）驱动一次 write_file；在工具刚执行完、结果未记账时 SIGKILL；
 *      再启动恢复运行，同参数同步骤序号 → 命中账本 → 复用不重放。断言以文件 mtime + 写次数文件为准。
 */
const { app } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const cp = require('child_process')

const 根 = process.cwd()
const 载 = (相对) => require(path.join(根, 'dist-main', '主进程', 相对))

// ---------------- 子进程：跑一次「运行对话」（崩溃 / 恢复两种） ----------------
if (process.env.XM_B3_LOOP_RUN) {
  const 临时 = process.env.XM_B3_TMP
  const 会话id = process.env.XM_B3_CONV
  const runId = process.env.XM_B3_RUN
  const 模式 = process.env.XM_B3_LOOP_RUN // '崩溃' | '恢复'
  const 目标文件 = path.join(临时, 'replay.txt')
  const 写次文件 = path.join(临时, 'write-count.txt')

  app.whenReady().then(async () => {
    try {
      // mock 模型：第一次生成回合返回 write_file 调用，之后返回结束文本
      const 客户端 = 载('模型/客户端.js')
      let 调用次数 = 0
      客户端.流式对话 = async function* () {
        调用次数 += 1
        if (调用次数 === 1) {
          yield { type: 'content', text: '先写文件。' }
          yield {
            type: 'tool_call',
            calls: [{ id: 'tc-replay', name: 'write_file', arguments: JSON.stringify({ path: 目标文件, content: '只写一次' }) }]
          }
        } else {
          yield { type: 'content', text: '任务完成。' }
        }
      }

      // 工具包装：记录每次 write_file 真实执行次数；崩溃模式在真实写完后立即杀进程（结果未记账）
      const 注册 = 载('工具/注册.js')
      const 原执行 = 注册.执行工具
      注册.执行工具 = async function (名称, 参数文本, ctx) {
        const 结果 = await 原执行(名称, 参数文本, ctx)
        if (String(名称) === 'write_file') {
          const 旧 = fs.existsSync(写次文件) ? Number(fs.readFileSync(写次文件, 'utf8')) || 0 : 0
          fs.writeFileSync(写次文件, String(旧 + 1))
          if (模式 === '崩溃') process.kill(process.pid, 'SIGKILL')
        }
        return 结果
      }

      const 恢复器 = 载('智能体/恢复器.js')
      const 视图 = 恢复器.建立恢复视图(runId)
      console.log(`[${模式}] 开始运行 runId=${runId} 游标=${视图.账本游标} 检查点步=${视图.检查点步} 待确认=${视图.待确认副作用.length}`)

      const 代理循环 = 载('模型/代理循环.js')
      await 代理循环.运行对话(
        { conversationId: 会话id, text: '把内容写进 replay.txt', attachments: [] },
        { 恢复: 视图, 起始步: 视图.检查点步, 不追加用户: 模式 === '恢复' }
      )
      console.log(`[${模式}] 运行对话返回`)
      app.exit(0)
    } catch (错误) {
      console.log('[子进程失败] ' + (错误 && 错误.stack ? 错误.stack : String(错误)))
      app.exit(3)
    }
  })
} else {
  // ---------------- 父进程：编排 + 断言 ----------------
  const 临时 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-b3-loop-'))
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

  const 跑子 = (模式, 会话id, runId) =>
    new Promise((解析) => {
      const 子 = cp.spawn(process.execPath, [__filename], {
        cwd: 根,
        env: {
          ...process.env,
          XM_DATA_ROOT: 临时,
          XM_B3_LOOP_RUN: 模式,
          XM_B3_TMP: 临时,
          XM_B3_CONV: 会话id,
          XM_B3_RUN: runId
        },
        stdio: 'ignore'
      })
      子.on('exit', (码) => 解析(码))
    })

  app.whenReady().then(async () => {
    try {
      const 设置仓库 = 载('数据层/设置仓库.js')
      const 会话仓库 = 载('数据层/会话仓库.js')
      const 仓库 = 载('数据层/任务仓库.js')
      const 账本 = 载('智能体/账本.js')
      const 恢复器 = 载('智能体/恢复器.js')

      设置仓库.保存设置({
        workingDir: 临时,
        defaultPermission: '完全',
        操作询问级别: '全部',
        maxAgentSteps: 3,
        contextMessages: 4
      })
      const 会话 = 会话仓库.新建会话('B3 恢复验收', '完全')
      const 任务 = 仓库.开始任务({ conversationId: 会话.id, goal: '写一次 replay.txt' })
      const runId = 任务.id

      console.log('临时数据根：' + 临时)
      console.log('会话 id：' + 会话.id + ' / runId：' + runId)

      const 崩溃码 = await 跑子('崩溃', 会话.id, runId)
      断言('崩溃运行确实被 SIGKILL 终止（非正常退出）', 崩溃码 !== 0, 'exit=' + 崩溃码)
      const 目标文件 = path.join(临时, 'replay.txt')
      const 写次文件 = path.join(临时, 'write-count.txt')
      断言('崩溃后文件已写入（副作用真实发生）', fs.existsSync(目标文件), 目标文件)
      断言('崩溃时 write_file 真实执行 1 次', fs.existsSync(写次文件) && Number(fs.readFileSync(写次文件, 'utf8')) === 1, fs.existsSync(写次文件) ? fs.readFileSync(写次文件, 'utf8') : '无')
      const 崩溃后mtime = fs.existsSync(目标文件) ? fs.statSync(目标文件).mtimeMs : -1

      // 崩溃后的账本：意图有、结果无、副作用 → 待确认
      const 崩溃视图 = 恢复器.建立恢复视图(runId)
      console.log('[父] 崩溃后视图：' + 崩溃视图.日志.join(' / '))
      断言('崩溃后账本识别到未记账副作用=1', 崩溃视图.待确认副作用.length === 1, JSON.stringify(崩溃视图.待确认副作用))
      断言('崩溃后检查点步≥0（可据此续跑）', 崩溃视图.检查点步 >= 0, String(崩溃视图.检查点步))

      const 恢复码 = await 跑子('恢复', 会话.id, runId)
      断言('恢复运行正常结束', 恢复码 === 0, 'exit=' + 恢复码)
      断言('恢复后 write_file 仍只真实执行 1 次', Number(fs.readFileSync(写次文件, 'utf8')) === 1, fs.readFileSync(写次文件, 'utf8'))
      断言('恢复后文件 mtime 未变（没有第二次写）', fs.statSync(目标文件).mtimeMs === 崩溃后mtime, `${fs.statSync(目标文件).mtimeMs} vs ${崩溃后mtime}`)

      // 事件流证据：恢复期出现「确认已执行 / 来自账本」
      const 事件 = 账本.读取智能体事件(runId, 2000)
      const 恢复结果 = 事件.filter((项) => 项.type === 'tool_result' && (项.payload || {}).恢复方式)
      console.log('[父] 事件总数=' + 事件.length + ' 恢复类 tool_result=' + 恢复结果.length)
      断言(
        '事件流里有恢复方式=确认已执行（副作用不重放）',
        恢复结果.some((项) => (项.payload || {}).恢复方式 === '确认已执行'),
        JSON.stringify(恢复结果.map((项) => (项.payload || {}).恢复方式))
      )
      断言(
        '恢复结果的事件带幂等键与副作用标记',
        恢复结果.every((项) => (项.payload || {}).幂等键 && (项.payload || {}).副作用 === true)
      )
      // 描述里应说明「未重复执行」
      const 复用文本 = 恢复结果.map((项) => String((项.payload || {}).result || '')).join(' | ')
      断言('恢复结果文本提示「上次已执行，本次不重放」', 复用文本.includes('不重放') || 复用文本.includes('复用账本'), 复用文本.slice(0, 120))

      console.log('\n== 汇总 ==')
      console.log(`断言 ${通过 + 失败} 项，通过 ${通过}，失败 ${失败}`)
      app.exit(失败 ? 1 : 0)
    } catch (错误) {
      console.log('[FATAL] ' + (错误 && 错误.stack ? 错误.stack : String(错误)))
      app.exit(2)
    }
  })
}

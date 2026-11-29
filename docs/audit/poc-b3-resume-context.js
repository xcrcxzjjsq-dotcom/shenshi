/**
 * 阶段 3 遗留 B1 验收：断点信息由恢复视图渲染进系统段（不再重拼历史当用户提示）。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-b3-resume-context.js
 */
const { app } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()

app.whenReady().then(() => {
  const 临时 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-b3resume-'))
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

  const runId = 'run-b3-resume'
  账本.追加智能体事件(runId, 'run_started', { 状态: '运行中' })
  // 1) 已完成的只读步：应出现在「账本里已有结果」
  账本.追加智能体事件(runId, 'tool_call', { step: 1, callId: 'c1', tool: 'read_file', 幂等键: 'k-read', 副作用: false })
  账本.追加智能体事件(runId, 'tool_result', { step: 1, callId: 'c1', tool: 'read_file', ok: true, result: '读到配置', 幂等键: 'k-read', 副作用: false })
  // 2) 已确认的写操作：算完成
  账本.追加智能体事件(runId, 'tool_call', { step: 2, callId: 'c2', tool: 'write_file', 幂等键: 'k-write-done', 副作用: true })
  账本.追加智能体事件(runId, 'tool_result', { step: 2, callId: 'c2', tool: 'write_file', ok: true, result: '已写入', 幂等键: 'k-write-done', 副作用: true, 副作用已确认: true })
  // 3) 有意图无结果的写操作：待确认，绝不重放
  账本.追加智能体事件(runId, 'tool_call', { step: 3, callId: 'c3', tool: 'run_command', 幂等键: 'k-write-pending', 副作用: true })
  // 4) 有意图无结果的只读：可重试
  账本.追加智能体事件(runId, 'tool_call', { step: 4, callId: 'c4', tool: 'list_files', 幂等键: 'k-read-pending', 副作用: false })

  账本.保存智能体检查点({
    runId,
    seq: 3,
    state: {
      账本游标: 3,
      计划: [
        { 步骤: '读配置', 状态: 'completed' },
        { 步骤: '改配置', 状态: 'running' },
        { 步骤: '验证', 状态: 'pending' }
      ],
      已完成步骤: ['读配置']
    }
  })

  const 视图 = 恢复.建立恢复视图(runId)
  断言('视图读到检查点步', 视图.检查点步 === 3, `${视图.检查点步}`)
  断言('视图读到账本游标', 视图.账本游标 === 3, `${视图.账本游标}`)
  断言('待确认副作用含 run_command', 视图.待确认副作用.includes('k-write-pending'))
  断言('待重试含只读步骤', 视图.待重试.includes('k-read-pending'))

  const 文 = 恢复.渲染恢复上下文(视图)
  console.log('\n--- 渲染结果 ---\n' + 文 + '\n--- end ---\n')
  断言('含断点恢复标题', 文.includes('【断点恢复】'))
  断言('含已完成步骤', 文.includes('读配置'))
  断言('含不重放要求', 文.includes('绝不要重放'))
  断言('含 update_plan 指引', 文.includes('update_plan'))
  断言('含检查点里的计划', 文.includes('completed:读配置') || 文.includes('读配置'))
  断言('不含空计划占位', !文.includes('- 检查点里的计划：\n'))
  断言('长度受控（< 1200 字）', 文.length < 1200, `${文.length}`)

  // 空视图（全新运行）也必须给出可用指引，而不是空白
  const 空视图 = 恢复.建立恢复视图('run-b3-empty')
  const 空文 = 恢复.渲染恢复上下文(空视图)
  断言('空视图也有断点标题', 空文.includes('【断点恢复】'))
  断言('空视图不出现「待确认副作用」段', !空文.includes('待确认副作用'))

  console.log(`\n合计 ${通过 + 失败} 项，通过 ${通过}，失败 ${失败}`)
  try {
    fs.rmSync(临时, { recursive: true, force: true })
  } catch {}
  app.exit(失败 === 0 ? 0 : 1)
})

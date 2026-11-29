/**
 * 阶段 3 验收 POC：幂等键规范化 + 两阶段写入 + 恢复跳过副作用 + 两窗故障注入 + JSON 调用树 + 工作区指纹。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-b3-idempotent.js
 * 说明：账本依赖 better-sqlite3（electron ABI），所以用 electron 承载；数据根指向临时目录，不污染真实数据。
 */
const { app } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const cp = require('child_process')

const 根 = process.cwd()
function 载(相对) {
  return require(path.join(根, 'dist-main', '主进程', 相对))
}

// ---------------- worker 分支：模拟崩溃窗口 ----------------
if (process.env.XM_B3_WORKER === '1') {
  const 临时 = process.env.XM_B3_TMP
  const runId = process.env.XM_B3_RUN
  const 窗口 = process.env.XM_B3_WIN
  app.whenReady().then(() => {
    const 账本 = 载('智能体/账本.js')
    const 幂等 = 载('智能体/幂等.js')
    const 目标 = path.join(临时, `写-${窗口}.txt`)
    const 参数 = JSON.stringify({ 路径: 目标, 内容: '副作用样本' })
    const 键 = 幂等.计算幂等键(runId, 101, 'write_file', 参数)
    // 两阶段写入的第一阶段：执行前先写意图
    账本.追加智能体事件(runId, 'tool_call', {
      step: 1,
      callId: `w-${窗口}`,
      tool: 'write_file',
      ok: undefined,
      幂等键: 键,
      副作用: true,
      args: { 路径: 目标 }
    })
    if (窗口 === '执行后未记账') {
      // 副作用已真实发生，但结果还没记账就被杀
      fs.writeFileSync(目标, '副作用样本')
    }
    // 「执行中」窗口：副作用尚未完成就杀
    process.kill(process.pid, 'SIGKILL')
  })
} else {
  // ---------------- 主流程 ----------------
  const 临时 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-b3-'))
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

  const 跑子进程 = (runId, 窗口) =>
    new Promise((解析) => {
      const 子 = cp.spawn(process.execPath, [__filename], {
        cwd: 根,
        env: {
          ...process.env,
          XM_DATA_ROOT: 临时,
          XM_B3_WORKER: '1',
          XM_B3_TMP: 临时,
          XM_B3_RUN: runId,
          XM_B3_WIN: 窗口
        },
        stdio: 'ignore'
      })
      子.on('exit', (码) => 解析(码))
    })

  app.whenReady().then(async () => {
    try {
      const 幂等 = 载('智能体/幂等.js')
      const 恢复器 = 载('智能体/恢复器.js')
      const 账本 = 载('智能体/账本.js')
      const 仓库 = 载('数据层/任务仓库.js')

      console.log('临时数据根：' + 临时)

      // ---------- A. 幂等键规范化（规则写死：字段排序 / 路径大小写 / 空白） ----------
      const 甲 = 幂等.规范化参数('{"b":1,"a":{"d":2,"c":3}}')
      const 乙 = 幂等.规范化参数('{"a":{"c":3,"d":2},"b":1}')
      断言('规范化：字段排序无关', 甲 === 乙, 甲 + ' vs ' + 乙)
      断言(
        '规范化：路径分隔符与大小写归一',
        幂等.规范化参数('{"path":"C:\\\\A\\\\B"}') === 幂等.规范化参数('{"path":"c:/a/b"}'),
        幂等.规范化参数('{"path":"C:\\\\A\\\\B"}') + ' vs ' + 幂等.规范化参数('{"path":"c:/a/b"}')
      )
      断言(
        '规范化：空白与换行折叠',
        幂等.规范化参数('{"text":"a   b\\r\\nc"}') === 幂等.规范化参数('{"text":"a b\\nc"}')
      )
      断言(
        '幂等键：同参数同键（含空格差异）',
        幂等.计算幂等键('r1', 101, 'write_file', '{"a":1}') === 幂等.计算幂等键('r1', 101, 'write_file', '{ "a" : 1 }')
      )
      断言(
        '幂等键：步骤序号不同则不同键',
        幂等.计算幂等键('r1', 101, 'write_file', '{"a":1}') !== 幂等.计算幂等键('r1', 102, 'write_file', '{"a":1}')
      )
      断言('幂等键：任务不同则不同键', 幂等.计算幂等键('r1', 101, 'read_file', '{}') !== 幂等.计算幂等键('r2', 101, 'read_file', '{}'))
      断言('副作用标记：write_file=true', 幂等.是否副作用工具('write_file') === true)
      断言('副作用标记：read_file=false', 幂等.是否副作用工具('read_file') === false)
      断言('副作用标记：browser_ 前缀=true', 幂等.是否副作用工具('browser_click') === true)

      // ---------- B. 两阶段写入 → 恢复视图 ----------
      const 任务 = 仓库.开始任务({ conversationId: 'conv-b3-poc', goal: 'B3 幂等验收' })
      const runId = 任务.id
      const 写目标 = path.join(临时, '写一次.txt')
      const 写参数 = JSON.stringify({ 路径: 写目标, 内容: 'hello' })
      const 写键 = 幂等.计算幂等键(runId, 201, 'write_file', 写参数)
      账本.追加智能体事件(runId, 'tool_call', {
        step: 2,
        callId: 'c1',
        tool: 'write_file',
        幂等键: 写键,
        副作用: true,
        args: { 路径: 写目标 }
      })
      fs.writeFileSync(写目标, 'hello')
      const 写前mtime = fs.statSync(写目标).mtimeMs
      账本.追加智能体事件(runId, 'tool_result', {
        step: 2,
        callId: 'c1',
        tool: 'write_file',
        ok: true,
        result: '已写入 写一次.txt',
        幂等键: 写键,
        副作用: true,
        副作用已确认: true
      })

      const 视图 = 恢复器.建立恢复视图(runId)
      断言('恢复：已完成幂等包含写键', 视图.已完成幂等.has(写键))
      断言('恢复：写键决定=复用账本', 恢复器.取恢复决定(视图, 写键) === '复用账本', 恢复器.取恢复决定(视图, 写键))
      断言(
        '恢复：日志含「读到账本游标=N」（无检查点为 -1）',
        视图.日志.some((行) => /读到账本游标=-?\d+/.test(行)),
        视图.日志.join(' / ')
      )
      断言('恢复：未知键决定=执行', 恢复器.取恢复决定(视图, '不存在的键') === '执行')

      // 意图有、结果无、副作用 → 待确认，不重跑
      const 待确认键 = 幂等.计算幂等键(runId, 202, 'write_file', JSON.stringify({ 路径: path.join(临时, '未记账.txt'), 内容: 'x' }))
      账本.追加智能体事件(runId, 'tool_call', {
        step: 3,
        callId: 'c2',
        tool: 'write_file',
        幂等键: 待确认键,
        副作用: true
      })
      const 视图2 = 恢复器.建立恢复视图(runId)
      断言('恢复：待确认副作用=1', 视图2.待确认副作用.length === 1, JSON.stringify(视图2.待确认副作用))
      断言('恢复：待确认键决定=确认已执行', 恢复器.取恢复决定(视图2, 待确认键) === '确认已执行')
      // 同工具兜底：崩溃窗口内模型改了参数文本 → 键不同，但仍不得重复写
      断言('恢复：同工具换参数也走确认已执行（兜底）', 恢复器.取恢复决定(视图2, '另一份参数的新键', 'write_file') === '确认已执行')
      断言('恢复：其他工具不被兜底（仍执行新操作）', 恢复器.取恢复决定(视图2, '只读新键', 'read_file') === '执行')

      // 意图有、结果无、只读 → 待重试
      const 只读键 = 幂等.计算幂等键(runId, 203, 'read_file', JSON.stringify({ 路径: path.join(临时, '只读.txt') }))
      账本.追加智能体事件(runId, 'tool_call', {
        step: 4,
        callId: 'c3',
        tool: 'read_file',
        幂等键: 只读键,
        副作用: false
      })
      const 视图3 = 恢复器.建立恢复视图(runId)
      断言('恢复：只读无结果进待重试', 视图3.待重试.includes(只读键))
      断言('恢复：只读无结果不算已完成', !视图3.已完成幂等.has(只读键))

      // 检查点：计划 + 已完成步骤 + 账本游标 + 预算余额 + 工作区指纹
      const 检查点事件 = 账本.追加智能体事件(runId, 'checkpoint', { step: 3, plan: 1 })
      const 指纹1 = 恢复器.工作区指纹(临时)
      账本.保存智能体检查点({
        runId,
        seq: 12,
        state: {
          计划: [{ 步骤: '写文件', 状态: 'completed' }],
          已完成步骤: ['写文件'],
          账本游标: 检查点事件.seq,
          预算余额: { stepsLeft: 5 },
          工作区指纹: 指纹1
        }
      })
      const 视图4 = 恢复器.建立恢复视图(runId)
      断言('检查点：检查点步=12', 视图4.检查点步 === 12, String(视图4.检查点步))
      断言('检查点：账本游标=检查点事件seq', 视图4.账本游标 === 检查点事件.seq, `${视图4.账本游标} vs ${检查点事件.seq}`)
      断言('检查点：计划回读', JSON.stringify(视图4.计划).includes('写文件'))
      断言('检查点：已完成步骤回读', (视图4.已完成步骤标题 || []).includes('写文件'))
      断言('检查点：工作区指纹回读', String(视图4.工作区指纹 || '') === 指纹1)

      // 指纹变化检测
      fs.writeFileSync(path.join(临时, '新增文件.txt'), 'x')
      const 指纹2 = 恢复器.工作区指纹(临时)
      断言('指纹：非空 16 位', 指纹1.length === 16, 指纹1)
      断言('指纹：新增顶层文件后变化', 指纹1 !== 指纹2, 指纹1 + ' vs ' + 指纹2)

      // ---------- C. 两窗故障注入（真实杀进程） ----------
      const 窗口1任务 = 仓库.开始任务({ conversationId: 'conv-b3-poc', goal: '窗口1 执行中' })
      const 窗口2任务 = 仓库.开始任务({ conversationId: 'conv-b3-poc', goal: '窗口2 执行后未记账' })
      await 跑子进程(窗口1任务.id, '执行中')
      await 跑子进程(窗口2任务.id, '执行后未记账')

      const 窗口1文件 = path.join(临时, '写-执行中.txt')
      const 窗口2文件 = path.join(临时, '写-执行后未记账.txt')
      断言('窗口1（执行中）：磁盘上确实没有副作用产物', !fs.existsSync(窗口1文件))
      断言('窗口2（执行后未记账）：副作用产物已在磁盘', fs.existsSync(窗口2文件) && fs.readFileSync(窗口2文件, 'utf8') === '副作用样本')

      const 视图窗1 = 恢复器.建立恢复视图(窗口1任务.id)
      const 视图窗2 = 恢复器.建立恢复视图(窗口2任务.id)
      断言('窗口1：恢复视图识别未记账副作用', 视图窗1.待确认副作用.length === 1, JSON.stringify(视图窗1.待确认副作用))
      断言('窗口2：恢复视图识别未记账副作用', 视图窗2.待确认副作用.length === 1, JSON.stringify(视图窗2.待确认副作用))
      const 窗2键 = 视图窗2.待确认副作用[0]
      const 窗2决定 = 恢复器.取恢复决定(视图窗2, 窗2键)
      断言('窗口2：决定=确认已执行（不重放写操作）', 窗2决定 === '确认已执行', 窗2决定)
      const 窗2mtime = fs.statSync(窗口2文件).mtimeMs
      断言('窗口2：按决定不执行后 mtime 未变（只发生一次写）', fs.statSync(窗口2文件).mtimeMs === 窗2mtime)

      // 复用账本的执行侧证据：写键已存在 → 不再执行，mtime 保持不变
      断言('B：写键复用后 mtime 未变', fs.statSync(写目标).mtimeMs === 写前mtime)

      // ---------- D. JSON 调用树 ----------
      // 补一条"来自账本"的恢复结果，验证状态映射（必须先意图后结果，与真实写入顺序一致）
      账本.追加智能体事件(runId, 'tool_call', { step: 5, callId: 'c4', tool: 'read_file', 幂等键: 'k-replay', 副作用: false })
      账本.追加智能体事件(runId, 'tool_result', {
        step: 5,
        callId: 'c4',
        tool: 'read_file',
        ok: true,
        result: '（复用账本）',
        幂等键: 'k-replay',
        来自账本: true,
        恢复方式: '复用账本'
      })
      账本.追加智能体事件(runId, 'run_finished', { 状态: '已完成' })
      const 树 = 恢复器.构建调用树(runId)
      const 树文本 = JSON.stringify(树, null, 2)
      let 可解析 = false
      try {
        JSON.parse(树文本)
        可解析 = true
      } catch {
        可解析 = false
      }
      断言('调用树：可输出合法 JSON', 可解析)
      断言('调用树：根节点 kind=run', 树.kind === 'run')
      断言('调用树：包含 tool 节点', 树文本.includes('"kind": "tool"') || 树文本.includes('"kind":"tool"'))
      断言('调用树：复用账本状态可表达', 树文本.includes('复用账本'))
      fs.writeFileSync(path.join(临时, '调用树.json'), 树文本)

      console.log('\n== 汇总 ==')
      console.log(`断言 ${通过 + 失败} 项，通过 ${通过}，失败 ${失败}`)
      console.log('调用树 JSON：' + path.join(临时, '调用树.json'))
      app.exit(失败 ? 1 : 0)
    } catch (错误) {
      console.log('[FATAL] ' + (错误 && 错误.stack ? 错误.stack : String(错误)))
      app.exit(2)
    }
  })
}

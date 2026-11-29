/**
 * S5-3b 验收：影子会话 + 派生子智能体（桩执行器）+ 工具注册。
 * 用 electron 承载是因为会话仓库 / 工具注册依赖 better-sqlite3 的 ABI。
 * 真实模型执行器不在本脚本里跑（需要用户已配置模型），只验注入桩的整条链路。
 */
const path = require('path')
const fs = require('fs')
const os = require('os')

const 临时根 = fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-spawn-'))
process.env.XM_DATA_ROOT = 临时根

const { app } = require('electron')

const 项 = []
const 断言 = (名, 条件, 附加) => {
  项.push({ 名, 过: !!条件, 附加: 附加 === undefined ? '' : JSON.stringify(附加) })
  console.log(`  ${条件 ? 'PASS' : 'FAIL'} ${名}  ${附加 === undefined ? '' : JSON.stringify(附加)}`)
}

function 造微型源码根() {
  const 根 = path.join(临时根, '源码')
  for (const 目录 of ['主进程', '渲染进程', '共享', '脚本']) {
    fs.mkdirSync(path.join(根, 目录), { recursive: true })
    fs.writeFileSync(path.join(根, 目录, `${目录}示例.ts`), `// ${目录}\nexport const 值 = 1\n`, 'utf8')
  }
  fs.writeFileSync(path.join(根, 'package.json'), JSON.stringify({ name: 'poc-5-spawn', version: '0.0.0' }, null, 2), 'utf8')
  return 根
}

app.whenReady().then(async () => {
  const 主进程根 = path.join(__dirname, '..', '..', 'dist-main', '主进程')
  const 子智能体 = require(path.join(主进程根, '智能体', '子智能体.js'))
  const 会话仓库 = require(path.join(主进程根, '数据层', '会话仓库.js'))
  const 注册 = require(path.join(主进程根, '工具', '注册.js'))
  const 清单 = require(path.join(主进程根, '工具', '清单.js'))

  try {
    // 1. 影子会话：建 → 可见 → 删 → 恢复
    console.log('[1] 影子会话生命周期')
    const 原数 = 会话仓库.列出会话().length
    const 会 = 子智能体.创建影子会话('甲任务')
    断言('影子会话已创建且标题带前缀', 会话仓库.列出会话().some((项) => 项.id === 会.id && 项.title.startsWith('〔子任务〕')), 会.title)
    断言('影子会话默认只读权限', 会.permission === '只读', 会.permission)
    断言('列表数量 +1', 会话仓库.列出会话().length === 原数 + 1)
    子智能体.销毁影子会话(会.id)
    断言('销毁后列表恢复', 会话仓库.列出会话().length === 原数)

    // 2. 桩执行器跑通整条派生链
    console.log('[2] 派生：入口 → 两个隔离副本并行 → 合并')
    const 源码根 = 造微型源码根()
    const 工作区根 = path.join(临时根, '子工作区')
    const 调用 = []
    const 图 = [
      { id: '入口', 目标: '确认要查的范围', 验收标准: '列出两个待查模块', 依赖: [], 工作区模式: '共享只读' },
      { id: '查后端', 目标: '找后端的写入入口', 验收标准: '给出文件与函数名', 依赖: ['入口'], 工作区模式: '隔离副本' },
      { id: '查前端', 目标: '找前端的调用点', 验收标准: '给出文件与行号', 依赖: ['入口'], 工作区模式: '隔离副本' },
      { id: '合并', 目标: '汇总两路结论', 验收标准: '给出 1 条合并结论', 依赖: ['查后端', '查前端'], 工作区模式: '隔离副本' }
    ]
    const 结果 = await 子智能体.派生子智能体({
      源码根,
      工作区根,
      父runId: 'poc-run-1',
      任务图: 图,
      执行器: async (节点, 上下文) => {
        调用.push({ id: 节点.id, 工作区: 上下文.工作区, 隔离: 上下文.隔离, 存在: fs.existsSync(上下文.工作区), 有包描述: fs.existsSync(path.join(上下文.工作区, 'package.json')) })
        await new Promise((解决) => setTimeout(解决, 120))
        return { ok: true, 摘要: `${节点.id} 已查完` }
      }
    })
    断言('整体 ok', 结果.ok === true, 结果.错误)
    断言('四个子任务全部已完成', 结果.子任务.length === 4 && 结果.子任务.every((项) => 项.状态 === '已完成'), 结果.子任务.map((项) => 项.状态))
    断言('子 runId 前缀为 <父>:sub:<节点>', 结果.子任务.every((项) => 项.运行id === `poc-run-1:sub:${项.id}`))
    断言('入口走共享源码根', 调用.find((项) => 项.id === '入口')?.工作区 === 源码根 && 调用.find((项) => 项.id === '入口')?.隔离 === false)
    断言('三个写节点各用自己的副本', new Set(调用.filter((项) => 项.隔离).map((项) => 项.工作区)).size === 3)
    断言('副本里确实有 package.json', 调用.filter((项) => 项.隔离).every((项) => 项.有包描述))
    断言('副本在派生目录下', 调用.filter((项) => 项.隔离).every((项) => 项.工作区.startsWith(path.join(工作区根, 'poc-run-1'))))
    断言('清理记录覆盖三个副本', 结果.清理.length === 3 && 结果.清理.every((项) => 项.已删除))
    断言('清理后副本目录不存在', 调用.filter((项) => 项.隔离).every((项) => !fs.existsSync(项.工作区)))
    断言('摘要被带回来', 结果.子任务.every((项) => 项.摘要.includes('已查完')))
    断言('日志含副本就绪', 结果.日志.some((行) => 行.includes('副本就绪')))

    // 3. 非法图：两个入口
    console.log('[3] 非法任务图')
    const 坏 = await 子智能体.派生子智能体({
      源码根, 工作区根, 父runId: 'poc-run-2',
      任务图: [
        { id: '甲', 目标: 'x', 验收标准: 'y', 依赖: [], 工作区模式: '共享只读' },
        { id: '乙', 目标: 'x', 验收标准: 'y', 依赖: [], 工作区模式: '共享只读' }
      ],
      执行器: async () => ({ ok: true, 摘要: 'x' })
    })
    断言('两个入口被中文拒绝', 坏.ok === false && 坏.错误.some((项) => 项.includes('起点')), 坏.错误)
    断言('非法图不建副本', 坏.清理.length === 0)

    // 4. 并行超限
    console.log('[4] 并行上限')
    const 超 = await 子智能体.派生子智能体({
      源码根, 工作区根, 父runId: 'poc-run-3', 并行上限: 5, 任务图: 图,
      执行器: async () => ({ ok: true, 摘要: 'x' })
    })
    断言('并行 5 被中文拒绝', 超.ok === false && 超.错误.some((项) => 项.includes('并行上限最多')), 超.错误)

    // 5. 工具注册四处对齐
    console.log('[5] spawn_agents 注册')
    const 定义 = 注册.工具定义.find((项) => 项.function.name === 'spawn_agents')
    断言('工具定义存在且必填 tasks', !!定义 && 定义.function.parameters.required.includes('tasks'))
    断言('标准权限可用', 注册.获取可用工具定义('标准').some((项) => 项.function.name === 'spawn_agents'))
    断言('只读权限不可用', !注册.获取可用工具定义('只读').some((项) => 项.function.name === 'spawn_agents'))
    断言('不在只读工具白名单', 注册.是只读工具('spawn_agents') === false)
    const 卡片 = 清单.读取工具卡片().find((项) => 项.名称 === 'spawn_agents')
    断言('工具卡片显示名与分类', !!卡片 && 卡片.显示名 === '派生子智能体' && 卡片.分类 === '智能体', 卡片)
    断言('工具卡片标高风险', !!卡片 && 卡片.风险 === '高风险')

    // 6. 工具层参数中文校验（空 tasks 直接拒绝，不会去调模型）
    console.log('[6] 工具层参数校验')
    const 空 = await 注册.执行工具('spawn_agents', JSON.stringify({ tasks: [] }), {
      conversationId: 'poc-conv', 设置: { workingDir: 源码根 }, 工作目录: 源码根, 权限: '标准',
      请求确认: async () => true
    })
    断言('空 tasks 中文拒绝', 空.ok === false && 空.content.includes('至少包含一个子任务'), 空.content)
    const 缺验收 = await 注册.执行工具('spawn_agents', JSON.stringify({ tasks: [{ id: '甲', goal: '做事' }] }), {
      conversationId: 'poc-conv', 设置: { workingDir: 源码根 }, 工作目录: 源码根, 权限: '标准',
      请求确认: async () => true
    })
    断言('缺 done_when 中文拒绝', 缺验收.ok === false && 缺验收.content.includes('done_when'), 缺验收.content)
  } catch (错误) {
    项.push({ 名: '脚本异常', 过: false, 附加: String(错误 && 错误.stack || 错误) })
    console.log('  FAIL 脚本异常', 错误 && 错误.stack || 错误)
  }

  const 过 = 项.filter((项) => 项.过).length
  console.log(`\n合计 ${项.length} 项，通过 ${过}，失败 ${项.length - 过}`)
  try { fs.rmSync(临时根, { recursive: true, force: true }) } catch { /* 临时目录清理失败不影响判定 */ }
  app.exit(过 === 项.length ? 0 : 1)
})

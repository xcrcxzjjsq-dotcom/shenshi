/**
 * 阶段 5 S5-3 验收：子任务调度器（拓扑推进、并发上限 3、依赖失败中断、超时、停止）。
 * 运行：node docs\audit\poc-5-scheduler.js（纯 node；执行器用可控的假执行器，不调模型）
 */
const path = require('node:path')

const 根 = path.resolve(__dirname, '..', '..')
const { 创建子任务调度器, 子任务并发上限 } = require(path.join(根, 'dist-main', '主进程', '智能体', '调度器.js'))

const 结果 = []
const 断言 = (名称, 通过, 详情 = '') => {
  结果.push({ 名称, 通过 })
  console.log((通过 ? '  PASS ' : '  FAIL ') + 名称 + (详情 ? '  → ' + 详情 : ''))
}
const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 节点 = (id, 依赖 = []) => ({ id, 目标: `做 ${id}`, 验收标准: `跑一次检查 ${id}`, 依赖, 工作区模式: '隔离副本' })

/** 记录真实并发峰值的假执行器 */
function 造执行器(延迟 = 300, 失败集 = new Set()) {
  const 记录 = []
  let 当前 = 0
  let 峰值 = 0
  const 执行器 = async (项) => {
    当前 += 1
    峰值 = Math.max(峰值, 当前)
    记录.push({ id: 项.id, 起: Date.now() })
    await 等(延迟)
    当前 -= 1
    return { ok: !失败集.has(项.id), 摘要: `${项.id} 跑完` }
  }
  return { 执行器, 记录, 峰值: () => 峰值 }
}

async function 主() {
  console.log('\n[1] 并行上限与拓扑')
  const 图 = [节点('入口'), 节点('前端', ['入口']), 节点('后端', ['入口']), 节点('合并', ['前端', '后端'])]
  const 假 = 造执行器(300)
  const 调度 = 创建子任务调度器({ 父runId: 'run-poc5', 任务图: 图, 并行上限: 3, 执行器: 假.执行器 })
  const 起 = Date.now()
  const 结果集 = await 调度.启动()
  const 耗时 = Date.now() - 起
  console.log('  日志：' + 结果集.日志.join(' | '))
  断言('整体 ok', 结果集.ok, 结果集.错误.join('；'))
  断言('全部完成', Object.values(结果集.快照.状态).every((项) => 项 === '已完成'), JSON.stringify(结果集.快照.状态))
  断言('峰值并发 2（入口串行后两个分支并行）', 假.峰值() === 2, String(假.峰值()))
  断言('子 runId 前缀正确', 结果集.快照.父runId === 'run-poc5')
  断言('总耗时≈两批（<1200ms）', 耗时 < 1200, 耗时 + ' ms')

  console.log('\n[2] 并发上限被 clamp / 超限拒绝')
  const 假2 = 造执行器(100, new Set(['a', 'b', 'c']))
  const 调度2 = 创建子任务调度器({
    父runId: 'run-limit',
    任务图: [节点('a', []), 节点('b', ['a']), 节点('c', ['a']), 节点('d', ['b', 'c'])],
    并行上限: 5,
    执行器: 假2.执行器
  })
  const 超限 = await 调度2.启动()
  断言('并行上限 >3 中文拒绝', !超限.ok && 超限.错误[0].includes('最多 3'), 超限.错误.join('；'))

  console.log('\n[3] 依赖失败 → 下游已中断')
  const 假3 = 造执行器(120, new Set(['前端']))
  const 调度3 = 创建子任务调度器({
    父runId: 'run-fail',
    任务图: [节点('入口'), 节点('前端', ['入口']), 节点('后端', ['入口']), 节点('合并', ['前端', '后端'])],
    并行上限: 2,
    执行器: 假3.执行器
  })
  const 失败集 = await 调度3.启动()
  断言('整体 ok=false', !失败集.ok)
  断言('前端失败', 失败集.快照.状态['前端'] === '失败', 失败集.快照.状态['前端'])
  断言('合并被中断', 失败集.快照.状态['合并'] === '已中断', 失败集.快照.状态['合并'])
  断言('日记含中断原因', 失败集.日志.some((项) => 项.includes('因上游失败')), 失败集.日志.filter((项) => 项.includes('上游')).join(' | '))

  console.log('\n[4] 超时')
  const 慢 = async () => {
    await 等(1500)
    return { ok: true, 摘要: '不该走到这里' }
  }
  const 调度4 = 创建子任务调度器({
    父runId: 'run-timeout',
    任务图: [节点('单')],
    并行上限: 1,
    执行器: 慢,
    超时毫秒: 400
  })
  const 超时集 = await 调度4.启动()
  断言('超时判失败', 超时集.快照.状态['单'] === '失败', 超时集.快照.状态['单'])
  断言('超时说明含秒数', 超时集.日志.some((项) => 项.includes('超时')), 超时集.日志.join(' | '))

  console.log('\n[5] 停止')
  const 假5 = 造执行器(800)
  const 调度5 = 创建子任务调度器({
    父runId: 'run-stop',
    任务图: [节点('甲'), 节点('乙', ['甲']), 节点('丙', ['甲'])],
    并行上限: 2,
    执行器: 假5.执行器
  })
  const 停止任务 = 调度5.启动()
  await 等(300)
  调度5.停止()
  const 停止集 = await 停止任务
  断言('停止后非 ok', !停止集.ok)
  断言('未启动的标已取消或中断', ['乙', '丙'].some((id) => 停止集.快照.状态[id] === '已取消' || 停止集.快照.状态[id] === '已中断'), JSON.stringify(停止集.快照.状态))
  断言('停止日志存在', 停止集.日志.some((项) => 项.includes('调度已停止')), 停止集.日志.slice(-1).join(''))

  console.log('\n[6] 非法图不启动任何执行器')
  let 被调用 = 0
  const 调度6 = 创建子任务调度器({
    父runId: 'run-bad',
    任务图: [{ id: '甲', 目标: '', 验收标准: '', 依赖: [], 工作区模式: '隔离副本' }],
    并行上限: 1,
    执行器: async () => {
      被调用 += 1
      return { ok: true, 摘要: '' }
    }
  })
  const 非法 = await 调度6.启动()
  断言('非法图拒绝', !非法.ok && 非法.错误.length > 0, 非法.错误.join('；'))
  断言('执行器未被调用', 被调用 === 0, String(被调用))

  console.log('\n上限常量：' + 子任务并发上限)
  const 失败数 = 结果.filter((项) => !项.通过).length
  console.log('\n合计 ' + 结果.length + ' 项，通过 ' + (结果.length - 失败数) + '，失败 ' + 失败数)
  process.exit(失败数 === 0 ? 0 : 1)
}

主().catch((错误) => {
  console.error('异常：' + (错误 && 错误.stack ? 错误.stack : 错误))
  process.exit(1)
})

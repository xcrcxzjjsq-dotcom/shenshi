import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { 生成任务合同, 预演任务 } from '../../主进程/认知/任务编译器'
import { 分支命中, 替换模板, 校验技能图 } from '../../主进程/认知/技能图'
import { 评估任务复杂度, 构建元认知提示 } from '../../主进程/认知/元认知'
import { 解析工具产物 } from '../../主进程/数据层/产物登记'
import { 验证任务, 验证提示 } from '../../主进程/认知/验证'
import { 创建子任务调度器 } from '../../主进程/智能体/调度器'
import { 归整中断运行 } from '../../主进程/编排/恢复'
import { 最新工具评测, 汇总工具评测 } from '../../共享/工具评测汇总'
import { 生成进化议题, 对比基线 } from '../../共享/进化议题'
import { 生成候选种群 } from '../../主进程/进化/候选'
import type { 智能体子任务 } from '../../共享/多智能体'
import type { 工具评测结果, 任务统计, 进化议题输入, 进化实验基线, 发布效果 } from '../../共享/类型'

test('任务合同：编码修复目标生成测试与文件验收，且预算有上限', () => {
  const 合同 = 生成任务合同({
    目标: '修复登录页的构建错误，补一个回归测试',
    工作目录: 'D:\\项目'
  })
  assert.equal(合同.风险, '中')
  assert.ok(合同.验收标准.some((项) => 项.类型 === '测试'))
  assert.ok(合同.验收标准.some((项) => 项.类型 === '文件'))
  assert.ok(合同.预算.token >= 12_000)
  assert.ok(合同.预算.token <= 160_000)
  assert.ok(合同.约束.length >= 2)
})

test('任务合同：只读取文件不要求产物，附件核对按文本验收', () => {
  const 读合同 = 生成任务合同({
    目标: '读取 D:\\资料\\读取验证.docx、读取验证.xlsx、读取验证.pptx、读取验证.pdf，逐个总结',
    工作目录: 'D:\\资料'
  })
  assert.ok(!读合同.验收标准.some((项) => 项.类型 === '文件'))
  assert.ok(读合同.验收标准.some((项) => 项.类型 === '文本'))

  const 附件合同 = 生成任务合同({ 目标: '总结附件里的关键结论', 有附件: true })
  assert.ok(附件合同.验收标准.some((项) => 项.类型 === '文本' && /附件/.test(项.内容)))
  assert.ok(!附件合同.验收标准.some((项) => 项.类型 === '文件'))
})

test('任务合同：发信与建日程不要求本地文件产物', () => {
  const 日程合同 = 生成任务合同({
    目标: '创建一个日历事件：标题「评审」，开始 2026-12-16T14:00:00+08:00，地点四楼会议室，成功就报告事件地址'
  })
  assert.ok(!日程合同.验收标准.some((项) => 项.类型 === '文件'))
  assert.ok(日程合同.验收标准.some((项) => 项.类型 === '文本'))

  const 邮件合同 = 生成任务合同({ 目标: '发送邮件给 m11@example.com，主题「验证」，正文「测试」' })
  assert.ok(!邮件合同.验收标准.some((项) => 项.类型 === '文件'))

  const 带附件合同 = 生成任务合同({ 目标: '发送会议邮件，并把日程导出为 PDF 文件' })
  assert.ok(带附件合同.验收标准.some((项) => 项.类型 === '文件'))
})

test('任务合同：删除类目标识别为高风险，并保留可回滚标记', () => {
  const 合同 = 生成任务合同({ 目标: '删除 D 盘旧构建目录并清空缓存' })
  assert.equal(合同.风险, '高')
  assert.equal(合同.自主, '确认执行')
  assert.equal(合同.可回滚, false)
})

test('任务预演：写文件与执行命令会抬高影响分和影响范围', () => {
  const 合同 = 生成任务合同({ 目标: '修改配置并执行构建' })
  const 预演 = 预演任务({
    合同,
    步骤: [
      { title: '修改配置', tool: 'coding_patch', input: '{"path":"设置/配置.json"}' },
      { title: '执行构建', tool: 'coding_exec', input: '{"command":"npm run build"}' }
    ]
  })
  assert.ok(预演.风险分 >= 40)
  assert.equal(预演.计划.length, 2)
  assert.ok(预演.影响范围.some((项) => 项.includes('设置/配置.json')))
  assert.ok(预演.影响范围.some((项) => 项.includes('coding_exec')))
  assert.ok(预演.建议.length > 0)
})

test('任务预演：没有计划时给出低置信度，而不是假装确定', () => {
  const 合同 = 生成任务合同({ 目标: '看看这个目录里有什么' })
  const 预演 = 预演任务({ 合同 })
  assert.equal(预演.计划.length, 1)
  assert.ok(预演.置信度 <= 0.5)
  assert.ok(预演.预计步数 >= 1)
})

test('技能图：独立只读可并行，模型和分支按依赖分层，循环依赖被拒绝', () => {
  const 步骤 = [
    { id: 'a', 名称: '读 A', 工具: 'read_file', 参数: '{}', 依赖: [], 副作用: '只读', 超时毫秒: 1000, 重试: 0 },
    { id: 'b', 名称: '读 B', 工具: 'read_file', 参数: '{}', 依赖: [], 副作用: '只读', 超时毫秒: 1000, 重试: 0 },
    { id: 'c', 类型: '模型' as const, 名称: '总结', 工具: '', 参数: '{}', 提示: '总结 {{输入}}', 依赖: ['a', 'b'], 副作用: '只读' as const, 超时毫秒: 1000, 重试: 0 },
    { id: 'd', 类型: '分支' as const, 名称: '判断', 工具: '', 参数: '{}', 分支: { 步骤: 'c', 包含: '成功' }, 依赖: ['c'], 副作用: '只读' as const, 超时毫秒: 1000, 重试: 0 },
    { id: 'e', 名称: '收尾', 工具: 'read_file', 参数: '{}', 依赖: ['d'], 副作用: '只读', 超时毫秒: 1000, 重试: 0 }
  ]
  const 图 = 校验技能图(步骤 as never)
  assert.equal(图.ok, true)
  assert.deepEqual(图.层[0], ['a', 'b'])
  assert.deepEqual(图.层[1], ['c'])
  assert.deepEqual(图.层[2], ['d'])
  assert.deepEqual(图.层[3], ['e'])
})

test('技能图：分支必须依赖被判断步骤，模板与条件按输入求值', () => {
  const 环 = 校验技能图([
    { id: 'a', 名称: 'A', 工具: 'read_file', 参数: '{}', 依赖: ['a'], 副作用: '只读', 超时毫秒: 1000, 重试: 0 }
  ] as never)
  assert.equal(环.ok, false)
  const 缺依赖 = 校验技能图([
    { id: 'a', 名称: 'A', 工具: 'read_file', 参数: '{}', 依赖: [], 副作用: '只读', 超时毫秒: 1000, 重试: 0 },
    { id: 'b', 类型: '分支' as const, 名称: 'B', 工具: '', 参数: '{}', 分支: { 步骤: 'a', 等于: 'x' }, 依赖: [], 副作用: '只读' as const, 超时毫秒: 1000, 重试: 0 }
  ] as never)
  assert.equal(缺依赖.ok, false)
  assert.equal(替换模板('输入={{输入}}，上一步={{上一步}}', '目标', '结果', {}), '输入=目标，上一步=结果')
  assert.equal(分支命中({ id: 'b', 名称: 'B', 类型: '分支', 工具: '', 参数: '{}', 分支: { 步骤: 'a', 包含: '成功' }, 依赖: ['a'], 副作用: '只读', 超时毫秒: 1000, 重试: 0 }, { a: '执行成功' }), true)
  assert.equal(分支命中({ id: 'b', 名称: 'B', 类型: '分支', 工具: '', 参数: '{}', 分支: { 步骤: 'a', 包含: '成功' }, 依赖: ['a'], 副作用: '只读', 超时毫秒: 1000, 重试: 0 }, { a: '失败' }), false)
})

test('元认知：复杂目标与高风险合同抬升复杂度，并生成可执行策略', () => {
  const 合同 = 生成任务合同({ 目标: '重构网关并迁移数据库，同时补全量回归测试和部署脚本' })
  const 预演 = 预演任务({ 合同 })
  const 调度 = 评估任务复杂度({ 目标: 合同.目标, 合同, 预演, 工具数: 6, 步骤数: 8 })
  assert.equal(调度.复杂度, '复杂')
  assert.ok(调度.分数 >= 60)
  assert.ok(调度.因素.length >= 2)
  assert.ok(调度.策略.includes('可验收'))
  assert.ok(构建元认知提示(调度).includes('元认知调度'))
})

test('元认知：轻任务不强行扩写，策略保持最小动作', () => {
  const 调度 = 评估任务复杂度({ 目标: '看一下这个文件', 工具数: 1, 步骤数: 1 })
  assert.equal(调度.复杂度, '轻')
  assert.equal(调度.建议反思, false)
  assert.equal(构建元认知提示(调度), '')
})

function 合成任务(计划状态: 'completed' | 'pending', 覆盖: Record<string, unknown> = {}) {
  return {
    id: '',
    conversationId: '',
    conversationTitle: '',
    goal: '回答一个普通问题',
    status: '运行中',
    plan: [{ 步骤: '完成回答', 状态: 计划状态 }],
    summary: '',
    model: '',
    source: '对话',
    orchestrationId: '',
    startedAt: 0,
    endedAt: 0,
    stepsCount: 0,
    failedSteps: 0,
    artifactsCount: 0,
    steps: [],
    artifacts: [],
    ...覆盖
  } as never
}

test('验证器：计划收束且回答可交付时通过，并给出 100 分', () => {
  const 结果 = 验证任务({ runId: '', 回答: '这是可以直接交付给用户的完整回答。', 任务: 合成任务('completed') })
  assert.equal(结果.通过, true)
  assert.equal(结果.分数, 100)
  assert.equal(验证提示(结果), '')
})

test('验证器：计划仍有未完成项时拒绝放行，并给出可读原因', () => {
  const 结果 = 验证任务({ runId: '', 回答: '这是可以直接交付给用户的完整回答。', 任务: 合成任务('pending') })
  assert.equal(结果.通过, false)
  assert.ok(结果.分数 < 100)
  assert.ok(结果.检查.some((项) => 项.名称 === '计划已收束' && !项.通过))
  assert.ok(验证提示(结果).includes('计划已收束'))
})

test('验证器：空回答不能靠其他检查洗白', () => {
  const 结果 = 验证任务({ runId: '', 回答: '   ', 任务: 合成任务('completed') })
  assert.equal(结果.通过, false)
  assert.ok(结果.检查.some((项) => 项.名称 === '有可交付回答' && !项.通过))
})

test('产物解析：文档工具按真实文件补后缀并声明产物，预览补丁不登记', () => {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-art-'))
  try {
    const 文件 = path.join(根, '报告.docx')
    fs.writeFileSync(文件, '真实内容')
    const 结果 = 解析工具产物({
      工具: 'write_docx',
      参数文本: JSON.stringify({ path: path.join(根, '报告') }),
      结果: { ok: true, content: 'ok', artifacts: [{ path: path.join(根, '报告') }] },
      工作目录: 根
    })
    assert.equal(结果.length, 1)
    assert.equal(结果[0].path, 文件)
    assert.equal(结果[0].kind, '文件')
    assert.ok((结果[0].size || 0) > 0)

    const 预览 = 解析工具产物({
      工具: 'coding_patch',
      参数文本: JSON.stringify({ path: 'a.ts', previewOnly: true }),
      结果: { ok: true, content: '预览' },
      编码根: 根
    })
    assert.equal(预览.length, 0)
  } finally {
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('验证器：文件验收只认真实可读产物，空表/缺失/空文件都拒绝', () => {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-verify-'))
  try {
    const 文件 = path.join(根, '交付.docx')
    fs.writeFileSync(文件, '真实内容')
    const 合同 = {
      验收标准: [{ 类型: '文件' as const, 内容: '目标文件存在、内容可读，并给出变更位置或产物路径', 必达: true }]
    }
    const 通过任务 = 合成任务('completed', {
      contract: 合同,
      artifacts: [{ id: 'a', runId: 'r', stepId: '', kind: '文件', path: 文件, size: fs.statSync(文件).size, createdAt: Date.now() }]
    })
    const 通过 = 验证任务({ runId: '', 回答: '报告已生成，文件路径已给出，可以直接交付。', 任务: 通过任务 })
    assert.equal(通过.通过, true)
    assert.ok(通过.检查.some((项) => 项.名称 === '验收：文件' && 项.通过 && 项.说明.includes('真实存在且可读')))

    const 空表 = 验证任务({ runId: '', 回答: '报告已生成，文件路径已给出，可以直接交付。', 任务: 合成任务('completed', { contract: 合同 }) })
    assert.equal(空表.通过, false, '产物表为空时不能靠“文件/产物”字样通过')

    const 缺失 = 验证任务({
      runId: '',
      回答: '报告已生成，文件路径已给出，可以直接交付。',
      任务: 合成任务('completed', {
        contract: 合同,
        artifacts: [{ id: 'a', runId: 'r', stepId: '', kind: '文件', path: path.join(根, '不存在.docx'), size: 10, createdAt: Date.now() }]
      })
    })
    assert.equal(缺失.通过, false)
    assert.ok(验证提示(缺失).includes('验收：文件'))

    const 空文件 = path.join(根, '空.docx')
    fs.writeFileSync(空文件, '')
    const 空 = 验证任务({
      runId: '',
      回答: '报告已生成，文件路径已给出，可以直接交付。',
      任务: 合成任务('completed', {
        contract: 合同,
        artifacts: [{ id: 'a', runId: 'r', stepId: '', kind: '文件', path: 空文件, size: 0, createdAt: Date.now() }]
      })
    })
    assert.equal(空.通过, false)
  } finally {
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('验证器：验收标准写了具体文件名时必须和产物对得上', () => {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-verify-name-'))
  try {
    const 文件 = path.join(根, '实际交付.docx')
    fs.writeFileSync(文件, '真实内容')
    const 合同 = {
      验收标准: [{ 类型: '文件' as const, 内容: '生成「另一个名字.docx」并给出路径', 必达: true }]
    }
    const 结果 = 验证任务({
      runId: '',
      回答: '已生成文档并给出产物路径。',
      任务: 合成任务('completed', {
        contract: 合同,
        artifacts: [{ id: 'a', runId: 'r', stepId: '', kind: '文件', path: 文件, size: fs.statSync(文件).size, createdAt: Date.now() }]
      })
    })
    assert.equal(结果.通过, false)
    assert.ok(验证提示(结果).includes('找不到验收要求的路径'))
  } finally {
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('子任务调度器：独立只读子任务真的并发执行，且不超过并行上限', async () => {
  let 运行中 = 0
  let 峰值 = 0
  const 图: 智能体子任务[] = [
    { id: 'a', 目标: '读取入口', 验收标准: '返回入口内容', 依赖: [], 工作区模式: '共享只读' },
    { id: 'b', 目标: '读取 B', 验收标准: '返回 B 的结果', 依赖: ['a'], 工作区模式: '共享只读' },
    { id: 'c', 目标: '读取 C', 验收标准: '返回 C 的结果', 依赖: ['a'], 工作区模式: '共享只读' }
  ]
  const 跑 = async (节拍: number) => {
    运行中 += 1
    峰值 = Math.max(峰值, 运行中)
    await new Promise((解决) => setTimeout(解决, 节拍))
    运行中 -= 1
    return { ok: true, 摘要: '完成' }
  }
  const 调度 = 创建子任务调度器({
    父runId: '并发样本',
    任务图: 图,
    并行上限: 2,
    超时毫秒: 5000,
    执行器: async (节点) => 跑(节点.id === 'a' ? 40 : 70)
  })
  const 起 = Date.now()
  const 结果 = await 调度.启动()
  const 耗时 = Date.now() - 起
  assert.equal(结果.ok, true)
  assert.equal(峰值, 2)
  // 真正的并发证据是峰值 2；墙钟时间只做宽松上限，避免 CI/杀毒扫描把 160ms 打成偶发失败。
  assert.ok(耗时 < 1000, `两个只读子任务应并发启动，实际 ${耗时}ms`)

  // 上限 1 时退化为串行，证明并发不是假象
  运行中 = 0
  峰值 = 0
  const 串行调度 = 创建子任务调度器({
    父runId: '串行样本',
    任务图: 图,
    并行上限: 1,
    超时毫秒: 5000,
    执行器: async (节点) => 跑(节点.id === 'a' ? 40 : 70)
  })
  const 串行起 = Date.now()
  const 串行结果 = await 串行调度.启动()
  const 串行耗时 = Date.now() - 串行起
  assert.equal(串行结果.ok, true)
  assert.equal(峰值, 1)
  assert.ok(串行耗时 >= 170, `上限 1 时应串行约 180ms，实际 ${串行耗时}ms`)
})

test('编排中断归整：运行中与等待审批落失败，待办跳过，完成节点保持原样', () => {
  const 原 = {
    完成: { id: '完成', 状态: '已完成' as const, 输出: 'ok', 耗时毫秒: 12, 开始于: 1000, 结束于: 1012 },
    运行: { id: '运行', 状态: '运行中' as const, 输出: '', 耗时毫秒: 0, 开始于: 1000 },
    审批: { id: '审批', 状态: '等待审批' as const, 输出: '', 耗时毫秒: 0, 开始于: 1100 },
    待办: { id: '待办', 状态: '待办' as const, 输出: '', 耗时毫秒: 0 }
  }
  const 归整 = 归整中断运行(原, ['开始', '审批：等待审批'], 5000, '应用重启')
  assert.equal(归整.节点结果.完成.状态, '已完成')
  assert.equal(归整.节点结果.完成.输出, 'ok')
  assert.equal(归整.节点结果.运行.状态, '失败')
  assert.equal(归整.节点结果.运行.错误, '应用重启')
  assert.equal(归整.节点结果.运行.结束于, 5000)
  assert.equal(归整.节点结果.审批.状态, '失败')
  assert.equal(归整.节点结果.审批.错误, '应用重启')
  assert.equal(归整.节点结果.待办.状态, '已跳过')
  assert.equal(归整.节点结果.待办.错误, '运行已中断，节点未启动')
  assert.deepEqual(归整.日志, ['开始', '审批：等待审批', '启动清理：未完成节点不再继续（应用重启）。'])
  // 纯函数：不能把原运行记录里的节点状态改掉
  assert.equal(原.运行.状态, '运行中')
  assert.equal(原.审批.状态, '等待审批')
})

test('编排中断归整：空记录只补一条中断日志', () => {
  const 归整 = 归整中断运行(undefined, null, 7000)
  assert.deepEqual(归整.节点结果, {})
  assert.equal(归整.日志.length, 1)
  assert.match(归整.日志[0], /应用重启/)
})

test('工具评测汇总：同一用例只保留最新一次，通过率按最新结果算', () => {
  const 结果: 工具评测结果[] = [
    { id: 'a1', 用例: '读文件', 提示词: '', 期望: 'read_file', 实际: 'read_file', 正确: true, 耗时: 30, 错误: '', 时间: 100 },
    { id: 'b1', 用例: '列目录', 提示词: '', 期望: 'list_dir', 实际: 'read_file', 正确: false, 耗时: 40, 错误: '', 时间: 110 },
    { id: 'a2', 用例: '读文件', 提示词: '', 期望: 'read_file', 实际: 'list_dir', 正确: false, 耗时: 50, 错误: '选错', 时间: 120 },
    { id: 'b2', 用例: '列目录', 提示词: '', 期望: 'list_dir', 实际: 'list_dir', 正确: true, 耗时: 60, 错误: '', 时间: 130 }
  ]
  const 最新 = 最新工具评测(结果)
  assert.equal(最新.length, 2)
  assert.equal(最新[0].用例, '列目录')
  assert.equal(最新[0].正确, true)
  assert.equal(最新[1].用例, '读文件')
  assert.equal(最新[1].正确, false)
  const 汇总 = 汇总工具评测(结果)
  assert.equal(汇总.通过, 1)
  assert.equal(汇总.总数, 2)
  assert.equal(汇总.通过率, 50)
  assert.equal(汇总.最近时间, 130)
})

test('工具评测汇总：没有记录时通过率为 null，不显示成 0%', () => {
  const 汇总 = 汇总工具评测([])
  assert.equal(汇总.最新.length, 0)
  assert.equal(汇总.通过, 0)
  assert.equal(汇总.总数, 0)
  assert.equal(汇总.通过率, null)
  assert.equal(汇总.最近时间, 0)
})

const 诊断统计: 任务统计 = {
  total: 100,
  success: 88,
  failed: 12,
  stopped: 0,
  running: 0,
  successRate: 88,
  avgDurationMs: 8_800
}

test('进化议题：失败运行与工具失败分别生成有证据的目标草案', () => {
  const 输入: 进化议题输入 = {
    统计: 诊断统计,
    异常: [{ id: 'run-1', 标题: '登录修复失败', 状态: '失败', 失败步数: 2, 时间: 2000 }],
    评测: [
      { id: 'e0', 用例: '列目录', 期望: 'list_directory', 实际: 'list_directory', 正确: true, 错误: '', 时间: 1000 },
      { id: 'e1', 用例: '列目录', 期望: 'list_directory', 实际: 'web_search', 正确: false, 错误: '选错工具', 时间: 2100 },
      { id: 'e2', 用例: '写文件', 期望: 'write_file', 实际: 'write_file', 正确: true, 错误: '', 时间: 2200 },
      { id: 'e3', 用例: '编码执行', 期望: 'coding_run', 实际: 'coding_patch', 正确: false, 错误: '选错工具', 时间: 2300 }
    ]
  }
  const 议题 = 生成进化议题(输入, 5000)
  assert.equal(议题.length, 2)
  const 稳定 = 议题.find((项) => 项.类型 === '运行稳定性')
  assert.ok(稳定)
  assert.equal(稳定?.优先级, '高')
  assert.ok(稳定?.依据.some((项) => 项.标题 === '登录修复失败'))
  assert.match(稳定?.目标 || '', /登录修复失败/)
  const 选择 = 议题.find((项) => 项.类型 === '工具选择')
  assert.ok(选择)
  assert.equal(选择?.指标.评测总数, 3)
  assert.equal(选择?.指标.评测通过, 1)
  assert.equal(选择?.指标.评测通过率, 33.3)
  assert.match(选择?.目标 || '', /列目录/)
  assert.match(选择?.目标 || '', /编码执行/)
  assert.ok((选择?.建议验证 || []).some((项) => /通过率/.test(项)))
})

test('进化议题：全部正常时不制造低质量议题', () => {
  const 输入: 进化议题输入 = {
    统计: { ...诊断统计, failed: 0, success: 100, successRate: 100 },
    异常: [],
    评测: [{ id: 'e1', 用例: '列目录', 期望: 'list_directory', 实际: 'list_directory', 正确: true, 错误: '', 时间: 1000 }]
  }
  assert.deepEqual(生成进化议题(输入, 5000), [])
})

test('进化议题：历史遗留用例不参与当前通过率', () => {
  const 输入: 进化议题输入 = {
    统计: { ...诊断统计, failed: 0, success: 100, successRate: 100 },
    异常: [],
    评测: [{ id: 'old', 用例: '读文件', 期望: 'read_file', 实际: 'list_dir', 正确: false, 错误: '', 时间: 1000 }]
  }
  assert.deepEqual(生成进化议题(输入, 5000), [])
})

test('进化议题：最近发布效果变差会生成高优先级发布回归议题', () => {
  const 基线 = { ...诊断统计, total: 20, success: 18, successRate: 90, at: 1000 }
  const 发布后 = { ...基线, total: 26, success: 19, successRate: 73.1, at: 2000 }
  const 效果: 发布效果 = {
    id: '发布-1',
    版本id: '1.20.0-test',
    基线,
    发布后,
    新样本: 6,
    基线成功率: 90,
    发布后成功率: 16.7,
    成功率差: -73.3,
    结论: '变差',
    说明: '发布后新增 6 次运行，成功率明显下降',
    时间: 2000
  }
  const 议题 = 生成进化议题({
    统计: { ...诊断统计, failed: 0, success: 100, successRate: 100 },
    异常: [],
    评测: [],
    最近发布效果: 效果
  }, 5000)
  assert.equal(议题.length, 1)
  assert.equal(议题[0].id, '议题-发布回归')
  assert.equal(议题[0].优先级, '高')
  assert.match(议题[0].目标, /复现/)
  assert.ok(议题[0].依据.some((项) => 项.类别 === '发布' && 项.引用id === '发布-1'))
})

test('进化议题：发布效果改善不会制造回归议题', () => {
  const 效果: 发布效果 = {
    id: '发布-2',
    版本id: '1.20.0-good',
    基线: { ...诊断统计, at: 1000 },
    发布后: { ...诊断统计, at: 2000 },
    新样本: 10,
    基线成功率: 88,
    发布后成功率: 96,
    成功率差: 8,
    结论: '改善',
    说明: '成功率提升',
    时间: 2000
  }
  const 议题 = 生成进化议题({
    统计: { ...诊断统计, failed: 0, success: 100, successRate: 100 },
    异常: [],
    评测: [],
    最近发布效果: 效果
  }, 5000)
  assert.deepEqual(议题, [])
})

test('进化指标对比：同口径差值保留正负号，未测通过率不伪造 0', () => {
  const 前: 进化实验基线 = {
    采集时间: 1000,
    总运行: 20,
    成功率: 80,
    失败: 4,
    运行中: 0,
    平均耗时毫秒: 5000,
    评测通过: 10,
    评测总数: 13,
    评测通过率: 76.9
  }
  const 后: 进化实验基线 = {
    ...前,
    采集时间: 2000,
    成功率: 90.5,
    失败: 2,
    评测通过: 12,
    评测通过率: 92.3
  }
  assert.deepEqual(对比基线(前, 后), {
    失败变化: -2,
    成功率变化: 10.5,
    评测通过变化: 2,
    评测通过率变化: 15.4
  })
  assert.deepEqual(对比基线({ ...前, 评测通过率: null }, 后), {
    失败变化: -2,
    成功率变化: 10.5,
    评测通过变化: 2,
    评测通过率变化: null
  })
})

test('运行稳定性议题：源码副本可用时生成沙箱 ACL 真实候选', () => {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-p32-acl-'))
  try {
    const 沙箱目录 = path.join(根, '资源', '沙箱')
    fs.mkdirSync(沙箱目录, { recursive: true })
    const 超时旧 = `        if (!p.WaitForExit(8000))
        {
            try { p.Kill(); } catch { }
            输出 = "icacls 超时（8s）";
            return 124;
        }`
    const 常量旧 = `    static int 运行Icacls(string 路径, string 参数, out string 输出)`
    const 判定旧 = `    static bool 工作区已授权(string 路径, string sidText)
    {
        string 输出;
        int 退出码 = 运行Icacls(路径, "/Q", out 输出);
        return 退出码 == 0 && 输出.IndexOf(sidText, StringComparison.OrdinalIgnoreCase) >= 0;
    }`
    fs.writeFileSync(path.join(沙箱目录, '沙箱启动器.cs'), `${常量旧}\n${超时旧}\n${判定旧}\n`, 'utf8')
    const 候选们 = 生成候选种群({
      失败轨迹: '运行稳定性：run_command 工作区授权失败；icacls 退出码 124 / 8s 超时',
      源码根: 根,
      数量: 3
    })
    assert.equal(候选们.length, 1)
    const 候选 = 候选们[0]
    assert.equal(候选.目标路径, '资源/沙箱/沙箱启动器.cs')
    assert.equal(候选.层级, 'L3')
    assert.ok(候选.源码.includes('const int ICLAS超时毫秒 = 30000;'))
    assert.ok(候选.源码.includes('p.WaitForExit(ICLAS超时毫秒)'))
    assert.ok(候选.源码.includes('Directory.GetAccessControl(路径)'))
    assert.ok(候选.最小单测.length >= 5)
    assert.ok(候选.最小单测.every((项) => 项.实际 === 项.期望))
    const 泛化 = 生成候选种群({
      失败轨迹: '运行稳定性：修复最近异常运行中的可复现失败',
      源码根: 根,
      数量: 3
    })
    assert.notEqual(泛化[0].目标路径, '资源/沙箱/沙箱启动器.cs')
    assert.equal(泛化.length, 3)
    const 证据命中 = 生成候选种群({
      目标: '运行稳定性：修复最近异常运行中的可复现失败',
      失败轨迹: 'run_command 工作区授权失败：icacls 退出码 124，8s 超时',
      源码根: 根,
      数量: 3
    })
    assert.equal(证据命中.length, 1)
    assert.equal(证据命中[0].目标路径, '资源/沙箱/沙箱启动器.cs')
  } finally {
    fs.rmSync(根, { recursive: true, force: true })
  }
})
test('工具选择议题：源码副本可用时生成真实代码候选，不拿说明型候选凑数', () => {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-p32-'))
  try {
    const 工具目录 = path.join(根, '主进程', '工具')
    fs.mkdirSync(工具目录, { recursive: true })
    const 旧Git = '只读查看编码工作区的 Git 状态、单文件差异、提交历史和提交详情。'
    const 旧多文件 = '一次精确修改编码工作区里的多个文件。'
    fs.writeFileSync(
      path.join(工具目录, '注册.ts'),
      `const Git描述 = '${旧Git}'\nconst 多文件描述 = '${旧多文件}'\n`,
      'utf8'
    )
    const 候选们 = 生成候选种群({
      失败轨迹: '工具选择：编码Git历史未调用工具；编码批量替换误选 coding_patch',
      源码根: 根,
      数量: 3
    })
    assert.equal(候选们.length, 1)
    const 候选 = 候选们[0]
    assert.equal(候选.目标路径, '主进程/工具/注册.ts')
    assert.equal(候选.层级, 'L3')
    assert.match(候选.源码, /action=log\/show/)
    assert.match(候选.源码, /批量\/多文件替换/)
    assert.ok(候选.最小单测.length >= 4)
    assert.ok(候选.最小单测.every((项) => 项.实际 === 项.期望))
  } finally {
    fs.rmSync(根, { recursive: true, force: true })
  }
})



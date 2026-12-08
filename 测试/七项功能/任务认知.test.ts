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

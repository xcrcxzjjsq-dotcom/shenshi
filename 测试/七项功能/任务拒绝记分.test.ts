import assert from 'node:assert/strict'
import test from 'node:test'
import { 验证任务 } from '../../主进程/认知/验证'
import type { 任务运行记录, 任务步骤记录 } from '../../共享/类型'
import type { 任务合同 } from '../../共享/认知'

const 合同: 任务合同 = {
  目标: '跑一条命令',
  验收标准: [],
  约束: [],
  假设: [],
  风险: '低',
  可回滚: true,
  预算: { token: 0, 分钟: 0, 步数: 1 },
  自主: '确认执行',
  必需工具: [],
  禁止效果: [],
  来源: '测试',
  创建时间: 0
}

function 造任务(步骤: 任务步骤记录[]): 任务运行记录 {
  return {
    id: 'run-测试',
    conversationId: '会话-测试',
    conversationTitle: '拒绝记分',
    goal: '跑一条命令',
    status: '已完成',
    plan: [],
    summary: '',
    model: '测试模型',
    source: '对话',
    orchestrationId: '',
    contract: 合同,
    startedAt: 0,
    endedAt: 0,
    stepsCount: 步骤.length,
    failedSteps: 步骤.filter((项) => 项.status === '失败').length,
    artifactsCount: 0,
    steps: 步骤
  }
}

function 造步骤(补: Partial<任务步骤记录> = {}): 任务步骤记录 {
  return {
    id: 'step-1',
    runId: 'run-测试',
    seq: 1,
    title: 'run_command',
    tool: 'run_command',
    callId: 'call-1',
    status: '失败',
    input: 'cmd /c echo hi',
    result: '⛔ 行为规则沙箱拒绝 run_command：工作区授权失败',
    error: '⛔ 行为规则沙箱拒绝 run_command：工作区授权失败',
    attempt: 1,
    startedAt: 0,
    endedAt: 1,
    ...补
  }
}

test('沙箱拒绝不算工具失败，必达项仍通过', () => {
  const 结果 = 验证任务({
    runId: '',
    回答: '已经给出足够长的可交付回答。',
    任务: 造任务([造步骤({ 拒绝: true })])
  })
  const 检查 = 结果.检查.find((项) => 项.名称 === '工具步骤无失败')
  assert.equal(检查?.通过, true)
  assert.equal(结果.通过, true)
  const 拒绝记账 = 结果.检查.find((项) => 项.名称 === '被拒绝步骤单独记账')
  assert.equal(拒绝记账?.通过, true)
  assert.equal(拒绝记账?.必达, false)
  assert.match(拒绝记账?.说明 || '', /1 个步骤被沙箱或用户拒绝/)
})

test('同样一条失败步骤，没标拒绝就必须判失败', () => {
  const 结果 = 验证任务({
    runId: '',
    回答: '已经给出足够长的可交付回答。',
    任务: 造任务([造步骤()])
  })
  const 检查 = 结果.检查.find((项) => 项.名称 === '工具步骤无失败')
  assert.equal(检查?.通过, false)
  assert.equal(结果.通过, false)
  assert.equal(结果.检查.some((项) => 项.名称 === '被拒绝步骤单独记账'), false)
})

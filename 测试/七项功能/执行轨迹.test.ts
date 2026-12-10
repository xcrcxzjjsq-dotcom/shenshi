import assert from 'node:assert/strict'
import test from 'node:test'
import {
  轨迹工具数,
  轨迹模型数,
  轨迹耗时毫秒,
  轨迹运行状态,
  轨迹token文字,
  分组轨迹阶段,
  索引轨迹工具,
  构建轨迹回放,
  构建轨迹泳道,
  解析轨迹分叉点
} from '../../共享/执行轨迹'
import type { 执行轨迹, 执行轨迹步骤, 消息 } from '../../共享/类型'

function 造步骤(补: Partial<执行轨迹步骤> & Pick<执行轨迹步骤, 'id' | '序号' | '工具'>): 执行轨迹步骤 {
  return {
    标题: 补.工具 === '模型' ? `第 ${补.序号 / 100} 步 · 模型推理` : 补.工具,
    调用id: '',
    状态: '完成',
    参数: '',
    结果: '',
    错误: '',
    尝试: 1,
    ...补
  }
}

function 造轨迹(补: Partial<执行轨迹> = {}): 执行轨迹 {
  return {
    id: 'run-1',
    会话id: '会话-1',
    目标: '测试',
    状态: '成功',
    模型: '模型-A',
    开始: 1000,
    结束: 5000,
    步骤: [
      造步骤({ id: 'm1', 序号: 100, 工具: '模型', 开始: 1000, 结束: 1800 }),
      造步骤({ id: 't1', 序号: 101, 工具: 'read_file', 调用id: 'call-1', 开始: 1800, 结束: 2200 }),
      造步骤({ id: 'm2', 序号: 200, 工具: '模型', 开始: 2200, 结束: 4200 }),
      造步骤({ id: 't2', 序号: 201, 工具: 'run_command', 调用id: 'call-2', 开始: 4200, 结束: 5000 })
    ],
    产物数: 1,
    用量: { 输入tokens: 1200, 输出tokens: 300, 总tokens: 1500, 估算: false },
    ...补
  }
}

test('轨迹按模型步骤分组，工具步骤归到所属阶段', () => {
  const 阶段 = 分组轨迹阶段(造轨迹())
  assert.equal(阶段.length, 2)
  assert.equal(阶段[0].模型?.id, 'm1')
  assert.deepEqual(阶段[0].工具.map((项) => 项.id), ['t1'])
  assert.equal(阶段[1].模型?.id, 'm2')
  assert.deepEqual(阶段[1].工具.map((项) => 项.id), ['t2'])
})

test('轨迹统计只数工具步骤，模型步骤单独计数', () => {
  const 轨迹 = 造轨迹()
  assert.equal(轨迹工具数(轨迹), 2)
  assert.equal(轨迹模型数(轨迹), 2)
  assert.equal(轨迹工具数(null), 0)
  assert.equal(轨迹模型数(undefined), 0)
})

test('耗时优先取真实结束时间，运行中按当前时间兜底', () => {
  assert.equal(轨迹耗时毫秒(造轨迹()), 4000)
  assert.equal(轨迹耗时毫秒(造轨迹({ 结束: undefined }), 6000), 5000)
  assert.equal(轨迹耗时毫秒(null), 0)
})

test('运行状态兼容成功、失败、已停止与运行中', () => {
  assert.equal(轨迹运行状态(造轨迹({ 状态: '成功' })), '完成')
  assert.equal(轨迹运行状态(造轨迹({ 状态: '失败' })), '失败')
  assert.equal(轨迹运行状态(造轨迹({ 状态: '已停止' })), '已停止')
  assert.equal(轨迹运行状态(造轨迹({ 状态: '运行中' })), '运行')
  assert.equal(轨迹运行状态(null), '完成')
})

test('token 文案在千位与百万位压缩，避免撑开过程卡', () => {
  assert.equal(轨迹token文字(0), '0')
  assert.equal(轨迹token文字(999), '999')
  assert.equal(轨迹token文字(1500), '1.5k')
  assert.equal(轨迹token文字(12000), '12k')
  assert.equal(轨迹token文字(1500000), '1.5m')
})

test('工具调用索引只收工具步骤，同一个 callId 保留最后一条', () => {
  const 轨迹 = 造轨迹({
    步骤: [
      造步骤({ id: 'm1', 序号: 100, 工具: '模型' }),
      造步骤({ id: 't1', 序号: 101, 工具: 'read_file', 调用id: 'call-1', 状态: '失败' }),
      造步骤({ id: 't1b', 序号: 102, 工具: 'read_file', 调用id: 'call-1', 状态: '完成' })
    ]
  })
  const 索引 = 索引轨迹工具(轨迹)
  assert.equal(索引.size, 1)
  assert.equal(索引.get('call-1')?.id, 't1b')
  assert.equal(索引.has(''), false)
})

test('回放帧按序号排序，时间相对运行开始，类型区分模型与工具', () => {
  const 帧 = 构建轨迹回放(造轨迹())
  assert.deepEqual(帧.map((项) => 项.步骤.id), ['m1', 't1', 'm2', 't2'])
  assert.deepEqual(帧.map((项) => 项.序号), [1, 2, 3, 4])
  assert.deepEqual(帧.map((项) => 项.类型), ['模型', '工具', '模型', '工具'])
  assert.deepEqual(帧.map((项) => 项.距开始), [0, 800, 1200, 3200])
  assert.deepEqual(帧.map((项) => 项.耗时), [800, 400, 2000, 800])
})

test('回放帧缺时间时归零，空轨迹返回空数组', () => {
  const 帧 = 构建轨迹回放(
    造轨迹({
      开始: undefined,
      步骤: [造步骤({ id: 'm1', 序号: 1, 工具: '模型', 开始: undefined, 结束: undefined })]
    })
  )
  assert.equal(帧.length, 1)
  assert.equal(帧[0].距开始, 0)
  assert.equal(帧[0].耗时, 0)
  assert.deepEqual(构建轨迹回放(null), [])
  assert.deepEqual(构建轨迹回放(造轨迹({ 步骤: [] })), [])
})

test('并发只读工具落到不同泳道，并标出并发路数', () => {
  const 轨迹 = 造轨迹({
    开始: 1000,
    结束: 5000,
    步骤: [
      造步骤({ id: 'm1', 序号: 100, 工具: '模型', 开始: 1000, 结束: 1800 }),
      造步骤({ id: 't1', 序号: 101, 工具: 'read_file', 调用id: 'call-1', 开始: 1800, 结束: 3800 }),
      造步骤({ id: 't2', 序号: 102, 工具: 'list_dir', 调用id: 'call-2', 开始: 1900, 结束: 3200 }),
      造步骤({ id: 't3', 序号: 103, 工具: 'read_file', 调用id: 'call-3', 开始: 3900, 结束: 4500 })
    ]
  })
  const 泳道 = 构建轨迹泳道(轨迹, 5000)
  assert.equal(泳道.有并行, true)
  assert.equal(泳道.并发数, 2)
  assert.ok(泳道.泳道.length >= 2)
  const t1道 = 泳道.泳道.find((道) => 道.片段.some((片) => 片.步骤.id === 't1'))
  const t2道 = 泳道.泳道.find((道) => 道.片段.some((片) => 片.步骤.id === 't2'))
  assert.ok(t1道 && t2道)
  assert.notEqual(t1道?.序号, t2道?.序号)
  for (const 道 of 泳道.泳道) {
    for (const 片 of 道.片段) {
      assert.ok(片.左 >= 0 && 片.左 <= 100)
      assert.ok(片.宽 > 0 && 片.左 + 片.宽 <= 100.0001)
      assert.equal(片.帧序号, 构建轨迹回放(轨迹).find((帧) => 帧.步骤.id === 片.步骤.id)?.序号)
    }
  }
})

test('串行步骤共用泳道，不误报并发', () => {
  const 泳道 = 构建轨迹泳道(造轨迹(), 5000)
  assert.equal(泳道.有并行, false)
  assert.equal(泳道.并发数, 1)
  assert.equal(泳道.泳道.length, 1)
  assert.deepEqual(泳道.泳道[0].片段.map((片) => 片.步骤.id), ['m1', 't1', 'm2', 't2'])
})

test('缺开始时间不画泳道，运行中步骤按当前时间截断', () => {
  const 缺时间 = 造轨迹({
    开始: undefined,
    步骤: [造步骤({ id: 'm1', 序号: 100, 工具: '模型', 开始: undefined, 结束: undefined })]
  })
  assert.deepEqual(构建轨迹泳道(缺时间), { 总时长: 0, 泳道: [], 并发数: 0, 有并行: false })

  const 运行 = 造轨迹({
    开始: 1000,
    步骤: [
      造步骤({ id: 't1', 序号: 101, 工具: 'read_file', 调用id: 'call-1', 开始: 1000, 结束: undefined, 状态: '运行' }),
      造步骤({ id: 't2', 序号: 102, 工具: 'list_dir', 调用id: 'call-2', 开始: 1200, 结束: undefined, 状态: '运行' })
    ]
  })
  const 泳道 = 构建轨迹泳道(运行, 3000)
  assert.equal(泳道.有并行, true)
  assert.equal(泳道.总时长, 2000)
  assert.ok(泳道.泳道.every((道) => 道.片段.every((片) => 片.止 <= 2000)))
})

function 造消息(补: Partial<消息> & Pick<消息, 'id' | 'role'>): 消息 {
  return {
    conversationId: '会话-1',
    content: '',
    reasoning: null,
    toolCalls: null,
    toolCallId: null,
    toolName: null,
    runId: 'run-1',
    createdAt: 1000,
    ...补
  }
}

function 造分叉轨迹(): 执行轨迹 {
  return 造轨迹({
    步骤: [
      造步骤({ id: 'm1', 序号: 100, 工具: '模型' }),
      造步骤({ id: 'm2', 序号: 200, 工具: '模型' }),
      造步骤({ id: 't1', 序号: 201, 工具: 'read_file', 调用id: 'call-1' }),
      造步骤({ id: 't2', 序号: 202, 工具: 'run_command', 调用id: 'call-2' })
    ]
  })
}

function 造分叉消息(): 消息[] {
  return [
    造消息({ id: 'u1', role: 'user', content: '第一问' }),
    造消息({ id: 'a1', role: 'assistant', content: '第一答' }),
    造消息({ id: 'u2', role: 'user', content: '第二问' }),
    造消息({
      id: 'a2',
      role: 'assistant',
      content: '',
      toolCalls: [
        { id: 'call-1', name: 'read_file', arguments: '{"path":"a"}' },
        { id: 'call-2', name: 'run_command', arguments: '{"command":"b"}' }
      ]
    }),
    造消息({ id: 'r1', role: 'tool', content: 'a 的结果', toolCallId: 'call-1', toolName: 'read_file' }),
    造消息({ id: 'r2', role: 'tool', content: 'b 的结果', toolCallId: 'call-2', toolName: 'run_command' })
  ]
}

test('从无工具调用的模型步骤分叉，边界落在该条助手消息', () => {
  const 解析 = 解析轨迹分叉点(造分叉轨迹(), 'm1', 造分叉消息())
  assert.equal(解析.ok, true)
  if (!解析.ok) return
  assert.equal(解析.分叉点.消息id, 'a1')
  assert.equal(解析.分叉点.类型, '模型')
  assert.equal(解析.分叉点.步骤序号, 1)
  assert.equal(解析.分叉点.工具结果数, 0)
})

test('模型步骤有多个工具调用时，分叉边界必须带全整批结果', () => {
  const 解析 = 解析轨迹分叉点(造分叉轨迹(), 'm2', 造分叉消息())
  assert.equal(解析.ok, true)
  if (!解析.ok) return
  assert.equal(解析.分叉点.消息id, 'r2')
  assert.equal(解析.分叉点.类型, '模型')
  assert.equal(解析.分叉点.工具结果数, 2)
})

test('从工具步骤分叉同样落到工具批次最后一条结果，不留下半截上下文', () => {
  const 解析 = 解析轨迹分叉点(造分叉轨迹(), 't1', 造分叉消息())
  assert.equal(解析.ok, true)
  if (!解析.ok) return
  assert.equal(解析.分叉点.消息id, 'r2')
  assert.equal(解析.分叉点.类型, '工具')
  assert.equal(解析.分叉点.工具结果数, 2)
})

test('工具批次缺兄弟结果时拒绝分叉，不复制残缺 tool_calls', () => {
  const 消息们 = 造分叉消息().filter((消息) => 消息.id !== 'r2')
  const 解析 = 解析轨迹分叉点(造分叉轨迹(), 't1', 消息们)
  assert.equal(解析.ok, false)
  if (解析.ok) return
  assert.match(解析.原因, /批次|结果/)
})

test('运行中的步骤、旧步骤缺 callId、消息缺 runId 都拒绝分叉', () => {
  const 运行轨迹 = 造分叉轨迹()
  运行轨迹.步骤[2].状态 = '运行'
  const 运行 = 解析轨迹分叉点(运行轨迹, 't1', 造分叉消息())
  assert.equal(运行.ok, false)

  const 旧轨迹 = 造分叉轨迹()
  旧轨迹.步骤[2].调用id = ''
  const 旧 = 解析轨迹分叉点(旧轨迹, 't1', 造分叉消息())
  assert.equal(旧.ok, false)

  const 无运行id = 造分叉消息().map((消息) => ({ ...消息, runId: undefined }))
  const 缺id = 解析轨迹分叉点(造分叉轨迹(), 'm1', 无运行id)
  assert.equal(缺id.ok, false)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { 生成跟进建议, 计算推荐统计, type 推荐反馈记录 } from '../../共享/跟进推荐'

test('上一条助手问题生成回答建议，并只保留最多三条', () => {
  const 结果 = 生成跟进建议({
    会话id: 's1',
    最近消息: [
      { role: 'user', content: '帮我看看这个方案' },
      { role: 'assistant', content: '可以先做最小修复。你希望先修问题还是先补功能？' }
    ]
  })
  assert.equal(结果.规则版本, 'rules-1')
  assert.equal(结果.会话id, 's1')
  assert.equal(结果.建议.length, 3)
  assert.equal(结果.建议[0].id, '答-1')
  assert.match(结果.建议[0].理由, /你希望先修问题/)
})

test('代码上下文生成边界与测试建议', () => {
  const 结果 = 生成跟进建议({
    会话id: 's2',
    最近消息: [{ role: 'user', content: '这个构建报错和测试失败怎么修？' }]
  })
  assert.equal(结果.建议[0].id, '码-1')
  assert.equal(结果.建议[1].id, '码-2')
  assert.equal(结果.建议.length, 3)
})

test('文档与数据上下文生成对应建议，且按标题去重', () => {
  const 结果 = 生成跟进建议({
    会话id: 's3',
    最近消息: [{ role: 'user', content: '把这份数据报告整理成 PPT 表格，并分析趋势' }]
  })
  assert.ok(结果.建议.some((项) => 项.id === '文-1'))
  assert.ok(结果.建议.some((项) => 项.id === '数-1'))
  assert.equal(new Set(结果.建议.map((项) => 项.标题)).size, 结果.建议.length)
})

test('任务非成功状态优先排查，成功不生成失败建议', () => {
  const 失败 = 生成跟进建议({
    会话id: 's4',
    最近消息: [],
    任务状态: '失败'
  })
  assert.equal(失败.建议[0].id, '任-1')
  assert.match(失败.建议[0].理由, /失败/)
  const 成功 = 生成跟进建议({ 会话id: 's5', 最近消息: [], 任务状态: '已完成' })
  assert.equal(成功.建议.some((项) => 项.id === '任-1'), false)
  assert.equal(成功.建议[0].id, '通-1-0')
})

test('刷新轮次改变通用建议 id，不会让曝光统计混在一起', () => {
  const 零 = 生成跟进建议({ 会话id: 's6', 最近消息: [], 刷新轮次: 0 })
  const 一 = 生成跟进建议({ 会话id: 's6', 最近消息: [], 刷新轮次: 1 })
  const 四 = 生成跟进建议({ 会话id: 's6', 最近消息: [], 刷新轮次: 4 })
  assert.equal(零.建议[0].id, '通-1-0')
  assert.equal(一.建议[0].id, '通-1-1')
  assert.equal(四.建议[0].id, '通-1-0')
})

test('只取最近十条消息，非数组输入安全降级', () => {
  const 结果 = 生成跟进建议({
    会话id: 's7',
    最近消息: Array.from({ length: 12 }, (_, 序) => ({
      role: 序 === 11 ? 'assistant' : 'user',
      content: 序 === 11 ? '要不要继续？' : '旧消息'
    }))
  })
  assert.equal(结果.建议[0].id, '答-1')
  const 空 = 生成跟进建议({ 会话id: '', 最近消息: null as unknown as [], 任务状态: '' })
  assert.equal(空.会话id, '')
  assert.equal(空.建议.length, 3)
})

test('协议围栏不会泄漏到推荐理由，主提问标题不当作自由问题', () => {
  const 内容 = `正文先给结论。

\`\`\`zhishi-ui
{"type":"主提问","问题":"下一步先做哪一项？","选项":[{"label":"先修复","value":"修复。"},{"label":"先测试","value":"测试。"}]}
\`\`\``
  const 结果 = 生成跟进建议({
    会话id: 's8',
    最近消息: [
      { role: 'user', content: '请检查代码构建和测试失败，并整理数据报告。' },
      { role: 'assistant', content: 内容 }
    ]
  })
  assert.equal(结果.建议.some((项) => 项.id === '答-1'), false)
  assert.equal(结果.建议.some((项) => 项.理由.includes('zhishi-ui')), false)
  assert.equal(结果.建议.some((项) => 项.理由.includes('"type"')), false)
})

test('推荐统计计算曝光、点击、采纳、忽略、关闭和比率', () => {
  const 记录: 推荐反馈记录[] = [
    { 会话id: 's', 建议id: 'a', 标题: 'A', 动作: '曝光', 时间: 1 },
    { 会话id: 's', 建议id: 'a', 标题: 'A', 动作: '点击', 时间: 2 },
    { 会话id: 's', 建议id: 'a', 标题: 'A', 动作: '采纳', 时间: 3 },
    { 会话id: 's', 建议id: 'b', 标题: 'B', 动作: '曝光', 时间: 4 },
    { 会话id: 's', 建议id: 'b', 标题: 'B', 动作: '忽略', 时间: 5 },
    { 会话id: 's', 建议id: 'c', 标题: 'C', 动作: '关闭', 时间: 6 }
  ]
  const 统计 = 计算推荐统计(记录)
  assert.equal(统计.曝光, 2)
  assert.equal(统计.点击, 1)
  assert.equal(统计.采纳, 1)
  assert.equal(统计.忽略, 1)
  assert.equal(统计.关闭, 1)
  assert.equal(统计.点击率, 0.5)
  assert.equal(统计.采纳率, 0.5)
})

test('零曝光时分母为 1，不产生 NaN 或 Infinity', () => {
  const 统计 = 计算推荐统计([])
  assert.equal(统计.点击率, 0)
  assert.equal(统计.采纳率, 0)
  assert.equal(Number.isFinite(统计.点击率), true)
})

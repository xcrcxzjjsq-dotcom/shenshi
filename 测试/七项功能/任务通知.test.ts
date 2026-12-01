import assert from 'node:assert/strict'
import test from 'node:test'
import { 任务通知键, 生成任务通知计划 } from '../../共享/任务通知'

test('成功、完成、已完成统一为信息类完成通知', () => {
  for (const 状态 of ['成功', '完成', '已完成']) {
    const 计划 = 生成任务通知计划({
      runId: 'run-1',
      会话标题: '整理项目',
      目标: '整理项目文件',
      状态,
      摘要: '共 12 个文件'
    })
    assert.equal(计划.分类, '信息')
    assert.equal(计划.状态文案, '已完成')
    assert.match(计划.标题, /^任务完成：整理项目/)
    assert.match(计划.正文, /目标：整理项目文件/)
    assert.match(计划.正文, /结果：共 12 个文件/)
    assert.equal(计划.通知键, `run-1::${状态}`)
  }
})

test('失败和中断为紧急类，停止为信息类', () => {
  const 失败 = 生成任务通知计划({ runId: 'r2', 会话标题: '构建', 目标: '', 状态: '失败', 摘要: 'Exit 1' })
  assert.equal(失败.分类, '紧急')
  assert.equal(失败.状态文案, '已失败')
  assert.equal(失败.标题, '任务失败：构建')
  assert.equal(失败.正文, '结果：Exit 1；状态：已失败')
  const 停止 = 生成任务通知计划({ runId: 'r3', 会话标题: '', 目标: '清理缓存', 状态: '已停止' })
  assert.equal(停止.分类, '信息')
  assert.equal(停止.标题, '任务已停止：清理缓存')
  assert.equal(停止.正文, '状态：已停止')
  const 中断 = 生成任务通知计划({ runId: 'r4', 会话标题: '', 目标: '', 状态: '已中断' })
  assert.equal(中断.分类, '紧急')
  assert.equal(中断.标题, '任务中断：未命名任务')
})

test('未知或空状态按已中断处理，避免误报成功', () => {
  const 空 = 生成任务通知计划({ runId: '', 会话标题: '', 目标: '', 状态: '' })
  assert.equal(空.分类, '紧急')
  assert.equal(空.状态文案, '已中断')
  assert.equal(空.标题, '任务中断：未命名任务')
  const 未知 = 生成任务通知计划({ runId: 'r5', 会话标题: '', 目标: '', 状态: '运行中' })
  assert.equal(未知.分类, '紧急')
  assert.equal(未知.状态文案, '已中断')
})

test('目标与标题相同或为空时不重复展示，摘要与文本被限长', () => {
  const 计划 = 生成任务通知计划({
    runId: `  run\n6  `,
    会话标题: '同一个标题',
    目标: '同一个标题',
    状态: ' 成功 ',
    摘要: ' 结果\u0000  有多余   空白 '
  })
  assert.equal(计划.正文, '结果：结果 有多余 空白；状态：已完成')
  assert.equal(计划.标题, '任务完成：同一个标题')
  assert.equal(计划.通知键.startsWith('run 6::'), true)
  const 长 = 生成任务通知计划({
    runId: 'r7',
    会话标题: '标'.repeat(200),
    目标: '目'.repeat(300),
    状态: '失败',
    摘要: '摘'.repeat(400)
  })
  assert.ok(长.标题.length <= 120)
  assert.ok(长.正文.length <= 300)
})

test('通知键带 runId 与状态，同任务不同终态可区分', () => {
  assert.equal(任务通知键('run-a', '失败'), 'run-a::失败')
  assert.notEqual(任务通知键('run-a', '失败'), 任务通知键('run-a', '已停止'))
  const 有控制 = 任务通知键('a\u0000b', '成\u0007功')
  assert.equal(有控制, 'ab::成功')
})

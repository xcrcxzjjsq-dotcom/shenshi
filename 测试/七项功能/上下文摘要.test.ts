import { test } from 'node:test'
import assert from 'node:assert/strict'
import { 折叠上下文高级 } from '../../主进程/模型/上下文折叠'
import type { 消息负载 } from '../../主进程/模型中枢/传输'

function 造负载(轮数 = 8, 标签 = ''): 消息负载[] {
  const 列表: 消息负载[] = [{ role: 'system', content: `你是测试助手。${标签}` }]
  for (let 序 = 0; 序 < 轮数; 序 += 1) {
    列表.push({
      role: 'user',
      content: `第 ${序 + 1} 轮：请记住项目路径 D:\\项目\\模块${序}.ts，约束是不要修改旧数据，验收标准是构建通过。${标签}`.repeat(4)
    })
    列表.push({
      role: 'assistant',
      content: `第 ${序 + 1} 轮回答：已确认路径与约束，下一步处理第 ${序 + 1} 个模块。${标签}`.repeat(4)
    })
  }
  return 列表
}

test('高级折叠：仅本机策略不调用模型，保留本机摘要', async () => {
  let 调用 = 0
  const 结果 = await 折叠上下文高级(造负载(), 800, 2, {
    策略: '仅本机',
    模型摘要: async () => {
      调用 += 1
      return '模型摘要'
    }
  })
  assert.equal(调用, 0)
  assert.ok(结果.折叠条数 > 0)
  assert.equal(结果.摘要来源, '本机')
  assert.match(结果.摘要, /更早上下文已折叠/)
})

test('高级折叠：模型优先会用模型摘要替换本机摘要', async () => {
  let 收到前缀 = 0
  const 结果 = await 折叠上下文高级(造负载(), 800, 2, {
    策略: '模型优先',
    模型摘要: async ({ 前缀 }) => {
      收到前缀 = 前缀.length
      return '目标：完成模块改造\n约束：不改旧数据\n事实：路径已确认\n进展：构建通过\n未决：无'
    }
  })
  assert.ok(收到前缀 > 0)
  assert.equal(结果.摘要来源, '模型')
  assert.match(结果.摘要, /目标：完成模块改造/)
  assert.match(String(结果.列表[0].content), /模型摘要|目标：完成模块改造/)
})

test('高级折叠：模型失败自动回落到本机摘要', async () => {
  const 结果 = await 折叠上下文高级(造负载(8, '失败回落'), 800, 2, {
    策略: '模型优先',
    模型摘要: async () => {
      throw new Error('模型不可用')
    }
  })
  assert.equal(结果.摘要来源, '本机')
  assert.match(结果.摘要, /更早上下文已折叠/)
})

test('高级折叠：关闭策略不折叠、不请求模型', async () => {
  const 负载 = 造负载()
  let 调用 = 0
  const 结果 = await 折叠上下文高级(负载, 800, 2, {
    策略: '关闭',
    模型摘要: async () => {
      调用 += 1
      return '不应调用'
    }
  })
  assert.equal(调用, 0)
  assert.equal(结果.折叠条数, 0)
  assert.equal(结果.列表, 负载)
})

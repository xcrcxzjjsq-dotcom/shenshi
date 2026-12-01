import assert from 'node:assert/strict'
import test from 'node:test'
import { 增强提示词 } from '../../共享/提示词增强'

test('空输入、过短和超长输入都返回本机中文原因', () => {
  const 空 = 增强提示词('   ')
  assert.equal(空.ok, false)
  assert.equal(空.message, '请输入要优化的提示词')
  const 短 = 增强提示词('嗯')
  assert.equal(短.ok, false)
  assert.equal(短.message, '有效内容太短，请补充具体要做什么')
  const 超 = 增强提示词('a'.repeat(6001))
  assert.equal(超.ok, false)
  assert.equal(超.原文.length, 6000)
  assert.match(超.message, /超过 6000 字/)
  assert.deepEqual(增强提示词(null).ok, false)
})

test('清理口头语、重复空白、控制字符与多余标点', () => {
  const 结果 = 增强提示词('嗯  帮我搞一下  写一份项目报告\u0000，，，  \n\n\n  明天给团队看！！！')
  assert.equal(结果.ok, true)
  assert.equal(结果.原文.includes('\u0000'), false)
  assert.equal(结果.优化文.includes('帮我搞一下'), false)
  assert.equal(结果.优化文.includes('嗯'), false)
  assert.equal(结果.优化文.includes('，，，'), false)
  assert.equal(结果.优化文.includes('！！！'), false)
  assert.ok(结果.变更说明.includes('清理了口头语、重复空白与多余标点'))
  assert.ok(结果.优化文.length > 2)
})

test('保留分点结构并标注缺失信息', () => {
  const 结果 = 增强提示词('1. 先整理材料\n2. 再写出结论\n3. 最后列待办')
  assert.equal(结果.ok, true)
  assert.ok(结果.变更说明.includes('保留了你原有的分点结构'))
  assert.equal(结果.缺失信息.length, 3)
  assert.ok(结果.缺失信息[0].includes('交付形式'))
  assert.ok(结果.缺失信息[1].includes('时间'))
  assert.ok(结果.缺失信息[2].includes('受众'))
})

test('已经结构化或包含目标时不再重复套模板', () => {
  const 原文 = '任务目标：整理本周数据\n要求：给出异常值\n交付：表格'
  const 结果 = 增强提示词(原文)
  assert.equal(结果.ok, true)
  assert.equal(结果.结构化文, 结果.优化文)
  assert.equal(结果.变更说明.some((项) => 项.includes('补充了目标')), false)
})

test('结构化版本包含目标、补充信息和执行要求', () => {
  const 结果 = 增强提示词('写一份周报\n包含本周进度和风险\n周五前给领导')
  assert.equal(结果.ok, true)
  assert.match(结果.结构化文, /任务目标：写一份周报/)
  assert.match(结果.结构化文, /补充信息：/)
  assert.match(结果.结构化文, /执行要求：/)
  assert.ok(结果.变更说明.includes('补充了目标、约束、执行与缺失信息提示'))
  assert.ok(结果.结构化文.length <= 8000)
})

test('检测 API Key、邮箱、手机号、身份证并提示但不删除', () => {
  const 文本 = '联系 a.b@example.com 或 13800138000，token: sk-abcdefghijklmnop，身份证 110101199001011234'
  const 结果 = 增强提示词(文本)
  assert.equal(结果.ok, true)
  assert.equal(结果.敏感提示.length, 3)
  assert.ok(结果.敏感提示.some((项) => 项.includes('API Key')))
  assert.ok(结果.敏感提示.some((项) => 项.includes('邮箱')))
  assert.ok(结果.敏感提示.some((项) => 项.includes('手机号')))
  assert.equal(结果.原文.includes('a.b@example.com'), true)
  assert.match(结果.message, /检测到敏感信息/)
})

test('已清晰输入只做格式归一，不虚构内容', () => {
  const 结果 = 增强提示词('任务目标：给团队整理本周数据，形成3页报告。')
  assert.equal(结果.ok, true)
  assert.equal(结果.优化文, '任务目标：给团队整理本周数据，形成3页报告。')
  assert.equal(结果.缺失信息.length, 0)
  assert.ok(结果.变更说明.includes('原文已经清晰，仅做了格式归一'))
  assert.equal(结果.结构化文, 结果.优化文)
})

test('英文问句补句号、连续问号归一为问号', () => {
  const 结果 = 增强提示词('Please write a report??')
  assert.equal(结果.ok, true)
  assert.equal(结果.优化文.endsWith('？'), true)
  assert.equal(结果.优化文.includes('??'), false)
})

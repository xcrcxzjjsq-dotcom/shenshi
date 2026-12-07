import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 概念特征, 概念向量, 向量余弦, 查询概念键 } from '../../主进程/数据层/概念向量'
import { 文本相似度 } from '../../主进程/数据层/本地向量'

test('概念向量：同义词映射到同一概念维度', () => {
  const 甲 = 概念特征('我要备份数据库')
  const 乙 = 概念特征('给主库做个快照')
  assert.ok(甲.has('概念:backup'))
  assert.ok(乙.has('概念:backup'))
  assert.ok(甲.has('概念:data'))
})

test('概念向量：查询概念键只返回概念维度，不含字面维度', () => {
  const 键们 = 查询概念键('备份 检索 abc')
  assert.ok(键们.includes('概念:backup'))
  assert.ok(键们.includes('概念:search'))
  assert.ok(键们.every((键) => 键.startsWith('概念:')))
})

test('概念向量：余弦相似度自比为 1，异类接近 0，且对称', () => {
  const 甲 = 概念向量('备份数据库')
  const 乙 = 概念向量('备份数据库')
  const 丙 = 概念向量('语音朗读麦克风')
  assert.ok(Math.abs(向量余弦(甲, 乙) - 1) < 1e-9)
  assert.ok(向量余弦(甲, 丙) < 0.2)
  assert.equal(向量余弦(甲, 丙), 向量余弦(丙, 甲))
})

test('概念向量：空文本向量为空，余弦为 0', () => {
  assert.equal(概念向量('').size, 0)
  assert.equal(向量余弦(概念向量(''), 概念向量('备份')), 0)
})

test('概念向量：相同文本命中缓存，返回同一对象', () => {
  assert.equal(概念向量('缓存命中测试'), 概念向量('缓存命中测试'))
})

test('本地向量：字面相似度同文为 1，无关为 0，部分重合介于两者之间', () => {
  assert.ok(Math.abs(文本相似度('知识库检索', '知识库检索') - 1) < 1e-9)
  assert.equal(文本相似度('知识库', '语言模型'), 0)
  assert.equal(文本相似度('', '知识库'), 0)
  const 部分 = 文本相似度('知识库检索', '知识库检索与重排')
  assert.ok(部分 > 0 && 部分 < 1)
})

test('检索排序：同义查询的融合分高于无关查询', () => {
  const 查询 = 概念向量('怎么备份数据库')
  const 同义 = 概念向量('主库快照归档')
  const 无关 = 概念向量('麦克风语音转写')
  const 同义分 = 向量余弦(查询, 同义) * 0.55 + 文本相似度('怎么备份数据库', '主库快照归档') * 0.2
  const 无关分 = 向量余弦(查询, 无关) * 0.55 + 文本相似度('怎么备份数据库', '麦克风语音转写') * 0.2
  assert.ok(同义分 > 无关分)
})

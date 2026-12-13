import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 单轮代理最大步数, 达到代理步数上限, 代理步数上限说明 } from '../../共享/代理循环保护'
import { 智能切块 } from '../../主进程/数据层/知识库仓库'
import { 概念特征, 概念向量, 向量余弦 } from '../../主进程/数据层/概念向量'
import { 解析配置, 规范配置 } from '../../主进程/数据层/连接器配置'
import { 转连接器 } from '../../主进程/数据层/连接器映射'
import { 保留手工Provider, 清理应用托管路由, 是应用托管Provider } from '../../主进程/自有网关/同步策略'
import { 待执行架构版本 } from '../../共享/数据库迁移计划'

test('数据库迁移：只跑落后版本，当前版本不重复补列', () => {
  assert.deepEqual(待执行架构版本(0, [8, 7, 7]), [7, 8])
  assert.deepEqual(待执行架构版本(6, [7, 8]), [7, 8])
  assert.deepEqual(待执行架构版本(7, [7, 8]), [8])
  assert.deepEqual(待执行架构版本(8, [7, 8]), [])
  assert.deepEqual(待执行架构版本(Number.NaN, [7, 8]), [7, 8])
})

test('代理循环：第 60 步生效，负数和缺失值不会误触发', () => {
  assert.equal(单轮代理最大步数, 60)
  assert.equal(达到代理步数上限(59), false)
  assert.equal(达到代理步数上限(60), true)
  assert.equal(达到代理步数上限(-1), false)
  assert.equal(达到代理步数上限(Number.NaN), false)
  assert.match(代理步数上限说明(), /60 步上限/)
  assert.match(代理步数上限说明(), /避免无限循环/)
})

test('知识库检索：分段后长文仍保留查询相关段落与稳定概念', () => {
  const 全文 = [
    '# 运维手册',
    '',
    '## 数据库',
    '',
    '数据库每天凌晨做一次全量备份，备份文件保留 30 天。',
    '恢复时先校验备份完整性，再停止写入。',
    '',
    '## 语音',
    '',
    '语音模块负责朗读和转写，与数据库备份无关。'
  ].join('\n')
  const 块 = 智能切块(全文)
  assert.ok(块.some((项) => 项.includes('全量备份')))
  assert.ok(块.some((项) => 项.includes('语音模块')))
  assert.ok(概念特征('数据库备份').has('概念:backup'))
  assert.ok(向量余弦(概念向量('数据库备份'), 概念向量('给主库做快照')) > 0.5)
})

test('同步引擎：应用托管 Provider 与旧路由清干净，手工项保留', () => {
  const 列表 = [
    { id: 'm-1', notes: '应用创建' },
    { id: '模型_2', notes: '' },
    { id: 'stable', notes: '手工维护' }
  ]
  assert.equal(是应用托管Provider(列表[0]), true)
  assert.equal(是应用托管Provider(列表[1]), true)
  assert.deepEqual(保留手工Provider(列表).map((项) => 项.id), ['stable'])
  const 路由 = { 'm-1': { 目标: 'a' }, '模型_2': { 目标: 'b' }, stable: { 目标: 'c' } }
  assert.deepEqual(清理应用托管路由(路由), { stable: { 目标: 'c' } })
})

test('连接器仓库：坏配置不污染仓库，规范行映射保留类型与状态', () => {
  const 配置 = 规范配置(解析配置('{"vaultPath":"  D:\\\\知识  ","interval":5}'))
  assert.equal(配置.vaultPath, 'D:\\知识')
  assert.equal(配置.interval, 60)
  const 项 = 转连接器({
    id: 'c1',
    name: 'IMA',
    type: 'ima',
    config: '{"imaKnowledgeBaseIds":["kb"],"imaHasKey":true}',
    enabled: 1,
    last_sync: 0,
    last_count: 3,
    last_status: '完成',
    last_error: '',
    created_at: 0,
    updated_at: 0
  })
  assert.equal(项.类型, 'ima')
  assert.equal(项.状态, '完成')
  assert.equal(项.新增数, 3)
  assert.deepEqual(项.配置, { imaKnowledgeBaseIds: ['kb'] })
})

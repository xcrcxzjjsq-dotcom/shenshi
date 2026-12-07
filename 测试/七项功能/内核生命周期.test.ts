import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 内核, type 模块清单 } from '../../主进程/内核/索引'
import {
  依赖失败样本,
  失败样本,
  循环乙,
  循环甲,
  取轨迹,
  清空轨迹,
  超时样本,
  计时器还在,
  自检模块
} from '../../主进程/内核/自检模块'

/** 只声明「需要」、不声明「提供」，用来验证能力缺口检测 */
const 缺口模块: 模块清单 = {
  名称: '缺口',
  版本: '0.0.0',
  依赖: [],
  提供: [],
  需要: [{ 名: '不存在.能力', 用途: '验证缺口检测' }],
  监督: { 重启: '永不', 最大重启: 0, 时间窗毫秒: 0, 退避: '线性' }
}

test('内核：正常模块走完四段，能力可调，停止后定时器已清', async () => {
  清空轨迹()
  const 内 = new 内核()
  内.装配([自检模块])

  const 启动结果 = await 内.启动()
  assert.equal(启动结果.length, 1)
  assert.equal(启动结果[0].状态, '已启动')

  const 就绪结果 = await 内.就绪()
  assert.equal(就绪结果[0].状态, '就绪')
  assert.equal(内.生命.状态('自检'), '就绪')

  assert.equal(内.容器.调用('自检.加一', '内核'), 1)
  assert.equal(内.容器.调用('自检.加一', '内核'), 2)
  assert.equal(计时器还在(), true)

  await 内.停止()
  assert.equal(内.生命.状态('自检'), '已停止')
  assert.equal(计时器还在(), false)
  assert.deepEqual(取轨迹(), ['初始化', '启动', '就绪', '停止', '释放'])

  const 健康 = 内.健康()
  assert.equal(健康.统计.模块数, 1)
  assert.equal(健康.统计.失败数, 0)
  assert.equal(健康.统计.能力数, 3)
})

test('内核：单模块启动失败不中断其它模块，并计入健康失败数', async () => {
  清空轨迹()
  const 内 = new 内核()
  内.装配([自检模块, 失败样本])

  const 结果 = await 内.启动()
  const 按名 = new Map(结果.map((项) => [项.名称, 项]))
  assert.equal(按名.get('失败样本')?.状态, '失败')
  assert.match(按名.get('失败样本')?.错误 ?? '', /故意失败/)
  assert.equal(按名.get('自检')?.状态, '已启动')
  assert.equal(内.健康().统计.失败数, 1)
  assert.deepEqual(内.致命错误(), [])

  await 内.停止()
  assert.equal(计时器还在(), false)
})

test('内核：依赖失败的模块被跳过且不执行生命周期', async () => {
  清空轨迹()
  const 内 = new 内核()
  内.装配([依赖失败样本, 失败样本])

  const 结果 = await 内.启动()
  const 按名 = new Map(结果.map((项) => [项.名称, 项]))
  assert.equal(按名.get('失败样本')?.状态, '失败')
  assert.equal(按名.get('依赖失败样本')?.状态, '跳过')
  assert.match(按名.get('依赖失败样本')?.错误 ?? '', /依赖未就绪/)
  assert.equal(取轨迹().includes('不该执行'), false)
  assert.equal(内.健康().统计.跳过数, 1)
})

test('内核：互相依赖被识别成环，严格装配直接拒绝', () => {
  const 内 = new 内核()
  const 图 = 内.装配([循环甲, 循环乙])
  assert.equal(图.环.length, 1)
  assert.deepEqual(new Set(图.环[0]), new Set(['循环甲', '循环乙']))

  const 严格 = new 内核()
  assert.throws(() => 严格.装配([循环甲, 循环乙], true), /依赖成环/)
})

test('内核：阶段超时按失败记录，不拖住整次启动', async () => {
  const 内 = new 内核()
  内.装配([超时样本])

  const 结果 = await 内.启动(30)
  assert.equal(结果[0].状态, '失败')
  assert.match(结果[0].错误 ?? '', /超时（30ms）/)
})

test('内核：无人提供的能力被记为缺口，严格装配抛错', () => {
  const 内 = new 内核()
  内.装配([缺口模块])
  const 缺口 = 内.需要缺口()
  assert.equal(缺口.length, 1)
  assert.equal(缺口[0].需要, '不存在.能力')
  assert.equal(内.健康().统计.需要缺口数, 1)

  const 严格 = new 内核()
  assert.throws(() => 严格.装配([缺口模块], true), /能力需要无人提供/)
})

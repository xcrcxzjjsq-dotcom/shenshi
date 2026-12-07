import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 扫描源码, 未用导出项, 解析测试输出, 统计标识符 } from '../../共享/巡检规则'

test('TODO 只认注释，不把字符串里的 TODO 当残留', () => {
  const 结果 = 扫描源码('主进程/示例.ts', [
    '// TODO: 补测试',
    "const 文案 = 'TODO 不是任务'",
    'const 网址 = "https://example.com/TODO"',
    'export const 值 = 1'
  ].join('\n'))
  assert.equal(结果.项.filter((项) => 项.规则 === 'TODO').length, 1)
  assert.equal(结果.项.find((项) => 项.规则 === 'TODO')?.行号, 1)
})

test('空 catch 被报出，带内容的 catch 不报', () => {
  const 结果 = 扫描源码('主进程/示例.ts', [
    'try { 可能失败() } catch {}',
    'try { 可能失败() } catch (错误) { 记录(错误) }',
    'export const 值 = 1'
  ].join('\n'))
  const 空 = 结果.项.filter((项) => 项.规则 === 'EMPTY_CATCH')
  assert.equal(空.length, 1)
  assert.equal(空[0].行号, 1)
})

test('未用导出按标识符计数，不用全文字符串匹配', () => {
  const 计数 = 统计标识符('export function 已用() {}\n已用()\nexport function 未用() {}')
  const 项 = 未用导出项('主进程/示例.ts', [
    { 名称: '已用', 行号: 1 },
    { 名称: '未用', 行号: 3 }
  ], 计数)
  assert.deepEqual(项.map((条) => 条.摘要), ['导出 未用 在仓库内没有其他引用'])
})

test('TAP 失败解析出用例、文件和行号；无失败时按退出码兜底', () => {
  const 通过 = 解析测试输出('ok 1 - A\n1..1\n', 0)
  assert.equal(通过.失败数, 0)

  const 失败 = 解析测试输出(
    [
      'not ok 2 - 示例失败',
      '  ---',
      "  location: '测试/示例.test.ts:12:3'",
      "  error: '期望 1，实际 2'",
      '  ...',
      '1..2'
    ].join('\n'),
    1
  )
  assert.equal(失败.失败数, 1)
  assert.equal(失败.失败列表[0].名称, '示例失败')
  assert.equal(失败.失败列表[0].文件, '测试/示例.test.ts')
  assert.equal(失败.失败列表[0].行号, 12)
  assert.match(失败.失败列表[0].消息, /期望 1/)

  const 无输出 = 解析测试输出('', 1)
  assert.equal(无输出.失败数, 1)
  assert.match(无输出.失败列表[0].消息, /退出码 1/)
})

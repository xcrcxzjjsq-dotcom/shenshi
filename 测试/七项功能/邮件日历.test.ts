import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  选择启用连接器,
  是邮箱地址,
  解析时间范围,
  解析事件起止,
  取日程上限,
  筛选日程,
  格式化日程,
  校验邮件正文
} from '../../主进程/连接器/邮件日历规则'
import { 解析ICS事件, 解析ICS时间 } from '../../主进程/连接器/日历解析'
import type { 连接器信息, 连接器条目 } from '../../共享/类型'

function 连接器(部分: Partial<连接器信息> & Pick<连接器信息, 'id' | '名称' | '类型'>): 连接器信息 {
  return {
    地址: 'example.com',
    有密码: true,
    启用: true,
    同步间隔分钟: 0,
    创建时间: 1,
    更新时间: 1,
    条目数: 0,
    ...部分
  }
}

const 邮件甲 = 连接器({ id: 'smtp-a', 名称: '工作邮箱', 类型: 'SMTP', 用户名: 'me@example.com' })
const 邮件乙 = 连接器({ id: 'smtp-b', 名称: '备用邮箱', 类型: 'SMTP' })
const 日历甲 = 连接器({ id: 'cal-a', 名称: '工作日历', 类型: 'CalDAV' })

test('邮件/日历连接器：唯一启用项自动选择，名称与 id 都能指定', () => {
  assert.equal(选择启用连接器([邮件甲, 日历甲], 'SMTP').id, 'smtp-a')
  assert.equal(选择启用连接器([邮件甲, 邮件乙], 'SMTP', '备用邮箱').id, 'smtp-b')
  assert.equal(选择启用连接器([邮件甲, 邮件乙], 'SMTP', 'smtp-a').id, 'smtp-a')
  assert.equal(选择启用连接器([日历甲], 'CalDAV').id, 'cal-a')
})

test('邮件/日历连接器：停用、类型不符与多个候选都给出可处理原因', () => {
  const 停用 = 连接器({ id: 'smtp-off', 名称: '停用邮箱', 类型: 'SMTP', 启用: false })
  assert.throws(() => 选择启用连接器([停用], 'SMTP'), /没有启用的 SMTP 发信连接器/)
  assert.throws(() => 选择启用连接器([邮件甲], 'CalDAV'), /没有启用的 CalDAV 日历连接器/)
  assert.throws(() => 选择启用连接器([日历甲], 'SMTP', '工作日历'), /不是 SMTP 发信连接器/)
  assert.throws(() => 选择启用连接器([停用], 'SMTP', '停用邮箱'), /已停用/)
  assert.throws(() => 选择启用连接器([邮件甲, 邮件乙], 'SMTP'), /工作邮箱、备用邮箱/)
  assert.throws(() => 选择启用连接器([邮件甲], 'SMTP', '不存在'), /没有找到连接器/)
})

test('邮件/日历时间：范围可只填一侧，反向范围与非法时间被拒绝', () => {
  const 起 = Date.parse('2026-12-14T00:00:00+08:00')
  const 止 = Date.parse('2026-12-15T00:00:00+08:00')
  assert.deepEqual(解析时间范围('2026-12-14T00:00:00+08:00', ''), { 起 })
  assert.deepEqual(解析时间范围('', '2026-12-15T00:00:00+08:00'), { 止 })
  assert.deepEqual(解析时间范围('2026-12-14T00:00:00+08:00', '2026-12-15T00:00:00+08:00'), { 起, 止 })
  assert.throws(() => 解析时间范围('2026-12-15T00:00:00+08:00', '2026-12-14T00:00:00+08:00'), /不能早于/)
  assert.throws(() => 解析时间范围('明天', ''), /ISO 时间/)
})

test('邮件/日历时间：创建事件省略结束时间时默认一小时', () => {
  const 开始 = Date.parse('2026-12-14T10:00:00+08:00')
  assert.deepEqual(解析事件起止('2026-12-14T10:00:00+08:00'), { 开始, 结束: 开始 + 3600_000 })
  assert.deepEqual(
    解析事件起止('2026-12-14T10:00:00+08:00', '2026-12-14T11:30:00+08:00'),
    { 开始, 结束: Date.parse('2026-12-14T11:30:00+08:00') }
  )
  assert.throws(() => 解析事件起止(''), /开始时间不能为空/)
  assert.throws(() => 解析事件起止('2026-12-14T10:00:00+08:00', '2026-12-14T10:00:00+08:00'), /必须晚于/)
})

test('日程筛选：按时间范围过滤、升序排列并限制条数', () => {
  const 条目 = [
    { id: '3', 连接器id: 'cal-a', 标题: '下午会', 摘要: '评审', 时间: 3 },
    { id: '1', 连接器id: 'cal-a', 标题: '早会', 摘要: '', 时间: 1 },
    { id: '2', 连接器id: 'cal-a', 标题: '午间评审', 摘要: '', 时间: 2 },
    { id: '4', 连接器id: 'cal-a', 标题: '无时间', 摘要: '' }
  ] satisfies 连接器条目[]
  assert.deepEqual(筛选日程(条目, { 起: 1.5, 止: 3 }, 20).map((项) => 项.id), ['2', '3'])
  assert.deepEqual(筛选日程(条目, {}, 2).map((项) => 项.id), ['1', '2'])
  assert.deepEqual(筛选日程(条目, { 起: 4 }, 20), [])
  assert.equal(取日程上限(0), 1)
  assert.equal(取日程上限(999), 100)
  assert.equal(取日程上限('abc'), 20)
})

test('日程文案：保留标题、摘要和来源，不输出空占位', () => {
  const 文本 = 格式化日程({ id: 'e1', 连接器id: 'cal-a', 标题: '季度复盘', 摘要: '三楼会议室', 时间: Date.parse('2026-12-14T10:00:00+08:00') }, '工作日历')
  assert.match(文本, /季度复盘/)
  assert.match(文本, /三楼会议室/)
  assert.match(文本, /工作日历/)
})

test('邮件字段：邮箱格式和正文大小有明确边界', () => {
  assert.equal(是邮箱地址('me@example.com'), true)
  assert.equal(是邮箱地址('me@example'), false)
  assert.equal(是邮箱地址('me example.com'), false)
  assert.equal(校验邮件正文('正文'), '正文')
  assert.throws(() => 校验邮件正文('x'.repeat(500_001)), /500KB/)
})

test('ICS 事件：按 DTSTART 解析标题、地点、说明与结束时间', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:one@shenshi.local',
    'SUMMARY:季度复盘\\, 三楼',
    'DTSTART;TZID=Asia/Shanghai:20261214T100000',
    'DTEND;TZID=Asia/Shanghai:20261214T113000',
    'LOCATION:三楼会议室',
    'DESCRIPTION:带好季度数据\\n提前十分钟到',
    'URL:https://example.com/e/one',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:two@shenshi.local',
    'SUMMARY:全天培训',
    'DTSTART;VALUE=DATE:20261215',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')
  const 事件 = 解析ICS事件(ics)
  assert.equal(事件.length, 2)
  assert.equal(事件[0].标题, '季度复盘, 三楼')
  assert.equal(事件[0].地点, '三楼会议室')
  assert.equal(事件[0].说明, '带好季度数据\n提前十分钟到')
  assert.equal(事件[0].结束, 事件[0].开始 + 90 * 60 * 1000)
  assert.equal(事件[1].标题, '全天培训')
  assert.equal(事件[1].开始, new Date(2026, 11, 15).getTime())
})

test('ICS 事件：缺标题或缺开始时间的事件被跳过，UTC 时间正常解析', () => {
  assert.equal(解析ICS时间('20261214T020000Z'), Date.parse('2026-12-14T02:00:00Z'))
  assert.equal(解析ICS时间('不是时间'), undefined)
  const ics = [
    'BEGIN:VEVENT',
    'SUMMARY:没有开始',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'DTSTART:20261214T020000Z',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'SUMMARY:有效事件',
    'DTSTART:20261214T020000Z',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\n')
  const 事件 = 解析ICS事件(ics)
  assert.equal(事件.length, 1)
  assert.equal(事件[0].标题, '有效事件')
})

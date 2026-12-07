import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 冲掉HTML, XML标签, RSS地址项, 解析订阅源, Notion文本 } from '../../主进程/知识/订阅解析'

const RSS = `<rss version="2.0"><channel>
<title>技术周报</title>
<item>
  <title>第一期 &amp; 简介</title>
  <link>https://example.com/a</link>
  <description><![CDATA[<p>正文<b>加粗</b></p>]]></description>
  <pubDate>Mon, 01 Dec 2025 08:00:00 GMT</pubDate>
</item>
<item>
  <title>第二期</title>
  <link>https://example.com/b</link>
  <description>第二篇正文</description>
</item>
</channel></rss>`

const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom">
<entry>
  <title>原子条目</title>
  <link href="https://example.com/atom" />
  <summary>摘要内容</summary>
  <updated>2025-12-02T10:00:00Z</updated>
</entry>
</feed>`

test('订阅解析：冲掉 HTML 标签、脚本与实体', () => {
  const 文本 = 冲掉HTML('<p>你好&nbsp;世界</p><script>alert(1)</script><style>.a{}</style><br>下一行&amp;结束')
  assert.ok(文本.includes('你好'))
  assert.ok(文本.includes('世界'))
  assert.ok(文本.includes('下一行'))
  assert.ok(文本.includes('&结束'))
  assert.ok(!文本.includes('alert'))
  assert.ok(!文本.includes('.a{}'))
  assert.ok(!文本.includes('<p>'))
})

test('订阅解析：XML 标签取值与缺失返回空串', () => {
  assert.equal(XML标签('<title>标题</title>', 'title'), '标题')
  assert.equal(XML标签('<title lang="zh">带属性</title>', 'title'), '带属性')
  assert.equal(XML标签('<item></item>', 'title'), '')
})

test('订阅解析：RSS link 文本与 Atom link href 两种地址都能取', () => {
  assert.equal(RSS地址项('<link>https://a.example</link>'), 'https://a.example')
  assert.equal(RSS地址项('<link href="https://b.example" />'), 'https://b.example')
  assert.equal(RSS地址项('<item></item>'), '')
})

test('订阅解析：RSS 2.0 解析出条目、链接、正文与时间', () => {
  const 条目们 = 解析订阅源(RSS, '技术周报')
  assert.equal(条目们.length, 2)
  assert.equal(条目们[0].标题, '第一期 & 简介')
  assert.equal(条目们[0].链接, 'https://example.com/a')
  assert.ok(条目们[0].正文.includes('正文'))
  assert.equal(条目们[0].时间, Date.parse('Mon, 01 Dec 2025 08:00:00 GMT'))
  assert.equal(条目们[1].链接, 'https://example.com/b')
  assert.ok(条目们[1].时间 > 0)
})

test('订阅解析：Atom 解析出 href 链接、summary 与 updated', () => {
  const 条目们 = 解析订阅源(ATOM, '原子源')
  assert.equal(条目们.length, 1)
  assert.equal(条目们[0].标题, '原子条目')
  assert.equal(条目们[0].链接, 'https://example.com/atom')
  assert.equal(条目们[0].正文, '摘要内容')
  assert.equal(条目们[0].时间, Date.parse('2025-12-02T10:00:00Z'))
})

test('订阅解析：缺标题时用源名兜底，非订阅内容返回空数组', () => {
  const 条目们 = 解析订阅源('<rss><channel><item><description>无标题</description></item></channel></rss>', '某源')
  assert.equal(条目们[0].标题, '某源 条目 1')
  assert.deepEqual(解析订阅源('<html><body>不是订阅源</body></html>', '源'), [])
})

test('订阅解析：Notion 属性按类型取值', () => {
  const 标题 = { type: 'title', title: [{ plain_text: '页面' }, { plain_text: '标题' }] }
  assert.equal(Notion文本(标题), '页面标题')
  assert.equal(Notion文本({ type: 'rich_text', rich_text: [{ plain_text: '段落' }] }), '段落')
  assert.equal(Notion文本({ type: 'select', select: { name: '甲' } }), '甲')
  assert.equal(Notion文本({ type: 'multi_select', multi_select: [{ name: '甲' }, { name: '乙' }] }), '甲、乙')
  assert.equal(Notion文本({ type: 'date', date: { start: '2025-01-01', end: '2025-01-02' } }), '2025-01-01 ~ 2025-01-02')
  assert.equal(Notion文本({ type: 'number', number: 3 }), '3')
  assert.equal(Notion文本({ type: 'checkbox', checkbox: true }), '是')
  assert.equal(Notion文本({ type: 'relation', relation: [{ id: 'r1' }] }), 'r1')
  assert.equal(Notion文本({ type: 'unknown_kind' }), '')
  assert.equal(Notion文本(null), '')
})

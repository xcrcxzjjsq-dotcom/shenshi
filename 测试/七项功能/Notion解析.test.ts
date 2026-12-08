import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Notion页面标题, Notion属性文本, Notion块文本 } from '../../主进程/知识/Notion解析'

test('Notion 页面：标题属性优先，缺标题时回退未命名', () => {
  assert.equal(
    Notion页面标题({
      properties: {
        名称: { type: 'title', title: [{ plain_text: '  发布说明  ' }] },
        标签: { type: 'rich_text', rich_text: [{ plain_text: '不应作为标题' }] }
      }
    }),
    '发布说明'
  )
  assert.equal(Notion页面标题({ properties: {} }), '未命名页面')
  assert.equal(Notion页面标题({}), '未命名页面')
})

test('Notion 页面：属性文本按名称换行，跳过空值', () => {
  const 文本 = Notion属性文本({
    properties: {
      状态: { type: 'select', select: { name: '已完成' } },
      标签: { type: 'multi_select', multi_select: [{ name: '知识' }, { name: '测试' }] },
      空: { type: 'rich_text', rich_text: [] }
    }
  })
  assert.equal(文本, '状态：已完成\n标签：知识、测试')
  assert.equal(Notion属性文本({}), '')
})

test('Notion 块：标题、列表、待办、引用、代码与分隔线', () => {
  const 富文本 = [{ plain_text: '正文' }]
  assert.equal(Notion块文本({ type: 'heading_2', heading_2: { rich_text: 富文本 } }), '## 正文')
  assert.equal(Notion块文本({ type: 'bulleted_list_item', bulleted_list_item: { rich_text: 富文本 } }), '- 正文')
  assert.equal(Notion块文本({ type: 'to_do', to_do: { rich_text: 富文本 } }), '- [ ] 正文')
  assert.equal(Notion块文本({ type: 'quote', quote: { rich_text: 富文本 } }), '> 正文')
  assert.equal(Notion块文本({ type: 'code', code: { rich_text: 富文本 } }), '```\n正文\n```')
  assert.equal(Notion块文本({ type: 'divider' }), '---')
  assert.equal(Notion块文本({ type: 'paragraph', paragraph: { rich_text: [] } }), '')
})

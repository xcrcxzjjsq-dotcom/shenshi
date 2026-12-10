import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  IMA可解析文件,
  IMA文件后缀,
  IMA占位正文,
  规范搜索知识列表,
  规范知识库信息,
  规范知识库列表,
  规范知识列表,
  规范媒体信息
} from '../../主进程/知识/IMA解析'

test('IMA 解析：知识库列表去空、去重并保留名称', () => {
  const 列表 = 规范知识库列表({
    info_list: [
      { id: 'kb1', name: '产品库' },
      { id: 'kb1', name: '重复' },
      { id: '', name: '空 id' },
      { id: 'kb2', name: '' }
    ]
  })
  assert.deepEqual(列表, [
    { id: 'kb1', name: '产品库' },
    { id: 'kb2', name: 'kb2' }
  ])
})

test('IMA 解析：知识库详情映射 id 与名称', () => {
  const 映射 = 规范知识库信息({
    infos: {
      kb1: { name: '产品库' },
      kb2: { name: '' }
    }
  })
  assert.equal(映射.get('kb1'), '产品库')
  assert.equal(映射.get('kb2'), 'kb2')
})

test('IMA 解析：目录列表区分文件与文件夹，带 media_id 的条目不误判为文件夹', () => {
  const 列表 = 规范知识列表({
    knowledge_list: [
      { media_id: 'm1', title: '需求.md', parent_folder_id: 'f1', folder_id: 'f1' },
      { folder_id: 'f1', name: '产品资料', parent_folder_id: 'kb1' },
      { folder_id: 'f1', name: '重复文件夹' },
      { media_id: 'm2', title: '' }
    ],
    is_end: false,
    next_cursor: 'next'
  })
  assert.deepEqual(列表.文档们, [
    { mediaId: 'm1', title: '需求.md', folderId: 'f1', highlight: '' },
    { mediaId: 'm2', title: 'm2', folderId: '', highlight: '' }
  ])
  assert.deepEqual(列表.文件夹们, [{ folderId: 'f1', name: '产品资料', parentFolderId: 'kb1' }])
  assert.equal(列表.末尾, false)
  assert.equal(列表.游标, 'next')
})

test('IMA 解析：搜索结果按 media_id 去重', () => {
  const 列表 = 规范搜索知识列表({
    info_list: [
      { media_id: 'm1', title: 'A', parent_folder_id: 'f1', highlight_content: '命中' },
      { media_id: 'm1', title: '重复' },
      { media_id: '', title: '空' }
    ]
  })
  assert.deepEqual(列表, [{ mediaId: 'm1', title: 'A', folderId: 'f1', highlight: '命中' }])
})

test('IMA 解析：媒体信息区分原文 URL 与笔记 id', () => {
  const 文件 = 规范媒体信息({
    media_type: 1,
    url_info: { url: 'https://example.com/a.pdf', headers: { Authorization: 'Bearer x', Empty: '' } }
  })
  assert.equal(文件.媒体类型, 1)
  assert.equal(文件.原文地址, 'https://example.com/a.pdf')
  assert.deepEqual(文件.原文请求头, { Authorization: 'Bearer x' })
  assert.equal(文件.笔记id, '')

  const 笔记 = 规范媒体信息({ media_type: 11, notebook_ext_info: { notebook_id: 'n1' } })
  assert.equal(笔记.媒体类型, 11)
  assert.equal(笔记.笔记id, 'n1')
  assert.equal(笔记.原文地址, '')
})

test('IMA 解析：文件后缀与可解析类型边界', () => {
  assert.equal(IMA文件后缀(1, 'a'), '.pdf')
  assert.equal(IMA文件后缀(5, 'a.csv'), '.csv')
  assert.equal(IMA文件后缀(5, 'a'), '.xlsx')
  assert.equal(IMA可解析文件(1, 'a.pdf'), true)
  assert.equal(IMA可解析文件(3, 'a.docx'), true)
  assert.equal(IMA可解析文件(3, 'a.doc'), false)
  assert.equal(IMA可解析文件(4, 'a.pptx'), true)
  assert.equal(IMA可解析文件(4, 'a.ppt'), false)
  assert.equal(IMA可解析文件(5, 'a.csv'), true)
  assert.equal(IMA可解析文件(5, 'a.xlsx'), true)
  assert.equal(IMA可解析文件(5, 'a.xls'), false)
  assert.equal(IMA可解析文件(9, 'a.png'), false)
})

test('IMA 解析：占位正文包含明确来源与 media_id', () => {
  const 正文 = IMA占位正文('季度报告', 4, 'm42', 'PPT 暂不支持')
  assert.match(正文, /季度报告/)
  assert.match(正文, /PPT/)
  assert.match(正文, /m42/)
  assert.match(正文, /IMA 客户端/)
})

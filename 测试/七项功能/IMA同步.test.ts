import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 收集知识库文档 } from '../../主进程/知识/IMA同步'
import type { IMA知识列表 } from '../../主进程/知识/IMA解析'

test('IMA 同步：目录递归、路径拼接与重复文件夹不重复遍历', async () => {
  const 调用: string[] = []
  const 客户端 = {
    async 列知识(_知识库: string, 文件夹: string): Promise<IMA知识列表> {
      调用.push(文件夹 || 'root')
      if (!文件夹) {
        return {
          文档们: [{ mediaId: 'm1', title: '根文档', folderId: '', highlight: '' }],
          文件夹们: [{ folderId: 'f1', name: '产品', parentFolderId: 'kb1' }],
          末尾: true,
          游标: ''
        }
      }
      if (文件夹 === 'f1') {
        return {
          文档们: [{ mediaId: 'm2', title: '产品文档', folderId: 'f1', highlight: '' }],
          文件夹们: [{ folderId: 'f1', name: '重复产品', parentFolderId: 'kb1' }],
          末尾: true,
          游标: ''
        }
      }
      return { 文档们: [], 文件夹们: [], 末尾: true, 游标: '' }
    }
  }
  const 结果 = await 收集知识库文档(客户端 as never, { id: 'kb1', name: '产品库' })
  assert.equal(结果.错误们.length, 0)
  assert.deepEqual(结果.文档们.map((项) => [项.mediaId, 项.路径]), [
    ['m1', []],
    ['m2', ['产品']]
  ])
  assert.deepEqual(调用, ['root', 'f1'])
})

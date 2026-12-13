import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 筛选根目录会话, 规整工作区根 } from '../../共享/工作区运行时'
import type { 工作区终端会话 } from '../../共享/类型'

function 会话(id: string, 根目录: string): 工作区终端会话 {
  return { id, 根目录, 程序: 'powershell.exe', 启动时间: 1, 忙碌: false, 当前命令: '' }
}

test('工作区运行时：根目录统一大小写、斜杠和尾斜杠', () => {
  assert.equal(规整工作区根('D:\\项目\\子目录\\'), 'd:/项目/子目录')
  assert.equal(规整工作区根('d:/项目/子目录'), 'd:/项目/子目录')
  assert.equal(规整工作区根(''), '')
})

test('工作区运行时：只保留当前根及其子目录的终端会话', () => {
  const 会话们 = [
    会话('当前', 'D:\\项目\\子目录\\'),
    会话('父级', 'D:\\项目'),
    会话('相似前缀', 'D:\\项目二'),
    会话('其它', 'E:\\项目')
  ]
  assert.deepEqual(
    筛选根目录会话(会话们, 'd:/项目/子目录').map((项) => 项.id),
    ['当前']
  )
  assert.deepEqual(
    筛选根目录会话(会话们, 'D:\\项目').map((项) => 项.id),
    ['当前', '父级']
  )
})

test('工作区运行时：根为空时保留全部，兼容未绑定工作区的旧会话', () => {
  const 会话们 = [会话('甲', 'D:\\甲'), 会话('乙', 'D:\\乙')]
  assert.equal(筛选根目录会话(会话们, '').length, 2)
})

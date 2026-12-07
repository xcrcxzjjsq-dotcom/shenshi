import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 提取文件符号, 建立符号索引, 查找符号引用, 映射测试文件 } from '../../主进程/编码/符号表'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('tsx 语法包能解析组件与常量，不再假装跳过', async () => {
  const 源码 = [
    "import { useState } from 'react'",
    'export function 卡片() {',
    "  return <div className=\"卡片\">你好</div>",
    '}',
    'export const 标题 = 1'
  ].join('\n')
  const 结果 = await 提取文件符号(源码, '.tsx')
  assert.equal(结果.语法错误, false)
  assert.ok(结果.符号.some((项) => 项.名称 === '卡片' && 项.导出))
  assert.ok(结果.符号.some((项) => 项.名称 === '标题' && 项.导出))
})

test('tsx 索引可被引用反查与测试映射使用', async () => {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-tsx-'))
  try {
    fs.mkdirSync(path.join(根, '组件'), { recursive: true })
    fs.writeFileSync(path.join(根, '组件', '卡片.tsx'), 'export function 卡片() { return <div /> }\n', 'utf8')
    fs.writeFileSync(path.join(根, '组件', '使用.tsx'), "import { 卡片 } from './卡片'\nexport const 页面 = <卡片 />\n", 'utf8')
    fs.writeFileSync(path.join(根, '组件', '卡片.test.tsx'), "import { 卡片 } from './卡片'\ntest('卡片', () => 卡片())\n", 'utf8')
    const 索引 = await 建立符号索引(根, { 跳过目录: [] })
    assert.equal(索引.ok, true)
    assert.equal(索引.跳过的tsx, 0)
    assert.ok(索引.文件.some((项) => 项.路径 === '组件/卡片.tsx'))
    const 引用 = 查找符号引用(索引, '卡片')
    assert.ok(引用.定义在.some((项) => 项.路径 === '组件/卡片.tsx'))
    assert.ok(引用.引用者.some((项) => 项.路径 === '组件/使用.tsx'))
    const 映射 = 映射测试文件(['组件/卡片.tsx'], 索引)
    assert.ok(映射.项[0].候选测试.includes('组件/卡片.test.tsx'))
  } finally {
    fs.rmSync(根, { recursive: true, force: true })
  }
})

import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  记录工作区基线,
  读取工作区变更,
  读取变更审阅记录,
  拒绝工作区变更块,
  重做工作区变更块
} from '../../主进程/任务/工作区基线'

function 建工作区(前缀: string): { 目录: string; 会话: string; 文件: string } {
  const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), `shenshi-${前缀}-`))
  const 文件 = path.join(目录, '示例.ts')
  const 行 = Array.from({ length: 18 }, (_, 序) => String(序 + 1).padStart(2, '0'))
  fs.writeFileSync(文件, `${行.join('\n')}\n`, 'utf8')
  return { 目录, 会话: `p5-4-${crypto.randomUUID()}`, 文件 }
}

function 读行(文件: string, 序号: number): string {
  return fs.readFileSync(文件, 'utf8').replace(/\r\n?/g, '\n').split('\n')[序号 - 1]
}

function 改行(文件: string, 序号: number, 值: string): void {
  const 行 = fs.readFileSync(文件, 'utf8').replace(/\r\n?/g, '\n').split('\n')
  行[序号 - 1] = 值
  fs.writeFileSync(文件, 行.join('\n'), 'utf8')
}

test('按块拒绝生成可重做记录，重做后恢复原修改后内容', () => {
  const 现场 = 建工作区('审阅重做')
  try {
    assert.equal(记录工作区基线(现场.会话, 现场.目录), true)
    改行(现场.文件, 2, '02-CHANGED')
    改行(现场.文件, 17, '17-CHANGED')
    const 变更 = 读取工作区变更(现场.会话)
    const 项 = 变更.变更.find((条) => 条.相对路径 === '示例.ts')
    assert.ok(项)
    const 拒绝 = 拒绝工作区变更块(现场.会话, '示例.ts', [1], 项.后哈希 || '')
    assert.equal(拒绝.ok, true)
    assert.equal(读行(现场.文件, 2), '02')
    assert.equal(读行(现场.文件, 17), '17-CHANGED')

    const 记录们 = 读取变更审阅记录(现场.会话)
    assert.equal(记录们.length, 1)
    assert.equal(记录们[0].保留块数, 1)
    assert.deepEqual(记录们[0].已拒绝块, [1])
    assert.equal(记录们[0].可重做, true)
    assert.equal(记录们[0].已重做, false)

    const 重做 = 重做工作区变更块(现场.会话, 记录们[0].id)
    assert.equal(重做.ok, true)
    assert.equal(读行(现场.文件, 2), '02-CHANGED')
    assert.equal(读行(现场.文件, 17), '17-CHANGED')
    assert.equal(读取变更审阅记录(现场.会话)[0].已重做, true)
    assert.equal(读取变更审阅记录(现场.会话)[0].可重做, false)
  } finally {
    fs.rmSync(现场.目录, { recursive: true, force: true })
  }
})

test('拒绝后文件被外部修改时，重做不覆盖外部内容', () => {
  const 现场 = 建工作区('审阅过期')
  try {
    assert.equal(记录工作区基线(现场.会话, 现场.目录), true)
    改行(现场.文件, 2, '02-CHANGED')
    改行(现场.文件, 17, '17-CHANGED')
    const 项 = 读取工作区变更(现场.会话).变更.find((条) => 条.相对路径 === '示例.ts')
    assert.ok(项)
    assert.equal(拒绝工作区变更块(现场.会话, '示例.ts', [1], 项.后哈希 || '').ok, true)
    const 记录 = 读取变更审阅记录(现场.会话)[0]
    assert.ok(记录)

    改行(现场.文件, 5, '05-EXTERNAL')
    const 重做 = 重做工作区变更块(现场.会话, 记录.id)
    assert.equal(重做.ok, false)
    assert.match(重做.message, /已被修改/)
    assert.equal(读行(现场.文件, 5), '05-EXTERNAL')
  } finally {
    fs.rmSync(现场.目录, { recursive: true, force: true })
  }
})

test('新增文件整块拒绝后删除，并能从审阅记录重做恢复', () => {
  const 现场 = 建工作区('审阅新增')
  const 新增 = path.join(现场.目录, '新增.md')
  try {
    assert.equal(记录工作区基线(现场.会话, 现场.目录), true)
    fs.writeFileSync(新增, '甲\n乙\n', 'utf8')
    const 项 = 读取工作区变更(现场.会话).变更.find((条) => 条.相对路径 === '新增.md')
    assert.ok(项)
    assert.equal(拒绝工作区变更块(现场.会话, '新增.md', [1], 项.后哈希 || '').ok, true)
    assert.equal(fs.existsSync(新增), false)

    const 记录 = 读取变更审阅记录(现场.会话).find((条) => 条.相对路径 === '新增.md')
    assert.ok(记录)
    assert.equal(记录.文件已删除, true)
    assert.equal(记录.可重做, true)

    const 重做 = 重做工作区变更块(现场.会话, 记录.id)
    assert.equal(重做.ok, true)
    assert.equal(fs.readFileSync(新增, 'utf8'), '甲\n乙\n')
  } finally {
    fs.rmSync(现场.目录, { recursive: true, force: true })
  }
})

test('重新记录下一轮基线后，上一轮审阅记录仍保留且可重做', () => {
  const 现场 = 建工作区('审阅跨轮')
  try {
    assert.equal(记录工作区基线(现场.会话, 现场.目录), true)
    改行(现场.文件, 2, '02-CHANGED')
    const 项 = 读取工作区变更(现场.会话).变更.find((条) => 条.相对路径 === '示例.ts')
    assert.ok(项)
    assert.equal(拒绝工作区变更块(现场.会话, '示例.ts', [1], 项.后哈希 || '').ok, true)
    const 原记录 = 读取变更审阅记录(现场.会话)[0]
    assert.ok(原记录)

    // 下一轮发送会重新记录基线；审阅历史不能因此被清空
    assert.equal(记录工作区基线(现场.会话, 现场.目录), true)
    const 跨轮记录 = 读取变更审阅记录(现场.会话).find((条) => 条.id === 原记录.id)
    assert.ok(跨轮记录)
    assert.equal(跨轮记录.可重做, true)

    const 重做 = 重做工作区变更块(现场.会话, 原记录.id)
    assert.equal(重做.ok, true)
    assert.equal(读行(现场.文件, 2), '02-CHANGED')
  } finally {
    fs.rmSync(现场.目录, { recursive: true, force: true })
  }
})

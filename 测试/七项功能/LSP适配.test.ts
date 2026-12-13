import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { 查询LSP能力, 关闭LSP服务, 读取LSP状态, 读取LSP配置文件, 保存用户LSP配置, 刷新LSP配置缓存, 重命名LSP符号 } from '../../主进程/编码/LSP适配'

function 建工作区(): string {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), '神识-lsp-'))
  fs.mkdirSync(path.join(根, '.神识'), { recursive: true })
  const 假服务器 = path.resolve(__dirname, '../../../测试/资源/LSP假服务器.mjs')
  fs.writeFileSync(
    path.join(根, '.神识', 'lsp.json'),
    JSON.stringify({
      服务器: [
        {
          扩展: ['.py'],
          命令: process.execPath,
          参数: [假服务器],
          语言: 'python'
        }
      ]
    }),
    'utf8'
  )
  fs.writeFileSync(path.join(根, '示例.py'), 'def 示例():\n  return 1\n', 'utf8')
  return 根
}

test('LSP 适配：悬停、补全、定义和诊断按配置走外部语言服务器', async () => {
  const 根 = 建工作区()
  try {
    const 悬停 = await 查询LSP能力(根, '示例.py', '悬停', 1, 5)
    assert.equal(悬停.ok, true)
    assert.match(悬停.悬停, /假服务器/)
    assert.match(悬停.悬停, /悬停成功/)
    assert.doesNotMatch(悬停.悬停, /\*\*/)

    const 补全 = await 查询LSP能力(根, '示例.py', '补全', 1, 5)
    assert.equal(补全.ok, true)
    assert.equal(补全.补全[0]?.名称, '示例方法')
    assert.equal(补全.补全[0]?.种类, '方法')

    const 定义 = await 查询LSP能力(根, '示例.py', '定义', 1, 5)
    assert.equal(定义.ok, true)
    assert.equal(定义.定义[0]?.路径, '示例.py')
    assert.equal(定义.定义[0]?.行, 1)
    assert.equal(定义.引用.length, 2)
    assert.match(定义.说明, /定义/)
    assert.match(定义.说明, /引用/)

    const 诊断 = await 查询LSP能力(根, '示例.py', '诊断', 1, 1)
    assert.equal(诊断.ok, true)
    assert.equal(诊断.诊断[0]?.消息, '假诊断')
    assert.equal(诊断.诊断[0]?.严重度, '错误')
    assert.equal(诊断.诊断[0]?.来源, 'LSP')
  } finally {
    关闭LSP服务()
    await new Promise((完成) => setTimeout(完成, 500))
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('LSP 适配：没有显式配置时自动发现本机语言服务器', async () => {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), '神识-lsp-自动-'))
  const 命令目录 = path.join(根, 'bin dir')
  const 旧路径 = process.env.PATH
  fs.mkdirSync(命令目录, { recursive: true })
  const 假服务器 = path.resolve(__dirname, '../../../测试/资源/LSP假服务器.mjs')
  const 本地假服务器 = path.join(命令目录, 'server.mjs')
  fs.copyFileSync(假服务器, 本地假服务器)
  if (process.platform === 'win32') {
    fs.writeFileSync(
      path.join(命令目录, 'pyright-langserver.cmd'),
      `@echo off\r\n"${process.execPath}" "%~dp0server.mjs" %*\r\n`,
      'utf8'
    )
  } else {
    fs.writeFileSync(
      path.join(命令目录, 'pyright-langserver'),
      `#!/bin/sh\nexec "${process.execPath}" "${本地假服务器}" "$@"\n`,
      { encoding: 'utf8', mode: 0o755 }
    )
  }
  fs.writeFileSync(path.join(根, '示例.py'), 'def 示例():\n  return 1\n', 'utf8')
  process.env.PATH = `${命令目录}${path.delimiter}${旧路径 || ''}`
  try {
    const 悬停 = await 查询LSP能力(根, '示例.py', '悬停', 1, 5)
    assert.equal(悬停.ok, true)
    assert.match(悬停.悬停, /假服务器/)
  } finally {
    process.env.PATH = 旧路径
    关闭LSP服务()
    await new Promise((完成) => setTimeout(完成, 500))
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('LSP 适配：没有配置或扩展名不匹配时不伪造结果', async () => {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), '神识-lsp-空-'))
  const 旧路径 = process.env.PATH
  const 空路径 = path.join(根, '无命令')
  fs.mkdirSync(空路径, { recursive: true })
  process.env.PATH = 空路径
  try {
    fs.writeFileSync(path.join(根, '示例.py'), 'print(1)\n', 'utf8')
    const 无配置 = await 查询LSP能力(根, '示例.py', '悬停', 1, 1)
    assert.equal(无配置.ok, false)
    assert.match(无配置.说明, /没有配置语言服务器/)

    fs.mkdirSync(path.join(根, '.神识'), { recursive: true })
    fs.writeFileSync(
      path.join(根, '.神识', 'lsp.json'),
      JSON.stringify({ 服务器: [{ 扩展: ['.rs'], 命令: process.execPath, 参数: [] }] }),
      'utf8'
    )
    const 不匹配 = await 查询LSP能力(根, '示例.py', '悬停', 1, 1)
    assert.equal(不匹配.ok, false)
    assert.match(不匹配.说明, /没有配置语言服务器/)
  } finally {
    process.env.PATH = 旧路径
    关闭LSP服务()
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('LSP 适配：重命名按 WorkspaceEdit 写回工作区', async () => {
  const 根 = 建工作区()
  try {
    const 结果 = await 重命名LSP符号(根, '示例.py', 1, 5, '新名')
    assert.equal(结果.ok, true)
    assert.equal(结果.旧名称, '示例')
    assert.equal(结果.修改[0]?.路径, '示例.py')
    assert.match(fs.readFileSync(path.join(根, '示例.py'), 'utf8'), /^def 新名\(\):/)
  } finally {
    关闭LSP服务()
    await new Promise((完成) => setTimeout(完成, 500))
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('LSP 适配：用户级路径优先于 PATH 自动发现，并在状态里标记为自定义', async () => {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), '神识-lsp-用户-'))
  const 配置目录 = fs.mkdtempSync(path.join(os.tmpdir(), '神识-lsp-配置-'))
  const 用户配置 = path.join(配置目录, 'lsp-servers.json')
  const 假服务器 = path.resolve(__dirname, '../../../测试/资源/LSP假服务器.mjs')
  fs.writeFileSync(path.join(根, '示例.py'), 'def 示例():\n  return 1\n', 'utf8')
  保存用户LSP配置(用户配置, ['.py'], process.execPath, [假服务器], 'python')
  try {
    const 状态 = 读取LSP状态(根, 读取LSP配置文件(用户配置))
    const Python = 状态.find((项) => 项.名称 === 'Python')
    assert.equal(Python?.已找到, true)
    assert.equal(Python?.来源, '自定义')
    assert.equal(Python?.命令, process.execPath)
    assert.equal(Python?.语言, 'python')

    const 悬停 = await 查询LSP能力(根, '示例.py', '悬停', 1, 5, undefined, 读取LSP配置文件(用户配置))
    assert.equal(悬停.ok, true)
    assert.match(悬停.悬停, /假服务器/)
  } finally {
    关闭LSP服务()
    刷新LSP配置缓存()
    await new Promise((完成) => setTimeout(完成, 600))
    fs.rmSync(根, { recursive: true, force: true })
    fs.rmSync(配置目录, { recursive: true, force: true })
  }
})


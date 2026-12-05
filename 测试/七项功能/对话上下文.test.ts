import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { 检索对话上下文, 读取上下文附件 } from '../../主进程/上下文检索'

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), '神识上下文-'))
fs.mkdirSync(path.join(根, 'src'))
fs.mkdirSync(path.join(根, 'node_modules', 'ignored'), { recursive: true })
fs.writeFileSync(path.join(根, 'src', 'main.ts'), 'export const answer = 42\n')
fs.writeFileSync(path.join(根, '说明.md'), '# 项目说明\n')
fs.writeFileSync(path.join(根, 'node_modules', 'ignored', 'secret.ts'), '不应检索')

after(() => fs.rmSync(根, { recursive: true, force: true }))

test('文件检索按相对路径匹配并忽略依赖目录', async () => {
  const 结果 = await 检索对话上下文(根, 'main', 'file')
  assert.deepEqual(结果.map((项) => 项.路径), ['src/main.ts'])
  const 依赖 = await 检索对话上下文(根, 'secret', 'file')
  assert.deepEqual(依赖, [])
})

test('文件夹与文件使用各自类型，选中后转换为真实附件', async () => {
  const 目录 = await 检索对话上下文(根, 'src', 'folder')
  assert.equal(目录.length, 1)
  assert.equal(目录[0].类型, 'folder')
  const 文件 = (await 检索对话上下文(根, 'main', 'file'))[0]
  const 附件 = await 读取上下文附件(根, 文件)
  assert.equal(附件.name, 'main.ts')
  assert.match(附件.content, /answer = 42/)
})

test('上下文附件拒绝读取工作目录之外的路径', async () => {
  await assert.rejects(
    () => 读取上下文附件(根, { id: 'file:../outside', 类型: 'file', 名称: 'outside', 路径: '../outside' }),
    /上下文路径超出当前工作目录|ENOENT/
  )
})

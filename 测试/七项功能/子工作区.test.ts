import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { 创建子工作区, 清理子工作区 } from '../../主进程/智能体/子工作区'

function 临时根(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-worktree-'))
}

test('子工作区复制构建/测试必需的资源白名单，不复制 node_modules', () => {
  const 根 = 临时根()
  const 源 = path.join(根, '源')
  const 目标 = path.join(根, '副本')
  try {
    fs.mkdirSync(path.join(源, '主进程'), { recursive: true })
    fs.mkdirSync(path.join(源, '资源', '语法'), { recursive: true })
    fs.mkdirSync(path.join(源, '资源', '沙箱'), { recursive: true })
    fs.mkdirSync(path.join(源, '测试'), { recursive: true })
    fs.writeFileSync(path.join(源, '主进程', '入口.ts'), 'export const 值 = 1\n')
    fs.writeFileSync(path.join(源, '资源', '语法', 'tsx.wasm'), 'wasm')
    fs.writeFileSync(path.join(源, '资源', '沙箱', '启动器.cs'), 'class A {}')
    fs.writeFileSync(path.join(源, '测试', '示例.test.ts'), 'test("a", () => {})')
    fs.writeFileSync(path.join(源, 'package.json'), '{}')
    fs.writeFileSync(path.join(源, 'tsconfig.test.json'), '{}')
    fs.writeFileSync(path.join(源, 'vite.config.mts'), 'export default {}')
    fs.mkdirSync(path.join(源, 'node_modules'), { recursive: true })
    fs.writeFileSync(path.join(源, 'node_modules', '巨无霸.js'), '不要复制')

    const 结果 = 创建子工作区(源, 目标)
    assert.equal(结果.依赖链接, 'junction')
    assert.ok(fs.existsSync(path.join(目标, '资源', '语法', 'tsx.wasm')))
    assert.ok(fs.existsSync(path.join(目标, '资源', '沙箱', '启动器.cs')))
    assert.ok(fs.existsSync(path.join(目标, '测试', '示例.test.ts')))
    assert.ok(fs.existsSync(path.join(目标, 'tsconfig.test.json')))
    assert.ok(fs.existsSync(path.join(目标, 'vite.config.mts')))
    // node_modules 是复用依赖的 junction，不是整树复制；通过链接仍能读到源依赖。
    assert.equal(fs.lstatSync(path.join(目标, 'node_modules')).isSymbolicLink(), true)
  } finally {
    // 副本里有指向源 node_modules 的 junction；先按生产清理逻辑拆链接，再删根目录。
    try {
      if (fs.existsSync(目标)) 清理子工作区(目标)
    } catch {
      // 测试清理失败不应掩盖断言结果
    }
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('清理子工作区不跟随 node_modules junction，目标依赖保持完整', () => {
  const 根 = 临时根()
  const 源依赖 = path.join(根, '真实依赖')
  const 副本 = path.join(根, '副本')
  try {
    fs.mkdirSync(源依赖, { recursive: true })
    fs.writeFileSync(path.join(源依赖, '包.json'), '{"name":"dep"}')
    fs.mkdirSync(副本, { recursive: true })
    fs.symlinkSync(源依赖, path.join(副本, 'node_modules'), 'junction')
    fs.writeFileSync(path.join(副本, '文件.ts'), 'export {}')

    const 结果 = 清理子工作区(副本)
    assert.equal(结果.已删除, true)
    assert.equal(fs.existsSync(副本), false)
    assert.equal(fs.existsSync(path.join(源依赖, '包.json')), true)
  } finally {
    fs.rmSync(根, { recursive: true, force: true })
  }
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  关闭语义服务,
  查询语义诊断,
  查询语义补全,
  查询语义悬停,
  重命名语义符号
} from '../../主进程/编码/语义'

function 建工作区(): string {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-lsp-'))
  fs.writeFileSync(path.join(根, 'tsconfig.json'), '{"compilerOptions":{"strict":true,"target":"ES2022"},"include":["*.ts"]}\n', 'utf8')
  fs.writeFileSync(
    path.join(根, '工具.ts'),
    'export function 打招呼(名字: string) { return `你好，${名字}` }\nexport const 版本 = 1\n',
    'utf8'
  )
  fs.writeFileSync(
    path.join(根, '使用.ts'),
    "import { 打招呼 } from './工具'\nexport const 结果 = 打招呼('世界')\n",
    'utf8'
  )
  fs.writeFileSync(path.join(根, '成员.ts'), "const 文本 = 'abc'\n文本.\n", 'utf8')
  fs.writeFileSync(path.join(根, '错误.ts'), "const 数字: number = '不是数字'\n", 'utf8')
  return 根
}

test('语义补全：成员补全返回真实类型方法，import 行回退到工作区索引', () => {
  const 根 = 建工作区()
  try {
    const 成员 = 查询语义补全('成员.ts', 2, 4, '.', 根)
    assert.equal(成员.ok, true)
    assert.ok(成员.项.some((项) => 项.名称 === 'charAt'))
    const 导入 = 查询语义补全('使用.ts', 1, 10, undefined, 根)
    assert.equal(导入.ok, true)
    assert.ok(导入.项.some((项) => 项.名称 === '打招呼'))
  } finally {
    关闭语义服务()
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('语义诊断：类型错误定位到行列并给出 TS 错误码', () => {
  const 根 = 建工作区()
  try {
    const 结果 = 查询语义诊断('错误.ts', 根)
    assert.equal(结果.ok, true)
    assert.equal(结果.项.length, 1)
    assert.equal(结果.项[0].行, 1)
    assert.ok(结果.项[0].列 > 0)
    assert.equal(结果.项[0].严重度, '错误')
    assert.match(结果.项[0].消息, /string.*number|number.*string/i)
  } finally {
    关闭语义服务()
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('语义悬停：返回符号、类型和定义位置，不返回 HTML', () => {
  const 根 = 建工作区()
  try {
    const 结果 = 查询语义悬停('使用.ts', 2, 20, 根)
    assert.equal(结果.ok, true)
    assert.match(结果.内容, /打招呼/)
    assert.match(结果.内容, /定义：工具\.ts/)
    assert.doesNotMatch(结果.内容, /<[^>]+>/)
  } finally {
    关闭语义服务()
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('语义覆盖：诊断、悬停和补全使用未保存内容且不写盘', () => {
  const 根 = 建工作区()
  try {
    const 诊断原文 = fs.readFileSync(path.join(根, '错误.ts'), 'utf8')
    const 诊断 = 查询语义诊断('错误.ts', 根, 'const 数字: number = 1\n')
    assert.equal(诊断.ok, true)
    assert.equal(诊断.项.length, 0)
    assert.equal(fs.readFileSync(path.join(根, '错误.ts'), 'utf8'), 诊断原文)

    const 悬停 = 查询语义悬停('错误.ts', 1, 7, 根, "const 数字: string = '文本'\n")
    assert.equal(悬停.ok, true)
    assert.match(悬停.内容, /数字.*string|string.*数字/)

    const 补全 = 查询语义补全('成员.ts', 2, 4, '.', 根, 'const 文本 = 123\n文本.\n')
    assert.equal(补全.ok, true)
    assert.ok(补全.项.some((项) => 项.名称 === 'toFixed'))
    assert.ok(!补全.项.some((项) => 项.名称 === 'charAt'))
    assert.match(fs.readFileSync(path.join(根, '成员.ts'), 'utf8'), /文本\.\n/)
  } finally {
    关闭语义服务()
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('语义重命名：跨文件替换定义与引用，不碰无关文本', () => {
  const 根 = 建工作区()
  try {
    const 结果 = 重命名语义符号('工具.ts', 1, 17, '问候', 根)
    assert.equal(结果.ok, true)
    assert.equal(结果.修改.length, 2)
    assert.ok(结果.修改.reduce((和, 项) => 和 + 项.替换数, 0) >= 2)
    assert.match(fs.readFileSync(path.join(根, '工具.ts'), 'utf8'), /问候/)
    assert.match(fs.readFileSync(path.join(根, '使用.ts'), 'utf8'), /问候/)
    assert.doesNotMatch(fs.readFileSync(path.join(根, '工具.ts'), 'utf8'), /打招呼/)
  } finally {
    关闭语义服务()
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('语义重命名：非法标识符被拒绝，文件保持原样', () => {
  const 根 = 建工作区()
  try {
    const 原 = fs.readFileSync(path.join(根, '工具.ts'), 'utf8')
    const 结果 = 重命名语义符号('工具.ts', 1, 17, '1 非法', 根)
    assert.equal(结果.ok, false)
    assert.match(结果.错误 || '', /标识符|名称/)
    assert.equal(fs.readFileSync(path.join(根, '工具.ts'), 'utf8'), 原)
  } finally {
    关闭语义服务()
    fs.rmSync(根, { recursive: true, force: true })
  }
})

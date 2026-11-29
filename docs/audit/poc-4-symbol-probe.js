/**
 * 探针：确认 web-tree-sitter 0.25.10 + tree-sitter-typescript.wasm 的真实 API 与节点类型名。
 * 运行：node docs\audit\poc-4-symbol-probe.js
 */
const path = require('path')
const fs = require('fs')

;(async () => {
  const 根 = process.cwd()
  const { Parser, Language } = require(path.join(根, 'node_modules', 'web-tree-sitter', 'tree-sitter.cjs'))
  const tsWasm = path.join(根, 'node_modules', 'web-tree-sitter', 'tree-sitter.wasm')
  const 语法 = path.join(根, '资源', '语法', 'tree-sitter-typescript.wasm')
  console.log('cjs 入口:', require.resolve('web-tree-sitter'))
  console.log('tree-sitter.wasm 存在:', fs.existsSync(tsWasm))
  console.log('typescript.wasm 存在:', fs.existsSync(语法))

  await Parser.init({ locateFile: () => tsWasm })
  const 语言 = await Language.load(语法)
  const 解析器 = new Parser()
  解析器.setLanguage(语言)

  const 源码 = `
import fs from 'node:fs'
import { 甲, 乙 } from './其他'

export interface 配置 { 名称: string }
export type 模式 = 'a' | 'b'
export const 上限 = 6
export function 计算(输入: number): number { return 输入 * 2 }
export class 引擎 {
  启动() { return true }
  static 创建(): 引擎 { return new 引擎() }
}
const 内部 = () => 1
`
  const 树 = 解析器.parse(源码)
  const 根节点 = 树.rootNode
  console.log('根类型:', 根节点.type, '错误:', 根节点.hasError)
  const 顶层 = 根节点.namedChildren.map((项) => 项.type)
  console.log('顶层类型:', JSON.stringify(顶层))
  for (const 节点 of 根节点.namedChildren) {
    const 名节点 = 节点.childForFieldName('name')
    console.log(
      ' -',
      节点.type,
      '| name字段:',
      名节点 ? 名节点.text : '（无）',
      '| 行:',
      节点.startPosition.row + 1 + '-' + (节点.endPosition.row + 1),
      '| 首子:',
      节点.namedChildren.map((项) => 项.type).slice(0, 4).join(',')
    )
  }
  // 类内方法
  const 类节点 = 根节点.namedChildren.find((项) => 项.type === 'class_declaration')
  if (类节点) {
    const 体 = 类节点.childForFieldName('body')
    console.log(
      '类体成员:',
      JSON.stringify(
        (体 ? 体.namedChildren : []).map((项) => `${项.type}:${项.childForFieldName('name') ? 项.childForFieldName('name').text : ''}`)
      )
    )
  }
  // import 提取
  const 导入 = 根节点.namedChildren.filter((项) => 项.type === 'import_statement')
  for (const 项 of 导入) {
    const 源 = 项.childForFieldName('source')
    console.log('import:', 项.text.replace(/\n/g, ' ').slice(0, 80), '→ source:', 源 ? 源.text : '无')
  }
  const 起 = process.hrtime.bigint()
  for (let i = 0; i < 20; i += 1) 解析器.parse(源码)
  console.log('20 次解析耗时(ms):', Math.round(Number(process.hrtime.bigint() - 起) / 1e6))
})()

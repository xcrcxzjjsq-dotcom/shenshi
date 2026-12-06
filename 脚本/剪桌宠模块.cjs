/**
 * 把 ipc.ts 里的桌宠相关声明剪到 主进程/桌宠/状态.ts。
 * 只跑一次，跑完可删。
 */
const fs = require('fs')
const path = require('path')
const ts = require('typescript')

const 根 = path.resolve(__dirname, '..')
const 源文件 = path.join(根, '主进程', 'ipc.ts')
const 目标 = path.join(根, '主进程', '桌宠', '状态.ts')

const 名单 = new Set([
  '桌宠窗口',
  '桌宠状态值',
  '桌宠提示值',
  '桌宠缩放值',
  '桌宠形象值',
  '伙伴形象表',
  '伙伴图数据',
  '桌宠窗口尺寸',
  '应用桌宠窗口',
  '是桌宠页'
])

const 原文 = fs.readFileSync(源文件, 'utf8')
const 源 = ts.createSourceFile(源文件, 原文, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)

const 命中 = []
function 遍历(节点) {
  if (ts.isFunctionDeclaration(节点) && 节点.name && 名单.has(节点.name.text)) {
    命中.push({ 名: 节点.name.text, 起: 节点.getFullStart(), 止: 节点.end })
  } else if (ts.isVariableStatement(节点)) {
    for (const 声明 of 节点.declarationList.declarations) {
      if (ts.isIdentifier(声明.name) && 名单.has(声明.name.text)) {
        命中.push({ 名: 声明.name.text, 起: 节点.getFullStart(), 止: 节点.end })
      }
    }
  }
  ts.forEachChild(节点, 遍历)
}
遍历(源)

if (命中.length !== 名单.size) {
  console.error(`只找到 ${命中.length}/${名单.size}：${命中.map((h) => h.名).join('、')}`)
  process.exit(1)
}

命中.sort((a, b) => a.起 - b.起)

const 头部 = `/**
 * 桌面伙伴的状态与窗口。
 *
 * 窗口引用、状态值、形象资源都在这里，注册层只读；改状态走 设桌宠状态。
 */
import { BrowserWindow, app, screen } from 'electron'
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

`

const 片段 = 命中.map((h) => 原文.slice(h.起, h.止).replace(/^\s+/, '')).join('\n\n')

const 尾部 = `

/** 系统:桌宠状态 写入；桌宠窗口轮询读取 */
export function 设桌宠状态(状态: string, 提示 = ''): void {
  桌宠状态值 = String(状态 || '空闲')
  桌宠提示值 = String(提示 || '')
}

export function 取桌宠状态(): { 状态: string; 提示: string } {
  return { 状态: 桌宠状态值, 提示: 桌宠提示值 }
}
`

fs.mkdirSync(path.dirname(目标), { recursive: true })
fs.writeFileSync(目标, 头部 + 片段 + 尾部, 'utf8')
console.log(`写入 主进程/桌宠/状态.ts（${(头部 + 片段 + 尾部).split('\n').length} 行）`)

// 从 ipc.ts 删除
const 删除区间 = 命中.map((h) => [h.起, h.止]).sort((a, b) => b[0] - a[0])
let 结果 = 原文
for (const [起, 止] of 删除区间) 结果 = 结果.slice(0, 起) + 结果.slice(止)
结果 = 结果.replace(/\n{3,}/g, '\n\n')
fs.writeFileSync(源文件, 结果, 'utf8')
console.log(`ipc.ts：${原文.split('\n').length} → ${结果.split('\n').length} 行`)

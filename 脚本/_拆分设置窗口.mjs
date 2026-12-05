import fs from 'node:fs'
import path from 'node:path'

const 根 = path.resolve('渲染进程/新壳')
const 主路径 = path.join(根, '设置窗口.tsx')
const 原文 = fs.readFileSync(主路径, 'utf8')

function 找(标记) {
  const 位置 = 原文.indexOf(标记)
  if (位置 < 0) throw new Error(`找不到标记：${标记}`)
  return 位置
}

const 共享起点 = 找('type 设置页 =')
const 基础起点 = 找('function 通用页(属性: 页面属性)')
const 智能起点 = 找('function 记忆页(属性: 页面属性)')
const 数据起点 = 找('function 模型页(_属性: 页面属性)')
const 安全起点 = 找('function 权限自检卡(属性:')
const 主组件起点 = 找('export function 设置窗口(属性:')

const 导入区 = 原文.slice(0, 共享起点)
const 共享区 = 原文.slice(共享起点, 基础起点)
const 基础区 = 原文.slice(基础起点, 智能起点)
const 智能区 = 原文.slice(智能起点, 数据起点)
const 数据区 = 原文.slice(数据起点, 安全起点)
const 安全区 = 原文.slice(安全起点, 主组件起点)
const 主组件 = 原文.slice(主组件起点)

function 导出函数(文本, 名称们) {
  for (const 名称 of 名称们) {
    文本 = 文本.replace(`function ${名称}(`, `export function ${名称}(`)
  }
  return 文本
}

const 共享输出 =
  `import type { 应用设置 } from '../../共享/类型'\n\n` +
  `export type 设置页 =` +
  共享区
    .slice(共享区.indexOf('设置页 =') + '设置页 ='.length)
    .replace('function 解析设置页(', 'export function 解析设置页(')
    .replace('interface 导航项 {', 'export interface 导航项 {')
    .replace('const 导航项们:', 'export const 导航项们:')
    .replace('const 组顺序:', 'export const 组顺序:')
    .replace('function 应用字号(', 'export function 应用字号(')
    .replace('function 当前字号(', 'export function 当前字号(')
    .replace('type 动效偏好 =', 'export type 动效偏好 =')
    .replace('function 当前动效偏好(', 'export function 当前动效偏好(')
    .replace('function 应用动效偏好(', 'export function 应用动效偏好(')
    .replace('function 实际主题(', 'export function 实际主题(')
    .replace('interface 页面属性 {', 'export interface 页面属性 {')
    .replace('const 页面默认键:', 'export const 页面默认键:')
    .replace('function 取路径值(', 'export function 取路径值(')
    .replace('const 行默认键:', 'export const 行默认键:')

const 基础输出 =
  导入区 +
  `import { 页面属性, 应用字号, 当前字号, 动效偏好, 当前动效偏好, 应用动效偏好, 实际主题 } from './设置窗口-共享'\n\n` +
  导出函数(基础区, ['通用页', '外观页', '快捷键页', '规范卡'])

const 智能输出 =
  导入区 +
  `import { 页面属性 } from './设置窗口-共享'\nimport { 规范卡 } from './设置窗口-基础'\n\n` +
  导出函数(智能区, ['记忆页', '智能体页'])

const 数据输出 =
  导入区 +
  `import { 页面属性 } from './设置窗口-共享'\n\n` +
  导出函数(数据区, ['模型页', '数据页', '应用页'])

const 安全输出 =
  导入区 +
  `import { 页面属性 } from './设置窗口-共享'\n\n` +
  导出函数(安全区, ['安全页', '运行环境页'])

const 主导入 =
  导入区 +
  `import { 通用页, 外观页, 快捷键页 } from './设置窗口-基础'\n` +
  `import { 记忆页, 智能体页 } from './设置窗口-智能'\n` +
  `import { 模型页, 数据页, 应用页 } from './设置窗口-数据'\n` +
  `import { 安全页, 运行环境页 } from './设置窗口-安全环境'\n` +
  `import { 设置页, 解析设置页, 导航项们, 组顺序, 应用字号, 当前字号, 实际主题, 页面默认键, 行默认键, 取路径值 } from './设置窗口-共享'\n\n`

fs.writeFileSync(path.join(根, '设置窗口-共享.ts'), 共享输出, 'utf8')
fs.writeFileSync(path.join(根, '设置窗口-基础.tsx'), 基础输出, 'utf8')
fs.writeFileSync(path.join(根, '设置窗口-智能.tsx'), 智能输出, 'utf8')
fs.writeFileSync(path.join(根, '设置窗口-数据.tsx'), 数据输出, 'utf8')
fs.writeFileSync(path.join(根, '设置窗口-安全环境.tsx'), 安全输出, 'utf8')
fs.writeFileSync(主路径, 主导入 + 主组件, 'utf8')

console.log('拆分完成')
console.log(`共享 ${共享输出.split('\n').length} 行`)
console.log(`基础 ${基础输出.split('\n').length} 行`)
console.log(`智能 ${智能输出.split('\n').length} 行`)
console.log(`数据 ${数据输出.split('\n').length} 行`)
console.log(`安全 ${安全输出.split('\n').length} 行`)
console.log(`主文件 ${(主导入 + 主组件).split('\n').length} 行`)

import fs from 'node:fs'
import path from 'node:path'

const 根 = path.resolve('渲染进程/新壳')
const 主入口 = path.resolve('渲染进程/主入口.tsx')
const 源 = path.join(根, '新壳-模型与编码.css')
const 原文 = fs.readFileSync(源, 'utf8')

const 标记们 = [
  ['新壳-编码与能力.css', '编码工作区'],
  ['新壳-浏览器.css', '内置浏览器'],
  ['新壳-模型库.css', '自定义模型'],
  ['新壳-视觉与设置.css', '深色主题预览：真正用暗底、浅字和低亮度卡片'],
  ['新壳-对话与专家团.css', '对话富文本与附件'],
  ['新壳-工作台与能力.css', '1.8.0 任务工作台'],
  ['新壳-信息架构收口.css', '1.8.4 P1 信息架构收口'],
  ['新壳-视觉基准.css', '字号基准：正文 13px'],
  ['新壳-导航与抽屉.css', 'V2：全局导航与设置二级导航统一选中态语言'],
  ['新壳-模型中枢.css', '模型中枢（设置 → 模型）'],
  ['新壳-工作台收尾.css', '神识工作台：焦点框、顶栏、内嵌导航与右侧工作区']
]

/** 粗略检查偏移处是否在顶层：返回花括号深度，忽略字符串与注释 */
function 深度At(文本, 截止) {
  let 深度 = 0
  let 引号 = ''
  let 注释 = false
  for (let i = 0; i < 截止; i += 1) {
    const 字 = 文本[i]
    const 下 = 文本[i + 1]
    if (注释) {
      if (字 === '*' && 下 === '/') {
        注释 = false
        i += 1
      }
      continue
    }
    if (引号) {
      if (字 === '\\') i += 1
      else if (字 === 引号) 引号 = ''
      continue
    }
    if (字 === '/' && 下 === '*') {
      注释 = true
      i += 1
      continue
    }
    if (字 === '"' || 字 === "'") {
      引号 = 字
      continue
    }
    if (字 === '{') 深度 += 1
    else if (字 === '}') 深度 -= 1
  }
  return 深度
}

const 位置们 = []
for (const [文件, 标记] of 标记们) {
  const 位置 = 原文.indexOf(标记)
  if (位置 < 0) throw new Error(`找不到标记：${标记}`)
  const 深度 = 深度At(原文, 位置)
  if (深度 !== 0) throw new Error(`标记不在顶层（深度 ${深度}）：${标记}`)
  位置们.push({ 文件, 位置 })
}
位置们.sort((甲, 乙) => 甲.位置 - 乙.位置)
位置们.push({ 文件: '', 位置: 原文.length })

for (let i = 0; i < 位置们.length - 1; i += 1) {
  const 当前 = 位置们[i]
  const 下一 = 位置们[i + 1]
  const 片段 = 原文.slice(当前.位置, 下一.位置)
  fs.writeFileSync(path.join(根, 当前.文件), 片段, 'utf8')
  console.log(`${当前.文件}: ${片段.length} B`)
}

const 导入 = 位置们
  .slice(0, -1)
  .map((项) => `import './新壳/${项.文件}'`)
  .join('\n')
const 入口文本 = fs.readFileSync(主入口, 'utf8')
const 旧 = "import './新壳/新壳-模型与编码.css'"
if (!入口文本.includes(旧)) throw new Error('主入口没有找到 新壳-模型与编码.css 导入')
fs.writeFileSync(主入口, 入口文本.replace(旧, 导入), 'utf8')
fs.unlinkSync(源)
console.log('CSS 细分完成')

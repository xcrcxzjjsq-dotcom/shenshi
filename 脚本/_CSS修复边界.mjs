import fs from 'node:fs'
import path from 'node:path'

const 根 = path.resolve('渲染进程/新壳')
const 文件们 = [
  '新壳-外壳.css',
  '新壳-工作区.css',
  '新壳-编码与能力.css',
  '新壳-浏览器.css',
  '新壳-模型库.css',
  '新壳-视觉与设置.css',
  '新壳-对话与专家团.css',
  '新壳-工作台与能力.css',
  '新壳-信息架构收口.css',
  '新壳-视觉基准.css',
  '新壳-导航与抽屉.css',
  '新壳-模型中枢.css',
  '新壳-工作台收尾.css'
]
const 标记们 = [
  ['新壳-工作区.css', '编排画布'],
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

const 原文 = 文件们.map((文件) => fs.readFileSync(path.join(根, 文件), 'utf8')).join('')

function 注释起点(标记位置) {
  const 注释 = 原文.lastIndexOf('/*', 标记位置)
  if (注释 < 0) return 标记位置
  const 中间 = 原文.slice(注释 + 2, 标记位置)
  return /^[=\-\s]*$/.test(中间) ? 注释 : 标记位置
}

const 位置们 = []
for (const [文件, 标记] of 标记们) {
  const 标记位置 = 原文.indexOf(标记)
  if (标记位置 < 0) throw new Error(`找不到标记：${标记}`)
  位置们.push({ 文件, 位置: 注释起点(标记位置) })
}
位置们.sort((甲, 乙) => 甲.位置 - 乙.位置)
for (let i = 1; i < 位置们.length; i += 1) {
  if (位置们[i].位置 <= 位置们[i - 1].位置) throw new Error('标记顺序异常')
}
位置们.push({ 文件: '', 位置: 原文.length })

for (let i = 0; i < 位置们.length - 1; i += 1) {
  const 片段 = 原文.slice(位置们[i].位置, 位置们[i + 1].位置)
  fs.writeFileSync(path.join(根, 位置们[i].文件), 片段, 'utf8')
  console.log(`${位置们[i].文件}: ${片段.length} B`)
}
console.log('CSS 注释边界修复完成')

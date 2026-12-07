/**
 * 通道前缀检查。
 *
 * 挡的是「新的 IPC 面悄悄诞生」：主进程给渲染层暴露通道时会写一个前缀，
 * 新前缀意味着应用多了一张对外面孔。这种扩张应当是一次有意识的决定，
 * 而不是某次提交里顺手多出来的一行。
 *
 * 只拦「新前缀」。既有前缀下增删通道不报错——那是功能迭代，不是边界扩张。
 *
 * 用法：
 *   node 脚本/通道前缀检查.cjs           比对基线，新增前缀则退出码 1
 *   node 脚本/通道前缀检查.cjs --基线    重设基线
 */

const fs = require('fs')
const path = require('path')

const 项目根 = path.resolve(__dirname, '..')
const 主进程根 = path.join(项目根, '主进程')
const 基线路径 = path.join(__dirname, '通道前缀基线.json')

function 收集文件(目录) {
  const 结果 = []
  for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
    const 全 = path.join(目录, 项.name)
    if (项.isDirectory()) 结果.push(...收集文件(全))
    else if (项.name.endsWith('.ts')) 结果.push(全)
  }
  return 结果
}

const 注册正则 = /注册通道\(\s*'([^']+)'/g
const 前缀表 = new Map()
let 总数 = 0

for (const 文件 of 收集文件(主进程根)) {
  const 文本 = fs.readFileSync(文件, 'utf8')
  let 匹配
  while ((匹配 = 注册正则.exec(文本))) {
    总数 += 1
    const 通道 = 匹配[1]
    // 既有域用「域:动作」，超进化域按 v2 指令用「域.动作」；两种分隔都算域前缀，
    // 否则点号通道会整批落到「(无前缀)」，前缀门禁就失效了。
    const 分隔位置 = 通道.search(/[:.]/)
    const 前缀 = 分隔位置 > 0 ? 通道.slice(0, 分隔位置) : '(无前缀)'
    if (!前缀表.has(前缀)) 前缀表.set(前缀, { 数: 0, 文件: new Set() })
    const 项 = 前缀表.get(前缀)
    项.数 += 1
    项.文件.add(path.relative(项目根, 文件).replace(/\\/g, '/'))
  }
}

const 当前 = {}
for (const [前缀, 项] of 前缀表) 当前[前缀] = 项.数

const 建基线 = process.argv.includes('--基线')

if (建基线) {
  const 结构 = {
    总数,
    前缀数: 前缀表.size,
    前缀: Object.fromEntries(
      [...前缀表.entries()].sort((甲, 乙) => 乙[1].数 - 甲[1].数).map(([前缀, 项]) => [前缀, 项.数])
    )
  }
  fs.writeFileSync(基线路径, JSON.stringify(结构, null, 2) + '\n', 'utf8')
  console.log(`基线已写入：${总数} 个通道，${前缀表.size} 种前缀`)
  process.exit(0)
}

if (!fs.existsSync(基线路径)) {
  console.log('缺少基线文件，先跑一次：node 脚本/通道前缀检查.cjs --基线')
  process.exit(1)
}

const 基线 = JSON.parse(fs.readFileSync(基线路径, 'utf8'))
const 新前缀 = [...前缀表.keys()].filter((前缀) => !(前缀 in 基线.前缀))
const 消失前缀 = Object.keys(基线.前缀).filter((前缀) => !前缀表.has(前缀))
const 总数变化 = 总数 - 基线.总数

if (新前缀.length > 0) {
  console.log('新增了 IPC 前缀（应用多了一张对外面孔，需要显式确认）：')
  for (const 前缀 of 新前缀) {
    const 项 = 前缀表.get(前缀)
    console.log(`  ${前缀}：${项.数} 个通道，注册于 ${[...项.文件].join(' , ')}`)
  }
  console.log('\n确认这批通道确实要暴露给渲染层后，跑：node 脚本/通道前缀检查.cjs --基线')
  process.exit(1)
}

if (消失前缀.length > 0) {
  console.log(`有前缀整组消失：${消失前缀.join('、')}`)
  console.log('确认是有意移除后，跑：node 脚本/通道前缀检查.cjs --基线')
  process.exit(1)
}

const 提示 = 总数变化 === 0 ? '' : `，通道总数 ${基线.总数} → ${总数}`
console.log(`通道前缀检查通过：${前缀表.size} 种前缀，${总数} 个通道${提示}，无新增前缀`)

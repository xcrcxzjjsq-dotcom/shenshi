/**
 * 根设施下沉：事件总线 / 本地日期 / 解析 / 安装路径 移入 基础/ 后，改所有 import。
 *
 * 这四个文件只依赖 node: 与 electron，不持有业务状态，
 * 却被几十个域 import 成「(根)」跨域。下沉到基础层后，依赖关系不变，
 * 但不再计为跨域——它们本来就是全项目设施，不是某个业务域的实现。
 *
 * 用法：node 脚本/根设施下沉.cjs
 */
const fs = require('node:fs')
const path = require('node:path')

const 主进程 = path.join(__dirname, '..', '主进程')
const 基础目录 = path.join(主进程, '基础')
const 设施 = ['事件总线', '本地日期', '解析', '安装路径']

let 改文件数 = 0
let 改处数 = 0

function 遍历(目录, 结果 = []) {
  for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
    const 全 = path.join(目录, 项.name)
    if (项.isDirectory()) {
      遍历(全, 结果)
    } else if (项.name.endsWith('.ts')) {
      结果.push(全)
    }
  }
  return 结果
}

for (const 全 of 遍历(主进程)) {
  // 基础层内部的引用不用改：文件与引用都在同一目录
  if (全 === 基础目录 || 全.startsWith(基础目录 + path.sep)) continue

  const 原 = fs.readFileSync(全, 'utf-8')
  let 新 = 原
  let 本文件 = 0

  for (const 名 of 设施) {
    const 正则 = new RegExp(`from\\s*(['"])((?:\\.\\.?\\/)+)${名}\\1`, 'g')
    新 = 新.replace(正则, (全行, 引号, 前缀) => {
      本文件 += 1
      return `from ${引号}${前缀}基础/${名}${引号}`
    })
  }

  if (新 !== 原) {
    fs.writeFileSync(全, 新, 'utf-8')
    改文件数 += 1
    改处数 += 本文件
  }
}

console.log(`根设施下沉：改写 ${改文件数} 个文件，${改处数} 处 import`)

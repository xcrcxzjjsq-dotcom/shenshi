/**
 * 路径基础化：把数据根与三个路径函数从数据层迁到基础层后，改所有外部引用。
 *
 * 做两件事：
 *   1. '...数据根'（含 ./ 与 ../数据层/） -> 正确的 基础/数据根 相对路径
 *   2. '...数据库' 里的 数据目录 / 默认工作目录 / 数据库路径 拆到 基础/路径
 *
 * 正则用 [^{}]*? 而不是 [\s\S]*?：符号列表里不会出现花括号，
 * 而 [\s\S]*? 会跨过中间其它 import，把整段吞进一个匹配。
 *
 * 幂等：已经改过的文件再跑不会重复插入。
 */
const fs = require('node:fs')
const path = require('node:path')

const 根 = path.resolve(__dirname, '..')
const 主进程 = path.join(根, '主进程')
const 基础目录 = path.join(主进程, '基础')
const 路径符号 = new Set(['数据目录', '默认工作目录', '数据库路径'])
const 跳过目录 = new Set(['node_modules', 'dist'])

let 改文件数 = 0

function 遍历(dir, 结果 = []) {
  for (const 项 of fs.readdirSync(dir, { withFileTypes: true })) {
    if (项.isDirectory()) {
      if (跳过目录.has(项.name)) continue
      遍历(path.join(dir, 项.name), 结果)
    } else if (项.name.endsWith('.ts')) {
      结果.push(path.join(dir, 项.name))
    }
  }
  return 结果
}

for (const 文件 of 遍历(主进程)) {
  if (文件 === 基础目录 || 文件.startsWith(基础目录 + path.sep)) continue
  let 源 = fs.readFileSync(文件, 'utf-8')
  const 原 = 源
  const 基础前缀 = path.relative(path.dirname(文件), 基础目录).replace(/\\/g, '/')

  // 1. 数据根整体迁移
  源 = 源.replace(/(['"])((?:\.{1,2}\/)+(?:数据层\/)?数据根)\1/g, (_全, 引号) => {
    return `${引号}${基础前缀}/数据根${引号}`
  })

  // 2. 从数据库模块的导入里拆出路径符号
  源 = 源.replace(
    /import\s+(type\s+)?\{([^{}]*?)\}\s*from\s*(['"])((?:\.{1,2}\/)+(?:数据层\/)?数据库)\3/g,
    (全, 类型前缀, 符号串, 引号, 原路径) => {
      const 符号 = 符号串
        .split(',')
        .map((项) => 项.trim())
        .filter(Boolean)
      const 路径项 = 符号.filter((项) => 路径符号.has(项))
      if (路径项.length === 0) return 全

      const 剩余 = 符号.filter((项) => !路径符号.has(项))
      const 行们 = []
      if (剩余.length > 0) {
        if (符号串.includes('\n')) {
          行们.push(
            `import ${类型前缀 ?? ''}{\n${剩余.map((项) => `  ${项}`).join(',\n')}\n} from ${引号}${原路径}${引号}`
          )
        } else {
          行们.push(
            `import ${类型前缀 ?? ''}{ ${剩余.join(', ')} } from ${引号}${原路径}${引号}`
          )
        }
      }
      行们.push(
        `import ${类型前缀 ?? ''}{ ${路径项.join(', ')} } from ${引号}${基础前缀}/路径${引号}`
      )
      return 行们.join('\n')
    }
  )

  if (源 !== 原) {
    fs.writeFileSync(文件, 源, 'utf-8')
    改文件数++
  }
}

console.log(`路径基础化：改写 ${改文件数} 个文件`)

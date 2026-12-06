/**
 * 数据仓库能力化：把业务域对 消息/会话/任务/知识库/记忆 五个仓库的直接 import
 * 换成 取能力模块 派发。
 *
 * 只改业务域，不改 注册/（适配层）与根目录（入口）。
 * 任务仓库的两个常量是配置值，不是实现，保留直接 import。
 *
 * 用法：node 脚本/仓库能力化.cjs
 */
const fs = require('node:fs')
const path = require('node:path')

const 主进程 = path.join(__dirname, '..', '主进程')
const 仓库能力 = {
  消息仓库: '数据层.消息仓库',
  会话仓库: '数据层.会话仓库',
  任务仓库: '数据层.任务仓库',
  知识库仓库: '数据层.知识库仓库',
  记忆仓库: '数据层.记忆仓库',
  审计链: '数据层.审计链',
  版本库: '数据层.版本库',
  密钥仓库: '数据层.密钥仓库',
  技能版本仓库: '数据层.技能版本仓库',
  进化基线仓库: '数据层.进化基线仓库',
  提醒仓库: '数据层.提醒仓库'
}
const 常量符号 = new Set(['任务运行失效毫秒', '任务心跳间隔', '密钥键'])
const 排除域 = new Set(['数据层', '注册'])

function 遍历(目录, 结果 = []) {
  for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
    const 全 = path.join(目录, 项.name)
    if (项.isDirectory()) 遍历(全, 结果)
    else if (项.name.endsWith('.ts')) 结果.push(全)
  }
  return 结果
}

function 相对路径(从文件, 到模块) {
  let 结果 = path.relative(path.dirname(从文件), path.join(主进程, 到模块)).replace(/\\/g, '/')
  if (!结果.startsWith('.')) 结果 = './' + 结果
  return 结果
}

function 转义(文本) {
  return 文本.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

let 改文件 = 0
let 改符号 = 0

for (const 全 of 遍历(主进程)) {
  const 相对文件 = path.relative(主进程, 全).replace(/\\/g, '/')
  const 段 = 相对文件.split('/')
  if (段.length === 1) continue
  if (排除域.has(段[0])) continue

  const 原 = fs.readFileSync(全, 'utf8')
  let 新 = 原
  let 本文件 = 0
  const 声明们 = []

  for (const [仓库, 能力名] of Object.entries(仓库能力)) {
    const 正则 = new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*'([^']*数据层/${仓库})'`, 'g')
    新 = 新.replace(正则, (_全行, 符号串, 模块路径) => {
      const 符号们 = 符号串
        .split(',')
        .map((项) => 项.trim())
        .filter(Boolean)
      const 类型们 = 符号们.filter((项) => /^type\s+/.test(项))
      const 常量们 = 符号们.filter((项) => 常量符号.has(项))
      const 函数们 = 符号们.filter((项) => !常量符号.has(项) && !/^type\s+/.test(项))
      const 行们 = []
      if (常量们.length > 0) 行们.push(`import { ${常量们.join(', ')} } from '${模块路径}'`)
      if (类型们.length > 0) {
        行们.push(
          `import type { ${类型们.map((项) => 项.replace(/^type\s+/, '')).join(', ')} } from '${模块路径}'`
        )
      }
      if (函数们.length > 0) {
        const 到仓库 = 相对路径(全, `数据层/${仓库}`)
        声明们.push(
          `const ${仓库} = 取能力模块<typeof import('${到仓库}')>('${能力名}', '${段[0]}')`
        )
        声明们.push(`const { ${函数们.join(', ')} } = ${仓库}`)
        本文件 += 函数们.length
      }
      return 行们.join('\n')
    })
  }

  if (声明们.length > 0) {
    const 到能力 = 相对路径(全, '内核/能力')
    const 已有 = 新.match(new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*'${转义(到能力)}'`))
    if (已有) {
      const 已有符号 = 已有[1]
        .split(',')
        .map((项) => 项.trim())
        .filter(Boolean)
      if (!已有符号.includes('取能力模块')) {
        新 = 新.replace(
          已有[0],
          `import { ${[...已有符号, '取能力模块'].join(', ')} } from '${到能力}'`
        )
      }
    } else {
      声明们.unshift(`import { 取能力模块 } from '${到能力}'`)
    }

    const 行们 = 新.split('\n')
    let 最后import = -1
    for (let i = 0; i < 行们.length; i++) {
      if (/^\s*import\s/.test(行们[i]) || /^\s*\}\s*from\s*'/.test(行们[i])) 最后import = i
    }
    行们.splice(最后import + 1, 0, '', ...声明们)
    新 = 行们.join('\n')
  }

  if (新 !== 原) {
    fs.writeFileSync(全, 新, 'utf8')
    改文件 += 1
    改符号 += 本文件
    console.log(`改 ${相对文件}：${本文件} 个符号`)
  }
}

console.log(`完成：${改文件} 个文件，${改符号} 个符号`)

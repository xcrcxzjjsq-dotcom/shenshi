/**
 * 元数据能力化：把外部对 读取元数据 / 写入元数据 的直接 import 换成内核能力派发。
 *
 * 元数据是运行键值表（心跳时间、额度快照、任务模式），不是设置本体，
 * 也不涉及用户数据；调用方只有 任务 / 模型 / 进化 三个域。
 * 能力声明里逐个列出这三个域，而不是 '*'——写入类能力保留调用方清单，
 * 以后新增域时改一行声明，比放开给全体更可控。
 *
 * 用法：node 脚本/元数据能力化.cjs
 */

const fs = require('node:fs')
const path = require('node:path')

const 主进程 = path.join(__dirname, '..', '主进程')

const 能力化 = {
  读取元数据: '数据层.读取元数据',
  写入元数据: '数据层.写入元数据'
}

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

function 取域名(相对文件) {
  const 段 = 相对文件.split('/')
  return 段.length > 1 ? 段[0] : '内核'
}

let 改动文件 = 0
let 改动符号 = 0

for (const 全 of 遍历(主进程)) {
  const 相对文件 = path.relative(主进程, 全).replace(/\\/g, '/')
  // 数据层内部继续直接调用，模块内聚不该绕容器
  if (相对文件.startsWith('数据层/')) continue

  const 原 = fs.readFileSync(全, 'utf8')
  const 到能力 = 相对路径(全, '内核/能力')
  const 到仓库 = 相对路径(全, '数据层/设置仓库')
  const 域 = 取域名(相对文件)

  let 本文件改动 = 0
  const 新 = 原.replace(
    /import\s*\{([^}]*)\}\s*from\s*'([^']*数据层\/设置仓库)'/g,
    (原行, 符号串) => {
      const 符号们 = 符号串
        .split(',')
        .map((项) => 项.trim())
        .filter(Boolean)
      const 要转 = 符号们.filter((项) => 能力化[项])
      if (要转.length === 0) return 原行

      // 已经转过的文件重复跑时不再插入，保持幂等
      if (原.includes(`取能力<typeof import('${到仓库}').${要转[0]}>`)) return 原行

      const 保留 = 符号们.filter((项) => !能力化[项])
      const 行们 = []
      if (保留.length > 0) 行们.push(`import { ${保留.join(', ')} } from '${到仓库}'`)
      if (!原.includes(`from '${到能力}'`)) 行们.push(`import { 取能力 } from '${到能力}'`)
      行们.push('')
      行们.push(`// 元数据经内核派发，调用方 '${域}'`)
      for (const 符号 of 要转) {
        行们.push(
          `const ${符号} = 取能力<typeof import('${到仓库}').${符号}>('${能力化[符号]}', '${域}')`
        )
      }
      本文件改动 += 要转.length
      return 行们.join('\n')
    }
  )

  if (新 !== 原) {
    fs.writeFileSync(全, 新, 'utf8')
    改动文件 += 1
    改动符号 += 本文件改动
    console.log(`改 ${相对文件}：${本文件改动} 个符号`)
  }
}

console.log(`完成：${改动文件} 个文件，${改动符号} 个符号`)

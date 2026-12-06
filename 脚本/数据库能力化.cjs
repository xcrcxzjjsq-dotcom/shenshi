/**
 * 数据库能力化：把外部对 获取数据库 / 关闭数据库 / 落盘全部数据库 的直接 import
 * 换成内核能力派发。
 *
 * 只改这三项。数据目录 / 默认工作目录 / 数据库路径 属于路径计算，
 * 且「数据层.路径」的允许调用方还只写着 沙箱/工具/维护，权限声明没准备好，
 * 本批不动——硬改会被容器当场拒绝，属于假迁移。
 *
 * 用法：node 脚本/数据库能力化.cjs
 */

const fs = require('node:fs')
const path = require('node:path')

const 主进程 = path.join(__dirname, '..', '主进程')

const 目标文件 = [
  '任务/炼神仓库.ts',
  '任务/炼神情报引擎.ts',
  '任务/情报表.ts',
  '定时/定时仓库.ts',
  '工具/本地工具.ts',
  '工具/评测.ts',
  '技能/技能库.ts',
  '智能体/账本.ts',
  '模型/自动标题.ts',
  '模型中枢/仓库.ts',
  '模型中枢/服务.ts',
  '模型中枢/用量仓库.ts',
  '编排/仓库.ts',
  '记忆/规范.ts',
  '进化/进化仓库.ts',
  '进化/失败归因仓库.ts',
  '注册/系统.ts',
  'main.ts'
]

const 能力化 = {
  获取数据库: '数据层.数据库',
  关闭数据库: '数据层.关闭',
  落盘全部数据库: '数据层.落盘'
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

for (const 相对文件 of 目标文件) {
  const 全 = path.join(主进程, 相对文件)
  const 原 = fs.readFileSync(全, 'utf8')
  const 到能力 = 相对路径(全, '内核/能力')
  const 到数据库 = 相对路径(全, '数据层/数据库')
  const 域 = 取域名(相对文件)

   let 本文件改动 = 0
  const 新 = 原.replace(
    /import\s*\{([^}]*)\}\s*from\s*'([^']*数据层\/数据库)'/g,
    (原行, 符号串, 模块路径) => {
      const 符号们 = 符号串
        .split(',')
        .map((项) => 项.trim())
        .filter(Boolean)
      const 要转 = 符号们.filter((项) => 能力化[项])
      if (要转.length === 0) return 原行

      const 保留 = 符号们.filter((项) => !能力化[项])
      const 行们 = []
      if (保留.length > 0) 行们.push(`import { ${保留.join(', ')} } from '${模块路径}'`)
      行们.push(`import { 取能力 } from '${到能力}'`)
      行们.push('')
      行们.push(`// 数据库能力经内核派发，调用方 '${域}'`)
      for (const 符号 of 要转) {
        行们.push(
          `const ${符号} = 取能力<typeof import('${到数据库}').${符号}>('${能力化[符号]}', '${域}')`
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
  } else {
    console.log(`未变 ${相对文件}`)
  }
}

console.log(`完成：${改动文件} 个文件，${改动符号} 个符号`)

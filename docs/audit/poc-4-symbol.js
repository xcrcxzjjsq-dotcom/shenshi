/**
 * 阶段 4 遗留 A1/A2 验收：符号表（文件→符号→引用）与测试映射。
 * 运行：node docs\audit\poc-4-symbol.js  （纯 node；cwd 必须是源码根，语法包在 资源\语法）
 */
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()

;(async () => {
  const 符号表 = require(path.join(根, 'dist-main', '主进程', '编码', '符号表.js'))
  let 通过 = 0
  let 失败 = 0
  const 断言 = (名, 条件, 详情) => {
    if (条件) {
      通过 += 1
      console.log('[PASS] ' + 名)
    } else {
      失败 += 1
      console.log('[FAIL] ' + 名 + (详情 ? ' — ' + 详情 : ''))
    }
  }

  const 预热 = await 符号表.预热符号表()
  断言('语法包可以初始化', 预热.ok, 预热.错误)

  const 源码 = `
import fs from 'node:fs'
import { 甲 } from './其他'
export interface 配置 { 名称: string }
export type 模式 = 'a' | 'b'
export const 上限 = 6
export function 计算(输入: number): number { return 输入 * 2 }
export class 引擎 {
  启动() { return true }
  static 创建(): 引擎 { return new 引擎() }
}
const 内部 = () => 1
export { 某物 } from './再导出'
`
  const 单文件 = await 符号表.提取文件符号(源码)
  const 名 = (种类) => 单文件.符号.filter((项) => 项.种类 === 种类).map((项) => 项.名称)
  console.log('[单文件符号] ' + JSON.stringify(单文件.符号))
  console.log('[单文件导入] ' + JSON.stringify(单文件.导入))
  断言('提取接口', 名('接口').includes('配置'))
  断言('提取类型别名', 名('类型').includes('模式'))
  断言('提取导出常量', 名('常量').includes('上限') && 单文件.符号.find((项) => 项.名称 === '上限').导出 === true)
  断言('提取函数', 名('函数').includes('计算'))
  断言('提取类', 名('类').includes('引擎'))
  断言('提取类方法并标注所属类', 单文件.符号.some((项) => 项.种类 === '方法' && 项.名称 === '启动' && 项.所属 === '引擎'))
  断言('未导出常量也收录但标记未导出', 单文件.符号.some((项) => 项.名称 === '内部' && 项.导出 === false))
  断言('提取 import 目标（去引号）', 单文件.导入.includes('node:fs') && 单文件.导入.includes('./其他'))
  断言('提取 export from 目标', 单文件.导入.includes('./再导出'))
  断言('行号是 1 起算', 单文件.符号.find((项) => 项.名称 === '计算').行 === 7)
  断言('正常源码无语法错误', 单文件.语法错误 === false)

  const 坏 = await 符号表.提取文件符号('export function 破( {' )
  断言('坏源码标记语法错误', 坏.语法错误 === true)

  // ---- 建索引 + 引用 + 测试映射（临时目录，标题都是真实文件）----
  const 临时 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-symbol-'))
  fs.mkdirSync(path.join(临时, 'src'), { recursive: true })
  fs.mkdirSync(path.join(临时, 'src', '__tests__'), { recursive: true })
  fs.writeFileSync(path.join(临时, 'src', '甲.ts'), "export function 甲函数() { return 1 }\nexport const 甲常量 = 2\n")
  fs.writeFileSync(path.join(临时, 'src', '乙.ts'), "import { 甲函数 } from './甲'\nexport const 乙常量 = 甲函数()\n")
  fs.writeFileSync(path.join(临时, 'src', '__tests__', '甲.test.ts'), "import { 甲函数 } from '../甲'\n")
  fs.writeFileSync(path.join(临时, 'src', '丙.ts'), 'export const 丙常量 = 3\n')
  fs.writeFileSync(path.join(临时, 'src', '界面.tsx'), 'export const 界面 = 1\n')
  fs.mkdirSync(path.join(临时, 'node_modules'), { recursive: true })
  fs.writeFileSync(path.join(临时, 'node_modules', '依赖.ts'), 'export const 不该出现 = 1\n')

  const 索引 = await 符号表.建立符号索引(临时)
  console.log('[索引] ' + JSON.stringify({ 文件数: 索引.文件数, 符号数: 索引.符号数, tsx: 索引.跳过的tsx, 截断: 索引.截断, 耗时: 索引.耗时毫秒 }))
  console.log('[索引文件] ' + JSON.stringify(索引.文件.map((项) => ({ 路径: 项.路径, 符号: 项.符号.map((符) => 符.名称), 导入: 项.导入 }))))
  断言('索引成功', 索引.ok, 索引.错误)
  断言('索引 4 个 ts 文件', 索引.文件数 === 4, `${索引.文件数}`)
  断言('tsx 单独计数而不是假装索引', 索引.跳过的tsx === 1, `${索引.跳过的tsx}`)
  断言('node_modules 被跳过', !索引.文件.some((项) => 项.路径.includes('node_modules')))
  断言('索引里能找到甲函数', 索引.符号数 >= 4 && 索引.文件.some((项) => 项.符号.some((符) => 符.名称 === '甲函数')))
  断言('说明里写清 tsx 未索引', 索引.说明.includes('.tsx') || 索引.说明.includes('tsx'))

  const 引用 = 符号表.查找符号引用(索引, '甲函数')
  console.log('[引用] ' + JSON.stringify(引用))
  断言('查到定义位置', 引用.定义在.some((项) => 项.路径 === 'src/甲.ts'))
  断言('按导入关系找到引用者', 引用.引用者.some((项) => 项.路径 === 'src/乙.ts'))
  断言('测试文件也算引用者', 引用.引用者.some((项) => 项.路径 === 'src/__tests__/甲.test.ts'))
  断言('不把定义文件自己算引用者', !引用.引用者.some((项) => 项.路径 === 'src/甲.ts'))
  const 不存在 = 符号表.查找符号引用(索引, '并不存在')
  断言('查不到时明确说没找到', 不存在.定义在.length === 0 && 不存在.说明.includes('没有名为'))

  const 映射 = 符号表.映射测试文件(['src/甲.ts', 'src/丙.ts', 'src/乙.ts'], 索引)
  console.log('[测试映射] ' + JSON.stringify(映射))
  断言('甲.ts 映射到同名测试', 映射.项.find((项) => 项.变更 === 'src/甲.ts').候选测试.includes('src/__tests__/甲.test.ts'))
  断言('丙.ts 无测试时兜底全量', 映射.项.find((项) => 项.变更 === 'src/丙.ts').兜底全量 === true)
  断言('说明统计兜底数', 映射.说明.includes('兜底'))

  const 不存在目录 = await 符号表.建立符号索引(path.join(临时, '没有这个目录'))
  断言('目录不存在给中文错误', !不存在目录.ok && 不存在目录.错误.includes('不存在'), 不存在目录.错误)
  const 空路径 = await 符号表.建立符号索引('')
  断言('空路径给中文错误', !空路径.ok && 空路径.错误.includes('没有设置'), 空路径.错误)

  const 截断索引 = await 符号表.建立符号索引(临时, { 文件上限: 20 })
  断言('文件上限生效但不误报截断', 截断索引.截断 === false)

  try {
    fs.rmSync(临时, { recursive: true, force: true })
  } catch {}
  console.log(`\n合计 ${通过 + 失败} 项，通过 ${通过}，失败 ${失败}`)
  process.exit(失败 === 0 ? 0 : 1)
})()

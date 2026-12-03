import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { 批量采集站点, 去重资源 } = require('../dist-main/共享/资源汇聚.js')
const { 下载资源 } = require('../dist-main/共享/资源下载.js')

const 参数 = process.argv.slice(2)
const 网址们 = []
const 请求头 = {}
let 令牌 = ''
let 输出文件 = path.resolve(process.cwd(), '资源汇聚结果.json')
let 下载目录 = ''
let 规则 = {}
let 最大页数 = 100
let 超时毫秒 = 12000
let 重试次数 = 3

function 用法() {
  return `多源资源汇聚独立命令

用法：
  npm run resource:collect -- <网址...> [选项]
  npm run resource:collect -- --file urls.txt --out result.json

选项：
  --file <路径>          从 TXT、CSV 或 JSON 文本批量读取网址，可重复
  --token <令牌>         私有站点 Bearer 令牌
  --header <名称: 内容>  自定义请求头，可重复
  --rules <路径>         网页爬取规则 JSON 文件
  --out <路径>           资源元数据输出文件，默认 ./资源汇聚结果.json
  --download-dir <目录>  同时下载各资源当前版本，支持断点续传与 SHA-256 校验
  --max-pages <数量>     单站点分页上限，默认 100
  --timeout <毫秒>       单请求超时，默认 12000
  --retries <次数>       下载重试次数，默认 3
  --help                 显示此帮助

退出码：全部站点与请求的下载成功为 0；任一站点或下载失败为 1。`
}

function 选项值(序, 名称) {
  const 值 = 参数[序 + 1]
  if (!值 || 值.startsWith('--')) throw new Error(`${名称} 缺少参数`)
  return 值
}

for (let 序 = 0; 序 < 参数.length; 序 += 1) {
  const 项 = 参数[序]
  if (项 === '--help' || 项 === '-h') {
    console.log(用法())
    process.exit(0)
  } else if (项 === '--file') {
    const 文件 = 选项值(序, 项)
    序 += 1
    const 原文 = await fs.promises.readFile(path.resolve(文件), 'utf-8')
    网址们.push(...(原文.match(/https?:\/\/[^\s,"'<>\\]+/gi) || []))
  } else if (项 === '--token') {
    令牌 = 选项值(序, 项)
    序 += 1
  } else if (项 === '--header') {
    const 原文 = 选项值(序, 项)
    序 += 1
    const 分隔 = 原文.indexOf(':')
    if (分隔 <= 0) throw new Error('--header 必须使用“名称: 内容”格式')
    请求头[原文.slice(0, 分隔).trim()] = 原文.slice(分隔 + 1).trim()
  } else if (项 === '--rules') {
    规则 = JSON.parse(await fs.promises.readFile(path.resolve(选项值(序, 项)), 'utf-8'))
    序 += 1
  } else if (项 === '--out') {
    输出文件 = path.resolve(选项值(序, 项))
    序 += 1
  } else if (项 === '--download-dir') {
    下载目录 = path.resolve(选项值(序, 项))
    序 += 1
  } else if (项 === '--max-pages') {
    最大页数 = Number(选项值(序, 项))
    序 += 1
  } else if (项 === '--timeout') {
    超时毫秒 = Number(选项值(序, 项))
    序 += 1
  } else if (项 === '--retries') {
    重试次数 = Number(选项值(序, 项))
    序 += 1
  } else if (项.startsWith('--')) {
    throw new Error(`未知选项：${项}\n\n${用法()}`)
  } else {
    网址们.push(项)
  }
}

if (!网址们.length) throw new Error(`请至少提供一个网址或网址清单。\n\n${用法()}`)
if (!Number.isInteger(最大页数) || 最大页数 < 1 || 最大页数 > 1000) throw new Error('--max-pages 必须是 1 到 1000 的整数')
if (!Number.isFinite(超时毫秒) || 超时毫秒 < 1000) throw new Error('--timeout 必须是不小于 1000 的毫秒数')
if (!Number.isInteger(重试次数) || 重试次数 < 0 || 重试次数 > 10) throw new Error('--retries 必须是 0 到 10 的整数')
if (!规则 || Array.isArray(规则) || typeof 规则 !== 'object') throw new Error('--rules 文件必须包含 JSON 对象')

const 唯一网址 = [...new Set(网址们)]
console.error(`开始处理 ${唯一网址.length} 个站点…`)
const 采集 = await 批量采集站点(唯一网址, {
  令牌,
  请求头,
  规则,
  最大页数,
  超时毫秒,
  进度: (阶段, 网址) => console.error(`  ${阶段}：${网址}`)
}, (完成, 总数, 网址) => console.error(`[${完成}/${总数}] ${网址}`))

const 资源 = 去重资源(采集.结果们.flatMap((项) => 项.资源))
const 下载们 = []
if (下载目录) {
  for (const 条目 of 资源) {
    const 版本 = 条目.版本们.find((项) => 项.版本 === 条目.版本) || 条目.版本们[0]
    if (!版本?.下载地址) {
      下载们.push({ 资源id: 条目.id, 名称: 条目.名称, 状态: '跳过', 说明: '当前版本没有二进制下载地址' })
      continue
    }
    const 站点 = 采集.结果们.find((项) => 项.站点.id === 版本.站点id)?.站点
    const 同源 = 站点 && new URL(站点.网址).origin === new URL(版本.下载地址).origin
    const 扩展 = path.extname(new URL(版本.下载地址).pathname).slice(0, 12) || '.bin'
    let 上次进度 = -25
    try {
      console.error(`下载：${条目.名称} ${版本.版本 || ''}`)
      const 结果 = await 下载资源({
        地址: 版本.下载地址,
        目标路径: path.join(下载目录, `${条目.id}${扩展}`),
        基准地址: 站点?.网址,
        校验值: 版本.校验值,
        请求头: 同源 ? { ...请求头, ...(令牌 && !Object.keys(请求头).some((键) => 键.toLowerCase() === 'authorization') ? { Authorization: `Bearer ${令牌}` } : {}) } : {},
        重试次数,
        进度: (已下载, 总字节) => {
          if (总字节 <= 0) return
          const 当前进度 = Math.min(100, Math.floor(已下载 / 总字节 * 100))
          if (当前进度 >= 上次进度 + 25 || 当前进度 === 100 && 上次进度 !== 100) {
            console.error(`  ${当前进度}%`)
            上次进度 = 当前进度
          }
        }
      })
      下载们.push({ 资源id: 条目.id, 名称: 条目.名称, 版本: 版本.版本, 状态: '完成', ...结果 })
    } catch (错误) {
      下载们.push({ 资源id: 条目.id, 名称: 条目.名称, 版本: 版本.版本, 状态: '失败', 错误: 错误 instanceof Error ? 错误.message : String(错误) })
    }
  }
}

const 输出 = {
  生成时间: new Date().toISOString(),
  站点: 采集.结果们.map((项) => ({ ...项.站点, 分页数: 项.分页数, 告警们: 项.告警们 })),
  资源,
  失败们: 采集.失败们,
  下载们
}
await fs.promises.mkdir(path.dirname(输出文件), { recursive: true })
await fs.promises.writeFile(输出文件, `${JSON.stringify(输出, null, 2)}\n`, 'utf-8')
console.error(`已写入 ${输出文件}：资源 ${资源.length} 项，站点失败 ${采集.失败们.length} 个，下载失败 ${下载们.filter((项) => 项.状态 === '失败').length} 项。`)
if (采集.失败们.length || 下载们.some((项) => 项.状态 === '失败') || !采集.结果们.length) process.exitCode = 1

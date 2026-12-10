'use strict'

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

function 哈希(文件) {
  return crypto.createHash('sha256').update(fs.readFileSync(文件)).digest('hex')
}

function 记录(文件) {
  const 信息 = fs.statSync(文件)
  return { 大小: 信息.size, sha256: 哈希(文件) }
}

/**
 * 安装包内置基线：
 * - 把发布启动器放进 发布包/自治；
 * - 当前指针指向应用根（../../神识.exe），不复制第二份 900MB release；
 * - 启动器自身仍只校验入口与 app.asar，后续自治发布写入 releases/。
 */
async function 准备安装基线(context) {
  const 输出 = context.appOutDir
  const 发布根 = path.join(输出, '发布包', '自治')
  const 元数据 = path.join(发布根, '元数据')
  fs.mkdirSync(元数据, { recursive: true })
  fs.mkdirSync(path.join(发布根, '运行'), { recursive: true })

  const 启动器源 = path.join(__dirname, '..', '资源', '发布', '神识启动器.exe')
  const 启动器目标 = path.join(发布根, '神识启动器.exe')
  if (!fs.existsSync(启动器源)) throw new Error(`发布启动器不存在：${启动器源}`)
  fs.copyFileSync(启动器源, 启动器目标)

  const 入口 = '神识.exe'
  const 应用包 = 'resources/app.asar'
  const 入口路径 = path.join(输出, 入口)
  const 应用包路径 = path.join(输出, 应用包)
  if (!fs.existsSync(入口路径)) throw new Error(`安装基线缺少入口：${入口路径}`)
  if (!fs.existsSync(应用包路径)) throw new Error(`安装基线缺少应用包：${应用包路径}`)

  const 版本 = String(context.packager?.appInfo?.version || require('../package.json').version)
  const 版本id = `${版本}-内置`
  const 清单 = {
    版本,
    版本id,
    创建时间: new Date().toISOString(),
    源目录: '.',
    入口: '../../神识.exe',
    应用包,
    文件数: 2,
    总字节: fs.statSync(入口路径).size + fs.statSync(应用包路径).size,
    文件哈希: {
      [入口]: 记录(入口路径),
      [应用包]: 记录(应用包路径)
    }
  }
  const 清单路径 = path.join(元数据, '内置.json')
  fs.writeFileSync(清单路径, JSON.stringify(清单, null, 2), 'utf8')
  const 指针 = {
    版本,
    版本id,
    清单: '元数据/内置.json',
    清单哈希: 哈希(清单路径),
    入口: '../../神识.exe',
    创建时间: new Date().toISOString()
  }
  fs.writeFileSync(path.join(发布根, '当前.json'), JSON.stringify(指针, null, 2), 'utf8')
  fs.rmSync(path.join(发布根, '上一个.json'), { force: true })
  fs.writeFileSync(
    path.join(发布根, '发布配置.json'),
    JSON.stringify({ 版本id: '', 观察秒: 0, 自动回滚: false, 观察截止: 0 }, null, 2),
    'utf8'
  )
  console.log(`[安装基线] ${版本id} -> ${发布根}`)
}

async function 打包后处理(context) {
  const 清理 = require('./清理自动更新清单.cjs')
  await 清理(context)
  await 准备安装基线(context)
}

module.exports = 打包后处理
module.exports.default = 打包后处理

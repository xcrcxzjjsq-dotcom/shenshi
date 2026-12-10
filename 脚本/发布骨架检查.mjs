import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/**
 * 发布骨架检查：当前/上一个指针、清单、文件集合与关键文件哈希必须一致。
 * Windows 下额外检查入口与 app.asar 不是硬链接，防止重打包直接改到正在用的 release。
 *
 * 用法：node 脚本/发布骨架检查.mjs [--根 发布包/自治]
 */

const 根 = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

function 参数们() {
  const 结果 = new Map()
  for (let i = 2; i < process.argv.length; i += 1) {
    const 项 = process.argv[i]
    if (!项.startsWith('--')) continue
    const 键 = 项.slice(2)
    const 下一个 = process.argv[i + 1]
    if (下一个 && !下一个.startsWith('--')) {
      结果.set(键, 下一个)
      i += 1
    } else {
      结果.set(键, '1')
    }
  }
  return 结果
}

const 参数 = 参数们()
const 自治根 = path.resolve(根, String(参数.get('根') || '发布包/自治'))
const 错们 = []

function 读JSON(文件) {
  return JSON.parse(fs.readFileSync(文件, 'utf8'))
}

function 规范化(值) {
  return path.resolve(String(值 || '').trim())
}

function 目录内(父, 子) {
  const 父路径 = 规范化(父)
  const 子路径 = 规范化(子)
  return 子路径 === 父路径 || 子路径.startsWith(`${父路径}${path.sep}`)
}

function 哈希文件(文件) {
  return new Promise((resolve, reject) => {
    const 哈希 = crypto.createHash('sha256')
    const 流 = fs.createReadStream(文件)
    流.on('data', (块) => 哈希.update(块))
    流.on('error', reject)
    流.on('end', () => resolve(哈希.digest('hex')))
  })
}

function 遍历文件(目录, 相对 = '') {
  const 结果 = []
  for (const 项 of fs.readdirSync(path.join(目录, 相对), { withFileTypes: true })) {
    const 子相对 = 相对 ? path.join(相对, 项.name) : 项.name
    if (项.isDirectory()) 结果.push(...遍历文件(目录, 子相对))
    else if (项.isFile()) 结果.push(子相对.replaceAll(path.sep, '/'))
  }
  return 结果
}

function 检查硬链接(文件, 标签) {
  if (process.platform !== 'win32') return
  try {
    const 输出 = execFileSync('fsutil', ['hardlink', 'list', 文件], { encoding: 'utf8' })
    const 路径们 = 输出
      .split(/\r?\n/)
      .map((项) => 项.trim())
      .filter(Boolean)
    if (路径们.length > 1) {
      错们.push(`${标签}是硬链接（${路径们.length} 个路径），可能被构建目录或安装目录共享：${文件}`)
    }
  } catch {
    // fsutil 在部分系统不可用；不作为失败条件，哈希和文件集合仍会校验
  }
}

async function 验证指针(指针路径, 名称, 全量) {
  if (!fs.existsSync(指针路径)) {
    if (名称 === '上一个') return
    错们.push(`缺少 ${名称} 指针：${指针路径}`)
    return
  }

  let 指针
  try {
    指针 = 读JSON(指针路径)
  } catch {
    错们.push(`${名称} 指针不是合法 JSON：${指针路径}`)
    return
  }

  const 版本id = String(指针?.版本id || '').trim()
  if (!版本id) {
    错们.push(`${名称} 指针缺少版本id`)
    return
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(版本id)) {
    错们.push(`${名称} 指针版本id 不合法：${版本id}`)
    return
  }

  const 清单相对 = String(指针?.清单 || '').trim()
  const 清单路径 = path.resolve(自治根, 清单相对)
  if (!清单相对 || !目录内(path.join(自治根, '元数据'), 清单路径)) {
    错们.push(`${名称} 指针的清单路径越界或为空：${清单相对}`)
    return
  }
  if (!fs.existsSync(清单路径)) {
    错们.push(`${名称} 指针的清单不存在：${清单路径}`)
    return
  }

  const 清单哈希 = await 哈希文件(清单路径)
  if (String(指针?.清单哈希 || '').toLowerCase() !== 清单哈希) {
    错们.push(`${名称} 指针的清单哈希不匹配：${清单路径}`)
  }

  let 清单
  try {
    清单 = 读JSON(清单路径)
  } catch {
    错们.push(`${名称} 清单不是合法 JSON：${清单路径}`)
    return
  }
  if (String(清单?.版本id || '') !== 版本id) {
    错们.push(`${名称} 清单版本id ${清单?.版本id || '空'} 与指针 ${版本id} 不一致`)
  }

  const 版本目录 = path.join(自治根, 'releases', 版本id)
  if (!目录内(path.join(自治根, 'releases'), 版本目录) || !fs.existsSync(版本目录)) {
    错们.push(`${名称} 的 release 目录不存在：${版本目录}`)
    return
  }

  const 入口相对 = String(清单?.入口 || '').trim()
  const 应用包相对 = String(清单?.应用包 || '').trim()
  if (!入口相对 || !应用包相对) {
    错们.push(`${名称} 清单缺少入口或应用包`)
    return
  }
  const 入口 = path.join(版本目录, 入口相对)
  const 应用包 = path.join(版本目录, 应用包相对)
  if (!目录内(版本目录, 入口) || !fs.existsSync(入口)) 错们.push(`${名称} 入口不存在：${入口}`)
  if (!目录内(版本目录, 应用包) || !fs.existsSync(应用包)) 错们.push(`${名称} 应用包不存在：${应用包}`)
  if (入口 && fs.existsSync(入口)) 检查硬链接(入口, `${名称} 入口`)
  if (应用包 && fs.existsSync(应用包)) 检查硬链接(应用包, `${名称} 应用包`)

  const 文件哈希 = 清单?.文件哈希
  if (!文件哈希 || typeof 文件哈希 !== 'object') {
    错们.push(`${名称} 清单缺少文件哈希`)
    return
  }

  const 实际文件 = 遍历文件(版本目录).filter((相对) => 相对 !== 'debug.log')
  const 清单文件 = Object.keys(文件哈希).sort()
  const 实际排序 = 实际文件.slice().sort()
  if (清单文件.length !== 实际排序.length) {
    错们.push(`${名称} 文件数不一致：清单 ${清单文件.length}，实际 ${实际排序.length}`)
  }
  for (const 相对 of 清单文件) {
    if (!实际排序.includes(相对)) {
      错们.push(`${名称} 清单记录了不存在的文件：${相对}`)
      continue
    }
    if (!全量) continue
    const 信息 = fs.statSync(path.join(版本目录, 相对))
    const 记录 = 文件哈希[相对]
    if (Number(记录?.大小) !== 信息.size) {
      错们.push(`${名称} 文件大小不一致：${相对}`)
      continue
    }
    const 实际哈希 = await 哈希文件(path.join(版本目录, 相对))
    if (String(记录?.sha256 || '').toLowerCase() !== 实际哈希) {
      错们.push(`${名称} 文件哈希不一致：${相对}`)
    }
  }
  for (const 相对 of 实际排序) {
    if (!Object.prototype.hasOwnProperty.call(文件哈希, 相对)) {
      错们.push(`${名称} release 有清单外文件：${相对}`)
    }
  }

  for (const 顶层 of ['设置', '知识库', '数据位置.json']) {
    if (fs.existsSync(path.join(版本目录, 顶层))) {
      错们.push(`${名称} release 混入用户数据：${顶层}`)
    }
  }
}

async function 主流程() {
  if (!fs.existsSync(自治根)) {
    console.error(`发布骨架检查失败：目录不存在：${自治根}`)
    process.exit(1)
  }
  if (!fs.existsSync(path.join(自治根, '神识启动器.exe'))) {
    错们.push('发布根缺少 神识启动器.exe')
  }
  await 验证指针(path.join(自治根, '当前.json'), '当前', true)
  await 验证指针(path.join(自治根, '上一个.json'), '上一个', false)

  const 当前 = fs.existsSync(path.join(自治根, '当前.json')) ? 读JSON(path.join(自治根, '当前.json')) : null
  const 上一个 = fs.existsSync(path.join(自治根, '上一个.json')) ? 读JSON(path.join(自治根, '上一个.json')) : null
  if (当前 && 上一个 && 当前.版本id === 上一个.版本id) {
    错们.push('当前与上一个指向同一个版本，无法回滚')
  }

  if (错们.length) {
    console.error('发布骨架检查失败：')
    for (const 错 of 错们) console.error(`- ${错}`)
    process.exit(1)
  }
  console.log(`发布骨架检查通过：当前 ${当前?.版本id || '空'}，上一个 ${上一个?.版本id || '无'}`)
}

主流程().catch((错误) => {
  console.error(`发布骨架检查失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  process.exit(1)
})

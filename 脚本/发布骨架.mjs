import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

/**
 * 生产级发布骨架：把构建产物复制成独立 release，生成清单和当前/上一个指针。
 *
 * 用法：
 *   node 脚本/发布骨架.mjs
 *   node 脚本/发布骨架.mjs --源 发布包/win-unpacked --输出 发布包/自治 --版本id 1.19.0 --激活
 *
 * 设计约束：
 * - 不使用硬链接，release 目录必须是可独立删除、独立回滚的完整副本。
 * - 不复制用户数据（设置、知识库、数据位置.json）和日志，只复制可执行发布物。
 * - 清单先写元数据，再原子替换当前/上一个指针；任何一步失败都不改指针。
 */

const 根 = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const 包 = JSON.parse(fs.readFileSync(path.join(根, 'package.json'), 'utf8'))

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
const 源 = path.resolve(根, String(参数.get('源') || '发布包/win-unpacked'))
const 输出 = path.resolve(根, String(参数.get('输出') || '发布包/自治'))
const 版本 = String(参数.get('版本') || 包.version || '').trim()
const 版本id = String(参数.get('版本id') || 版本).trim()
const 强制 = 参数.has('强制')
const 激活 = 参数.has('激活')

const 排除顶层 = new Set(['设置', '知识库', '数据位置.json', 'debug.log'])
const 排除文件名 = new Set(['debug.log', '数据位置.json'])
const 必带 = ['神识.exe', path.join('resources', 'app.asar')]

function 失败(说明) {
  console.error(`发布骨架失败：${说明}`)
  process.exit(1)
}

function 规范化(值) {
  return path.resolve(String(值 || '').trim())
}

function 校验版本id(值) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(值)) {
    throw new Error(`版本id 不合法：${值}；只允许字母、数字、点、下划线、短横线`)
  }
}

function 目录内(父, 子) {
  const 父路径 = 规范化(父)
  const 子路径 = 规范化(子)
  return 子路径 === 父路径 || 子路径.startsWith(`${父路径}${path.sep}`)
}

function 遍历文件(目录, 相对 = '') {
  const 结果 = []
  for (const 项 of fs.readdirSync(path.join(目录, 相对), { withFileTypes: true })) {
    const 子相对 = 相对 ? path.join(相对, 项.name) : 项.name
    if (项.isDirectory()) {
      if (!相对 && 排除顶层.has(项.name)) continue
      结果.push(...遍历文件(目录, 子相对))
    } else if (项.isFile()) {
      if (排除文件名.has(项.name)) continue
      结果.push(子相对)
    }
  }
  return 结果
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

function 写JSON原子(文件, 值) {
  fs.mkdirSync(path.dirname(文件), { recursive: true })
  const 临时 = `${文件}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(临时, `${JSON.stringify(值, null, 2)}\n`, 'utf8')
  fs.renameSync(临时, 文件)
}

function 读JSON(文件) {
  try {
    return JSON.parse(fs.readFileSync(文件, 'utf8'))
  } catch {
    return null
  }
}

async function 主流程() {
  if (!版本) 失败('package.json 没有版本号，也没有传入 --版本')
  校验版本id(版本id)

  if (!fs.existsSync(源) || !fs.statSync(源).isDirectory()) 失败(`源目录不存在：${源}`)
  for (const 项 of 必带) {
    if (!fs.existsSync(path.join(源, 项))) 失败(`源目录缺少发布入口：${项}`)
  }

  const 版本根 = path.join(输出, 'releases')
  const 元数据根 = path.join(输出, '元数据')
  const 目标 = path.join(版本根, 版本id)
  const 清单路径 = path.join(元数据根, `${版本id}.json`)
  const 当前路径 = path.join(输出, '当前.json')
  const 上一个路径 = path.join(输出, '上一个.json')

  if (目标 === 输出 || !目录内(版本根, 目标)) 失败(`目标目录越界：${目标}`)
  if (fs.existsSync(目标)) {
    if (!强制) 失败(`release 已存在：${目标}；需要覆盖请加 --强制，或换一个 --版本id`)
    fs.rmSync(目标, { recursive: true, force: true })
  }

  fs.mkdirSync(版本根, { recursive: true })
  fs.mkdirSync(元数据根, { recursive: true })

  const 启动器源 = path.join(根, '资源', '发布', '神识启动器.exe')
  if (fs.existsSync(启动器源)) {
    fs.copyFileSync(启动器源, path.join(输出, '神识启动器.exe'))
    console.log(`启动器已放入发布根：${path.join(输出, '神识启动器.exe')}`)
  } else {
    console.warn('警告：没有找到 资源/发布/神识启动器.exe，发布根暂时不能直接启动')
  }

  console.log(`复制 release：${源} -> ${目标}`)
  fs.cpSync(源, 目标, {
    recursive: true,
    dereference: true,
    force: false,
    errorOnExist: true,
    filter: (文件) => {
      const 相对 = path.relative(源, 文件)
      if (!相对) return true
      const 首段 = 相对.split(path.sep)[0]
      if (排除顶层.has(首段)) return false
      return !排除文件名.has(path.basename(文件))
    }
  })

  const 文件们 = 遍历文件(目标)
  const 文件哈希 = {}
  let 总字节 = 0
  for (const 相对 of 文件们) {
    const 完整 = path.join(目标, 相对)
    const 信息 = fs.statSync(完整)
    总字节 += 信息.size
    文件哈希[相对.replaceAll(path.sep, '/')] = {
      大小: 信息.size,
      sha256: await 哈希文件(完整)
    }
  }

  const 创建时间 = new Date().toISOString()
  const 清单 = {
    版本,
    版本id,
    创建时间,
    源目录: 源,
    入口: '神识.exe',
    应用包: 'resources/app.asar',
    文件数: 文件们.length,
    总字节,
    文件哈希
  }
  写JSON原子(清单路径, 清单)

  const 清单哈希 = await 哈希文件(清单路径)
  const 指针 = {
    版本,
    版本id,
    清单: path.relative(输出, 清单路径).replaceAll(path.sep, '/'),
    清单哈希,
    入口: path.relative(输出, path.join(目标, '神识.exe')).replaceAll(path.sep, '/'),
    创建时间
  }

  const 旧当前 = 读JSON(当前路径)
  const 是否激活 = 激活 || !旧当前
  if (是否激活) {
    if (旧当前) 写JSON原子(上一个路径, 旧当前)
    写JSON原子(当前路径, 指针)
  }

  console.log(
    [
      `发布骨架完成：${版本id}`,
      `release：${目标}`,
      `文件：${文件们.length} 个，${总字节} 字节`,
      `清单：${清单路径}`,
      `当前指针：${当前路径}${是否激活 ? '' : '（未激活，加 --激活 才切换）'}`,
      旧当前 && 是否激活 ? `上一个：${上一个路径}` : '上一个：无（首次激活）'
    ].join('\n')
  )
}

主流程().catch((错误) => {
  失败(错误 instanceof Error ? 错误.message : String(错误))
})

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/**
 * 发布包自检：清单、安装包、版本、SHA-256 与 Ed25519 签名必须全部一致。
 * 用法：node 脚本/发布检查.mjs
 */

const 根 = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const 包 = JSON.parse(fs.readFileSync(path.join(根, 'package.json'), 'utf8'))
const 清单路径 = path.join(根, '发布包', 'latest.json')
const 公钥 = path.join(path.dirname(根), '更新签名', '公钥.pem')
const 错们 = []

if (!fs.existsSync(清单路径)) {
  错们.push('发布包里没有 latest.json；请先运行 发布更新.ps1 或 生成更新清单.ps1')
} else if (!fs.existsSync(公钥)) {
  错们.push(`找不到公钥：${公钥}`)
} else {
  const 清单 = JSON.parse(fs.readFileSync(清单路径, 'utf8'))
  const 版本 = String(清单.version || '')
  if (版本 !== String(包.version)) 错们.push(`latest.json 版本 ${版本} 与 package.json ${包.version} 不一致`)
  if (!String(清单.signature || '').trim()) 错们.push('latest.json 缺少 signature')

  let 安装包路径 = ''
  try {
    const 安装地址 = new URL(String(清单.installer || ''))
    if (安装地址.protocol !== 'https:') 错们.push('latest.json 的 installer 必须是 https 地址')
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(安装地址.hostname)) {
      错们.push('latest.json 的 installer 不能指向本机回环地址')
    }
    安装包路径 = path.join(根, '发布包', path.basename(安装地址.pathname))
  } catch {
    错们.push('latest.json 的 installer 不是合法地址')
  }
  if (安装包路径) {
    if (!fs.existsSync(安装包路径)) {
      错们.push(`找不到安装包：${安装包路径}`)
    } else {
      const 信息 = fs.statSync(安装包路径)
      if (Number(清单.size) !== 信息.size) 错们.push(`latest.json size=${清单.size} 与安装包 ${信息.size} 不一致`)
      const 哈希 = crypto.createHash('sha256').update(fs.readFileSync(安装包路径)).digest('hex')
      if (String(清单.sha256 || '').toLowerCase() !== 哈希) 错们.push('latest.json sha256 与安装包不一致')
    }
  }

  if (!错们.length) {
    try {
      execFileSync(process.execPath, [path.join(根, '脚本', '更新签名.mjs'), 'verify', 清单路径, 公钥], {
        cwd: 根,
        stdio: 'pipe'
      })
    } catch {
      错们.push('latest.json 签名校验失败（私钥/公钥不匹配，或与程序内嵌公钥不一致）')
    }
  }
}

if (错们.length) {
  console.error('发布包检查失败：')
  for (const 错 of 错们) console.error(`- ${错}`)
  process.exit(1)
}
console.log(`发布包检查通过：${包.version}，latest.json 与安装包一致且签名有效`)

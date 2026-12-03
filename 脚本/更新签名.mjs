import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

function 签名文本(清单) {
  return JSON.stringify({
    version: String(清单.version ?? '').trim(),
    installer: String(清单.installer ?? '').trim(),
    sha256: String(清单.sha256 ?? '').trim().toLowerCase(),
    size: Number(清单.size ?? 0),
    notes: String(清单.notes ?? '')
  })
}

/** 自我更新清单（提示词补丁 + 技能）的签名文本，必须与 主进程/进化/自更新.ts 完全一致 */
function 自更新文本(清单) {
  return JSON.stringify({
    version: String(清单.version ?? '').trim(),
    notes: String(清单.notes ?? ''),
    promptPatch: String(清单.promptPatch ?? '').trim(),
    skills: (Array.isArray(清单.skills) ? 清单.skills : []).map((技能) => ({
      name: String(技能?.name ?? '').trim(),
      description: String(技能?.description ?? '').trim(),
      tags: String(技能?.tags ?? '').trim(),
      content: String(技能?.content ?? '').trim()
    }))
  })
}

function 用法() {
  console.log(`用法：
  node 脚本/更新签名.mjs generate <私钥.pem> <公钥.pem>
  node 脚本/更新签名.mjs sign <latest.json> <私钥.pem> [输出文件]
  node 脚本/更新签名.mjs verify <latest.json> <公钥.pem>
  node 脚本/更新签名.mjs sign-self <自更新清单.json> <私钥.pem> [输出文件]
  node 脚本/更新签名.mjs verify-self <自更新清单.json> <公钥.pem>

说明：
  - 私钥只留在发布者本机，不要放进安装包、安装目录或公开仓库。
  - latest.json 必须包含 version、installer、sha256、size、notes；签名覆盖这些字段。
  - 自更新清单可含 version、notes、promptPatch、skills；签名覆盖这些字段，缺签名的自更新会被神识拒绝。`)
}

const [模式, 第一个, 第二个, 第三个] = process.argv.slice(2)
if (!模式 || !第一个 || !第二个) {
  用法()
  process.exitCode = 1
} else if (模式 === 'generate') {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
  fs.writeFileSync(path.resolve(第一个), privateKey.export({ format: 'pem', type: 'pkcs8' }))
  fs.writeFileSync(path.resolve(第二个), publicKey.export({ format: 'pem', type: 'spki' }))
  console.log(`已生成私钥：${path.resolve(第一个)}`)
  console.log(`已生成公钥：${path.resolve(第二个)}`)
  console.log('请把公钥 DER Base64 固定写进 主进程/更新/程序更新.ts 的 更新签名公钥。')
} else if (模式 === 'sign') {
  const 清单路径 = path.resolve(第一个)
  const 私钥路径 = path.resolve(第二个)
  const 清单 = JSON.parse(fs.readFileSync(清单路径, 'utf-8'))
  const 私钥 = crypto.createPrivateKey(fs.readFileSync(私钥路径))
  const 签名 = crypto.sign(null, Buffer.from(签名文本(清单)), 私钥).toString('base64')
  const 输出 = { ...清单, signature: 签名 }
  const 输出路径 = 第三个 ? path.resolve(第三个) : 清单路径
  fs.writeFileSync(输出路径, `${JSON.stringify(输出, null, 2)}\n`)
  console.log(`已签名：${输出路径}`)
  console.log(`signature=${签名}`)
} else if (模式 === 'sign-self') {
  const 清单路径 = path.resolve(第一个)
  const 私钥路径 = path.resolve(第二个)
  const 清单 = JSON.parse(fs.readFileSync(清单路径, 'utf-8'))
  const 私钥 = crypto.createPrivateKey(fs.readFileSync(私钥路径))
  const 签名 = crypto.sign(null, Buffer.from(自更新文本(清单)), 私钥).toString('base64')
  const 输出 = { ...清单, signature: 签名 }
  const 输出路径 = 第三个 ? path.resolve(第三个) : 清单路径
  fs.writeFileSync(输出路径, `${JSON.stringify(输出, null, 2)}\n`)
  console.log(`已签名自更新清单：${输出路径}`)
  console.log(`signature=${签名}`)
} else if (模式 === 'verify-self') {
  const 清单 = JSON.parse(fs.readFileSync(path.resolve(第一个), 'utf-8'))
  const 公钥 = crypto.createPublicKey(fs.readFileSync(path.resolve(第二个)))
  const 签名 = String(清单.signature ?? '').trim()
  const 通过 = Boolean(签名) && crypto.verify(null, Buffer.from(自更新文本(清单)), 公钥, Buffer.from(签名, 'base64'))
  console.log(通过 ? '验签通过' : '验签失败')
  process.exitCode = 通过 ? 0 : 2
} else if (模式 === 'verify') {
  const 清单 = JSON.parse(fs.readFileSync(path.resolve(第一个), 'utf-8'))
  const 公钥 = crypto.createPublicKey(fs.readFileSync(path.resolve(第二个)))
  const 签名 = String(清单.signature ?? '').trim()
  const 通过 = Boolean(签名) && crypto.verify(null, Buffer.from(签名文本(清单)), 公钥, Buffer.from(签名, 'base64'))
  console.log(通过 ? '验签通过' : '验签失败')
  process.exitCode = 通过 ? 0 : 2
} else {
  用法()
  process.exitCode = 1
}

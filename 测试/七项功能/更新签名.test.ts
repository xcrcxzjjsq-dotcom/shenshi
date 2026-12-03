import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { 校验自更新签名, 校验更新签名, 自更新签名文本, 更新签名文本 } from '../../共享/更新签名'

function 生成密钥() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
  const 公钥Base64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
  return { privateKey, 公钥Base64 }
}

function 签发(文本: string, 私钥: crypto.KeyObject): string {
  return crypto.sign(null, Buffer.from(文本), 私钥).toString('base64')
}

test('自更新清单：签名覆盖提示词补丁与技能内容', () => {
  const { privateKey, 公钥Base64 } = 生成密钥()
  const 清单 = {
    version: '1.2.0',
    notes: '发布说明',
    promptPatch: '回答要更简洁',
    skills: [{ name: '示例技能', description: '说明', tags: 'a,b', content: '正文' }]
  }
  const 签名 = 签发(自更新签名文本(清单), privateKey)
  assert.equal(校验自更新签名({ ...清单, signature: 签名 }, 公钥Base64), true)
})

test('自更新清单：改动任何被签名字段都会验签失败', () => {
  const { privateKey, 公钥Base64 } = 生成密钥()
  const 清单 = { version: '1.2.0', notes: '', promptPatch: '', skills: [] }
  const 签名 = 签发(自更新签名文本(清单), privateKey)
  assert.equal(校验自更新签名({ ...清单, signature: 签名 }, 公钥Base64), true)
  assert.equal(校验自更新签名({ ...清单, promptPatch: '偷偷注入的指令', signature: 签名 }, 公钥Base64), false)
  assert.equal(校验自更新签名({ ...清单, version: '9.9.9', signature: 签名 }, 公钥Base64), false)
  assert.equal(
    校验自更新签名({ ...清单, skills: [{ name: 'x', content: '新技能' }], signature: 签名 }, 公钥Base64),
    false
  )
})

test('没有签名、签名被换掉都拒绝', () => {
  const { privateKey, 公钥Base64 } = 生成密钥()
  const 清单 = { version: '1.2.0', notes: '', promptPatch: '', skills: [] }
  assert.equal(校验自更新签名(清单, 公钥Base64), false)
  assert.equal(校验自更新签名({ ...清单, signature: '' }, 公钥Base64), false)
  const 别的 = 生成密钥()
  const 签名 = 签发(自更新签名文本(清单), 别的.privateKey)
  assert.equal(校验自更新签名({ ...清单, signature: 签名 }, 公钥Base64), false)
})

test('安装包清单签名同样可用同一套校验', () => {
  const { privateKey, 公钥Base64 } = 生成密钥()
  const 清单 = { version: '1.2.0', installer: 'app.exe', sha256: 'A'.repeat(64), size: 1024, notes: '' }
  const 签名 = 签发(更新签名文本(清单), privateKey)
  assert.equal(校验更新签名({ ...清单, signature: 签名 }, 公钥Base64), true)
  assert.equal(校验更新签名({ ...清单, sha256: 'B'.repeat(64), signature: 签名 }, 公钥Base64), false)
})

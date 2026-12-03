import crypto from 'node:crypto'

/**
 * 更新清单签名（纯函数，放在共享层便于单测）。
 * 安装包更新与自我更新（提示词补丁 + 技能）共用同一把 Ed25519 发布者公钥。
 */

/** 更新清单独立验签公钥（Ed25519 SPKI DER，Base64）。私钥不随安装包分发。 */
export const 更新签名公钥 = 'MCowBQYDK2VwAyEAIJaCxjmsB8jhtUBTVbn5/WbrV45O9hD+t9M3e00US10='

/** 通用 Ed25519 验签：任意签名文本 + Base64 签名；公钥默认取发布者公钥 */
export function 校验签名字符串(文本: string, 签名Base64: string, 公钥Base64: string = 更新签名公钥): boolean {
  const 签名 = String(签名Base64 ?? '').trim()
  if (!签名) return false
  try {
    const 公钥 = crypto.createPublicKey({ key: Buffer.from(公钥Base64, 'base64'), format: 'der', type: 'spki' })
    return crypto.verify(null, Buffer.from(文本), 公钥, Buffer.from(签名, 'base64'))
  } catch {
    return false
  }
}

export interface 程序清单签名字段 {
  version?: string
  notes?: string
  installer?: string
  sha256?: string
  size?: number
}

/** 安装包清单签名覆盖的固定字段；签名端必须使用完全相同的序列化。 */
export function 更新签名文本(清单: 程序清单签名字段): string {
  return JSON.stringify({
    version: String(清单.version ?? '').trim(),
    installer: String(清单.installer ?? '').trim(),
    sha256: String(清单.sha256 ?? '').trim().toLowerCase(),
    size: Number(清单.size ?? 0),
    notes: String(清单.notes ?? '')
  })
}

/** 验证安装包清单是否由持有私钥的发布者签名 */
export function 校验更新签名(清单: 程序清单签名字段 & { signature?: string }, 公钥Base64: string = 更新签名公钥): boolean {
  return 校验签名字符串(更新签名文本(清单), String(清单.signature ?? ''), 公钥Base64)
}

export interface 自更新清单签名字段 {
  version?: string
  notes?: string
  promptPatch?: string
  skills?: Array<{ name?: string; description?: string; tags?: string; content?: string }>
}

/**
 * 自我更新清单的签名文本。
 * 它会改系统提示词与技能库，必须和安装包更新一样由发布者私钥签名；
 * 签名端（脚本/更新签名.mjs sign-self）必须使用完全相同的序列化。
 */
export function 自更新签名文本(清单: 自更新清单签名字段): string {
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

/** 验证自我更新清单签名 */
export function 校验自更新签名(清单: 自更新清单签名字段 & { signature?: string }, 公钥Base64: string = 更新签名公钥): boolean {
  return 校验签名字符串(自更新签名文本(清单), String(清单.signature ?? ''), 公钥Base64)
}

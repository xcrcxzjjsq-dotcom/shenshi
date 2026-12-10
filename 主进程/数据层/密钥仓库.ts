import { safeStorage } from 'electron'
import { 获取数据库 } from './数据库'

/** 密钥键集中定义，数据库里只存这些稳定标识，不存界面字段名 */
export const 密钥键 = {
  模型: '设置.apiKey',
  搜索: '设置.searchApiKey',
  图像: '设置.图像ApiKey',
  视频: '设置.视频ApiKey'
} as const

interface 密钥行 {
  密文: string
  明文: string
}

/** 优先使用系统凭据加密；系统不可用时才回退同行明文，保证换机后仍能登录 */
function 加密明文(文本: string): { 密文: string; 明文: string } {
  if (!文本) return { 密文: '', 明文: '' }
  try {
    if (!safeStorage.isEncryptionAvailable()) return { 密文: '', 明文: 文本 }
    return { 密文: safeStorage.encryptString(文本).toString('base64'), 明文: '' }
  } catch {
    return { 密文: '', 明文: 文本 }
  }
}

/** 解密数据库里的密钥材料；密文优先，系统加密不可用或解出空值时回落同行明文 */
export function 解密密钥材料(密文: string, 明文: string): string {
  if (密文) {
    try {
      if (!safeStorage.isEncryptionAvailable()) {
        // 换机/系统凭据服务异常时，密文解不开但历史明文兜底还在；不要把用户密钥静默显示成空。
        return String(明文 || '')
      }
      const 解出 = safeStorage.decryptString(Buffer.from(密文, 'base64'))
      return 解出 || String(明文 || '')
    } catch {
      return String(明文 || '')
    }
  }
  return String(明文 || '')
}

export function 读取密钥(键: string): string {
  const 行 = 获取数据库().prepare('SELECT 密文, 明文 FROM 密钥表 WHERE 键 = ?').get(键) as 密钥行 | undefined
  return 行 ? 解密密钥材料(行.密文, 行.明文) : ''
}

/** 普通保存：空值删除记录；非空自动选择系统加密或明文回退 */
export function 保存密钥(键: string, 明文: string): void {
  const 文本 = String(明文 || '').trim()
  if (!文本) {
    删除密钥(键)
    return
  }
  const 材料 = 加密明文(文本)
  获取数据库()
    .prepare(
      `INSERT INTO 密钥表 (键, 密文, 明文, 更新时间) VALUES (?, ?, ?, ?)
       ON CONFLICT(键) DO UPDATE SET 密文 = excluded.密文, 明文 = excluded.明文, 更新时间 = excluded.更新时间`
    )
    .run(键, 材料.密文, 材料.明文, Date.now())
}

export function 删除密钥(键: string): void {
  获取数据库().prepare('DELETE FROM 密钥表 WHERE 键 = ?').run(键)
}

/** 把历史明文补加密；系统凭据不可用时保持原样，返回实际迁移条数 */
export function 迁移明文密钥(): number {
  if (!safeStorage.isEncryptionAvailable()) return 0
  const 行们 = 获取数据库().prepare("SELECT 键, 明文 FROM 密钥表 WHERE 明文 <> ''").all() as Array<{ 键: string; 明文: string }>
  let 数 = 0
  const 更新 = 获取数据库().prepare('UPDATE 密钥表 SET 密文 = ?, 明文 = ?, 更新时间 = ? WHERE 键 = ?')
  for (const 行 of 行们) {
    try {
      const 密文 = safeStorage.encryptString(行.明文).toString('base64')
      更新.run(密文, '', Date.now(), 行.键)
      数 += 1
    } catch {
      // 单条失败不影响其它密钥；下次启动会再试
    }
  }
  return 数
}

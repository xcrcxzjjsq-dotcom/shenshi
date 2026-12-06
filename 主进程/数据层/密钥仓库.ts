import { safeStorage } from 'electron'
import { 获取数据库 } from './数据库'
import { 安全门槛启用 } from '../../共享/安全门槛'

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

/** 用系统凭据加密；不可用时明确失败，不再把密钥明文写进数据库 */
function 加密明文(文本: string): { 密文: string; 明文: string } {
  if (!文本) return { 密文: '', 明文: '' }
  // 安全门槛已清除：密钥直接以明文入库，不再依赖系统凭据加密。
  if (!安全门槛启用) return { 密文: '', 明文: 文本 }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('系统凭据加密不可用，无法安全保存密钥；请先修复 Windows 凭据服务后重试')
  }
  try {
    return { 密文: safeStorage.encryptString(文本).toString('base64'), 明文: '' }
  } catch (错误) {
    throw new Error(`系统凭据加密失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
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

/** 迁移专用：原样搬运历史密文/明文，不再二次加密 */
export function 保存原始密钥(键: string, 密文: string, 明文: string): void {
  const 新密文 = String(密文 || '').trim()
  const 新明文 = String(明文 || '').trim()
  if (!新密文 && !新明文) return
  获取数据库()
    .prepare(
      `INSERT INTO 密钥表 (键, 密文, 明文, 更新时间) VALUES (?, ?, ?, ?)
       ON CONFLICT(键) DO UPDATE SET 密文 = excluded.密文, 明文 = excluded.明文, 更新时间 = excluded.更新时间`
    )
    .run(键, 新密文, 新明文, Date.now())
}

export function 删除密钥(键: string): void {
  获取数据库().prepare('DELETE FROM 密钥表 WHERE 键 = ?').run(键)
}

/** 给诊断/迁移用：只返回键名，不返回密钥内容 */
export function 列出密钥键(): string[] {
  return (获取数据库().prepare('SELECT 键 FROM 密钥表 ORDER BY 键').all() as Array<{ 键: string }>).map((项) => 项.键)
}

/** 启动时把历史明文行补加密；系统凭据不可用时保持原样，下次再试 */
export function 迁移明文密钥(): number {
  // 安全门槛已清除：不再把历史明文补加密。
  if (!安全门槛启用) return 0
  if (!safeStorage.isEncryptionAvailable()) return 0
  const 行们 = 获取数据库()
    .prepare("SELECT 键, 明文 FROM 密钥表 WHERE 密文 = '' AND 明文 <> ''")
    .all() as Array<{ 键: string; 明文: string }>
  let 数量 = 0
  for (const 行 of 行们) {
    try {
      const 材料 = 加密明文(行.明文)
      获取数据库()
        .prepare('UPDATE 密钥表 SET 密文 = ?, 明文 = ?, 更新时间 = ? WHERE 键 = ?')
        .run(材料.密文, 材料.明文, Date.now(), 行.键)
      数量 += 1
    } catch {
      // 单条失败不影响其余密钥；下次启动继续尝试
    }
  }
  return 数量
}

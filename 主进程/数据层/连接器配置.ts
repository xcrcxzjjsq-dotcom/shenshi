/** 连接器配置的解析与规范化：纯函数，便于单独测试 */
import type { 知识连接器配置 } from '../../共享/类型'

export function 解析配置(文本: string): 知识连接器配置 {
  try {
    const 值 = JSON.parse(文本 || '{}') as 知识连接器配置
    return 值 && typeof 值 === 'object' ? 值 : {}
  } catch {
    return {}
  }
}

export function 规范配置(配置: 知识连接器配置 | undefined): 知识连接器配置 {
  const 输入 = 配置 && typeof 配置 === 'object' ? 配置 : {}
  const 输出: 知识连接器配置 = {}
  if (输入.vaultPath) 输出.vaultPath = String(输入.vaultPath).trim().slice(0, 1024)
  if (输入.watchPath) 输出.watchPath = String(输入.watchPath).trim().slice(0, 1024)
  if (Array.isArray(输入.feeds)) {
    输出.feeds = 输入.feeds.map((项) => String(项 || '').trim()).filter(Boolean).slice(0, 50)
  }
  if (输入.integrationToken) 输出.integrationToken = String(输入.integrationToken).trim().slice(0, 500)
  if (Array.isArray(输入.databaseIds)) {
    输出.databaseIds = 输入.databaseIds.map((项) => String(项 || '').trim()).filter(Boolean).slice(0, 50)
  }
  if (输入.imaClientId) 输出.imaClientId = String(输入.imaClientId).trim().slice(0, 200)
  if (输入.imaApiKey) 输出.imaApiKey = String(输入.imaApiKey).trim().slice(0, 500)
  if (Array.isArray(输入.imaKnowledgeBaseIds)) {
    输出.imaKnowledgeBaseIds = 输入.imaKnowledgeBaseIds
      .map((项) => String(项 || '').trim())
      .filter(Boolean)
      .slice(0, 20)
  }
  const 间隔 = Number(输入.interval)
  输出.interval = Number.isFinite(间隔) && 间隔 > 0 ? Math.max(60, Math.min(86_400, Math.round(间隔))) : 300
  return 输出
}

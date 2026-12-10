/** 连接器行的纯映射；不依赖数据库/Electron，便于单元测试。 */
import { 解析配置 } from './连接器配置'
import type { 知识连接器, 知识连接器类型 } from '../../共享/类型'

export interface 连接器行 {
  id: string
  name: string
  type: string
  config: string
  enabled: number
  last_sync: number
  last_count: number
  last_status: string
  last_error: string
  created_at: number
  updated_at: number
}

export const 合法连接器类型: 知识连接器类型[] = ['obsidian', 'notion', 'folder', 'rss', 'ima']

export function 转连接器(行: 连接器行): 知识连接器 {
  const 类型 = 合法连接器类型.includes(行.type as 知识连接器类型) ? (行.type as 知识连接器类型) : 'folder'
  const 配置 = 解析配置(行.config)
  // 密钥密文只在主进程内使用；API Key 明文永远不回传渲染层
  const 有密钥 = 类型 === 'ima' && Boolean(配置.imaApiKeyCipher)
  delete 配置.imaApiKeyCipher
  delete 配置.imaApiKey
  delete 配置.imaHasKey
  if (有密钥) 配置.imaHasKey = true
  return {
    id: 行.id,
    名称: 行.name,
    类型,
    说明: '',
    启用: Boolean(行.enabled),
    配置,
    上次同步: Number(行.last_sync || 0),
    新增数: Number(行.last_count || 0),
    状态: (['等待', '同步中', '完成', '错误'].includes(行.last_status) ? 行.last_status : '等待') as 知识连接器['状态'],
    错误: 行.last_error || ''
  }
}

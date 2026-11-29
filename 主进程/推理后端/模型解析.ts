import type { 应用设置 } from '../../共享/类型'
import { 读取模型库, 读取模型私密 } from '../数据层/模型配置仓库'

/**
 * 按请求里的 model 在模型库中找到对应条目；找不到就沿用当前模型设置。
 * 从 服务.ts 抽出，供 Chat 与 Responses 两条兼容接口共用，避免循环引用。
 */
export function 组装设置(基础: 应用设置, 模型名: string): 应用设置 {
  const 名称 = String(模型名 || '').trim()
  const 库 = 读取模型库()
  const 条目 = 名称
    ? 库.模型列表.find((项) => 项.启用 && (项.model === 名称 || 项.名称 === 名称))
    : 库.当前模型
  if (!条目) return { ...基础, model: 名称 || 基础.model }
  const 私密 = 读取模型私密(条目.id)
  const 本地 = 条目.生效运行器 !== 'openai'
  return {
    ...基础,
    当前模型运行器: 条目.生效运行器,
    当前本地模型路径: 本地 ? 条目.本地文件 : '',
    baseUrl: 本地 ? 'local://内置GGUF' : 条目.baseUrl,
    apiKey: 私密?.apiKey || '',
    model: 条目.model || 名称 || 基础.model,
    modelPath: 条目.modelPath,
    modelsPath: 条目.modelsPath,
    modelHeaders: 条目.modelHeaders
  }
}

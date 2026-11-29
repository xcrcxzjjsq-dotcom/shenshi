import { 读取设置 } from '../数据层/设置仓库'
import { 读取模型私密 } from '../数据层/模型配置仓库'
import { 一次性对话 } from './客户端'
import type { 应用设置, 对比回答条目 } from '../../共享/类型'

/**
 * 多模型并排对比：把同一个问题并行发给指定的多个云端模型，
 * 各自直连、不记用量，失败项单独返回错误，互不影响。
 * 本地 GGUF 模型不参与（避免误触发加载）。
 */
export async function 并排对比(问题: string, 模型ids: string[]): Promise<对比回答条目[]> {
  const 基础 = 读取设置()
  const 干净 = [...new Set(模型ids.filter(Boolean))]

  const 任务 = 干净.map(async (id): Promise<对比回答条目> => {
    const 开始 = Date.now()
    const 耗时 = () => Date.now() - 开始
    const 失败 = (名称: string, model: string, 错误: string): 对比回答条目 => ({
      id,
      名称,
      model,
      ok: false,
      回答: '',
      错误,
      耗时ms: 耗时()
    })

    const 私密 = 读取模型私密(id)
    if (!私密) return 失败(id, '', '未找到该模型配置')
    if (私密.模型来源 === '本地') return 失败(私密.名称, 私密.model, '本地 GGUF 模型不参与云端并排对比')

    const baseUrl = 私密.baseUrl.trim()
    const model = 私密.model.trim()
    if (!/^https?:\/\//i.test(baseUrl) || !model) return 失败(私密.名称, model, '接口地址或模型 ID 填写不完整')

    const 临时设置: 应用设置 = {
      ...基础,
      baseUrl,
      apiKey: 私密.apiKey.trim(),
      model,
      modelPath: 私密.modelPath.trim(),
      modelHeaders: 私密.modelHeaders.trim(),
      当前模型运行器: 'openai',
      当前模型配置id: ''
    }

    try {
      const 回答 = await 一次性对话(
        临时设置,
        [{ role: 'user', content: 问题 }],
        { 直连: true, 记录用量: false, temperature: 0, 超时毫秒: 120000, 允许思考: true }
      )
      return {
        id,
        名称: 私密.名称,
        model,
        ok: true,
        回答: 回答.trim(),
        错误: '',
        耗时ms: 耗时()
      }
    } catch (错误) {
      return 失败(私密.名称, model, 错误 instanceof Error ? 错误.message : String(错误))
    }
  })

  return Promise.all(任务)
}

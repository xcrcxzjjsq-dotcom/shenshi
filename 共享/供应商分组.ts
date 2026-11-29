import type { 模型库条目 } from './类型'

/** 界面上把同一条接口、同一服务商的云端模型归到一个供应商 */
export interface 供应商组 {
  键: string
  名称: string
  服务商: string
  baseUrl: string
  本地: boolean
  模型: 模型库条目[]
  启用模型: 模型库条目[]
  当前模型: 模型库条目 | null
}

export function 分组供应商(列表: 模型库条目[], 当前id = ''): 供应商组[] {
  const 云端 = new Map<string, 供应商组>()
  for (const 项 of 列表) {
    if (项.模型来源 !== '云端') continue
    const 键 = `${项.服务商 || '自定义供应商'}\u0000${项.baseUrl}`
    const 组 = 云端.get(键) ?? {
      键,
      名称: 项.服务商 || '自定义供应商',
      服务商: 项.服务商 || '自定义供应商',
      baseUrl: 项.baseUrl,
      本地: false,
      模型: [],
      启用模型: [],
      当前模型: null
    }
    组.模型.push(项)
    if (项.启用) 组.启用模型.push(项)
    if (项.id === 当前id) 组.当前模型 = 项
    云端.set(键, 组)
  }

  const 本地模型 = 列表.filter((项) => 项.模型来源 === '本地')
  const 本地组: 供应商组 | null = 本地模型.length
    ? {
        键: 'local\u0000内置GGUF',
        名称: '本地模型',
        服务商: '本地模型',
        baseUrl: 'local://内置GGUF',
        本地: true,
        模型: 本地模型,
        启用模型: 本地模型.filter((项) => 项.启用),
        当前模型: 本地模型.find((项) => 项.id === 当前id) ?? null
      }
    : null

  const 组列表 = Array.from(云端.values())
    .sort((甲, 乙) => {
      if (甲.当前模型 && !乙.当前模型) return -1
      if (!甲.当前模型 && 乙.当前模型) return 1
      return 甲.名称.localeCompare(乙.名称, 'zh-CN')
    })
  if (本地组) 组列表.push(本地组)
  return 组列表
}

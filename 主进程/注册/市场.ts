/**
 * 市场 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 保存外部市场, 列出外部市场, 删除外部市场, 安装市场专家, 安装市场专家团, 安装市场技能, 安装市场插件, 接入外部市场, 搜索专家市场, 搜索技能市场, 搜索插件市场, 测试外部市场, 开始安装进度, 结束安装进度, 设置安装进度监听 } from '../市场/外部市场'
import { 广播全部, 频道 } from '../基础/事件总线'
import type { 外部市场写入, 外部市场网址接入, 安装展示, 技能市场查询, 插件市场条目 } from '../../共享/类型'
import type { 注册器 } from './基础'

export /** 统一包一层安装进度：开始、成功/失败终态都在这里收口，避免各安装入口漏报 */
async function 带安装进度<T>(市场id: string, 条目id: string, 任务: () => Promise<T>): Promise<T> {
  const 键 = `${市场id}_${条目id}`
  开始安装进度(键)
  try {
    const 结果 = await 任务()
    结束安装进度(true)
    return 结果
  } catch (错误) {
    结束安装进度(false, 错误 instanceof Error ? 错误.message : '')
    throw 错误
  }
}

export function 注册市场通道(注册通道: 注册器): void {
注册通道('市场:列表', () => 列出外部市场())
  注册通道('市场:保存', (_事件, 输入: 外部市场写入) => {
    if (!输入 || typeof 输入 !== 'object') throw new Error('市场参数不合法')
    return 保存外部市场({
      名称: String(输入.名称 || ''),
      协议: 输入.协议,
      内容类型: 输入.内容类型,
      地址: String(输入.地址 || ''),
      令牌: String(输入.令牌 || ''),
      请求头: String(输入.请求头 || ''),
      备注: String(输入.备注 || ''),
      id: 输入.id ? String(输入.id) : undefined
    })
  })
  注册通道('市场:删除', (_事件, id: string) => 删除外部市场(String(id || '')))
  注册通道('市场:测试', (_事件, 输入: 外部市场写入) => {
    if (!输入 || typeof 输入 !== 'object') throw new Error('市场参数不合法')
    return 测试外部市场({ ...输入, 名称: String(输入.名称 || '') })
  })
  注册通道('市场:接入网址', (_事件, 输入: 外部市场网址接入) => {
    if (!输入 || typeof 输入 !== 'object') throw new Error('市场网址参数不合法')
    return 接入外部市场({
      网址: String(输入.网址 || ''),
      内容类型: 输入.内容类型,
      名称: 输入.名称 ? String(输入.名称) : undefined,
      令牌: 输入.令牌 ? String(输入.令牌) : undefined,
      请求头: 输入.请求头 ? String(输入.请求头) : undefined
    })
  })
  注册通道('市场:技能搜索', (_事件, 市场id: string, 关键词: string, 分类?: string, 选项?: 技能市场查询) =>
    搜索技能市场(
      String(市场id || ''),
      String(关键词 || ''),
      分类 ? String(分类) : undefined,
      选项 && typeof 选项 === 'object' ? 选项 : undefined
    )
  )
  注册通道('市场:技能安装', (_事件, 市场id: string, 条目id: string, 展示?: 安装展示) =>
    带安装进度(String(市场id || ''), String(条目id || ''), () => 安装市场技能(String(市场id || ''), String(条目id || ''), 展示))
  )
  注册通道('市场:专家搜索', (_事件, 市场id: string, 关键词: string, 分类?: string, 选项?: 技能市场查询) =>
    搜索专家市场(
      String(市场id || ''),
      String(关键词 || ''),
      分类 ? String(分类) : undefined,
      选项 && typeof 选项 === 'object' ? 选项 : undefined
    )
  )
  注册通道('市场:专家安装', (_事件, 市场id: string, 条目id: string, 展示?: 安装展示) =>
    带安装进度(String(市场id || ''), String(条目id || ''), () => 安装市场专家(String(市场id || ''), String(条目id || ''), 展示))
  )
  注册通道('市场:专家团安装', (_事件, 市场id: string, 条目id: string, 展示?: 安装展示) =>
    带安装进度(String(市场id || ''), String(条目id || ''), () => 安装市场专家团(String(市场id || ''), String(条目id || ''), 展示))
  )
  注册通道('市场:插件搜索', (_事件, 市场id: string, 关键词: string, 筛选?: string, 选项?: 技能市场查询) =>
    搜索插件市场(
      String(市场id || ''),
      String(关键词 || ''),
      筛选 ? String(筛选) : undefined,
      选项 && typeof 选项 === 'object' ? 选项 : undefined
    )
  )
  注册通道('市场:插件安装', (_事件, 市场id: string, 条目id: string, 启用?: boolean, 条目?: 插件市场条目, 展示?: 安装展示) =>
    带安装进度(String(市场id || ''), String(条目id || ''), () =>
      安装市场插件(String(市场id || ''), String(条目id || ''), Boolean(启用), 条目, 展示)
    )
  )
}

/** 安装进度从市场层经事件总线推到渲染层；键与市场卡一致：市场id_条目id */
export function 接线安装进度(): void {
  设置安装进度监听((进度) => 广播全部(频道.市场安装进度, 进度))
}

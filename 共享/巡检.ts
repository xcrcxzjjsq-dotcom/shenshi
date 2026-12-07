/**
 * 自省巡检的公共数据形状。
 *
 * 只放类型，不放规则实现；规则在 共享/巡检规则.ts，主进程服务在 主进程/进化/巡检.ts。
 */

export type 巡检类别 = '测试失败' | 'TODO残留' | '坏味道' | '未用导出'

export type 巡检严重度 = '高' | '中' | '低'

export interface 巡检项 {
  id: string
  /** 稳定规则名，例如 TODO、EMPTY_CATCH、UNUSED_EXPORT、TEST_FAIL */
  规则: string
  类别: 巡检类别
  文件: string
  行号: number
  摘要: string
  严重度: 巡检严重度
  /** 跨行、跨次扫描的去重键 */
  指纹: string
}

export interface 巡检结果 {
  /** 扫描动作本身是否成功；发现问题不等于扫描失败 */
  ok: boolean
  时间: number
  耗时毫秒: number
  项数: number
  项: 巡检项[]
  说明: string
  扫描文件数: number
  新增数: number
  已修复数: number
  测试运行: boolean
  测试说明: string
  /** 上次巡检时间；没有基线时为 0 */
  基线时间: number
}

export interface 巡检选项 {
  /** 是否顺带跑单元测试；默认 true，测试会明显变慢 */
  跑测试?: boolean
  /** 只扫指定源码根；不传由服务解析当前源码根 */
  根?: string
}

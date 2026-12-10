/** 共享类型 · 审计与内核（从 共享/类型.ts 拆出，保持原声明顺序） */

import type { 会话 } from './对话与任务视图'

export type 当前审计事件类型 = '工具调用' | '规则判定' | '设置变更' | '文件快照' | '系统'

/** 旧版本写入过的类型；只用于读取历史审计，不再产生新记录 */
export type 历史审计事件类型 = '权限决定' | '临时授权' | '预演'

export type 审计事件类型 = 当前审计事件类型 | 历史审计事件类型

export interface 审计条目 {
  序号: number
  时间: number
  类型: 审计事件类型
  主体: string
  动作: string
  目标: string
  结果: string
  摘要: string
  前哈希: string
  本哈希: string
}

export interface 审计统计 {
  条数: number
  字节: number
  末哈希: string
  首条时间: number
  末条时间: number
  文件: string
  锚条数: number
  锚一致: boolean
}

export interface 审计校验结果 {
  通过: boolean
  条数: number
  末哈希: string
  /** 0 表示没有断点；否则是断裂处的序号 */
  断点: number
  说明: string
  锚条数: number
  锚末哈希: string
  锚一致: boolean
}

export interface 版本事件 {
  序号: number
  时间: number
  会话: string
  路径: string
  相对: string
  操作: '写' | '追加' | '删除'
  前哈希: string
  后哈希: string
  字节: number
  审计序号: number
}

export interface 版本回退结果 {
  ok: boolean
  恢复数: number
  跳过数: number
  失败: string[]
  message: string
}

/** 内核命令总线的通道统计；只含计数与耗时，不含参数内容 */
export interface 总线通道统计 {
  通道: string
  /** 所属模块；不在任何已注册模块前缀内时为「未托管」 */
  归属: string
  调用: number
  失败: number
  平均毫秒: number
  最大毫秒: number
}

/** 按模块聚合的通道暴露面与调用量 */
export interface 总线模块汇总 {
  模块: string
  通道数: number
  已调用: number
  调用: number
  失败: number
  最大毫秒: number
}

/**
 * 按通道前缀聚合的 IPC 暴露面。
 * 前缀是注册方自己写的分类，内核不解释含义，只如实分组。
 */
export interface 总线前缀汇总 {
  前缀: string
  通道数: number
  已调用: number
  调用: number
  失败: number
  最大毫秒: number
}

/** 单次调用的现场摘要；不含参数，避免密钥进内存快照 */
export interface 总线调用记录 {
  通道: string
  耗时毫秒: number
  成功: boolean
  错误?: string
  时间: number
}

/** 内核健康快照的渲染层视图；字段与 主进程/内核/健康.ts 保持一致 */
export interface 内核健康模块 {
  名称: string
  状态: string
  用时毫秒: number
  错误?: string
  能力数: number
}

export interface 内核健康能力 {
  名: string
  模块: string
  风险: string
  允许调用方: string[] | '*'
  幂等: boolean
}

export interface 内核健康快照 {
  模块: 内核健康模块[]
  能力: 内核健康能力[]
  统计: {
    模块数: number
    就绪数: number
    失败数: number
    跳过数: number
    能力数: number
    缺失依赖数: number
    环数: number
    /** 声明了「需要」但无人「提供」的能力条数 */
    需要缺口数: number
  }
  /** 模块六类声明（资源/环境依赖/状态/数据目录/数据表/设置项）的核对结果 */
  声明: {
    环境缺失: Array<{ 模块: string; 变量: string }>
    设置缺失: Array<{ 模块: string; 路径: string }>
    资源: {
      定时器: number
      短命子进程: number
      常驻子进程: number
      窗口: number
      数据库连接: number
      文件句柄: number
    }
    数据目录: Array<{ 模块: string; 名: string; 可清理: boolean }>
    数据表: Array<{ 模块: string; 表: string }>
    状态数: number
  }
}

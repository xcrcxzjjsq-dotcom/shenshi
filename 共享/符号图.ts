/** 阶段 4 遗留 A1/A2：仓库图（符号表与测试映射）的共享契约。主进程产出、渲染进程展示。 */

export interface 源码符号 {
  名称: string
  种类: '函数' | '类' | '接口' | '类型' | '常量' | '变量' | '枚举' | '方法'
  行: number
  导出: boolean
  /** 类名，仅方法有 */
  所属?: string
}

export interface 文件符号 {
  /** 相对索引根，正斜杠 */
  路径: string
  符号: 源码符号[]
  /** import / export from 的目标（原样，含 ./ 相对路径或包名） */
  导入: string[]
  语法错误: boolean
}

export interface 符号索引 {
  ok: boolean
  错误?: string
  根: string
  文件: 文件符号[]
  文件数: number
  符号数: number
  /** 因上限或读失败被跳过的文件数 */
  跳过: number
  /** 因缺少 tsx 语法包而未索引的 .tsx/.jsx 文件数；语法包可用时为 0 */
  跳过的tsx: number
  截断: boolean
  耗时毫秒: number
  说明: string
}

export interface 符号引用结果 {
  名称: string
  定义在: Array<{ 路径: string; 行: number; 种类: string }>
  引用者: Array<{ 路径: string; 导入: string }>
  说明: string
}

export interface 测试映射项 {
  变更: string
  候选测试: string[]
  兜底全量: boolean
}

export interface 测试映射结果 {
  项: 测试映射项[]
  说明: string
}

/** LSP 语义跳转里的一个文件位置；行、列均从 1 开始，方便编辑器直接使用 */
export interface 编码语义位置 {
  路径: string
  行: number
  列: number
  /** 该位置的符号名或行内预览，便于用户确认 */
  预览: string
}

/** 当前光标处的定义/引用查询结果 */
export interface 编码语义跳转结果 {
  ok: boolean
  说明: string
  路径: string
  行: number
  列: number
  符号: string
  类型: string
  定义: 编码语义位置[]
  引用: 编码语义位置[]
  错误?: string
}

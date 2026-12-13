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

/** 光标处的一条补全候选；insertText 缺失时用名称插入 */
export interface 编码补全项 {
  名称: string
  种类: string
  详情?: string
  插入文本?: string
}

export interface 编码补全结果 {
  ok: boolean
  说明: string
  路径: string
  行: number
  列: number
  项: 编码补全项[]
  错误?: string
}

/** 单个文件的编译诊断；行、列从 1 开始 */
export interface 编码诊断项 {
  路径: string
  行: number
  列: number
  严重度: '错误' | '警告' | '建议' | '信息'
  代码: number
  消息: string
  /** 诊断来源；缺省按 TypeScript 处理，外部 LSP 显式标记 */
  来源?: 'TS' | 'LSP'
}

export interface 编码诊断结果 {
  ok: boolean
  说明: string
  路径: string
  项: 编码诊断项[]
  错误?: string
}

/** 光标处的语义悬停内容；只返回可读文本，不直接注入 HTML */
export interface 编码悬停结果 {
  ok: boolean
  说明: string
  内容: string
  错误?: string
}

export type 编码LSP动作 = '悬停' | '补全' | '定义' | '诊断'

/** 编码页「语言服务」面板的一行；只描述检测状态，不启动服务器 */
export interface 编码LSP状态 {
  /** LSP languageId，例如 python / go / cpp */
  语言: string
  /** 面板展示名，例如 Python / C / C++ */
  名称: string
  扩展: string[]
  已找到: boolean
  命令: string
  参数?: string[]
  来源: '工作区' | '自定义' | 'PATH' | '未找到'
  说明: string
}

/** 外部语言服务器的一次文本能力查询；与 TS 语义结果分开，避免把 LSP 当成 TypeScript */
export interface 编码LSP结果 {
  ok: boolean
  说明: string
  动作: 编码LSP动作
  路径: string
  行: number
  列: number
  悬停: string
  补全: 编码补全项[]
  定义: 编码语义位置[]
  引用: 编码语义位置[]
  诊断: 编码诊断项[]
  错误?: string
}

/** 一次跨文件符号重命名；只改工作区内、由 TypeScript 引用图确认过的位置 */
export interface 编码重命名结果 {
  ok: boolean
  说明: string
  旧名称: string
  新名称: string
  修改: Array<{ 路径: string; 替换数: number }>
  错误?: string
}

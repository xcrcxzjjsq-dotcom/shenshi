/** 共享类型 · 知识检索（从 共享/类型.ts 拆出，保持原声明顺序） */

import type { 连接器类型 } from './专家与连接器'

/** 市场条目安装进度：键为「市场id_条目id」，百分比 0-100，阶段用于界面状态文案 */
export interface 市场安装进度 {
  键: string
  百分比: number
  阶段: string
  说明?: string
}

/** 文件夹索引结果 */
export interface 索引结果 {
  根: string
  扫描: number
  入库: number
  /** 内容哈希未变化、直接跳过的文档数 */
  未变?: number
  跳过: Array<{ 路径: string; 原因: string }>
  块数: number
  截断: boolean
}

/** 知识库文档摘要 */
export interface 知识文档摘要 {  title: string
  source: string
  collection: string
  块数: number
  字数: number
  /** 文档级摘要；旧库未生成时为空 */
  摘要?: string
  /** 摘要来源：模型生成或抽取式兜底 */
  摘要来源?: '模型' | '抽取' | ''
  /** 标签 JSON 解析后的数组 */
  标签?: string[]
  /** markdown / pdf / docx / xlsx / code / text / other */
  文档类型?: string
  页数?: number
  导入时间?: number
  文件大小?: number
}

/** 知识库集合摘要 */
export interface 知识集合摘要 {
  name: string
  文档数: number
  块数: number
}

/** 知识片段命中的检索通道 */
export interface 知识命中通道 {
  语义: boolean
  FTS: boolean
  概念: boolean
  字面: boolean
}

/** 各检索通道的原始分 */
export interface 知识通道分 {
  语义: number
  FTS: number
  概念: number
  字面: number
}

/** 知识库检索片段 */
export interface 知识片段 {
  id: number
  title: string
  source: string
  content: string
  score: number
  /** 本地知识库 / 联网搜索 / MCP；当前本地检索固定为「本地知识库」 */
  来源类型?: '本地知识库' | '联网搜索' | 'MCP'
  /** 召回测试用：本片段由哪些通道命中 */
  命中通道?: 知识命中通道
  /** 召回测试用：各通道原始分 */
  通道分?: 知识通道分
  /** Cross-Encoder 重排后的归一化分；未启用重排时为空 */
  重排分?: number
}

/** 本地嵌入运行时状态（知识库语义检索） */
export interface 知识库嵌入状态 {
  可用: boolean
  启用: boolean
  运行中: boolean
  模型id: string
  模型名: string
  维度: number
  缓存数: number
  说明: string
  端口?: number
}

/** 本地重排运行时状态（Cross-Encoder） */
export interface 知识库重排状态 {
  可用: boolean
  启用: boolean
  运行中: boolean
  模型id: string
  模型名: string
  说明: string
  端口?: number
}

/** 可下载的本地模型组件（设置 → 模型组件） */
export interface 模型组件项 {
  id: string
  名称: string
  类别: '精排' | '嵌入' | '语音'
  说明: string
  文件: string
  字节: number
  路径: string
  已安装: boolean
  随包内置: boolean
  可删除: boolean
  下载中: boolean
  进度: number
  状态: string
}

export interface 模型组件概览 {
  项: 模型组件项[]
  下载中: boolean
  说明: string
}

/** 外部知识库连接器类型 */
export type 知识连接器类型 = 'obsidian' | 'notion' | 'folder' | 'rss' | 'ima'

/** 外部知识库连接器配置；不同连接器只读取自己需要的字段 */
export interface 知识连接器配置 {
  /** Obsidian 仓库根目录 */
  vaultPath?: string
  /** 监控的本地文件夹 */
  watchPath?: string
  /** RSS / Atom 地址列表 */
  feeds?: string[]
  /** Notion Integration Token */
  integrationToken?: string
  /** Notion 数据库 id 列表 */
  databaseIds?: string[]
  /** IMA Client ID */
  imaClientId?: string
  /** IMA API Key；仅作为保存输入，不落库 */
  imaApiKey?: string
  /** IMA API Key 的 safeStorage 密文；仅主进程内部使用 */
  imaApiKeyCipher?: string
  /** 是否已经保存 IMA API Key；由主进程回填，渲染层只读 */
  imaHasKey?: boolean
  /** IMA 知识库 id 列表；空表示同步全部可访问知识库 */
  imaKnowledgeBaseIds?: string[]
  /** 同步间隔，秒；0 或未填按 300 秒 */
  interval?: number
}

/** 外部知识库连接器 */
export interface 知识连接器 {
  id: string
  名称: string
  类型: 知识连接器类型
  说明: string
  启用: boolean
  配置: 知识连接器配置
  上次同步: number
  新增数: number
  状态: '等待' | '同步中' | '完成' | '错误'
  错误: string
}

/** 新建或更新外部知识库连接器的输入 */
export interface 知识连接器输入 {
  id?: string
  名称: string
  类型: 知识连接器类型
  启用: boolean
  配置: 知识连接器配置
}

/** 一次外部知识库同步的状态 */
export interface 知识同步状态 {
  连接器id: string
  名称: string
  状态: '等待' | '同步中' | '完成' | '错误'
  新增数: number
  错误: string
  时间: number
}

/** 知识库首页统计 */
export interface 知识库统计 {
  文档数: number
  块数: number
  集合数: number
  标签数: number
  已向量化: number
  向量模型: string
  外部连接器数: number
}

/** 全量重建向量索引的结果 */
export interface 向量重建结果 {
  总数: number
  成功: number
  失败: number
  模型: string
  耗时毫秒: number
}

/** 助手回答引用的知识库来源（供气泡回溯跳转） */
export interface 知识来源 {
  id: number
  title: string
  source: string
}

/** 内置浏览器的原生视图边界，单位为界面 DIP */
export interface 浏览器边界 {
  x: number
  y: number
  width: number
  height: number
}

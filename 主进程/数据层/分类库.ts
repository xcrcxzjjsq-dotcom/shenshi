import path from 'node:path'
import { 数据子目录 } from './数据根'

/** 四类需要独立物理库的数据；表名保持不变，靠 SQLite 附加库解析到对应文件 */
export type 分类库键 = '对话' | '记忆' | '设置' | '密钥'

export interface 分类库定义 {
  键: 分类库键
  别名: string
  目录: string[]
  文件: string
  说明: string
}

export const 分类库列表: 分类库定义[] = [
  { 键: '对话', 别名: 'duihua', 目录: ['对话'], 文件: '对话.db', 说明: '会话、项目、消息与消息全文索引' },
  { 键: '记忆', 别名: 'jiyi', 目录: ['记忆'], 文件: '记忆.db', 说明: '长期记忆与记忆全文索引' },
  { 键: '设置', 别名: 'shezhi', 目录: ['设置'], 文件: '设置.db', 说明: '应用设置与运行元数据' },
  { 键: '密钥', 别名: 'miyao', 目录: ['API Key'], 文件: '密钥.db', 说明: '模型、搜索、图像 API Key 的加密存储' }
]

/** 分类库的绝对路径；目录不存在时会创建 */
export function 分类库文件(定义: 分类库定义): string {
  return path.join(数据子目录(...定义.目录), 定义.文件)
}

/** 按中文键取定义，避免调用方散落别名 */
export function 取分类库(键: 分类库键): 分类库定义 {
  const 定义 = 分类库列表.find((项) => 项.键 === 键)
  if (!定义) throw new Error(`未知分类库：${键}`)
  return 定义
}

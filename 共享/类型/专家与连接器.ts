/** 共享类型 · 专家与连接器（从 共享/类型.ts 拆出，保持原声明顺序） */

import type { 会话, 导出格式 } from './对话与任务视图'
import type { 技能来源, 技能脚本 } from './技能与市场'

export type 专家个性类型 = '专家' | '个性'

/** 专家与个性：用户配置的补充视角和表达风格，启用后写入系统提示 */
export interface 专家个性信息 {
  id: string
  类型: 专家个性类型
  名称: string
  描述: string
  提示词: string
  标签: string
  图标: string
  启用: boolean
  /** 条目来源：内置模板、本地新建/导入或市场安装 */
  来源?: 技能来源
  createdAt: number
  updatedAt: number
}

export interface 专家个性写入 {
  id?: string
  类型: 专家个性类型
  名称: string
  描述?: string
  提示词: string
  标签?: string
  图标?: string
  /** 不填时保持新建默认启用；批量导入会显式传 false，避免未经确认就被写入系统提示 */
  启用?: boolean
  /** 不填时新建记为本地、编辑保留原来源 */
  来源?: 技能来源
}

export interface 专家个性导入结果 {
  导入数: number
  跳过数: number
  条目: 专家个性信息[]
  /** 被跳过条目的原因，最多保留前 20 条，便于界面直接展示 */
  说明: string[]
}

export type 专家团编排 = '串行' | '并行'

/* ------------------------------ 连接器 ------------------------------ */

/** 本机连接器类型；全部不依赖第三方应用审核，凭据只保存在本机 */
export type 连接器类型 = 'RSS' | 'WebDAV' | 'CalDAV' | 'IMAP' | 'SMTP' | '自定义HTTP' | '飞书' | 'Slack'

export interface 连接器信息 {
  id: string
  名称: string
  类型: 连接器类型
  /** RSS/WebDAV/CalDAV/HTTP 填完整 URL；IMAP/SMTP 填 host:port */
  地址: string
  用户名?: string
  /** 只告诉界面有没有凭据，绝不回传密码或密文 */
  有密码: boolean
  启用: boolean
  /** 连接器专属参数：WebDAV 远程路径、IMAP 邮箱、HTTP 请求头等 */
  参数?: Record<string, string>
  /** 手动同步间隔；0 表示只在设置页手动同步 */
  同步间隔分钟: number
  创建时间: number
  更新时间: number
  最近同步?: number
  最近结果?: string
  最近错误?: string
  /** 已缓存在本机的条目数 */
  条目数: number
}

export interface 连接器写入 {
  id?: string
  名称: string
  类型: 连接器类型
  地址: string
  用户名?: string
  /** 传新密码才更新；留空并保留凭据时继续使用旧密码 */
  密码?: string
  /** 显式清除已保存的凭据 */
  清空密码?: boolean
  启用?: boolean
  参数?: Record<string, string>
  同步间隔分钟?: number
}

export interface 连接器条目 {
  id: string
  连接器id: string
  标题: string
  摘要: string
  链接?: string
  时间?: number
  来源?: string
  作者?: string
}

export interface 连接器测试结果 {
  ok: boolean
  message: string
  耗时ms: number
  条目数?: number
}

/** SMTP 连接器真实发信；正文按 UTF-8 纯文本编码 */
export interface 连接器发信输入 {
  收件人: string
  主题: string
  正文: string
}

export interface 连接器发信结果 {
  ok: boolean
  message: string
  耗时ms: number
}

export interface 连接器上传输入 {
  /** 本地文件绝对路径；CalDAV 创建事件时忽略 */
  本地路径?: string
  /** WebDAV 远程文件名或相对路径 */
  远程路径?: string
}

export interface 连接器日历事件输入 {
  标题: string
  开始: string
  结束: string
  地点?: string
  说明?: string
}

export interface 连接器动作结果 {
  ok: boolean
  message: string
  耗时ms: number
  地址?: string
}

export interface 连接器同步结果 {
  ok: boolean
  message: string
  新增: number
  总数: number
  条目: 连接器条目[]
}

/** 专家可查证的只读工具；由主进程注册表提供，名称用于真实授权，标签只用于界面 */
export interface 专家工具项 {
  名称: string
  标签: string
  说明: string
  /** 只读 / 写入 / MCP；写入与 MCP 需要对应开关 */
  类别?: '只读' | '写入' | 'MCP'
}

/** 专家团：团长 + 成员，按串行或并行先给出各自意见，再由团长汇总 */
export interface 专家团信息 {
  id: string
  名称: string
  描述: string
  团长id: string
  成员ids: string[]
  /** 成员失败时按顺序顶上的替补专家；不占正式成员名额 */
  替补ids: string[]
  /** 单次专家调用超时；到点中止并记失败，不拖住整轮 */
  成员超时秒: number
  /** 整轮专家团的总时长预算；到点后不再启动新成员，已开始的调用会被中止 */
  团队预算秒: number
  /** 整轮专家团的总 token 预算；0 表示不限制，超出后不再启动新成员并中止正在运行的成员 */
  团队Token预算: number
  /** 按专家 id 分配的单人 token 上限；未列出的专家跟随团队总预算，0 表示不单独限制 */
  成员Token预算?: Record<string, number>
  /** 允许成员在只读影子会话里调用只读工具查证；默认关闭，不能写文件或执行命令 */
  允许只读工具: boolean
  /** 允许成员调用文件写入、文档生成、技能等写工具；默认关闭 */
  允许写入工具?: boolean
  /** 允许成员调用外部 MCP 工具；默认关闭，MCP 来源不可判定为只读 */
  允许MCP工具?: boolean
  /** 允许查证的专家 id；未填表示全部成员和团长都可用，空数组表示一个都不给 */
  工具成员ids?: string[]
  /** 允许查证的只读工具名；未填表示全部只读工具，空数组表示一项都不给 */
  允许工具ids?: string[]
  /** 按专家 id 分配的只读工具；显式空数组表示没有工具，未列出的专家继承团队级白名单 */
  工具分配?: Record<string, string[]>
  编排: 专家团编排
  启用: boolean
  createdAt: number
  updatedAt: number
}

export interface 专家团写入 {
  id?: string
  名称: string
  描述?: string
  团长id?: string
  成员ids?: string[]
  替补ids?: string[]
  成员超时秒?: number
  团队预算秒?: number
  团队Token预算?: number
  成员Token预算?: Record<string, number>
  允许只读工具?: boolean
  允许写入工具?: boolean
  允许MCP工具?: boolean
  工具成员ids?: string[]
  允许工具ids?: string[]
  工具分配?: Record<string, string[]>
  编排?: 专家团编排
  启用?: boolean
}

/** 专家团单次运行里的一位参与者；替补成功时主成员失败记录仍保留 */
export interface 专家团成员记录 {
  专家id: string
  名称: string
  角色: '成员' | '替补' | '团长'
  成功: boolean
  摘要: string
  耗时ms: number
  /** 本轮实际发起的工具调用数；未开启只读工具时为 0 */
  工具数?: number
  /** 本轮实际调用过的工具名，用于核对能力开关 */
  工具列表?: string[]
  /** 本轮该专家消耗的 token；未拿到用量时为 0，记录级 token估算 表示是否估算 */
  tokens?: number
  /** 本轮该专家的单人 token 上限；0 或省略表示没有单独限制 */
  token预算?: number
  错误?: string
}

export interface 专家团运行记录 {
  id: string
  团队id: string
  团队名称: string
  编排: 专家团编排
  会话id: string
  开始时间: number
  结束时间: number
  状态: '完成' | '部分失败' | '失败' | '中止'
  参与者: 专家团成员记录[]
  说明: string
  /** 本轮用户请求原文（最多保留 4000 字），用于回看当时到底让专家团审了什么 */
  请求?: string
  /** 本轮使用的团队总预算与只读工具开关，便于回看为什么中止 */
  预算秒?: number
  /** 本轮使用的团队 token 预算；0 或省略表示不限制 */
  团队Token预算?: number
  /** 本轮使用的逐成员 token 上限；未配置时省略 */
  成员Token预算?: Record<string, number>
  /** 本轮实际消耗的 token 总量 */
  token用量?: number
  /** token用量 是否来自估算（服务商未返回精确 usage） */
  token估算?: boolean
  允许只读工具?: boolean
  允许写入工具?: boolean
  允许MCP工具?: boolean
  /** 本轮实际可查证的专家 id；省略表示当时全部成员和团长都可用 */
  工具成员ids?: string[]
  /** 本轮允许的只读工具名；省略表示当时全部只读工具 */
  允许工具ids?: string[]
  /** 本轮按专家分配的工具；未列出的专家回退团队级白名单，再回退全部只读工具 */
  工具分配?: Record<string, string[]>
}

/** 专家团跨轮累计用量；预算按这里的历史累计扣减，重置后重新起算 */
export interface 专家团累计用量 {
  团队id: string
  token用量: number
  成员: Record<string, number>
  更新: number
}

/** 专家团运行记录导出结果；路径是数据根“导出”目录下的 Markdown 文件 */
export interface 专家团导出结果 {
  ok: boolean
  message: string
  条数: number
  路径?: string
}

export type 专家团导出格式 = 'md' | 'csv' | 'json'

export interface 专家团导出选项 {
  格式?: 专家团导出格式
  记录ids?: string[]
  /** 导出时隐藏请求原文，只保留长度提示 */
  隐藏请求?: boolean
}

/** 技能历史版本：技能改写或导入前留存，支持对比与一键回滚 */
export interface 技能版本 {
  id: number
  file: string
  name: string
  content: string
  总分: number
  完整: number
  避坑: number
  简洁: number
  保留: number
  reason: string
  source: string
  createdAt: number
}

/** 手动新增、编辑或导入技能时的写入参数 */
export interface 技能写入 {
  name: string
  description: string
  tags?: string
  content: string
  /** 可选：目标文件名；不填则按名称生成 */
  file?: string
  /** 可选：配套脚本，扩展名只允许 .js/.cjs/.ps1 */
  scripts?: 技能脚本[]
  /** 编辑已存在的技能：允许覆盖原文件，并保留原来的安装/启用状态 */
  编辑?: boolean
}

/** 一次源码改造版本的元信息 */
export interface 改造版本 {
  id: string
  createdAt: number
  reason: string
  /** 待验证 / 验证通过 / 验证失败 / 已回滚 */
  status: '待验证' | '验证通过' | '验证失败' | '已回滚'
  /** 快照内的文件（相对源码根） */
  files: string[]
  /** 本次改造新增的文件，回滚时删除 */
  addedFiles: string[]
  /** 校验输出摘要 */
  message: string
  /** 快照存储方式：内容寻址（sha256 去重 + 硬链接）或整文件复制 */
  存储?: '内容寻址' | '整文件'
  /** 相对上一版源码的行级差异统计 */
  差异?: { 文件: number; 新增行: number; 删除行: number }
}

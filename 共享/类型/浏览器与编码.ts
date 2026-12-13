/** 共享类型 · 浏览器与编码（从 共享/类型.ts 拆出，保持原声明顺序） */

import type { 会话 } from './对话与任务视图'
import type { 撤回结果, 操作结果 } from './事件与用量'

/** 内置浏览器的一个标签页 */
export interface 浏览器标签 {
  id: string
  地址: string
  标题: string
  加载中: boolean
  错误: string
  /** 固定标签：关闭其他时保留，标签条上显示固定标识 */
  固定?: boolean
  /** 网页音频是否静音 */
  静音?: boolean
  /** 标签分组 id；空表示未分组 */
  分组?: string
  /** 分组显示名；同一分组的标签共用第一个非空名称 */
  分组名?: string
  /** 当前标签是否处于阅读模式 */
  阅读模式?: boolean
  /** 后台标签的渲染进程已释放；地址与标题保留在标签条上，点击后按需重建 */
  挂起?: boolean
}

/** 内置浏览器的一条历史或书签 */
export interface 浏览器记录 {
  id: string
  地址: string
  标题: string
  时间: number
}

/** 内置浏览器下载任务 */
export interface 浏览器下载项 {
  id: string
  文件名: string
  地址: string
  状态: '下载中' | '已完成' | '已取消' | '失败'
  已收字节: number
  总字节: number
  保存路径: string
  错误?: string
}

/** 已记住的一个站点权限 */
export interface 浏览器权限项 {
  来源: string
  键: string
  名称: string
}

/** 网页向内置浏览器申请的权限 */
export interface 浏览器权限询问 {
  id: string
  来源: string
  权限: string
}

/** 内置浏览器当前页面状态 */
export interface 内置网页状态 {
  地址: string
  标题: string
  加载中: boolean
  可后退: boolean
  可前进: boolean
  错误: string
  标签们: 浏览器标签[]
  活动标签: string
  缩放: number
  查找: { 关键词: string; 当前: number; 总数: number }
  下载们: 浏览器下载项[]
  待授权: 浏览器权限询问 | null
}

/** 从内置浏览器当前页提取的正文 */
export interface 内置网页正文 {
  地址: string
  标题: string
  正文: string
}

/** 内置网页控制台的一条消息 */
export interface 浏览器控制台项 {
  id: string
  标签id: string
  级别: 'verbose' | 'info' | 'warning' | 'error'
  内容: string
  来源: string
  行: number
  时间: number
}

/** 内置网页元素选择结果 */
export interface 浏览器元素信息 {
  选择器: string
  标签: string
  文本: string
  地址: string
  属性: Array<{ 名称: string; 值: string }>
  边界: { x: number; y: number; width: number; height: number }
  HTML: string
  /** 元素所在的 iframe 地址；顶层页面为空 */
  框架?: string
}

/** 内置网页网络请求的一条记录 */
export interface 浏览器网络项 {
  id: string
  标签id: string
  标签标题: string
  方法: string
  地址: string
  域名: string
  类型: string
  状态: '进行中' | '成功' | '失败' | '重定向'
  状态码: number
  状态文本: string
  开始时间: number
  耗时: number
  错误: string
  请求头: Array<{ 名称: string; 值: string }>
  响应头: Array<{ 名称: string; 值: string }>
  /** 重定向后的地址；没有重定向时为空 */
  重定向至?: string
}

/** 本机正在监听的 HTTP 预览服务 */
export interface 浏览器本地服务 {
  地址: string
  标题: string
  状态码: number
  服务: string
}


/** 编码工作区里的一个文件或目录 */
export interface 编码文件条目 {
  名称: string
  相对路径: string
  类型: '文件' | '目录'
  大小: number
  修改时间: number
}

/** 编码工作区根目录与首层条目 */
export interface 编码工作区概览 {
  根目录: string
  名称: string
  已选择: boolean
  条目: 编码文件条目[]
  提示: string
  取消选择?: boolean
}

/** 编码工作区读取到的文本文件 */
export interface 编码文件内容 {
  相对路径: string
  名称: string
  内容: string
  编码: string
  大小: number
  修改时间: number
  可编辑: boolean
}

/** 编码工作区全文搜索命中 */
export interface 编码搜索命中 {
  相对路径: string
  名称: string
  行号: number
  内容: string
}

/** 编码工作区保存结果 */
export interface 编码保存结果 {
  相对路径: string
  大小: number
  修改时间: number
}

/** 编码工作区移动/重命名结果 */
export interface 编码移动结果 {
  原路径: string
  相对路径: string
  大小: number
  修改时间: number
}

/** 编码工作区删除结果 */
export interface 编码删除结果 {
  相对路径: string
  大小: number
}

/** 批量文件操作里单个文件的失败原因 */
export interface 编码批量文件失败 {
  相对路径: string
  原因: string
}

/** 批量移动/复制/删除文件的结果；部分成功时保留已处理列表 */
export interface 编码批量文件结果 {
  ok: boolean
  message: string
  动作: '移动' | '复制' | '删除'
  目标目录: string
  已处理: string[]
  失败: 编码批量文件失败[]
}

/** 编码工作区里真实存活的语言服务与语义进程；界面关闭后这些进程仍可能存在 */
export interface 编码运行时状态 {
  根目录: string
  /** tsgo / TypeScript 语义服务是否已经建立 */
  语义: {
    运行中: boolean
    建立时间: number
  }
  /** 外部语言服务器按工作区聚合；同一工作区可能有多个扩展各起一个进程 */
  语言服务: {
    数量: number
    命令: string[]
    根目录: string[]
  }
}

/** 持久终端会话摘要 */
export interface 编码Shell会话 {
  id: string
  根目录: string
  程序: string
  启动时间: number
  /** 命令模式保留 cd/变量；交互模式是完整 PTY，支持方向键、Ctrl+C 和全屏程序 */
  模式?: '命令' | '交互'
  /** 交互终端实际使用的 Windows PTY 后端；受限会话会从 ConPTY 退回 winpty */
  pty后端?: 'ConPTY' | 'winpty'
}

/** 持久终端一次命令的执行结果 */
export interface 编码Shell执行结果 {
  ok: boolean
  id: string
  命令: string
  输出: string
  退出码: number | null
  是否超时: boolean
  耗时毫秒: number
  说明: string
}

/** 一个未合并的 Git 冲突 */
export interface 编码Git冲突文件 {
  相对路径: string
  状态: string
  我方版本: string
  对方版本: string
  我方预览: string
  对方预览: string
  预览截断: boolean
}

/** 三方合并里的一个块：自动块直接可用，冲突块需要用户选择 */
export interface 编码Git冲突块 {
  id: string
  类型: '自动' | '冲突'
  基准: string
  我方: string
  对方: string
  结果: string
}

/** 单个冲突文件的三方合并详情 */
export interface 编码Git冲突详情 {
  ok: boolean
  说明: string
  相对路径: string
  基准: string
  我方: string
  对方: string
  自动结果: string
  块: 编码Git冲突块[]
  冲突数: number
  二进制: boolean
  过大: boolean
  错误?: string
}

/** 冲突列表 + 当前合并操作状态 */
export interface 编码Git冲突结果 {
  有冲突: boolean
  操作中: string
  文件: 编码Git冲突文件[]
  说明: string
}

export type 编码Git冲突选择 = '我方' | '对方' | '两者'

/** 批量补丁中的单个文件改动；差异最多保留 2500 字符 */
export interface 编码批量变更文件 {
  相对路径: string
  原大小: number
  新大小: number
  替换: string
  差异: string
  写入后修改时间: number
  撤回状态?: '已撤回' | '撤回失败'
  撤回错误?: string
}

/** 最近一次成功写入的批量补丁，仅保留在当前应用会话内 */
export interface 编码批量变更集 {
  id: string
  时间: number
  根目录: string
  文件: 编码批量变更文件[]
  替换总数: number
  状态: '可撤回' | '已撤回' | '部分撤回'
}

/** 撤回批量补丁的结果；部分失败时保留记录，可修正冲突后重试 */
export interface 编码批量撤回结果 {
  ok: boolean
  message: string
  变更: 编码批量变更集 | null
  已撤回: string[]
  失败: string[]
}

/** Git 工作区中的一个变更条目 */
export interface 编码Git变更 {
  相对路径: string
  原路径: string
  /** porcelain 第一列：暂存区状态码 */
  暂存: string
  /** porcelain 第二列：工作区状态码 */
  工作区: string
  状态: string
}

/** 编码工作区的 Git 只读状态 */
export interface 编码Git状态 {
  是否仓库: boolean
  根目录: string
  仓库根: string
  分支: string
  上游: string
  领先: number
  落后: number
  变更: 编码Git变更[]
  修改数: number
  未跟踪数: number
  刷新时间: number
}

/** 单个文件的 Git 只读差异 */
export interface 编码Git差异 {
  相对路径: string
  内容: string
  是否截断: boolean
  错误: string
}

/** Git 历史中的一次提交摘要 */
export interface 编码Git提交 {
  哈希: string
  短哈希: string
  作者: string
  邮箱: string
  时间: string
  标题: string
}

/** 编码工作区的 Git 只读提交历史 */
export interface 编码Git历史 {
  分支: string
  提交: 编码Git提交[]
  错误: string
}

/** 提交详情里的一次文件变更 */
export interface 编码Git提交文件 {
  路径: string
  增加: number
  删除: number
  二进制: boolean
}

/** 单次 Git 提交的只读详情 */
export interface 编码Git提交详情 {
  哈希: string
  短哈希: string
  作者: string
  时间: string
  标题: string
  文件: 编码Git提交文件[]
  差异: string
  是否截断: boolean
  错误: string
}

/** Git 本地分支摘要 */
export interface 编码Git分支 {
  名称: string
  当前: boolean
  上游: string
  领先: number
  落后: number
}

/** 编码工作区可切换的本地分支列表 */
export interface 编码Git分支列表 {
  分支: string
  列表: 编码Git分支[]
  错误: string
}

/** 一次 Git 提交的结果 */
export interface 编码Git提交结果 extends 操作结果 {
  哈希: string
  短哈希: string
  标题: string
  统计: string
}

/** 联网搜索提供方 */
export type 搜索提供方 = 'ark' | 'bingweb' | 'duckduckgo' | 'searxng' | 'bing' | 'off'

/** 共享类型 · 技能与市场（从 共享/类型.ts 拆出，保持原声明顺序） */

import type { 技能信息 } from './设置与网关'
import type { 专家团信息 } from './专家与连接器'

/** 安装时从市场卡带下来的展示信息：保证已安装区与市场看到的一致 */
export interface 安装展示 {
  /** 市场卡当前显示的名称（可能已中文化） */
  名称?: string
  /** 市场卡当前显示的简介 */
  简介?: string
  /** 市场卡头像地址或内联图片 */
  图标?: string
  /** 市场卡上的分类与标签，安装后作为已安装卡片的分类标签 */
  分类?: string[]
}

/** 技能来源标记，用于能力页区分内置、市场与本地导入 */
export type 技能来源 = '内置' | '市场' | '资源站' | '本地'

/** 技能脚本：保存在技能同名目录的 scripts 下，只能由 run_skill_script 执行 */
export interface 技能脚本 {
  name: string
  content: string
}

/** 技能完整内容 */
export interface 技能详情 {
  name: string
  description: string
  tags: string
  content: string
  file: string
  updatedAt: number
  scripts?: string[]
  /** SKILL.md 引用的参考资料等文本资源，相对 .resources 目录的路径 */
  resources?: string[]
  /** SKILL.md frontmatter 里声明的依赖工具（allowed-tools） */
  allowedTools?: string[]
}

/** 本地工具元信息：内置能力包，生命周期与技能一致 */
export interface 本地工具信息 {
  id: string
  name: string
  description: string
  tags: string
  icon: string
  /** 该工具包包含的实际 function calling 名称 */
  tools: string[]
  installed: boolean
  enabled: boolean
  program: string
  installedAt: number
}

/** 编辑本地工具展示资料；工具函数与执行实现保持内置，不允许改 */
export interface 本地工具写入 {
  id: string
  name: string
  description: string
  tags?: string
  icon?: string
}

export interface 外部插件配置 {
  名称: string
  传输: 'stdio' | 'http'
  命令: string
  参数: string[]
  地址: string
  环境变量: Record<string, string>
  /** 远程 MCP 的自定义请求头，例如 Authorization */
  请求头?: Record<string, string>
  启用: boolean
  /** 安装时保存的展示图标；市场条目安装后沿用它，手动填写时可为空 */
  图标?: string
  /** 条目来源：内置、本地或市场 */
  来源?: 技能来源
  /** 从市场安装时记录的市场名称，便于已安装区回溯 */
  市场名称?: string
  /** 市场条目的介绍；已安装区点击卡片时展示 */
  描述?: string
  /** 安装时保存的分类与标签；用于已安装区区分内置、市场与本地 */
  分类?: string[]
}

/** 外部技能市场条目（ClawHub 公共技能源） */
export interface 技能市场条目 {
  id: string
  名称: string
  简介: string
  作者: string
  作者头像?: string
  /** 原站提供的图标或站点图标地址 */
  图标?: string
  分类: string[]
  标签: string[]
  下载量: number
  星标: number
  /** 原站实际提供的热度维度；字段缺省表示原站没有该类数据，界面应完全隐藏该条提示 */
  热度?: { 下载量?: number; 星标?: number }
  版本: string
  来源: string
  来源地址: string
  /** 所属市场，用于多市场标签与安装路由 */
  市场id: string
  市场名称: string
}

export interface 技能市场结果 {
  条目: 技能市场条目[]
  总数: number
  说明?: string
  /** 当前页；支持分页的市场返回 */
  页码?: number
  每页?: number
  /** null 表示没有下一页 */
  下页?: number | null
}

/** 外部插件市场条目（MCP 官方 Registry） */
export interface 插件市场条目 {
  id: string
  名称: string
  简介: string
  作者: string
  版本: string
  /** 原站提供的图标或站点图标地址 */
  图标?: string
  /** remote / npm / pypi / oci / 其他 */
  包类型: string
  传输: 'stdio' | 'http'
  仓库?: string
  官网?: string
  来源: string
  来源地址: string
  市场id: string
  市场名称: string
  内容类型: 市场内容类型
  配置: 外部插件配置
  可添加: boolean
  不可添加原因?: string
  /** 原站分类；SkillHub 插件使用原站中文分类，MCP Registry 可缺省 */
  分类?: string[]
  /** 原站标签；已过滤掉内部关键字 */
  标签?: string[]
  /**
   * 安装形态：
   * - MCP：写入本机 MCP 配置；
   * - 技能：条目本身带 SKILL.md，可导入功法库；
   * - DSH：DeepSeek Harness 专有插件，必须由 DSH 宿主安装。
   */
  安装形态?: 'MCP' | '技能' | 'DSH'
  /** 安装形态的宿主名称；目前仅 DSH 有值 */
  宿主?: string
  /** 需要用户补充的环境变量名 */
  环境变量: string[]
}

export interface 插件市场结果 {
  条目: 插件市场条目[]
  总数: number
  说明?: string
  /** 当前页；缺省表示源站不分页 */
  页码?: number
  /** 每页条数 */
  每页?: number
  /** 下一页页码；null 表示没有更多 */
  下页?: number | null
  /** 源站可用的完整分类，供筛选器保持稳定 */
  可选分类?: string[]
}

export interface 插件安装结果 {
  ok: boolean
  message: string
  配置: 外部插件配置
  /** 覆盖了同名 MCP 条目 */
  已存在: boolean
  /** 技能型插件实际导入到功法库后的详情 */
  技能?: 技能信息
}

/** 外接专家市场条目；提示词是安装到客卿库的唯一正文 */
export interface 专家市场条目 {
  id: string
  名称: string
  简介: string
  作者: string
  版本: string
  分类: string[]
  标签: string[]
  下载量: number
  星标: number
  /** 原站实际提供的热度维度；字段缺省表示原站没有该类数据，界面应完全隐藏该条提示 */
  热度?: { 下载量?: number; 星标?: number }
  来源: string
  来源地址: string
  市场id: string
  市场名称: string
  图标?: string
  提示词: string
  可安装: boolean
  不可安装原因?: string
  /** 专家包内可拆成客卿团成员的技能数；大于 0 时界面提供「一键变成客卿团」 */
  成团人数?: number
}

/** 一键把专家包变成客卿团的结果 */
export interface 专家团生成结果 {
  团队: 专家团信息
  成员数: number
  /** 本次新建的客卿数；已在库中复用的不计数 */
  新增客卿: number
}

export interface 专家市场结果 {
  条目: 专家市场条目[]
  总数: number
  说明?: string
  /** 当前页；缺省表示源站不分页 */
  页码?: number
  /** 每页条数 */
  每页?: number
  /** 下一页页码；null 表示没有更多 */
  下页?: number | null
  /** 源站可用的完整分类，供筛选器保持稳定 */
  可选分类?: string[]
}

/** 外部市场条目自动本地化输入；只传展示文本，不传安装凭据 */
export interface 市场本地化输入 {
  名称: string
  简介: string
  分类: string[]
  标签: string[]
}

export interface 市场本地化结果 {
  名称: string
  简介: string
  分类: string[]
  标签: string[]
  已本地化: boolean
}

/**
 * 外部市场接入协议；标准 JSON 是本机定义的可配置市场格式。
 * 网页目录用于 openclaw-easy 这类静态技能卡页面：直接解析页面里的技能卡与 zip 下载链接。
 */
export type 市场接入协议 =
  | 'ClawHub'
  | 'MCP Registry'
  | 'SkillHub'
  | 'AISkillfy'
  | '网页目录'
  | '标准 JSON'

/** 市场内容类型决定市场标签出现在哪个面板；每个页签只认自己的类型，互不串区 */
export type 市场内容类型 = '技能' | '插件' | '工具' | '连接器' | '专家'

/** 市场列表排序；SkillHub 会转换为远端 sortBy，其他市场仍由界面本地排序 */
export type 技能市场排序 = '综合' | '下载量' | '最新' | '收藏'

export interface 技能市场查询 {
  页码?: number
  排序?: 技能市场排序
}

export interface 外部市场配置 {
  id: string
  名称: string
  协议: 市场接入协议
  内容类型: 市场内容类型
  /** ClawHub / MCP Registry 填服务根地址；标准 JSON 填索引地址，可用 {query} 与 {limit} */
  地址: string
  /** 可选访问令牌；默认以 Authorization: Bearer 发送 */
  令牌: string
  /** 自定义请求头 JSON，键值必须为字符串 */
  请求头: string
  备注: string
  创建时间: number
}

export interface 外部市场写入 {
  id?: string
  名称: string
  协议: 市场接入协议
  内容类型: 市场内容类型
  地址: string
  令牌?: string
  请求头?: string
  备注?: string
}

/** 从市场网址直接接入：系统识别协议并校验后写入外部市场配置。 */
export interface 外部市场网址接入 {
  网址: string
  内容类型: 市场内容类型
  名称?: string
  令牌?: string
  请求头?: string
}

export interface 外部市场接入结果 {
  配置: 外部市场配置
  市场: 外部市场配置[]
  测试: 市场接入测试结果
  已存在: boolean
  说明: string
}

export interface 市场接入测试结果 {
  ok: boolean
  说明: string
  条数: number
}

export type 汇聚资源类型 = '技能' | '插件' | '专家' | '专家团' | '连接器'

export type 资源采集协议 = 市场接入协议 | '网页采集'

export type 资源任务状态 = '等待' | '运行中' | '完成' | '失败' | '已取消'

export interface 资源版本信息 {
  版本: string
  下载地址: string
  校验值: string
  内容: string
  配置?: 外部插件配置
  发布时间: string
  来源地址: string
  站点id: string
}

export interface 汇聚资源条目 {
  id: string
  类型: 汇聚资源类型
  名称: string
  简介: string
  作者: string
  作者头像: string
  分类: string[]
  标签: string[]
  下载量: number
  星标: number
  版本: string
  版本们: 资源版本信息[]
  来源地址: string
  来源们: string[]
  站点id: string
  站点名称: string
  完整性: { 完整: boolean; 缺失字段: string[] }
  指纹: string
  原始: Record<string, unknown>
  安装?: { 本地标识: string; 版本: string; 校验值: string; 安装时间: number }
}

export interface 爬取规则配置 {
  条目选择器: string
  名称选择器: string
  简介选择器: string
  作者选择器: string
  版本选择器: string
  类型选择器: string
  分类选择器: string
  下载选择器: string
  链接选择器: string
  下一页选择器: string
}

export interface 资源站点信息 {
  id: string
  名称: string
  网址: string
  协议: 资源采集协议
  内容类型: '混合' | 汇聚资源类型
  采集方式: '接口' | '网页'
  规则: 爬取规则配置
  创建时间: number
  更新时间: number
}

export interface 资源站点任务 {
  网址: string
  状态: 资源任务状态
  说明: string
  资源数: number
}

export interface 资源采集任务 {
  id: string
  状态: 资源任务状态
  阶段: string
  站点们: 资源站点任务[]
  完成站点数: number
  发现数: number
  入库数: number
  重复数: number
 错误们: string[]
  /** 本次任务新入库或命中的资源 id；旧任务可能没有 */
  资源id们?: string[]
  开始时间: number
  完成时间: number
}

export interface 资源汇聚概览 {
  资源: 汇聚资源条目[]
  站点: 资源站点信息[]
  任务: 资源采集任务[]
}

export interface 资源采集输入 {
  网址们: string[]
  令牌?: string
  请求头?: Record<string, string>
  规则?: Partial<爬取规则配置>
  /** 从某个内库页签发起时限定入库类型；站点的其他类型会被丢弃 */
  限定类型们?: 汇聚资源类型[]
}

export interface 资源安装结果 {
  ok: boolean
  message: string
  本地标识: string
  资源: 汇聚资源条目
}

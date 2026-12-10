/**
 * 行为规则沙箱的公开契约。
 *
 * 这里只描述“一个动作是什么、会被怎么判、用户如何答复”，
 * 不依赖 Electron / 主进程实现，渲染层和 preload 可以安全引用。
 */

export type 安全动作类别 =
  | '读取'
  | '写入'
  | '删除'
  | '执行'
  | '联网'
  | '桌面'
  | '浏览器'
  | '自改造'
  | '外部工具'

export type 安全判定 = '允许' | '询问' | '拒绝'

export interface 安全动作 {
  /** 工具名，例如 write_file / run_command / mcp_xxx */
  工具: string
  类别: 安全动作类别
  /** 这次动作会读、写、删除或启动的目标；没有路径时为空数组 */
  目标: string[]
  /** 面向用户的动作摘要，不包含密钥和完整文件内容 */
  说明: string
}

export interface 安全规则结果 {
  判定: 安全判定
  类别: 安全动作类别
  原因: string
  /** 命中哪条规则，用于审计与界面解释 */
  规则: string
  /** 拒绝时是否允许用户放行；硬拒绝固定 false */
  可放行: boolean
  /** 询问时是否提供“本任务都允许” */
  可记住: boolean
  /** 放行后由工具层追加的临时根目录，只对本次工具调用生效 */
  临时根?: string[]
  /** 用户已明确放行本机/内网 HTTP 抓取；只对本次工具调用生效 */
  允许内网?: boolean
}

export type 用户确认范围 = '一次' | '本任务'

export interface 用户确认请求 {
  id: string
  /** 安全规则请求，或市场安装等业务操作请求 */
  类型: '安全' | '业务'
  标题: string
  说明: string
  风险?: string
  动作?: 安全动作
  /** 是否允许拒绝；硬拒绝不会进入这里 */
  可拒绝: boolean
  /** 是否显示“本任务都允许” */
  可记住?: boolean
  会话id?: string
  创建时间: number
}

export interface 用户确认答复 {
  同意: boolean
  范围: 用户确认范围
  /** 超时、窗口关闭等拒绝原因 */
  原因?: string
}

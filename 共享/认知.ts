/**
 * 认知运行时契约：任务合同、预演、技能与评估。
 *
 * 这些类型同时被主进程、preload 和前端驾驶舱使用；只放纯数据，
 * 不放执行逻辑，避免主进程与渲染进程各自维护一套同名字段。
 */

export type 任务风险等级 = '低' | '中' | '高'
export type 任务自主等级 = '观察' | '建议' | '确认执行' | '自动执行'

export interface 任务验收标准 {
  类型: '测试' | '文件' | '命令' | '页面' | '文本' | '用户确认'
  内容: string
  /** 必达项失败时，任务不应被判为成功 */
  必达: boolean
}

export interface 任务预算 {
  token: number
  分钟: number
  步数: number
}

export interface 任务合同 {
  目标: string
  验收标准: 任务验收标准[]
  约束: string[]
  假设: string[]
  风险: 任务风险等级
  可回滚: boolean
  预算: 任务预算
  自主: 任务自主等级
  必需工具: string[]
  /** 明确不允许产生的副作用；只用于展示和预演，不代替执行时的真实权限 */
  禁止效果: string[]
  来源: string
  创建时间: number
}

export interface 任务预演计划项 {
  步骤: string
  工具: string
  风险: 任务风险等级
  可回滚: boolean
  说明: string
}

export interface 任务预演 {
  风险分: number
  风险等级: 任务风险等级
  预计步数: number
  预计token: number
  预计分钟: number
  影响范围: string[]
  计划: 任务预演计划项[]
  建议: string
  置信度: number
  创建时间: number
}

/** 一次运行的认知阶段；只用于投影和审计，不替代任务计划。 */
export type 认知阶段 = '规划' | '执行' | '反思' | '验证' | '交付'
export type 认知阶段状态 = '待开始' | '进行中' | '完成' | '跳过' | '失败'

export interface 认知阶段记录 {
  id: string
  runId: string
  阶段: 认知阶段
  状态: 认知阶段状态
  说明: string
  进度: number
  创建时间: number
}

export type 认知证据类型 = '工具' | '产物' | '文件' | '测试' | '页面' | '回答' | '模型'

/** 证据账本：结论必须能落到一条或多条证据上。 */
export interface 认知证据 {
  id: string
  runId: string
  stepId: string
  callId?: string
  类型: 认知证据类型
  来源: string
  摘要: string
  /** 文件路径、URL、工具调用 id 或测试命令；没有可追溯引用时为空 */
  引用: string
  哈希: string
  成功: boolean
  创建时间: number
}

export interface 认知验证检查 {
  名称: string
  通过: boolean
  /** 必达项失败时，任务不应被标记为完全成功 */
  必达: boolean
  说明: string
  证据id?: string
}

export interface 认知验证结果 {
  runId: string
  通过: boolean
  分数: number
  检查: 认知验证检查[]
  证据数: number
  说明: string
  创建时间: number
}

export interface 上下文收据段 {
  名称: string
  字符数: number
  估算token: number
  截断: boolean
  来源?: string
}

/** 模型实际看到的上下文装配收据；和提示词构建同源，不做第二套查询。 */
export interface 上下文收据 {
  id: string
  runId: string
  step: number
  stepId: string
  段落: 上下文收据段[]
  消息数: number
  省略数: number
  总字符: number
  估算token: number
  创建时间: number
}

export type 认知记忆作用域 = '全局' | '项目' | '会话'
export type 认知记忆类型 = '偏好' | '事实' | '决策' | '流程' | '教训'

export interface 认知记忆 {
  id: string
  作用域: 认知记忆作用域
  类型: 认知记忆类型
  标题: string
  摘要: string
  来源任务id: string
  来源消息id: string
  证据id?: string
  置信度: number
  重要度: number
  标签: string[]
  哈希: string
  创建时间: number
  更新时间: number
  最近使用: number
  过期时间: number
  已停用: boolean
  命中次数: number
}

/** 用户在记忆库手动归档；与模型自动提炼分开审计，不冒充任务证据。 */
export interface 手动记忆输入 {
  标题: string
  摘要: string
  类型?: 认知记忆类型
  作用域?: 认知记忆作用域
  重要度?: number
  标签?: string[]
}

export type 认知技能状态 = '候选' | '影子' | '生效' | '停用'
export type 认知技能副作用 = '只读' | '写' | '网络' | '执行'
export type 认知技能步骤类型 = '工具' | '模型' | '分支'

export interface 认知技能分支条件 {
  /** 被判断的步骤 id */
  步骤: string
  包含?: string
  等于?: string
  不包含?: string
}

export interface 认知技能步骤 {
  id: string
  名称: string
  /** 步骤类型；旧记录没有该字段时按「工具」处理 */
  类型?: 认知技能步骤类型
  工具: string
  参数: string
  /** 模型节点：提示词；可用 {{输入}}、{{上一步}}、{{步骤-id}} 模板 */
  提示?: string
  /** 模型节点可选模型名；为空时使用当前对话模型 */
  模型?: string
  /** 分支节点：对依赖结果做包含/等于/不包含判断 */
  分支?: 认知技能分支条件
  依赖: string[]
  副作用: 认知技能副作用
  超时毫秒: number
  重试: number
}

export interface 认知技能统计 {
  样本数: number
  成功数: number
  失败数: number
  最近运行: number
  /** 影子验证只读执行次数；不混入真实运行成功率 */
  影子样本数?: number
  影子成功数?: number
}

export interface 认知技能 {
  id: string
  名称: string
  说明: string
  版本: number
  状态: 认知技能状态
  来源任务id: string
  触发: string[]
  步骤: 认知技能步骤[]
  /** 编译时的任务工作目录；运行技能时优先在此目录执行 */
  工作目录: string
  可执行: boolean
  统计: 认知技能统计
  创建时间: number
  更新时间: number
  /** 最近一次评估结果；没有评估时为空 */
  最近评估?: 认知评估结果 | null
}

export interface 认知评估检查项 {
  名称: string
  通过: boolean
  说明: string
}

export interface 认知评估结果 {
  技能id: string
  通过: boolean
  分数: number
  检查: 认知评估检查项[]
  创建时间: number
  /** 离线回放与只读影子验证的摘要；旧记录没有 */
  影子?: {
    执行: boolean
    通过: boolean
    样本: number
    说明: string
  }
}

export interface 认知概览 {
  任务数: number
  合同数: number
  技能数: number
  候选数: number
  影子数: number
  生效数: number
  停用数: number
  教训数: number
  平均合同风险分: number
  /** 以下为认知 OS 扩展统计；旧数据缺表时返回 0 */
  验证总数?: number
  验证通过数?: number
  验证通过率?: number
  证据数?: number
  记忆数?: number
  上下文收据数?: number
}

export interface 认知教训 {
  id: string
  runId: string
  目标: string
  分类: '权限' | '超时' | '工具' | '模型' | '用户停止' | '未知'
  错误: string
  建议: string
  创建时间: number
}

export interface 认知技能运行结果 {
  ok: boolean
  message: string
  runId?: string
  /** true 表示只读影子验证，不计入技能真实成功率 */
  影子?: boolean
}

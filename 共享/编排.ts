/**
 * 编排与悬赏的公开契约（批 A：可编排资产 + 自动派单 + 人工验收）。
 *
 * 与旧的多智能体契约（共享/多智能体.ts）并存：
 * 那份描述「模型当场拆任务」，这份描述「用户/系统保存的图，可重复执行」。
 */

/** 节点类型：工具调用 / 模型思考 / 图内人工审批（审批节点会暂停运行，等人放行或驳回） */
type 编排节点类型 = '工具' | '模型' | '审批'

export interface 编排节点 {
  id: string
  /** 展示名，界面上直接显示 */
  名称: string
  类型: 编排节点类型
  /** 依赖的上游节点 id；空数组表示入口节点 */
  依赖: string[]
  /** 工具节点：工具名（与工具注册表一致） */
  工具?: string
  /** 工具节点：参数 JSON 文本，可用 {{上游节点id}} 引用上游输出 */
  参数?: string
  /** 模型节点：提示词，可用 {{上游节点id}} 引用上游输出 */
  提示词?: string
  /** 审批节点：展示给审批人的说明；留空时用节点名称 */
  审批说明?: string
  /** 画布坐标（左上角，画布坐标系内的像素）；缺省时按拓扑层级自动排布 */
  位置?: { x: number; y: number }
}

export interface 编排定义 {
  id: string
  名称: string
  说明: string
  节点: 编排节点[]
  创建时间: number
  更新时间: number
}

export type 编排运行状态 = '待运行' | '运行中' | '已完成' | '失败' | '已停止'

type 编排节点状态 = '待办' | '运行中' | '等待审批' | '已完成' | '失败' | '已跳过'

export interface 编排节点结果 {
  id: string
  /** 节点类型快照；旧运行没有这个字段时按普通节点处理 */
  类型?: 编排节点类型
  状态: 编排节点状态
  输出: string
  耗时毫秒: number
  /** 绝对时间戳；回放按它算相对进度，老运行没有这两个字段则退化为只显示终态 */
  开始于?: number
  结束于?: number
  错误?: string
}

/** 定义的历史快照：每次保存前若内容有变化就留一份，可回滚 */
export interface 编排版本 {
  id: string
  定义id: string
  名称: string
  说明: string
  节点: 编排节点[]
  时间: number
}

export interface 编排运行 {
  id: string
  定义id: string
  定义名: string
  状态: 编排运行状态
  /** 触发来源：手动 / 悬赏派单 / 定时 */
  来源: string
  节点结果: Record<string, 编排节点结果>
  /** 按拓扑序汇总的日志，一行一步 */
  日志: string[]
  开始时间: number
  结束时间: number | null
}

/** 悬赏：AI 自动派单、人只审批 */
export type 悬赏状态 = '待派单' | '执行中' | '待验收' | '已通过' | '已驳回' | '失败'

export interface 悬赏单 {
  id: string
  标题: string
  /** 这一单要达到什么，写成一句可执行目标 */
  目标: string
  /** 验收标准，必须可被一条检查验证 */
  验收标准: string
  /** 赏格：通过验收时按真实运行证据复核后结算，数值本身不预先承诺 */
  赏格: number
  /** 赏格依据：一条可复算的算式，写清基础、成功节点、失败节点与时长加成 */
  赏格依据?: string
  状态: 悬赏状态
  /** 来源：自检派单 / 手动下达 */
  来源: string
  运行id: string
  /** 执行产物（模型给出的方案正文或工具结果摘要） */
  产物: string
  驳回理由: string
  创建时间: number
  更新时间: number
}

/** 修为台账：只在悬赏通过验收时落一条，删悬赏不回收 */
export interface 修为记录 {
  id: string
  /** 来源悬赏 id；同一目标重复通过时仍留记录，但赏格为 0 */
  悬赏id: string
  标题: string
  赏格: number
  /** 与悬赏单上的赏格依据同一份文本，便于单独审计 */
  依据: string
  时间: number
}

/** 修为档案：全部由台账与悬赏状态算出，不额外维护计数器 */
export interface 修为档案 {
  修为: number
  境界序号: number
  境界名: string
  当前门槛: number
  下一境界名: string | null
  下一门槛: number | null
  /** 距下一境界的进度 0–100；已到顶为 100 */
  进度: number
  /** 还需多少修为到下一境界；已到顶为 0 */
  还差: number
  本周获得: number
  已通过: number
  已驳回: number
  /** 通过率 0–100，按已通过/(已通过+已驳回) 算 */
  通过率: number
  /** 境界阶梯：从炼气到当前最高境界，含门槛与是否已达，供前端画完整修行路线 */
  境界阶梯: Array<{ 名: string; 需: number; 已达: boolean }>
  台账: 修为记录[]
}

export interface 编排事件 {
  type: '运行开始' | '节点开始' | '节点结束' | '运行结束' | '审批请求' | '审批结果' | '悬赏变化'
  运行id?: string
  节点id?: string
  状态?: string
  文字?: string
  /** 审批节点的说明，界面直接展示给人看 */
  审批说明?: string
  悬赏?: 悬赏单
  /** 已完成的节点输出，供界面增量渲染 */
  输出?: string
}

/** 预加载注入的编辑面桥接：window.编排 */
export interface 编排接口 {
  定义: {
    列表(): Promise<编排定义[]>
    保存(定义: Partial<编排定义>): Promise<编排定义[]>
    删除(id: string): Promise<编排定义[]>
    版本(定义id: string): Promise<编排版本[]>
    回滚(版本id: string): Promise<编排定义[]>
  }
  运行: {
    启动(定义id: string, 来源?: string, 输入?: string): Promise<编排运行>
    列表(上限?: number): Promise<编排运行[]>
    停止(运行id: string): Promise<{ ok: boolean; 文字: string }>
    /** 审批图内正在等待的节点；不传理由时使用默认文案 */
    审批(运行id: string, 节点id: string, 通过: boolean, 理由?: string): Promise<{ ok: boolean; 文字: string }>
  }
  /** 画布节点可选的只读工具清单（供节点编辑器下拉） */
  工具清单(): Promise<{ 名称: string; 说明: string }[]>
  悬赏: {
    列表(上限?: number): Promise<悬赏单[]>
    派单(): Promise<悬赏单>
    审批(id: string, 通过: boolean, 理由?: string): Promise<悬赏单[]>
    删除(id: string): Promise<悬赏单[]>
    /** 修为档案：境界、进度、本周获得、通过率与台账 */
    档案(): Promise<修为档案>
    自动派单(): Promise<{ 开启: boolean }>
    切换自动(开启: boolean): Promise<{ 开启: boolean }>
  }
  事件(回调: (事件: 编排事件) => void): () => void
}

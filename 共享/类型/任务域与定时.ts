/** 共享类型 · 任务域与定时（从 共享/类型.ts 拆出，保持原声明顺序） */

export interface 任务模板 {
  id: string
  标题: string
  说明: string
  提示词: string
  标签: string[]
  工具: string[]
}

/** 任务域任务：侧栏「任务域」里的训练悬赏，按计划自动发布 */
export type 任务域任务状态 = '待发布' | '已发布' | '已领取' | '已完成'

export interface 任务域任务 {
  id: string
  标题: string
  说明: string
  提示词: string
  标签: string[]
  难度: '入门' | '进阶' | '高阶'
  /** 这单主要训练哪一类能力，例如 推理 / 工具 / 编排 */
  方向: string
  预计分钟: number
  状态: 任务域任务状态
  计划发布: number
  发布时间: number
  领取时间: number
  会话id: string
  /** 来自情报流水线的任务会带上情报 id，便于回溯来源 */
  来源?: string
  创建时间: number
}

/** 任务域情报：从网络收集、经模型提炼后转成训练任务的素材 */
export type 任务域情报状态 = '新' | '已用' | '忽略'

export interface 任务域情报 {
  id: string
  标题: string
  摘要: string
  来源: string
  链接: string
  标签: string[]
  分数: number
  状态: 任务域情报状态
  采集时间: number
  引用任务数: number
}

export interface 任务域情报概览 {
  列表: 任务域情报[]
  最后采集: number
  最后状态: '成功' | '失败' | '进行中' | ''
  最后说明: string
  采集次数: number
  生成任务数: number
  自动采集: boolean
  需要联网: boolean
}

/** 定时任务：独立后台执行器，到点由一个无窗口进程跑完再退出 */
export type 定时重复 = '一次' | '每天' | '每周' | '每月'

export type 定时能力 = '对话' | '只读工具' | '工作区工具'

export type 定时运行状态 = '未运行' | '运行中' | '成功' | '失败'

/** 定时任务的单次运行记录；用于详情、失败定位与重跑入口 */
export interface 定时运行记录 {
  id: string
  任务id: string
  时间: number
  状态: '成功' | '失败'
  来源: '手动' | '自动'
  耗时毫秒: number
  摘要: string
  会话id: string
}

export interface 定时任务 {
  id: string
  标题: string
  提示词: string
  重复: 定时重复
  /** 每天/每周/每月 的本地时间，HH:mm */
  时间: string
  /** 每周：1=周一 … 7=周日；其它重复忽略 */
  星期: number
  /** 每月：1–31；其它重复忽略 */
  日期: number
  /** 一次：绝对时间戳；其它重复忽略 */
  一次时间: number
  能力: 定时能力
  启用: boolean
  下次运行: number
  上次运行: number
  上次状态: 定时运行状态
  上次结果: string
  会话id: string
  运行次数: number
  失败次数: number
  创建时间: number
}

export interface 定时概览 {
  列表: 定时任务[]
  后台执行器: {
    支持: boolean
    已就绪: boolean
    说明: string
    /** 轻量常驻进程是否在跑；readonly 观测字段，旧调用方可忽略 */
    运行中?: boolean
    进程号?: number
    日志路径?: string
    最后活动?: number
    日志尾部?: string[]
  }
  调度?: 定时调度观测
  任务观测?: {
    总数: number
    启用: number
    到期: number
    最近下次: number
    最近下次标题: string
  }
}

/** 前台定时调度器的内存快照；进程重启后归零，只用于观测，不落库 */
export interface 定时调度观测 {
  已启动: boolean
  运行中: boolean
  扫描次数: number
  最近扫描: number
  下次扫描: number
  最近错误: string
  最近任务: string
  最近结果: string
  最近到期数: number
}

/** 沙箱最近一次命令的摘要；命令文本截断到 300 字 */
export interface 沙箱最近运行 {
  时间: number
  命令: string
  工作目录: string
  退出码: number | null
  超时: boolean
  耗时毫秒: number
  启动失败: string
  输出字节: number
}

/** 沙箱逐步操作日志：每次命令都留一条摘要，不再只保留最后一条 */
export interface 沙箱操作记录 {
  id: string
  时间: number
  命令: string
  工作目录: string
  退出码: number | null
  超时: boolean
  耗时毫秒: number
  启动失败: string
  输出字节: number
  输出摘要: string
}

/** 沙箱运行环境快照：设置项 + 启动器/运行时目录 + 最近一次命令 */
export interface 沙箱可观测 {
  平台: string
  操作系统沙箱: boolean
  命令超时毫秒: number
  最大输出字节: number
  AppContainer: string
  启动器路径: string
  启动器已就绪: boolean
  运行时目录: string
  最近运行: 沙箱最近运行 | null
  最近操作: 沙箱操作记录[]
}

/** 本地语音转写组件的真实安装状态 */
export interface 语音转写状态 {
  二进制已就绪: boolean
  模型已就绪: boolean
  模型档位: 'tiny' | 'base' | 'small' | 'medium' | 'large'
  模型路径: string
  模型字节: number
  运行时: string
  安装中: boolean
  进度: number
  说明: string
}

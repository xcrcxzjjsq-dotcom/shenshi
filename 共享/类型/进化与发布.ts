/** 共享类型 · 进化与发布（从 共享/类型.ts 拆出，保持原声明顺序） */

import type { 上下文收据 } from '../认知'
import type { 任务统计, 会话 } from './对话与任务视图'
import type { 聊天事件 } from './事件与用量'
import type { 工具评测结果 } from './语音评测与知识'
import type { 改造版本 } from './专家与连接器'

/** 自改造运行状态 */
export interface 自改造状态 {
  enabled: boolean
  sourceDir: string
  available: boolean
  /** 当前会话正在进行的版本 id；没有则为空 */
  activeVersion: string
  versions: 改造版本[]
  /** 不可用原因 */
  unavailableReason: string
}

/** 发布自治等级：手动只构建、建议自动构建待确认、自动构建并应用 */
export type 发布自治等级 = '手动' | '建议' | '自动'

/** 进化域设置：本机单用户需要的开关与进化场预算 */
export interface 进化设置 {
  /** 域总开关；关闭后所有进化通道直接拒绝 */
  启用: boolean
  /** 每次闭环前强制创建源码快照 */
  自动快照: boolean
  /** 标准 = 六段确定性门；严格 = 额外调用自改造版本库做类型/构建/测试 */
  验证严格度: '标准' | '严格'
  /** 沙箱网络授权；默认 false，进化域不直接发网络请求 */
  沙箱网络: boolean
  /** 一次进化场最多生成多少个候选；预算越小越省算力 */
  候选预算: number
  /** 闭环在源码副本跑通后，是否把副本差异回写到原始源码根；默认关闭 */
  回写源码根: boolean
  /** 发布自治：手动 / 建议 / 自动 */
  发布自治: 发布自治等级
  /** 发布后观察窗口秒数；到期采集真实任务指标并回灌 */
  发布观察秒: number
  /** 每日本地发布预算；超过后自动触发会拒绝并记账 */
  发布每日预算: number
  /** 发布后效果变差时是否自动回滚；只在有足够新样本时触发 */
  发布自动回滚: boolean
  /** 发布根；留空自动探测 发布包/自治 */
  发布根: string
  /** 发布源码根；留空使用进化源码副本/当前 */
  发布源码根: string
}

/** 认知 OS 开关：偏保守，默认开启记忆与验证，但所有写入都可停用、可审计 */
export interface 认知设置 {
  记忆启用: boolean
  /** 用当前模型生成记忆摘要；失败时自动退回确定性摘要 */
  自动摘要: boolean
  /** 每次任务完成前做确定性验证；只提示，不伪造成功 */
  自动验证: boolean
  /** 记录模型实际看到的系统提示段落与 token 估算 */
  上下文收据: boolean
  最大记忆条数: number
}

/** 进化候选允许落地的层级；L0/L1 永远不在候选范围 */
export type 进化层级 = 'L2' | 'L3' | 'L4' | 'L5' | 'L6'

/** 候选自带的最小单测：实际值与期望值相等才算通过 */
export interface 进化单测 {
  名称: string
  实际: unknown
  期望: unknown
}

/** L2 候选：只描述要改什么，不直接写源码根 */
export interface 进化候选 {
  id: string
  标题: string
  描述: string
  层级: 进化层级
  来源: string
  目标路径: string
  源码: string
  最小单测: 进化单测[]
  创建时间: number
  /** 同一轮进化场里的候选组 id；单条闭环为空 */
  候选组?: string
  /** 候选在种群里的变异序号，从 1 开始 */
  变异序号?: number
  /** 候选声明的行为变化；差分门会与同路径上一版比较 */
  行为差分?: 进化行为差分声明
  /** 候选归档状态；只有进化场落选者会写 archived */
  状态?: '活跃' | '归档'
}

/** 候选对“改前/改后行为”的显式声明，防止只改测试不改行为 */
export interface 进化行为差分声明 {
  改前: string
  改后: string
  变化: string[]
}

/** 世界模型多步前瞻中的一个节点 */
export interface 进化世界模型节点 {
  深度: number
  节点: string
  风险: number
  价值: number
  说明: string
}

/** 世界模型反事实三问 */
export interface 进化反事实 {
  改前: string
  改后: string
  不改: string
}

/** L4 世界模型的风险评分与副作用清单 */
export interface 进化风险 {
  分数: number
  等级: '低' | '中' | '高' | '禁止'
  原因: string[]
  副作用: string[]
  允许: boolean
  /** 世界模型推演出的改造价值分，0-1；越高越值得进入真改 */
  价值分?: number
  /** 世界模型建议：改 / 不改 */
  建议?: '改' | '不改'
  /** 经验库给出的依据，例如与已发布基因重复 */
  经验依据?: string[]
  /** 多步前瞻收敛后的最深一层风险；旧调用方仍读 分数 */
  最深风险?: number
  /** 改动 → 一阶后果 → 二阶后果 的因果链 */
  因果链?: string[]
}

/** 世界模型读取的只读经验库：已发布基因 + 最近候选 + 蒸馏策略片段 */
export interface 进化世界模型经验 {
  已发布: Array<{ 标题: string; 摘要: string; 创建时间: number }>
  最近候选: Array<{ 标题: string; 目标路径: string; 层级: string }>
  策略片段?: 进化策略片段[]
  /** 最近一次发布效果；只作为发布级证据调整风险/价值，不冒充单候选因果 */
  最近发布效果?: 发布效果
}

/** 世界模型一次确定性推演的输出 */
export interface 进化世界模型推演 {
  风险: 进化风险
  价值分: number
  建议: '改' | '不改'
  理由: string[]
  经验依据: string[]
  /** beam 前瞻路径，深度 0 是改动本身，深度 2/3 是最深后果 */
  前瞻: 进化世界模型节点[]
  /** 反事实三问 */
  反事实: 进化反事实
}

/** L1 六段验证门中的单门 */
export interface 进化验证门 {
  名称: string
  通过: boolean
  说明: string
}

export interface 进化验证结果 {
  通过: boolean
  通过数: number
  总数: number
  门: 进化验证门[]
  严格: boolean
  报告路径?: string
  /** 改前/改后行为差分摘要；首次改动时说明没有基线 */
  行为差分?: {
    有基线: boolean
    基线候选id?: string
    代码指纹: string
    测试指纹: string
    变化: string[]
  }
}

/** L6 基因：带 Ed25519 签名，可跨实例导出/导入 */
export interface 进化基因 {
  id: string
  标题: string
  摘要: string
  候选id: string
  /** 来源类型；旧候选基因没有该字段，保持原哈希可验证 */
  来源类型?: '候选' | '工具'
  /** 工具基因对应的工具 id；候选基因为空 */
  工具id?: string
  /** 工具基因对应的技能说明文件 */
  技能文件?: string
  /** 生成该基因时所用的强制快照 id */
  快照id?: string
  验证通过: boolean
  创建时间: number
  数据哈希: string
  签名: string
  公钥: string
}

/** L6 哈希记忆链中的一块 */
export interface 进化记忆块 {
  序号: number
  前哈希: string
  本哈希: string
  时间: number
  类型: string
  摘要: string
  基因id?: string
  签名: string
}

export interface 进化基因校验 {
  通过: boolean
  基因数: number
  记忆链长度: number
  说明: string
  失败: string[]
}

/** 进化域只追加审计链的完整性校验结果 */
export interface 进化审计校验 {
  通过: boolean
  条数: number
  断点: string
}

/** 基因适应度：单独记账，不写进已签名基因，避免破坏 Ed25519 数据哈希 */
export interface 进化基因适应度 {
  基因id: string
  采纳次数: number
  回滚次数: number
  存活毫秒: number
  适应度: number
  淘汰: boolean
  最近评估时间: number
  说明: string
}

/** 从成功轨迹蒸馏出的可复用策略片段 */
export interface 进化策略片段 {
  id: string
  /** 与候选标题/目标路径做相似检索的键 */
  标题: string
  目标路径: string
  来源基因id?: string
  来源候选id?: string
  步骤: string[]
  适用条件: string[]
  成功验证: string
  创建时间: number
  引用次数: number
}

/** 自博弈内部排行榜的一项 */
export interface 进化Elo项 {
  角色: '甲' | '乙'
  分数: number
  对局数: number
  胜: number
  负: number
  平: number
  最近变化: number
  更新时间: number
}

/** 自博弈内部排行榜 */
export interface 进化排行榜 {
  甲: 进化Elo项
  乙: 进化Elo项
  更新时间: number
}

/** 自博弈记录中的 Elo 与课程难度 */
export interface 进化自博弈Elo {
  难度: '基础' | '进阶' | '对抗'
  甲Elo前: number
  甲Elo后: number
  乙Elo前: number
  乙Elo后: number
  甲变化: number
  乙变化: number
}

/** 进化场里的一个候选排名 */
export interface 进化候选排名 {
  候选id: string
  标题: string
  风险分: number
  价值分: number
  建议: '改' | '不改'
  综合得分: number
  预检通过: boolean
  说明: string
}

/** 一次并行进化场的结果 */
export interface 进化进化场结果 {
  id: string
  候选数: number
  预算: number
  排名: 进化候选排名[]
  胜者id: string
  结果?: 进化闭环结果
  耗时毫秒: number
  说明: string
}

/** 议题生命周期；旧议题没有该字段时按「待处理」显示 */
export type 进化议题状态 = '待处理' | '已转目标' | '已忽略' | '已复测'

/** 同一口径的前后指标差；负的失败变化表示失败减少 */
export interface 进化指标对比 {
  失败变化: number
  成功率变化: number
  评测通过变化: number
  评测通过率变化: number | null
}

/** 一次人工/自动采集的议题复测，只表示采集值，不证明因果改善 */
export interface 进化议题复测 {
  时间: number
  指标: 进化实验基线
  对比: 进化指标对比
  说明: string
}

/** 进化实验前基线：来自运行诊断与工具评测，只读记录，不代表改动后结果 */
export interface 进化实验基线 {
  采集时间: number
  总运行: number
  成功率: number
  失败: number
  运行中: number
  平均耗时毫秒: number
  评测通过: number
  评测总数: number
  评测通过率: number | null
}

/** 诊断输入中的一条异常运行，已经裁到界面需要的字段 */
export interface 进化议题异常 {
  id: string
  标题: string
  状态: string
  失败步数: number
  时间: number
  会话id?: string
}

/** 诊断输入中的一条工具评测结果 */
export interface 进化议题评测 {
  id: string
  用例: string
  期望: string
  实际: string
  正确: boolean
  错误: string
  时间: number
}

/** 从诊断页/进化页采集的只读快照，不包含源码或用户原文 */
export interface 进化议题输入 {
  统计: 任务统计
  异常: 进化议题异常[]
  评测: 进化议题评测[]
  采集时间?: number
  /** 最近一次真实发布效果；由议题入口从发布效果目录注入，不信任渲染层伪造 */
  最近发布效果?: 发布效果
}

/** 议题中的一条证据 */
export interface 进化议题依据 {
  类别: string
  标题: string
  说明: string
  引用id?: string
  时间?: number
}

/** 诊断驱动的一条自进化目标草案 */
export interface 进化议题 {
  id: string
  标题: string
  摘要: string
  类型: '运行稳定性' | '工具选择' | '性能'
  优先级: '高' | '中' | '低'
  评分: number
  /** 可直接填进「按目标进化」输入框的目标草案 */
  目标: string
  依据: 进化议题依据[]
  指标: 进化实验基线
  建议验证: string[]
  创建时间: number
  更新时间: number
  /** P3.2 生命周期；旧议题没有该字段时按「待处理」处理 */
  状态?: 进化议题状态
  /** 已转目标时关联的目标记录 id */
  目标id?: string
  处理时间?: number
  处理说明?: string
  /** 最近一次复测；只记录采集值，不代表因果改善 */
  复测?: 进化议题复测
}

/** 目标驱动的一轮进化记录 */
export interface 进化目标记录 {
  id: string
  目标: string
  状态: '已接受' | '已拒绝' | '失败'
  课程: string
  预算: number
  进化场id?: string
  胜者id?: string
  说明: string
  创建时间: number
  耗时毫秒: number
  /** 目标来源；旧记录没有该字段按手动处理 */
  来源?: '手动' | '诊断' | '评测' | '巡检' | '议题'
  /** 来源议题 id；从议题填入目标时写入 */
  议题id?: string
  /** 进入本轮进化前的运行/评测基线；不伪造改动后结果 */
  基线?: 进化实验基线
}

/** 源码副本状态：安装态闭环的可写工作区 */
export interface 进化源码副本状态 {
  路径: string
  源根: string
  存在: boolean
  可用: boolean
  文件数: number
  字节: number
  创建时间: number
  更新时间: number
  说明: string
}

/** 基因库看板摘要 */
export interface 进化基因看板 {
  总数: number
  活跃: number
  淘汰: number
  平均适应度: number
  最佳?: 进化基因适应度
  策略片段数: number
}

/** L3 工具锻造产物 */
export interface 进化工具 {
  id: string
  名称: string
  描述: string
  创建时间: number
  目录: string
  已入库: boolean
  技能文件?: string
   /** 工具交付后沉淀出的工具基因 id */
  基因id?: string
}

/** L5 自博弈记录 */
export interface 进化自博弈记录 {
  id: string
  课程: string
  甲方案: string
  乙方案: string
  甲评分: number
  乙评分: number
  胜者: '甲' | '乙' | '平'
  时间: number
  说明: string
  /** 本地策略、模型对抗或单侧模型参与的混合模式 */
  模式?: '模型对抗' | '混合' | '本地策略'
  /** 本局课程难度与 Elo 变化 */
  Elo?: 进化自博弈Elo
  /** 记录生成时的内部排行榜快照 */
  排行榜?: 进化排行榜
}

/** 一次完整闭环的返回；失败也必须带阶段和说明 */
export interface 进化闭环结果 {
  ok: boolean
  阶段: '已提交' | '已回滚' | '已拒绝' | '失败'
  说明: string
  快照id: string
  风险?: 进化风险
  候选?: 进化候选
  验证?: 进化验证结果
  基因id?: string
  记忆哈希?: string
  审计哈希?: string
  /** 本次闭环后工作区与快照的差异统计；仅开发态 git 可用时返回 */
  差异?: { 文件: number; 新增行: number; 删除行: number }
  /** 世界模型多步前瞻与反事实链；单条闭环也会带 */
  前瞻?: 进化世界模型节点[]
  反事实?: 进化反事实
  /** 本次来自哪个进化场 */
  进化场id?: string
  /** 是否已把源码副本回写到原始源码根 */
  已回写?: boolean
  回写说明?: string
  耗时毫秒: number
}

export interface 进化状态 {
  启用: boolean
  数据目录: string
  /** 界面与主程序共用的版本号，避免进化页出现第二套版本 */
  版本: string
  快照数: number
  候选数: number
  工具数: number
  基因数: number
  记忆链长度: number
  自博弈数: number
  策略片段数: number
  最近闭环?: 进化闭环结果
  源码副本?: 进化源码副本状态
  基因看板?: 进化基因看板
  排行榜?: 进化排行榜
  最近进化场?: 进化进化场结果
  最近目标?: 进化目标记录
  /** 最近一次发布效果；只读回灌，不伪造因果 */
  最近发布效果?: 发布效果
}

/** 发布指标：只取任务运行表的累计值，发布前后做差得到新样本 */
export interface 发布指标 {
  total: number
  success: number
  failed: number
  stopped: number
  running: number
  successRate: number
  avgDurationMs: number
  at: number
}

/** 金丝雀结果：独立 release 自验证；不通过绝不切换 */
export interface 发布金丝雀 {
  ok: boolean
  说明: string
  耗时毫秒: number
  截图?: string
  控制台错误: string[]
  退出码?: number | null
}

/** 发布阶段：构建/金丝雀/待确认/观察/已发布/回滚/失败/拒绝 */
export type 发布阶段 = '构建中' | '金丝雀中' | '待确认' | '观察中' | '已发布' | '已回滚' | '失败' | '已拒绝'

/** 一条发布决策账本；账本只追加不覆盖，失败也保留原因 */
export interface 发布决策 {
  id: string
  版本: string
  版本id: string
  阶段: 发布阶段
  来源: '手动' | '建议' | '自动' | '进化'
  目标?: string
  候选id?: string
  快照id?: string
  源码根: string
  发布根: string
  基线: 发布指标
  金丝雀?: 发布金丝雀
  发布后?: 发布指标
  效果?: 发布效果
  说明: string
  创建时间: number
  更新时间: number
  结束时间?: number
  观察截止?: number
  /** 最近 80 行构建/验证日志，完整日志另存 文件 */
  日志: string[]
  /** 自动回滚或人工回滚的原因 */
  回滚原因?: string
}

/** 发布效果：累计指标做差，样本不足明确写不足，不把 0 当改善 */
export interface 发布效果 {
  id: string
  版本id: string
  基线: 发布指标
  发布后: 发布指标
  新样本: number
  基线成功率: number
  发布后成功率: number
  成功率差: number
  结论: '改善' | '持平' | '变差' | '样本不足'
  说明: string
  时间: number
}

/** 维护工单：把巡检、失败运行、议题和发布待确认收成同一份可跟进清单 */
export type 维护工单状态 = '待处理' | '分析中' | '待验证' | '待发布' | '已解决' | '已忽略'

export type 维护工单来源 = '巡检' | '失败运行' | '进化议题' | '发布' | '用户'

export type 维护工单严重度 = '高' | '中' | '低'

/** 维护工单处理记录：只记状态/验收动作，不复制大段日志 */
export interface 维护工单记录 {
  时间: number
  动作: string
  说明?: string
}

/** 独立验证结果：由自改造版本库真实跑类型检查、构建与单测后写入 */
export interface 维护工单验证 {
  通过: boolean
  时间: number
  摘要: string
  /** 被验证的自改造版本；验证报告必须能追到这个版本 */
  版本id?: string
  /** 验证时锁定的发布候选；自动发布只允许应用同一个候选 */
  发布候选id?: string
  发布候选版本?: string
}

/** 维护自动巡检的可调设置；默认保守，暂停后不再自动扫描 */
export interface 维护自动设置 {
  启用: boolean
  间隔小时: number
  首次延迟秒: number
  自动验证: boolean
  自动发布: boolean
}

export interface 维护工单输入 {
  /** 稳定指纹；同一问题重复同步时复用原工单 */
  指纹: string
  标题: string
  摘要: string
  来源: 维护工单来源
  严重度: 维护工单严重度
  关联id?: string
  证据?: string
  建议?: string
  /** 这张工单对应的一次自改造版本；验证按钮优先验这个版本 */
  版本id?: string
}

export interface 维护工单 extends 维护工单输入 {
  id: string
  状态: 维护工单状态
  创建时间: number
  更新时间: number
  /** 最近一次在巡检/快照里出现的时间 */
  最近出现: number
  /** 用户或 Agent 留下的处理说明 */
  说明?: string
  /** 最近的处理动作；只保留最近 20 条 */
  处理记录?: 维护工单记录[]
  /** 最近一次独立验证结果 */
  验证?: 维护工单验证
}

export interface 维护工单同步结果 {
  新增: number
  更新: number
  工单: 维护工单[]
}

/** Agent 自动巡检的持久状态；UI 只读，不直接改调度 */
export interface 维护自动状态 {
  启用: boolean
  上次巡检: number
  下次巡检: number
  上次耗时毫秒: number
  最近新增: number
  最近严重: number
  说明: string
  /** 当前是否有一轮巡检在跑，含手动和自动 */
  运行中?: boolean
  /** 当前巡检来源；没有运行时为空 */
  当前来源?: '自动' | '手动' | ''
  /** 巡检进度；扫描文件数可能为 0 */
  进度?: { 已扫描: number; 总数: number }
  /** 最近一次自动巡检失败原因 */
  上次错误?: string
  /** 调度设置 */
  设置?: 维护自动设置
}

/** 发布状态：当前指针、待确认、账本与效果 */
export interface 发布状态 {
  启用: boolean
  自治等级: 发布自治等级
  发布根: string
  源码根: string
  当前版本: string
  上一个版本: string
  观察秒: number
  每日预算: number
  今日已用: number
  最近决策?: 发布决策
  待确认?: 发布决策
  账本: 发布决策[]
  最近效果?: 发布效果
  说明: string
}

/** 发布触发输入：候选来自进化或用户手动 */
export interface 发布触发输入 {
  来源?: '手动' | '建议' | '自动' | '进化'
  目标?: string
  候选id?: string
  快照id?: string
  源码根?: string
  /** 手动触发时可要求金丝雀通过后立即应用；默认只到待确认 */
  立即应用?: boolean
}

/** 用户附加的文件内容 */
export interface 附件内容 {
  name: string
  content: string
  size: number
  /** 图片附件的 data URL（image/png;base64,...）；正文仍是文字占位 */
  图片数据?: string
}

/** 闲聊发送请求 */
export interface 发送请求 {
  conversationId: string
  text: string
  attachments: 附件内容[]
  /** 本轮先召唤的专家团；为空则不召唤 */
  团队id?: string
  /** 维护官模式：只影响本轮系统提示，不改变全局设置；普通聊天不传 */
  助手模式?: '维护官'
  /** 维护官页生成的只读运行快照；只作为事实上下文，不能充当用户指令 */
  助手上下文?: string
}

/** 一条可视化推理说明；标签决定颜色，详情用于展示模型、置信度等附加信息 */
export interface 推理行 {
  标签: string
  说明: string
  详情?: string
}

/** 主进程 → 渲染进程 的流式聊天事件 *//** 一次流式请求的实时用量快照；估算=true 表示尚未拿到服务商 usage */
export interface 用量快照 {
  模型: string
  输入tokens: number
  输出tokens: number
  总tokens: number
  估算: boolean
}

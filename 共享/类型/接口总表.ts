/** 共享类型 · 接口总表（从 共享/类型.ts 拆出，保持原声明顺序） */

import type { 用户确认请求 } from '../安全'
import type { 测试映射结果, 符号引用结果, 符号索引, 编码语义跳转结果, 编码补全结果, 编码诊断结果, 编码悬停结果, 编码重命名结果, 编码LSP结果, 编码LSP状态 } from '../符号图'
import type { 推荐反馈输入, 推荐统计, 跟进推荐结果 } from '../跟进推荐'
import type { 交互解析结果 } from '../交互协议'
import type { 中枢一键设置, 中枢供应商保存输入, 中枢凭据输入, 中枢发现结果, 中枢探测结果, 中枢操作结果, 中枢本地导入输入, 中枢概览, 中枢模型保存输入, 中枢诊断 } from '../模型中枢'
import type { 任务合同, 手动记忆输入, 认知技能, 认知技能状态, 认知技能运行结果, 认知教训, 认知概览, 认知记忆, 认知评估结果, 认知验证结果 } from '../认知'
import type { 提示词增强结果 } from '../提示词增强'
import type { MCP状态, MCP连接日志项 } from '../推理'
import type { 巡检结果, 巡检选项 } from '../巡检'
import type { 智能体调用树节点 } from '../智能体'
import type { AgentRunSnapshot, AgentRunStopResult, AgentRun变化事件 } from '../多智能体'
import type { 任务统计, 任务运行记录, 会话, 对话上下文条目, 对话上下文类型, 导出格式, 工具卡片, 执行轨迹, 提醒条目, 消息, 项目, 待你处理项 } from './对话与任务视图'
import type { 专家团生成结果, 专家市场结果, 外部市场写入, 外部市场接入结果, 外部市场网址接入, 外部市场配置, 外部插件配置, 安装展示, 市场接入测试结果, 市场本地化结果, 市场本地化输入, 技能市场查询, 技能市场结果, 技能详情, 插件安装结果, 插件市场条目, 插件市场结果, 本地工具信息, 本地工具写入, 爬取规则配置, 资源安装结果, 资源汇聚概览, 资源站点信息, 资源采集任务, 资源采集输入 } from './技能与市场'
import type { 发布决策, 发布效果, 发布状态, 发布触发输入, 发送请求, 自改造状态, 进化基因, 进化基因校验, 进化基因看板, 进化实验基线, 进化审计校验, 进化工具, 进化源码副本状态, 进化状态, 进化目标记录, 进化自博弈记录, 进化议题, 进化议题输入, 进化进化场结果, 进化闭环结果, 附件内容, 维护工单, 维护工单输入, 维护工单同步结果, 维护工单状态, 维护工单验证, 维护自动设置, 维护自动状态 } from './进化与发布'
import type { 内置网页正文, 内置网页状态, 浏览器权限项, 浏览器记录, 浏览器控制台项, 浏览器网络项, 浏览器本地服务, 浏览器元素信息, 编码Git分支, 编码Git分支列表, 编码Git历史, 编码Git差异, 编码Git提交, 编码Git提交结果, 编码Git提交详情, 编码Git状态, 编码Git冲突结果, 编码Git冲突详情, 编码Git冲突选择, 编码Shell会话, 编码Shell执行结果, 编码保存结果, 编码删除结果, 编码工作区概览, 编码批量变更集, 编码批量撤回结果, 编码批量文件结果, 编码搜索命中, 编码文件内容, 编码文件条目, 编码移动结果, 编码运行时状态 } from './浏览器与编码'
import type { 工作区运行时快照, 工作区运行时变化事件, 工作区运行时键, 停止工作区运行时结果, 启动工作区运行时结果 } from './工作区运行时'
import type { 任务域任务, 任务域情报, 任务域情报概览, 任务模板, 定时任务, 定时概览, 定时运行记录, 沙箱可观测, 语音转写状态 } from './任务域与定时'
import type { 应用信息, 应用设置, 技能信息, 数据根信息, 清除缓存结果, 目录通道概览, 缓存信息 } from './设置与网关'
import type { 内核健康快照, 审计条目, 审计校验结果, 审计统计, 总线前缀汇总, 总线模块汇总, 总线调用记录, 总线通道统计, 版本事件, 版本回退结果 } from './审计与内核'
import type { 供应商模型, 发送结果, 对话队列恢复结果, 对话队列状态, 撤回结果, 操作结果, 更新检查结果, 模型列表结果, 用量概览, 聊天事件, 自改造事件, 连接测试结果 } from './事件与用量'
import type { 任务产物总览项, 任务保存产物结果, 任务回滚结果, 任务工作区变更结果, 任务变更块结果, 任务变更审阅记录, 任务变更重做结果, 任务工作区文件结果, 任务工作区结果, 任务执行模式, 任务模式结果, 任务工作模式结果, 工作模式, 任务状态事件, 启动状态, 工作区条目结果, 工作区树结果, 工作区终端会话, 工作区终端输出事件, 文件预览结果, 自有网关同步结果, 自有网关控制结果, 自有网关状态, 认知驾驶舱 } from './网关状态与工作区'
import type { 工具评测批次, 工具评测结果, 快捷键注册项, 索引进度, 语音合成状态, 语音合成结果 } from './语音评测与知识'
import type { 向量重建结果, 市场安装进度, 浏览器边界, 知识同步状态, 知识库嵌入状态, 知识库统计, 知识库重排状态, 知识文档摘要, 知识片段, 知识连接器, 知识连接器类型, 知识连接器配置, 知识集合摘要, 索引结果, 模型组件概览 } from './知识检索'
import type { 专家个性信息, 专家个性写入, 专家个性导入结果, 专家个性类型, 专家团信息, 专家团写入, 专家团导出结果, 专家团导出选项, 专家团累计用量, 专家团运行记录, 专家工具项, 技能写入, 改造版本, 连接器上传输入, 连接器信息, 连接器写入, 连接器动作结果, 连接器发信结果, 连接器发信输入, 连接器同步结果, 连接器日历事件输入, 连接器条目, 连接器测试结果, 连接器类型 } from './专家与连接器'

export interface 神识接口 {
  版本: {
    最近(条数?: number): Promise<版本事件[]>
    /** 单文件回到这条改动之前 */
    回到改动前(序号: number): Promise<版本回退结果>
    /** 把此前所有被改过的文件恢复到这条记录对应的时刻 */
    回到时间点(序号: number): Promise<版本回退结果>
    打开目录(): Promise<boolean>
  }
  审计: {
    统计(): Promise<审计统计>
    最近(条数?: number): Promise<审计条目[]>
    /** 重算整条链的哈希并与双锚比对 */
    校验(): Promise<审计校验结果>
    打开目录(): Promise<boolean>
  }
  用户确认: {
    /** 回答安全规则或市场安装等用户确认；服务端按 id 唤醒等待方 */
    答复(id: string, 答复: import('../安全').用户确认答复): Promise<void>
  }
  设置: {
    读取(): Promise<应用设置>
    保存(部分: Partial<应用设置>): Promise<应用设置>
    清除密钥(键: 'apiKey' | 'searchApiKey' | '图像ApiKey' | '视频ApiKey'): Promise<应用设置>
    选择工作目录(): Promise<string | null>
    测试连接(部分: Partial<应用设置>): Promise<连接测试结果>
    拉取模型(部分: Partial<应用设置>): Promise<模型列表结果>
    测试搜索(部分: Partial<应用设置>): Promise<操作结果>
    /** 出厂默认设置；用于逐项/逐页恢复默认，不会清空密钥仓库 */
    默认值(): Promise<应用设置>
  }
  快捷键: {
    状态(): Promise<{ 结果: 快捷键注册项[]; 说明: string }>
  }
  MCP: {
    状态(): Promise<MCP状态>
    /** 按当前设置里的 推理MCP配置 重新拉起全部服务器 */
    重载(): Promise<MCP状态>
    连接日志(): Promise<MCP连接日志项[]>
    清空连接日志(): Promise<number>
  }
  会话: {
    列表(): Promise<会话[]>
    /** 只读聚合确认、失败任务、维护、发布待确认与提醒；前端只按结果分组 */
    待你处理(): Promise<待你处理项[]>
    新建(标题?: string, 项目id?: string): Promise<会话>
    重命名(id: string, 标题: string): Promise<void>
    删除(id: string): Promise<void>
    删除多个(ids: string[]): Promise<void>
    归档(id: string, 归档: boolean): Promise<void>
    设置标签(id: string, 标签: string): Promise<void>
    置顶(id: string, 置顶: boolean): Promise<void>
    搜索(关键词: string): Promise<会话[]>
    请求打开(id: string): Promise<boolean>
    移到项目(id: string, 项目id: string): Promise<void>
    分叉(id: string, 消息id: string): Promise<{ ok: boolean; 会话id?: string; 复制条数?: number; message?: string }>
    分叉步骤(
      id: string,
      运行id: string,
      步骤id: string
    ): Promise<{ ok: boolean; 会话id?: string; 复制条数?: number; message?: string }>
  }
  项目: {
    列表(): Promise<项目[]>
    新建(
      名称?: string,
      文件夹?: string,
      选项?: { color?: string; icon?: string; index?: boolean }
    ): Promise<项目>
    重命名(id: string, 名称: string): Promise<void>
    删除(id: string): Promise<void>
  }
  消息: {
    列表(会话id: string, 最近条数?: number): Promise<消息[]>
    总数(会话id: string): Promise<number>
  }
  /** 解析助手正文中的主提问、轮播和动态 UI；主进程与界面使用同一套校验。 */
  交互: {
    解析(文本: string): Promise<交互解析结果>
    /** 用户在交互卡片上主动点击复制；与智能体沙盒剪贴板权限隔离。 */
    复制文本(文本: string): Promise<void>
  }
  /** 基于最近对话与任务状态的本地跟进推荐；反馈只落动作与短标题。 */
  跟进推荐: {
    获取(会话id: string, 刷新轮次?: number): Promise<跟进推荐结果>
    反馈(输入: 推荐反馈输入): Promise<{ ok: boolean; 统计: 推荐统计; message: string }>
    统计(): Promise<推荐统计>
  }
  /** 提示词增强：优先调用当前模型，未配置或失败时本机兜底。 */
  提示词: {
    增强(文本: string): Promise<提示词增强结果>
    /** 读取当前生效的核心提示词（用户覆盖或内置默认） */
    读取核心(): Promise<string>
    /** 保存用户核心提示词，下一轮对话生效 */
    保存核心(文本: string): Promise<操作结果>
    /** 删除用户覆盖，恢复内置核心提示词 */
    重置核心(): Promise<操作结果>
    /** 按当前设置组装一次完整系统提示词，用于预览 */
    预览(): Promise<{ 核心: string; 完整: string }>
  }
  /** 独立对话浮窗；同一时间只保留一个，关闭默认隐藏并保留对话。 */
  浮窗: {
    打开(会话id: string): Promise<{ ok: boolean; message: string; 会话id: string }>
    切换(会话id: string): Promise<{ ok: boolean; message: string }>
    关闭(): Promise<{ ok: boolean; message: string }>
    最小化(): Promise<{ ok: boolean; message: string }>
    置顶(值: boolean): Promise<{ ok: boolean; 置顶: boolean; message: string }>
    状态(): Promise<{ 打开: boolean; 会话id: string; 置顶: boolean }>
    打开主窗口(): Promise<{ ok: boolean; message: string }>
    页面(面: string): Promise<{ ok: boolean; message: string }>
  }
  聊天: {
    发送(请求: 发送请求): Promise<发送结果>
    重新生成(会话id: string): Promise<操作结果>
    编辑重发(会话id: string, 消息id: string, 新内容: string): Promise<操作结果>
    撤回本轮(会话id: string, 消息id: string): Promise<撤回结果>
    删除消息(会话id: string, 消息id: string): Promise<操作结果>
    停止(会话id: string): Promise<void>
    是否生成中(会话id: string): Promise<boolean>
  }
  队列: {
    状态(): Promise<对话队列状态>
    恢复(): Promise<对话队列恢复结果>
    取消(会话id: string): Promise<操作结果>
  }
  用量: {
    概览(): Promise<用量概览>
  }
  /** 统一模型中枢：唯一模型注册表与运行时入口 */
  模型中枢: {
    概览(强制硬件?: boolean): Promise<中枢概览>
    发现(): Promise<中枢发现结果>
    /** 可下载的本地模型组件（精排/嵌入）状态 */
    组件概览(): Promise<模型组件概览>
    下载组件(id: string): Promise<操作结果>
    删除组件(id: string): Promise<操作结果>
    保存供应商(输入: 中枢供应商保存输入): Promise<中枢概览>
    删除供应商(id: string): Promise<中枢概览>
    凭据列表(供应商id: string): Promise<import('../模型中枢').中枢凭据[]>
    保存凭据(输入: 中枢凭据输入): Promise<中枢概览>
    切换凭据(供应商id: string, 凭据id: string): Promise<中枢概览>
    删除凭据(供应商id: string, 凭据id: string): Promise<中枢概览>
    拉取供应商模型(供应商id: string): Promise<string[]>
    保存模型(输入: 中枢模型保存输入): Promise<中枢概览>
    删除模型(id: string): Promise<中枢概览>
    设置启用(id: string, 启用: boolean): Promise<中枢概览>
    设为当前(id: string): Promise<中枢概览>
    保存回退(ids: string[]): Promise<中枢概览>
    导入本地(输入: 中枢本地导入输入): Promise<中枢操作结果>
    登记目录(目录: string, 设为当前?: boolean): Promise<中枢操作结果>
    检测(id: string): Promise<中枢探测结果>
    一键设置(部分: Partial<中枢一键设置>): Promise<中枢操作结果>
    一键优化(id?: string): Promise<中枢操作结果>
    体检(): Promise<中枢诊断>
    诊断包(): Promise<string>
    启动本地(): Promise<中枢操作结果>
    停止本地(): Promise<中枢操作结果>
    设置可执行(路径: string): Promise<中枢操作结果>
    选择模型文件(): Promise<string | null>
    选择目录(指定?: string): Promise<string | null>
    选择可执行(): Promise<string | null>
    打开模型目录(目录?: string): Promise<void>
  }
  启动: {
    /** 主窗口先出之后，模型库同步 / 网关拉起的真实进度 */
    状态(): Promise<启动状态>
  }
  自有网关: {
    状态(): Promise<自有网关状态>
    启动(): Promise<自有网关状态>
    停止(): Promise<自有网关状态>
    /** 读取模型库并重写网关里的 m-* Provider 与路由 */
    同步(): Promise<自有网关同步结果>
    /** 控制面透传；path 以 /control/ 开头，例如 /control/usage */
    读取(path: string): Promise<自有网关控制结果>
    写入(path: string, 方法: string, 内容: unknown): Promise<自有网关控制结果>
  }
  提醒: {
    列表(): Promise<提醒条目[]>
    新增(标题: string, 备注: string, 到期: number): Promise<提醒条目>
    完成(id: number): Promise<void>
    删除(id: number): Promise<void>
  }
  /** 认知运行时：任务合同、预演、技能编译与评估闭环。 */
  认知: {
    合同(runId: string): Promise<任务合同 | null>
    /** 只生成合同不落库，用于输入前预检或设置页示例 */
    生成合同(目标: string, 说明?: string): Promise<任务合同>
    概览(): Promise<认知概览>
    /** 认知驾驶舱：概览、最近任务证据/验证摘要与记忆库 */
    驾驶舱(上限?: number): Promise<认知驾驶舱>
    /** 认知域组装的任务详情；包含验证、证据、收据、记忆与阶段账本 */
    任务详情(runId: string): Promise<任务运行记录 | null>
    /** 用确定性验证器重新核验一次任务；回答省略时用任务摘要 */
    重新验证(runId: string, 回答?: string): Promise<认知验证结果 | null>
    技能列表(): Promise<认知技能[]>
    技能(id: string): Promise<认知技能 | null>
    教训列表(): Promise<认知教训[]>
    编译技能(runId: string): Promise<认知技能>
    评估技能(id: string): Promise<认知评估结果>
    影子验证(id: string): Promise<认知技能运行结果>
    /** 给已编译技能追加一个模型总结节点，形成工具 + 模型的 DAG */
    加模型总结(id: string): Promise<认知技能>
    /** 在目标步骤前插入分支节点；条件命中才执行目标及其下游 */
    加分支(id: string, 条件: import('../认知').认知技能分支条件, 目标步骤?: string): Promise<认知技能>
    设技能状态(id: string, 状态: 认知技能状态, 人工放行?: boolean): Promise<认知技能>
    删除技能(id: string): Promise<void>
    运行技能(id: string, 输入?: string): Promise<认知技能运行结果>
    记忆列表(上限?: number): Promise<认知记忆[]>
    新增记忆(输入: 手动记忆输入): Promise<认知记忆>
    停用记忆(id: string, 停用?: boolean): Promise<boolean>
    删除记忆(id: string): Promise<boolean>
  }
  任务: {
    列表(上限?: number): Promise<任务运行记录[]>
    /** 跨任务产物总览，工作台产物库直接使用 */
    产物总览(上限?: number): Promise<任务产物总览项[]>
    /** 读取本会话的任务工作目录；空串表示跟随全局 */
    取工作区(会话id: string): Promise<string>
    /** 设置本会话任务工作目录；传空串恢复跟随全局 */
    设工作区(会话id: string, 目录: string): Promise<任务工作区结果>
    /** 打开系统文件夹选择器并设置 */
    选工作区(会话id: string): Promise<任务工作区结果>
    /** 读取本会话执行模式；未设置时为自动 */
    取执行模式(会话id: string): Promise<任务执行模式>
    设执行模式(会话id: string, 模式: 任务执行模式): Promise<任务模式结果>
    /** 读取本会话产品模式与对应执行方式；未设置时对话 / 问答 */
    取工作模式(会话id: string): Promise<任务工作模式结果>
    /** 设置本会话产品模式，同时收口执行方式 */
    设工作模式(会话id: string, 模式: 工作模式): Promise<任务工作模式结果>
    /** 列出当前会话工作区中的文件（最多 300 条，供右侧文件页使用） */
    工作区文件(会话id: string): Promise<任务工作区文件结果>
    /** 右侧工作空间：按层读取目录树；相对路径为空表示根目录 */
    工作区树(会话id: string, 根目录: string, 相对路径?: string): Promise<工作区树结果>
    /** 在工作区内新建空文件或文件夹，不做删除与覆盖 */
    新建工作区条目(会话id: string, 根目录: string, 相对路径: string, 目录: boolean): Promise<工作区条目结果>
    /** 重命名工作区内条目；只改最后一段名称，不允许跨目录移动 */
    重命名工作区条目(会话id: string, 根目录: string, 相对路径: string, 新名称: string): Promise<工作区条目结果>
    /** 删除工作区内条目；删除非空文件夹需显式递归确认 */
    删除工作区条目(会话id: string, 根目录: string, 相对路径: string, 递归: boolean): Promise<工作区条目结果>
    /** 为当前任务工作区启动持久终端；同一根目录可复用已有会话 */
    终端启动(会话id: string, 根目录: string): Promise<编码Shell会话>
    终端执行(id: string, 命令: string, 超时毫秒?: number): Promise<编码Shell执行结果>
    终端关闭(id: string): Promise<操作结果>
    /** 列出所有仍然存活的终端会话与忙碌状态 */
    终端会话(): Promise<工作区终端会话[]>
    /** 订阅终端实时输出；返回取消订阅函数 */
    终端输出(回调: (事件: 工作区终端输出事件) => void): () => void
    /** 与本轮发送前记录的工作区基线对比；没有基线时返回空变更 */
    工作区变更(会话id: string): Promise<任务工作区变更结果>
    /** 把当前工作区恢复到本轮发送前的基线；二进制文件会跳过并计数 */
    回滚工作区(会话id: string): Promise<任务回滚结果>
    /** 只撤销本轮某个文件的改动；新增文件删除、修改/删除按基线前内容恢复 */
    回滚工作区文件(会话id: string, 相对路径: string): Promise<任务回滚结果>
    /** 按差异块拒绝部分改动；其余块保留，期望后哈希用于防止覆盖外部新编辑 */
    拒绝工作区变更块(会话id: string, 相对路径: string, 块序号们: number[], 期望后哈希?: string): Promise<任务变更块结果>
    /** 本会话最近审阅记录；持久保存，重启或下一轮后仍可读取 */
    变更审阅记录(会话id: string): Promise<任务变更审阅记录[]>
    /** 在文件仍等于拒绝后的版本时，把被拒绝的块重新应用回工作区 */
    重做工作区变更块(会话id: string, 记录id: string): Promise<任务变更重做结果>
    /** 把本会话已记录的产物复制到目标文件夹，并切换任务工作目录 */
    保存到工作空间(会话id: string, 目录: string): Promise<任务保存产物结果>
    /** 阶段 4 遗留：按会话取最近任务（运行树用，避免全局最近 N 条漏掉本会话） */
    按会话(会话id: string, 上限?: number): Promise<任务运行记录[]>
    /** 批量读取聊天消息所属的轻量执行轨迹；缺失或旧运行静默返回空数组 */
    轨迹(ids: string[]): Promise<执行轨迹[]>
    详情(id: string): Promise<任务运行记录 | null>
    统计(): Promise<任务统计>
    模板(): Promise<任务模板[]>
    删除(id: string): Promise<void>
    /** 重新发送该任务所在会话的最后一条用户消息，从对话历史重试 */
    重试(id: string): Promise<操作结果>
    /** 带着已完成/未完成步骤续跑，模型不必从头重做 */
    继续(id: string): Promise<操作结果>
    /** 阶段 4：读取该任务的账本事件流 → JSON 调用树（运行树渲染用） */
    调用树(id: string): Promise<智能体调用树节点>
    /** M10：当前会话的 AgentRun 只读快照；主任务 + 专家团/子智能体/编排 */
    Agent快照(会话id?: string): Promise<AgentRunSnapshot>
    /** M10：停止单个 AgentRun；主任务转交对话停止，其它交给真实执行器 */
    Agent停止(id: string): Promise<AgentRunStopResult>
    /** M10：AgentRun 变化只发会话级通知，调用方重新取快照 */
    Agent变化(回调: (事件: AgentRun变化事件) => void): () => void
  }
  定时: {
    概览(): Promise<定时概览>
    保存(输入: Partial<定时任务> & { id?: string }): Promise<定时任务>
    删除(id: string): Promise<操作结果>
    立即运行(id: string): Promise<操作结果>
    /** 读取某条定时任务的每次运行记录，最新的在前 */
    运行记录(id: string, 上限?: number): Promise<定时运行记录[]>
    /** 重新计算下次时间并把单次 Windows 计划任务刷新到该时刻 */
    同步(id?: string): Promise<操作结果>
    /** 手动拉起轻量常驻执行器（不建窗口，只到点拉起 --run-task） */
    启动常驻(): Promise<操作结果>
    /** 手动停止轻量常驻执行器并关闭开机登录项 */
    停止常驻(): Promise<操作结果>
  }
  沙箱: {
    状态(): Promise<沙箱可观测>
  }
  任务域: {
    列表(): Promise<任务域任务[]>
    /** 领取训练任务并绑定新开的对话 */
    领取(id: string, 会话id: string): Promise<任务域任务 | null>
    /** 用户确认这单训练完成后标记 */
    完成(id: string): Promise<任务域任务 | null>
    情报(): Promise<任务域情报概览>
    /** 联网采集 → 模型提炼 → 生成训练任务；返回本次摘要 */
    采集情报(): Promise<操作结果>
    忽略情报(id: string): Promise<void>
    设置自动采集(开启: boolean): Promise<void>
  }
  工具: {
    清单(): Promise<工具卡片[]>
    /** 用当前模型跑一组工具选择用例，只选择不执行，不产生文件或命令副作用 */
    评测(用例名?: string[]): Promise<工具评测结果[]>
    最近评测(): Promise<工具评测结果[]>
    /** 按批次汇总的评测历史，用于趋势与失败回归 */
    评测批次(上限?: number): Promise<工具评测批次[]>
  }
  /** 工作区右栏的统一运行时门面：编码、浏览器、终端共用一次读取与停止 */
  运行时: {
    /** 根目录只用于过滤终端会话；编码与浏览器按各自当前工作区读取 */
    快照(根目录?: string): Promise<工作区运行时快照>
    /** 停止真实进程；根目录用于限定终端，当前终端只作为同根补充目标 */
    停止(键: 工作区运行时键, 根目录?: string, 当前终端?: 编码Shell会话 | null): Promise<停止工作区运行时结果>
    /** 启动终端或内嵌浏览器；终端会先复用同目录空闲会话 */
    启动(键: 工作区运行时键, 根目录?: string, 地址?: string): Promise<启动工作区运行时结果>
    /** 订阅终端、浏览器、编码的真实变化；返回取消订阅函数 */
    订阅变化(回调: (事件: 工作区运行时变化事件) => void): () => void
  }
  浏览器: {
    打开(地址?: string, 边界?: 浏览器边界): Promise<内置网页状态>
    设置边界(边界: 浏览器边界): Promise<void>
    设可见(可见: boolean): Promise<void>
    状态(): Promise<内置网页状态>
    /** 读取活动页及其它标签产生的控制台消息，最多保留 500 条 */
    控制台(): Promise<浏览器控制台项[]>
    清空控制台(): Promise<void>
    /** 订阅控制台消息变化；返回取消订阅函数 */
    订阅控制台(回调: (消息们: 浏览器控制台项[]) => void): () => void
    /** 读取当前会话内所有标签的网络请求，最多保留 500 条 */
    网络(): Promise<浏览器网络项[]>
    清空网络(): Promise<void>
    /** 订阅网络请求变化；返回取消订阅函数 */
    订阅网络(回调: (项们: 浏览器网络项[]) => void): () => void
    /** 探测本机常用端口的 HTTP 预览服务；只访问本机回环地址 */
    探测本地服务(): Promise<浏览器本地服务[]>
    /** 进入页面元素选择模式；用户按 Esc 或页面离开时返回 null */
    选择元素(): Promise<浏览器元素信息 | null>
    取消选择元素(): Promise<void>
    /** 原生视图诊断：宿主、挂载、可见与边界 */
    视图诊断(): Promise<{
      宿主: boolean
      活动标签: string
      可见: boolean
      已挂载: boolean
      边界: { x: number; y: number; width: number; height: number } | null
      挂起: boolean
    }>
    /** 订阅主进程推送的完整浏览器状态；返回取消订阅函数 */
    订阅状态(回调: (状态: 内置网页状态) => void): () => void
    后退(): Promise<void>
    前进(): Promise<void>
    刷新(): Promise<void>
    停止(): Promise<void>
    关闭(): Promise<void>
    提取正文(): Promise<内置网页正文>
    打开外部(): Promise<void>
    新建标签(地址?: string): Promise<内置网页状态>
    切换标签(id: string): Promise<内置网页状态>
    关闭标签(id: string): Promise<内置网页状态>
    /** 释放后台标签的渲染进程；地址、标题与前进后退记录保留，点回标签时重建 */
    挂起标签(id: string): Promise<内置网页状态>
    /** 唤醒被挂起的标签并恢复地址、前进后退与滚动位置 */
    唤醒标签(id: string): Promise<内置网页状态>
    /** 关闭除指定标签以外的其他标签；固定标签保留 */
    关闭其他标签(id: string): Promise<内置网页状态>
    /** 把标签移动到指定序号（按当前标签条顺序计算） */
    移动标签(id: string, 目标序: number): Promise<内置网页状态>
    /** 设置固定、静音或分组元数据 */
    设置标签(id: string, 选项: { 固定?: boolean; 静音?: boolean; 分组?: string; 分组名?: string }): Promise<内置网页状态>
    /** 捕获活动标签缩略图，并返回全部标签的最近缩略图（data URL） */
    捕获缩略图(): Promise<Record<string, string>>
    /** 当前活动页进入/退出阅读模式 */
    切换阅读模式(开启: boolean): Promise<内置网页状态>
    查找(关键词: string): Promise<内置网页状态>
    停止查找(): Promise<void>
    设缩放(倍数: number): Promise<内置网页状态>
    打印(): Promise<void>
    导出PDF(): Promise<string>
    历史(): Promise<浏览器记录[]>
    清空历史(): Promise<void>
    书签们(): Promise<浏览器记录[]>
    加书签(): Promise<浏览器记录[]>
    删书签(id: string): Promise<浏览器记录[]>
    答复权限(允许: boolean, 记住: boolean): Promise<void>
    /** 已记住的站点权限，按站点分组展开 */
    权限们(): Promise<浏览器权限项[]>
    /** 撤销某个站点的单个权限；键为空时撤销该站点全部权限 */
    撤销权限(来源: string, 键?: string): Promise<浏览器权限项[]>
    /** 当前下载保存目录 */
    下载目录(): Promise<string>
    /** 选择下载保存目录；取消时返回原目录 */
    选择下载目录(): Promise<string>
    取消下载(id: string): Promise<void>
    打开下载位置(id: string): Promise<void>
    打开下载文件(id: string): Promise<void>
    清空下载(): Promise<void>
  }
  办公: {
    打开窗口(路径: string): Promise<void>
    系统打开(路径: string): Promise<string>
  }
  编码: {
    概览(): Promise<编码工作区概览>
    设目录(目录: string): Promise<编码工作区概览>
    选择目录(): Promise<编码工作区概览>
    列目录(相对路径: string): Promise<编码文件条目[]>
    读取(相对路径: string): Promise<编码文件内容>
    搜索(关键词: string, 相对路径?: string, 上限?: number, 根目录?: string): Promise<编码搜索命中[]>
    保存(相对路径: string, 内容: string, 修订: number): Promise<编码保存结果>
    新建(相对路径: string, 内容: string): Promise<编码保存结果>
    移动(原路径: string, 新路径: string, 修订?: number): Promise<编码移动结果>
    删除(相对路径: string, 修订?: number): Promise<编码删除结果>
    批量移动(路径们: string[], 目标目录: string): Promise<编码批量文件结果>
    批量复制(路径们: string[], 目标目录: string): Promise<编码批量文件结果>
    批量删除(路径们: string[]): Promise<编码批量文件结果>
    启动Shell(): Promise<编码Shell会话>
    启动交互Shell(): Promise<编码Shell会话>
    写入Shell(id: string, 数据: string): Promise<操作结果>
    调整Shell(id: string, 列: number, 行: number): Promise<操作结果>
    执行Shell(id: string, 命令: string): Promise<编码Shell执行结果>
    关闭Shell(id: string): Promise<操作结果>
    最近变更(): Promise<编码批量变更集 | null>
    撤回变更(): Promise<编码批量撤回结果>
    Git状态(): Promise<编码Git状态>
    Git差异(相对路径: string): Promise<编码Git差异>
    Git历史(): Promise<编码Git历史>
    Git提交(哈希: string): Promise<编码Git提交详情>
    Git分支列表(): Promise<编码Git分支列表>
    Git暂存(路径们: string[]): Promise<操作结果>
    Git取消暂存(路径们: string[]): Promise<操作结果>
    Git提交变更(消息: string): Promise<编码Git提交结果>
    Git切换分支(分支: string): Promise<操作结果>
    Git冲突(): Promise<编码Git冲突结果>
    Git冲突详情(相对路径: string): Promise<编码Git冲突详情>
    Git解决冲突(相对路径: string, 选择: 编码Git冲突选择): Promise<操作结果>
    Git写入合并(相对路径: string, 内容: string): Promise<操作结果>
    Git继续合并(): Promise<操作结果>
    Git取消合并(): Promise<操作结果>
    /** 按当前光标位置查询定义与引用；行、列从 1 开始 */
    语义跳转(相对路径: string, 行: number, 列: number, 内容?: string): Promise<编码语义跳转结果>
    语义补全(相对路径: string, 行: number, 列: number, 触发字符?: string, 内容?: string): Promise<编码补全结果>
    语义诊断(相对路径: string, 内容?: string): Promise<编码诊断结果>
    语义悬停(相对路径: string, 行: number, 列: number, 内容?: string): Promise<编码悬停结果>
    LSP查询(动作: '悬停' | '补全' | '定义' | '诊断', 相对路径: string, 行: number, 列: number, 内容?: string): Promise<编码LSP结果>
    LSP状态(): Promise<编码LSP状态[]>
    /** 真实存活的 TypeScript 语义服务与外部语言服务器；不启动新进程 */
    运行时(): Promise<编码运行时状态>
    /** 停止当前编码工作区的语义服务与外部语言服务器，不影响其它工作区 */
    停止运行时(): Promise<操作结果>
    LSP选择服务器(扩展: string[], 语言?: string, 参数?: string[]): Promise<{ ok: boolean; message: string }>
    LSP清除服务器(扩展: string[]): Promise<{ ok: boolean; message: string }>
    LSP重命名(相对路径: string, 行: number, 列: number, 新名称: string): Promise<编码重命名结果>
    语义重命名(相对路径: string, 行: number, 列: number, 新名称: string): Promise<编码重命名结果>
    符号索引(上限?: number): Promise<符号索引>
    符号引用(名称: string): Promise<符号引用结果>
    测试映射(路径们: string[]): Promise<测试映射结果>
  }
  知识库: {
    列表(): Promise<知识文档摘要[]>
    集合列表(): Promise<知识集合摘要[]>
    统计(): Promise<知识库统计>
    新建集合(名称: string): Promise<知识集合摘要>
    设文档集合(标题: string, 集合: string): Promise<number>
    删除集合(名称: string): Promise<number>
    添加(标题: string, 来源: string, 全文: string, 集合?: string): Promise<number>
    删除(标题: string): Promise<void>
    清空(): Promise<void>
    检索(查询: string, 上限?: number, 集合?: string | string[]): Promise<知识片段[]>
    /** 读取一篇文档的片段，供列表内预览 */
    文档片段(标题: string, 上限?: number): Promise<知识片段[]>
    /** 本地嵌入模型与语义检索状态 */
    嵌入状态(): Promise<知识库嵌入状态>
    /** 本地 Cross-Encoder 重排状态 */
    重排状态(): Promise<知识库重排状态>
    /** 用当前模型为指定文档重新生成摘要；不传标题时补齐所有抽取式摘要 */
    生成摘要(标题?: string): Promise<{ 更新: number; 失败: number; 说明: string }>
    /** 覆盖文档标签 */
    设文档标签(标题: string, 标签: string[]): Promise<number>
    /** 外部知识库连接器列表 */
    连接器列表(): Promise<知识连接器[]>
    /** 新建或更新外部知识库连接器 */
    保存连接器(输入: { id?: string; 名称: string; 类型: 知识连接器类型; 启用: boolean; 配置: 知识连接器配置 }): Promise<知识连接器>
    删除连接器(id: string): Promise<void>
    /** 立即同步一个连接器；不传 id 时同步全部启用的连接器 */
    同步连接器(id?: string): Promise<知识同步状态[]>
    /** 订阅连接器同步状态，返回取消订阅函数 */
    订阅同步(回调: (状态: 知识同步状态) => void): () => void
    /** 按当前全部文档重建向量索引 */
    重建向量索引(): Promise<向量重建结果>
    /** 按现有文档全文重建概念索引，返回写入的片段数 */
    重建概念索引(): Promise<number>
    /** 选文件夹并自动扫描入库；传路径时直接索引该目录（自检用），不弹系统选择框 */
    索引文件夹(路径?: string): Promise<索引结果>
    /** 取消当前正在运行的文件夹索引；没有运行时返回 false */
    取消索引(): Promise<{ 已取消: boolean }>
    /** 订阅索引进度，返回取消订阅函数 */
    进度(回调: (状态: 索引进度) => void): () => void
  }
  技能: {
    列表(): Promise<技能信息[]>
    读取(file: string): Promise<技能详情 | null>
    保存(输入: 技能写入): Promise<技能详情>
    导入文件(): Promise<技能详情 | null>
    导入文件夹(): Promise<技能详情 | null>
    /** 拖入 .zip 后按二进制内容导入 */
    导入压缩包(名称: string, 数据: ArrayBuffer): Promise<技能详情>
    /** 拖入 .md 后直接按原文导入 */
    导入文本(名称: string, 原文: string): Promise<技能详情>
    导入网址(网址: string): Promise<技能详情>
    删除(file: string): Promise<void>
    安装(file: string): Promise<技能信息>
    卸载(file: string): Promise<void>
    启用(file: string, 启用: boolean): Promise<技能信息>
    脚本列表(file: string): Promise<string[]>
    运行脚本(file: string, 脚本: string, 参数?: string): Promise<操作结果>
  }
  本地工具: {
    列表(): Promise<本地工具信息[]>
    保存(输入: 本地工具写入): Promise<本地工具信息>
    安装(id: string): Promise<本地工具信息>
    卸载(id: string): Promise<void>
    启用(id: string, 启用: boolean): Promise<本地工具信息>
    删除(id: string): Promise<void>
  }
  插件: {
    /** 选择本地 JSON 或文件夹，返回可合并进设置的外部插件条目 */
    导入文件(): Promise<外部插件配置[]>
    导入文件夹(): Promise<外部插件配置[]>
    /** 拖入 .json 后按原文解析 */
    导入文本(名称: string, 原文: string): Promise<外部插件配置[]>
    /** 读取本机已保存的 MCP 插件配置 */
    列表(): Promise<外部插件配置[]>
    /** 保存单个 MCP 配置；启用为 true 时立即启用 */
    保存(名称: string, 配置: 外部插件配置, 启用?: boolean): Promise<插件安装结果>
    /** 切换已保存 MCP 插件的启用状态 */
    启用(名称: string, 启用: boolean): Promise<插件安装结果>
  }
  内库: {
    /** 用当前模型生成 SKILL.md 并导入功法库，返回已启用的功法详情 */
    生成功法(描述: string): Promise<技能详情>
    /** 用当前模型生成客卿 JSON 并保存到客卿库，默认停用 */
    生成客卿(描述: string): Promise<专家个性信息>
    /** 用当前模型生成 MCP 配置，只返回预览，不落盘 */
    生成法宝(描述: string): Promise<外部插件配置[]>
    /** 把外部市场条目的英文名称、简介、分类和标签本地化为简体中文 */
    本地化(条目们: 市场本地化输入[]): Promise<市场本地化结果[]>
    /** 经主进程安全拉取外部图标并转为 data URL；失败返回空串，由界面回退首字 */
    图标(地址: string): Promise<string>
  }
  市场: {
    列表(): Promise<外部市场配置[]>
    保存(输入: 外部市场写入): Promise<外部市场配置[]>
    /** 从网址识别并接入市场；成功后写入外部市场配置 */
    接入网址(输入: 外部市场网址接入): Promise<外部市场接入结果>
    删除(id: string): Promise<外部市场配置[]>
    测试(输入: 外部市场写入): Promise<市场接入测试结果>
    /** 按市场 id 搜索技能；关键词为空时返回当前页热门技能 */
    技能搜索(市场id: string, 关键词: string, 分类?: string, 选项?: 技能市场查询): Promise<技能市场结果>
    /** 从指定市场安装到本机技能库；默认停用，需用户确认后再启动 */
    技能安装(市场id: string, 条目id: string, 展示?: 安装展示): Promise<技能信息>
    /** 按市场 id 搜索专家；关键词为空时返回热门专家 */
    专家搜索(市场id: string, 关键词: string, 分类?: string, 选项?: 技能市场查询): Promise<专家市场结果>
    /** 从指定市场安装到本机客卿库；默认停用，需用户确认后再启用 */
    专家安装(市场id: string, 条目id: string, 展示?: 安装展示): Promise<专家个性信息>
    /** 把 SkillHub 专家包拆成若干客卿并组成客卿团；默认停用 */
    专家团安装(市场id: string, 条目id: string, 展示?: 安装展示): Promise<专家团生成结果>
    /** 按市场 id 搜索插件或工具；关键词为空时返回最新条目 */
    插件搜索(市场id: string, 关键词: string, 筛选?: string, 选项?: 技能市场查询): Promise<插件市场结果>
    /** 安装插件到本机 MCP；启用为 true 时安装后立即启用 */
    插件安装(市场id: string, 条目id: string, 启用?: boolean, 条目?: 插件市场条目, 展示?: 安装展示): Promise<插件安装结果>
  }
  资源汇聚: {
    概览(): Promise<资源汇聚概览>
    开始采集(输入: 资源采集输入): Promise<资源采集任务>
    取消采集(任务id: string): Promise<资源采集任务>
    保存规则(站点id: string, 规则: Partial<爬取规则配置>): Promise<资源站点信息>
    安装(资源id: string, 版本?: string): Promise<资源安装结果>
    删除站点(站点id: string): Promise<资源汇聚概览>
    删除资源(资源id: string): Promise<资源汇聚概览>
  }
  专家个性: {
    列表(): Promise<专家个性信息[]>
    保存(输入: 专家个性写入): Promise<专家个性信息>
    启用(id: string, 启用: boolean): Promise<专家个性信息>
    删除(id: string): Promise<void>
    /** 专家与个性分开导入：类型只接受「专家」或「个性」 */
    导入文件(类型: 专家个性类型): Promise<专家个性导入结果>
    导入文件夹(类型: 专家个性类型): Promise<专家个性导入结果>
    导入文本(类型: 专家个性类型, 名称: string, 原文: string): Promise<专家个性导入结果>
  }
  专家团: {
    列表(): Promise<专家团信息[]>
    /** 当前可分配给专家的只读工具；名称是真实授权键，标签只用于界面 */
    工具清单(): Promise<专家工具项[]>
    保存(输入: 专家团写入): Promise<专家团信息>
    删除(id: string): Promise<专家团信息[]>
    运行记录(团队id?: string): Promise<专家团运行记录[]>
    清空运行记录(团队id?: string): Promise<专家团运行记录[]>
    /** 把该团最近记录导出为 Markdown/CSV/JSON，返回数据根“导出”目录下的文件路径 */
    导出运行记录(团队id: string, 选项?: 专家团导出选项): Promise<专家团导出结果>
    /** 跨轮累计 token；未传团队 id 时返回全部团队 */
    累计用量(团队id?: string): Promise<专家团累计用量[]>
    重置累计用量(团队id: string): Promise<专家团累计用量[]>
  }
  连接器: {
    列表(): Promise<连接器信息[]>
    保存(输入: 连接器写入): Promise<连接器信息>
    删除(id: string): Promise<连接器信息[]>
    /** 用表单当前值测试；不传密码时复用已保存凭据 */
    测试(输入: 连接器写入): Promise<连接器测试结果>
    同步(id: string): Promise<连接器同步结果>
    条目(id?: string): Promise<连接器条目[]>
    /** SMTP 连接器真实发信 */
    发信(id: string, 输入: 连接器发信输入): Promise<连接器发信结果>
    /** WebDAV 上传本地文件 */
    上传(id: string, 输入: 连接器上传输入): Promise<连接器动作结果>
    /** CalDAV 创建日历事件 */
    建日历(id: string, 输入: 连接器日历事件输入): Promise<连接器动作结果>
    选择上传文件(): Promise<string | null>
  }
  自改造: {
    状态(会话id?: string): Promise<自改造状态>
    列表(): Promise<改造版本[]>
    创建(原因: string): Promise<改造版本>
    回滚(id: string): Promise<操作结果>
    校验(id?: string): Promise<操作结果>
  }
  进化: {
    状态(): Promise<进化状态>
    重建源码副本(): Promise<进化源码副本状态>
    跑闭环(选项?: { 严格?: boolean; 失败轨迹?: string; 回写?: boolean }): Promise<进化闭环结果>
    跑进化场(选项?: { 失败轨迹?: string; 候选数?: number; 严格?: boolean; 回写?: boolean }): Promise<进化进化场结果>
    按目标进化(目标: string, 选项?: { 候选数?: number; 严格?: boolean; 回写?: boolean; 来源?: '手动' | '诊断' | '评测' | '巡检' | '议题'; 基线?: 进化实验基线; 议题id?: string }): Promise<进化目标记录>
    快照(): Promise<改造版本[]>
    回滚(id: string): Promise<操作结果>
    工具库(): Promise<进化工具[]>
    生成工具(名称: string, 描述: string, 类型?: '文本统计' | '哈希' | 'JSON校验'): Promise<进化工具>
    基因校验(): Promise<进化基因校验>
    基因看板(): Promise<进化基因看板>
    清零(): Promise<操作结果>
    自博弈(课程?: string): Promise<进化自博弈记录>
    审计校验(): Promise<进化审计校验>
    巡检(选项?: 巡检选项): Promise<巡检结果>
    巡检取消(): Promise<{ ok: boolean }>
    巡检最近(): Promise<巡检结果 | null>
    议题(输入: 进化议题输入): Promise<进化议题[]>
    议题列表(上限?: number): Promise<进化议题[]>
    议题标记(
      id: string,
      选项: { 状态: '待处理' | '已转目标' | '已忽略'; 目标id?: string; 说明?: string }
    ): Promise<进化议题 | null>
    议题复测(id: string, 输入: 进化议题输入): Promise<进化议题 | null>
    /** Agent 维护台：统一工单清单；同步时按指纹保留人工状态 */
    维护工单列表(): Promise<维护工单[]>
    维护工单同步(条目: 维护工单输入[]): Promise<维护工单同步结果>
    维护工单更新(
      id: string,
      状态: 维护工单状态,
      说明?: string,
      验证?: 维护工单验证,
      版本id?: string
    ): Promise<维护工单 | null>
    维护自动状态(): Promise<维护自动状态>
    维护设置读取(): Promise<维护自动设置>
    维护设置保存(设置: 维护自动设置): Promise<维护自动设置>
  }
  发布: {
    状态(): Promise<发布状态>
    触发(输入?: 发布触发输入): Promise<发布决策>
    应用(id: string): Promise<操作结果>
    取消(id: string): Promise<操作结果>
    回滚(原因?: string): Promise<操作结果>
    记录效果(id: string): Promise<发布效果 | null>
  }
  系统: {
    总线统计(): Promise<总线通道统计[]>
    总线最近(条数?: number): Promise<总线调用记录[]>
    总线模块汇总(): Promise<总线模块汇总[]>
  总线前缀汇总(): Promise<总线前缀汇总[]>
    内核健康(): Promise<内核健康快照 | null>
    选择附件(): Promise<附件内容[]>
    选择文件夹附件(): Promise<附件内容[]>
    检索上下文(目录: string, 查询: string, 类型: 对话上下文类型): Promise<对话上下文条目[]>
    读取上下文附件(目录: string, 条目: 对话上下文条目): Promise<附件内容>
    解析拖拽附件(名称: string, 数据: Uint8Array): Promise<附件内容>
    打开路径(路径: string): Promise<void>
    /** 读取任务产物的内联预览；图片/PDF 返回 dataUrl，文本返回源码 */
    读取预览(路径: string): Promise<文件预览结果>
    选择工作目录(当前: string): Promise<string | null>
    版本(): Promise<string>
    /** 版本、运行时、主机、安装类型、数据根与设备标识 */
    应用信息(): Promise<应用信息>
    健康检查(): Promise<操作结果>
    检查程序更新(更新源?: string): Promise<更新检查结果>
    安装程序更新(更新源?: string): Promise<操作结果>
    打开崩溃日志(): Promise<void>
    /** 读取最近日志尾部，供诊断页展示 */
    读取日志(行数?: number): Promise<string>
    /** 发送一条系统通知，验证通知开关与声音设置 */
    测试通知(): Promise<操作结果>
    /** 用当前代理配置做一次真实连通性自检，返回可读结论 */
    网络自检(): Promise<操作结果>
    /** 开关灵宠悬浮窗 */
    设置桌宠(开启: boolean, 缩放?: number, 形象?: string): Promise<操作结果>
    /** 取桌宠形象图片（data URL，空串表示仅默认「识」字球） */
    伙伴形象(形象: string): Promise<{ 图: string }>
    桌宠状态(状态: string, 提示?: string): Promise<void>
    复制文本(文本: string): Promise<void>
    读取剪贴板文本(): Promise<string>
    设置标题栏主题(深色: boolean): Promise<void>
    /** 扩展主窗口左右边界，让神识列表与结果工作区连接在主窗口外侧。 */
    设置外侧面板(左: number, 右: number): Promise<{ 左: number; 右: number }>
    /** 锚定窗口左沿调整神识列表宽度，让拖动分割线时面板跟手 */
    调整左外侧宽(左: number): Promise<{ 左: number; 右: number }>
    /** 锚定窗口右沿调整右侧工作区宽度，让拖动分割线时面板跟手 */
    调整右外侧宽(右: number): Promise<{ 左: number; 右: number }>
    /** 目录通道：列出所有读写/存储/加载/备份目录 */
    目录通道(): Promise<目录通道概览>
    /** 统一数据根目录的当前落点与分类 */
    数据根信息(): Promise<数据根信息>
    /** 每日自动备份的固定落点（系统用户数据目录，不在安装目录内） */
    自动备份目录(): Promise<string>
    /** 更换数据根目录：复制旧数据、校验、写定位文件并重启 */
    切换数据目录(路径: string): Promise<操作结果>
    /** 选择任意目录（导入/导出/备份等），返回绝对路径或 null */
    选择目录(标题: string, 当前: string): Promise<string | null>
    /** 全屏截图并进入框选：返回屏幕位图 dataURL */
    开始截图(): Promise<{ 图片: string; 宽: number; 高: number }>
    /** 结束截图状态，恢复主窗口 */
    退出截图(): Promise<void>
    /** 自绘标题栏的窗口控制；原生标题栏按钮已关闭 */
    窗口控制: {
      最小化(): Promise<void>
      切换最大化(): Promise<boolean>
      关闭(): Promise<void>
      是否最大化(): Promise<boolean>
      /** 自绘拖动：按住标题条时调用，主进程按光标跟随移动窗口 */
      开始拖动(): Promise<void>
      停止拖动(): Promise<void>
    }
  }
  语音: {
    合成(文本: string, 提供商?: string): Promise<语音合成结果>
    合成状态(强制刷新?: boolean): Promise<语音合成状态>
    转写状态(): Promise<语音转写状态>
    安装转写(档位?: 'tiny' | 'base' | 'small' | 'medium' | 'large'): Promise<操作结果>
    识别(音频: string, mimeType?: string, 语言?: string, 时长毫秒?: number): Promise<操作结果 & { 文本?: string }>
  }
  数据: {
    导出会话(会话id: string, 格式?: 导出格式): Promise<操作结果>
    导出全部会话(格式?: 导出格式): Promise<操作结果>
    /** 导出知识库全部文档；Markdown 便于阅读，JSON 保留元数据与完整正文 */
    导出知识库(格式?: 'md' | 'json', 目标?: string): Promise<操作结果>
    /** 导出上下文对比 JSON；主进程弹保存对话框并写文件，文本上限 8 MB */
    导出上下文对比(文本: string, 建议文件名?: string): Promise<操作结果>
    /** 各数据库的 schema_version，用于迁移排查 */
    架构版本(): Promise<Array<{ 库: string; 版本: number; 更新时间: number }>>
    备份数据(): Promise<操作结果>
    生成诊断包(): Promise<操作结果>
    恢复备份(): Promise<操作结果>
    /** 统计可清理缓存；只统计可重建数据，不包含对话、知识库文档、设置与密钥 */
    缓存信息(): Promise<缓存信息>
    /** 清理缓存；返回实际释放空间与删除文件数。传入分类键时只清理该分类 */
    清除缓存(键?: string): Promise<清除缓存结果>
  }
  /** 主窗口设置抽屉：打开/定位由主进程转发，设置变更跨窗口广播 */
  设置窗口: {
    打开(选项?: { 页?: string; 模型id?: string }): Promise<{ ok: boolean }>
    关闭(): Promise<void>
    /** 设置写入后通知主窗口重新读取设置（主题、模型库等即时生效） */
    广播变更(): Promise<void>
    /** 主进程要求主窗口打开设置抽屉，并定位到指定页/模型 */
    在打开(回调: (选项: { 页?: string; 模型id?: string }) => void): () => void
    /** 主进程要求主窗口关闭设置抽屉 */
    在关闭(回调: () => void): () => void
    /** 兼容旧设置窗口的定位事件；抽屉模式下通常不再触发 */
    在定位(回调: (选项: { 页?: string; 模型id?: string }) => void): () => void
    /** 设置抽屉内改完设置后，监听主进程广播 */
    在变更(回调: () => void): () => void
    /** 从设置抽屉跳到主窗口的对话 / 成长 / 编码 / 悬赏 / 浏览器页 */
    去主页面(页: string): Promise<void>
  }
  事件: {
    聊天(回调: (事件: 聊天事件) => void): () => void
    通知声音(回调: (声音: string) => void): () => void
    确认(回调: (请求: 用户确认请求) => void): () => void
    确认取消(回调: (数据: { id: string; 会话id?: string }) => void): () => void
    自改造(回调: (事件: 自改造事件) => void): () => void
    快速提问(回调: (文本: string) => void): () => void
    提醒(回调: (条目: 提醒条目) => void): () => void
    会话更新(回调: (数据: { conversationId: string }) => void): () => void
    对话队列(回调: (状态: 对话队列状态) => void): () => void
    任务域(回调: (数据: { 新发布: number }) => void): () => void
    /** 任务成功/失败/停止/中断的终态事件，同一任务同一终态只触发一次 */
    任务状态(回调: (数据: 任务状态事件) => void): () => void
    /** 专家团运行记录落盘后广播；团队 id 与本轮记录 id，用于设置页实时刷新 */
    专家团记录(回调: (数据: { 团队id: string; 记录id: string }) => void): () => void
    /** 后台连接器同步完成；设置页据此更新列表和当前条目，不必手动刷新 */
    连接器更新(回调: (数据: { id: string; ok: boolean; message: string }) => void): () => void
    /** MCP 连接日志写入后广播；设置页据此实时刷新日志列表 */
    MCP日志(回调: (数据: { 时间: number; 服务器: string; 事件: string }) => void): () => void
    /** 从设置窗口请求主窗口切到指定会话 */
    打开会话(回调: (数据: { 会话id: string }) => void): () => void
    /** 市场条目安装进度：下载、解压、写入与失败阶段都会上报 */
    市场安装进度(回调: (进度: 市场安装进度) => void): () => void
    /** Agent 自动巡检完成后广播；页面据此刷新工单和提醒 */
    维护更新(回调: (数据: { 时间: number; 新增: number; 严重: number; 错误?: string }) => void): () => void
  }
  快速窗: {
    提交(文本: string): Promise<{ ok: boolean }>
    关闭(): Promise<{ ok: boolean }>
  }
  /** ask_user_question 工具弹窗回传 */
  结构化提问回复(id: string, 回答: string | string[], 自定义输入?: string): Promise<void>
  结构化提问取消(id: string): Promise<void>
}

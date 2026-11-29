import type { 智能体事件类型, 智能体预算 } from '../../共享/智能体'
import type { 应用设置, 确认请求 } from '../../共享/类型'

/**
 * 外部引擎适配器统一接口（阶段 2 · 2.1）。
 *
 * 先定抽象再谈具体 CLI：Codex（B1）与 Claude Code（B5）复用同一接口，
 * 用来验证抽象是否真的成立。所有引擎事件必须映射进现有智能体事件内核
 * （共享/智能体.ts 的 智能体事件类型），不允许另起一套平行事件系统。
 *
 * 能力面：start / stop / 会话复用 / 流式事件 / diff 采集 / 权限请求 / cancel / 预算。
 * 权限请求经 创建权限门 落账；命令执行事实写入 智能体权限沙箱。
 */

export type 权限确认参数 = Omit<确认请求, 'id'>

export interface 引擎启动选项 {
  /** 内核运行 id；引擎会话映射为一次运行，多回合复用同一 runId 与进程 */
  runId: string
  conversationId: string
  /** 工作区绝对目录；OS 沙箱以此为边界 */
  工作区: string
  设置: 应用设置
  /** 神识本地网关 OpenAI 兼容地址，如 http://127.0.0.1:8099/v1 */
  网关地址: string
  模型: string
  预算: 智能体预算
  /** 非权限类内核事件落账回调（权限事件由权限门自行落账） */
  记事件: (type: 智能体事件类型, payload: Record<string, unknown>) => void
  /** 用户确认处理；权限门按设置策略决定是否真正调用 */
  确认处理: (请求: 权限确认参数) => Promise<boolean>
  /** 流式正文增量，供 UI 实时展示 */
  增量?: (文本: string) => void
  /**
   * 进程隔离模式。restricted=受限令牌+Job对象（生产默认：丢弃危险特权、进程树强杀/超时，
   * 可正常执行用户路径引擎二进制，无持久系统 ACL 改动，文件越界由权限门+引擎审批策略兜底）；
   * appcontainer=阶段 1 AppContainer OS 沙箱（实测当前拒绝执行用户路径 exe，保留待系统策略放宽）；
   * host=宿主直跑（无隔离，仅功能验证）。缺省按 restricted。账本沙箱事实按实际模式如实记录。
   */
  隔离模式?: 'restricted' | 'appcontainer' | 'host'
}

export interface 引擎会话信息 {
  引擎: string
  /** 长驻沙箱启动器进程号；会话复用期间保持不变（B2 进程号证据） */
  进程号: number | null
  线程id: string
  AppContainer: string
}

export interface 引擎回合结果 {
  状态: 'completed' | 'interrupted' | 'failed'
  文本: string
  工具步数: number
  回合id: string
  错误?: string
  /** B3：本回合工作区快照对比 diff（不依赖 CLI 自报）；工作区不可用时缺省 */
  diff?: import('./工作区快照').工作区diff
}

export interface EngineAdapter {
  readonly 名称: string
  readonly AppContainer: string
  /** 起进程 + initialize + 建线程；一个会话只调一次 */
  启动(选项: 引擎启动选项): Promise<引擎会话信息>
  /** 在已有线程上起一回合，流式映射事件，等待回合结束；复用同一进程（B2） */
  回合(目标: string): Promise<引擎回合结果>
  /** 中断当前回合（turn/interrupt），进程保留以便续跑 */
  中断(): Promise<void>
  /** 停止会话，杀整个进程树（Job kill），清理资源 */
  停止(): Promise<void>
  会话信息(): 引擎会话信息 | null
}

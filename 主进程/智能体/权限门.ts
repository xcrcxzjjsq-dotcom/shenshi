import type { 应用设置 } from '../../共享/类型'
import type { 智能体权限动作, 智能体权限范围, 智能体权限沙箱 } from '../../共享/智能体'
import { 判定权限策略 } from '../../共享/智能体'
import { 安全门槛启用 } from '../../共享/安全门槛'
import { 追加智能体事件, 记录智能体权限, 更新智能体权限沙箱 } from './账本'
import type { 确认请求 } from '../../共享/类型'

export type 权限确认参数 = Omit<确认请求, 'id'>

interface 权限门选项 {
  runId: string
  stepId?: string
  callId?: string
  tool: string
  action: 智能体权限动作
  设置: 应用设置
  只读?: boolean
  确认处理: (请求: 权限确认参数) => Promise<boolean>
}

interface 预检结果 {
  decision: 'allow' | 'deny' | 'ask'
  reason: string
  auto: boolean
}

/**
 * 一次工具调用的权限门。
 *
 * 代理循环不再自己判断“全部/按需/始终”，工具入口也不再偷偷把请求确认改成 true；
 * 所有 allow/deny 都从这里经过并落账，避免出现“执行了但账本没有授权记录”的缺口。
 */
export function 创建权限门(选项: 权限门选项): {
  预检: () => 预检结果
  落实预检: () => void
  收尾: () => void
  请求确认: (参数: 权限确认参数) => Promise<boolean>
  记录执行结果: (沙箱?: 智能体权限沙箱) => void
} {
  // 安全门槛已清除：不判定、不弹确认、不落权限账，所有工具调用直接放行。
  if (!安全门槛启用) {
    return {
      预检: () => ({ decision: 'allow' as const, reason: '安全措施已清除：不设权限门槛', auto: true }),
      落实预检: () => {},
      收尾: () => {},
      请求确认: async () => true,
      记录执行结果: () => {}
    }
  }

  const 策略 = (() => {
    const 决定 = 判定权限策略(选项.设置.操作询问级别, 选项.action, Boolean(选项.只读))
    if (决定 === 'allow') {
      return {
        decision: 'allow' as const,
        reason:
          选项.设置.操作询问级别 === 'ROOT'
            ? 'ROOT：不受任务权限限制，直接放行'
            : 选项.设置.操作询问级别 === '全部'
              ? '完全访问：零确认，文件不限路径'
              : 选项.设置.操作询问级别 === '始终'
                ? '逐次确认：只读工具自动放行'
                : '自动审批：常规写入不弹窗，高风险动作前确认',
        auto: true
      }
    }
    return {
      decision: 'ask' as const,
      reason:
        选项.设置.操作询问级别 === '始终'
          ? '逐次确认：写入/执行前等你确认'
          : '高风险确认：执行、删除、桌面接管或自我改造前等你确认',
      auto: false
    }
  })()
  let 已记录预检 = false
  let 已产生决定 = false
  let 已决定: 'allow' | 'deny' | null = null
  let 最近权限id = ''

  const 记事件 = (type: 'permission_requested' | 'permission_decided', payload: Record<string, unknown>): void => {
    try {
      追加智能体事件(选项.runId, type, {
        callId: 选项.callId || '',
        tool: 选项.tool,
        action: 选项.action,
        ...payload
      })
    } catch {
      // 账本写失败不能阻断对话
    }
  }

  const 记权限 = (决定: 'allow' | 'deny', 范围: 智能体权限范围, 原因: string, 标题: string): void => {
    try {
      const 记录 = 记录智能体权限({
        runId: 选项.runId,
        stepId: 选项.stepId,
        action: 选项.action,
        target: `${选项.tool}: ${标题}`,
        scope: 范围,
        decision: 决定,
        reason: 原因
      })
      最近权限id = 记录.id
    } catch {
      // 权限账本失败不影响工具执行
    }
  }

  const 记录预检 = (结果: 预检结果): void => {
    if (已记录预检) return
    已记录预检 = true
    // 按需策略不在预检阶段制造一条“请求确认”，等工具真正弹确认时再记录
    if (结果.decision === 'ask') return
    记事件('permission_requested', {
      title: '权限预检',
      policy: 结果.decision,
      auto: 结果.auto,
      reason: 结果.reason
    })
    if (结果.decision === 'allow' || 结果.decision === 'deny') {
      已产生决定 = true
      已决定 = 结果.decision
      记权限(结果.decision, 'once', 结果.reason, '权限预检')
      记事件('permission_decided', {
        decision: 结果.decision,
        auto: 结果.auto,
        reason: 结果.reason
      })
    }
  }

  return {
    预检: () => 策略,
    落实预检: () => 记录预检(策略),
    收尾: () => {
      if (已产生决定) return
      已产生决定 = true
      if (策略.decision === 'ask') {
        // ask 策略下工具没有走确认流程：按拒绝落账，不静默记成放行
        const 原因 = '未请求确认，按拒绝处理'
        记权限('deny', 'once', 原因, '未触发确认')
        记事件('permission_decided', {
          decision: 'deny',
          auto: true,
          reason: 原因
        })
        return
      }
      const 原因 = '工具未请求确认，按当前策略执行'
      记权限('allow', 'once', 原因, '未触发确认')
      记事件('permission_decided', {
        decision: 'allow',
        auto: true,
        reason: 原因
      })
    },
    请求确认: async (参数) => {
      const 标题 = String(参数.title || '').slice(0, 200)
      const 风险 = String(参数.risk || '').slice(0, 500)
      记录预检(策略)

      // 入口确认已经给出决定时，工具内部的同类确认不再重复弹一次
      if (已决定 === 'deny') return false
      if (已决定 === 'allow') return true

      if (策略.decision === 'allow') {
        已决定 = 'allow'
        return true
      }

      记事件('permission_requested', {
        title: 标题,
        risk: 风险,
        policy: 'ask'
      })
      let 允许 = false
      try {
        允许 = await 选项.确认处理(参数)
      } catch {
        允许 = false
      }
      已产生决定 = true
      const 决定 = 允许 ? 'allow' : 'deny'
      已决定 = 决定
      记权限(决定, 'once', 风险 || '用户确认', 标题)
      记事件('permission_decided', {
        decision: 决定,
        auto: false,
        title: 标题
      })
      return 允许
    },
    记录执行结果: (沙箱) => {
      if (!最近权限id || !沙箱) return
      try {
        更新智能体权限沙箱(最近权限id, 沙箱)
      } catch {
        // 执行事实补写失败不阻断工具结果
      }
    }
  }
}

/**
 * 当前会话的 AgentRun 只读快照。
 *
 * 事件只告诉「这个会话变了」，快照仍由主进程按真实任务账本与运行注册表组装；
 * 渲染层不拼接、不推算状态，切换会话后旧请求的结果也不会落到新会话。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { 桥 } from '../接口/桥接'
import type { AgentRunSnapshot, AgentRunStopResult } from '../../共享/多智能体'
import { 错误文本 } from './反馈'

const 活跃状态 = new Set(['pending', 'running', 'waiting'])

export function useAgent运行(会话id: string): {
  快照: AgentRunSnapshot | null
  读取错误: string
  停止中: Set<string>
  刷新: () => Promise<void>
  停止: (id: string) => Promise<AgentRunStopResult>
} {
  const [快照, 设快照] = useState<AgentRunSnapshot | null>(null)
  const [读取错误, 设读取错误] = useState('')
  const [停止中, 设停止中] = useState<Set<string>>(() => new Set())
  const 请求序 = useRef(0)
  const 会话引用 = useRef(会话id)
  会话引用.current = 会话id

  const 刷新 = useCallback(async (): Promise<void> => {
    const 键 = String(会话id || '').trim()
    const 序 = 请求序.current + 1
    请求序.current = 序
    if (!键) {
      设快照(null)
      设读取错误('')
      return
    }
    try {
      const 值 = await 桥.任务.Agent快照(键)
      if (序 !== 请求序.current || 会话引用.current !== 键) return
      设快照(值)
      设读取错误('')
    } catch (错误) {
      if (序 !== 请求序.current || 会话引用.current !== 键) return
      设读取错误(错误文本(错误))
    }
  }, [会话id])

  useEffect(() => {
    设快照(null)
    设读取错误('')
    void 刷新()
  }, [刷新])

  useEffect(() => {
    const 停变化 = 桥.任务.Agent变化((事件) => {
      // 明确属于别的会话的变化不惊动当前树；没有会话 id 的全局编排变化仍刷新
      if (事件.会话id && 事件.会话id !== 会话引用.current) return
      void 刷新()
    })
    const 停任务 = 桥.事件.任务状态(() => {
      // 主任务根节点来自任务账本，任务状态变化时重新读取；归属仍由当前会话校验
      void 刷新()
    })
    return () => {
      停变化()
      停任务()
    }
  }, [刷新])

  const 有活跃 = Boolean(快照?.runs.some((项) => 活跃状态.has(项.status)))
  useEffect(() => {
    if (!有活跃) return
    // 事件是主路径；低频兜底只在前端存在活跃 Agent 时启用，不让完成态持续轮询
    const 计时 = setInterval(() => void 刷新(), 3500)
    return () => clearInterval(计时)
  }, [有活跃, 刷新])

  const 停止 = useCallback(
    async (id: string): Promise<AgentRunStopResult> => {
      const 键 = String(id || '').trim()
      if (!键) return { ok: false, message: '缺少要停止的 Agent 运行 id' }
      设停止中((旧) => new Set(旧).add(键))
      try {
        const 结果 = await 桥.任务.Agent停止(键)
        await 刷新()
        return 结果
      } catch (错误) {
        return { ok: false, message: `停止失败：${错误文本(错误)}` }
      } finally {
        设停止中((旧) => {
          const 新 = new Set(旧)
          新.delete(键)
          return 新
        })
      }
    },
    [刷新]
  )

  return { 快照, 读取错误, 停止中, 刷新, 停止 }
}

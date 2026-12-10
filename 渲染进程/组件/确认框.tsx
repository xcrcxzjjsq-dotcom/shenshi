import { useEffect, useState } from 'react'
import { 桥 } from '../接口/桥接'
import type { 用户确认请求 } from '../../共享/安全'

/**
 * 统一确认框。
 *
 * 两类确认共用同一个宿主，但语义分开：
 * - 业务确认：删除项目、清空记录、市场安装等普通操作，走 确认() 返回 Promise<boolean>；
 * - 安全确认：行为规则沙箱判定为「询问」的动作，由主进程广播 用户确认:请求，
 *   拒绝后不会给网页提示注入任何“诱导放行”的机会；硬拒绝不会走到这里。
 */

export interface 确认选项 {
  说明?: string
  确认文字?: string
  取消文字?: string
  危险?: boolean
  超时毫秒?: number
}

interface 业务项 {
  类型: '业务'
  id: number
  标题: string
  选项: 确认选项
  解决: (同意: boolean) => void
}

interface 安全项 {
  类型: '安全'
  请求: 用户确认请求
}

type 项 = 业务项 | 安全项

let 序号 = 0
let 队列: 项[] = []
const 监听们 = new Set<() => void>()

function 通知(): void {
  for (const 监听 of 监听们) 监听()
}

function 订阅(监听: () => void): () => void {
  监听们.add(监听)
  return () => 监听们.delete(监听)
}

/** 业务确认：没有宿主时也会排队，宿主挂载后立即显示，不会静默放行 */
export function 确认(标题: string, 选项: 确认选项 = {}): Promise<boolean> {
  return new Promise<boolean>((解决) => {
    序号 += 1
    队列 = [...队列, { 类型: '业务', id: 序号, 标题, 选项, 解决 }]
    通知()
  })
}

function 结束业务(项: 业务项, 同意: boolean): void {
  队列 = 队列.filter((当前) => 当前 !== 项)
  项.解决(同意)
  通知()
}

function 结束安全(项: 安全项, 同意: boolean, 范围: '一次' | '本任务'): void {
  队列 = 队列.filter((当前) => 当前 !== 项)
  通知()
  void 桥.用户确认.答复(项.请求.id, { 同意, 范围 }).catch(() => undefined)
}

function 样式(危险: boolean): Record<string, string | number> {
  return {
    position: 'fixed',
    inset: 0,
    zIndex: 100000,
    display: 'grid',
    placeItems: 'center',
    padding: 24,
    background: 'color-mix(in srgb, var(--x-字, #1b1b1f) 34%, transparent)',
    backdropFilter: 'blur(2px)'
  }
}

/** 应用根节点挂载一次；同时承接业务确认与行为规则安全确认 */
export function 确认框宿主() {
  const [, 强制] = useState(0)

  useEffect(() => {
    const 取消业务 = 订阅(() => 强制((值) => 值 + 1))
    const 取消安全 = 桥.事件.确认((请求) => {
      队列 = [...队列, { 类型: '安全', 请求 }]
      通知()
    })
    const 取消取消 = 桥.事件.确认取消((数据) => {
      队列 = 队列.filter((项) => !(项.类型 === '安全' && 项.请求.id === 数据.id))
      通知()
    })
    return () => {
      取消业务()
      取消安全()
      取消取消()
    }
  }, [])

  const 当前 = 队列[0]
  if (!当前) return null

  const 关闭业务 = (同意: boolean): void => {
    if (当前.类型 === '业务') 结束业务(当前, 同意)
  }
  const 关闭安全 = (同意: boolean, 范围: '一次' | '本任务' = '一次'): void => {
    if (当前.类型 === '安全') 结束安全(当前, 同意, 范围)
  }

  const 是安全 = 当前.类型 === '安全' && 当前.请求.类型 === '安全'
  const 是请求 = 当前.类型 === '安全'
  const 标题 = 是请求 ? 当前.请求.标题 : 当前.标题
  const 说明 = 是请求 ? 当前.请求.说明 : 当前.选项.说明 || ''
  const 风险 = 是请求 ? 当前.请求.风险 || '' : ''
  const 危险 = !是请求 && Boolean(当前.选项.危险)
  const 可拒绝 = 是请求 ? 当前.请求.可拒绝 : true
  const 可记住 = 是安全 && Boolean(当前.请求.可记住)
  const 确认文字 = 是安全 ? '允许一次' : 是请求 ? '确定' : 当前.选项.确认文字 || '确定'
  const 取消文字 = 是安全 ? '拒绝' : 是请求 ? '取消' : 当前.选项.取消文字 || '取消'

  return (
    <div style={样式(危险)} role="dialog" aria-modal="true" aria-label={标题}>
      <div
        className="x-确认框"
        style={{
          width: 'min(560px, calc(100vw - 32px))',
          maxHeight: 'min(76vh, 720px)',
          overflow: 'auto',
          padding: '22px 24px 18px',
          borderRadius: 16,
          background: 'var(--x-区-浮, #fff)',
          color: 'var(--x-字, #1b1b1f)',
          boxShadow: '0 18px 48px rgba(0,0,0,.22)',
          border: '1px solid color-mix(in srgb, var(--x-字, #1b1b1f) 10%, transparent)'
        }}
      >
        <div style={{ fontSize: 17, fontWeight: 650, lineHeight: 1.45, marginBottom: 10 }}>{标题}</div>
        {说明 ? (
          <div style={{ fontSize: 13, lineHeight: 1.7, whiteSpace: 'pre-wrap', opacity: 0.9 }}>{说明}</div>
        ) : null}
        {是请求 && 当前.请求.动作 ? (
          <div
            style={{
              marginTop: 12,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'color-mix(in srgb, var(--x-字, #1b1b1f) 5%, transparent)',
              fontSize: 12,
              lineHeight: 1.6,
              opacity: 0.82
            }}
          >
            动作：{当前.请求.动作.类别} · {当前.请求.动作.工具}
            {当前.请求.动作.目标.length ? `\n目标：${当前.请求.动作.目标.join('、')}` : ''}
          </div>
        ) : null}
        {风险 ? (
          <div
            style={{
              marginTop: 12,
              padding: '10px 12px',
              borderRadius: 10,
              color: 'var(--x-红-43, #b42318)',
              background: 'color-mix(in srgb, var(--x-红-43, #b42318) 9%, transparent)',
              fontSize: 12,
              lineHeight: 1.65
            }}
          >
            {风险}
          </div>
        ) : null}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: 20 }}>
          {可拒绝 ? (
            <button
              type="button"
              onClick={() => (是请求 ? 关闭安全(false) : 关闭业务(false))}
              style={{
                minWidth: 92,
                height: 36,
                padding: '0 16px',
                borderRadius: 9,
                border: '1px solid color-mix(in srgb, var(--x-字, #1b1b1f) 16%, transparent)',
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer'
              }}
            >
              {取消文字}
            </button>
          ) : null}
          {可记住 ? (
            <button
              type="button"
              onClick={() => 关闭安全(true, '本任务')}
              style={{
                minWidth: 118,
                height: 36,
                padding: '0 16px',
                borderRadius: 9,
                border: '1px solid color-mix(in srgb, var(--x-蓝, #2563eb) 30%, transparent)',
                background: 'color-mix(in srgb, var(--x-蓝, #2563eb) 8%, transparent)',
                color: 'inherit',
                cursor: 'pointer'
              }}
            >
              本任务都允许
            </button>
          ) : null}
          {可拒绝 ? (
            <button
              type="button"
              onClick={() => (是请求 ? 关闭安全(true, '一次') : 关闭业务(true))}
              style={{
                minWidth: 104,
                height: 36,
                padding: '0 16px',
                borderRadius: 9,
                border: 'none',
                background: 危险 ? 'var(--x-红-43, #b42318)' : 'var(--x-蓝, #2563eb)',
                color: '#fff',
                cursor: 'pointer',
                fontWeight: 600
              }}
            >
              {确认文字}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

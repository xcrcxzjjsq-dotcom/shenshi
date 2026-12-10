import { useEffect, useState } from 'react'
import { 桥 } from '../接口/桥接'
import { 卡, 行, 开关钮 } from './设置/零件'
import { 错误文本 } from './反馈'
import type { 自有网关状态 } from '../../共享/类型'
import type { 页面属性 } from './设置窗口-共享'

interface 路由器配置 {
  enabled: boolean
  smart_classify: boolean
  shadow_classify: boolean
  max_attempts: number
  default_targets: string[]
  code_targets: string[]
  reasoning_targets: string[]
  simple_targets: string[]
  creative_targets: string[]
  cascade: { enabled: boolean; mode: string; light_targets: string[]; quality_threshold: number; max_escalation: number; max_extra_latency_ms: number }
  observation: { enabled: boolean; retention_days: number; log_shadow: boolean; log_candidates: boolean }
}

interface 路由决策 {
  request_id: string
  created_at: number
  conversation_id: string
  session_turn: number
  mode: string
  requested: string
  intent: string
  confidence: number
  intent_source: string
  shadow_intent: string
  shadow_confidence: number
  selected: string
  selected_provider: string
  cascade_requested: boolean
  cascade_used: boolean
  outcome: string
  status: number
  duration_ms: number
  error: string
}

function 时间(值: number): string {
  if (!值) return '—'
  try {
    return new Date(值).toLocaleTimeString('zh-CN', { hour12: false })
  } catch {
    return String(值)
  }
}

function 百分比(值: number): string {
  return Number.isFinite(值) ? `${Math.round(值 * 100)}%` : '—'
}

export function 路由页(属性: 页面属性) {
  const [状态, 设状态] = useState<自有网关状态 | null>(null)
  const [路由, 设路由] = useState<路由器配置 | null>(null)
  const [决策, 设决策] = useState<路由决策[]>([])
  const [错误, 设错误] = useState('')
  const [忙, 设忙] = useState('')
  const [版本, 设版本] = useState(0)
  const 部分 = 属性.部分
  const 是 = (名: string) => !部分 || 部分 === 名

  const 刷新 = async () => {
    设错误('')
    try {
      const 状态值 = await 桥.自有网关.状态()
      设状态(状态值)
      if (状态值.运行中) {
        const [路由结果, 决策结果] = await Promise.all([
          桥.自有网关.读取('/control/router'),
          桥.自有网关.读取('/control/routing/decisions?limit=20')
        ])
        const 路由数据 = 路由结果.数据 as { router?: 路由器配置; revision?: number }
        const 决策数据 = 决策结果.数据 as { decisions?: 路由决策[] }
        if (路由数据.router) 设路由(路由数据.router)
        设决策(Array.isArray(决策数据.decisions) ? 决策数据.decisions : [])
        设版本(Number(路由数据.revision) || 0)
      }
    } catch (原因) {
      设错误(错误文本(原因))
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  const 启动并同步 = async () => {
    设忙('sync')
    设错误('')
    try {
      await 桥.自有网关.启动()
      await 桥.自有网关.同步()
      await 刷新()
      属性.提示('成功', '网关已启动，模型库已同步')
    } catch (原因) {
      设错误(错误文本(原因))
      属性.提示('错误', '网关启动或同步失败')
    } finally {
      设忙('')
    }
  }

  const 改网关聊天 = async (开: boolean) => {
    await 属性.保存({
      自有网关: {
        ...属性.设.自有网关,
        常规: { ...属性.设.自有网关.常规, 使用网关聊天: 开 }
      }
    })
  }

  const 改路由 = async (补丁: Record<string, unknown>) => {
    设忙('router')
    设错误('')
    try {
      const 查询 = 版本 > 0 ? `?revision=${encodeURIComponent(String(版本))}` : ''
      const 结果 = await 桥.自有网关.写入(`/control/router${查询}`, 'PATCH', 补丁)
      const 数据 = 结果.数据 as { router?: 路由器配置; revision?: number }
      if (数据.router) 设路由(数据.router)
      设版本(Number(数据.revision) || 0)
    } catch (原因) {
      设错误(错误文本(原因))
    } finally {
      设忙('')
    }
  }

  const 运行中 = Boolean(状态?.运行中)
  return (
    <>
      {是('网关聊天') ? (
      <卡
        标题="网关聊天"
        说明="打开后，云端对话统一交给本机网关转发；自动路由开启时由网关选模型，关闭时固定使用当前模型。"
        右={<span className="x-路由徽标" data-态={运行中 ? '通' : '断'}>{运行中 ? `运行中 · ${状态?.版本 || ''}` : '未运行'}</span>}
      >
        <行
          标题="使用网关聊天"
          说明="关闭后回到模型中枢直连供应商；关闭不影响网关自身的控制面。"
          控件={<开关钮 开={Boolean(属性.设.自有网关.常规.使用网关聊天)} 改={(值) => void 改网关聊天(值)} />}
        />
        <行
          标题="自动路由"
          说明="开启后请求以 app-current 交给网关，由信号选择模型；关闭后固定使用模型选择器里的当前模型，仍经网关转发。"
          控件={
            <开关钮
              开={属性.设.自有网关.常规.网关自动路由 !== false}
              改={(值) =>
                void 属性.保存({
                  自有网关: {
                    ...属性.设.自有网关,
                    常规: { ...属性.设.自有网关.常规, 网关自动路由: 值 }
                  }
                })
              }
            />
          }
        />
        <div className="x-路由工具条">
          <button type="button" className="x-按钮 x-小钮" disabled={忙 !== ''} onClick={() => void 启动并同步()}>
            {忙 === 'sync' ? '正在启动…' : '启动并同步模型库'}
          </button>
          <button type="button" className="x-按钮 x-小钮" disabled={忙 !== ''} onClick={() => void 刷新()}>
            刷新
          </button>
          <span className="x-路由注">地址：{状态?.地址 || '—'}</span>
        </div>
        {错误 ? <div className="x-设置空">操作失败：{错误}</div> : null}
      </卡>
      ) : null}

      {是('自动路由') ? (
      <卡
        标题="路由策略"
        说明="规则分类直接参与路由；影子分类只写日志，不改变线上选择。当前不做硬预算拦截，预算只观测。"
        右={<span className="x-路由徽标" data-态={路由?.enabled ? '通' : '断'}>配置 r{版本}</span>}
      >
        <行
          标题="启用分类路由"
          说明="关闭后所有自动请求走默认目标，不再按意图分流。"
          控件={<开关钮 开={Boolean(路由?.enabled)} 禁用={!路由 || 忙 !== ''} 改={(值) => void 改路由({ enabled: 值 })} />}
        />
        <行
          标题="规则分类"
          说明="只用本机规则判断 code / reasoning / creative / simple，不调用额外模型。"
          控件={<开关钮 开={Boolean(路由?.smart_classify)} 禁用={!路由 || 忙 !== ''} 改={(值) => void 改路由({ smart_classify: 值 })} />}
        />
        <行
          标题="影子分类"
          说明="第二套线性打分只记录到决策日志；当前不会替换规则分类。"
          控件={<开关钮 开={Boolean(路由?.shadow_classify)} 禁用={!路由 || 忙 !== ''} 改={(值) => void 改路由({ shadow_classify: 值 })} />}
        />
        <行
          标题="受控级联"
          说明="默认关闭。非流式先试轻量目标，超时或失败立即回主链路；流式不做缓冲回放，置信度达标时直接首选轻量目标，失败按候选回退。"
          控件={<开关钮 开={Boolean(路由?.cascade?.enabled)} 禁用={!路由 || 忙 !== ''} 改={(值) => void 改路由({ cascade: { ...路由?.cascade, enabled: 值, mode: 值 ? 'preflight' : 'off' } })} />}
        />
        <div className="x-路由注">网关观测：{路由?.observation?.enabled ? `开启，请求、流式会话、Provider 事件与路由决策保留 ${路由.observation.retention_days} 天` : '已关闭'}</div>
      </卡>
      ) : null}

      {是('决策日志') ? (
      <卡
        标题="最近路由决策"
        说明={`按 request_id 记录本轮意图、影子意图、候选与实际结果；共 ${决策.length} 条。`}
        右={<button type="button" className="x-按钮 x-小钮" disabled={忙 !== ''} onClick={() => void 刷新()}>刷新日志</button>}
      >
        {决策.length === 0 ? (
          <div className="x-设置空">{运行中 ? '还没有路由决策；发一条对话后会自动出现。' : '网关未运行，暂无日志。'}</div>
        ) : (
          <div className="x-路由表" role="table" aria-label="最近路由决策">
            <div className="x-路由表头" role="row">
              <span>时间</span><span>模式</span><span>意图</span><span>影子</span><span>选中</span><span>结果</span>
            </div>
            {决策.map((项) => (
              <div className="x-路由表行" role="row" key={项.request_id} title={项.request_id}>
                <span>{时间(项.created_at)}</span>
                <span>{项.mode}</span>
                <span>{项.intent} · {百分比(项.confidence)}</span>
                <span>{项.shadow_intent || '—'} · {百分比(项.shadow_confidence)}</span>
                <span>{项.selected || '—'}</span>
                <span data-态={项.outcome === 'success' ? '通' : 项.outcome === 'cache_hit' ? '缓' : '断'}>{项.outcome || 'pending'}</span>
              </div>
            ))}
          </div>
        )}
      </卡>
      ) : null}
    </>
  )
}


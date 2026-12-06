import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { app } from 'electron'
import { 取能力 } from '../内核/能力'
import { 数据子目录 } from '../数据层/数据根'
import { 导出Grpc追踪 } from './otlp'

// 设置能力经内核派发，调用方 '诊断'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '诊断')

interface 导出结果 {
  ok: boolean
  message: string
}

function 追踪标识(): string {
  return crypto.randomBytes(16).toString('hex')
}

function 片段标识(): string {
  return crypto.randomBytes(8).toString('hex')
}

/**
 * 按 OTLP/HTTP JSON 协议发送一条 span。
 * grpc 端点无法用 JSON 直接投递，这里明确返回不支持，而不是假装成功。
 */
export async function 导出诊断事件(名称: string, 属性: Record<string, unknown> = {}): Promise<导出结果> {
  const 设置 = 读取设置()
  const 诊断 = 设置.开放爪.诊断
  if (!设置.开放爪.常规.启用诊断) return { ok: false, message: '诊断信息未启用' }

  const 日志目录 = 数据子目录('数据', '日志')
  try {
    fs.mkdirSync(日志目录, { recursive: true })
    fs.appendFileSync(
      path.join(日志目录, '诊断.log'),
      `${new Date().toISOString()} ${名称} ${JSON.stringify(属性)}\n`,
      'utf-8'
    )
  } catch {
    // 本地日志失败不阻断远端导出
  }

  const 端点 = String(诊断.OpenTelemetry端点 || '').trim()
  if (!端点) return { ok: true, message: '已写入本地诊断日志（未配置 OpenTelemetry 端点）' }
  if (诊断.OpenTelemetry协议 === 'grpc') {
    return 导出Grpc追踪(端点, 名称, 属性)
  }

  const 地址 = /\/v1\/traces\/?$/.test(端点) ? 端点.replace(/\/$/, '') : `${端点.replace(/\/$/, '')}/v1/traces`
  const 现在 = Date.now()
  const 负载 = {
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'xiaom-desktop' } },
            { key: 'service.version', value: { stringValue: app.getVersion() } }
          ]
        },
        scopeSpans: [
          {
            scope: { name: 'xiaom' },
            spans: [
              {
                traceId: 追踪标识(),
                spanId: 片段标识(),
                name: 名称,
                kind: 1,
                startTimeUnixNano: String(现在 * 1_000_000),
                endTimeUnixNano: String((现在 + 1) * 1_000_000),
                attributes: Object.entries(属性).map(([键, 值]) => ({
                  key: 键,
                  value:
                    typeof 值 === 'number'
                      ? { doubleValue: 值 }
                      : typeof 值 === 'boolean'
                        ? { boolValue: 值 }
                        : { stringValue: String(值 ?? '') }
                }))
              }
            ]
          }
        ]
      }
    ]
  }
  try {
    const 响应 = await fetch(地址, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(负载)
    })
    return {
      ok: 响应.ok,
      message: 响应.ok ? `已导出到 ${地址}` : `OTLP 导出失败：HTTP ${响应.status}`
    }
  } catch (错误) {
    return { ok: false, message: `OTLP 导出失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

export function 诊断导出状态(): { 启用: boolean; 协议: string; 端点: string; 说明: string } {
  const 设置 = 读取设置()
  const 诊断 = 设置.开放爪.诊断
  const 端点 = String(诊断.OpenTelemetry端点 || '').trim()
  const 说明 = !设置.开放爪.常规.启用诊断
    ? '未启用：不写诊断日志，也不导出 OpenTelemetry'
    : !端点
      ? '启用中：本地诊断日志始终写入；配置端点后才会导出 OpenTelemetry'
      : 诊断.OpenTelemetry协议 === 'grpc'
        ? `启用中：本地诊断日志 + OTLP/gRPC 到 ${端点}`
        : `启用中：本地诊断日志 + OTLP/HTTP JSON 到 ${端点}`
  return {
    启用: 设置.开放爪.常规.启用诊断,
    协议: 诊断.OpenTelemetry协议,
    端点: 诊断.OpenTelemetry端点,
    说明
  }
}

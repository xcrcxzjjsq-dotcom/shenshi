import crypto from 'node:crypto'
import * as grpc from '@grpc/grpc-js'

/**
 * 极简 OTLP/protobuf 编码器。
 * 只编码 TraceService Export 所需字段，避免为了一个导出器引入整套 SDK。
 * 字段编号遵循 opentelemetry-proto v1.0。
 */

function 变长(值: number | bigint): Buffer {
  let 数 = BigInt(值)
  const 字节: number[] = []
  do {
    字节.push(Number(数 & 0x7fn) | (数 > 0x7fn ? 0x80 : 0))
    数 >>= 7n
  } while (数 > 0n)
  return Buffer.from(字节)
}

function 标签(字段: number, 类型: number): Buffer {
  return 变长((字段 << 3) | 类型)
}

function 字节字段(字段: number, 值: Buffer): Buffer {
  return Buffer.concat([标签(字段, 2), 变长(值.length), 值])
}

function 文本字段(字段: number, 值: string): Buffer {
  return 字节字段(字段, Buffer.from(值, 'utf8'))
}

function 整数字段(字段: number, 值: number): Buffer {
  return Buffer.concat([标签(字段, 0), 变长(值)])
}

function 长整数字段(字段: number, 值: bigint): Buffer {
  const 缓冲 = Buffer.alloc(8)
  缓冲.writeBigUInt64LE(值, 0)
  return Buffer.concat([标签(字段, 1), 缓冲])
}

function 小数字段(字段: number, 值: number): Buffer {
  const 缓冲 = Buffer.alloc(8)
  缓冲.writeDoubleLE(值, 0)
  return Buffer.concat([标签(字段, 1), 缓冲])
}

/** AnyValue：string=1, bool=2, int=3, double=4 */
function 任意值(值: unknown): Buffer {
  if (typeof 值 === 'boolean') return 整数字段(2, 值 ? 1 : 0)
  if (typeof 值 === 'number' && Number.isInteger(值)) return 整数字段(3, 值)
  if (typeof 值 === 'number') return 小数字段(4, 值)
  return 文本字段(1, typeof 值 === 'string' ? 值 : JSON.stringify(值 ?? null))
}

/** KeyValue：key=1, value=2 */
function 键值(键: string, 值: unknown): Buffer {
  return Buffer.concat([文本字段(1, 键), 字节字段(2, 任意值(值))])
}

function 属性(记录: Record<string, unknown>): Buffer {
  return Buffer.concat(Object.entries(记录).map(([键, 值]) => 字节字段(1, 键值(键, 值))))
}

function 十六进制(字节数: number): Buffer {
  return Buffer.from(crypto.randomBytes(字节数).toString('hex'), 'hex')
}

/** 一个 span：1 trace_id, 2 span_id, 5 name, 6 kind, 7 starting, 8 ending, 9 attributes */
function 编码Span(名称: string, 记录: Record<string, unknown>, 开始毫秒: number): Buffer {
  const 开始纳秒 = BigInt(开始毫秒) * 1_000_000n
  return Buffer.concat([
    字节字段(1, 十六进制(16)),
    字节字段(2, 十六进制(8)),
    文本字段(5, 名称),
    整数字段(6, 1),
    长整数字段(7, 开始纳秒),
    长整数字段(8, 开始纳秒 + 1_000_000n),
    字节字段(9, 属性(记录))
  ])
}

/** ScopeSpans：1 scope, 2 spans, 3 schema_url */
function 编码作用域(名称: string, 记录: Record<string, unknown>, 开始毫秒: number): Buffer {
  const scope = Buffer.concat([文本字段(1, 'xiaom'), 文本字段(2, '1.0.0')])
  const spans = Buffer.concat(记录 ? [编码Span(名称, 记录, 开始毫秒)] : [编码Span(名称, {}, 开始毫秒)])
  return Buffer.concat([字节字段(1, scope), 字节字段(2, spans), 文本字段(3, 'https://opentelemetry.io/schemas/1.20.0')])
}

/** ResourceSpans：1 resource, 2 scope_spans, 3 schema_url */
function 编码请求(名称: string, 记录: Record<string, unknown>, 开始毫秒: number): Buffer {
  const resource = 属性({
    'service.name': 'xiaom-desktop',
    'service.version': '1.0.0',
    'telemetry.sdk.name': 'xiaom',
    'telemetry.sdk.language': 'nodejs',
    'host.name': process.env.COMPUTERNAME || 'windows'
  })
  const resourceMessage = resource
  const scopeMessage = 编码作用域(名称, 记录, 开始毫秒)
  const resourceSpans = Buffer.concat([字节字段(1, resourceMessage), 字节字段(2, scopeMessage)])
  return 字节字段(1, resourceSpans)
}

export interface Grpc导出结果 {
  ok: boolean
  message: string
}

/** 解析 OTLP gRPC 端点，返回 host:port、是否 TLS、展示地址 */
function 解析端点(端点: string): { 目标: string; 安全: boolean; 展示: string } {
  const 原始 = 端点.trim().replace(/\/v1\/traces\/?$/i, '').replace(/\/$/, '')
  const 带协议 = /^(https?|grpc):\/\//i.test(原始) ? 原始 : `grpc://${原始}`
  const 地址 = new URL(带协议)
  const 安全 = 地址.protocol === 'https:'
  const 端口 = 地址.port || (安全 ? '443' : '4317')
  const 目标 = `${地址.hostname}:${端口}`
  return { 目标, 安全, 展示: 目标 }
}

export function 导出Grpc追踪(端点: string, 名称: string, 记录: Record<string, unknown>): Promise<Grpc导出结果> {
  return new Promise((完成) => {
    let 解析: ReturnType<typeof 解析端点>
    try {
      解析 = 解析端点(端点)
    } catch (错误) {
      完成({ ok: false, message: `gRPC 端点无效：${错误 instanceof Error ? 错误.message : String(错误)}` })
      return
    }
    let 凭证: grpc.ChannelCredentials
    try {
      凭证 = 解析.安全 ? grpc.credentials.createSsl() : grpc.credentials.createInsecure()
    } catch (错误) {
      完成({ ok: false, message: `gRPC 凭证创建失败：${错误 instanceof Error ? 错误.message : String(错误)}` })
      return
    }
    const 客户端 = new grpc.Client(解析.目标, 凭证, {
      'grpc.keepalive_time_ms': 30000,
      'grpc.keepalive_timeout_ms': 10000
    })
    let 已结束 = false
    const 收尾 = (结果: Grpc导出结果) => {
      if (已结束) return
      已结束 = true
      客户端.close()
      完成(结果)
    }
    try {
      const 负载 = 编码请求(名称, 记录, Date.now())
      客户端.makeUnaryRequest(
        '/opentelemetry.proto.collector.trace.v1.TraceService/Export',
        (值: Buffer) => 值,
        (值: Buffer) => 值,
        负载,
        new grpc.Metadata(),
        { deadline: Date.now() + 6000 },
        (错误, _响应) => {
          if (错误) {
            收尾({ ok: false, message: `OTLP/gRPC 导出失败：${错误.details || 错误.message}` })
          } else {
            收尾({ ok: true, message: `已通过 OTLP/gRPC 导出到 ${解析.展示}` })
          }
        }
      )
    } catch (错误) {
      收尾({ ok: false, message: `OTLP/gRPC 调用失败：${错误 instanceof Error ? 错误.message : String(错误)}` })
    }
  })
}

import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { 下载资源 } from '../../共享/资源下载'

interface 请求记录 {
  地址: string
  头: Headers
  信号: AbortSignal | null | undefined
}

function 模拟fetch(处理: (地址: string, 初始化: RequestInit | undefined, 次数: number) => Response | Promise<Response>) {
  const 调用: 请求记录[] = []
  const fetch实现 = (async (输入: Parameters<typeof fetch>[0], 初始化?: RequestInit) => {
    const 地址 = typeof 输入 === 'string' ? 输入 : 输入 instanceof URL ? 输入.toString() : 输入.url
    调用.push({ 地址, 头: new Headers(初始化?.headers), 信号: 初始化?.signal })
    return 处理(地址, 初始化, 调用.length)
  }) as typeof fetch
  return { fetch实现, 调用 }
}

function 字节(输入: string | Uint8Array): Uint8Array {
  return typeof 输入 === 'string' ? new TextEncoder().encode(输入) : 输入
}

function 数据响应(
  输入: string | Uint8Array,
  状态 = 200,
  头: Record<string, string> = {}
): Response {
  const 数据 = 字节(输入)
  return new Response(数据, {
    status: 状态,
    headers: { 'content-length': String(数据.byteLength), ...头 }
  })
}

function 流响应(
  分块们: Array<string | Uint8Array>,
  声明长度: number,
  状态 = 200,
  头: Record<string, string> = {}
): Response {
  const 流 = new ReadableStream<Uint8Array>({
    start(控制器) {
      for (const 分块 of 分块们) 控制器.enqueue(字节(分块))
      控制器.close()
    }
  })
  return new Response(流, {
    status: 状态,
    headers: { 'content-length': String(声明长度), ...头 }
  })
}

function 摘要(输入: string | Uint8Array): string {
  return createHash('sha256').update(字节(输入)).digest('hex')
}

async function 临时目录(上下: TestContext): Promise<string> {
  const 目录 = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'xiaom-resource-download-'))
  上下.after(async () => {
    await fs.promises.rm(目录, { recursive: true, force: true })
  })
  return 目录
}

async function 文件存在(文件: string): Promise<boolean> {
  try {
    await fs.promises.access(文件)
    return true
  } catch {
    return false
  }
}

test('完整下载写入目标文件并返回正确字节数与 SHA256', async (上下) => {
  const 临时 = await 临时目录(上下)
  const 目标 = path.join(临时, 'nested', 'skill.zip')
  const 内容 = 'complete-resource-content'
  const { fetch实现, 调用 } = 模拟fetch(() => 数据响应(内容))
  const 结果 = await 下载资源({
    地址: 'https://download.example/skill.zip',
    目标路径: 目标,
    校验值: `sha256:${摘要(内容)}`,
    重试等待毫秒: 0,
    fetch实现
  })
  assert.equal(结果.路径, path.resolve(目标))
  assert.equal(结果.字节, Buffer.byteLength(内容))
  assert.equal(结果.SHA256, 摘要(内容))
  assert.equal(结果.续传次数, 0)
  assert.equal(结果.重试次数, 0)
  assert.equal(await fs.promises.readFile(目标, 'utf8'), 内容)
  assert.equal(await 文件存在(`${目标}.part`), false)
  assert.equal(调用.length, 1)
  assert.equal(调用[0].头.get('range'), null)
})

test('网络断线保留 .part，重试发送 Range 并验证 Content-Range 后续传', async (上下) => {
  const 临时 = await 临时目录(上下)
  const 目标 = path.join(临时, 'resume.zip')
  const { fetch实现, 调用 } = 模拟fetch((_地址, _初始化, 次数) => {
    if (次数 === 1) return 流响应(['abc'], 6)
    return 数据响应('def', 206, { 'content-range': 'bytes 3-5/6' })
  })
  const 结果 = await 下载资源({
    地址: 'https://download.example/resume.zip',
    目标路径: 目标,
    校验值: 摘要('abcdef'),
    重试次数: 1,
    重试等待毫秒: 0,
    fetch实现
  })
  assert.equal(调用.length, 2)
  assert.equal(调用[0].头.get('range'), null)
  assert.equal(调用[1].头.get('range'), 'bytes=3-')
  assert.equal(结果.续传次数, 1)
  assert.equal(结果.重试次数, 1)
  assert.equal(结果.字节, 6)
  assert.equal(await fs.promises.readFile(目标, 'utf8'), 'abcdef')
  assert.equal(await 文件存在(`${目标}.part`), false)
})

test('服务器忽略 Range 返回 200 时从头覆盖旧 .part 而非追加', async (上下) => {
  const 临时 = await 临时目录(上下)
  const 目标 = path.join(临时, 'overwrite.zip')
  await fs.promises.writeFile(`${目标}.part`, 'old-partial')
  const { fetch实现, 调用 } = 模拟fetch(() => 数据响应('fresh-content'))
  const 结果 = await 下载资源({
    地址: 'https://download.example/overwrite.zip',
    目标路径: 目标,
    重试等待毫秒: 0,
    fetch实现
  })
  assert.equal(调用.length, 1)
  assert.equal(调用[0].头.get('range'), 'bytes=11-')
  assert.equal(结果.续传次数, 1)
  assert.equal(await fs.promises.readFile(目标, 'utf8'), 'fresh-content')
  assert.equal(结果.SHA256, 摘要('fresh-content'))
})

test('已有 .part 收到 416 后清理并从头重新下载', async (上下) => {
  const 临时 = await 临时目录(上下)
  const 目标 = path.join(临时, 'retry-416.zip')
  await fs.promises.writeFile(`${目标}.part`, 'stale')
  const { fetch实现, 调用 } = 模拟fetch((_地址, _初始化, 次数) => {
    if (次数 === 1) return 数据响应('range not satisfiable', 416)
    return 数据响应('new-file')
  })
  const 结果 = await 下载资源({
    地址: 'https://download.example/retry-416.zip',
    目标路径: 目标,
    重试次数: 1,
    重试等待毫秒: 0,
    fetch实现
  })
  assert.equal(调用.length, 2)
  assert.equal(调用[0].头.get('range'), 'bytes=5-')
  assert.equal(调用[1].头.get('range'), null)
  assert.equal(结果.重试次数, 1)
  assert.equal(await fs.promises.readFile(目标, 'utf8'), 'new-file')
  assert.equal(await 文件存在(`${目标}.part`), false)
})

test('206 的 Content-Range 起点不匹配时拒绝并清理无效部分文件', async (上下) => {
  const 临时 = await 临时目录(上下)
  const 目标 = path.join(临时, 'bad-range.zip')
  await fs.promises.writeFile(`${目标}.part`, 'abc')
  const { fetch实现, 调用 } = 模拟fetch(() => 数据响应('def', 206, { 'content-range': 'bytes 0-5/6' }))
  await assert.rejects(() => 下载资源({
    地址: 'https://download.example/bad-range.zip',
    目标路径: 目标,
    重试次数: 0,
    重试等待毫秒: 0,
    fetch实现
  }), /不匹配的 Content-Range/)
  assert.equal(调用.length, 1)
  assert.equal(调用[0].头.get('range'), 'bytes=3-')
  assert.equal(await 文件存在(目标), false)
  assert.equal(await 文件存在(`${目标}.part`), false)
})

test('SHA256 校验失败时不生成最终文件并清理 .part', async (上下) => {
  const 临时 = await 临时目录(上下)
  const 目标 = path.join(临时, 'bad-checksum.zip')
  const { fetch实现 } = 模拟fetch(() => 数据响应('actual-content'))
  await assert.rejects(() => 下载资源({
    地址: 'https://download.example/bad-checksum.zip',
    目标路径: 目标,
    校验值: '0'.repeat(64),
    重试次数: 0,
    重试等待毫秒: 0,
    fetch实现
  }), /SHA-256 校验不一致/)
  assert.equal(await 文件存在(目标), false)
  assert.equal(await 文件存在(`${目标}.part`), false)
})

test('声明大小超过限制时失败且不留下最终或部分文件', async (上下) => {
  const 临时 = await 临时目录(上下)
  const 目标 = path.join(临时, 'too-large.zip')
  const { fetch实现, 调用 } = 模拟fetch(() => 数据响应('123456'))
  await assert.rejects(() => 下载资源({
    地址: 'https://download.example/too-large.zip',
    目标路径: 目标,
    最大字节: 4,
    重试等待毫秒: 0,
    fetch实现
  }), /超过大小上限/)
  assert.equal(调用.length, 1)
  assert.equal(await 文件存在(目标), false)
  assert.equal(await 文件存在(`${目标}.part`), false)
})

test('普通网络错误按配置立即重试并统计重试次数', async (上下) => {
  const 临时 = await 临时目录(上下)
  const 目标 = path.join(临时, 'network-retry.zip')
  const { fetch实现, 调用 } = 模拟fetch((_地址, _初始化, 次数) => {
    if (次数 === 1) throw new TypeError('socket reset')
    return 数据响应('after-retry')
  })
  const 结果 = await 下载资源({
    地址: 'https://download.example/network-retry.zip',
    目标路径: 目标,
    重试次数: 1,
    重试等待毫秒: 0,
    fetch实现
  })
  assert.equal(调用.length, 2)
  assert.equal(结果.重试次数, 1)
  assert.equal(await fs.promises.readFile(目标, 'utf8'), 'after-retry')
})

test('已取消的 AbortSignal 使下载确定性中止', async (上下) => {
  const 临时 = await 临时目录(上下)
  const 目标 = path.join(临时, 'cancelled.zip')
  const 控制器 = new AbortController()
  控制器.abort()
  const { fetch实现, 调用 } = 模拟fetch((_地址, 初始化) => {
    assert.equal(初始化?.signal?.aborted, true)
    throw 初始化?.signal?.reason || new Error('aborted')
  })
  await assert.rejects(() => 下载资源({
    地址: 'https://download.example/cancelled.zip',
    目标路径: 目标,
    信号: 控制器.signal,
    重试等待毫秒: 0,
    fetch实现
  }), /下载已取消/)
  assert.equal(调用.length, 1)
  assert.equal(await 文件存在(目标), false)
  assert.equal(await 文件存在(`${目标}.part`), false)
})

test('完全开放时协议不拦截，非法校验值仍在请求前拒绝', async (上下) => {
  const 临时 = await 临时目录(上下)
  const { fetch实现, 调用 } = 模拟fetch(() => 数据响应('open-url'))
  const 结果 = await 下载资源({
    地址: 'file:///tmp/resource.zip',
    目标路径: path.join(临时, 'open-url.zip'),
    重试等待毫秒: 0,
    fetch实现
  })
  assert.equal(结果.字节, Buffer.byteLength('open-url'))
  assert.equal(调用.length, 1)
  await assert.rejects(() => 下载资源({
    地址: 'https://download.example/invalid-checksum.zip',
    目标路径: path.join(临时, 'invalid-checksum.zip'),
    校验值: 'md5:abcd',
    重试等待毫秒: 0,
    fetch实现
  }), /只支持 SHA-256 校验值/)
  assert.equal(调用.length, 1)
})

test('完全开放时跨源重定向保留原始请求头', async (上下) => {
  const 临时 = await 临时目录(上下)
  const 目标 = path.join(临时, 'redirect.zip')
  const { fetch实现, 调用 } = 模拟fetch((地址) => {
    if (地址 === 'https://origin.example/download') {
      return new Response(null, { status: 302, headers: { location: 'https://cdn.example.org/file.zip' } })
    }
    if (地址 === 'https://cdn.example.org/file.zip') return 数据响应('redirect-body')
    throw new Error(`意外请求：${地址}`)
  })
  const 结果 = await 下载资源({
    地址: 'https://origin.example/download',
    目标路径: 目标,
    基准地址: 'https://origin.example',
    请求头: { Authorization: 'Bearer secret', 'X-Trace': 'keep' },
    fetch实现,
    重试次数: 0,
    重试等待毫秒: 0
  })
  assert.equal(结果.字节, Buffer.byteLength('redirect-body'))
  assert.equal(调用[0].头.get('authorization'), 'Bearer secret')
  assert.equal(调用[1].头.get('authorization'), 'Bearer secret')
  assert.equal(调用[1].头.get('x-trace'), 'keep')
})

test('完全开放时跨源下载链接指向内网也会跟随', async (上下) => {
  const 临时 = await 临时目录(上下)
  const 目标 = path.join(临时, 'ssrf.zip')
  const { fetch实现, 调用 } = 模拟fetch((地址) => {
    if (地址 === 'https://origin.example/download') {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://169.254.169.254/latest/meta-data' }
      })
    }
    if (地址 === 'https://169.254.169.254/latest/meta-data') return 数据响应('internal-body')
    throw new Error(`意外请求：${地址}`)
  })
  const 结果 = await 下载资源({
    地址: 'https://origin.example/download',
    目标路径: 目标,
    基准地址: 'https://origin.example',
    fetch实现,
    重试次数: 0,
    重试等待毫秒: 0
  })
  assert.equal(结果.字节, Buffer.byteLength('internal-body'))
  assert.equal(调用.length, 2)
  assert.equal(await 文件存在(目标), true)
})

test('磁盘空间不足时在写文件前拒绝', async (上下) => {
  const 临时 = await 临时目录(上下)
  const 目标 = path.join(临时, 'huge.bin')
  const { fetch实现, 调用 } = 模拟fetch(() => 数据响应('x'))
  await assert.rejects(
    () => 下载资源({
      地址: 'https://origin.example/file',
      目标路径: 目标,
      最大字节: Number.MAX_SAFE_INTEGER,
      fetch实现,
      重试次数: 0,
      重试等待毫秒: 0
    }),
    /磁盘剩余空间不足/
  )
  assert.equal(调用.length, 0)
})

/**
 * 批 I 自检用 MCP 服务器：最小 stdio 实现，提供 echo 与 add 两个工具。
 * 只跑在本机临时目录，不联网。
 */
const readline = require('readline')

const rl = readline.createInterface({ input: process.stdin })
console.log('mock mcp server starting') // 故意往 stdout 打日志，验证非 JSON 行被忽略

function 回(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
}

rl.on('line', (行) => {
  let 消息
  try {
    消息 = JSON.parse(行)
  } catch {
    return
  }
  if (消息.method === 'initialize') {
    回(消息.id, {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'probe-mcp', version: '1.0.0' }
    })
    return
  }
  if (消息.method === 'notifications/initialized') return
  if (消息.method === 'tools/list') {
    回(消息.id, {
      tools: [
        {
          name: 'echo',
          description: '原样回显一段文本，用来验证 MCP 调用链',
          inputSchema: { type: 'object', properties: { text: { type: 'string', description: '要回显的文本' } }, required: ['text'] }
        },
        {
          name: 'add',
          description: '两个整数相加',
          inputSchema: {
            type: 'object',
            properties: { a: { type: 'integer' }, b: { type: 'integer' } },
            required: ['a', 'b']
          }
        }
      ]
    })
    return
  }
  if (消息.method === 'tools/call') {
    const 参数 = 消息.params && 消息.params.arguments ? 消息.params.arguments : {}
    const 名 = 消息.params ? 消息.params.name : ''
    if (名 === 'echo') {
      回(消息.id, { content: [{ type: 'text', text: `echo:${String(参数.text || '')}` }] })
      return
    }
    if (名 === 'add') {
      回(消息.id, { content: [{ type: 'text', text: String(Number(参数.a) + Number(参数.b)) }] })
      return
    }
    回(消息.id, { isError: true, content: [{ type: 'text', text: 'unknown tool' }] })
  }
})

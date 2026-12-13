// 测试用最小 LSP 服务器：只实现初始化、悬停、补全、定义和关闭
import process from 'node:process'
import { pathToFileURL } from 'node:url'

let 缓冲 = Buffer.alloc(0)
let 文件 = ''

function 写(包) {
  const 体 = Buffer.from(JSON.stringify(包), 'utf8')
  process.stdout.write(`Content-Length: ${体.length}\r\n\r\n`)
  process.stdout.write(体)
}

function 处理(包) {
  if (包.method === 'textDocument/didOpen') {
    文件 = decodeURIComponent(new URL(包.params.textDocument.uri).pathname).replace(/^\/([A-Za-z]:)/, '$1')
    写({
      jsonrpc: '2.0',
      method: 'textDocument/publishDiagnostics',
      params: {
        uri: 包.params.textDocument.uri,
        diagnostics: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, severity: 1, code: 100, message: '假诊断' }]
      }
    })
    return
  }
  if (包.id === undefined) return
  if (包.method === 'initialize') {
    写({ jsonrpc: '2.0', id: 包.id, result: { capabilities: { hoverProvider: true, completionProvider: {}, definitionProvider: true } } })
    return
  }
  if (包.method === 'shutdown') {
    写({ jsonrpc: '2.0', id: 包.id, result: null })
    return
  }
  if (包.method === 'textDocument/hover') {
    写({ jsonrpc: '2.0', id: 包.id, result: { contents: { kind: 'markdown', value: '**假服务器**\n\n悬停成功' } } })
    return
  }
  if (包.method === 'textDocument/completion') {
    写({ jsonrpc: '2.0', id: 包.id, result: { isIncomplete: false, items: [{ label: '示例方法', kind: 2, detail: 'string' }] } })
    return
  }
  if (包.method === 'textDocument/definition') {
    写({
      jsonrpc: '2.0',
      id: 包.id,
      result: [{ uri: pathToFileURL(文件).href, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 2 } } }]
    })
    return
  }
  if (包.method === 'textDocument/references') {
    写({
      jsonrpc: '2.0',
      id: 包.id,
      result: [
        { uri: pathToFileURL(文件).href, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 2 } } },
        { uri: pathToFileURL(文件).href, range: { start: { line: 1, character: 2 }, end: { line: 1, character: 4 } } }
      ]
    })
    return
  }
  if (包.method === 'textDocument/rename') {
    写({
      jsonrpc: '2.0',
      id: 包.id,
      result: {
        changes: {
          [pathToFileURL(文件).href]: [
            { range: { start: { line: 0, character: 4 }, end: { line: 0, character: 6 } }, newText: 包.params.newName }
          ]
        }
      }
    })
    return
  }
  写({ jsonrpc: '2.0', id: 包.id, result: null })
}

process.stdin.on('data', (块) => {
  缓冲 = Buffer.concat([缓冲, 块])
  for (;;) {
    const 分隔 = 缓冲.indexOf('\r\n\r\n')
    if (分隔 < 0) return
    const 头 = 缓冲.subarray(0, 分隔).toString('ascii')
    const 匹配 = 头.match(/Content-Length:\s*(\d+)/i)
    if (!匹配) {
      缓冲 = 缓冲.subarray(分隔 + 4)
      continue
    }
    const 长度 = Number(匹配[1])
    const 起点 = 分隔 + 4
    if (缓冲.length < 起点 + 长度) return
    const 体 = 缓冲.subarray(起点, 起点 + 长度).toString('utf8')
    缓冲 = 缓冲.subarray(起点 + 长度)
    const 包 = JSON.parse(体)
    if (包.method === 'exit') process.exit(0)
    处理(包)
  }
})

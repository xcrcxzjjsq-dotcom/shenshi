// 本机更新源：把一个目录（默认 发布包）以只读静态文件方式暴露给神识更新检查。
// 仅用于本机回环测试；程序本身只允许 https，127.0.0.1/localhost 的 http 是开发例外。
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const 根目录 = path.resolve(process.argv[2] || '发布包')
const 端口 = Number(process.env.UPDATE_PORT || 19000)
const 主机 = '127.0.0.1'

const 类型表 = {
  '.json': 'application/json; charset=utf-8',
  '.exe': 'application/vnd.microsoft.portable-executable',
  '.blockmap': 'application/octet-stream',
  '.md': 'text/markdown; charset=utf-8'
}

const 服务 = http.createServer((请求, 响应) => {
  if (请求.method !== 'GET' && 请求.method !== 'HEAD') {
    响应.writeHead(405, { Allow: 'GET, HEAD' })
    响应.end('只支持 GET/HEAD')
    return
  }
  let 路径名
  try {
    路径名 = decodeURIComponent(new URL(请求.url || '/', `http://${主机}:${端口}`).pathname)
  } catch {
    响应.writeHead(400)
    响应.end('路径不合法')
    return
  }
  const 目标 = path.resolve(根目录, `.${路径名}`)
  if (目标 !== 根目录 && !目标.startsWith(`${根目录}${path.sep}`)) {
    响应.writeHead(403)
    响应.end('越界路径已拒绝')
    return
  }
  let 信息
  try {
    信息 = fs.statSync(目标)
  } catch {
    响应.writeHead(404, { 'Cache-Control': 'no-store' })
    响应.end('文件不存在')
    return
  }
  if (!信息.isFile()) {
    响应.writeHead(404, { 'Cache-Control': 'no-store' })
    响应.end('不是文件')
    return
  }
  const 类型 = 类型表[path.extname(目标).toLowerCase()] || 'application/octet-stream'
  响应.writeHead(200, {
    'Content-Type': 类型,
    'Content-Length': 信息.size,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  })
  if (请求.method === 'HEAD') {
    响应.end()
    return
  }
  fs.createReadStream(目标)
    .on('error', () => {
      if (!响应.headersSent) 响应.writeHead(500)
      响应.destroy()
    })
    .pipe(响应)
})

服务.listen(端口, 主机, () => {
  console.log(`本机更新源：http://${主机}:${端口}/latest.json`)
  console.log(`目录：${根目录}`)
})

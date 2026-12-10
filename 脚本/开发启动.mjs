import { createRequire } from 'node:module'
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const require = createRequire(import.meta.url)
const 项目根 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

console.log('[神识] 编译主进程（tsc）…')
execSync('npx tsc -p tsconfig.main.json', { cwd: 项目根, stdio: 'inherit' })

const 服务 = await createServer({ configFile: path.join(项目根, 'vite.config.mts') })
await 服务.listen()

const 地址 = 服务.resolvedUrls?.local?.[0] ?? 'http://127.0.0.1:5273/'
console.log(`[神识] 渲染进程开发服务已启动：${地址}`)

const electronPath = require('electron')
const 子进程 = spawn(electronPath, ['.', '--remote-debugging-port=9223'], {
  cwd: 项目根,
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_DEV_SERVER_URL: 地址,
    NODE_ENV: 'development'
  }
})

子进程.on('close', async (代码) => {
  try {
    await 服务.close()
  } catch {
    // 关闭失败忽略
  }
  process.exit(代码 ?? 0)
})

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const 测试目录 = path.resolve('.测试输出/测试/七项功能')
const 文件 = fs.existsSync(测试目录)
  ? fs.readdirSync(测试目录).filter((名) => 名.endsWith('.test.js')).sort().map((名) => path.join(测试目录, 名))
  : []

if (文件.length === 0) {
  console.error('没有找到单元测试文件；先运行 tsc -p tsconfig.test.json')
  process.exit(1)
}

const 结果 = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...文件], { stdio: 'inherit' })
process.exit(结果.status ?? 1)

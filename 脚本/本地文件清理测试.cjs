/**
 * 本地模型文件清理安全专项（不启动 Electron）：
 * - 多模型共享目录删除 A 时不能误删 B 的主权重/投影和共享模型信息；
 * - 分片 GGUF 删除首片时清理同组全部分片、投影和独占目录。
 * 运行：node 脚本/本地文件清理测试.cjs
 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const 根目录 = path.join(__dirname, '..')
const { 清理本地模型文件 } = require(path.join(根目录, 'dist-main', '主进程', '本地模型', '文件清理.js'))

const 临时根 = path.join(os.tmpdir(), `xm-clean-${Date.now()}`)
const 仓库 = path.join(临时根, '本地模型')
const 共享目录 = path.join(仓库, 'shared')
const 独占目录 = path.join(仓库, 'split')
fs.mkdirSync(共享目录, { recursive: true })
fs.mkdirSync(独占目录, { recursive: true })

let 失败 = 0
function 查(名称, 条件) {
  console.log(`${条件 ? '✅' : '❌'} ${名称}`)
  if (!条件) 失败 += 1
}
function 写(目录, 名称, 内容 = 'GGUF') {
  fs.writeFileSync(path.join(目录, 名称), Buffer.concat([Buffer.from(内容), Buffer.alloc(64)]))
}
const 有 = (目录, 名称) => fs.existsSync(path.join(目录, 名称))

写(共享目录, 'A-Q4_K_M.gguf')
写(共享目录, 'A-mmproj-F16.gguf')
写(共享目录, 'B-Q4_K_M.gguf')
写(共享目录, 'B-projector-F16.gguf')
写(共享目录, '模型信息.json', '{}')
let 结果 = 清理本地模型文件(path.join(共享目录, 'A-Q4_K_M.gguf'), 仓库)
查('A 主文件被删', !有(共享目录, 'A-Q4_K_M.gguf'))
查('A 投影被删', !有(共享目录, 'A-mmproj-F16.gguf'))
查('B 主文件保留', 有(共享目录, 'B-Q4_K_M.gguf'))
查('B 投影保留', 有(共享目录, 'B-projector-F16.gguf'))
查('共享模型信息保留', 有(共享目录, '模型信息.json'))

写(独占目录, 'C-00001-of-00002.gguf')
写(独占目录, 'C-00002-of-00002.gguf')
写(独占目录, 'C-mmproj-F16.gguf')
写(独占目录, '模型信息.json', '{}')
结果 = 清理本地模型文件(path.join(独占目录, 'C-00001-of-00002.gguf'), 仓库)
查('分片 1 被删', !有(独占目录, 'C-00001-of-00002.gguf'))
查('分片 2 被删', !有(独占目录, 'C-00002-of-00002.gguf'))
查('分片投影被删', !有(独占目录, 'C-mmproj-F16.gguf'))
查('独占模型信息被删', !有(独占目录, '模型信息.json'))
查('空目录被移除', !fs.existsSync(独占目录))
查('清理结果无错误', !结果.错误)

console.log(`结果：${失败 === 0 ? '全部通过' : `${失败} 项失败`}`)
fs.rmSync(临时根, { recursive: true, force: true })
process.exitCode = 失败 === 0 ? 0 : 1

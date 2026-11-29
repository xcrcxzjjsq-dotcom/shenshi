/* review 候选验证：后快照因文件数上限截断时，前有后无的未采集文件被误判「删除」。
 * 确定性纯 node 探针。 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { 取快照, 对比快照 } = require(path.join(process.cwd(), 'dist-main/主进程/引擎/工作区快照.js'))
const 根 = path.join(os.tmpdir(), 'xiaom-review-trunc-' + Date.now())
fs.mkdirSync(根, { recursive: true })
const 总数 = 60
for (let i = 0; i < 总数; i++) fs.writeFileSync(path.join(根, 'f' + String(i).padStart(3, '0') + '.txt'), 'x' + i, 'utf8')
// 前快照：上限 100 采集完整；后快照：上限 30 截断（模拟工作区跨过 5000 阈值被截断）
const 前 = 取快照(根, { 最多文件: 100 })
const 后 = 取快照(根, { 最多文件: 30 })
const diff = 对比快照(前, 后)
console.log('前条目=' + Object.keys(前.条目).length + ' 前截断=' + 前.截断)
console.log('后条目=' + Object.keys(后.条目).length + ' 后截断=' + 后.截断)
console.log('diff统计=' + JSON.stringify(diff.统计))
console.log('删除示例=' + JSON.stringify(diff.删除.slice(0, 3).map(x => x.相对路径)))
const 文件仍存在 = diff.删除.every(x => fs.existsSync(path.join(根, x.相对路径)))
console.log('误判检查：被标删除的文件实际仍存在于磁盘=' + 文件仍存在 + ' 删除数=' + diff.删除.length)
console.log(文件仍存在 && diff.删除.length > 0 ? 'BUG_CONFIRMED 截断导致误判删除' : 'NO_BUG')
fs.rmSync(根, { recursive: true, force: true })
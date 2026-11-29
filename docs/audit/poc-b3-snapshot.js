/* 阶段 2 · B3 单测：工作区快照对比产 diff，独立读盘核验「diff 内容与工作区快照一致」。纯 node。 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { 取快照, 对比快照 } = require('../../dist-main/主进程/引擎/工作区快照.js')

let 失败 = 0
function 断言(条件, 说明) {
  if (条件) { console.log('  PASS ' + 说明) } else { 失败 += 1; console.log('  FAIL ' + 说明) }
}
function 读盘(根, 相对) { return fs.readFileSync(path.join(根, 相对), 'utf8') }

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-b3-'))
console.log('[b3] 工作区=' + 根)
try {
  // 初始文件
  fs.writeFileSync(path.join(根, 'a.txt'), '版本一\n第二行\n', 'utf8')
  fs.writeFileSync(path.join(根, 'c.txt'), '将被删除\n', 'utf8')
  fs.writeFileSync(path.join(根, 'unchanged.txt'), '保持不变\n', 'utf8')
  fs.mkdirSync(path.join(根, 'nested'), { recursive: true })
  fs.writeFileSync(path.join(根, 'nested', 'e.txt'), 'E1\n', 'utf8')
  // 忽略目录与符号链接（不应进入快照）
  fs.mkdirSync(path.join(根, 'node_modules'), { recursive: true })
  fs.writeFileSync(path.join(根, 'node_modules', 'junk.js'), '忽略我', 'utf8')
  try { fs.symlinkSync(path.join(根, 'a.txt'), path.join(根, 'link.txt'), 'file') } catch {}

  const 前 = 取快照(根)
  console.log('[b3] 前快照文件数=' + Object.keys(前.条目).length + ' 截断=' + 前.截断)
  断言(!!前.条目['a.txt'], '前快照含 a.txt')
  断言(!前.条目['node_modules/junk.js'], '忽略目录 node_modules 不入快照')
  断言(!前.条目['link.txt'], '符号链接不入快照')
  断言(前.条目['a.txt'].内容 === '版本一\n第二行\n', '前快照 a.txt 内容正确')

  // 变更：改 a / 改 nested/e / 增 b / 增二进制 d / 删 c
  fs.writeFileSync(path.join(根, 'a.txt'), '版本二\n第二行\n新增第三行\n', 'utf8')
  fs.writeFileSync(path.join(根, 'nested', 'e.txt'), 'E2\n', 'utf8')
  fs.writeFileSync(path.join(根, 'b.txt'), '新文件B\n', 'utf8')
  fs.writeFileSync(path.join(根, 'd.bin'), Buffer.from([0x00, 0x01, 0x02, 0xff]))
  fs.unlinkSync(path.join(根, 'c.txt'))

  const 后 = 取快照(根)
  const diff = 对比快照(前, 后)
  console.log('[b3] diff 统计=' + JSON.stringify(diff.统计))

  断言(diff.源自快照 === true, 'diff 源自快照（非 CLI 自报）')
  断言(diff.统计.修改数 === 2, '修改数=2（a.txt, nested/e.txt）')
  断言(diff.统计.新增数 === 2, '新增数=2（b.txt, d.bin）')
  断言(diff.统计.删除数 === 1, '删除数=1（c.txt）')

  const 改a = diff.修改.find(x => x.相对路径 === 'a.txt')
  断言(!!改a, '修改含 a.txt')
  断言(改a && 改a.前内容 === '版本一\n第二行\n', 'a.txt 前内容=快照版本一')
  断言(改a && 改a.后内容 === '版本二\n第二行\n新增第三行\n', 'a.txt 后内容=快照版本二')
  // 独立读盘核验：diff 后内容 == 当前磁盘真实内容
  断言(改a && 改a.后内容 === 读盘(根, 'a.txt'), 'a.txt diff后内容 与 独立读盘一致')
  const 改e = diff.修改.find(x => x.相对路径 === 'nested/e.txt')
  断言(改e && 改e.后内容 === 读盘(根, 'nested/e.txt'), 'nested/e.txt diff后内容 与 独立读盘一致')

  const 增b = diff.新增.find(x => x.相对路径 === 'b.txt')
  断言(增b && 增b.后内容 === 读盘(根, 'b.txt'), 'b.txt diff后内容 与 独立读盘一致')
  断言(增b && 增b.前内容 === null && 增b.前哈希 === null, '新增文件无前态')
  const 增d = diff.新增.find(x => x.相对路径 === 'd.bin')
  断言(增d && 增d.二进制 === true && 增d.后内容 === null, '二进制新增标记正确且不存文本内容')

  const 删c = diff.删除.find(x => x.相对路径 === 'c.txt')
  断言(删c && 删c.前内容 === '将被删除\n', '删除文件保留前内容')
  断言(删c && 删c.后内容 === null && 删c.后哈希 === null, '删除文件无后态')

  const 全部路径 = [...diff.新增, ...diff.修改, ...diff.删除].map(x => x.相对路径)
  断言(!全部路径.includes('unchanged.txt'), '未变更文件不入 diff')
  断言(!全部路径.some(p => p.startsWith('node_modules/')), '忽略目录变更不入 diff')

  // 哈希一致性：diff 后哈希 == 后快照哈希 == 独立 sha256(磁盘)
  const crypto = require('node:crypto')
  const 盘哈希 = crypto.createHash('sha256').update(fs.readFileSync(path.join(根, 'a.txt'))).digest('hex')
  断言(改a && 改a.后哈希 === 盘哈希, 'a.txt diff后哈希 与 独立磁盘 sha256 一致')

  // 空变更：再取一次快照对比自身 → 全 0
  const 空 = 对比快照(后, 取快照(根))
  断言(空.统计.新增数 === 0 && 空.统计.修改数 === 0 && 空.统计.删除数 === 0, '无变更时 diff 全 0')

  console.log('[b3] B3_RESULT=' + JSON.stringify({ 失败, 统计: diff.统计, 源自快照: diff.源自快照 }))
  console.log(失败 === 0 ? '[b3] B3_DONE 全部 PASS' : '[b3] B3_FAIL 存在失败断言')
} catch (e) {
  console.log('[b3] B3_FAIL=' + (e && e.stack ? e.stack : String(e)))
  失败 += 1
} finally {
  try { fs.rmSync(根, { recursive: true, force: true }) } catch {}
}
process.exit(失败 === 0 ? 0 : 1)
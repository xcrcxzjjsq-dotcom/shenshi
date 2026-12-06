/**
 * 用 TypeScript AST 精确定位 ipc.ts 里的模块级声明并剪到对应域文件。
 * 只在拆 IPC 收尾时用，跑完可删。
 */
const fs = require('fs')
const path = require('path')
const ts = require('typescript')

const 根 = path.resolve(__dirname, '..')
const 源文件 = path.join(根, '主进程', 'ipc.ts')
const 注册目录 = path.join(根, '主进程', '注册')

const 任务 = [
  { 名: '规范专家类型', 目标: '专家个性.ts', 导出: true },
  { 名: '带安装进度', 目标: '市场.ts', 导出: true }
]
const 名单 = new Map(任务.map((t) => [t.名, t]))

const 原文 = fs.readFileSync(源文件, 'utf8')
const 源 = ts.createSourceFile(源文件, 原文, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)

const 命中 = []
function 遍历(节点) {
  if (ts.isFunctionDeclaration(节点) && 节点.name) {
    const t = 名单.get(节点.name.text)
    if (t) 命中.push({ ...t, 起: 节点.getFullStart(), 止: 节点.end })
  } else if (ts.isVariableStatement(节点)) {
    for (const 声明 of 节点.declarationList.declarations) {
      if (ts.isIdentifier(声明.name)) {
        const t = 名单.get(声明.name.text)
        if (t) 命中.push({ ...t, 起: 节点.getFullStart(), 止: 节点.end })
      }
    }
  }
  ts.forEachChild(节点, 遍历)
}
遍历(源)

if (命中.length !== 任务.length) {
  console.error(`只找到 ${命中.length}/${任务.length} 个声明：${命中.map((h) => h.名).join('、')}`)
  process.exit(1)
}

const 追加 = new Map()
const 删除区间 = []
for (const h of 命中) {
  let 片段 = 原文.slice(h.起, h.止)
  片段 = 片段.replace(/^\s+/, '')
  if (h.导出 && !/^export\s/.test(片段)) 片段 = `export ${片段}`
  if (!追加.has(h.目标)) 追加.set(h.目标, [])
  追加.get(h.目标).push(片段)
  删除区间.push([h.起, h.止])
  console.log(`剪出 ${h.名} → 注册/${h.目标}（${片段.split('\n').length} 行）`)
}

// 先写域文件
for (const [目标, 片段们] of 追加) {
  const 文件 = path.join(注册目录, 目标)
  const 原 = fs.readFileSync(文件, 'utf8').split(/\r?\n/)
  let 末尾 = 0
  for (let i = 0; i < 原.length; i += 1) {
    if (/^import\s/.test(原[i])) {
      let j = i
      while (j < 原.length && !/from\s+['"][^'"]+['"]\s*;?\s*$/.test(原[j])) j += 1
      末尾 = j + 1
      i = j
    } else if (/^\S/.test(原[i]) && !/^\s*$/.test(原[i]) && !/^\s*(\/\/|\/\*|\*)/.test(原[i])) break
  }
  原.splice(末尾, 0, ...片段们.flatMap((s) => ['', s]))
  fs.writeFileSync(文件, 原.join('\n'), 'utf8')
  console.log(`写入 注册/${目标}`)
}

// 再删 ipc.ts
删除区间.sort((a, b) => b[0] - a[0])
let 结果 = 原文
for (const [起, 止] of 删除区间) 结果 = 结果.slice(0, 起) + 结果.slice(止)
结果 = 结果.replace(/\n{3,}/g, '\n\n')
fs.writeFileSync(源文件, 结果, 'utf8')
console.log(`ipc.ts：${原文.split('\n').length} → ${结果.split('\n').length} 行`)

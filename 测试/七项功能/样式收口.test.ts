import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const 根 = process.cwd()
const 样式目录 = path.join(根, '渲染进程', '新壳')
const 全部样式 = fs.readdirSync(样式目录).filter((名) => 名.endsWith('.css'))
const 使用中样式 = 全部样式.filter((名) => 名 !== 'macOS-27-玻璃皮肤.css')
const 旧类 = ['x-聊天壳', 'x-聊天头', 'x-聊天缩放柄', 'x-聊天体', 'x-聊天台', 'x-聊天作', 'x-作曲缩放']

test('M12 样式收口：没有新增整改样式，旧聊天壳类名不再出现', () => {
  assert.deepEqual(全部样式.filter((名) => 名.includes('整改')), [])
  assert.equal(fs.existsSync(path.join(样式目录, 'use聊天壳布局.ts')), false)

  const 命中: string[] = []
  for (const 文件 of 使用中样式) {
    const 内容 = fs.readFileSync(path.join(样式目录, 文件), 'utf8')
    for (const 类 of 旧类) {
      if (内容.includes(`.${类}`)) 命中.push(`${文件}: .${类}`)
    }
  }
  const 组件文件 = fs.readdirSync(样式目录).filter((名) => 名.endsWith('.tsx'))
  for (const 文件 of 组件文件) {
    const 内容 = fs.readFileSync(path.join(样式目录, 文件), 'utf8')
    for (const 类 of 旧类) {
      if (内容.includes(类)) 命中.push(`${文件}: ${类}`)
    }
  }
  assert.deepEqual(命中, [])
})

test('M12 样式收口：主对话时间线已移除，通用时间线样式不受影响', () => {
  const 对话消息 = fs.readFileSync(path.join(样式目录, '对话消息.tsx'), 'utf8')
  const 对话面 = fs.readFileSync(path.join(样式目录, '对话面.tsx'), 'utf8')
  const 悬赏页 = fs.readFileSync(path.join(样式目录, '悬赏页.tsx'), 'utf8')
  const 时间线类 = /x-消息时间线|x-时间线(数|轨|钮|点|气泡|浮层|浮块|卡)/
  assert.equal(时间线类.test(对话消息), false)
  assert.equal(对话消息.includes('时间线节点'), false)
  assert.equal(对话消息.includes('时间线卡'), false)
  assert.equal(对话消息.includes('显示区块导航'), false)
  assert.equal(对话面.includes('显示区块导航'), false)
  assert.match(悬赏页, /className="x-时间线"/)
  for (const 文件 of 使用中样式) {
    const 内容 = fs.readFileSync(path.join(样式目录, 文件), 'utf8')
    assert.equal(时间线类.test(内容), false, `${文件} 仍含主对话时间线样式`)
  }
})

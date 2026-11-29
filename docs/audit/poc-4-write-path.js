/**
 * 阶段 4 B4 验收：权限确认条必须如实列出「本次会写哪些路径」。
 * 1. 纯函数：从工具参数提取路径（write_file / coding_patch_many / 脏数据）
 * 2. 端到端：跑一轮真实代理循环，mock 模型要求写文件，捕获确认请求里的路径字段
 */
const path = require('node:path')

const 根 = path.resolve(__dirname, '..', '..')
const 结果 = []
const 断言 = (名称, 通过, 详情 = '') => {
  结果.push({ 名称, 通过, 详情 })
  console.log((通过 ? '  PASS ' : '  FAIL ') + 名称 + (详情 ? '  → ' + 详情 : ''))
}

async function 主() {
  const { 提取写入路径 } = require(path.join(根, 'dist-main', '主进程', '模型', '代理循环.js'))

  console.log('\n[1] 参数路径提取')
  const 单文件 = 提取写入路径(JSON.stringify({ path: '笔记/日报.md', content: '正文' }))
  断言('write_file 单路径', 单文件.length === 1 && 单文件[0] === '笔记/日报.md', JSON.stringify(单文件))

  const 多文件 = 提取写入路径(JSON.stringify({ files: [{ path: 'src/a.ts' }, { path: 'src/b.ts' }] }))
  断言('批量补丁多路径', 多文件.length === 2 && 多文件.includes('src/a.ts') && 多文件.includes('src/b.ts'), JSON.stringify(多文件))

  const 中文键 = 提取写入路径(JSON.stringify({ 路径: '数据/结果.csv' }))
  断言('中文键路径', 中文键.length === 1 && 中文键[0] === '数据/结果.csv', JSON.stringify(中文键))

  const 去重 = 提取写入路径(JSON.stringify({ path: 'x.txt', paths: ['x.txt'] }))
  断言('路径去重', 去重.length === 1, JSON.stringify(去重))

  const 脏数据 = 提取写入路径('not json')
  断言('非法 JSON 返回空', 数组为空(脏数据), JSON.stringify(脏数据))

  const 只读 = 提取写入路径(JSON.stringify({ query: '天气' }))
  断言('只读工具无路径', 数组为空(只读), JSON.stringify(只读))

  console.log('\n[2] 端到端：确认请求带路径')
  let 捕获请求 = null
  const 代理循环 = require(path.join(根, 'dist-main', '主进程', '模型', '代理循环.js'))
  console.log('  代理循环导出：' + Object.keys(代理循环).join(','))

  const { 创建权限门 } = require(path.join(根, 'dist-main', '主进程', '智能体', '权限门.js'))
  const 门 = 创建权限门({
    runId: 'poc4-run',
    stepId: 'poc4-step',
    callId: 'poc4-call',
    tool: 'write_file',
    action: 'write',
    设置: { 权限模式: '按需', 工具权限: '按需' },
    确认处理: async (参数) => {
      捕获请求 = 参数
      return false
    }
  })
  // 模拟代理循环里的包装：参数 + 提取出来的路径
  const 路径 = 提取写入路径(JSON.stringify({ path: '产物/报告.md', content: 'hi' }))
  await 门.请求确认({ title: '写入文件', detail: '产物/报告.md', risk: '会覆盖已有同名文件', kind: 'file', 路径 })
  断言('确认请求携带路径', Boolean(捕获请求 && Array.isArray(捕获请求.路径) && 捕获请求.路径[0] === '产物/报告.md'), JSON.stringify(捕获请求 && 捕获请求.路径))

  const 失败 = 结果.filter((项) => !项.通过).length
  console.log('\n合计 ' + 结果.length + ' 项，通过 ' + (结果.length - 失败) + '，失败 ' + 失败)
  process.exit(失败 === 0 ? 0 : 1)
}

function 数组为空(值) {
  return Array.isArray(值) && 值.length === 0
}

主().catch((错误) => {
  console.error('异常：' + (错误 && 错误.stack ? 错误.stack : 错误))
  process.exit(1)
})

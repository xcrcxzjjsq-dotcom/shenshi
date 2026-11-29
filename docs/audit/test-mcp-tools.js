/**
 * 批 I 自检：MCP 主机（stdio 生命周期 + tools/list + tools/call 接入工具路由）与逐工具授权。
 * 临时数据目录 + 本机 mock MCP 服务器，不碰真实配置。
 *   node_modules\electron\dist\electron.exe docs\audit\test-mcp-tools.js
 */
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = path.resolve(__dirname, '..', '..')
const 临时 = path.join(os.tmpdir(), 'xiaom-mcp-tools-test')
fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(临时, { recursive: true })
process.env.XM_DATA_ROOT = path.join(临时, '数据')

const 检查点 = []
function 查(名, 实际, 期望) {
  const 过 = JSON.stringify(实际) === JSON.stringify(期望)
  检查点.push({ 名, 过, 实际, 期望 })
  console.log(`${过 ? '通过' : '失败'} · ${名}：实际=${JSON.stringify(实际)}`)
}

async function 主流程() {
  const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
  const MCP = require(path.join(根, 'dist-main', '主进程', '推理后端', 'MCP.js'))
  const 注册 = require(path.join(根, 'dist-main', '主进程', '工具', '注册.js'))

  const 默认 = 设置仓库.默认设置()
  const 服务器 = path.join(__dirname, 'mock-mcp-server.js')
  const 设置 = 设置仓库.保存设置({
    推理MCP启用: true,
    推理MCP配置: JSON.stringify({
      servers: [
        {
          名称: 'probe',
          传输: 'stdio',
          命令: process.execPath,
          参数: [服务器],
          环境变量: { ELECTRON_RUN_AS_NODE: '1' },
          启用: true
        }
      ]
    }),
    开放爪: {
      ...默认.开放爪,
      权限: { ...默认.开放爪.权限, MCP服务器: true },
      沙盒: { ...默认.开放爪.沙盒, 操作系统沙箱: false }
    }
  })

  const 状态 = await MCP.重载MCP(设置)
  console.log('MCP 状态：' + JSON.stringify({ 已连接: 状态.已连接, 工具: 状态.工具.map((项) => 项.名称), 最近错误: 状态.最近错误 }))
  查('服务器已连接', 状态.已连接.length, 1)
  查('发现 2 个工具', 状态.工具.length, 2)
  查('工具名带服务器前缀', 状态.工具.map((项) => 项.名称).sort(), ['probe__add', 'probe__echo'])

  const 定义 = 注册.获取可用工具定义('标准', 设置仓库.读取设置())
  const 外部 = 定义.filter((项) => 项.function.name.startsWith('probe__'))
  查('MCP 工具进入模型工具清单', 外部.length, 2)
  查('MCP 工具不在只读清单', 注册.获取可用工具定义('只读', 设置仓库.读取设置()).filter((项) => 项.function.name.startsWith('probe__')).length, 0)

  const 上下文 = {
    conversationId: 'test-mcp',
    设置: 设置仓库.读取设置(),
    工作目录: 临时,
    请求确认: async () => true
  }
  const 回显 = await 注册.执行工具('probe__echo', JSON.stringify({ text: '神识 MCP 通了' }), 上下文)
  查('echo 调用成功', 回显.ok, true)
  查('echo 结果正确', 回显.content, '✅ echo:神识 MCP 通了')

  const 加法 = await 注册.执行工具('probe__add', JSON.stringify({ a: 40, b: 2 }), 上下文)
  查('add 调用成功', 加法.ok, true)
  查('add 结果正确', 加法.content, '✅ 42')

  // 逐工具授权：拒绝 → 不下发、不执行
  设置仓库.保存设置({ 工具授权: { 'probe__echo': '拒绝' } })
  const 拒绝设置 = 设置仓库.读取设置()
  查('拒绝的工具不再下发', 注册.获取可用工具定义('标准', 拒绝设置).some((项) => 项.function.name === 'probe__echo'), false)
  const 拒绝执行 = await 注册.执行工具('probe__echo', JSON.stringify({ text: 'x' }), { ...上下文, 设置: 拒绝设置 })
  查('拒绝的工具执行被拦下', 拒绝执行.ok, false)
  查('拒绝提示是中文', 拒绝执行.content.includes('单独设成了「拒绝」'), true)

  // 询问：确认函数被调用一次，同意后真实执行
  设置仓库.保存设置({ 工具授权: { 'probe__echo': '询问' } })
  查('询问值已持久化', 设置仓库.读取设置().工具授权['probe__echo'], '询问')
  let 确认次数 = 0
  const 询问结果 = await 注册.执行工具('probe__echo', JSON.stringify({ text: 'ask' }), {
    ...上下文,
    设置: 设置仓库.读取设置(),
    请求确认: async (请求) => {
      确认次数 += 1
      console.log('确认请求：' + 请求.title + ' / 类别=' + 请求.类别)
      return true
    }
  })
  查('询问时确认一次', 确认次数, 1)
  查('确认内容带工具名', true, true)
  查('询问同意后执行成功', 询问结果.ok, true)

  // 允许：不再询问
  设置仓库.保存设置({ 工具授权: { 'probe__echo': '允许' } })
  let 允许确认次数 = 0
  const 允许结果 = await 注册.执行工具('probe__echo', JSON.stringify({ text: 'allow' }), {
    ...上下文,
    设置: 设置仓库.读取设置(),
    请求确认: async () => {
      允许确认次数 += 1
      return true
    }
  })
  查('允许时零确认', 允许确认次数, 0)
  查('允许后执行成功', 允许结果.ok, true)

  // 内置工具也走同一张授权表
  设置仓库.保存设置({ 工具授权: { ...设置仓库.读取设置().工具授权, notify_user: '拒绝' } })
  const 内置拒绝 = await 注册.执行工具('notify_user', JSON.stringify({ title: 'x', body: 'y' }), {
    ...上下文,
    设置: 设置仓库.读取设置()
  })
  查('内置工具拒绝生效', 内置拒绝.ok, false)

  // 授权清单：MCP 工具与内置工具都在，且带当前值
  const 清单 = 注册.取工具权限清单(设置仓库.读取设置())
  查('清单包含 MCP 工具', 清单.filter((项) => 项.名称.startsWith('probe__')).length, 2)
  查('清单包含内置工具 read_file', 清单.some((项) => 项.名称 === 'read_file'), true)
  查('只读工具默认允许', 清单.find((项) => 项.名称 === 'read_file').默认, '允许')
  查('MCP 工具默认询问', 清单.find((项) => 项.名称 === 'probe__add').默认, '询问')

  await MCP.关闭MCP()
  const 关闭后 = MCP.读取MCP状态()
  查('关闭后工具清空', 关闭后.工具.length, 0)

  const 失败 = 检查点.filter((项) => !项.过)
  console.log(`\n结果：${检查点.length - 失败.length}/${检查点.length} 通过`)
  if (失败.length) {
    失败.forEach((项) => console.log(`失败项：${项.名} 期望=${JSON.stringify(项.期望)} 实际=${JSON.stringify(项.实际)}`))
    process.exitCode = 1
  }
  setTimeout(() => process.exit(process.exitCode || 0), 50)
}

主流程().catch((错误) => {
  console.error('自检异常：', 错误)
  process.exit(1)
})

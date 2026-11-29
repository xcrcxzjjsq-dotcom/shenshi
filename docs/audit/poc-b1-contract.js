/**
 * B1 契约测试（阶段 2 验收第 5 条：CLI 格式变动兜底）。
 *
 * 校验 Codex适配器 依赖的 codex app-server v2 协议契约点仍存在于导出的 schema：
 * 客户端请求方法 / 服务端审批请求 / 服务端通知 / 关键枚举 / 必填参数。
 * codex 升级若改动这些契约点，本测试失败 → 适配器需同步修订，避免静默错配。
 *
 * 运行：node docs/audit/poc-b1-contract.js  （cwd=源码根，纯 node，无需模型/electron）
 * 素材：docs/audit/codex-contract/codex_app_server_protocol.v2.schemas.json
 */
const fs = require('node:fs')
const path = require('node:path')

const 文件 = path.join(process.cwd(), 'docs/audit/codex-contract/codex_app_server_protocol.v2.schemas.json')
const schema = JSON.parse(fs.readFileSync(文件, 'utf8'))
const defs = schema.definitions || {}
// 合并版 v2 schema 漏了 ServerRequest；服务端审批请求用独立导出文件校验。
const 服务端文件 = path.join(process.cwd(), 'docs/audit/codex-contract/ServerRequest.json')
const 服务端schema = fs.existsSync(服务端文件) ? JSON.parse(fs.readFileSync(服务端文件, 'utf8')) : null

let 失败 = 0
const 检查 = (名, 条件, 详情) => {
  if (条件) console.log('  PASS ' + 名)
  else { 失败++; console.log('  FAIL ' + 名 + (详情 ? ' → ' + 详情 : '')) }
}

// 从 oneOf 收集 method 名（method.enum 可为单字符串或数组）
function 方法集节点(节点) {
  const 集 = new Set()
  if (!节点 || !Array.isArray(节点.oneOf)) return 集
  for (const 项 of 节点.oneOf) {
    const m = 项?.properties?.method?.enum
    if (typeof m === 'string') 集.add(m)
    else if (Array.isArray(m)) m.forEach(x => 集.add(x))
  }
  return 集
}
function 方法集(定义名) { return 方法集节点(defs[定义名]) }

const 客户端 = 方法集('ClientRequest')
const 服务端请求 = 方法集节点(服务端schema)
const 通知 = 方法集('ServerNotification')

console.log('== 客户端请求方法（适配器 发送）==')
for (const m of ['initialize', 'thread/start', 'turn/start', 'turn/interrupt']) {
  检查('ClientRequest:' + m, 客户端.has(m), 'schema 缺该方法，适配器 发送 将无响应')
}

console.log('== 服务端审批请求（适配器 处理审批）==')
for (const m of ['item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'applyPatchApproval', 'execCommandApproval']) {
  检查('ServerRequest:' + m, 服务端请求.has(m), 'schema 缺该审批请求')
}

console.log('== 服务端通知（适配器 处理通知）==')
for (const m of ['item/started', 'item/completed', 'item/agentMessage/delta', 'turn/completed', 'error']) {
  检查('ServerNotification:' + m, 通知.has(m), 'schema 缺该通知，事件映射将失效')
}

console.log('== 关键枚举 ==')
function 枚举值(定义名) {
  const n = defs[定义名]
  if (!n) return null
  if (Array.isArray(n.enum)) return n.enum
  // AskForApproval 等为 oneOf：取含 enum 的分支
  if (Array.isArray(n.oneOf)) {
    for (const 支 of n.oneOf) if (Array.isArray(支.enum)) return 支.enum
  }
  return null
}
const 沙箱模式 = 枚举值('SandboxMode') || []
for (const v of ['read-only', 'workspace-write', 'danger-full-access']) {
  检查('SandboxMode:' + v, 沙箱模式.includes(v), '实际=' + JSON.stringify(沙箱模式))
}
const 审批策略 = 枚举值('AskForApproval') || []
for (const v of ['untrusted', 'on-request', 'never']) {
  检查('AskForApproval:' + v, 审批策略.includes(v), '实际=' + JSON.stringify(审批策略))
}

console.log('== 必填参数（适配器构造请求体）==')
function 必填(定义名) {
  const n = defs[定义名]
  return Array.isArray(n?.required) ? n.required : []
}
const turnStart必填 = 必填('TurnStartParams')
for (const f of ['threadId', 'input']) {
  检查('TurnStartParams.required:' + f, turnStart必填.includes(f), '实际=' + JSON.stringify(turnStart必填))
}
const interrupt必填 = 必填('TurnInterruptParams')
for (const f of ['threadId', 'turnId']) {
  检查('TurnInterruptParams.required:' + f, interrupt必填.includes(f), '实际=' + JSON.stringify(interrupt必填))
}

console.log('== 汇总 ==')
console.log('客户端方法数=' + 客户端.size + ' 服务端请求数=' + 服务端请求.size + ' 通知数=' + 通知.size)
if (失败 > 0) {
  console.log('CONTRACT_FAIL=' + 失败 + '（codex 协议契约点变动，Codex适配器 需同步修订）')
  process.exit(1)
} else {
  console.log('CONTRACT_PASS（适配器依赖的契约点全部存在）')
  process.exit(0)
}

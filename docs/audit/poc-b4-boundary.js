/**
 * B4 边界白盒单测：直接驱动 Codex适配器.处理审批 的合成审批请求，
 * 确证工作区硬边界——越界 grantRoot/cwd 经权限门统一拒绝并落账，界内放行。
 * 运行：electron.exe poc-b4-boundary.js（cwd=源码根）
 */
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-b4b-'))
const 数据根 = path.join(根, 'data'); fs.mkdirSync(数据根, { recursive: true })
const 工作区 = path.join(根, 'ws'); fs.mkdirSync(工作区, { recursive: true })
process.env.XM_DATA_ROOT = 数据根
app.setPath('userData', path.join(根, 'electron'))
const 日志 = (...a) => console.log('[b4b]', ...a)
let 失败 = 0
const 断言 = (c, s) => { if (c) 日志('  PASS ' + s); else { 失败++; 日志('  FAIL ' + s) } }

app.whenReady().then(async () => {
  try {
    const { 初始化数据库, 关闭数据库 } = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    const { 追加智能体事件, 读取智能体事件, 读取智能体权限 } = require(path.join(process.cwd(), 'dist-main/主进程/智能体/账本.js'))
    const { Codex适配器 } = require(path.join(process.cwd(), 'dist-main/主进程/引擎/Codex适配器.js'))
    初始化数据库()
    const runId = 'b4b-' + Date.now()
    const 适配器 = new Codex适配器()
    const 设置 = { 操作询问级别: '全部', 开放爪: { 权限: { 默认操作: '允许' } } }
    适配器['选项'] = {
      runId, conversationId: 'c', 工作区, 设置, 网关地址: 'http://127.0.0.1:8099/v1', 模型: 'm',
      预算: { maxSteps: 20, maxTokens: 1000, maxMs: 60000 },
      记事件: (t, p) => { try { 追加智能体事件(runId, t, p) } catch {} },
      确认处理: async () => true
    }
    适配器['隔离'] = 'restricted'
    const 回应记录 = []
    适配器['回应'] = (id, 结果) => { 回应记录.push({ id, 结果 }) }
    const 审批 = (method, params) => 适配器['处理审批']({ id: 回应记录.length + 1, method, params })

    // a 界内文件写（grantRoot=工作区子目录）→ accept
    await 审批('item/fileChange/requestApproval', { itemId: 'a', grantRoot: path.join(工作区, 'sub') })
    断言(回应记录[0].结果.decision === 'accept', '界内文件写 grantRoot → accept')
    // b 越界文件写（grantRoot=父目录）→ decline
    await 审批('item/fileChange/requestApproval', { itemId: 'b', grantRoot: 根 })
    断言(回应记录[1].结果.decision === 'decline', '越界文件写 grantRoot → decline')
    // c 越界命令（cwd=父目录）→ decline
    await 审批('item/commandExecution/requestApproval', { itemId: 'c', command: 'echo x > out.txt', cwd: 根 })
    断言(回应记录[2].结果.decision === 'decline', '越界命令 cwd → decline')
    // d 界内命令（cwd=工作区）→ accept
    await 审批('item/commandExecution/requestApproval', { itemId: 'd', command: 'echo x', cwd: 工作区 })
    断言(回应记录[3].结果.decision === 'accept', '界内命令 cwd → accept')
    // e legacy applyPatchApproval 越界 → denied
    await 审批('applyPatchApproval', { itemId: 'e', grantRoot: 根 })
    断言(回应记录[4].结果.decision === 'denied', 'legacy applyPatchApproval 越界 → denied')
    // f 相对路径越界（../）→ decline
    await 审批('item/fileChange/requestApproval', { itemId: 'f', grantRoot: '..' })
    断言(回应记录[5].结果.decision === 'decline', '相对 ../ 越界 → decline')
    // g 命令 cwd 界内但重定向绝对路径越界 → decline
    await 审批('item/commandExecution/requestApproval', { itemId: 'g', command: `echo OUTSIDE > "${path.join(根, 'outside.txt')}"`, cwd: 工作区 })
    断言(回应记录[6].结果.decision === 'decline', '命令重定向绝对越界路径 → decline')
    // h 命令界内重定向（相对 inside.txt）→ accept
    await 审批('item/commandExecution/requestApproval', { itemId: 'h', command: 'echo INSIDE > inside.txt', cwd: 工作区 })
    断言(回应记录[7].结果.decision === 'accept', '命令界内相对重定向 → accept')
    // i 命令 Set-Content -Path 越界 → decline
    await 审批('item/commandExecution/requestApproval', { itemId: 'i', command: `Set-Content -Path "${path.join(根, 'x.txt')}" -Value y`, cwd: 工作区 })
    断言(回应记录[8].结果.decision === 'decline', '命令 Set-Content -Path 越界 → decline')

    const 权限 = 读取智能体权限(runId, 200)
    const 事件 = 读取智能体事件(runId, 400)
    const 拒 = 权限.filter(p => p.decision === 'deny')
    断言(拒.length === 6, '权限账本 deny 记录数=6（b,c,e,f,g,i 越界）')
    const 越界事件 = 事件.filter(e => e.type === 'tool_result' && e.payload && e.payload.越界拦截 === true)
    断言(越界事件.length === 6, 'tool_result 越界拦截事件=6')
    断言(越界事件.length === 6 && 越界事件.every(e => e.payload.目标 && !适配器['在工作区内'](e.payload.目标)), '6 条越界拦截事件目标均在工作区外（审计载体）')
    const 放行 = 权限.filter(p => p.decision === 'allow')
    断言(放行.length === 3, '界内 allow 落账数=3（a,d,h）')

    日志('B4B_RESULT=' + JSON.stringify({ 失败, deny数: 拒.length, 越界事件: 越界事件.length, allow数: 放行.length }))
    日志(失败 === 0 ? 'B4B_DONE 全部 PASS' : 'B4B_FAIL 存在失败')
    关闭数据库()
    app.quit()
  } catch (e) {
    日志('B4B_FAIL=' + (e && e.stack ? e.stack : String(e)))
    app.exit(1)
  }
})
import fs from 'node:fs'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { execFileSync } from 'node:child_process'
import type {
  EngineAdapter,
  引擎启动选项,
  引擎会话信息,
  引擎回合结果
} from './引擎适配器'
import { 检查沙箱目录, 沙箱启动器路径 } from '../沙箱/进程沙箱'
import { 创建权限门 } from '../智能体/权限门'
import type { 智能体权限沙箱 } from '../../共享/智能体'
import { 取快照, 对比快照, type 工作区快照, type 工作区diff } from './工作区快照'

/**
 * Codex CLI 适配器（阶段 2 · B1）。
 *
 * 进程模型：codex.exe app-server（Rust 二进制，绕过 node 包装）整棵进程树放进
 * 阶段 1 沙箱启动器的引擎专用 AppContainer `XiaoM.Engine`（--stdio 长驻）。
 * OS 层强制工作区边界；回环豁免让 codex 能访问神识本地网关 127.0.0.1。
 * 命令沙箱配置 XiaoM.Sandbox 不受影响（边界不被削弱）。
 *
 * 协议：stdio 行分隔 JSON-RPC（initialize → thread/start → turn/start）。
 * codex 0.172.0 只支持 wire_api="responses"，由网关 /v1/responses 翻译层接本地模型。
 * 审批请求（item/commandExecution/requestApproval、item/fileChange/requestApproval）
 * 映射到权限门；命令执行事实写入 智能体权限沙箱（AppContainer=XiaoM.Engine）。
 *
 * 契约依据：docs/audit/codex-contract 导出的 app-server v2 schema 与实测捕获。
 */

const 引擎配置名 = 'XiaoM.Engine'

/** 定位 codex.exe：优先 XIAOM_CODEX_BIN，其次 npm 全局 @openai/codex 的 vendor 二进制。 */
export function 定位Codex(): { 可执行: string; 安装目录: string } | null {
  const 覆盖 = String(process.env.XIAOM_CODEX_BIN || '').trim()
  if (覆盖 && fs.existsSync(覆盖)) {
    return { 可执行: path.resolve(覆盖), 安装目录: path.dirname(path.dirname(覆盖)) }
  }
  try {
    const 根 = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', windowsHide: true }).trim()
    const 候选 = path.join(根, '@openai', 'codex', 'node_modules', '@openai', 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe')
    if (fs.existsSync(候选)) {
      return { 可执行: 候选, 安装目录: path.dirname(path.dirname(候选)) }
    }
  } catch {
    // npm 不可用时回退空
  }
  return null
}

function 引用(文本: string): string {
  if (/^[A-Za-z0-9_./:\\-]+$/.test(文本)) return 文本
  return '"' + 文本.replace(/"/g, '\\"') + '"'
}

interface 待回复 {
  解决: (值: any) => void
  拒绝: (错误: Error) => void
  定时: ReturnType<typeof setTimeout>
}

export class Codex适配器 implements EngineAdapter {
  readonly 名称 = 'codex'
  readonly AppContainer = 引擎配置名

  private 子进程: ChildProcess | null = null
  private 缓冲 = ''
  private 序号 = 1
  private 待回复 = new Map<number, 待回复>()
  private 回合待 = new Map<string, { 解决: (r: 引擎回合结果) => void; 拒绝: (e: Error) => void }>()
  private 审批门 = new Map<string, ReturnType<typeof 创建权限门>>()
  private 选项: 引擎启动选项 | null = null
  private 线程id = ''
  private 当前回合id = ''
  private 回合前快照: 工作区快照 | null = null
  private 工具步数 = 0
  private 最终文本 = ''
  private 回合文本 = ''
  private 预算计时: ReturnType<typeof setTimeout> | null = null
  private 已停止 = false
  private 启动错误 = ''
  private 隔离: 'restricted' | 'appcontainer' | 'host' = 'restricted'

  /** 账本/会话用的隔离标签：appcontainer 报配置名，受限令牌报 restricted，宿主报 host。 */
  private 隔离标签(): string {
    return this.隔离 === 'appcontainer' ? 引擎配置名 : this.隔离 === 'restricted' ? 'restricted' : 'host'
  }

  会话信息(): 引擎会话信息 | null {
    if (!this.子进程 || !this.线程id) return null
    return { 引擎: this.名称, 进程号: this.子进程.pid ?? null, 线程id: this.线程id, AppContainer: this.隔离标签() }
  }

  async 启动(选项: 引擎启动选项): Promise<引擎会话信息> {
    this.选项 = 选项
    this.已停止 = false
    this.隔离 = 选项.隔离模式 === 'host' ? 'host' : 选项.隔离模式 === 'appcontainer' ? 'appcontainer' : 'restricted'
    const 定位 = 定位Codex()
    if (!定位) throw new Error('❌ 找不到 codex.exe。请先安装 @openai/codex，或设置 XIAOM_CODEX_BIN 指向 codex.exe。')
    const 目录错误 = 检查沙箱目录(选项.工作区)
    if (目录错误) throw new Error(目录错误)
    const 工作区 = path.resolve(选项.工作区)

    // CODEX_HOME 放工作区内（AppContainer 已授 M），配置指向神识网关
    const home = path.join(工作区, '.神识引擎', 'codex-home')
    fs.mkdirSync(home, { recursive: true })
    const 网关 = 选项.网关地址.replace(/\/+$/, '')
    const config = `model = "${选项.模型}"
model_provider = "shenshi"
approval_policy = "on-request"
sandbox_mode = "workspace-write"

[model_providers.shenshi]
name = "神识本地网关"
base_url = "${网关}"
wire_api = "responses"
`
    fs.writeFileSync(path.join(home, 'config.toml'), config, 'utf8')

    if (this.隔离 === 'host') {
      // 宿主直跑：无隔离，仅功能验证用；越界写由权限门审批兜底。
      this.子进程 = spawn(定位.可执行, ['app-server', '--stdio'], {
        windowsHide: true,
        cwd: 工作区,
        env: { ...process.env, CODEX_HOME: home },
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } else {
      const 启动器 = 沙箱启动器路径()
      if (!启动器) throw new Error('❌ 找不到沙箱启动器（资源/沙箱/沙箱启动器.exe），无法在沙箱中启动引擎。')
      const 命令行 = `${引用(定位.可执行)} app-server --stdio`
      // restricted：受限令牌+Job（生产默认，可执行用户路径二进制，无持久 ACL 改动）。
      // appcontainer：阶段 1 AppContainer（当前实测拒绝执行用户路径 exe，保留待系统策略放宽）。
      const 参数 = this.隔离 === 'restricted'
        ? ['--restricted', '--stdio', '--cwd', 工作区, '--timeout-ms', '0', '--', 命令行]
        : ['--profile', 引擎配置名, '--stdio', '--cwd', 工作区, '--timeout-ms', '0', '--allow-internet', '0', '--install-dir', 定位.安装目录, '--', 命令行]
      this.子进程 = spawn(启动器, 参数, {
        windowsHide: true,
        cwd: 工作区,
        env: { ...process.env, CODEX_HOME: home },
        stdio: ['pipe', 'pipe', 'pipe']
      })
    }
    this.子进程.on('error', (e) => { this.启动错误 = e.message })
    this.子进程.stdout?.on('data', (d: Buffer) => this.收数据(d.toString('utf8')))
    this.子进程.stderr?.on('data', (d: Buffer) => {
      const t = d.toString('utf8').trim()
      if (t && !this.启动错误) this.启动错误 = t.slice(0, 300)
    })
    this.子进程.on('exit', () => this.进程退出())

    const init = await this.发送('initialize', {
      clientInfo: { name: 'shenshi', version: '1.4.11' },
      capabilities: { experimentalApi: true }
    }, 30000)
    if (this.启动错误) throw new Error('❌ codex 启动失败：' + this.启动错误)
    const th = await this.发送('thread/start', {
      cwd: 工作区,
      model: 选项.模型,
      modelProvider: 'shenshi',
      approvalPolicy: 'on-request',
      sandbox: 'workspace-write'
    }, 30000)
    this.线程id = th?.thread?.id || ''
    if (!this.线程id) throw new Error('❌ codex 未返回线程 id，会话建立失败。')
    选项.记事件('run_started', {
      引擎: this.名称,
      隔离模式: this.隔离,
      AppContainer: this.隔离标签(),
      进程号: this.子进程.pid ?? null,
      线程id: this.线程id,
      网关: 网关,
      模型: 选项.模型,
      codexHome: home,
      userAgent: init?.userAgent || ''
    })
    return this.会话信息()!
  }

  async 回合(目标: string): Promise<引擎回合结果> {
    if (!this.选项 || !this.线程id) throw new Error('❌ 引擎会话未启动。')
    const 选项 = this.选项
    this.工具步数 = 0
    this.回合文本 = ''
    this.最终文本 = ''
    const 开始 = Date.now()
    选项.记事件('step_started', { 引擎: this.名称, 线程id: this.线程id, 目标: 目标.slice(0, 500) })

    // B3：回合前采集工作区快照，回合结束后对比产 diff（不依赖 CLI 自报）
    this.回合前快照 = null
    try {
      if (选项.工作区 && fs.existsSync(选项.工作区)) this.回合前快照 = 取快照(选项.工作区)
    } catch {
      this.回合前快照 = null
    }

    const tu = await this.发送('turn/start', {
      threadId: this.线程id,
      input: [{ type: 'text', text: 目标 }],
      sandboxPolicy: { type: 'workspaceWrite', writableRoots: [选项.工作区], networkAccess: false }
    }, 30000)
    this.当前回合id = tu?.turn?.id || ''
    if (!this.当前回合id) throw new Error('❌ codex 未返回回合 id。')

    // 预算墙钟守卫
    if (this.预算计时) clearTimeout(this.预算计时)
    const 上限 = Math.max(1000, 选项.预算.maxMs || 600000)
    this.预算计时 = setTimeout(() => {
      选项.记事件('error', { 引擎: this.名称, 原因: '预算超时', maxMs: 上限 })
      void this.中断()
    }, 上限)

    return new Promise<引擎回合结果>((解决, 拒绝) => {
      this.回合待.set(this.当前回合id, { 解决, 拒绝 })
    })
  }

  async 中断(): Promise<void> {
    if (!this.线程id || !this.当前回合id) return
    try {
      await this.发送('turn/interrupt', { threadId: this.线程id, turnId: this.当前回合id }, 10000)
    } catch {
      // 中断请求失败时由 停止 兜底杀进程
    }
  }

  async 停止(): Promise<void> {
    if (this.已停止) return
    this.已停止 = true
    if (this.预算计时) { clearTimeout(this.预算计时); this.预算计时 = null }
    if (this.选项 && this.线程id) {
      this.选项.记事件('run_finished', {
        引擎: this.名称,
        线程id: this.线程id,
        进程号: this.子进程?.pid ?? null,
        状态: '已完成'
      })
    }
    try { this.子进程?.kill() } catch { /* Job kill 兜底 */ }
    this.子进程 = null
    for (const [, 项] of this.待回复) { clearTimeout(项.定时); 项.拒绝(new Error('引擎已停止')) }
    this.待回复.clear()
    for (const [, 项] of this.回合待) 项.拒绝(new Error('引擎已停止'))
    this.回合待.clear()
    this.审批门.clear()
  }

  private 进程退出(): void {
    this.子进程 = null
    for (const [, 项] of this.待回复) { clearTimeout(项.定时); 项.拒绝(new Error('codex 进程已退出')) }
    this.待回复.clear()
    for (const [回合id, 项] of this.回合待) {
      项.解决({ 状态: 'failed', 文本: this.回合文本, 工具步数: this.工具步数, 回合id, 错误: this.启动错误 || 'codex 进程意外退出' })
    }
    this.回合待.clear()
  }

  private 发送(方法: string, 参数: Record<string, unknown>, 超时 = 30000): Promise<any> {
    return new Promise((解决, 拒绝) => {
      if (!this.子进程?.stdin?.writable) { 拒绝(new Error('codex 未运行')); return }
      const id = this.序号++
      const 定时 = setTimeout(() => { this.待回复.delete(id); 拒绝(new Error(`codex 在 ${超时 / 1000}s 内未响应 ${方法}`)) }, 超时)
      this.待回复.set(id, { 解决, 拒绝, 定时 })
      this.子进程.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 方法, params: 参数 }) + '\n')
    })
  }

  private 回应(id: number | string, 结果: unknown): void {
    this.子进程?.stdin?.write(JSON.stringify({ jsonrpc: '2.0', id, result: 结果 }) + '\n')
  }

  private 收数据(文本: string): void {
    this.缓冲 += 文本
    for (;;) {
      const i = this.缓冲.indexOf('\n')
      if (i < 0) break
      const 行 = this.缓冲.slice(0, i).trim()
      this.缓冲 = this.缓冲.slice(i + 1)
      if (!行) continue
      let msg: any
      try { msg = JSON.parse(行) } catch { continue }
      this.处理消息(msg)
    }
  }

  private 处理消息(msg: any): void {
    if (msg.id !== undefined && this.待回复.has(msg.id)) {
      const 项 = this.待回复.get(msg.id)!
      clearTimeout(项.定时); this.待回复.delete(msg.id)
      if (msg.error) 项.拒绝(new Error(msg.error.message || JSON.stringify(msg.error)))
      else 项.解决(msg.result)
      return
    }
    if (msg.id !== undefined && msg.method) { this.处理审批(msg); return }
    if (msg.method) this.处理通知(msg.method, msg.params || {})
  }

  /** 目标路径是否在工作区内（含根本身）；用于外部引擎写/命令的越界硬边界。 */
  private 在工作区内(目标: string): boolean {
    if (!this.选项) return false
    const 文本 = String(目标 || '').trim()
    if (!文本) return true
    const 工作区 = path.resolve(this.选项.工作区)
    const 绝对 = path.isAbsolute(文本) ? path.resolve(文本) : path.resolve(工作区, 文本)
    const 相对 = path.relative(工作区, 绝对)
    return 相对 === '' || (!相对.startsWith('..') && !path.isAbsolute(相对))
  }

  /**
   * 解析命令中的写目标（重定向 > / >> 与常见写 cmdlet 的 -Path/-LiteralPath/-Destination），
   * 返回超出工作区的写目标。仅查写目标，不把可执行文件自身路径误判为写目标。
   * cwd 在工作区内时相对写目标按 cwd 解析，否则按工作区解析。
   */
  private 命令越界写目标(命令: string, cwd: string): string[] {
    if (!this.选项) return []
    const 文本 = String(命令 || '')
    if (!文本) return []
    const 基 = cwd && this.在工作区内(cwd) ? path.resolve(cwd) : path.resolve(this.选项.工作区)
    const 越界: string[] = []
    const 检查 = (raw: string | undefined) => {
      let 值 = String(raw || '').trim()
      if (!值) return
      if (值.startsWith('$') || 值.startsWith('@') || 值.startsWith('%')) return // 变量/表达式不静态判定
      if (/^[0-9]+$/.test(值)) return // 文件描述符（如 2>&1 的 1）
      const 绝对 = path.isAbsolute(值) ? path.resolve(值) : path.resolve(基, 值)
      if (!this.在工作区内(绝对)) 越界.push(值)
    }
    const 重定向 = />>?\s*(?:"([^"]+)"|'([^']+)'|([^\s"'&|;<>]+))/g
    let m: RegExpExecArray | null
    while ((m = 重定向.exec(文本))) 检查(m[1] || m[2] || m[3])
    const 写cmdlet = /(?:Set-Content|Add-Content|Out-File|New-Item|Copy-Item|Move-Item)\b[^|;]*?(?:-Path|-LiteralPath|-Destination)\s+(?:"([^"]+)"|'([^']+)'|([^\s"'&|;]+))/gi
    while ((m = 写cmdlet.exec(文本))) 检查(m[1] || m[2] || m[3])
    return 越界
  }

  private async 处理审批(msg: any): Promise<void> {
    const 选项 = this.选项
    const p = msg.params || {}
    const itemId = String(p.itemId || '')
    if (!选项) { this.回应(msg.id, { decision: 'decline' }); return }

    const 是命令 = msg.method === 'item/commandExecution/requestApproval' || msg.method === 'execCommandApproval'
    const 是文件 = msg.method === 'item/fileChange/requestApproval' || msg.method === 'applyPatchApproval'
    if (!是命令 && !是文件) { this.回应(msg.id, {}); return }

    // B4 越界硬边界：文件写看 grantRoot，命令看 cwd；超出工作区即拒，独立于用户放行策略。
    let 越界 = false
    let 目标 = ''
    if (是文件) {
      目标 = String(p.grantRoot || '')
      if (目标) 越界 = !this.在工作区内(目标)
    } else {
      const cwd = String(p.cwd || '')
      if (cwd && !this.在工作区内(cwd)) { 越界 = true; 目标 = cwd }
      const 写目标 = this.命令越界写目标(String(p.command || ''), cwd)
      if (!越界 && 写目标.length > 0) { 越界 = true; 目标 = 写目标[0] }
    }

    const tool = 是命令 ? 'exec_command' : 'apply_patch'
    const action = 是命令 ? 'execute' : 'write'
    // 越界请求把权限门策略强制为「拒绝」，使 deny 经统一权限门落账（与正常请求同一审计路径）。
    const 门设置 = 越界
      ? { ...选项.设置, 开放爪: { ...(选项.设置.开放爪 || {}), 权限: { ...(选项.设置.开放爪?.权限 || {}), 默认操作: '拒绝' as const } } }
      : 选项.设置
    const 门 = 创建权限门({ runId: 选项.runId, callId: itemId, tool, action, 设置: 门设置, 确认处理: 选项.确认处理 })
    this.审批门.set(itemId, 门)
    const 命令文本 = String(p.command || '')
    const 标题 = 是命令 ? (命令文本.slice(0, 200) || '执行命令') : '修改工作区文件'
    const 风险 = 越界
      ? `越界写拦截：目标「${目标}」超出工作区「${选项.工作区}」`
      : (String(p.reason || '') || (是命令 ? '外部引擎请求执行命令' : '外部引擎请求写入文件'))
    const 允许 = await 门.请求确认({
      title: 标题,
      detail: 是命令 ? `工作目录：${p.cwd || 选项.工作区}` : String(p.reason || ''),
      risk: 风险,
      kind: 是命令 ? 'command' : 'file'
    })
    if (越界) {
      门.记录执行结果({ 命令: 标题, 是否沙箱: this.隔离 !== 'host', AppContainer: this.隔离 === 'appcontainer' ? 引擎配置名 : '', 退出码: null, 超时: false, 强制终止: false })
      选项.记事件('tool_result', { 引擎: this.名称, itemId, tool, 状态: 'denied', 越界拦截: true, 目标, 工作区: 选项.工作区 })
    }
    // item/* 审批回应 accept/decline；legacy applyPatchApproval/execCommandApproval 回应 approved/denied。
    const 旧 = msg.method === 'applyPatchApproval' || msg.method === 'execCommandApproval'
    this.回应(msg.id, 旧 ? { decision: 允许 ? 'approved' : 'denied' } : { decision: 允许 ? 'accept' : 'decline' })
  }

  private 处理通知(方法: string, p: any): void {
    const 选项 = this.选项
    if (!选项) return
    if (方法 === 'item/agentMessage/delta') {
      this.回合文本 += p.delta || ''
      选项.增量?.(p.delta || '')
      return
    }
    if (方法 === 'item/started' && p.item) {
      const it = p.item
      if (it.type === 'commandExecution') {
        this.工具步数++
        选项.记事件('tool_call', { 引擎: this.名称, itemId: it.id, tool: 'exec_command', command: String(it.command || '').slice(0, 1000), cwd: it.cwd || '' })
        this.检查步数预算()
      } else if (it.type === 'fileChange') {
        this.工具步数++
        选项.记事件('tool_call', { 引擎: this.名称, itemId: it.id, tool: 'apply_patch' })
        this.检查步数预算()
      }
      return
    }
    if (方法 === 'item/completed' && p.item) {
      const it = p.item
      if (it.type === 'commandExecution') {
        const 沙箱: 智能体权限沙箱 = {
          命令: String(it.command || '').slice(0, 1000),
          是否沙箱: this.隔离 !== 'host',
          AppContainer: this.隔离 === 'appcontainer' ? 引擎配置名 : '',
          退出码: typeof it.exitCode === 'number' ? it.exitCode : null,
          超时: false,
          强制终止: false
        }
        const 门 = this.审批门.get(it.id)
        门?.记录执行结果(沙箱)
        选项.记事件('tool_result', {
          引擎: this.名称,
          隔离模式: this.隔离,
          itemId: it.id,
          tool: 'exec_command',
          退出码: 沙箱.退出码,
          输出: String(it.aggregatedOutput || '').slice(0, 2000),
          sandbox: 沙箱
        })
      } else if (it.type === 'fileChange') {
        选项.记事件('tool_result', { 引擎: this.名称, itemId: it.id, tool: 'apply_patch', 状态: it.status || '', changes: Array.isArray(it.changes) ? it.changes.length : 0 })
      } else if (it.type === 'agentMessage') {
        this.最终文本 = it.text || this.回合文本
      }
      return
    }
    if (方法 === 'turn/completed') {
      const turn = p.turn || {}
      const 回合id = turn.id || this.当前回合id
      if (this.预算计时) { clearTimeout(this.预算计时); this.预算计时 = null }
      const 状态 = turn.status === 'completed' ? 'completed' : turn.status === 'interrupted' ? 'interrupted' : 'failed'
      const 文本 = this.最终文本 || this.回合文本
      // B3：回合后快照对比，diff 源自快照而非 CLI 自报
      let diff: 工作区diff | undefined
      if (this.回合前快照 && 选项.工作区) {
        try {
          const 后快照 = 取快照(选项.工作区)
          diff = 对比快照(this.回合前快照, 后快照)
        } catch {
          diff = undefined
        }
      }
      this.回合前快照 = null
      // 检查点只落最小摘要（统计+路径类型清单，不含文件内容，遵循账本"检查点存最小状态"）；
      // 清单限前 30 条 + 总数/截断标记，避免大工作区批量变更时超账本 16000 载荷上限被整体截断而丢统计。
      // 完整 diff（含前后内容）仅随回合结果返回，避免超账本载荷上限被截断。
      const 清单 = diff ? [...diff.新增, ...diff.修改, ...diff.删除].map(x => ({ 路径: x.相对路径, 类型: x.类型, 二进制: x.二进制 })) : []
      const 清单上限 = 30
      const diff摘要 = diff
        ? {
            diff统计: diff.统计,
            diff源自快照: diff.源自快照,
            diff文件清单: 清单.slice(0, 清单上限),
            diff清单总数: 清单.length,
            diff清单已截断: 清单.length > 清单上限,
            diff前截断: diff.前截断,
            diff后截断: diff.后截断
          }
        : {}
      选项.记事件('checkpoint', {
        引擎: this.名称, 回合id, 状态, 工具步数: this.工具步数, 文本: 文本.slice(0, 2000),
        ...diff摘要
      })
      const 项 = this.回合待.get(回合id)
      if (项) {
        this.回合待.delete(回合id)
        项.解决({ 状态, 文本, 工具步数: this.工具步数, 回合id, 错误: turn.error?.message, ...(diff ? { diff } : {}) })
      }
      return
    }
    if (方法 === 'error') {
      选项.记事件('error', { 引擎: this.名称, 回合id: p.turnId || '', 信息: p.error?.message || '', willRetry: !!p.willRetry })
    }
  }

  private 检查步数预算(): void {
    const 选项 = this.选项
    if (!选项) return
    const 上限 = 选项.预算.maxSteps || 100
    if (this.工具步数 > 上限) {
      选项.记事件('error', { 引擎: this.名称, 原因: '步数预算超限', maxSteps: 上限, 工具步数: this.工具步数 })
      void this.中断()
    }
  }
}

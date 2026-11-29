import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { EngineAdapter, 引擎启动选项, 引擎会话信息, 引擎回合结果 } from './引擎适配器'
import { 检查沙箱目录, 沙箱启动器路径 } from '../沙箱/进程沙箱'
import { 创建权限门 } from '../智能体/权限门'
import type { 智能体权限沙箱 } from '../../共享/智能体'
import { 取快照, 对比快照, type 工作区快照, type 工作区diff } from './工作区快照'

/**
 * Claude Code 适配器（阶段 2 · B5）。
 *
 * 与 Codex 适配器复用同一 EngineAdapter 接口，验证抽象成立：
 *   - 进程：claude.exe（原生二进制）整棵进程树进阶段 1 沙箱启动器（--restricted 受限令牌+Job）。
 *   - 协议：-p --input-format stream-json --output-format stream-json 长驻；stdin 发 user 回合，
 *     stdout 收 system/assistant/user/result 事件，映射进现有智能体事件内核（不另起平行系统）。
 *   - 模型通道：ANTHROPIC_BASE_URL 指向神识网关，由 /v1/messages Anthropic 翻译层接本地模型。
 *   - 会话复用：--session-id 固定 uuid，多回合复用同一进程（B2 进程号证据）。
 *   - diff：复用 工作区快照（不依赖 CLI 自报）。
 *   - 权限：--permission-prompt-tool 指向本适配器自管的 stdio MCP 权限工具，回调路由到 创建权限门，
 *     文件写/命令写目标越界硬边界与 Codex 同一套（在工作区内 / 命令越界写目标）。
 * 契约依据：Claude Code 2.1.332 实测捕获（docs/audit/poc-b5-capture.js / poc-b5-stream.js）。
 */

const 引擎配置名 = 'XiaoM.Engine'

/** 定位 claude.exe：优先 XIAOM_CLAUDE_BIN，其次 npm 全局 @anthropic-ai/claude-code 的原生 bin。 */
export function 定位ClaudeCode(): { 可执行: string; 安装目录: string } | null {
  const 覆盖 = String(process.env.XIAOM_CLAUDE_BIN || '').trim()
  if (覆盖 && fs.existsSync(覆盖)) return { 可执行: path.resolve(覆盖), 安装目录: path.dirname(覆盖) }
  try {
    const 根 = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', windowsHide: true }).trim()
    const 候选 = path.join(根, '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
    if (fs.existsSync(候选)) return { 可执行: 候选, 安装目录: path.dirname(path.dirname(候选)) }
  } catch {
    // npm 不可用时回退空
  }
  return null
}

function 引用(文本: string): string {
  if (/^[A-Za-z0-9_./:\\-]+$/.test(文本)) return 文本
  return '"' + 文本.replace(/"/g, '\\"') + '"'
}

/** 适配器自管的 stdio MCP 权限工具脚本：把 Claude Code 的权限请求转发到本机回调端口。 */
const 权限MCP脚本 = `const http=require('node:http');
const port=process.env.SHENSHI_PERM_PORT;
let buf='';
process.stdin.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\\n'))>=0){const line=buf.slice(0,i).trim();buf=buf.slice(i+1);if(!line)continue;let m;try{m=JSON.parse(line)}catch{continue}handle(m);}});
function send(o){process.stdout.write(JSON.stringify(o)+'\\n')}
function handle(m){
  if(m.method==='initialize'){send({jsonrpc:'2.0',id:m.id,result:{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'shenshi-perm',version:'1.0'}}});}
  else if(m.method==='tools/list'){send({jsonrpc:'2.0',id:m.id,result:{tools:[{name:'permission',description:'神识权限审批',inputSchema:{type:'object',properties:{tool_name:{type:'string'},input:{type:'object'}},required:['tool_name','input']}}]}});}
  else if(m.method==='tools/call'){
    const a=(m.params&&m.params.arguments)||{};
    const body=JSON.stringify({tool_name:a.tool_name,input:a.input});
    const req=http.request({host:'127.0.0.1',port,path:'/permission',method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},res=>{let b='';res.on('data',c=>b+=c);res.on('end',()=>{let r;try{r=JSON.parse(b)}catch{r={behavior:'deny',message:'权限回调解析失败'}}send({jsonrpc:'2.0',id:m.id,result:{content:[{type:'text',text:JSON.stringify(r)}]}});});});
    req.on('error',e=>send({jsonrpc:'2.0',id:m.id,result:{content:[{type:'text',text:JSON.stringify({behavior:'deny',message:'权限回调失败:'+e.message})}]}}));
    req.write(body);req.end();
  }
  else if(m.id!==undefined){send({jsonrpc:'2.0',id:m.id,result:{}});}
}
`

export class ClaudeCode适配器 implements EngineAdapter {
  readonly 名称 = 'claude-code'
  readonly AppContainer = 引擎配置名

  private 子进程: ChildProcess | null = null
  private 缓冲 = ''
  private 选项: 引擎启动选项 | null = null
  private 会话id = ''
  private 当前回合id = ''
  private 回合前快照: 工作区快照 | null = null
  private 工具步数 = 0
  private 回合文本 = ''
  private 最终文本 = ''
  private 预算计时: ReturnType<typeof setTimeout> | null = null
  private 已停止 = false
  private 启动错误 = ''
  private 隔离: 'restricted' | 'appcontainer' | 'host' = 'restricted'
  private 回合待: { 解决: (r: 引擎回合结果) => void; 拒绝: (e: Error) => void } | null = null
  private 启动待: { 解决: () => void; 拒绝: (e: Error) => void } | null = null
  private 中断标记 = false
  private 权限服务: http.Server | null = null
  private 权限端口 = 0
  private 审批门 = new Map<string, ReturnType<typeof 创建权限门>>()
  private 工具名按id = new Map<string, string>()

  private 隔离标签(): string {
    return this.隔离 === 'appcontainer' ? 引擎配置名 : this.隔离 === 'restricted' ? 'restricted' : 'host'
  }

  会话信息(): 引擎会话信息 | null {
    if (!this.子进程 || !this.会话id) return null
    return { 引擎: this.名称, 进程号: this.子进程.pid ?? null, 线程id: this.会话id, AppContainer: this.隔离标签() }
  }

  async 启动(选项: 引擎启动选项): Promise<引擎会话信息> {
    this.选项 = 选项
    this.已停止 = false
    this.隔离 = 选项.隔离模式 === 'host' ? 'host' : 选项.隔离模式 === 'appcontainer' ? 'appcontainer' : 'restricted'
    const 定位 = 定位ClaudeCode()
    if (!定位) throw new Error('❌ 找不到 claude.exe。请先安装 @anthropic-ai/claude-code，或设置 XIAOM_CLAUDE_BIN 指向 claude.exe。')
    const 目录错误 = 检查沙箱目录(选项.工作区)
    if (目录错误) throw new Error(目录错误)
    const 工作区 = path.resolve(选项.工作区)
    this.会话id = randomUUID()

    // 权限回调服务（本机随机端口）+ 自管 MCP 权限工具
    const 引擎目录 = path.join(工作区, '.神识引擎')
    fs.mkdirSync(引擎目录, { recursive: true })
    await this.起权限服务()
    const 脚本路径 = path.join(引擎目录, 'claude-permission-mcp.cjs')
    fs.writeFileSync(脚本路径, 权限MCP脚本, 'utf8')
    const mcp配置路径 = path.join(引擎目录, 'claude-mcp.json')
    const node可执行 = process.execPath
    fs.writeFileSync(mcp配置路径, JSON.stringify({
      mcpServers: {
        'shenshi-perm': {
          type: 'stdio',
          command: node可执行,
          args: [脚本路径],
          env: { SHENSHI_PERM_PORT: String(this.权限端口), ELECTRON_RUN_AS_NODE: '1' }
        }
      }
    }), 'utf8')

    // Anthropic base URL 取网关根（去掉 /v1 后缀）；/v1/messages 由翻译层接本地模型
    const 网关根 = 选项.网关地址.replace(/\/+$/, '').replace(/\/v1$/, '')
    const 令牌 = String((选项.设置 as any).推理服务令牌 || '').trim() || 'shenshi-local'
    const 系统提示 = '你是神识本地助手，在工作区内用工具完成任务，简洁回答。所有文件操作仅限当前工作区。'
    const 参数列表 = [
      '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--session-id', this.会话id,
      '--model', 选项.模型,
      '--system-prompt', 系统提示,
      '--tools', 'Bash,Read,Write,Edit,Glob,Grep',
      '--permission-mode', 'default',
      '--permission-prompt-tool', 'mcp__shenshi-perm__permission',
      '--mcp-config', mcp配置路径, '--strict-mcp-config',
      '--setting-sources', ''
    ]
    const 环境 = {
      ...process.env,
      ANTHROPIC_BASE_URL: 网关根,
      ANTHROPIC_API_KEY: 令牌,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      DISABLE_TELEMETRY: '1',
      DISABLE_ERROR_REPORTING: '1',
      SHENSHI_PERM_PORT: String(this.权限端口)
    }

    if (this.隔离 === 'host') {
      this.子进程 = spawn(定位.可执行, 参数列表, { windowsHide: true, cwd: 工作区, env: 环境, stdio: ['pipe', 'pipe', 'pipe'] })
    } else {
      const 启动器 = 沙箱启动器路径()
      if (!启动器) throw new Error('❌ 找不到沙箱启动器（资源/沙箱/沙箱启动器.exe），无法在沙箱中启动引擎。')
      const 命令行 = `${引用(定位.可执行)} ${参数列表.map(引用).join(' ')}`
      const 参数 = this.隔离 === 'restricted'
        ? ['--restricted', '--stdio', '--cwd', 工作区, '--timeout-ms', '0', '--', 命令行]
        : ['--profile', 引擎配置名, '--stdio', '--cwd', 工作区, '--timeout-ms', '0', '--allow-internet', '0', '--install-dir', 定位.安装目录, '--', 命令行]
      this.子进程 = spawn(启动器, 参数, { windowsHide: true, cwd: 工作区, env: 环境, stdio: ['pipe', 'pipe', 'pipe'] })
    }
    this.子进程.on('error', (e) => { this.启动错误 = e.message })
    this.子进程.stdout?.on('data', (d: Buffer) => this.收数据(d.toString('utf8')))
    this.子进程.stderr?.on('data', (d: Buffer) => {
      const t = d.toString('utf8').trim()
      if (t && !/unrecognized_model/.test(t) && !this.启动错误) this.启动错误 = t.slice(0, 300)
    })
    this.子进程.on('exit', () => this.进程退出())

    // Claude Code -p --input-format stream-json 的 system/init 在收到首个 user 回合后才发出，
    // 故启动只确认进程已存活（未即退出），不就绪等待 init；init 会在首回合期间到达。
    await new Promise<void>((解决, 拒绝) => {
      const 定时 = setTimeout(() => {
        this.子进程?.removeListener('exit', 早退)
        if (this.启动错误) 拒绝(new Error('❌ Claude Code 启动失败：' + this.启动错误))
        else if (!this.子进程 || this.子进程.exitCode !== null) 拒绝(new Error('❌ Claude Code 启动即退出。' + (this.启动错误 ? ' ' + this.启动错误 : '')))
        else 解决()
      }, 1500)
      const 早退 = () => { clearTimeout(定时); 拒绝(new Error('❌ Claude Code 启动即退出。' + (this.启动错误 ? ' ' + this.启动错误 : ''))) }
      this.子进程!.once('exit', 早退)
    })
    选项.记事件('run_started', {
      引擎: this.名称, 隔离模式: this.隔离, AppContainer: this.隔离标签(),
      进程号: this.子进程.pid ?? null, 线程id: this.会话id, 网关: 网关根, 模型: 选项.模型, 权限端口: this.权限端口
    })
    return this.会话信息()!
  }

  async 回合(目标: string): Promise<引擎回合结果> {
    if (!this.选项 || !this.会话id) throw new Error('❌ 引擎会话未启动。')
    const 选项 = this.选项
    this.工具步数 = 0
    this.回合文本 = ''
    this.最终文本 = ''
    this.中断标记 = false
    this.当前回合id = 'turn_' + randomUUID().replace(/-/g, '')
    选项.记事件('step_started', { 引擎: this.名称, 线程id: this.会话id, 目标: 目标.slice(0, 500) })

    this.回合前快照 = null
    try {
      if (选项.工作区 && fs.existsSync(选项.工作区)) this.回合前快照 = 取快照(选项.工作区)
    } catch { this.回合前快照 = null }

    if (!this.子进程?.stdin?.writable) throw new Error('❌ Claude Code 未运行。')
    const 消息 = { type: 'user', message: { role: 'user', content: [{ type: 'text', text: 目标 }] } }
    this.子进程.stdin.write(JSON.stringify(消息) + '\n')

    if (this.预算计时) clearTimeout(this.预算计时)
    const 上限 = Math.max(1000, 选项.预算.maxMs || 600000)
    this.预算计时 = setTimeout(() => {
      选项.记事件('error', { 引擎: this.名称, 原因: '预算超时', maxMs: 上限 })
      void this.中断()
    }, 上限)

    return new Promise<引擎回合结果>((解决, 拒绝) => { this.回合待 = { 解决, 拒绝 } })
  }

  async 中断(): Promise<void> {
    if (!this.子进程?.stdin?.writable) return
    this.中断标记 = true
    try {
      const 控制 = { type: 'control_request', request_id: 'ctrl_' + randomUUID().replace(/-/g, ''), request: { subtype: 'interrupt' } }
      this.子进程.stdin.write(JSON.stringify(控制) + '\n')
    } catch {
      // 中断失败由 停止 兜底
    }
  }

  async 停止(): Promise<void> {
    if (this.已停止) return
    this.已停止 = true
    if (this.预算计时) { clearTimeout(this.预算计时); this.预算计时 = null }
    if (this.选项 && this.会话id) {
      this.选项.记事件('run_finished', { 引擎: this.名称, 线程id: this.会话id, 进程号: this.子进程?.pid ?? null, 状态: '已完成' })
    }
    try { this.子进程?.stdin?.end() } catch { /* 忽略 */ }
    try { this.子进程?.kill() } catch { /* Job kill 兜底 */ }
    this.子进程 = null
    try { this.权限服务?.close() } catch { /* 忽略 */ }
    this.权限服务 = null
    if (this.回合待) { this.回合待.拒绝(new Error('引擎已停止')); this.回合待 = null }
    if (this.启动待) { this.启动待.拒绝(new Error('引擎已停止')); this.启动待 = null }
    this.审批门.clear()
    this.工具名按id.clear()
  }

  private 进程退出(): void {
    this.子进程 = null
    if (this.启动待) { this.启动待.拒绝(new Error(this.启动错误 || 'Claude Code 进程意外退出')); this.启动待 = null }
    if (this.回合待) {
      this.回合待.解决({ 状态: 'failed', 文本: this.回合文本, 工具步数: this.工具步数, 回合id: this.当前回合id, 错误: this.启动错误 || 'Claude Code 进程意外退出' })
      this.回合待 = null
    }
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
    const 选项 = this.选项
    const type = String(msg.type || '')
    if (type === 'system') {
      if (msg.subtype === 'init' && this.启动待) { const 待 = this.启动待; this.启动待 = null; 待.解决() }
      return
    }
    if (!选项) return
    if (type === 'assistant') {
      const content = (msg.message && msg.message.content) || []
      for (const 块 of content) {
        if (块.type === 'text' && typeof 块.text === 'string') {
          this.回合文本 += 块.text
          this.最终文本 = this.回合文本
          选项.增量?.(块.text)
        } else if (块.type === 'tool_use') {
          this.工具步数++
          const 工具 = String(块.name || '')
          this.工具名按id.set(String(块.id || ''), 工具)
          选项.记事件('tool_call', { 引擎: this.名称, itemId: 块.id, tool: 工具, input: 块.input })
          this.检查步数预算()
        }
      }
      return
    }
    if (type === 'user') {
      const content = (msg.message && msg.message.content) || []
      for (const 块 of content) {
        if (块.type === 'tool_result') {
          const id = String(块.tool_use_id || '')
          const 工具 = this.工具名按id.get(id) || ''
          const 输出 = typeof 块.content === 'string' ? 块.content : JSON.stringify(块.content || '')
          const 沙箱: 智能体权限沙箱 = { 命令: 工具, 是否沙箱: this.隔离 !== 'host', AppContainer: this.隔离 === 'appcontainer' ? 引擎配置名 : '', 退出码: null, 超时: false, 强制终止: false }
          this.审批门.get(id)?.记录执行结果(沙箱)
          选项.记事件('tool_result', { 引擎: this.名称, 隔离模式: this.隔离, itemId: id, tool: 工具, 输出: 输出.slice(0, 2000), sandbox: 沙箱 })
        }
      }
      return
    }
    if (type === 'result') {
      if (this.预算计时) { clearTimeout(this.预算计时); this.预算计时 = null }
      const 成功 = msg.subtype === 'success' && !msg.is_error
      const 状态: 引擎回合结果['状态'] = this.中断标记 ? 'interrupted' : 成功 ? 'completed' : 'failed'
      const 文本 = String(msg.result || this.最终文本 || this.回合文本)
      let diff: 工作区diff | undefined
      if (this.回合前快照 && 选项.工作区) {
        try { diff = 对比快照(this.回合前快照, 取快照(选项.工作区)) } catch { diff = undefined }
      }
      this.回合前快照 = null
      const 清单 = diff ? [...diff.新增, ...diff.修改, ...diff.删除].map(x => ({ 路径: x.相对路径, 类型: x.类型, 二进制: x.二进制 })) : []
      const 清单上限 = 30
      const diff摘要 = diff
        ? { diff统计: diff.统计, diff源自快照: diff.源自快照, diff文件清单: 清单.slice(0, 清单上限), diff清单总数: 清单.length, diff清单已截断: 清单.length > 清单上限, diff前截断: diff.前截断, diff后截断: diff.后截断 }
        : {}
      选项.记事件('checkpoint', { 引擎: this.名称, 回合id: this.当前回合id, 状态, 工具步数: this.工具步数, 文本: 文本.slice(0, 2000), ...diff摘要 })
      if (this.回合待) {
        const 待 = this.回合待; this.回合待 = null
        待.解决({ 状态, 文本, 工具步数: this.工具步数, 回合id: this.当前回合id, 错误: 成功 ? undefined : String(msg.result || msg.subtype || ''), ...(diff ? { diff } : {}) })
      }
      return
    }
  }

  /** 目标路径是否在工作区内（含根本身）。与 Codex 同一硬边界。 */
  private 在工作区内(目标: string): boolean {
    if (!this.选项) return false
    const 文本 = String(目标 || '').trim()
    if (!文本) return true
    const 工作区 = path.resolve(this.选项.工作区)
    const 绝对 = path.isAbsolute(文本) ? path.resolve(文本) : path.resolve(工作区, 文本)
    const 相对 = path.relative(工作区, 绝对)
    return 相对 === '' || (!相对.startsWith('..') && !path.isAbsolute(相对))
  }

  /** 解析命令写目标（重定向 + 常见写 cmdlet），返回越界写目标。与 Codex 同一启发式。 */
  private 命令越界写目标(命令: string, cwd: string): string[] {
    if (!this.选项) return []
    const 文本 = String(命令 || '')
    if (!文本) return []
    const 基 = cwd && this.在工作区内(cwd) ? path.resolve(cwd) : path.resolve(this.选项.工作区)
    const 越界: string[] = []
    const 检查 = (raw: string | undefined) => {
      let 值 = String(raw || '').trim()
      if (!值) return
      if (值.startsWith('$') || 值.startsWith('@') || 值.startsWith('%')) return
      if (/^[0-9]+$/.test(值)) return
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

  private 起权限服务(): Promise<void> {
    return new Promise((解决, 拒绝) => {
      const 服务 = http.createServer((req, res) => {
        let 体 = ''
        req.on('data', d => { 体 += d })
        req.on('end', () => { void this.处理权限请求(体, res) })
      })
      服务.on('error', 拒绝)
      服务.listen(0, '127.0.0.1', () => {
        const 地址 = 服务.address()
        this.权限端口 = typeof 地址 === 'object' && 地址 ? 地址.port : 0
        this.权限服务 = 服务
        解决()
      })
    })
  }

  private async 处理权限请求(体: string, res: http.ServerResponse): Promise<void> {
    const 选项 = this.选项
    let 参: any = {}
    try { 参 = JSON.parse(体 || '{}') } catch { /* 忽略 */ }
    const 工具 = String(参.tool_name || '')
    const input = (参.input || {}) as Record<string, unknown>
    const 回 = (决定: Record<string, unknown>) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(决定)) }
    if (!选项) { 回({ behavior: 'deny', message: '引擎会话未启动' }); return }

    // 只读工具直接放行
    if (/^(Read|Glob|Grep|LS|NotebookRead)$/.test(工具)) { 回({ behavior: 'allow', updatedInput: input }); return }

    const 是写 = /^(Write|Edit|NotebookEdit|MultiEdit)$/.test(工具)
    const 是命令 = 工具 === 'Bash'
    let 越界 = false
    let 目标 = ''
    if (是写) {
      目标 = String(input.file_path || input.path || '')
      if (目标) 越界 = !this.在工作区内(目标)
    } else if (是命令) {
      const 命令 = String(input.command || '')
      const 写目标 = this.命令越界写目标(命令, 选项.工作区)
      if (写目标.length > 0) { 越界 = true; 目标 = 写目标[0] }
    }
    const action = 是命令 ? 'execute' : 'write'
    const callId = 'perm_' + randomUUID().replace(/-/g, '')
    const 门设置 = 越界
      ? { ...选项.设置, 开放爪: { ...(选项.设置.开放爪 || {}), 权限: { ...(选项.设置.开放爪?.权限 || {}), 默认操作: '拒绝' as const } } }
      : 选项.设置
    const 门 = 创建权限门({ runId: 选项.runId, callId, tool: 工具 || 'unknown', action, 设置: 门设置, 确认处理: 选项.确认处理 })
    const 标题 = 是命令 ? String(input.command || '').slice(0, 200) : `修改文件 ${目标}`
    const 风险 = 越界 ? `越界写拦截：目标「${目标}」超出工作区「${选项.工作区}」` : (是命令 ? '外部引擎请求执行命令' : '外部引擎请求写入文件')
    const 允许 = await 门.请求确认({ title: 标题, detail: 是命令 ? `工作目录：${选项.工作区}` : 目标, risk: 风险, kind: 是命令 ? 'command' : 'file' })
    if (越界) {
      门.记录执行结果({ 命令: 标题, 是否沙箱: this.隔离 !== 'host', AppContainer: this.隔离 === 'appcontainer' ? 引擎配置名 : '', 退出码: null, 超时: false, 强制终止: false })
      选项.记事件('tool_result', { 引擎: this.名称, itemId: callId, tool: 工具, 状态: 'denied', 越界拦截: true, 目标, 工作区: 选项.工作区 })
    } else if (允许) {
      // 权限回调发生在工具执行前，此时即可确定沙箱归属（退出码未知留 null，与 Write 类工具一致），
      // 把执行事实补写到本 CallId 的权限记录；Claude Code 的 tool_result 无对应 callId 可回填。
      门.记录执行结果({ 命令: 标题, 是否沙箱: this.隔离 !== 'host', AppContainer: this.隔离 === 'appcontainer' ? 引擎配置名 : '', 退出码: null, 超时: false, 强制终止: false })
    }
    回(允许 ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 越界 ? `越界写拦截：${目标} 超出工作区` : '权限门拒绝该操作' })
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
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const helper = 'D:/软件建设/小M（创造）/原始软件/资源/沙箱/沙箱启动器.exe'
const vendor = 'C:\\Users\\Administrator\\AppData\\Local\\DoubaoWork\\User Data\\sandbox_runtime\\bases\\fa694f517e5995233c80a9a8db5212c2\\node\\node_modules\\@openai\\codex\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc'
const rgSrc = path.join(vendor, 'codex-path', 'rg.exe')
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-ws-rg-'))
const rgDst = path.join(ws, 'rg.exe')
fs.copyFileSync(rgSrc, rgDst)
if (process.env.PROBE_RESTRICTED) {
  require('node:child_process').execSync('icacls "' + ws + '" /grant *S-1-15-2-2:(OI)(CI)RX /Q', { stdio: 'ignore' })
}
console.log('WS=' + ws)
// 模式 A：从工作区执行 rg（cwd=M 授权），install-dir 仍给 vendor
// 模式 B：PROBE_NO_INSTALL=1 时不给 install-dir
const args = ['--profile', process.env.PROBE_PROFILE || 'XiaoM.Engine', '--cwd', ws, '--timeout-ms', '15000', '--allow-internet', '0']
if (!process.env.PROBE_NO_INSTALL) args.push('--install-dir', vendor)
args.push('--', '"' + rgDst + '" --version')
const child = spawn(helper, args, { cwd: ws, env: { ...process.env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
let out = '', err = ''
child.stdout.on('data', d => out += d.toString('utf8'))
child.stderr.on('data', d => err += d.toString('utf8'))
child.on('exit', code => { console.log('EXIT=' + code); console.log('OUT=' + out.trim().slice(0, 300)); console.log('ERR=' + err.trim().slice(0, 300)); process.exit(0) })
setTimeout(() => { console.log('TIMEOUT'); try { child.kill() } catch {}; process.exit(0) }, 20000)

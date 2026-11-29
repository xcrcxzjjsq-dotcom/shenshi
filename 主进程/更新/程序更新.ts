import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { app } from 'electron'
import type { 应用设置, 更新检查结果 } from '../../共享/类型'

interface 程序清单 {
  version?: string
  notes?: string
  installer?: string
  sha256?: string
  size?: number
  signature?: string
}

/** 更新清单独立验签公钥（Ed25519 SPKI DER，Base64）。私钥不随安装包分发。 */
const 更新签名公钥 = 'MCowBQYDK2VwAyEAIJaCxjmsB8jhtUBTVbn5/WbrV45O9hD+t9M3e00US10='

/** 清单签名覆盖的固定字段；签名端必须使用完全相同的序列化。 */
export function 更新签名文本(清单: Pick<程序清单, 'version' | 'installer' | 'sha256' | 'size' | 'notes'>): string {
  return JSON.stringify({
    version: String(清单.version ?? '').trim(),
    installer: String(清单.installer ?? '').trim(),
    sha256: String(清单.sha256 ?? '').trim().toLowerCase(),
    size: Number(清单.size ?? 0),
    notes: String(清单.notes ?? '')
  })
}

/** 验证更新清单是否由持有私钥的发布者签名；公钥参数仅供测试使用。 */
export function 校验更新签名(清单: 程序清单, 公钥Base64 = 更新签名公钥): boolean {
  const 签名 = String(清单.signature ?? '').trim()
  if (!签名) return false
  try {
    const 公钥 = crypto.createPublicKey({ key: Buffer.from(公钥Base64, 'base64'), format: 'der', type: 'spki' })
    return crypto.verify(null, Buffer.from(更新签名文本(清单)), 公钥, Buffer.from(签名, 'base64'))
  } catch {
    return false
  }
}

function 版本数组(版本: string): number[] | null {
  const 匹配 = /^v?(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?:[-+][0-9A-Za-z.-]{1,64})?$/.exec(版本.trim())
  if (!匹配) return null
  return [Number.parseInt(匹配[1], 10), Number.parseInt(匹配[2], 10), Number.parseInt(匹配[3], 10)]
}

function 新版本(远端: string, 当前: string): boolean {
  const 甲 = 版本数组(远端)
  const 乙 = 版本数组(当前)
  if (!甲 || !乙) return false
  for (let 序 = 0; 序 < Math.max(甲.length, 乙.length); 序 += 1) {
    const 左 = 甲[序] ?? 0
    const 右 = 乙[序] ?? 0
    if (左 > 右) return true
    if (左 < 右) return false
  }
  return false
}

function 清单地址(设置: 应用设置): string {
  const 源 = String(设置.程序更新源 || '').trim()
  if (!源) return ''
  if (/\.json(\?|$)/i.test(源)) return 源
  return `${源.replace(/\/+$/, '')}/latest.json`
}

/** 更新源只接受 https；本机回环 http 仅用于开发调试 */
function 校验更新地址(原文: string, 字段: string): URL {
  let 网址: URL
  try {
    网址 = new URL(原文)
  } catch {
    throw new Error(`${字段}不是合法 URL`)
  }
  if (网址.username || 网址.password) throw new Error(`${字段}不能包含用户名或密码`)
  const 是回环 = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(网址.hostname)
  if (网址.protocol !== 'https:' && !(网址.protocol === 'http:' && 是回环)) {
    throw new Error(`${字段}必须使用 https://（仅本机 127.0.0.1/localhost 可用 http 调试）`)
  }
  return 网址
}

function 结果(部分: Partial<更新检查结果> & { ok: boolean; message: string }): 更新检查结果 {
  return {
    ok: 部分.ok,
    hasUpdate: Boolean(部分.hasUpdate),
    currentVersion: 部分.currentVersion ?? app.getVersion(),
    remoteVersion: 部分.remoteVersion ?? '',
    notes: 部分.notes ?? '',
    message: 部分.message
  }
}

/** 检查程序更新：读取 JSON 清单，比较版本号；不下载、不执行任何东西 */
export async function 检查程序更新(设置: 应用设置): Promise<更新检查结果> {
  const 地址 = 清单地址(设置)
  if (!地址) {
    return 结果({ ok: false, message: '还没有配置「程序更新源」。填写一个能访问 latest.json 的地址后再检查。' })
  }
  try {
    校验更新地址(地址, '程序更新源')
  } catch (错误) {
    return 结果({ ok: false, message: 错误 instanceof Error ? 错误.message : String(错误) })
  }

  let 响应: Response
  try {
    响应 = await fetch(`${地址}${地址.includes('?') ? '&' : '?'}_t=${Date.now()}`, {
      headers: { 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(20000)
    })
  } catch (错误) {
    return 结果({ ok: false, message: `连接更新源失败：${错误 instanceof Error ? 错误.message : String(错误)}` })
  }
  if (!响应.ok) return 结果({ ok: false, message: `更新清单返回 HTTP ${响应.status}` })
  try {
    if (响应.url) 校验更新地址(响应.url, '更新清单最终地址')
  } catch (错误) {
    return 结果({ ok: false, message: 错误 instanceof Error ? 错误.message : String(错误) })
  }

  let 清单: 程序清单
  try {
    清单 = (await 响应.json()) as 程序清单
  } catch {
    return 结果({ ok: false, message: '更新清单不是合法 JSON' })
  }
  const 远端版本 = String(清单.version || '').trim()
  if (!远端版本 || !清单.installer) {
    return 结果({ ok: false, message: '更新清单缺少 version 或 installer 字段' })
  }
  if (!版本数组(远端版本)) {
    return 结果({
      ok: false,
      remoteVersion: 远端版本,
      message: '更新清单的 version 必须是「主版本.次版本.修订版本」格式，例如 1.0.1；已拒绝这个更新'
    })
  }
  if (!清单.sha256 || !/^[a-f0-9]{64}$/i.test(清单.sha256)) {
    return 结果({
      ok: false,
      remoteVersion: 远端版本,
      message: '更新清单缺少合法的 sha256；为避免下载到被篡改的安装包，已拒绝这个更新'
    })
  }
  if (!校验更新签名(清单)) {
    return 结果({
      ok: false,
      remoteVersion: 远端版本,
      message: '更新清单缺少有效的独立签名，已拒绝这个更新；请使用发布者私钥重新签名 latest.json'
    })
  }

  const 有新 = 新版本(远端版本, app.getVersion())
  return 结果({
    ok: true,
    hasUpdate: 有新,
    currentVersion: app.getVersion(),
    remoteVersion: 远端版本,
    notes: String(清单.notes || ''),
    message: 有新 ? `发现新版本 ${远端版本}（当前 ${app.getVersion()}）` : `已是最新版本 ${app.getVersion()}`
  })
}

/** 只负责下载与校验，不执行安装包；返回本地路径，便于测试和分步确认 */
export async function 下载程序更新(设置: 应用设置): Promise<{ ok: boolean; message: string; 文件?: string }> {
  const 检查 = await 检查程序更新(设置)
  if (!检查.ok || !检查.hasUpdate) return { ok: false, message: 检查.message }

  const 地址 = 清单地址(设置)
  try {
    校验更新地址(地址, '程序更新源')
  } catch (错误) {
    return { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误) }
  }
  let 清单响应: Response
  try {
    清单响应 = await fetch(`${地址}${地址.includes('?') ? '&' : '?'}_t=${Date.now()}`, {
      signal: AbortSignal.timeout(20000)
    })
  } catch (错误) {
    return { ok: false, message: `重新读取更新清单失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
  if (!清单响应.ok) return { ok: false, message: `更新清单返回 HTTP ${清单响应.status}` }
  try {
    if (清单响应.url) 校验更新地址(清单响应.url, '更新清单最终地址')
  } catch (错误) {
    return { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误) }
  }
  let 清单: 程序清单
  try {
    清单 = (await 清单响应.json()) as 程序清单
  } catch {
    return { ok: false, message: '更新清单不是合法 JSON' }
  }
  if (String(清单.version || '').trim() !== 检查.remoteVersion) {
    return { ok: false, message: '更新清单在下载过程中发生变化，已停止下载，请重新检查更新' }
  }
  if (!清单.sha256 || !/^[a-f0-9]{64}$/i.test(清单.sha256)) {
    return { ok: false, message: '更新清单缺少合法的 sha256，已停止下载' }
  }
  if (!校验更新签名(清单)) {
    return { ok: false, message: '更新清单缺少有效的独立签名，已停止下载' }
  }
  let 安装包地址: URL
  try {
    安装包地址 = 校验更新地址(new URL(String(清单.installer), 地址).href, '安装包地址')
  } catch (错误) {
    return { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误) }
  }

  const 目录 = path.join(os.tmpdir(), 'xiaom-update')
  fs.mkdirSync(目录, { recursive: true })
  const 安全版本 = 检查.remoteVersion.replace(/[^0-9A-Za-z._-]/g, '_').slice(0, 80)
  const 文件 = path.resolve(目录, `神识-Setup-${安全版本}.exe`)
  if (path.dirname(文件) !== path.resolve(目录)) {
    return { ok: false, message: '安装包文件名异常，已拒绝写入下载目录之外' }
  }

  let 缓冲: Buffer
  try {
    const 下载 = await fetch(安装包地址, { signal: AbortSignal.timeout(15 * 60 * 1000) })
    if (!下载.ok) return { ok: false, message: `下载安装包失败：HTTP ${下载.status}` }
    if (下载.url) 校验更新地址(下载.url, '安装包最终地址')
    缓冲 = Buffer.from(await 下载.arrayBuffer())
  } catch (错误) {
    return { ok: false, message: `下载安装包失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }

  if (缓冲.length < 1024 * 1024) return { ok: false, message: `下载到的文件只有 ${缓冲.length} 字节，不像是安装包` }
  if (清单.size && 缓冲.length !== Number(清单.size)) {
    return { ok: false, message: `安装包大小不符：清单 ${清单.size} 字节，实际 ${缓冲.length} 字节` }
  }
  const 实际哈希 = crypto.createHash('sha256').update(缓冲).digest('hex')
  if (实际哈希.toLowerCase() !== String(清单.sha256).toLowerCase()) {
    return { ok: false, message: `安装包 SHA-256 校验失败，已放弃写入。期望 ${清单.sha256}，实际 ${实际哈希}` }
  }
  fs.writeFileSync(文件, 缓冲)
  return { ok: true, message: `安装包已下载并通过 SHA-256 校验：${文件}`, 文件 }
}

/**
 * 下载、校验并静默安装：安装包启动后神识 退出，由 NSIS 完成覆盖安装。
 * 注意：安装包若没有代码签名，Windows SmartScreen 仍可能弹出提示；这一步无法由未签名程序绕过。
 */
export async function 安装程序更新(设置: 应用设置): Promise<{ ok: boolean; message: string }> {
  const 下载 = await 下载程序更新(设置)
  if (!下载.ok || !下载.文件) return { ok: false, message: 下载.message }
  try {
    const { spawn } = require('node:child_process') as typeof import('node:child_process')
    const 进程 = spawn(下载.文件, ['/S'], { detached: true, stdio: 'ignore' })
    // spawn 只代表调用成功，真正启动成功要看 spawn 事件；拿到事件后再退出主程序
    const 启动结果 = await new Promise<{ ok: boolean; message: string }>((解决) => {
      let 已定 = false
      let 定时器: NodeJS.Timeout
      const 收口 = (结果: { ok: boolean; message: string }) => {
        if (已定) return
        已定 = true
        clearTimeout(定时器)
        解决(结果)
      }
      定时器 = setTimeout(() => 收口({ ok: false, message: '安装包启动超时，未收到启动确认；神识 将继续运行' }), 3000)
      进程.once('spawn', () => 收口({ ok: true, message: '' }))
      进程.once('error', (错误) => 收口({ ok: false, message: `启动安装包失败：${错误.message}` }))
    })
    if (!启动结果.ok) return { ok: false, message: 启动结果.message }
    进程.unref()
    setTimeout(() => app.quit(), 600)
    return { ok: true, message: '安装包已启动，神识 将退出并完成安装；安装完成后请重新打开神识' }
  } catch (错误) {
    return { ok: false, message: `启动安装包失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

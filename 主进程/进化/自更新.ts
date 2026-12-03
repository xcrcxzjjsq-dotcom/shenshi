import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { 数据目录 } from '../数据层/数据库'
import { 读取设置 } from '../数据层/设置仓库'
import { 保存技能 } from '../技能/技能库'
import { 追加提示词补丁 } from '../模型/提示词'
import { 备份当前状态 } from './进化引擎'
import { 新增进化记录 } from '../数据层/进化仓库'
import { 广播, 频道 } from '../事件总线'
import { 尝试解析JSON } from '../解析'
import { 校验自更新签名 } from '../../共享/更新签名'
import type { 更新检查结果, 操作结果, 进化事件 } from '../../共享/类型'

const 默认版本 = '1.0.0'
const 本地调试主机 = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

interface 更新清单 {
  version?: string
  notes?: string
  promptPatch?: string
  skills?: Array<{ name?: string; description?: string; tags?: string; content?: string }>
  /** Ed25519 签名（Base64），覆盖 自更新签名文本 的全部字段 */
  signature?: string
}

/**
 * 自我更新清单的形状。
 * 签名覆盖 version、notes、promptPatch 与 skills 全部字段（见 共享/更新签名.ts）。
 */


/**
 * 自我更新会改写系统提示词和技能库，因此清单必须来自可信通道：
 * 只接受 https；本机回环地址允许 http，便于本地调试。
 */
function 校验更新地址(原文: string): URL {
  let 网址: URL
  try {
    网址 = new URL(原文)
  } catch {
    throw new Error('更新清单地址不是合法 URL')
  }
  if (网址.username || 网址.password) throw new Error('更新清单地址不能包含用户名或密码')
  const 是回环 = 本地调试主机.has(网址.hostname)
  if (网址.protocol !== 'https:' && !(网址.protocol === 'http:' && 是回环)) {
    throw new Error('更新清单地址必须使用 https://（仅本机 127.0.0.1/localhost 可用 http 调试）')
  }
  return 网址
}


function 版本文件(): string {
  return path.join(数据目录(), '版本.json')
}

export function 读取本地版本(): string {
  try {
    if (!fs.existsSync(版本文件())) return 默认版本
    const 数据 = JSON.parse(fs.readFileSync(版本文件(), 'utf-8')) as { version?: string }
    return String(数据.version || 默认版本)
  } catch {
    return 默认版本
  }
}

function 写入本地版本(版本: string): void {
  const 文件 = 版本文件()
  const 临时 = `${文件}.tmp`
  fs.writeFileSync(
    临时,
    JSON.stringify({ version: 版本, updatedAt: new Date().toISOString() }, null, 2),
    'utf-8'
  )
  fs.renameSync(临时, 文件)
}

/** 语义化版本比较：返回 1 表示 甲>乙，-1 表示 甲<乙，0 相同 */
export function 比较版本(甲: string, 乙: string): number {
  const 拆分 = (文本: string) =>
    String(文本 || '')
      .replace(/^v/i, '')
      .split(/[.-]/)
      .map((段) => {
        const 数字 = Number(段)
        return Number.isFinite(数字) ? 数字 : 0
      })
  const A = 拆分(甲)
  const B = 拆分(乙)
  const 长度 = Math.max(A.length, B.length)
  for (let i = 0; i < 长度; i += 1) {
    const 甲值 = A[i] ?? 0
    const 乙值 = B[i] ?? 0
    if (甲值 > 乙值) return 1
    if (甲值 < 乙值) return -1
  }
  return 0
}

async function 拉取清单(): Promise<更新清单> {
  const 设置 = 读取设置()
  const 原文 = 设置.manifestUrl.trim()
  if (!原文) throw new Error('尚未配置更新清单地址（在设置 → 自动化 → 定时与进化 中填写 manifest 的 JSON 地址）')
  const 网址 = 校验更新地址(原文)

  const 响应 = await fetch(网址, { signal: AbortSignal.timeout(20000) })
  if (!响应.ok) throw new Error(`拉取更新清单失败：HTTP ${响应.status}`)
  if (响应.url) {
    // fetch 会自动跟随重定向；必须检查最终地址，防止 https 被重定向到明文 http
    校验更新地址(响应.url)
  }
  const 文本 = await 响应.text()
  const 清单 = 尝试解析JSON<更新清单>(文本)
  if (!清单 || !清单.version) throw new Error('更新清单格式不正确，至少需要 {"version":"x.y.z"}')
  const 版本 = String(清单.version).trim()
  if (!/^v?\d{1,9}\.\d{1,9}\.\d{1,9}(?:[-+][0-9A-Za-z.-]{1,64})?$/.test(版本)) {
    throw new Error('更新清单的 version 必须是「主版本.次版本.修订版本」格式')
  }
  if (String(清单.notes ?? '').length > 2000) throw new Error('更新清单的 notes 超过 2000 字上限')
  if (String(清单.promptPatch ?? '').length > 8000) throw new Error('更新清单的 promptPatch 超过 8000 字上限')
  const 技能列表 = 清单.skills ?? []
  if (!Array.isArray(技能列表)) throw new Error('更新清单的 skills 必须是数组')
  if (技能列表.length > 20) throw new Error('更新清单一次最多下发 20 个技能')
  for (const 技能 of 技能列表) {
    if (String(技能?.content ?? '').length > 100000) {
      throw new Error(`更新技能「${String(技能?.name ?? '').slice(0, 40) || '未命名'}」超过 100KB 上限`)
    }
  }
  const 签名通过 = 校验自更新签名({ ...清单, version: 版本 })
  if (!签名通过) {
    if (process.env.XIAOM_ALLOW_UNSIGNED_SELF_UPDATE !== '1') {
      throw new Error(
        '更新清单缺少有效的签名，已拒绝应用。自我更新会改写系统提示词与技能库，必须由发布者私钥签名；' +
          '如只是本机调试，可临时设置环境变量 XIAOM_ALLOW_UNSIGNED_SELF_UPDATE=1。'
      )
    }
    console.warn('[自更新] 已按 XIAOM_ALLOW_UNSIGNED_SELF_UPDATE=1 放行未签名清单，仅限本机调试')
  }
  return { ...清单, version: 版本 }
}

/** 检查是否有新版本（启动时与手动都会调用） */
export async function 检查更新(): Promise<更新检查结果> {
  const 本地 = 读取本地版本()
  try {
    const 清单 = await 拉取清单()
    const 远端 = String(清单.version)
    const 有更新 = 比较版本(远端, 本地) > 0
    const 结果: 更新检查结果 = {
      ok: true,
      hasUpdate: 有更新,
      currentVersion: 本地,
      remoteVersion: 远端,
      notes: String(清单.notes ?? ''),
      message: 有更新 ? `发现新版本 ${远端}（当前 ${本地}）` : `已是最新版本（${本地}）`
    }
    if (有更新) {
      const 事件: 进化事件 = { type: '更新可用', message: 结果.message, at: Date.now() }
      广播(频道.进化, 事件)
    }
    return 结果
  } catch (错误) {
    return {
      ok: false,
      hasUpdate: false,
      currentVersion: 本地,
      remoteVersion: '',
      notes: '',
      message: 错误 instanceof Error ? 错误.message : String(错误)
    }
  }
}

/** 一键自我更新：拉取清单中的提示词补丁与技能，落盘后重启应用 */
export async function 应用更新(): Promise<操作结果> {
  try {
    const 清单 = await 拉取清单()
    const 远端 = String(清单.version)
    const 本地 = 读取本地版本()
    if (比较版本(远端, 本地) <= 0) {
      return { ok: true, message: `当前已是最新版本（${本地}），无需更新` }
    }

    const 待写技能 = (清单.skills ?? []).filter(
      (技能) => String(技能.name ?? '').trim() && String(技能.content ?? '').trim()
    )
    const 补丁 = String(清单.promptPatch ?? '').trim()

    // 清单只有版本号和说明时不算更新：不写版本号、不重启，避免版本涨了但什么都没变
    if (待写技能.length === 0 && !补丁) {
      return {
        ok: true,
        message: `清单 ${远端} 没有可应用的变更（既没有技能，也没有提示词补丁），已忽略本次更新`
      }
    }

    // 覆盖技能前先备份提示词与整套技能，出问题可回滚
    const 备份目录 = 备份当前状态()

    let 技能数 = 0
    const 失败: string[] = []
    for (const 技能 of 待写技能) {
      const 名称 = String(技能.name ?? '').trim()
      const 正文 = String(技能.content ?? '').trim()
      try {
        保存技能({
          name: 名称,
          description: String(技能.description ?? '').trim() || `技能：${名称}`,
          tags: String(技能.tags ?? '').trim(),
          content: 正文
        })
        技能数 += 1
      } catch (错误) {
        失败.push(`${名称}：${错误 instanceof Error ? 错误.message : String(错误)}`)
      }
    }

    // 只要有技能没写成功，就不能推进版本号或追加提示词，否则会出现“提示已更新、实际缺技能”
    if (失败.length > 0) {
      return {
        ok: false,
        message: `更新未应用：${失败.length} 个技能写入失败（${失败.slice(0, 3).join('；')}）。版本号未推进，备份在 ${备份目录}`
      }
    }

    if (补丁) 追加提示词补丁(`【来自更新 ${远端}】\n${补丁}`)

    写入本地版本(远端)
    新增进化记录({
      type: '一键更新',
      title: `自我更新 ${本地} → ${远端}`,
      content:
        `更新说明：${String(清单.notes ?? '（无）')}\n写入技能：${技能数} 个\n提示词补丁：${补丁 ? '已追加' : '无'}\n` +
        `备份目录：${path.relative(数据目录(), 备份目录)}`,
      applied: true
    })

    const 事件: 进化事件 = { type: '更新已应用', message: `已更新到 ${远端}，即将重启`, at: Date.now() }
    广播(频道.进化, 事件)

    setTimeout(() => {
      app.relaunch()
      app.exit(0)
    }, 1200)

    return { ok: true, message: `已更新到 ${远端}（写入技能 ${技能数} 个），应用将在 1 秒后自动重启` }
  } catch (错误) {
    return { ok: false, message: `更新失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { app } from 'electron'
import JSZip from 'jszip'
import { 数据目录 } from '../基础/路径'
import { 取能力, 取能力模块 } from '../内核/能力'

const 库运维 = 取能力模块<typeof import('../数据层/数据库')>('数据层.数据库运维', '诊断')
const {
  数据库文件列表,
  关闭数据库,
  获取数据库,
  落盘全部数据库,
  进入维护模式,
  退出维护模式
} = 库运维
import { 脱敏设置 } from '../../共享/脱敏'
import { 停止所有生成 } from '../模型/代理循环'
import { 停止常驻执行器 } from '../定时/常驻执行器'

// 设置能力经内核派发，调用方 '诊断'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '诊断')

function 补零(值: number): string {
  return String(值).padStart(2, '0')
}

function 日期文本(时间 = Date.now()): string {
  const 日期 = new Date(时间)
  return `${日期.getFullYear()}${补零(日期.getMonth() + 1)}${补零(日期.getDate())}`
}

function 时间文本(时间 = Date.now()): string {
  const 日期 = new Date(时间)
  return `${日期.getFullYear()}-${补零(日期.getMonth() + 1)}-${补零(日期.getDate())} ${补零(日期.getHours())}:${补零(日期.getMinutes())}:${补零(日期.getSeconds())}`
}

/** 崩溃日志目录 */
export function 崩溃日志目录(): string {
  const 目录 = path.join(数据目录(), '崩溃日志')
  fs.mkdirSync(目录, { recursive: true })
  return 目录
}

/** 追加一条崩溃日志；写日志本身失败时静默，绝不能再次抛出 */
export function 写崩溃日志(类型: string, 错误: unknown, 附加?: Record<string, string>): void {
  try {
    const 文件 = path.join(崩溃日志目录(), `崩溃-${日期文本()}.log`)
    const 信息 = 错误 instanceof Error ? 错误.stack || 错误.message : typeof 错误 === 'string' ? 错误 : JSON.stringify(错误)
    const 行 = [
      `===== ${时间文本()} [${类型}] =====`,
      `版本：${app.getVersion()}  平台：${process.platform} ${process.arch}`,
      ...Object.entries(附加 ?? {}).map(([键, 值]) => `${键}：${值}`),
      信息 || '(无错误详情)',
      ''
    ].join('\n')
    fs.appendFileSync(文件, `${行}\n`, 'utf-8')
  } catch {
    // 日志写失败不能再影响主流程
  }
}

/** 安装主进程兜底日志钩子；界面进程崩溃在 main.ts 里另外记录 */
export function 安装崩溃日志(): void {
  process.on('uncaughtException', (错误) => {
    写崩溃日志('未捕获异常', 错误)
  })
  process.on('unhandledRejection', (原因) => {
    写崩溃日志('未处理的 Promise 拒绝', 原因)
  })
}

/** 数据库概况：主库与四个分类库的文件大小、各表行数、完整性检查结果 */
function 数据库概况(): string {
  const 行: string[] = []
  const 库 = 获取数据库()
  for (const 项 of 数据库文件列表()) {
    try {
      行.push(`数据库文件（${项.主 ? '主库' : 项.别名}）：${项.路径}`)
      行.push(`文件大小：${fs.existsSync(项.路径) ? fs.statSync(项.路径).size : 0} 字节`)
      const 完整性 = 库.pragma(`${项.别名}.integrity_check`) as Array<{ integrity_check: string }>
      行.push(`完整性检查：${完整性.map((条) => 条.integrity_check).join(' / ')}`)
      const 表 = 库
        .prepare(
          `SELECT name FROM ${项.别名}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
        )
        .all() as Array<{ name: string }>
      for (const 表项 of 表) {
        try {
          const 数 = 库.prepare(`SELECT COUNT(*) AS n FROM ${项.别名}."${表项.name}"`).get() as { n: number }
          行.push(`表 ${表项.name}：${数.n} 行`)
        } catch {
          行.push(`表 ${表项.name}：读取行数失败`)
        }
      }
      try {
        const 检查 = 库.pragma(`${项.别名}.wal_checkpoint(PASSIVE)`) as Array<Record<string, number>>
        行.push(`WAL：${JSON.stringify(检查)}`)
      } catch {
        // 忽略
      }
    } catch (错误) {
      行.push(`数据库概况读取失败（${项.名称}）：${错误 instanceof Error ? 错误.message : String(错误)}`)
    }
  }
  return 行.join('\n')
}

/** 收集近期崩溃日志（最多 3 个文件、每个 200KB） */
function 崩溃日志内容(): Array<{ 名称: string; 内容: Buffer }> {
  const 目录 = 崩溃日志目录()
  const 结果: Array<{ 名称: string; 内容: Buffer }> = []
  try {
    const 文件 = fs
      .readdirSync(目录)
      .filter((项) => 项.endsWith('.log'))
      .sort()
      .slice(-3)
    for (const 名 of 文件) {
      const 完整 = path.join(目录, 名)
      const 大小 = fs.statSync(完整).size
      const 缓冲 = fs.readFileSync(完整)
      结果.push({ 名称: `崩溃日志/${名}`, 内容: 大小 > 200 * 1024 ? 缓冲.subarray(大小 - 200 * 1024) : 缓冲 })
    }
  } catch {
    // 忽略
  }
  return 结果
}

function 目录文件(目录: string, 前缀: string, 上限 = 40, 允许名单?: string[]): Array<{ 名称: string; 内容: Buffer }> {
  const 结果: Array<{ 名称: string; 内容: Buffer }> = []
  try {
    if (!fs.existsSync(目录)) return 结果
    const 列表 = fs
      .readdirSync(目录)
      .filter((项) => (允许名单 ? 允许名单.includes(项) : 项.endsWith('.md') || 项.endsWith('.json')))
      .slice(-上限)
    for (const 名 of 列表) {
      const 完整 = path.join(目录, 名)
      const 信息 = fs.statSync(完整)
      if (!信息.isFile() || 信息.size > 512 * 1024) continue
      结果.push({ 名称: `${前缀}/${名}`, 内容: fs.readFileSync(完整) })
    }
  } catch {
    // 忽略
  }
  return 结果
}

/** 生成诊断包：环境、脱敏设置、数据库概况、崩溃/进化日志 */
export async function 生成诊断包(目标文件: string): Promise<string> {
  const 设置 = 读取设置()
  const 摘要 = [
    '神识 诊断包',
    `生成时间：${时间文本()}`,
    `应用版本：${app.getVersion()}`,
    `Electron：${process.versions.electron}  Chromium：${process.versions.chrome}  Node：${process.versions.node}`,
    `系统：${os.type()} ${os.release()} ${os.arch()}，${os.cpus().length} 核，内存 ${(os.totalmem() / 1024 / 1024 / 1024).toFixed(1)} GB`,
    `用户数据目录：${app.getPath('userData')}`,
    `数据目录：${数据目录()}`,
    '',
    '—— 当前设置（密钥已脱敏）——',
    JSON.stringify(脱敏设置(设置), null, 2),
    '',
    '—— 数据库概况 ——',
    数据库概况(),
    '',
    '—— 最近系统提示补丁 / 版本 ——'
  ].join('\n')

  const 压缩 = new JSZip()
  压缩.file('诊断摘要.txt', 摘要)
  压缩.file('设置-脱敏.json', JSON.stringify(脱敏设置(设置), null, 2))
  for (const 项 of 崩溃日志内容()) 压缩.file(项.名称, 项.内容)
  for (const 项 of 目录文件(path.join(数据目录(), '进化日志'), '进化日志')) 压缩.file(项.名称, 项.内容)
  for (const 项 of 目录文件(数据目录(), '数据文件', 40, [
    '系统提示核心.md',
    '提示词补丁.md',
    '提示词补丁待审核.md',
    '版本.json'
  ])) 压缩.file(项.名称, 项.内容)
  压缩.file(
    '如何使用诊断包.txt',
    [
      '这个压缩包用于排查神识 的问题，包含：',
      '1. 诊断摘要.txt：版本、系统、数据库概况与脱敏后的设置。',
      '2. 崩溃日志/：主进程与界面进程的异常记录。',
      '3. 进化日志/：自进化与定时复盘的记录。',
      '4. 设置-脱敏.json：API Key 只保留首尾各 4 位，不会泄露完整密钥。',
      '',
      '注意：所有业务数据库（数据/小M.db 与 对话、记忆、设置、API Key 下的分类库）都没有放进诊断包，避免泄露聊天内容和密钥；如需进一步排查，请用「备份数据」单独备份。',
      ''
    ].join('\n')
  )
  const 缓冲 = await 压缩.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  fs.mkdirSync(path.dirname(目标文件), { recursive: true })
  fs.writeFileSync(目标文件, 缓冲)
  return 目标文件
}

interface 恢复项 {
  名称: string
  文件: string
  目录: boolean
  目标: string
}

/**
 * 停掉本程序的后台执行进程（--run-task / --shenshi-daemon / --executor-daemon / --executor-launch）。
 * 这些进程不受单实例锁约束，恢复数据时若还在写库，会把旧数据写回刚恢复的库里。
 * 只杀命令行里带上述开关的本程序进程，不动前台自己，也不动用户其它程序。
 */
function 停止后台执行进程(): string[] {
  const 开关 = ['--run-task', '--shenshi-daemon', '--executor-daemon', '--executor-launch']
  const 已停: string[] = []
  try {
    const 脚本 =
      'Get-CimInstance Win32_Process | Where-Object { $_.CommandLine } | ' +
      'Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress'
    const 输出 = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 脚本], {
      encoding: 'utf8',
      timeout: 20_000,
      windowsHide: true
    })
    const 解析 = JSON.parse(String(输出 || '[]')) as
      | Array<{ ProcessId?: number; Name?: string; CommandLine?: string }>
      | { ProcessId?: number; Name?: string; CommandLine?: string }
    const 全部 = Array.isArray(解析) ? 解析 : [解析]
    for (const 项 of 全部) {
      const 进程号 = Number(项.ProcessId) || 0
      const 命令行 = String(项.CommandLine || '')
      if (!进程号 || 进程号 === process.pid) continue
      if (!开关.some((标记) => 命令行.includes(标记))) continue
      try {
        execFileSync('taskkill', ['/pid', String(进程号), '/T', '/F'], { timeout: 10_000, windowsHide: true })
        已停.push(`${项.Name || '进程'} ${进程号}`)
      } catch {
        // 已经退出或没有权限：不阻断恢复，后面还有停执行器标记的兜底
      }
    }
  } catch {
    // 查询失败（非 Windows、PowerShell 不可用）时只停常驻执行器
  }
  停止常驻执行器()
  return 已停
}

/** 校验并恢复一个备份目录：先做完整性检查，再自动备份当前数据，最后替换并重启 */
export function 恢复备份(备份目录: string): { ok: boolean; message: string; 重启: boolean } {
  const 主备份 = path.join(备份目录, '小M.db')
  if (!fs.existsSync(主备份)) {
    return { ok: false, message: '这个目录里没有 小M.db，可能不是神识的备份文件夹', 重启: false }
  }

  const 分类备份 = [
    { 名称: '对话.db', 表: ['会话表', '消息表'] },
    { 名称: '记忆.db', 表: ['记忆表'] },
    { 名称: '设置.db', 表: ['设置表'] },
    { 名称: '密钥.db', 表: ['密钥表'] }
  ]
  const 存在分类 = 分类备份.filter((项) => fs.existsSync(path.join(备份目录, 项.名称)))
  if (存在分类.length > 0 && 存在分类.length < 分类备份.length) {
    return { ok: false, message: '备份里的分类数据库不完整，缺少对话/记忆/设置/密钥中的一部分，已停止恢复', 重启: false }
  }
  const 新格式 = 存在分类.length === 分类备份.length

  const Database = require('better-sqlite3') as typeof import('better-sqlite3')
  const 校验 = (文件: string, 必需表: string[]): string => {
    try {
      const 验证 = new Database(文件, { readonly: true })
      try {
        const 结果 = 验证.pragma('integrity_check') as Array<{ integrity_check: string }>
        if (!结果.every((项) => 项.integrity_check === 'ok')) return '完整性检查未通过'
        const 表 = new Set(
          (验证.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map(
            (项) => 项.name
          )
        )
        for (const 名 of 必需表) {
          if (!表.has(名)) return `缺少数据表 ${名}`
        }
        return ''
      } finally {
        验证.close()
      }
    } catch (错误) {
      return 错误 instanceof Error ? 错误.message : String(错误)
    }
  }

  const 主库错误 = 校验(主备份, [])
  if (主库错误) {
    return { ok: false, message: `备份主库无法读取：${主库错误}，已停止恢复`, 重启: false }
  }
  const 主表 = (() => {
    try {
      const 验证 = new Database(主备份, { readonly: true })
      try {
        return new Set(
          (验证.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map(
            (项) => 项.name
          )
        )
      } finally {
        验证.close()
      }
    } catch {
      return new Set<string>()
    }
  })()
  const 主库有旧分类表 = ['会话表', '记忆表', '设置表'].some((项) => 主表.has(项))

  if (新格式) {
    if (主库有旧分类表) {
      return { ok: false, message: '备份格式混合：主库仍含旧分类表，同时又有分类库文件，已停止恢复', 重启: false }
    }
    for (const 项 of 分类备份) {
      const 错误 = 校验(path.join(备份目录, 项.名称), 项.表)
      if (错误) return { ok: false, message: `备份库 ${项.名称} 无法读取：${错误}，已停止恢复`, 重启: false }
    }
  } else {
    if (!主库有旧分类表) {
      return {
        ok: false,
        message: '备份缺少对话/记忆/设置/密钥分类库，主库里也没有旧分类表，无法判断数据格式，已停止恢复',
        重启: false
      }
    }
    if (主表.size < 4) {
      return { ok: false, message: '备份数据库里没有找到完整的神识 数据表，已停止恢复', 重启: false }
    }
  }

  const 数据 = 数据目录()
  const 数据库项 = 数据库文件列表()
  const 安全目录 = path.join(数据, `恢复前自动备份-${日期文本()}-${Date.now() % 100000}`)
  fs.mkdirSync(安全目录, { recursive: true })

  const 恢复项: 恢复项[] = []
  for (const 项 of 数据库项) {
    const 备份名 = 项.主 ? '小M.db' : 项.名称
    const 备份路径 = path.join(备份目录, 备份名)
    if (项.主 || (新格式 && fs.existsSync(备份路径))) {
      恢复项.push({ 名称: 备份名, 文件: 备份路径, 目录: false, 目标: 项.路径 })
      for (const 后缀 of ['-wal', '-shm']) {
        恢复项.push({
          名称: `${备份名}${后缀}`,
          文件: `${备份路径}${后缀}`,
          目录: false,
          目标: `${项.路径}${后缀}`
        })
      }
    }
  }

  恢复项.push(
    { 名称: '技能', 文件: path.join(备份目录, '技能'), 目录: true, 目标: path.join(数据, '技能') },
    { 名称: '技能库', 文件: path.join(备份目录, '技能库'), 目录: true, 目标: path.join(数据, '技能库') },
    { 名称: '专家个性', 文件: path.join(备份目录, '专家个性'), 目录: true, 目标: path.join(数据, '专家个性') },
    { 名称: '插件', 文件: path.join(备份目录, '插件'), 目录: true, 目标: path.join(数据, '插件') },
    { 名称: '连接器', 文件: path.join(备份目录, '连接器'), 目录: true, 目标: path.join(数据, '连接器') },
    { 名称: '审计', 文件: path.join(备份目录, '审计'), 目录: true, 目标: path.join(数据, '审计') },
    { 名称: '版本', 文件: path.join(备份目录, '版本'), 目录: true, 目标: path.join(数据, '版本') },
    { 名称: '进化日志', 文件: path.join(备份目录, '进化日志'), 目录: true, 目标: path.join(数据, '进化日志') },
    { 名称: '崩溃日志', 文件: path.join(备份目录, '崩溃日志'), 目录: true, 目标: path.join(数据, '崩溃日志') },
    { 名称: '自改造', 文件: path.join(备份目录, '自改造'), 目录: true, 目标: path.join(数据, '自改造') },
    {
      名称: '网关备份',
      文件: path.join(备份目录, '网关备份'),
      目录: true,
      目标: path.join(数据, '设置', '网关', '运行', '备份')
    },
    {
      名称: '系统提示核心.md',
      文件: path.join(备份目录, '系统提示核心.md'),
      目录: false,
      目标: path.join(数据, '系统提示核心.md')
    },
    {
      名称: '提示词补丁.md',
      文件: path.join(备份目录, '提示词补丁.md'),
      目录: false,
      目标: path.join(数据, '提示词补丁.md')
    },
    {
      名称: '提示词补丁待审核.md',
      文件: path.join(备份目录, '提示词补丁待审核.md'),
      目录: false,
      目标: path.join(数据, '提示词补丁待审核.md')
    },
    { 名称: '版本.json', 文件: path.join(备份目录, '版本.json'), 目录: false, 目标: path.join(数据, '版本.json') }
  )

  const 现有: Array<{ 名称: string; 路径: string }> = []
  for (const 项 of 数据库文件列表()) {
    现有.push({ 名称: 项.名称, 路径: 项.路径 })
    现有.push({ 名称: `${项.名称}-wal`, 路径: `${项.路径}-wal` })
    现有.push({ 名称: `${项.名称}-shm`, 路径: `${项.路径}-shm` })
  }
  现有.push(
    { 名称: '技能', 路径: path.join(数据, '技能') },
    { 名称: '技能库', 路径: path.join(数据, '技能库') },
    { 名称: '专家个性', 路径: path.join(数据, '专家个性') },
    { 名称: '插件', 路径: path.join(数据, '插件') },
    { 名称: '进化日志', 路径: path.join(数据, '进化日志') },
    { 名称: '崩溃日志', 路径: path.join(数据, '崩溃日志') },
    { 名称: '自改造', 路径: path.join(数据, '自改造') },
    { 名称: '系统提示核心.md', 路径: path.join(数据, '系统提示核心.md') },
    { 名称: '提示词补丁.md', 路径: path.join(数据, '提示词补丁.md') },
    { 名称: '提示词补丁待审核.md', 路径: path.join(数据, '提示词补丁待审核.md') },
    { 名称: '版本.json', 路径: path.join(数据, '版本.json') }
  )

  let 维护已开启 = false
  try {
    // 1. 先停掉后台执行进程与所有生成，再把每个库的 WAL 落盘；避免旧任务在恢复后继续写入
    停止后台执行进程()
    停止所有生成()
    let 检查点: Array<{ busy?: number; log?: number; checkpointed?: number }>
    try {
      检查点 = 落盘全部数据库()
    } catch (错误) {
      return {
        ok: false,
        message: `恢复前无法完成 WAL 落盘：${错误 instanceof Error ? 错误.message : String(错误)}`,
        重启: false
      }
    }
    if (检查点.some((项) => Number(项.busy ?? 0) !== 0)) {
      return { ok: false, message: '数据库仍在被其他操作占用，请退出神识 后重试恢复', 重启: false }
    }

    // 2. 关闭数据库连接，确保复制的是完整、不再变化的库
    if (!关闭数据库()) {
      return { ok: false, message: '数据库连接未能安全关闭，已停止恢复，当前数据没有改动', 重启: false }
    }
    // 关连接之后到重启之间，任何代码再碰数据库都会拿到明确错误，而不是把旧库重新打开
    进入维护模式('恢复备份')
    维护已开启 = true

    // 3. 关闭后把当前数据复制到安全目录，失败时用于回滚
    for (const 项 of 现有) {
      if (!fs.existsSync(项.路径)) continue
      const 目标 = path.join(安全目录, 项.名称)
      if (fs.statSync(项.路径).isDirectory()) fs.cpSync(项.路径, 目标, { recursive: true })
      else fs.copyFileSync(项.路径, 目标)
    }

    // 4. 删除所有库的 WAL/SHM；旧格式还要删掉分类库文件，让启动时从主库重新拆分
    for (const 项 of 数据库文件列表()) {
      for (const 后缀 of ['', '-wal', '-shm']) {
        const 文件 = `${项.路径}${后缀}`
        if (fs.existsSync(文件)) fs.rmSync(文件)
      }
    }

    // 5. 覆盖恢复
    for (const 项 of 恢复项) {
      if (!fs.existsSync(项.文件)) continue
      fs.mkdirSync(path.dirname(项.目标), { recursive: true })
      if (项.目录) {
        if (fs.existsSync(项.目标)) fs.rmSync(项.目标, { recursive: true, force: true })
        fs.cpSync(项.文件, 项.目标, { recursive: true })
      } else {
        fs.copyFileSync(项.文件, 项.目标)
      }
    }
  } catch (错误) {
    if (维护已开启) 退出维护模式()
    // 恢复中途失败：把安全备份拷回去，尽量保证原数据可用
    try {
      for (const 项 of 现有) {
        const 来源 = path.join(安全目录, 项.名称)
        if (!fs.existsSync(来源)) continue
        fs.mkdirSync(path.dirname(项.路径), { recursive: true })
        if (fs.statSync(来源).isDirectory()) fs.cpSync(来源, 项.路径, { recursive: true })
        else fs.copyFileSync(来源, 项.路径)
      }
    } catch {
      // 回滚也失败时保留安全目录路径给用户
    }
    return {
      ok: false,
      message: `恢复失败：${错误 instanceof Error ? 错误.message : String(错误)}。原数据已尝试回滚，安全副本在 ${安全目录}`,
      重启: false
    }
  }

  return {
    ok: true,
    message: `恢复成功${新格式 ? '' : '（旧版备份，启动时会自动拆分分类库）'}，正在重启神识。恢复前的数据已备份到 ${安全目录}`,
    重启: true
  }
}

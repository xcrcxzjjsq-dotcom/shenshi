import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

/**
 * 统一数据根目录。
 *
 * 规则：
 * 1. 新安装默认使用「软件安装目录\设置」；安装目录不可写时回退到旧版用户数据目录。
 * 2. 用户可以在设置页更换根目录；更换后复制旧数据、校验通过，再把新位置写进定位文件。
 * 3. 定位文件必须放在数据根目录之外，否则根目录一换就找不到新位置。
 *    首选「安装目录\数据位置.json」，安装目录不可写时退回「用户数据目录\数据位置.json」。
 */

const 定位文件名 = '数据位置.json'
const 环境变量名 = 'XM_DATA_ROOT'
const 根目录名 = '设置'

let 缓存根目录 = ''

interface 定位文件内容 {
  版本?: number
  数据根目录?: string
  更新时间?: string
}

function 规范化(路径: string): string {
  const 结果 = path.resolve(String(路径 || '').trim())
  return 结果.length > 3 ? 结果.replace(/[\\/]+$/, '') : 结果
}

function 同路径(甲: string, 乙: string): boolean {
  const 一 = 规范化(甲)
  const 二 = 规范化(乙)
  return process.platform === 'win32' ? 一.toLowerCase() === 二.toLowerCase() : 一 === 二
}

/** 软件安装目录；开发环境使用工程根，避免把数据写进 Electron 自带目录 */
export function 安装目录(): string {
  if (app.isPackaged) return path.dirname(app.getPath('exe'))
  return app.getAppPath()
}

/** 安装目录旁的定位文件 */
export function 安装目录定位文件(): string {
  return path.join(安装目录(), 定位文件名)
}

/** 安装目录不可写时使用的定位文件 */
export function 用户目录定位文件(): string {
  return path.join(app.getPath('userData'), 定位文件名)
}

/** 新安装默认数据根 */
export function 默认数据根目录(): string {
  return path.join(安装目录(), 根目录名)
}

/** 旧版数据根，仅用于兼容升级与安装目录不可写时的回退 */
export function 旧版数据根目录(): string {
  return path.join(app.getPath('userData'), '数据')
}

function 读取定位(文件: string): string {
  try {
    if (!fs.existsSync(文件)) return ''
    const 内容 = JSON.parse(fs.readFileSync(文件, 'utf-8')) as 定位文件内容
    const 路径 = String(内容.数据根目录 ?? '').trim()
    if (!路径 || !path.isAbsolute(路径)) return ''
    return 规范化(路径)
  } catch {
    return ''
  }
}

function 写定位(文件: string, 根目录: string): void {
  fs.mkdirSync(path.dirname(文件), { recursive: true })
  const 内容: 定位文件内容 = {
    版本: 1,
    数据根目录: 规范化(根目录),
    更新时间: new Date().toISOString()
  }
  fs.writeFileSync(文件, JSON.stringify(内容, null, 2), 'utf-8')
}

/** 写定位文件：优先安装目录；不可写时退回用户数据目录 */
export function 保存数据根位置(根目录: string): string {
  const 目标 = 规范化(根目录)
  try {
    fs.mkdirSync(目标, { recursive: true })
    写定位(安装目录定位文件(), 目标)
    return 安装目录定位文件()
  } catch {
    写定位(用户目录定位文件(), 目标)
    return 用户目录定位文件()
  }
}

function 可写(目录: string): boolean {
  try {
    fs.mkdirSync(目录, { recursive: true })
    const 探针 = path.join(目录, `.写入检测-${process.pid}-${Date.now()}`)
    fs.writeFileSync(探针, 'ok', 'utf-8')
    fs.rmSync(探针, { force: true })
    return true
  } catch {
    return false
  }
}

/** 当前定位文件；优先安装目录，其次用户数据目录 */
export function 当前定位文件(): string {
  if (fs.existsSync(安装目录定位文件()) && 读取定位(安装目录定位文件())) {
    return 安装目录定位文件()
  }
  if (fs.existsSync(用户目录定位文件()) && 读取定位(用户目录定位文件())) {
    return 用户目录定位文件()
  }
  return ''
}

function 环境覆盖(): string {
  const 环境 = String(process.env[环境变量名] ?? '').trim()
  return 环境 && path.isAbsolute(环境) ? 规范化(环境) : ''
}

/** 当前数据根目录；只解析，不创建目录 */
export function 数据根目录(): string {
  if (缓存根目录) return 缓存根目录

  const 环境 = 环境覆盖()
  if (环境) {
    缓存根目录 = 环境
    return 缓存根目录
  }

  const 定位 = 当前定位文件()
  if (定位) {
    const 已保存 = 读取定位(定位)
    // 复制安装目录到另一台电脑时，定位文件可能仍指向旧机器的绝对路径；
    // 目标目录不存在就回退默认根，避免在新电脑上凭空创建一个空数据目录。
    if (已保存 && (fs.existsSync(已保存) || 同路径(已保存, 默认数据根目录()))) {
      缓存根目录 = 已保存
      return 缓存根目录
    }
  }

  const 默认 = 默认数据根目录()
  if (可写(默认)) {
    缓存根目录 = 默认
    return 缓存根目录
  }

  // 安装目录不可写（例如装进 Program Files）：退回旧版用户数据目录，至少能正常启动
  缓存根目录 = 旧版数据根目录()
  fs.mkdirSync(缓存根目录, { recursive: true })
  return 缓存根目录
}

/** 子目录；自动创建 */
export function 数据子目录(...分段: string[]): string {
  const 目录 = path.join(数据根目录(), ...分段)
  fs.mkdirSync(目录, { recursive: true })
  return 目录
}

interface 目录分类 {
  路径: string[]
  说明: string
  占位说明?: string
}

/** 十类数据 + 运行辅助目录的落点 */
export const 数据分类: 目录分类[] = [
  { 路径: ['技能'], 说明: '已安装技能（启动时挂载给模型）' },
  { 路径: ['技能库'], 说明: '技能源文件；卸载技能不会删除这里' },
  {
    路径: ['专家个性'],
    说明: '专家与个性共用库文件 专家个性库.json'
  },
  {
    路径: ['专家团'],
    说明: '专家团跨轮累计 Token 用量；预算按这里的历史累计扣减'
  },
  {
    路径: ['连接器'],
    说明: 'RSS、WebDAV、CalDAV、IMAP、SMTP 与自定义 HTTP 连接器；凭据经系统加密后保存在本目录',
    占位说明: '连接器配置与抓取缓存保存在本目录；密码只保存系统加密后的密文，设置页和 IPC 都不会回传明文。'
  },
  {
    路径: ['对话'],
    说明: '会话、项目、消息与消息全文索引；独立库 对话/对话.db',
    占位说明: '会话、项目、消息与消息全文索引保存在本目录的 对话.db。升级时旧版散落在 数据/小M.db 的数据会自动搬到这里。'
  },
  {
    路径: ['任务'],
    说明: '对话排队快照与任务级辅助文件；排队快照保存在 任务/对话队列.json'
  },
  {
    路径: ['设置'],
    说明: '应用设置与运行元数据；独立库 设置/设置.db',
    占位说明: '应用设置与运行元数据保存在本目录的 设置.db。API Key 不在这个文件里，统一在 API Key/密钥.db。'
  },
  {
    路径: ['API Key'],
    说明: '模型、搜索、图像密钥的加密库 API Key/密钥.db',
    占位说明: '模型、搜索、图像 API Key 经系统凭据加密后保存在本目录的 密钥.db。设置页和 IPC 都不会返回完整密钥。'
  },
  { 路径: ['插件'], 说明: '外部插件配置、本地工具源与安装副本' },
  { 路径: ['数据'], 说明: '主数据库等运行数据' },
  { 路径: ['数据', '日志'], 说明: '运行日志', 占位说明: '通用运行日志目录；崩溃日志在根目录下独立保存。' },
  { 路径: ['崩溃日志'], 说明: '主进程与界面进程崩溃记录' },
  { 路径: ['自改造'], 说明: '自改造版本与内容' },
  {
    路径: ['数据', '进化'],
    说明: '进化域 L0-L6：租约、验证报告、候选、工具、基因、记忆链、自博弈',
    占位说明: '进化是主软件内部的一个域，不是独立程序；所有数据都在这里，随主数据根一起备份。'
  },
  { 路径: ['导出'], 说明: '会话、诊断包等默认导出目录' },
  { 路径: ['工作区'], 说明: '默认工作目录；新建任务未选择目录时使用' },
  { 路径: ['下载'], 说明: '内置浏览器默认下载目录' },
  { 路径: ['缓存'], 说明: 'Electron 网络/脚本/GPU 缓存与朗读缓存；可在设置 → 数据中清理' },
  {
    路径: ['审计'],
    说明: '软件内核审计区：只追加的哈希链 审计链.ndjson 与双锚 锚.json',
    占位说明:
      '本目录是软件内核审计区。每次工具调用、权限决定、设置变更都会追加一条记录，记录之间用 SHA-256 串联；本模块不提供修改/删除接口。任何一行被改动或删除，设置页「审计区 → 校验链」都会指出断裂的位置。'
  },
  {
    路径: ['版本'],
    说明: '文件版本库：内容寻址对象库 对象/ 与只追加的改动清单 清单.ndjson',
    占位说明:
      '本目录是文件版本库。每次写、追加、删除文件前，神识会把内容按 SHA-256 存成对象，并在清单里追加一条记录；设置页「审计区 → 时间点回溯」可把单个文件恢复到改动前，或把整批文件恢复到某个时刻。'
  },
  { 路径: ['备份'], 说明: '数据备份默认目录' }]

function 写占位说明(目录: string, 内容: string): void {
  const 文件 = path.join(目录, '说明.md')
  const 新内容 = `# ${path.basename(目录)}\n\n${内容}\n`
  if (fs.existsSync(文件) && fs.readFileSync(文件, 'utf-8') === 新内容) return
  fs.writeFileSync(文件, 新内容, 'utf-8')
}

function 目录说明(根: string): string {
  const 行 = [
    '# 神识 设置文件夹',
    '',
    `数据根目录：${根}`,
    '',
    '这个文件夹集中存放神识 的技能、专家/个性、对话、设置、API Key、插件、数据库与日志、崩溃日志。',
    '',
    '| 目录 | 用途 |',
    '| --- | --- |',
    ...数据分类.map((项) => `| ${项.路径.join('/')} | ${项.说明} |`),
    '',
    '数据库布局：主库 `数据/小M.db`；对话 `对话/对话.db`；设置 `设置/设置.db`；API Key `API Key/密钥.db`。',
    '更换数据根目录：设置 → 联网与数据 → 数据目录 → 更改。神识 会先复制并校验，再重启。',
    ''
  ]
  return 行.join('\n')
}

function 确保根结构(): void {
  const 根 = 数据根目录()
  fs.mkdirSync(根, { recursive: true })
  for (const 项 of 数据分类) {
    const 目录 = path.join(根, ...项.路径)
    fs.mkdirSync(目录, { recursive: true })
    if (项.占位说明) 写占位说明(目录, 项.占位说明)
  }
  const 说明文件 = path.join(根, '目录说明.md')
  const 内容 = 目录说明(根)
  if (!fs.existsSync(说明文件) || fs.readFileSync(说明文件, 'utf-8') !== 内容) {
    fs.writeFileSync(说明文件, 内容, 'utf-8')
  }
}

function 迁移文件(源: string, 目标: string): void {
  if (fs.existsSync(目标) || !fs.existsSync(源)) return
  fs.mkdirSync(path.dirname(目标), { recursive: true })
  try {
    fs.renameSync(源, 目标)
  } catch {
    fs.copyFileSync(源, 目标)
  }
}

function 目录为空(目录: string): boolean {
  try {
    return !fs.existsSync(目录) || fs.readdirSync(目录).length === 0
  } catch {
    return false
  }
}

function 迁移目录(源: string, 目标: string): void {
  if (!fs.existsSync(源) || fs.existsSync(目标) && !目录为空(目标)) return
  fs.mkdirSync(path.dirname(目标), { recursive: true })
  if (fs.existsSync(目标)) fs.rmSync(目标, { recursive: true, force: true })
  try {
    fs.renameSync(源, 目标)
  } catch {
    fs.cpSync(源, 目标, { recursive: true })
  }
}

/** 不覆盖已有文件的合并复制，用于首次升级时把旧版用户数据搬进安装目录 */
function 合并复制(源: string, 目标: string): void {
  fs.mkdirSync(目标, { recursive: true })
  for (const 项 of fs.readdirSync(源, { withFileTypes: true })) {
    const 源项 = path.join(源, 项.name)
    const 目标项 = path.join(目标, 项.name)
    if (项.isDirectory()) {
      合并复制(源项, 目标项)
    } else if (项.isFile() && !fs.existsSync(目标项)) {
      fs.copyFileSync(源项, 目标项)
    }
  }
}

/**
 * 老用户升级到新安装包：没有定位文件、且旧版 AppData 数据还在时，
 * 先合并复制到新默认根目录；复制失败就中止启动，旧数据保持原样。
 */
function 迁移旧版用户数据(): void {
  if (当前定位文件()) return
  const 根 = 数据根目录()
  const 旧 = 旧版数据根目录()
  if (同路径(根, 旧) || !fs.existsSync(path.join(旧, '小M.db'))) return
  if (fs.existsSync(path.join(根, '数据', '小M.db')) || fs.existsSync(path.join(根, '小M.db'))) return
  try {
    合并复制(旧, 根)
    const 旧库 = fs.statSync(path.join(旧, '小M.db'))
    const 新库 = path.join(根, '小M.db')
    if (!fs.existsSync(新库) || fs.statSync(新库).size < 旧库.size) {
      throw new Error('旧数据复制后校验失败')
    }
  } catch (错误) {
    throw new Error(
      `升级时迁移旧数据失败：${错误 instanceof Error ? 错误.message : String(错误)}。` +
        `旧数据仍在 ${旧}，没有删除。`
    )
  }
}

/** 兼容旧版布局：把根目录散落的数据库、专家库、本地工具移进分类目录 */
function 迁移旧布局(): void {
  const 根 = 数据根目录()
  const 数据 = 数据子目录('数据')
  const 库 = path.join(数据, '小M.db')
  if (!fs.existsSync(库)) {
    for (const 后缀 of ['', '-wal', '-shm']) {
      const 源 = path.join(根, `小M.db${后缀}`)
      const 目标 = `${库}${后缀}`
      if (fs.existsSync(源) && !fs.existsSync(目标)) 迁移文件(源, 目标)
    }
  }

  迁移文件(path.join(根, '专家个性库.json'), path.join(数据子目录('专家个性'), '专家个性库.json'))
  迁移目录(path.join(根, '本地工具库'), path.join(数据子目录('插件'), '本地工具库'))
  迁移目录(path.join(根, '本地工具'), path.join(数据子目录('插件'), '本地工具'))
  迁移文件(path.join(根, '.本地工具库已初始化'), path.join(数据子目录('插件'), '.本地工具库已初始化'))
  迁移文件(path.join(根, '.技能库已初始化'), path.join(数据子目录('技能库'), '.已初始化'))
  迁移文件(path.join(根, '.截图技能已初始化'), path.join(数据子目录('技能库'), '.截图已初始化'))
}

let 已准备 = false

/** 启动时调用：确定根目录、迁移旧布局、建好分类目录 */
export function 准备数据根(): string {
  if (已准备) {
    缓存根目录 = ''
    return 数据根目录()
  }
  缓存根目录 = ''
  const 根 = 数据根目录()
  fs.mkdirSync(根, { recursive: true })
  if (!环境覆盖()) 迁移旧版用户数据()
  迁移旧布局()
  确保根结构()
  if (!环境覆盖() && !当前定位文件() && !同路径(根, 默认数据根目录())) {
    try {
      保存数据根位置(根)
    } catch {
      // 定位文件写不进去不阻断启动；下次仍会按默认规则解析
    }
  }
  已准备 = true
  return 根
}

interface 数据根信息 {
  根目录: string
  默认根目录: string
  安装目录: string
  旧版根目录: string
  定位文件: string
  使用回退目录: boolean
  分类: Array<{ 名称: string; 路径: string; 说明: string }>
}

export function 数据根信息(): 数据根信息 {
  const 根 = 数据根目录()
  return {
    根目录: 根,
    默认根目录: 默认数据根目录(),
    安装目录: 安装目录(),
    旧版根目录: 旧版数据根目录(),
    定位文件: 当前定位文件(),
    使用回退目录: 同路径(根, 旧版数据根目录()),
    分类: 数据分类.map((项) => ({
      名称: 项.路径.join('/'),
      路径: path.join(根, ...项.路径),
      说明: 项.说明
    }))
  }
}

function 统计目录(目录: string, 跳过: Set<string>, 顶层 = true): { 文件: number; 字节: number } {
  let 文件 = 0
  let 字节 = 0
  for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
    const 完整 = path.join(目录, 项.name)
    if (顶层 && 跳过.has(完整)) continue
    if (项.isDirectory()) {
      const 子 = 统计目录(完整, 跳过, false)
      文件 += 子.文件
      字节 += 子.字节
    } else if (项.isFile()) {
      const 信息 = fs.statSync(完整)
      文件 += 1
      字节 += 信息.size
    }
  }
  return { 文件, 字节 }
}

interface 复制结果 {
  ok: boolean
  message: string
  文件数: number
  字节数: number
}

/**
 * 把当前数据根复制到新目录，并做数量/体积校验。
 * 只复制，不删旧目录；调用方校验通过后再写定位文件。
 */
export function 复制数据根到(新目录: string, 排除目录: string[] = []): 复制结果 {
  const 源 = 数据根目录()
  const 目标 = 规范化(新目录)
  if (!path.isAbsolute(目标)) return { ok: false, message: '目标目录必须是绝对路径', 文件数: 0, 字节数: 0 }
  if (同路径(源, 目标)) return { ok: false, message: '目标目录与当前数据目录相同', 文件数: 0, 字节数: 0 }
  if (目标.toLowerCase().startsWith(源.toLowerCase() + path.sep)) {
    return { ok: false, message: '目标目录不能放在当前数据目录内部', 文件数: 0, 字节数: 0 }
  }
  if (源.toLowerCase().startsWith(目标.toLowerCase() + path.sep)) {
    return { ok: false, message: '目标目录不能是当前数据目录的上级目录', 文件数: 0, 字节数: 0 }
  }
  if (path.parse(目标).root === 目标) return { ok: false, message: '不能直接把磁盘根目录作为数据目录', 文件数: 0, 字节数: 0 }
  if (fs.existsSync(目标) && !目录为空(目标)) {
    return { ok: false, message: '目标目录必须为空，避免覆盖已有文件', 文件数: 0, 字节数: 0 }
  }

  const 排除 = new Set(排除目录.map((项) => 规范化(项)))
  const 源统计 = 统计目录(源, 排除)
  let 已创建 = false
  const 目标原为空 = fs.existsSync(目标) && 目录为空(目标)
  try {
    if (!fs.existsSync(目标)) {
      fs.mkdirSync(目标, { recursive: true })
      已创建 = true
    }
    for (const 项 of fs.readdirSync(源, { withFileTypes: true })) {
      const 源项 = path.join(源, 项.name)
      if (排除.has(源项)) continue
      const 目标项 = path.join(目标, 项.name)
      if (项.isDirectory()) fs.cpSync(源项, 目标项, { recursive: true, force: false, errorOnExist: true })
      else if (项.isFile()) fs.copyFileSync(源项, 目标项, fs.constants.COPYFILE_EXCL)
    }
    const 目标统计 = 统计目录(目标, new Set())
    if (目标统计.文件 !== 源统计.文件 || 目标统计.字节 !== 源统计.字节) {
      throw new Error(`校验不一致：源 ${源统计.文件} 个文件/${源统计.字节} 字节，目标 ${目标统计.文件} 个文件/${目标统计.字节} 字节`)
    }
    const 数据库文件 = [
      ['数据', '小M.db'],
      ['对话', '对话.db'],
      ['设置', '设置.db'],
      ['API Key', '密钥.db']
    ]
    for (const [目录, 文件] of 数据库文件) {
      const 源文件 = path.join(源, 目录, 文件)
      const 目标文件 = path.join(目标, 目录, 文件)
      if (fs.existsSync(源文件) && !fs.existsSync(目标文件)) {
        throw new Error(`复制后没有找到 ${目录}/${文件}`)
      }
    }
    return { ok: true, message: `已复制 ${目标统计.文件} 个文件`, 文件数: 目标统计.文件, 字节数: 目标统计.字节 }
  } catch (错误) {
    if (已创建) {
      try {
        fs.rmSync(目标, { recursive: true, force: true })
      } catch {
        // 清理失败时保留现场，调用方会返回目标路径
      }
    } else if (目标原为空) {
      try {
        for (const 项 of fs.readdirSync(目标)) {
          fs.rmSync(path.join(目标, 项), { recursive: true, force: true })
        }
      } catch {
        // 同上
      }
    }
    return {
      ok: false,
      message: `${错误 instanceof Error ? 错误.message : String(错误)}；未切换数据目录`,
      文件数: 0,
      字节数: 0
    }
  }
}
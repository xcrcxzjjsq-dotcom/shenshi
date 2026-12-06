import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import type {
  爬取规则配置,
  汇聚资源条目,
  资源采集输入,
  资源采集任务,
  资源汇聚概览 as 资源汇聚概览类型,
  资源安装结果,
  资源站点信息,
  资源版本信息,
  专家团写入,
  连接器类型
} from '../../共享/类型'
import { 采集站点, 去重资源, 完整爬取规则, 规范资源网址 } from '../../共享/资源汇聚'
import { 下载资源 } from '../../共享/资源下载'
import { 数据目录 } from '../基础/路径'


import { 解析外部插件文本 } from '../../共享/插件配置'
import { 保存本机插件, 读取本机插件, 还原本机插件 } from './插件安装'

import { 取能力模块 } from '../内核/能力'
const 个性库 = 取能力模块<typeof import('../专家/专家个性库')>('专家.个性库', '市场')
const { 保存专家个性, 列出专家个性, 删除专家个性 } = 个性库
const 团库 = 取能力模块<typeof import('../专家/专家团库')>('专家.团库', '市场')
const { 保存专家团, 删除专家团, 列出专家团 } = 团库
const 密钥仓库 = 取能力模块<typeof import('../数据层/密钥仓库')>('数据层.密钥仓库', '市场')
const { 保存密钥, 读取密钥, 删除密钥 } = 密钥仓库
const 技能版本仓库 = 取能力模块<typeof import('../数据层/技能版本仓库')>('数据层.技能版本仓库', '市场')
const { 记录技能版本 } = 技能版本仓库
const 技能库 = 取能力模块<typeof import('../技能/技能库')>('技能.库', '市场')
const { 导入技能原文, 导入技能压缩包, 读取技能, 设置技能启用, 保存技能, 删除技能, 技能脚本目录, 技能源目录 } = 技能库

interface 站点存储 {
  信息: 资源站点信息
  /** 旧版本明文凭据；读取时迁移到系统密钥仓库，写入时不再落盘 */
  令牌?: string
  请求头?: Record<string, string>
}

interface 资源库存储 {
  资源: 汇聚资源条目[]
  站点: 站点存储[]
  任务: 资源采集任务[]
}

const 空库 = (): 资源库存储 => ({ 资源: [], 站点: [], 任务: [] })
const 运行控制器 = new Map<string, AbortController>()

function 库目录(): string {
  const 目录 = path.join(数据目录(), '资源汇聚')
  fs.mkdirSync(目录, { recursive: true })
  return 目录
}

function 库文件(): string {
  return path.join(库目录(), '资源库.json')
}

function 站点点令牌键(站点id: string): string {
  return `资源汇聚.令牌.${站点id}`
}

function 站点请求头键(站点id: string): string {
  return `资源汇聚.请求头.${站点id}`
}

/** 读取站点凭据：系统密钥仓库优先，兼容旧版明文并顺手迁移。 */
function 读取站点凭据(站点: 站点存储): { 令牌: string; 请求头: Record<string, string> } {
  const 站点id = 站点.信息.id
  let 令牌 = ''
  let 请求头: Record<string, string> = {}
  try {
    令牌 = 读取密钥(站点点令牌键(站点id))
    const 请求头原文 = 读取密钥(站点请求头键(站点id))
    if (请求头原文) {
      const 解析 = JSON.parse(请求头原文) as unknown
      if (解析 && typeof 解析 === 'object' && !Array.isArray(解析)) {
        请求头 = Object.fromEntries(Object.entries(解析).filter(([, 值]) => typeof 值 === 'string')) as Record<string, string>
      }
    }
  } catch {
    // 密钥仓库不可用时才回落到旧明文字段；不阻断采集
  }
  // 旧版本明文：迁移到密钥仓库后从资源库 JSON 删除，避免继续落盘。
  if (!令牌 && 站点.令牌) {
    令牌 = 站点.令牌
    try { 保存密钥(站点点令牌键(站点id), 令牌) } catch { /* 密钥库不可用，保留本次内存值 */ }
  }
  if (!Object.keys(请求头).length && 站点.请求头 && Object.keys(站点.请求头).length) {
    请求头 = { ...站点.请求头 }
    try { 保存密钥(站点请求头键(站点id), JSON.stringify(请求头)) } catch { /* 同上 */ }
  }
  return { 令牌, 请求头 }
}

function 清理旧明文凭据(库: 资源库存储): boolean {
  let 改变 = false
  for (const 站点 of 库.站点) {
    if (站点.令牌 !== undefined || 站点.请求头 !== undefined) {
      读取站点凭据(站点)
      delete 站点.令牌
      delete 站点.请求头
      改变 = true
    }
  }
  return 改变
}

function 读取库(): 资源库存储 {
  try {
    if (!fs.existsSync(库文件())) return 空库()
    let 值: Partial<资源库存储> | null = null
    try {
      值 = JSON.parse(fs.readFileSync(库文件(), 'utf-8')) as Partial<资源库存储>
    } catch {
      // 主文件损坏时尝试上次写入留下的备份；没有备份才报错，避免整个能力页无声空白
      const 备份 = `${库文件()}.bak`
      if (!fs.existsSync(备份)) throw new Error('资源库 JSON 损坏')
      值 = JSON.parse(fs.readFileSync(备份, 'utf-8')) as Partial<资源库存储>
    }
    const 库 = {
      资源: Array.isArray(值?.资源) ? 值.资源 : [],
      站点: Array.isArray(值?.站点) ? 值.站点 : [],
      任务: Array.isArray(值?.任务) ? 值.任务 : []
    }
    if (清理旧明文凭据(库)) 写入库(库)
    return 库
  } catch (错误) {
    throw new Error(`资源库读取失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

function 写入库(库: 资源库存储): void {
  // 所有写入先迁移旧明文；资源库 JSON 只保留站点信息和任务，不保留令牌/请求头。
  清理旧明文凭据(库)
  const 临时 = `${库文件()}.tmp`
  fs.writeFileSync(临时, JSON.stringify(库, null, 2), 'utf-8')
  // 备份也写已脱敏的临时副本，避免旧明文凭据被复制进 .bak。
  try { fs.copyFileSync(临时, `${库文件()}.bak`) } catch { /* 备份失败不阻断写入 */ }
  fs.renameSync(临时, 库文件())
}

function 更新任务(任务: 资源采集任务): void {
  const 库 = 读取库()
  const 序号 = 库.任务.findIndex((项) => 项.id === 任务.id)
  if (序号 >= 0) 库.任务[序号] = structuredClone(任务)
  写入库(库)
}

/** 应用重启或崩溃后，内存控制器不存在，历史任务不可能再推进；概览/启动时统一释放。 */
function 清理残留任务(库: 资源库存储): boolean {
  let 改变 = false
  for (const 任务 of 库.任务) {
    if ((任务.状态 === '等待' || 任务.状态 === '运行中') && !运行控制器.has(任务.id)) {
      任务.状态 = '失败'
      任务.阶段 = '上次运行已中断（应用退出或崩溃），本任务已释放；已入库资源保留'
      任务.完成时间 = 任务.完成时间 || Date.now()
      for (const 站点 of 任务.站点们) {
        if (站点.状态 === '等待' || 站点.状态 === '运行中') {
          站点.状态 = '失败'
          站点.说明 = '运行中断，未完成'
        }
      }
      改变 = true
    }
  }
  return 改变
}

export function 资源汇聚概览(): 资源汇聚概览类型 {
  const 库 = 读取库()
  if (清理残留任务(库)) 写入库(库)
  return {
    资源: 库.资源,
    站点: 库.站点.map((项) => 项.信息),
    任务: 库.任务.slice(0, 30)
  }
}

function 保存采集结果(结果: Awaited<ReturnType<typeof 采集站点>>, 输入: 资源采集输入): { 重复数: number; 新增数: number; 新增id们: string[] } {
  const 库 = 读取库()
  const 旧资源 = new Map(库.资源.map((项) => [项.id, 项]))
  const 重复数 = 结果.资源.filter((项) => 旧资源.has(项.id)).length
  const 新增id们 = 结果.资源.filter((项) => !旧资源.has(项.id)).map((项) => 项.id)
  库.资源 = 去重资源([...库.资源, ...结果.资源])
  const 新增数 = Math.max(0, 库.资源.length - 旧资源.size)
  const 旧站点 = 库.站点.find((项) => 项.信息.id === 结果.站点.id)
  const 信息: 资源站点信息 = { ...结果.站点, 创建时间: 旧站点?.信息.创建时间 || Date.now() }
  const 旧凭据 = 旧站点 ? 读取站点凭据(旧站点) : { 令牌: '', 请求头: {} }
  const 令牌 = 输入.令牌?.trim() || 旧凭据.令牌
  const 请求头 = 输入.请求头 && Object.keys(输入.请求头).length ? 输入.请求头 : 旧凭据.请求头
  // 令牌和请求头只进系统密钥仓库；资源库 JSON 只记录站点元信息。
  try {
    保存密钥(站点点令牌键(信息.id), 令牌)
    保存密钥(站点请求头键(信息.id), Object.keys(请求头).length ? JSON.stringify(请求头) : '')
  } catch {
    // 密钥仓库不可用时仍允许采集；但绝不把凭据回写进资源库 JSON。
  }
  const 新站点: 站点存储 = { 信息 }
  const 序号 = 库.站点.findIndex((项) => 项.信息.id === 信息.id)
  if (序号 >= 0) 库.站点[序号] = 新站点
  else 库.站点.push(新站点)
  写入库(库)
  return { 重复数, 新增数, 新增id们 }
}

async function 执行采集(任务id: string, 输入: 资源采集输入, 网址们: string[]): Promise<void> {
  const 控制器 = 运行控制器.get(任务id)
  if (!控制器) return
  let 任务 = 读取库().任务.find((项) => 项.id === 任务id)
  if (!任务) return
  任务.状态 = '运行中'
  任务.阶段 = '开始采集'
  更新任务(任务)
  for (let 序 = 0; 序 < 网址们.length; 序 += 1) {
    const 网址 = 网址们[序]
    任务 = 读取库().任务.find((项) => 项.id === 任务id)!
    if (控制器.signal.aborted) break
    const 站点任务 = 任务.站点们[序]
    站点任务.状态 = '运行中'
    站点任务.说明 = '正在识别站点'
    任务.阶段 = `正在处理 ${序 + 1}/${网址们.length}：${网址}`
    更新任务(任务)
    try {
      const 旧站点 = 读取库().站点.find((项) => 项.信息.网址 === 网址)
      const 旧凭据 = 旧站点 ? 读取站点凭据(旧站点) : { 令牌: '', 请求头: {} }
      const 结果 = await 采集站点(网址, {
        令牌: 输入.令牌?.trim() || 旧凭据.令牌,
        请求头: 输入.请求头 && Object.keys(输入.请求头).length ? 输入.请求头 : 旧凭据.请求头,
        规则: 输入.规则 || 旧站点?.信息.规则,
        限定类型们: 输入.限定类型们,
        信号: 控制器.signal,
        进度: (阶段, 当前地址) => {
          const 当前 = 读取库().任务.find((项) => 项.id === 任务id)
          if (!当前) return
          当前.阶段 = 阶段
          当前.站点们[序].说明 = `${阶段}：${当前地址}`
          更新任务(当前)
        }
      })
      const { 重复数, 新增数 } = 保存采集结果(结果, 输入)
      任务 = 读取库().任务.find((项) => 项.id === 任务id)!
      任务.发现数 += 结果.资源.length
      任务.入库数 += 新增数
      任务.重复数 += 重复数
      任务.资源id们 = [...new Set([...(任务.资源id们 || []), ...结果.资源.map((项) => 项.id)])]
      任务.完成站点数 += 1
      任务.站点们[序] = { 网址, 状态: '完成', 说明: `新增 ${新增数} 项，重复 ${重复数} 项，翻页 ${结果.分页数} 次${结果.告警们.length ? `；${结果.告警们.length} 个接口候选不可用` : ''}`, 资源数: 结果.资源.length }
    } catch (错误) {
      任务 = 读取库().任务.find((项) => 项.id === 任务id)!
      const 说明 = 控制器.signal.aborted ? '已取消' : 错误 instanceof Error ? 错误.message : String(错误)
      任务.站点们[序] = { 网址, 状态: 控制器.signal.aborted ? '已取消' : '失败', 说明, 资源数: 0 }
      if (!控制器.signal.aborted) 任务.错误们.push(`${网址}：${说明}`)
    }
    更新任务(任务)
  }
  任务 = 读取库().任务.find((项) => 项.id === 任务id)!
  if (控制器.signal.aborted) {
    任务.状态 = '已取消'
    任务.阶段 = '采集已取消；已完成的站点保留入库'
  } else {
    任务.状态 = 任务.完成站点数 > 0 ? '完成' : '失败'
    任务.阶段 = `处理完成：成功 ${任务.完成站点数}/${网址们.length}，失败 ${任务.错误们.length}`
  }
  任务.完成时间 = Date.now()
  更新任务(任务)
}

export function 开始资源采集(输入: 资源采集输入): 资源采集任务 {
  if (!输入 || !Array.isArray(输入.网址们) || !输入.网址们.length) throw new Error('请至少输入一个完整站点网址')
  if (输入.网址们.length > 100) throw new Error('单批最多 100 个站点，请分批导入')
  const 网址们 = [...new Set(输入.网址们.map((项) => 规范资源网址(项)))]
  const 现有库 = 读取库()
  if (清理残留任务(现有库)) 写入库(现有库)
  if (运行控制器.size) throw new Error('已有采集任务正在运行；请等待完成或先取消当前任务')
  const 任务: 资源采集任务 = {
    id: `collect-${randomUUID()}`,
    状态: '等待',
    阶段: '等待执行',
    站点们: 网址们.map((网址) => ({ 网址, 状态: '等待', 说明: '', 资源数: 0 })),
    完成站点数: 0,
    发现数: 0,
    入库数: 0,
    重复数: 0,
    错误们: [],
    资源id们: [],
    开始时间: Date.now(),
    完成时间: 0
  }
  const 库 = 读取库()
  库.任务.unshift(任务)
  库.任务 = 库.任务.slice(0, 50)
  写入库(库)
  运行控制器.set(任务.id, new AbortController())
  setTimeout(() => {
    void 执行采集(任务.id, 输入, 网址们).catch((错误) => {
      const 当前 = 读取库().任务.find((项) => 项.id === 任务.id)
      if (当前) {
        当前.状态 = '失败'
        当前.阶段 = '采集中断'
        当前.错误们.push(错误 instanceof Error ? 错误.message : String(错误))
        当前.完成时间 = Date.now()
        更新任务(当前)
      }
    }).finally(() => 运行控制器.delete(任务.id))
  }, 0)
  return 任务
}

export function 取消资源采集(任务id: string): 资源采集任务 {
  const 库 = 读取库()
  const 任务 = 库.任务.find((项) => 项.id === 任务id)
  if (!任务) throw new Error('采集任务不存在')
  const 控制器 = 运行控制器.get(任务id)
  if (控制器) {
    控制器.abort()
    if (任务.状态 === '等待' || 任务.状态 === '运行中') 任务.阶段 = '正在取消；已入库资源不会删除'
  } else if (任务.状态 === '等待' || 任务.状态 === '运行中') {
    // 应用重启后没有内存控制器：这里必须直接落终态，否则前端永远判定为活动任务。
    任务.状态 = '已取消'
    任务.阶段 = '任务已取消（原运行进程已不存在）'
    任务.完成时间 = Date.now()
    for (const 站点 of 任务.站点们) {
      if (站点.状态 === '等待' || 站点.状态 === '运行中') {
        站点.状态 = '已取消'
        站点.说明 = '任务取消时该站点尚未完成'
      }
    }
  }
  写入库(库)
  return 任务
}

export function 保存资源爬取规则(站点id: string, 输入: Partial<爬取规则配置>): 资源站点信息 {
  const 库 = 读取库()
  const 站点 = 库.站点.find((项) => 项.信息.id === 站点id)
  if (!站点) throw new Error('资源站点不存在')
  站点.信息.规则 = 完整爬取规则(输入)
  站点.信息.更新时间 = Date.now()
  写入库(库)
  return 站点.信息
}

function 安全文件名(值: string): string {
  return 值.replace(/[\\/:*?"<>|\r\n]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 70) || '外部资源'
}

function 下载扩展名(版本: 资源版本信息, 类型: string): string {
  const 扩展 = path.extname(new URL(版本.下载地址).pathname).toLowerCase()
  if (/^\.(zip|md|json)$/.test(扩展)) return 扩展
  return 类型 === '技能' ? '.zip' : 类型 === '专家' ? '.md' : '.json'
}

async function 取版本内容(资源: 汇聚资源条目, 版本: 资源版本信息): Promise<{ 数据: Buffer; 校验值: string }> {
  if (!版本.下载地址) {
    const 数据 = Buffer.from(版本.内容, 'utf-8')
    if (!数据.length) throw new Error('所选版本没有可安装内容或下载地址')
    return { 数据, 校验值: createHash('sha256').update(数据).digest('hex') }
  }
  const 库 = 读取库()
  const 站点 = 库.站点.find((项) => 项.信息.id === 版本.站点id) || 库.站点.find((项) => 项.信息.id === 资源.站点id)
  const 同源 = 站点 ? new URL(站点.信息.网址).origin === new URL(版本.下载地址).origin : false
  const 凭据 = 同源 && 站点 ? 读取站点凭据(站点) : { 令牌: '', 请求头: {} }
  const 请求头 = { ...凭据.请求头 }
  if (同源 && 凭据.令牌 && !Object.keys(请求头).some((键) => 键.toLowerCase() === 'authorization')) 请求头.Authorization = `Bearer ${凭据.令牌}`
  const 文件名 = `${资源.id}-${安全文件名(版本.版本 || '最新')}${下载扩展名(版本, 资源.类型)}`
  const 结果 = await 下载资源({
    地址: 版本.下载地址,
    目标路径: path.join(库目录(), '下载', 文件名),
    校验值: 版本.校验值,
    请求头,
    最大字节: 10 * 1024 * 1024,
    重试次数: 3,
    基准地址: 站点?.信息.网址
  })
  return { 数据: await fs.promises.readFile(结果.路径), 校验值: 结果.SHA256 }
}

/**
 * 技能脚本目录不在 .md 正文里，安装失败时必须连同安装目录和源目录一起恢复，
 * 否则失败的新技能会把旧的配套脚本覆盖掉。
 */
function 备份技能脚本(文件名: string): () => void {
  const 基础 = path.basename(文件名, '.md')
  const 目标们 = [技能脚本目录(文件名), path.join(技能源目录(), `${基础}.scripts`)]
  const 快照 = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaom-skill-scripts-'))
  const 状态 = 目标们.map((目标, 序号) => {
    const 存在 = fs.existsSync(目标)
    const 备份 = path.join(快照, String(序号))
    if (存在) fs.cpSync(目标, 备份, { recursive: true, force: true })
    return { 目标, 存在, 备份 }
  })
  return () => {
    for (const 项 of 状态) {
      if (项.存在) {
        fs.rmSync(项.目标, { recursive: true, force: true })
        fs.cpSync(项.备份, 项.目标, { recursive: true, force: true })
      } else {
        fs.rmSync(项.目标, { recursive: true, force: true })
      }
    }
    fs.rmSync(快照, { recursive: true, force: true })
  }
}

async function 安装技能(资源: 汇聚资源条目, 版本: 资源版本信息, 内容: { 数据: Buffer; 校验值: string }): Promise<string> {
  const 文件名 = `${安全文件名(资源.名称)}.md`
  const 旧 = 读取技能(文件名)
  if (旧?.content) 记录技能版本({ file: 旧.file, name: 旧.name, content: 旧.content, reason: `安装外部版本 ${版本.版本 || '未标版本'} 前留存`, source: '资源汇聚' })
  const 是压缩包 = 内容.数据[0] === 0x50 && 内容.数据[1] === 0x4b
  const 详情 = 是压缩包
    ? await 导入技能压缩包(`${安全文件名(资源.名称)}.zip`, 内容.数据, { 来源: '资源站' })
    : 导入技能原文(内容.数据.toString('utf-8'), 文件名, undefined, undefined, { 来源: '资源站' })
  const 安装后 = 设置技能启用(详情.file, true)
  if (!安装后.installed) throw new Error('技能安装后状态校验失败')
  return 安装后.file
}

function 安装插件(资源: 汇聚资源条目, 版本: 资源版本信息, 内容: { 数据: Buffer }): string {
  let 配置 = 版本.配置
  if (!配置) {
    const 配置们 = 解析外部插件文本(内容.数据.toString('utf-8'))
    if (配置们.length !== 1) throw new Error('一个资源版本必须对应一个插件配置，未安装多个配置')
    配置 = 配置们[0]
  }
  if (!配置 || (配置.传输 === 'http' ? !配置.地址 : !配置.命令)) throw new Error('插件配置缺少有效的服务地址或启动命令')
  // 统一走插件安装入口：保存后立即重载 MCP 并广播设置变更，不再绕开设置:保存 通道。
  保存本机插件(资源.名称, 配置, false)
  return 资源.名称
}

function 解析对象文本(原文: string): Record<string, unknown> {
  const 文本 = String(原文 || '').trim()
  if (!文本) return {}
  try {
    const 值 = JSON.parse(文本) as unknown
    return 值 && typeof 值 === 'object' && !Array.isArray(值) ? 值 as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function 字符串参数(值: unknown): Record<string, string> {
  if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return {}
  return Object.fromEntries(Object.entries(值 as Record<string, unknown>).flatMap(([键, 内容]) =>
    typeof 内容 === 'string' ? [[键, 内容]] : []
  ))
}

function 连接器种类(值: unknown): 连接器类型 | null {
  const 原文 = String(值 || '').trim().toLowerCase().replace(/[\s_-]/g, '')
  if (原文 === 'rss') return 'RSS'
  if (原文 === 'webdav') return 'WebDAV'
  if (原文 === 'caldav') return 'CalDAV'
  if (原文 === 'imap') return 'IMAP'
  if (原文 === 'smtp') return 'SMTP'
  if (原文 === 'feishu' || 原文 === 'lark' || 原文 === '飞书') return '飞书'
  if (原文 === 'slack') return 'Slack'
  if (原文 === '自定义http' || 原文 === 'http' || 原文 === 'https' || 原文 === 'api') return '自定义HTTP'
  return null
}

async function 安装连接器(资源: 汇聚资源条目, 版本: 资源版本信息, 内容: string): Promise<string> {
  const { 保存连接器, 列出连接器 } = await import('../连接器/服务')
  const 正文 = 解析对象文本(内容)
  const 原始 = 资源.原始 || {}
  const 候选 = 解析对象文本(String((原始 as Record<string, unknown>).connector || (原始 as Record<string, unknown>).连接器 || ''))
  const 版本配置 = 版本.配置 && typeof 版本.配置 === 'object' ? 版本.配置 as unknown as Record<string, unknown> : {}
  const 合并 = { ...原始, ...版本配置, ...候选, ...正文 }
  const 传输 = String(合并.transport || 合并.传输 || '').trim().toLowerCase()
  const 类型 = 连接器种类(合并.类型 || 合并.connectorType || 合并.type || 合并.kind) ||
    (传输 === 'http' || 传输 === 'https' || 传输 === 'sse' ? '自定义HTTP' : null)
  if (!类型) throw new Error('连接器缺少可识别的类型；请填写 RSS、WebDAV、CalDAV、IMAP、SMTP、飞书、Slack 或自定义 HTTP')
  const 地址 = String(合并.地址 || 合并.url || 合并.endpoint || 合并.baseUrl || 版本.下载地址 || '').trim()
  if (!地址) throw new Error('连接器缺少服务地址；请在资源 JSON 中提供“地址”字段')
  if (类型 !== 'IMAP' && 类型 !== 'SMTP' && !/^https?:\/\//i.test(地址)) {
    throw new Error('连接器地址必须是完整的 http:// 或 https:// 地址')
  }
  const 名称 = String(合并.名称 || 资源.名称).trim().slice(0, 60)
  if (!名称) throw new Error('连接器缺少名称')
  const 已有 = 列出连接器().find((项) => 项.名称.trim().toLowerCase() === 名称.toLowerCase())
  if (已有 && 已有.id !== 资源.安装?.本地标识) throw new Error(`连接器「${名称}」已在库中，请先删除后再导入`)
  const 结果 = 保存连接器({
    id: 资源.安装?.本地标识,
    名称,
    类型,
    地址,
    用户名: String(合并.用户名 || 合并.username || '').trim() || undefined,
    密码: String(合并.密码 || 合并.password || '').trim() || undefined,
    启用: false,
    参数: 字符串参数(合并.参数 || 合并.params || 合并.headers),
    // 市场资源多数没有账号凭据：先保持停用；给一个默认同步间隔，用户启用后即可自动拉取
    同步间隔分钟: 30
  })
  return 结果.id
}

function 安装专家团(资源: 汇聚资源条目, 内容: string): string {
  const 值 = 解析对象文本(内容)
  if (!Object.keys(值).length) throw new Error('客卿团资源需要 JSON 正文，包含名称、描述、团长与成员')
  const 名称 = String(值.名称 || 值.name || 资源.名称).trim().slice(0, 40)
  if (!名称) throw new Error('客卿团缺少名称')
  const 专家们 = 列出专家个性().filter((项) => 项.类型 === '专家')
  const 解析成员 = (项: unknown): string => {
    if (项 && typeof 项 === 'object') {
      const 对象 = 项 as Record<string, unknown>
      const id = String(对象.id || '').trim()
      if (id && 专家们.some((专家) => 专家.id === id)) return id
      const 名 = String(对象.名称 || 对象.name || '').trim()
      return 专家们.find((专家) => 专家.名称.trim().toLowerCase() === 名.toLowerCase())?.id || ''
    }
    const 值文本 = String(项 || '').trim()
    if (!值文本) return ''
    return 专家们.find((专家) => 专家.id === 值文本 || 专家.名称.trim().toLowerCase() === 值文本.toLowerCase())?.id || ''
  }
  const 成员原始 = Array.isArray(值.成员 || 值.members) ? (值.成员 || 值.members) as unknown[] : []
  const 成员ids = [...new Set(成员原始.map(解析成员).filter(Boolean))].slice(0, 8)
  const 团长id = 解析成员(值.团长 || 值.leader) || 成员ids[0] || ''
  if (!成员ids.length || !团长id) {
    throw new Error('客卿团成员尚未在本地客卿库中；请先安装成员客卿，或用成员 id 填写后再导入')
  }
  const 已有 = 列出专家团().find((项) => 项.名称.trim().toLowerCase() === 名称.toLowerCase())
  if (已有 && 已有.id !== 资源.安装?.本地标识) throw new Error(`客卿团「${名称}」已在库中，请先删除后再导入`)
  const 替补源 = Array.isArray(值.替补 || 值.substitutes) ? (值.替补 || 值.substitutes) as unknown[] : []
  const 写入: 专家团写入 = {
    id: 资源.安装?.本地标识,
    名称,
    描述: String(值.描述 || 值.description || 资源.简介 || '').trim().slice(0, 240),
    团长id,
    成员ids: 成员ids.filter((id) => id !== 团长id),
    替补ids: [...new Set(替补源.map(解析成员).filter(Boolean))].filter((id) => id !== 团长id).slice(0, 4),
    编排: String(值.编排 || 值.mode || '') === '串行' ? '串行' : '并行',
    启用: true
  }
  return 保存专家团(写入).id
}

export async function 安装汇聚资源(资源id: string, 版本号?: string): Promise<资源安装结果> {
  const 库 = 读取库()
  const 资源 = 库.资源.find((项) => 项.id === 资源id)
  if (!资源) throw new Error('资源不存在或已被移除')
  const 版本 = 资源.版本们.find((项) => 项.版本 === (版本号 ?? 资源.版本)) || (!版本号 ? 资源.版本们[0] : undefined)
  if (!版本) throw new Error('所选资源版本不存在')
  if (!资源.完整性.完整 && !版本.内容 && !版本.下载地址 && !版本.配置) {
    throw new Error(`资源元数据不完整：${资源.完整性.缺失字段.join('、')}；请先补全来源字段`)
  }
  const 内容 = 版本.配置 && !版本.下载地址 && !版本.内容
    ? { 数据: Buffer.alloc(0), 校验值: '' }
    : await 取版本内容(资源, 版本)
  let 本地标识 = ''
  let 回滚: (() => void) | null = null
  try {
    if (资源.类型 === '技能') {
      const 文件名 = `${安全文件名(资源.名称)}.md`
      const 旧 = 读取技能(文件名)
      const 恢复脚本 = 备份技能脚本(文件名)
      回滚 = () => {
        if (旧?.content) {
          保存技能({
            file: 旧.file,
            name: 旧.name,
            description: 旧.description,
            tags: 旧.tags,
            content: 旧.content,
            编辑: true
          })
        } else {
          删除技能(本地标识 || 文件名)
        }
        恢复脚本()
      }
      本地标识 = await 安装技能(资源, 版本, 内容)
    } else if (资源.类型 === '专家') {
      const 提示词 = 内容.数据.toString('utf-8').trim()
      if (!提示词) throw new Error('专家资源缺少提示词内容')
      const 旧 = 资源.安装?.本地标识
        ? 列出专家个性().find((项) => 项.id === 资源.安装?.本地标识 && 项.类型 === '专家')
        : undefined
      回滚 = () => {
        if (旧) {
          保存专家个性({
            id: 旧.id,
            类型: 旧.类型,
            名称: 旧.名称,
            描述: 旧.描述,
            提示词: 旧.提示词,
            标签: 旧.标签,
            启用: 旧.启用
          })
        } else if (本地标识) {
          删除专家个性(本地标识)
        }
      }
      const 结果 = 保存专家个性({ id: 资源.安装?.本地标识, 类型: '专家', 名称: 资源.名称, 描述: 资源.简介, 提示词, 标签: [...资源.分类, ...资源.标签].join(', '), 启用: true })
      本地标识 = 结果.id
    } else if (资源.类型 === '专家团') {
      const 原文 = 内容.数据.toString('utf-8').trim()
      if (!原文 || !/^\{/.test(原文)) throw new Error('客卿团资源需要标准 JSON 正文')
      const 旧 = 资源.安装?.本地标识
        ? 列出专家团().find((项) => 项.id === 资源.安装?.本地标识)
        : undefined
      回滚 = () => {
        if (旧) {
          保存专家团({
            id: 旧.id,
            名称: 旧.名称,
            描述: 旧.描述,
            团长id: 旧.团长id,
            成员ids: 旧.成员ids,
            替补ids: 旧.替补ids,
            编排: 旧.编排,
            启用: 旧.启用
          })
        } else if (本地标识) {
          删除专家团(本地标识)
        }
      }
      本地标识 = 安装专家团(资源, 原文)
    } else if (资源.类型 === '连接器') {
      const 原文 = 内容.数据.toString('utf-8').trim()
      if (!原文 && !Object.keys(资源.原始 || {}).length && !Object.keys(版本.配置 || {}).length) {
        throw new Error('连接器资源缺少配置正文；请提供包含类型与地址的 JSON')
      }
      const { 删除连接器 } = await import('../连接器/服务')
      回滚 = () => {
        if (本地标识) 删除连接器(本地标识)
      }
      本地标识 = await 安装连接器(资源, 版本, 原文)
    } else {
      const 旧 = 读取本机插件(资源.名称)
      回滚 = () => 还原本机插件(资源.名称, 旧)
      本地标识 = 安装插件(资源, 版本, 内容)
    }

    const 最新库 = 读取库()
    const 最新 = 最新库.资源.find((项) => 项.id === 资源id)!
    最新.安装 = { 本地标识, 版本: 版本.版本, 校验值: 内容.校验值, 安装时间: Date.now() }
    写入库(最新库)
    return { ok: true, message: `已安装「${资源.名称}」${版本.版本 ? ` ${版本.版本}` : ''}并完成校验；请在对应能力页确认启用状态`, 本地标识, 资源: 最新 }
  } catch (错误) {
    if (回滚) {
      try {
        回滚()
      } catch {
        // 回滚失败不能掩盖原始安装错误；资源库未写入，界面会显示失败。
      }
    }
    throw 错误
  }
}

export function 删除资源站点(站点id: string): 资源汇聚概览类型 {
  const 目标 = String(站点id || '').trim()
  if (!目标) throw new Error('缺少站点标识')
  const 库 = 读取库()
  const 站点 = 库.站点.find((项) => 项.信息.id === 目标)
  if (!站点) throw new Error('站点不存在或已被移除')
  库.站点 = 库.站点.filter((项) => 项.信息.id !== 目标)
  写入库(库)
  try {
    删除密钥(站点点令牌键(目标))
    删除密钥(站点请求头键(目标))
  } catch {
    // 资源库已移除站点；密钥清理失败不应阻塞删除。
  }
  return 资源汇聚概览()
}

export function 删除汇聚资源(资源id: string): 资源汇聚概览类型 {
  const 目标 = String(资源id || '').trim()
  if (!目标) throw new Error('缺少资源标识')
  const 库 = 读取库()
  const 资源 = 库.资源.find((项) => 项.id === 目标)
  if (!资源) throw new Error('资源不存在或已被移除')
  if (资源.安装) throw new Error('该资源已安装；请先在对应能力页卸载，再从资源库删除')
  库.资源 = 库.资源.filter((项) => 项.id !== 目标)
  写入库(库)
  return 资源汇聚概览()
}

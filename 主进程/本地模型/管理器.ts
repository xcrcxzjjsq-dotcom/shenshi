import fs from 'node:fs'
import path from 'node:path'
import { app, shell } from 'electron'
import type {
  本地模型概览,
  本地模型条目,
  本地模型操作结果,
  本地模型保存输入,
  本地模型待登记文件,
  本地模型文件,
  本地模型选择结果,
  本地性能输入,
  本地推理诊断,
  本地基准结果
} from '../../共享/类型'
import { 读取模型库, 保存模型配置, 设为当前模型, 删除模型配置 } from '../数据层/模型配置仓库'
import { 读取本地性能画像 } from '../数据层/本地性能仓库'
import { 读取本地基准记录 } from '../数据层/本地基准仓库'
import { 读取设置, 保存设置 } from '../数据层/设置仓库'
import { 探测硬件 } from '../推理后端/硬件探测'
import { 读取模型档案 } from '../推理后端/GGUF解析'
import { 规划运行 } from '../推理后端/规划'
import { 清理本地模型文件 } from './文件清理'
import {
  确保本地运行时,
  卸载本地运行时,
  读取本地运行时状态,
  读取提示缓存诊断,
  跑本地基准,
  实测本地模型
} from './运行时'

const 原生导入 = new Function('说明符', 'return import(说明符)') as (说明符: string) => Promise<any>
let 模块缓存: any = null
const 元数据缓存 = new Map<string, { 修改时间: number; 大小: number; 数据: Gguf摘要 }>()

interface Gguf摘要 {
  架构: string
  量化: string
  参数规模: string
  原生上下文: number
}

function 模型模块(): Promise<any> {
  if (!模块缓存) 模块缓存 = 原生导入('node-llama-cpp')
  return 模块缓存
}

function 文件名安全(名称: string): string {
  const 结果 = String(名称 || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\s+|\s+$/g, '')
    .slice(0, 80)
  return 结果 || '本地模型'
}

function 是主权重(文件名: string): boolean {
  return /\.gguf$/i.test(文件名) && !/mmproj|projector|clip/i.test(文件名)
}

function 推断量化(文件名: string): string {
  const 匹配 = 文件名.toUpperCase().match(/(IQ\d+_[A-Z0-9_]+|Q\d+_K_[SML]|Q\d+_K|Q\d+_\d+|Q\d+_[A-Z0-9]+|F16|BF16|F32|Q8_0|Q6_K|Q5_K_M|Q4_K_M)/)
  return 匹配?.[1] ?? '未知'
}

async function 读取Gguf摘要(文件: string, 大小: number, 修改时间: number): Promise<Gguf摘要> {
  const 缓存 = 元数据缓存.get(文件)
  if (缓存 && 缓存.大小 === 大小 && 缓存.修改时间 === 修改时间) return 缓存.数据
  let 数据: Gguf摘要 = { 架构: '', 量化: 推断量化(path.basename(文件)), 参数规模: '', 原生上下文: 0 }
  try {
    const 模块 = await 模型模块()
    const 信息 = await 模块.readGgufFileInfo(文件)
    const 架构 = String(信息?.metadata?.general?.architecture || '')
    const 类型编号 = Number(信息?.metadata?.general?.file_type)
    const 类型名 = Number.isFinite(类型编号) ? 模块.GgufFileType?.[类型编号] : undefined
    const 量化名 = typeof 类型名 === 'string' ? 类型名.replace(/^MOSTLY_/, '') : ''
    const 架构元数据 = 架构 ? 信息?.metadata?.[架构] : undefined
    数据 = {
      架构,
      量化: 量化名 || 推断量化(path.basename(文件)),
      参数规模: String(信息?.metadata?.general?.size_label || ''),
      原生上下文: Number(架构元数据?.context_length) || 0
    }
  } catch {
    // 元数据读不到时保留文件类型推断，不阻断登记
  }
  元数据缓存.set(文件, { 修改时间, 大小, 数据 })
  return 数据
}

function 目录文件(目录: string): 本地模型文件[] {
  try {
    return fs
      .readdirSync(目录, { withFileTypes: true })
      .filter((项) => 项.isFile())
      .map((项) => {
        const 完整 = path.join(目录, 项.name)
        const 信息 = fs.statSync(完整)
        return {
          文件名: 项.name,
          相对路径: 项.name,
          大小: 信息.size,
          修改时间: 信息.mtimeMs
        }
      })
      .filter((项) => /\.(gguf|json)$/i.test(项.文件名))
      .sort((a, b) => b.大小 - a.大小)
  } catch {
    return []
  }
}

/** 只扫两层目录，判断候选仓库里是否已有主 GGUF，用于首次启动自动定位用户已迁移的模型 */
function 有主权重(目录: string): boolean {
  try {
    for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
      if (项.isFile() && 是主权重(项.name)) return true
      if (项.isDirectory()) {
        try {
          for (const 子 of fs.readdirSync(path.join(目录, 项.name), { withFileTypes: true })) {
            if (子.isFile() && 是主权重(子.name)) return true
          }
        } catch {
          // 子目录不可读就跳过
        }
      }
    }
  } catch {
    // 候选目录不存在或不可读
  }
  return false
}

/**
 * 本地模型仓库根目录；设置页可改到任意磁盘。
 * 首次启动时若设置里还没写目录，优先选择“已经放有 GGUF”的候选，避免打包版把用户已迁移的模型当成空仓库。
 */
export function 本地模型根目录(): string {
  const 设置 = 读取设置()
  const 已配置 = String(设置.本地模型目录 || '').trim()
  if (已配置) {
    const 根 = path.resolve(已配置)
    fs.mkdirSync(根, { recursive: true })
    return 根
  }

  const 候选 = [
    path.join(process.cwd(), '本地模型'),
    path.join(path.dirname(app.getPath('exe')), '本地模型'),
    path.join(app.getPath('userData'), '本地模型'),
  ].map((项) => path.resolve(项))

  const 有模型的候选 = 候选.find((项) => fs.existsSync(项) && 有主权重(项))
  const 已存在的候选 = 候选.find((项) => fs.existsSync(项))
  const 根 = 有模型的候选 || 已存在的候选 || 候选[2]

  fs.mkdirSync(根, { recursive: true })
  return 根
}

export function 本地模型文件夹目录(文件夹: string): string {
  const 根 = 本地模型根目录()
  const 目标 = path.resolve(根, 文件夹)
  if (!目标.toLowerCase().startsWith(根.toLowerCase())) throw new Error('模型目录不在本地模型仓库内')
  return 目标
}

/** 用户选择模型文件后，自动识别同目录 mmproj 主权重和展示名 */
export function 解析本地模型选择(文件路径: string): 本地模型选择结果 {
  const 选择 = path.resolve(文件路径)
  if (!fs.existsSync(选择)) throw new Error('选择的文件不存在')
  if (!/\.gguf$/i.test(选择)) throw new Error('内置运行时当前直接加载 GGUF；请先把该模型转换为 GGUF 再添加')
  let 主文件 = 选择
  if (!是主权重(选择)) {
    const 目录 = path.dirname(选择)
    const 候选 = fs
      .readdirSync(目录, { withFileTypes: true })
      .filter((项) => 项.isFile() && 是主权重(项.name))
      .map((项) => path.join(目录, 项.name))
    if (候选.length !== 1) {
      throw new Error('你选中的是投影文件；请直接选择同目录里的主 .gguf 权重文件')
    }
    主文件 = 候选[0]
  }
  return {
    文件路径: 选择,
    主文件路径: 主文件,
    名称: path.basename(主文件, path.extname(主文件))
  }
}

function 同目录投影文件(主文件: string): string | null {
  const 目录 = path.dirname(主文件)
  try {
    const 文件 = fs
      .readdirSync(目录, { withFileTypes: true })
      .filter((项) => 项.isFile() && /\.gguf$/i.test(项.name) && /mmproj|projector|clip/i.test(项.name))
      .map((项) => path.join(目录, 项.name))
    return 文件[0] ?? null
  } catch {
    return null
  }
}

function 移动或复制(源: string, 目标目录: string): string {
  fs.mkdirSync(目标目录, { recursive: true })
  const 目标 = path.join(目标目录, path.basename(源))
  try {
    fs.renameSync(源, 目标)
    return 目标
  } catch {
    fs.copyFileSync(源, 目标)
    fs.unlinkSync(源)
    return 目标
  }
}

function 已登记本地文件(): string[] {
  return 读取模型库()
    .模型列表.filter((项) => 项.模型来源 === '本地' && 项.本地文件)
    .map((项) => path.resolve(项.本地文件).toLowerCase())
}

/** 把仓库里已有、但还没登记进模型库的 GGUF 列成可一键添加的候选 */
 async function 扫描待登记(根: string): Promise<本地模型待登记文件[]> {
  const 已登记 = new Set(已登记本地文件())
  const 结果: 本地模型待登记文件[] = []
  const 遍历 = (目录: string, 深度: number): void => {
    if (深度 > 4) return
    let 项列表: fs.Dirent[] = []
    try {
      项列表 = fs.readdirSync(目录, { withFileTypes: true })
    } catch {
      return
    }
    for (const 项 of 项列表) {
      if (项.name.startsWith('.')) continue
      const 完整 = path.join(目录, 项.name)
      if (项.isDirectory()) {
        遍历(完整, 深度 + 1)
        continue
      }
      if (!是主权重(项.name)) continue
      if (已登记.has(完整.toLowerCase())) continue
      const 信息 = fs.statSync(完整)
      结果.push({
        主文件路径: 完整,
        文件名: 项.name,
        文件夹: path.basename(目录),
        大小: 信息.size,
        量化: 推断量化(项.name),
        架构: '',
        参数规模: '',
        修改时间: 信息.mtimeMs
      })
    }
  }
  遍历(根, 0)
  // 并行读元数据，最多同时 4 个，避免一次性打开大量文件
  const 批 = 4
  for (let i = 0; i < 结果.length; i += 批) {
    const 片 = 结果.slice(i, i + 批)
    await Promise.all(
      片.map(async (项) => {
        const 摘要 = await 读取Gguf摘要(项.主文件路径, 项.大小, 项.修改时间)
        项.架构 = 摘要.架构
        项.量化 = 摘要.量化
        项.参数规模 = 摘要.参数规模
      })
    )
  }
  return 结果.sort((a, b) => b.修改时间 - a.修改时间)
}

/** 扫描用户自选文件夹里的 GGUF 候选（已登记的跳过），供"按文件夹扫描添加"使用 */
export async function 扫描目录候选(根: string): Promise<本地模型待登记文件[]> {
  if (!根 || !fs.existsSync(根) || !fs.statSync(根).isDirectory()) return []
  return 扫描待登记(根)
}

/** 读取本地模型页的完整状态：仓库、已登记条目、未登记文件、内置运行时 */
export async function 读取本地模型概览(): Promise<本地模型概览> {
  let 错误 = ''
  let 根 = ''
  try {
    根 = 本地模型根目录()
  } catch (读取错误) {
    错误 = 读取错误 instanceof Error ? 读取错误.message : String(读取错误)
  }
  const 设置 = 读取设置()
  const 运行时 = 读取本地运行时状态()
  if (!根) return { 根目录: '', 运行时, 模型: [], 待登记: [], 错误, 性能画像: 读取本地性能画像() }

  const 库 = 读取模型库()
  const 条目: 本地模型条目[] = []
  for (const 项 of 库.模型列表.filter((项) => 项.模型来源 === '本地')) {
    const 文件 = path.resolve(项.本地文件 || '')
    const 存在 = Boolean(项.本地文件) && fs.existsSync(文件)
    const 信息 = 存在 ? fs.statSync(文件) : null
    const 摘要 = 存在 && 信息 ? await 读取Gguf摘要(文件, 信息.size, 信息.mtimeMs) : null
    const 目录 = 项.本地目录 || (项.本地文件 ? path.dirname(文件) : '')
    const 文件夹 = 目录 ? path.basename(目录) : ''
    条目.push({
      id: 项.id,
      名称: 项.名称,
      文件夹,
      目录,
      主文件: path.basename(文件),
      主文件路径: 文件,
      文件大小: 信息?.size ?? 0,
      量化: 摘要?.量化 ?? 推断量化(path.basename(文件)),
      架构: 摘要?.架构 ?? '',
      参数规模: 摘要?.参数规模 ?? '',
      上下文长度: 摘要?.原生上下文 ?? Number(设置.本地上下文长度),
      GPU层数: Number(设置.本地GPU层数),
      状态: 运行时.已加载id === 项.id ? '已加载' : 运行时.加载中id === 项.id ? '加载中' : 存在 ? '可加载' : '文件缺失',
      配置存在: true,
      错误: 存在 ? '' : '模型权重文件已不存在',
      模型库id: 项.id,
      更新时间: 项.最后使用 || 0,
      文件: 目录 ? 目录文件(目录) : []
    })
  }

  return {
    根目录: 根,
    运行时,
    模型: 条目.sort((a, b) => (b.状态 === '已加载' ? 1 : 0) - (a.状态 === '已加载' ? 1 : 0) || b.更新时间 - a.更新时间),
    待登记: await 扫描待登记(根),
    错误,
    性能画像: 读取本地性能画像()
  }
}

/** 按本地路径直接添加一个模型；同一个文件不会重复登记 */
export async function 添加本地模型(输入: 本地模型保存输入): Promise<本地模型操作结果> {
  try {
    const 选择 = 解析本地模型选择(输入.文件路径)
    const 名称 = String(输入.名称 || 选择.名称).trim() || 选择.名称
    let 主文件 = 选择.主文件路径
    const 根 = 本地模型根目录()
    const 在仓库内 = 主文件.toLowerCase().startsWith(`${根.toLowerCase()}${path.sep}`)

    if (输入.移入仓库 && !在仓库内) {
      const 目标目录 = path.join(根, 文件名安全(名称))
      主文件 = 移动或复制(主文件, 目标目录)
      const 投影 = 同目录投影文件(选择.主文件路径)
      if (投影) 移动或复制(投影, 目标目录)
    }

    const 已存在 = 读取模型库().模型列表.find(
      (项) => 项.模型来源 === '本地' && path.resolve(项.本地文件 || '').toLowerCase() === 主文件.toLowerCase()
    )
    if (已存在) {
      return { ok: false, message: '这个本地模型已经在模型库里了', 概览: await 读取本地模型概览(), 模型库: 读取模型库() }
    }

    const 信息 = fs.statSync(主文件)
    const 摘要 = await 读取Gguf摘要(主文件, 信息.size, 信息.mtimeMs)
    const 派生标识 = path.basename(主文件, path.extname(主文件)).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'local-gguf'
    const 库 = 保存模型配置({
      名称,
      服务商: '内置 GGUF',
      baseUrl: 'local://内置GGUF',
      model: 派生标识,
      modelPath: '',
      modelsPath: '',
      modelHeaders: '',
      模型来源: '本地',
      本地目录: path.dirname(主文件),
      本地文件: 主文件,
      用途: String(输入.用途 || '本地 GGUF 直接加载；离线对话与工具调用。'),
      启用: 输入.启用 !== false,
      每日token上限: 0,
      每日请求上限: 0,
      运行器: '内置GGUF'
    })
    const id = 库.模型列表.find((项) => 项.模型来源 === '本地' && 项.本地文件 === 主文件)?.id
    if (输入.设为当前 && id) 设为当前模型(id)
    return {
      ok: true,
      message: `已添加「${名称}」${摘要.量化 !== '未知' ? ` · ${摘要.量化}` : ''}${输入.设为当前 ? '，并设为当前模型' : ''}`,
      概览: await 读取本地模型概览(),
      模型库: 读取模型库()
    }
  } catch (错误) {
    return {
      ok: false,
      message: 错误 instanceof Error ? 错误.message : String(错误),
      概览: await 读取本地模型概览(),
      模型库: 读取模型库()
    }
  }
}

/** 加载并切换到某个本地模型；会立即占用内存 */
export async function 加载本地模型(id: string): Promise<本地模型操作结果> {
  try {
    const 项 = 读取模型库().模型列表.find((模型) => 模型.id === id && 模型.模型来源 === '本地')
    if (!项) throw new Error('没有找到这个本地模型')
    const 设置 = 读取设置()
    const 路径 = 项.本地文件
    await 确保本地运行时({ ...设置, 运行模式: '本地' }, 路径, 项.id, 项.名称)
    // 只有真正加载成功才切换当前模型，失败时保留原来的可用模型
    设为当前模型(id)
    保存设置({ 运行模式: '本地' })
    return { ok: true, message: `已加载「${项.名称}」，本地运行时占用内存中`, 概览: await 读取本地模型概览(), 模型库: 读取模型库() }
  } catch (错误) {
    return { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误), 概览: await 读取本地模型概览(), 模型库: 读取模型库() }
  }
}

/** 只卸载权重、不删除模型；下一次发消息时按需重新加载；常驻保留开启时拒绝 */
export async function 卸载本地模型(): Promise<本地模型操作结果> {
  try {
    if (读取设置().本地常驻保留) {
      return {
        ok: false,
        message: '常驻保留已开启：模型被刻意保留在内存中。如需释放，请先在参数弹窗关闭「常驻保留」',
        概览: await 读取本地模型概览(),
        模型库: 读取模型库()
      }
    }
    await 卸载本地运行时()
    return { ok: true, message: '本地模型已卸载，内存已释放；下次发消息会按需重新加载', 概览: await 读取本地模型概览(), 模型库: 读取模型库() }
  } catch (错误) {
    return { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误), 概览: await 读取本地模型概览(), 模型库: 读取模型库() }
  }
}

/** 当前本地模型：优先模型库当前条目，其次设置里的本地路径 */
function 当前本地条目(): { id: string; 名称: string; 文件: string } | null {
  const 设置 = 读取设置()
  const 库 = 读取模型库()
  const 当前 = 库.模型列表.find((项) => 项.id === 库.当前模型id && 项.模型来源 === '本地')
  const 文件 = String(当前?.本地文件 || 设置.当前本地模型路径 || '').trim()
  if (!文件) return null
  return { id: 当前?.id || '', 名称: 当前?.名称 || path.basename(文件), 文件 }
}

/** 对某个已登记本地模型做短答实测，返回首字/耗时/吞吐；不改当前模型、不写用量 */
export async function 实测本地模型条目(id: string) {
  const 项 = 读取模型库().模型列表.find((模型) => 模型.id === id)
  if (!项 || 项.模型来源 !== '本地') throw new Error('没有找到这个本地模型')
  const 设置 = 读取设置()
  return 实测本地模型(
    { ...设置, 当前本地模型路径: 项.本地文件 || '' },
    项.本地文件 || '',
    项.id,
    项.名称
  )
}

/** 只读诊断：真实提示缓存计数、KV 预算、降级策略与最近基准 */
export async function 读取本地推理诊断(): Promise<本地推理诊断> {
  const 设置 = 读取设置()
  const 运行时 = 读取本地运行时状态()
  const 基准记录 = 读取本地基准记录()
  const 条目 = 当前本地条目()
  const 文件 = 运行时.已加载文件 || 条目?.文件 || ''
  let KV: 本地推理诊断['KV'] = {
    可计算: false,
    上下文长度: 运行时.上下文长度,
    KV缓存: 运行时.KV缓存,
    KV估算GB: 0,
    显存预算GB: 0,
    显存占用GB: 0,
    显存余量GB: 0,
    风险: '',
    说明: '当前没有加载本地模型，无法计算 KV 显存预算。',
    降级策略: []
  }

  if (文件 && fs.existsSync(文件)) {
    try {
      const 硬件 = await 探测硬件({})
      const 档案 = 读取模型档案(文件)
      if (档案.可解析) {
        const 计划 = 规划运行(硬件, 档案, 设置, '自动')
        const 显存预算GB = Math.max(0, 硬件.可用显存合计GB * 0.85 - 0.6)
        const 上下文长度 = 运行时.上下文长度 || 计划.参数.上下文长度
        const KV缓存 = 运行时.KV缓存 || 计划.参数.KV缓存
        KV = {
          可计算: true,
          上下文长度,
          KV缓存,
          KV估算GB: Math.round(((计划.预估.KV每千tokenGB * 上下文长度) / 1000) * 100) / 100,
          显存预算GB: Math.round(显存预算GB * 10) / 10,
          显存占用GB: 计划.预估.显存占用GB,
          显存余量GB: 计划.预估.显存余量GB,
          风险: 计划.风险,
          说明: `${计划.风险说明}${运行时.加载降级.length ? ` 实际加载降级：${运行时.加载降级.join('；')}。` : ''}`,
          降级策略: [
            ...计划.备选.map((项) => `${项.标签}：${项.说明}`),
            ...(运行时.加载降级.length ? [`已发生：${运行时.加载降级.join('；')}`] : [])
          ]
        }
      }
    } catch (错误) {
      KV.说明 = `读取模型容量失败：${错误 instanceof Error ? 错误.message : String(错误)}`
    }
  }

  const 本地主模型 = Boolean(运行时.已加载文件) || 设置.当前模型运行器 !== 'openai' || 设置.运行模式 === '本地'
  const 缓存 = 读取提示缓存诊断()
  const 提示缓存: 本地推理诊断['提示缓存'] = 本地主模型 && 文件
    ? {
        ...缓存,
        支持: true,
        状态: 运行时.已加载文件 ? 缓存.状态 : '未加载',
        说明: 运行时.已加载文件
          ? 缓存.说明
          : '本地 GGUF 支持真实前缀缓存；当前模型还没加载，发第一轮或点预热后开始计数。'
      }
    : {
        支持: false,
        状态: '不支持',
        说明: '当前主模型是云端 OpenAI 兼容接口；应用没有发送非标准 cache 字段，服务商侧缓存无法在本机观测，因此不声称复用。',
        复用次数: 0,
        尝试次数: 0,
        命中率: 0,
        上次命中: false,
        上次输入tokens: 0,
        上次整段tokens: 0
      }

  const 运行错误 = String(运行时.错误 || '')
  const 运行建议 = !运行错误
    ? ''
    : /显存|内存|oom|out of memory|vram|allocate|allocation/i.test(运行错误)
      ? '显存或内存不足：已自动缩小上下文、减少 GPU 层并回退纯 CPU；仍失败请关闭 FlashAttention、把 KV 改成 q4_0，或结束其他占显存的程序后重试。'
      : /gguf|magic|corrupt|invalid|tensor|metadata|文件/i.test(运行错误)
        ? '模型文件可能损坏或不完整：请确认 GGUF 已完整下载，重新导入后再加载。'
        : /vulkan|cuda|driver|device|backend/i.test(运行错误)
          ? '显卡驱动或计算后端不可用：可先把 GPU 层设为 0 走纯 CPU，确认能加载后再逐层加回。'
          : '可先降低上下文、把 KV 改为 q4_0 或切纯 CPU 重试；仍失败请查看网关日志与模型文件完整性。'

  return {
    运行: {
      已加载: Boolean(运行时.已加载文件),
      加载中: Boolean(运行时.加载中id),
      模型名称: 运行时.已加载名称 || 条目?.名称 || '',
      后端: 运行时.后端,
      上下文长度: 运行时.上下文长度,
      加载降级: 运行时.加载降级,
      最近错误: 运行错误,
      建议: 运行建议
    },
    提示缓存,
    KV,
    基准记录
  }
}

/** 跑一轮可复跑基准：短上下文 + 长上下文；记录写入本机，不写用量 */
export async function 跑当前本地基准(): Promise<本地基准结果> {
  const 条目 = 当前本地条目()
  if (!条目 || !fs.existsSync(条目.文件)) {
    return { 成功: false, 加载ms: 0, 记录: [], 错误: '当前没有可用的本地 GGUF；请先在本地模型仓库添加并设为当前模型。' }
  }
  const 设置 = { ...读取设置(), 当前本地模型路径: 条目.文件 }
  return 跑本地基准(设置, 条目.文件, 条目.id, 条目.名称)
}

/** 预热：把当前本地模型提前加载进内存，首问不再等待；不切换、不改设置 */
export async function 预热本地模型(): Promise<本地模型操作结果> {
  try {
    const 设置 = 读取设置()
    const 库 = 读取模型库()
    const 当前 = 库.模型列表.find((模型) => 模型.id === 库.当前模型id && 模型.模型来源 === '本地')
    const 文件 = 当前?.本地文件 || String(设置.当前本地模型路径 || '').trim()
    if (!文件 || !fs.existsSync(文件)) throw new Error('当前没有可预热的本地模型，请先在模型库添加并设为当前')
    await 确保本地运行时({ ...设置, 运行模式: '本地' }, 文件, 当前?.id || '', 当前?.名称 || path.basename(文件))
    return {
      ok: true,
      message: `已预热加载「${当前?.名称 || path.basename(文件)}」，接下来首问无需等待`,
      概览: await 读取本地模型概览(),
      模型库: 读取模型库()
    }
  } catch (错误) {
    return {
      ok: false,
      message: 错误 instanceof Error ? 错误.message : String(错误),
      概览: await 读取本地模型概览(),
      模型库: 读取模型库()
    }
  }
}

/** 删除本地模型：先卸载，再删模型库配置，最后清权重与投影文件 */
export async function 删除本地模型(id: string): Promise<本地模型操作结果> {
  try {
    const 库 = 读取模型库()
    const 项 = 库.模型列表.find((模型) => 模型.id === id)
    if (!项) throw new Error('模型不存在或已被删除')
    if (项.模型来源 !== '本地') throw new Error('这不是本地模型，请到模型库删除')
    const 运行时 = 读取本地运行时状态()
    if (运行时.已加载id === id) await 卸载本地运行时()
    const 清理 = 清理本地模型文件(项.本地文件, 本地模型根目录())
    const 新库 = 删除模型配置(id)
    const 提示 = [`已删除「${项.名称}」的模型库配置`]
    if (清理.已删文件.length > 0) 提示.push(`并清除 ${清理.已删文件.length} 个本地文件`)
    if (清理.已删目录) 提示.push('空模型文件夹已移除')
    if (清理.错误) 提示.push(`文件清理有残留：${清理.错误}`)
    return { ok: true, message: 提示.join('，'), 概览: await 读取本地模型概览(), 模型库: 新库 }
  } catch (错误) {
    return { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误), 概览: await 读取本地模型概览(), 模型库: 读取模型库() }
  }
}

/** 应用本地性能参数；已加载的模型按新参数重建上下文 */
export async function 应用本地性能(输入: 本地性能输入): Promise<本地模型操作结果> {
  try {
    const 补丁: Partial<ReturnType<typeof 读取设置>> = {}
    if (输入.上下文长度 !== undefined) 补丁.本地上下文长度 = Math.min(131072, Math.max(2048, Math.round(输入.上下文长度)))
    if (输入.GPU层数 !== undefined) 补丁.本地GPU层数 = Math.min(999, Math.max(0, Math.round(输入.GPU层数)))
    if (输入.线程数 !== undefined) 补丁.本地线程数 = Math.min(256, Math.max(0, Math.round(输入.线程数)))
    if (输入.批大小 !== undefined) 补丁.本地批大小 = Math.min(1024, Math.max(1, Math.round(输入.批大小)))
    if (输入.FlashAttention !== undefined) 补丁.本地FlashAttention = Boolean(输入.FlashAttention)
    if (输入.内存映射 !== undefined) 补丁.本地内存映射 = Boolean(输入.内存映射)
    保存设置(补丁)
    const 设置 = 读取设置()
    const 运行时 = 读取本地运行时状态()
    if (运行时.已加载id && 运行时.已加载文件) {
      const 项 = 读取模型库().模型列表.find((模型) => 模型.id === 运行时.已加载id)
      await 确保本地运行时(设置, 运行时.已加载文件, 运行时.已加载id, 项?.名称 ?? '本地模型')
    }
    return {
      ok: true,
      message: 运行时.已加载id ? '性能参数已保存，并按新参数重新加载当前本地模型' : '性能参数已保存，下次加载本地模型时生效',
      概览: await 读取本地模型概览(),
      模型库: 读取模型库()
    }
  } catch (错误) {
    return { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误), 概览: await 读取本地模型概览(), 模型库: 读取模型库() }
  }
}

/** 启动时把“本地模型”目录里已有的 GGUF 自动登记到模型库，不移动、不改名、不覆盖用户文件 */
export async function 同步仓库模型(): Promise<void> {
  try {
    const 根 = 本地模型根目录()
    const 待登记 = await 扫描待登记(根)
    for (const 项 of 待登记) {
      await 添加本地模型({ 文件路径: 项.主文件路径, 名称: path.basename(项.主文件路径, path.extname(项.主文件路径)), 设为当前: false })
    }
  } catch (错误) {
    console.warn('[本地模型] 仓库自动登记失败：', 错误 instanceof Error ? 错误.message : String(错误))
  }
}

export async function 打开本地模型根目录(): Promise<void> {
  const 根 = 本地模型根目录()
  await shell.openPath(根)
}

export async function 打开本地模型目录(文件夹: string): Promise<void> {
  const 目录 = 本地模型文件夹目录(文件夹)
  if (!fs.existsSync(目录)) throw new Error('模型目录不存在')
  await shell.openPath(目录)
}

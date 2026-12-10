import { randomUUID } from 'node:crypto'
import { 取能力, 取能力模块 } from '../内核/能力'

import type {
  外部插件配置,
  外部市场配置,
  外部市场写入,
  外部市场网址接入,
  外部市场接入结果,
  市场接入测试结果,
  市场内容类型,
  市场接入协议,
  技能市场查询,
  技能市场排序,
  技能市场条目,
  技能市场结果,
  插件市场条目,
  插件市场结果,
  插件安装结果,
  专家市场条目,
  专家市场结果,
  专家团生成结果,
  专家个性信息,
  技能信息,
  技能详情,
  市场安装进度,
  安装展示
} from '../../共享/类型'
import { 安装本机插件 } from './插件安装'
import { 请求用户确认 } from '../确认管理'
const 个性库 = 取能力模块<typeof import('../专家/专家个性库')>('专家.个性库', '市场')
const { 保存专家个性, 列出专家个性 } = 个性库
const 团库 = 取能力模块<typeof import('../专家/专家团库')>('专家.团库', '市场')
const { 保存专家团, 列出专家团 } = 团库
import { 校验外联地址, 剥离跨域敏感头 } from '../../共享/资源安全'
import { 本地化市场条目 } from './市场本地化'

const 密钥仓库 = 取能力模块<typeof import('../数据层/密钥仓库')>('数据层.密钥仓库', '市场')
const { 保存密钥, 读取密钥, 删除密钥 } = 密钥仓库
const 技能库 = 取能力模块<typeof import('../技能/技能库')>('技能.库', '市场')
const { 导入技能原文, 导入技能压缩包, 列出技能, 设置技能启用, 记录技能来源, 记录技能图标, 保存技能 } = 技能库

// 设置能力经内核派发，调用方 '市场'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '市场')

const 保存设置 = 取能力<typeof import('../数据层/设置仓库').保存设置>('数据层.保存设置', '市场')

/** 市场安装是普通业务确认，与 AI 行为规则的安全确认分开；用户拒绝即取消安装。 */
async function 请求市场确认(请求: {
  title: string
  detail: string
  risk?: string
  kind?: string
  会话id?: string
  类别?: string
}): Promise<boolean> {
  const 答复 = await 请求用户确认({
    类型: '业务',
    标题: 请求.title,
    说明: 请求.detail,
    风险: 请求.risk,
    可拒绝: true,
    会话id: 请求.会话id
  })
  return 答复.同意
}

/** 安装时把外部条目的名称与简介本地化；模型不可用则保留原文，不阻断安装。 */
async function 本地化安装文本(名称: string, 简介: string): Promise<{ 名称: string; 简介: string }> {
  try {
    // 中文化只是锦上添花：模型慢时最多等 2.5 秒，不能拖住整个安装流程
    const 结果 = await Promise.race([
      本地化市场条目([{ 名称, 简介, 分类: [], 标签: [] }]),
      new Promise<null>((完成) => {
        setTimeout(() => 完成(null), 2500)
      })
    ])
    const 首 = 结果?.[0]
    if (!首 || !首.已本地化) return { 名称, 简介 }
    return { 名称: 首.名称 || 名称, 简介: 首.简介 || 简介 }
  } catch {
    return { 名称, 简介 }
  }
}

/** 技能导入后按中文名称与简介重写 frontmatter；脚本和安装状态保持不动。 */
async function 完成技能安装(详情: 技能详情, 展示?: 安装展示): Promise<技能信息> {
  let 文件名 = 详情.file
  // 市场卡已经显示过的名称与简介优先：不再二次翻译，避免已安装区与市场对不上
  const 展示名称 = 文本(展示?.名称).slice(0, 40)
  const 展示简介 = 文本(展示?.简介).slice(0, 500)
  const 中文 = 展示名称
    ? { 名称: 展示名称, 简介: 展示简介 || 详情.description }
    : await 本地化安装文本(详情.name, 详情.description)
  const 目标标签 = 展示?.分类?.length ? 展示.分类.join('、') : 详情.tags
  if (中文.名称 !== 详情.name || 中文.简介 !== 详情.description || 目标标签 !== 详情.tags) {
    try {
      const 已保存 = 保存技能({
        name: 中文.名称,
        description: 中文.简介,
        tags: 目标标签,
        content: 详情.content,
        file: 详情.file,
        编辑: true
      })
      文件名 = 已保存.file
    } catch {
      文件名 = 详情.file
    }
  }
  记录技能图标(文件名, 展示?.图标)
  记录技能来源(文件名, '市场')
  // 下载完成就是用户要用的意思：直接挂载，避免装完停在已停用列表里永远不生效
  return 设置技能启用(文件名, true)
}

/**
 * 外部市场适配层。
 *
 * 支持这些接入协议：
 * 1. ClawHub：技能市场，安装 zip 技能包。
 * 2. SkillHub：技能市场，按页读取整站目录并下载技能包。
 * 3. MCP Registry：插件/工具市场，支持远程 streamable HTTP、npm、PyPI、OCI。
 * 4. AISkillfy：技能市场，走 api.aiskillfy.com。
 * 5. 网页目录：openclaw-easy 这类静态技能卡页面，解析页面里的卡片与 zip 下载链接。
 * 6. 标准 JSON：用户自定义索引，可混合提供技能、插件和 MCP 工具。
 * 6. 标准 JSON：用户自定义索引，可混合提供技能、插件和 MCP 工具。
 *
 * 这里只做只读检索和把结果转换成神识自己的配置；不执行远端代码。
 * 技能下载后走本地技能导入流程，并默认停用；插件只生成配置，默认不启用。
 */

const 请求超时 = 12_000
// 下载不再用 20 秒掐断整个响应：大包在慢网络下会被误杀。改为长总时限 + 停滞检测。
const 下载超时 = 300_000
const 下载停滞 = 30_000
const 下载尝试 = 2
const 结果上限 = 24
const SkillHub每页 = 20
const SkillHub插件每页 = 24
const SkillHub专家每页 = 24
const 缓存时长 = 3 * 60 * 1000
const 分类缓存时长 = 10 * 60 * 1000
const 最大响应字节 = 4 * 1024 * 1024
const 最大技能包字节 = 10 * 1024 * 1024
const 最大市场数 = 20

/** SkillHub 插件分类的离线兜底；接口不可用时仍能把 key 显示成中文 */
const 插件分类兜底: Record<string, string> = {
  'fun-dressup': '趣味换装',
  'web-tools': '联网工具',
  memory: '记忆',
  'agent-workflow': '工作流',
  'model-inference': '模型推理',
  client: '客户端',
  'admin-security': '安全管理'
}

/** 专家包场景的离线中文名；接口没有独立场景字典，按已发布条目稳定映射 */
const 专家场景中文: Record<string, string> = {
  academic: '学术研究',
  'content-creation': '内容创作',
  design: '设计创意',
  ecommerce: '电商运营',
  education: '教育学习',
  finance: '金融财务',
  healthcare: '医疗健康',
  hr: '人力资源',
  legal: '法务合规',
  lifestyle: '生活方式',
  marketing: '市场营销',
  media: '媒体传播',
  mysticism: '玄学命理',
  tech: '技术研发'
}

interface 插件分类缓存项 {
  到期: number
  分类: Array<{ key: string; 名称: string }>
}

const 插件分类缓存 = new Map<string, 插件分类缓存项>()

// ---------------------------------------------------------------------------
// 安装进度上报
// ---------------------------------------------------------------------------

let 安装进度监听: ((进度: 市场安装进度) => void) | null = null
let 当前安装: { 键: string; 最后: 市场安装进度 } | null = null

export function 设置安装进度监听(监听: ((进度: 市场安装进度) => void) | null): void {
  安装进度监听 = 监听
}

function 上报进度(进度: 市场安装进度): void {
  try {
    安装进度监听?.(进度)
  } catch {
    // 界面未就绪或已销毁时不影响安装本身
  }
}

export function 开始安装进度(键: string): void {
  当前安装 = { 键, 最后: { 键, 百分比: 2, 阶段: '准备' } }
  上报进度(当前安装.最后)
}

export function 结束安装进度(成功: boolean, 说明?: string): void {
  if (!当前安装) return
  上报进度({ 键: 当前安装.键, 百分比: 100, 阶段: 成功 ? '完成' : '失败', 说明 })
  当前安装 = null
}

function 报进度(百分比: number, 阶段: string, 说明?: string): void {
  if (!当前安装) return
  const 值 = Math.max(0, Math.min(99, Math.round(百分比)))
  const 上一条 = 当前安装.最后
  当前安装.最后 = { 键: 当前安装.键, 百分比: 值, 阶段, 说明 }
  // 下载分块很密：百分比和阶段都没变时不重复广播，避免 IPC 洪泛
  if (上一条.百分比 === 值 && 上一条.阶段 === 阶段) return
  上报进度(当前安装.最后)
}

function 格式字节(值: number): string {
  if (!Number.isFinite(值) || 值 <= 0) return '0 B'
  if (值 >= 1024 * 1024) return `${(值 / 1024 / 1024).toFixed(1)} MB`
  if (值 >= 1024) return `${Math.round(值 / 1024)} KB`
  return `${值} B`
}

function 下载进度(已读: number, 总长: number): void {
  const 比 = 总长 > 0 ? Math.min(1, 已读 / 总长) : 0
  const 说明 = 总长 > 0 ? `${格式字节(已读)} / ${格式字节(总长)}` : `已下载 ${格式字节(已读)}`
  报进度(35 + 比 * 50, '下载', 说明)
}

const 默认市场: 外部市场配置[] = [
  {
    id: 'clawhub',
    名称: 'ClawHub',
    协议: 'ClawHub',
    内容类型: '技能',
    地址: 'https://clawhub.ai',
    令牌: '',
    请求头: '',
    备注: '公开技能市场，安装后默认停用',
    创建时间: 0
  },
  {
    id: 'mcp-registry',
    名称: 'MCP Registry',
    协议: 'MCP Registry',
    内容类型: '插件',
    地址: 'https://registry.modelcontextprotocol.io',
    令牌: '',
    请求头: '',
    备注: 'MCP 官方插件目录，添加后默认停用',
    创建时间: 0
  }
]

interface 缓存项 {
  时间: number
  数据: unknown
}

const 缓存 = new Map<string, 缓存项>()

/** 已保存凭据在界面上的占位；编辑其他字段时原样提交即可保留原值。 */
export const 市场密钥占位 = '••••••'

function 市场令牌键(id: string): string {
  return `外部市场.令牌.${id}`
}

function 市场请求头键(id: string): string {
  return `外部市场.请求头.${id}`
}

function 脱敏市场(配置: 外部市场配置): 外部市场配置 {
  return { ...配置, 令牌: '', 请求头: '' }
}

/** 对外只返回是否已配置，不把明文令牌送到渲染进程。 */
function 显示市场(配置: 外部市场配置): 外部市场配置 {
  return {
    ...配置,
    令牌: 配置.令牌 ? 市场密钥占位 : '',
    请求头: 配置.请求头 ? 市场密钥占位 : ''
  }
}

/** 凭据只进系统密钥库；设置库里保留脱敏配置，避免明文落盘。 */
function 保存市场凭据(配置: 外部市场配置): void {
  if (配置.令牌) 保存密钥(市场令牌键(配置.id), 配置.令牌)
  else 删除密钥(市场令牌键(配置.id))
  if (配置.请求头) 保存密钥(市场请求头键(配置.id), 配置.请求头)
  else 删除密钥(市场请求头键(配置.id))
}

function 合并市场凭据(配置: 外部市场配置): { 配置: 外部市场配置; 需回写: boolean } {
  try {
    const 令牌 = 读取密钥(市场令牌键(配置.id))
    const 请求头 = 读取密钥(市场请求头键(配置.id))
    let 需回写 = false
    if (令牌) {
      需回写 ||= Boolean(配置.令牌)
      配置.令牌 = 令牌
    } else if (配置.令牌) {
      保存密钥(市场令牌键(配置.id), 配置.令牌)
      需回写 = true
    }
    if (请求头) {
      需回写 ||= Boolean(配置.请求头)
      配置.请求头 = 请求头
    } else if (配置.请求头) {
      保存密钥(市场请求头键(配置.id), 配置.请求头)
      需回写 = true
    }
    return { 配置, 需回写 }
  } catch {
    // 密钥库暂不可用时保留当前配置，下一次读取继续迁移，不能因此让市场列表打不开。
    return { 配置, 需回写: false }
  }
}

function 读缓存<T>(键: string): T | null {
  const 项 = 缓存.get(键)
  if (!项) return null
  if (Date.now() - 项.时间 > 缓存时长) {
    缓存.delete(键)
    return null
  }
  return 项.数据 as T
}

function 写缓存(键: string, 数据: unknown): void {
  if (缓存.size > 120) {
    const 最旧 = [...缓存.entries()].sort((甲, 乙) => 甲[1].时间 - 乙[1].时间)[0]
    if (最旧) 缓存.delete(最旧[0])
  }
  缓存.set(键, { 时间: Date.now(), 数据 })
}

function 文本(值: unknown): string {
  return typeof 值 === 'string' ? 值.trim() : ''
}

function 数字(值: unknown): number {
  const 数 = Number(值)
  return Number.isFinite(数) && 数 >= 0 ? 数 : 0
}

function 字符串组(值: unknown): string[] {
  if (!Array.isArray(值)) return []
  return 值.map((项) => 文本(项)).filter(Boolean).slice(0, 8)
}

/** 分类用于筛选条，不能像标签那样只留 8 个；保留原站给出的完整分类，避免列表残缺 */
function 分类组(值: unknown): string[] {
  if (!Array.isArray(值)) return []
  return 值.map((项) => 文本(项)).filter(Boolean).slice(0, 24)
}

/** 原站字段存在才返回数值；字段缺省意味着该维度没有数据，界面应整条隐藏 */
function 热度值(...值们: unknown[]): number | undefined {
  for (const 值 of 值们) {
    if (值 === undefined || 值 === null || 值 === '') continue
    const 数 = Number(值)
    if (Number.isFinite(数) && 数 >= 0) return 数
  }
  return undefined
}

function 热度对象(下载量?: number, 星标?: number): { 下载量?: number; 星标?: number } | undefined {
  if (下载量 === undefined && 星标 === undefined) return undefined
  return {
    ...(下载量 === undefined ? {} : { 下载量 }),
    ...(星标 === undefined ? {} : { 星标 })
  }
}

function 清洗名称(值: unknown, 兜底: string): string {
  const 名 = 文本(值).replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').slice(0, 40)
  return 名 || 兜底
}

/** 原站图标：优先条目图标字段，其次原站 favicon；只用于展示，不参与请求鉴权。 */
function 市场图标(原始: Record<string, unknown>, 基地址: string): string | undefined {
  const 候选 = 原始.icon ?? 原始.iconUrl ?? 原始.logo ?? 原始.avatar ?? 原始.image ?? 原始.icons
  let 地址 = ''
  if (Array.isArray(候选)) {
    const 首项 = 候选.find((项) => 项 && typeof 项 === 'object') as Record<string, unknown> | undefined
    地址 = 文本(首项?.src) || 文本(首项?.url) || 文本(候选[0])
  } else if (候选 && typeof 候选 === 'object') {
    const 对象 = 候选 as Record<string, unknown>
    地址 = 文本(对象.src) || 文本(对象.url)
  } else {
    地址 = 文本(候选)
  }
  try {
    if (地址) return new URL(地址, `${基地址.replace(/\/+$/, '')}/`).toString()
    const 源 = new URL(基地址)
    return `${源.origin}/favicon.ico`
  } catch {
    return undefined
  }
}

function 清洗ID(值: unknown, 兜底: string): string {
  const 标识 = 文本(值).replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64)
  return 标识 || 兜底
}

function 是HTTP地址(值: string): boolean {
  try {
    const 地址 = new URL(值.replace(/\{(?:query|q|limit)\}/gi, '1'))
    return 地址.protocol === 'http:' || 地址.protocol === 'https:'
  } catch {
    return false
  }
}

function 规范地址(值: string): string {
  const 地址 = 文本(值).replace(/\/+$/, '')
  if (!地址) throw new Error('接口地址不能为空')
  if (!是HTTP地址(地址)) throw new Error('接口地址必须是 http:// 或 https:// 地址')
  return 地址
}

function 在集合(值: string, 集合: readonly string[]): boolean {
  return 集合.includes(值)
}

function 合法协议(值: unknown): 市场接入协议 {
  return 在集合(String(值 || ''), ['ClawHub', 'MCP Registry', 'SkillHub', 'AISkillfy', '网页目录', '标准 JSON'])
    ? (String(值) as 市场接入协议)
    : '标准 JSON'
}

function 合法内容类型(值: unknown): 市场内容类型 {
  return 在集合(String(值 || ''), ['技能', '插件', '工具', '连接器', '专家'])
    ? (String(值) as 市场内容类型)
    : '插件'
}

function 解析请求头(原文: string): Record<string, string> {
  const 文本值 = 文本(原文)
  if (!文本值) return {}
  let 值: unknown
  try {
    值 = JSON.parse(文本值)
  } catch {
    throw new Error('自定义请求头必须是合法 JSON 对象')
  }
  if (!值 || typeof 值 !== 'object' || Array.isArray(值)) throw new Error('自定义请求头必须是 JSON 对象')
  const 结果: Record<string, string> = {}
  for (const [键, 值项] of Object.entries(值 as Record<string, unknown>)) {
    if (typeof 值项 !== 'string') throw new Error(`请求头「${键}」的值必须是字符串`)
    if (!/^[a-zA-Z0-9!#$%&'*+.^_`|~-]+$/.test(键)) throw new Error(`请求头名称不合法：${键}`)
    if (/[\r\n]/.test(值项)) throw new Error(`请求头「${键}」不能包含换行`)
    结果[键] = 值项
  }
  return 结果
}

function 规范配置(输入: 外部市场写入 | 外部市场配置, 旧?: 外部市场配置, 严格 = true): 外部市场配置 {
  const 名称 = 清洗名称(输入.名称, '')
  if (!名称) throw new Error('市场名称不能为空')
  const 协议 = 合法协议(输入.协议)
  let 内容类型 = 合法内容类型(输入.内容类型)
  // 读旧配置时只做纠正（严格=false），避免历史误存的市场整条消失；
  // 新增/编辑/测试时严格拦截，给出该去哪个页签添加的提示。
  if (协议 === 'ClawHub') {
    if (严格 && 内容类型 !== '技能') throw new Error('ClawHub 只能作为功法市场，请到「功法」页添加')
    内容类型 = '技能'
  }
  if (协议 === 'SkillHub') {
    // SkillHub 同时有技能广场、插件广场和专家包：按内容类型保存，互不串区
    if (内容类型 !== '技能' && 内容类型 !== '插件' && 内容类型 !== '专家') {
      if (严格) throw new Error('SkillHub 只提供功法、法宝与客卿市场，请到对应页签添加')
      内容类型 = '技能'
    }
  }
  if (协议 === 'AISkillfy' && 内容类型 !== '技能') {
    if (严格) throw new Error('AISkillfy 只能作为功法市场，请到「功法」页添加')
    内容类型 = '技能'
  }
  if (协议 === '网页目录') {
    // 网页目录只认技能卡：静态镜像站没有插件/客卿的统一下载结构
    if (严格 && 内容类型 !== '技能') throw new Error('网页目录只能作为功法市场，请到「功法」页添加')
    内容类型 = '技能'
  }
  if (协议 === 'MCP Registry') {
    if (内容类型 === '专家') {
      // 客卿协议只有标准 JSON 与 SkillHub；这里单独提示，避免笼统说“法宝/传音”
      if (严格) throw new Error('MCP Registry 不能作为客卿市场；外接客卿请使用标准 JSON 协议或 SkillHub 专家包')
      内容类型 = '插件'
    }
    if (严格 && 内容类型 !== '插件' && 内容类型 !== '工具' && 内容类型 !== '连接器') {
      throw new Error('MCP Registry 只能作为法宝或传音市场，请到「法宝 / 连接器」页添加')
    }
    if (内容类型 === '技能') 内容类型 = '插件'
  }
  if (内容类型 === '专家' && 协议 !== '标准 JSON' && 协议 !== 'SkillHub') {
    if (严格) throw new Error('外接客卿市场目前只支持标准 JSON 协议或 SkillHub 专家包')
    内容类型 = '插件'
  }
  const 地址 = 规范地址(String(输入.地址 || ''))
  const 原始请求头 = String(输入.请求头 || '').trim()
  const 原始令牌 = String(输入.令牌 || '').trim()
  // 渲染层只看到占位；编辑其他字段时原样提交占位，这里还原旧密钥。
  const 请求头 = 原始请求头 === 市场密钥占位 ? 旧?.请求头 || '' : 原始请求头
  const 令牌 = 原始令牌 === 市场密钥占位 ? 旧?.令牌 || '' : 原始令牌
  解析请求头(请求头)
  const id =
    'id' in 输入 && 文本(输入.id)
      ? 清洗ID(输入.id, randomUUID())
      : 旧?.id || `market-${randomUUID()}`
  return {
    id,
    名称,
    协议,
    内容类型,
    地址,
    令牌: 令牌.slice(0, 2048),
    请求头: 请求头.slice(0, 4000),
    备注: String(输入.备注 || '').trim().slice(0, 200),
    创建时间: 旧?.创建时间 || ('创建时间' in 输入 ? Number(输入.创建时间) || Date.now() : Date.now())
  }
}

function 解析市场列表(原文: string): 外部市场配置[] {
  const 空 = 文本(原文)
  if (!空) return 默认市场.map((项) => ({ ...项 }))
  let 值: unknown
  try {
    值 = JSON.parse(空)
  } catch {
    return 默认市场.map((项) => ({ ...项 }))
  }
  if (!Array.isArray(值)) return 默认市场.map((项) => ({ ...项 }))
  const 结果: 外部市场配置[] = []
  for (const 项 of 值) {
    if (!项 || typeof 项 !== 'object') continue
    try {
      const 配置 = 规范配置(项 as 外部市场写入, undefined, false)
      if (结果.some((已有) => 已有.id === 配置.id)) 配置.id = `market-${randomUUID()}`
      结果.push(配置)
      if (结果.length >= 最大市场数) break
    } catch {
      // 跳过损坏的单项；其余市场仍可正常使用
    }
  }
  return 结果
}

function 全部市场(): 外部市场配置[] {
  const 配置们 = 解析市场列表(读取设置().外部市场配置)
  let 需回写 = false
  for (const 配置 of 配置们) {
    const 合并 = 合并市场凭据(配置)
    需回写 ||= 合并.需回写
  }
  if (需回写) {
    try {
      保存设置({ 外部市场配置: JSON.stringify(配置们.map(脱敏市场)) })
    } catch {
      // 回写失败不影响本次读取；下次仍会尝试把明文从设置库移走。
    }
  }
  return 配置们
}

/** 返回给界面/其他进程的市场列表只含占位，不暴露已保存的明文凭据。 */
export function 列出外部市场(): 外部市场配置[] {
  return 全部市场().map(显示市场)
}

function 取市场(市场id: string): 外部市场配置 {
  const id = 文本(市场id)
  if (!id) throw new Error('缺少市场标识')
  const 配置 = 全部市场().find((项) => 项.id === id)
  if (!配置) throw new Error('市场不存在；请在标签栏重新添加')
  return 配置
}

export function 保存外部市场(输入: 外部市场写入): 外部市场配置[] {
  const 现有 = 全部市场()
  const 旧 = 现有.find((项) => 项.id === 文本(输入.id))
  if (!旧 && 现有.length >= 最大市场数) throw new Error(`最多接入 ${最大市场数} 个外部市场`)
  const 配置 = 规范配置(输入, 旧)
  // 名称和地址都只在同一内容类型内去重：同一个站点可以分别作为功法、法宝、客卿市场各加一次
  if (现有.some((项) => 项.id !== 配置.id && 项.内容类型 === 配置.内容类型 && 项.名称.toLowerCase() === 配置.名称.toLowerCase())) {
    throw new Error(`当前区已有同名市场「${配置.名称}」`)
  }
  if (
    现有.some(
      (项) =>
        项.id !== 配置.id &&
        项.内容类型 === 配置.内容类型 &&
        项.协议 === 配置.协议 &&
        项.地址.replace(/\/+$/, '').toLowerCase() === 配置.地址.replace(/\/+$/, '').toLowerCase()
    )
  ) {
    throw new Error(`该网址已在当前区添加，无需重复接入`)
  }
  保存市场凭据(配置)
  const 结果 = 旧 ? 现有.map((项) => (项.id === 配置.id ? 配置 : 项)) : [...现有, 配置]
  const 序列化 = JSON.stringify(结果.map(脱敏市场))
  if (序列化.length > 262144) throw new Error('市场配置超过 256KB 上限；请精简请求头或减少市场数量')
  保存设置({ 外部市场配置: 序列化 })
  return 结果.map(显示市场)
}

export function 删除外部市场(id: string): 外部市场配置[] {
  const 市场id = 文本(id)
  const 现有 = 全部市场()
  const 结果 = 现有.filter((项) => 项.id !== 市场id)
  const 删除项 = 现有.find((项) => 项.id === 市场id)
  if (删除项) {
    try {
      删除密钥(市场令牌键(删除项.id))
      删除密钥(市场请求头键(删除项.id))
    } catch {
      // 设置库里的市场已删除；密钥库清理失败不应让用户无法移除市场。
    }
  }
  保存设置({ 外部市场配置: JSON.stringify(结果.map(脱敏市场)) })
  return 结果.map(显示市场)
}

function 请求头(配置: 外部市场配置): Record<string, string> {
  const 结果: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'XiaomDesktop/1.0'
  }
  const 自定义 = 解析请求头(配置.请求头)
  for (const [键, 值] of Object.entries(自定义)) {
    const 已有键 = Object.keys(结果).find((项) => 项.toLowerCase() === 键.toLowerCase())
    if (已有键) delete 结果[已有键]
    结果[键] = 值
  }
  if (配置.令牌 && !Object.keys(结果).some((键) => 键.toLowerCase() === 'authorization')) {
    结果.Authorization = `Bearer ${配置.令牌}`
  }
  return 结果
}

/**
 * 市场请求同样逐跳校验重定向：
 * 用户填写的市场根地址可以指向本机，但远端响应不能把请求带到另一个内网地址。
 */
async function 安全请求(
  地址: string,
  配置: 外部市场配置,
  超时: number,
  初始头: Record<string, string> = 请求头(配置)
): Promise<Response> {
  const 基准 = 配置.地址.replace(/\{(?:query|q|limit)\}/gi, '1')
  let 当前 = 校验外联地址(地址, { 基准, 允许内网: true }).toString()
  let 当前头 = 初始头
  for (let 跳 = 0; 跳 <= 5; 跳 += 1) {
    const 响应 = await fetch(当前, {
      method: 'GET',
      headers: 当前头,
      signal: AbortSignal.timeout(超时),
      redirect: 'manual'
    })
    if (![301, 302, 303, 307, 308].includes(响应.status)) return 响应
    if (跳 >= 5) throw new Error('重定向次数超过 5 次')
    const 位置 = 响应.headers.get('location')
    if (!位置) return 响应
    const 下一 = 校验外联地址(new URL(位置, 当前).toString(), { 基准 }).toString()
    当前头 = 剥离跨域敏感头(当前头, 当前, 下一)
    当前 = 下一
  }
  throw new Error('重定向次数超过 5 次')
}

/**
 * 边读边计数，超过上限立即取消读取。
 * 只检查 content-length 不够：chunked 响应可以没有长度，先整包读进内存再判断会留下内存炸弹。
 */
async function 读取受限(
  响应: Response,
  上限: number,
  超限文案: string,
  进度?: (已读: number, 总长: number) => void
): Promise<Buffer> {
  const 声明长度 = Number(响应.headers.get('content-length') || 0)
  if (Number.isFinite(声明长度) && 声明长度 > 上限) throw new Error(超限文案)
  if (!响应.body) {
    const 缓冲 = Buffer.from(await 响应.arrayBuffer())
    if (缓冲.byteLength > 上限) throw new Error(超限文案)
    return 缓冲
  }
  const 读取器 = 响应.body.getReader()
  const 分块: Uint8Array[] = []
  let 总长 = 0
  try {
    while (true) {
      // 单块等待加停滞检测：连接还在但不再出数据时尽快失败重试，而不是干等总超时
      let 计时: ReturnType<typeof setTimeout> | undefined
      let 块
      try {
        块 = await Promise.race([
          读取器.read(),
          new Promise<never>((_, 拒绝) => {
            计时 = setTimeout(() => 拒绝(new Error('下载停滞')), 下载停滞)
          })
        ])
      } catch (错误) {
        await 读取器.cancel().catch(() => undefined)
        throw 错误 instanceof Error && /停滞/.test(错误.message) ? new Error('下载停滞，已中止本次下载') : 错误
      } finally {
        if (计时) clearTimeout(计时)
      }
      const { done, value } = 块
      if (done) break
      if (!value) continue
      总长 += value.byteLength
      if (总长 > 上限) {
        await 读取器.cancel().catch(() => undefined)
        throw new Error(超限文案)
      }
      分块.push(value)
      进度?.(总长, Number.isFinite(声明长度) && 声明长度 > 0 ? 声明长度 : 0)
    }
  } finally {
    try {
      读取器.releaseLock()
    } catch {
      // 停滞取消后可能仍有挂起读取；此时无需再释放
    }
  }
  return Buffer.concat(分块.map((项) => Buffer.from(项)), 总长)
}

/**
 * 下载技能包：长时限 + 停滞检测 + 一次自动重试。
 * 4xx（除 408/429）与超限、空内容不重试，避免无意义等待。
 */
async function 下载技能包(
  地址: string,
  配置: 外部市场配置,
  场景: string,
  进度?: (已读: number, 总长: number) => void
): Promise<Buffer> {
  let 最后错误 = ''
  for (let 次 = 1; 次 <= 下载尝试; 次 += 1) {
    let 响应: Response
    try {
      响应 = await 安全请求(地址, 配置, 下载超时, 下载请求头(配置, 地址))
    } catch (错误) {
      const 消息 = 错误 instanceof Error ? 错误.message : ''
      最后错误 = /timeout|abort/i.test(消息)
        ? `${场景}请求超时`
        : /内网|重定向/.test(消息)
          ? 消息
          : `${场景}网络不可达`
      if (次 < 下载尝试) await new Promise((完成) => setTimeout(完成, 600))
      continue
    }
    if (!响应.ok) {
      await 响应.body?.cancel().catch(() => undefined)
      const 可重试 = 响应.status === 408 || 响应.status === 429 || 响应.status >= 500
      if (!可重试) throw new Error(`${场景}失败（HTTP ${响应.status}），该条目可能已下架或需要登录`)
      最后错误 = `${场景}失败（HTTP ${响应.status}）`
      if (次 < 下载尝试) await new Promise((完成) => setTimeout(完成, 600))
      continue
    }
    报进度(35, '下载', '正在接收技能包')
    try {
      const 缓冲 = await 读取受限(响应, 最大技能包字节, '技能包超过 10MB 上限', 进度 || 下载进度)
      if (缓冲.byteLength === 0) throw new Error(`${场景}内容为空`)
      return 缓冲
    } catch (错误) {
      const 消息 = 错误 instanceof Error ? 错误.message : ''
      if (/超过 10MB|内容为空/.test(消息)) throw 错误
      最后错误 = /停滞/.test(消息) ? `${场景}进度停滞` : /读|stream|aborted|terminated|ECONN/i.test(消息) ? `${场景}连接中断` : 消息 || `${场景}失败`
      if (次 < 下载尝试) {
        报进度(30, '重试', '下载中断，正在重试')
        await new Promise((完成) => setTimeout(完成, 600))
      }
    }
  }
  throw new Error(`${最后错误 || `${场景}失败`}，请检查网络后重试`)
}

async function 取JSON<T>(地址: string, 配置: 外部市场配置, 超时 = 请求超时): Promise<T> {
  let 响应: Response
  try {
    响应 = await 安全请求(地址, 配置, 超时)
  } catch (错误) {
    const 原因 = 错误 instanceof Error && /timeout|abort/i.test(错误.message) ? '请求超时' : 错误 instanceof Error && /内网|重定向/.test(错误.message) ? 错误.message : '网络不可达'
    throw new Error(`${配置.名称}${原因}，请检查地址、网络或访问令牌`)
  }
  if (!响应.ok) throw new Error(`${配置.名称}返回 HTTP ${响应.status}，请检查地址或访问令牌`)
  const 缓冲 = await 读取受限(响应, 最大响应字节, `${配置.名称}返回内容超过 4MB 上限`)
  try {
    return JSON.parse(缓冲.toString('utf8')) as T
  } catch {
    const 内容 = 缓冲.toString('utf8').trimStart()
    if (内容.startsWith('<')) {
      throw new Error(
        `${配置.名称}返回的是网页而不是 JSON 接口；请填写该站点的接口地址，或改用已支持的站点（SkillHub、AISkillfy、ClawHub、MCP Registry）；静态技能目录页请把协议改为「网页目录」`
      )
    }
    throw new Error(`${配置.名称}返回的内容不是合法 JSON`)
  }
}

function 请求根(配置: 外部市场配置, 路径: string): URL {
  return new URL(路径, `${配置.地址.replace(/\/+$/, '')}/`)
}

/** 下载技能时只在同源请求中携带鉴权，避免把令牌发给第三方下载站 */
function 下载请求头(配置: 外部市场配置, 地址: string): Record<string, string> {
  const 基础: Record<string, string> = { Accept: 'application/zip,text/markdown,text/plain' }
  try {
    const 市场源 = new URL(配置.地址.replace(/\{(?:query|q|limit)\}/gi, '1'))
    const 下载源 = new URL(地址)
    if (市场源.origin !== 下载源.origin) return 基础
  } catch {
    return 基础
  }
  return { ...请求头(配置), ...基础 }
}

function 缓存键(配置: 外部市场配置, 类型: string, 词: string, 筛选: string, 页 = 0): string {
  return `${类型}:${配置.id}:${配置.地址}:${词}:${筛选}:${页}`.toLowerCase()
}

function 技能标识合法(值: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(值)
}

// ---------------------------------------------------------------------------
// ClawHub
// ---------------------------------------------------------------------------

function 取ClawHub技能条目(原始: Record<string, unknown>, 配置: 外部市场配置): 技能市场条目 | null {
  const 原生 = (原始.native || {}) as Record<string, unknown>
  const 原生技能 = (原生.skill || {}) as Record<string, unknown>
  const 作者 = 文本(原始.ownerHandle) || 文本(原生.ownerHandle) || 文本((原始.owner as Record<string, unknown>)?.handle)
  const 标识 = 文本(原始.slug) || 文本(原生技能.slug)
  if (!作者 || !标识) return null
  const 显示名 = 文本(原始.displayName) || 文本(原生技能.displayName) || 标识
  const 简介 =
    文本(原始.summary) || 文本(原生技能.summary) || 文本(原生技能.description) || '（作者未填写简介）'
  const 分类 = 分类组(原始.categories).length ? 分类组(原始.categories) : 分类组(原生技能.categories)
  const 标签 = 字符串组(原始.topics).length ? 字符串组(原始.topics) : 字符串组(原生技能.topics)
  const 统计 = (原始.stats || 原生技能.stats || {}) as Record<string, unknown>
  const 版本对象 = (原始.latestVersion || {}) as Record<string, unknown>
  const 版本标签 = (原始.tags || 原生技能.tags || {}) as Record<string, unknown>
  const 版本 =
    文本(版本对象.version) ||
    (/^\d/.test(文本(原始.version)) ? 文本(原始.version) : '') ||
    (typeof 版本标签.latest === 'string' && /^\d/.test(版本标签.latest) ? 版本标签.latest : '') ||
    '最新'
  const 规范地址 = 文本(原始.canonicalUrl) || `/${作者}/skills/${标识}`
  const 头像 =
    文本((原始.owner as Record<string, unknown>)?.image) || 文本((原生.owner as Record<string, unknown>)?.image)
  const 主页 =
    规范地址.startsWith('http://') || 规范地址.startsWith('https://')
      ? 规范地址
      : `${配置.地址.replace(/\/+$/, '')}${规范地址.startsWith('/') ? 规范地址 : `/${规范地址}`}`
  return {
    id: `${作者}/${标识}`,
    名称: 显示名,
    简介,
    作者,
    作者头像: 头像 || undefined,
    分类,
    标签,
    下载量: 数字(原始.downloads ?? 统计.downloads),
    星标: 数字(统计.stars ?? 统计.starsCount),
    热度: 热度对象(热度值(原始.downloads, 统计.downloads), 热度值(统计.stars, 统计.starsCount)),
    版本,
    来源: 'ClawHub',
    来源地址: 主页,
    市场id: 配置.id,
    市场名称: 配置.名称,
    图标: 市场图标(原始, 主页)
  }
}

async function 搜索ClawHub(配置: 外部市场配置, 关键词: string, 分类?: string): Promise<技能市场结果> {
  const 词 = String(关键词 || '').trim().slice(0, 80)
  const 类 = String(分类 || '').trim().toLowerCase()
  const 键 = 缓存键(配置, '技能', 词, 类)
  const 已缓存 = 读缓存<技能市场结果>(键)
  if (已缓存) return 已缓存

  let 原始列表: Record<string, unknown>[] = []
  if (词) {
    const 地址 = 请求根(配置, 'api/v1/search')
    地址.searchParams.set('q', 词)
    地址.searchParams.set('limit', String(结果上限))
    const 结果 = await 取JSON<{ results?: unknown[] }>(地址.toString(), 配置)
    原始列表 = Array.isArray(结果.results) ? (结果.results as Record<string, unknown>[]) : []
  } else {
    const 地址 = 请求根(配置, 'api/v1/skills')
    地址.searchParams.set('limit', String(结果上限))
    地址.searchParams.set('sort', 'downloads')
    if (类) 地址.searchParams.set('category', 类)
    const 结果 = await 取JSON<{ items?: unknown[] }>(地址.toString(), 配置)
    原始列表 = Array.isArray(结果.items) ? (结果.items as Record<string, unknown>[]) : []
  }

  const 条目: 技能市场条目[] = []
  const 已用 = new Set<string>()
  for (const 原始 of 原始列表) {
    const 项 = 取ClawHub技能条目(原始, 配置)
    if (!项 || 已用.has(项.id)) continue
    if (类 && !项.分类.some((值) => 值.toLowerCase() === 类)) continue
    已用.add(项.id)
    条目.push(项)
  }

  const 结果: 技能市场结果 = {
    条目,
    总数: 条目.length,
    说明: 词 ? `${配置.名称} 中与「${词}」相关的技能` : `${配置.名称} 热门技能`
  }
  写缓存(键, 结果)
  return 结果
}

async function 安装ClawHub技能(配置: 外部市场配置, 条目id: string, 展示?: 安装展示): Promise<技能信息> {
  const 段 = 条目id.split('/').filter(Boolean)
  if (段.length < 2) throw new Error('技能来源标识不合法')
  const 作者值 = 段[0]
  const 标识值 = 段[1]
  if (!技能标识合法(作者值) || !技能标识合法(标识值)) throw new Error('技能来源标识不合法')

  const 已有 = 列出技能().find((项) => 项.file.toLowerCase() === `${标识值}.md`.toLowerCase())
  if (已有) throw new Error(`「${已有.name}」已在技能库中；请先卸载或删除后再安装`)

  const 地址 = 请求根(配置, 'api/v1/download')
  地址.searchParams.set('slug', 标识值)
  地址.searchParams.set('owner', 作者值)
  报进度(8, '准备', '正在准备下载')
  const 缓冲 = await 下载技能包(地址.toString(), 配置, '下载技能')
  if (缓冲[0] !== 0x50 || 缓冲[1] !== 0x4b) throw new Error('下载内容不是 zip 技能包')

  const 同意 = await 请求市场确认({
    title: `安装市场技能「${标识值}」`,
    detail: `来源：${配置.名称} · ${作者值}/${标识值}\n技能包 ${Math.round(缓冲.length / 1024)} KB，安装后写入本机技能库。\n\n该技能包没有发布者签名可供校验，内容可能包含脚本。`,
    risk: '第三方技能未经签名校验；技能脚本可在本机执行。只在确认来源可信时安装。',
    kind: 'other',
    会话id: '市场安装',
    类别: `市场技能:${作者值}/${标识值}`
  })
  if (!同意) throw new Error('已取消安装：本次未获批准')

  报进度(88, '解压', '正在解开技能包')
  const 详情 = await 导入技能压缩包(`${标识值}.zip`, 缓冲, { 来源: '市场' })
  报进度(94, '写入', '正在写入本机技能库')
  return 完成技能安装(详情, 展示)
}

// ---------------------------------------------------------------------------
// MCP Registry
// ---------------------------------------------------------------------------

interface 插件候选 {
  条目: 插件市场条目
  排序: number
}

function 参数值组(值: unknown): string[] {
  if (!Array.isArray(值)) return []
  const 结果: string[] = []
  for (const 项 of 值) {
    if (!项 || typeof 项 !== 'object') continue
    const 值文本 = 文本((项 as Record<string, unknown>).value)
    if (值文本) 结果.push(值文本)
  }
  return 结果
}

function 包类型说明(类型: string): string {
  if (类型 === 'npm') return 'Node 包'
  if (类型 === 'pypi') return 'Python 包'
  if (类型 === 'oci') return 'Docker 镜像'
  if (类型 === 'nuget') return '.NET 包'
  return 类型 || '未知'
}

function 生成MCP插件条目(
  原始: Record<string, unknown>,
  序号: number,
  已用名称: Set<string>,
  配置: 外部市场配置
): 插件候选 | null {
  const 元 = (原始._meta || {}) as Record<string, unknown>
  const 官方 = (元['io.modelcontextprotocol.registry/official'] || {}) as Record<string, unknown>
  if (官方.isLatest === false) return null
  if (文本(官方.status) && 文本(官方.status) !== 'active') return null

  const 服务 = (原始.server || {}) as Record<string, unknown>
  const 注册名 = 文本(服务.name)
  if (!注册名) return null

  const 远程组 = Array.isArray(服务.remotes) ? (服务.remotes as Record<string, unknown>[]) : []
  const 包组 = Array.isArray(服务.packages) ? (服务.packages as Record<string, unknown>[]) : []

  let 名称 = 清洗名称(服务.title || 注册名.split('/').pop(), 'MCP 插件')
  const 基础名称 = 名称
  let 后缀 = 2
  while (已用名称.has(名称.toLowerCase())) {
    名称 = 清洗名称(`${基础名称.slice(0, 36)} ${后缀}`, 基础名称)
    后缀 += 1
  }
  已用名称.add(名称.toLowerCase())

  const 简介 = 文本(服务.description) || '（作者未填写简介）'
  const 版本 = 文本(服务.version) || '最新'
  const 仓库 = 文本((服务.repository as Record<string, unknown>)?.url)
  const 官网 = 文本(服务.websiteUrl)
  const 根 = 配置.地址.replace(/\/+$/, '')
  const 来源页面 =
    仓库 ||
    官网 ||
    `${根}/v0.1/servers/${encodeURIComponent(注册名)}/versions/${encodeURIComponent(版本)}`

  let 传输: 'stdio' | 'http' = 'stdio'
  let 包类型 = '未知'
  let 插件配置: 外部插件配置 | null = null
  let 可添加 = true
  let 不可添加原因 = ''
  let 环境变量: string[] = []

  const 可用远程 = 远程组.find((项) => ['streamable-http', 'sse', 'http'].includes(文本(项.type).toLowerCase()) && 文本(项.url))
  const 远程头: Record<string, string> = {}
  if (可用远程 && Array.isArray(可用远程.headers)) {
    for (const 项 of 可用远程.headers as Record<string, unknown>[]) {
      const 名 = 文本(项.name)
      if (名) 远程头[名] = 文本(项.value)
    }
  }
  if (可用远程) {
    传输 = 'http'
    包类型 = 'remote'
    插件配置 = {
      名称,
      传输: 'http',
      命令: '',
      参数: [],
      地址: 文本(可用远程.url),
      环境变量: {},
      请求头: Object.keys(远程头).length > 0 ? 远程头 : undefined,
      启用: false
    }
  }

  if (!插件配置 && 包组.length > 0) {
    可添加 = true
    不可添加原因 = ''
    传输 = 'stdio'
    const 包 = 包组[0]
    const 类型 = 文本(包.registryType).toLowerCase()
    const 标识 = 文本(包.identifier)
    const 包传输 = (包.transport || {}) as Record<string, unknown>
    const 包传输类型 = 文本(包传输.type)
    const 包地址 = 文本(包传输.url)
    包类型 = 类型 || '未知'

    if (类型 === 'npm' && 标识) {
      const 运行参数 = 参数值组(包.runtimeArguments)
      const 包参数 = 参数值组(包.packageArguments)
      const 参数 = 运行参数.length ? [...运行参数] : ['-y']
      参数.push(标识, ...包参数)
      插件配置 = { 名称, 传输: 'stdio', 命令: 'npx', 参数, 地址: '', 环境变量: {}, 启用: false }
    } else if (类型 === 'pypi' && 标识) {
      插件配置 = {
        名称,
        传输: 'stdio',
        命令: 'uvx',
        参数: [标识, ...参数值组(包.packageArguments)],
        地址: '',
        环境变量: {},
        启用: false
      }
    } else if (类型 === 'oci' && 标识) {
      const 运行参数 = 参数值组(包.runtimeArguments)
      const 参数 = 运行参数.length ? [...运行参数] : ['run', '--rm', '-i']
      if (!参数.includes('-i')) 参数.push('-i')
      参数.push(标识, ...参数值组(包.packageArguments))
      插件配置 = { 名称, 传输: 'stdio', 命令: 'docker', 参数, 地址: '', 环境变量: {}, 启用: false }
    } else if (类型 === 'nuget' && 标识) {
      插件配置 = {
        名称,
        传输: 'stdio',
        命令: 'dnx',
        参数: [标识, ...参数值组(包.packageArguments)],
        地址: '',
        环境变量: {},
        启用: false
      }
    } else if (['streamable-http', 'sse', 'http'].includes(包传输类型) && 包地址) {
      传输 = 'http'
      插件配置 = { 名称, 传输: 'http', 命令: '', 参数: [], 地址: 包地址, 环境变量: {}, 启用: false }
    } else {
      可添加 = false
      不可添加原因 = `暂不支持 ${包类型说明(类型)}，请查看来源仓库手动配置`
    }

    if (插件配置) {
      const 环境组 = Array.isArray(包.environmentVariables)
        ? (包.environmentVariables as Record<string, unknown>[])
        : []
      环境变量 = 环境组.map((项) => 文本(项.name)).filter(Boolean)
      const 初始环境: Record<string, string> = {}
      for (const 名 of 环境变量) 初始环境[名] = ''
      插件配置.环境变量 = 初始环境
    }
  }

  if (!插件配置 && !可用远程) {
    const 其它远程 = 远程组.find((项) => 文本(项.url))
    if (其它远程) {
      传输 = 'http'
      包类型 = 'remote'
      插件配置 = {
        名称,
        传输: 'http',
        命令: '',
        参数: [],
        地址: 文本(其它远程.url),
        环境变量: {},
        启用: false
      }
      可添加 = false
      不可添加原因 = `该服务使用 ${文本(其它远程.type) || '非标准'} 传输，当前外部插件通道仅支持 streamable HTTP`
    }
  }

  if (!插件配置 && !不可添加原因) {
    可添加 = false
    不可添加原因 = '该条目没有可用的远程地址或受支持的安装包'
  }

  if (插件配置 && 传输 === 'http') {
    // 请求头已写入插件配置，不再拦截
  }

  const 条目: 插件市场条目 = {
    id: `${注册名}@${版本}`,
    名称,
    简介,
    作者: 注册名.split('/')[0] || 'MCP Registry',
    版本,
    包类型,
    传输,
    仓库: 仓库 || undefined,
    官网: 官网 || undefined,
    来源: 配置.名称,
    来源地址: 来源页面,
    市场id: 配置.id,
    市场名称: 配置.名称,
    图标: 市场图标(服务, 官网 || 配置.地址),
    内容类型: 配置.内容类型,
    配置:
      插件配置 || {
        名称,
        传输: 'stdio',
        命令: '',
        参数: [],
        地址: '',
        环境变量: {},
        启用: false
      },
    可添加,
    不可添加原因: 不可添加原因 || undefined,
    环境变量
  }
  return { 条目, 排序: 序号 }
}

async function 搜索MCPRegistry(配置: 外部市场配置, 关键词: string, 筛选?: string): Promise<插件市场结果> {
  const 词 = String(关键词 || '').trim().slice(0, 80)
  const 筛 = String(筛选 || '全部').trim()
  const 键 = 缓存键(配置, '插件', 词, 筛)
  const 已缓存 = 读缓存<插件市场结果>(键)
  if (已缓存) return 已缓存

  const 多页 = !词 && 筛 !== '全部'
  const 原始列表: Record<string, unknown>[] = []
  let 游标 = ''
  const 页数 = 多页 ? 2 : 1
  for (let 页 = 0; 页 < 页数; 页 += 1) {
    const 地址 = 请求根(配置, 'v0.1/servers')
    if (词) 地址.searchParams.set('search', 词)
    地址.searchParams.set('limit', String(多页 ? 100 : 结果上限))
    if (游标) 地址.searchParams.set('cursor', 游标)
    const 结果 = await 取JSON<{ servers?: unknown[]; metadata?: { nextCursor?: unknown } }>(
      地址.toString(),
      配置
    )
    const 本页 = Array.isArray(结果.servers) ? (结果.servers as Record<string, unknown>[]) : []
    原始列表.push(...本页)
    游标 = 文本(结果.metadata?.nextCursor)
    if (!游标) break
  }

  const 已用名称 = new Set<string>()
  const 已用ID = new Set<string>()
  const 候选: 插件候选[] = []
  for (let 序 = 0; 序 < 原始列表.length; 序 += 1) {
    const 项 = 生成MCP插件条目(原始列表[序], 序, 已用名称, 配置)
    if (!项 || 已用ID.has(项.条目.id)) continue
    已用ID.add(项.条目.id)
    候选.push(项)
  }

  const 筛选后 = 候选
    .filter(({ 条目 }) => {
      if (筛 === '远程') return 条目.传输 === 'http'
      if (筛 === 'npm') return 条目.包类型 === 'npm'
      if (筛 === 'Python') return 条目.包类型 === 'pypi'
      if (筛 === 'Docker') return 条目.包类型 === 'oci'
      if (筛 === '可添加') return 条目.可添加
      return true
    })
    .sort((甲, 乙) => 甲.排序 - 乙.排序)
    .map(({ 条目 }) => 条目)

  const 市场结果: 插件市场结果 = {
    条目: 筛选后,
    总数: 筛选后.length,
    说明: 词 ? `${配置.名称} 中与「${词}」相关的插件` : `${配置.名称} 最新插件`
  }
  写缓存(键, 市场结果)
  return 市场结果
}

// ---------------------------------------------------------------------------
// SkillHub
// ---------------------------------------------------------------------------

interface SkillHub原始 {
  namespace?: Record<string, unknown>
  publisher?: Record<string, unknown>
  subCategories?: unknown
  tags?: unknown
  labels?: unknown
}

function 取SkillHub条目(原始: Record<string, unknown>, 配置: 外部市场配置): 技能市场条目 | null {
  const 命名空间 = (原始.namespace || {}) as Record<string, unknown>
  const 发布者 = (原始.publisher || {}) as Record<string, unknown>
  const 标识 = 文本(原始.slug)
  const 作者标识 = 文本(命名空间.handle) || 文本(原始.ownerName)
  if (!标识 || !作者标识) return null
  const 名称 = 清洗名称(原始.name, 标识)
  const 简介 = 文本(原始.description_zh) || 文本(原始.description) || '（作者未填写简介）'
  const 分类 = Array.isArray(原始.subCategories)
    ? (原始.subCategories as Record<string, unknown>[])
        .map((项) => 文本(项?.name) || 文本(项?.key))
        .filter(Boolean)
    : []
  if (!分类.length) {
    const 类 = 文本(原始.category)
    if (类) 分类.push(类)
  }
  const 标签 = 字符串组(原始.tags)
  for (const 键 of Object.keys((原始.labels || {}) as Record<string, unknown>)) {
    if (键 && !标签.includes(键)) 标签.push(键)
  }
  const 主页 = 文本(原始.homepage) || `https://skillhub.cn/skills/${encodeURIComponent(标识)}`
  return {
    id: `${作者标识}/${标识}`,
    名称,
    简介,
    作者: 文本(发布者.name) || 文本(命名空间.displayName) || 作者标识,
    作者头像: 文本(发布者.logoUrl) || undefined,
    分类: [...new Set(分类)].slice(0, 24),
    标签: [...new Set(标签)].slice(0, 8),
    下载量: 数字(原始.downloads),
    星标: 数字(原始.stars),
    热度: 热度对象(热度值(原始.downloads), 热度值(原始.stars)),
    版本: 文本(原始.version) || '最新',
    来源: 'SkillHub',
    来源地址: 主页,
    市场id: 配置.id,
    市场名称: 配置.名称,
    图标: 文本(原始.iconUrl) || 市场图标(原始, 主页)
  }
}

function SkillHub排序参数(排序?: 技能市场排序): { sortBy: string; order: string } {
  if (排序 === '下载量') return { sortBy: 'downloads', order: 'desc' }
  if (排序 === '最新') return { sortBy: 'updatedAt', order: 'desc' }
  if (排序 === '收藏') return { sortBy: 'stars', order: 'desc' }
  return { sortBy: 'score', order: 'desc' }
}

async function 搜索SkillHub(
  配置: 外部市场配置,
  关键词: string,
  分类: string,
  选项?: 技能市场查询
): Promise<技能市场结果> {
  const 词 = 关键词.trim().slice(0, 80)
  const 类 = 分类.trim()
  const 页 = Math.max(1, Math.trunc(Number(选项?.页码) || 1))
  const 排序 = 选项?.排序 || '综合'
  const 键 = 缓存键(配置, '技能', 词, 类, 页) + `:${排序}`
  const 已缓存 = 读缓存<技能市场结果>(键)
  if (已缓存) return 已缓存

  const 地址 = 请求根(配置, 'api/skills')
  地址.searchParams.set('page', String(页))
  地址.searchParams.set('pageSize', String(SkillHub每页))
  const 排序参数 = SkillHub排序参数(排序)
  地址.searchParams.set('sortBy', 排序参数.sortBy)
  地址.searchParams.set('order', 排序参数.order)
  if (词) 地址.searchParams.set('keyword', 词)

  const 结果 = await 取JSON<{
    code?: number
    message?: string
    data?: { skills?: unknown[]; total?: unknown }
  }>(地址.toString(), 配置)
  if (Number(结果.code) !== 0) throw new Error(结果.message || `${配置.名称}返回错误`)
  const 原始列表 = Array.isArray(结果.data?.skills) ? (结果.data.skills as Record<string, unknown>[]) : []
  const 总数 = Math.max(原始列表.length, 数字(结果.data?.total))
  const 条目: 技能市场条目[] = []
  const 已用 = new Set<string>()
  for (const 原始 of 原始列表) {
    const 项 = 取SkillHub条目(原始, 配置)
    if (!项 || 已用.has(项.id)) continue
    已用.add(项.id)
    条目.push(项)
  }
  const 筛选后 = 类 ? 条目.filter((项) => 项.分类.some((值) => 值.toLowerCase() === 类.toLowerCase())) : 条目
  const 回: 技能市场结果 = {
    条目: 筛选后,
    总数,
    说明: `${配置.名称} 全站市场 · 第 ${页} 页${词 ? ` · 搜索「${词}」` : ''}`,
    页码: 页,
    每页: SkillHub每页,
    下页: 页 * SkillHub每页 < 总数 ? 页 + 1 : null
  }
  写缓存(键, 回)
  return 回
}

async function 安装SkillHub技能(配置: 外部市场配置, 条目id: string, 展示?: 安装展示): Promise<技能信息> {
  const 分隔 = 条目id.indexOf('/')
  if (分隔 <= 0 || 分隔 >= 条目id.length - 1) throw new Error('SkillHub 条目标识不合法')
  const 作者 = 条目id.slice(0, 分隔)
  const 标识 = 条目id.slice(分隔 + 1)
  if (!技能标识合法(作者) || !技能标识合法(标识)) throw new Error('SkillHub 条目标识不合法')

  const 地址 = 请求根(配置, 'api/v1/download')
  地址.searchParams.set('slug', 标识)
  地址.searchParams.set('namespace', 作者)
  地址.searchParams.set('source', 'dsh')

  报进度(8, '准备', '正在准备下载')
  const 缓冲 = await 下载技能包(地址.toString(), 配置, '下载 SkillHub 技能')
  const 同意 = await 请求市场确认({
    title: `安装市场技能「${标识}」`,
    detail: `来源：${配置.名称} · ${作者}/${标识}\n技能包 ${Math.round(缓冲.length / 1024)} KB，安装后写入本机技能库。\n\n该技能包没有发布者签名可供校验，内容可能包含脚本。`,
    risk: '第三方技能未经签名校验；技能脚本可在本机执行。只在确认来源可信时安装。',
    kind: 'other',
    会话id: '市场安装',
    类别: `市场技能:${作者}/${标识}`
  })
  if (!同意) throw new Error('已取消安装：本次未获批准')
  if (缓冲[0] === 0x50 && 缓冲[1] === 0x4b) {
    报进度(88, '解压', '正在解开技能包')
    const 详情 = await 导入技能压缩包(`${清洗ID(标识, 'skillhub-skill')}.zip`, 缓冲, { 来源: '市场' })
    报进度(94, '写入', '正在写入本机技能库')
    return 完成技能安装(详情, 展示)
  }
  const 详情 = 导入技能原文(缓冲.toString('utf8'), `${清洗ID(标识, 'skillhub-skill')}.md`, undefined, undefined, { 来源: '市场' })
  报进度(94, '写入', '正在写入本机技能库')
  return 完成技能安装(详情, 展示)
}

/** AISkillfy（aiskillfy.com）：站点是 SPA，实际目录与下载都在 api.aiskillfy.com。 */
function 取AISkillfy条目(原始: Record<string, unknown>, 配置: 外部市场配置): 技能市场条目 | null {
  const 标识 = 文本(原始.id)
  if (!标识) return null
  const slug = 文本(原始.slug)
  const 作者 = (原始.author ?? {}) as Record<string, unknown>
  const 分类 = (原始.category ?? {}) as Record<string, unknown>
  const 主页 = `https://www.aiskillfy.com/skill/${encodeURIComponent(标识)}`
  return {
    id: 标识,
    名称: 清洗名称(原始.name, slug || 标识),
    简介: 文本(原始.description) || 文本(原始.detailDescription) || '（作者未填写简介）',
    作者: 文本(作者.username) || 'AISkillfy',
    作者头像: 文本(作者.avatar) || undefined,
    分类: [文本(分类.name)].filter(Boolean),
    标签: 字符串组(原始.tags),
    下载量: 数字(原始.downloads) || 数字(原始.usageCount),
    星标: 数字(原始.ratingCount),
    热度: 热度对象(热度值(原始.downloads, 原始.usageCount), 热度值(原始.ratingCount)),
    版本: 文本(原始.version) || '最新',
    来源: 'AISkillfy',
    来源地址: 主页,
    市场id: 配置.id,
    市场名称: 配置.名称,
    图标: 文本(原始.logoUrl) || 市场图标(原始, 主页)
  }
}

async function 搜索AISkillfy(配置: 外部市场配置, 关键词: string, 页码?: number): Promise<技能市场结果> {
  const 词 = 关键词.trim().slice(0, 80)
  const 页 = Math.max(1, Math.trunc(Number(页码) || 1))
  const 键 = 缓存键(配置, '技能', 词, '', 页)
  const 已缓存 = 读缓存<技能市场结果>(键)
  if (已缓存) return 已缓存

  const 地址 = new URL(`${配置.地址.replace(/\/+$/, '')}/skills`)
  地址.searchParams.set('page', String(页))
  地址.searchParams.set('limit', String(结果上限))
  if (词) 地址.searchParams.set('search', 词)
  const 结果 = await 取JSON<{
    code?: number
    message?: string
    data?: { list?: unknown[]; total?: unknown; totalPages?: unknown }
  }>(地址.toString(), 配置)
  const 码 = Number(结果.code)
  if (码 !== 0 && 码 !== 200) throw new Error(结果.message || `${配置.名称}返回错误`)
  const 原始列表 = Array.isArray(结果.data?.list) ? (结果.data.list as Record<string, unknown>[]) : []
  const 总数 = Math.max(原始列表.length, 数字(结果.data?.total))
  const 总页 = Math.max(0, Math.trunc(Number(结果.data?.totalPages) || 0))
  const 条目: 技能市场条目[] = []
  const 已用 = new Set<string>()
  for (const 原始 of 原始列表) {
    const 项 = 取AISkillfy条目(原始, 配置)
    if (!项 || 已用.has(项.id)) continue
    已用.add(项.id)
    条目.push(项)
  }
  const 回: 技能市场结果 = {
    条目,
    总数,
    说明: `${配置.名称} 全站市场 · 第 ${页} 页${词 ? ` · 搜索「${词}」` : ''}`,
    页码: 页,
    每页: 结果上限,
    下页: 总页 ? (页 < 总页 ? 页 + 1 : null) : (页 * 结果上限 < 总数 ? 页 + 1 : null)
  }
  写缓存(键, 回)
  return 回
}

async function 安装AISkillfy技能(配置: 外部市场配置, 条目id: string, 展示?: 安装展示): Promise<技能信息> {
  if (!/^[a-zA-Z0-9._-]+$/.test(条目id)) throw new Error('AISkillfy 条目标识不合法')
  const 地址 = `${配置.地址.replace(/\/+$/, '')}/skills/${encodeURIComponent(条目id)}/download`
  报进度(8, '准备', '正在准备下载')
  const 缓冲 = await 下载技能包(地址, 配置, '下载 AISkillfy 技能')
  const 同意 = await 请求市场确认({
    title: `安装市场技能「${条目id}」`,
    detail: `来源：${配置.名称} · ${条目id}\n技能包 ${Math.round(缓冲.length / 1024)} KB，安装后写入本机技能库。\n\n该技能包没有发布者签名可供校验，内容可能包含脚本。`,
    risk: '第三方技能未经签名校验；技能脚本可在本机执行。只在确认来源可信时安装。',
    kind: 'other',
    会话id: '市场安装',
    类别: `市场技能:${条目id}`
  })
  if (!同意) throw new Error('已取消安装：本次未获批准')
  if (缓冲[0] === 0x50 && 缓冲[1] === 0x4b) {
    报进度(88, '解压', '正在解开技能包')
    const 详情 = await 导入技能压缩包(`${清洗ID(条目id, 'aiskillfy-skill')}.zip`, 缓冲, { 来源: '市场' })
    报进度(94, '写入', '正在写入本机技能库')
    return 完成技能安装(详情, 展示)
  }
  if (缓冲[0] === 0x7b) throw new Error('AISkillfy 未返回技能包，请稍后重试')
  const 详情 = 导入技能原文(缓冲.toString('utf8'), `${清洗ID(条目id, 'aiskillfy-skill')}.md`, undefined, undefined, { 来源: '市场' })
  报进度(94, '写入', '正在写入本机技能库')
  return 完成技能安装(详情, 展示)
}

// ---------------------------------------------------------------------------
// 网页目录：openclaw-easy 这类静态技能卡页面
// ---------------------------------------------------------------------------

/** 单页技能卡数量上限；正常目录页 30~150 条，留出富余防止异常页面撑爆内存 */
const 网页目录最大条目 = 600
const 网页目录每页 = 结果上限

interface 网页目录条目 {
  slug: string
  名称: string
  简介: string
  版本: string
  下载量?: number
  星标?: number
  主页: string
  下载地址?: string
}

function 码点(值: number, 兜底: string): string {
  try {
    return Number.isFinite(值) && 值 > 0 && 值 <= 0x10ffff ? String.fromCodePoint(值) : 兜底
  } catch {
    return 兜底
  }
}

function 反转义(原文: string): string {
  return 原文
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (原: string, 码: string) => 码点(parseInt(码, 16), 原))
    .replace(/&#(\d+);/g, (原: string, 码: string) => 码点(Number(码), 原))
    .replace(/&amp;/gi, '&')
}

function 去标签(片段: string): string {
  return 反转义(片段.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

/** 卡片上的「495.5K」「4K」「1.2万」统一换算成数字；认不出时返回 undefined，界面就不显示该热度 */
function 网页数量(原文: string): number | undefined {
  const 匹配 = /(\d+(?:\.\d+)?)\s*([kKmM万]?)/.exec(原文.replace(/[,，]/g, ''))
  if (!匹配) return undefined
  const 数 = Number(匹配[1])
  if (!Number.isFinite(数)) return undefined
  const 单位 = 匹配[2].toLowerCase()
  if (单位 === 'k') return Math.round(数 * 1000)
  if (单位 === 'm') return Math.round(数 * 1_000_000)
  if (单位 === '万') return Math.round(数 * 10_000)
  return Math.round(数)
}

function 取属性(标签: string, 名: string): string {
  const 双引号 = new RegExp(`${名}\\s*=\\s*"([^"]*)"`, 'i').exec(标签)
  if (双引号) return 反转义(双引号[1])
  const 单引号 = new RegExp(`${名}\\s*=\\s*'([^']*)'`, 'i').exec(标签)
  return 单引号 ? 反转义(单引号[1]) : ''
}

function 绝对地址(候选: string, 基地址: string): string {
  try {
    return new URL(候选, 基地址).toString()
  } catch {
    return ''
  }
}

function 主机名(地址: string): string {
  try {
    return new URL(地址).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** 目录标识：允许字母数字与中文，排除路径分隔符等会破坏缓存与文件名安全性的字符 */
function 网页标识合法(值: string): boolean {
  return /^[^<>"'/\\?#&\s]{1,120}$/.test(值)
}

/** 从详情页或列表页地址里取最后一段作为标识（去掉 .html） */
function 末段标识(地址: string): string {
  try {
    const 段 = new URL(地址).pathname.split('/').filter(Boolean).pop() || ''
    return decodeURIComponent(段).replace(/\.html?$/i, '')
  } catch {
    return ''
  }
}

interface 网页锚点 {
  地址: string
  属性: string
  文本: string
}

function 取锚点(内文: string): 网页锚点[] {
  const 结果: 网页锚点[] = []
  const 模式 = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi
  let 匹配: RegExpExecArray | null
  while ((匹配 = 模式.exec(内文)) && 结果.length < 2000) {
    const 地址 = 取属性(匹配[1] || '', 'href')
    if (地址) 结果.push({ 地址, 属性: 匹配[1] || '', 文本: 去标签(匹配[2] || '') })
    if (模式.lastIndex === 匹配.index) 模式.lastIndex += 1
  }
  return 结果
}

/** 解析一张技能卡；缺名称、缺标识的卡片直接跳过，避免把导航卡当成技能 */
function 解析技能卡(块: string, 基地址: string): 网页目录条目 | null {
  const 标签末 = 块.indexOf('>')
  if (标签末 < 0) return null
  const 属性 = 块.slice(0, 标签末)
  const 内文 = 块.slice(标签末 + 1)
  const 种类 = 取属性(属性, 'data-kind')
  if (种类 && 种类 !== 'skills') return null

  const 锚们 = 取锚点(内文)
  const 标题段 = /class\s*=\s*["'][^"']*title[^"']*["'][^>]*>([\s\S]*?)(?:<\/h[1-6]>|<\/p>)/i.exec(内文)
  const 标题链接 = 标题段 ? 取锚点(标题段[1])[0] : undefined
  const 主页 = 标题链接 ? 绝对地址(标题链接.地址, 基地址) : ''
  const 名称 = (标题链接?.文本 || '').trim()

  let slug = 取属性(属性, 'data-slug') || 末段标识(主页)
  if (!网页标识合法(slug)) return null

  const 版本段 = /class\s*=\s*["'][^"']*badge[^"']*["'][^>]*>([\s\S]*?)<\//i.exec(内文)
  const 版本 = 去标签(版本段?.[1] || '').replace(/^v(?:ersion)?\s*/i, '').slice(0, 24)
  const 简介段 = /class\s*=\s*["'][^"']*summary[^"']*["'][^>]*>([\s\S]*?)<\/p>/i.exec(内文)
  const 简介 = 去标签(简介段?.[1] || '').slice(0, 500)

  const 下载段 =
    /title\s*=\s*["']Downloads["'][^>]*>([\s\S]*?)<\/span>/i.exec(内文) || /[⬇↓]\s*([0-9.,]+\s*[kKmM万]?)/.exec(内文)
  const 星标段 =
    /title\s*=\s*["']Stars["'][^>]*>([\s\S]*?)<\/span>/i.exec(内文) || /[★⭐]\s*([0-9.,]+\s*[kKmM万]?)/.exec(内文)

  const 压缩锚 =
    锚们.find((项) => /\.zip(?:[?#]|$)|format=zip/i.test(项.地址)) || 锚们.find((项) => /download/i.test(项.属性))
  const 下载地址 = 压缩锚 ? 绝对地址(压缩锚.地址, 基地址) : ''
  // 首页常混有博客卡、功能卡：没有下载链接也不指向 skills 路径的卡片不是技能
  const 是技能卡 =
    种类 === 'skills' ||
    Boolean(下载地址) ||
    锚们.some((项) => /\/skills?\/|skills?\.html/i.test(项.地址))
  if (!是技能卡) return null

  return {
    slug,
    名称: 名称 || slug,
    简介,
    版本: 版本 || '最新',
    下载量: 下载段 ? 网页数量(下载段[1] || '') : undefined,
    星标: 星标段 ? 网页数量(星标段[1] || '') : undefined,
    主页,
    下载地址: 下载地址 && 是HTTP地址(下载地址) ? 下载地址 : undefined
  }
}

function 解析网页卡片(页面: string, 基地址: string): 网页目录条目[] {
  const 结果: 网页目录条目[] = []
  const 已用 = new Set<string>()
  for (const 段 of 页面.split(/<article\b/i).slice(1)) {
    if (结果.length >= 网页目录最大条目) break
    const 结束 = 段.search(/<\/article>/i)
    if (结束 < 0) continue
    const 条目 = 解析技能卡(段.slice(0, 结束), 基地址)
    if (!条目 || 已用.has(条目.slug)) continue
    已用.add(条目.slug)
    结果.push(条目)
  }
  return 结果
}

/** 有些镜像站只输出 JSON-LD 的 ItemList；没有技能卡时用它兜底，下载地址在安装时去详情页取 */
function 解析网页结构化数据(页面: string, 基地址: string): 网页目录条目[] {
  const 结果: 网页目录条目[] = []
  const 已用 = new Set<string>()
  for (const 段 of 页面.split(/<script\b[^>]*application\/ld\+json[^>]*>/i).slice(1)) {
    const 结束 = 段.search(/<\/script>/i)
    if (结束 < 0) continue
    let 值: unknown
    try {
      值 = JSON.parse(段.slice(0, 结束).trim())
    } catch {
      continue
    }
    for (const 块 of Array.isArray(值) ? 值 : [值]) {
      if (!块 || typeof 块 !== 'object') continue
      const 记录 = 块 as Record<string, unknown>
      if (文本(记录['@type']) !== 'ItemList') continue
      const 元素们 = Array.isArray(记录.itemListElement) ? 记录.itemListElement : []
      for (const 元素 of 元素们) {
        if (结果.length >= 网页目录最大条目) break
        if (!元素 || typeof 元素 !== 'object') continue
        const 外层 = 元素 as Record<string, unknown>
        const 项 =
          外层.item && typeof 外层.item === 'object' ? (外层.item as Record<string, unknown>) : 外层
        const 主页 = 绝对地址(文本(项.url) || 文本(项['@id']), 基地址)
        const slug = 末段标识(主页)
        if (!网页标识合法(slug) || 已用.has(slug)) continue
        // 首页也会有「支持的渠道 / 模型」这类 ItemList：只收地址落在 skills 路径下的条目
        let 路径 = ''
        try {
          路径 = new URL(主页).pathname
        } catch {
          continue
        }
        const 子类 = `${文本(项.applicationSubCategory)} ${文本(项.softwareRequirements)}`
        if (!/\/skills?\//i.test(路径) && !/skill/i.test(子类)) continue
        已用.add(slug)
        结果.push({
          slug,
          名称: 清洗名称(文本(项.name), slug),
          简介: 文本(项.description).slice(0, 500),
          版本: 文本(项.softwareVersion) || '最新',
          主页
        })
      }
    }
  }
  return 结果
}

/** 用户常填站点首页：页面里没有技能卡时，顺着「技能 / Skills」入口再走一层 */
function 找目录链接(页面: string, 基地址: string): string {
  let 最佳 = ''
  let 最高分 = 0
  for (const 锚 of 取锚点(页面)) {
    if (/^(?:#|javascript:|mailto:|tel:)/i.test(锚.地址)) continue
    const 绝对 = 绝对地址(锚.地址, 基地址)
    if (!绝对 || 绝对.replace(/#.*$/, '') === 基地址.replace(/#.*$/, '')) continue
    let 路径 = ''
    try {
      路径 = new URL(绝对).pathname.toLowerCase()
    } catch {
      continue
    }
    if (/\.(?:png|jpe?g|gif|svg|webp|css|js|zip)$/i.test(路径)) continue
    const 文本分 = /技能|skills?|目录/.test(锚.文本.toLowerCase()) ? 1 : 0
    const 地址分 = /skills?/.test(路径) ? 1 : 0
    // 明确的「…/skills.html」「/skills」优先，其次才是带技能字样的链接
    const 精确分 = /^(?:.*\/)?(?:openclaw-|awesome-)?skills(?:\.html)?\/?$/.test(路径) ? 2 : 0
    const 分 = 文本分 + 地址分 + 精确分
    if (分 > 最高分) {
      最高分 = 分
      最佳 = 绝对
    }
  }
  return 最高分 >= 2 ? 最佳 : ''
}

async function 取网页(配置: 外部市场配置, 地址: string): Promise<string> {
  let 响应: Response
  try {
    响应 = await 安全请求(地址, 配置, 请求超时, { ...请求头(配置), Accept: 'text/html,application/xhtml+xml' })
  } catch (错误) {
    const 原因 =
      错误 instanceof Error && /timeout|abort/i.test(错误.message)
        ? '请求超时'
        : 错误 instanceof Error && /内网|重定向/.test(错误.message)
          ? 错误.message
          : '网络不可达'
    throw new Error(`${配置.名称}${原因}，请检查地址或网络`)
  }
  if (!响应.ok) throw new Error(`${配置.名称}返回 HTTP ${响应.status}，请检查地址或网络`)
  const 缓冲 = await 读取受限(响应, 最大响应字节, `${配置.名称}页面超过 4MB 上限`)
  return 缓冲.toString('utf8')
}

async function 取网页目录(配置: 外部市场配置): Promise<网页目录条目[]> {
  const 键 = 缓存键(配置, '网页目录', '', '')
  const 已缓存 = 读缓存<网页目录条目[]>(键)
  if (已缓存) return 已缓存

  // 顺序：当前页技能卡 → 顺技能入口再走一层 → 最后才用 JSON-LD 兜底
  let 页面 = await 取网页(配置, 配置.地址)
  let 页面地址 = 配置.地址
  let 条目 = 解析网页卡片(页面, 页面地址)
  if (!条目.length) {
    const 目录链接 = 找目录链接(页面, 页面地址)
    if (目录链接) {
      页面 = await 取网页(配置, 目录链接)
      页面地址 = 目录链接
      条目 = 解析网页卡片(页面, 页面地址)
    }
  }
  if (!条目.length) 条目 = 解析网页结构化数据(页面, 页面地址)
  if (!条目.length) {
    throw new Error(
      `${配置.名称}页面里没有找到技能卡；请填写技能目录页地址（例如 https://openclaw-easy.com/zh/skills.html）`
    )
  }
  写缓存(键, 条目)
  return 条目
}

function 网页目录技能条目(配置: 外部市场配置, 条目: 网页目录条目): 技能市场条目 {
  return {
    id: 条目.slug,
    名称: 清洗名称(条目.名称, 条目.slug),
    简介: 条目.简介 || '（作者未填写简介）',
    作者: 主机名(配置.地址) || '网页目录',
    分类: [],
    标签: [],
    下载量: 条目.下载量 ?? 0,
    星标: 条目.星标 ?? 0,
    热度: 热度对象(条目.下载量, 条目.星标),
    版本: 条目.版本 || '最新',
    来源: '网页目录',
    来源地址: 条目.主页 || 配置.地址,
    市场id: 配置.id,
    市场名称: 配置.名称,
    图标: 市场图标({}, 配置.地址)
  }
}

async function 搜索网页目录(
  配置: 外部市场配置,
  关键词: string,
  选项?: 技能市场查询
): Promise<技能市场结果> {
  const 词 = 关键词.trim().slice(0, 80)
  const 页 = Math.max(1, Math.trunc(Number(选项?.页码) || 1))
  const 排序 = 选项?.排序 || '综合'
  const 键 = 缓存键(配置, '技能', 词, '', 页) + `:${排序}`
  const 已缓存 = 读缓存<技能市场结果>(键)
  if (已缓存) return 已缓存

  const 全部 = await 取网页目录(配置)
  const 词们 = 词.toLowerCase().split(/\s+/).filter(Boolean)
  const 命中 = 词们.length
    ? 全部.filter((项) => {
        const 文 = `${项.名称} ${项.简介} ${项.slug}`.toLowerCase()
        return 词们.every((单词) => 文.includes(单词))
      })
    : [...全部]
  // 页面本身按下载量排好序；只有用户显式切换排序时才重排，避免打乱默认目录顺序
  if (排序 === '下载量') 命中.sort((甲, 乙) => (乙.下载量 ?? -1) - (甲.下载量 ?? -1))
  else if (排序 === '收藏') 命中.sort((甲, 乙) => (乙.星标 ?? -1) - (甲.星标 ?? -1))

  const 起点 = (页 - 1) * 网页目录每页
  const 结果: 技能市场结果 = {
    条目: 命中.slice(起点, 起点 + 网页目录每页).map((项) => 网页目录技能条目(配置, 项)),
    总数: 命中.length,
    说明: `${配置.名称} 技能目录 · 第 ${页} 页${词 ? ` · 搜索「${词}」` : ''}`,
    页码: 页,
    每页: 网页目录每页,
    下页: 起点 + 网页目录每页 < 命中.length ? 页 + 1 : null
  }
  写缓存(键, 结果)
  return 结果
}

async function 安装网页目录技能(
  配置: 外部市场配置,
  条目id: string,
  展示?: 安装展示
): Promise<技能信息> {
  if (!网页标识合法(条目id)) throw new Error('网页目录条目标识不合法')
  报进度(10, '读取', '正在读取技能目录')
  const 条目 = (await 取网页目录(配置)).find((项) => 项.slug === 条目id)
  if (!条目) throw new Error('该技能条目已不在目录中，请刷新市场后重试')

  let 下载地址 = 条目.下载地址 || ''
  if (!下载地址) {
    报进度(18, '读取', '正在读取技能详情')
    const 详情页 = await 取网页(配置, 条目.主页 || 配置.地址)
    const 压缩锚 = 取锚点(详情页).find((项) => /\.zip(?:[?#]|$)|format=zip/i.test(项.地址))
    下载地址 = 压缩锚 ? 绝对地址(压缩锚.地址, 条目.主页 || 配置.地址) : ''
  }
  if (!下载地址) throw new Error('该技能没有可下载的压缩包链接')
  if (!是HTTP地址(下载地址)) throw new Error('技能下载地址必须是 http:// 或 https://')

  const 市场展示: 安装展示 = { ...展示, 图标: 文本(展示?.图标) || 市场图标({}, 配置.地址) }
  const 缓冲 = await 下载技能包(下载地址, 配置, '下载技能')
  const 同意 = await 请求市场确认({
    title: `安装市场技能「${条目.slug}」`,
    detail: `来源：${配置.名称} · ${条目.slug}\n技能包 ${Math.round(缓冲.length / 1024)} KB，安装后写入本机技能库。\n\n该技能包没有发布者签名可供校验，内容可能包含脚本。`,
    risk: '第三方技能未经签名校验；技能脚本可在本机执行。只在确认来源可信时安装。',
    kind: 'other',
    会话id: '市场安装',
    类别: `市场技能:${条目.slug}`
  })
  if (!同意) throw new Error('已取消安装：本次未获批准')
  if (缓冲[0] === 0x50 && 缓冲[1] === 0x4b) {
    报进度(88, '解压', '正在解开技能包')
    const 详情 = await 导入技能压缩包(`${清洗ID(条目.slug, 'web-skill')}.zip`, 缓冲, { 来源: '市场' })
    报进度(94, '写入', '正在写入本机技能库')
    return 完成技能安装(详情, 市场展示)
  }
  const 详情 = 导入技能原文(缓冲.toString('utf8'), `${清洗ID(条目.slug, 'web-skill')}.md`, undefined, undefined, { 来源: '市场' })
  报进度(94, '写入', '正在写入本机技能库')
  return 完成技能安装(详情, 市场展示)
}

/** 未知站点先按标准 JSON 校验；失败后再用它判断页面是不是技能目录，用于自动识别协议 */
async function 探测网页目录(地址: string, 令牌: string, 请求头值: string): Promise<boolean> {
  try {
    await 取网页目录({
      id: '网页目录探测',
      名称: 主机名(地址) || '网页目录',
      协议: '网页目录',
      内容类型: '技能',
      地址,
      令牌: 文本(令牌),
      请求头: 文本(请求头值),
      备注: '',
      创建时间: 0
    })
    return true
  } catch {
    return false
  }
}

/** 读取 SkillHub 插件分类；接口失败时用离线表兜底，避免筛选器显示英文 key。 */
async function 取SkillHub插件分类(配置: 外部市场配置): Promise<Array<{ key: string; 名称: string }>> {
  const 缓存键 = `${配置.id}|${配置.地址}`
  const 缓存 = 插件分类缓存.get(缓存键)
  if (缓存 && 缓存.到期 > Date.now()) return 缓存.分类
  const 兜底 = Object.entries(插件分类兜底).map(([key, 名称]) => ({ key, 名称 }))
  try {
    const 地址 = 请求根(配置, 'api/v1/plugins/categories')
    const 结果 = await 取JSON<{ items?: unknown[] }>(地址.toString(), 配置)
    const 分类 = (Array.isArray(结果.items) ? 结果.items : [])
      .filter((项): 项 is Record<string, unknown> => Boolean(项 && typeof 项 === 'object'))
      .map((项) => ({ key: 文本(项.key), 名称: 文本(项.displayName) }))
      .filter((项) => 项.key && 项.名称)
    if (分类.length) {
      插件分类缓存.set(缓存键, { 到期: Date.now() + 分类缓存时长, 分类 })
      return 分类
    }
  } catch {
    // 分类接口不可用不影响插件目录本身，继续用兜底表
  }
  插件分类缓存.set(缓存键, { 到期: Date.now() + 60_000, 分类: 兜底 })
  return 兜底
}

/** SkillHub 插件广场是 DSH 插件目录；带 SKILL.md 的条目可导入功法，其余只做来源跳转。 */
function 取SkillHub插件条目(
  原始: Record<string, unknown>,
  配置: 外部市场配置,
  分类表: Array<{ key: string; 名称: string }>
): 插件市场条目 | null {
  const 全名 = 文本(原始.fullName)
  const 名称 = 文本(原始.name) || 全名
  if (!名称) return null
  const 作者 = 文本(原始.owner) || (全名.includes('/') ? 全名.split('/')[0] : '') || 'SkillHub'
  const 主页 = 文本(原始.homepage) || 文本(原始.repositoryUrl) || `https://skillhub.cn/plugins/${全名 || 名称}`
  const 清单 = 原始.manifest && typeof 原始.manifest === 'object' ? (原始.manifest as Record<string, unknown>) : null
  const 分类键 = 文本(原始.categoryKey)
  const 分类名 =
    (分类键 && 分类表.find((项) => 项.key === 分类键)?.名称) || 插件分类兜底[分类键] || 分类键
  const 原始标签 = (Array.isArray(原始.topics) ? 原始.topics : []).map((项) => 文本(项)).filter(Boolean)
  const 标签 = 原始标签.slice(0, 10)
  const 文件们 = (Array.isArray(清单?.files) ? 清单.files : []).map((项) => 文本(项))
  // 列表接口不返回 manifest.files；用仓库 topics 做轻量线索，安装时再读取根 SKILL.md 做最终校验。
  const 有技能线索 = 原始标签.some((项) => /^(?:agent-skills|claude-skills|claude-code-skills|skills|skill)$/i.test(项))
  const 有根技能 = 文件们.some((项) => /^(?:\.\/)?SKILL\.md$/i.test(项)) || 有技能线索
  return {
    id: 全名 || `${作者}/${名称}`,
    名称,
    简介: 文本(原始.description) || '（作者未填写简介）',
    作者,
    版本: 文本(清单?.version) || '最新',
    包类型: 'dsh',
    传输: 'stdio',
    仓库: 文本(原始.repositoryUrl) || undefined,
    官网: 主页,
    来源: 'SkillHub',
    来源地址: 主页,
    市场id: 配置.id,
    市场名称: 配置.名称,
    图标: 文本(原始.avatarUrl) || 市场图标(原始, 主页),
    内容类型: '插件',
    配置: { 名称, 传输: 'stdio', 命令: '', 参数: [], 地址: '', 环境变量: {}, 启用: false },
    可添加: 有根技能,
    不可添加原因: 有根技能
      ? undefined
      : '这是 DeepSeek Harness（dsh）运行时插件，需要由 dsh 宿主安装；神识可浏览、打开来源，但不能把它伪装成本机 MCP 工具',
    分类: 分类名 ? [分类名] : undefined,
    标签: 标签.length ? 标签 : undefined,
    安装形态: 有根技能 ? '技能' : 'DSH',
    宿主: 有根技能 ? undefined : 'DSH',
    环境变量: []
  }
}

async function 搜索SkillHub插件(
  配置: 外部市场配置,
  关键词: string,
  分类?: string,
  选项?: 技能市场查询
): Promise<插件市场结果> {
  const 词 = 关键词.trim().slice(0, 80)
  const 页 = Math.max(1, Math.trunc(Number(选项?.页码) || 1))
  const 分类表 = await 取SkillHub插件分类(配置)
  const 分类值 = 分类?.trim() || ''
  const 分类键 = 分类表.find((项) => 项.名称 === 分类值 || 项.key === 分类值)?.key || (插件分类兜底[分类值] ? 分类值 : '')
  const 键 = 缓存键(配置, '插件', 词, 分类键, 页) + ':dsh2'
  const 已缓存 = 读缓存<插件市场结果>(键)
  if (已缓存) return 已缓存

  const 地址 = 请求根(配置, 'api/v1/plugins')
  地址.searchParams.set('page', String(页))
  地址.searchParams.set('pageSize', String(SkillHub插件每页))
  if (词) 地址.searchParams.set('keyword', 词)
  if (分类键) 地址.searchParams.set('category', 分类键)

  const 结果 = await 取JSON<{ items?: unknown[]; total?: unknown }>(地址.toString(), 配置)
  const 原始列表 = Array.isArray(结果.items) ? (结果.items as Record<string, unknown>[]) : []
  const 总数 = Math.max(原始列表.length, 数字(结果.total))
  const 条目: 插件市场条目[] = []
  const 已用 = new Set<string>()
  for (const 原始 of 原始列表) {
    const 项 = 取SkillHub插件条目(原始, 配置, 分类表)
    if (!项 || 已用.has(项.id)) continue
    已用.add(项.id)
    条目.push(项)
  }
  const 回: 插件市场结果 = {
    条目,
    总数,
    说明: `${配置.名称} · DeepSeek Harness 插件目录 · 共 ${总数} 个${分类值 ? ` · ${分类值}` : ''}${词 ? ` · 搜索「${词}」` : ''}`,
    页码: 页,
    每页: SkillHub插件每页,
    下页: 页 * SkillHub插件每页 < 总数 ? 页 + 1 : null,
    可选分类: 分类表.map((项) => 项.名称)
  }
  写缓存(键, 回)
  return 回
}

/** 专家包正文去掉 YAML frontmatter，只留可读的任务编排说明 */
function 专家包正文(值: string): string {
  const 文 = 值.trim()
  if (!文.startsWith('---')) return 文
  const 结束 = 文.indexOf('\n---', 3)
  return 结束 < 0 ? 文 : 文.slice(结束 + 4).trim()
}

function 取SkillHub专家条目(原始: Record<string, unknown>, 配置: 外部市场配置): 专家市场条目 | null {
  const 标识 = 文本(原始.slug)
  const 名称 = 文本(原始.displayName) || 文本(原始.displayNameEn) || 标识
  if (!标识 || !名称) return null
  const 场景 = 文本(原始.scene)
  const 子场景 = 文本(原始.subScene)
  const 技能们 = Array.isArray(原始.skillSlugs)
    ? 原始.skillSlugs.map((项) => 文本(项)).filter(Boolean)
    : []
  const 提示词 = 专家包正文(文本(原始.content)) || 文本(原始.summary) || ''
  const 成团人数 = Array.isArray(原始.skills)
    ? 原始.skills.filter((项) => 项 && typeof 项 === 'object' && 文本((项 as Record<string, unknown>).slug)).length
    : 技能们.length
  const 场景中文 = 场景 ? 专家场景中文[场景] || 场景 : ''
  return {
    id: 标识,
    名称,
    简介: 文本(原始.summary) || 文本(原始.summaryEn) || '（作者未填写简介）',
    作者: 'SkillHub',
    版本: '最新',
    分类: [场景中文, '专家包'].filter(Boolean),
    标签: [子场景, ...技能们].filter(Boolean).slice(0, 10),
    下载量: 数字(原始.downloads),
    星标: 数字(原始.stars),
    热度: 热度对象(热度值(原始.downloads), 热度值(原始.stars)),
    来源: 'SkillHub',
    来源地址: `https://skillhub.cn/skillspackage/${标识}`,
    市场id: 配置.id,
    市场名称: 配置.名称,
    图标: 文本(原始.iconUrl) || undefined,
    提示词,
    可安装: Boolean(提示词),
    成团人数
  }
}

async function 搜索SkillHub专家(
  配置: 外部市场配置,
  关键词: string,
  分类?: string,
  选项?: 技能市场查询
): Promise<专家市场结果> {
  const 词 = 关键词.trim().slice(0, 80)
  const 页 = Math.max(1, Math.trunc(Number(选项?.页码) || 1))
  const 分类值 = 分类?.trim() || ''
  const 场景键 = Object.entries(专家场景中文).find(([键, 名称]) => 名称 === 分类值 || 键 === 分类值)?.[0] || ''
  const 键 = 缓存键(配置, '专家', 词, 场景键, 页) + ':skillset2'
  const 已缓存 = 读缓存<专家市场结果>(键)
  if (已缓存) return 已缓存

  const 地址 = 请求根(配置, 'api/v1/skillsets')
  地址.searchParams.set('page', String(页))
  地址.searchParams.set('pageSize', String(SkillHub专家每页))
  if (词) 地址.searchParams.set('keyword', 词)
  if (场景键) 地址.searchParams.set('scene', 场景键)

  const 结果 = await 取JSON<{ skillSets?: unknown[]; total?: unknown }>(地址.toString(), 配置)
  const 原始列表 = Array.isArray(结果.skillSets) ? (结果.skillSets as Record<string, unknown>[]) : []
  const 总数 = Math.max(原始列表.length, 数字(结果.total))
  const 条目: 专家市场条目[] = []
  const 已用 = new Set<string>()
  for (const 原始 of 原始列表) {
    const 项 = 取SkillHub专家条目(原始, 配置)
    if (!项 || 已用.has(项.id)) continue
    已用.add(项.id)
    条目.push(项)
  }
  const 回: 专家市场结果 = {
    条目,
    总数,
    说明: `${配置.名称} · SkillHub 专家包 · 共 ${总数} 个${分类值 ? ` · ${分类值}` : ''}${词 ? ` · 搜索「${词}」` : ''}`,
    页码: 页,
    每页: SkillHub专家每页,
    下页: 页 * SkillHub专家每页 < 总数 ? 页 + 1 : null,
    可选分类: Object.values(专家场景中文)
  }
  写缓存(键, 回)
  return 回
}
// ---------------------------------------------------------------------------
// 标准 JSON

function 标准JSON地址(配置: 外部市场配置, 关键词: string): string {
  const 词 = 关键词.trim()
  return 配置.地址
    .replace(/\{(?:query|q)\}/gi, encodeURIComponent(词))
    .replace(/\{limit\}/gi, String(结果上限))
}

function 取数组(原始: unknown): Record<string, unknown>[] {
  if (Array.isArray(原始)) {
    return 原始.filter((项): 项 is Record<string, unknown> => Boolean(项 && typeof 项 === 'object'))
  }
  if (!原始 || typeof 原始 !== 'object') return []
  const 对象 = 原始 as Record<string, unknown>
  for (const 键 of ['items', 'skills', 'plugins', 'tools', 'experts', 'data']) {
    const 值 = 对象[键]
    if (Array.isArray(值)) {
      return 值.filter((项): 项 is Record<string, unknown> => Boolean(项 && typeof 项 === 'object'))
    }
  }
  return []
}

function 取频率(原始: Record<string, unknown>, 词: string, 类: string, 服务端已筛 = false): boolean {
  if (类) {
    const 分类 = [
      ...字符串组(原始.categories),
      ...字符串组(原始.category),
      ...字符串组(原始.tags),
      ...字符串组(原始.topics)
    ]
    if (!分类.some((值) => 值.toLowerCase() === 类.toLowerCase())) return false
  }
  if (!词 || 服务端已筛) return true
  const 拼 = [
    文本(原始.name),
    文本(原始.title),
    文本(原始.displayName),
    文本(原始.description),
    文本(原始.summary),
    ...字符串组(原始.tags),
    ...字符串组(原始.topics),
    ...字符串组(原始.categories)
  ]
    .join(' ')
    .toLowerCase()
  return 拼.includes(词.toLowerCase())
}

function 标准技能标识(原始: Record<string, unknown>, 序号: number): string {
  const 标识 = 文本(原始.id) || 文本(原始.slug)
  if (标识) return 标识
  return `${序号}-${清洗名称(原始.name || 原始.title || 原始.displayName, `技能 ${序号 + 1}`)}`
}

function 条目类型(原始: unknown): string {
  if (!原始 || typeof 原始 !== 'object') return ''
  const 记录 = 原始 as Record<string, unknown>
  return (文本(记录.type) || 文本(记录.kind)).trim()
}

function 类型归属(类型: string): '技能' | '插件' | '专家' | '' {
  if (/^(skill|技能)$/i.test(类型)) return '技能'
  if (/^(plugin|插件|tool|工具|mcp|server|connector|连接器)$/i.test(类型)) return '插件'
  if (/^(expert|专家|agent|persona|客卿)$/i.test(类型)) return '专家'
  return ''
}

/**
 * 索引完全没有类型时，按当前页签收全部条目；
 * 一旦索引里声明了其他类型，无类型条目就不可靠，宁可不收，避免同一网址把技能/插件/客卿混在一起。
 */
function 可收无类型(项组: unknown[], 期望: '技能' | '插件' | '专家'): boolean {
  const 类型们 = 项组.map(条目类型).filter(Boolean)
  if (!类型们.length) return true
  return 类型们.every((项) => {
    const 归属 = 类型归属(项)
    return 归属 === 期望 || 归属 === ''
  })
}

function 标准技能条目(配置: 外部市场配置, 原始: Record<string, unknown>, 序号: number): 技能市场条目 | null {
  const 类型 = 文本(原始.type) || 文本(原始.kind)
  if (类型 && !/^(skill|技能)$/i.test(类型)) return null
  const 名称 = 清洗名称(原始.name || 原始.title || 原始.displayName, `技能 ${序号 + 1}`)
  const id = 标准技能标识(原始, 序号)
  const 作者 = 文本(原始.author) || 文本(原始.owner) || 配置.名称
  const 简介 = 文本(原始.description) || 文本(原始.summary) || '（作者未填写简介）'
  const 分类 = [...字符串组(原始.categories), ...字符串组(原始.category)]
  const 标签 = [...字符串组(原始.tags), ...字符串组(原始.topics)]
  const 版本 = 文本(原始.version) || '最新'
  const 官网 = 文本(原始.homepage) || 文本(原始.url) || 文本(原始.repository) || 配置.地址
  return {
    id,
    名称,
    简介,
    作者,
    分类: [...new Set(分类)].slice(0, 24),
    标签: [...new Set(标签)].slice(0, 8),
    下载量: 数字(原始.downloads),
    星标: 数字(原始.stars),
    热度: 热度对象(热度值(原始.downloads), 热度值(原始.stars)),
    版本,
    来源: 配置.名称,
    来源地址: 官网,
    市场id: 配置.id,
    市场名称: 配置.名称,
    图标: 市场图标(原始, 官网 || 配置.地址)
  }
}

interface 标准插件结果 {
  配置: 外部插件配置 | null
  可添加: boolean
  不可添加原因: string
  包类型: string
  传输: 'stdio' | 'http'
  环境变量: string[]
}

function 读取环境变量(值: unknown): Record<string, string> {
  if (Array.isArray(值)) {
    const 结果: Record<string, string> = {}
    for (const 项 of 值) {
      if (typeof 项 === 'string' && 项.trim()) 结果[项.trim()] = ''
      else if (项 && typeof 项 === 'object') {
        const 名 = 文本((项 as Record<string, unknown>).name)
        const 内容 = 文本((项 as Record<string, unknown>).value)
        if (名) 结果[名] = 内容
      }
    }
    return 结果
  }
  if (值 && typeof 值 === 'object') {
    const 结果: Record<string, string> = {}
    for (const [键, 内容] of Object.entries(值 as Record<string, unknown>)) {
      if (键.trim()) 结果[键.trim()] = typeof 内容 === 'string' ? 内容 : String(内容 ?? '')
    }
    return 结果
  }
  return {}
}

function 读取参数(值: unknown): string[] {
  if (Array.isArray(值)) return 值.map((项) => String(项 ?? '').trim()).filter(Boolean)
  const 文本值 = 文本(值)
  if (!文本值) return []
  return 文本值
    .split(/\r?\n/)
    .map((项) => 项.trim())
    .filter(Boolean)
}

function 生成标准插件(名称: string, 原始: Record<string, unknown>): 标准插件结果 {
  const 原始配置 = (原始.config || 原始.mcp || {}) as Record<string, unknown>
  const 配置源 = 原始配置 && typeof 原始配置 === 'object' ? 原始配置 : {}
  const 明确传输 = 文本(配置源.transport || 配置源.传输 || 原始.transport).toLowerCase()
  // 顶层 url 多数市场用来表示官网/仓库；只有显式 transport=http 时才把它当作 MCP 端点。
  const 远程 =
    文本(配置源.url) ||
    文本(配置源.地址) ||
    文本(原始.remoteUrl) ||
    (明确传输 === 'http' ? 文本(原始.url) : '')
  const 命令 = 文本(配置源.command) || 文本(配置源.命令) || 文本(原始.command)
  const 参数 = 读取参数(配置源.args || 配置源.参数 || 原始.args || 原始.参数)
  const 环境 = 读取环境变量(
    配置源.environmentVariables || 配置源.env || 配置源.环境变量 || 原始.environmentVariables || 原始.env
  )
  const 环境变量 = Object.keys(环境)
  const 头部 = 配置源.headers || 原始.headers
  const 请求头: Record<string, string> = {}
  if (Array.isArray(头部)) {
    for (const 项 of 头部 as Record<string, unknown>[]) {
      const 名 = 文本(项.name)
      if (名) 请求头[名] = 文本(项.value)
    }
  } else if (头部 && typeof 头部 === 'object') {
    for (const [键, 值] of Object.entries(头部 as Record<string, unknown>)) {
      if (typeof 值 === 'string') 请求头[键] = 值
    }
  }
  const npm = 文本(原始.npmPackage || 原始.npm)
  const pypi = 文本(原始.pypiPackage || 原始.pypi)
  const oci = 文本(原始.ociImage || 原始.oci || 原始.image)
  let 传输: 'stdio' | 'http' = 'stdio'
  let 包类型 = 文本(原始.type) || 'tool'
  let 可添加 = true
  let 不可添加原因 = ''
  let 最终命令 = 命令
  let 最终参数 = 参数
  let 地址 = 远程

  if (明确传输 === 'sse') {
    传输 = 'http'
    包类型 = 'remote'
  }

  if (远程 || 明确传输 === 'http' || 明确传输 === 'sse' || 明确传输 === 'streamable-http') {
    传输 = 'http'
    包类型 = 原始.type === 'plugin' || 原始.type === '插件' ? 'remote' : '工具'
    最终命令 = ''
    最终参数 = []
  } else if (命令) {
    传输 = 'stdio'
    包类型 = 包类型 === 'tool' ? '工具' : 包类型
  } else if (npm) {
    传输 = 'stdio'
    包类型 = 'npm'
    最终命令 = 'npx'
    最终参数 = ['-y', npm, ...参数]
  } else if (pypi) {
    传输 = 'stdio'
    包类型 = 'pypi'
    最终命令 = 'uvx'
    最终参数 = [pypi, ...参数]
  } else if (oci) {
    传输 = 'stdio'
    包类型 = 'oci'
    最终命令 = 'docker'
    最终参数 = ['run', '--rm', '-i', oci, ...参数]
  } else {
    可添加 = false
    不可添加原因 = '标准 JSON 条目没有给出远程地址、启动命令或包名'
  }

  if (传输 === 'http' && !地址) {
    可添加 = false
    不可添加原因 = '远程服务缺少地址'
  }
  if (传输 === 'stdio' && !最终命令) {
    可添加 = false
    不可添加原因 = '本机服务缺少启动命令'
  }

  return {
    配置: 可添加
      ? {
          名称,
          传输,
          命令: 最终命令,
          参数: 最终参数,
          地址,
          环境变量: 环境,
          请求头: Object.keys(请求头).length > 0 ? 请求头 : undefined,
          启用: false
        }
      : null,
    可添加,
    不可添加原因,
    包类型,
    传输,
    环境变量
  }
}

function 标准插件条目(
  配置: 外部市场配置,
  原始: Record<string, unknown>,
  序号: number,
  已用名称: Set<string>
): 插件市场条目 | null {
  const 类型 = 文本(原始.type) || 文本(原始.kind)
  // 法宝区只收插件/工具类；带专家、技能标记的条目一律不混进来
  if (/^(skill|技能|expert|专家|agent|persona|客卿)$/i.test(类型)) return null
  let 名称 = 清洗名称(原始.name || 原始.title || 原始.displayName, `MCP 工具 ${序号 + 1}`)
  const 基名 = 名称
  let 后缀 = 2
  while (已用名称.has(名称.toLowerCase())) {
    名称 = 清洗名称(`${基名.slice(0, 36)} ${后缀}`, 基名)
    后缀 += 1
  }
  已用名称.add(名称.toLowerCase())
  const 生成 = 生成标准插件(名称, 原始)
  return {
    id: 文本(原始.id) || `${序号}-${名称}`,
    名称,
    简介: 文本(原始.description) || 文本(原始.summary) || '（作者未填写简介）',
    作者: 文本(原始.author) || 文本(原始.owner) || 配置.名称,
    版本: 文本(原始.version) || '最新',
    包类型: 生成.包类型,
    传输: 生成.传输,
    仓库: 文本(原始.repository) || undefined,
    官网: 文本(原始.homepage) || 文本(原始.url) || undefined,
    来源: 配置.名称,
    来源地址: 文本(原始.homepage) || 文本(原始.repository) || 配置.地址,
    市场id: 配置.id,
    市场名称: 配置.名称,
    图标: 市场图标(原始, 文本(原始.homepage) || 配置.地址),
    内容类型: 配置.内容类型,
    配置:
      生成.配置 || {
        名称,
        传输: 生成.传输,
        命令: '',
        参数: [],
        地址: '',
        环境变量: {},
        启用: false
      },
    可添加: 生成.可添加,
    不可添加原因: 生成.不可添加原因 || undefined,
    环境变量: 生成.环境变量
  }
}

function 标准专家条目(
  配置: 外部市场配置,
  原始: Record<string, unknown>,
  序号: number
): 专家市场条目 | null {
  const 类型 = 文本(原始.type) || 文本(原始.kind)
  // 客卿区只收专家类；技能、插件、工具、MCP 服务与连接器都不算专家
  if (/^(skill|技能|plugin|插件|tool|工具|mcp|server|connector|连接器)$/i.test(类型)) return null
  const 名称 = 清洗名称(原始.name || 原始.title || 原始.displayName, `客卿 ${序号 + 1}`)
  const id = 文本(原始.id) || 文本(原始.slug) || `${序号}-${名称}`
  const 提示词 =
    文本(原始.提示词) ||
    文本(原始.prompt) ||
    文本(原始.systemPrompt) ||
    文本(原始.instructions) ||
    文本(原始.content) ||
    文本(原始.persona)
  const 分类 = [...字符串组(原始.categories), ...字符串组(原始.category)]
  const 标签 = [...字符串组(原始.tags), ...字符串组(原始.topics)]
  return {
    id,
    名称,
    简介: 文本(原始.description) || 文本(原始.summary) || '（作者未填写简介）',
    作者: 文本(原始.author) || 文本(原始.owner) || 配置.名称,
    版本: 文本(原始.version) || '最新',
    分类: [...new Set(分类)].slice(0, 24),
    标签: [...new Set(标签)].slice(0, 8),
    下载量: 数字(原始.downloads),
    星标: 数字(原始.stars),
    热度: 热度对象(热度值(原始.downloads), 热度值(原始.stars)),
    来源: 配置.名称,
    来源地址: 文本(原始.homepage) || 文本(原始.url) || 配置.地址,
    市场id: 配置.id,
    市场名称: 配置.名称,
    图标: 文本(原始.icon) || 文本(原始.emoji) || 市场图标(原始, 文本(原始.homepage) || 配置.地址),
    提示词,
    可安装: Boolean(提示词),
    不可安装原因: 提示词 ? undefined : '该客卿条目没有提供提示词'
  }
}

async function 搜索标准专家(
  配置: 外部市场配置,
  关键词: string,
  分类?: string
): Promise<专家市场结果> {
  const 词 = 关键词.trim().slice(0, 80)
  const 类 = String(分类 || '').trim()
  const 键 = 缓存键(配置, '专家', 词, 类)
  const 已缓存 = 读缓存<专家市场结果>(键)
  if (已缓存) return 已缓存

  const 地址 = 标准JSON地址(配置, 词)
  const 服务端已筛 = Boolean(词) && /\{(?:query|q)\}/i.test(配置.地址)
  const 原始 = await 取JSON<unknown>(地址, 配置)
  const 项组 = 取数组(原始)
  const 允许无类型 = 可收无类型(项组, '专家')
  const 条目: 专家市场条目[] = []
  const 已用 = new Set<string>()
  for (let 序 = 0; 序 < 项组.length; 序 += 1) {
    const 原始项 = 项组[序]
    if (!取频率(原始项, 词, 类, 服务端已筛)) continue
    if (!条目类型(原始项) && !允许无类型) continue
    const 项 = 标准专家条目(配置, 原始项, 序)
    if (!项 || 已用.has(项.id)) continue
    已用.add(项.id)
    条目.push(项)
  }
  const 结果: 专家市场结果 = {
    条目,
    总数: 条目.length,
    说明: 词 ? `${配置.名称} 中与「${词}」相关的客卿` : `${配置.名称} 客卿`
  }
  写缓存(键, 结果)
  return 结果
}

async function 搜索标准JSON(配置: 外部市场配置, 关键词: string, 筛选: string): Promise<技能市场结果 | 插件市场结果> {
  const 词 = 关键词.trim().slice(0, 80)
  const 类 = 筛选.trim()
  const 键 = 缓存键(配置, 配置.内容类型, 词, 类)
  const 已缓存 = 读缓存<技能市场结果 | 插件市场结果>(键)
  if (已缓存) return 已缓存

  const 地址 = 标准JSON地址(配置, 词)
  const 服务端已筛 = Boolean(词) && /\{(?:query|q)\}/i.test(配置.地址)
  const 原始 = await 取JSON<unknown>(地址, 配置)
  const 项组 = 取数组(原始)
  const 允许无类型 = 可收无类型(项组, 配置.内容类型 === '技能' ? '技能' : '插件')

  if (配置.内容类型 === '技能') {
    const 条目: 技能市场条目[] = []
    const 已用 = new Set<string>()
    for (let 序 = 0; 序 < 项组.length; 序 += 1) {
      const 原始项 = 项组[序]
      if (!取频率(原始项, 词, 类, 服务端已筛)) continue
      if (!条目类型(原始项) && !允许无类型) continue
      const 项 = 标准技能条目(配置, 原始项, 序)
      if (!项 || 已用.has(项.id)) continue
      已用.add(项.id)
      条目.push(项)
    }
    const 结果: 技能市场结果 = {
      条目,
      总数: 条目.length,
      说明: 词 ? `${配置.名称} 中与「${词}」相关的技能` : `${配置.名称} 技能`
    }
    写缓存(键, 结果)
    return 结果
  }

  const 已用名称 = new Set<string>()
  const 已用ID = new Set<string>()
  const 条目: 插件市场条目[] = []
  for (let 序 = 0; 序 < 项组.length; 序 += 1) {
    const 原始项 = 项组[序]
    if (!取频率(原始项, 词, '', 服务端已筛)) continue
    if (!条目类型(原始项) && !允许无类型) continue
    const 项 = 标准插件条目(配置, 原始项, 序, 已用名称)
    if (!项 || 已用ID.has(项.id)) continue
    if (类 === '远程' && 项.传输 !== 'http') continue
    if (类 === 'npm' && 项.包类型 !== 'npm') continue
    if (类 === 'Python' && 项.包类型 !== 'pypi') continue
    if (类 === 'Docker' && 项.包类型 !== 'oci') continue
    if (类 === '可添加' && !项.可添加) continue
    已用ID.add(项.id)
    条目.push(项)
  }
  const 结果: 插件市场结果 = {
    条目,
    总数: 条目.length,
    说明: 词 ? `${配置.名称} 中与「${词}」相关的${配置.内容类型}` : `${配置.名称} ${配置.内容类型}`
  }
  写缓存(键, 结果)
  return 结果
}

// ---------------------------------------------------------------------------
// 对外接口：搜索、安装、市场 CRUD 与连接测试
// ---------------------------------------------------------------------------

async function 搜索技能(
  配置: 外部市场配置,
  关键词: string,
  分类?: string,
  选项?: 技能市场查询
): Promise<技能市场结果> {
  if (配置.内容类型 !== '技能') throw new Error(`${配置.名称} 不是功法市场，无法搜索功法`)
  if (配置.协议 === 'ClawHub') return 搜索ClawHub(配置, 关键词, 分类)
  if (配置.协议 === 'SkillHub') return 搜索SkillHub(配置, 关键词, 分类 || '', 选项)
  if (配置.协议 === 'AISkillfy') return 搜索AISkillfy(配置, 关键词, 选项?.页码)
  if (配置.协议 === '网页目录') return 搜索网页目录(配置, 关键词, 选项)
  if (配置.协议 === '标准 JSON') return 搜索标准JSON(配置, 关键词, 分类 || '') as Promise<技能市场结果>
  throw new Error(`${配置.名称} 不是功法市场，无法搜索功法`)
}

async function 搜索插件(
  配置: 外部市场配置,
  关键词: string,
  筛选?: string,
  选项?: 技能市场查询
): Promise<插件市场结果> {
  if (配置.内容类型 === '专家') throw new Error(`${配置.名称} 是客卿市场，不能搜索法宝`)
  if (配置.协议 === 'SkillHub') return 搜索SkillHub插件(配置, 关键词, 筛选, 选项)
  if (配置.协议 === 'MCP Registry') return 搜索MCPRegistry(配置, 关键词, 筛选)
  if (配置.协议 === '标准 JSON') return (await 搜索标准JSON(配置, 关键词, 筛选 || '全部')) as 插件市场结果
  throw new Error(`${配置.名称} 不是插件、工具或传音市场`)
}

async function 搜索专家(
  配置: 外部市场配置,
  关键词: string,
  分类?: string,
  选项?: 技能市场查询
): Promise<专家市场结果> {
  if (配置.内容类型 !== '专家') throw new Error(`${配置.名称} 不是客卿市场`)
  if (配置.协议 === 'SkillHub') return 搜索SkillHub专家(配置, 关键词, 分类, 选项)
  if (配置.协议 !== '标准 JSON') throw new Error(`${配置.名称} 暂不支持客卿搜索`)
  return 搜索标准专家(配置, 关键词, 分类)
}

export async function 搜索技能市场(
  市场id: string,
  关键词: string,
  分类?: string,
  选项?: 技能市场查询
): Promise<技能市场结果> {
  return 搜索技能(取市场(市场id), 关键词, 分类, 选项)
}

export async function 安装市场技能(市场id: string, 条目id: string, 展示?: 安装展示): Promise<技能信息> {
  const 配置 = 取市场(市场id)
  if (配置.内容类型 !== '技能') throw new Error(`${配置.名称} 不是技能市场`)
  if (配置.协议 === 'ClawHub') return 安装ClawHub技能(配置, 条目id, 展示)
  if (配置.协议 === 'SkillHub') return 安装SkillHub技能(配置, 条目id, 展示)
  if (配置.协议 === 'AISkillfy') return 安装AISkillfy技能(配置, 条目id, 展示)
  if (配置.协议 === '网页目录') return 安装网页目录技能(配置, 条目id, 展示)
  if (配置.协议 !== '标准 JSON') throw new Error(`${配置.名称} 暂不支持技能安装`)

  报进度(12, '读取', '正在读取市场条目')
  const 原始 = await 取JSON<unknown>(标准JSON地址(配置, ''), 配置)
  const 项组 = 取数组(原始)
  const 目标 = 项组.find((项, 序) => 标准技能标识(项, 序) === 条目id)
  if (!目标) throw new Error('市场条目不存在，可能已被移除')
  const 名称 = 清洗名称(目标.name || 目标.title || 目标.displayName, '外部技能')
  const 下载地址 = 文本(目标.downloadUrl) || 文本(目标.download)
  const 原文 = 文本(目标.content) || 文本(目标.skill)
  const 建议文件 = `${清洗ID(名称, `market-skill-${Date.now()}`)}.md`
  const 市场展示: 安装展示 = {
    ...展示,
    图标: 文本(展示?.图标) || 市场图标(目标, 配置.地址)
  }

  const 已有 = 列出技能().find(
    (项) => 项.file.toLowerCase() === 建议文件.toLowerCase() || 项.name.trim().toLowerCase() === (市场展示.名称 || 名称).toLowerCase()
  )
  if (已有) throw new Error(`「${已有.name}」已在技能库中；请先卸载或删除后再安装`)

  if (原文) {
    const 同意 = await 请求市场确认({
      title: `安装市场技能「${名称}」`,
      detail: `来源：${配置.名称}\n技能正文将直接写入本机技能库。\n\n该技能没有发布者签名可供校验，内容可能包含脚本。`,
      risk: '第三方技能未经签名校验；技能脚本可在本机执行。只在确认来源可信时安装。',
      kind: 'other',
      会话id: '市场安装',
      类别: `市场技能:${名称}`
    })
    if (!同意) throw new Error('已取消安装：本次未获批准')
    报进度(60, '导入', '正在导入技能正文')
    const 详情 = 导入技能原文(原文, 建议文件, undefined, undefined, { 来源: '市场' })
    报进度(94, '写入', '正在写入本机技能库')
    return 完成技能安装(详情, 市场展示)
  }
  if (!下载地址) throw new Error('该技能条目没有 content 或 downloadUrl，无法安装')

  let 完整地址: string
  try {
    完整地址 = new URL(下载地址, 配置.地址.replace(/\{(?:query|q|limit)\}/gi, '')).toString()
  } catch {
    throw new Error('技能下载地址不合法')
  }
  if (!是HTTP地址(完整地址)) throw new Error('技能下载地址必须是 http:// 或 https://')
  报进度(8, '准备', '正在准备下载')
  const 缓冲 = await 下载技能包(完整地址, 配置, '下载技能')
  const 同意 = await 请求市场确认({
    title: `安装市场技能「${名称}」`,
    detail: `来源：${配置.名称}\n技能包 ${Math.round(缓冲.length / 1024)} KB，安装后写入本机技能库。\n\n该技能包没有发布者签名可供校验，内容可能包含脚本。`,
    risk: '第三方技能未经签名校验；技能脚本可在本机执行。只在确认来源可信时安装。',
    kind: 'other',
    会话id: '市场安装',
    类别: `市场技能:${名称}`
  })
  if (!同意) throw new Error('已取消安装：本次未获批准')
  if (缓冲[0] === 0x50 && 缓冲[1] === 0x4b) {
    报进度(88, '解压', '正在解开技能包')
    const 详情 = await 导入技能压缩包(`${清洗ID(名称, 'market-skill')}.zip`, 缓冲, { 来源: '市场' })
    报进度(94, '写入', '正在写入本机技能库')
    return 完成技能安装(详情, 市场展示)
  }
  const 详情 = 导入技能原文(缓冲.toString('utf8'), 建议文件, undefined, undefined, { 来源: '市场' })
  报进度(94, '写入', '正在写入本机技能库')
  return 完成技能安装(详情, 市场展示)
}

export async function 搜索专家市场(
  市场id: string,
  关键词: string,
  分类?: string,
  选项?: 技能市场查询
): Promise<专家市场结果> {
  return 搜索专家(取市场(市场id), 关键词, 分类, 选项)
}

async function 完成专家安装(项: 专家市场条目, 展示?: 安装展示): Promise<专家个性信息> {
  if (!项.可安装) throw new Error(项.不可安装原因 || '该客卿没有可安装的提示词')
  报进度(60, '本地化', '正在整理客卿信息')
  const 展示名称 = 文本(展示?.名称).slice(0, 40)
  const 展示简介 = 文本(展示?.简介).slice(0, 500)
  const 中文 = 展示名称 ? { 名称: 展示名称, 简介: 展示简介 || 项.简介 } : await 本地化安装文本(项.名称, 项.简介)
  const 已有 = 列出专家个性().find((值) => 值.类型 === '专家' && 值.名称.trim() === 中文.名称.trim())
  if (已有) throw new Error(`客卿「${已有.名称}」已在库中；请先删除或重命名后再安装`)
  报进度(92, '保存', '正在写入本机客卿库')
  return 保存专家个性({
    类型: '专家',
    名称: 中文.名称,
    描述: 中文.简介,
    提示词: 项.提示词,
    标签: [...(展示?.分类?.length ? 展示.分类 : [...项.分类, ...项.标签])].join('、').slice(0, 200),
    图标: 文本(展示?.图标) || 项.图标 || '🧭',
    // 客卿提示词会在下一轮系统提示里注入；安装即启用，用户不需要再手动开一次
    启用: true,
    来源: '市场'
  })
}

export async function 安装市场专家(市场id: string, 条目id: string, 展示?: 安装展示): Promise<专家个性信息> {
  const 配置 = 取市场(市场id)
  if (配置.内容类型 !== '专家') throw new Error(`${配置.名称} 不是客卿市场`)

  报进度(20, '读取', '正在读取客卿条目')
  if (配置.协议 === 'SkillHub') {
    const 地址 = 请求根(配置, `api/v1/skillsets/${encodeURIComponent(条目id)}`)
    const 详情 = await 取JSON<Record<string, unknown>>(地址.toString(), 配置)
    const 项 = 取SkillHub专家条目(详情, 配置)
    if (!项) throw new Error('客卿条目格式不完整')
    return 完成专家安装(项, 展示)
  }
  if (配置.协议 !== '标准 JSON') throw new Error(`${配置.名称} 暂不支持客卿安装`)

  const 原始 = await 取JSON<unknown>(标准JSON地址(配置, ''), 配置)
  const 项组 = 取数组(原始)
  const 目标 = 项组.find((项, 序) => 标准专家条目(配置, 项, 序)?.id === 条目id)
  if (!目标) throw new Error('客卿条目不存在，可能已被移除')
  const 项 = 标准专家条目(配置, 目标, 项组.indexOf(目标))
  if (!项) throw new Error('客卿条目格式不完整')
  return 完成专家安装(项, {
    ...展示,
    图标: 文本(展示?.图标) || 项.图标 || 市场图标(目标, 配置.地址)
  })
}

interface 专家包成员 {
  slug: string
  命名空间?: string
}

/** 专家包详情里携带的成员技能；优先用带命名空间的 skills，旧数据回退 skillSlugs */
function 取专家包成员(详情: Record<string, unknown>): 专家包成员[] {
  const 结果: 专家包成员[] = []
  if (Array.isArray(详情.skills)) {
    for (const 项 of 详情.skills) {
      if (!项 || typeof 项 !== 'object') continue
      const 记录 = 项 as Record<string, unknown>
      const slug = 文本(记录.slug)
      if (slug) 结果.push({ slug, 命名空间: 文本(记录.namespace) || undefined })
    }
  }
  if (!结果.length && Array.isArray(详情.skillSlugs)) {
    for (const 项 of 详情.skillSlugs) {
      const slug = 文本(项)
      if (slug) 结果.push({ slug })
    }
  }
  return 结果.filter((项, 序) => 结果.findIndex((其他) => 其他.slug === 项.slug) === 序).slice(0, 8)
}

/** 下载 SkillHub 成员技能并取出 SKILL.md 正文；压缩包、纯文本都支持 */
async function 取SkillHub技能正文(
  配置: 外部市场配置,
  成员: 专家包成员,
  进度?: (已读: number, 总长: number) => void
): Promise<string> {
  const 地址 = 请求根(配置, 'api/v1/download')
  地址.searchParams.set('slug', 成员.slug)
  if (成员.命名空间) 地址.searchParams.set('namespace', 成员.命名空间)
  地址.searchParams.set('source', 'dsh')
  const 缓冲 = await 下载技能包(地址.toString(), 配置, `下载客卿成员「${成员.slug}」`, 进度)
  if (缓冲[0] === 0x50 && 缓冲[1] === 0x4b) {
    const JSZip = (await import('jszip')).default
    let 压缩包: Awaited<ReturnType<typeof JSZip.loadAsync>>
    try {
      压缩包 = await JSZip.loadAsync(缓冲)
    } catch {
      throw new Error(`客卿成员「${成员.slug}」压缩包无法读取`)
    }
    const 候选 = Object.entries(压缩包.files).filter(([路径, 项]) => !项.dir && /(^|\/)skill\.md$/i.test(路径))
    if (!候选.length) throw new Error(`客卿成员「${成员.slug}」压缩包内未找到 SKILL.md`)
    return (await 候选[0][1].async('string')).replace(/\r\n/g, '\n').trim()
  }
  return 缓冲.toString('utf8').replace(/\r\n/g, '\n').trim()
}

/** 拆出 frontmatter 与正文；description 支持 YAML 的 >- 多行写法 */
function 拆技能头(原文: string): { 头: Record<string, string>; 正文: string } {
  const 文 = 原文.trim()
  if (!文.startsWith('---')) return { 头: {}, 正文: 文 }
  const 结束 = 文.indexOf('\n---', 3)
  if (结束 < 0) return { 头: {}, 正文: 文 }
  const 头: Record<string, string> = {}
  let 当前键 = ''
  let 收集: string[] = []
  const 收尾 = () => {
    if (!当前键) return
    头[当前键] = 收集.map((项) => 项.trim()).filter(Boolean).join(' ')
    当前键 = ''
    收集 = []
  }
  for (const 行 of 文.slice(3, 结束).split(/\r?\n/)) {
    const 序 = 行.indexOf(':')
    if (序 > 0 && !/^\s/.test(行)) {
      收尾()
      const 键 = 行.slice(0, 序).trim().toLowerCase()
      let 值 = 行.slice(序 + 1).trim()
      if (['>-', '>', '|', '|-'].includes(值)) 值 = ''
      if ((值.startsWith('"') && 值.endsWith('"')) || (值.startsWith("'") && 值.endsWith("'"))) 值 = 值.slice(1, -1)
      当前键 = 键
      收集 = 值 ? [值] : []
    } else if (/^\s/.test(行) && 当前键) {
      收集.push(行)
    }
  }
  收尾()
  return { 头, 正文: 文.slice(结束 + 4).trim() }
}

/** 把成员技能的 SKILL.md 转成一位客卿的资料 */
function 技能转客卿(原文: string, 兜底名: string): { 名称: string; 描述: string; 提示词: string } {
  const { 头, 正文 } = 拆技能头(原文)
  const 标题 = 正文.match(/^#\s+(.+)$/m)?.[1]?.trim() || ''
  const 标题名 = 标题.split(/\s+[-–—]\s+/)[0].trim()
  const 名称 = 清洗名称(标题名 || 头.name, 兜底名)
  const 首段 = 正文
    .split(/\n\s*\n/)
    .map((项) => 项.replace(/^#+\s*/, '').trim())
    .find((项) => 项 && !项.startsWith('```'))
  const 描述 = (头.description || 首段 || '来自 SkillHub 专家包').replace(/\s+/g, ' ').trim().slice(0, 240)
  return { 名称, 描述, 提示词: (正文 || 原文).slice(0, 3000) }
}

/**
 * 一键把 SkillHub 专家包变成客卿团：
 * 包本身作为团长，包内每个成员技能各成一位客卿，再保存为并行编排的客卿团。
 */
export async function 安装市场专家团(市场id: string, 条目id: string, 展示?: 安装展示): Promise<专家团生成结果> {
  const 配置 = 取市场(市场id)
  if (配置.内容类型 !== '专家') throw new Error(`${配置.名称} 不是客卿市场`)
  if (配置.协议 !== 'SkillHub') throw new Error(`${配置.名称} 暂不支持一键变成客卿团`)

  const 地址 = 请求根(配置, `api/v1/skillsets/${encodeURIComponent(条目id)}`)
  报进度(10, '读取', '正在读取专家包')
  const 详情 = await 取JSON<Record<string, unknown>>(地址.toString(), 配置)
  const 包 = 取SkillHub专家条目(详情, 配置)
  if (!包) throw new Error('客卿条目格式不完整')
  const 成员们 = 取专家包成员(详情)
  if (!成员们.length) throw new Error('这个专家包没有可拆分的成员技能，无法成团')

  报进度(16, '本地化', '正在准备客卿团信息')
  const 展示名称 = 文本(展示?.名称).slice(0, 40)
  const 展示简介 = 文本(展示?.简介).slice(0, 500)
  const 中文 = 展示名称 ? { 名称: 展示名称, 简介: 展示简介 || 包.简介 } : await 本地化安装文本(包.名称, 包.简介)
  const 团队名 = 中文.名称.slice(0, 40)
  if (列出专家团().some((项) => 项.名称.trim() === 团队名)) {
    throw new Error(`客卿团「${团队名}」已在库中；请先删除后再安装`)
  }

  const 图标 = 文本(展示?.图标) || 包.图标 || ''
  let 新增客卿 = 0
  const 复用或新建 = (名称: string, 描述: string, 提示词: string): string => {
    const 已有 = 列出专家个性().find((项) => 项.类型 === '专家' && 项.名称.trim() === 名称.trim())
    if (已有) return 已有.id
    const 新 = 保存专家个性({
      类型: '专家',
      名称,
      描述,
      提示词,
      标签: '客卿团',
      图标: 图标 || '🧭',
      启用: false,
      来源: '市场'
    })
    新增客卿 += 1
    return 新.id
  }

  const 团长id = 复用或新建(团队名, 中文.简介, 包.提示词)
  // 成员技能并行下载（最多 3 路），单个失败只跳过该成员，不再拖垮整团
  const 正文组: string[] = new Array(成员们.length).fill('')
  let 完成数 = 0
  let 下一位 = 0
  const 工人 = async (): Promise<void> => {
    while (true) {
      const 序 = 下一位
      下一位 += 1
      if (序 >= 成员们.length) return
      const 成员 = 成员们[序]
      try {
        正文组[序] = await 取SkillHub技能正文(配置, 成员, (已读, 总长) => {
          const 包进度 = 总长 > 0 ? Math.min(1, 已读 / 总长) : 0
          报进度(20 + ((完成数 + 包进度) / 成员们.length) * 70, '成团', `正在读取成员 ${序 + 1}/${成员们.length}`)
        })
      } catch {
        正文组[序] = ''
      } finally {
        完成数 += 1
        报进度(20 + (完成数 / 成员们.length) * 70, '成团', `已处理 ${完成数}/${成员们.length} 位成员`)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, 成员们.length) }, () => 工人()))
  if (!正文组.some(Boolean)) throw new Error('客卿成员读取失败，请检查网络后重试')

  报进度(92, '保存', '正在保存客卿团')
  const 成员ids: string[] = []
  for (let 序 = 0; 序 < 成员们.length; 序 += 1) {
    const 正文 = 正文组[序]
    if (!正文) continue
    const 客卿 = 技能转客卿(正文, 成员们[序].slug)
    const id = 复用或新建(客卿.名称, 客卿.描述, 客卿.提示词)
    if (id !== 团长id && !成员ids.includes(id)) 成员ids.push(id)
  }
  if (!成员ids.length) throw new Error('专家包成员都已在库中，无法再组成新的客卿团')

  const 团队 = 保存专家团({
    名称: 团队名,
    描述: 中文.简介,
    团长id,
    成员ids,
    编排: '并行',
    // 客卿团只有用户主动选择才会运行，安装即启用；避免装完停在停用态用不了
    启用: true
  })
  return { 团队, 成员数: 成员ids.length, 新增客卿 }
}

export async function 搜索插件市场(
  市场id: string,
  关键词: string,
  筛选?: string,
  选项?: 技能市场查询
): Promise<插件市场结果> {
  return 搜索插件(取市场(市场id), 关键词, 筛选, 选项)
}

/**
 * 技能型 SkillHub 插件：仓库根目录带 SKILL.md，可直接导入本机功法库。
 * 只读取根 SKILL.md，不执行插件包里的 node 代码；这样既能用上技能，又不把 DSH 运行时伪装成 MCP。
 */
async function 安装技能型插件(
  市场: 外部市场配置,
  条目: 插件市场条目,
  展示?: 安装展示
): Promise<插件安装结果> {
  const 全名 = 条目.id.trim()
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(全名)) throw new Error('技能型插件缺少合法的 owner/repo 标识')
  const 目标名称 = 文本(展示?.名称)
  if (目标名称 && 列出技能().some((项) => 项.name.trim() === 目标名称.trim())) {
    throw new Error(`功法「${目标名称}」已在库中；请先删除或重命名后再安装`)
  }
  报进度(24, '读取', '正在读取仓库中的 SKILL.md')
  const 地址 = `https://api.github.com/repos/${全名}/contents/SKILL.md?ref=HEAD`
  let 详情: { content?: string; encoding?: string; size?: number; type?: string }
  try {
    详情 = await 取JSON<{ content?: string; encoding?: string; size?: number; type?: string }>(地址, 市场)
  } catch (错误) {
    throw new Error(`读取 GitHub 仓库根目录 SKILL.md 失败：${错误 instanceof Error ? 错误.message : '网络不可达'}`)
  }
  if (详情.type && 详情.type !== 'file') throw new Error('该仓库根目录没有可读取的 SKILL.md')
  const 大小 = Number(详情.size) || 0
  if (大小 > 1024 * 1024) throw new Error('SKILL.md 超过 1MB 上限，已拒绝导入')
  const 原文 = Buffer.from(String(详情.content || ''), String(详情.encoding || 'base64') as BufferEncoding)
    .toString('utf8')
    .replace(/\r\n/g, '\n')
    .trim()
  if (!原文) throw new Error('SKILL.md 内容为空，无法导入')
  const 中文 = 目标名称
    ? { 名称: 目标名称, 简介: 文本(展示?.简介) || 条目.简介 }
    : await 本地化安装文本(条目.名称, 条目.简介)
  const 同意 = await 请求市场确认({
    title: `导入技能型插件「${中文.名称}」`,
    detail: `来源：${条目.市场名称 || 市场.名称} · ${全名}\n将读取仓库根目录的 SKILL.md（约 ${Math.max(1, Math.round(大小 / 1024))} KB），导入本机功法库并启用。\n\n该插件是 DSH 插件包，但根目录同时提供了标准 SKILL.md；本次只导入技能正文，不安装或执行 DSH 运行时。`,
    risk: '第三方技能未经签名校验；技能正文和脚本可能包含外部指令。只在确认来源可信时导入。',
    kind: 'other',
    会话id: '市场安装',
    类别: `市场插件技能:${条目.id}`
  })
  if (!同意) throw new Error('已取消安装：本次未获批准')
  报进度(72, '导入', '正在写入本机功法库')
  const 导入 = await 导入技能原文(原文, `${清洗ID(中文.名称, `plugin-skill-${Date.now()}`)}.md`, undefined, undefined, {
    来源: '市场'
  })
  const 技能 = await 完成技能安装(导入, {
    ...展示,
    名称: 中文.名称,
    简介: 中文.简介,
    图标: 文本(展示?.图标) || 条目.图标
  })
  return {
    ok: true,
    message: `已将「${技能.name}」作为技能导入并启用；未安装 DSH 运行时`,
    配置: { 名称: 技能.name, 传输: 'stdio', 命令: '', 参数: [], 地址: '', 环境变量: {}, 启用: false },
    已存在: false,
    技能
  }
}

/**
 * 安装插件市场条目到本机 MCP。
 * 条目由界面在搜索结果中带回，后端重新校验市场归属和可添加状态，不直接执行远端代码。
 */
export async function 安装市场插件(
  市场id: string,
  条目id: string,
  启用 = false,
  条目?: 插件市场条目,
  展示?: 安装展示
): Promise<插件安装结果> {
  const 市场 = 取市场(市场id)
  if (市场.内容类型 !== '插件' && 市场.内容类型 !== '工具' && 市场.内容类型 !== '连接器') throw new Error(`${市场.名称} 不是插件、工具或传音市场`)
  报进度(20, '校验', '正在校验法宝条目')
  if (!条目 || 条目.id !== 条目id) throw new Error('插件条目已失效，请重新搜索后再安装')
  if (条目.市场id && 条目.市场id !== 市场.id) throw new Error('插件条目与目标市场不匹配，已拒绝安装')
  if (条目.安装形态 === '技能') return 安装技能型插件(市场, 条目, 展示)
  if (!条目.可添加 && 条目.不可添加原因) throw new Error(条目.不可添加原因)
  if (!条目.配置) throw new Error('该插件没有可安装的 MCP 配置')
  报进度(45, '本地化', '正在整理法宝信息')
  const 展示名称 = 文本(展示?.名称).slice(0, 40)
  const 展示简介 = 文本(展示?.简介).slice(0, 500)
  const 中文 = 展示名称 ? { 名称: 展示名称, 简介: 展示简介 || 条目.简介 } : await 本地化安装文本(条目.名称, 条目.简介)
  const 启动方式 =
    条目.配置.传输 === 'http'
      ? `远程地址：${条目.配置.地址}`
      : `本机命令：${条目.配置.命令} ${(条目.配置.参数 || []).join(' ')}`.trim()
  const 同意 = await 请求市场确认({
    title: `安装市场法宝「${中文.名称}」`,
    detail: `来源：${条目.市场名称 || 市场.名称}（${市场id}）\n${启动方式}\n\n该条目没有发布者签名可供校验；安装后不会自动获得 MCP 执行权限，仍需你在设置里手动打开 MCP 总开关。`,
    risk: '第三方 MCP 插件会在本机启动进程或连接远程服务，具备读写文件与执行命令的能力。只在确认来源可信时安装。',
    kind: 'other',
    会话id: '市场安装',
    类别: `市场插件:${条目id}`
  })
  if (!同意) throw new Error('已取消安装：本次未获批准')
  报进度(90, '保存', '正在写入本机法宝配置')
  return 安装本机插件(
    中文.名称,
    {
      ...条目.配置,
      图标: 文本(展示?.图标) || 条目.图标 || 条目.配置.图标,
      来源: '市场',
      市场名称: 条目.市场名称,
      描述: 中文.简介 || 条目.简介,
      分类: 展示?.分类?.length ? 展示.分类 : 条目.配置.分类
    },
    Boolean(启用)
  )
}

/** 识别用户填写的市场网址；已知站点走专用适配器，其余按标准 JSON 索引校验。 */
function 识别市场网址(网址: string, 内容类型: 市场内容类型): { 协议: 市场接入协议; 地址: string; 名称: string } {
  let 源: URL
  try {
    源 = new URL(网址)
  } catch {
    throw new Error('市场网址不完整，请填写以 http:// 或 https:// 开头的完整地址')
  }
  if (源.protocol !== 'http:' && 源.protocol !== 'https:') throw new Error('市场网址必须是 http:// 或 https:// 地址')
  const 主机 = 源.hostname.toLowerCase()
  const 是SkillHub = 主机 === 'skillhub.cn' || 主机.endsWith('.skillhub.cn')
  const 是ClawHub = 主机 === 'clawhub.ai' || 主机.endsWith('.clawhub.ai')
  const 是MCP = 主机 === 'registry.modelcontextprotocol.io' || 主机.endsWith('.registry.modelcontextprotocol.io')
  const 是AISkillfy = 主机 === 'aiskillfy.com' || 主机.endsWith('.aiskillfy.com')

  if (是AISkillfy) {
    if (内容类型 !== '技能') throw new Error('AISkillfy 属于功法市场，请到「功法」页添加')
    return { 协议: 'AISkillfy', 地址: 'https://api.aiskillfy.com/api/v1', 名称: 'AISkillfy' }
  }

  if (是SkillHub) {
    const 专家页 = /^\/skillspackage(?:\/|$)/i.test(源.pathname)
    const 插件页 = /^\/plugins(?:\/|$)/i.test(源.pathname)
    if (专家页) {
      if (内容类型 !== '专家') throw new Error('SkillHub 专家包属于客卿市场，请到「客卿」页添加')
      return { 协议: 'SkillHub', 地址: 'https://api.skillhub.cn', 名称: 'SkillHub 客卿' }
    }
    if (插件页) {
      if (内容类型 !== '插件') throw new Error('SkillHub 插件广场属于法宝市场，请到「法宝」页添加')
      return { 协议: 'SkillHub', 地址: 'https://api.skillhub.cn', 名称: 'SkillHub 插件' }
    }
    if (内容类型 === '专家') {
      throw new Error('这是 SkillHub 技能广场，属于功法市场；客卿请填 https://skillhub.cn/skillspackage')
    }
    if (内容类型 === '插件') {
      throw new Error('这是 SkillHub 技能广场，属于功法市场；插件请填 https://skillhub.cn/plugins')
    }
    if (内容类型 !== '技能') throw new Error('SkillHub 只提供功法、法宝与客卿市场，请到对应页签添加')
    return { 协议: 'SkillHub', 地址: 'https://api.skillhub.cn', 名称: 'SkillHub' }
  }
  if (是ClawHub) return { 协议: 'ClawHub', 地址: 'https://clawhub.ai', 名称: 'ClawHub' }
  if (是MCP) return { 协议: 'MCP Registry', 地址: 'https://registry.modelcontextprotocol.io', 名称: 'MCP Registry' }
  if (内容类型 === '技能' || 内容类型 === '插件' || 内容类型 === '连接器' || 内容类型 === '专家') {
    const 名称 = 主机.replace(/^www\./, '') || '外部市场'
    return { 协议: '标准 JSON', 地址: 规范地址(网址), 名称 }
  }
  throw new Error(`${内容类型}市场暂不支持通过网址接入，请使用标准 JSON 索引`)
}

export async function 接入外部市场(输入: 外部市场网址接入): Promise<外部市场接入结果> {
  const 内容类型 = 输入.内容类型
  if (内容类型 !== '技能' && 内容类型 !== '插件' && 内容类型 !== '连接器' && 内容类型 !== '专家') {
    throw new Error('当前版本只能接入功法、法宝、传音和客卿市场')
  }
  const 识别 = 识别市场网址(String(输入.网址 || '').trim(), 内容类型)
  const 名称 = 清洗名称(输入.名称, 识别.名称)
  const 地址 = 规范地址(识别.地址)
  // 未知站点先按标准 JSON 试；页面里能解析出技能卡时改判网页目录，用户不必自己选协议
  const 协议 =
    识别.协议 === '标准 JSON' && 内容类型 === '技能' && (await 探测网页目录(地址, 输入.令牌 || '', 输入.请求头 || ''))
      ? '网页目录'
      : 识别.协议
  const 写入: 外部市场写入 = {
    名称,
    协议,
    内容类型,
    地址,
    令牌: 输入.令牌,
    请求头: 输入.请求头,
    备注: '从市场网址接入'
  }
  const 现有 = 全部市场().find(
    (项) =>
      项.协议 === 协议 &&
      项.内容类型 === 内容类型 &&
      项.地址.replace(/\/+$/, '').toLowerCase() === 地址.toLowerCase()
  )
  if (现有) {
    return {
      配置: 显示市场(现有),
      市场: 列出外部市场(),
      测试: { ok: true, 条数: 0, 说明: '该市场已在列表中，无需重复添加' },
      已存在: true,
      说明: `「${现有.名称}」已在外部市场列表中`
    }
  }

  const 测试 = await 测试外部市场(写入)
  if (!测试.ok) throw new Error(测试.说明)
  const 市场 = 保存外部市场(写入)
  // 同一站点允许按内容类型各存一条，名称可能相同；这里用「类型 + 协议 + 地址」定位新记录
  const 配置 =
    市场.find(
      (项) =>
        项.内容类型 === 内容类型 &&
        项.协议 === 协议 &&
        项.地址.replace(/\/+$/, '').toLowerCase() === 地址.replace(/\/+$/, '').toLowerCase()
    ) || 市场.find((项) => 项.名称.toLowerCase() === 名称.toLowerCase())
  if (!配置) throw new Error('市场已接入，但未能读取新配置；请刷新市场列表')
  return {
    配置,
    市场,
    测试,
    已存在: false,
    说明: `已添加「${名称}」；市场目录共 ${测试.条数} 条，列表按页加载`
  }
}

export async function 测试外部市场(输入: 外部市场写入): Promise<市场接入测试结果> {
  try {
    const 旧 = 输入.id ? 全部市场().find((项) => 项.id === 文本(输入.id)) : undefined
    const 配置 = 规范配置({ ...输入, id: 输入.id || 'test-market' }, 旧)
    if (配置.内容类型 === '技能') {
      const 结果 = await 搜索技能(配置, '', '')
      return { ok: true, 说明: `连接成功，当前返回 ${结果.总数} 条技能`, 条数: 结果.总数 }
    }
    if (配置.内容类型 === '专家') {
      const 结果 = await 搜索专家(配置, '', '')
      return { ok: true, 说明: `连接成功，当前返回 ${结果.总数} 条客卿`, 条数: 结果.总数 }
    }
    const 结果 = await 搜索插件(配置, '', '全部')
    return { ok: true, 说明: `连接成功，当前返回 ${结果.总数} 条${配置.内容类型}`, 条数: 结果.总数 }
  } catch (错误) {
    return { ok: false, 说明: 错误 instanceof Error ? 错误.message : String(错误), 条数: 0 }
  }
}

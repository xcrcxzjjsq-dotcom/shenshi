/**
 * 内库（原能力面）。
 *
 * 四个页签：功法、客卿、法宝、连接器。
 * 功法/客卿/法宝都以「多个外接市场」为主视图：
 * - 默认直接展示当前页签排首的市场，不再保留推荐聚合页；
 * - 每个市场单独一张签，支持分类、小卡片、详情弹层与一键安装；
 * - 已安装切换到本机库，添加入口提供上传、手动新建和 AI 创造。
 *
 * 连接器复用现有连接器管理与 MCP 市场，不重新发明协议。
 */
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import type {
  专家个性信息,
  专家个性写入,
  专家市场条目,
  技能信息,
  技能写入,
  技能详情,
  技能市场条目,
  连接器信息,
  外部市场配置,
  外部市场写入,
  外部市场接入结果,
  插件市场条目,
  外部插件配置,
  汇聚资源类型,
  市场安装进度
} from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 连接器面 } from './连接器面'
import { 专家团面 } from './专家团页'
import { 错误文本 } from './反馈'
import { 确认 } from '../组件/确认框'
import { 反馈提示 } from '../组件/提示框'
import { 加载失败, 载入占位 } from './状态块'
import { 网站导入, type 导入类型 } from './网站导入'
import { 市场接入 } from './市场接入'
import { 页面路径条 } from './页面路径条'

const 常见词中文: Record<string, string> = {
  all: '全部',
  agents: '智能体',
  agent: '智能体',
  knowledge: '知识',
  security: '安全',
  integrations: '集成',
  integration: '集成',
  productivity: '效率',
  communication: '沟通',
  lifestyle: '生活',
  research: '研究',
  automation: '自动化',
  creative: '创意',
  other: '其他',
  development: '开发',
  developer: '开发者',
  tools: '工具',
  tool: '工具',
  data: '数据',
  database: '数据库',
  api: '接口',
  web: '网页',
  browser: '浏览器',
  search: '搜索',
  writing: '写作',
  design: '设计',
  media: '媒体',
  video: '视频',
  audio: '音频',
  image: '图像',
  images: '图像',
  office: '办公',
  finance: '金融',
  business: '商业',
  marketing: '营销',
  education: '教育',
  science: '科研',
  medical: '医疗',
  health: '健康',
  travel: '旅行',
  music: '音乐',
  game: '游戏',
  games: '游戏',
  social: '社交',
  email: '邮件',
  cloud: '云服务',
  devops: '运维',
  testing: '测试',
  qa: '测试',
  monitoring: '监控',
  analytics: '分析',
  ai: '人工智能',
  llm: '大模型',
  mcp: 'MCP',
  plugin: '插件',
  skill: '技能',
  expert: '专家',
  connector: '灵脉'
}

function 中文分类(项: string, 兜底 = 项): string {
  return 常见词中文[项.trim().toLowerCase()] || 兜底
}

export type 能力页签 = '功法' | '客卿' | '法宝' | '连接器'

type 状态筛 = '全部' | '已启用' | '已停用'
type 排序 = '综合' | '下载量' | '最新' | '收藏'
type 添加工序 = '' | '上传' | 'AI' | '粘贴'
type 客卿子 = '客卿' | '客卿团'

const 页签们: 能力页签[] = ['功法', '法宝', '客卿', '连接器']

const 页签文案: Record<能力页签, { 条目: string; 市场: string; 添加: string; 装: string; 原名: string }> = {
  功法: { 条目: '技能', 市场: '技能市场', 添加: '添加技能', 装: '已安装', 原名: '功法' },
  客卿: { 条目: 'Agent', 市场: 'Agent 市场', 添加: '添加 Agent', 装: '已安装', 原名: '客卿' },
  法宝: { 条目: '插件', 市场: '插件市场', 添加: '添加插件', 装: '已安装', 原名: '法宝' },
  连接器: { 条目: '连接器', 市场: '连接器市场', 添加: '添加连接器', 装: '已接通', 原名: '灵脉' }
}

function 图形({ 名, 大 = false }: { 名: string; 大?: boolean }) {
  const 尺 = 大 ? 18 : 15
  const 路径: Record<string, ReactNode> = {
    功法: <><path d="M5 4.5h7.5A2.5 2.5 0 0 1 15 7v9H7A2 2 0 0 1 5 5z" /><path d="M8.5 4.5v11.5" /></>,
    客卿: <><circle cx="10" cy="7" r="3" /><path d="M4.5 16.5c.8-3 2.5-4.5 5.5-4.5s4.7 1.5 5.5 4.5" /></>,
    法宝: <><path d="m10 3 1.7 4.1 4.3.4-3.3 2.9 1 4.2-4.7-2.6-4.7 2.6 1-4.2L3.9 7.5l4.4-.4Z" /></>,
    连接器: <><circle cx="6" cy="6" r="2.2" /><circle cx="14" cy="14" r="2.2" /><path d="M8 7.2l4 4.3M14 6v3.5h-3" /></>,
    上传: <><path d="M10 14V4m0 0-4 4m4-4 4 4" /><path d="M4 13v3h12v-3" /></>,
    网站: <><circle cx="10" cy="10" r="7" /><path d="M3 10h14M10 3c2.5 2.3 2.5 11.7 0 14M10 3c-2.5 2.3-2.5 11.7 0 14" /></>,
    AI: <><path d="m10 3 1.2 3.8L15 8l-3.8 1.2L10 13l-1.2-3.8L5 8l3.8-1.2Z" /><path d="M15 13v4M13 15h4" /></>,
    粘贴: <><rect x="6" y="5" width="9" height="12" rx="2" /><path d="M9 5V4h5v1M9 9h4M9 12h4" /></>,
    添加: <><path d="M10 4v12M4 10h12" /></>,
    关闭: <><path d="m5 5 10 10M15 5 5 15" /></>,
    编辑: <><path d="m4 16 1-4 8-8 3 3-8 8Z" /><path d="m12 5 3 3" /></>,
    删除: <><path d="M5 6h10M8 6V4h4v2M7 6l.6 10h4.8L13 6" /></>,
    启停: <><path d="M10 3v7" /><path d="M6 5.5a6 6 0 1 0 8 0" /></>,
    设置: <><circle cx="10" cy="10" r="2.5" /><path d="M10 3.5v2M10 14.5v2M3.5 10h2M14.5 10h2M5.3 5.3l1.4 1.4M13.3 13.3l1.4 1.4M14.7 5.3l-1.4 1.4M6.7 13.3l-1.4 1.4" /></>,
    刷新: <><path d="M15.5 7A6 6 0 1 0 16 12" /><path d="M16 4v3h-3" /></>,
    搜索: <><circle cx="9" cy="9" r="5" /><path d="m13 13 4 4" /></>,
    管理: <><path d="M4 6h12M4 10h12M4 14h12" /><circle cx="7" cy="6" r="1" /><circle cx="12" cy="10" r="1" /><circle cx="9" cy="14" r="1" /></>,
    目录: <><path d="M3.5 6.5h5l1.5 2h6v7h-12z" /></>,
    收起: <><path d="m5 12 5-5 5 5" /></>,
    展开: <><path d="m5 8 5 5 5-5" /></>
  }
  return (
    <svg className="x-内库图标" width={尺} height={尺} viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {路径[名] || 路径.添加}
    </svg>
  )
}

function 是图标地址(值: string): boolean {
  return /^(https?:|data:image\/)/i.test(值) || /\.(png|jpe?g|webp|svg|ico)(?:$|\?)/i.test(值)
}

const 图标数据缓存 = new Map<string, string>()

function 图标块({ 值, 名称, 大 = false }: { 值?: string; 名称: string; 大?: boolean }) {
  const 原值 = String(值 || '').trim()
  const 字 = 名称.trim().slice(0, 1) || '·'
  const [数据, 设数据] = useState(() => /^data:image\//i.test(原值) ? 原值 : 图标数据缓存.get(原值) || '')
  const [图坏, 设图坏] = useState(false)
  const 图Ref = useRef<HTMLSpanElement | null>(null)
  const [可见, 设可见] = useState(() => Boolean(数据) || typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (可见) return
    const 元素 = 图Ref.current
    if (!元素) return
    const 观察器 = new IntersectionObserver(
      (条目) => {
        if (条目.some((条) => 条.isIntersecting)) {
          设可见(true)
          观察器.disconnect()
        }
      },
      { rootMargin: '240px' }
    )
    观察器.observe(元素)
    return () => 观察器.disconnect()
  }, [可见])
  useEffect(() => {
    if (!可见 || !/^https?:\/\//i.test(原值) || 数据) return
    let 仍需要 = true
    void 桥.内库.图标(原值).then((结果) => {
      if (!结果 || !仍需要) return
      图标数据缓存.set(原值, 结果)
      设数据(结果)
    }).catch(() => undefined)
    return () => { 仍需要 = false }
  }, [可见, 原值, 数据])
  return (
    <span ref={图Ref} className={`x-内库图${大 ? ' x-内库图大' : ''}`} data-色={图标色(名称)}>
      {数据 && !图坏 ? <img src={数据} alt="" onError={() => { 图标数据缓存.delete(原值); 设图坏(true) }} /> : null}
      <b>{原值 && !是图标地址(原值) ? 原值 : 字}</b>
    </span>
  )
}

/** 把搜索词命中的第一段标出来，方便从全局搜索跳进来时一眼看到 */
function 高亮词(文本: string, 词: string): ReactNode {
  const 值 = 词.trim()
  if (!值) return 文本
  const 位置 = 文本.toLocaleLowerCase('zh').indexOf(值.toLocaleLowerCase('zh'))
  if (位置 < 0) return 文本
  return (
    <>
      {文本.slice(0, 位置)}
      <mark className="x-能力命中">{文本.slice(位置, 位置 + 值.length)}</mark>
      {文本.slice(位置 + 值.length)}
    </>
  )
}

interface 市场卡 {
  键: string
  标识: string
  名称: string
  简介: string
  作者: string
  版本: string
  分类: string[]
  标签: string[]
  下载量: number
  星标: number
  热度?: { 下载量?: number; 星标?: number }
  来源: string
  来源地址: string
  市场id: string
  市场名称: string
  图标?: string
  提示词?: string
  成团人数?: number
  可安装: boolean
  原因?: string
  插件?: 插件市场条目
  序号: number
}

/** 已安装条目的详情弹层：名称、头像、介绍、来源与分类标签都沿用市场卡 */
interface 已装详情卡 {
  键: string
  名称: string
  图标?: string
  来源: string
  描述?: string
  分类: string[]
  元信息: Array<[string, string]>
}

/** 标签字段在技能/专家里可能是顿号或逗号分隔的字符串，也可能已是数组 */
function 拆标签(值?: string | string[] | null): string[] {
  if (Array.isArray(值)) return 值.map((项) => String(项 || '').trim()).filter(Boolean).slice(0, 10)
  return String(值 || '')
    .split(/[、,，;；|]/)
    .map((项) => 项.trim())
    .filter(Boolean)
    .slice(0, 10)
}

/** 来源统一成四类，未知旧数据按本地处理 */
function 来源文案(值?: string): string {
  return 值 === '内置' || 值 === '市场' || 值 === '资源站' ? 值 : '本地'
}

function 包类文案(值: string): string {
  const 键 = 值.toLowerCase()
  if (键 === 'remote') return '远程'
  if (键 === 'npm') return 'Node'
  if (键 === 'pypi') return 'Python'
  if (键 === 'oci') return 'Docker'
  if (键 === 'stdiop') return '本地'
  return 值 || '工具'
}

function 技能卡(项: 技能市场条目, 序: number): 市场卡 {
  return {
    键: `${项.市场id}_${项.id}`,
    标识: 项.id,
    名称: 项.名称,
    简介: 项.简介,
    作者: 项.作者,
    版本: 项.版本,
    分类: [...项.分类].filter(Boolean),
    标签: 项.标签,
    下载量: 项.下载量,
    星标: 项.星标,
    热度: 项.热度,
    来源: 项.来源,
    来源地址: 项.来源地址,
    市场id: 项.市场id,
    市场名称: 项.市场名称,
    图标: 项.图标,
    可安装: true,
    序号: 序
  }
}

function 专家卡(项: 专家市场条目, 序: number): 市场卡 {
  return {
    键: `${项.市场id}_${项.id}`,
    标识: 项.id,
    名称: 项.名称,
    简介: 项.简介,
    作者: 项.作者,
    版本: 项.版本,
    分类: [...项.分类].filter(Boolean),
    标签: 项.标签,
    下载量: 项.下载量,
    星标: 项.星标,
    热度: 项.热度,
    来源: 项.来源,
    来源地址: 项.来源地址,
    市场id: 项.市场id,
    市场名称: 项.市场名称,
    图标: 项.图标,
    提示词: 项.提示词,
    成团人数: 项.成团人数,
    可安装: 项.可安装,
    原因: 项.不可安装原因,
    序号: 序
  }
}

function 法宝卡(项: 插件市场条目, 序: number): 市场卡 {
  const 类 = 包类文案(项.包类型)
  const 形态 = 项.安装形态 || (项.可添加 ? 'MCP' : 'DSH')
  const 分类 = 项.分类?.length
    ? [...项.分类]
    : [类, 形态 === 'DSH' ? 'DSH 插件' : 项.传输 === 'http' ? '远程' : '本地']
  return {
    键: `${项.市场id}_${项.id}`,
    标识: 项.id,
    名称: 项.名称,
    简介: 项.简介,
    作者: 项.作者,
    版本: 项.版本,
    分类: 分类.filter((值, 序号, 组) => 值 && 组.indexOf(值) === 序号),
    标签: 项.标签?.length ? 项.标签 : 项.环境变量 || [],
    下载量: 0,
    星标: 0,
    来源: 项.来源,
    来源地址: 项.来源地址,
    市场id: 项.市场id,
    市场名称: 项.市场名称,
    图标: 项.图标,
    可安装: 项.可添加,
    原因: 项.不可添加原因,
    插件: 项,
    序号: 序
  }
}

function 工序说明(工序: 添加工序): string {
  if (工序 === '上传') return '一个入口处理文件、文件夹和压缩包；导入后进入已安装视图，默认停用。'
  if (工序 === 'AI') return '模型生成后写入对应库；法宝只生成预览，保存前必须确认。'
  if (工序 === '粘贴') return '粘贴标准 MCP JSON，解析后先预览，再决定是否安装。'
  return ''
}

/** 安装进度条：市场卡片与详情弹层共用，百分比与阶段直接来自主进程上报 */
function 安装进度条({ 进度, 详细 = false }: { 进度: 市场安装进度 | null; 详细?: boolean }) {
  const 百分比 = Math.max(0, Math.min(100, Math.round(Number(进度?.百分比) || 0)))
  const 阶段 = 进度?.阶段 || '准备'
  const 说明 = 进度?.说明 || ''
  return (
    <div
      className="x-内库装进度"
      data-详={详细 ? '是' : '否'}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={百分比}
      aria-label={`安装进度 ${百分比}%`}
      title={说明 || undefined}
    >
      <div className="x-内库装轨">
        <i style={{ width: `${百分比}%` }} />
      </div>
      <span>{百分比}% · {阶段}</span>
      {详细 && 说明 ? <em>{说明}</em> : null}
    </div>
  )
}

/** 市场归属：法宝与连接器各用各的市场，不串区 */
function 市场属于页签(项: 外部市场配置, 签: 能力页签): boolean {
  if (签 === '功法') return 项.内容类型 === '技能'
  if (签 === '客卿') return 项.内容类型 === '专家'
  if (签 === '连接器') return 项.内容类型 === '连接器'
  return 项.内容类型 === '插件' || 项.内容类型 === '工具'
}

function 空市场(页签: 能力页签): 外部市场写入 {
  const 类型 = 页签 === '功法' ? '技能' : 页签 === '客卿' ? '专家' : 页签 === '连接器' ? '连接器' : '插件'
  const 协议 = 页签 === '功法' ? 'ClawHub' : 页签 === '法宝' || 页签 === '连接器' ? 'MCP Registry' : '标准 JSON'
  return {
    名称: '',
    协议,
    内容类型: 类型,
    地址: '',
    令牌: '',
    请求头: '',
    备注: ''
  }
}

function 市场转草稿(项: 外部市场配置): 外部市场写入 {
  return {
    id: 项.id,
    名称: 项.名称,
    协议: 项.协议,
    内容类型: 项.内容类型,
    地址: 项.地址,
    令牌: 项.令牌,
    请求头: 项.请求头,
    备注: 项.备注
  }
}

function 协议们(页签: 能力页签): 外部市场写入['协议'][] {
  if (页签 === '功法') return ['ClawHub', '网页目录', '标准 JSON']
  if (页签 === '客卿') return ['标准 JSON']
  return ['MCP Registry', '标准 JSON']
}

function 版本比较(甲: string, 乙: string): number {
  return 乙.localeCompare(甲, 'zh-CN', { numeric: true, sensitivity: 'base' })
}

function 版本文案(值: string): string {
  const 版本 = String(值 || '').trim()
  if (!版本 || 版本 === '最新') return 版本 || '—'
  return /^\d/.test(版本) || 版本.startsWith('v') ? (版本.startsWith('v') ? 版本 : `v${版本}`) : 版本
}

function 同名(甲: string, 乙: string): boolean {
  const 清洗 = (值: string) => String(值 || '').toLocaleLowerCase('zh').replace(/[^0-9a-z\u4e00-\u9fa5]/g, '')
  const 一 = 清洗(甲)
  const 二 = 清洗(乙)
  return Boolean(一 && 二 && 一 === 二)
}

function 图标色(名: string): string {
  let 数 = 0
  for (let 位 = 0; 位 < 名.length; 位 += 1) 数 = (数 + 名.charCodeAt(位)) % 5
  return ['松', '黛', '朱', '青', '金'][数]
}

async function 读取目录(目录: FileSystemDirectoryEntry): Promise<File[]> {
  const 读取器 = 目录.createReader()
  const 文件们: File[] = []
  for (let 轮 = 0; 轮 < 8; 轮 += 1) {
    const 批 = await new Promise<FileSystemEntry[]>((解决) => {
      读取器.readEntries((条目) => 解决(条目), () => 解决([]))
    })
    if (!批.length) break
    for (const 条目 of 批) {
      if (条目.isFile) {
        const 文件 = await new Promise<File | null>((解决) => {
          (条目 as FileSystemFileEntry).file((值) => 解决(值), () => 解决(null))
        })
        if (文件) 文件们.push(文件)
      } else if (条目.isDirectory && 文件们.length < 40) {
        文件们.push(...await 读取目录(条目 as FileSystemDirectoryEntry))
      }
    }
  }
  return 文件们.slice(0, 40)
}

async function 读取拖入(数据: DataTransfer): Promise<File[]> {
  const 条目们 = Array.from(数据.items).flatMap((项) => {
    const 条目 = 项.webkitGetAsEntry?.()
    return 条目 ? [条目] : []
  })
  if (条目们.length) {
    const 文件们: File[] = []
    for (const 条目 of 条目们) {
      if (条目.isFile) {
        const 文件 = await new Promise<File | null>((解决) => {
          (条目 as FileSystemFileEntry).file((值) => 解决(值), () => 解决(null))
        })
        if (文件) 文件们.push(文件)
      } else if (条目.isDirectory) {
        文件们.push(...await 读取目录(条目 as FileSystemDirectoryEntry))
      }
    }
    return 文件们
  }
  return Array.from(数据.files)
}

export function 能力面(属性: {
  on打开会话: (会话id: string) => void
  初始页签?: 能力页签
  初始搜索?: string
  搜索键?: number
}) {
  const [页签, 设页签] = useState<能力页签>(属性.初始页签 || '功法')
  const [查询, 设查询] = useState(属性.初始搜索 || '')
  const [排序, 设排序] = useState<排序>('综合')
  const [分类, 设分类] = useState('')
  const [选市场, 设选市场] = useState('')
  // 每个页签记住上次浏览的市场；切回法宝时不再被重置到排首的 MCP Registry
  const 市场记忆 = useRef<Partial<Record<能力页签, string>>>({})
  const [看已安装, 设看已安装] = useState(false)
  const [显示数, 设显示数] = useState(48)
  const [个性们, 设个性们] = useState<专家个性信息[]>([])
  const [技能们, 设技能们] = useState<技能信息[]>([])
  const [连接器们, 设连接器们] = useState<连接器信息[]>([])
  const [插件们, 设插件们] = useState<外部插件配置[]>([])
  const [插件错误, 设插件错误] = useState('')
  const [市场们, 设市场们] = useState<外部市场配置[]>([])
  const [市场条目, 设市场条目] = useState<市场卡[]>([])
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const 设提示 = (文本: string) => 反馈提示(文本)
  const [切换中, 设切换中] = useState('')
  const [安装中, 设安装中] = useState('')
  const [安装进度, 设安装进度] = useState<市场安装进度 | null>(null)
  const [已装详情, 设已装详情] = useState<已装详情卡 | null>(null)
  const 安装键 = useRef('')
  const [市场载入, 设市场载入] = useState(false)
  /** 市场读取耗秒：外部站点慢的时候要给出可见进度，避免看起来像卡死 */
  const [市场等待秒, 设市场等待秒] = useState(0)
  useEffect(() => {
    if (!市场载入) {
      设市场等待秒(0)
      return
    }
    const 起 = Date.now()
    设市场等待秒(0)
    const 计时 = window.setInterval(() => 设市场等待秒(Math.floor((Date.now() - 起) / 1000)), 1000)
    return () => window.clearInterval(计时)
  }, [市场载入])
  const [市场错误, 设市场错误] = useState('')
  const [市场说明, 设市场说明] = useState('')
  const [市场总数, 设市场总数] = useState(0)
  const [下一页, 设下一页] = useState<number | null>(null)
  const [市场分类们, 设市场分类们] = useState<string[]>([])
  const [详情, 设详情] = useState<市场卡 | null>(null)
  const 详情下载数 = 详情?.热度?.下载量 ?? 详情?.下载量 ?? 0
  const 详情星序数 = 详情?.热度?.星标 ?? 详情?.星标 ?? 0
  const [添加开, 设添加开] = useState(false)
  const [添加选择开, 设添加选择开] = useState(false)
  const [添加工序, 设添加工序] = useState<添加工序>('')
  const [客卿子, 设客卿子] = useState<客卿子>('客卿')
  const [市场添加选择开, 设市场添加选择开] = useState(false)
  const [网站市场类型, 设网站市场类型] = useState<导入类型 | null>(null)
  const [添加描述, 设添加描述] = useState('')
  const [法宝原文, 设法宝原文] = useState('')
  const [添加中, 设添加中] = useState('')
  const [添加错误, 设添加错误] = useState('')
  const [市场编辑, 设市场编辑] = useState<外部市场写入 | null>(null)
  const [市场管理开, 设市场管理开] = useState(false)
  const [市场保存中, 设市场保存中] = useState(false)
  const [市场测试中, 设市场测试中] = useState(false)
  const [市场测试结果, 设市场测试结果] = useState('')
  const [插件预览, 设插件预览] = useState<外部插件配置[]>([])
  const [插件保存中, 设插件保存中] = useState(false)
  const [个性草稿, 设个性草稿] = useState<专家个性写入 | null>(null)
  const [技能草稿, 设技能草稿] = useState<技能写入 | null>(null)
  const [编辑中, 设编辑中] = useState(false)
  const [管理提示, 设管理提示] = useState('')
  const [市场中文提示, 设市场中文提示] = useState('')
  const [就绪, 设就绪] = useState(false)
  const [刷新信号, 设刷新信号] = useState(0)
  const [状态筛, 设状态筛] = useState<状态筛>('全部')
  const [拖入中, 设拖入中] = useState(false)
  const 压缩包输入 = useRef<HTMLInputElement | null>(null)
  const 文本输入 = useRef<HTMLInputElement | null>(null)
  const 合并输入 = useRef<HTMLInputElement | null>(null)
  const 刷新锁 = useRef(false)
  const 首轮 = useRef(true)
  const 搜索代 = useRef(0)

  useEffect(() => {
    设页签(属性.初始页签 || '功法')
  }, [属性.初始页签])

  useEffect(() => {
    if (属性.初始搜索 === undefined) return
    设查询(属性.初始搜索)
    设看已安装(Boolean(属性.初始搜索.trim()))
  }, [属性.搜索键])

  useEffect(() => {
    设显示数(48)
  }, [查询, 看已安装, 选市场, 页签])

  const 记住市场 = (id: string) => {
    设选市场(id)
    if (id) 市场记忆.current[页签] = id
  }

  const 切换页签 = (项: 能力页签) => {
    const 候选 =
      市场们.find((市场) => 市场.id === 市场记忆.current[项] && 市场属于页签(市场, 项)) ||
      市场们.find((市场) => 市场属于页签(市场, 项))
    市场记忆.current[项] = 候选?.id || ''
    设页签(项)
    设排序('综合')
    设分类('')
    设选市场(候选?.id || '')
    设看已安装(false)
    设查询('')
    设详情(null)
    设添加开(false)
    设添加选择开(false)
    设添加工序('')
    设市场添加选择开(false)
    设网站市场类型(null)
    设状态筛('全部')
    设提示('')
  }

  const 刷新 = async () => {
    if (刷新锁.current) return
    刷新锁.current = true
    设载入(true)
    设载入错误('')
    try {
      const [个性, 技能, 连接器, 市场] = await Promise.all([
        桥.专家个性.列表(),
        桥.技能.列表(),
        桥.连接器.列表(),
        桥.市场.列表()
      ])
      设个性们(个性)
      设技能们(技能)
      设连接器们(连接器)
      设市场们(市场)
      设就绪(true)
      try {
        设插件们(await 桥.插件.列表())
        设插件错误('')
      } catch (错误) {
        设插件们([])
        设插件错误(错误文本(错误))
      }
      if (!首轮.current) 设刷新信号((旧) => 旧 + 1)
    } catch (错误) {
      设载入错误(错误文本(错误))
    } finally {
      首轮.current = false
      刷新锁.current = false
      设载入(false)
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  // 安装进度只认当前这次安装，避免上一次安装的迟到事件串到新卡片上
  useEffect(() => {
    return 桥.事件.市场安装进度((数据) => {
      if (!安装键.current || 数据.键 !== 安装键.current) return
      设安装进度(数据)
    })
  }, [])

  useEffect(() => {
    if (!个性草稿 && !技能草稿) return
    const 按键 = (事件: KeyboardEvent) => {
      if (!['Escape', 'Esc'].includes(事件.key) || 编辑中) return
      设个性草稿(null)
      设技能草稿(null)
      设管理提示('')
    }
    window.addEventListener('keydown', 按键)
    return () => window.removeEventListener('keydown', 按键)
  }, [个性草稿, 技能草稿, 编辑中])

  useEffect(() => {
    if (!详情) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape' && !安装中) 设详情(null)
    }
    window.addEventListener('keydown', 按键)
    return () => window.removeEventListener('keydown', 按键)
  }, [详情, 安装中])

  const 页签市场们 = 市场们.filter((项) => 市场属于页签(项, 页签))
  const 当前市场 = 页签市场们.find((项) => 项.id === 选市场)
  const 全部分类 = [...new Set([...市场分类们, ...市场条目.flatMap((项) => 项.分类)].filter(Boolean))].sort((甲, 乙) =>
    甲.localeCompare(乙, 'zh-CN')
  )

  useEffect(() => {
    // 推荐页已移除：当前页签默认定位到排首的市场
    if (!页签市场们.length) {
      if (选市场) 设选市场('')
      return
    }
    if (!页签市场们.some((项) => 项.id === 选市场)) {
      const 目标 = 页签市场们.find((项) => 项.id === 市场记忆.current[页签])?.id || 页签市场们[0].id
      设选市场(目标)
      市场记忆.current[页签] = 目标
    } else {
      市场记忆.current[页签] = 选市场
    }
    // 市场列表刷新后校正选项；不依赖数组身份
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [市场们, 页签])

  useEffect(() => {
    if (分类 && !全部分类.includes(分类)) 设分类('')
  }, [市场条目, 分类])

  const 本地化卡 = async (卡们: 市场卡[]): Promise<市场卡[]> => {
    if (!卡们.length) return 卡们
    try {
      const 结果 = await Promise.race([
        桥.内库.本地化(卡们.map((项) => ({
          名称: 项.名称,
          简介: 项.简介,
          分类: 项.分类,
          标签: 项.标签
        }))),
        new Promise<null>((完成) => setTimeout(() => 完成(null), 3500))
      ])
      if (!结果) {
        设市场中文提示('市场已先显示原站文本；中文化超时，本地模型可用后会自动缓存。')
        return 卡们
      }
      let 有未完成 = false
      const 新卡 = 卡们.map((项, 序) => {
        const 译 = 结果[序]
        if (!译) return 项
        if (!译.已本地化) 有未完成 = true
        return {
          ...项,
          名称: 译.名称 || 项.名称,
          简介: 译.简介 || 项.简介,
          分类: (页签 === '法宝' || 页签 === '客卿'
            ? 项.分类?.length
              ? 项.分类
              : 译.分类 || []
            : 译.分类?.length
              ? 译.分类
              : 项.分类
          ).map((类) => 中文分类(类)),
          标签: (译.标签?.length ? 译.标签 : 项.标签).map((签) => 中文分类(签))
        }
      })
      if (有未完成) 设市场中文提示('部分条目来自外部市场，暂无中文简介，已保留原文；点开条目可看完整说明。')
      return 新卡
    } catch (错误) {
      设市场中文提示(`外部条目中文化失败：${错误文本(错误)}`)
      return 卡们
    }
  }

  interface 市场搜索包 {
    卡们: 市场卡[]
    总数: number
    下页: number | null
    可选分类?: string[]
  }

  const 搜索一个市场 = async (市场: 外部市场配置, 词: string, 页码: number): Promise<市场搜索包> => {
    if (页签 === '功法') {
      const 结果 = await 桥.市场.技能搜索(市场.id, 词, undefined, { 页码, 排序 })
      return {
        卡们: 结果.条目.map(技能卡),
        总数: 结果.总数,
        下页: typeof 结果.下页 === 'number' ? 结果.下页 : null
      }
    }
    // 只有 SkillHub 的分类键能直接下推到源站；MCP Registry 的筛选仍是包类型，不能混用中文分类
    const 源分类 = 市场.协议 === 'SkillHub' ? 分类 || undefined : undefined
    if (页签 === '客卿') {
      const 结果 = await 桥.市场.专家搜索(市场.id, 词, 源分类, { 页码 })
      return {
        卡们: 结果.条目.map(专家卡),
        总数: 结果.总数,
        下页: typeof 结果.下页 === 'number' ? 结果.下页 : null,
        可选分类: 结果.可选分类
      }
    }
    const 结果 = await 桥.市场.插件搜索(市场.id, 词, 源分类, { 页码 })
    return {
      卡们: 结果.条目.map(法宝卡),
      总数: 结果.总数,
      下页: typeof 结果.下页 === 'number' ? 结果.下页 : null,
      可选分类: 结果.可选分类
    }
  }

  /** 原站文本先上屏，中文化在后台完成后再按条目键合并，避免切换市场被 3.5 秒翻译拖住 */
  const 后台本地化 = async (卡们: 市场卡[], 代: number) => {
    if (!卡们.length) return
    const 译卡 = await 本地化卡(卡们)
    if (代 !== 搜索代.current) return
    const 映射 = new Map(译卡.map((项) => [项.键, 项]))
    设市场条目((旧) =>
      旧.map((项) => {
        const 译 = 映射.get(项.键)
        if (!译) return 项
        return { ...项, 名称: 译.名称, 简介: 译.简介, 分类: 译.分类, 标签: 译.标签 }
      })
    )
  }

  const 执行市场搜索 = async (追加 = false) => {
    if (看已安装) return
    if (追加 && (!当前市场 || 下一页 === null)) return
    const 代 = ++搜索代.current
    const 词 = 查询.trim()
    const 目标们 = 当前市场 ? [当前市场] : 页签市场们.slice(0, 1)
    const 页码 = 追加 ? Number(下一页) : 1
    设市场错误('')
    设市场说明('')
    设市场中文提示('')
    if (目标们.length === 0) {
      设市场条目([])
      设市场说明(页签 === '客卿' ? '还没有外接 Agent 市场，点「添加市场」接入第一个标准 JSON Agent 市场。' : `还没有${页签文案[页签].市场}，点「添加市场」接入第一个。`)
      设市场总数(0)
      设下一页(null)
      设市场分类们([])
      return
    }
    设市场载入(true)
    try {
      const 结果们 = await Promise.allSettled(目标们.map((市场) => 搜索一个市场(市场, 词, 页码)))
      if (代 !== 搜索代.current) return
      const 新卡: 市场卡[] = []
      const 错误们: string[] = []
      let 总数 = 0
      let 下页: number | null = null
      let 可选分类: string[] = []
      for (let 序号 = 0; 序号 < 结果们.length; 序号 += 1) {
        const 结果 = 结果们[序号]
        if (结果.status === 'fulfilled') {
          新卡.push(...结果.value.卡们)
          可选分类.push(...(结果.value.可选分类 || []))
          if (当前市场 && 目标们.length === 1) {
            总数 = 结果.value.总数
            下页 = 结果.value.下页
          }
        } else {
          错误们.push(`${目标们[序号].名称}：${错误文本(结果.reason)}`)
        }
      }
      const 合并 = 追加
        ? [...市场条目, ...新卡].filter((项, 序, 全部) => 全部.findIndex((值) => 值.键 === 项.键) === 序)
        : 新卡
      设市场条目(合并)
      设市场分类们([...new Set(可选分类.filter(Boolean))])
      if (追加) 设显示数((旧) => Math.max(旧, 合并.length))
      else 设显示数(48)
      void 后台本地化(合并, 代)
      if (当前市场 && 目标们.length === 1) {
        设市场总数(总数)
        设下一页(下页)
      } else {
        设市场总数(合并.length)
        设下一页(null)
      }
      设市场错误(合并.length === 0 && 错误们.length > 0 ? 错误们.slice(0, 3).join('；') : '')
      const 市场名 = 当前市场 ? 当前市场.名称 : `已连接 ${目标们.length} 个${页签文案[页签].市场}`
      const 总量文案 =
        当前市场 && 总数 > 合并.length ? `${合并.length} / ${总数}` : `${合并.length}`
      设市场说明(
        `${市场名} · ${总量文案} 条${错误们.length ? ` · ${错误们.length} 个市场读取失败` : ''}${
          当前市场 && 下页 !== null ? ` · 第 ${页码} 页` : ''
        }`
      )
      if (!合并.length && !错误们.length) 设提示(`市场没有返回${页签文案[页签].条目}条目。`)
    } catch (错误) {
      if (代 === 搜索代.current) 设市场错误(错误文本(错误))
    } finally {
      if (代 === 搜索代.current) 设市场载入(false)
    }
  }

  useEffect(() => {
    if (看已安装) return
    if (页签市场们.length === 0) {
      设市场条目([])
      设市场说明(页签 === '客卿' ? '还没有外接 Agent 市场，点「添加市场」接入第一个标准 JSON Agent 市场。' : `还没有${页签文案[页签].市场}，点「添加市场」接入第一个。`)
      设市场总数(0)
      设下一页(null)
      return
    }
    const 定时 = window.setTimeout(() => void 执行市场搜索(), 200)
    return () => window.clearTimeout(定时)
    // 查询词、市场、页签变化时重新聚合；刷新后的市场对象也允许重搜
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [查询, 页签, 选市场, 看已安装, 市场们, 排序, 分类])

  const 切换技能 = async (技能: 技能信息) => {
    if (切换中) return
    设切换中(`技:${技能.file}`)
    设提示('')
    try {
      await 桥.技能.启用(技能.file, !技能.enabled)
      设技能们((旧) => 旧.map((项) => 项.file === 技能.file ? { ...项, enabled: !技能.enabled } : 项))
      设提示(`已${技能.enabled ? '停用' : '启用'}「${技能.name}」`)
    } catch (错误) {
      设提示(`切换功法失败：${错误文本(错误)}`)
    } finally {
      设切换中('')
    }
  }

  const 切换个性 = async (项: 专家个性信息) => {
    if (切换中) return
    设切换中(`性:${项.id}`)
    设提示('')
    try {
      const 新 = await 桥.专家个性.启用(项.id, !项.启用)
      设个性们((旧) => 旧.map((条) => 条.id === 项.id ? 新 : 条))
      设提示(`已${新.启用 ? '启用' : '停用'}「${项.名称}」`)
    } catch (错误) {
      设提示(`切换 Agent 角色失败：${错误文本(错误)}`)
    } finally {
      设切换中('')
    }
  }

  const 切换法宝 = async (项: 外部插件配置) => {
    if (切换中) return
    设切换中(`宝:${项.名称}`)
    设提示('')
    try {
      const 结果 = await 桥.插件.启用(项.名称, !项.启用)
      设插件们((旧) => 旧.map((条) => 条.名称 === 项.名称 ? 结果.配置 : 条))
      设提示(结果.message)
    } catch (错误) {
      设提示(`切换法宝失败：${错误文本(错误)}`)
    } finally {
      设切换中('')
    }
  }

  const 保存个性 = async () => {
    if (!个性草稿 || 编辑中) return
    if (!个性草稿.名称.trim() || !个性草稿.提示词.trim()) {
      设管理提示('名称和提示词不能为空。')
      return
    }
    设编辑中(true)
    设管理提示('')
    try {
      const 新 = await 桥.专家个性.保存(个性草稿)
      await 刷新()
      设个性草稿(null)
      设提示(`已保存「${新.名称}」。`)
    } catch (错误) {
      设管理提示(`保存失败：${错误文本(错误)}`)
    } finally {
      设编辑中(false)
    }
  }

  const 删除个性 = async (项: 专家个性信息) => {
    if (!(await 确认(`确定删除「${项.名称}」？删除后不可恢复。`, { 危险: true, 确认文字: '删除' }))) return
    try {
      await 桥.专家个性.删除(项.id)
      await 刷新()
      设提示(`已删除「${项.名称}」。`)
    } catch (错误) {
      设提示(`删除失败：${错误文本(错误)}`)
    }
  }

  const 打开技能编辑 = async (技能?: 技能信息) => {
    设管理提示('')
    if (!技能) {
      设技能草稿({ name: '', description: '', tags: '', content: '' })
      设添加开(false)
      return
    }
    if (编辑中) return
    设编辑中(true)
    try {
      const 详情 = await 桥.技能.读取(技能.file)
      if (!详情) throw new Error('功法内容读取为空')
      设技能草稿({
        name: 详情.name,
        description: 详情.description,
        tags: 详情.tags,
        content: 详情.content,
        file: 详情.file,
        编辑: true
      })
    } catch (错误) {
      设提示(`读取功法失败：${错误文本(错误)}`)
    } finally {
      设编辑中(false)
    }
  }

  const 保存技能草稿 = async () => {
    if (!技能草稿 || 编辑中) return
    if (!技能草稿.name.trim() || !技能草稿.content.trim()) {
      设管理提示('功法名称和功法内容不能为空。')
      return
    }
    设编辑中(true)
    设管理提示('')
    try {
      const 详情: 技能详情 = await 桥.技能.保存(技能草稿)
      await 刷新()
      设技能草稿(null)
      设看已安装(true)
      设提示(`已保存功法「${详情.name}」。`)
    } catch (错误) {
      设管理提示(`保存功法失败：${错误文本(错误)}`)
    } finally {
      设编辑中(false)
    }
  }

  const 删除技能 = async (技能: 技能信息) => {
    if (!(await 确认(`确定删除功法「${技能.name}」？删除后不可恢复。`, { 危险: true, 确认文字: '删除' }))) return
    try {
      await 桥.技能.删除(技能.file)
      await 刷新()
      设提示(`已删除功法「${技能.name}」。`)
    } catch (错误) {
      设提示(`删除功法失败：${错误文本(错误)}`)
    }
  }

  const 导入技能 = async (方式: '文件' | '文件夹') => {
    if (编辑中) return
    设编辑中(true)
    try {
      const 详情 = 方式 === '文件' ? await 桥.技能.导入文件() : await 桥.技能.导入文件夹()
      if (详情) {
        await 刷新()
        设添加开(false)
        设看已安装(true)
        设提示(`已导入功法「${详情.name}」。`)
      }
    } catch (错误) {
      设提示(`导入功法失败：${错误文本(错误)}`)
    } finally {
      设编辑中(false)
    }
  }

  const 导入技能压缩包 = async (文件: File) => {
    设编辑中(true)
    try {
      const 详情 = await 桥.技能.导入压缩包(文件.name, await 文件.arrayBuffer())
      await 刷新()
      设添加开(false)
      设看已安装(true)
      设提示(`已从压缩包导入功法「${详情.name}」。`)
    } catch (错误) {
      设提示(`导入压缩包失败：${错误文本(错误)}`)
    } finally {
      设编辑中(false)
    }
  }

  const 导入技能文本 = async (文件: File) => {
    设编辑中(true)
    try {
      const 详情 = await 桥.技能.导入文本(文件.name, await 文件.text())
      await 刷新()
      设添加开(false)
      设看已安装(true)
      设提示(`已导入功法「${详情.name}」。`)
    } catch (错误) {
      设提示(`导入功法文本失败：${错误文本(错误)}`)
    } finally {
      设编辑中(false)
    }
  }

  const 导入客卿文本 = async (文件: File) => {
    设编辑中(true)
    try {
      const 结果 = await 桥.专家个性.导入文本('专家', 文件.name, await 文件.text())
      await 刷新()
      设添加开(false)
      设看已安装(true)
      设提示(`导入 Agent 角色：成功 ${结果.导入数} 条，跳过 ${结果.跳过数} 条${结果.说明.length ? `；${结果.说明.slice(0, 3).join('；')}` : ''}`)
    } catch (错误) {
      设提示(`导入 Agent 角色失败：${错误文本(错误)}`)
    } finally {
      设编辑中(false)
    }
  }

  const 导入法宝文本 = async (文件: File) => {
    设添加中('文件')
    设添加错误('')
    try {
      const 结果 = await 桥.插件.导入文本(文件.name, await 文件.text())
      if (!结果.length) throw new Error('没有解析到 MCP 配置')
      设插件预览(结果)
      设添加开(false)
    } catch (错误) {
      设添加错误(`解析法宝失败：${错误文本(错误)}`)
    } finally {
      设添加中('')
    }
  }

  const 处理拖入 = async (事件: DragEvent) => {
    事件.preventDefault()
    if (拖入中 || 编辑中 || 添加中) return
    设拖入中(true)
    设添加错误('')
    try {
      const 文件们 = await 读取拖入(事件.dataTransfer)
      if (!文件们.length) throw new Error('没有读到文件；也可以点下方按钮选择文件或文件夹')
      if (页签 === '功法') {
        const 功法文件 =
          文件们.find((文件) => 文件.name.toLowerCase() === 'skill.md') ||
          文件们.find((文件) => /\.zip$/i.test(文件.name)) ||
          文件们.find((文件) => /\.(md|markdown|txt)$/i.test(文件.name))
        if (!功法文件) throw new Error('功法需要 SKILL.md、Markdown 或包含 SKILL.md 的 ZIP')
        if (/\.zip$/i.test(功法文件.name)) await 导入技能压缩包(功法文件)
        else await 导入技能文本(功法文件)
      } else if (页签 === '客卿') {
        const 候选 = 文件们.filter((文件) => /\.(json|md|markdown|txt)$/i.test(文件.name))
        if (!候选.length) throw new Error('Agent 角色需要 JSON、Markdown 或文本文件')
        await 导入客卿文本(候选[0])
      } else if (页签 === '法宝') {
        const 候选 = 文件们.filter((文件) => /\.json$/i.test(文件.name))
        if (!候选.length) throw new Error('法宝需要 JSON 格式的 MCP 配置')
        await 导入法宝文本(候选[0])
      }
    } catch (错误) {
      设添加错误(错误文本(错误))
    } finally {
      设拖入中(false)
    }
  }

  const 合并选择文件 = async (文件: File) => {
    if (页签 === '功法') {
      if (/\.zip$/i.test(文件.name)) await 导入技能压缩包(文件)
      else await 导入技能文本(文件)
      return
    }
    if (页签 === '客卿') {
      await 导入客卿文本(文件)
      return
    }
    await 导入法宝文本(文件)
  }

  const 安装市场条目 = async (项: 市场卡, 启用 = false) => {
    if (安装中) return
    if (!项.可安装) {
      设提示(项.原因 || '这个条目在当前环境不可直接安装。')
      return
    }
    安装键.current = 项.键
    设安装进度(null)
    设安装中(项.键)
    设提示('')
    // 市场卡已经本地化过：把展示信息带下去，已安装区就能沿用同款名称、介绍和头像
    const 展示 = { 名称: 项.名称, 简介: 项.简介, 图标: 项.图标, 分类: [...new Set([...项.分类, ...项.标签])].filter(Boolean).slice(0, 12) }
    try {
      if (页签 === '功法') {
        const 结果 = await 桥.市场.技能安装(项.市场id, 项.标识, 展示)
        await 刷新()
        设提示(`已安装并启用功法「${结果.name}」，下一轮对话就会载入。`)
      } else if (页签 === '客卿') {
        const 结果 = await 桥.市场.专家安装(项.市场id, 项.标识, 展示)
        await 刷新()
        设提示(`已安装并启用 Agent 角色「${结果.名称}」，下一轮对话就会注入它的设定。`)
      } else {
        if (!项.插件) throw new Error('法宝条目已失效，请刷新市场后重试')
        const 结果 = await 桥.市场.插件安装(项.市场id, 项.标识, 启用, 项.插件, 展示)
        await 刷新()
        if (结果.技能) {
          设提示(`${结果.message}；可在「功法」页随时启停。`)
          切换页签('功法')
          设看已安装(true)
        } else {
          设提示(`${结果.message}${启用 ? '；已启用' : '；默认停用，可在已安装里开启'}`)
          设详情(null)
          设看已安装(true)
        }
      }
      if (页签 !== '法宝') {
        设详情(null)
        设看已安装(true)
      }
    } catch (错误) {
      设提示(`安装${页签文案[页签].条目}失败：${错误文本(错误)}`)
    } finally {
      设安装中('')
      window.setTimeout(() => {
        if (安装键.current !== 项.键) return
        安装键.current = ''
        设安装进度(null)
      }, 700)
    }
  }

  const 变成客卿团 = async (项: 市场卡) => {
    const 键 = `${项.键}#团`
    if (安装中) return
    安装键.current = 项.键
    设安装进度(null)
    设安装中(键)
    设提示('')
    try {
      const 结果 = await 桥.市场.专家团安装(项.市场id, 项.标识, {
        名称: 项.名称,
        简介: 项.简介,
        图标: 项.图标
      })
      await 刷新()
      设详情(null)
      设看已安装(false)
      设客卿子('客卿团')
      设提示(
        `已把「${结果.团队.名称}」变成 Agent 团队，共 ${结果.成员数} 位成员${结果.新增客卿 ? `（新增 ${结果.新增客卿} 个 Agent 角色）` : ''}。`
      )
    } catch (错误) {
      设提示(`变成 Agent 团队失败：${错误文本(错误)}`)
    } finally {
      设安装中('')
      window.setTimeout(() => {
        if (安装键.current !== 项.键) return
        安装键.current = ''
        设安装进度(null)
      }, 700)
    }
  }

  const 已安装此条 = (项: 市场卡): boolean => {
    if (页签 === '功法') return 技能们.some((技能) => 技能.installed && 同名(技能.name, 项.名称))
    if (页签 === '客卿') return 个性们.some((客卿) => 客卿.类型 === '专家' && 同名(客卿.名称, 项.名称))
    if (项.插件?.安装形态 === '技能') return 技能们.some((技能) => 技能.installed && 同名(技能.name, 项.名称))
    return 插件们.some((法宝) => 同名(法宝.名称, 项.名称))
  }

  const 打开添加 = () => {
    设添加错误('')
    设添加描述('')
    设法宝原文('')
    设插件预览([])
    设添加工序('')
    设添加开(false)
    设添加选择开(true)
  }

  const 选择添加工序 = (工序: 添加工序) => {
    设添加选择开(false)
    设添加工序(工序)
    设添加开(true)
    设添加错误('')
  }

  const 执行AI添加 = async () => {
    if (添加中) return
    if (!添加描述.trim()) {
      设添加错误(`先描述你想要的${页签文案[页签].条目}。`)
      return
    }
    设添加中('AI')
    设添加错误('')
    try {
      if (页签 === '功法') {
        const 结果 = await 桥.内库.生成功法(添加描述.trim())
        await 刷新()
        设添加开(false)
        设看已安装(true)
        设提示(`已生成并启用功法「${结果.name}」。`)
      } else if (页签 === '客卿') {
        const 结果 = await 桥.内库.生成客卿(添加描述.trim())
        await 刷新()
        设添加开(false)
        设看已安装(true)
        设提示(`已生成并启用 Agent 角色「${结果.名称}」。`)
      } else {
        const 结果 = await 桥.内库.生成法宝(添加描述.trim())
        if (!结果.length) throw new Error('模型没有返回可用的 MCP 配置')
        设插件预览(结果)
        设添加开(false)
      }
    } catch (错误) {
      设添加错误(`AI 生成失败：${错误文本(错误)}`)
    } finally {
      设添加中('')
    }
  }

  const 导入法宝 = async (方式: '文件' | '文件夹') => {
    if (添加中) return
    设添加中(方式)
    设添加错误('')
    try {
      const 结果 = 方式 === '文件' ? await 桥.插件.导入文件() : await 桥.插件.导入文件夹()
      if (结果.length > 0) {
        设插件预览(结果)
        设添加开(false)
      }
    } catch (错误) {
      设添加错误(`导入法宝失败：${错误文本(错误)}`)
    } finally {
      设添加中('')
    }
  }

  const 解析法宝原文 = async () => {
    if (添加中) return
    if (!法宝原文.trim()) {
      设添加错误('先粘贴 MCP JSON 配置。')
      return
    }
    设添加中('文本')
    设添加错误('')
    try {
      const 结果 = await 桥.插件.导入文本('手动添加.json', 法宝原文)
      if (!结果.length) throw new Error('没有解析到 MCP 配置')
      设插件预览(结果)
      设添加开(false)
    } catch (错误) {
      设添加错误(`解析法宝失败：${错误文本(错误)}`)
    } finally {
      设添加中('')
    }
  }

  const 保存插件预览 = async (启用: boolean) => {
    if (插件保存中 || 插件预览.length === 0) return
    设插件保存中(true)
    设提示('')
    const 错误们: string[] = []
    let 成功 = 0
    try {
      for (const 配置 of 插件预览) {
        try {
          await 桥.插件.保存(配置.名称, 配置, 启用)
          成功 += 1
        } catch (错误) {
          错误们.push(`${配置.名称}：${错误文本(错误)}`)
        }
      }
      await 刷新()
      if (成功 > 0 || 错误们.length) {
        设提示(
          [
            成功 > 0 ? `已添加 ${成功} 个法宝${启用 ? '并启用' : '（默认停用，可在已安装里开启）'}。` : '',
            错误们.length ? `部分法宝添加失败：${错误们.slice(0, 3).join('；')}` : ''
          ]
            .filter(Boolean)
            .join(' ')
        )
      }
      if (成功 > 0) {
        设插件预览([])
        设看已安装(true)
      }
    } finally {
      设插件保存中(false)
    }
  }

  const 打开市场选择 = () => {
    设市场管理开(false)
    设市场添加选择开(true)
  }

  const 打开市场编辑 = (项?: 外部市场配置) => {
    设市场管理开(false)
    设市场添加选择开(false)
    设市场测试结果('')
    设市场编辑(项 ? 市场转草稿(项) : 空市场(页签))
  }

  const 保存市场 = async () => {
    if (!市场编辑 || 市场保存中) return
    if (!市场编辑.名称.trim() || !市场编辑.地址.trim()) {
      设市场测试结果('市场名称和地址不能为空。')
      return
    }
    设市场保存中(true)
    设市场测试结果('')
    try {
      const 结果 = await 桥.市场.保存(市场编辑)
      设市场们(结果)
      const 新 = 结果.find((项) => 项.id === 市场编辑.id) || 结果.find((项) => 项.名称 === 市场编辑.名称)
      设市场编辑(null)
      设看已安装(false)
      if (新) 记住市场(新.id)
      设提示('市场已保存。')
    } catch (错误) {
      设市场测试结果(`保存市场失败：${错误文本(错误)}`)
    } finally {
      设市场保存中(false)
    }
  }

  const 测试市场 = async () => {
    if (!市场编辑 || 市场测试中) return
    设市场测试中(true)
    设市场测试结果('')
    try {
      const 结果 = await 桥.市场.测试(市场编辑)
      设市场测试结果(`${结果.ok ? '连接正常' : '连接失败'}：${结果.说明}${结果.条数 ? `（${结果.条数} 条）` : ''}`)
    } catch (错误) {
      设市场测试结果(`测试失败：${错误文本(错误)}`)
    } finally {
      设市场测试中(false)
    }
  }

  const 删除市场 = async (项: 外部市场配置) => {
    if (!(await 确认(`确定删除市场「${项.名称}」？已安装的${页签文案[页签].条目}不会删除。`, { 危险: true, 确认文字: '删除' }))) return
    try {
      const 结果 = await 桥.市场.删除(项.id)
      设市场们(结果)
      if (选市场 === 项.id) {
        设选市场('')
        delete 市场记忆.current[页签]
      }
      设市场管理开(false)
      设提示(`已删除市场「${项.名称}」。`)
    } catch (错误) {
      设提示(`删除市场失败：${错误文本(错误)}`)
    }
  }

  const 计数: Record<能力页签, number> = {
    功法: 技能们.length,
    客卿: 个性们.length,
    法宝: 插件们.length,
    连接器: 连接器们.length + 插件们.length
  }

  const 词 = 查询.trim()
  const 命中筛 = (启用: boolean, 文本: string): boolean => {
    if (状态筛 === '已启用' && !启用) return false
    if (状态筛 === '已停用' && 启用) return false
    return 文本.toLocaleLowerCase('zh').includes(词.toLocaleLowerCase('zh'))
  }
  const 过滤技能 = 技能们.filter((技能) => {
    if (状态筛 === '已启用' && !技能.enabled) return false
    if (状态筛 === '已停用' && 技能.enabled) return false
    return true
  })
  const 过滤个性 = 个性们.filter((项) => {
    if (状态筛 === '已启用' && !项.启用) return false
    if (状态筛 === '已停用' && 项.启用) return false
    return true
  })

  const 市场筛后 = 市场条目
    .filter((项) => !分类 || 项.分类.includes(分类))
    .sort((甲, 乙) => {
      if (当前市场?.协议 === 'SkillHub') return 甲.序号 - 乙.序号
      if (排序 === '下载量') return 乙.下载量 - 甲.下载量 || 乙.星标 - 甲.星标 || 甲.序号 - 乙.序号
      if (排序 === '收藏') return 乙.星标 - 甲.星标 || 乙.下载量 - 甲.下载量 || 甲.序号 - 乙.序号
      if (排序 === '最新') return 版本比较(甲.版本, 乙.版本) || 甲.序号 - 乙.序号
      return (乙.下载量 + 乙.星标 * 3) - (甲.下载量 + 甲.星标 * 3) || 甲.序号 - 乙.序号
    })
  const 显示条目 = 市场筛后.slice(0, 显示数)
  const 已装数 = 页签 === '功法' ? 技能们.length : 页签 === '客卿' ? 个性们.length : 页签 === '法宝' ? 插件们.length : 连接器们.length + 插件们.length

  const 打开设置MCP = () => {
    void 桥.设置窗口.打开({ 页: '智能体' })
  }

  const 滚动到连接器 = () => {
    设看已安装(true)
    window.setTimeout(() => {
      const 节点 = document.querySelector('.x-内库连接器管理')
      节点?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }, 120)
  }

  return (
    <section className="x-资源页 x-能力页 x-内库页">
      <header className="x-能力页头">
        <页面路径条
          标签="能力路径"
          段们={[
            { 名: '能力', 当前: 页签 === '功法', 去: 页签 === '功法' ? undefined : () => 切换页签('功法') },
            { 名: 页签文案[页签].条目, 当前: true }
          ]}
        />
        <div className="x-能力题行">
          <h1>能力</h1>
          <p>技能、插件、Agent 与连接器；装进来的每一项都能被调用、评估和回看。</p>
        </div>
      </header>
      <div className="x-资源工具条 x-内库工具条">
        <nav className="x-资源签 x-内库签" role="tablist" aria-label="能力页签">
          {页签们.map((项) => (
            <button
              key={项}
              type="button"
              role="tab"
              aria-selected={页签 === 项}
              data-能力签={项}
              data-选={页签 === 项 ? '是' : '否'}
              title={`${页签文案[项].条目}（原名${页签文案[项].原名}）`}
              onClick={() => 切换页签(项)}
            >
              <图形 名={项} />
              <span className="x-内库签名">{页签文案[项].条目}</span>
              <i className="x-内库签数">{计数[项]}</i>
            </button>
          ))}
        </nav>
        <div className="x-资源动作 x-内库动作">
          <label className="x-内库搜">
            <图形 名="搜索" />
            <input
              type="search"
              value={查询}
              aria-label={`搜索${页签文案[页签].市场}`}
              placeholder={`搜索${页签文案[页签].条目}…`}
              onChange={(事件) => {
                设查询(事件.target.value)
                if (看已安装) 设看已安装(false)
              }}
            />
            {查询 ? (
              <button
                type="button"
                className="x-内库清"
                aria-label="清空搜索"
                title="清空搜索"
                onClick={(事件) => {
                  事件.stopPropagation()
                  设查询('')
                }}
              >
                <图形 名="关闭" />
              </button>
            ) : null}
          </label>
          <button
            type="button"
            className="x-内库已装"
            data-选={看已安装 ? '是' : '否'}
            aria-label={页签文案[页签].装}
            aria-pressed={看已安装}
            title={页签文案[页签].装}
            onClick={() => {
              设看已安装((旧) => !旧)
              设查询('')
            }}
          >
            <图形 名="目录" />
            <span className="x-内库钮文">已安装</span>
            <b>{已装数}</b>
          </button>
          {页签 === '客卿' && 客卿子 === '客卿团' ? (
            <button
              type="button"
              className="x-内库添加 x-内库加主"
              aria-label="添加 Agent 团队市场"
              title="添加 Agent 团队市场"
              onClick={() => 设网站市场类型('专家团')}
            >
              <图形 名="添加" />
              <span className="x-内库钮文">添加</span>
            </button>
          ) : (
            <button
              type="button"
              className="x-内库添加 x-内库加主"
              aria-label={页签文案[页签].添加}
              title={页签文案[页签].添加}
              onClick={() => { 设添加错误(''); 设添加描述(''); 设法宝原文(''); 设插件预览([]); 设添加选择开(true) }}
            >
              <图形 名="添加" />
              <span className="x-内库钮文">添加</span>
            </button>
          )}
        </div>
      </div>

      {页签 === '客卿' ? (
        <nav className="x-内阁子签" aria-label="Agent 分类">
          {([
            ['客卿', '角色', '专家'],
            ['客卿团', '团队', '专家团']
          ] as const).map(([项, 显示, 原名]) => (
            <button
              key={项}
              type="button"
              data-选={客卿子 === 项 ? '是' : '否'}
              title={`原名${原名}`}
              onClick={() => {
                设客卿子(项)
                设看已安装(false)
                设查询('')
                记住市场(市场们.find((市场) => 市场属于页签(市场, '客卿'))?.id || '')
                设分类('')
                设详情(null)
              }}
            >
              {显示}
            </button>
          ))}
        </nav>
      ) : null}

      {!就绪 && !载入错误 ? <载入占位 标题="正在打开内阁…" 说明="技能、Agent、插件与连接器会一起回来。" /> : null}
      {!就绪 && 载入错误 ? (
        <加载失败 标题="内阁读取失败" 详情={载入错误} 重试={() => void 刷新()} 重试中={载入} />
      ) : null}
      {就绪 && 载入错误 ? <div className="x-资源提示" data-态="错" role="alert">刷新失败：{载入错误}</div> : null}
      {就绪 && 插件错误 ? <div className="x-资源提示" data-态="错" role="alert">法宝列表读取失败：{插件错误}</div> : null}

      {就绪 && !看已安装 && !(页签 === '客卿' && 客卿子 === '客卿团') ? (
        <>
          {页签市场们.length > 0 ? (
            <>
              <div className="x-内库市场条">
                <span className="x-内库市场标">市场</span>
                <div className="x-内库市场签">
                  {页签市场们.map((项) => (
                    <button key={项.id} type="button" data-选={选市场 === 项.id ? '是' : '否'} onClick={() => { 记住市场(项.id); 设分类(''); }}>
                      {项.名称}
                    </button>
                  ))}
                  <button type="button" className="x-内库加市场" onClick={打开市场选择}><图形 名="加" />添加市场</button>
                </div>
                <button type="button" className="x-内库管市场" onClick={() => 设市场管理开(true)} title="管理市场" aria-label="管理市场">
                  <图形 名="管理" />
                </button>
              </div>

              <div className="x-内库筛选行">
                <div className="x-内库排序" role="tablist" aria-label="排序">
                  {(['综合', '下载量', '最新', '收藏'] as 排序[]).map((项) => (
                    <button key={项} type="button" role="tab" aria-selected={排序 === 项} data-选={排序 === 项 ? '是' : '否'} onClick={() => 设排序(项)}>
                      {项}
                    </button>
                  ))}
                </div>
                <span className="x-内库共">{市场载入 ? (市场等待秒 > 0 ? `读取中… ${市场等待秒}s` : '读取中…') : 市场总数 > 市场筛后.length ? `已加载 ${市场筛后.length} / ${市场总数} 条` : `共 ${市场筛后.length} 条`}</span>
              </div>

              {全部分类.length > 1 ? (
                <div className="x-内库分类" role="list" aria-label="分类">
                  <button type="button" data-选={分类 === '' ? '是' : '否'} onClick={() => 设分类('')}>全部</button>
                  {全部分类.map((项) => (
                    <button key={项} type="button" data-选={分类 === 项 ? '是' : '否'} onClick={() => 设分类(项)}>
                      {中文分类(项)}
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="x-资源提示" data-态="信">
                {市场中文提示 ||
                  '条目来自第三方技能市场，名称与简介保留作者原文（多为英文），不影响安装与使用；分类已转成中文。'}
              </div>
            </>
          ) : null}

          {市场错误 ? (
            <加载失败 标题={`${页签文案[页签].市场}读取失败`} 详情={市场错误} 重试={() => void 执行市场搜索()} 重试中={市场载入} 紧凑 />
          ) : 市场载入 && 市场条目.length === 0 ? (
            <载入占位
              标题={`正在读取${页签文案[页签].市场}…${市场等待秒 > 0 ? ` 已等待 ${市场等待秒} 秒` : ''}`}
              说明={
                市场等待秒 >= 12
                  ? '外部市场响应偏慢（可能限速或网络不畅）。可以先看本机已装条目，或等这一轮读完再刷新。'
                  : '外部站点返回后会自动铺开条目，期间可以先切到其它页签。'
              }
              紧凑
            />
          ) : 页签市场们.length === 0 ? (
            <div className="x-内库空">
              <strong>还没有{页签文案[页签].市场}</strong>
              <span>{市场说明 || `添加一个外部市场后，就能在这里搜索、查看详情并一键安装${页签文案[页签].条目}。`}</span>
              <button type="button" className="x-内库添加" onClick={打开市场选择}>+ 添加市场</button>
            </div>
          ) : 显示条目.length === 0 ? (
            <div className="x-内库空">
              <strong>没有找到匹配的{页签文案[页签].条目}</strong>
              <span>{市场说明 || '换一个关键词，或切换分类与市场再试。'}</span>
              <button type="button" className="x-资源次钮" onClick={() => { 设查询(''); 设分类('') }}>清空筛选</button>
            </div>
          ) : (
            <>
              <div className="x-内库卡墙">
                {显示条目.map((项) => {
                  const 已装 = 已安装此条(项)
                  const 下载数 = 项.热度?.下载量 ?? 项.下载量
                  const 星序数 = 项.热度?.星标 ?? 项.星标
                  const 有热度数据 = 下载数 > 0 || 星序数 > 0
                  const 安装形态 = 项.插件?.安装形态
                  const 状态文 =
                    安装形态 === 'DSH'
                      ? '需 DSH 宿主'
                      : 已装
                        ? 页签 === '法宝' && 安装形态 === '技能'
                          ? '已导入功法'
                          : '已安装'
                        : 安装形态 === '技能'
                          ? '可导入技能'
                          : 项.可安装
                            ? '可安装'
                            : '不可安装'
                  return (
                    <article
                      key={项.键}
                      className="x-内库卡"
                      role="button"
                      tabIndex={0}
                      onClick={() => 设详情(项)}
                      onKeyDown={(事件) => {
                        if (事件.key === 'Enter' || 事件.key === ' ') {
                          事件.preventDefault()
                          设详情(项)
                        }
                      }}
                    >
                      <div className="x-内库卡顶">
                        <图标块 值={项.图标} 名称={项.名称} />
                        <button
                          type="button"
                          className="x-内库装"
                          aria-label={已装 ? '已安装' : `安装${项.名称}`}
                          title={
                            已装
                              ? '已安装到本机'
                              : 项.可安装
                                ? 安装形态 === '技能'
                                  ? '将仓库根目录 SKILL.md 导入本机功法库'
                                  : '点击安装到本机'
                                : 项.原因 || '当前不可安装'
                          }
                          disabled={Boolean(安装中) || 已装 || !项.可安装}
                          onClick={(事件) => {
                            事件.stopPropagation()
                            void 安装市场条目(项)
                          }}
                        >
                          {安装中 === 项.键 ? '…' : 已装 ? '✓' : '+'}
                        </button>
                      </div>
                      <strong>{项.名称}</strong>
                      <p>{项.简介 || `没有${页签文案[页签].条目}简介。`}</p>
                      <div className="x-内库卡元">
                        <span>{项.作者 || 项.市场名称}</span>
                        <span>{版本文案(项.版本)}</span>
                      </div>
                      {安装中 === 项.键 ? <安装进度条 进度={安装进度} /> : null}
                      <div className="x-内库卡脚">
                        <span className="x-内库来源">{项.市场名称}</span>
                        {有热度数据 ? (
                          <>
                            {下载数 > 0 ? <span>↓ {下载数}</span> : null}
                            {星序数 > 0 ? <span>★ {星序数}</span> : null}
                          </>
                        ) : (
                          <span className="x-内库可装" data-可={已装 ? '已装' : 项.可安装 ? '是' : '否'}>
                            {状态文}
                          </span>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
              {当前市场 && 下一页 !== null ? (
                <div className="x-资源更多">
                  <button type="button" className="x-资源次钮" disabled={市场载入} onClick={() => void 执行市场搜索(true)}>
                    {市场载入
                      ? '加载中…'
                      : `加载下一页（已 ${市场筛后.length}${市场总数 ? ` / ${市场总数}` : ''} 条）`}
                  </button>
                </div>
              ) : 市场筛后.length > 显示数 ? (
                <div className="x-资源更多">
                  <button type="button" className="x-资源次钮" onClick={() => 设显示数((旧) => 旧 + 48)}>
                    显示更多（还有 {市场筛后.length - 显示数} 条）
                  </button>
                </div>
              ) : null}
            </>
          )}
        </>
      ) : null}

      {就绪 && 页签 === '功法' && 看已安装 ? (
        <>
          <div className="x-内库已装头">
            <div>
              <strong>已安装功法</strong>
              <span>本机可随时启停；停用不会删除内容。</span>
            </div>
            <div className="x-内库已装筛">
              <select value={状态筛} aria-label="按状态筛选功法" onChange={(事件) => 设状态筛(事件.target.value as 状态筛)}>
                <option value="全部">全部</option>
                <option value="已启用">已启用</option>
                <option value="已停用">已停用</option>
              </select>
              <button type="button" className="x-资源主钮" onClick={() => { 设管理提示(''); void 打开技能编辑() }}>新建功法</button>
            </div>
          </div>
          <div className="x-资源网格">
            {技能们.length === 0 ? (
              <div className="x-资源空">
                <strong>还没有功法</strong>
                <span>功法是可以被模型按需载入的方法包。可以从外部市场安装，也可以手动新建或让 AI 生成。</span>
                <button type="button" className="x-资源主钮" onClick={打开添加}>添加功法</button>
              </div>
            ) : 过滤技能.length === 0 ? (
              <div className="x-资源空">
                <strong>没有符合状态的功法</strong>
                <span>把状态切回全部即可看到本机功法。</span>
                <button type="button" className="x-资源次钮" onClick={() => 设状态筛('全部')}>重置筛选</button>
              </div>
            ) : (
              过滤技能.slice(0, 显示数).map((技能) => (
                <article
                  key={技能.file}
                  className="x-资源卡 x-内库已装卡"
                  data-态={技能.enabled ? '启用' : '停用'}
                  data-可点="是"
                  onClick={() =>
                    设已装详情({
                      键: `功法_${技能.file}`,
                      名称: 技能.name,
                      图标: 技能.图标,
                      来源: 来源文案(技能.来源),
                      描述: 技能.description || '没有功法说明。',
                      分类: 拆标签(技能.tags),
                      元信息: [
                        ['来源', 来源文案(技能.来源)],
                        ['状态', 技能.enabled ? '已启用' : 技能.installed ? '已停用' : '未安装'],
                        ['使用次数', String(技能.useCount)],
                        ['成功 / 失败', `${技能.successCount} / ${技能.failCount}`],
                        ['安装时间', 技能.installedAt ? new Date(技能.installedAt).toLocaleDateString('zh-CN') : '—']
                      ]
                    })
                  }
                >
                  <div className="x-资源卡头">
                    <图标块 值={技能.图标} 名称={技能.name} />
                    <span className="x-资源标" data-态={技能.enabled ? '启用' : '停用'}>{技能.enabled ? '已启用' : 技能.installed ? '已停用' : '未安装'}</span>
                    <strong>{技能.name}</strong>
                  </div>
                  <p>{技能.description || '没有功法说明。'}</p>
                  <div className="x-内库标签行">
                    <span className="x-内库源标" data-源={来源文案(技能.来源)}>{来源文案(技能.来源)}</span>
                    {技能.scripts?.length ? <span className="x-内库标签" title="需要开启「技能脚本」，运行时由行为规则沙箱逐次确认">含脚本 {技能.scripts.length}</span> : null}
                    {拆标签(技能.tags).map((项) => <span key={项} className="x-内库标签">{项}</span>)}
                  </div>
                  <div className="x-资源卡脚">
                    <span>使用 {技能.useCount} · 成 {技能.successCount} / 败 {技能.failCount}</span>
                    <div className="x-资源卡操作" onClick={(事件) => 事件.stopPropagation()}>
                      <button type="button" className="x-图标钮" aria-label="编辑功法" title="编辑功法" onClick={() => void 打开技能编辑(技能)}><图形 名="编辑" /></button>
                      <button type="button" className="x-图标钮" aria-label="删除功法" title="删除功法" onClick={() => void 删除技能(技能)}><图形 名="删除" /></button>
                      <button type="button" className="x-图标钮" aria-label={技能.enabled ? '停用功法' : '启用功法'} title={技能.enabled ? '停用功法' : '启用功法'} disabled={Boolean(切换中)} onClick={() => void 切换技能(技能)}>
                        <图形 名="启停" />
                      </button>
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
        </>
      ) : null}

      {就绪 && 页签 === '客卿' && 客卿子 === '客卿团' ? (
        <div className="x-内阁团区">
          <header className="x-能力分区头 x-内库团头">
            <div>
              <strong>Agent 团队</strong>
              <span>把多位 Agent 角色编成一支队伍，按角色分工并共享工具。</span>
            </div>
          </header>
          <专家团面 嵌入 刷新信号={刷新信号} on打开会话={属性.on打开会话} />
        </div>
      ) : null}

      {就绪 && 页签 === '客卿' && 客卿子 === '客卿' && 看已安装 ? (
        <>
          <div className="x-内库已装头">
            <div>
              <strong>已安装 Agent</strong>
              <span>启用后会写入系统提示，补充视角、方法与表达方式。</span>
            </div>
            <div className="x-内库已装筛">
              <select value={状态筛} aria-label="按状态筛选 Agent 角色" onChange={(事件) => 设状态筛(事件.target.value as 状态筛)}>
                <option value="全部">全部</option>
                <option value="已启用">已启用</option>
                <option value="已停用">已停用</option>
              </select>
              <button type="button" className="x-资源主钮" onClick={() => { 设管理提示(''); 设个性草稿({ 类型: '专家', 名称: '', 描述: '', 提示词: '', 标签: '', 图标: '🧭' }) }}>新建 Agent 角色</button>
            </div>
          </div>
          <div className="x-资源网格">
            {个性们.length === 0 ? (
              <div className="x-资源空">
                <strong>还没有 Agent</strong>
                <span>从外部 Agent 市场安装，或手动新建、导入、让 AI 生成一个 Agent 角色。</span>
                <button type="button" className="x-资源主钮" onClick={打开添加}>添加 Agent 角色</button>
              </div>
            ) : 过滤个性.length === 0 ? (
              <div className="x-资源空">
                <strong>没有符合状态的客卿</strong>
                <button type="button" className="x-资源次钮" onClick={() => 设状态筛('全部')}>重置筛选</button>
              </div>
            ) : (
              过滤个性.slice(0, 显示数).map((项) => (
                <article
                  key={项.id}
                  className="x-资源卡 x-内库已装卡"
                  data-态={项.启用 ? '启用' : '停用'}
                  data-可点="是"
                  onClick={() =>
                    设已装详情({
                      键: `客卿_${项.id}`,
                      名称: 项.名称,
                      图标: 项.图标,
                      来源: 来源文案(项.来源),
                      描述: 项.描述 || '未填写描述',
                      分类: 拆标签(项.标签),
                      元信息: [
                        ['来源', 来源文案(项.来源)],
                        ['类型', 项.类型 === '专家' ? 'Agent 角色' : '个性'],
                        ['状态', 项.启用 ? '已启用' : '未启用']
                      ]
                    })
                  }
                >
                  <div className="x-资源卡头">
                    <图标块 值={项.图标} 名称={项.名称} />
                    <span className="x-资源标" data-态={项.启用 ? '启用' : '停用'}>{项.启用 ? '已启用' : '未启用'}</span>
                    <strong>{项.名称}</strong>
                  </div>
                  <p>{项.描述 || 项.标签 || '未填写描述'}</p>
                  <div className="x-内库标签行">
                    <span className="x-内库源标" data-源={来源文案(项.来源)}>{来源文案(项.来源)}</span>
                    {拆标签(项.标签).map((标签) => <span key={标签} className="x-内库标签">{标签}</span>)}
                  </div>
                  <div className="x-资源卡脚">
                    <span>{项.类型 === '专家' ? 'Agent 角色' : '个性'}</span>
                    <div className="x-资源卡操作" onClick={(事件) => 事件.stopPropagation()}>
                      <button type="button" className="x-图标钮" aria-label="编辑 Agent 角色" title="编辑 Agent 角色" onClick={() => { 设管理提示(''); 设个性草稿({ id: 项.id, 类型: 项.类型, 名称: 项.名称, 描述: 项.描述, 提示词: 项.提示词, 标签: 项.标签, 图标: 项.图标, 启用: 项.启用 }) }}><图形 名="编辑" /></button>
                      <button type="button" className="x-图标钮" aria-label="删除 Agent 角色" title="删除 Agent 角色" onClick={() => void 删除个性(项)}><图形 名="删除" /></button>
                      <button type="button" className="x-图标钮" aria-label={项.启用 ? '停用 Agent 角色' : '启用 Agent 角色'} title={项.启用 ? '停用 Agent 角色' : '启用 Agent 角色'} disabled={Boolean(切换中)} onClick={() => void 切换个性(项)}>
                        <图形 名="启停" />
                      </button>
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
        </>
      ) : null}

      {就绪 && 页签 === '法宝' && 看已安装 ? (
        <>
          <div className="x-内库已装头">
            <div>
              <strong>已安装法宝</strong>
              <span>法宝是写入本机 MCP 配置的工具连接；需要密钥时到设置里补充。</span>
            </div>
            <div className="x-内库已装筛">
              <button type="button" className="x-资源次钮" onClick={打开设置MCP}>MCP 设置</button>
              <button type="button" className="x-资源主钮" onClick={打开添加}>添加法宝</button>
            </div>
          </div>
          {插件们.length === 0 ? (
            <div className="x-内库空">
              <strong>还没有法宝</strong>
              <span>从外接法宝市场一键安装，或上传 MCP JSON、粘贴配置、让 AI 生成。</span>
              <button type="button" className="x-资源主钮" onClick={打开添加}>添加法宝</button>
            </div>
          ) : (
            <div className="x-内库法宝墙">
              {插件们.map((项) => (
                <article
                  key={项.名称}
                  className="x-内库法宝卡 x-内库已装卡"
                  data-态={项.启用 ? '启用' : '停用'}
                  data-可点="是"
                  onClick={() =>
                    设已装详情({
                      键: `法宝_${项.名称}`,
                      名称: 项.名称,
                      图标: 项.图标,
                      来源: 来源文案(项.来源),
                      描述: 项.描述 || '没有填写介绍。',
                      分类: [...new Set([...(项.分类 || []), 项.传输 === 'http' ? '远程' : '本地'])],
                      元信息: [
                        ['来源', 来源文案(项.来源)],
                        ['市场', 项.市场名称 || '—'],
                        ['传输', 项.传输 === 'http' ? '远程 HTTP' : '本地进程'],
                        ['地址 / 命令', 项.传输 === 'http' ? 项.地址 : `${项.命令} ${项.参数.join(' ')}`.trim()],
                        ['环境变量', `${Object.keys(项.环境变量 || {}).length} 个`],
                        ['状态', 项.启用 ? '已启用' : '已停用']
                      ]
                    })
                  }
                >
                  <div className="x-内库法宝头">
                    <图标块 值={项.图标} 名称={项.名称} />
                    <div>
                      <strong>{项.名称}</strong>
                      <div className="x-内库标签行">
                        <span className="x-内库源标" data-源={来源文案(项.来源)}>{来源文案(项.来源)}</span>
                        {[...new Set([...(项.分类 || []), 项.传输 === 'http' ? '远程' : '本地'])].map((标签) => <span key={标签} className="x-内库标签">{标签}</span>)}
                      </div>
                    </div>
                    <span className="x-资源标" data-态={项.启用 ? '启用' : '停用'}>{项.启用 ? '已启用' : '已停用'}</span>
                  </div>
                  <p className="x-内库法宝地址">{项.传输 === 'http' ? 项.地址 : `${项.命令} ${项.参数.join(' ')}`}</p>
                  <div className="x-内库法宝元">
                    <span>{Object.keys(项.环境变量 || {}).length} 个环境变量</span>
                    {项.请求头 ? <span>含自定义请求头</span> : null}
                  </div>
                  <div className="x-内库法宝脚" onClick={(事件) => 事件.stopPropagation()}>
                    <button type="button" className="x-图标钮" aria-label="MCP 设置" title="MCP 设置" onClick={打开设置MCP}><图形 名="设置" /></button>
                    <button type="button" className="x-图标钮" aria-label={项.启用 ? '停用法宝' : '启用法宝'} title={项.启用 ? '停用法宝' : '启用法宝'} disabled={Boolean(切换中)} onClick={() => void 切换法宝(项)}>
                      <图形 名="启停" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : null}

      {就绪 && 页签 === '连接器' && 看已安装 ? (
        <>
              <div className="x-内库已装头">
                <div>
                  <strong>已连接</strong>
                  <span>已安装的 MCP 工具和自建数据连接都集中在这里。</span>
                </div>
                <div className="x-内库已装筛">
                  <button type="button" className="x-资源次钮 x-内库带字钮" aria-label="MCP 设置" title="MCP 设置" onClick={打开设置MCP}><图形 名="设置" /><span>MCP 设置</span></button>
                  <button type="button" className="x-资源次钮 x-内库带字钮" aria-label="刷新" title="刷新" onClick={() => void 刷新()}><图形 名="刷新" /><span>刷新</span></button>
                </div>
              </div>
              {插件们.length ? (
                <div className="x-内库法宝墙">
                  {插件们.map((项) => (
                    <article
                      key={项.名称}
                      className="x-内库法宝卡 x-内库已装卡"
                      data-态={项.启用 ? '启用' : '停用'}
                      data-可点="是"
                      onClick={() =>
                        设已装详情({
                          键: `灵脉_${项.名称}`,
                          名称: 项.名称,
                          图标: 项.图标,
                          来源: 来源文案(项.来源),
                          描述: 项.描述 || '没有填写介绍。',
                          分类: [...new Set([...(项.分类 || []), 项.传输 === 'http' ? '远程' : '本地'])],
                          元信息: [
                            ['来源', 来源文案(项.来源)],
                            ['市场', 项.市场名称 || '—'],
                            ['传输', 项.传输 === 'http' ? '远程 HTTP' : '本地进程'],
                            ['地址 / 命令', 项.传输 === 'http' ? 项.地址 : `${项.命令} ${项.参数.join(' ')}`.trim()],
                            ['状态', 项.启用 ? '已启用' : '已停用']
                          ]
                        })
                      }
                    >
                      <div className="x-内库法宝头">
                        <图标块 值={项.图标} 名称={项.名称} />
                        <div>
                          <strong>{项.名称}</strong>
                          <div className="x-内库标签行">
                            <span className="x-内库源标" data-源={来源文案(项.来源)}>{来源文案(项.来源)}</span>
                            {(项.分类 || []).map((标签) => <span key={标签} className="x-内库标签">{标签}</span>)}
                            <span className="x-内库标签">{项.传输 === 'http' ? '远程' : '本地'}</span>
                          </div>
                        </div>
                        <span className="x-资源标" data-态={项.启用 ? '启用' : '停用'}>{项.启用 ? '已启用' : '已停用'}</span>
                      </div>
                      <p className="x-内库法宝地址">{项.传输 === 'http' ? 项.地址 : `${项.命令} ${项.参数.join(' ')}`}</p>
                      <div className="x-内库法宝脚" onClick={(事件) => 事件.stopPropagation()}>
                        <button type="button" className="x-图标钮" aria-label="MCP 设置" title="MCP 设置" onClick={打开设置MCP}><图形 名="设置" /></button>
                        <button type="button" className="x-图标钮" aria-label={项.启用 ? '停用连接' : '启用连接'} title={项.启用 ? '停用连接' : '启用连接'} disabled={Boolean(切换中)} onClick={() => void 切换法宝(项)}>
                          <图形 名="启停" />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : null}
              <section className="x-内库连接器管理">
                <div className="x-内库已装头">
                  <div>
                    <strong>自建灵脉</strong>
                    <span>RSS、WebDAV、CalDAV、IMAP/SMTP、飞书、Slack 与自定义 HTTP。</span>
                  </div>
                  <span className="x-内库共">{连接器们.length} 个</span>
                </div>
                <连接器面 嵌入 刷新信号={刷新信号} on列表变化={设连接器们} />
              </section>
        </>
      ) : null}

      {详情 ? (
        <div className="x-内库遮罩" role="presentation" onMouseDown={() => { if (!安装中) 设详情(null) }}>
          <section className="x-内库详情" role="dialog" aria-modal="true" aria-label={`${详情.名称}详情`} onMouseDown={(事件) => 事件.stopPropagation()}>
            <header className="x-内库详情头">
              <图标块 值={详情.图标} 名称={详情.名称} 大 />
              <div>
                <small>{详情.市场名称} · {详情.来源}</small>
                <h2>{详情.名称}</h2>
                <p>{详情.作者 || '未知作者'} · {版本文案(详情.版本)}</p>
              </div>
              <button type="button" className="x-图标钮" aria-label="关闭详情" title="关闭" onClick={() => 设详情(null)}><图形 名="关闭" /></button>
            </header>
            <div className="x-内库详情体">
              <p>{详情.简介 || '没有简介。'}</p>
              {详情.分类.length ? (
                <div className="x-内库详情标签">
                  {详情.分类.map((项) => <span key={项}>{项}</span>)}
                </div>
              ) : null}
              {页签 === '客卿' && 详情.提示词 ? (
                <div className="x-内库详情段">
                  <strong>提示词预览</strong>
                  <pre>{详情.提示词.slice(0, 1600)}{详情.提示词.length > 1600 ? '\n…' : ''}</pre>
                </div>
              ) : null}
              {页签 !== '功法' && 页签 !== '客卿' && 详情.插件 ? (
                <div className="x-内库详情段">
                  <strong>连接方式</strong>
                  <dl>
                    <div><dt>传输</dt><dd>{详情.插件.安装形态 === '技能' ? '导入为本机技能' : 详情.插件.传输 === 'http' ? '远程 HTTP' : '本地进程'}</dd></div>
                    <div><dt>包类型</dt><dd>{详情.插件.包类型 || '工具'}</dd></div>
                    <div><dt>安装形态</dt><dd>{详情.插件.安装形态 === 'DSH' ? `需 ${详情.插件.宿主 || 'DSH'} 宿主` : 详情.插件.安装形态 === '技能' ? '技能型插件' : 'MCP 法宝'}</dd></div>
                    <div><dt>环境变量</dt><dd>{详情.插件.环境变量.length ? 详情.插件.环境变量.join('、') : '无'}</dd></div>
                  </dl>
                </div>
              ) : null}
              <div className="x-内库详情统计">
                {详情下载数 > 0 ? <span>下载 {详情下载数}</span> : null}
                {详情星序数 > 0 ? <span>收藏 {详情星序数}</span> : null}
                {详情下载数 === 0 && 详情星序数 === 0 ? <span>数据来源：市场</span> : null}
                {详情.来源地址 ? <a href={详情.来源地址} target="_blank" rel="noreferrer">查看来源</a> : null}
              </div>
              {安装中 === 详情.键 || 安装中 === `${详情.键}#团` ? <安装进度条 进度={安装进度} 详细 /> : null}
              {!详情.可安装 ? <div className="x-资源提示" data-态="错">{详情.原因 || '当前环境不可安装'}</div> : null}
            </div>
            <footer className="x-内库详情脚">
              <button type="button" className="x-资源次钮" onClick={() => 设详情(null)}>关闭</button>
              {已安装此条(详情) ? (
                <button type="button" className="x-资源次钮" disabled>已安装</button>
              ) : 页签 === '功法' || 页签 === '客卿' ? (
                <button type="button" className="x-内库添加" disabled={Boolean(安装中) || !详情.可安装} onClick={() => void 安装市场条目(详情)}>
                  {安装中 === 详情.键 ? '安装中…' : `一键安装${页签文案[页签].条目}`}
                </button>
              ) : 详情.插件?.安装形态 === '技能' ? (
                <button type="button" className="x-内库添加" disabled={Boolean(安装中) || !详情.可安装} onClick={() => void 安装市场条目(详情)}>
                  {安装中 === 详情.键 ? '导入中…' : '导入为技能并启用'}
                </button>
              ) : (
                <>
                  <button type="button" className="x-资源次钮" disabled={Boolean(安装中) || !详情.可安装} onClick={() => void 安装市场条目(详情, false)}>
                    {安装中 === 详情.键 ? '安装中…' : '安装'}
                  </button>
                  <button type="button" className="x-内库添加" disabled={Boolean(安装中) || !详情.可安装} onClick={() => void 安装市场条目(详情, true)}>
                    安装并启用
                  </button>
                </>
              )}
              {页签 === '客卿' && (详情.成团人数 || 0) > 0 ? (
                <button type="button" className="x-资源次钮" disabled={Boolean(安装中) || !详情.可安装} onClick={() => void 变成客卿团(详情)}>
                  {安装中 === `${详情.键}#团` ? '成团中…' : '一键变成 Agent 团队'}
                </button>
              ) : null}
            </footer>
          </section>
        </div>
      ) : null}

      {已装详情 ? (
        <div className="x-内库遮罩" role="presentation" onMouseDown={() => 设已装详情(null)}>
          <section className="x-内库详情" role="dialog" aria-modal="true" aria-label={`${已装详情.名称}介绍`} onMouseDown={(事件) => 事件.stopPropagation()}>
            <header className="x-内库详情头">
              <图标块 值={已装详情.图标} 名称={已装详情.名称} 大 />
              <div>
                <small>{已装详情.来源} · 本机</small>
                <h2>{已装详情.名称}</h2>
              </div>
              <button type="button" className="x-图标钮" aria-label="关闭介绍" title="关闭" onClick={() => 设已装详情(null)}><图形 名="关闭" /></button>
            </header>
            <div className="x-内库详情体">
              <p>{已装详情.描述 || '没有填写介绍。'}</p>
              <div className="x-内库详情标签">
                <span className="x-内库源标" data-源={已装详情.来源}>{已装详情.来源}</span>
                {已装详情.分类.map((项) => <span key={项}>{项}</span>)}
              </div>
              <div className="x-内库详情段">
                <strong>条目信息</strong>
                <dl>
                  {已装详情.元信息.map(([键, 值]) => (
                    <div key={键}><dt>{键}</dt><dd>{值}</dd></div>
                  ))}
                </dl>
              </div>
            </div>
            <footer className="x-内库详情脚">
              <button type="button" className="x-资源次钮" onClick={() => 设已装详情(null)}>关闭</button>
            </footer>
          </section>
        </div>
      ) : null}

      {添加选择开 ? (
        <div className="x-内库遮罩 x-内库轻遮" role="presentation" onMouseDown={() => 设添加选择开(false)}>
          <section className="x-内库方式" role="dialog" aria-modal="true" aria-label={`选择${页签文案[页签].添加}方式`} onMouseDown={(事件) => 事件.stopPropagation()}>
            <header className="x-内库方式头">
              <strong>{页签文案[页签].添加}</strong>
              <button type="button" className="x-图标钮" aria-label="关闭" title="关闭" onClick={() => 设添加选择开(false)}><图形 名="关闭" /></button>
            </header>
            <div className="x-内库方式列">
              {页签 === '功法' ? (
                <>
                  <button type="button" className="x-内库方式项" onClick={() => 选择添加工序('上传')}>
                    <图形 名="上传" 大 /><span><strong>上传文件或 ZIP</strong><em>文件、文件夹、ZIP 合并入口，也支持直接拖入</em></span>
                  </button>
                  <button type="button" className="x-内库方式项" onClick={() => 选择添加工序('AI')}>
                    <图形 名="AI" 大 /><span><strong>AI 生成功法</strong><em>描述目标、步骤和边界，生成后直接导入</em></span>
                  </button>
                  <button type="button" className="x-内库方式项" onClick={() => { 设添加选择开(false); 设管理提示(''); void 打开技能编辑() }}>
                    <图形 名="编辑" 大 /><span><strong>手动新建</strong><em>在编辑器里写 YAML 与正文</em></span>
                  </button>
                </>
              ) : 页签 === '客卿' ? (
                <>
                  <button type="button" className="x-内库方式项" onClick={() => 选择添加工序('上传')}>
                    <图形 名="上传" 大 /><span><strong>上传客卿文件</strong><em>文件、文件夹合并入口，也支持直接拖入</em></span>
                  </button>
                  <button type="button" className="x-内库方式项" onClick={() => 选择添加工序('AI')}>
                    <图形 名="AI" 大 /><span><strong>AI 生成客卿</strong><em>说明它擅长什么、如何工作、输出什么</em></span>
                  </button>
                  <button type="button" className="x-内库方式项" onClick={() => { 设添加选择开(false); 设管理提示(''); 设个性草稿({ 类型: '专家', 名称: '', 描述: '', 提示词: '', 标签: '', 图标: '🧭' }) }}>
                    <图形 名="编辑" 大 /><span><strong>手动新建 Agent 角色</strong><em>填写名称、描述、标签与提示词</em></span>
                  </button>
                </>
              ) : 页签 === '法宝' ? (
                <>
                  <button type="button" className="x-内库方式项" onClick={() => 选择添加工序('上传')}>
                    <图形 名="上传" 大 /><span><strong>上传 MCP 配置</strong><em>文件、文件夹合并入口，也支持直接拖入 JSON</em></span>
                  </button>
                  <button type="button" className="x-内库方式项" onClick={() => 选择添加工序('AI')}>
                    <图形 名="AI" 大 /><span><strong>AI 生成法宝</strong><em>只生成配置预览，保存前必须由你确认</em></span>
                  </button>
                  <button type="button" className="x-内库方式项" onClick={() => 选择添加工序('粘贴')}>
                    <图形 名="粘贴" 大 /><span><strong>粘贴 MCP JSON</strong><em>直接粘贴配置文本并预览</em></span>
                  </button>
                  <button type="button" className="x-内库方式项" onClick={() => { 设添加选择开(false); 打开设置MCP() }}>
                    <图形 名="设置" 大 /><span><strong>手动配置</strong><em>在 MCP 设置里逐项填写</em></span>
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="x-内库方式项" onClick={() => { 设添加选择开(false); 设看已安装(true); 滚动到连接器() }}>
                    <图形 名="编辑" 大 /><span><strong>自建灵脉</strong><em>RSS、网盘、邮件、飞书、Slack 或自定义 HTTP</em></span>
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      ) : null}

      {添加开 ? (
        <div className="x-内库遮罩 x-内库抽屉遮" role="presentation" onMouseDown={() => { if (!添加中 && !编辑中) 设添加开(false) }}>
          <section className="x-内库层 x-内库添加层 x-内库抽屉" role="dialog" aria-modal="true" aria-label={页签文案[页签].添加} onMouseDown={(事件) => 事件.stopPropagation()}>
            <header className="x-内库层头">
              <div>
                <h2>{页签文案[页签].添加}</h2>
                <p>{工序说明(添加工序)}</p>
              </div>
              <button type="button" className="x-图标钮" aria-label="关闭" title="关闭" disabled={Boolean(添加中)} onClick={() => 设添加开(false)}><图形 名="关闭" /></button>
            </header>

            {添加错误 ? <div className="x-资源提示" data-态="错" role="alert">{添加错误}</div> : null}

            <div className="x-内库添加体">
              {添加工序 === '上传' ? (
                <>
                  <div
                    className="x-内库拖区"
                    data-态={拖入中 ? '忙' : '闲'}
                    onDragOver={(事件) => { 事件.preventDefault() }}
                    onDrop={(事件) => void 处理拖入(事件)}
                  >
                    <图形 名="上传" 大 />
                    <strong>{拖入中 ? '正在读取…' : 页签 === '功法' ? '拖拽文件、文件夹或 ZIP 到这里' : 页签 === '客卿' ? '拖拽客卿文件或文件夹到这里' : '拖拽 MCP JSON 或文件夹到这里'}</strong>
                    <span>{页签 === '功法' ? '文件夹需包含 SKILL.md；也支持 .md、.markdown、.txt 与 .zip。' : 页签 === '客卿' ? '支持标准 JSON、Markdown 与文本；批量文件会逐个导入。' : '支持单个或批量 JSON 配置；解析后先预览再保存。'}</span>
                    <div className="x-内库拖区动作">
                      <button type="button" className="x-轻钮" disabled={拖入中 || Boolean(编辑中) || Boolean(添加中)} onClick={() => 合并输入.current?.click()}>
                        {页签 === '法宝' ? '选择 JSON' : '选择文件'}
                      </button>
                      {页签 !== '法宝' ? (
                        <button type="button" className="x-轻钮" disabled={拖入中 || Boolean(编辑中) || Boolean(添加中)} onClick={() => void 导入技能('文件夹')}>
                          选择文件夹
                        </button>
                      ) : (
                        <button type="button" className="x-轻钮" disabled={拖入中 || Boolean(编辑中) || Boolean(添加中)} onClick={() => void 导入法宝('文件夹')}>
                          选择文件夹
                        </button>
                      )}
                      {页签 === '功法' ? (
                        <button type="button" className="x-轻钮" disabled={拖入中 || Boolean(编辑中) || Boolean(添加中)} onClick={() => 压缩包输入.current?.click()}>
                          选择 ZIP
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <p className="x-内库拖提示">一次只处理一个条目；导入后进入已安装视图，默认停用。</p>
                </>
              ) : null}

              {添加工序 === 'AI' ? (
                <div className="x-内库AI">
                  <div><strong>{页签 === '功法' ? 'AI 生成功法' : 页签 === '客卿' ? 'AI 生成客卿' : 'AI 生成法宝'}</strong><span>{页签 === '法宝' ? '只生成配置预览，保存前必须由你确认。' : '描述目标、工作方式与输出要求，生成后写入对应库。'}</span></div>
                  <textarea rows={6} value={添加描述} onChange={(事件) => 设添加描述(事件.target.value)} placeholder={页签 === '功法' ? '例如：帮我做一个每周整理会议纪要的功法，先提取结论，再列行动项与负责人。' : 页签 === '客卿' ? '例如：一位严谨的合同审阅客卿，先列风险条款，再给修改建议和谈判底线。' : '例如：连接一个本地 SQLite 数据库的 MCP 工具，或者生成一个远程文档搜索服务配置。'} />
                  <button type="button" className="x-内库添加" disabled={Boolean(添加中)} onClick={() => void 执行AI添加()}>
                    {添加中 === 'AI' ? '生成中…' : 'AI 生成'}
                  </button>
                </div>
              ) : null}

              {添加工序 === '粘贴' ? (
                <div className="x-内库粘贴">
                  <strong>粘贴 MCP JSON</strong>
                  <textarea rows={8} value={法宝原文} onChange={(事件) => 设法宝原文(事件.target.value)} placeholder={'{"servers":[{"名称":"…","传输":"http","地址":"https://…","启用":false}]}'} />
                  <button type="button" className="x-资源次钮" disabled={Boolean(添加中)} onClick={() => void 解析法宝原文()}>
                    {添加中 === '文本' ? '解析中…' : '预览配置'}
                  </button>
                </div>
              ) : null}
            </div>
            <input
              ref={合并输入}
              type="file"
              accept={页签 === '功法' ? '.md,.markdown,.txt,.zip' : 页签 === '客卿' ? '.json,.md,.markdown,.txt' : '.json'}
              hidden
              onChange={(事件) => {
                const 文件 = 事件.target.files?.[0]
                事件.target.value = ''
                if (文件) void 合并选择文件(文件)
              }}
            />
            <input ref={压缩包输入} type="file" accept=".zip" hidden onChange={(事件) => { const 文件 = 事件.target.files?.[0]; 事件.target.value = ''; if (文件) void 导入技能压缩包(文件) }} />
            <input ref={文本输入} type="file" accept=".md,.markdown,.txt" hidden onChange={(事件) => { const 文件 = 事件.target.files?.[0]; 事件.target.value = ''; if (文件) void 导入技能文本(文件) }} />
          </section>
        </div>
      ) : null}

      {插件预览.length ? (
        <div className="x-内库遮罩" role="presentation" onMouseDown={() => { if (!插件保存中) 设插件预览([]) }}>
          <section className="x-内库层 x-内库预览层" role="dialog" aria-modal="true" aria-label="法宝配置预览" onMouseDown={(事件) => 事件.stopPropagation()}>
            <header className="x-内库层头">
              <div><h2>法宝配置预览</h2><p>确认名称、传输和地址后再写入本机 MCP；默认不启用。</p></div>
              <button type="button" className="x-图标钮" aria-label="关闭预览" title="关闭" disabled={插件保存中} onClick={() => 设插件预览([])}><图形 名="关闭" /></button>
            </header>
            <div className="x-内库预览列">
              {插件预览.map((项, 序号) => (
                <article key={`${项.名称}_${序号}`} className="x-内库预览项">
                  <div><strong>{项.名称}</strong><span>{项.传输 === 'http' ? '远程 HTTP' : '本地进程'}</span></div>
                  <code>{项.传输 === 'http' ? 项.地址 : `${项.命令} ${项.参数.join(' ')}`}</code>
                  <p>{Object.keys(项.环境变量 || {}).length ? `需配置：${Object.keys(项.环境变量).join('、')}` : '无需额外环境变量'}</p>
                </article>
              ))}
            </div>
            <footer className="x-内库详情脚">
              <button type="button" className="x-资源次钮" disabled={插件保存中} onClick={() => 设插件预览([])}>取消</button>
              <button type="button" className="x-资源次钮" disabled={插件保存中} onClick={() => void 保存插件预览(false)}>
                {插件保存中 ? '保存中…' : '仅安装'}
              </button>
              <button type="button" className="x-内库添加" disabled={插件保存中} onClick={() => void 保存插件预览(true)}>安装并启用</button>
            </footer>
          </section>
        </div>
      ) : null}

      {市场添加选择开 ? (
        <div className="x-内库遮罩 x-内库轻遮" role="presentation" onMouseDown={() => 设市场添加选择开(false)}>
          <section className="x-内库方式" role="dialog" aria-modal="true" aria-label="添加市场方式" onMouseDown={(事件) => 事件.stopPropagation()}>
            <header className="x-内库方式头">
              <strong>添加市场</strong>
              <button type="button" className="x-图标钮" aria-label="关闭" title="关闭" onClick={() => 设市场添加选择开(false)}><图形 名="关闭" /></button>
            </header>
            <p className="x-内库方式说">添加市场标签后按页浏览整站目录；市场里的条目不会被一次性拉成本地功法或客卿。</p>
            <div className="x-内库方式列">
              <button type="button" className="x-内库方式项" onClick={() => 打开市场编辑()}>
                <图形 名="编辑" 大 /><span><strong>手动填写市场</strong><em>填写名称、协议、地址与鉴权，适合已知标准 JSON 索引</em></span>
              </button>
              {页签 === '客卿' ? (
                <>
                  <button type="button" className="x-内库方式项" onClick={() => { 设市场添加选择开(false); 设网站市场类型('专家') }}>
                    <图形 名="网站" 大 /><span><strong>添加 Agent 市场</strong><em>接入 Agent 市场标签，按页浏览整站 Agent 目录，不自动写入角色库</em></span>
                  </button>
                  <button type="button" className="x-内库方式项" onClick={() => { 设市场添加选择开(false); 设网站市场类型('专家团') }}>
                    <图形 名="网站" 大 /><span><strong>添加 Agent 团队市场</strong><em>输入网址，自动把该站点的 Agent 团队市场全部拉取到本机</em></span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="x-内库方式项"
                  onClick={() => {
                    设市场添加选择开(false)
                    设网站市场类型(页签 === '功法' ? '技能' : 页签 === '法宝' ? '插件' : '连接器')
                  }}
                >
                  <图形 名="网站" 大 /><span><strong>添加{页签文案[页签].市场}</strong><em>接入站点市场标签，按页浏览整站目录，不自动安装条目</em></span>
                </button>
              )}
            </div>
          </section>
        </div>
      ) : null}

      {网站市场类型 ? (
        <div className="x-内库遮罩 x-内库抽屉遮" role="presentation" onMouseDown={() => 设网站市场类型(null)}>
          <section className="x-内库层 x-内库添加层 x-内库抽屉 x-内库市场抽屉" role="dialog" aria-modal="true" aria-label="添加网站市场" onMouseDown={(事件) => 事件.stopPropagation()}>
            <header className="x-内库层头">
              <div>
                <h2>
                  {网站市场类型 === '技能' ? '添加技能市场'
                    : 网站市场类型 === '专家' ? '添加 Agent 市场'
                      : 网站市场类型 === '专家团' ? '添加 Agent 团队市场'
                        : 网站市场类型 === '插件' ? '添加插件市场'
                          : '添加连接器市场'}
                </h2>
                <p>输入站点网址后自动识别接口与分页，把该网址对应市场的全部资源拉取到本机；安装后默认停用。</p>
              </div>
              <button type="button" className="x-图标钮" aria-label="关闭" title="关闭" onClick={() => 设网站市场类型(null)}><图形 名="关闭" /></button>
            </header>
            <div className="x-内库添加体">
              {网站市场类型 === '技能' || 网站市场类型 === '专家' || 网站市场类型 === '插件' ? (
                <市场接入
                  类型={网站市场类型}
                  on完成={(结果: 外部市场接入结果) => {
                    设市场们(结果.市场)
                    记住市场(结果.配置.id)
                    设网站市场类型(null)
                  }}
                />
              ) : (
                <网站导入 类型={网站市场类型} on完成={() => void 刷新()} />
              )}
            </div>
          </section>
        </div>
      ) : null}

      {市场编辑 ? (
        <div className="x-内库遮罩" role="presentation" onMouseDown={() => { if (!市场保存中 && !市场测试中) 设市场编辑(null) }}>
          <section className="x-内库层 x-内库市场层" role="dialog" aria-modal="true" aria-label="市场配置" onMouseDown={(事件) => 事件.stopPropagation()}>
            <header className="x-内库层头">
              <div><h2>{市场编辑.id ? '编辑市场' : `添加${页签文案[页签].市场}`}</h2><p>名称可以自定义；地址指向市场根地址、技能目录网页或标准 JSON 索引。</p></div>
              <button type="button" className="x-图标钮" aria-label="关闭市场配置" title="关闭" disabled={市场保存中 || 市场测试中} onClick={() => 设市场编辑(null)}><图形 名="关闭" /></button>
            </header>
            {市场测试结果 ? <div className="x-资源提示" data-态={市场测试结果.includes('失败') ? '错' : '信'}>{市场测试结果}</div> : null}
            <div className="x-内库市场表单">
              <label>市场名称<input autoFocus value={市场编辑.名称} onChange={(事件) => 设市场编辑((旧) => 旧 ? { ...旧, 名称: 事件.target.value } : 旧)} placeholder="例如 我的功法市场" /></label>
              <label>协议
                <select value={市场编辑.协议} onChange={(事件) => 设市场编辑((旧) => 旧 ? { ...旧, 协议: 事件.target.value as 外部市场写入['协议'] } : 旧)}>
                  {协议们(页签).map((项) => <option key={项} value={项}>{项}</option>)}
                </select>
              </label>
              <label>地址<input value={市场编辑.地址} onChange={(事件) => 设市场编辑((旧) => 旧 ? { ...旧, 地址: 事件.target.value } : 旧)} placeholder={页签 === '功法' ? 'https://clawhub.ai、技能目录网页或标准 JSON 索引' : 页签 === '客卿' ? 'https://…/experts.json' : 'https://registry.modelcontextprotocol.io 或标准 JSON 索引'} /></label>
              <label>访问令牌<input type="password" value={市场编辑.令牌 || ''} onChange={(事件) => 设市场编辑((旧) => 旧 ? { ...旧, 令牌: 事件.target.value } : 旧)} placeholder="可选，Authorization: Bearer" /></label>
              <label>自定义请求头<input value={市场编辑.请求头 || ''} onChange={(事件) => 设市场编辑((旧) => 旧 ? { ...旧, 请求头: 事件.target.value } : 旧)} placeholder='{"X-Api-Key":"…"}' /></label>
              <label>备注<input value={市场编辑.备注 || ''} onChange={(事件) => 设市场编辑((旧) => 旧 ? { ...旧, 备注: 事件.target.value } : 旧)} placeholder="可选" /></label>
            </div>
            <footer className="x-内库详情脚">
              <button type="button" className="x-资源次钮" disabled={市场保存中 || 市场测试中} onClick={() => 设市场编辑(null)}>取消</button>
              <button type="button" className="x-资源次钮" disabled={市场保存中 || 市场测试中} onClick={() => void 测试市场()}>{市场测试中 ? '测试中…' : '测试连接'}</button>
              <button type="button" className="x-内库添加" disabled={市场保存中 || 市场测试中} onClick={() => void 保存市场()}>{市场保存中 ? '保存中…' : '保存市场'}</button>
            </footer>
          </section>
        </div>
      ) : null}

      {市场管理开 ? (
        <div className="x-内库遮罩" role="presentation" onMouseDown={() => 设市场管理开(false)}>
          <section className="x-内库层" role="dialog" aria-modal="true" aria-label="市场管理" onMouseDown={(事件) => 事件.stopPropagation()}>
            <header className="x-内库层头">
              <div><h2>管理{页签文案[页签].市场}</h2><p>可添加多个市场；删除市场不会删除已经安装的{页签文案[页签].条目}。</p></div>
              <button type="button" className="x-图标钮" aria-label="关闭市场管理" title="关闭" onClick={() => 设市场管理开(false)}><图形 名="关闭" /></button>
            </header>
            <div className="x-内库市场管理列">
              {页签市场们.length === 0 ? <div className="x-内库空">还没有外接市场。</div> : 页签市场们.map((项) => (
                <div key={项.id} className="x-内库市场管理项">
                  <div><strong>{项.名称}</strong><span>{项.协议} · {项.内容类型 === '专家' ? '客卿' : 项.内容类型 === '连接器' ? '灵脉' : 项.内容类型} · {项.地址}</span></div>
                  <div>
                    <button type="button" className="x-资源次钮" onClick={() => 打开市场编辑(项)}>编辑</button>
                    <button type="button" className="x-资源次钮" onClick={() => void 删除市场(项)}>删除</button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : null}

      {个性草稿 ? (
        <div className="x-能力编辑遮罩" role="presentation" onMouseDown={() => { if (!编辑中) 设个性草稿(null) }}>
          <section className="x-能力编辑" role="dialog" aria-modal="true" aria-label="编辑 Agent 角色" onMouseDown={(事件) => 事件.stopPropagation()}>
            <div className="x-能力编辑头">
              <strong>{个性草稿.id ? '编辑 Agent 角色' : '新建 Agent 角色'}</strong>
              <button type="button" className="x-资源次钮" disabled={编辑中} onClick={() => 设个性草稿(null)}>关闭</button>
            </div>
            {管理提示 ? <div className="x-资源提示" data-态="错" role="alert">{管理提示}</div> : null}
            <div className="x-能力编辑栅">
              <label>类型
                <select value={个性草稿.类型} onChange={(事件) => 设个性草稿((旧) => 旧 ? { ...旧, 类型: 事件.target.value as 专家个性写入['类型'] } : 旧)}>
                  <option value="专家">Agent 角色</option>
                  <option value="个性">个性</option>
                </select>
              </label>
              <label>名称<input autoFocus value={个性草稿.名称} onChange={(事件) => 设个性草稿((旧) => 旧 ? { ...旧, 名称: 事件.target.value } : 旧)} placeholder="例如 合同审阅 Agent" /></label>
              <label>图标<input value={个性草稿.图标 || ''} onChange={(事件) => 设个性草稿((旧) => 旧 ? { ...旧, 图标: 事件.target.value } : 旧)} placeholder="一个 emoji 或短字符" /></label>
              <label>标签<input value={个性草稿.标签 || ''} onChange={(事件) => 设个性草稿((旧) => 旧 ? { ...旧, 标签: 事件.target.value } : 旧)} placeholder="用顿号分隔" /></label>
            </div>
            <label>描述<input value={个性草稿.描述 || ''} onChange={(事件) => 设个性草稿((旧) => 旧 ? { ...旧, 描述: 事件.target.value } : 旧)} placeholder="一句话说明用途" /></label>
            <label>提示词<textarea rows={9} value={个性草稿.提示词} onChange={(事件) => 设个性草稿((旧) => 旧 ? { ...旧, 提示词: 事件.target.value } : 旧)} placeholder="启用后写入系统提示的内容" /></label>
            <label className="x-能力编辑勾"><input type="checkbox" checked={个性草稿.启用 !== false} onChange={(事件) => 设个性草稿((旧) => 旧 ? { ...旧, 启用: 事件.target.checked } : 旧)} />保存后启用</label>
            <div className="x-能力编辑脚">
              <button type="button" className="x-资源次钮" disabled={编辑中} onClick={() => 设个性草稿(null)}>取消</button>
              <button type="button" className="x-资源主钮" disabled={编辑中} onClick={() => void 保存个性()}>{编辑中 ? '保存中…' : '保存'}</button>
            </div>
          </section>
        </div>
      ) : null}

      {技能草稿 ? (
        <div className="x-能力编辑遮罩" role="presentation" onMouseDown={() => { if (!编辑中) 设技能草稿(null) }}>
          <section className="x-能力编辑 x-能力编辑宽" role="dialog" aria-modal="true" aria-label="编辑功法" onMouseDown={(事件) => 事件.stopPropagation()}>
            <div className="x-能力编辑头">
              <strong>{技能草稿.编辑 ? `编辑功法 · ${技能草稿.file || 技能草稿.name}` : '新建功法'}</strong>
              <button type="button" className="x-资源次钮" disabled={编辑中} onClick={() => 设技能草稿(null)}>关闭</button>
            </div>
            {管理提示 ? <div className="x-资源提示" data-态="错" role="alert">{管理提示}</div> : null}
            <div className="x-能力编辑栅">
              <label>名称<input autoFocus value={技能草稿.name} onChange={(事件) => 设技能草稿((旧) => 旧 ? { ...旧, name: 事件.target.value } : 旧)} placeholder="功法显示名" /></label>
              <label>文件名<input value={技能草稿.file || ''} disabled={Boolean(技能草稿.编辑)} onChange={(事件) => 设技能草稿((旧) => 旧 ? { ...旧, file: 事件.target.value } : 旧)} placeholder="可选，默认按名称生成" /></label>
              <label>标签<input value={技能草稿.tags || ''} onChange={(事件) => 设技能草稿((旧) => 旧 ? { ...旧, tags: 事件.target.value } : 旧)} placeholder="用顿号分隔" /></label>
            </div>
            <label>说明<input value={技能草稿.description} onChange={(事件) => 设技能草稿((旧) => 旧 ? { ...旧, description: 事件.target.value } : 旧)} placeholder="模型据此判断何时载入该功法" /></label>
            <label>功法内容<textarea rows={14} value={技能草稿.content} onChange={(事件) => 设技能草稿((旧) => 旧 ? { ...旧, content: 事件.target.value } : 旧)} placeholder={'---\nname: …\ndescription: …\n---\n\n在这里写功法正文与步骤'} /></label>
            <div className="x-能力编辑脚">
              <button type="button" className="x-资源次钮" disabled={编辑中} onClick={() => 设技能草稿(null)}>取消</button>
              <button type="button" className="x-资源主钮" disabled={编辑中} onClick={() => void 保存技能草稿()}>{编辑中 ? '保存中…' : '保存功法'}</button>
            </div>
          </section>
        </div>
      ) : null}
    </section>
  )
}

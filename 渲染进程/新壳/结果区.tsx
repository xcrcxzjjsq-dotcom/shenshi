import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type {
  任务运行记录,
  任务产物总览项,
  任务工作区变更结果,
  任务变更块结果,
  任务变更审阅记录,
  任务变更重做结果,
  任务回滚结果,
  文件预览结果,
  工作区树节点,
  编码Shell会话,
  工作区终端会话,
  编码搜索命中,
  编码运行时状态,
  内置网页状态,
  待你处理项,
  项目,
  专家团信息,
  知识来源 as 知识来源项
} from '../../共享/类型'
import type { 团队进度项 } from './use对话流事件'
import type { 工作模式 } from './工作模式'
import type { AgentRunSnapshot } from '../../共享/多智能体'
import { Agent树 } from './Agent树'
import { Agent种类文案, Agent状态文案, 格式Token } from './Agent展示'
import { 桥 } from '../接口/桥接'
import { 确认 } from '../组件/确认框'
import { 内联预览, 预览纯文本 } from './预览内容'
import { 错误文本 } from './反馈'
import { 取末段, 读本地对象, 写本地对象 } from './壳工具'
import { 专家团面 } from './专家团页'
import { MCP面板 } from './MCP面板'
import { 工具审计 } from './工具审计'
import { 上下文账本 } from './上下文账本'
import { 变更文件 } from './变更差异'
import type { 变更差异模式 } from './变更差异'
import { 源代码面板 } from './源代码面板'
import { 创建工作区运行时服务 } from './工作区运行时'
import type { 工作区运行时键 } from './工作区运行时'
import { 页面路径条 } from './页面路径条'
import type { 路径段 } from './页面路径条'

const 浏览嵌面 = lazy(() => import('./浏览页').then((模块) => ({ default: 模块.浏览面 })))
const 编码嵌面 = lazy(() => import('./编码').then((模块) => ({ default: 模块.编码面 })))

/** 启动等待上限；超时只结束界面等待，不谎称已结束后台进程 */
const 运行时启动超时毫秒 = 6000

/** 终端只保留有限输出，溢出时明确标记，避免静默丢掉开头；主进程单条命令上限 200KB，界面累计上限更高一层 */
const 终端输出上限 = 240000
const 终端实时上限 = 24000
const 终端输出截断标记 = '……（较早输出已省略，仅保留最近 240000 字符）\n'
const 终端实时截断标记 = '……（实时输出仅保留最近 24000 字符）\n'
const 终端主进程截断标记 = '……（输出过长，已截断'

function 修剪终端文本(文本: string, 上限: number, 标记: string): { 文本: string; 截断: boolean } {
  if (文本.length <= 上限) return { 文本, 截断: false }
  const 保留 = Math.max(0, 上限 - 标记.length)
  return { 文本: 标记 + 文本.slice(-保留), 截断: true }
}

function 带超时<T>(任务: Promise<T>, 毫秒: number): Promise<T> {
  return new Promise((完成, 失败) => {
    const 计时 = window.setTimeout(() => 失败(new Error('启动超时，可点卡片重试')), 毫秒)
    任务.then(
      (值) => {
        window.clearTimeout(计时)
        完成(值)
      },
      (错误) => {
        window.clearTimeout(计时)
        失败(错误)
      }
    )
  })
}

function 审阅时刻(值: number): string {
  if (!值) return '—'
  return new Date(值).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export type 结果区视图 = '概览' | '变更' | '源代码' | '文件' | '搜索' | '文档' | '预览' | '终端' | '浏览器' | '编码' | '客卿' | 'MCP' | '审计' | '账本' | '上下文'

interface 结果区属性 {
  会话id: string
  任务: 任务运行记录 | null
  产物: 任务产物总览项[]
  工作区: string
  /** 当前会话所属项目；没有归入项目时为空 */
  项目?: 项目 | null
  /** 等待你处理只读聚合；Progress 只取当前会话的确认项 */
  待你处理?: 待你处理项[]
  /** 已启用的专家团，来自输入框上的同一个团队列表 */
  团队?: 专家团信息[]
  /** 当前这一轮专家团的成员进度，来自对话流事件 */
  团队进度?: 团队进度项[]
  团队说明?: string
  /** M10：当前会话统一 AgentRun 快照；Progress 的 Agent 树、Context 收据与产物分组共用 */
  Agent快照?: AgentRunSnapshot | null
  Agent读取错误?: string
  Agent停止中?: Set<string>
  on停止Agent?: (id: string) => void
  /** 从 Agent 树跳到持久化编排画布，并带上这次运行用于回放 */
  on打开编排画布?: (定义id: string, 运行id?: string) => void
  /** 当前会话消息里实际引用过的知识来源 */
  知识来源?: 知识来源项[]
  on打开任务页?: () => void
  on打开会话: (会话id: string) => void
  on选择工作区: () => void
  on收起: () => void
  /** 把一段带上下文的指令交给左侧对话输入框；结果区不直接发送，避免打断正在生成的回答 */
  on交给AI?: (文本: string) => void
  /** 右栏内置浏览器是否占用原生网页层；应用壳据此决定网页层可见性 */
  on浏览器激活?: (开: boolean) => void
  /** 对话里点执行过程时递增；右栏切到概览，不把工具参数塞回消息列 */
  请求过程?: number
  /** 嵌入宿主内容层：去掉独立侧栏边框，宽高与开合交给宿主，内部工具状态不复制 */
  嵌入?: boolean
  /** 嵌入时隐藏自带标题栏；宿主必须提供等价的标题、收起和工具入口 */
  隐藏头?: boolean
  /** 当前对话工作模式；用于判断工具面板存档是否属于同一模式 */
  工作模式?: 工作模式
  /** 宿主指定视图；初次挂载、切换会话或该值变化时生效，之后用户仍可自行切换 */
  指定视图?: 结果区视图 | null
  /** 无面板存档时的默认视图；有存档仍优先恢复用户上次的工具与视图 */
  默认视图?: 结果区视图 | null
}

type 视图 = 结果区视图
/** 顶部一个工具页签可以包含多个细视图；合并后仍保留原视图的实现与状态 */
type 工具组 = '文件' | '源代码' | '搜索' | '预览' | '终端' | '浏览器' | '编码' | '客卿' | 'MCP' | '审计'

type 工具卡描述 = {
  键: 工具组
  名: string
  说明: string
  图标: string
}

type 动作卡描述 = {
  键: string
  名: string
  说明: string
  图标: string
}

type 工具面板存档 = {
  开?: 工具组[]
  选?: 视图 | null
  固定?: 工具组[]
  文件?: string
  文件们?: string[]
  模式?: 工作模式
}

type 工作区运行时 = Record<工作区运行时键, boolean>

const 工作区运行时键们: 工作区运行时键[] = ['编码', '浏览器', '终端']
const 空Agent停止中 = new Set<string>()

const 状态色: Record<string, string> = {
  运行中: 'run',
  等待输入: 'wait',
  已完成: 'ok',
  成功: 'ok',
  已停止: 'stop',
  失败: 'fail'
}

/** 视图归入哪个顶部工具页签 */
const 视图组: Record<视图, 工具组> = {
  概览: '文件',
  文档: '文件',
  变更: '源代码',
  账本: '审计',
  源代码: '源代码',
  审计: '审计',
  文件: '文件',
  搜索: '搜索',
  预览: '预览',
  终端: '终端',
  浏览器: '浏览器',
  编码: '编码',
  客卿: '客卿',
  MCP: 'MCP',
  上下文: '客卿'
}

const 组默认视图: Record<工具组, 视图> = {
  文件: '文件',
  源代码: '源代码',
  搜索: '搜索',
  预览: '预览',
  终端: '终端',
  浏览器: '浏览器',
  编码: '编码',
  客卿: '客卿',
  MCP: 'MCP',
  审计: '审计'
}

const 组信息: Record<工具组, { 名: string; 图标: string }> = {
  文件: { 名: '文件与文档', 图标: '文件夹' },
  源代码: { 名: '代码', 图标: '分支' },
  搜索: { 名: '搜索', 图标: '搜索' },
  预览: { 名: '预览', 图标: '预览' },
  终端: { 名: '终端', 图标: '终端' },
  浏览器: { 名: '浏览器', 图标: '浏览器' },
  编码: { 名: '编辑器', 图标: '编码' },
  客卿: { 名: '智能体', 图标: '人' },
  MCP: { 名: 'MCP', 图标: '连接' },
  审计: { 名: '审计', 图标: '检查' }
}

const 全部工具: 工具组[] = ['文件', '源代码', '搜索', '预览', '终端', '浏览器', '编码', '客卿', 'MCP', '审计']

/** 右栏四块：块只是现有工具组和视图的归组，不复制工具内部状态 */
type 右栏块 = 'Progress' | 'Artifacts' | 'Context' | 'Tools'

const 块顺序: 右栏块[] = ['Progress', 'Artifacts', 'Context', 'Tools']

const 块名: Record<右栏块, string> = {
  Progress: '进度',
  Artifacts: '产物',
  Context: '上下文',
  Tools: '工具'
}

const 块说明: Record<右栏块, string> = {
  Progress: '任务目标、步骤与运行状态',
  Artifacts: '文件、文档、预览、源代码与变更',
  Context: '工作区、任务、技能、智能体、MCP 与审计',
  Tools: '搜索、终端、浏览器与编辑器'
}

/** 每块只展示自己的工具组；Progress 直接复用概览，不显示工具页签 */
const 块工具组: Record<右栏块, 工具组[]> = {
  Progress: ['文件'],
  Artifacts: ['文件', '源代码', '预览'],
  Context: ['客卿', 'MCP', '审计'],
  Tools: ['搜索', '终端', '浏览器', '编码']
}

const 块默认组: Record<右栏块, 工具组> = {
  Progress: '文件',
  Artifacts: '文件',
  Context: '客卿',
  Tools: '终端'
}

const 块默认视图: Record<右栏块, 视图> = {
  Progress: '概览',
  Artifacts: '文件',
  Context: '上下文',
  Tools: '终端'
}

const 视图块: Record<视图, 右栏块> = {
  概览: 'Progress',
  文档: 'Artifacts',
  变更: 'Artifacts',
  源代码: 'Artifacts',
  文件: 'Artifacts',
  预览: 'Artifacts',
  搜索: 'Tools',
  终端: 'Tools',
  浏览器: 'Tools',
  编码: 'Tools',
  客卿: 'Context',
  MCP: 'Context',
  审计: 'Context',
  账本: 'Context',
  上下文: 'Context'
}


const 工具卡们: 工具卡描述[] = [
  { 键: '文件', 名: '文件与文档', 说明: '文件树、文档筛选与预览入口', 图标: '文件夹' },
  { 键: '源代码', 名: '代码', 说明: '源代码管理、变更审阅与回滚', 图标: '分支' },
  { 键: '搜索', 名: '搜索', 说明: '按内容搜索整个工作区', 图标: '搜索' },
  { 键: '终端', 名: '终端', 说明: '持久命令会话与输出', 图标: '终端' },
  { 键: '浏览器', 名: '浏览器', 说明: '预览网页、产物与日志', 图标: '浏览器' },
  { 键: '编码', 名: '编辑器', 说明: '多文件编辑与语言服务', 图标: '编码' },
  { 键: '客卿', 名: '智能体', 说明: '专家团与工具权限', 图标: '人' },
  { 键: 'MCP', 名: 'MCP', 说明: '服务器、工具与连接日志', 图标: '连接' },
  { 键: '审计', 名: '审计', 说明: '工具调用回放与上下文账本', 图标: '检查' },
  { 键: '预览', 名: '预览', 说明: '查看文件内容与版式', 图标: '预览' }
]

const 动作卡们: 动作卡描述[] = [
  { 键: '设置', 名: '设置', 说明: '模型、外观与工作区偏好', 图标: '设置' }
]

const 文档后缀 = ['.md', '.mdx', '.txt', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.pdf', '.csv']

function 是文档文件(名称: string): boolean {
  const 小写 = 名称.toLowerCase()
  return 文档后缀.some((后缀) => 小写.endsWith(后缀))
}

function 是文本文件(名称: string): boolean {
  return /\.(tsx?|jsx?|mjs|cjs|json|mdx?|txt|css|scss|less|html?|xml|ya?ml|toml|ini|py|go|rs|java|c|h|cpp|hpp|cs|php|rb|sh|ps1|bat|sql|vue|svelte)$/i.test(名称)
}

function 大小(值: number): string {
  if (!值) return '0 B'
  if (值 < 1024) return `${值} B`
  if (值 < 1024 * 1024) return `${(值 / 1024).toFixed(1)} KB`
  return `${(值 / 1024 / 1024).toFixed(1)} MB`
}

function 时间(值: number): string {
  if (!值) return ''
  const 日 = new Date(值)
  return `${String(日.getMonth() + 1).padStart(2, '0')}-${String(日.getDate()).padStart(2, '0')} ${String(日.getHours()).padStart(2, '0')}:${String(日.getMinutes()).padStart(2, '0')}`
}

function 拼路径(目录: string, 相对: string): string {
  if (!目录) return 相对
  const 分隔 = 目录.includes('\\') ? '\\' : '/'
  return `${目录.replace(/[\\/]$/, '')}${分隔}${相对.replace(/[\\/]/g, 分隔)}`
}

function 取父相对(相对: string): string {
  const 段 = 相对.replace(/\\/g, '/').split('/').filter(Boolean)
  return 段.slice(0, -1).join('/')
}

function 路径在内(子: string, 父: string): boolean {
  const 甲 = 子.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const 乙 = 父.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  return Boolean(乙) && (甲 === 乙 || 甲.startsWith(`${乙}/`))
}

function 替换路径前缀(路径: string, 旧前缀: string, 新前缀: string): string {
  if (!路径在内(路径, 旧前缀)) return 路径
  const 余 = 路径.replace(/\\/g, '/').slice(旧前缀.replace(/\\/g, '/').length).replace(/^\/+/, '')
  return [新前缀, 余].filter(Boolean).join('/')
}

/** 结果区用的一套线性图标，避免依赖字体或 emoji，尺寸随字号走 */
function 图标({ 名, 尺寸 = 14 }: { 名: string; 尺寸?: number }) {
  const 共用 = {
    width: 尺寸,
    height: 尺寸,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true
  }
  const 内容 = (() => {
    switch (名) {
      case '概览':
        return <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M8 13h8M8 16.5h5" /></>
      case '文件夹':
        return <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2h9A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" />
      case '搜索':
        return <><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></>
      case '文件':
        return <><path d="M6 3h7l5 5v13H6z" /><path d="M13 3v5h5M9 13h6M9 16.5h6" /></>
      case '文档':
        return <><path d="M5 4.5h13v15H5zM8 4.5v15M10.5 8h4.5M10.5 12h4.5" /></>
      case '连接':
        return <><path d="M9.5 14.5 14.5 9.5" /><path d="M7.5 16.5 6 18a3.5 3.5 0 0 1-5-5l3-3a3.5 3.5 0 0 1 5 0" transform="translate(3 1)" /><path d="m16.5 7.5 1.5-1.5a3.5 3.5 0 0 1 5 5l-3 3a3.5 3.5 0 0 1-5 0" transform="translate(-3 -1)" /></>
      case '设置':
        return <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V20h-2.6v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1-1.8-1.8.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H6v-2.6h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1 1.8-1.8.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5V6h2.6v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.8 1.8-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1H20v2.6h-.1a1.7 1.7 0 0 0-1.5 1z" /></>
      case '工具':
        return <><rect x="3.5" y="3.5" width="7" height="7" rx="1.2" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.2" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.2" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.2" /></>
      case '预览':
        return <><path d="M2.8 12s3.4-6 9.2-6 9.2 6 9.2 6-3.4 6-9.2 6-9.2-6-9.2-6z" /><circle cx="12" cy="12" r="2.5" /></>
      case '浏览器':
        return <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 3 2.6 15 0 18M12 3c-2.6 3-2.6 15 0 18" /></>
      case '编码':
        return <><path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.4 5.2 10.6 18.8" /></>
      case '分支':
        return <><circle cx="6" cy="5" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="7" r="2" /><path d="M6 7v10M8 12h4a4 4 0 0 0 4-4V9" /></>
      case '终端':
        return <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m7 9 3 3-3 3M13 15h4" /></>
      case '人':
        return <><circle cx="12" cy="8" r="3.2" /><path d="M5 20c.6-4 3.2-6 7-6s6.4 2 7 6" /></>
      case '加':
        return <path d="M12 5v14M5 12h14" />
      case '放大':
        return <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />
      case '还原':
        return <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
      case '收起':
        return <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></>
      case '刷新':
        return <><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 5v6h-6" /></>
      case '复制':
        return <><rect x="9" y="9" width="11" height="11" rx="1.5" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></>
      case '打开':
        return <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
      case '下':
        return <path d="m6 9 6 6 6-6" />
      case '右':
        return <path d="m9 6 6 6-6 6" />
      case '钉':
        return <><path d="M9 3h6M12 3v5M7 8h10l-1.5 5h-7zM12 13v7" /></>
      case '检查':
        return <path d="m4 12 5 5L20 6" />
      case '运行':
        return <circle cx="12" cy="12" r="8" />
      case 'AI':
        return <><path d="M12 3l1.7 4.3L18 9l-4.3 1.7L12 15l-1.7-4.3L6 9l4.3-1.7z" /><path d="M18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z" /></>
      case '停止':
        return <rect x="7" y="7" width="10" height="10" rx="1.5" />
      case '清屏':
        return <><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" /><path d="M10 11v5M14 11v5" /></>
      case '发送':
        return <path d="M4 12 20 4l-4 16-4-7z" />
      default:
        return <circle cx="12" cy="12" r="8" />
    }
  })()
  return <svg {...共用}>{内容}</svg>
}

type 子页签项 = { 键: 视图; 名: string }

/** 合并工具内部的二级页签；只切换视图，不新增顶部工具页签 */
function 子页签条({ 标签, 项, 当前, on选 }: { 标签: string; 项: 子页签项[]; 当前: 视图 | null; on选: (键: 视图) => void }) {
  return (
    <div className="x-工具子签" role="tablist" aria-label={标签}>
      {项.map((项) => (
        <button
          key={项.键}
          type="button"
          role="tab"
          aria-selected={当前 === 项.键}
          data-选={当前 === 项.键 ? '是' : '否'}
          onClick={() => on选(项.键)}
        >
          {项.名}
        </button>
      ))}
    </div>
  )
}

export function 结果区(属性: 结果区属性) {
  const 指定视图 = 属性.指定视图 && 视图组[属性.指定视图] ? 属性.指定视图 : null
  const 默认视图 = 属性.默认视图 && 视图组[属性.默认视图] ? 属性.默认视图 : '上下文'
  const 工作模式 = 属性.工作模式 || '对话'
  const [视图, 设视图] = useState<视图 | null>(() => 指定视图 || 默认视图)
  const [打开工具, 设打开工具] = useState<工具组[]>(() => 指定视图 ? [视图组[指定视图]] : [视图组[默认视图]])
  const [固定工具, 设固定工具] = useState<工具组[]>([])
  const [账本运行id, 设账本运行id] = useState('')
  const [审计运行id, 设审计运行id] = useState('')
  const [启动器开, 设启动器开] = useState(false)
  const [工具签菜单, 设工具签菜单] = useState<{ 键: 工具组; x: number; y: number } | null>(null)
  const [拖动页签, 设拖动页签] = useState<工具组 | null>(null)
  const [拖过页签, 设拖过页签] = useState<{ 键: 工具组; 位置: '前' | '后' } | null>(null)
  const [放大, 设放大] = useState(false)
  const [工作区运行时, 设工作区运行时] = useState<工作区运行时>({ 编码: false, 浏览器: false, 终端: false })
  const [可见, 设可见] = useState(true)
  const 根 = useRef<HTMLElement | null>(null)
  const 指定视图引用 = useRef<视图 | null>(指定视图)
  指定视图引用.current = 指定视图
  const 上次指定视图 = useRef<视图 | null>(指定视图)
  const 上次过程请求 = useRef(属性.请求过程 ?? 0)
  useEffect(() => {
    if (上次指定视图.current === 指定视图) return
    上次指定视图.current = 指定视图
    if (指定视图) 切到指定视图(指定视图)
  }, [指定视图])
  useEffect(() => {
    if (属性.隐藏头) 设放大(false)
  }, [属性.隐藏头])
  useEffect(() => {
    const 当前请求 = 属性.请求过程 ?? 0
    if (当前请求 === 上次过程请求.current) return
    上次过程请求.current = 当前请求
    设视图('概览')
    设打开工具((旧) => (旧.includes('文件') ? 旧 : ['文件', ...旧]))
  }, [属性.请求过程])
  useEffect(() => {
    const 外 = 根.current?.closest('.x-结果外侧') as HTMLElement | null
    if (!外) return
    const 读取可见 = () => {
      const 开 = 外.dataset.开 === '是' && 外.dataset.隐 !== '是'
      设可见((旧) => (旧 === 开 ? 旧 : 开))
    }
    读取可见()
    const 观察 = new MutationObserver(读取可见)
    观察.observe(外, { attributes: true, attributeFilter: ['data-开', 'data-隐'] })
    return () => 观察.disconnect()
  }, [])
  const [编码文件, 设编码文件] = useState('')
  const [编码文件们, 设编码文件们] = useState<string[]>([])
  const [编码未保存, 设编码未保存] = useState(false)
  const [编码定位, 设编码定位] = useState<{ 路径: string; 键: number; 行?: number } | null>(null)
  const [编码指定, 设编码指定] = useState('')
  const 最新工具状态 = useRef<{ 开: 工具组[]; 选: 视图 | null; 固定?: 工具组[]; 文件?: string; 文件们?: string[]; 模式?: 工作模式 }>({ 开: ['文件'], 选: '文件', 模式: '对话' })
  最新工具状态.current = {
    开: 打开工具,
    选: 视图 && 打开工具.includes(视图组[视图]) ? 视图 : null,
    固定: 固定工具.length ? 固定工具 : undefined,
    文件: 编码文件 || undefined,
    文件们: 编码文件们.length ? 编码文件们 : undefined,
    模式: 工作模式
  }

  const [变更, 设变更] = useState<任务工作区变更结果 | null>(null)
  const [审阅记录, 设审阅记录] = useState<任务变更审阅记录[]>([])
  const [重做中, 设重做中] = useState('')
  const [载入, 设载入] = useState(false)
  const [回滚确认, 设回滚确认] = useState(false)
  const [回滚中, 设回滚中] = useState(false)
  const [撤销中, 设撤销中] = useState('')
  const [差异模式, 设差异模式] = useState<变更差异模式>(() => 读本地对象<变更差异模式>('工具面板.变更差异模式') === '并排' ? '并排' : '统一')
  const [操作中, 设操作中] = useState(false)
  const [提示, 设提示] = useState('')

  const 编码已开 = 工作区运行时.编码
  const 浏览已开 = 工作区运行时.浏览器
  const 终端已开 = 工作区运行时.终端

  function 标记运行时(键: 工作区运行时键, 开: boolean): void {
    设工作区运行时((旧) => (旧[键] === 开 ? 旧 : { ...旧, [键]: 开 }))
  }

  const [默认工作目录, 设默认工作目录] = useState('')
  const [根目录, 设根目录] = useState('')
  const [根项, 设根项] = useState<工作区树节点[]>([])
  const [展开, 设展开] = useState<Record<string, 工作区树节点[]>>({})
  const [展开中, 设展开中] = useState<Record<string, boolean>>({})
  const [根展开, 设根展开] = useState(true)
  const [树载入, 设树载入] = useState(false)
  const [树提示, 设树提示] = useState('')
  const [选中文件, 设选中文件] = useState('')
  const [搜索词, 设搜索词] = useState('')
  const [搜索中, 设搜索中] = useState(false)
  const [搜索错, 设搜索错] = useState('')
  const [搜索结果, 设搜索结果] = useState<编码搜索命中[]>([])
  const 搜索号 = useRef(0)
  const [新条目, 设新条目] = useState<{ 目录: boolean; 父: string } | null>(null)
  const [新条目名, 设新条目名] = useState('')
  const [新条目错, 设新条目错] = useState('')
  const [新条目中, 设新条目中] = useState(false)
  const [文件菜单, 设文件菜单] = useState<{ 节点: 工作区树节点; x: number; y: number } | null>(null)
  const [重命名项, 设重命名项] = useState<{ 节点: 工作区树节点; 名: string; 错: string; 中: boolean } | null>(null)
  const [删除项, 设删除项] = useState<{ 节点: 工作区树节点; 错: string; 中: boolean } | null>(null)

  // 没有任务级目录时，右栏直接跟随设置里的全局工作目录；不再要求用户先选一次任务文件夹
  const 兜底工作区 = 属性.工作区 || 默认工作目录
  const 当前工作区 = 根目录 || 兜底工作区

  useEffect(() => {
    设编码指定(当前工作区)
  }, [属性.会话id, 当前工作区])

  const [预览, 设预览] = useState<文件预览结果 | null>(null)
  const [预览路径, 设预览路径] = useState('')
  const [预览开, 设预览开] = useState(false)
  const [预览全屏, 设预览全屏] = useState(false)
  const [载入文件, 设载入文件] = useState(false)

  const [终端, 设终端] = useState<编码Shell会话 | null>(null)
  const [终端会话们, 设终端会话们] = useState<工作区终端会话[]>([])
  const [终端输出, 设终端输出] = useState('')
  const [终端实时, 设终端实时] = useState('')
  const [终端截断提示, 设终端截断提示] = useState(false)
  const [终端命令, 设终端命令] = useState('')
  const [终端历史, 设终端历史] = useState<string[]>([])
  const [历史序, 设历史序] = useState(-1)
  const [终端忙, 设终端忙] = useState(false)
  const [终端错, 设终端错] = useState('')
  const [ai目标, 设ai目标] = useState('')
  const [编码进程状态, 设编码进程状态] = useState<编码运行时状态 | null>(null)
  const [浏览器进程状态, 设浏览器进程状态] = useState<内置网页状态 | null>(null)
  const [运行时启动中, 设运行时启动中] = useState<Record<工作区运行时键, boolean>>({
    编码: false,
    浏览器: false,
    终端: false
  })
  const [运行时启动错, 设运行时启动错] = useState<Partial<Record<工作区运行时键, string>>>({})
  const 运行时服务 = useMemo(() => 创建工作区运行时服务(), [])

  const 变更请求号 = useRef(0)
  const 预览号 = useRef(0)
  const 跟随任务 = useRef('')
  const 上次任务id = useRef('')
  const 工具存档键 = useRef('')
  const 工具可保存 = useRef(false)
  const 文件已自动加入 = useRef(false)
  const 编辑定位号 = useRef(0)
  const 启动器引用 = useRef<HTMLElement>(null)
  const 工具加钮 = useRef<HTMLButtonElement>(null)
  const 嵌入加钮 = useRef<HTMLButtonElement>(null)
  const 工具签栏引用 = useRef<HTMLElement>(null)
  const [签栏溢, 设签栏溢] = useState({ 左: false, 右: false })
  const 启动器曾开 = useRef(false)
  const 终端id = useRef('')
  const 终端启动中 = useRef(false)
  const 终端错误文本 = useRef('')
  const 终端实时缓存 = useRef('')
  const 终端输出缓存 = useRef('')
  const 终端输出截断 = useRef(false)
  const 可见引用 = useRef(可见)
  可见引用.current = 可见
  const 视图引用 = useRef(视图)
  视图引用.current = 视图
  const 运行时启动代 = useRef<Record<工作区运行时键, number>>({ 编码: 0, 浏览器: 0, 终端: 0 })
  const 运行时启动中引用 = useRef<Record<工作区运行时键, boolean>>({
    编码: false,
    浏览器: false,
    终端: false
  })
  const 浏览器完成代 = useRef(0)
  const 终端屏 = useRef<HTMLPreElement | null>(null)
  const 命令输入 = useRef<HTMLInputElement | null>(null)
  const 搜索框 = useRef<HTMLInputElement | null>(null)

  function 刷新签栏溢(): void {
    const 栏 = 工具签栏引用.current
    if (!栏) return
    const 左 = 栏.scrollLeft > 1
    const 右 = 栏.scrollLeft + 栏.clientWidth < 栏.scrollWidth - 1
    设签栏溢((旧) => (旧.左 === 左 && 旧.右 === 右 ? 旧 : { 左, 右 }))
  }

  useEffect(() => {
    const 栏 = 工具签栏引用.current
    if (!栏) return
    刷新签栏溢()
    const 观察 = new ResizeObserver(刷新签栏溢)
    观察.observe(栏)
    window.addEventListener('resize', 刷新签栏溢)
    return () => {
      观察.disconnect()
      window.removeEventListener('resize', 刷新签栏溢)
    }
  }, [打开工具, 视图])

  function 清空终端实时(): void {
    终端实时缓存.current = ''
    设终端实时('')
  }

  function 更新终端输出(更新: (旧: string) => string): void {
    const 结果 = 修剪终端文本(更新(终端输出缓存.current), 终端输出上限, 终端输出截断标记)
    终端输出缓存.current = 结果.文本
    if (结果.截断) 终端输出截断.current = true
    const 有截断 = 终端输出截断.current || 结果.文本.includes(终端主进程截断标记)
    if (有截断 && 可见引用.current && 视图引用.current === '终端') 设终端截断提示(true)
    if (可见引用.current && 视图引用.current === '终端') 设终端输出(结果.文本)
  }

  function 清空终端输出(): void {
    终端输出缓存.current = ''
    终端输出截断.current = false
    设终端输出('')
    设终端截断提示(false)
  }

  function 置运行时启动中(键: 工作区运行时键, 值: boolean): void {
    运行时启动中引用.current[键] = 值
    设运行时启动中((旧) => ({ ...旧, [键]: 值 }))
  }

  const 本会话产物 = useMemo(
    () => 属性.产物.filter((项) => 项.conversationId === 属性.会话id),
    [属性.产物, 属性.会话id]
  )

  const 当前状态 = 属性.任务?.status || ''
  const 状态文案 = 当前状态 || '无任务'
  const 变更统计 = 变更?.统计 || { 新增数: 0, 修改数: 0, 删除数: 0 }
  const 变更总数 = 变更统计.新增数 + 变更统计.修改数 + 变更统计.删除数
  const 可继续 = 当前状态 === '运行中' || 当前状态 === '等待输入'
  const 可重试 = 当前状态 === '失败' || 当前状态 === '已停止'
  const 进程根 = (当前工作区 || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const 相关终端会话 = 进程根
    ? 终端会话们.filter((项) => {
        const 项根 = 项.根目录.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
        return 项根 === 进程根 || 项根.startsWith(`${进程根}/`)
      })
    : 终端会话们

  const 浏览器标签数 = 浏览器进程状态?.标签们.length || 0
  const 编码服务数 = 编码进程状态?.语言服务.数量 || 0
  const 编码语义运行 = Boolean(编码进程状态?.语义.运行中)
  const 编码有进程 = 编码服务数 > 0 || 编码语义运行
  const 终端有进程 = 相关终端会话.length > 0 || Boolean(终端)
  const 浏览器运行 = 浏览器标签数 > 0 || 浏览已开

  function 运行时可停止(键: 工作区运行时键): boolean {
    if (键 === '编码') return 编码有进程
    if (键 === '浏览器') return 浏览器标签数 > 0
    return 相关终端会话.length > 0 || Boolean(终端)
  }

  const 搜索分组 = useMemo(() => {
    const 表 = new Map<string, 编码搜索命中[]>()
    for (const 命中 of 搜索结果) {
      const 旧 = 表.get(命中.相对路径)
      if (旧) 旧.push(命中)
      else 表.set(命中.相对路径, [命中])
    }
    return [...表.entries()].map(([路径, 命中]) => ({ 路径, 命中 }))
  }, [搜索结果])

  const 技能们 = useMemo(() => {
    const 计 = new Map<string, number>()
    for (const 步 of 属性.任务?.steps || []) {
      const 名 = String(步.tool || '').trim()
      if (!名) continue
      计.set(名, (计.get(名) || 0) + 1)
    }
    return [...计.entries()].map(([名, 次数]) => ({ 名, 次数 })).sort((甲, 乙) => 乙.次数 - 甲.次数)
  }, [属性.任务])

  const 计划数 = 属性.任务?.plan.length || 0
  const 计划完成数 = 属性.任务?.plan.filter((步) => 步.状态 === 'completed').length || 0
  const 计划进行数 = 属性.任务?.plan.filter((步) => 步.状态 === 'in_progress').length || 0
  const 计划待数 = 属性.任务?.plan.filter((步) => 步.状态 === 'pending').length || 0
  const 计划失败数 = 属性.任务?.plan.filter((步) => 步.状态 === 'failed').length || 0
  const 步骤数 = 属性.任务?.steps?.length || 0
  const 步骤总数 = 属性.任务?.stepsCount || 步骤数
  const 有进度明细 = 计划数 > 0 || 步骤数 > 0 || 步骤总数 > 0
  const 有产物明细 = 本会话产物.length > 0
  const 有技能明细 = 技能们.length > 0
  const 步骤显示 = 计划数 ? `${计划完成数}/${计划数}` : String(步骤总数)
  /** 队列摘要只报当前计划里真实存在的状态，不在前端推演全局队列 */
  const 队列摘要 = 计划数
    ? 计划进行数 || 计划待数
      ? `运行 ${计划进行数} · 待 ${计划待数}`
      : 计划失败数
        ? `失败 ${计划失败数}`
        : '全部完成'
    : `${步骤总数} 步`
  const 待确认项 = useMemo(
    () => (属性.待你处理 || []).filter((项) => 项.原因 === '确认' && 项.conversationId === 属性.会话id),
    [属性.待你处理, 属性.会话id]
  )
  const 活跃团队进度 = 属性.团队进度 || []
  const 已启用团队 = 属性.团队 || []
  const 记忆们 = (属性.任务?.memories || []).filter((项) => !项.已停用)
  const 展示记忆 = 记忆们.slice(0, 3)
  const 收据们 = 属性.任务?.contextReceipts || []
  const 最近收据 = 收据们.length
    ? 收据们.slice().sort((左, 右) => 右.step - 左.step || 右.创建时间 - 左.创建时间)[0]
    : undefined
  const 知识来源们 = 属性.知识来源 || []


  function 提示一下(文本: string): void {
    设提示(文本)
    window.setTimeout(() => 设提示((旧) => (旧 === 文本 ? '' : 旧)), 2400)
  }

  function 工具键(会话id: string): string {
    return `神识.对话.工具面板.${会话id || '未选择'}`
  }

  function 清理存档工具(列表: unknown): 工具组[] {
    if (!Array.isArray(列表)) return []
    const 结果: 工具组[] = []
    for (const 项 of 列表) {
      if (typeof 项 !== 'string') continue
      const 组 = 视图组[项 as 视图]
      if (!组 || !全部工具.includes(组) || 结果.includes(组)) continue
      结果.push(组)
    }
    return 结果
  }

  function 清理存档文件们(列表: unknown, 活动文件 = ''): string[] {
    const 结果: string[] = []
    const 加入 = (项: unknown) => {
      if (typeof 项 !== 'string') return
      const 路径 = 项.trim().replace(/\\/g, '/')
      if (!路径 || 路径.startsWith('/') || /^[A-Za-z]:\//.test(路径) || 路径.includes('\0') || 结果.includes(路径)) return
      结果.push(路径)
    }
    加入(活动文件)
    if (Array.isArray(列表)) {
      for (const 项 of 列表) 加入(项)
    }
    return 结果.slice(0, 12)
  }

  /** 细视图打开后归入所属工具页签，避免文档/变更/账本各占一个页签 */
  function 打开工具页(键: 视图): void {
    const 组 = 视图组[键] || '文件'
    设打开工具((旧) => (旧.includes(组) ? 旧 : [...旧, 组]))
    设视图(键 === '概览' ? '文件' : 键)
    设启动器开(false)
  }

  /** 宿主指定视图：不改写细视图本身，概览也保持概览 */
  function 切到指定视图(键: 视图): void {
    const 组 = 视图组[键]
    if (!组) return
    设打开工具((旧) => (旧.includes(组) ? 旧 : [...旧, 组]))
    设视图(键)
    设启动器开(false)
  }

  function 打开工具组(组: 工具组): void {
    打开工具页(组默认视图[组])
  }

  function 切换启动器(): void {
    if (!打开工具.length) {
      设启动器开(true)
      return
    }
    设启动器开((旧) => !旧)
  }

  function 关闭工具页(键: 工具组): void {
    const 序号 = 打开工具.indexOf(键)
    const 新工具 = 打开工具.filter((项) => 项 !== 键)
    设打开工具(新工具)
    设固定工具((旧) => 旧.filter((项) => 项 !== 键))
    if (!视图 || 视图组[视图] !== 键) {
      设工具签菜单(null)
      return
    }
    const 下一个 = 新工具[Math.min(序号, 新工具.length - 1)] || null
    设视图(下一个 ? 组默认视图[下一个] : null)
    if (!下一个) 设启动器开(true)
    设工具签菜单(null)
  }

  function 关闭右侧工具页(键: 工具组): void {
    const 序号 = 打开工具.indexOf(键)
    if (序号 < 0) return
    const 保留 = 打开工具.slice(0, 序号 + 1)
    设打开工具(保留)
    设固定工具((旧) => 旧.filter((项) => 保留.includes(项)))
    if (!视图 || !保留.includes(视图组[视图])) 设视图(组默认视图[键])
    设启动器开(false)
    设工具签菜单(null)
  }

  function 关闭其他工具页(键: 工具组): void {
    设打开工具([键])
    设固定工具((旧) => 旧.filter((项) => 项 === 键))
    设视图(组默认视图[键])
    设启动器开(false)
    设工具签菜单(null)
  }

  function 关闭全部工具页(): void {
    设打开工具([])
    设固定工具([])
    设视图(null)
    设启动器开(true)
    设工具签菜单(null)
  }

  /** 固定只改变页签分组；固定组永远排在未固定组前面 */
  function 切换工具固定(键: 工具组): void {
    const 已固定 = 固定工具.includes(键)
    const 新固定 = 已固定 ? 固定工具.filter((项) => 项 !== 键) : [...固定工具, 键]
    const 其余 = 打开工具.filter((项) => 项 !== 键)
    const 新顺序 = [
      ...其余.filter((项) => 新固定.includes(项)),
      键,
      ...其余.filter((项) => !新固定.includes(项))
    ]
    设固定工具(新固定)
    设打开工具(新顺序)
    设工具签菜单(null)
  }

  /** 拖拽只允许在同一固定分组内换位，跨组交给“固定/取消固定” */
  function 移动工具页(从: 工具组, 到: 工具组, 位置: '前' | '后'): void {
    if (从 === 到) return
    if (固定工具.includes(从) !== 固定工具.includes(到)) return
    const 源序 = 打开工具.indexOf(从)
    const 目序 = 打开工具.indexOf(到)
    if (源序 < 0 || 目序 < 0) return
    let 插入 = 目序 + (位置 === '后' ? 1 : 0)
    if (源序 < 插入) 插入 -= 1
    const 新顺序 = [...打开工具]
    新顺序.splice(源序, 1)
    新顺序.splice(插入, 0, 从)
    if (新顺序.every((项, 序) => 项 === 打开工具[序])) return
    设打开工具(新顺序)
    if (固定工具.includes(从)) {
      设固定工具(新顺序.filter((项) => 固定工具.includes(项)))
    }
  }

  /** 键盘换位：只在当前固定分组内移动 */
  function 移动工具页一步(键: 工具组, 方向: -1 | 1): void {
    const 分组 = 打开工具.filter((项) => 固定工具.includes(项) === 固定工具.includes(键))
    const 序 = 分组.indexOf(键)
    const 到 = 分组[序 + 方向]
    if (!到) return
    移动工具页(键, 到, 方向 < 0 ? '前' : '后')
  }

  function 打开设置页(页: string): void {
    设启动器开(false)
    void 桥.设置窗口.打开({ 页 }).then((结果) => {
      if (!结果.ok) 提示一下('设置窗口没有打开')
    }).catch((错误) => 提示一下(`打开设置失败：${错误文本(错误)}`))
  }

  /** 统一 AI 出口：全部动作都回填左侧输入框，保留用户改写与确认的机会 */
  function 交给AI(文本: string): void {
    if (!属性.on交给AI) {
      提示一下('当前窗口没有接入对话输入框，无法交给 AI')
      return
    }
    属性.on交给AI(文本)
    提示一下('已交给 AI，左侧输入框已填入，可补充后发送')
  }

  function 任务上下文(额外?: string): string {
    const 计划 = (属性.任务?.plan || []).map((步, 序) => `${序 + 1}. [${步.状态}] ${步.步骤}`).join('\n')
    const 摘要 = 属性.任务?.summary ? `\n任务摘要：${属性.任务.summary}` : ''
    return [
      `当前会话工作区：${当前工作区 || '未设置'}`,
      属性.任务 ? `任务目标：${属性.任务.goal}\n任务状态：${状态文案}` : '当前会话还没有任务记录',
      计划 ? `执行计划：\n${计划}` : '',
      `产物：${本会话产物.length} 个`,
      额外 || ''
    ].filter(Boolean).join('\n')
  }

  function 复制(文本: string, 标签: string): void {
    if (!文本) {
      提示一下('没有可复制的文本')
      return
    }
    void navigator.clipboard.writeText(文本).then(
      () => 提示一下(`${标签}已复制`),
      () => 提示一下('复制失败，剪贴板不可用')
    )
  }

  async function 刷新变更(): Promise<void> {
    if (!属性.会话id) return
    const 令牌 = ++变更请求号.current
    try {
      const 值 = await 桥.任务.工作区变更(属性.会话id)
      let 记录: 任务变更审阅记录[] = []
      try {
        const 结果 = await 桥.任务.变更审阅记录(属性.会话id)
        if (Array.isArray(结果)) 记录 = 结果
      } catch {
        // 审阅记录读不到时仍展示差异，不让辅助信息拖垮主视图
      }
      if (令牌 === 变更请求号.current) {
        设变更(值)
        设审阅记录(记录)
      }
    } catch (错误) {
      if (令牌 === 变更请求号.current) {
        设变更(null)
        设审阅记录([])
        设提示(`读取变更失败：${错误文本(错误)}`)
      }
    }
  }

  async function 展开目录(相对: string): Promise<void> {
    if (!相对) return
    try {
      const 值 = await 桥.任务.工作区树(属性.会话id, 当前工作区, 相对)
      if (值.ok) 设展开((旧) => (旧[相对] ? 旧 : { ...旧, [相对]: 值.节点 }))
    } catch {
      // 目录刚被删除或移走时不需要强行展开
    }
  }

  async function 刷新树(保留展开 = false, 展开来源?: Record<string, 工作区树节点[]>): Promise<void> {
    if (!属性.会话id) return
    const 旧展开 = 保留展开 ? (展开来源 ?? 展开) : {}
    设树载入(true)
    设树提示('')
    try {
      const 值 = await 桥.任务.工作区树(属性.会话id, 当前工作区, '')
      if (值.ok) {
        设根目录(值.根目录)
        设根项(值.节点)
        设根展开(true)
        if (保留展开 && Object.keys(旧展开).length) {
          const 新展开: Record<string, 工作区树节点[]> = {}
          for (const 相对 of Object.keys(旧展开)) {
            try {
              const 子值 = await 桥.任务.工作区树(属性.会话id, 值.根目录, 相对)
              if (子值.ok) 新展开[相对] = 子值.节点
            } catch {
              // 目录已在操作中被删掉或移走时，不保留这个展开项
            }
          }
          设展开(新展开)
        } else {
          设展开({})
        }
        if (值.截断) 设树提示('目录项超过 600，只显示前 600 项')
      } else {
        设根项([])
        设展开({})
        设树提示(值.message || '读取工作区失败')
      }
    } catch (错误) {
      设树提示(`读取工作区失败：${错误文本(错误)}`)
    } finally {
      设树载入(false)
    }
  }

  function 同步终端会话(列表: 工作区终端会话[]): void {
    设终端会话们(列表)
    if (终端id.current && !列表.some((项) => 项.id === 终端id.current)) {
      终端id.current = ''
      设终端(null)
      清空终端输出()
      清空终端实时()
    }
  }

  async function 刷新终端会话(): Promise<void> {
    try {
      同步终端会话(await 运行时服务.取终端会话())
    } catch {
      // 会话列表失败不打断主界面；终端页会显示更具体的错误
    }
  }

  /** 运行时条只读真实进程/视图状态；失败时保留上一条，不把面板打成错误态 */
  async function 刷新运行时快照(): Promise<void> {
    const 快照 = await 运行时服务.取快照(进程根)
    if (快照.编码) 设编码进程状态(快照.编码)
    设浏览器进程状态(快照.浏览器 ?? null)
    if (!快照.浏览器?.标签们.length) 标记运行时('浏览器', false)
    if (!快照.失败.includes('终端')) 同步终端会话(快照.终端)
  }

  /** 编码事件不带完整状态，只补读这一路 */
  async function 刷新编码状态(): Promise<void> {
    const 状态 = await 运行时服务.取编码状态()
    if (状态) 设编码进程状态(状态)
  }

  function 取消启动运行时(键: 工作区运行时键): void {
    if (!运行时启动中[键]) return
    运行时启动代.current[键] += 1
    置运行时启动中(键, false)
    设运行时启动错((旧) => ({ ...旧, [键]: '已取消启动' }))
    // 主进程的启动是同步动作，取消时先按根目录收一次；若启动稍后才完成，启动任务完成分支再补收
    if (键 === '浏览器' || !相关终端会话.length) {
      void 运行时服务.停止(键, 进程根, 终端)
    }
  }

  function 打开运行时(键: 工作区运行时键): void {
    void 启动并打开运行时(键)
  }

  /** 先启动再切换视图；失败留在概览，卡片显示错误并可点按重试 */
  async function 启动并打开运行时(键: 工作区运行时键): Promise<void> {
    if (键 === '编码') {
      标记运行时('编码', true)
      设视图('编码')
      return
    }
    if (键 === '终端' && 终端) {
      设视图('终端')
      return
    }
    if (键 === '浏览器' && 浏览器进程状态?.标签们.length) {
      标记运行时('浏览器', true)
      设视图('浏览器')
      return
    }
    if (运行时启动中[键]) return
    const 代 = 运行时启动代.current[键] + 1
    运行时启动代.current[键] = 代
    置运行时启动中(键, true)
    设运行时启动错((旧) => ({ ...旧, [键]: '' }))
    try {
      if (键 === '终端') {
        const 启动前会话 = 相关终端会话.map((项) => 项.id)
        const 启动任务 = 启动终端()
        let 已清理 = false
        const 清理取消 = (会话: 编码Shell会话 | null): void => {
          if (已清理) return
          已清理 = true
          if (!会话 || 启动前会话.includes(会话.id)) return
          终端id.current = ''
          设终端(null)
          清空终端输出()
          清空终端实时()
          void 运行时服务.停止('终端', 进程根, 会话)
        }
        void 启动任务.then(
          (会话) => {
            if (运行时启动代.current[键] !== 代) 清理取消(会话)
          },
          () => undefined
        )
        const 会话 = await 带超时(启动任务, 运行时启动超时毫秒)
        if (运行时启动代.current[键] !== 代) {
          清理取消(会话)
          return
        }
        if (!会话) throw new Error(终端错误文本.current || '终端未能启动')
      } else if (键 === '浏览器') {
        const 启动任务 = 运行时服务.启动('浏览器')
        let 已清理 = false
        const 清理取消 = (结果: { ok: boolean }): void => {
          if (已清理) return
          已清理 = true
          if (!结果.ok) return
          // 新一轮启动已经开始或已经完成时，旧启动不能再去关浏览器，
          // 否则会把新一轮刚打开的页面一起关掉。
          if (浏览器完成代.current >= 代) return
          if (运行时启动中引用.current.浏览器) return
          void 运行时服务.停止('浏览器', 进程根)
        }
        void 启动任务.then(
          (结果) => {
            if (运行时启动代.current[键] !== 代) 清理取消(结果)
          },
          () => undefined
        )
        const 结果 = await 带超时(启动任务, 运行时启动超时毫秒)
        if (运行时启动代.current[键] !== 代) {
          清理取消(结果)
          return
        }
        if (!结果.ok) throw new Error(结果.message)
        浏览器完成代.current = 代
        if (结果.浏览器) 设浏览器进程状态(结果.浏览器)
      }
      标记运行时(键, true)
      设视图(键)
    } catch (错误) {
      if (运行时启动代.current[键] !== 代) return
      运行时启动代.current[键] = 代 + 1
      const 原始 = 错误 instanceof Error ? 错误.message : String(错误)
      // 启动超时是本地等待上限，不是网络错误；不要被通用错误文案改成“请求超时”。
      const 消息 = 原始.includes('启动超时') ? 原始 : 错误文本(错误)
      设运行时启动错((旧) => ({ ...旧, [键]: 消息 }))
      置运行时启动中(键, false)
      提示一下(消息)
    } finally {
      if (运行时启动代.current[键] === 代) {
        置运行时启动中(键, false)
      }
    }
  }

  async function 停止工具运行时(键: 工作区运行时键): Promise<void> {
    设工具签菜单(null)
    if (!运行时可停止(键)) {
      提示一下(`当前工作区没有运行中的${键}服务`)
      return
    }
    const 标题 = 键 === '终端'
      ? '停止当前工作区的所有终端会话？正在执行的命令会被终止。'
      : 键 === '浏览器'
        ? '停止内嵌浏览器？所有标签页和页面状态都会被关闭。'
        : `停止编码运行时？当前工作区的 TypeScript 语义服务和外部语言服务器会退出。${编码未保存 ? '编辑器还有未保存的文件，停止运行时不会替你保存。' : ''}`
    const 成 = await 确认(标题, {
      说明: 键 === '终端' ? '后台终端进程会被结束；关闭工具页签不会结束进程，这里会。' : '关闭工具页签只隐藏界面；停止运行时会结束真实进程。',
      确认文字: '停止运行时',
      危险: true
    })
    if (!成) return
    const 结果 = await 运行时服务.停止(键, 进程根, 终端)
    if (!结果.ok) {
      提示一下(结果.message)
      return
    }
    if (键 === '终端') {
      终端id.current = ''
      设终端(null)
      清空终端输出()
      清空终端实时()
      设终端错('')
      设终端忙(false)
      await 刷新终端会话()
    } else if (键 === '浏览器') {
      设浏览器进程状态(null)
    } else {
      设编码进程状态(null)
    }
    标记运行时(键, false)
    if (视图 === 键) 设视图('文件')
    await 刷新运行时快照()
    提示一下(结果.message)
  }

  async function 刷新全部(): Promise<void> {
    if (!属性.会话id) return
    设载入(true)
    await 刷新变更()
    设载入(false)
  }

  async function 切换目录(节点: 工作区树节点): Promise<void> {
    if (!节点.目录) return
    if (展开[节点.相对路径]) {
      设展开((旧) => {
        const 新 = { ...旧 }
        delete 新[节点.相对路径]
        return 新
      })
      return
    }
    if (展开中[节点.相对路径]) return
    设展开中((旧) => ({ ...旧, [节点.相对路径]: true }))
    try {
      const 值 = await 桥.任务.工作区树(属性.会话id, 当前工作区, 节点.相对路径)
      if (值.ok) {
        设展开((旧) => ({ ...旧, [节点.相对路径]: 值.节点 }))
      } else {
        提示一下(值.message || '展开目录失败')
      }
    } catch (错误) {
      提示一下(`展开目录失败：${错误文本(错误)}`)
    } finally {
      设展开中((旧) => {
        const 新 = { ...旧 }
        delete 新[节点.相对路径]
        return 新
      })
    }
  }

  async function 读取预览(路径: string, 去处: '弹窗' | '页签'): Promise<void> {
    if (!路径) return
    const 令牌 = ++预览号.current
    设预览路径(路径)
    if (去处 === '弹窗') {
      设预览开(true)
    } else {
      设预览开(false)
      设预览全屏(false)
      设视图('预览')
    }
    设载入文件(true)
    try {
      const 值 = await 桥.系统.读取预览(路径)
      if (令牌 === 预览号.current) 设预览(值)
    } catch (错误) {
      if (令牌 === 预览号.current) 设预览({ 成功: false, 类型: '不支持', 说明: 错误文本(错误) })
    } finally {
      if (令牌 === 预览号.current) 设载入文件(false)
    }
  }

  async function 打开预览页(路径: string): Promise<void> {
    await 读取预览(路径, '页签')
  }

  function 编辑相对路径(值: string): string {
    const 规整 = (路径: string) => 路径.replace(/\\/g, '/').replace(/\/+$/, '')
    const 原 = 规整(值)
    const 根 = 规整(当前工作区)
    if (!原) return ''
    if (!根) return 原
    if (原 === 根) return ''
    const 小原 = 原.toLowerCase()
    const 小根 = 根.toLowerCase()
    return 小原.startsWith(`${小根}/`) ? 原.slice(根.length + 1) : 原
  }

  function 打开编辑器(路径: string, 行?: number, 根目录?: string): void {
    const 相对 = 编辑相对路径(路径)
    if (!相对) return
    设选中文件(相对)
    设编码文件(相对)
    设编码定位({ 路径: 相对, 键: ++编辑定位号.current, 行 })
    设编码指定(根目录 || 当前工作区)
    标记运行时('编码', true)
    设预览开(false)
    设视图('编码')
    设启动器开(false)
  }

  async function 执行搜索(): Promise<void> {
    const 词 = 搜索词.trim()
    if (!词) {
      设搜索结果([])
      设搜索错('')
      return
    }
    if (!当前工作区) {
      设搜索结果([])
      设搜索错('当前会话还没有选择工作区')
      return
    }
    const 令牌 = ++搜索号.current
    设搜索中(true)
    设搜索错('')
    try {
      const 结果 = await 桥.编码.搜索(词, '', 80, 当前工作区)
      if (令牌 !== 搜索号.current) return
      设搜索结果(结果)
    } catch (错误) {
      if (令牌 !== 搜索号.current) return
      设搜索结果([])
      设搜索错(错误文本(错误))
    } finally {
      if (令牌 === 搜索号.current) 设搜索中(false)
    }
  }

  useEffect(() => {
    if (!搜索词.trim()) {
      搜索号.current += 1
      设搜索结果([])
      设搜索错('')
      设搜索中(false)
      return
    }
    const 定时 = window.setTimeout(() => void 执行搜索(), 380)
    return () => window.clearTimeout(定时)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [搜索词, 根目录, 兜底工作区])

  useEffect(() => {
    if (视图 === '搜索') window.setTimeout(() => 搜索框.current?.focus(), 60)
  }, [视图])

  async function 收起工具面板(): Promise<void> {
    if (编码已开 && 编码未保存) {
      const 成 = await 确认('编辑器里还有未保存的文件。收起工具面板会丢失这些修改。', {
        确认文字: '仍要收起',
        危险: true
      })
      if (!成) return
    }
    属性.on收起()
  }

  function 关闭预览(清空 = false): void {
    if (清空 || 视图 !== '预览') {
      预览号.current += 1
      设预览(null)
      设预览路径('')
      设载入文件(false)
    }
    设预览开(false)
    设预览全屏(false)
  }

  function 打开新条目(父: string, 目录: boolean): void {
    设新条目({ 目录, 父: 父.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') })
    设新条目名('')
    设新条目错('')
    设文件菜单(null)
  }

  async function 新建条目(): Promise<void> {
    if (!新条目) return
    const 名称 = 新条目名.trim().replace(/^[\\/]+/, '')
    if (!名称) {
      设新条目错('名称不能为空')
      return
    }
    const 父 = 新条目.父
    const 相对 = [父, 名称].filter(Boolean).join('/')
    设新条目中(true)
    设新条目错('')
    try {
      const 值 = await 桥.任务.新建工作区条目(属性.会话id, 当前工作区, 相对, 新条目.目录)
      if (!值.ok) {
        设新条目错(值.message)
        return
      }
      设新条目(null)
      设新条目名('')
      提示一下(新条目.目录 ? '文件夹已创建' : '文件已创建')
      await 刷新树(true)
      await 展开目录(父)
      if (!新条目.目录) await 打开预览页(值.路径)
    } catch (错误) {
      设新条目错(错误文本(错误))
    } finally {
      设新条目中(false)
    }
  }

  async function 执行重命名(): Promise<void> {
    const 项 = 重命名项
    if (!项) return
    const 名 = 项.名.trim()
    if (!名) {
      设重命名项({ ...项, 错: '名称不能为空' })
      return
    }
    设重命名项({ ...项, 中: true, 错: '' })
    try {
      const 值 = await 桥.任务.重命名工作区条目(属性.会话id, 当前工作区, 项.节点.相对路径, 名)
      if (!值.ok) {
        设重命名项({ ...项, 中: false, 错: 值.message })
        return
      }
      const 旧绝对 = 拼路径(当前工作区, 项.节点.相对路径)
      设重命名项(null)
      提示一下(值.message || '已重命名')
      if (预览路径 && 路径在内(预览路径, 旧绝对)) 关闭预览(true)
      const 新编码 = 编码文件 ? 替换路径前缀(编码文件, 项.节点.相对路径, 值.相对路径) : ''
      if (编码文件 && 新编码 !== 编码文件) {
        设编码文件(新编码)
        设编码定位({ 路径: 新编码, 键: ++编辑定位号.current })
      }
      if (选中文件) 设选中文件(替换路径前缀(选中文件, 项.节点.相对路径, 值.相对路径))
      const 新展开: Record<string, 工作区树节点[]> = {}
      for (const [键, 子项] of Object.entries(展开)) {
        const 新键 = 替换路径前缀(键, 项.节点.相对路径, 值.相对路径)
        新展开[新键] = 子项
      }
      await 刷新树(true, 新展开)
    } catch (错误) {
      设重命名项({ ...项, 中: false, 错: 错误文本(错误) })
    }
  }

  async function 执行删除(): Promise<void> {
    const 项 = 删除项
    if (!项) return
    设删除项({ ...项, 中: true, 错: '' })
    try {
      const 值 = await 桥.任务.删除工作区条目(属性.会话id, 当前工作区, 项.节点.相对路径, 项.节点.目录)
      if (!值.ok) {
        设删除项({ ...项, 中: false, 错: 值.message })
        return
      }
      const 旧绝对 = 拼路径(当前工作区, 项.节点.相对路径)
      设删除项(null)
      提示一下(值.message || '已删除')
      if (预览路径 && 路径在内(预览路径, 旧绝对)) 关闭预览(true)
      if (选中文件 && 路径在内(选中文件, 项.节点.相对路径)) 设选中文件('')
      if (编码文件 && 路径在内(编码文件, 项.节点.相对路径)) {
        设编码文件('')
        设编码定位(null)
      }
      await 刷新树(true)
    } catch (错误) {
      设删除项({ ...项, 中: false, 错: 错误文本(错误) })
    }
  }

  async function 让AI看文件(节点: 工作区树节点): Promise<void> {
    const 路径 = 拼路径(当前工作区, 节点.相对路径)
    let 正文 = ''
    try {
      const 值 = await 桥.系统.读取预览(路径)
      if (值.类型 === '文本' && 值.文本) 正文 = 值.文本.slice(0, 6000)
    } catch {
      // 预览不可读时只交路径和元信息
    }
    交给AI([
      `请阅读工作区文件「${节点.相对路径}」。`,
      `绝对路径：${路径}`,
      `大小：${大小(节点.大小)}`,
      正文 ? `文件内容（截取前 6000 字）：\n${正文}` : '这个文件不是可直接读取的文本，请根据路径和类型给出检查建议。',
      '请说明它的作用、明显问题和你建议的下一步；需要改代码时先给最小改动方案。'
    ].join('\n\n'))
  }

  async function 让AI看产物(项: 任务产物总览项): Promise<void> {
    const 名 = 项.path.split(/[\\/]/).pop() || 项.path
    let 正文 = ''
    try {
      const 值 = await 桥.系统.读取预览(项.path)
      if (值.类型 === '文本' && 值.文本) 正文 = 值.文本.slice(0, 6000)
    } catch {
      // 读不到内容时只交元信息
    }
    交给AI([
      `请审阅本任务的产物「${名}」。`,
      `路径：${项.path}`,
      `类型：${项.kind} · 大小：${大小(项.size)} · 生成时间：${时间(项.createdAt)}`,
      正文 ? `内容摘录：\n${正文}` : '该产物不是可直接预览的文本。',
      '请检查它是否达成任务目标，指出缺漏，并给出最小修改建议。'
    ].join('\n\n'))
  }

  function 让AI看目录(): void {
    const 列表 = 根项.slice(0, 80).map((项) => `${项.目录 ? '[目录]' : '[文件]'} ${项.相对路径}${项.目录 ? '' : `（${大小(项.大小)}）`}`).join('\n')
    交给AI([
      `请快速读懂这个工作区目录：${当前工作区}`,
      列表 ? `当前根目录内容：\n${列表}` : '目录为空或暂未读取到内容。',
      '请判断项目类型、入口和主要模块，指出最值得先看的 3 个文件；不要泛泛而谈。'
    ].join('\n\n'))
  }

  function 让AI看变更(): void {
    const 列表 = (变更?.变更 || []).slice(0, 40).map((项) => `- [${项.类型}] ${项.相对路径}${项.二进制 ? '（二进制）' : ''}`).join('\n')
    交给AI([
      `请审阅本轮工作区变更（${变更总数} 个文件）：`,
      列表 || '还没有读取到变更。',
      `工作区：${当前工作区}`,
      '请按风险排序指出哪些改动可能破坏功能、哪些需要补测试；不要重复列出全部文件名。'
    ].join('\n\n'))
  }

  async function 执行回滚(): Promise<void> {
    设回滚中(true)
    try {
      const 值: 任务回滚结果 = await 桥.任务.回滚工作区(属性.会话id)
      设提示(值.message)
      设回滚确认(false)
      await 刷新全部()
      await 刷新树()
    } catch (错误) {
      设提示(`回滚失败：${错误文本(错误)}`)
    } finally {
      设回滚中(false)
    }
  }

  async function 撤销文件(相对路径: string): Promise<void> {
    if (撤销中) return
    const 成 = await 确认(`撤销「${相对路径}」本轮的改动？只恢复这一个文件，其它文件不受影响。`, {
      确认文字: '撤销改动',
      危险: true
    })
    if (!成) return
    设撤销中(相对路径)
    try {
      const 值 = await 桥.任务.回滚工作区文件(属性.会话id, 相对路径)
      设提示(值.message)
      await 刷新全部()
      await 刷新树()
    } catch (错误) {
      设提示(`撤销失败：${错误文本(错误)}`)
    } finally {
      设撤销中('')
    }
  }

  async function 拒绝变更块(相对路径: string, 块序号们: number[], 期望后哈希: string): Promise<任务变更块结果> {
    if (!属性.会话id) return { ok: false, 已拒绝块: 0, message: '当前没有会话，无法按块拒绝' }
    try {
      const 值 = await 桥.任务.拒绝工作区变更块(属性.会话id, 相对路径, 块序号们, 期望后哈希)
      设提示(值.message)
      if (值.ok) {
        await 刷新变更()
        await 刷新树()
      }
      return 值
    } catch (错误) {
      const 消息 = `按块拒绝失败：${错误文本(错误)}`
      设提示(消息)
      return { ok: false, 已拒绝块: 0, message: 消息 }
    }
  }

  async function 重做审阅(记录id: string): Promise<任务变更重做结果> {
    if (!属性.会话id) return { ok: false, 已重做块: 0, message: '当前没有会话，无法重做' }
    if (!记录id || 重做中) return { ok: false, 已重做块: 0, message: '正在重做，请稍候' }
    设重做中(记录id)
    try {
      const 值 = await 桥.任务.重做工作区变更块(属性.会话id, 记录id)
      设提示(值.message)
      if (值.ok) {
        await 刷新变更()
        await 刷新树()
      }
      return 值
    } catch (错误) {
      const 消息 = `重做失败：${错误文本(错误)}`
      设提示(消息)
      return { ok: false, 已重做块: 0, message: 消息 }
    } finally {
      设重做中('')
    }
  }

  async function 操作任务(动作: '继续' | '重试'): Promise<void> {
    if (!属性.任务 || 操作中) return
    设操作中(true)
    try {
      const 结果 = 动作 === '继续' ? await 桥.任务.继续(属性.任务.id) : await 桥.任务.重试(属性.任务.id)
      提示一下(结果.ok ? `${动作}已提交` : `${动作}失败：${结果.message}`)
      await 刷新全部()
    } catch (错误) {
      提示一下(`${动作}失败：${错误文本(错误)}`)
    } finally {
      设操作中(false)
    }
  }

  /** 启动或复用工作区终端；同一目录已有空闲会话时直接接上，避免重复开壳 */
  async function 启动终端(): Promise<编码Shell会话 | null> {
    if (终端) return 终端
    if (终端启动中.current) return null
    终端启动中.current = true
    终端错误文本.current = ''
    设终端错('')
    try {
      let 根 = 当前工作区
      if (!根) {
        const 值 = await 桥.任务.工作区树(属性.会话id, 当前工作区, '')
        if (!值.ok) throw new Error(值.message || '还没有可用的工作目录')
        根 = 值.根目录
        设根目录(值.根目录)
        设根项(值.节点)
      }
      const 启动结果 = await 运行时服务.启动('终端', 根)
      if (!启动结果.ok || !启动结果.会话) {
        throw new Error(启动结果.message || '终端未能启动')
      }
      const 会话 = 启动结果.会话
      终端id.current = 会话.id
      设终端(会话)
      更新终端输出((旧) => `${旧}${旧 ? '\n' : ''}${启动结果.复用 ? '已连接已有终端' : `终端已就绪 · ${会话.程序}`}\n`)
      await 刷新终端会话()
      return 会话
    } catch (错误) {
      终端错误文本.current = 错误文本(错误)
      设终端错(终端错误文本.current)
      return null
    } finally {
      终端启动中.current = false
    }
  }

  async function 重启终端(): Promise<void> {
    if (终端忙) return
    if (终端) {
      await 桥.任务.终端关闭(终端.id).catch(() => undefined)
      终端id.current = ''
      设终端(null)
      清空终端实时()
      清空终端输出()
    }
    await 启动终端()
  }

  async function 关闭终端(): Promise<void> {
    if (!终端) return
    const id = 终端.id
    设终端(null)
    终端id.current = ''
    清空终端实时()
    更新终端输出((旧) => `${旧}${旧 ? '\n' : ''}终端已关闭\n`)
    await 桥.任务.终端关闭(id).catch(() => undefined)
    await 刷新终端会话()
  }

  async function 执行命令(命令文本?: string): Promise<void> {
    const 命令 = String(命令文本 ?? 终端命令).trim()
    if (!命令 || 终端忙) return
    let 会话 = 终端
    if (!会话) 会话 = await 启动终端()
    if (!会话) return
    设终端命令('')
    设终端忙(true)
    设终端错('')
    清空终端实时()
    更新终端输出((旧) => `${旧}${旧 ? '\n' : ''}${会话?.程序.includes('powershell') ? 'PS' : '$'} ${当前工作区}> ${命令}\n`)
    设终端历史((旧) => [...旧.filter((项) => 项 !== 命令), 命令].slice(-50))
    设历史序(-1)
    try {
      const 结果 = await 桥.任务.终端执行(会话.id, 命令, 300000)
      更新终端输出((旧) => `${旧}${结果.输出 || '(无输出)'}\n[退出码 ${结果.退出码 ?? '未知'} · ${结果.耗时毫秒}ms${结果.是否超时 ? ' · 超时' : ''}]\n`)
      if (!结果.ok) 设终端错(结果.说明)
    } catch (错误) {
      设终端错(错误文本(错误))
      更新终端输出((旧) => `${旧}[执行失败] ${错误文本(错误)}\n`)
    } finally {
      清空终端实时()
      设终端忙(false)
      await 刷新终端会话()
    }
  }

  function AI用终端(动作: '生成' | '解释' | '诊断'): void {
    const 尾段 = (终端输出 + (终端实时 ? `\n${终端实时}` : '')).slice(-6000)
    if (动作 === '生成') {
      const 目标 = ai目标.trim() || 终端命令.trim()
      if (!目标) {
        设终端错('先写一句想做什么，或输入命令片段，再让 AI 生成')
        return
      }
      交给AI([
        `我在工作区「${当前工作区}」的 ${终端?.程序 || 'PowerShell'} 终端里操作。`,
        `请为这个目标生成一条可直接执行的命令：${目标}`,
        '只输出命令本身，再逐段说明参数；如果需要多条命令，用 PowerShell 语法并按顺序列出。不要执行破坏性操作。'
      ].join('\n'))
      设ai目标('')
      return
    }
    if (!尾段.trim()) {
      设终端错('终端还没有输出，先执行一条命令')
      return
    }
    交给AI([
      动作 === '解释' ? '请解释下面这段终端输出在说什么，指出关键结果和异常。' : '请诊断下面这段终端输出里的错误，给出最小修复步骤和可直接执行的命令。',
      `工作区：${当前工作区}`,
      `终端：${终端?.程序 || '未知'}`,
      `最近输出：\n${尾段}`
    ].join('\n\n'))
  }

  useEffect(() => {
    变更请求号.current += 1
    预览号.current += 1
    跟随任务.current = ''
    上次任务id.current = ''
    设变更(null)
    设审阅记录([])
    设重做中('')
    设预览(null)
    设预览路径('')
    设预览开(false)
    设预览全屏(false)
    设根目录('')
    设根项([])
    设展开({})
    设树提示('')
    设选中文件('')
    设新条目(null)
    设新条目名('')
    设新条目错('')
    设终端(null)
    清空终端输出()
    清空终端实时()
    设终端错('')
    设终端忙(false)
    终端id.current = ''
    void 刷新全部()
    void 刷新终端会话()
    void 刷新运行时快照()
    // 只在本会话或工作目录变化时重置；任务状态刷新不能把正在使用的终端一起清掉
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [属性.会话id, 属性.工作区, 兜底工作区])

  useLayoutEffect(() => {
    const 键 = 工具键(属性.会话id)
    if (工具存档键.current === 键) return
    工具存档键.current = 键
    工具可保存.current = false
    文件已自动加入.current = false
    const 存档 = 读本地对象<工具面板存档>(键)
    const 同模式 = 存档?.模式 === 工作模式 || (!存档?.模式 && 工作模式 === '对话')
    const 存过 = Boolean(存档 && Array.isArray(存档.开) && 同模式)
    const 强制视图 = 指定视图引用.current
    const 初始: 工具组[] = 强制视图 ? [视图组[强制视图]] : (存过 ? 清理存档工具(存档?.开) : [视图组[默认视图]])
    const 存档固定 = 存过 ? 清理存档工具(存档?.固定).filter((项) => 初始.includes(项)) : []
    const 排好初始 = [
      ...初始.filter((项) => 存档固定.includes(项)),
      ...初始.filter((项) => !存档固定.includes(项))
    ]
    const 存档选 = 存过 ? 存档?.选 : null
    const 选中: 视图 | null = 强制视图 && 排好初始.includes(视图组[强制视图])
      ? 强制视图
      : (存档选 && 排好初始.includes(视图组[存档选]) ? 存档选 : (存过 ? (排好初始[0] ? 组默认视图[排好初始[0]] : null) : 默认视图))
    const 存档文件 = 存过 && typeof 存档?.文件 === 'string' ? 存档.文件.trim() : ''
    const 存档文件们 = 存过 ? 清理存档文件们(存档?.文件们, 存档文件) : []
    const 活动文件 = 存档文件 || 存档文件们[0] || ''
    设打开工具(排好初始)
    设固定工具(存档固定)
    设视图(选中)
    设编码文件(活动文件)
    设编码文件们(存档文件们)
    设编码定位(活动文件 ? { 路径: 活动文件, 键: ++编辑定位号.current } : null)
    设启动器开(!排好初始.length)
    写本地对象(键, { 开: 排好初始, 选: 选中, 固定: 存档固定.length ? 存档固定 : undefined, 文件: 活动文件 || undefined, 文件们: 存档文件们.length ? 存档文件们 : undefined, 模式: 工作模式 })
    // 首屏渲染完成后再允许写入，避免会话切换时把上一会话的工具状态写进新会话
    window.setTimeout(() => {
      if (工具存档键.current !== 键) return
      工具可保存.current = true
      写本地对象(键, 最新工具状态.current)
    }, 0)
  }, [属性.会话id, 工作模式, 默认视图])

  useEffect(() => {
    let 有效 = true
    const 读取默认工作目录 = () => {
      void 桥.设置.读取()
        .then((值) => {
          if (有效) 设默认工作目录(String(值.workingDir || '').trim())
        })
        .catch(() => {
          // 设置读取失败时保持空值，页面会显示“跟随全局工作区”
        })
    }
    读取默认工作目录()
    const 停 = 桥.设置窗口.在变更(读取默认工作目录)
    return () => {
      有效 = false
      停()
    }
  }, [])

  useEffect(() => {
    if (!工具可保存.current || !工具存档键.current) return
    if (工具存档键.current !== 工具键(属性.会话id)) return
    写本地对象(工具存档键.current, {
      开: 打开工具,
      选: 视图 && 打开工具.includes(视图组[视图]) ? 视图 : null,
      固定: 固定工具.length ? 固定工具 : undefined,
      文件: 编码文件 || undefined,
      文件们: 编码文件们.length ? 编码文件们 : undefined,
      模式: 工作模式
    })
  }, [打开工具, 固定工具, 视图, 编码文件, 编码文件们, 属性.会话id, 工作模式])

  useEffect(() => {
    if (!视图) return
    const 组 = 视图组[视图]
    设打开工具((旧) => (旧.includes(组) ? 旧 : [...旧, 组]))
  }, [视图])

  useEffect(() => {
    const 栏 = 工具签栏引用.current
    if (!栏) return
    const 活动 = 栏.querySelector<HTMLElement>('.x-工具面板签[data-选="是"]')
    if (!活动) return
    const 左 = 活动.offsetLeft
    const 右 = 左 + 活动.offsetWidth
    const 视右 = 栏.scrollLeft + 栏.clientWidth
    if (左 < 栏.scrollLeft) 栏.scrollLeft = Math.max(0, 左 - 4)
    else if (右 > 视右) 栏.scrollLeft = 右 - 栏.clientWidth + 30
  }, [视图, 打开工具])

  useEffect(() => {
    if (!工具签菜单) return
    const 点外 = (事件: PointerEvent) => {
      const 目标 = 事件.target
      if (目标 instanceof Element && 目标.closest('.x-工具签菜单')) return
      设工具签菜单(null)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设工具签菜单(null)
    }
    window.addEventListener('pointerdown', 点外)
    window.addEventListener('keydown', 按键)
    return () => {
      window.removeEventListener('pointerdown', 点外)
      window.removeEventListener('keydown', 按键)
    }
  }, [工具签菜单])

  useEffect(() => {
    if (!文件菜单) return
    const 点外 = (事件: PointerEvent) => {
      const 目标 = 事件.target
      if (目标 instanceof Element && 目标.closest('.x-文件菜单')) return
      设文件菜单(null)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设文件菜单(null)
    }
    window.addEventListener('pointerdown', 点外)
    window.addEventListener('keydown', 按键)
    return () => {
      window.removeEventListener('pointerdown', 点外)
      window.removeEventListener('keydown', 按键)
    }
  }, [文件菜单])

  useEffect(() => {
    if (!属性.会话id || 文件已自动加入.current) return
    if (!当前工作区) return
    文件已自动加入.current = true
    设打开工具((旧) => (旧.includes('文件') ? 旧 : [...旧, '文件']))
  }, [属性.会话id, 根目录, 兜底工作区])

  useEffect(() => {
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.ctrlKey && 事件.altKey && (事件.key === '/' || 事件.key === '?')) {
        事件.preventDefault()
        设启动器开(true)
        return
      }
      if (事件.key !== 'Escape' || !启动器开) return
      设启动器开(false)
    }
    window.addEventListener('keydown', 按键)
    return () => window.removeEventListener('keydown', 按键)
  }, [启动器开])

  useEffect(() => {
    if (启动器开) {
      启动器曾开.current = true
      启动器引用.current?.focus()
      return
    }
    if (启动器曾开.current) {
      启动器曾开.current = false
      const 加钮 = 工具加钮.current || 嵌入加钮.current
      加钮?.focus()
    }
  }, [启动器开])

  useEffect(() => {
    设账本运行id('')
    设审计运行id('')
  }, [属性.任务?.id])

  useEffect(() => {
    if (!属性.会话id) return
    const 任务id = 属性.任务?.id || ''
    if (任务id !== 上次任务id.current) {
      上次任务id.current = 任务id
      设变更(null)
    }
    void 刷新变更()
    if (!可见 || 属性.任务?.status !== '运行中') return
    // 运行中任务的文件变更不会主动推送；轻量轮询一次变更摘要，供徽标和首次自动跟随使用。
    const 定时 = window.setInterval(() => {
      void 刷新变更()
    }, 3000)
    return () => window.clearInterval(定时)
    // 任务进入新状态时同步变更；不重置终端和文件树
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [可见, 属性.会话id, 属性.任务?.id, 属性.任务?.status])

  useEffect(() => {
    if (视图 === '文件' || 视图 === '文档') void 刷新树(true)
    if (视图 === '变更') void 刷新变更()
    if (视图 === '终端' && !终端) void 启动终端()
    if (视图 && 工作区运行时键们.includes(视图 as 工作区运行时键)) {
      标记运行时(视图 as 工作区运行时键, true)
    }
    // 切换视图时按需取数；编码/浏览器/终端共用一套运行时标记
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [视图, 属性.会话id, 属性.工作区, 兜底工作区])

  useEffect(() => {
    const 任务id = 属性.任务?.id || ''
    if (!任务id || 属性.任务?.status !== '运行中' || !变更总数) return
    if (跟随任务.current === 任务id) return
    跟随任务.current = 任务id
    if (视图 === '文件' || 视图 === '概览') 设视图('变更')
    // 运行中的任务第一次出现工作区变更时，自动把「变更」推到前台一次；
    // 之后用户自己切页签不再抢焦点
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [属性.任务?.id, 属性.任务?.status, 变更总数, 视图])

  useEffect(() => {
    const 取消 = 桥.任务.终端输出((事件) => {
      if (事件.id !== 终端id.current) return
      const 文本 = String(事件.文本 || '')
      终端实时缓存.current = 修剪终端文本(终端实时缓存.current + 文本, 终端实时上限, 终端实时截断标记).文本
      // 面板收起或不在终端页时不驱动 React 渲染；输出留在缓存里，切回来一次铺上。
      if (可见引用.current && 视图引用.current === '终端') {
        设终端实时(终端实时缓存.current)
      }
    })
    return 取消
  }, [])

  useEffect(() => {
    if (!可见 || 视图 !== '终端') return
    设终端实时((旧) => (旧 === 终端实时缓存.current ? 旧 : 终端实时缓存.current))
    设终端输出((旧) => (旧 === 终端输出缓存.current ? 旧 : 终端输出缓存.current))
    const 有截断 = 终端输出截断.current || 终端输出缓存.current.includes(终端主进程截断标记)
    设终端截断提示((旧) => (旧 === 有截断 ? 旧 : 有截断))
  }, [可见, 视图])

  useEffect(() => {
    if (!可见) return
    void 刷新运行时快照()
    let 计时 = 0
    let 待编码 = false
    let 待终端 = false
    let 待快照 = false
    const 取消 = 运行时服务.订阅变化((事件) => {
      if (事件.编码) 设编码进程状态(事件.编码)
      if (事件.浏览器) 设浏览器进程状态(事件.浏览器)
      if (事件.终端) 同步终端会话(事件.终端)
      if (事件.键 === '编码') 待编码 = true
      if (事件.键 === '终端' && !事件.终端) 待终端 = true
      if (事件.键 === '浏览器' && !事件.浏览器) 待快照 = true
      if (计时) return
      计时 = window.setTimeout(() => {
        计时 = 0
        if (待编码) {
          待编码 = false
          void 刷新编码状态()
        }
        if (待终端) {
          待终端 = false
          void 刷新终端会话()
        }
        if (待快照) {
          待快照 = false
          void 刷新运行时快照()
        }
      }, 120)
    })
    return () => {
      取消()
      if (计时) window.clearTimeout(计时)
    }
    // 工具面板可见时就订阅真实运行时变化；停在编码/浏览器/终端页也能拿到停止入口状态
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [可见, 属性.会话id])

  useEffect(() => {
    // 右键菜单挂在渲染层，原生网页层必须让位，否则菜单会被网页盖住；面板收起时也一律让位
    属性.on浏览器激活?.(可见 && 视图 === '浏览器' && !工具签菜单)
    return () => {
      属性.on浏览器激活?.(false)
    }
    // 右栏内嵌浏览器时，应用壳需要知道原生网页层该不该显示
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [可见, 视图, 工具签菜单, 属性.on浏览器激活])

  useEffect(() => {
    if (!预览开) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape') return
      if (预览全屏) 设预览全屏(false)
      else 关闭预览()
    }
    window.addEventListener('keydown', 按键)
    return () => window.removeEventListener('keydown', 按键)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [预览开, 预览全屏])

  useEffect(() => {
    const 屏 = 终端屏.current
    if (屏) 屏.scrollTop = 屏.scrollHeight
  }, [终端输出, 终端实时, 视图])

  function 打开根菜单(事件: { clientX: number; clientY: number }): void {
    if (!当前工作区) return
    设工具签菜单(null)
    const 宽 = 188
    const 高 = 252
    设文件菜单({
      节点: { 名称: 取末段(当前工作区), 相对路径: '', 目录: true, 大小: 0, 修改时间: 0, 有子项: 显示根项.length > 0 },
      x: Math.max(8, Math.min(事件.clientX, window.innerWidth - 宽 - 8)),
      y: Math.max(8, Math.min(事件.clientY, window.innerHeight - 高 - 8))
    })
  }

  function 渲染树节点(节点: 工作区树节点, 深度: number) {
    if (视图 === '文档' && !节点.目录 && !是文档文件(节点.名称)) return null
    const 子项 = 展开[节点.相对路径]
    const 展开着 = Boolean(子项)
    const 载入中 = Boolean(展开中[节点.相对路径])
    return (
      <div key={节点.相对路径} className="x-树支">
        <div
          className="x-树行"
          data-目={节点.目录 ? '是' : '否'}
          data-选={选中文件 === 节点.相对路径 ? '是' : '否'}
          style={{ paddingLeft: 8 + 深度 * 14 }}
          onClick={() => {
            设选中文件(节点.相对路径)
            if (节点.目录) void 切换目录(节点)
            else void 打开预览页(拼路径(当前工作区, 节点.相对路径))
          }}
          onContextMenu={(事件) => {
            事件.preventDefault()
            事件.stopPropagation()
            设工具签菜单(null)
            设选中文件(节点.相对路径)
            const 宽 = 188
            const 高 = 286
            设文件菜单({
              节点,
              x: Math.max(8, Math.min(事件.clientX, window.innerWidth - 宽 - 8)),
              y: Math.max(8, Math.min(事件.clientY, window.innerHeight - 高 - 8))
            })
          }}
          title={节点.相对路径}
        >
          {节点.目录 ? (
            <span className="x-树箭" data-开={展开着 ? '是' : '否'} aria-hidden="true">
              <图标 名={展开着 ? '下' : '右'} 尺寸={12} />
            </span>
          ) : <span className="x-树箭 x-树箭空" />}
          <span className="x-树图" data-目={节点.目录 ? '是' : '否'}><图标 名={节点.目录 ? '文件夹' : '文件'} 尺寸={14} /></span>
          <span className="x-树名">{节点.名称}</span>
          {载入中 ? <span className="x-树忙">…</span> : null}
          {!节点.目录 ? <span className="x-树径">{大小(节点.大小)}</span> : null}
          {!节点.目录 && 是文本文件(节点.名称) ? (
            <button
              type="button"
              className="x-树编"
              title="在编辑器中打开"
              aria-label={`在编辑器中打开 ${节点.相对路径}`}
              onClick={(事件) => {
                事件.stopPropagation()
                打开编辑器(节点.相对路径)
              }}
            >
              <图标 名="编码" 尺寸={12} />
            </button>
          ) : null}
          {!节点.目录 ? (
            <button
              type="button"
              className="x-树AI"
              title="交给 AI 阅读这个文件"
              onClick={(事件) => {
                事件.stopPropagation()
                void 让AI看文件(节点)
              }}
            >
              <图标 名="AI" 尺寸={12} />
            </button>
          ) : null}
        </div>
        {节点.目录 && 展开着 ? (
          <div className="x-树子">
            {子项.length ? 子项.map((项) => 渲染树节点(项, 深度 + 1)) : <div className="x-树空" style={{ paddingLeft: 30 + 深度 * 14 }}>空目录</div>}
          </div>
        ) : null}
      </div>
    )
  }

  const 终端提示符 = 终端?.程序.includes('powershell') ? 'PS' : '$'
  const 页签当前组 = 视图 && 视图 !== '上下文' ? 视图组[视图] : null
  const 当前块: 右栏块 = 视图 ? 视图块[视图] : 'Context'
  const 可见工具 = 当前块 === 'Progress' || !页签当前组 ? [] : [页签当前组]
  const 最近产物 = 本会话产物[0] || null
  const 显示根项 = 视图 === '文档'
    ? 根项.filter((项) => 项.目录 || 是文档文件(项.名称))
    : 根项

  /** 只切换块和块内默认视图；工具本身的打开列表、终端、浏览器、编辑器状态仍归原组件 */
  function 切块(块: 右栏块): void {
    if (块 === 当前块) {
      设启动器开(false)
      if (块 === 'Progress' && 视图 !== '概览') 设视图('概览')
      if (块 === 'Context' && 视图 !== '上下文') 设视图('上下文')
      return
    }
    设启动器开(false)
    if (块 === 'Progress') {
      设打开工具((旧) => (旧.includes('文件') ? 旧 : [...旧, '文件']))
      设视图('概览')
      return
    }
    if (块 === 'Context') {
      设打开工具((旧) => (旧.includes('客卿') ? 旧 : [...旧, '客卿']))
      设视图('上下文')
      return
    }
    const 已开 = 打开工具.find((组) => 块工具组[块].includes(组))
    if (已开) {
      设视图(组默认视图[已开])
      return
    }
    const 组 = 块默认组[块]
    设打开工具((旧) => (旧.includes(组) ? 旧 : [...旧, 组]))
    设视图(块默认视图[块])
  }

  /** 路径条回到某块时同时回到块内默认视图，避免只换块名、内容仍停在旧视图 */
  function 回块(块: 右栏块): void {
    切块(块)
    设视图(块默认视图[块])
  }

  function 块按键(事件: { key: string; preventDefault: () => void; currentTarget: HTMLButtonElement }, 块: 右栏块): void {
    const 位 = 块顺序.indexOf(块)
    let 下 = -1
    if (事件.key === 'ArrowRight') 下 = (位 + 1) % 块顺序.length
    else if (事件.key === 'ArrowLeft') 下 = (位 - 1 + 块顺序.length) % 块顺序.length
    else if (事件.key === 'Home') 下 = 0
    else if (事件.key === 'End') 下 = 块顺序.length - 1
    if (下 < 0) return
    事件.preventDefault()
    const 钮们 = 事件.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('.x-右栏块')
    钮们?.[下]?.focus()
    切块(块顺序[下])
  }

  const 结果路径: 路径段[] = [
    {
      名: 块名[当前块],
      去: 当前块 === 'Tools' && !视图 ? undefined : () => 回块(当前块),
      当前: 当前块 !== 'Tools' || !视图
    },
    ...(当前块 === 'Tools' && 视图 ? [{ 名: 视图, 当前: true }] : [])
  ]

  return (
    <aside
      ref={根}
      className="x-结果区 x-结果新版"
      data-放大={放大 ? '是' : '否'}
      data-视图={视图 || ''}
      data-块={当前块}
      data-工作模式={工作模式}
      data-签空={可见工具.length ? '否' : '是'}
      data-启动器={启动器开 ? '是' : '否'}
      data-嵌入={属性.嵌入 ? '是' : '否'}
      data-隐藏头={属性.隐藏头 ? '是' : '否'}
      aria-label="工具面板"
    >
      {属性.隐藏头 ? null : (
        <header className="x-结果头-新 x-工具面板头">
          <div className="x-结果区名 x-工具面板题">
            <页面路径条 类="x-结果路径" 标签="工具面板路径" 段们={结果路径} />
          </div>
          <div className="x-结果头钮">
            <button
              type="button"
              ref={工具加钮}
              className="x-结果图标钮"
              title={启动器开 ? '返回当前工具' : '打开工具'}
              aria-label={启动器开 ? '返回当前工具' : '打开工具'}
              aria-expanded={启动器开}
              data-选={启动器开 ? '是' : '否'}
              onClick={切换启动器}
            >
              <图标 名="加" 尺寸={15} />
            </button>
            <button
              type="button"
              className="x-结果图标钮"
              title={放大 ? '还原面板宽度' : '放大面板'}
              aria-pressed={放大}
              onClick={() => 设放大((旧) => !旧)}
            >
              <图标 名={放大 ? '还原' : '放大'} 尺寸={14} />
            </button>
            <button type="button" className="x-结果图标钮" title="收起工具面板" onClick={() => void 收起工具面板()}>
              <图标 名="收起" 尺寸={14} />
            </button>
          </div>
        </header>
      )}
      <nav className="x-右栏块栏" role="tablist" aria-label="右栏分区">
        {块顺序.map((块) => {
          const 选 = 当前块 === 块
          const 工具数 = 块 === 'Tools' ? 打开工具.filter((组) => 块工具组.Tools.includes(组)).length : 0
          return (
            <button
              key={块}
              type="button"
              role="tab"
              className="x-右栏块"
              data-选={选 ? '是' : '否'}
              aria-selected={选}
              title={块说明[块]}
              onClick={() => 切块(块)}
              onKeyDown={(事件) => 块按键(事件, 块)}
            >
              <span className="x-右栏块名">{块名[块]}</span>
              {块 === 'Progress' && 属性.任务 ? (
                <span className="x-右栏块点" data-态={状态色[状态文案] || 'idle'} aria-hidden="true" />
              ) : null}
              {块 === 'Progress' && 属性.任务 ? <span className="x-右栏块数">{步骤显示}</span> : null}
              {块 === 'Artifacts' && 本会话产物.length ? <span className="x-右栏块数">{本会话产物.length}</span> : null}
              {块 === 'Tools' && 工具数 ? <span className="x-右栏块数">{工具数}</span> : null}
            </button>
          )
        })}
        {属性.隐藏头 && 可见工具.length === 0 ? (
          <button
            type="button"
            ref={嵌入加钮}
            className="x-右栏块加"
            title={启动器开 ? '返回当前工具' : '打开工具'}
            aria-label={启动器开 ? '返回当前工具' : '打开工具'}
            aria-expanded={启动器开}
            onClick={切换启动器}
          >
            <图标 名="加" 尺寸={13} />
          </button>
        ) : null}
      </nav>
      {启动器开 ? (
        <section className="x-工具面板启动器" role="dialog" aria-label="打开工具" ref={启动器引用} tabIndex={-1}>
          <div className="x-工具面板启动器头">
            <div className="x-工具面板启动器题">
              <strong>打开工具</strong>
              <span>工作区、终端、浏览器和编辑器可以同时开着，随时切换。</span>
            </div>
            {打开工具.length ? (
              <button type="button" className="x-结果小钮-新" onClick={() => 设启动器开(false)}>返回</button>
            ) : null}
          </div>

          <div className="x-工具面板启动器节">
            <div className="x-工具面板启动器节题">工作工具</div>
            <div className="x-工具面板卡列">
              {工具卡们.map((卡) => {
                const 已开 = 打开工具.includes(卡.键)
                return (
                  <button
                    key={卡.键}
                    type="button"
                    className="x-工具面板卡"
                    data-开={已开 ? '是' : '否'}
                    aria-label={`${卡.名}${已开 ? '，已打开' : '，打开'}`}
                    onClick={() => 打开工具组(卡.键)}
                  >
                    <span className="x-工具面板卡图"><图标 名={卡.图标} 尺寸={15} /></span>
                    <span className="x-工具面板卡文">
                      <strong>{卡.名}</strong>
                      <small>{卡.说明}</small>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="x-工具面板启动器节">
            <div className="x-工具面板启动器节题">设置与能力</div>
            <div className="x-工具面板卡列">
              {动作卡们.map((卡) => (
                <button
                  key={卡.键}
                  type="button"
                  className="x-工具面板卡 x-工具面板卡-动作"
                  aria-label={卡.名}
                  onClick={() => 打开设置页('通用')}
                >
                  <span className="x-工具面板卡图"><图标 名={卡.图标} 尺寸={15} /></span>
                  <span className="x-工具面板卡文">
                    <strong>{卡.名}</strong>
                    <small>{卡.说明}</small>
                  </span>
                  <span className="x-工具面板卡箭"><图标 名="右" 尺寸={12} /></span>
                </button>
              ))}
            </div>
          </div>

          <p className="x-工具面板启动器脚">打开后会在顶部保留页签；关闭页签不会删除工作区文件。</p>
        </section>
      ) : null}

      <div className="x-工具面板内容" data-隐={启动器开 ? '是' : '否'}>
        <div className="x-工具面板签壳">
        <nav
          className="x-工具面板签栏"
          role="tablist"
          aria-label="已打开的工具"
          ref={工具签栏引用}
          onScroll={刷新签栏溢}
          onDragOver={(事件) => {
            if (!拖动页签) return
            if ((事件.target as HTMLElement).closest('.x-工具面板签')) return
            事件.preventDefault()
            设拖过页签(null)
          }}
          onDrop={(事件) => {
            if (!拖动页签) return
            if ((事件.target as HTMLElement).closest('.x-工具面板签')) return
            事件.preventDefault()
            const 分组 = 打开工具.filter((项) => 固定工具.includes(项) === 固定工具.includes(拖动页签))
            const 末 = 分组[分组.length - 1]
            if (末 && 末 !== 拖动页签) 移动工具页(拖动页签, 末, '后')
            设拖动页签(null)
            设拖过页签(null)
          }}
        >
          {可见工具.map((键) => (
            <div
              key={键}
              className="x-工具面板签"
              role="tab"
              tabIndex={0}
              draggable
              aria-selected={页签当前组 === 键}
              aria-haspopup="menu"
              aria-expanded={工具签菜单?.键 === 键}
              data-选={页签当前组 === 键 ? '是' : '否'}
              data-固定={固定工具.includes(键) ? '是' : '否'}
              data-拖={拖动页签 === 键 ? '是' : '否'}
              data-拖过={拖过页签?.键 === 键 ? 拖过页签.位置 : undefined}
              title={`${组信息[键].名}${固定工具.includes(键) ? '（已固定）' : ''}`}
              onDragStart={(事件) => {
                if ((事件.target as HTMLElement).closest('button')) {
                  事件.preventDefault()
                  return
                }
                事件.dataTransfer.effectAllowed = 'move'
                事件.dataTransfer.setData('text/plain', 键)
                设拖动页签(键)
                设拖过页签(null)
                设工具签菜单(null)
              }}
              onDragOver={(事件) => {
                if (!拖动页签 || 拖动页签 === 键) return
                if (固定工具.includes(拖动页签) !== 固定工具.includes(键)) {
                  设拖过页签(null)
                  return
                }
                事件.preventDefault()
                事件.stopPropagation()
                事件.dataTransfer.dropEffect = 'move'
                const 栏 = 工具签栏引用.current
                if (栏) {
                  const 框 = 栏.getBoundingClientRect()
                  if (事件.clientX < 框.left + 24) 栏.scrollLeft = Math.max(0, 栏.scrollLeft - 18)
                  else if (事件.clientX > 框.right - 24) 栏.scrollLeft += 18
                }
                const 矩形 = 事件.currentTarget.getBoundingClientRect()
                const 位置 = 事件.clientX < 矩形.left + 矩形.width / 2 ? '前' : '后'
                设拖过页签((旧) => (旧?.键 === 键 && 旧.位置 === 位置 ? 旧 : { 键, 位置 }))
              }}
              onDrop={(事件) => {
                事件.preventDefault()
                事件.stopPropagation()
                if (拖动页签 && 拖过页签 && 拖动页签 !== 拖过页签.键) {
                  移动工具页(拖动页签, 拖过页签.键, 拖过页签.位置)
                }
                设拖动页签(null)
                设拖过页签(null)
              }}
              onDragEnd={() => {
                设拖动页签(null)
                设拖过页签(null)
              }}
              onClick={() => {
                设工具签菜单(null)
                设启动器开(false)
                if (键 === '浏览器') {
                  打开运行时('浏览器')
                  return
                }
                if (页签当前组 === 键) return
                设视图(组默认视图[键])
              }}
              onAuxClick={(事件) => {
                if (事件.button !== 1) return
                事件.preventDefault()
                关闭工具页(键)
              }}
              onContextMenu={(事件) => {
                事件.preventDefault()
                设工具签菜单({
                  键,
                  x: Math.min(事件.clientX, window.innerWidth - 190),
                  y: Math.min(事件.clientY, window.innerHeight - 190)
                })
              }}
              onKeyDown={(事件) => {
                if (事件.target !== 事件.currentTarget) return
                if (事件.altKey && 事件.shiftKey && (事件.key === 'ArrowLeft' || 事件.key === 'ArrowRight')) {
                  事件.preventDefault()
                  移动工具页一步(键, 事件.key === 'ArrowLeft' ? -1 : 1)
                  return
                }
                if (事件.key === 'ContextMenu' || (事件.shiftKey && 事件.key === 'F10')) {
                  事件.preventDefault()
                  const 矩形 = 事件.currentTarget.getBoundingClientRect()
                  设工具签菜单({
                    键,
                    x: Math.min(矩形.left + 12, window.innerWidth - 190),
                    y: Math.min(矩形.bottom + 6, window.innerHeight - 190)
                  })
                  return
                }
                if (事件.key !== 'Enter' && 事件.key !== ' ') return
                事件.preventDefault()
                if (键 === '浏览器') {
                  打开运行时('浏览器')
                  return
                }
                if (页签当前组 !== 键) 设视图(组默认视图[键])
              }}
            >
              <span className="x-工具面板签图"><图标 名={组信息[键].图标} 尺寸={12} /></span>
              {固定工具.includes(键) ? (
                <span className="x-工具面板签钉" aria-label="已固定"><图标 名="钉" 尺寸={11} /></span>
              ) : null}
              <span className="x-工具面板签文">{组信息[键].名}</span>
              {键 === '源代码' && 变更总数 ? <span className="x-工具面板签数">{变更总数}</span> : null}
              {键 === '终端' && 终端 ? <span className="x-工具面板签点" /> : null}
              {页签当前组 === 键 ? (
                <button
                  type="button"
                  draggable={false}
                  className="x-工具面板签关"
                  aria-label={`关闭${组信息[键].名}`}
                  title={`关闭${组信息[键].名}`}
                  onClick={(事件) => {
                    事件.stopPropagation()
                    关闭工具页(键)
                  }}
                >×</button>
              ) : null}
            </div>
          ))}
          {属性.隐藏头 ? (
            <button
              type="button"
              ref={嵌入加钮}
              className="x-工具面板签加"
              title={启动器开 ? '返回当前工具' : '打开工具'}
              aria-label={启动器开 ? '返回当前工具' : '打开工具'}
              aria-expanded={启动器开}
              onClick={切换启动器}
            >
              <图标 名="加" 尺寸={13} />
            </button>
          ) : null}
        </nav>
        <span className="x-工具面板签影 x-工具面板签影-左" data-显={签栏溢.左 ? '是' : '否'} aria-hidden="true" />
        <span className="x-工具面板签影 x-工具面板签影-右" data-显={签栏溢.右 ? '是' : '否'} aria-hidden="true" />
        </div>

      {视图 === '文件' || 视图 === '文档' ? (
        <子页签条
          标签="文件与文档"
          项={[{ 键: '文件', 名: '文件' }, { 键: '文档', 名: '文档' }]}
          当前={视图}
          on选={设视图}
        />
      ) : null}
      {视图 === '源代码' || 视图 === '变更' ? (
        <子页签条
          标签="代码"
          项={[{ 键: '源代码', 名: '源代码' }, { 键: '变更', 名: '变更审阅' }]}
          当前={视图}
          on选={设视图}
        />
      ) : null}
      {视图 === '审计' || 视图 === '账本' ? (
        <子页签条
          标签="审计与上下文"
          项={[{ 键: '审计', 名: '工具审计' }, { 键: '账本', 名: '上下文账本' }]}
          当前={视图}
          on选={设视图}
        />
      ) : null}

      {提示 ? <div className="x-结果提示-新" role="status">{提示}</div> : null}

      {视图 === '概览' ? (
        <div className="x-结果体-新">
          <div className="x-任务摘要首">
            <span className="x-状态点" data-态={状态色[状态文案] || 'idle'} />
            <strong className="x-任务摘要态">{状态文案}</strong>
            {属性.任务 ? <span className="x-任务摘要时">{时间(属性.任务.startedAt)}</span> : null}
            <span className="x-任务摘要垫" />
            {当前工作区 ? (
              <button
                type="button"
                className="x-任务摘要路"
                title={当前工作区}
                onClick={() => void 桥.系统.打开路径(当前工作区).catch((错误) => 提示一下(`打开工作区失败：${错误文本(错误)}`))}
              >
                {取末段(当前工作区)}
              </button>
            ) : (
              <button type="button" className="x-任务摘要路" onClick={属性.on选择工作区}>选择工作区</button>
            )}
            {可继续 ? (
              <button type="button" className="x-结果小主" disabled={操作中} onClick={() => void 操作任务('继续')}>继续</button>
            ) : null}
            {可重试 ? (
              <button type="button" className="x-结果小主" disabled={操作中} onClick={() => void 操作任务('重试')}>重试</button>
            ) : null}
          </div>
          <div className="x-概览头卡">
            <div className="x-概览头文">
              <span className="x-概览眉">当前任务</span>
              <strong title={属性.任务?.goal || ''}>{属性.任务?.goal || '暂无任务'}</strong>
              {属性.任务?.summary ? <span className="x-概览摘要">{属性.任务.summary}</span> : null}
            </div>
            <div className="x-概览头作">
              {属性.任务 ? (
                <button type="button" className="x-结果AI钮" onClick={() => 交给AI(`请分析当前任务的整体进展：\n\n${任务上下文('请判断下一步最值得做什么，并指出风险。')}`)}>
                  <图标 名="AI" 尺寸={13} />分析进展
                </button>
              ) : null}
              {属性.任务 ? (
                <button
                  type="button"
                  className="x-结果小钮-新"
                  onClick={() => 属性.on打开任务页?.()}
                  disabled={!属性.on打开任务页}
                >
                  任务详情
                </button>
              ) : null}
              {属性.任务 ? (
                <button
                  type="button"
                  className="x-结果小钮-新"
                  onClick={() => {
                    设审计运行id('')
                    设视图('审计')
                  }}
                >
                  调用审计
                </button>
              ) : null}
              {属性.任务 ? (
                <button
                  type="button"
                  className="x-结果小钮-新"
                  onClick={() => {
                    设账本运行id('')
                    设视图('账本')
                  }}
                >
                  上下文账本
                </button>
              ) : null}
            </div>
          </div>

          <div className="x-概览指标" role="group" aria-label="任务摘要">
            <div className="x-概览指标项" data-空={步骤显示 === '0' ? '是' : '否'}>
              <span className="x-概览指标题"><图标 名="检查" 尺寸={12} />步骤</span>
              <strong className="x-概览指标数">{步骤显示}</strong>
            </div>
            <div className="x-概览指标项" data-空={有产物明细 ? '否' : '是'}>
              <span className="x-概览指标题"><图标 名="文件" 尺寸={12} />产物</span>
              <strong className="x-概览指标数">{本会话产物.length}</strong>
            </div>
            <div className="x-概览指标项" data-空={有技能明细 ? '否' : '是'}>
              <span className="x-概览指标题"><图标 名="AI" 尺寸={12} />技能</span>
              <strong className="x-概览指标数">{技能们.length}</strong>
            </div>
          </div>

          <Agent树
            快照={属性.Agent快照 ?? null}
            读取错误={属性.Agent读取错误 || ''}
            停止中={属性.Agent停止中 ?? 空Agent停止中}
            on停止={属性.on停止Agent ?? (() => {})}
            on打开画布={属性.on打开编排画布}
          />

          {已启用团队.length || 活跃团队进度.length || 属性.团队说明 ? (
            <section className="x-概览段" aria-label="专家团">
              <div className="x-概览段头">
                <span className="x-概览段题"><span className="x-概览段图"><图标 名="人" 尺寸={14} /></span>专家团</span>
                <span className="x-概览段数">{活跃团队进度.length ? `${活跃团队进度.length} 位` : `${已启用团队.length} 个团队`}</span>
              </div>
              {活跃团队进度.length ? (
                <div className="x-团列">
                  {活跃团队进度.map((项, 序) => (
                    <div
                      key={`${项.名称}-${序}`}
                      className="x-团行"
                      data-态={项.成功 === false ? 'fail' : 项.成功 ? 'ok' : 'run'}
                    >
                      <span className="x-团点" aria-hidden="true" />
                      <span className="x-团名" title={项.名称}>{项.名称}</span>
                      <span className="x-团角">{项.角色 || (项.阶段 === '团长' ? '团长' : '成员')}{项.耗时ms ? ` · ${(项.耗时ms / 1000).toFixed(1)}s` : ''}</span>
                      <span className="x-团文" title={项.摘要}>{项.摘要 || (项.成功 === false ? '没有完成' : '等待返回')}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="x-团队静">
                  {已启用团队.length ? 已启用团队.slice(0, 4).map((项) => (
                    <span key={项.id} className="x-团队签" title={项.描述 || 项.名称}>{项.名称}</span>
                  )) : <span className="x-概览空">没有启用的专家团</span>}
                  <button type="button" className="x-结果小钮-新 x-团队管" onClick={() => 打开工具页('客卿')}>管理</button>
                </div>
              )}
              {属性.团队说明 ? <div className="x-团队说明" title={属性.团队说明}>{属性.团队说明}</div> : null}
            </section>
          ) : null}

          <div className="x-运行时区">
            <div className="x-概览运行时" role="group" aria-label="工作区运行时">
              <button
                type="button"
                className="x-运行时项"
                data-开={编码已开 || 编码有进程 ? '是' : '否'}
                title="打开编码工作区"
                onClick={() => 打开运行时('编码')}
              >
                <span className="x-运行时图"><图标 名="编码" 尺寸={13} /></span>
                <span className="x-运行时文">
                  <strong>编码</strong>
                  <small>
                    {编码服务数
                      ? `${编码服务数} 个语言服务`
                      : 编码语义运行
                        ? '语义服务就绪'
                        : 编码已开
                          ? '编辑器已开'
                          : '未启动'}
                  </small>
                </span>
                <span className="x-运行点点" data-活={编码有进程 ? '是' : '否'} />
              </button>
              <button
                type="button"
                className="x-运行时项"
                data-开={浏览器运行 ? '是' : '否'}
                data-启={运行时启动中.浏览器 ? '是' : '否'}
                aria-busy={运行时启动中.浏览器}
                title={运行时启动中.浏览器 ? '启动中，点击取消' : 运行时启动错.浏览器 || '打开内嵌浏览器'}
                onClick={() => 运行时启动中.浏览器 ? 取消启动运行时('浏览器') : 打开运行时('浏览器')}
              >
                <span className="x-运行时图"><图标 名="浏览器" 尺寸={13} /></span>
                <span className="x-运行时文">
                  <strong>浏览器</strong>
                  <small>
                    {运行时启动中.浏览器
                      ? '启动中… · 点此取消'
                      : 运行时启动错.浏览器
                        ? 运行时启动错.浏览器 === '已取消启动'
                          ? '已取消 · 重试'
                          : 运行时启动错.浏览器.includes('启动超时')
                            ? '启动超时 · 重试'
                            : '启动失败 · 重试'
                        : 浏览器标签数
                          ? `${浏览器标签数} 个标签`
                          : 浏览已开
                            ? '已打开 · 无标签'
                            : '未打开'}
                  </small>
                </span>
                <span className="x-运行点点" data-活={浏览器标签数 ? '是' : '否'} />
              </button>
              <button
                type="button"
                className="x-运行时项"
                data-开={终端有进程 ? '是' : '否'}
                data-启={运行时启动中.终端 ? '是' : '否'}
                aria-busy={运行时启动中.终端}
                title={运行时启动中.终端 ? '启动中，点击取消' : 运行时启动错.终端 || '打开终端'}
                onClick={() => 运行时启动中.终端 ? 取消启动运行时('终端') : 打开运行时('终端')}
              >
                <span className="x-运行时图"><图标 名="终端" 尺寸={13} /></span>
                <span className="x-运行时文">
                  <strong>终端</strong>
                  <small>
                    {运行时启动中.终端
                      ? '启动中… · 点此取消'
                      : 运行时启动错.终端
                        ? 运行时启动错.终端 === '已取消启动'
                          ? '已取消 · 重试'
                          : 运行时启动错.终端.includes('启动超时')
                            ? '启动超时 · 重试'
                            : '启动失败 · 重试'
                        : 相关终端会话.length
                          ? `${相关终端会话.length} 个会话${相关终端会话.some((项) => 项.忙碌) ? ' · 运行中' : ''}`
                          : 终端
                            ? '已连接 · 空闲'
                            : '未启动'}
                  </small>
                </span>
                <span className="x-运行点点" data-活={终端有进程 ? '是' : '否'} />
              </button>
            </div>
            {相关终端会话.length ? (
              <div className="x-运行时详">
                <div className="x-运行时详头">
                  <span className="x-运行时详题"><图标 名="终端" 尺寸={12} />终端会话</span>
                  <button
                    type="button"
                    className="x-运行时分折"
                    onClick={() => 交给AI(`请分析当前终端会话：\n${相关终端会话.map((项) => `- ${项.忙碌 ? '运行中' : '空闲'} · ${项.根目录} · ${项.当前命令 || '无命令'}`).join('\n')}\n\n${任务上下文('判断是否有卡住的进程、重复终端或需要清理的会话。')}`)}
                  >
                    分析会话
                  </button>
                </div>
                <div className="x-进程列">
                  {相关终端会话.map((项) => (
                    <button
                      key={项.id}
                      type="button"
                      className="x-进程行"
                      onClick={() => 设视图('终端')}
                      title={项.根目录}
                    >
                      <span className="x-进程点" data-忙={项.忙碌 ? '是' : '否'} />
                      <span className="x-进程文">
                        <strong>{项.忙碌 ? '正在执行' : '空闲终端'}</strong>
                        <small>{项.当前命令 || 取末段(项.根目录)}</small>
                      </span>
                      <span className="x-进程时">{时间(项.启动时间)}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {有进度明细 ? (
            <section className="x-概览段" aria-label="当前任务执行队列">
              <div className="x-概览段头">
                <span className="x-概览段题"><span className="x-概览段图"><图标 名="检查" 尺寸={14} /></span>执行队列</span>
                <span className="x-概览段数">{队列摘要}</span>
              </div>
              {计划数 ? (
                <ol className="x-进度列">
                  {属性.任务?.plan.map((步, 序) => {
                    const 完成 = 步.状态 === 'completed'
                    const 失败 = 步.状态 === 'failed'
                    const 进行 = 步.状态 === 'in_progress'
                    return (
                      <li key={序} data-态={步.状态}>
                        <button
                          type="button"
                          className="x-进度行"
                          title="交给 AI 分析这一步"
                          onClick={() => 交给AI(`任务步骤 ${序 + 1}「${步.步骤}」当前状态是 ${步.状态}。\n\n${任务上下文('请判断这一步是否真的完成，指出验收证据和下一步动作。')}`)}
                        >
                          <span className="x-进度标" data-态={完成 ? 'ok' : 失败 ? 'fail' : 进行 ? 'run' : 'wait'}>
                            {完成 ? <图标 名="检查" 尺寸={11} /> : 失败 ? '!' : 进行 ? <span className="x-进度心跳" /> : null}
                          </span>
                          <span className="x-进度文">{步.步骤}</span>
                          {步.验收 ? <span className="x-进度验" title={步.验收}>验收</span> : null}
                        </button>
                      </li>
                    )
                  })}
                </ol>
              ) : null}
              {属性.任务?.steps?.length ? (
                <div className="x-步骤近况">
                  {属性.任务.steps.slice(-4).map((步) => (
                    <button
                      key={步.id}
                      type="button"
                      className="x-步骤近况行"
                      data-态={/失败|错误|error|fail/i.test(步.status) ? 'fail' : /完成|成功|ok|completed/i.test(步.status) ? 'ok' : 'run'}
                      title={步.error || 步.result || 步.title}
                      onClick={() => 交给AI(`请复盘任务步骤「${步.title}」（工具：${步.tool || '无'}，状态：${步.status}）。\n输入：${(步.input || '').slice(0, 1200)}\n结果：${(步.result || 步.error || '').slice(0, 2000)}\n\n${任务上下文('请指出这一步的产出是否可靠，下一步该做什么。')}`)}
                    >
                      <span className="x-步骤点" />
                      <span className="x-步骤名">{步.title}</span>
                      <span className="x-步骤具">{步.tool || '步骤'}</span>
                    </button>
                  ))}
                </div>
              ) : null}
              {!计划数 && !步骤数 && 步骤总数 ? (
                <div className="x-概览空">步骤明细尚未写入。</div>
              ) : null}
            </section>
          ) : null}

          {属性.任务 || 待确认项.length ? (
            <section className="x-概览段" aria-label="等待审批">
              <div className="x-概览段头">
                <span className="x-概览段题"><span className="x-概览段图"><图标 名="运行" 尺寸={14} /></span>等待审批</span>
                <span className="x-概览段数">{待确认项.length}</span>
              </div>
              {待确认项.length ? (
                <div className="x-审批列">
                  {待确认项.map((项, 序) => (
                    <button
                      key={`${项.时间}-${序}`}
                      type="button"
                      className="x-审批行"
                      title={项.说明 || 项.标题}
                      onClick={() => 属性.on打开会话(项.跳转目标.会话id || 项.conversationId || 属性.会话id)}
                    >
                      <span className="x-审批点" aria-hidden="true" />
                      <span className="x-审批文">
                        <strong>{项.标题}</strong>
                        <small>{项.说明}</small>
                      </span>
                      <span className="x-审批时">{时间(项.时间)}</span>
                    </button>
                  ))}
                </div>
              ) : <div className="x-概览空">当前会话没有等待你确认的动作。</div>}
            </section>
          ) : null}

          {有产物明细 ? (
            <section className="x-概览段">
              <div className="x-概览段头">
                <span className="x-概览段题"><span className="x-概览段图"><图标 名="文件" 尺寸={14} /></span>产物清单</span>
                <span className="x-概览段数">{本会话产物.length}</span>
              </div>
              <div className="x-产物列">
                {本会话产物.map((项) => {
                  const 名 = 项.path.split(/[\\/]/).pop() || 项.path
                  return (
                    <div key={项.id} className="x-产物行">
                      <button type="button" className="x-产物主" title={项.path} onClick={() => void 打开预览页(项.path)}>
                        <span className="x-产物图" data-类型={项.kind}><图标 名="文件" 尺寸={14} /></span>
                        <span className="x-产物文">
                          <strong>{名}</strong>
                          <small>{大小(项.size)} · {时间(项.createdAt)}</small>
                        </span>
                      </button>
                      <button type="button" className="x-行AI" title="交给 AI 审阅这个产物" onClick={() => void 让AI看产物(项)}>
                        <图标 名="AI" 尺寸={12} />
                      </button>
                      <button
                        type="button"
                        className="x-行图钮"
                        title="用系统程序打开"
                        onClick={() => void 桥.系统.打开路径(项.path).catch((错误) => 提示一下(`打开失败：${错误文本(错误)}`))}
                      >
                        <图标 名="打开" 尺寸={12} />
                      </button>
                    </div>
                  )
                })}
              </div>
            </section>
          ) : null}

          {有技能明细 ? (
            <section className="x-概览段">
              <div className="x-概览段头">
                <span className="x-概览段题"><span className="x-概览段图"><图标 名="AI" 尺寸={14} /></span>技能清单</span>
                <span className="x-概览段数">{技能们.length}</span>
              </div>
              <div className="x-技能列">
                {技能们.map((项) => (
                  <button
                    key={项.名}
                    type="button"
                    className="x-技能行"
                    onClick={() => 交给AI(`本次任务调用了工具/技能「${项.名}」${项.次数} 次。\n\n${任务上下文('请解释它在这次任务里承担什么职责，是否有更合适的工具或更省步骤的用法。')}`)}
                  >
                    <span className="x-技能图"><图标 名="AI" 尺寸={12} /></span>
                    <span className="x-技能名">{项.名}</span>
                    <span className="x-技能次">{项.次数} 次</span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          <div className="x-概览底作">
            <button type="button" className="x-结果小钮-新 x-概览终端钮" onClick={() => 打开运行时('终端')}><图标 名="终端" 尺寸={12} />打开终端</button>
          </div>
        </div>
      ) : null}

      {视图 === '源代码' ? (
        <div className="x-结果源代码-新">
          <源代码面板
            工作区={当前工作区}
            on打开编码={() => { void 打开工具页('编码') }}
            on打开文件={(路径, 根目录) => 打开编辑器(路径, undefined, 根目录)}
            on提示={提示一下}
          />
        </div>
      ) : null}

      {视图 === '文件' || 视图 === '文档' || 视图 === '变更' ? (
        <div className="x-工作台-新">
          <div className="x-工作台路">
            <span className="x-工作台路径" title={当前工作区 || '跟随全局工作区'}>
              <图标 名={视图 === '文档' ? '文档' : '文件夹'} 尺寸={13} />
              <span>{当前工作区 || '跟随全局工作区'}</span>
            </span>
            <div className="x-工作台路钮">
              <button type="button" title="复制路径" disabled={!当前工作区} onClick={() => 复制(当前工作区, '工作区路径')}>
                <图标 名="复制" 尺寸={13} />
              </button>
              <button type="button" title="新建文件" onClick={() => 打开新条目('', false)}>
                <图标 名="文件" 尺寸={13} />
              </button>
              <button type="button" title="新建文件夹" onClick={() => 打开新条目('', true)}>
                <图标 名="文件夹" 尺寸={13} />
              </button>
              <button type="button" title="刷新" onClick={() => void 刷新树()}>
                <图标 名="刷新" 尺寸={13} />
              </button>
            </div>
          </div>

          {属性.Agent快照?.runs.some((项) => 项.artifacts.length) ? (
            <section className="x-Agent产物段" aria-label="按 Agent 分组的产物">
              <div className="x-Agent产物头">
                <strong>Agent 产物</strong>
                <span>{属性.Agent快照.runs.reduce((数, 项) => 数 + 项.artifacts.length, 0)} 项</span>
              </div>
              <div className="x-Agent产物列">
                {属性.Agent快照.runs.filter((项) => 项.artifacts.length).map((项) => (
                  <div key={项.id} className="x-Agent产物组">
                    <div className="x-Agent产物组头">
                      <strong title={项.title}>{项.title}</strong>
                      <span>{Agent种类文案[项.kind]} · {Agent状态文案[项.status]}</span>
                    </div>
                    {项.artifacts.slice(0, 6).map((产物) => (
                      <button
                        key={产物.id}
                        type="button"
                        className="x-Agent产物行"
                        title={产物.路径 || 产物.标题}
                        disabled={!产物.路径}
                        onClick={() => {
                          if (产物.路径) void 打开预览页(产物.路径)
                        }}
                      >
                        <span className="x-Agent产物名">{产物.标题}</span>
                        <span className="x-Agent产物类">{产物.类型 || '产物'}</span>
                      </button>
                    ))}
                    {项.artifacts.length > 6 ? <div className="x-Agent产物余">另有 {项.artifacts.length - 6} 项</div> : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {视图 === '文件' || 视图 === '文档' ? (
            <div className="x-文件树" data-文档={视图 === '文档' ? '是' : '否'} onContextMenu={(事件) => {
              const 目标 = 事件.target
              if (目标 instanceof Element && 目标.closest('.x-树行, .x-树根行, .x-文件树头')) return
              if (!当前工作区) return
              事件.preventDefault()
              打开根菜单(事件)
            }}>
              <div className="x-文件树头">
                <span>{树载入 ? '正在读取…' : 树提示 || `${显示根项.length} 项`}</span>
                <button type="button" className="x-树头AI" onClick={让AI看目录} disabled={!当前工作区}>
                  <图标 名="AI" 尺寸={12} />读懂目录
                </button>
                <button type="button" onClick={() => void 桥.系统.打开路径(当前工作区).catch((错误) => 提示一下(`打开失败：${错误文本(错误)}`))} disabled={!当前工作区}>
                  <图标 名="打开" 尺寸={12} />系统打开
                </button>
              </div>
              {当前工作区 ? (
                <div className="x-树根">
                  <div className="x-树根行" onClick={() => 设根展开((旧) => !旧)} onContextMenu={(事件) => {
                    事件.preventDefault()
                    事件.stopPropagation()
                    打开根菜单(事件)
                  }}>
                    <span className="x-树箭" data-开={根展开 ? '是' : '否'}><图标 名={根展开 ? '下' : '右'} 尺寸={12} /></span>
                    <span className="x-树根图"><图标 名="文件夹" 尺寸={15} /></span>
                    <strong>{取末段(当前工作区)}</strong>
                    <span className="x-树根数">{显示根项.length}</span>
                  </div>
                  {根展开 ? (
                    <div className="x-树子">
                      {显示根项.length ? 显示根项.map((项) => 渲染树节点(项, 0)) : <div className="x-树空">{树载入 ? '正在读取…' : (视图 === '文档' ? '当前工作区没有可预览的文档' : '目录为空，或没有权限读取')}</div>}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="x-结果空-新">
                  <strong>还没有工作区</strong>
                  <span>给当前会话选择一个目录后，这里会出现真实文件树；终端也会绑定到同一个目录。</span>
                  <button type="button" className="x-结果主钮" onClick={属性.on选择工作区}>选择工作区</button>
                </div>
              )}
            </div>
          ) : (
            <div className="x-变更页-新">
              <div className="x-变更条">
                <span>{变更?.message || (载入 ? '正在读取…' : `新增 ${变更统计.新增数} · 修改 ${变更统计.修改数} · 删除 ${变更统计.删除数}`)}</span>
                <button type="button" className="x-变更AI" onClick={让AI看变更} disabled={!变更总数}>
                  <图标 名="AI" 尺寸={12} />分析
                </button>
                <div className="x-变更模式" role="group" aria-label="差异视图">
                  <button
                    type="button"
                    aria-pressed={差异模式 === '统一'}
                    title="逐行显示新增、删除和上下文"
                    onClick={() => {
                      设差异模式('统一')
                      写本地对象('工具面板.变更差异模式', '统一')
                    }}
                  >
                    统一
                  </button>
                  <button
                    type="button"
                    aria-pressed={差异模式 === '并排'}
                    title="左右并排查看修改前后"
                    onClick={() => {
                      设差异模式('并排')
                      写本地对象('工具面板.变更差异模式', '并排')
                    }}
                  >
                    并排
                  </button>
                </div>
                <button type="button" className="x-结果小钮-新" onClick={() => void 刷新变更()}>刷新</button>
                {变更?.ok ? (
                  <button type="button" className="x-结果小钮-新" data-危="是" onClick={() => 设回滚确认(true)}>回滚本轮</button>
                ) : null}
              </div>
              {回滚确认 ? (
                <div className="x-结果确认-新">
                  <p>将把工作区恢复到本轮发送前的状态；新增文件会删除，修改/删除的文本会恢复，二进制文件会跳过。</p>
                  <div>
                    <button type="button" className="x-结果小钮-新" onClick={() => 设回滚确认(false)}>取消</button>
                    <button type="button" className="x-结果小钮-新" data-危="是" disabled={回滚中} onClick={() => void 执行回滚()}>
                      {回滚中 ? '回滚中…' : '确认回滚'}
                    </button>
                  </div>
                </div>
              ) : null}
              {审阅记录.length ? (
                <div className="x-变更审阅史">
                  <div className="x-变更审阅史头">
                    <strong>最近审阅</strong>
                    <span>保留/拒绝已记入审计；持久记录跨重启/下一轮可重做</span>
                    <span className="x-变更审阅史总">{审阅记录.filter((记) => 记.可重做).length} 条可重做</span>
                  </div>
                  <div className="x-变更审阅史列">
                    {审阅记录.slice(0, 6).map((记) => {
                      const 态 = 记.已重做 ? '已重做' : 记.可重做 ? '可重做' : '已失效'
                      return (
                        <div className="x-变更审阅史行" key={记.id} data-态={态}>
                          <span className="x-变更审阅史态" data-态={态}>{态}</span>
                          <span className="x-变更审阅史路" title={记.相对路径}>{记.相对路径}</span>
                          <span className="x-变更审阅史数">保留 {记.保留块数} · 拒绝 {记.已拒绝块.length}</span>
                          <time className="x-变更审阅史时" dateTime={new Date(记.应用时间).toISOString()}>{审阅时刻(记.应用时间)}</time>
                          {记.可重做 ? (
                            <button
                              type="button"
                              className="x-变更重做"
                              disabled={Boolean(重做中)}
                              title={记.文件已删除 ? '重新创建被整块拒绝的新增文件' : '把被拒绝的块重新应用回工作区'}
                              onClick={() => void 重做审阅(记.id)}
                            >
                              {重做中 === 记.id ? '重做中…' : '重做'}
                            </button>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : null}
              {变更?.ok && 变更.变更.length ? (
                <div className="x-变更列-新">
                  {变更.变更.map((项) => (
                    <变更文件
                      key={项.相对路径}
                      项={项}
                      差异模式={差异模式}
                      撤销中={撤销中 === 项.相对路径}
                      on编辑={() => 打开编辑器(项.相对路径)}
                      on撤销={() => void 撤销文件(项.相对路径)}
                      on复制={复制}
                      on拒绝块={(块序号们, 期望后哈希) => 拒绝变更块(项.相对路径, 块序号们, 期望后哈希)}
                    />
                  ))}
                </div>
              ) : <div className="x-结果空-新">{变更?.message || '还没有可对比的变更'}</div>}
            </div>
          )}
        </div>
      ) : null}

      {视图 === '搜索' ? (
        <div className="x-工具搜索-新">
          <div className="x-工具搜索头">
            <label className="x-工具搜索框">
              <图标 名="搜索" 尺寸={14} />
              <input
                ref={搜索框}
                type="search"
                value={搜索词}
                placeholder="搜索工作区内容"
                aria-label="搜索工作区内容"
                onChange={(事件) => 设搜索词(事件.target.value)}
                onKeyDown={(事件) => {
                  if (事件.key !== 'Enter') return
                  事件.preventDefault()
                  void 执行搜索()
                }}
              />
              {搜索词 ? (
                <button type="button" className="x-工具搜索清除" aria-label="清除搜索" title="清除搜索" onClick={() => 设搜索词('')}>×</button>
              ) : null}
            </label>
            <button type="button" className="x-结果小钮-新" onClick={() => void 执行搜索()} disabled={搜索中 || !搜索词.trim()}>
              {搜索中 ? '搜索中…' : '搜索'}
            </button>
          </div>
          <div className="x-工具搜索信息">
            <span>{搜索错 || (搜索词.trim() ? `${搜索分组.length} 个文件 · ${搜索结果.length} 处命中` : '文件名与内容都会搜索')}</span>
            <span className="x-结果状态垫" />
            {当前工作区 ? <span className="x-工具搜索范围" title={当前工作区}>{取末段(当前工作区)}</span> : null}
          </div>
          <div className="x-工具搜索结果">
            {!当前工作区 ? (
              <div className="x-结果空-新">
                <strong>还没有工作区</strong>
                <span>选择工作区后，才可以按内容搜索文件。</span>
                <button type="button" className="x-结果主钮" onClick={属性.on选择工作区}>选择工作区</button>
              </div>
            ) : !搜索词.trim() ? (
              <div className="x-结果空-新"><strong>搜索工作区</strong><span>输入关键词，按 Enter 或点“搜索”。</span></div>
            ) : 搜索中 && !搜索结果.length ? (
              <div className="x-结果空-新">正在读取工作区…</div>
            ) : !搜索结果.length ? (
              <div className="x-结果空-新"><strong>没有匹配结果</strong><span>{搜索错 || '换个关键词，或检查是否在正确的工作区。'}</span></div>
            ) : 搜索分组.map((组) => (
              <section key={组.路径} className="x-工具搜索组">
                <div className="x-工具搜索组头">
                  <span className="x-工具搜索组图"><图标 名="文件" 尺寸={12} /></span>
                  <span className="x-工具搜索组路" title={组.路径}>{组.路径}</span>
                  <span className="x-工具搜索组数">{组.命中.length}</span>
                </div>
                <div className="x-工具搜索命中列">
                  {组.命中.map((命中) => (
                    <button
                      key={`${命中.相对路径}:${命中.行号}:${命中.内容}`}
                      type="button"
                      className="x-工具搜索命中"
                      title={`${命中.相对路径}:${命中.行号}`}
                      onClick={() => 打开编辑器(命中.相对路径, 命中.行号)}
                    >
                      <span className="x-工具搜索行号">{命中.行号}</span>
                      <code className="x-工具搜索行文">{命中.内容.trim() || ' '}</code>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      ) : null}

      {视图 === '预览' ? (
        <div className="x-结果预览页-新">
          <div className="x-结果预览页头">
            <span className="x-结果预览页路" title={预览路径 || '未选择文件'}>
              <图标 名="文件" 尺寸={13} />
              <span>{预览路径 || '未选择文件'}</span>
            </span>
            <span className="x-结果状态垫" />
            <button type="button" className="x-结果小钮-新" onClick={() => 设视图('文件')}>选择文件</button>
            {预览路径 && 预览?.类型 === '文本' ? (
              <button type="button" className="x-结果小钮-新" onClick={() => 打开编辑器(预览路径)}>
                编辑
              </button>
            ) : null}
            {预览路径 ? (
              <button
                type="button"
                className="x-结果小钮-新"
                onClick={() => void 桥.系统.打开路径(预览路径).catch((错误) => 提示一下(`打开失败：${错误文本(错误)}`))}
              >
                系统打开
              </button>
            ) : null}
          </div>
          <div className="x-结果预览页体">
            {载入文件 ? (
              <div className="x-结果空-新">正在读取…</div>
            ) : (
              <内联预览
                数据={预览}
                头部={false}
                on全屏={预览 ? () => 设预览开(true) : undefined}
                on系统打开={预览路径 ? () => void 桥.系统.打开路径(预览路径).catch((错误) => 提示一下(`打开失败：${错误文本(错误)}`)) : undefined}
                on复制={预览 ? () => {
                  void navigator.clipboard.writeText(预览纯文本(预览)).then(() => 提示一下('已复制预览文本')).catch(() => 提示一下('复制失败'))
                } : undefined}
              />
            )}
          </div>
        </div>
      ) : null}

      {浏览已开 ? (
        <div className="x-嵌入浏览" data-显={视图 === '浏览器' ? '是' : '否'} style={视图 === '浏览器' ? undefined : { display: 'none' }}>
          <Suspense fallback={<div className="x-结果空-新">正在打开浏览器…</div>}>
            <浏览嵌面
              on关闭={() => {
                标记运行时('浏览器', false)
                设视图('文件')
              }}
              激活={可见 && 视图 === '浏览器'}
              遮罩开={预览开}
              工作区={当前工作区}
            />
          </Suspense>
        </div>
      ) : null}

      {编码已开 ? (
        <div className="x-嵌入编码" data-显={视图 === '编码' ? '是' : '否'} style={视图 === '编码' ? undefined : { display: 'none' }}>
          <Suspense fallback={<div className="x-结果空-新">正在打开编码工作区…</div>}>
            <编码嵌面
              key={属性.会话id}
              定位文件={编码定位 ?? undefined}
              指定工作区={编码指定 || 当前工作区 || undefined}
              初始文件们={编码文件们}
              on当前文件={(路径) => 设编码文件(路径)}
              on打开列表={(路径们) => {
                const 清理 = [...new Set(路径们.map((项) => String(项).trim()).filter(Boolean))].slice(0, 12)
                设编码文件们((旧) => (旧.join('\n') === 清理.join('\n') ? 旧 : 清理))
              }}
              on未保存={设编码未保存}
            />
          </Suspense>
        </div>
      ) : null}

      {终端已开 ? (
        <div className="x-终端页-新" data-显={视图 === '终端' ? '是' : '否'} style={视图 === '终端' ? undefined : { display: 'none' }}>
          <div className="x-终端条">
            <span className="x-终端点" data-忙={终端忙 ? '是' : '否'} data-开={终端 ? '是' : '否'} />
            <span className="x-终端根" title={终端?.根目录 || 当前工作区}>
              {终端?.根目录 || 当前工作区 || '未绑定工作区'}
            </span>
            {终端截断提示 ? (
              <span className="x-终端截断" title="单条命令超过 200KB 会由主进程截断；界面累计超过 240000 字符时只保留最近部分">已截断</span>
            ) : null}
            <span className="x-终端垫" />
            <button type="button" title="重启终端" disabled={终端忙} onClick={() => void 重启终端()}>
              <图标 名="刷新" 尺寸={13} />
            </button>
            <button type="button" title="清屏" onClick={() => { 清空终端输出(); 清空终端实时(); 设终端错('') }}>
              <图标 名="清屏" 尺寸={13} />
            </button>
            <button type="button" title="关闭终端" disabled={!终端} onClick={() => void 关闭终端()}>
              <图标 名="停止" 尺寸={13} />
            </button>
          </div>

          <pre className="x-终端屏" ref={终端屏} onClick={() => 命令输入.current?.focus()}>
            {终端输出 || 终端实时 ? (
              <>
                {终端输出}
                {终端实时 ? <span className="x-终端实">{终端实时}</span> : null}
                {终端忙 ? <span className="x-终端光标">▋</span> : null}
              </>
            ) : (
              <span className="x-终端空文">
                {终端 ? `${终端.程序} 已就绪，输入命令后回车执行。\ncd、变量和环境会在命令之间保留。` : '点击“重启终端”或直接输入命令，将在当前工作区启动持久终端。'}
              </span>
            )}
          </pre>

          {终端错 ? <div className="x-终端错">{终端错}</div> : null}

          <div className="x-终端AI">
            <input
              value={ai目标}
              onChange={(事件) => 设ai目标(事件.target.value)}
              placeholder="用一句话说要做什么，AI 生成命令"
              aria-label="用自然语言描述要执行的命令"
              onKeyDown={(事件) => {
                if (事件.key !== 'Enter') return
                事件.preventDefault()
                AI用终端('生成')
              }}
            />
            <button type="button" onClick={() => AI用终端('生成')} title="让 AI 生成命令">
              <图标 名="AI" 尺寸={12} />生成
            </button>
          </div>

          <div className="x-终端入">
            <span className="x-终端提示符" title={终端?.根目录 || 当前工作区}>{终端提示符}&gt;</span>
            <input
              ref={命令输入}
              value={终端命令}
              onChange={(事件) => 设终端命令(事件.target.value)}
              placeholder={终端忙 ? '命令正在执行…' : '输入命令，Enter 执行；↑↓ 翻历史'}
              disabled={终端忙}
              aria-label="终端命令"
              spellCheck={false}
              onKeyDown={(事件) => {
                if (事件.key === 'Enter') {
                  事件.preventDefault()
                  void 执行命令()
                  return
                }
                if (事件.key === 'ArrowUp') {
                  事件.preventDefault()
                  if (!终端历史.length) return
                  const 下 = Math.min(终端历史.length - 1, 历史序 + 1)
                  设历史序(下)
                  设终端命令(终端历史[终端历史.length - 1 - 下] || '')
                  return
                }
                if (事件.key === 'ArrowDown') {
                  事件.preventDefault()
                  const 下 = Math.max(-1, 历史序 - 1)
                  设历史序(下)
                  设终端命令(下 < 0 ? '' : 终端历史[终端历史.length - 1 - 下] || '')
                  return
                }
                if (事件.key === 'l' && (事件.ctrlKey || 事件.metaKey)) {
                  事件.preventDefault()
                  清空终端输出()
                  清空终端实时()
                }
              }}
            />
            <button
              type="button"
              className="x-终端发"
              disabled={终端忙 || !终端命令.trim()}
              onClick={() => void 执行命令()}
              title="执行命令"
            >
              <图标 名={终端忙 ? '运行' : '发送'} 尺寸={13} />
              {终端忙 ? '运行中' : '执行'}
            </button>
          </div>

          <div className="x-终端脚">
            <button type="button" onClick={() => 复制(终端输出 + 终端实时, '终端输出')} disabled={!终端输出 && !终端实时}>
              <图标 名="复制" 尺寸={12} />复制输出
            </button>
            <button type="button" onClick={() => 交给AI(`请解释以下终端输出并给出可执行的下一步：\n\n${(终端输出 + 终端实时).slice(-6000)}\n\n工作区：${当前工作区}`)} disabled={!终端输出 && !终端实时}>
              <图标 名="AI" 尺寸={12} />解释输出
            </button>
            <button type="button" onClick={() => AI用终端('诊断')} disabled={!终端输出 && !终端实时}>
              <图标 名="AI" 尺寸={12} />诊断
            </button>
          </div>
        </div>
      ) : null}

      {视图 === '上下文' ? (
        <div className="x-结果体-新 x-上下文面">
          <div className="x-概览头卡">
            <div className="x-概览头文">
              <span className="x-概览眉">会话上下文</span>
              <strong title={当前工作区 || '未选择工作区'}>{当前工作区 ? 取末段(当前工作区) : '未选择工作区'}</strong>
              <span className="x-概览摘要">当前会话实际使用的工作区、项目、任务、知识来源、记忆与上下文收据。</span>
            </div>
            <div className="x-概览头作">
              <button type="button" className="x-结果小钮-新" onClick={属性.on选择工作区}>
                {当前工作区 ? '更换工作区' : '选择工作区'}
              </button>
              {当前工作区 ? (
                <button
                  type="button"
                  className="x-结果小钮-新"
                  onClick={() => void 桥.系统.打开路径(当前工作区).catch((错误) => 提示一下(`打开工作区失败：${错误文本(错误)}`))}
                >
                  系统打开
                </button>
              ) : null}
            </div>
          </div>

          <div className="x-上下文列">
            <div className="x-上下文行">
              <span className="x-上下文键">工作区</span>
              <span className="x-上下文值" title={当前工作区 || ''}>{当前工作区 || '未绑定；文件、终端和搜索会跟随全局工作区'}</span>
              <span className="x-上下文作">
                <button type="button" onClick={() => 切块('Artifacts')}>文件</button>
              </span>
            </div>
            <div className="x-上下文行">
              <span className="x-上下文键">项目</span>
              <span className="x-上下文值" title={属性.项目?.folder || ''}>
                {属性.项目 ? `${属性.项目.name}${属性.项目.folder ? '' : ' · 未绑定文件夹'}` : '未归入项目'}
              </span>
              <span className="x-上下文作">
                {属性.项目?.folder ? <button type="button" onClick={() => 切块('Artifacts')}>文件</button> : null}
              </span>
            </div>
            <div className="x-上下文行">
              <span className="x-上下文键">当前任务</span>
              <span className="x-上下文值">{属性.任务 ? 属性.任务.goal : '当前会话还没有运行任务'}</span>
              <span className="x-上下文作">
                {属性.任务 ? <span className="x-上下文态" data-态={状态色[状态文案] || 'idle'}>{状态文案}</span> : null}
                {属性.任务 ? (
                  <button type="button" onClick={() => 属性.on打开任务页?.()} disabled={!属性.on打开任务页}>详情</button>
                ) : null}
              </span>
            </div>
            <div className="x-上下文行">
              <span className="x-上下文键">产物</span>
              <span className="x-上下文值">
                {最近产物 ? `${本会话产物.length} 项，最近 ${最近产物.path.split(/[\\/]/).pop() || 最近产物.path}` : '还没有产物'}
              </span>
              <span className="x-上下文作">
                <button type="button" onClick={() => 切块('Artifacts')}>查看</button>
              </span>
            </div>
          </div>

          {属性.Agent快照?.runs.length ? (
            <section className="x-概览段" aria-label="Agent 上下文">
              <div className="x-概览段头">
                <span className="x-概览段题"><span className="x-概览段图"><图标 名="文档" 尺寸={14} /></span>Agent 上下文</span>
                <span className="x-概览段数">{属性.Agent快照.runs.filter((项) => 项.contextReceipts.length).length} 个 Agent</span>
              </div>
              <div className="x-Agent上下文列">
                {属性.Agent快照.runs.filter((项) => 项.contextReceipts.length).map((项) => (
                  <div key={项.id} className="x-Agent上下文组">
                    <div className="x-Agent上下文头">
                      <strong title={项.title}>{项.title}</strong>
                      <span>{Agent种类文案[项.kind]} · {Agent状态文案[项.status]} · {项.contextReceipts.length} 条</span>
                    </div>
                    {项.contextReceipts.slice(0, 4).map((收据) => (
                      <div key={收据.id} className="x-Agent收据">
                        <span className="x-Agent收据文" title={收据.摘要}>{收据.摘要}</span>
                        {收据.估算token ? <span className="x-Agent收据量">{格式Token(收据.估算token)}</span> : null}
                      </div>
                    ))}
                    {项.contextReceipts.length > 4 ? (
                      <div className="x-Agent上下文余">另有 {项.contextReceipts.length - 4} 条收据，可在上下文账本查看</div>
                    ) : null}
                  </div>
                ))}
                {!属性.Agent快照.runs.some((项) => 项.contextReceipts.length) ? (
                  <div className="x-概览空">当前 Agent 运行还没有上下文收据。</div>
                ) : null}
              </div>
            </section>
          ) : null}

          <section className="x-概览段">
            <div className="x-概览段头">
              <span className="x-概览段题"><span className="x-概览段图"><图标 名="AI" 尺寸={14} /></span>本次技能</span>
              <span className="x-概览段数">{技能们.length}</span>
            </div>
            {技能们.length ? (
              <div className="x-技能列">
                {技能们.map((项) => (
                  <button
                    key={项.名}
                    type="button"
                    className="x-技能行"
                    onClick={() => 交给AI(`本次任务调用了工具/技能「${项.名}」${项.次数} 次。\n\n${任务上下文('请解释它在这次任务里承担什么职责，是否有更合适的工具或更省步骤的用法。')}`)}
                  >
                    <span className="x-技能图"><图标 名="AI" 尺寸={12} /></span>
                    <span className="x-技能名">{项.名}</span>
                    <span className="x-技能次">{项.次数} 次</span>
                  </button>
                ))}
              </div>
            ) : <div className="x-概览空">任务运行后，这里按实际调用次数列出技能。</div>}
          </section>

          {知识来源们.length ? (
            <section className="x-概览段" aria-label="知识来源">
              <div className="x-概览段头">
                <span className="x-概览段题"><span className="x-概览段图"><图标 名="连接" 尺寸={14} /></span>知识来源</span>
                <span className="x-概览段数">{知识来源们.length}</span>
              </div>
              <div className="x-来源列">
                {知识来源们.slice(0, 4).map((源) => (
                  <div key={源.id} className="x-来源行" title={源.source}>
                    <span className="x-来源名">{源.title}</span>
                    <span className="x-来源路">{源.source}</span>
                  </div>
                ))}
              </div>
              {知识来源们.length > 4 ? <div className="x-来源余">另有 {知识来源们.length - 4} 条，在对应回答里可回看</div> : null}
            </section>
          ) : null}

          {记忆们.length ? (
            <section className="x-概览段" aria-label="任务记忆">
              <div className="x-概览段头">
                <span className="x-概览段题"><span className="x-概览段图"><图标 名="文档" 尺寸={14} /></span>记忆</span>
                <span className="x-概览段数">{记忆们.length}</span>
              </div>
              <div className="x-记忆列">
                {展示记忆.map((项) => (
                  <div key={项.id} className="x-记忆行">
                    <div className="x-记忆头">
                      <strong>{项.标题}</strong>
                      <span>{项.类型} · {项.作用域}</span>
                    </div>
                    <div className="x-记忆文" title={项.摘要}>{项.摘要}</div>
                  </div>
                ))}
              </div>
              {记忆们.length > 展示记忆.length ? <div className="x-记忆余">还有 {记忆们.length - 展示记忆.length} 条在记忆库</div> : null}
            </section>
          ) : null}

          {最近收据 ? (
            <section className="x-概览段" aria-label="上下文用量">
              <div className="x-概览段头">
                <span className="x-概览段题"><span className="x-概览段图"><图标 名="概览" 尺寸={14} /></span>上下文用量</span>
                <span className="x-概览段数">{最近收据.估算token.toLocaleString()} token</span>
              </div>
              <div className="x-用量表">
                <div className="x-用量行"><span>总字符</span><strong>{最近收据.总字符.toLocaleString()}</strong></div>
                <div className="x-用量行"><span>消息 / 省略</span><strong>{最近收据.消息数} / {最近收据.省略数}</strong></div>
              </div>
              {最近收据.段落.length ? (
                <div className="x-用量段列">
                  {最近收据.段落.slice(0, 3).map((段, 序) => (
                    <div key={`${段.名称}-${序}`} className="x-用量段">
                      <span className="x-用量段名" title={段.来源 || 段.名称}>{段.名称}</span>
                      <span className="x-用量段数">{段.估算token.toLocaleString()} token{段.截断 ? ' · 截断' : ''}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="x-概览段">
            <div className="x-概览段头"><span className="x-概览段题">能力</span></div>
            <div className="x-上下文能力">
              <button type="button" onClick={() => 打开工具页('客卿')}>
                <strong>智能体</strong>
                <span>专家团与工具权限</span>
              </button>
              <button type="button" onClick={() => 打开工具页('MCP')}>
                <strong>MCP</strong>
                <span>服务器、工具与连接日志</span>
              </button>
              <button type="button" onClick={() => 打开工具页('审计')}>
                <strong>工具审计</strong>
                <span>调用回放与失败定位</span>
              </button>
              <button type="button" onClick={() => 打开工具页('账本')}>
                <strong>上下文账本</strong>
                <span>每轮收据与跨运行对比</span>
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {视图 === '客卿' ? (
        <div className="x-结果客卿-新">
          <专家团面 嵌入 on打开会话={属性.on打开会话} />
        </div>
      ) : null}

      {视图 === 'MCP' ? (
        <div className="x-结果MCP-新">
          <MCP面板 on打开设置={() => 打开设置页('智能体:MCP 与沙盒')} on提示={提示一下} />
        </div>
      ) : null}

      {视图 === '审计' ? (
        <工具审计 会话id={属性.会话id} 任务={属性.任务} 初始运行id={审计运行id} 可见={可见} on交给AI={属性.on交给AI} on提示={提示一下} on打开账本={(运行id) => { if (运行id) 设账本运行id(运行id); 设视图('账本') }} />
      ) : null}

      {视图 === '账本' ? (
        <上下文账本 会话id={属性.会话id} 任务={属性.任务} 初始运行id={账本运行id} on交给AI={属性.on交给AI} on提示={提示一下} on打开审计={(运行id) => { if (运行id) 设审计运行id(运行id); 设视图('审计') }} />
      ) : null}

      {新条目 ? (
        <div className="x-结果遮罩-新" role="dialog" aria-modal="true" aria-label={新条目.目录 ? '新建文件夹' : '新建文件'}>
          <div className="x-结果小窗-新">
            <header>
              <strong>{新条目.目录 ? '新建文件夹' : '新建文件'}</strong>
              <button type="button" className="x-结果图标钮" onClick={() => 设新条目(null)} aria-label="关闭">×</button>
            </header>
            <p>
              {新条目.父 ? <>在 <code>{新条目.父}</code> 中创建。</> : <>在当前工作区创建；可以带相对路径，例如 <code>src/新文件.ts</code>。</>}
              已有同名条目不会被覆盖。
            </p>
            <input
              autoFocus
              value={新条目名}
              onChange={(事件) => 设新条目名(事件.target.value)}
              placeholder={新条目.目录 ? (新条目.父 ? '例如 components' : '例如 src/components') : (新条目.父 ? '例如 新文件.ts' : '例如 src/新文件.ts')}
              onKeyDown={(事件) => {
                if (事件.key === 'Enter') {
                  事件.preventDefault()
                  void 新建条目()
                }
                if (事件.key === 'Escape') 设新条目(null)
              }}
            />
            {新条目错 ? <div className="x-结果小窗错">{新条目错}</div> : null}
            <footer>
              <button type="button" className="x-结果小钮-新" onClick={() => 设新条目(null)}>取消</button>
              <button type="button" className="x-结果主钮" disabled={新条目中} onClick={() => void 新建条目()}>
                {新条目中 ? '创建中…' : '创建'}
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      {重命名项 ? (
        <div className="x-结果遮罩-新" role="dialog" aria-modal="true" aria-label={重命名项.节点.目录 ? '重命名文件夹' : '重命名文件'}>
          <div className="x-结果小窗-新">
            <header>
              <strong>重命名{重命名项.节点.目录 ? '文件夹' : '文件'}</strong>
              <button type="button" className="x-结果图标钮" onClick={() => 设重命名项(null)} aria-label="关闭">×</button>
            </header>
            <p>只修改当前条目的名称，不会移动它；已有同名条目不会被覆盖。</p>
            <input
              autoFocus
              value={重命名项.名}
              onChange={(事件) => 设重命名项({ ...重命名项, 名: 事件.target.value })}
              placeholder="输入新名称"
              onKeyDown={(事件) => {
                if (事件.key === 'Enter') {
                  事件.preventDefault()
                  void 执行重命名()
                }
                if (事件.key === 'Escape') 设重命名项(null)
              }}
            />
            {重命名项.错 ? <div className="x-结果小窗错">{重命名项.错}</div> : null}
            <footer>
              <button type="button" className="x-结果小钮-新" onClick={() => 设重命名项(null)}>取消</button>
              <button type="button" className="x-结果主钮" disabled={重命名项.中} onClick={() => void 执行重命名()}>
                {重命名项.中 ? '保存中…' : '保存'}
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      {删除项 ? (
        <div className="x-结果遮罩-新" role="dialog" aria-modal="true" aria-label={删除项.节点.目录 ? '删除文件夹' : '删除文件'}>
          <div className="x-结果小窗-新">
            <header>
              <strong>删除{删除项.节点.目录 ? '文件夹' : '文件'}</strong>
              <button type="button" className="x-结果图标钮" onClick={() => 设删除项(null)} aria-label="关闭">×</button>
            </header>
            <p>
              将永久删除 <code>{删除项.节点.相对路径}</code>。
              {删除项.节点.目录 ? ' 文件夹内的所有内容也会一起删除。' : ''}
              此操作不可撤销。
            </p>
            {删除项.错 ? <div className="x-结果小窗错">{删除项.错}</div> : null}
            <footer>
              <button type="button" className="x-结果小钮-新" onClick={() => 设删除项(null)}>取消</button>
              <button type="button" className="x-结果主钮" data-危="是" disabled={删除项.中} onClick={() => void 执行删除()}>
                {删除项.中 ? '删除中…' : '确认删除'}
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      {预览开 ? (
        <div className="x-结果预览层-新" role="dialog" aria-modal="true" aria-label="文件预览">
          <section className="x-结果预览窗-新" data-全屏={预览全屏 ? '是' : '否'}>
            <header>
              <div className="x-预览标题-新">
                <span className="x-预览图"><图标 名="文件" 尺寸={15} /></span>
                <strong>{预览?.名称 || (预览路径 ? 取末段(预览路径) : '产物预览')}</strong>
                {预览路径 ? <span className="x-预览路径-新" title={预览路径}>{预览路径}</span> : null}
              </div>
              <div className="x-预览头钮">
                <button type="button" className="x-结果图标钮" title={预览全屏 ? '还原' : '全屏'} onClick={() => 设预览全屏((旧) => !旧)}>
                  <图标 名={预览全屏 ? '还原' : '放大'} 尺寸={14} />
                </button>
                <button
                  type="button"
                  className="x-结果AI钮"
                  onClick={() => {
                    const 文本 = 预览纯文本(预览).slice(0, 6000)
                    交给AI([
                      `请阅读这个文件并给出审阅意见：${预览?.名称 || 取末段(预览路径)}`,
                      `路径：${预览路径}`,
                      文本 ? `内容摘录：\n${文本}` : '该文件无法直接提取文本。',
                      '请说明结构、明显问题和最小修改方案。'
                    ].join('\n\n'))
                  }}
                >
                  <图标 名="AI" 尺寸={12} />交给 AI
                </button>
                <button type="button" className="x-结果图标钮" title="关闭预览" onClick={() => 关闭预览()}>×</button>
              </div>
            </header>
            <div className="x-预览体-新">
              {载入文件 ? <div className="x-结果空-新">正在读取文件…</div> : (
                预览 && 预览.类型 === '文本' && !预览纯文本(预览).trim() ? (
                  <div className="x-预览空-新">
                    <strong>这个文件还是空的</strong>
                    <span>可以直接在终端里写入，或交给 AI 起草内容。</span>
                    <button type="button" className="x-结果小主" onClick={() => 交给AI(`请为这个空文件起草内容：${预览路径}\n工作区：${当前工作区}\n先给出一版可直接写入的完整内容，再说明结构。`)}>
                      <图标 名="AI" 尺寸={12} />交给 AI 起草
                    </button>
                  </div>
                ) : (
                <内联预览
                  头部={false}
                  数据={预览}
                  on全屏={() => 设预览全屏(true)}
                  on办公打开={() => { if (预览路径) void 桥.办公.打开窗口(预览路径).catch(() => undefined) }}
                  on系统打开={() => { if (预览路径) void 桥.系统.打开路径(预览路径).catch((错误) => 提示一下(`打开失败：${错误文本(错误)}`)) }}
                  on复制={() => 复制(预览纯文本(预览), '预览内容')}
                />
                )
              )}
            </div>
            {预览路径 ? (
              <footer className="x-预览脚-新">
                <span title={预览路径}>{预览路径}</span>
                <button type="button" onClick={() => 复制(预览纯文本(预览), '预览内容')} disabled={!预览纯文本(预览)}>复制内容</button>
                {预览 && ['Word', '表格', '幻灯片'].includes(预览.类型) ? (
                  <button type="button" onClick={() => { if (预览路径) void 桥.办公.打开窗口(预览路径).catch(() => undefined) }}>办公窗口</button>
                ) : null}
                <button type="button" onClick={() => void 桥.系统.打开路径(预览路径).catch((错误) => 提示一下(`打开失败：${错误文本(错误)}`))}>系统打开</button>
              </footer>
            ) : null}
          </section>
        </div>
      ) : null}
      {文件菜单 ? createPortal(
        <div
          className="x-工具签菜单 x-文件菜单"
          role="menu"
          aria-label={`${文件菜单.节点.名称}操作`}
          style={{ left: 文件菜单.x, top: 文件菜单.y }}
          onPointerDown={(事件) => 事件.stopPropagation()}
        >
          <div className="x-工具签菜单题" title={文件菜单.节点.相对路径 || 当前工作区}>{文件菜单.节点.名称}</div>
          <button type="button" role="menuitem" onClick={() => { 设文件菜单(null); 打开新条目(文件菜单.节点.目录 ? 文件菜单.节点.相对路径 : 取父相对(文件菜单.节点.相对路径), false) }}>
            在此新建文件
          </button>
          <button type="button" role="menuitem" onClick={() => { 设文件菜单(null); 打开新条目(文件菜单.节点.目录 ? 文件菜单.节点.相对路径 : 取父相对(文件菜单.节点.相对路径), true) }}>
            在此新建文件夹
          </button>
          {文件菜单.节点.相对路径 === '' ? (
            <>
              <span className="x-工具签菜单线" />
              <button type="button" role="menuitem" onClick={() => { 设文件菜单(null); void 刷新树(true) }}>
                刷新
              </button>
              <button type="button" role="menuitem" onClick={() => { 设文件菜单(null); void 桥.系统.打开路径(当前工作区).catch((错误) => 提示一下(`打开失败：${错误文本(错误)}`)) }}>
                在系统资源管理器中打开
              </button>
              <span className="x-工具签菜单线" />
              <button type="button" role="menuitem" onClick={() => { 设文件菜单(null); 让AI看目录() }}>
                交给 AI 读懂目录
              </button>
              <span className="x-工具签菜单线" />
              <button type="button" role="menuitem" onClick={() => { 设文件菜单(null); 复制(当前工作区, '工作区路径') }}>
                复制工作区路径
              </button>
            </>
          ) : (
            <>
              <span className="x-工具签菜单线" />
              {!文件菜单.节点.目录 && 是文本文件(文件菜单.节点.名称) ? (
                <button type="button" role="menuitem" onClick={() => { const 项 = 文件菜单; 设文件菜单(null); 打开编辑器(项.节点.相对路径) }}>
                  在编辑器中打开
                </button>
              ) : null}
              {!文件菜单.节点.目录 ? (
                <button type="button" role="menuitem" onClick={() => { const 项 = 文件菜单; 设文件菜单(null); void 打开预览页(拼路径(当前工作区, 项.节点.相对路径)) }}>
                  预览
                </button>
              ) : null}
              <button type="button" role="menuitem" onClick={() => { const 项 = 文件菜单; 设文件菜单(null); 设重命名项({ 节点: 项.节点, 名: 项.节点.名称, 错: '', 中: false }) }}>
                重命名
              </button>
              <span className="x-工具签菜单线" />
              <button type="button" role="menuitem" onClick={() => { const 项 = 文件菜单; 设文件菜单(null); 复制(项.节点.相对路径, '相对路径') }}>
                复制相对路径
              </button>
              <button type="button" role="menuitem" onClick={() => { const 项 = 文件菜单; 设文件菜单(null); 复制(拼路径(当前工作区, 项.节点.相对路径), '绝对路径') }}>
                复制绝对路径
              </button>
              {!文件菜单.节点.目录 ? (
                <button type="button" role="menuitem" onClick={() => { const 项 = 文件菜单; 设文件菜单(null); void 让AI看文件(项.节点) }}>
                  交给 AI 阅读
                </button>
              ) : null}
              <span className="x-工具签菜单线" />
              <button type="button" role="menuitem" data-危="是" onClick={() => { const 项 = 文件菜单; 设文件菜单(null); 设删除项({ 节点: 项.节点, 错: '', 中: false }) }}>
                删除
              </button>
            </>
          )}
        </div>,
        document.body
      ) : null}
      {工具签菜单 ? createPortal(
        <div
          className="x-工具签菜单"
          role="menu"
          aria-label={`${组信息[工具签菜单.键].名}页签操作`}
          style={{ left: 工具签菜单.x, top: 工具签菜单.y }}
          onPointerDown={(事件) => 事件.stopPropagation()}
        >
          <div className="x-工具签菜单题">{组信息[工具签菜单.键].名}</div>
          <button type="button" role="menuitem" onClick={() => 切换工具固定(工具签菜单.键)}>
            {固定工具.includes(工具签菜单.键) ? '取消固定' : '固定页签'}
          </button>
          <span className="x-工具签菜单线" />
          <button type="button" role="menuitem" onClick={() => 关闭工具页(工具签菜单.键)}>关闭当前</button>
          <button
            type="button"
            role="menuitem"
            disabled={打开工具.length <= 1}
            onClick={() => 关闭其他工具页(工具签菜单.键)}
          >关闭其他</button>
          <button
            type="button"
            role="menuitem"
            disabled={打开工具.indexOf(工具签菜单.键) >= 打开工具.length - 1}
            onClick={() => 关闭右侧工具页(工具签菜单.键)}
          >关闭右侧</button>
          <span className="x-工具签菜单线" />
          <button type="button" role="menuitem" data-危="是" onClick={关闭全部工具页}>关闭全部</button>
          {工作区运行时键们.includes(工具签菜单.键 as 工作区运行时键) ? (
            <>
              <span className="x-工具签菜单线" />
              <button
                type="button"
                role="menuitem"
                data-危="是"
                disabled={!运行时可停止(工具签菜单.键 as 工作区运行时键)}
                title={运行时可停止(工具签菜单.键 as 工作区运行时键) ? undefined : '当前没有运行中的进程'}
                onClick={() => void 停止工具运行时(工具签菜单.键 as 工作区运行时键)}
              >
                停止运行时
              </button>
            </>
          ) : null}
        </div>,
        document.body
      ) : null}
      </div>
    </aside>
  )
}

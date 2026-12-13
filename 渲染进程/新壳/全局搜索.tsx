/**
 * 全局搜索。
 *
 * 侧栏左上角唯一的搜索入口：把页面、设置项、会话、任务、产物、知识库、
 * 能力、定时、任务域、模型和编码文件收在一处。选中结果后由应用壳
 * 跳到对应页面、页签或具体文件。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import type { 能力页签 } from './能力面'
import type { Agents页签 } from './Agents页'
import type { 知识库页签 } from './知识库页'
import { 设置索引 } from './设置索引'
import { 错误文本 } from './反馈'
import { 忽略全局键 } from './按键范围'
import { 会话显示名 } from './壳工具'

export type 全局搜索动作 = '新建会话' | '打开设置' | '切换模型' | '打开快捷键'

export type 全局搜索目标 =
  | { 类: '页面'; 页: '对话' | 'Agent' | 'Agents' | '工作台' | '能力' | '任务域' | '编码' | '浏览器'; 词?: string }
  | { 类: 'Agents'; 页签?: Agents页签; 词?: string }
  | { 类: '工作台'; 页: '运行记录' | '定时' | '消息' | '编排' | '技能'; 词?: string }
  | { 类: '任务域'; 词?: string }
  | { 类: '能力'; 页签: 能力页签; 词?: string }
  | { 类: '知识库'; 页签?: 知识库页签; 词?: string }
  | { 类: '设置'; 页: string; 子页?: string; 词?: string; 模型id?: string }
  | { 类: '会话'; id: string }
  | { 类: '编码'; 文件: string }
  | { 类: '动作'; 动作: 全局搜索动作 }

interface 搜索结果 {
  id: string
  组: string
  标题: string
  副题: string
  标记: string
  目标: 全局搜索目标
  分: number
}

const 组顺序 = [
  '命令',
  '页面',
  '设置',
  '会话',
  '任务',
  '产物',
  '知识库',
  '能力',
  '定时',
  '任务域',
  '提醒',
  '编码'
]

const 组标记: Record<string, string> = {
  命令: '命',
  页面: '页',
  设置: '设',
  会话: '话',
  任务: '任',
  产物: '物',
  知识库: '知',
  能力: '库',
  定时: '时',
  任务域: '炼',
  提醒: '提',
  编码: '码'
}

const 快捷入口: Array<{
  标题: string
  副题: string
  标记: string
  关键词: string
  目标: 全局搜索目标
}> = [
  { 标题: '会话', 副题: '继续会话、发起新任务', 标记: '话', 关键词: '对话 聊天 会话 消息', 目标: { 类: '页面', 页: '对话' } },
  { 标题: '对话流', 副题: '设置 · 发送、风格、调度与朗读', 标记: '页', 关键词: '对话流 对话设置 对话偏好 发送 风格 温度 朗读 折叠 并发', 目标: { 类: '设置', 页: '对话流' } },
  { 标题: '运行记录', 副题: '运行历史、编排画布、定时与提醒', 标记: '运', 关键词: '阵法 运行 工作台 运行记录 编排 画布 自动化 定时 通知 消息', 目标: { 类: '工作台', 页: '运行记录' } },
  { 标题: '编排画布', 副题: '把多步任务画成可运行、可回放的编排图', 标记: '编', 关键词: '编排 画布 节点 依赖 运行 回放 版本', 目标: { 类: '工作台', 页: '编排' } },
  { 标题: '认知技能', 副题: '成功任务编译出的候选、影子与生效技能', 标记: '技', 关键词: '技能 认知 学习 候选 影子 生效 评估 编译', 目标: { 类: '工作台', 页: '技能' } },
  { 标题: '自动化', 副题: '定时任务与计划', 标记: '自', 关键词: '自动化 定时 计划', 目标: { 类: '工作台', 页: '定时' } },
  { 标题: '收件箱', 副题: '完成、失败、停止与到期提醒', 标记: '收', 关键词: '收件箱 传音 通知 完成 失败 停止 提醒 待处理', 目标: { 类: '工作台', 页: '消息' } },
  { 标题: '能力市场', 副题: '技能、Agent、插件与连接器', 标记: '市', 关键词: '内阁 内库 能力 功法 技能 客卿 Agent 专家 客卿团 团队 法宝 插件 灵脉 连接器 外接市场', 目标: { 类: '能力', 页签: '功法' } },
  { 标题: 'Agents', 副题: '角色、团队、运行与工作流', 标记: 'A', 关键词: 'Agents Agent 角色 团队 运行 工作流 专家团 客卿团 子 Agent 编排', 目标: { 类: '页面', 页: 'Agents' } },
  { 标题: '维护', 副题: '维护官、工单与这台电脑上的修复', 标记: '维', 关键词: '维护 维护官 Agent 工单 修复 日志 诊断 本机', 目标: { 类: '页面', 页: 'Agent' } },
  { 标题: 'Agent 团队', 副题: '团队、成员、预算与运行入口', 标记: '队', 关键词: 'Agent 团队 专家团 客卿团 团队 成员 预算 编排 运行', 目标: { 类: 'Agents', 页签: '团队' } },
  { 标题: 'Agent 运行', 副题: '成功、失败、中止与参与者', 标记: '跑', 关键词: 'Agent 运行 运行记录 团队运行 失败 中止 参与者 token', 目标: { 类: 'Agents', 页签: '运行' } },
  { 标题: 'Agent 工作流', 副题: '把多步 Agent 任务画成可运行的编排图', 标记: '流', 关键词: 'Agent 工作流 工作流 编排 画布 节点 依赖 版本 回放', 目标: { 类: 'Agents', 页签: '工作流' } },
  { 标题: '技能', 副题: '技能包与外接技能市场；搜索、详情与一键安装', 标记: '技', 关键词: '功法 技能 方法 市场 安装 导入 AI 创造', 目标: { 类: '能力', 页签: '功法' } },
  { 标题: 'Agent 角色', 副题: 'Agent 角色与团队；市场、安装与提示词', 标记: '角', 关键词: '客卿 Agent 角色 专家 个性 提示词 市场 安装 团队', 目标: { 类: 'Agents', 页签: '角色' } },
  { 标题: '法宝', 副题: 'MCP 工具与插件市场；搜索、详情与一键安装', 标记: '宝', 关键词: '法宝 插件 MCP 工具 市场 安装 配置', 目标: { 类: '能力', 页签: '法宝' } },
  { 标题: '连接器', 副题: '内置 MCP 工具市场与自建数据连接', 标记: '连', 关键词: '灵脉 连接器 连接 MCP 邮件 RSS 网盘 HTTP 飞书 Slack', 目标: { 类: '能力', 页签: '连接器' } },
  { 标题: '任务', 副题: '任务广场、可领任务与情报采集', 标记: '任', 关键词: '任务 任务域 悬赏 修为 境界 派单 验收 修行 情报', 目标: { 类: '任务域' } },
  { 标题: '知识库', 副题: '本地文档、任务产物与待办', 标记: '库', 关键词: '知识库 知识 本地 文档 资料 产物 待办 语义 向量 嵌入 索引 召回', 目标: { 类: '知识库', 页签: '文档' } },
  { 标题: '编码', 副题: '文件树、编辑、Git 与代码检索', 标记: '码', 关键词: '编码 代码 文件 git', 目标: { 类: '页面', 页: '编码' } },
  { 标题: '浏览器', 副题: '内置网页与独立会话', 标记: '览', 关键词: '浏览器 网页 网址', 目标: { 类: '页面', 页: '浏览器' } },
  { 标题: '设置', 副题: '全局偏好、模型、运行环境与数据', 标记: '设', 关键词: '设置 偏好 模型 环境 数据', 目标: { 类: '设置', 页: '通用' } }
]

const 命令入口: Array<{
  标题: string
  副题: string
  标记: string
  关键词: string
  动作: 全局搜索动作
}> = [
  { 标题: '新建会话', 副题: '开一个空白对话，继承上次目录与模型', 标记: '新', 关键词: '新建 新会话 新建对话 new chat', 动作: '新建会话' },
  { 标题: '切换模型', 副题: '打开模型页，切换当前使用的模型', 标记: '模', 关键词: '切换 模型 换模型 服务商', 动作: '切换模型' },
  { 标题: '打开设置', 副题: '打开设置的通用页', 标记: '设', 关键词: '设置 偏好 settings', 动作: '打开设置' },
  { 标题: '查看快捷键', 副题: '系统热键与窗口内快捷键说明', 标记: '键', 关键词: '快捷键 热键 键盘 help', 动作: '打开快捷键' }
]

/** 已并入「设置 → 对话流」，条目统一在 设置索引 中维护 */

const 最近键 = 'x-全局搜索-最近'

function 取最近(): string[] {
  try {
    const 值 = JSON.parse(window.localStorage.getItem(最近键) || '[]')
    return Array.isArray(值) ? 值.filter((项) => typeof 项 === 'string').slice(0, 5) : []
  } catch {
    return []
  }
}

function 存最近(词: string) {
  const 新 = [词, ...取最近().filter((项) => 项 !== 词)].slice(0, 5)
  try {
    window.localStorage.setItem(最近键, JSON.stringify(新))
  } catch {
    // 本地存储不可用时只影响历史，不影响搜索
  }
}

function 文件名(路径: string): string {
  return 路径.replace(/\\/g, '/').split('/').filter(Boolean).pop() || 路径
}

function 匹配分(文本: string, 查询: string): number {
  const 文 = 文本.toLocaleLowerCase('zh-CN')
  const 词 = 查询.toLocaleLowerCase('zh-CN').trim()
  if (!词) return 0
  const 片 = 词.split(/\s+/).filter(Boolean)
  if (!片.every((项) => 文.includes(项))) return -1
  const 首 = 片[0]
  if (文 === 词) return 120
  if (文.startsWith(词)) return 100
  const 位 = 文.indexOf(词)
  if (位 >= 0) return 90 - Math.min(30, 位)
  const 首片位 = 文.indexOf(首)
  return 60 - Math.min(30, Math.max(0, 首片位))
}

function 高亮(文本: string, 查询: string): ReactNode {
  const 词 = 查询.trim()
  if (!词) return 文本
  const 片 = Array.from(new Set(词.split(/\s+/).filter(Boolean))).sort((甲, 乙) => 乙.length - 甲.length)
  if (!片.length) return 文本
  const 转义 = (值: string) => 值.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const 正则 = new RegExp(`(${片.map(转义).join('|')})`, 'gi')
  const 段们 = 文本.split(正则)
  const 小片 = 片.map((项) => 项.toLocaleLowerCase('zh-CN'))
  return 段们.map((段, 序) => {
    const 是命中 = 小片.some((项) => 段.toLocaleLowerCase('zh-CN').includes(项))
    return 是命中 ? <mark key={`${序}_${段}`}>{段}</mark> : <span key={`${序}_${段}`}>{段}</span>
  })
}

function 排名(项: 搜索结果): number {
  return 项.分
}

export function 全局搜索(属性: { on打开: (目标: 全局搜索目标) => void; 紧凑?: boolean; on展开?: () => void; on开变化?: (开: boolean) => void }) {
  const [查询, 设查询] = useState('')
  const [结果, 设结果] = useState<搜索结果[]>([])
  const [打开, 设打开] = useState(false)
  const [搜索中, 设搜索中] = useState(false)
  const [选中, 设选中] = useState(0)
  const [展开组, 设展开组] = useState<Set<string>>(() => new Set())
  const [全量组, 设全量组] = useState<Set<string>>(() => new Set())
  const [最近, 设最近] = useState<string[]>(() => 取最近())
  const [错误, 设错误] = useState('')
  const 输入 = useRef<HTMLInputElement | null>(null)
  const 容器 = useRef<HTMLDivElement | null>(null)
  const 请求号 = useRef(0)
  const 开前焦点 = useRef<HTMLElement | null>(null)
  const 不归还焦点 = useRef(false)

  useEffect(() => {
    属性.on开变化?.(打开)
  }, [打开, 属性.on开变化])

  /** 关闭搜索后把键盘焦点还给打开它的按钮，避免焦点掉到 body。 */
  useEffect(() => {
    if (打开) {
      if (!开前焦点.current) {
        const 焦点 = document.activeElement
        if (焦点 instanceof HTMLElement) 开前焦点.current = 焦点
      }
      return
    }
    const 目标 = 开前焦点.current
    开前焦点.current = null
    if (!目标 || 不归还焦点.current) {
      不归还焦点.current = false
      return
    }
    const 帧 = window.requestAnimationFrame(() => {
      if (目标.isConnected) 目标.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(帧)
  }, [打开])

  const 平铺 = useMemo(() => [...结果].sort((甲, 乙) => 排名(乙) - 排名(甲)), [结果])
  const 分组 = useMemo(() => {
    const 表 = new Map<string, 搜索结果[]>()
    for (const 项 of 平铺) {
      if (!表.has(项.组)) 表.set(项.组, [])
      表.get(项.组)!.push(项)
    }
    return 组顺序
      .filter((组) => 表.has(组))
      .map((组) => ({ 组, 项们: 表.get(组)! }))
  }, [平铺])

  useEffect(() => {
    const 键盘 = (事件: KeyboardEvent) => {
      // 确认框/浮层打开时，Esc 与 Ctrl+K 交给上层处理，全局搜索不抢键
      if (忽略全局键(事件)) return
      if ((事件.ctrlKey || 事件.metaKey) && 事件.key.toLocaleLowerCase() === 'k') {
        事件.preventDefault()
        属性.on展开?.()
        设打开(true)
        window.setTimeout(() => {
          输入.current?.focus()
          输入.current?.select()
        }, 0)
        return
      }
      if (事件.key === 'Escape' && 打开) {
        设打开(false)
        输入.current?.blur()
      }
    }
    window.addEventListener('keydown', 键盘)
    return () => window.removeEventListener('keydown', 键盘)
  }, [打开])

  useEffect(() => {
    const 点外 = (事件: Event) => {
      if (!容器.current?.contains(事件.target as Node)) 设打开(false)
    }
    // pointerdown 覆盖鼠标/触控/笔；mousedown 兜底个别环境只派发鼠标事件
    document.addEventListener('pointerdown', 点外, true)
    document.addEventListener('mousedown', 点外, true)
    return () => {
      document.removeEventListener('pointerdown', 点外, true)
      document.removeEventListener('mousedown', 点外, true)
    }
  }, [])

  useEffect(() => {
    const 词 = 查询.trim()
    if (!词) {
      设结果([])
      设搜索中(false)
      设错误('')
      设选中(0)
      return
    }
    const 定时 = window.setTimeout(() => {
      void 搜索全站(词)
    }, 240)
    设搜索中(true)
    return () => window.clearTimeout(定时)
  }, [查询])

  useEffect(() => {
    if (选中 < 0) 设选中(0)
    if (选中 >= 平铺.length) 设选中(Math.max(0, 平铺.length - 1))
  }, [平铺.length, 选中])

  useEffect(() => {
    const 节点 = 容器.current?.querySelector<HTMLElement>(`[data-搜索序="${选中}"]`)
    节点?.scrollIntoView({ block: 'nearest' })
  }, [选中])

  async function 搜索全站(词: string) {
    const 序 = ++请求号.current
    设错误('')
    try {
      const [
        会话们,
        任务们,
        产物们,
        知识文档,
        知识片段,
        技能们,
        连接器们,
        个性们,
        团队们,
        定时概览,
        任务域们,
        提醒们,
        模型概览,
        编码命中
      ] = await Promise.all([
        // 有关键词时走后端搜索：标题 + 正文（>=3 字触发 FTS），比只过滤标题更容易找到旧对话
        词 ? 桥.会话.搜索(词).catch(() => []) : 桥.会话.列表().catch(() => []),
        桥.任务.列表(300).catch(() => []),
        桥.任务.产物总览(200).catch(() => []),
        桥.知识库.列表().catch(() => []),
        桥.知识库.检索(词, 12).catch(() => []),
        桥.技能.列表().catch(() => []),
        桥.连接器.列表().catch(() => []),
        桥.专家个性.列表().catch(() => []),
        桥.专家团.列表().catch(() => []),
        桥.定时.概览().catch(() => null),
        桥.任务域.列表().catch(() => []),
        桥.提醒.列表().catch(() => []),
        桥.模型中枢.概览().catch(() => null),
        桥.编码.搜索(词, '', 24).catch(() => [])
      ])
      if (序 !== 请求号.current) return

      const 收集: 搜索结果[] = []
      const 加 = (项: Omit<搜索结果, '分'>, 文本: string) => {
        const 分 = 匹配分(文本, 词)
        if (分 >= 0) 收集.push({ ...项, 分 })
      }

      for (const 项 of 命令入口) {
        加(
          { id: `命_${项.动作}`, 组: '命令', 标题: 项.标题, 副题: 项.副题, 标记: 项.标记, 目标: { 类: '动作', 动作: 项.动作 } },
          `${项.标题} ${项.副题} ${项.关键词}`
        )
      }

      for (const 项 of 快捷入口) {
        加({ id: `页_${项.标题}`, 组: '页面', 标题: 项.标题, 副题: 项.副题, 标记: 项.标记, 目标: 项.目标 }, `${项.标题} ${项.副题} ${项.关键词}`)
      }

      for (const 项 of 设置索引) {
        加(
          {
            id: `设_${项.页}_${项.名}`,
            组: '设置',
            标题: 项.名,
            副题: `设置 · ${项.页}${项.子页 ? ` / ${项.子页}` : ''}`,
            标记: 组标记.设置,
            目标: { 类: '设置', 页: 项.页, 子页: 项.子页, 词: 项.名 }
          },
          `${项.名} ${项.页} ${项.关键词}`
        )
      }

      for (const 项 of 会话们) {
        const 显示标题 = 会话显示名(项.title) || '未命名会话'
        加(
          {
            id: `话_${项.id}`,
            组: '会话',
            标题: 显示标题,
            副题: 项.preview || '还没有消息',
            标记: 组标记.会话,
            目标: { 类: '会话', id: 项.id }
          },
          `${项.title} ${显示标题} ${项.preview} ${项.tags || ''}`
        )
      }

      for (const 项 of 任务们) {
        加(
          {
            id: `任_${项.id}`,
            组: '任务',
            标题: 项.conversationTitle || 项.goal || '未命名任务',
            副题: `${项.status} · ${项.goal || 项.summary || '没有任务说明'}`,
            标记: 组标记.任务,
            目标: 项.conversationId ? { 类: '会话', id: 项.conversationId } : { 类: '工作台', 页: '运行记录' }
          },
          `${项.conversationTitle} ${项.goal} ${项.summary} ${项.status} ${项.model}`
        )
      }

      for (const 项 of 产物们) {
        加(
          {
            id: `物_${项.id}`,
            组: '产物',
            标题: 文件名(项.path),
            副题: `${项.conversationTitle || '未命名任务'} · ${项.status || '已生成'}`,
            标记: 组标记.产物,
            目标: { 类: '知识库', 页签: '产物', 词: 文件名(项.path) }
          },
          `${项.goal} ${项.conversationTitle} ${项.path} ${项.kind} ${项.status}`
        )
      }

      const 已有知识 = new Set<string>()
      for (const 项 of 知识文档) {
        已有知识.add(项.title)
        加(
          {
            id: `知_${项.collection}_${项.title}`,
            组: '知识库',
            标题: 项.title,
            副题: `${项.collection || '默认'} · ${项.source || '本机知识'} · ${项.字数} 字`,
            标记: 组标记.知识库,
            目标: { 类: '知识库', 页签: '文档', 词: 项.title }
          },
          `${项.title} ${项.collection} ${项.source}`
        )
      }
      for (const 项 of 知识片段) {
        if (已有知识.has(项.title)) continue
        加(
          {
            id: `知片_${项.id}_${项.title}`,
            组: '知识库',
            标题: 项.title,
            副题: 项.content.slice(0, 90),
            标记: 组标记.知识库,
            目标: { 类: '知识库', 页签: '文档', 词: 项.title }
          },
          `${项.title} ${项.content} ${项.source}`
        )
      }

      for (const 项 of 技能们) {
        加(
          {
            id: `技_${项.file}`,
            组: '内阁',
            标题: 项.name,
            副题: `功法 · ${项.description || '没有说明'}${项.enabled ? ' · 已启用' : ''}`,
            标记: 组标记.能力,
            目标: { 类: '能力', 页签: '功法', 词: 项.name }
          },
          `${项.name} ${项.description} ${项.tags} 功法 技能`
        )
      }
      for (const 项 of 连接器们) {
        加(
          {
            id: `连_${项.id}`,
            组: '内阁',
            标题: 项.名称,
            副题: `灵脉 · ${项.类型} · ${项.启用 ? '已启用' : '未启用'}`,
            标记: 组标记.能力,
            目标: { 类: '能力', 页签: '连接器', 词: 项.名称 }
          },
          `${项.名称} ${项.类型} ${项.地址} ${项.用户名 || ''} 连接器`
        )
      }
      for (const 项 of 个性们) {
        加(
          {
            id: `性_${项.id}`,
            组: '内阁',
            标题: 项.名称,
            副题: `Agent 角色 · ${项.描述 || 项.标签 || '没有描述'}`,
            标记: 组标记.能力,
            目标: { 类: 'Agents', 页签: '角色', 词: 项.名称 }
          },
          `${项.名称} ${项.描述} ${项.标签} ${项.类型} Agent 角色 客卿 专家个性`
        )
      }
      for (const 项 of 团队们) {
        加(
          {
            id: `团_${项.id}`,
            组: '内阁',
            标题: 项.名称,
            副题: `Agent 团队 · ${项.描述 || '没有描述'}`,
            标记: 组标记.能力,
            目标: { 类: 'Agents', 页签: '团队' }
          },
          `${项.名称} ${项.描述} Agent 团队 客卿团 专家团`
        )
      }

      for (const 项 of 定时概览?.列表 || []) {
        加(
          {
            id: `时_${项.id}`,
            组: '定时',
            标题: 项.标题,
            副题: `定时 · ${项.重复} ${项.时间 || ''} · ${项.启用 ? '已启用' : '未启用'}`,
            标记: 组标记.定时,
            目标: { 类: '工作台', 页: '定时', 词: 项.标题 }
          },
          `${项.标题} ${项.提示词} ${项.重复} 定时`
        )
      }
      for (const 项 of 任务域们) {
        加(
          {
            id: `炼_${项.id}`,
            组: '任务域',
            标题: 项.标题,
            副题: `${项.方向} · ${项.难度} · ${项.状态}`,
            标记: 组标记.任务域,
            目标: { 类: '任务域', 词: 项.标题 }
          },
          `${项.标题} ${项.说明} ${项.提示词} ${项.方向} ${项.标签.join(' ')} 任务域`
        )
      }
      for (const 项 of 提醒们) {
        加(
          {
            id: `提_${项.id}`,
            组: '提醒',
            标题: 项.title,
            副题: `${项.note || '待办提醒'}${项.done ? ' · 已完成' : ''}`,
            标记: 组标记.提醒,
            目标: { 类: '工作台', 页: '消息', 词: 项.title }
          },
          `${项.title} ${项.note} 提醒 待办`
        )
      }
      for (const 项 of 模型概览?.模型列表 || []) {
        加(
          {
            id: `模_${项.id}`,
            组: '设置',
            标题: 项.名称 || 项.模型标识 || '未命名模型',
            副题: `模型 · ${项.供应商名称 || (项.来源 === '本地' ? '本地' : '自定义')} · ${项.启用 ? '已启用' : '未启用'}`,
            标记: '模',
            目标: { 类: '设置', 页: '模型', 模型id: 项.id }
          },
          `${项.名称} ${项.模型标识} ${项.供应商名称} 模型`
        )
      }

      for (const 项 of 编码命中) {
        加(
          {
            id: `码_${项.相对路径}_${项.行号}_${项.内容.slice(0, 12)}`,
            组: '编码',
            标题: `${项.相对路径}:${项.行号}`,
            副题: 项.内容.trim().slice(0, 110),
            标记: 组标记.编码,
            目标: { 类: '编码', 文件: 项.相对路径 }
          },
          `${项.相对路径}:${项.行号} ${项.内容}`
        )
      }

      if (序 !== 请求号.current) return
      设结果(收集)
      设选中(0)
    } catch (错误值) {
      if (序 === 请求号.current) 设错误(错误文本(错误值))
    } finally {
      if (序 === 请求号.current) 设搜索中(false)
    }
  }

  function 执行目标(目标: 全局搜索目标, 词?: string) {
    if (词?.trim()) {
      存最近(词.trim())
      设最近(取最近())
    }
    不归还焦点.current = true
    设打开(false)
    属性.on打开(目标)
  }

  function 选当前() {
    const 项 = 平铺[选中]
    if (项) 执行目标(项.目标, 查询)
  }

  const 总条数 = 平铺.length

  return (
    <div
      className="x-全局搜索壳"
      ref={容器}
      onMouseDown={(事件) => {
        // 点结果/分组按钮时保持输入焦点，否则输入框 onBlur 会抢在 click 前把面板关掉。
        const 目标 = 事件.target as HTMLElement | null
        if (目标?.closest('button')) 事件.preventDefault()
      }}
    >
      <div
        className="x-全局搜索"
        data-开={打开 ? '是' : '否'}
        data-紧凑={属性.紧凑 ? '是' : '否'}
        onClick={() => {
          属性.on展开?.()
          设打开(true)
          设最近(取最近())
        }}
      >
        {属性.紧凑 ? (
          <button
            type="button"
            className="x-全局搜索图"
            aria-label="展开并搜索"
            title="搜索全部（Ctrl+K）"
            onClick={() => {
              属性.on展开?.()
              设打开(true)
              设最近(取最近())
              window.setTimeout(() => {
                输入.current?.focus()
                输入.current?.select()
              }, 0)
            }}
          >⌕</button>
        ) : null}
        <input
          ref={输入}
          value={查询}
          placeholder="搜索全部"
          title="搜索整个软件"
          aria-label="全局搜索"
          role="combobox"
          aria-expanded={打开}
          aria-controls="x-全局搜索结果"
          aria-autocomplete="list"
          onFocus={() => {
            属性.on展开?.()
            设打开(true)
            设最近(取最近())
          }}
          onChange={(事件) => {
            设查询(事件.target.value)
            设打开(true)
          }}
          onKeyDown={(事件) => {
            if (事件.key === 'Escape') {
              事件.preventDefault()
              设打开(false)
              输入.current?.blur()
              return
            }
            if (!打开) 设打开(true)
            if (事件.key === 'ArrowDown') {
              事件.preventDefault()
              if (平铺.length) {
                const 下 = Math.min(平铺.length - 1, 选中 + 1)
                设选中(下)
                const 项 = 平铺[下]
                if (项) 设展开组((旧) => (旧.has(项.组) ? 旧 : new Set(旧).add(项.组)))
              }
            } else if (事件.key === 'ArrowUp') {
              事件.preventDefault()
              const 上 = Math.max(0, 选中 - 1)
              设选中(上)
              const 项 = 平铺[上]
              if (项) 设展开组((旧) => (旧.has(项.组) ? 旧 : new Set(旧).add(项.组)))
            } else if (事件.key === 'Enter') {
              事件.preventDefault()
              选当前()
            }
          }}
        />
        {查询 ? (
          <button
            type="button"
            className="x-全局搜索清"
            aria-label="清空搜索"
            onMouseDown={(事件) => 事件.preventDefault()}
            onClick={() => {
              设查询('')
              设结果([])
              输入.current?.focus()
            }}
          >
            ✕
          </button>
        ) : null}
      </div>

      {打开 ? (
        <div className="x-全局搜索面板" id="x-全局搜索结果" role="listbox" aria-label="全局搜索结果">
          <div className="x-全局搜索头">
            <span>{查询.trim() ? (搜索中 ? '正在检索整个软件…' : `找到 ${总条数} 项`) : '搜索入口'}</span>
            <span>{查询.trim() ? '↑↓ 选择 · Enter 打开 · Esc 关闭' : '输入关键词，搜索整个软件'}</span>
          </div>

          {错误 ? <div className="x-全局搜索错">{错误}</div> : null}

          {!查询.trim() ? (
            <div className="x-全局搜索初始">
              <div className="x-全局搜索段题">快速进入</div>
              <div className="x-全局搜索快捷">
                {快捷入口.map((项) => (
                  <button
                    key={项.标题}
                    type="button"
                    className="x-全局搜索快捷项"
                    onClick={() => 执行目标(项.目标, 查询)}
                  >
                    <span className="x-全局搜索标">{项.标记}</span>
                    <span>
                      <b>{项.标题}</b>
                      <small>{项.副题}</small>
                    </span>
                  </button>
                ))}
              </div>
              {最近.length ? (
                <>
                  <div className="x-全局搜索段题">最近搜索</div>
                  <div className="x-全局搜索最近">
                    {最近.map((词) => (
                      <button
                        key={词}
                        type="button"
                        onClick={() => {
                          设查询(词)
                          window.setTimeout(() => 输入.current?.focus(), 0)
                        }}
                      >
                        {词}
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
              <div className="x-全局搜索提示">
                可搜索：页面、设置项、会话、任务、任务产物、知识库、客卿、功法、法宝、灵脉、定时、悬赏修行、提醒与编码文件。
              </div>
            </div>
          ) : 搜索中 && !总条数 ? (
            <div className="x-全局搜索空">
              <span className="x-全局搜索脉冲" aria-hidden="true" />
              <span>正在扫描本机会话、任务、知识库、能力与设置…</span>
            </div>
          ) : 总条数 === 0 ? (
            <div className="x-全局搜索空">
              <strong>没有找到「{查询.trim()}」</strong>
              <span>可以换个说法，或搜索页面名、设置项、任务标题、知识标题、能力名称。</span>
            </div>
          ) : (
            <div className="x-全局搜索组列">
              {分组.map(({ 组, 项们 }) => {
                const 已展开 = 展开组.has(组)
                const 全量 = 全量组.has(组)
                const 显示项们 = 全量 ? 项们 : 项们.slice(0, 5)
                return (
                  <section key={组} className="x-全局搜索组" data-展开={已展开 ? '是' : '否'}>
                    <button
                      type="button"
                      className="x-全局搜索组头"
                      aria-expanded={已展开}
                      onClick={() => {
                        设展开组((旧) => {
                          const 新 = new Set(旧)
                          if (新.has(组)) 新.delete(组)
                          else 新.add(组)
                          return 新
                        })
                      }}
                    >
                      <span className="x-搜索组折叠" aria-hidden="true">{已展开 ? '▾' : '▸'}</span>
                      <span className="x-搜索组标记" data-组={组}>{组标记[组] || '·'}</span>
                      <span className="x-搜索组名">{组}</span>
                      <span className="x-搜索组数">{项们.length}</span>
                    </button>
                    {已展开 ? (
                      <div className="x-全局搜索组项">
                        {显示项们.map((项) => {
                          const 序 = 平铺.indexOf(项)
                          return (
                            <button
                              key={项.id}
                              type="button"
                              data-搜索序={序}
                              data-选={序 === 选中 ? '是' : '否'}
                              className="x-全局搜索行"
                              role="option"
                              aria-selected={序 === 选中}
                              onMouseEnter={() => 设选中(序)}
                              onClick={() => 执行目标(项.目标, 查询)}
                            >
                              <span className="x-全局搜索标" data-组={项.组}>{项.标记}</span>
                              <span className="x-全局搜索文">
                                <b>{高亮(项.标题, 查询)}</b>
                                <small>{高亮(项.副题, 查询)}</small>
                              </span>
                              <span className="x-全局搜索去" aria-hidden="true">
                                <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M4 2.5 7.5 6 4 9.5" />
                                </svg>
                              </span>
                            </button>
                          )
                        })}
                        {!全量 && 项们.length > 5 ? (
                          <button
                            type="button"
                            className="x-搜索更多"
                            onClick={() => 设全量组((旧) => new Set(旧).add(组))}
                          >
                            查看全部 {项们.length} 条
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </section>
                )
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}

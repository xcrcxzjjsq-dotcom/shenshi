/**
 * 全局搜索。
 *
 * 侧栏左上角唯一的搜索入口：把页面、设置项、会话、任务、产物、知识、
 * 记忆、能力、定时、炼神、模型和编码文件收在一处。选中结果后由应用壳
 * 跳到对应页面、页签或具体文件。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import type { 能力页签 } from './能力面'
import type { 知识页签 } from './资源页'
import { 设置索引 } from './设置窗口'
import { 错误文本 } from './反馈'

export type 全局搜索目标 =
  | { 类: '页面'; 页: '对话' | '工作台' | '专家团' | '能力' | '知识' | '编码' | '浏览器'; 词?: string }
  | { 类: '工作台'; 页: '运行记录' | '定时' | '炼神' | '消息'; 词?: string }
  | { 类: '能力'; 页签: 能力页签; 词?: string }
  | { 类: '知识'; 页签: 知识页签; 词?: string }
  | { 类: '设置'; 页: string; 词?: string; 模型id?: string }
  | { 类: '会话'; id: string }
  | { 类: '编码'; 文件: string }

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
  '页面',
  '设置',
  '会话',
  '任务',
  '产物',
  '知识',
  '记忆',
  '能力',
  '定时',
  '炼神',
  '提醒',
  '进化',
  '编码'
]

const 组标记: Record<string, string> = {
  页面: '页',
  设置: '设',
  会话: '话',
  任务: '任',
  产物: '物',
  知识: '知',
  记忆: '忆',
  能力: '能',
  定时: '时',
  炼神: '炼',
  提醒: '提',
  进化: '进',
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
  { 标题: '运行', 副题: '运行记录、自动化与通知', 标记: '任', 关键词: '任务 运行记录 自动化 定时 炼神 通知 消息', 目标: { 类: '工作台', 页: '运行记录' } },
  { 标题: '自动化', 副题: '定时与炼神任务', 标记: '自', 关键词: '自动化 定时 炼神 计划', 目标: { 类: '工作台', 页: '定时' } },
  { 标题: '通知', 副题: '完成、失败、停止与到期提醒', 标记: '通', 关键词: '通知 完成 失败 停止 提醒 待处理', 目标: { 类: '工作台', 页: '消息' } },
  { 标题: '能力', 副题: '专家个性、技能与连接器；专家团单独管理', 标记: '能', 关键词: '能力 专家 技能 连接器 插件', 目标: { 类: '能力', 页签: '专家个性' } },
  { 标题: '专家团', 副题: '团长、成员、预算与运行记录', 标记: '团', 关键词: '专家团 团队 团长 成员 预算', 目标: { 类: '页面', 页: '专家团' } },
  { 标题: '知识', 副题: '产物、知识库、记忆、进化与待办', 标记: '知', 关键词: '知识 产物 资料 记忆 进化 待办', 目标: { 类: '知识', 页签: '产物' } },
  { 标题: '编码', 副题: '文件树、编辑、Git 与代码检索', 标记: '码', 关键词: '编码 代码 文件 git', 目标: { 类: '页面', 页: '编码' } },
  { 标题: '浏览器', 副题: '内置网页与独立会话', 标记: '览', 关键词: '浏览器 网页 网址', 目标: { 类: '页面', 页: '浏览器' } },
  { 标题: '设置', 副题: '全局偏好、模型、运行环境与数据', 标记: '设', 关键词: '设置 偏好 模型 环境 数据', 目标: { 类: '设置', 页: '通用' } }
]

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

export function 全局搜索(属性: { on打开: (目标: 全局搜索目标) => void }) {
  const [查询, 设查询] = useState('')
  const [结果, 设结果] = useState<搜索结果[]>([])
  const [打开, 设打开] = useState(false)
  const [搜索中, 设搜索中] = useState(false)
  const [选中, 设选中] = useState(0)
  const [最近, 设最近] = useState<string[]>(() => 取最近())
  const [错误, 设错误] = useState('')
  const 输入 = useRef<HTMLInputElement | null>(null)
  const 容器 = useRef<HTMLDivElement | null>(null)
  const 请求号 = useRef(0)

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
      if ((事件.ctrlKey || 事件.metaKey) && 事件.key.toLocaleLowerCase() === 'k') {
        事件.preventDefault()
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
    const 点外 = (事件: PointerEvent) => {
      if (!容器.current?.contains(事件.target as Node)) 设打开(false)
    }
    document.addEventListener('pointerdown', 点外, true)
    return () => document.removeEventListener('pointerdown', 点外, true)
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
        记忆们,
        技能们,
        连接器们,
        个性们,
        团队们,
        定时概览,
        炼神们,
        提醒们,
        进化们,
        模型概览,
        编码命中
      ] = await Promise.all([
        桥.会话.列表().catch(() => []),
        桥.任务.列表(300).catch(() => []),
        桥.任务.产物总览(200).catch(() => []),
        桥.知识库.列表().catch(() => []),
        桥.知识库.检索(词, 12).catch(() => []),
        桥.记忆.列表().catch(() => []),
        桥.技能.列表().catch(() => []),
        桥.连接器.列表().catch(() => []),
        桥.专家个性.列表().catch(() => []),
        桥.专家团.列表().catch(() => []),
        桥.定时.概览().catch(() => null),
        桥.炼神.列表().catch(() => []),
        桥.提醒.列表().catch(() => []),
        桥.进化.列表().catch(() => []),
        桥.模型库.概览().catch(() => null),
        桥.编码.搜索(词, '', 24).catch(() => [])
      ])
      if (序 !== 请求号.current) return

      const 收集: 搜索结果[] = []
      const 加 = (项: Omit<搜索结果, '分'>, 文本: string) => {
        const 分 = 匹配分(文本, 词)
        if (分 >= 0) 收集.push({ ...项, 分 })
      }

      for (const 项 of 快捷入口) {
        加({ id: `页_${项.标题}`, 组: '页面', 标题: 项.标题, 副题: 项.副题, 标记: 项.标记, 目标: 项.目标 }, `${项.标题} ${项.副题} ${项.关键词}`)
      }

      for (const 项 of 设置索引) {
        加(
          {
            id: `设_${项.页}_${项.子 || ''}_${项.名}`,
            组: '设置',
            标题: 项.名,
            副题: `${项.页}${项.子 ? ` · ${项.子}` : ''}`,
            标记: 组标记.设置,
            目标: { 类: '设置', 页: `${项.页}${项.子 ? `:${项.子}` : ''}`, 词: 项.名 }
          },
          `${项.名} ${项.页} ${项.子 || ''} ${项.关键词}`
        )
      }

      for (const 项 of 会话们) {
        加(
          {
            id: `话_${项.id}`,
            组: '会话',
            标题: 项.title || '未命名会话',
            副题: 项.preview || '还没有消息',
            标记: 组标记.会话,
            目标: { 类: '会话', id: 项.id }
          },
          `${项.title} ${项.preview} ${项.tags || ''}`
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
            目标: { 类: '知识', 页签: '产物', 词: 文件名(项.path) }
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
            组: '知识',
            标题: 项.title,
            副题: `${项.collection || '默认'} · ${项.source || '本机知识'} · ${项.字数} 字`,
            标记: 组标记.知识,
            目标: { 类: '知识', 页签: '知识库', 词: 项.title }
          },
          `${项.title} ${项.collection} ${项.source}`
        )
      }
      for (const 项 of 知识片段) {
        if (已有知识.has(项.title)) continue
        加(
          {
            id: `知片_${项.id}_${项.title}`,
            组: '知识',
            标题: 项.title,
            副题: 项.content.slice(0, 90),
            标记: 组标记.知识,
            目标: { 类: '知识', 页签: '知识库', 词: 项.title }
          },
          `${项.title} ${项.content} ${项.source}`
        )
      }

      for (const 项 of 记忆们) {
        加(
          {
            id: `忆_${项.id}`,
            组: '记忆',
            标题: 项.category || '长期记忆',
            副题: 项.content.slice(0, 100),
            标记: 组标记.记忆,
            目标: { 类: '知识', 页签: '记忆', 词: 项.content.slice(0, 40) }
          },
          `${项.category} ${项.content} ${项.tags || ''}`
        )
      }

      for (const 项 of 技能们) {
        加(
          {
            id: `技_${项.file}`,
            组: '能力',
            标题: 项.name,
            副题: `技能 · ${项.description || '没有说明'}${项.enabled ? ' · 已启用' : ''}`,
            标记: 组标记.能力,
            目标: { 类: '能力', 页签: '技能', 词: 项.name }
          },
          `${项.name} ${项.description} ${项.tags} 技能`
        )
      }
      for (const 项 of 连接器们) {
        加(
          {
            id: `连_${项.id}`,
            组: '能力',
            标题: 项.名称,
            副题: `连接器 · ${项.类型} · ${项.启用 ? '已启用' : '未启用'}`,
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
            组: '能力',
            标题: 项.名称,
            副题: `专家个性 · ${项.描述 || 项.标签 || '没有描述'}`,
            标记: 组标记.能力,
            目标: { 类: '能力', 页签: '专家个性', 词: 项.名称 }
          },
          `${项.名称} ${项.描述} ${项.标签} ${项.类型} 专家个性`
        )
      }
      for (const 项 of 团队们) {
        加(
          {
            id: `团_${项.id}`,
            组: '能力',
            标题: 项.名称,
            副题: `专家团 · ${项.描述 || '没有描述'}`,
            标记: 组标记.能力,
            目标: { 类: '页面', 页: '专家团', 词: 项.名称 }
          },
          `${项.名称} ${项.描述} 专家团`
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
      for (const 项 of 炼神们) {
        加(
          {
            id: `炼_${项.id}`,
            组: '炼神',
            标题: 项.标题,
            副题: `${项.方向} · ${项.难度} · ${项.状态}`,
            标记: 组标记.炼神,
            目标: { 类: '工作台', 页: '炼神', 词: 项.标题 }
          },
          `${项.标题} ${项.说明} ${项.提示词} ${项.方向} ${项.标签.join(' ')} 炼神`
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
      for (const 项 of 进化们) {
        加(
          {
            id: `进_${项.id}`,
            组: '进化',
            标题: 项.title,
            副题: `${项.type} · ${项.content.slice(0, 80)}`,
            标记: 组标记.进化,
            目标: { 类: '知识', 页签: '进化', 词: 项.title }
          },
          `${项.title} ${项.content} ${项.type} 进化 复盘`
        )
      }

      for (const 项 of 模型概览?.模型列表 || []) {
        加(
          {
            id: `模_${项.id}`,
            组: '设置',
            标题: 项.名称 || 项.model || '未命名模型',
            副题: `模型 · ${项.服务商 || '自定义'} · ${项.启用 ? '已启用' : '未启用'}`,
            标记: '模',
            目标: { 类: '设置', 页: '模型', 模型id: 项.id }
          },
          `${项.名称} ${项.model} ${项.服务商} 模型`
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
    设打开(false)
    属性.on打开(目标)
  }

  function 选当前() {
    const 项 = 平铺[选中]
    if (项) 执行目标(项.目标, 查询)
  }

  const 总条数 = 平铺.length

  return (
    <div className="x-全局搜索壳" ref={容器}>
      <div className="x-全局搜索" data-开={打开 ? '是' : '否'}>
        <span className="x-全局搜索图" aria-hidden="true">⌕</span>
        <input
          ref={输入}
          value={查询}
          placeholder="搜索全部"
          title="搜索整个软件，Ctrl K 随时唤起"
          aria-label="全局搜索"
          role="combobox"
          aria-expanded={打开}
          aria-controls="x-全局搜索结果"
          aria-autocomplete="list"
          onFocus={() => {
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
              if (平铺.length) 设选中((旧) => Math.min(平铺.length - 1, 旧 + 1))
            } else if (事件.key === 'ArrowUp') {
              事件.preventDefault()
              设选中((旧) => Math.max(0, 旧 - 1))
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
        ) : (
          <kbd className="x-全局搜索键">Ctrl K</kbd>
        )}
      </div>

      {打开 ? (
        <div className="x-全局搜索面板" id="x-全局搜索结果" role="listbox" aria-label="全局搜索结果">
          <div className="x-全局搜索头">
            <span>{查询.trim() ? (搜索中 ? '正在检索整个软件…' : `找到 ${总条数} 项`) : '搜索入口'}</span>
            <span>{查询.trim() ? '↑↓ 选择 · Enter 打开 · Esc 关闭' : 'Ctrl K 随时唤起'}</span>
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
                可搜索：页面、设置项、会话、任务、任务产物、知识、长期记忆、专家、技能、连接器、定时、炼神、提醒、进化与编码文件。
              </div>
            </div>
          ) : 搜索中 && !总条数 ? (
            <div className="x-全局搜索空">
              <span className="x-全局搜索脉冲" aria-hidden="true" />
              <span>正在扫描本机会话、任务、知识、能力与设置…</span>
            </div>
          ) : 总条数 === 0 ? (
            <div className="x-全局搜索空">
              <strong>没有找到「{查询.trim()}」</strong>
              <span>可以换个说法，或搜索页面名、设置项、任务标题、知识标题、能力名称。</span>
            </div>
          ) : (
            <div className="x-全局搜索组列">
              {分组.map(({ 组, 项们 }) => (
                <section key={组} className="x-全局搜索组">
                  <div className="x-全局搜索组头">
                    <span>{组}</span>
                    <span>{项们.length}</span>
                  </div>
                  {项们.map((项) => {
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
                        <span className="x-全局搜索去">↵</span>
                      </button>
                    )
                  })}
                </section>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}

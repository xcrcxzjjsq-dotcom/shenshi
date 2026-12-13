import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { 桥 } from '../接口/桥接'
import type {
  专家个性信息,
  专家团信息,
  专家团导出格式,
  专家团运行记录,
  专家团写入,
  专家工具项,
  专家团累计用量
} from '../../共享/类型'
import { 错误文本 } from './反馈'
import { 确认 } from '../组件/确认框'
import { 反馈提示 } from '../组件/提示框'
import { 加载失败, 载入占位 } from './状态块'

type 状态筛 = '全部' | '完成' | '部分失败' | '失败' | '中止'

function 时间(值: number): string {
  if (!值) return '—'
  const 日 = new Date(值)
  const 两 = (数: number) => String(数).padStart(2, '0')
  return `${两(日.getMonth() + 1)}-${两(日.getDate())} ${两(日.getHours())}:${两(日.getMinutes())}`
}

function 耗时(记录: 专家团运行记录): string {
  const 毫秒 = Math.max(0, 记录.结束时间 - 记录.开始时间)
  return 毫秒 < 1000 ? `${毫秒}ms` : `${(毫秒 / 1000).toFixed(1)}s`
}

function Token文本(值?: number): string {
  if (!值) return '不限'
  return 值.toLocaleString('zh-CN')
}

function 人数文本(团队: 专家团信息): string {
  return `${团队.成员ids.length + 团队.替补ids.length + (团队.团长id ? 1 : 0)} 位`
}

function 逐成员数(团队: 专家团信息): number {
  return Object.values(团队.成员Token预算 ?? {}).filter((值) => Number(值) > 0).length
}

const 工具短名: Record<string, string> = {
  read_file: '读文件',
  list_directory: '列目录',
  search_files: '搜文件',
  coding_list: '编码列',
  coding_read: '编码读',
  coding_search: '编码搜',
  coding_git: 'Git',
  web_search: '联网',
  fetch_url: '抓网页',
  list_skills: '列技能',
  use_skill: '用技能'
}

function 工具文本(团队: 专家团信息): string {
  if (!团队.允许只读工具) return '仅给意见'
  const 类别 = ['只读', 团队.允许写入工具 ? '写入' : '', 团队.允许MCP工具 ? 'MCP' : ''].filter(Boolean).join('+')
  if (团队.工具分配 !== undefined) {
    const 成员 = [...new Set([团队.团长id, ...团队.成员ids, ...团队.替补ids].filter(Boolean))]
    const 人数 = 成员.filter((id) => {
      const 名单 = 团队.工具分配?.[id]
      if (Array.isArray(名单)) return 名单.length > 0
      if (团队.工具成员ids && !团队.工具成员ids.includes(id)) return false
      const 基线 = 团队.允许工具ids
      return 基线 ? 基线.length > 0 : true
    }).length
    return 人数 > 0 ? `${类别}工具 · 逐成员 ${人数} 位` : `${类别}工具 · 全员未授权`
  }
  return `${类别}工具 · 团队名单`
}

function 新建团队草稿(): 专家团写入 {
  return {
    名称: '',
    描述: '',
    团长id: '',
    成员ids: [],
    替补ids: [],
    成员超时秒: 45,
    团队预算秒: 180,
    团队Token预算: 0,
    成员Token预算: undefined,
    允许只读工具: false,
    允许写入工具: false,
    允许MCP工具: false,
    工具成员ids: undefined,
    允许工具ids: undefined,
    工具分配: undefined,
    编排: '并行',
    启用: true
  }
}

function 团队转草稿(团队: 专家团信息): 专家团写入 {
  return {
    id: 团队.id,
    名称: 团队.名称,
    描述: 团队.描述,
    团长id: 团队.团长id,
    成员ids: [...团队.成员ids],
    替补ids: [...(团队.替补ids ?? [])],
    成员超时秒: 团队.成员超时秒 ?? 45,
    团队预算秒: 团队.团队预算秒 ?? 180,
    团队Token预算: 团队.团队Token预算 ?? 0,
    成员Token预算: 团队.成员Token预算
      ? Object.fromEntries(Object.entries(团队.成员Token预算).map(([id, 值]) => [id, Number(值) || 0]))
      : undefined,
    允许只读工具: Boolean(团队.允许只读工具),
    允许写入工具: Boolean(团队.允许写入工具),
    允许MCP工具: Boolean(团队.允许MCP工具),
    工具成员ids: 团队.工具成员ids === undefined ? undefined : [...团队.工具成员ids],
    允许工具ids: 团队.允许工具ids === undefined ? undefined : [...团队.允许工具ids],
    工具分配: 团队.工具分配
      ? Object.fromEntries(Object.entries(团队.工具分配).map(([id, 名单]) => [id, [...名单]]))
      : undefined,
    编排: 团队.编排,
    启用: 团队.启用
  }
}

export function 专家团面(属性: {
  on打开会话: (会话id: string) => void
  /** 嵌入能力页时收掉整页标题与工具条，由外层分区头和顶部刷新统一驱动 */
  嵌入?: boolean
  刷新信号?: number
}) {
  const [团队们, 设团队们] = useState<专家团信息[]>([])
  const [专家们, 设专家们] = useState<专家个性信息[]>([])
  const [记录们, 设记录们] = useState<专家团运行记录[]>([])
  const [工具们, 设工具们] = useState<专家工具项[]>([])
  const [累计们, 设累计们] = useState<专家团累计用量[]>([])
  const [选中id, 设选中id] = useState('')
  const [状态筛, 设状态筛] = useState<状态筛>('全部')
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const [刷新中, 设刷新中] = useState(false)
  // 反馈统一走全局提示条
  const 设提示 = (文本: string) => 反馈提示(文本)
  const [发起文, 设发起文] = useState('')
  const [发起中, 设发起中] = useState(false)
  const [运行会话, 设运行会话] = useState('')
  const [实况, 设实况] = useState('')
  const [导出格式, 设导出格式] = useState<专家团导出格式>('md')
  const [导出脱敏, 设导出脱敏] = useState(false)
  const [导出中, 设导出中] = useState(false)
  const [清空中, 设清空中] = useState(false)
  const [导出路径, 设导出路径] = useState('')
  const [团队编辑, 设团队编辑] = useState<专家团写入 | null>(null)
  const [编辑保存中, 设编辑保存中] = useState(false)
  const [编辑错误, 设编辑错误] = useState('')

  const 刷新 = async () => {
    if (刷新中) return
    设刷新中(true)
    设载入错误('')
    if (团队们.length === 0) 设载入(true)
    try {
      const [团列表, 专家列表, 记录列表, 工具列表, 用量列表] = await Promise.all([
        桥.专家团.列表(),
        桥.专家个性.列表(),
        桥.专家团.运行记录(),
        桥.专家团.工具清单().catch(() => [] as 专家工具项[]),
        桥.专家团.累计用量().catch(() => [] as 专家团累计用量[])
      ])
      设团队们(团列表)
      设专家们(专家列表)
      设记录们(记录列表)
      设工具们(工具列表)
      设累计们(用量列表)
      设提示('')
    } catch (错误) {
      设载入错误(错误文本(错误))
    } finally {
      设载入(false)
      设刷新中(false)
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  useEffect(() => {
    if (!属性.刷新信号) return
    void 刷新()
    // 只在外部刷新信号变化时重拉，避免把 刷新 的回调身份当成触发条件
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [属性.刷新信号])

  useEffect(() => {
    设导出路径('')
  }, [选中id, 状态筛])

  useEffect(() => {
    if (!团队们.length) {
      设选中id('')
      return
    }
    if (!团队们.some((项) => 项.id === 选中id)) {
      设选中id((团队们.find((项) => 项.启用) ?? 团队们[0]).id)
    }
  }, [团队们, 选中id])

  useEffect(() => 桥.事件.专家团记录(() => void 刷新()), [])

  useEffect(() => {
    if (!团队编辑) return
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape' && !编辑保存中) {
        设团队编辑(null)
        设编辑错误('')
      }
    }
    window.addEventListener('keydown', 按键)
    return () => window.removeEventListener('keydown', 按键)
  }, [团队编辑, 编辑保存中])

  useEffect(() => {
    return 桥.事件.聊天((事件) => {
      if (!运行会话 || 事件.conversationId !== 运行会话) return
      if (事件.type === '专家团') {
        if (事件.阶段 === '开始') 设实况('Agent 团队已开始，正在分派成员…')
        else if (事件.阶段 === '成员') 设实况(`${事件.成员 || '成员'} 正在给出意见${事件.角色 === '替补' ? '（替补）' : ''}…`)
        else if (事件.阶段 === '团长') 设实况('成员意见已收齐，负责人正在汇总…')
        else if (事件.阶段 === '完成') 设实况('Agent 团队已完成，正在生成最终回复…')
        else if (事件.阶段 === '失败') 设实况('Agent 团队本轮失败，正在生成失败说明…')
        return
      }
      if (事件.type === '完成') {
        设实况('本轮已完成，运行记录已刷新')
        设运行会话('')
      } else if (事件.type === '错误') {
        设实况(`本轮结束：${事件.message || '发生错误'}`)
        设运行会话('')
      } else if (事件.type === '排队取消') {
        设实况('排队已取消')
        设运行会话('')
      }
    })
  }, [运行会话])

  const 专家名 = (id: string): string => 专家们.find((项) => 项.id === id)?.名称 || id || '未指定'
  const 专家候选 = useMemo(() => 专家们.filter((项) => 项.类型 === '专家'), [专家们])
  const 草稿候选 = (草稿: 专家团写入): string[] =>
    [草稿.团长id || '', ...(草稿.成员ids ?? []), ...(草稿.替补ids ?? [])].filter(
      (id, 位置, 全部) => Boolean(id) && 全部.indexOf(id) === 位置
    )
  const 草稿角色 = (草稿: 专家团写入, id: string): string => {
    if (草稿.团长id === id) return '负责人'
    if ((草稿.成员ids ?? []).includes(id)) return '成员'
    if ((草稿.替补ids ?? []).includes(id)) return '替补'
    return ''
  }
  const 工具总名 = 工具们.map((项) => 项.名称)
  const 工具标签 = (名称: string): string => 工具们.find((项) => 项.名称 === 名称)?.标签 || 名称
  const 工具短标签 = (名称: string): string => 工具短名[名称] || 工具标签(名称).slice(0, 4)
  const 团队工具分配 = (草稿: 专家团写入): Record<string, string[]> | undefined => {
    const 分配 = 草稿.工具分配
    return 分配 && Object.keys(分配).length > 0 ? 分配 : undefined
  }
  const 团队工具白名单 = (草稿: 专家团写入, id: string): string[] => {
    const 分配 = 团队工具分配(草稿)
    if (分配) {
      const 已分 = 分配[id]
      if (Array.isArray(已分)) return 已分.filter((名称) => 工具总名.includes(名称))
      if (草稿.工具成员ids !== undefined && !草稿.工具成员ids.includes(id)) return []
      if (草稿.允许工具ids === undefined) return [...工具总名]
      return 草稿.允许工具ids.filter((名称) => 工具总名.includes(名称))
    }
    if (草稿.工具成员ids !== undefined && !草稿.工具成员ids.includes(id)) return []
    if (草稿.允许工具ids === undefined) return [...工具总名]
    return 草稿.允许工具ids.filter((名称) => 工具总名.includes(名称))
  }
  const 填充工具分配 = (草稿: 专家团写入, 覆盖: Record<string, string[]> = {}): Record<string, string[]> => {
    const 现有 = 团队工具分配(草稿)
    const 基础 =
      现有 ??
      Object.fromEntries(草稿候选(草稿).map((id) => [id, 团队工具白名单(草稿, id)]))
    return { ...基础, ...覆盖 }
  }
  const 设成员工具 = (id: string, 名称: string) => {
    设团队编辑((旧) => {
      if (!旧) return 旧
      const 分配 = 填充工具分配(旧)
      const 已选 = 分配[id] ?? []
      const 新名单 = 已选.includes(名称) ? 已选.filter((项) => 项 !== 名称) : [...已选, 名称]
      return { ...旧, 工具分配: { ...分配, [id]: 新名单 }, 工具成员ids: [], 允许工具ids: [] }
    })
  }
  const 设单人工具 = (id: string, 全选: boolean) => {
    设团队编辑((旧) => {
      if (!旧) return 旧
      return {
        ...旧,
        工具分配: 填充工具分配(旧, { [id]: 全选 ? [...工具总名] : [] }),
        工具成员ids: [],
        允许工具ids: []
      }
    })
  }
  const 设全员工具 = (全选: boolean) => {
    设团队编辑((旧) => {
      if (!旧) return 旧
      return {
        ...旧,
        工具分配: Object.fromEntries(草稿候选(旧).map((id) => [id, 全选 ? [...工具总名] : []])),
        工具成员ids: [],
        允许工具ids: []
      }
    })
  }
  const 团队工具统计 = (草稿: 专家团写入): { 人数: number; 项数: number; 候选: number } => {
    const 候选 = 草稿候选(草稿)
    let 人数 = 0
    let 项数 = 0
    for (const id of 候选) {
      const 名单 = 团队工具白名单(草稿, id)
      if (名单.length > 0) 人数 += 1
      项数 += 名单.length
    }
    return { 人数, 项数, 候选: 候选.length }
  }

  const 选中团队 = 团队们.find((项) => 项.id === 选中id) || null
  const 选中累计 = 累计们.find((项) => 项.团队id === 选中id)
  const 成员累计 = 选中团队
    ? [...new Set([选中团队.团长id, ...选中团队.成员ids, ...选中团队.替补ids])]
        .filter(Boolean)
        .map((id) => ({ id, 名称: 专家名(id), 用量: 选中累计?.成员[id] ?? 0 }))
    : []
  const 编辑累计 = 团队编辑?.id ? 累计们.find((项) => 项.团队id === 团队编辑.id) : undefined
  const 选中记录 = useMemo(() => {
    const 该团 = 记录们.filter((项) => 项.团队id === 选中id).sort((甲, 乙) => 乙.开始时间 - 甲.开始时间)
    return 状态筛 === '全部' ? 该团 : 该团.filter((项) => 项.状态 === 状态筛)
  }, [记录们, 选中id, 状态筛])

  /** 最近两轮对比：Token、耗时与状态变化，放在运行记录标题旁 */
  const 对比说明 = useMemo(() => {
    const 全部 = 记录们.filter((项) => 项.团队id === 选中id).sort((甲, 乙) => 乙.开始时间 - 甲.开始时间)
    if (全部.length < 2) return ''
    const [本次, 上次] = 全部
    const 段: string[] = []
    if (本次.token用量 && 上次.token用量) {
      const 差 = 本次.token用量 - 上次.token用量
      段.push(`Token ${差 >= 0 ? '+' : ''}${差.toLocaleString('zh-CN')}`)
    }
    const 本时 = 本次.结束时间 - 本次.开始时间
    const 上时 = 上次.结束时间 - 上次.开始时间
    if (本时 > 0 && 上时 > 0) 段.push(`耗时 ${本时 >= 上时 ? '+' : '-'}${(Math.abs(本时 - 上时) / 1000).toFixed(1)}s`)
    if (本次.状态 !== 上次.状态) 段.push(`状态 ${上次.状态} → ${本次.状态}`)
    return 段.length ? `较上次：${段.join(' · ')}` : ''
  }, [记录们, 选中id])

  const 最近记录 = (团队id: string): 专家团运行记录 | undefined =>
    记录们.filter((项) => 项.团队id === 团队id).sort((甲, 乙) => 乙.开始时间 - 甲.开始时间)[0]

  const 上次请求 = (团队id: string): string =>
    记录们
      .filter((项) => 项.团队id === 团队id && Boolean(项.请求))
      .sort((甲, 乙) => 乙.开始时间 - 甲.开始时间)[0]?.请求 || ''

  const 复制团队 = async () => {
    if (!选中团队) return
    try {
      const 新 = await 桥.专家团.保存({
        ...团队转草稿(选中团队),
        id: undefined,
        名称: `${选中团队.名称} 副本`,
        启用: false
      })
      await 刷新()
      设选中id(新.id)
      设提示(`已复制为「${新.名称}」，默认停用。`)
    } catch (错误) {
      设提示(`复制团队失败：${错误文本(错误)}`)
    }
  }

  const 统计 = useMemo(() => {
    const 运行数 = 记录们.length
    const 失败数 = 记录们.filter((项) => 项.状态 === '失败' || 项.状态 === '部分失败').length
    const 专家数 = 专家们.filter((项) => 项.类型 === '专家').length
    return { 团队数: 团队们.length, 运行数, 失败数, 专家数 }
  }, [团队们, 记录们, 专家们])

  const 发起运行 = async (文本参数?: string) => {
    if (!选中团队 || 发起中) return
    const 文本 = (文本参数 ?? 发起文).trim()
    if (!文本) return 设提示('先写一句要 Agent 团队审的问题')
    if (!选中团队.启用) return 设提示('这个团已停用；点「编辑配置」启用后再发起')
    if (选中团队.成员ids.length === 0 && !选中团队.团长id) return 设提示('这个团还没有负责人或成员')
    设发起中(true)
    设提示('')
    设实况('正在创建会话…')
    try {
      const 会话 = await 桥.会话.新建(`Agent 团队 · ${选中团队.名称}`)
      设运行会话(会话.id)
      const 结果 = await 桥.聊天.发送({ conversationId: 会话.id, text: 文本, attachments: [], 团队id: 选中团队.id })
      if (!结果.ok) {
        设运行会话('')
        设实况('')
        设提示(结果.message || '启动失败')
        return
      }
      设发起文('')
      设实况(结果.状态 === '排队' ? `已排队，前面还有 ${Math.max(0, (结果.排队位 ?? 1) - 1)} 个任务` : '已提交，等待 Agent 团队开始…')
    } catch (错误) {
      设实况('')
      设提示(`发起失败：${错误文本(错误)}`)
    } finally {
      设发起中(false)
    }
  }

  const 导出记录 = async () => {
    if (!选中团队 || 导出中 || 选中记录.length === 0) return
    设导出中(true)
    设导出路径('')
    设提示('')
    try {
      const 结果 = await 桥.专家团.导出运行记录(选中团队.id, {
        格式: 导出格式,
        记录ids: 选中记录.map((项) => 项.id),
        隐藏请求: 导出脱敏
      })
      if (!结果.ok) throw new Error(结果.message)
      设导出路径(结果.路径 || '')
      设提示(结果.message)
    } catch (错误) {
      设提示(`导出失败：${错误文本(错误)}`)
    } finally {
      设导出中(false)
    }
  }

  const 清空记录 = async () => {
    if (!选中团队 || 清空中 || 选中记录.length === 0) return
    if (!(await 确认(`清空「${选中团队.名称}」的全部运行记录？此操作不可撤销。`, { 危险: true, 确认文字: '清空' }))) return
    设清空中(true)
    设提示('')
    设导出路径('')
    try {
      const 剩余 = await 桥.专家团.清空运行记录(选中团队.id)
      设记录们(剩余)
      设提示('该团运行记录已清空')
    } catch (错误) {
      设提示(`清空失败：${错误文本(错误)}`)
    } finally {
      设清空中(false)
    }
  }

  const 重置累计 = async () => {
    if (!选中团队) return
    if (!(await 确认(`把「${选中团队.名称}」的历史累计 Token 归零？预算会从下一轮重新起算。`, { 危险: true, 确认文字: '归零' }))) return
    try {
      const 列表 = await 桥.专家团.重置累计用量(选中团队.id)
      设累计们(列表)
      设提示('累计 Token 已归零')
    } catch (错误) {
      设提示(`重置失败：${错误文本(错误)}`)
    }
  }

  const 打开新建团队 = () => {
    设编辑错误('')
    设提示('')
    设团队编辑(新建团队草稿())
  }

  const 打开编辑团队 = () => {
    if (!选中团队) return
    设编辑错误('')
    设提示('')
    设团队编辑(团队转草稿(选中团队))
  }

  const 关闭团队编辑 = () => {
    if (编辑保存中) return
    设团队编辑(null)
    设编辑错误('')
  }

  const 换团长 = (id: string) => {
    设团队编辑((旧) =>
      旧
        ? {
            ...旧,
            团长id: id,
            成员ids: (旧.成员ids ?? []).filter((成员) => 成员 !== id),
            替补ids: (旧.替补ids ?? []).filter((成员) => 成员 !== id)
          }
        : 旧
    )
  }

  const 切换成员 = (id: string) => {
    设团队编辑((旧) => {
      if (!旧) return 旧
      const 现有 = 旧.成员ids ?? []
      const 下一个 = 现有.includes(id) ? 现有.filter((值) => 值 !== id) : [...现有, id].slice(0, 8)
      return { ...旧, 成员ids: 下一个, 替补ids: (旧.替补ids ?? []).filter((值) => 值 !== id) }
    })
  }

  const 切换替补 = (id: string) => {
    设团队编辑((旧) => {
      if (!旧) return 旧
      const 现有 = 旧.替补ids ?? []
      const 下一个 = 现有.includes(id) ? 现有.filter((值) => 值 !== id) : [...现有, id].slice(0, 6)
      return { ...旧, 替补ids: 下一个 }
    })
  }

  const 设单人Token = (id: string, 值: string) => {
    设团队编辑((旧) => {
      if (!旧) return 旧
      const 预算 = { ...(旧.成员Token预算 ?? {}) }
      const 数字 = Math.max(0, Math.round(Number(值) || 0))
      if (数字 > 0) 预算[id] = 数字
      else delete 预算[id]
      return { ...旧, 成员Token预算: 预算 }
    })
  }

  const 保存团队 = async () => {
    if (!团队编辑 || 编辑保存中) return
    const 名称 = String(团队编辑.名称 || '').trim()
    const 描述 = String(团队编辑.描述 || '').trim()
    if (!名称) return 设编辑错误('团队名称不能为空。')
    if (名称.length > 40) return 设编辑错误('团队名称最多 40 字。')
    if (描述.length > 240) return 设编辑错误('团队说明最多 240 字。')
    const 成员ids = (团队编辑.成员ids ?? []).filter((id) => id !== 团队编辑.团长id)
    if (成员ids.length === 0) return 设编辑错误('至少选 1 位成员；团长不计入成员。')
    const 参与 = [团队编辑.团长id || '', ...成员ids, ...(团队编辑.替补ids ?? [])].filter(
      (id, 位置, 全部) => Boolean(id) && 全部.indexOf(id) === 位置
    )
    const 单人预算 = Object.fromEntries(
      Object.entries(团队编辑.成员Token预算 ?? {}).filter(([id, 值]) => 参与.includes(id) && Number(值) > 0)
    )
    const 工具分配 = 团队编辑.工具分配 === undefined
      ? undefined
      : 工具们.length === 0
        ? Object.fromEntries(Object.entries(团队编辑.工具分配).filter(([id]) => 参与.includes(id)))
        : Object.fromEntries(草稿候选(团队编辑).map((id) => [id, 团队工具白名单(团队编辑, id)]))
    const 工具成员ids = 团队编辑.工具成员ids
      ? 团队编辑.工具成员ids.filter((id) => 参与.includes(id))
      : undefined
    设编辑保存中(true)
    设编辑错误('')
    try {
      const 结果 = await 桥.专家团.保存({
        ...团队编辑,
        名称,
        描述,
        成员ids,
        替补ids: (团队编辑.替补ids ?? []).filter((id) => id !== 团队编辑.团长id && !成员ids.includes(id)),
        成员Token预算: Object.keys(单人预算).length > 0 ? 单人预算 : undefined,
        工具分配,
        工具成员ids
      })
      await 刷新()
      设选中id(结果.id)
      设团队编辑(null)
      设提示(`已保存「${结果.名称}」`)
    } catch (错误) {
      设编辑错误(`保存失败：${错误文本(错误)}`)
    } finally {
      设编辑保存中(false)
    }
  }

  const 删除选中的团队 = async () => {
    if (!选中团队) return
    if (!(await 确认(`删除团队「${选中团队.名称}」？成员和负责人配置会一起删除，运行记录保留。`, { 危险: true, 确认文字: '删除' }))) return
    try {
      const 剩余 = await 桥.专家团.删除(选中团队.id)
      设团队们(剩余)
      设团队编辑(null)
      设提示(`已删除「${选中团队.名称}」`)
    } catch (错误) {
      设提示(`删除失败：${错误文本(错误)}`)
    }
  }

  return (
    <section className="x-ExpertHub" data-嵌入={属性.嵌入 ? '是' : '否'}>
      {属性.嵌入 ? (
        <header className="x-能力分区头 x-客卿嵌头">
          <div>
            <strong>{统计.团队数} 个团队</strong>
            <span>{统计.运行数} 次运行 · {统计.失败数} 次失败 · {统计.专家数} 个角色</span>
          </div>
          {团队们.length > 0 ? (
            <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={打开新建团队}>新建团队</button>
          ) : null}
        </header>
      ) : (
        <header className="x-ExpertHubHead">
          <div>
            <h1>Agent 团队</h1>
            <p>把负责人、成员、替补、预算和运行记录放在一个独立页里；新建和编辑团队、直接发起一轮，或回看每个角色的成败与 Token。</p>
          </div>
          <div className="x-ExpertHubStats">
            <span><b>{统计.团队数}</b> 团队</span>
            <span><b>{统计.运行数}</b> 运行</span>
            <span><b>{统计.失败数}</b> 失败</span>
            <span><b>{统计.专家数}</b> 角色</span>
          </div>
        </header>
      )}

      {属性.嵌入 ? null : (
        <div className="x-ExpertHubBar">
          <span className="x-ExpertHubBarNote">团队、Token 与只读工具都在本页编辑；保存后可直接发起一轮。</span>
          <button type="button" className="x-按钮 x-小钮" disabled={刷新中} aria-busy={刷新中} onClick={() => void 刷新()}>{刷新中 ? '刷新中…' : '刷新'}</button>
          {团队们.length > 0 ? (
            <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={打开新建团队}>新建团队</button>
          ) : null}
        </div>
      )}

      {导出路径 ? (
        <div className="x-ExpertHubNotice x-ExpertHubExportPath">
          <span>导出文件：{导出路径}</span>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 桥.系统.打开路径(导出路径)}>打开文件</button>
        </div>
      ) : null}

      {载入 ? (
        <载入占位 标题="正在读取团队…" 说明="正在读取团队配置、运行记录与累计用量。" />
      ) : 载入错误 ? (
        <加载失败 标题="团队读取失败" 详情={载入错误} 重试={() => void 刷新()} 重试中={刷新中} />
      ) : 团队们.length === 0 ? (
        <div className="x-ExpertHubEmpty">
          <span>还没有 Agent 团队。点「新建团队」，选负责人和成员；保存后就能直接发起一轮。</span>
          <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={打开新建团队}>新建团队</button>
        </div>
      ) : (
        <div className="x-ExpertHubBody">
          <aside className="x-ExpertHubList">
            {团队们.map((团队) => {
              const 最近 = 最近记录(团队.id)
              return (
                <button
                  key={团队.id}
                  type="button"
                  className="x-ExpertHubCard"
                  data-选={团队.id === 选中id ? '是' : '否'}
                  data-停={团队.启用 ? '否' : '是'}
                  onClick={() => {
                    设选中id(团队.id)
                    设提示('')
                    设状态筛('全部')
                  }}
                >
                  <div className="x-ExpertHubCardTop">
                    <span className="x-ExpertHubName">{团队.名称}</span>
                    <span className="x-ExpertHubTag" data-类型={团队.启用 ? '启用' : '停用'}>{团队.启用 ? '启用' : '停用'}</span>
                  </div>
                  <div className="x-ExpertHubCardMeta">
                    <span>{团队.编排}</span>
                    <span>{人数文本(团队)}</span>
                    <span>{团队.成员ids.length} 成员</span>
                  </div>
                  <div className="x-ExpertHubCardFoot">
                    <span>{最近 ? `最近 ${时间(最近.开始时间)} · ${最近.状态}` : '还没有运行记录'}</span>
                    {最近 ? <span className="x-ExpertHubDot" data-态={最近.状态} /> : null}
                  </div>
                </button>
              )
            })}
            {属性.嵌入 ? (
              <button type="button" className="x-ExpertHubCard x-ExpertHubNew" onClick={打开新建团队}>
                <span className="x-ExpertHubName">＋ 新建团队</span>
                <span className="x-ExpertHubNewNote">选负责人、成员与预算</span>
              </button>
            ) : null}
          </aside>

          <main className="x-ExpertHubDetail">
            {选中团队 ? (
              <>
                <div className="x-ExpertHubDetailHead">
                  <div className="x-ExpertHubDetailTitle">
                    <h2>{选中团队.名称}</h2>
                    <span className="x-ExpertHubTag" data-类型={选中团队.启用 ? '启用' : '停用'}>{选中团队.启用 ? '启用' : '停用'}</span>
                  </div>
                  <div className="x-ExpertHubActions">
                    <button type="button" className="x-按钮 x-小钮" onClick={打开编辑团队}>编辑配置</button>
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 复制团队()}>另存为模板</button>
                    {上次请求(选中团队.id) ? (
                      <button
                        type="button"
                        className="x-按钮 x-小钮"
                        disabled={发起中}
                        onClick={() => {
                          const 文本 = 上次请求(选中团队.id)
                          设发起文(文本)
                          void 发起运行(文本)
                        }}
                      >
                        重跑上次
                      </button>
                    ) : null}
                    {选中团队.团队Token预算 > 0 || 逐成员数(选中团队) > 0 ? (
                      <button type="button" className="x-按钮 x-小钮" onClick={() => void 重置累计()}>
                        重置累计
                      </button>
                    ) : null}
                    {记录们.some((项) => 项.团队id === 选中团队.id) ? (
                      <button
                        type="button"
                        className="x-按钮 x-小钮"
                        onClick={() => {
                          const 最近 = 记录们
                            .filter((项) => 项.团队id === 选中团队.id)
                            .sort((甲, 乙) => 乙.开始时间 - 甲.开始时间)[0]
                          if (最近?.会话id) 属性.on打开会话(最近.会话id)
                        }}
                      >
                        打开最近会话
                      </button>
                    ) : null}
                    <button type="button" className="x-按钮 x-小钮" data-危="是" onClick={() => void 删除选中的团队()}>
                      删除
                    </button>
                  </div>
                </div>
                <p className="x-ExpertHubDesc">{选中团队.描述 || '没有写团队说明。'}</p>
                <div className="x-ExpertHubChips">
                  <span>{选中团队.编排}</span>
                  <span>负责人：{选中团队.团长id ? 专家名(选中团队.团长id) : '主 Agent 汇总'}</span>
                  <span>成员：{选中团队.成员ids.length ? 选中团队.成员ids.map(专家名).join('、') : '无'}</span>
                  <span>替补：{选中团队.替补ids.length ? 选中团队.替补ids.map(专家名).join('、') : '无'}</span>
                  <span>单人超时 {选中团队.成员超时秒}s</span>
                  <span>总时长 {选中团队.团队预算秒}s</span>
                  <span>Token 上限 {Token文本(选中团队.团队Token预算)}</span>
                  {选中团队.团队Token预算 > 0 ? (
                    <span>
                      累计已用 {(选中累计?.token用量 ?? 0).toLocaleString('zh-CN')} / {Token文本(选中团队.团队Token预算)}
                    </span>
                  ) : null}
                  {逐成员数(选中团队) > 0 ? <span>逐成员预算 {逐成员数(选中团队)} 位</span> : null}
                  <span>{工具文本(选中团队)}</span>
                </div>
                {成员累计.some((项) => 项.用量 > 0) ? (
                  <div className="x-ExpertHubUsage" aria-label="成员累计 Token">
                    <span className="x-ExpertHubUsageTitle">成员累计</span>
                    {成员累计.map((项) => (
                      <span key={`usage_${项.id}`} className="x-ExpertHubUsageItem" title={`${项.名称} 的跨轮累计`}>
                        <span>{项.名称}</span>
                        <b>{项.用量.toLocaleString('zh-CN')}</b>
                      </span>
                    ))}
                    <span className="x-ExpertHubUsageNote">重置累计会同时归零团队与成员</span>
                  </div>
                ) : null}

                <div className="x-ExpertHubRun">
                  <div className="x-ExpertHubRunHead">
                    <span className="x-ExpertHubRunTitle">发起一轮</span>
                    <span className="x-ExpertHubRunNote">会新建一个对话，成员意见与最终回复都留在那个会话里。</span>
                  </div>
                  <div className="x-ExpertHubCompose">
                    <textarea
                      value={发起文}
                      onChange={(事件) => 设发起文(事件.target.value)}
                      onKeyDown={(事件) => {
                        if (事件.key === 'Enter' && (事件.ctrlKey || 事件.metaKey)) {
                          事件.preventDefault()
                          void 发起运行()
                        }
                      }}
                      placeholder="写清楚要让 Agent 团队审什么；Ctrl + Enter 发起"
                      aria-label="Agent 团队任务"
                      rows={3}
                    />
                    <div className="x-ExpertHubComposeFoot">
                      <span className="x-ExpertHubRunStatus">{实况 || (发起中 ? '正在提交…' : '就绪')}</span>
                      <button
                        type="button"
                        className="x-按钮"
                        disabled={发起中 || !发起文.trim() || !选中团队.启用}
                        onClick={() => void 发起运行()}
                      >
                        {发起中 ? '提交中…' : '发起 Agent 团队'}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="x-ExpertHubRecords">
                  <div className="x-ExpertHubRecordsHead">
                    <div>
                      <span className="x-ExpertHubRecordsTitle">运行记录</span>
                      <span className="x-ExpertHubRecordsNote">{选中记录.length === 0 ? '当前筛选下没有记录。' : `显示最近 ${Math.min(选中记录.length, 20)} 条；记录成功落盘后自动刷新。${对比说明 ? ` ${对比说明}` : ''}`}</span>
                    </div>
                    <div className="x-ExpertHubRecordsTools">
                      <div className="x-ExpertHubFilters">
                        {(['全部', '完成', '部分失败', '失败', '中止'] as 状态筛[]).map((项) => (
                          <button key={项} type="button" data-选={状态筛 === 项 ? '是' : '否'} onClick={() => 设状态筛(项)}>
                            {项}
                          </button>
                        ))}
                      </div>
                      <div className="x-ExpertHubExport">
                        <select
                          className="x-ExpertHubSelect"
                          value={导出格式}
                          onChange={(事件) => 设导出格式(事件.target.value as 专家团导出格式)}
                          aria-label="导出格式"
                          title="导出格式"
                        >
                          <option value="md">Markdown</option>
                          <option value="csv">CSV</option>
                          <option value="json">JSON</option>
                        </select>
                        <label className="x-ExpertHubCheck">
                          <input type="checkbox" checked={导出脱敏} onChange={(事件) => 设导出脱敏(事件.target.checked)} />
                          <span>导出脱敏</span>
                        </label>
                        <button
                          type="button"
                          className="x-按钮 x-小钮"
                          disabled={导出中 || 选中记录.length === 0}
                          onClick={() => void 导出记录()}
                        >{导出中 ? '导出中…' : `导出当前 ${Math.min(选中记录.length, 20)} 条`}</button>
                        <button
                          type="button"
                          className="x-按钮 x-小钮"
                          data-危="是"
                          disabled={清空中 || 选中记录.length === 0}
                          onClick={() => void 清空记录()}
                        >{清空中 ? '清空中…' : '清空本团'}</button>
                      </div>
                    </div>
                  </div>

                  {选中记录.length === 0 ? (
                    <div className="x-ExpertHubRecordEmpty">
                      {记录们.some((项) => 项.团队id === 选中团队.id)
                        ? '这个筛选下没有记录，换一个状态看看。'
                        : '还没有运行记录。写一句任务，点“发起 Agent 团队”走一轮。'}
                    </div>
                  ) : (
                    <div className="x-ExpertHubRecordList">
                      {选中记录.slice(0, 20).map((记录) => (
                        <article key={记录.id} className="x-ExpertHubRecord" data-态={记录.状态}>
                          <div className="x-ExpertHubRecordHead">
                            <span className="x-ExpertHubTag" data-类型={记录.状态}>{记录.状态}</span>
                            <span className="x-ExpertHubRecordTime">{时间(记录.开始时间)} · {耗时(记录)}</span>
                            <span className="x-ExpertHubRecordToken">Token {(记录.token用量 ?? 0).toLocaleString('zh-CN')}/{Token文本(记录.团队Token预算)}{记录.token估算 ? '（约）' : ''}</span>
                            {记录.成员Token预算 && Object.keys(记录.成员Token预算).length > 0 ? (
                              <span className="x-ExpertHubRecordToken">个人上限 {Object.keys(记录.成员Token预算).length} 位</span>
                            ) : null}
                            <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.on打开会话(记录.会话id)}>打开会话</button>
                          </div>
                          {记录.请求 ? <p className="x-ExpertHubRequest">{记录.请求}</p> : null}
                          {记录.说明 ? <p className="x-ExpertHubRecordDesc">{记录.说明}</p> : null}
                          <div className="x-ExpertHubParticipants">
                            {记录.参与者.map((人, 序) => (
                              <span key={`${记录.id}_${人.专家id}_${序}`} className="x-ExpertHubPerson" data-成={人.成功 ? '是' : '否'}>
                                <b>{人.名称 || '未命名'}</b>
                                <i>{人.角色}</i>
                                <em>{人.成功 ? '成功' : '失败'} · {人.耗时ms}ms · Token {(人.tokens ?? 0).toLocaleString('zh-CN')}{人.token预算 ? `/${人.token预算}` : ''}</em>
                              </span>
                            ))}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="x-ExpertHubEmpty">从左侧选一个 Agent 团队。</div>
            )}
          </main>
        </div>
      )}

      {团队编辑 ? createPortal(
        <div
          className="x-ExpertHubMask"
          onMouseDown={(事件) => {
            if (事件.target === 事件.currentTarget) 关闭团队编辑()
          }}
        >
          <div className="x-ExpertHubEditor" role="dialog" aria-modal="true" aria-labelledby="客卿团编辑标题">
            <header className="x-ExpertHubEditorHead">
              <div>
                <h2 id="客卿团编辑标题">{团队编辑.id ? '编辑团队' : '新建团队'}</h2>
                <p>设置团长、成员与预算；保存后即可发起一轮。</p>
              </div>
              <button type="button" className="x-ExpertHubEditorClose" aria-label="关闭团队编辑" onClick={关闭团队编辑}>
                ✕
              </button>
            </header>

            <div className="x-ExpertHubEditorBody">
              <div className="x-团队网格">
                <label className="x-团队字段">
                  <span className="x-设置行标题">名称</span>
                  <input
                    className="x-输入小"
                    value={团队编辑.名称}
                    placeholder="例如 上线前评审组"
                    maxLength={40}
                    autoFocus
                    onChange={(事件) => 设团队编辑({ ...团队编辑, 名称: 事件.target.value })}
                  />
                  <span className="x-设置行说明">{团队编辑.名称.length}/40 字</span>
                </label>
                <label className="x-团队字段">
                  <span className="x-设置行标题">编排</span>
                  <select
                    className="x-输入小"
                    value={团队编辑.编排 || '并行'}
                    onChange={(事件) => 设团队编辑({ ...团队编辑, 编排: 事件.target.value === '串行' ? '串行' : '并行' })}
                  >
                    <option value="并行">并行：成员同时看，适合独立视角</option>
                    <option value="串行">串行：逐位接力，后一位能看到前一位意见</option>
                  </select>
                </label>
                <label className="x-团队字段">
                  <span className="x-设置行标题">负责人</span>
                  <select className="x-输入小" value={团队编辑.团长id || ''} onChange={(事件) => 换团长(事件.target.value)}>
                    <option value="">不设负责人，由主 Agent 汇总</option>
                    {专家候选.map((项) => (
                      <option key={项.id} value={项.id}>{项.名称}</option>
                    ))}
                    {团队编辑.团长id && !专家候选.some((项) => 项.id === 团队编辑.团长id) ? (
                      <option value={团队编辑.团长id}>{团队编辑.团长id}（已不在 Agent 角色库）</option>
                    ) : null}
                  </select>
                </label>
                <label className="x-团队字段">
                  <span className="x-设置行标题">状态</span>
                  <label className="x-团队开关">
                    <input
                      type="checkbox"
                      checked={Boolean(团队编辑.启用)}
                      onChange={(事件) => 设团队编辑({ ...团队编辑, 启用: 事件.target.checked })}
                    />
                    <span>启用（启用后才能出现在对话输入区）</span>
                  </label>
                </label>
                <label className="x-团队字段">
                  <span className="x-设置行标题">单人超时（秒）</span>
                  <input
                    className="x-输入小"
                    type="number"
                    min={10}
                    max={120}
                    value={团队编辑.成员超时秒 ?? 45}
                    onChange={(事件) =>
                      设团队编辑((旧) => (旧 ? { ...旧, 成员超时秒: Number(事件.target.value) || 45 } : 旧))
                    }
                  />
                  <span className="x-设置行说明">10–120 秒；到点中止该角色并记失败。</span>
                </label>
                <label className="x-团队字段">
                  <span className="x-设置行标题">团队总预算（秒）</span>
                  <input
                    className="x-输入小"
                    type="number"
                    min={30}
                    max={600}
                    value={团队编辑.团队预算秒 ?? 180}
                    onChange={(事件) =>
                      设团队编辑((旧) => (旧 ? { ...旧, 团队预算秒: Number(事件.target.value) || 180 } : 旧))
                    }
                  />
                  <span className="x-设置行说明">30–600 秒；到点不再启动新成员。</span>
                </label>
                <label className="x-团队字段">
                  <span className="x-设置行标题">团队累计 Token 上限</span>
                  <input
                    className="x-输入小"
                    type="number"
                    min={0}
                    max={2000000}
                    step={1000}
                    value={团队编辑.团队Token预算 ?? 0}
                    onChange={(事件) =>
                      设团队编辑((旧) =>
                        旧 ? { ...旧, 团队Token预算: Math.max(0, Number(事件.target.value) || 0) } : 旧
                      )
                    }
                  />
                  <span className="x-设置行说明">0 表示不限制；按历史累计扣减，到线后不再启动新成员。</span>
                </label>
              </div>

              <div className="x-团队字段">
                <span className="x-设置行标题">逐成员累计 Token 上限</span>
                <span className="x-设置行说明">0 表示跟随团队累计上限；填写后只限制这一位角色的历史累计。</span>
                {草稿候选(团队编辑).length === 0 ? (
                  <div className="x-设置行说明">先选负责人、成员或替补，再给单个角色设上限。</div>
                ) : (
                  <div className="x-团队Token矩阵">
                    {草稿候选(团队编辑).map((id) => {
                      const 专家 = 专家们.find((项) => 项.id === id)
                      return (
                        <label key={`token_${id}`} className="x-团队Token行">
                          <span className="x-团队Token名" title={专家?.名称 || id}>
                            <span>{专家?.名称 || id}</span>
                            <small>
                              {草稿角色(团队编辑, id)} · 已用 {(编辑累计?.成员[id] ?? 0).toLocaleString('zh-CN')}
                            </small>
                          </span>
                          <input
                            className="x-输入小 x-团队Token输入"
                            type="number"
                            min={0}
                            max={2000000}
                            step={1000}
                            value={团队编辑.成员Token预算?.[id] ?? 0}
                            aria-label={`${专家?.名称 || id} 的累计 Token 上限`}
                            onChange={(事件) => 设单人Token(id, 事件.target.value)}
                          />
                          <span className="x-团队Token单位">tokens</span>
                        </label>
                      )
                    })}
                  </div>
                )}
              </div>

              <label className="x-团队字段">
                <span className="x-设置行标题">说明</span>
                <input
                  className="x-输入小"
                  value={团队编辑.描述 || ''}
                  placeholder="这个团负责什么，给用户看的说明"
                  maxLength={240}
                  onChange={(事件) => 设团队编辑({ ...团队编辑, 描述: 事件.target.value })}
                />
              </label>

              <div className="x-团队字段">
                <span className="x-设置行标题">成员（最多 8 位，负责人不重复计入）</span>
                {专家候选.length === 0 ? (
                  <div className="x-设置空">还没有「Agent 角色」类型条目；先到能力页的 Agent 角色里启用，再组队。</div>
                ) : (
                  <div className="x-团队成员">
                    {专家候选.map((项) => (
                      <label key={项.id} className="x-团队成员项">
                        <input
                          type="checkbox"
                          checked={(团队编辑.成员ids ?? []).includes(项.id)}
                          disabled={团队编辑.团长id === 项.id}
                          onChange={() => 切换成员(项.id)}
                        />
                        <span>{项.名称}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="x-团队字段">
                <span className="x-设置行标题">替补角色（可选，成员失败时按顺序顶上，最多 6 位）</span>
                {专家候选.filter((项) => 项.id !== 团队编辑.团长id && !(团队编辑.成员ids ?? []).includes(项.id)).length === 0 ? (
                  <div className="x-设置行说明">没有可选替补；先把替补从成员或负责人位置空出来。</div>
                ) : (
                  <div className="x-团队成员">
                    {专家候选
                      .filter((项) => 项.id !== 团队编辑.团长id && !(团队编辑.成员ids ?? []).includes(项.id))
                      .map((项) => (
                        <label key={项.id} className="x-团队成员项">
                          <input
                            type="checkbox"
                            checked={(团队编辑.替补ids ?? []).includes(项.id)}
                            onChange={() => 切换替补(项.id)}
                          />
                          <span>{项.名称}</span>
                        </label>
                      ))}
                  </div>
                )}
              </div>

              <div className="x-团队字段">
                <span className="x-设置行标题">成员工具</span>
                <label className="x-团队开关">
                  <input
                    type="checkbox"
                    checked={Boolean(团队编辑.允许只读工具)}
                    onChange={(事件) => 设团队编辑((旧) => (旧 ? { ...旧, 允许只读工具: 事件.target.checked } : 旧))}
                  />
                  <span>允许只读工具查证</span>
                </label>
                <label className="x-团队开关">
                  <input
                    type="checkbox"
                    checked={Boolean(团队编辑.允许写入工具)}
                    onChange={(事件) => 设团队编辑((旧) => (旧 ? { ...旧, 允许写入工具: 事件.target.checked } : 旧))}
                  />
                  <span>允许写工具（文件/文档/编码）</span>
                </label>
                <label className="x-团队开关">
                  <input
                    type="checkbox"
                    checked={Boolean(团队编辑.允许MCP工具)}
                    onChange={(事件) => 设团队编辑((旧) => (旧 ? { ...旧, 允许MCP工具: 事件.target.checked } : 旧))}
                  />
                  <span>允许外部 MCP 工具</span>
                </label>
                <span className="x-设置行说明">只读查证不能写文件或执行命令；写入与 MCP 需要单独开启，开启后成员会真实改动磁盘或调用外部服务。打开后可逐格分配。</span>
              </div>

              {团队编辑.允许只读工具 ? (
                <div className="x-团队字段">
                  <div className="x-团队工具头">
                    <span className="x-设置行标题">逐成员工具白名单</span>
                    <button type="button" className="x-按钮 x-小钮" onClick={() => 设全员工具(true)}>全员全选</button>
                    <button type="button" className="x-按钮 x-小钮" onClick={() => 设全员工具(false)}>全员清空</button>
                  </div>
                  {草稿候选(团队编辑).length === 0 ? (
                    <div className="x-设置行说明">还没有可分配的角色；先选负责人、成员或替补。</div>
                  ) : 工具们.length === 0 ? (
                    <div className="x-设置行说明">工具清单未取到；关闭弹层后点刷新再试。</div>
                  ) : (
                    <div className="x-团队工具矩阵">
                      <div className="x-团队工具头行">
                        <span className="x-团队工具姓名">角色</span>
                        {工具们.filter((项) => 项.类别 !== '写入' && 项.类别 !== 'MCP' || (项.类别 === '写入' && 团队编辑.允许写入工具) || (项.类别 === 'MCP' && 团队编辑.允许MCP工具)).map((工具) => (
                          <span key={工具.名称} className="x-团队工具格" title={`${工具.标签}：${工具.说明}`}>
                            {工具短标签(工具.名称)}
                          </span>
                        ))}
                      </div>
                      {草稿候选(团队编辑).map((id) => {
                        const 专家 = 专家们.find((项) => 项.id === id)
                        return (
                          <div key={id} className="x-团队工具行">
                            <div className="x-团队工具姓名">
                              <span title={专家?.名称 || id}>{专家?.名称 || id}</span>
                              <small>{草稿角色(团队编辑, id)}</small>
                              <button type="button" className="x-团队工具微钮" onClick={() => 设单人工具(id, true)} title="这位角色全选">全</button>
                              <button type="button" className="x-团队工具微钮" onClick={() => 设单人工具(id, false)} title="这位角色清空">空</button>
                            </div>
                            {工具们.filter((项) => 项.类别 !== '写入' && 项.类别 !== 'MCP' || (项.类别 === '写入' && 团队编辑.允许写入工具) || (项.类别 === 'MCP' && 团队编辑.允许MCP工具)).map((工具) => {
                              const 已选 = 团队工具白名单(团队编辑, id).includes(工具.名称)
                              return (
                                <label
                                  key={`${id}_${工具.名称}`}
                                  className="x-团队工具格 x-团队工具勾"
                                  title={`${专家?.名称 || id} / ${工具.标签}：${工具.说明}`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={已选}
                                    aria-label={`${专家?.名称 || id} 允许 ${工具.标签}`}
                                    onChange={() => 设成员工具(id, 工具.名称)}
                                  />
                                </label>
                              )
                            })}
                          </div>
                        )
                      })}
                    </div>
                  )}
                  <span className="x-设置行说明">
                    {(() => {
                      const 统计 = 团队工具统计(团队编辑)
                      return 统计.候选 === 0
                        ? '当前没有可分配的角色：本轮不会给任何人下发只读工具。'
                        : 统计.项数 === 0
                          ? `${统计.候选} 个角色都没有工具：本轮只给意见，不调用工具。`
                          : `${统计.人数}/${统计.候选} 个角色有工具，共 ${统计.项数} 项授权；未勾选的角色只给意见。`
                    })()}
                  </span>
                </div>
              ) : null}

              <p className="x-ExpertHubEditorNote">
                只读工具只能读取和查证，不能写文件、执行命令或改动系统；保存后下一轮生效。
              </p>
            </div>

            <footer className="x-ExpertHubEditorFoot">
              {编辑错误 ? <span className="x-ExpertHubEditorError">{编辑错误}</span> : <span />}
              <div className="x-ExpertHubEditorButtons">
                <button type="button" className="x-按钮 x-小钮" disabled={编辑保存中} onClick={关闭团队编辑}>取消</button>
                <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={编辑保存中} onClick={() => void 保存团队()}>
                  {编辑保存中 ? '保存中…' : '保存团队'}
                </button>
              </div>
            </footer>
          </div>
        </div>,
        document.body
      ) : null}
    </section>
  )
}

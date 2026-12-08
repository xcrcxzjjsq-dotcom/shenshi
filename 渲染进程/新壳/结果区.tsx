import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  任务运行记录,
  任务产物总览项,
  任务工作区变更结果,
  任务回滚结果,
  文件预览结果,
  工作区树节点,
  编码Shell会话,
  工作区终端会话
} from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 确认 } from '../组件/确认框'
import { 内联预览, 预览纯文本 } from './预览内容'
import { 错误文本 } from './反馈'
import { 取末段 } from './壳工具'
import { 专家团面 } from './专家团页'

interface 结果区属性 {
  会话id: string
  任务: 任务运行记录 | null
  产物: 任务产物总览项[]
  工作区: string
  on打开任务页?: () => void
  on打开会话: (会话id: string) => void
  on选择工作区: () => void
  on收起: () => void
  /** 把一段带上下文的指令交给左侧对话输入框；结果区不直接发送，避免打断正在生成的回答 */
  on交给AI?: (文本: string) => void
}

type 视图 = '概览' | '工作空间' | '终端' | '客卿'
type 工作台签 = '文件' | '变更'

const 状态色: Record<string, string> = {
  运行中: 'run',
  等待输入: 'wait',
  已完成: 'ok',
  成功: 'ok',
  已停止: 'stop',
  失败: 'fail'
}

const 视图信息: Record<视图, { 名: string; 图标: string }> = {
  概览: { 名: '执行概览', 图标: '概览' },
  工作空间: { 名: '工作空间', 图标: '文件夹' },
  终端: { 名: '终端', 图标: '终端' },
  客卿: { 名: '客卿团', 图标: '人' }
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

function 差异行(内容: string | null): string[] {
  if (内容 === null) return []
  return 内容.replace(/\r\n/g, '\n').split('\n').slice(0, 120)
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
      case '文件':
        return <><path d="M6 3h7l5 5v13H6z" /><path d="M13 3v5h5M9 13h6M9 16.5h6" /></>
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

export function 结果区(属性: 结果区属性) {
  const [视图, 设视图] = useState<视图>('概览')
  const [头菜单, 设头菜单] = useState(false)
  const [放大, 设放大] = useState(false)
  const [工作台签, 设工作台签] = useState<工作台签>('文件')

  const [变更, 设变更] = useState<任务工作区变更结果 | null>(null)
  const [载入, 设载入] = useState(false)
  const [回滚确认, 设回滚确认] = useState(false)
  const [回滚中, 设回滚中] = useState(false)
  const [撤销中, 设撤销中] = useState('')
  const [操作中, 设操作中] = useState(false)
  const [提示, 设提示] = useState('')

  const [根目录, 设根目录] = useState('')
  const [根项, 设根项] = useState<工作区树节点[]>([])
  const [展开, 设展开] = useState<Record<string, 工作区树节点[]>>({})
  const [展开中, 设展开中] = useState<Record<string, boolean>>({})
  const [根展开, 设根展开] = useState(true)
  const [树载入, 设树载入] = useState(false)
  const [树提示, 设树提示] = useState('')
  const [选中文件, 设选中文件] = useState('')
  const [新条目, 设新条目] = useState<{ 目录: boolean } | null>(null)
  const [新条目名, 设新条目名] = useState('')
  const [新条目错, 设新条目错] = useState('')
  const [新条目中, 设新条目中] = useState(false)

  const [预览, 设预览] = useState<文件预览结果 | null>(null)
  const [预览路径, 设预览路径] = useState('')
  const [预览开, 设预览开] = useState(false)
  const [预览全屏, 设预览全屏] = useState(false)
  const [载入文件, 设载入文件] = useState(false)

  const [终端, 设终端] = useState<编码Shell会话 | null>(null)
  const [终端会话们, 设终端会话们] = useState<工作区终端会话[]>([])
  const [终端输出, 设终端输出] = useState('')
  const [终端实时, 设终端实时] = useState('')
  const [终端命令, 设终端命令] = useState('')
  const [终端历史, 设终端历史] = useState<string[]>([])
  const [历史序, 设历史序] = useState(-1)
  const [终端忙, 设终端忙] = useState(false)
  const [终端错, 设终端错] = useState('')
  const [ai目标, 设ai目标] = useState('')

  const 请求号 = useRef(0)
  const 预览号 = useRef(0)
  const 终端id = useRef('')
  const 终端启动中 = useRef(false)
  const 终端屏 = useRef<HTMLPreElement | null>(null)
  const 命令输入 = useRef<HTMLInputElement | null>(null)
  const 头区 = useRef<HTMLElement | null>(null)

  const 本会话产物 = useMemo(
    () => 属性.产物.filter((项) => 项.conversationId === 属性.会话id),
    [属性.产物, 属性.会话id]
  )

  const 当前状态 = 属性.任务?.status || ''
  const 状态文案 = 当前状态 || '还没有任务记录'
  const 变更统计 = 变更?.统计 || { 新增数: 0, 修改数: 0, 删除数: 0 }
  const 变更总数 = 变更统计.新增数 + 变更统计.修改数 + 变更统计.删除数
  const 可继续 = 当前状态 === '运行中' || 当前状态 === '等待输入'
  const 可重试 = 当前状态 === '失败' || 当前状态 === '已停止'
  const 进程根 = (根目录 || 属性.工作区 || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const 相关终端会话 = 进程根
    ? 终端会话们.filter((项) => {
        const 项根 = 项.根目录.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
        return 项根 === 进程根 || 项根.startsWith(`${进程根}/`)
      })
    : 终端会话们

  const 技能们 = useMemo(() => {
    const 计 = new Map<string, number>()
    for (const 步 of 属性.任务?.steps || []) {
      const 名 = String(步.tool || '').trim()
      if (!名) continue
      计.set(名, (计.get(名) || 0) + 1)
    }
    return [...计.entries()].map(([名, 次数]) => ({ 名, 次数 })).sort((甲, 乙) => 乙.次数 - 甲.次数)
  }, [属性.任务])

  function 提示一下(文本: string): void {
    设提示(文本)
    window.setTimeout(() => 设提示((旧) => (旧 === 文本 ? '' : 旧)), 2400)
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
      `当前会话工作区：${根目录 || 属性.工作区 || '未设置'}`,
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

  async function 刷新变更(令牌?: number): Promise<void> {
    if (!属性.会话id) return
    const 当前令牌 = 令牌 ?? ++请求号.current
    try {
      const 值 = await 桥.任务.工作区变更(属性.会话id)
      if (当前令牌 === 请求号.current) 设变更(值)
    } catch (错误) {
      if (当前令牌 === 请求号.current) 设提示(`读取变更失败：${错误文本(错误)}`)
    }
  }

  async function 刷新树(): Promise<void> {
    if (!属性.会话id) return
    设树载入(true)
    设树提示('')
    try {
      const 值 = await 桥.任务.工作区树(属性.会话id, 根目录 || 属性.工作区, '')
      if (值.ok) {
        设根目录(值.根目录)
        设根项(值.节点)
        设展开({})
        设根展开(true)
        if (值.截断) 设树提示('目录项超过 600，只显示前 600 项')
      } else {
        设根项([])
        设树提示(值.message || '读取工作区失败')
      }
    } catch (错误) {
      设树提示(`读取工作区失败：${错误文本(错误)}`)
    } finally {
      设树载入(false)
    }
  }

  async function 刷新终端会话(): Promise<void> {
    try {
      设终端会话们(await 桥.任务.终端会话())
    } catch {
      // 会话列表失败不打断主界面；终端页会显示更具体的错误
    }
  }

  async function 刷新全部(): Promise<void> {
    if (!属性.会话id) return
    const 令牌 = ++请求号.current
    设载入(true)
    await 刷新变更(令牌)
    if (令牌 === 请求号.current) 设载入(false)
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
      const 值 = await 桥.任务.工作区树(属性.会话id, 根目录, 节点.相对路径)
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

  async function 打开预览(路径: string): Promise<void> {
    if (!路径) return
    const 令牌 = ++预览号.current
    设预览路径(路径)
    设预览开(true)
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

  function 关闭预览(): void {
    预览号.current += 1
    设预览开(false)
    设预览全屏(false)
    设预览(null)
    设预览路径('')
    设载入文件(false)
  }

  async function 新建条目(): Promise<void> {
    if (!新条目) return
    const 名称 = 新条目名.trim().replace(/^[\\/]+/, '')
    if (!名称) {
      设新条目错('名称不能为空')
      return
    }
    设新条目中(true)
    设新条目错('')
    try {
      const 值 = await 桥.任务.新建工作区条目(属性.会话id, 根目录, 名称, 新条目.目录)
      if (!值.ok) {
        设新条目错(值.message)
        return
      }
      设新条目(null)
      设新条目名('')
      提示一下(新条目.目录 ? '文件夹已创建' : '文件已创建')
      await 刷新树()
      if (!新条目.目录) await 打开预览(值.路径)
    } catch (错误) {
      设新条目错(错误文本(错误))
    } finally {
      设新条目中(false)
    }
  }

  async function 让AI看文件(节点: 工作区树节点): Promise<void> {
    const 路径 = 拼路径(根目录, 节点.相对路径)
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
      `请快速读懂这个工作区目录：${根目录 || 属性.工作区}`,
      列表 ? `当前根目录内容：\n${列表}` : '目录为空或暂未读取到内容。',
      '请判断项目类型、入口和主要模块，指出最值得先看的 3 个文件；不要泛泛而谈。'
    ].join('\n\n'))
  }

  function 让AI看变更(): void {
    const 列表 = (变更?.变更 || []).slice(0, 40).map((项) => `- [${项.类型}] ${项.相对路径}${项.二进制 ? '（二进制）' : ''}`).join('\n')
    交给AI([
      `请审阅本轮工作区变更（${变更总数} 个文件）：`,
      列表 || '还没有读取到变更。',
      `工作区：${根目录 || 属性.工作区}`,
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
    设终端错('')
    try {
      let 根 = 根目录
      if (!根) {
        const 值 = await 桥.任务.工作区树(属性.会话id, 属性.工作区, '')
        if (!值.ok) throw new Error(值.message || '还没有可用的工作目录')
        根 = 值.根目录
        设根目录(值.根目录)
        设根项(值.节点)
      }
      const 会话们 = await 桥.任务.终端会话()
      设终端会话们(会话们)
      const 已有 = 会话们.find((项) => 项.根目录.toLowerCase() === 根.toLowerCase() && !项.忙碌)
      if (已有) {
        终端id.current = 已有.id
        const 会话: 编码Shell会话 = { id: 已有.id, 根目录: 已有.根目录, 程序: 已有.程序, 启动时间: 已有.启动时间 }
        设终端(会话)
        设终端输出((旧) => `${旧}${旧 ? '\n' : ''}已连接已有终端\n`)
        return 会话
      }
      const 会话 = await 桥.任务.终端启动(属性.会话id, 根)
      终端id.current = 会话.id
      设终端(会话)
      设终端输出((旧) => `${旧}${旧 ? '\n' : ''}终端已就绪 · ${会话.程序}\n`)
      await 刷新终端会话()
      return 会话
    } catch (错误) {
      设终端错(错误文本(错误))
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
      设终端实时('')
      设终端输出('')
    }
    await 启动终端()
  }

  async function 关闭终端(): Promise<void> {
    if (!终端) return
    const id = 终端.id
    设终端(null)
    终端id.current = ''
    设终端实时('')
    设终端输出((旧) => `${旧}${旧 ? '\n' : ''}终端已关闭\n`)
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
    设终端实时('')
    设终端输出((旧) => `${旧}${旧 ? '\n' : ''}${会话?.程序.includes('powershell') ? 'PS' : '$'} ${根目录}> ${命令}\n`)
    设终端历史((旧) => [...旧.filter((项) => 项 !== 命令), 命令].slice(-50))
    设历史序(-1)
    try {
      const 结果 = await 桥.任务.终端执行(会话.id, 命令, 300000)
      设终端输出((旧) => `${旧}${结果.输出 || '(无输出)'}\n[退出码 ${结果.退出码 ?? '未知'} · ${结果.耗时毫秒}ms${结果.是否超时 ? ' · 超时' : ''}]\n`)
      if (!结果.ok) 设终端错(结果.说明)
    } catch (错误) {
      设终端错(错误文本(错误))
      设终端输出((旧) => `${旧}[执行失败] ${错误文本(错误)}\n`)
    } finally {
      设终端实时('')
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
        `我在工作区「${根目录}」的 ${终端?.程序 || 'PowerShell'} 终端里操作。`,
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
      `工作区：${根目录}`,
      `终端：${终端?.程序 || '未知'}`,
      `最近输出：\n${尾段}`
    ].join('\n\n'))
  }

  useEffect(() => {
    请求号.current += 1
    预览号.current += 1
    设变更(null)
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
    设终端输出('')
    设终端实时('')
    设终端错('')
    设终端忙(false)
    终端id.current = ''
    void 刷新全部()
    void 刷新终端会话()
    // 只在本会话或工作目录变化时重置；任务状态刷新不能把正在使用的终端一起清掉
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [属性.会话id, 属性.工作区])

  useEffect(() => {
    if (!属性.会话id) return
    void 刷新变更()
    // 任务进入新状态时同步变更；不重置终端和文件树
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [属性.任务?.id, 属性.任务?.status])

  useEffect(() => {
    if (视图 === '工作空间') void 刷新树()
    if (视图 === '终端' && !终端) void 启动终端()
    if (视图 === '概览') void 刷新终端会话()
    // 切换视图时按需取数
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [视图, 属性.会话id, 属性.工作区])

  useEffect(() => {
    const 取消 = 桥.任务.终端输出((事件) => {
      if (事件.id !== 终端id.current) return
      设终端实时((旧) => (旧 + 事件.文本).slice(-24000))
    })
    return 取消
  }, [])

  useEffect(() => {
    if (视图 !== '概览') return
    const 计时 = window.setInterval(() => void 刷新终端会话(), 5000)
    return () => window.clearInterval(计时)
    // 只在概览常驻时轮询后台进程
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [视图, 属性.会话id])

  useEffect(() => {
    if (!头菜单) return
    const 点外 = (事件: MouseEvent) => {
      const 目标 = 事件.target instanceof Node ? 事件.target : null
      if (目标 && 头区.current?.contains(目标)) return
      设头菜单(false)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设头菜单(false)
    }
    window.addEventListener('pointerdown', 点外)
    window.addEventListener('keydown', 按键)
    return () => {
      window.removeEventListener('pointerdown', 点外)
      window.removeEventListener('keydown', 按键)
    }
  }, [头菜单])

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

  function 渲染树节点(节点: 工作区树节点, 深度: number) {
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
            else void 打开预览(拼路径(根目录, 节点.相对路径))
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

  const 标题 = 视图信息[视图]
  const 终端提示符 = 终端?.程序.includes('powershell') ? 'PS' : '$'

  return (
    <aside className="x-结果区 x-结果新版" data-放大={放大 ? '是' : '否'} data-视图={视图} aria-label="工作区">
      <header className="x-结果头-新" ref={头区}>
        <div className="x-结果视图">
          <button
            type="button"
            className="x-结果视图主"
            aria-haspopup="menu"
            aria-expanded={头菜单}
            onClick={() => 设头菜单((旧) => !旧)}
          >
            <span className="x-结果视图图"><图标 名={标题.图标} 尺寸={15} /></span>
            <strong>{标题.名}</strong>
            <span className="x-结果视图箭"><图标 名="下" 尺寸={12} /></span>
          </button>
          {头菜单 ? (
            <div className="x-结果菜单" role="menu" aria-label="切换结果视图">
              {(Object.keys(视图信息) as 视图[]).map((项) => (
                <button
                  key={项}
                  type="button"
                  role="menuitemradio"
                  aria-checked={视图 === 项}
                  data-选={视图 === 项 ? '是' : '否'}
                  onClick={() => {
                    设视图(项)
                    设头菜单(false)
                  }}
                >
                  <span className="x-结果菜单图"><图标 名={视图信息[项].图标} 尺寸={14} /></span>
                  <span>{视图信息[项].名}</span>
                  {项 === '工作空间' && 变更总数 ? <span className="x-结果菜单数">{变更总数}</span> : null}
                  {视图 === 项 ? <span className="x-结果菜单勾"><图标 名="检查" 尺寸={13} /></span> : null}
                </button>
              ))}
              <div className="x-结果菜单分" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  设头菜单(false)
                  设视图('工作空间')
                  设新条目({ 目录: false })
                  设新条目名('')
                  设新条目错('')
                }}
              >
                <span className="x-结果菜单图"><图标 名="加" 尺寸={14} /></span>
                <span>在工作区新建文件</span>
              </button>
              {属性.on打开任务页 ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    设头菜单(false)
                    属性.on打开任务页?.()
                  }}
                >
                  <span className="x-结果菜单图"><图标 名="概览" 尺寸={14} /></span>
                  <span>打开任务页与模板</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="x-结果头钮">
          <button
            type="button"
            className="x-结果图标钮"
            title="新建文件"
            onClick={() => {
              设视图('工作空间')
              设工作台签('文件')
              设新条目({ 目录: false })
              设新条目名('')
              设新条目错('')
            }}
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
          <button type="button" className="x-结果图标钮" title="收起工作区" onClick={属性.on收起}>
            <图标 名="收起" 尺寸={14} />
          </button>
        </div>
      </header>

      {视图 !== '客卿' && 视图 !== '终端' ? (
        <div className="x-结果状态条-新">
          <span className="x-状态点" data-态={状态色[状态文案] || 'idle'} />
          <span className="x-结果状态文">{状态文案}</span>
          {属性.任务 ? <span className="x-结果时间">{时间(属性.任务.startedAt)}</span> : null}
          <span className="x-结果状态垫" />
          {根目录 || 属性.工作区 ? (
            <button
              type="button"
              className="x-结果路径-新"
              title={根目录 || 属性.工作区}
              onClick={() => void 桥.系统.打开路径(根目录 || 属性.工作区).catch((错误) => 提示一下(`打开工作区失败：${错误文本(错误)}`))}
            >
              {取末段(根目录 || 属性.工作区)}
            </button>
          ) : (
            <button type="button" className="x-结果路径-新" onClick={属性.on选择工作区}>选择工作区</button>
          )}
          {可继续 ? (
            <button type="button" className="x-结果小主" disabled={操作中} onClick={() => void 操作任务('继续')}>继续</button>
          ) : null}
          {可重试 ? (
            <button type="button" className="x-结果小主" disabled={操作中} onClick={() => void 操作任务('重试')}>重试</button>
          ) : null}
        </div>
      ) : null}

      {提示 ? <div className="x-结果提示-新" role="status">{提示}</div> : null}

      {视图 === '概览' ? (
        <div className="x-结果体-新">
          <div className="x-概览头卡">
            <div className="x-概览头文">
              <span className="x-概览眉">当前任务</span>
              <strong title={属性.任务?.goal || ''}>{属性.任务?.goal || '等待第一条任务'}</strong>
              <span className="x-概览摘要">{属性.任务?.summary || '发送一条需要执行的指令后，这里会展开计划、产物、技能和后台进程。'}</span>
            </div>
            <div className="x-概览头作">
              <button type="button" className="x-结果AI钮" onClick={() => 交给AI(`请分析当前任务的整体进展：\n\n${任务上下文('请判断下一步最值得做什么，并指出风险。')}`)}>
                <图标 名="AI" 尺寸={13} />分析进展
              </button>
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
            </div>
          </div>

          <section className="x-概览段">
            <div className="x-概览段头">
              <span className="x-概览段题"><span className="x-概览段图"><图标 名="检查" 尺寸={14} /></span>任务进度</span>
              <span className="x-概览段数">{属性.任务?.plan.length ? `${属性.任务.plan.filter((步) => 步.状态 === 'completed').length}/${属性.任务.plan.length}` : 属性.任务?.stepsCount || 0}</span>
            </div>
            {属性.任务?.plan.length ? (
              <ol className="x-进度列">
                {属性.任务.plan.map((步, 序) => {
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
            ) : (
              <div className="x-概览空">
                {属性.任务 ? '这一轮没有生成执行计划；简单问答不会拆步骤。' : '还没有任务记录。'}
              </div>
            )}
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
          </section>

          <section className="x-概览段">
            <div className="x-概览段头">
              <span className="x-概览段题"><span className="x-概览段图"><图标 名="文件" 尺寸={14} /></span>产物清单</span>
              <span className="x-概览段数">{本会话产物.length}</span>
            </div>
            {本会话产物.length ? (
              <div className="x-产物列">
                {本会话产物.map((项) => {
                  const 名 = 项.path.split(/[\\/]/).pop() || 项.path
                  return (
                    <div key={项.id} className="x-产物行">
                      <button type="button" className="x-产物主" title={项.path} onClick={() => void 打开预览(项.path)}>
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
            ) : <div className="x-概览空">还没有产物。执行会写文件的任务后，产物会出现在这里。</div>}
          </section>

          <section className="x-概览段">
            <div className="x-概览段头">
              <span className="x-概览段题"><span className="x-概览段图"><图标 名="AI" 尺寸={14} /></span>技能清单</span>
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
            ) : <div className="x-概览空">本轮尚未使用工具或技能。</div>}
          </section>

          <section className="x-概览段">
            <div className="x-概览段头">
              <span className="x-概览段题"><span className="x-概览段图"><图标 名="终端" 尺寸={14} /></span>后台进程</span>
              <span className="x-概览段数">{相关终端会话.length}</span>
            </div>
            {相关终端会话.length ? (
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
            ) : <div className="x-概览空">暂无活跃进程。打开终端后，这里会显示会话与正在执行的命令。</div>}
            <div className="x-概览脚作">
              <button type="button" className="x-结果AI钮" onClick={() => 交给AI(`请分析当前后台进程与终端会话：\n${相关终端会话.map((项) => `- ${项.忙碌 ? '运行中' : '空闲'} · ${项.根目录} · ${项.当前命令 || '无命令'}`).join('\n') || '无'}\n\n${任务上下文('判断是否有卡住的进程、重复终端或需要清理的会话。')}`)}>
                <图标 名="AI" 尺寸={13} />分析进程
              </button>
              <button type="button" className="x-结果小钮-新" onClick={() => { 设视图('终端'); void 启动终端() }}>打开终端</button>
            </div>
          </section>
        </div>
      ) : null}

      {视图 === '工作空间' ? (
        <div className="x-工作台-新">
          <div className="x-工作台路">
            <span className="x-工作台路径" title={根目录 || 属性.工作区 || '跟随全局工作区'}>
              <图标 名="文件夹" 尺寸={13} />
              <span>{根目录 || 属性.工作区 || '跟随全局工作区'}</span>
            </span>
            <div className="x-工作台路钮">
              <button type="button" title="复制路径" disabled={!根目录 && !属性.工作区} onClick={() => 复制(根目录 || 属性.工作区, '工作区路径')}>
                <图标 名="复制" 尺寸={13} />
              </button>
              <button type="button" title="新建文件" onClick={() => { 设新条目({ 目录: false }); 设新条目名(''); 设新条目错('') }}>
                <图标 名="文件" 尺寸={13} />
              </button>
              <button type="button" title="新建文件夹" onClick={() => { 设新条目({ 目录: true }); 设新条目名(''); 设新条目错('') }}>
                <图标 名="文件夹" 尺寸={13} />
              </button>
              <button type="button" title="刷新" onClick={() => void 刷新树()}>
                <图标 名="刷新" 尺寸={13} />
              </button>
            </div>
          </div>

          <div className="x-工作台签">
            <button type="button" data-选={工作台签 === '文件' ? '是' : '否'} onClick={() => 设工作台签('文件')}>文件</button>
            <button type="button" data-选={工作台签 === '变更' ? '是' : '否'} onClick={() => { 设工作台签('变更'); void 刷新变更() }}>
              变更{变更总数 ? <span className="x-工作台签数">{变更总数}</span> : null}
            </button>
            <span className="x-工作台签垫" />
            <button type="button" className="x-工作台终端钮" onClick={() => 设视图('终端')}>
              <图标 名="终端" 尺寸={13} />终端
            </button>
          </div>

          {工作台签 === '文件' ? (
            <div className="x-文件树">
              <div className="x-文件树头">
                <span>{树载入 ? '正在读取…' : 树提示 || `${根项.length} 项`}</span>
                <button type="button" className="x-树头AI" onClick={让AI看目录} disabled={!根目录 && !属性.工作区}>
                  <图标 名="AI" 尺寸={12} />读懂目录
                </button>
                <button type="button" onClick={() => void 桥.系统.打开路径(根目录 || 属性.工作区).catch((错误) => 提示一下(`打开失败：${错误文本(错误)}`))} disabled={!根目录 && !属性.工作区}>
                  <图标 名="打开" 尺寸={12} />系统打开
                </button>
              </div>
              {根目录 || 属性.工作区 ? (
                <div className="x-树根">
                  <div className="x-树根行" onClick={() => 设根展开((旧) => !旧)}>
                    <span className="x-树箭" data-开={根展开 ? '是' : '否'}><图标 名={根展开 ? '下' : '右'} 尺寸={12} /></span>
                    <span className="x-树根图"><图标 名="文件夹" 尺寸={15} /></span>
                    <strong>{取末段(根目录 || 属性.工作区)}</strong>
                    <span className="x-树根数">{根项.length}</span>
                  </div>
                  {根展开 ? (
                    <div className="x-树子">
                      {根项.length ? 根项.map((项) => 渲染树节点(项, 0)) : <div className="x-树空">{树载入 ? '正在读取…' : '目录为空，或没有权限读取'}</div>}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="x-结果空-新">
                  <strong>还没有工作目录</strong>
                  <span>给当前会话选择一个目录后，这里会出现真实文件树；终端也会绑定到同一个目录。</span>
                  <button type="button" className="x-结果主钮" onClick={属性.on选择工作区}>选择工作目录</button>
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
              {变更?.ok && 变更.变更.length ? (
                <div className="x-变更列-新">
                  {变更.变更.map((项) => (
                    <details key={项.相对路径} className="x-变更加-新" data-类={项.类型}>
                      <summary>
                        <span className="x-变更标-新" data-类={项.类型}>{项.类型}</span>
                        <span className="x-变更路-新" title={项.相对路径}>{项.相对路径}</span>
                        <button
                          type="button"
                          className="x-变更撤销-新"
                          title={`只撤销 ${项.相对路径} 本轮的改动`}
                          disabled={撤销中 === 项.相对路径}
                          onClick={(事件) => {
                            事件.preventDefault()
                            事件.stopPropagation()
                            void 撤销文件(项.相对路径)
                          }}
                        >
                          {撤销中 === 项.相对路径 ? '撤销中…' : '撤销'}
                        </button>
                      </summary>
                      {!项.二进制 ? (
                        <div className="x-变更差-新">
                          {项.前内容 !== null ? (
                            <div className="x-变更前-新">
                              <span>修改前</span>
                              {差异行(项.前内容).map((行, 序) => <code key={序}>{行 || ' '}</code>)}
                            </div>
                          ) : null}
                          {项.后内容 !== null ? (
                            <div className="x-变更后-新">
                              <span>修改后</span>
                              {差异行(项.后内容).map((行, 序) => <code key={序}>{行 || ' '}</code>)}
                            </div>
                          ) : null}
                        </div>
                      ) : <div className="x-概览空">二进制文件只记录变化，不展示文本差异。</div>}
                    </details>
                  ))}
                </div>
              ) : <div className="x-结果空-新">{变更?.message || '还没有可对比的变更'}</div>}
            </div>
          )}
        </div>
      ) : null}

      {视图 === '终端' ? (
        <div className="x-终端页-新">
          <div className="x-终端条">
            <span className="x-终端点" data-忙={终端忙 ? '是' : '否'} data-开={终端 ? '是' : '否'} />
            <span className="x-终端根" title={终端?.根目录 || 根目录 || 属性.工作区}>
              {终端?.根目录 || 根目录 || 属性.工作区 || '未绑定工作区'}
            </span>
            <span className="x-终端垫" />
            <button type="button" title="重启终端" disabled={终端忙} onClick={() => void 重启终端()}>
              <图标 名="刷新" 尺寸={13} />
            </button>
            <button type="button" title="清屏" onClick={() => { 设终端输出(''); 设终端实时(''); 设终端错('') }}>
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
            <span className="x-终端提示符" title={终端?.根目录 || 根目录}>{终端提示符}&gt;</span>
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
                  设终端输出('')
                  设终端实时('')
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
            <button type="button" onClick={() => 交给AI(`请解释以下终端输出并给出可执行的下一步：\n\n${(终端输出 + 终端实时).slice(-6000)}\n\n工作区：${根目录}`)} disabled={!终端输出 && !终端实时}>
              <图标 名="AI" 尺寸={12} />解释输出
            </button>
            <button type="button" onClick={() => AI用终端('诊断')} disabled={!终端输出 && !终端实时}>
              <图标 名="AI" 尺寸={12} />诊断
            </button>
          </div>
        </div>
      ) : null}

      {视图 === '客卿' ? (
        <div className="x-结果客卿-新">
          <专家团面 嵌入 on打开会话={属性.on打开会话} />
        </div>
      ) : null}

      {新条目 ? (
        <div className="x-结果遮罩-新" role="dialog" aria-modal="true" aria-label={新条目.目录 ? '新建文件夹' : '新建文件'}>
          <div className="x-结果小窗-新">
            <header>
              <strong>{新条目.目录 ? '新建文件夹' : '新建文件'}</strong>
              <button type="button" className="x-结果图标钮" onClick={() => 设新条目(null)} aria-label="关闭">×</button>
            </header>
            <p>在当前工作区创建；可以带相对路径，例如 <code>src/新文件.ts</code>。已有同名条目不会被覆盖。</p>
            <input
              autoFocus
              value={新条目名}
              onChange={(事件) => 设新条目名(事件.target.value)}
              placeholder={新条目.目录 ? '例如 src/components' : '例如 src/新文件.ts'}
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
                <button type="button" className="x-结果图标钮" title="关闭预览" onClick={关闭预览}>×</button>
              </div>
            </header>
            <div className="x-预览体-新">
              {载入文件 ? <div className="x-结果空-新">正在读取文件…</div> : (
                预览 && 预览.类型 === '文本' && !预览纯文本(预览).trim() ? (
                  <div className="x-预览空-新">
                    <strong>这个文件还是空的</strong>
                    <span>可以直接在终端里写入，或交给 AI 起草内容。</span>
                    <button type="button" className="x-结果小主" onClick={() => 交给AI(`请为这个空文件起草内容：${预览路径}\n工作区：${根目录}\n先给出一版可直接写入的完整内容，再说明结构。`)}>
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
    </aside>
  )
}

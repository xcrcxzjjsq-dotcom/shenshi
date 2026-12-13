/**
 * 编排画布（批 B）：把「运行时产物」变成可编辑的资产。
 *
 * 三列：定义列表 / 画布 / 节点检查器。节点可拖动、可增删、可改类型与依赖，
 * 依赖用 SVG 连线表示；运行时就地染色，节点结果随事件增量更新。
 * 仍然只走 window.编排 一个桥，不引旧组件与旧样式。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { 编排节点, 编排定义, 编排运行, 编排节点结果, 编排版本 } from '../../共享/编排'
import { 错误文本 } from './反馈'

const 节点宽 = 188
const 节点高 = 76
const 层距 = 236
const 行距 = 112

/** 没有存过坐标时按拓扑层级摆：层数 = 最长依赖链 */
function 自动布局(节点们: 编排节点[]): Record<string, { x: number; y: number }> {
  const 表 = new Map(节点们.map((项) => [项.id, 项]))
  const 层 = new Map<string, number>()
  const 算 = (id: string, 栈: Set<string>): number => {
    if (层.has(id)) return 层.get(id)!
    if (栈.has(id)) return 0
    const 节点 = 表.get(id)
    if (!节点) return 0
    栈.add(id)
    let 值 = 0
    for (const 依赖 of 节点.依赖) 值 = Math.max(值, 算(String(依赖), 栈) + 1)
    栈.delete(id)
    层.set(id, 值)
    return 值
  }
  节点们.forEach((项) => 算(项.id, new Set()))
  const 每层计数: Record<number, number> = {}
  const 位置表: Record<string, { x: number; y: number }> = {}
  for (const 项 of 节点们) {
    const 层级 = 层.get(项.id) ?? 0
    const 序 = 每层计数[层级] ?? 0
    每层计数[层级] = 序 + 1
    位置表[项.id] = { x: 28 + 层级 * 层距, y: 28 + 序 * 行距 }
  }
  return 位置表
}

function 状态色(状态?: 编排节点结果['状态']): string {
  if (状态 === '已完成') return 'var(--x-主)'
  if (状态 === '运行中') return 'var(--x-橙-11)'
  if (状态 === '等待审批') return 'var(--x-橙-13)'
  if (状态 === '失败') return 'var(--x-危)'
  if (状态 === '已跳过') return '#9a9e97'
  return 'var(--x-线强)'
}

export function 画布(属性: { on关闭: () => void; 嵌入?: boolean; 初始定义id?: string; 初始运行id?: string }) {
  const [定义们, 设定义们] = useState<编排定义[]>([])
  const [定义id, 设定义id] = useState('')
  const [名称, 设名称] = useState('')
  const [说明, 设说明] = useState('')
  const [节点们, 设节点们] = useState<编排节点[]>([])
  const [选中, 设选中] = useState('')
  const [提示, 设提示] = useState('')
  const [输入, 设输入] = useState('')
  const [工具清单, 设工具清单] = useState<{ 名称: string; 说明: string }[]>([])
  const [结果表, 设结果表] = useState<Record<string, 编排节点结果>>({})
  const [, 设运行id] = useState('')
  const [运态, 设运态] = useState('')
  const [运行们, 设运行们] = useState<编排运行[]>([])
  const [回放id, 设回放id] = useState('')
  const [回放进度, 设回放进度] = useState(0)
  const [回放播放, 设回放播放] = useState(false)
  const [版本们, 设版本们] = useState<编排版本[]>([])
  const [版本开, 设版本开] = useState(false)
  /** 正在等人工答复的审批节点；并发审批按到达顺序排队，不互相覆盖 */
  const [待审批们, 设待审批们] = useState<Array<{ 运行id: string; 节点id: string; 名称: string; 说明: string }>>([])
  const 画布框 = useRef<HTMLDivElement | null>(null)
  const 运行id引用 = useRef('')
  const 撤销栈 = useRef<Array<{ 节点们: 编排节点[]; 名称: string }>>([])
  const 重做栈 = useRef<Array<{ 节点们: 编排节点[]; 名称: string }>>([])
  const [可撤销, 设可撤销] = useState(0)
  const [可重做, 设可重做] = useState(0)
  /** 保存/运行进行中：按钮置灰，防止连点造成并发提交 */
  const [保存中, 设保存中] = useState(false)
  const [运行busy, 设运行busy] = useState(false)

  /** 改之前先拍一张，撤销/重做都基于它 */
  const 记一步 = (): void => {
    撤销栈.current.push({ 节点们: 节点们.map((项) => ({ ...项, 依赖: [...项.依赖], 位置: 项.位置 ? { ...项.位置 } : undefined })), 名称 })
    if (撤销栈.current.length > 60) 撤销栈.current.shift()
    重做栈.current = []
    设可撤销(撤销栈.current.length)
    设可重做(0)
  }

  const 套快照 = (快照: { 节点们: 编排节点[]; 名称: string }): void => {
    设节点们(快照.节点们.map((项) => ({ ...项 })))
    设名称(快照.名称)
    // 撤销可能把当时选中的节点一起撤没：选中必须落回一个还存在的节点，否则右侧检查器直接空掉
    设选中((旧) => (快照.节点们.some((项) => 项.id === 旧) ? 旧 : 快照.节点们[0]?.id ?? ''))
  }

  const 撤销 = (): void => {
    const 上一张 = 撤销栈.current.pop()
    if (!上一张) return
    重做栈.current.push({ 节点们: 节点们.map((项) => ({ ...项 })), 名称 })
    套快照(上一张)
    设可撤销(撤销栈.current.length)
    设可重做(重做栈.current.length)
  }

  const 重做 = (): void => {
    const 下一张 = 重做栈.current.pop()
    if (!下一张) return
    撤销栈.current.push({ 节点们: 节点们.map((项) => ({ ...项 })), 名称 })
    套快照(下一张)
    设可撤销(撤销栈.current.length)
    设可重做(重做栈.current.length)
  }

  const 当前 = 定义们.find((项) => 项.id === 定义id) || null
  const 布局 = useMemo(() => 自动布局(节点们), [节点们])
  const 位置 = (节点: 编排节点) => 节点.位置 ?? 布局[节点.id] ?? { x: 28, y: 28 }

  const 装载 = (定义: 编排定义 | null): void => {
    if (!定义) return
    设定义id(定义.id)
    设名称(定义.名称)
    设说明(定义.说明)
    设节点们(定义.节点.map((项) => ({ ...项 })))
    设选中(定义.节点[0]?.id ?? '')
    设结果表({})
    设运行id('')
    设运态('')
    设提示('')
    // 换一张图就是新的编辑上下文，旧的撤销栈、回放和版本面板都不该跨图生效
    撤销栈.current = []
    重做栈.current = []
    设可撤销(0)
    设可重做(0)
    设回放id('')
    设回放进度(0)
    设回放播放(false)
    设版本开(false)
    设版本们([])
    设待审批们([])
    void window.编排.运行.列表(30)
      .then((列表) => {
        const 过滤 = 列表.filter((项) => 项.定义id === 定义.id)
        设运行们(过滤)
        const 目标 = 属性.初始运行id && 过滤.some((项) => 项.id === 属性.初始运行id) ? 属性.初始运行id : ''
        设回放id(目标)
        设回放进度(0)
        设回放播放(false)
      })
      .catch((原因) => 设提示(错误文本(原因)))
  }

  /** 运行结束后把记录拉回来，回放列表才有最新的那条 */
  const 刷新运行记录 = async (定义id值: string): Promise<void> => {
    try {
      const 列表 = await window.编排.运行.列表(30)
      设运行们(列表.filter((项) => 项.定义id === 定义id值))
    } catch (原因) {
      设提示(错误文本(原因))
    }
  }

  const 刷新 = async (选id?: string): Promise<void> => {
    try {
      const 列表 = await window.编排.定义.列表()
      设定义们(列表)
      const 目标 = 选id ? 列表.find((项) => 项.id === 选id) : 列表.find((项) => 项.id === 定义id) || 列表[0]
      装载(目标 ?? null)
    } catch (原因) {
      设提示(错误文本(原因))
    }
  }

  useEffect(() => {
    void 刷新(属性.初始定义id)
    void window.编排.工具清单().then(设工具清单).catch((原因) => 设提示(错误文本(原因)))
    const 停 = window.编排.事件((事件) => {
      if (!事件.运行id) return
      // 启动是长轮询：只认「运行开始」事件，避免上一条运行的迟到节点事件抢走新运行的归属
      if (事件.type === '运行开始' && !运行id引用.current) 运行id引用.current = 事件.运行id
      if (事件.运行id !== 运行id引用.current) return
      if (事件.type === '节点开始' && 事件.节点id) {
        设结果表((旧) => ({
          ...旧,
          [事件.节点id!]: {
            id: 事件.节点id!,
            状态: 事件.状态 === '等待审批' ? '等待审批' : '运行中',
            输出: '',
            耗时毫秒: 0
          }
        }))
      }
      if (事件.type === '节点结束' && 事件.节点id) {
        设待审批们((旧) => 旧.filter((项) => !(项.运行id === 事件.运行id && 项.节点id === 事件.节点id)))
        设结果表((旧) => ({
          ...旧,
          [事件.节点id!]: {
            id: 事件.节点id!,
            状态: 事件.状态 === '失败' ? '失败' : '已完成',
            输出: 事件.输出 || 旧[事件.节点id!]?.输出 || '',
            耗时毫秒: 旧[事件.节点id!]?.耗时毫秒 || 0
          }
        }))
      }
      if (事件.type === '审批请求' && 事件.节点id) {
        设结果表((旧) => ({
          ...旧,
          [事件.节点id!]: { id: 事件.节点id!, 状态: '等待审批', 输出: '', 耗时毫秒: 0 }
        }))
        设待审批们((旧) => {
          if (旧.some((项) => 项.运行id === 事件.运行id && 项.节点id === 事件.节点id)) return 旧
          return [
            ...旧,
            {
              运行id: 事件.运行id!,
              节点id: 事件.节点id!,
              名称: 事件.文字 || 事件.节点id!,
              说明: 事件.审批说明 || '这个节点需要你确认后才能继续'
            }
          ]
        })
        设提示(`等待审批：${事件.文字 || 事件.节点id}`)
      }
      if (事件.type === '审批结果' && 事件.节点id) {
        设待审批们((旧) =>
          旧.filter((项) => !(项.运行id === 事件.运行id && 项.节点id === 事件.节点id))
        )
      }
      if (事件.type === '运行结束') {
        设运态(事件.状态 ?? '已完成')
        设提示(`运行结束：${事件.状态 ?? ''}`)
      }
    })
    return 停
  }, [])

  // 快捷键挂在 window 上：画布是模态面板，打开期间 Ctrl+Z 就是撤销
  const 按键处理 = useRef<(事件: KeyboardEvent) => void>(() => undefined)
  按键处理.current = (事件: KeyboardEvent) => {
    if (!(事件.ctrlKey || 事件.metaKey)) return
    if (事件.key.toLowerCase() === 'z') {
      事件.preventDefault()
      if (事件.shiftKey) 重做()
      else 撤销()
    } else if (事件.key.toLowerCase() === 'y') {
      事件.preventDefault()
      重做()
    }
  }
  useEffect(() => {
    const 监听 = (事件: KeyboardEvent): void => 按键处理.current(事件)
    window.addEventListener('keydown', 监听)
    return () => window.removeEventListener('keydown', 监听)
  }, [])

  // 节点 id 输入用草稿，失焦或回车才提交，避免每敲一个字母就打断引用
  const [id草稿, 设id草稿] = useState('')
  useEffect(() => {
    设id草稿(选中)
  }, [选中])

  /* ------------------------------ 编辑 ------------------------------ */

  const 新节点 = (): 编排节点 => {
    const 序 = 节点们.length + 1
    const id = `节点${序}`
    const 位置 = { x: 28 + Math.floor((节点们.length % 3) * 层距), y: 28 + Math.floor(节点们.length / 3) * 行距 }
    return { id, 名称: `新节点 ${序}`, 类型: '模型', 依赖: [], 提示词: '基于上游输出处理：\n{{输入}}', 位置 }
  }

  const 改节点 = (id: string, 补丁: Partial<编排节点>): void => {
    设节点们((旧) => 旧.map((项) => (项.id === id ? { ...项, ...补丁 } : 项)))
  }

  /** 改节点 id 时，把下游依赖和正文里的 {{旧id}} 一起改掉，避免引用静默失效 */
  const 改节点id = (旧id: string, 新id输入: string): void => {
    const 新id = 新id输入.trim()
    if (!新id || 新id === 旧id) return
    if (节点们.some((项) => 项.id === 新id)) {
      设提示(`节点 id「${新id}」已被占用`)
      return
    }
    记一步()
    const 换引用 = (文本?: string): string | undefined =>
      文本 === undefined ? undefined : 文本.replace(new RegExp(`\\{\\{\\s*${旧id}\\s*\\}\\}`, 'g'), `{{${新id}}}`)
    设节点们((旧) =>
      旧.map((项) => {
        const 改过: 编排节点 = {
          ...项,
          id: 项.id === 旧id ? 新id : 项.id,
          依赖: 项.依赖.map((依赖) => (依赖 === 旧id ? 新id : 依赖)),
          提示词: 换引用(项.提示词),
          参数: 换引用(项.参数)
        }
        return 改过
      })
    )
    设选中((旧) => (旧 === 旧id ? 新id : 旧))
    设提示(`已把 ${旧id} 改为 ${新id}，引用一并更新`)
  }

  const 加节点 = (): void => {
    记一步()
    const 新 = 新节点()
    if (节点们.some((项) => 项.id === 新.id)) 新.id = `${新.id}_${节点们.length}`
    设节点们((旧) => [...旧, 新])
    设选中(新.id)
    设提示('节点已加到画布，记得保存')
  }

  const 加审批节点 = (): void => {
    记一步()
    const 基 = 新节点()
    const 序 = 节点们.length + 1
    let id = `审批${序}`
    while (节点们.some((项) => 项.id === id)) id = `${id}_${节点们.length}`
    const 新: 编排节点 = {
      ...基,
      id,
      名称: `审批 ${序}`,
      类型: '审批',
      依赖: 节点们.length ? [节点们[节点们.length - 1].id] : [],
      提示词: undefined,
      参数: undefined,
      工具: undefined,
      审批说明: '确认上游结果后，再继续执行下游节点。'
    }
    设节点们((旧) => [...旧, 新])
    设选中(新.id)
    设提示('审批节点已加到画布，记得保存')
  }

  const 删节点 = (id: string): void => {
    记一步()
    设节点们((旧) => 旧.filter((项) => 项.id !== id).map((项) => ({ ...项, 依赖: 项.依赖.filter((项2) => 项2 !== id) })))
    设选中((旧) => (旧 === id ? '' : 旧))
  }

  const 保存 = async (): Promise<boolean> => {
    if (保存中) return false
    if (!名称.trim()) {
      设提示('编排名称不能为空')
      return false
    }
    设保存中(true)
    try {
      const 列表 = await window.编排.定义.保存({ id: 定义id, 名称: 名称.trim(), 说明, 节点: 节点们 })
      设定义们(列表)
      const 目标 = 列表.find((项) => 项.id === (定义id || 名称.trim()))
      // 保存不清撤销栈：刚存完也能反悔；只把 id 切到后端确认的那一条
      if (目标) 设定义id(目标.id)
      设提示('已保存')
      return true
    } catch (原因) {
      设提示(错误文本(原因))
      return false
    } finally {
      设保存中(false)
    }
  }

  const 新建 = async (): Promise<void> => {
    try {
      const 序 = 定义们.length + 1
      const 名 = `未命名编排 ${序}`
      const 列表 = await window.编排.定义.保存({
        id: '',
        名称: 名,
        说明: '',
        节点: [{ id: '步骤', 名称: '第一步', 类型: '模型', 依赖: [], 提示词: '{{输入}}', 位置: { x: 28, y: 28 } }]
      })
      设定义们(列表)
      装载(列表.find((项) => 项.名称 === 名) ?? null)
      设提示('已新建，改完点保存')
    } catch (原因) {
      设提示(错误文本(原因))
    }
  }

  const 删定义 = async (): Promise<void> => {
    if (!当前) return
    try {
      const 列表 = await window.编排.定义.删除(当前.id)
      设定义们(列表)
      装载(列表[0] ?? null)
      设提示('已删除这张编排')
    } catch (原因) {
      设提示(错误文本(原因))
    }
  }

  const 运行 = async (): Promise<void> => {
    if (运行busy) return
    if (!当前) {
      设提示('先保存再运行')
      return
    }
    设运行busy(true)
    try {
      // 画布可能改过：先落库，避免跑到旧版本；存不成就别跑旧版本
      if (!await 保存()) return
      设结果表({})
      设待审批们([])
      设运态('运行中')
      设提示('已启动，节点会就地染色')
      // 每次新运行都要重新认领「运行开始」事件；否则第二条运行会被上一条的 id 过滤掉
      运行id引用.current = ''
      设运行id('')
      const 运行结果 = await window.编排.运行.启动(定义id, '手动', 输入)
      运行id引用.current = 运行结果.id
      设运行id(运行结果.id)
      设结果表(运行结果.节点结果)
      设运态(运行结果.状态)
      设提示(`运行结束：${运行结果.状态}`)
      await 刷新运行记录(定义id)
    } catch (原因) {
      设提示(错误文本(原因))
    } finally {
      设运行busy(false)
    }
  }

  const 停止运行 = async (): Promise<void> => {
    const id = 运行id引用.current
    if (!id) {
      设提示('当前没有可停止的运行')
      return
    }
    try {
      const 结果 = await window.编排.运行.停止(id)
      设提示(结果.文字)
    } catch (原因) {
      设提示(错误文本(原因))
    }
  }

  const 答复审批 = async (通过: boolean): Promise<void> => {
    const 当前审批 = 待审批们[0]
    if (!当前审批) return
    try {
      const 结果 = await window.编排.运行.审批(
        当前审批.运行id,
        当前审批.节点id,
        通过,
        ''
      )
      if (!结果.ok) {
        设提示(结果.文字)
        return
      }
      // 只有主进程确认收下答复才出队；失败时保留这一条，允许用户重试
      设待审批们((旧) => 旧.filter((项) => !(项.运行id === 当前审批.运行id && 项.节点id === 当前审批.节点id)))
      设提示(通过 ? '已通过，运行继续' : '已驳回，下游节点会跳过')
      await 刷新运行记录(定义id)
    } catch (原因) {
      设提示(错误文本(原因))
    }
  }

  const 打开版本 = async (): Promise<void> => {
    try {
      const 列表 = await window.编排.定义.版本(定义id)
      设版本们(列表)
      设版本开(true)
      设提示(列表.length ? `共 ${列表.length} 份历史` : '还没有历史版本，改完保存一次才会有')
    } catch (原因) {
      设提示(错误文本(原因))
    }
  }

  const 回滚 = async (版本id: string): Promise<void> => {
    try {
      const 列表 = await window.编排.定义.回滚(版本id)
      设定义们(列表)
      const 目标 = 列表.find((项) => 项.id === 定义id) ?? 列表[0] ?? null
      装载(目标)
      设提示('已回滚到该版本；回滚前的内容也留了一份历史')
    } catch (原因) {
      设提示(错误文本(原因))
    }
  }

  /* ------------------------------ 拖拽 ------------------------------ */

  const 拖 = useRef<{ id: string; 起点x: number; 起点y: number; 原位x: number; 原位y: number } | null>(null)

  const 按下 = (事件: React.PointerEvent, 节点: 编排节点): void => {
    if ((事件.target as HTMLElement).closest('button')) return
    事件.currentTarget.setPointerCapture(事件.pointerId)
    记一步()
    const 位 = 位置(节点)
    拖.current = { id: 节点.id, 起点x: 事件.clientX, 起点y: 事件.clientY, 原位x: 位.x, 原位y: 位.y }
  }

  const 移动 = (事件: React.PointerEvent): void => {
    const 状 = 拖.current
    if (!状) return
    const 新x = Math.max(0, Math.round(状.原位x + 事件.clientX - 状.起点x))
    const 新y = Math.max(0, Math.round(状.原位y + 事件.clientY - 状.起点y))
    改节点(状.id, { 位置: { x: 新x, y: 新y } })
  }

  const 松开 = (): void => {
    拖.current = null
  }

  const 选中节点 = 节点们.find((项) => 项.id === 选中) ?? null

  /* ------------------------------ 回放 ------------------------------ */

  const 回放运行 = 运行们.find((项) => 项.id === 回放id) ?? null
  const 回放总时长 = useMemo(() => {
    if (!回放运行) return 0
    let 末 = 回放运行.开始时间
    for (const 项 of Object.values(回放运行.节点结果)) 末 = Math.max(末, 项.结束于 ?? 项.开始于 ?? 回放运行.开始时间)
    return Math.max(1000, 末 - 回放运行.开始时间)
  }, [回放运行])

  /** 按回放进度把节点结果切成「还没跑 / 跑着 / 已出结果」 */
  const 回放表 = useMemo<Record<string, 编排节点结果> | null>(() => {
    if (!回放运行) return null
    const 表: Record<string, 编排节点结果> = {}
    for (const 项 of Object.values(回放运行.节点结果)) {
      if (!项.开始于) {
        // 老运行没记时间戳，只能显示终态
        表[项.id] = 项
        continue
      }
      const 起 = 项.开始于 - 回放运行.开始时间
      const 止 = (项.结束于 ?? 项.开始于) - 回放运行.开始时间
      if (回放进度 >= 止) 表[项.id] = 项
      else if (回放进度 >= 起) 表[项.id] = { id: 项.id, 状态: '运行中', 输出: '', 耗时毫秒: 0, 开始于: 项.开始于 }
    }
    return 表
  }, [回放运行, 回放进度])

  const 显示表 = 回放表 ?? 结果表

  useEffect(() => {
    if (!回放播放 || !回放运行) return
    const 计时 = setInterval(() => {
      设回放进度((旧) => {
        const 新 = 旧 + 100
        if (新 >= 回放总时长) {
          设回放播放(false)
          return 回放总时长
        }
        return 新
      })
    }, 100)
    return () => clearInterval(计时)
  }, [回放播放, 回放运行, 回放总时长])

  /* ------------------------------ 渲染 ------------------------------ */

  const 当前审批 = 待审批们[0]
  const 审批余量 = 待审批们.length > 1 ? 待审批们.length - 1 : 0

  const 内容 = (
      <div className="x-画布" onClick={(事件) => 事件.stopPropagation()}>
        <div className="x-画布头">
          <select className="x-输入小" value={定义id} onChange={(事件) => void 刷新(事件.target.value)}>
            {定义们.map((项) => (
              <option key={项.id} value={项.id}>
                {项.名称}
              </option>
            ))}
          </select>
          <input className="x-输入小" value={名称} onChange={(事件) => 设名称(事件.target.value)} placeholder="编排名称" />
          <input className="x-输入小 x-画布输入" value={输入} onChange={(事件) => 设输入(事件.target.value)} placeholder="本次输入（可空，节点里写 {{输入}} 取它）" />
          <span className="x-小字 x-画布提示">{提示}</span>
          <div className="x-画布头钮">
            <button type="button" className="x-按钮" disabled={可撤销 === 0} onClick={撤销} title="Ctrl+Z">
              撤销
            </button>
            <button type="button" className="x-按钮" disabled={可重做 === 0} onClick={重做} title="Ctrl+Shift+Z">
              重做
            </button>
            <button type="button" className="x-按钮" onClick={() => void 新建()}>
              新建
            </button>
            <button type="button" className="x-按钮" disabled={保存中} onClick={() => void 保存()}>
              {保存中 ? '保存中…' : '保存'}
            </button>
            <button
              type="button"
              className="x-按钮"
              disabled={运态 === '运行中' || 运行busy}
              onClick={() => void 运行()}
            >
              {运态 === '运行中' || 运行busy ? '运行中…' : '运行'}
            </button>
            <button
              type="button"
              className="x-按钮"
              disabled={运态 !== '运行中' && !运行busy}
              onClick={() => void 停止运行()}
              title="停止当前运行；等待审批的节点会被立即中断"
            >
              停止
            </button>
            <button type="button" className="x-按钮" onClick={() => void 打开版本()}>
              版本
            </button>
            <button type="button" className="x-按钮" onClick={() => void 删定义()}>
              删除定义
            </button>
            <button type="button" className="x-按钮" onClick={属性.on关闭}>
              关闭
            </button>
          </div>
        </div>

        <div className="x-回放条">
          <span className="x-小字">运行记录</span>
          <select
            className="x-输入小 x-回放选"
            value={回放id}
            onChange={(事件) => {
              设回放id(事件.target.value)
              设回放进度(0)
              设回放播放(false)
            }}
          >
            <option value="">实时（不回放）</option>
            {运行们.map((项) => (
              <option key={项.id} value={项.id}>
                {new Date(项.开始时间).toLocaleTimeString('zh-CN', { hour12: false })} · {项.状态} · {项.来源} ·{' '}
                {Object.keys(项.节点结果).length} 节点
              </option>
            ))}
          </select>
          {回放运行 ? (
            <>
              <button type="button" className="x-按钮" onClick={() => 设回放播放(!回放播放)}>
                {回放播放 ? '暂停' : '播放'}
              </button>
              <input
                className="x-回放滑"
                type="range"
                min={0}
                max={回放总时长}
                step={50}
                value={回放进度}
                onChange={(事件) => {
                  设回放播放(false)
                  设回放进度(Number(事件.target.value))
                }}
              />
              <span className="x-回放秒">
                {(回放进度 / 1000).toFixed(1)}s / {(回放总时长 / 1000).toFixed(1)}s
              </span>
            </>
          ) : (
            <span className="x-小字">选一条历史运行，按节点时间回放</span>
          )}
        </div>

        {当前审批 ? (
          <div className="x-画布审批" role="alert" aria-live="polite">
            <div className="x-画布审批文">
              <span className="x-画布审批题">等待审批 · {当前审批.名称}</span>
              <span className="x-小字 x-画布审批说明">{当前审批.说明}</span>
            </div>
            {审批余量 ? <span className="x-画布审批余">后面还有 {审批余量} 个</span> : null}
            <div className="x-画布审批钮">
              <button type="button" className="x-按钮" data-危="是" onClick={() => void 答复审批(false)}>
                驳回
              </button>
              <button type="button" className="x-按钮" data-主="是" onClick={() => void 答复审批(true)}>
                通过并继续
              </button>
            </div>
          </div>
        ) : null}

        <div className="x-画布体">
          <div className="x-画布左">
            <span className="x-小字">编排资产</span>
            {定义们.map((项) => (
              <button
                key={项.id}
                type="button"
                className="x-定义项"
                data-选={项.id === 定义id ? '是' : '否'}
                onClick={() => void 刷新(项.id)}
              >
                <span>{项.名称}</span>
                <span className="x-小字">{项.节点.length} 节点</span>
              </button>
            ))}
            <button type="button" className="x-按钮 x-新建" onClick={() => void 新建()}>
              新建编排
            </button>
            <button type="button" className="x-按钮" onClick={() => void 打开版本()}>
              版本历史{版本们.length ? ` · ${版本们.length}` : ''}
            </button>
            {版本开 ? (
              <div className="x-版本列表">
                {版本们.length === 0 ? <span className="x-小字">还没有历史版本</span> : null}
                {版本们.map((项) => (
                  <button key={项.id} type="button" className="x-版本项" onClick={() => void 回滚(项.id)} title="回滚到这个版本">
                    <span>
                      {new Date(项.时间).toLocaleString('zh-CN', {
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false
                      })}
                    </span>
                    <span className="x-小字">{项.节点.length} 节点</span>
                  </button>
                ))}
                <button type="button" className="x-按钮" onClick={() => 设版本开(false)}>
                  收起
                </button>
              </div>
            ) : null}
            <span className="x-小字 x-画布注">{说明 || '拖动节点改位置，右侧改配置'}</span>
          </div>

          <div className="x-画布中" ref={画布框} onPointerMove={移动} onPointerUp={松开} onPointerCancel={松开}>
            <svg className="x-连线层" width="100%" height="100%">
              {节点们.flatMap((节点) =>
                节点.依赖.map((依赖) => {
                  const 上游 = 节点们.find((项) => 项.id === 依赖)
                  if (!上游) return null
                  const 甲 = 位置(上游)
                  const 乙 = 位置(节点)
                  const 起x = 甲.x + 节点宽
                  const 起y = 甲.y + 节点高 / 2
                  const 止x = 乙.x
                  const 止y = 乙.y + 节点高 / 2
                  return (
                    <path
                      key={`${上游.id}-${节点.id}`}
                      d={`M ${起x} ${起y} C ${起x + 40} ${起y}, ${止x - 40} ${止y}, ${止x} ${止y}`}
                      stroke="var(--x-线强)"
                      strokeWidth={1.2}
                      fill="none"
                    />
                  )
                })
              )}
            </svg>

            {节点们.map((节点) => {
              const 位 = 位置(节点)
              const 结果 = 显示表[节点.id]
              return (
                <div
                  key={节点.id}
                  className="x-节点"
                  data-选={选中 === 节点.id ? '是' : '否'}
                  style={{ left: 位.x, top: 位.y, width: 节点宽, height: 节点高 }}
                  onPointerDown={(事件) => 按下(事件, 节点)}
                  onClick={() => 设选中(节点.id)}
                >
                  <div className="x-节点顶">
                    <span className="x-节点名">{节点.名称}</span>
                    <span className="x-节点型" data-型={节点.类型}>
                      {节点.类型}
                    </span>
                  </div>
                  <div className="x-节点底">
                    <span className="x-节点号">{节点.id}</span>
                    {结果 ? (
                      <span className="x-节点态" style={{ color: 状态色(结果.状态) }}>
                        {结果.状态}
                      </span>
                    ) : 节点.依赖.length ? (
                      <span className="x-节点态">← {节点.依赖.join(', ')}</span>
                    ) : (
                      <span className="x-节点态">入口</span>
                    )}
                  </div>
                </div>
              )
            })}

            <button type="button" className="x-加节点" onClick={加节点}>
              ＋ 加节点
            </button>
            <button type="button" className="x-加节点 x-加审批节点" onClick={加审批节点}>
              ＋ 审批节点
            </button>
          </div>

          <div className="x-画布右 x-滚动">
            {选中节点 ? (
              <>
                <span className="x-小字">节点配置</span>
                <input className="x-输入小" value={选中节点.名称} onChange={(事件) => 改节点(选中节点.id, { 名称: 事件.target.value })} placeholder="展示名" />
                <input
                  className="x-输入小"
                  value={id草稿}
                  onChange={(事件) => 设id草稿(事件.target.value)}
                  onBlur={() => 改节点id(选中节点.id, id草稿)}
                  onKeyDown={(事件) => {
                    if (事件.key === 'Enter') 改节点id(选中节点.id, id草稿)
                  }}
                  placeholder="节点 id（被引用用）"
                />
                <select className="x-输入小" value={选中节点.类型} onChange={(事件) => 改节点(选中节点.id, { 类型: 事件.target.value as 编排节点['类型'] })}>
                  <option value="模型">模型</option>
                  <option value="工具">工具</option>
                  <option value="审批">审批</option>
                </select>

                <span className="x-小字">依赖</span>
                <div className="x-依赖组">
                  {节点们
                    .filter((项) => 项.id !== 选中节点.id)
                    .map((项) => (
                      <label key={项.id} className="x-依赖项">
                        <input
                          type="checkbox"
                          checked={选中节点.依赖.includes(项.id)}
                          onChange={(事件) =>
                            改节点(选中节点.id, {
                              依赖: 事件.target.checked
                                ? [...选中节点.依赖, 项.id]
                                : 选中节点.依赖.filter((依赖) => 依赖 !== 项.id)
                            })
                          }
                        />
                        {项.名称}
                      </label>
                    ))}
                </div>

                {选中节点.类型 === '工具' ? (
                  <>
                    <span className="x-小字">工具</span>
                    <select className="x-输入小" value={选中节点.工具 ?? ''} onChange={(事件) => 改节点(选中节点.id, { 工具: 事件.target.value })}>
                      <option value="">选一个只读工具…</option>
                      {工具清单.map((项) => (
                        <option key={项.名称} value={项.名称}>
                          {项.名称}
                        </option>
                      ))}
                    </select>
                    <span className="x-小字">参数 JSON（可写 {'{{上游id}}' }）</span>
                    <textarea
                      className="x-文本域"
                      value={选中节点.参数 ?? '{}'}
                      onChange={(事件) => 改节点(选中节点.id, { 参数: 事件.target.value })}
                    />
                  </>
                ) : 选中节点.类型 === '审批' ? (
                  <>
                    <span className="x-小字">审批说明（运行到这里会暂停，等人通过或驳回）</span>
                    <textarea
                      className="x-文本域"
                      value={选中节点.审批说明 ?? ''}
                      placeholder="例如：确认上游方案可以写入文件后，再继续执行"
                      onChange={(事件) => 改节点(选中节点.id, { 审批说明: 事件.target.value })}
                    />
                    <span className="x-小字">审批节点不执行工具或模型；驳回后，下游节点会跳过。</span>
                  </>
                ) : (
                  <>
                    <span className="x-小字">提示词（可写 {'{{上游id}}'} / {'{{输入}}'}）</span>
                    <textarea
                      className="x-文本域 x-文本域高"
                      value={选中节点.提示词 ?? ''}
                      onChange={(事件) => 改节点(选中节点.id, { 提示词: 事件.target.value })}
                    />
                  </>
                )}

                {显示表[选中节点.id] ? (
                  <>
                    <span className="x-小字">本次输出 · {显示表[选中节点.id].状态}</span>
                    <div className="x-节点产物">
                      {显示表[选中节点.id].错误 || 显示表[选中节点.id].输出 || '暂无输出'}
                    </div>
                  </>
                ) : null}

                <button type="button" className="x-按钮" data-危="是" onClick={() => 删节点(选中节点.id)}>
                  删除节点
                </button>
              </>
            ) : (
              <span className="x-空态">画布上点一个节点，这里出配置。</span>
            )}
          </div>
        </div>
      </div>
  )
  if (属性.嵌入) return <div className="x-画布嵌入框">{内容}</div>
  return createPortal(
    <div className="x-画布遮罩" onClick={属性.on关闭}>
      {内容}
    </div>,
    document.documentElement,
  )
}





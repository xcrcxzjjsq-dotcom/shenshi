/**
 * 会话任务操作：置顶、归档、改名、菜单、批量归档与删除。
 * 把任务菜单与侧栏动作从对话面拆出，页面只保留渲染和流式现场。
 */
import type { Dispatch, SetStateAction } from 'react'
import type { MouseEvent as ReactMouseEvent, KeyboardEvent as ReactKeyboardEvent } from 'react'
import { 桥 } from '../接口/桥接'
import type { 会话 } from '../../共享/类型'
import { 错误文本 } from './反馈'

export function use任务操作(属性: {
  当前引用: { current: string }
  会话列表: 会话[]
  拉会话: () => Promise<void>
  设当前: Dispatch<SetStateAction<string>>
  提示任务: (消息: string, 毫秒?: number) => void
  设任务目录提示: Dispatch<SetStateAction<string>>
  设任务目录: Dispatch<SetStateAction<string>>
  任务菜单: { id: string; x: number; y: number } | null
  设任务菜单: Dispatch<SetStateAction<{ id: string; x: number; y: number } | null>>
  改名任务: { id: string; 值: string } | null
  设改名任务: Dispatch<SetStateAction<{ id: string; 值: string } | null>>
  保存中: boolean
  设保存中: Dispatch<SetStateAction<boolean>>
  任务展开: boolean
  设任务展开: Dispatch<SetStateAction<boolean>>
  批量: boolean
  设批量: Dispatch<SetStateAction<boolean>>
  归档开: boolean
  设归档开: Dispatch<SetStateAction<boolean>>
  批量前展开: { current: boolean }
  选中任务: Set<string>
  设选中任务: Dispatch<SetStateAction<Set<string>>>
  删除任务们: string[]
  设删除任务们: Dispatch<SetStateAction<string[]>>
}): {
  切换置顶: (项: 会话) => Promise<void>
  归档任务: (项: 会话, 归档?: boolean) => Promise<void>
  提交改名: () => Promise<void>
  打开任务文件夹: (id: string) => Promise<void>
  导出当前对话: () => Promise<void>
  保存到工作空间: (id: string) => Promise<void>
  打开任务菜单: (x源: number, y源: number, 项: 会话) => void
  任务菜单于指针: (事件: ReactMouseEvent<HTMLElement>, 项: 会话) => void
  任务菜单于键盘: (事件: ReactKeyboardEvent<HTMLElement>, 项: 会话) => void
  切换选中: (id: string) => void
  进入批量: () => void
  退出批量: () => void
  批量归档: () => Promise<void>
  执行删除任务: () => Promise<void>
} {
  const 切换置顶 = async (项: 会话): Promise<void> => {
    try {
      await 桥.会话.置顶(项.id, !项.pinned)
      await 属性.拉会话()
      属性.提示任务(项.pinned ? '已取消置顶' : '已置顶任务')
    } catch {
      属性.提示任务('置顶失败，任务列表没有变化')
    }
  }

  const 归档任务 = async (项: 会话, 归档 = true): Promise<void> => {
    属性.设任务菜单(null)
    try {
      const 下一个 = 属性.会话列表.find((会话项) => 会话项.id !== 项.id && !会话项.archived)?.id || ''
      await 桥.会话.归档(项.id, 归档)
      await 属性.拉会话()
      if (归档 && 属性.当前引用.current === 项.id) 属性.设当前(下一个)
      属性.提示任务(归档 ? '任务已归档，可在归档箱恢复' : `已恢复「${项.title || '未命名'}」`)
    } catch (错误) {
      属性.提示任务(`归档失败：${错误文本(错误)}`)
    }
  }

  const 提交改名 = async (): Promise<void> => {
    if (!属性.改名任务) return
    const 名 = 属性.改名任务.值.trim().slice(0, 40)
    if (!名) {
      属性.提示任务('任务名不能为空')
      return
    }
    try {
      await 桥.会话.重命名(属性.改名任务.id, 名)
      await 属性.拉会话()
      属性.设改名任务(null)
      属性.提示任务('任务已重命名')
    } catch (错误) {
      属性.提示任务(`重命名失败：${错误文本(错误)}`)
    }
  }

  const 打开任务文件夹 = async (id: string): Promise<void> => {
    属性.设任务菜单(null)
    try {
      let 目录 = await 桥.任务.取工作区(id)
      if (!目录) 目录 = (await 桥.设置.读取()).workingDir || ''
      if (!目录) {
        属性.提示任务('这个任务还没有工作目录；可先选择目录或保存到工作空间')
        return
      }
      await 桥.系统.打开路径(目录)
    } catch (错误) {
      属性.提示任务(`打开文件夹失败：${错误文本(错误)}`)
    }
  }

  const 导出当前对话 = async (): Promise<void> => {
    const 当前 = 属性.当前引用.current
    if (!当前) return
    try {
      const 结果 = await 桥.数据.导出会话(当前, 'md')
      属性.提示任务(结果.message)
    } catch (错误) {
      属性.提示任务(`导出失败：${错误文本(错误)}`)
    }
  }

  const 保存到工作空间 = async (id: string): Promise<void> => {
    if (属性.保存中) return
    属性.设任务菜单(null)
    属性.设保存中(true)
    try {
      const 设置 = await 桥.设置.读取()
      const 目录 = await 桥.系统.选择目录('选择任务工作空间', 设置.workingDir || '')
      if (!目录) return
      属性.设任务目录提示('正在保存任务产物…')
      const 结果 = await 桥.任务.保存到工作空间(id, 目录)
      属性.提示任务(结果.message)
      if (结果.ok && id === 属性.当前引用.current) 属性.设任务目录(结果.目录)
    } catch (错误) {
      属性.提示任务(`保存失败：${错误文本(错误)}`)
    } finally {
      属性.设保存中(false)
      window.setTimeout(
        () => 属性.设任务目录提示((旧) => (旧 === '正在保存任务产物…' ? '' : 旧)),
        500
      )
    }
  }

  const 打开任务菜单 = (x源: number, y源: number, 项: 会话): void => {
    // 与 CSS 保持一致：宽 208px、高度按条目自适应（这里按 320 估上限，避免菜单被挤出窗口）
    const 宽 = 208
    const 高 = 320
    const x = Math.max(8, Math.min(window.innerWidth - 宽 - 8, x源))
    const y = Math.max(34, Math.min(window.innerHeight - 高 - 8, y源))
    属性.设任务菜单({ id: 项.id, x, y })
  }

  const 任务菜单于指针 = (事件: ReactMouseEvent<HTMLElement>, 项: 会话): void => {
    事件.preventDefault()
    打开任务菜单(事件.clientX, 事件.clientY, 项)
  }

  const 任务菜单于键盘 = (事件: ReactKeyboardEvent<HTMLElement>, 项: 会话): void => {
    if (事件.key !== 'ContextMenu' && !(事件.shiftKey && 事件.key === 'F10')) return
    事件.preventDefault()
    const 范围 = 事件.currentTarget.getBoundingClientRect()
    打开任务菜单(范围.right - 12, 范围.top + 32, 项)
  }

  const 切换选中 = (id: string): void => {
    属性.设选中任务((旧) => {
      const 新 = new Set(旧)
      if (新.has(id)) 新.delete(id)
      else 新.add(id)
      return 新
    })
  }

  const 进入批量 = (): void => {
    属性.批量前展开.current = 属性.任务展开
    属性.设任务展开(true)
    属性.设批量(true)
    属性.设归档开(false)
    属性.设任务菜单(null)
    属性.设选中任务(new Set())
  }

  const 退出批量 = (): void => {
    属性.设批量(false)
    属性.设选中任务(new Set())
    属性.设任务展开(属性.批量前展开.current)
  }

  const 批量归档 = async (): Promise<void> => {
    const 名单 = Array.from(属性.选中任务)
    if (!名单.length) return
    let 失败 = 0
    for (const id of 名单) {
      try {
        await 桥.会话.归档(id, true)
      } catch {
        失败 += 1
      }
    }
    await 属性.拉会话()
    退出批量()
    属性.提示任务(
      失败 ? `已归档 ${名单.length - 失败} 个任务，${失败} 个失败` : `已归档 ${名单.length} 个任务`
    )
  }

  const 执行删除任务 = async (): Promise<void> => {
    const 名单 = 属性.删除任务们
    if (!名单.length) return
    try {
      const 下一个 = 属性.会话列表.find((项) => !名单.includes(项.id) && !项.archived)?.id || ''
      await 桥.会话.删除多个(名单)
      属性.设删除任务们([])
      退出批量()
      await 属性.拉会话()
      if (名单.includes(属性.当前引用.current)) 属性.设当前(下一个)
      属性.提示任务(`已删除 ${名单.length} 个任务`)
    } catch (错误) {
      属性.提示任务(`删除失败：${错误文本(错误)}`)
      属性.设删除任务们([])
    }
  }

  return {
    切换置顶,
    归档任务,
    提交改名,
    打开任务文件夹,
    导出当前对话,
    保存到工作空间,
    打开任务菜单,
    任务菜单于指针,
    任务菜单于键盘,
    切换选中,
    进入批量,
    退出批量,
    批量归档,
    执行删除任务
  }
}

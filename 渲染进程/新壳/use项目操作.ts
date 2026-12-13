/**
 * 工作项目操作：新建、索引、改名、删除，以及项目内新建工作任务。
 * 只在对话面使用，不引入额外状态；所有写入仍走桥接层。
 */
import type { Dispatch, SetStateAction } from 'react'
import { 桥 } from '../接口/桥接'
import { 确认 } from '../组件/确认框'
import type { 项目, 会话 } from '../../共享/类型'
import { 错误文本 } from './反馈'

interface 工作区弹窗值 {
  名: string
  文件夹: string
  图标: string
  颜色: string
  索引: boolean
}

export function use项目操作(属性: {
  工作区弹窗: 工作区弹窗值 | null
  设工作区弹窗: Dispatch<SetStateAction<工作区弹窗值 | null>>
  工作区创建中: boolean
  设工作区创建中: Dispatch<SetStateAction<boolean>>
  项目们: 项目[]
  设项目们: Dispatch<SetStateAction<项目[]>>
  会话列表: 会话[]
  设会话列表: Dispatch<SetStateAction<会话[]>>
  设当前: Dispatch<SetStateAction<string>>
  设任务目录: Dispatch<SetStateAction<string>>
  设项目菜单: Dispatch<SetStateAction<{ id: string; x: number; y: number } | null>>
  改名项目: { id: string; 值: string } | null
  设改名项目: Dispatch<SetStateAction<{ id: string; 值: string } | null>>
  拉会话: () => Promise<void>
  提示任务: (消息: string, 毫秒?: number) => void
}): {
  新建工作区: () => void
  选择工作区文件夹: () => Promise<void>
  提交新建工作区: () => Promise<void>
  新建工作任务: (项目id: string) => Promise<void>
  选中项目: (项目id: string) => void
  打开项目菜单: (id: string, 位置: { x: number; y: number }) => void
  提交项目改名: () => Promise<void>
  删除项目: (项目项: 项目) => Promise<void>
} {
  const 新建工作区 = (): void => {
    属性.设工作区弹窗({ 名: '', 文件夹: '', 图标: 'folder', 颜色: '绿', 索引: true })
  }

  const 选择工作区文件夹 = async (): Promise<void> => {
    if (!属性.工作区弹窗) return
    try {
      const 设置 = await 桥.设置.读取()
      const 目录 = await 桥.系统.选择工作目录(属性.工作区弹窗.文件夹 || 设置.workingDir || '')
      if (!目录) return
      const 末段 = 目录.split(/[\\/]/).filter(Boolean).pop() || ''
      属性.设工作区弹窗((旧) => (旧 ? { ...旧, 文件夹: 目录, 名: 旧.名.trim() ? 旧.名 : 末段 } : 旧))
    } catch (错误) {
      属性.提示任务(`选择文件夹失败：${错误文本(错误)}`)
    }
  }

  const 提交新建工作区 = async (): Promise<void> => {
    if (!属性.工作区弹窗 || 属性.工作区创建中) return
    const 弹窗 = 属性.工作区弹窗
    const 名称 = 弹窗.名.trim()
    if (!名称) {
      属性.提示任务('请先填写项目名称')
      return
    }
    if (!弹窗.文件夹) {
      属性.提示任务('请先选择本地文件夹')
      return
    }
    属性.设工作区创建中(true)
    try {
      const 项目 = await 桥.项目.新建(名称, 弹窗.文件夹, {
        color: 弹窗.颜色,
        icon: 弹窗.图标,
        index: 弹窗.索引
      })
      属性.设项目们(await 桥.项目.列表())
      属性.设工作区弹窗(null)
      属性.提示任务(`项目「${项目.name}」已创建`)
      // 项目索引：把源文件夹里的文档切词入库，后续对话可检索到这些上下文
      if (弹窗.索引 && 弹窗.文件夹) {
        属性.提示任务(`正在为「${项目.name}」建立项目索引…`)
        void 桥.知识库
          .索引文件夹(弹窗.文件夹)
          .then((结果) => {
            const 跳过 = 结果.跳过.length ? `，跳过 ${结果.跳过.length} 个文件` : ''
            属性.提示任务(`「${项目.name}」索引完成：入库 ${结果.入库} 个文件${跳过}`)
          })
          .catch((错误) => 属性.提示任务(`项目索引失败：${错误文本(错误)}`))
      }
    } catch (错误) {
      属性.提示任务(`创建项目失败：${错误文本(错误)}`)
    } finally {
      属性.设工作区创建中(false)
    }
  }

  const 新建工作任务 = async (项目id: string): Promise<void> => {
    const 工作区 = 属性.项目们.find((项) => 项.id === 项目id)
    if (!工作区) return
    let 新会话: 会话 | null = null
    try {
      新会话 = await 桥.会话.新建('新工作任务', 项目id)
      if (工作区.folder) {
        const 结果 = await 桥.任务.设工作区(新会话.id, 工作区.folder)
        if (!结果.ok) throw new Error(结果.message)
      }
      属性.设会话列表((旧) => [新会话 as 会话, ...旧])
      属性.设当前(新会话.id)
      属性.设任务目录(工作区.folder || '')
      属性.提示任务(`已在「${工作区.name}」新建工作任务`)
    } catch (错误) {
      if (新会话) await 桥.会话.删除(新会话.id).catch(() => undefined)
      属性.提示任务(`新建工作任务失败：${错误文本(错误)}`)
    }
  }

  /** 点击工作项目行：进入该项目最近一条任务；没有任务就新建一条工作任务 */
  const 选中项目 = (项目id: string): void => {
    const 项 = 属性.会话列表
      .filter((会话项) => 会话项.项目id === 项目id && !会话项.archived)
      .sort((甲, 乙) => 乙.updatedAt - 甲.updatedAt)
    if (项.length) {
      属性.设当前(项[0].id)
      return
    }
    void 新建工作任务(项目id)
  }

  const 打开项目菜单 = (id: string, 位置: { x: number; y: number }): void => {
    属性.设项目菜单({ id, x: 位置.x, y: 位置.y })
  }

  const 提交项目改名 = async (): Promise<void> => {
    if (!属性.改名项目) return
    const 值 = 属性.改名项目.值.trim()
    if (!值) {
      属性.提示任务('项目名称不能为空')
      return
    }
    try {
      await 桥.项目.重命名(属性.改名项目.id, 值)
      属性.设项目们(await 桥.项目.列表())
      属性.设改名项目(null)
      属性.提示任务('已重命名项目')
    } catch (错误) {
      属性.提示任务(`重命名项目失败：${错误文本(错误)}`)
    }
  }

  const 删除项目 = async (项目项: 项目): Promise<void> => {
    const 可 = await 确认(`删除项目「${项目项.name}」？项目里的任务会保留，并移出到未分组。`, {
      确认文字: '删除'
    })
    if (!可) return
    try {
      await 桥.项目.删除(项目项.id)
      属性.设项目们(await 桥.项目.列表())
      await 属性.拉会话()
      属性.提示任务(`已删除项目「${项目项.name}」`)
    } catch (错误) {
      属性.提示任务(`删除项目失败：${错误文本(错误)}`)
    }
  }

  return {
    新建工作区,
    选择工作区文件夹,
    提交新建工作区,
    新建工作任务,
    选中项目,
    打开项目菜单,
    提交项目改名,
    删除项目
  }
}

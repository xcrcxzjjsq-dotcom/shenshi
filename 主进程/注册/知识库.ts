/**
 * 知识库 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import {
  列文档,
  列集合,
  删除文档,
  删除集合,
  新建集合,
  添加文档增强,
  清空知识库,
  设文档集合,
  设文档标签,
  重建概念索引,
  重建向量索引,
  清空向量索引缓存,
  检索知识库增强,
  文档片段,
  知识库统计,
  type 知识嵌入器,
  type 知识重排器
} from '../数据层/知识库仓库'
import {
  索引文件夹,
  同步连接器,
  订阅同步,
  启动连接器定时同步,
  停止连接器定时同步,
  构造自动摘要器,
  生成文档摘要
} from '../知识/服务'
import { 取能力, 取能力模块 } from '../内核/能力'
import { BrowserWindow, dialog } from 'electron'
import type { 知识连接器, 知识连接器配置, 知识连接器类型, 知识同步状态 } from '../../共享/类型'
import type { 注册器 } from './基础'

// 设置能力经内核派发，调用方 '注册'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '注册')
const 嵌入能力 = 取能力模块<typeof import('../模型中枢/嵌入')>('模型中枢.嵌入', '注册')
const 重排能力 = 取能力模块<typeof import('../模型中枢/重排')>('模型中枢.重排', '注册')
const 连接器仓库 = 取能力模块<typeof import('../数据层/知识连接器仓库')>('数据层.知识连接器仓库', '注册')
const { 列连接器, 保存连接器, 删除连接器 } = 连接器仓库

export let 知识索引控制器: AbortController | null = null

/** 定时同步跟着启用状态走：有启用的连接器就开表，全部停用或删空就停表 */
function 对齐连接器定时器(): void {
  if (列连接器().some((项) => 项.启用)) {
    启动连接器定时同步(
      async () => 构造嵌入器(),
      async () => 构造自动摘要器(读取设置())
    )
  } else {
    停止连接器定时同步()
  }
}

/** 当前设置下可用的嵌入器；关闭开关、模型缺失或指定模型不可用时返回 null（走降级检索） */
function 构造嵌入器(): 知识嵌入器 | null {
  const 设置 = 读取设置()
  if (设置.知识库嵌入启用 === false) return null
  const 指定 = String(设置.知识库嵌入模型id || '').trim()
  const 状态 = 嵌入能力.读取嵌入状态(指定)
  if (!状态.可用) return null
  return {
    模型id: 状态.模型id,
    文本嵌入: (文本: string) => 嵌入能力.文本嵌入(文本, 指定)
  }
}

/** 当前设置下可用的 Cross-Encoder 重排器；关闭或模型缺失时返回 null（保持融合分排序） */
function 构造重排器(): 知识重排器 | null {
  const 设置 = 读取设置()
  if (设置.知识库重排启用 === false) return null
  const 指定 = String(设置.知识库重排模型id || '').trim()
  const 状态 = 重排能力.读取重排状态(指定)
  if (!状态.可用) return null
  return {
    模型id: 状态.模型id,
    重排: (查询: string, 文本们: string[]) => 重排能力.重排打分(查询, 文本们, 指定)
  }
}

/** 把同步状态推给所有窗口；连接器后台任务不一定有触发窗口 */
function 广播同步状态(状态: 知识同步状态): void {
  for (const 窗口 of BrowserWindow.getAllWindows()) {
    if (窗口.isDestroyed()) continue
    try {
      窗口.webContents.send('知识库:同步状态', 状态)
    } catch {
      // 窗口正在关闭
    }
  }
}

export function 注册知识库通道(注册通道: 注册器): void {
  注册通道('知识库:列表', () => 列文档())
  注册通道('知识库:集合列表', () => 列集合())
  注册通道('知识库:统计', () => {
    const 设置 = 读取设置()
    const 指定 = String(设置.知识库嵌入模型id || '').trim()
    const 状态 = 嵌入能力.读取嵌入状态(指定)
    return 知识库统计(状态.可用 ? 状态.模型id : '')
  })
  注册通道('知识库:新建集合', (_事件, 名称: string) => 新建集合(String(名称 || '')))
  注册通道('知识库:设文档集合', (_事件, 标题: string, 集合: string) =>
    设文档集合(String(标题 || ''), String(集合 || ''))
  )
  注册通道('知识库:删除集合', (_事件, 名称: string) => 删除集合(String(名称 || '')))
  注册通道('知识库:添加', async (_事件, 标题: string, 来源: string, 全文: string, 集合?: string) => {
    const 结果 = await 添加文档增强(
      String(标题 || ''),
      String(来源 || ''),
      String(全文 || ''),
      String(集合 || '默认'),
      构造嵌入器()
    )
    return 结果.块数
  })
  注册通道('知识库:删除', (_事件, 标题: string) => 删除文档(String(标题 || '')))
  注册通道('知识库:清空', () => 清空知识库())
  注册通道('知识库:检索', async (_事件, 查询: string, 上限?: number, 集合?: string | string[]) =>
    检索知识库增强(
      String(查询 || ''),
      Number(上限) || 4,
      Array.isArray(集合) ? 集合.map(String) : 集合 ? String(集合) : undefined,
      构造嵌入器(),
      构造重排器()
    )
  )
  注册通道('知识库:文档片段', (_事件, 标题: string, 上限?: number) =>
    文档片段(String(标题 || ''), Number(上限) || 3)
  )
  注册通道('知识库:嵌入状态', () => {
    const 设置 = 读取设置()
    const 指定 = String(设置.知识库嵌入模型id || '').trim()
    const 状态 = 嵌入能力.读取嵌入状态(指定)
    return { ...状态, 启用: 设置.知识库嵌入启用 !== false }
  })
  注册通道('知识库:重排状态', () => {
    const 设置 = 读取设置()
    const 指定 = String(设置.知识库重排模型id || '').trim()
    const 状态 = 重排能力.读取重排状态(指定)
    return { ...状态, 启用: 设置.知识库重排启用 !== false }
  })
  注册通道('知识库:生成摘要', async (_事件, 标题?: string) =>
    生成文档摘要(读取设置(), 标题 ? String(标题) : undefined)
  )
  注册通道('知识库:设置文档标签', (_事件, 标题: string, 标签们: string[]) =>
    设文档标签(String(标题 || ''), Array.isArray(标签们) ? 标签们.map(String) : [])
  )
  注册通道('知识库:重建向量索引', async () => {
    清空向量索引缓存()
    const 嵌入器 = 构造嵌入器()
    if (!嵌入器) throw new Error('未启用或未安装本地嵌入模型，无法重建向量索引；请先在「设置 → 模型」中安装嵌入模型')
    return 重建向量索引(嵌入器)
  })
  注册通道('知识库:重建概念索引', () => 重建概念索引())
  // 文件夹索引：不传路径就弹系统选择框；传了路径直接索引（自检与批处理可用）
  注册通道('知识库:索引文件夹', async (事件, 路径?: string) => {
    if (知识索引控制器) throw new Error('已有索引任务正在运行；请先取消再开始新的索引')
    let 目录 = String(路径 || 读取设置().知识库目录 || '').trim()
    if (!目录) {
      const 选择 = await dialog.showOpenDialog({
        title: '选择要索引的文件夹',
        properties: ['openDirectory', 'createDirectory'],
        buttonLabel: '索引这个文件夹'
      })
      if (选择.canceled || !选择.filePaths.length) throw new Error('没有选择文件夹')
      目录 = 选择.filePaths[0]
    }
    const 控制器 = new AbortController()
    知识索引控制器 = 控制器
    try {
      return await 索引文件夹(
        目录,
        (状态) => {
          try {
            事件.sender.send('知识库:进度', 状态)
          } catch {
            // 窗口关了就不再汇报
          }
        },
        控制器.signal,
        构造嵌入器(),
        构造自动摘要器(读取设置())
      )
    } finally {
      if (知识索引控制器 === 控制器) 知识索引控制器 = null
    }
  })
  注册通道('知识库:取消索引', () => {
    if (!知识索引控制器) return { 已取消: false }
    知识索引控制器.abort()
    return { 已取消: true }
  })

  // 外部知识库连接器：配置、手动同步与状态推送
  注册通道('知识库:连接器列表', () => 列连接器())
  注册通道(
    '知识库:保存连接器',
    (
      _事件,
      输入: {
        id?: string
        名称: string
        类型: 知识连接器类型
        启用: boolean
        配置: 知识连接器配置
      }
    ): 知识连接器 => {
      if (!输入 || typeof 输入 !== 'object') throw new Error('连接器参数无效')
      const 已存 = 保存连接器({
        id: 输入.id ? String(输入.id) : undefined,
        名称: String(输入.名称 || ''),
        类型: 输入.类型,
        启用: Boolean(输入.启用),
        配置: 输入.配置 || {}
      })
      对齐连接器定时器()
      return 已存
    }
  )
  注册通道('知识库:删除连接器', (_事件, id: string) => {
    删除连接器(String(id || ''))
    对齐连接器定时器()
  })
  注册通道('知识库:同步连接器', async (_事件, id?: string) => {
    const 嵌入 = 构造嵌入器()
    const 摘要器 = 构造自动摘要器(读取设置())
    return 同步连接器(id ? String(id) : undefined, 嵌入, 摘要器)
  })

  订阅同步(广播同步状态)
  对齐连接器定时器()
}

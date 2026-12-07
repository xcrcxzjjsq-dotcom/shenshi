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
  重建概念索引,
  重建向量索引,
  检索知识库增强,
  文档片段,
  知识库统计,
  type 知识嵌入器
} from '../数据层/知识库仓库'
import { 索引文件夹 } from '../知识/扫描'
import { 取能力, 取能力模块 } from '../内核/能力'
import { dialog } from 'electron'
import type { 注册器 } from './基础'

// 设置能力经内核派发，调用方 '注册'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '注册')
const 嵌入能力 = 取能力模块<typeof import('../模型中枢/嵌入')>('模型中枢.嵌入', '注册')

export let 知识索引控制器: AbortController | null = null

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
      构造嵌入器()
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
  注册通道('知识库:重建向量索引', async () => {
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
        构造嵌入器()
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
}

/**
 * 任务 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 任务产物总览, 任务列表, 任务统计, 会话任务列表, 删除任务, 取任务, 取执行轨迹 } from '../数据层/任务仓库'
import { 取任务工作区, 取任务执行模式, 设任务工作区, 设任务执行模式 } from '../任务/任务工作区'
import { BrowserWindow, dialog } from 'electron'
import { 获取主窗口, 广播 } from '../基础/事件总线'
import { 取能力 } from '../内核/能力'
import { 默认工作目录 } from '../基础/路径'
import { 列出工作区文件, 回滚单个文件, 回滚工作区, 读取工作区变更 } from '../任务/工作区基线'
import { 列出工作区目录, 新建工作区条目, 解析工作区根 } from '../任务/工作区浏览'
import { 启动目录Shell, 执行编码Shell, 关闭编码Shell, 列出Shell会话, 订阅Shell输出 } from '../编码/入口'
import { 保存任务产物到工作空间 } from '../任务/保存到工作空间'
import { 任务模板清单 } from '../任务/模板'
import { 建立恢复视图, 构建调用树 } from '../智能体/恢复器'
import { 重新生成回答 } from '../模型/代理循环'
import { 提交对话 } from '../任务/对话队列'
import type { 注册器 } from './基础'

let 终端流已接 = false

/** 终端实测输出转成渲染层事件；只接一次，避免热重载重复订阅 */
function 接上终端流(): void {
  if (终端流已接) return
  终端流已接 = true
  订阅Shell输出((id, 文本) => 广播('任务:终端输出', { id, 文本 }))
}

// 设置能力经内核派发，调用方 '注册'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '注册')

export function 注册任务通道(注册通道: 注册器): void {
  注册通道('任务:列表', (_事件, 上限?: number) => 任务列表(Number(上限) || 40))
  注册通道('任务:产物总览', (_事件, 上限?: number) => 任务产物总览(Number(上限) || 200))
  注册通道('任务:取工作区', (_事件, 会话id: string) => 取任务工作区(String(会话id || '')))
  注册通道('任务:设工作区', (_事件, 会话id: string, 目录: string) => 设任务工作区(String(会话id || ''), String(目录 || '')))
  注册通道('任务:取执行模式', (_事件, 会话id: string) => 取任务执行模式(String(会话id || '')))
  注册通道('任务:设执行模式', (_事件, 会话id: string, 模式: string) => 设任务执行模式(String(会话id || ''), 模式 as '自动' | '规划' | '问答'))
  注册通道('任务:选工作区', async (事件, 会话id: string) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender) ?? 获取主窗口()
    const 选择 = 窗口
      ? await dialog.showOpenDialog(窗口, {
          title: '选择这个任务的工作目录',
          defaultPath: 读取设置().workingDir || 默认工作目录(),
          properties: ['openDirectory', 'createDirectory']
        })
      : await dialog.showOpenDialog({
          title: '选择这个任务的工作目录',
          defaultPath: 读取设置().workingDir || 默认工作目录(),
          properties: ['openDirectory', 'createDirectory']
        })
    if (选择.canceled || !选择.filePaths[0]) return { ok: false, 目录: '', message: '已取消' }
    return 设任务工作区(String(会话id || ''), 选择.filePaths[0])
  })
  注册通道('任务:按会话', (_事件, 会话id: string, 上限?: number) => 会话任务列表(String(会话id || ''), Number(上限) || 20))
  注册通道('任务:轨迹', (_事件, ids: string[]) => 取执行轨迹(Array.isArray(ids) ? ids.map(String) : []))
  注册通道('任务:工作区文件', (_事件, 会话id: string) => 列出工作区文件(String(会话id || '')))
  注册通道('任务:工作区树', (_事件, 会话id: string, 根目录: string, 相对路径?: string) =>
    列出工作区目录(String(会话id || ''), String(根目录 || ''), String(相对路径 || ''))
  )
  注册通道('任务:新建工作区条目', (_事件, 会话id: string, 根目录: string, 相对路径: string, 目录: boolean) =>
    新建工作区条目(String(会话id || ''), String(根目录 || ''), String(相对路径 || ''), Boolean(目录))
  )
  注册通道('任务:终端启动', (_事件, 会话id: string, 根目录: string) => {
    接上终端流()
    return 启动目录Shell(解析工作区根(String(会话id || ''), String(根目录 || '')))
  })
  注册通道('任务:终端执行', (_事件, id: string, 命令: string, 超时毫秒?: number) =>
    执行编码Shell(String(id || ''), String(命令 || ''), Number(超时毫秒) || undefined)
  )
  注册通道('任务:终端关闭', (_事件, id: string) => 关闭编码Shell(String(id || '')))
  注册通道('任务:终端会话', () => 列出Shell会话())
  注册通道('任务:工作区变更', (_事件, 会话id: string) => 读取工作区变更(String(会话id || '')))
  注册通道('任务:保存到工作空间', (_事件, 会话id: string, 目录: string) =>
    保存任务产物到工作空间(String(会话id || ''), String(目录 || ''))
  )
  注册通道('任务:回滚工作区', (_事件, 会话id: string) => 回滚工作区(String(会话id || '')))
  注册通道('任务:回滚工作区文件', (_事件, 会话id: string, 相对路径: string) =>
    回滚单个文件(String(会话id || ''), String(相对路径 || ''))
  )
  注册通道('任务:详情', (_事件, id: string) => 取任务(String(id || '')))
  注册通道('任务:统计', () => 任务统计())
  注册通道('任务:模板', () => 任务模板清单)
  注册通道('任务:删除', (_事件, id: string) => 删除任务(String(id || '')))
  注册通道('任务:调用树', (_事件, id: string) => 构建调用树(String(id || '')))
  注册通道('任务:重试', (_事件, id: string) => {
    const 任务 = 取任务(String(id || ''))
    if (!任务) return { ok: false, message: '找不到这条任务记录' }
    if (!任务.conversationId) return { ok: false, message: '这条任务没有关联对话，无法从历史重试' }
    return 重新生成回答(任务.conversationId)
  })
  注册通道('任务:继续', (_事件, id: string) => {
    const 任务 = 取任务(String(id || ''))
    if (!任务) return { ok: false, message: '找不到这条任务记录' }
    if (!任务.conversationId) return { ok: false, message: '这条任务没有关联对话，无法续跑' }
    // 阶段 3：从持久账本读恢复视图（账本游标 / 检查点步 / 已完成幂等 / 待确认副作用）
    const 视图 = 建立恢复视图(任务.id)
    // 阶段 3 遗留 B1：一次性迁移已收口——断点信息全部由恢复视图注入系统段，
    // 这里只给一句用户意图，不再把计划/步骤/产物重拼成超长提示（重拼会造成重复上下文和模型误判）
    return 提交对话(
      { conversationId: 任务.conversationId, text: '继续上次未完成的任务。', attachments: [] },
      { 恢复: 视图, 起始步: 视图.检查点步 }
    )
  })
}

/**
 * 设置 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 归一化设置, 读取设置供界面, 默认设置 } from '../数据层/设置仓库'
import { 取能力 } from '../内核/能力'
import type { 应用设置 } from '../../共享/类型'
import path from 'node:path'
import { app, dialog } from 'electron'
import { 同步原生主题 } from '../界面/原生主题'
import { 重排对话队列 } from '../任务/对话队列'
import { 重新注册快捷键 } from '../界面/快捷键'
import { 重载MCP } from '../推理后端/MCP'
import fs from 'node:fs'
import { 读取模型根目录 } from '../模型中枢/仓库'
import { 广播设置变更 } from '../设置窗口'
import { 审计设置变更 } from '../数据层/审计链'
import { 删除密钥, 密钥键 } from '../数据层/密钥仓库'
import { 默认工作目录 } from '../基础/路径'
import { 拉取模型列表, 测试模型连接 } from '../模型/客户端'
import { 搜索网页 } from '../搜索/网页搜索'
import type { 注册器 } from './基础'

// 设置能力经内核派发，调用方 '注册'
const 保存设置 = 取能力<typeof import('../数据层/设置仓库').保存设置>('数据层.保存设置', '注册')

const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '注册')

/** 界面读取的密钥字段永远是空串；空串/占位符表示“不修改”，不能覆盖真实密钥 */
export function 去空密钥(部分: Partial<应用设置> | undefined): Partial<应用设置> {
  const 补丁: Partial<应用设置> = { ...(部分 || {}) }
  for (const 键 of ['apiKey', 'searchApiKey', '图像ApiKey', '视频ApiKey'] as const) {
    if (补丁[键] === '' || 补丁[键] === '已保存') delete 补丁[键]
  }
  return 补丁
}

export function 注册设置通道(注册通道: 注册器): void {
  注册通道('设置:读取', () => 读取设置供界面())
  注册通道('设置:默认', () => 默认设置())

  注册通道('设置:保存', async (_事件, 部分: Partial<应用设置>) => {
    const 旧设置 = 读取设置()
    const 新目录 = typeof 部分?.workingDir === 'string' ? path.resolve(部分.workingDir.trim()) : ''
    if (新目录 && 新目录 !== path.resolve(旧设置.workingDir)) {
      // 工作目录决定了文件与命令的边界，改到别处必须先经过用户显式同意
      const 确认 = await dialog.showMessageBox({
        type: 'question',
        title: '确认修改工作目录',
        message: '要把神识 的工作目录改到下面这个位置吗？',
        detail: `${新目录}\n\n改完之后，神识 只能在这个目录内读写文件、执行命令。`,
        buttons: ['改到该目录', '取消'],
        defaultId: 1,
        cancelId: 1,
        noLink: true
      })
      if (确认.response !== 0) throw new Error('已取消修改工作目录')
    }

    // 界面拿不到真实 Key：空串表示“不修改”，清除密钥必须走单独的 设置:清除密钥
    const 补丁 = 去空密钥(部分)

    const 结果 = 保存设置(补丁)
    // 落库之后的副作用各自兜底：任一抛错都不能让 handler reject，否则渲染层显示的仍是旧设置
    try {
      同步原生主题()
    } catch (错误) {
      console.warn('同步原生主题失败', 错误)
    }
    // 应用级副作用（开机自启、电源策略、桌宠窗口）交给 main 处理，注册层只发信号
    app.emit('设置:应用自有网关' as never, 结果)
    try {
      重排对话队列()
    } catch (错误) {
      console.warn('重排对话队列失败', 错误)
    }
    try {
      if (部分?.快捷键 || 部分?.自有网关?.常规?.全局热键 !== undefined) 重新注册快捷键(结果.快捷键)
    } catch (错误) {
      console.warn('重新注册快捷键失败', 错误)
    }
    if (
      旧设置.自有网关.权限.MCP服务器 !== 结果.自有网关.权限.MCP服务器 ||
      旧设置.推理MCP配置 !== 结果.推理MCP配置 ||
      旧设置.推理MCP启用 !== 结果.推理MCP启用
    ) {
      void 重载MCP(结果).catch(() => {})
    }
    try {
      fs.mkdirSync(结果.workingDir, { recursive: true })
    } catch {
      // 目录创建失败不阻断保存，后续文件操作会给出明确报错
    }
    try {
      const 模型目录 = 读取模型根目录()
      if (模型目录) fs.mkdirSync(模型目录, { recursive: true })
    } catch {
      // 模型目录不可写时，模型中枢页会给出明确报错
    }
    // 只保存不广播会让设置抽屉、能力页继续吃旧值；所有入口写入后统一通知。
    广播设置变更()
    // 设置变更进审计区：密钥类值一律不记；档位/目录/开关这类决定边界的值记「旧→新」，
    // 否则只留键名，事后无法回答「什么时候把门槛从按需改成了 ROOT」。
    const 变更键: string[] = []
    for (const [键, 值] of Object.entries((部分 || {}) as Record<string, unknown>)) {
      if (值 && typeof 值 === 'object' && !Array.isArray(值)) {
        for (const 子键 of Object.keys(值 as Record<string, unknown>)) 变更键.push(`${键}.${子键}`)
      } else {
        变更键.push(键)
      }
    }
    const 审计明细: Record<string, { 旧: string; 新: string }> = {}
    const 审计值 = (键: string, 值: unknown): string => {
      if (键 === 'workingDir') return String(值 || '').split(/[\\/]+/).filter(Boolean).slice(-2).join('\\') || '（空）'
      if (typeof 值 === 'boolean' || typeof 值 === 'number' || typeof 值 === 'string') return String(值)
      return JSON.stringify(值).slice(0, 60)
    }
    const 记差异 = (键: string, 旧值: unknown, 新值: unknown): void => {
      const 甲 = 审计值(键, 旧值)
      const 乙 = 审计值(键, 新值)
      if (甲 !== 乙) 审计明细[键] = { 旧: 甲.slice(0, 80), 新: 乙.slice(0, 80) }
    }
    for (const 键 of ['操作询问级别', 'defaultPermission', 'workingDir', '推理MCP启用']) {
      if (键 in (部分 || {})) {
        记差异(键, (旧设置 as unknown as Record<string, unknown>)[键], (结果 as unknown as Record<string, unknown>)[键])
      }
    }
    if (部分?.工具权限 && typeof 部分.工具权限 === 'object') {
      for (const [键, 值] of Object.entries(部分.工具权限)) {
        记差异(`工具权限.${键}`, (旧设置.工具权限 as unknown as Record<string, unknown>)[键], 值)
      }
    }
    if (部分?.自有网关 && typeof 部分.自有网关 === 'object') {
      const 新爪 = 部分.自有网关
      if (新爪.权限 && typeof 新爪.权限 === 'object') {
        const 旧权限 = (旧设置.自有网关.权限 || {}) as unknown as Record<string, unknown>
        const 新权限 = 新爪.权限 as unknown as Record<string, unknown>
        for (const 键 of Object.keys(新权限)) 记差异(`自有网关.权限.${键}`, 旧权限[键], 新权限[键])
      }
      if (新爪.沙盒 && typeof 新爪.沙盒 === 'object') {
        for (const 键 of ['操作系统沙箱', '剪贴板'] as const) {
          if (键 in 新爪.沙盒) 记差异(`自有网关.沙盒.${键}`, 旧设置.自有网关.沙盒[键], 新爪.沙盒[键])
        }
      }
    }
    审计设置变更({ 变更键, 变更明细: 审计明细 })
    return 读取设置供界面()
  })

  注册通道('设置:清除密钥', (_事件, 键: string) => {
    const 映射: Record<string, string> = {
      apiKey: 密钥键.模型,
      searchApiKey: 密钥键.搜索,
      图像ApiKey: 密钥键.图像,
      视频ApiKey: 密钥键.视频
    }
    const 目标 = 映射[String(键 || '')]
    if (!目标) throw new Error('未知的密钥字段')
    删除密钥(目标)
    审计设置变更({ 变更键: [`密钥.${键}`], 变更明细: {} })
    广播设置变更()
    return 读取设置供界面()
  })

  注册通道('设置:选择工作目录', async () => {
    const 结果 = await dialog.showOpenDialog({
      title: '选择神识的工作目录',
      defaultPath: 读取设置().workingDir || 默认工作目录(),
      properties: ['openDirectory', 'createDirectory']
    })
    if (结果.canceled || 结果.filePaths.length === 0) return null
    return 结果.filePaths[0]
  })

  注册通道('设置:测试连接', async (_事件, 部分: Partial<应用设置>) => {
    const 合并 = 归一化设置({ ...读取设置(), ...去空密钥(部分) })
    return 测试模型连接(合并)
  })

  注册通道('设置:拉取模型', async (_事件, 部分: Partial<应用设置>) => {
    const 合并 = 归一化设置({ ...读取设置(), ...去空密钥(部分) })
    return 拉取模型列表(合并)
  })

  注册通道('设置:测试搜索', async (_事件, 部分: Partial<应用设置>) => {
    const 合并 = 归一化设置({ ...读取设置(), ...去空密钥(部分) })
    if (合并.searchProvider === 'off') return { ok: false, message: '联网搜索已关闭，请先选择搜索提供方' }
    try {
      const 结果 = await 搜索网页(合并, '神识 联网测试', 3)
      if (结果.length === 0) return { ok: false, message: '测试搜索没有返回结果' }
      return {
        ok: true,
        message: `联网正常：${结果.length} 条结果，第一条「${结果[0].title}」${结果[0].url}`
      }
    } catch (错误) {
      return { ok: false, message: `联网测试失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }
  })
}

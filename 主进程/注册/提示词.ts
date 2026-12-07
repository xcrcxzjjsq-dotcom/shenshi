/**
 * 提示词 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import fs from 'node:fs'
import { 注册通道 } from './基础'
import { 增强提示词智能 } from '../模型/提示词增强'
import { 构建系统提示, 读取核心提示词, 核心提示词路径 } from '../模型/提示词'
import { 取能力 } from '../内核/能力'
import type { 注册器 } from './基础'

const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '内核')

export function 注册提示词通道(注册通道: 注册器): void {
  注册通道('提示词:增强', (_事件, 文本: string) => 增强提示词智能(文本))
  注册通道('提示词:读取核心', () => 读取核心提示词())
  注册通道('提示词:保存核心', (_事件, 文本: string) => {
    const 内容 = String(文本 || '').trim()
    if (内容.length < 20) throw new Error('核心提示词不能少于 20 个字')
    if (内容.length > 40_000) throw new Error('核心提示词不能超过 40000 个字')
    fs.writeFileSync(核心提示词路径(), 内容, 'utf-8')
    return { ok: true, message: '核心提示词已保存，下一轮对话生效' }
  })
  注册通道('提示词:重置核心', () => {
    try {
      if (fs.existsSync(核心提示词路径())) fs.rmSync(核心提示词路径())
    } catch (错误) {
      throw new Error(`重置核心提示词失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
    }
    return { ok: true, message: '已恢复内置核心提示词' }
  })
  注册通道('提示词:预览', () => {
    const 设置 = 读取设置()
    const 完整 = 构建系统提示(设置, '（提示词预览）', '标准', { 知识片段: [] })
    return { 核心: 读取核心提示词(), 完整 }
  })
}

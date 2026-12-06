/**
 * 插件 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { dialog } from 'electron'
import { 导入外部插件文本, 导入外部插件路径 } from '../插件/导入插件'
import { 列出本机插件, 安装本机插件, 设置本机插件启用 } from '../市场/插件安装'
import type { 外部插件配置 } from '../../共享/类型'
import type { 注册器 } from './基础'

export function 注册插件通道(注册通道: 注册器): void {
  注册通道('插件:导入文件', async () => {
    const 结果 = await dialog.showOpenDialog({
      title: '上传本地插件',
      properties: ['openFile'],
      filters: [{ name: 'MCP 插件配置', extensions: ['json'] }]
    })
    if (结果.canceled || !结果.filePaths[0]) return []
    return 导入外部插件路径(结果.filePaths[0])
  })
  注册通道('插件:导入文件夹', async () => {
    const 结果 = await dialog.showOpenDialog({
      title: '上传本地插件文件夹',
      properties: ['openDirectory']
    })
    if (结果.canceled || !结果.filePaths[0]) return []
    return 导入外部插件路径(结果.filePaths[0])
  })
  注册通道('插件:导入文本', (_事件, 名称: string, 原文: string) =>
    导入外部插件文本(String(名称 || ''), String(原文 || ''))
  )
  注册通道('插件:列表', () => 列出本机插件())
  注册通道('插件:保存', (_事件, 名称: string, 配置: 外部插件配置, 启用?: boolean) => {
    if (!配置 || typeof 配置 !== 'object' || Array.isArray(配置)) throw new Error('法宝配置不合法')
    const 名 = String(名称 || 配置.名称 || '').trim()
    if (!名) throw new Error('法宝名称不能为空')
    return 安装本机插件(名, 配置, Boolean(启用))
  })
  注册通道('插件:启用', (_事件, 名称: string, 启用: boolean) =>
    设置本机插件启用(String(名称 || ''), Boolean(启用))
  )
}

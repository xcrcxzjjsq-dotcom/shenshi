/**
 * 专家个性 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import type { 专家个性类型 } from '../../共享/类型'
import { 保存专家个性, 列出专家个性, 删除专家个性, 导入专家个性文本, 导入专家个性路径, 设置专家个性启用 } from '../专家/专家个性库'
import { dialog } from 'electron'
import type { 注册器 } from './基础'

export function 规范专家类型(值: unknown): 专家个性类型 {
  if (值 === '专家' || 值 === '个性') return 值
  throw new Error('导入类型只能是「专家」或「个性」')
}

export function 注册专家个性通道(注册通道: 注册器): void {
注册通道('专家个性:列表', () => 列出专家个性())
  注册通道('专家个性:保存', (_事件, 输入: Parameters<typeof 保存专家个性>[0]) => 保存专家个性(输入))
  注册通道('专家个性:启用', (_事件, id: string, 启用: boolean) =>
    设置专家个性启用(String(id || ''), Boolean(启用))
  )
  注册通道('专家个性:删除', (_事件, id: string) => {
    删除专家个性(String(id || ''))
  })
  注册通道('专家个性:导入文件', async (_事件, 类型: unknown) => {
    const 条目类型 = 规范专家类型(类型)
    const 结果 = await dialog.showOpenDialog({
      title: `上传${条目类型}`,
      properties: ['openFile'],
      filters: [
        { name: `${条目类型}文件`, extensions: ['json', 'md'] },
        { name: 'JSON', extensions: ['json'] },
        { name: 'Markdown', extensions: ['md'] }
      ]
    })
    if (结果.canceled || !结果.filePaths[0]) return null
    return 导入专家个性路径(条目类型, 结果.filePaths[0])
  })
  注册通道('专家个性:导入文件夹', async (_事件, 类型: unknown) => {
    const 条目类型 = 规范专家类型(类型)
    const 结果 = await dialog.showOpenDialog({
      title: `上传${条目类型}文件夹`,
      properties: ['openDirectory']
    })
    if (结果.canceled || !结果.filePaths[0]) return null
    return 导入专家个性路径(条目类型, 结果.filePaths[0])
  })
  注册通道('专家个性:导入文本', (_事件, 类型: unknown, 名称: string, 原文: string) =>
    导入专家个性文本(规范专家类型(类型), String(名称 || ''), String(原文 || ''))
  )
}

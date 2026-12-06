/**
 * 技能 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 保存技能, 列出技能, 列出技能脚本, 删除技能, 卸载技能, 安装技能, 导入技能压缩包, 导入技能原文, 导入技能文件夹, 导入技能路径, 技能脚本风险, 设置技能启用, 读取技能, 运行技能脚本 } from '../技能/技能库'
import type { 技能写入, 技能脚本 } from '../../共享/类型'
import { dialog } from 'electron'
import path from 'node:path'
import { 抓取原始文本 } from '../搜索/网页抓取'
import type { 注册器 } from './基础'

export function 注册技能通道(注册通道: 注册器): void {
  注册通道('技能:列表', () => 列出技能())
  注册通道('技能:读取', (_事件, 文件: string) => 读取技能(文件))
  注册通道('技能:保存', (_事件, 输入: 技能写入) => {
    if (!输入 || typeof 输入 !== 'object') throw new Error('技能参数不合法')
    const 是编辑 = 输入.编辑 === true
    return 保存技能({
      name: String(输入.name || ''),
      description: String(输入.description || ''),
      tags: String(输入.tags || ''),
      content: String(输入.content || ''),
      file: 输入.file ? String(输入.file) : undefined,
      编辑: 是编辑,
      scripts: Array.isArray(输入.scripts)
        ? 输入.scripts
            .filter((项): 项 is 技能脚本 => Boolean(项 && typeof 项 === 'object'))
            .map((项) => ({ name: String(项.name || ''), content: String(项.content || '') }))
        : undefined
    }, { 拒绝重名: !是编辑 })
  })
  注册通道('技能:导入文件', async () => {
    const 结果 = await dialog.showOpenDialog({
      title: '导入技能文件',
      properties: ['openFile'],
      filters: [
        { name: '技能文件', extensions: ['md', 'zip'] },
        { name: 'Markdown 技能', extensions: ['md'] },
        { name: 'ZIP 技能包', extensions: ['zip'] }
      ]
    })
    if (结果.canceled || 结果.filePaths.length === 0) return null
    return 导入技能路径(结果.filePaths[0])
  })
  注册通道('技能:导入文件夹', async () => {
    const 结果 = await dialog.showOpenDialog({
      title: '导入技能文件夹',
      properties: ['openDirectory']
    })
    if (结果.canceled || 结果.filePaths.length === 0) return null
    return 导入技能文件夹(结果.filePaths[0])
  })
  注册通道('技能:导入压缩包', async (_事件, 名称: string, 数据: ArrayBuffer | Uint8Array) => {
    const 文件名 = path.basename(String(名称 || '导入技能.zip')).replace(/[\\/:*?"<>|]/g, '_')
    if (!/\.zip$/i.test(文件名)) throw new Error('只能导入 .zip 技能压缩包')
    return 导入技能压缩包(文件名, 数据)
  })
  注册通道('技能:导入文本', (_事件, 名称: string, 原文: string) => {
    const 文件名 = path.basename(String(名称 || '导入技能.md')).replace(/[\\/:*?"<>|]/g, '_')
    if (!/\.md$/i.test(文件名)) throw new Error('只能导入 .md 技能文件')
    return 导入技能原文(String(原文 || ''), 文件名)
  })
  注册通道('技能:导入网址', async (_事件, 网址: string) => {
    const 地址 = String(网址 || '').trim()
    if (!地址) throw new Error('请填写技能网址')
    const 内容 = await 抓取原始文本(地址, 1000000, 30000)
    let 建议文件名 = `网址技能-${Date.now()}.md`
    try {
      const 末段 = path.basename(new URL(内容.url).pathname)
      if (/\.md$/i.test(末段)) 建议文件名 = 末段
    } catch {
      // 网址解析失败时继续用时间戳文件名
    }
    return 导入技能原文(内容.text, 建议文件名)
  })
  注册通道('技能:删除', (_事件, 文件: string) => {
    删除技能(文件)
  })
  注册通道('技能:安装', (_事件, 文件: string) => 安装技能(文件))
  注册通道('技能:卸载', (_事件, 文件: string) => {
    卸载技能(文件)
  })
  注册通道('技能:启用', (_事件, 文件: string, 启用: boolean) => 设置技能启用(文件, Boolean(启用)))
  注册通道('技能:脚本列表', (_事件, 文件: string) => 列出技能脚本(文件))
  注册通道('技能:运行脚本', async (_事件, 文件: string, 脚本: string, 参数?: string) => {
    const 风险 = 技能脚本风险(文件, 脚本)
    const 风险行 = 风险.length > 0 ? `\n\n检测到风险特征：\n- ${风险.join('\n- ')}` : '\n\n未检出常见危险特征，但这不代表脚本安全。'
    const 同意 = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['仍然运行', '取消'],
      defaultId: 1,
      cancelId: 1,
      title: 风险.length > 0 ? '脚本含高风险操作' : '运行技能配套脚本',
      message: `确定运行 ${String(文件 || '')} / ${String(脚本 || '')} 吗？`,
      detail: `脚本会以当前用户身份在本机执行，参数：${String(参数 || '无')}${风险行}\n只应运行你信任的技能脚本。`
    })
    if (同意.response !== 0) return { ok: false, message: '用户取消运行脚本' }
    return 运行技能脚本(文件, 脚本, String(参数 || ''))
  })
}

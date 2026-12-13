/**
 * 数据 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 备份数据, 导出会话, 导出全部会话, 导出知识库, 默认导出文件名, 默认备份目录, 默认导出目录 } from '../数据层/导出'
import type { 导出格式 } from '../../共享/类型'
import { 列出会话 } from '../数据层/会话仓库'
import { dialog } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { 取能力, 取能力模块 } from '../内核/能力'
import { 恢复备份, 生成诊断包 } from '../诊断/诊断'
import { 读取架构版本 } from '../数据层/数据库'
import { 安排重启 } from '../重启'
import type { 注册器 } from './基础'

// 设置与缓存清理经内核派发，调用方 '注册'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '注册')
const 缓存清理 = 取能力模块<typeof import('../数据层/缓存清理')>('数据层.缓存清理', '注册')

export function 注册数据通道(注册通道: 注册器): void {
注册通道('数据:导出会话', async (_事件, 会话id: string, 格式: 导出格式 = 'md') => {
    const 会话 = 列出会话().find((项) => 项.id === 会话id)
    const 设 = 读取设置()
    const 结果 = await dialog.showSaveDialog({
      title: '导出这个对话',
      defaultPath: path.join(设.导出目录 || 默认导出目录(), 默认导出文件名(会话?.title || '神识对话', 格式)),
      filters: [
        { name: 'Markdown', extensions: ['md'] },
        { name: 'Word 文档', extensions: ['docx'] },
        { name: 'PDF 文档', extensions: ['pdf'] }
      ]
    })
    if (结果.canceled || !结果.filePath) return { ok: false, message: '已取消导出' }
    const 文件 = await 导出会话(会话id, 结果.filePath, 格式)
    return { ok: true, message: `已导出：${文件}` }
  })

  注册通道('数据:导出全部会话', async (_事件, 格式: 导出格式 = 'md') => {
    const 设 = 读取设置()
    const 结果 = await dialog.showSaveDialog({
      title: '导出全部对话',
      defaultPath: path.join(设.导出目录 || 默认导出目录(), 默认导出文件名('神识全部对话', 格式)),
      filters: [
        { name: 'Markdown', extensions: ['md'] },
        { name: 'Word 文档', extensions: ['docx'] },
        { name: 'PDF 文档', extensions: ['pdf'] }
      ]
    })
    if (结果.canceled || !结果.filePath) return { ok: false, message: '已取消导出' }
    const 文件 = await 导出全部会话(结果.filePath, 格式)
    return { ok: true, message: `已导出：${文件}` }
  })

  注册通道('数据:导出知识库', async (_事件, 格式: 'md' | 'json' = 'md', 目标?: string) => {
    const 设 = 读取设置()
    let 文件 = String(目标 || '').trim()
    if (!文件) {
      const 结果 = await dialog.showSaveDialog({
        title: '导出知识库',
        defaultPath: path.join(
          设.导出目录 || 默认导出目录(),
          默认导出文件名('神识知识库', 格式 === 'json' ? 'md' : 'md').replace(/\.md$/i, 格式 === 'json' ? '.json' : '.md')
        ),
        filters: 格式 === 'json'
          ? [{ name: 'JSON', extensions: ['json'] }]
          : [{ name: 'Markdown', extensions: ['md'] }]
      })
      if (结果.canceled || !结果.filePath) return { ok: false, message: '已取消导出' }
      文件 = 结果.filePath
    }
    const 写出 = 导出知识库(文件, 格式 === 'json' ? 'json' : 'md')
    return { ok: true, message: `知识库已导出：${写出}` }
  })

  注册通道('数据:导出上下文对比', async (_事件, 文本: string, 建议文件名?: string) => {
    if (typeof 文本 !== 'string' || !文本.trim()) return { ok: false, message: '没有可导出的对比内容' }
    if (文本.length > 8_000_000) return { ok: false, message: '对比内容超过 8 MB，已拒绝导出' }
    const 设 = 读取设置()
    const 名称 = path
      .basename(String(建议文件名 || '上下文对比.json'))
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
      .trim() || '上下文对比.json'
    const 默认名 = 名称.toLowerCase().endsWith('.json') ? 名称 : `${名称}.json`
    const 结果 = await dialog.showSaveDialog({
      title: '导出上下文对比',
      defaultPath: path.join(设.导出目录 || 默认导出目录(), 默认名),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (结果.canceled || !结果.filePath) return { ok: false, message: '已取消导出' }
    const 文件 = 结果.filePath.toLowerCase().endsWith('.json') ? 结果.filePath : `${结果.filePath}.json`
    fs.mkdirSync(path.dirname(文件), { recursive: true })
    fs.writeFileSync(文件, 文本, 'utf-8')
    return { ok: true, message: `上下文对比已导出：${文件}` }
  })

  注册通道('数据:架构版本', () => 读取架构版本())

  注册通道('数据:备份数据', async () => {
    const 设 = 读取设置()
    const 结果 = await dialog.showOpenDialog({
      title: '选择备份存放位置',
      defaultPath: 设.备份目录 || 默认备份目录(),
      properties: ['openDirectory', 'createDirectory']
    })
    if (结果.canceled || 结果.filePaths.length === 0) return { ok: false, message: '已取消备份' }
    const 目录 = 备份数据(结果.filePaths[0])
    return { ok: true, message: `已备份到：${目录}` }
  })

  注册通道('数据:生成诊断包', async () => {
    const 设 = 读取设置()
    const 结果 = await dialog.showSaveDialog({
      title: '生成诊断包',
      defaultPath: path.join(设.导出目录 || 默认导出目录(), `神识诊断-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}${String(new Date().getDate()).padStart(2, '0')}.zip`),
      filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }]
    })
    if (结果.canceled || !结果.filePath) return { ok: false, message: '已取消生成诊断包' }
    const 文件 = await 生成诊断包(结果.filePath)
    return { ok: true, message: `诊断包已生成：${文件}（不含对话数据库与完整密钥）` }
  })

  注册通道('数据:恢复备份', async () => {
    const 选择 = await dialog.showOpenDialog({
      title: '选择备份文件夹',
      properties: ['openDirectory'],
      buttonLabel: '用这个备份恢复'
    })
    if (选择.canceled || 选择.filePaths.length === 0) return { ok: false, message: '已取消恢复' }
    const 确认 = await dialog.showMessageBox({
      type: 'warning',
      title: '确认恢复备份',
      message: '恢复会用备份里的数据覆盖当前对话与技能。',
      detail: `备份目录：${选择.filePaths[0]}\n\n恢复前会自动把当前数据复制到「恢复前自动备份-日期」文件夹；恢复完成后神识 会自动重启。`,
      buttons: ['确认恢复并重启', '取消'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    })
    if (确认.response !== 0) return { ok: false, message: '已取消恢复' }
    const 结果 = 恢复备份(选择.filePaths[0])
    if (结果.ok && 结果.重启) {
      // 等界面把成功提示显示出来再重启，避免用户以为程序崩了
      安排重启(1600)
    }
    return { ok: 结果.ok, message: 结果.message }
  })

  注册通道('数据:缓存信息', () => 缓存清理.读取缓存信息())

  注册通道('数据:清除缓存', async (_事件, 键?: string) => 缓存清理.清除缓存(typeof 键 === 'string' ? 键 : undefined))
}


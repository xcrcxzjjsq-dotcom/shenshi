import fs from 'node:fs'
import path from 'node:path'
import { BrowserWindow, dialog, shell, type IpcMainInvokeEvent, type OpenDialogOptions } from 'electron'
import type {
  中枢凭据输入,
  中枢本地导入输入,
  中枢模型保存输入,
  中枢供应商保存输入,
  中枢一键设置
} from '../../共享/模型中枢'
import {
  读取中枢概览,
  保存中枢供应商,
  删除中枢供应商,
  保存中枢凭据,
  切换中枢凭据,
  删除中枢凭据,
  拉取供应商模型,
  保存中枢模型,
  删除中枢模型,
  保存中枢回退模型,
  设置中枢模型启用,
  设为中枢当前模型,
  导入本地模型,
  登记目录,
  发现模型,
  检测模型,
  保存中枢一键设置,
  一键优化,
  一键体检,
  运行诊断包,
  启动当前本地模型,
  停止当前本地模型,
  设置运行时可执行
} from './服务'
import { 读取模型根目录, 读取运行时可执行路径, 读取凭据列表 } from './仓库'
import { 下载模型组件, 删除模型组件, 取模型组件概览 } from './组件'

type 注册器 = (通道: string, 处理: (事件: IpcMainInvokeEvent, ...参数: any[]) => unknown) => void

function 窗口(事件: IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(事件.sender)
}

async function 打开选择框(事件: IpcMainInvokeEvent, 选项: OpenDialogOptions) {
  const 父窗口 = 窗口(事件)
  return 父窗口 ? dialog.showOpenDialog(父窗口, 选项) : dialog.showOpenDialog(选项)
}

export function 注册模型中枢通道(注册通道: 注册器): void {
  注册通道('模型中枢:概览', (_事件, 强制?: boolean) => 读取中枢概览(Boolean(强制)))
  注册通道('模型中枢:发现', () => 发现模型())
  注册通道('模型中枢:组件概览', () => 取模型组件概览())
  注册通道('模型中枢:下载组件', (_事件, id: string) => 下载模型组件(String(id || '')))
  注册通道('模型中枢:删除组件', (_事件, id: string) => 删除模型组件(String(id || '')))

  注册通道('模型中枢:保存供应商', (_事件, 输入: 中枢供应商保存输入) => 保存中枢供应商(输入))
  注册通道('模型中枢:删除供应商', (_事件, id: string) => 删除中枢供应商(String(id || '')))
  注册通道('模型中枢:凭据列表', (_事件, 供应商id: string) => 读取凭据列表(String(供应商id || '')))
  注册通道('模型中枢:保存凭据', (_事件, 输入: 中枢凭据输入) => 保存中枢凭据(输入))
  注册通道('模型中枢:切换凭据', (_事件, 供应商id: string, 凭据id: string) =>
    切换中枢凭据(String(供应商id || ''), String(凭据id || ''))
  )
  注册通道('模型中枢:删除凭据', (_事件, 供应商id: string, 凭据id: string) =>
    删除中枢凭据(String(供应商id || ''), String(凭据id || ''))
  )
  注册通道('模型中枢:拉取供应商模型', (_事件, 供应商id: string) => 拉取供应商模型(String(供应商id || '')))

  注册通道('模型中枢:保存模型', (_事件, 输入: 中枢模型保存输入) => 保存中枢模型(输入))
  注册通道('模型中枢:删除模型', (_事件, id: string) => 删除中枢模型(String(id || '')))
  注册通道('模型中枢:设置启用', (_事件, id: string, 启用: boolean) => 设置中枢模型启用(String(id || ''), Boolean(启用)))
  注册通道('模型中枢:设为当前', (_事件, id: string) => 设为中枢当前模型(String(id || '')))
  注册通道('模型中枢:保存回退', (_事件, ids: string[]) =>
    保存中枢回退模型(Array.isArray(ids) ? ids.map((项) => String(项 || '')) : [])
  )
  注册通道('模型中枢:导入本地', (_事件, 输入: 中枢本地导入输入) => 导入本地模型(输入))
  注册通道('模型中枢:登记目录', (_事件, 目录: string, 设为当前?: boolean) => 登记目录(String(目录 || ''), Boolean(设为当前)))
  注册通道('模型中枢:检测', (_事件, id: string) => 检测模型(String(id || '')))

  注册通道('模型中枢:一键设置', (_事件, 部分: Partial<中枢一键设置>) => 保存中枢一键设置(部分 || {}))
  注册通道('模型中枢:一键优化', (_事件, id?: string) => 一键优化(id ? String(id) : undefined))
  注册通道('模型中枢:体检', () => 一键体检())
  注册通道('模型中枢:诊断包', () => 运行诊断包())

  注册通道('模型中枢:启动本地', () => 启动当前本地模型())
  注册通道('模型中枢:停止本地', () => 停止当前本地模型())
  注册通道('模型中枢:设置可执行', (_事件, 路径: string) => 设置运行时可执行(String(路径 || '')))

  注册通道('模型中枢:选择模型文件', async (事件) => {
    const 结果 = await 打开选择框(事件, {
      title: '选择 GGUF 模型文件',
      properties: ['openFile'],
      filters: [{ name: 'GGUF 模型', extensions: ['gguf'] }]
    })
    if (结果.canceled || 结果.filePaths.length === 0) return null
    return 结果.filePaths[0]
  })

  注册通道('模型中枢:选择目录', async (事件, 指定?: string) => {
    const 结果 = await 打开选择框(事件, {
      title: '选择模型目录',
      defaultPath: 指定 || 读取模型根目录() || undefined,
      properties: ['openDirectory', 'createDirectory']
    })
    if (结果.canceled || 结果.filePaths.length === 0) return null
    return 结果.filePaths[0]
  })

  注册通道('模型中枢:选择可执行', async (事件) => {
    const 结果 = await 打开选择框(事件, {
      title: '选择 llama-server 可执行文件',
      defaultPath: 读取运行时可执行路径() || undefined,
      properties: ['openFile'],
      filters: [{ name: '可执行文件', extensions: ['exe'] }]
    })
    if (结果.canceled || 结果.filePaths.length === 0) return null
    return 结果.filePaths[0]
  })

  注册通道('模型中枢:打开模型目录', async (_事件, 目录?: string) => {
    const 目标 = String(目录 || 读取模型根目录() || '').trim()
    if (!目标) throw new Error('还没有设置模型目录')
    if (!fs.existsSync(目标)) throw new Error(`目录不存在：${目标}`)
    await shell.openPath(path.resolve(目标))
  })
}

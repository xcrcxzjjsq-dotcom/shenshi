/**
 * 编码 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 取浏览器窗口, 注册通道 } from './基础'
import {
  保存编码文件,
  列出编码目录,
  删除编码文件,
  搜索编码文件,
  新建编码文件,
  移动编码文件,
  读取编码文件,
  读取编码概览,
  批量移动编码文件,
  批量复制编码文件,
  批量删除编码文件,
  切换编码Git分支,
  取消暂存编码Git变更,
  提交编码Git变更,
  暂存编码Git变更,
  读取编码Git分支列表,
  读取编码Git历史,
  读取编码Git差异,
  读取编码Git提交详情,
  读取编码Git状态,
  取符号索引,
  查测试映射,
  查符号引用,
  查询编码语义,
  启动编码Shell,
  执行编码Shell,
  关闭编码Shell
} from '../编码/入口'
import { dialog } from 'electron'
import { 取能力 } from '../内核/能力'
import { 撤回最近编码批量变更, 读取最近编码批量变更 } from '../工具/编码工具'
import type { 注册器 } from './基础'

// 设置能力经内核派发，调用方 '注册'
const 保存设置 = 取能力<typeof import('../数据层/设置仓库').保存设置>('数据层.保存设置', '注册')

export function 注册编码通道(注册通道: 注册器): void {
  注册通道('编码:概览', () => 读取编码概览())
  注册通道('编码:选择目录', async (事件) => {
    const 窗口 = 取浏览器窗口(事件)
    const 结果 = await dialog.showOpenDialog(窗口, {
      title: '选择编码工作区',
      properties: ['openDirectory', 'createDirectory']
    })
    if (结果.canceled || !结果.filePaths[0]) return { ...读取编码概览(), 取消选择: true }
    保存设置({ 编码工作区目录: 结果.filePaths[0] })
    return 读取编码概览()
  })
  注册通道('编码:列目录', (_事件, 相对路径: string) => 列出编码目录(String(相对路径 ?? '')))
  注册通道('编码:读取', (_事件, 相对路径: string) => 读取编码文件(String(相对路径 ?? '')))
  注册通道('编码:搜索', (_事件, 关键词: string, 相对路径?: string, 上限?: number) =>
    搜索编码文件(String(关键词 ?? ''), String(相对路径 ?? ''), Number(上限) || 50)
  )
  注册通道('编码:保存', (_事件, 相对路径: string, 内容: string, 修订: number) =>
    保存编码文件(String(相对路径 ?? ''), String(内容 ?? ''), Number(修订) || 0)
  )
  注册通道('编码:新建', (_事件, 相对路径: string, 内容: string) =>
    新建编码文件(String(相对路径 ?? ''), String(内容 ?? ''))
  )
  注册通道('编码:移动', (_事件, 原路径: string, 新路径: string, 修订?: number) =>
    移动编码文件(String(原路径 ?? ''), String(新路径 ?? ''), 修订)
  )
  注册通道('编码:删除', (_事件, 相对路径: string, 修订?: number) =>
    删除编码文件(String(相对路径 ?? ''), 修订)
  )
  注册通道('编码:批量移动', (_事件, 路径们: string[], 目标目录: string) =>
    批量移动编码文件(Array.isArray(路径们) ? 路径们.map((项) => String(项 ?? '')) : [], String(目标目录 ?? ''))
  )
  注册通道('编码:批量复制', (_事件, 路径们: string[], 目标目录: string) =>
    批量复制编码文件(Array.isArray(路径们) ? 路径们.map((项) => String(项 ?? '')) : [], String(目标目录 ?? ''))
  )
  注册通道('编码:批量删除', (_事件, 路径们: string[]) =>
    批量删除编码文件(Array.isArray(路径们) ? 路径们.map((项) => String(项 ?? '')) : [])
  )
  注册通道('编码:启动Shell', () => 启动编码Shell())
  注册通道('编码:执行Shell', (_事件, id: string, 命令: string) =>
    执行编码Shell(String(id ?? ''), String(命令 ?? ''))
  )
  注册通道('编码:关闭Shell', (_事件, id: string) => 关闭编码Shell(String(id ?? '')))
  注册通道('编码:最近变更', () => 读取最近编码批量变更())
  注册通道('编码:撤回变更', () => 撤回最近编码批量变更())
  注册通道('编码:Git状态', () => 读取编码Git状态())
  注册通道('编码:Git差异', (_事件, 相对路径: string) => 读取编码Git差异(String(相对路径 ?? '')))
  注册通道('编码:Git历史', () => 读取编码Git历史())
  注册通道('编码:Git提交', (_事件, 哈希: string) => 读取编码Git提交详情(String(哈希 ?? '')))
  注册通道('编码:Git分支列表', () => 读取编码Git分支列表())
  注册通道('编码:Git暂存', (_事件, 路径们: string[]) => 暂存编码Git变更(路径们))
  注册通道('编码:Git取消暂存', (_事件, 路径们: string[]) => 取消暂存编码Git变更(路径们))
  注册通道('编码:Git提交变更', (_事件, 消息: string) => 提交编码Git变更(String(消息 ?? '')))
  注册通道('编码:Git切换分支', (_事件, 分支: string) => 切换编码Git分支(String(分支 ?? '')))
  注册通道('编码:语义跳转', (_事件, 相对路径: string, 行: number, 列: number) =>
    查询编码语义(String(相对路径 ?? ''), Number(行) || 1, Number(列) || 1)
  )
  注册通道('编码:符号索引', (_事件, 上限?: number) => 取符号索引({ 上限: Number(上限) || undefined }))
  注册通道('编码:符号引用', (_事件, 名称: string) => 查符号引用(String(名称 ?? '')))
  注册通道('编码:测试映射', (_事件, 路径们: string[]) => 查测试映射(Array.isArray(路径们) ? 路径们 : []))
}

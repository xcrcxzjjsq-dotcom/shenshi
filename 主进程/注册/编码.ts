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
  规范化编码工作区,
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
  读取编码Git冲突,
  读取编码Git冲突详情,
  解决编码Git冲突,
  写入编码Git合并结果,
  继续编码Git合并,
  取消编码Git合并,
  取符号索引,
  查测试映射,
  查符号引用,
  查询编码语义,
  查询语义补全,
  查询语义诊断,
  查询语义悬停,
  查询LSP能力,
  读取LSP配置,
  读取LSP状态,
  读取LSP配置文件,
  保存用户LSP配置,
  清除用户LSP配置,
  重命名LSP符号,
  关闭LSP服务,
  重命名语义符号,
  启动编码Shell,
  启动交互Shell,
  写入交互Shell,
  调整交互Shell,
  执行编码Shell,
  关闭编码Shell,
  读取编码运行时,
  停止编码运行时
} from '../编码/入口'
import { app, dialog } from 'electron'
import type { IpcMainInvokeEvent, OpenDialogOptions } from 'electron'
import path from 'node:path'
import { 取能力 } from '../内核/能力'
import { 撤回最近编码批量变更, 读取最近编码批量变更 } from '../工具/编码工具'
import type { 注册器 } from './基础'

// 设置能力经内核派发，调用方 '注册'
const 保存设置 = 取能力<typeof import('../数据层/设置仓库').保存设置>('数据层.保存设置', '注册')
// 任务域负责校验显式工作区根，编码搜索只接受它认可的范围
const 解析工作区根 = 取能力<typeof import('../任务/工作区浏览').解析工作区根>('任务域.工作区根', '注册')

// 工作区 .神识/lsp.json 可以启动任意本机命令，首次使用必须让用户看见命令并确认。
// 按“根目录 + 配置指纹”记忆；配置改动后会重新询问。
const LSP信任 = new Map<string, string>()
const LSP确认中 = new Map<string, Promise<boolean>>()

/** 用户级语言服务器路径；不写进工作区，换机器后重新选择一次即可 */
function 用户LSP配置文件(): string {
  return path.join(app.getPath('userData'), 'lsp-servers.json')
}

function 读用户LSP配置() {
  return 读取LSP配置文件(用户LSP配置文件())
}

/** 工作区显式配置的服务器可能启动任意命令；首次执行前必须让用户确认 */
async function 确保LSP信任(事件: IpcMainInvokeEvent, 根: string): Promise<boolean> {
  const 配置 = 读取LSP配置(根)
  if (!配置.length) return true
  const 指纹 = JSON.stringify(配置.map((项) => ({ 命令: 项.命令, 参数: 项.参数 || [], 扩展: 项.扩展 })))
  const 键 = `${根}\0${指纹}`
  const 记录 = LSP信任.get(键)
  if (记录 === '允许') return true
  if (记录 === '拒绝') return false
  let 确认 = LSP确认中.get(键)
  if (!确认) {
    确认 = (async () => {
      const 窗口 = 取浏览器窗口(事件)
      const 详情 = 配置
        .map((项) => `${项.扩展.join('、')}：${项.命令} ${(项.参数 || []).join(' ')}`.trim())
        .join('\n')
        .slice(0, 1200)
      const 选项 = {
        type: 'warning' as const,
        title: '启用工作区语言服务器',
        message: '这个工作区配置了外部语言服务器',
        detail: `语言服务器会以当前用户权限启动，请确认命令可信：\n\n${详情}`,
        buttons: ['允许', '取消'],
        defaultId: 1,
        cancelId: 1,
        noLink: true
      }
      const 选择 = 窗口 ? await dialog.showMessageBox(窗口, 选项) : await dialog.showMessageBox(选项)
      return 选择.response === 0
    })().then((允许) => {
      LSP信任.set(键, 允许 ? '允许' : '拒绝')
      return 允许
    }).finally(() => {
      LSP确认中.delete(键)
    })
    LSP确认中.set(键, 确认)
  }
  return 确认
}

export function 注册编码通道(注册通道: 注册器): void {
  注册通道('编码:概览', () => 读取编码概览())
  注册通道('编码:设目录', (_事件, 目录: string) => {
    const 根 = 规范化编码工作区(String(目录 ?? ''))
    保存设置({ 编码工作区目录: 根 })
    return 读取编码概览()
  })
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
  注册通道('编码:搜索', (_事件, 关键词: string, 相对路径?: string, 上限?: number, 根目录?: string) => {
    const 根 = String(根目录 ?? '').trim()
    const 安全根 = 根 ? 解析工作区根('', 根) : undefined
    return 搜索编码文件(String(关键词 ?? ''), String(相对路径 ?? ''), Number(上限) || 50, 安全根)
  })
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
  注册通道('编码:启动交互Shell', () => 启动交互Shell())
  注册通道('编码:写入Shell', (_事件, id: string, 数据: string) =>
    写入交互Shell(String(id ?? ''), String(数据 ?? ''))
  )
  注册通道('编码:调整Shell', (_事件, id: string, 列: number, 行: number) =>
    调整交互Shell(String(id ?? ''), Number(列), Number(行))
  )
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
  注册通道('编码:Git冲突', () => 读取编码Git冲突())
  注册通道('编码:Git冲突详情', (_事件, 相对路径: string) => 读取编码Git冲突详情(String(相对路径 ?? '')))
  注册通道('编码:Git解决冲突', (_事件, 相对路径: string, 选择: string) =>
    解决编码Git冲突(String(相对路径 ?? ''), 选择 as '我方' | '对方' | '两者')
  )
  注册通道('编码:Git写入合并', (_事件, 相对路径: string, 内容: string) =>
    写入编码Git合并结果(String(相对路径 ?? ''), String(内容 ?? ''))
  )
  注册通道('编码:Git继续合并', () => 继续编码Git合并())
  注册通道('编码:Git取消合并', () => 取消编码Git合并())
  注册通道('编码:语义跳转', (_事件, 相对路径: string, 行: number, 列: number, 内容?: string) =>
    查询编码语义(String(相对路径 ?? ''), Number(行) || 1, Number(列) || 1, typeof 内容 === 'string' ? 内容 : undefined)
  )
  注册通道('编码:语义补全', (_事件, 相对路径: string, 行: number, 列: number, 触发字符?: string, 内容?: string) =>
    查询语义补全(
      String(相对路径 ?? ''),
      Number(行) || 1,
      Number(列) || 1,
      触发字符,
      undefined,
      typeof 内容 === 'string' ? 内容 : undefined
    )
  )
  注册通道('编码:语义诊断', (_事件, 相对路径: string, 内容?: string) =>
    查询语义诊断(String(相对路径 ?? ''), undefined, typeof 内容 === 'string' ? 内容 : undefined)
  )
  注册通道('编码:语义悬停', (_事件, 相对路径: string, 行: number, 列: number, 内容?: string) =>
    查询语义悬停(
      String(相对路径 ?? ''),
      Number(行) || 1,
      Number(列) || 1,
      undefined,
      typeof 内容 === 'string' ? 内容 : undefined
    )
  )
  注册通道('编码:LSP状态', () => 读取LSP状态(读取编码概览().根目录, 读用户LSP配置()))
  注册通道('编码:运行时', () => 读取编码运行时())
  注册通道('编码:停止运行时', () => 停止编码运行时())
  注册通道('编码:LSP选择服务器', async (事件, 扩展: string[], 语言?: string, 参数?: string[]) => {
    const 根 = 读取编码概览().根目录
    const 状态 = 读取LSP状态(根, 读用户LSP配置())
    const 允许 = new Set(状态.flatMap((项) => 项.扩展))
    const 目标扩展 = (Array.isArray(扩展) ? 扩展 : [])
      .map((值) => String(值).trim().toLowerCase())
      .filter((值) => 允许.has(值))
    if (!目标扩展.length) return { ok: false, message: '没有可配置的语言' }
    const 窗口 = 取浏览器窗口(事件)
    const 选项: OpenDialogOptions = {
      title: '选择语言服务器可执行文件',
      properties: ['openFile'],
      filters: process.platform === 'win32'
        ? [{ name: '可执行文件', extensions: ['exe', 'cmd', 'bat'] }, { name: '所有文件', extensions: ['*'] }]
        : [{ name: '所有文件', extensions: ['*'] }]
    }
    const 结果 = 窗口 ? await dialog.showOpenDialog(窗口, 选项) : await dialog.showOpenDialog(选项)
    const 文件 = 结果.filePaths[0]
    if (结果.canceled || !文件) return { ok: false, message: '已取消' }
    try {
      保存用户LSP配置(用户LSP配置文件(), 目标扩展, 文件, Array.isArray(参数) ? 参数 : [], String(语言 || ''))
      关闭LSP服务()
      return { ok: true, message: `已保存 ${语言 || 目标扩展.join('、')} 语言服务器` }
    } catch (错误) {
      return { ok: false, message: 错误 instanceof Error ? 错误.message : '保存语言服务器失败' }
    }
  })
  注册通道('编码:LSP清除服务器', (_事件, 扩展: string[]) => {
    try {
      const 目标 = (Array.isArray(扩展) ? 扩展 : []).map((值) => String(值).trim().toLowerCase())
      if (!目标.length) return { ok: false, message: '没有可清除的语言服务器' }
      清除用户LSP配置(用户LSP配置文件(), 目标)
      关闭LSP服务()
      return { ok: true, message: '已清除自定义语言服务器' }
    } catch (错误) {
      return { ok: false, message: 错误 instanceof Error ? 错误.message : '清除语言服务器失败' }
    }
  })
  注册通道('编码:LSP查询', async (事件, 动作: string, 相对路径: string, 行: number, 列: number, 内容?: string) => {
    const 动作值: '悬停' | '补全' | '定义' | '诊断' =
      动作 === '悬停' || 动作 === '补全' || 动作 === '定义' || 动作 === '诊断' ? 动作 : '悬停'
    const 根 = 读取编码概览().根目录
    const 路径 = String(相对路径 ?? '')
    const 用户配置 = 读用户LSP配置()
    const 配置 = 读取LSP配置(根)
    if (配置.length) {
      const 指纹 = JSON.stringify(配置.map((项) => ({ 命令: 项.命令, 参数: 项.参数 || [], 扩展: 项.扩展 })))
      const 键 = `${根}\0${指纹}`
      let 记录 = LSP信任.get(键)
      if (!记录) {
        // 自动诊断、悬停和手动按钮可能同时到达；只弹一次确认，其余请求等待同一结果。
        let 确认 = LSP确认中.get(键)
        if (!确认) {
          确认 = (async () => {
            const 窗口 = 取浏览器窗口(事件)
            const 详情 = 配置
              .map((项) => `${项.扩展.join('、')}：${项.命令} ${(项.参数 || []).join(' ')}`.trim())
              .join('\n')
              .slice(0, 1200)
            const 选项 = {
              type: 'warning' as const,
              title: '启用工作区语言服务器',
              message: '这个工作区配置了外部语言服务器',
              detail: `语言服务器会以当前用户权限启动，请确认命令可信：\n\n${详情}`,
              buttons: ['允许', '取消'],
              defaultId: 1,
              cancelId: 1,
              noLink: true
            }
            const 选择 = 窗口 ? await dialog.showMessageBox(窗口, 选项) : await dialog.showMessageBox(选项)
            return 选择.response === 0
          })().then((允许) => {
            记录 = 允许 ? '允许' : '拒绝'
            LSP信任.set(键, 记录)
            return 允许
          }).finally(() => {
            LSP确认中.delete(键)
          })
          LSP确认中.set(键, 确认)
        }
        const 允许 = await 确认
        if (!允许) {
          return {
            ok: false,
            说明: '已取消启用该工作区的语言服务器',
            动作: 动作值,
            路径,
            行: Number(行) || 1,
            列: Number(列) || 1,
            悬停: '',
            补全: [],
            定义: [],
            诊断: [],
            错误: '已取消启用该工作区的语言服务器'
          }
        }
      } else if (记录 === '拒绝') {
        return {
          ok: false,
          说明: '该工作区的语言服务器未获允许',
          动作: 动作值,
          路径,
          行: Number(行) || 1,
          列: Number(列) || 1,
          悬停: '',
          补全: [],
          定义: [],
          诊断: [],
          错误: '该工作区的语言服务器未获允许'
        }
      }
    }
    return 查询LSP能力(根, 路径, 动作值, Number(行) || 1, Number(列) || 1, typeof 内容 === 'string' ? 内容 : undefined, 用户配置)
  })
  注册通道('编码:LSP重命名', async (事件, 相对路径: string, 行: number, 列: number, 新名称: string) => {
    const 根 = 读取编码概览().根目录
    if (!(await 确保LSP信任(事件, 根))) {
      return {
        ok: false,
        说明: '该工作区的语言服务器未获允许',
        旧名称: '',
        新名称: String(新名称 ?? ''),
        修改: [],
        错误: '该工作区的语言服务器未获允许'
      }
    }
    return 重命名LSP符号(
      根,
      String(相对路径 ?? ''),
      Number(行) || 1,
      Number(列) || 1,
      String(新名称 ?? ''),
      读用户LSP配置()
    )
  })
  注册通道('编码:语义重命名', (_事件, 相对路径: string, 行: number, 列: number, 新名称: string) =>
    重命名语义符号(String(相对路径 ?? ''), Number(行) || 1, Number(列) || 1, 新名称)
  )
  注册通道('编码:符号索引', (_事件, 上限?: number) => 取符号索引({ 上限: Number(上限) || undefined }))
  注册通道('编码:符号引用', (_事件, 名称: string) => 查符号引用(String(名称 ?? '')))
  注册通道('编码:测试映射', (_事件, 路径们: string[]) => 查测试映射(Array.isArray(路径们) ? 路径们 : []))
}

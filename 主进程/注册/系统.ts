/**
 * 系统 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { BrowserWindow, Notification, app, clipboard, desktopCapturer, dialog, ipcMain, net, screen, session, shell } from 'electron'
import { 总线, 注册通道 } from './基础'
import { 内核宿主 } from '../内核/实例'
import type { 目录通道条目, 附件内容 } from '../../共享/类型'
import { 解析附件文件, 解析附件缓冲 } from '../附件/解析附件'
import { 检索对话上下文, 读取上下文附件 } from '../上下文检索'
import { 数据目录, 默认工作目录 } from '../基础/路径'
import { 取能力 } from '../内核/能力'
import { 自动备份目录 } from '../数据层/导出'
import { 全部任务工作区目录 } from '../任务/任务工作区'
import fs from 'node:fs'
import path from 'node:path'
import { 是否允许打开 } from '../安全/路径白名单'
import mammoth from 'mammoth'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { 保存数据根位置, 复制数据根到, 数据根信息 } from '../基础/数据根'
import { 安排重启 } from '../重启'
import { 读取模型根目录 } from '../模型中枢/仓库'
import { createHash } from 'node:crypto'
import os from 'node:os'
import { 崩溃日志目录 } from '../诊断/诊断'
import { 伙伴图数据, 应用桌宠窗口, 是桌宠页, 桌宠形象值, 桌宠窗口, 设桌宠状态 } from '../桌宠/状态'
import { 注册桌宠通道 } from './桌宠'
import { 注册启动通道 } from './启动'
import { 注册自有网关通道 } from './自有网关'
import { 应用标题栏主题 } from '../界面/原生主题'
import { 注册设置窗口通道 } from './设置窗口'
import { 安装程序更新, 检查程序更新 } from '../更新/程序更新'
import { 注册数据通道 } from './数据'
import type { 注册器 } from './基础'

// 设置能力经内核派发，调用方 '注册'
const 保存设置 = 取能力<typeof import('../数据层/设置仓库').保存设置>('数据层.保存设置', '注册')

const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '注册')

// 数据库能力经内核派发，调用方 '注册'
const 关闭数据库 = 取能力<typeof import('../数据层/数据库').关闭数据库>('数据层.关闭', '注册')

const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '注册')

const 落盘全部数据库 = 取能力<typeof import('../数据层/数据库').落盘全部数据库>('数据层.落盘', '注册')

export function 注册系统通道(注册通道: 注册器): void {
const 附件数量上限 = 5

const 进程启动时间 = Date.now()

注册通道('系统:总线统计', () => 总线.统计快照())
  注册通道('系统:总线最近', (_事件, 条数?: number) => 总线.最近调用(Number(条数) || 50))
  注册通道('系统:总线模块汇总', () => 总线.模块汇总())
  注册通道('系统:总线前缀汇总', () => 总线.前缀汇总())
  注册通道('系统:内核健康', () => 内核宿主.当前?.健康() ?? null)
  注册通道('系统:选择附件', async () => {
    const 结果 = await dialog.showOpenDialog({
      title: '选择要附上的文件',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '文本 / 代码 / Office / PDF / 图片 / 压缩包', extensions: ['txt', 'md', 'markdown', 'json', 'csv', 'tsv', 'log', 'js', 'ts', 'tsx', 'jsx', 'py', 'java', 'go', 'rs', 'css', 'html', 'yml', 'yaml', 'sql', 'sh', 'ps1', 'docx', 'pdf', 'xlsx', 'pptx', 'zip', 'png', 'jpg', 'jpeg', 'webp', 'gif'] },
        { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    })
    if (结果.canceled) return [] as 附件内容[]

    const 附件: 附件内容[] = []
    for (const 路径 of 结果.filePaths.slice(0, 附件数量上限)) {
      附件.push(await 解析附件文件(路径))
    }
    return 附件
  })

  注册通道('系统:选择文件夹附件', async () => {
    const 结果 = await dialog.showOpenDialog({
      title: '选择要附上的文件夹',
      properties: ['openDirectory'],
      buttonLabel: '附上这个文件夹'
    })
    if (结果.canceled || 结果.filePaths.length === 0) return [] as 附件内容[]
    return [await 解析附件文件(结果.filePaths[0])]
  })

  注册通道('系统:检索上下文', (_事件, 目录: string, 查询: string, 类型: import('../../共享/类型').对话上下文类型) => {
    if (!['file', 'folder', 'gitCommit'].includes(类型)) throw new Error('不支持的上下文类型')
    return 检索对话上下文(String(目录 || ''), String(查询 || ''), 类型)
  })

  注册通道('系统:读取上下文附件', (_事件, 目录: string, 条目: import('../../共享/类型').对话上下文条目) => {
    return 读取上下文附件(String(目录 || ''), 条目)
  })

  注册通道('系统:解析拖拽附件', async (_事件, 名称: string, 数据: Uint8Array) => {
    const 安全名称 = String(名称 || '拖拽文件').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120)
    const 缓冲 = Buffer.from(数据)
    if (缓冲.length > 30 * 1024 * 1024) {
      return { name: 安全名称, content: '（文件超过 30MB 解析上限，没有读取）', size: 缓冲.length } as 附件内容
    }
    return 解析附件缓冲(安全名称, 缓冲)
  })

  注册通道('系统:打开路径', async (_事件, 路径: string) => {
    if (typeof 路径 === 'string' && /^ms-settings:privacy(?:-[a-z0-9-]+)?$/i.test(路径)) {
      await shell.openExternal(路径)
      return
    }
    const 设置 = 读取设置()
    const 允许根 = [数据目录(), 设置.workingDir, 自动备份目录(), ...全部任务工作区目录()].filter((项) => Boolean(项))
    const 候选 = typeof 路径 === 'string' && 路径 && fs.existsSync(路径) ? path.resolve(路径) : path.resolve(数据目录())
    if (!是否允许打开(候选, 允许根)) {
      throw new Error('为了安全，神识 只允许打开数据目录或工作目录内的路径')
    }
    if (!fs.existsSync(候选)) throw new Error('路径不存在')
    const 结果 = await shell.openPath(候选)
    if (结果) throw new Error(结果)
  })

  注册通道('系统:读取预览', async (_事件, 路径: string) => {
    const 设置 = 读取设置()
    const 允许根 = [数据目录(), 设置.workingDir, 自动备份目录(), ...全部任务工作区目录()].filter((项) => Boolean(项))
    const 候选 = typeof 路径 === 'string' && 路径 ? path.resolve(路径) : ''
    if (!候选 || !fs.existsSync(候选)) {
      return { 成功: false, 类型: '不支持', 说明: '文件不存在' }
    }
    if (!是否允许打开(候选, 允许根)) {
      return { 成功: false, 类型: '不支持', 说明: '为了安全，只允许预览数据目录或工作目录内的文件' }
    }
    const 信息 = fs.statSync(候选)
    if (!信息.isFile()) return { 成功: false, 类型: '不支持', 说明: '不是文件' }
    const 名称 = path.basename(候选)
    const 后缀 = path.extname(候选).toLowerCase()
    const 图片类型: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.bmp': 'image/bmp',
      '.svg': 'image/svg+xml'
    }
    if (图片类型[后缀]) {
      if (信息.size > 20 * 1024 * 1024) {
        return { 成功: false, 类型: '图片', 名称, 大小: 信息.size, 说明: '图片超过 20MB，请用系统程序打开' }
      }
      const 数据 = fs.readFileSync(候选).toString('base64')
      return { 成功: true, 类型: '图片', 名称, 大小: 信息.size, 数据: `data:${图片类型[后缀]};base64,${数据}` }
    }
    if (后缀 === '.pdf') {
      if (信息.size > 32 * 1024 * 1024) {
        return { 成功: false, 类型: 'PDF', 名称, 大小: 信息.size, 说明: 'PDF 超过 32MB，请用系统程序打开' }
      }
      const 数据 = fs.readFileSync(候选).toString('base64')
      return { 成功: true, 类型: 'PDF', 名称, 大小: 信息.size, 数据: `data:application/pdf;base64,${数据}` }
    }
    if (['.mp4', '.webm', '.mov', '.m4v'].includes(后缀)) {
      if (信息.size > 80 * 1024 * 1024) {
        return { 成功: false, 类型: '视频', 名称, 大小: 信息.size, 说明: '视频超过 80MB，请用系统程序打开' }
      }
      const 视频类型: Record<string, string> = {
        '.mp4': 'video/mp4',
        '.webm': 'video/webm',
        '.mov': 'video/quicktime',
        '.m4v': 'video/mp4'
      }
      const 数据 = fs.readFileSync(候选).toString('base64')
      return { 成功: true, 类型: '视频', 名称, 大小: 信息.size, 数据: `data:${视频类型[后缀]};base64,${数据}` }
    }
    if (后缀 === '.docx') {
      if (信息.size > 32 * 1024 * 1024) {
        return { 成功: false, 类型: 'Word', 名称, 大小: 信息.size, 说明: 'Word 文件超过 32MB，请用系统程序打开' }
      }
      try {
        const 结果 = await mammoth.extractRawText({ path: 候选 })
        const 文本 = 结果.value.trim()
        return {
          成功: true,
          类型: 'Word',
          名称,
          大小: 信息.size,
          文本: 文本.length > 300000 ? `${文本.slice(0, 300000)}\n\n…（内容过长，已截断）` : 文本 || '（Word 文档没有可提取的文本）'
        }
      } catch (错误) {
        return { 成功: false, 类型: 'Word', 名称, 大小: 信息.size, 说明: `Word 文档读取失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
      }
    }
    if (['.xlsx', '.xlsm'].includes(后缀)) {
      if (信息.size > 40 * 1024 * 1024) {
        return { 成功: false, 类型: '表格', 名称, 大小: 信息.size, 说明: '表格文件超过 40MB，请用系统程序打开' }
      }
      try {
        const 工作簿 = new ExcelJS.Workbook()
        await 工作簿.xlsx.readFile(候选)
        const 工作表 = 工作簿.worksheets[0]
        if (!工作表) {
          return { 成功: false, 类型: '表格', 名称, 大小: 信息.size, 说明: '这个表格没有工作表' }
        }
        const 表格: string[][] = []
        const 最大行 = Math.min(工作表.rowCount || 0, 80)
        const 最大列 = Math.min(工作表.columnCount || 0, 18)
        for (let 行号 = 1; 行号 <= 最大行; 行号 += 1) {
          const 行 = 工作表.getRow(行号)
          const 值: string[] = []
          for (let 列号 = 1; 列号 <= 最大列; 列号 += 1) {
            const 单元 = 行.getCell(列号)
            const 原文 = 单元.text ?? ''
            值.push(String(原文).replace(/\s+/g, ' ').trim().slice(0, 300))
          }
          表格.push(值)
        }
        return {
          成功: true,
          类型: '表格',
          名称,
          大小: 信息.size,
          表格,
          工作表: 工作表.name,
          说明: `工作表「${工作表.name}」；预览 ${最大行} 行 / ${最大列} 列${工作表.rowCount > 80 || 工作表.columnCount > 18 ? '（已截断）' : ''}`
        }
      } catch (错误) {
        return { 成功: false, 类型: '表格', 名称, 大小: 信息.size, 说明: `表格读取失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
      }
    }
    if (['.pptx'].includes(后缀)) {
      if (信息.size > 60 * 1024 * 1024) {
        return { 成功: false, 类型: '幻灯片', 名称, 大小: 信息.size, 说明: '幻灯片超过 60MB，请用系统程序打开' }
      }
      try {
        const 压缩包 = await JSZip.loadAsync(fs.readFileSync(候选))
        const 页文件 = Object.keys(压缩包.files)
          .filter((名) => /^ppt\/slides\/slide\d+\.xml$/.test(名))
          .sort((甲, 乙) => Number(甲.match(/slide(\d+)/)?.[1] || 0) - Number(乙.match(/slide(\d+)/)?.[1] || 0))
          .slice(0, 40)
        if (页文件.length === 0) {
          return { 成功: false, 类型: '幻灯片', 名称, 大小: 信息.size, 说明: '这个幻灯片没有可读取的页面' }
        }
        const 解Xml = (文: string) =>
          文
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/&amp;/g, '&')
            .replace(/&#(\d+);/g, (_整: string, 码: string) => String.fromCharCode(Number(码)))
        const 幻灯片: Array<{ 页码: number; 文本: string }> = []
        for (const 名 of 页文件) {
          const 文件 = 压缩包.files[名]
          if (!文件) continue
          const 原文 = await 文件.async('string')
          const 段落 = 原文
            .split(/<a:p(?:\s|>)/)
            .slice(1)
            .map((块) => {
              const 文字块 = [...块.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((项) => 解Xml(项[1]))
              return 文字块.join('').replace(/\s+/g, ' ').trim()
            })
            .filter(Boolean)
            .join('\n')
          if (!段落) continue
          const 页码 = Number(名.match(/slide(\d+)\.xml/)?.[1] || 幻灯片.length + 1)
          幻灯片.push({ 页码, 文本: 段落.slice(0, 3000) })
        }
        if (幻灯片.length === 0) {
          return { 成功: false, 类型: '幻灯片', 名称, 大小: 信息.size, 说明: '幻灯片页面里没有可提取的文字（可能是纯图片版式）' }
        }
        return {
          成功: true,
          类型: '幻灯片',
          名称,
          大小: 信息.size,
          幻灯片,
          说明: `共 ${幻灯片.length} 页；只提取页面文字，不还原版式与图片${幻灯片.length >= 40 ? '（已截断到 40 页）' : ''}`
        }
      } catch (错误) {
        return { 成功: false, 类型: '幻灯片', 名称, 大小: 信息.size, 说明: `幻灯片读取失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
      }
    }
    const 文本类型 = ['.txt', '.md', '.markdown', '.json', '.csv', '.log', '.html', '.htm', '.css', '.js', '.ts', '.tsx', '.yml', '.yaml', '.xml']
    if (文本类型.includes(后缀)) {
      if (信息.size > 50 * 1024 * 1024) {
        return { 成功: false, 类型: '文本', 名称, 大小: 信息.size, 说明: '文本文件超过 50MB，请用系统程序打开' }
      }
      const 文本 = fs.readFileSync(候选, 'utf8')
      return {
        成功: true,
        类型: '文本',
        名称,
        大小: 信息.size,
        文本: 文本.length > 400000 ? `${文本.slice(0, 400000)}\n\n…（内容超过 40 万字符，已截断，请用系统程序打开查看全文）` : 文本
      }
    }
    return { 成功: false, 类型: '不支持', 名称, 大小: 信息.size, 说明: '这类文件暂不支持内联预览，请用系统程序打开' }
  })

  注册通道('系统:选择工作目录', async (_事件, 当前: string) => {
    const 结果 = await dialog.showOpenDialog({
      title: '选择工作目录',
      defaultPath: 当前 || 默认工作目录(),
      properties: ['openDirectory', 'createDirectory']
    })
    if (结果.canceled || 结果.filePaths.length === 0) return null
    return 结果.filePaths[0]
  })

  注册通道('系统:选择目录', async (_事件, 标题: string, 当前: string) => {
    const 结果 = await dialog.showOpenDialog({
      title: String(标题 || '选择目录'),
      defaultPath: 当前 || 默认工作目录(),
      properties: ['openDirectory', 'createDirectory']
    })
    if (结果.canceled || 结果.filePaths.length === 0) return null
    return 结果.filePaths[0]
  })

  // ---------- 截图：隐藏窗口截取整屏，进入全屏框选，结束后恢复 ----------
  const 截图前全屏 = new Map<number, boolean>()
  注册通道('系统:开始截图', async (事件) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender)
    if (!窗口) throw new Error('找不到截图窗口')
    截图前全屏.set(窗口.id, 窗口.isFullScreen())
    // 窗口在截图过程中被关闭时清理条目，避免 Map 泄漏
    窗口.once('closed', () => 截图前全屏.delete(窗口.id))
    窗口.hide()
    await new Promise((解决) => setTimeout(解决, 260))
    try {
      const 显示器 = screen.getPrimaryDisplay()
      const 物理宽 = Math.round(显示器.size.width * 显示器.scaleFactor)
      const 物理高 = Math.round(显示器.size.height * 显示器.scaleFactor)
      const 源列表 = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 物理宽, height: 物理高 },
        fetchWindowIcons: false
      })
      const 源 = 源列表.find((项) => 项.display_id === String(显示器.id)) ?? 源列表[0]
      if (!源) throw new Error('没有可截取的屏幕')
      const 图 = 源.thumbnail
      if (图.isEmpty()) throw new Error('截屏结果为空')
      窗口.setFullScreen(true)
      窗口.show()
      窗口.focus()
      return {
        图片: 图.toDataURL(),
        宽: 图.getSize().width,
        高: 图.getSize().height
      }
    } catch (错误) {
      // 截图过程中窗口可能已被销毁（关窗/退出），此时不能再操作窗口
      if (窗口.isDestroyed()) 截图前全屏.delete(窗口.id)
      else {
        窗口.setFullScreen(截图前全屏.get(窗口.id) ?? false)
        窗口.show()
      }
      throw 错误
    }
  })
  注册通道('系统:退出截图', (事件) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender)
    if (!窗口) return
    窗口.setFullScreen(截图前全屏.get(窗口.id) ?? false)
    截图前全屏.delete(窗口.id)
    窗口.show()
    窗口.focus()
  })

  // 统一数据根目录：读取当前落点与分类；换目录时先复制校验，再写定位文件并重启
  注册通道('系统:数据根信息', () => 数据根信息())
  // 自动备份固定放在系统用户数据目录，避免清理安装目录时一起丢失
  注册通道('系统:自动备份目录', () => {
    const 目录 = 自动备份目录()
    fs.mkdirSync(目录, { recursive: true })
    return 目录
  })

  注册通道('系统:切换数据目录', async (_事件, 目标路径: string) => {
    if (process.env.XM_DATA_ROOT) return { ok: false, message: '当前使用环境变量指定数据目录，设置页不能切换' }
    const 目标 = String(目标路径 ?? '').trim()
    if (!目标 || !path.isAbsolute(目标)) return { ok: false, message: '请选择绝对路径目录' }
    const 源 = 数据目录()
    if (path.resolve(目标) === path.resolve(源)) return { ok: false, message: '目标就是当前数据目录' }

    try {
      const 检查点 = 落盘全部数据库()
      if (检查点.some((项) => Number(项.busy ?? 0) !== 0)) {
        return { ok: false, message: '分类数据库仍在被其他操作占用，已停止切换' }
      }
    } catch (错误) {
      return { ok: false, message: `复制前无法完成数据库落盘：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }
    if (!关闭数据库()) return { ok: false, message: '数据库未能安全关闭，已停止切换' }

    const 结果 = 复制数据根到(目标)
    if (!结果.ok) {
      try {
        获取数据库()
      } catch {
        // 重新打开失败时保留原错误，用户仍可重启恢复
      }
      return { ok: false, message: 结果.message }
    }

    try {
      保存数据根位置(目标)
    } catch (错误) {
      try {
        获取数据库()
      } catch {
        // 同上
      }
      return { ok: false, message: `数据已复制到 ${目标}，但定位文件写入失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }

    // 300ms 后才重启，期间先重开数据库，避免数据库处于关闭态无法服务
    try {
      获取数据库()
    } catch {
      // 重开失败不阻断重启，重启后由启动流程重建
    }
    安排重启(300)
    return { ok: true, message: `已切换到 ${目标}，神识 正在重启` }
  })

  // 目录通道：把所有读写/存储/加载/备份目录集中列出，供设置页统一查看与修改
  注册通道('系统:目录通道', () => {
    const 设置 = 读取设置()
    const 数据 = 数据目录()
    const 根信息 = 数据根信息()
    const 条目: 目录通道条目[] = [
      {
        键: '数据根目录',
        名称: '数据根目录',
        路径: 根信息.根目录,
        说明: `技能、专家/个性、对话、设置、API Key、插件、数据库、日志都集中在这里；更换后先复制校验再重启${
          根信息.使用回退目录 ? '。当前安装目录不可写，已回退到旧版用户数据目录' : ''
        }`,
        可修改: true
      },
      ...根信息.分类.map((项: { 名称: string; 路径: string; 说明: string }) => ({
        键: `数据根:${项.名称}`,
        名称: 项.名称,
        路径: 项.路径,
        说明: `${项.说明}（随数据根目录自动切换）`,
        可修改: false
      })),
      {
        键: 'workingDir',
        名称: '工作目录',
        路径: 设置.workingDir,
        说明: 'AI 读写文件、执行命令的唯一边界，改这里等于给神识 换一块可操作的地盘',
        可修改: true
      },
      {
        键: '模型目录',
        名称: '模型目录',
        路径: 读取模型根目录() || '未设置（在模型中枢里扫描目录后自动记录）',
        说明: '本地 GGUF 模型根目录，由模型中枢管理',
        可修改: false
      },
      {
        键: '导出目录',
        名称: '导出目录',
        路径: 设置.导出目录 || `${path.join(数据, '导出')}（默认）`,
        说明: '会话导出（md/json/html）的默认落点',
        可修改: true
      },
      {
        键: '备份目录',
        名称: '备份目录',
        路径: 设置.备份目录 || `${path.join(数据, '备份')}（默认）`,
        说明: '数据备份的默认落点；留空用数据目录下的备份文件夹',
        可修改: true
      },
      {
        键: 'selfModifySourceDir',
        名称: '源码目录',
        路径: 设置.selfModifySourceDir || '（安装目录，仅展示）',
        说明: 'AI 自我改造允许的源码根目录',
        可修改: true
      }
    ]
    return { 条目 }
  })

  注册通道('系统:版本', () => {
  const 运行时版本 = app.getVersion()
  // 开发态 app.getVersion() 给的是 Electron 版本，回退读项目 package.json
  if (运行时版本 && 运行时版本 !== process.versions.electron) return 运行时版本
  try {
    const 项目包 = require(path.join(process.cwd(), 'package.json')) as { version?: string }
    return String(项目包.version || 运行时版本)
  } catch {
    return 运行时版本
  }
})

  注册通道('系统:应用信息', () => {
    const 设置 = 读取设置()
    const 设备标识 = createHash('sha256').update(`${os.hostname()}|${app.getPath('userData')}|xiaom`).digest('hex').slice(0, 16).toUpperCase()
    return {
      名称: '神识',
      版本: app.getVersion(),
      作者: '萧楚燃',
      运行时: `Electron ${process.versions.electron} / Chromium ${process.versions.chrome}`,
      体系结构: `${process.platform} ${process.arch}`,
      平台: `Windows ${os.release()}`,
      主机名: os.hostname(),
      安装类型: app.isPackaged ? '安装版' : '开发版',
      更新通道: 设置.程序更新源 ? '自定义源' : '稳定通道',
      数据根: 数据根信息().根目录,
      启动时间: 进程启动时间,
      运行时长秒: Math.round((Date.now() - 进程启动时间) / 1000),
      进程id: process.pid,
      是否打包: app.isPackaged,
      CPU核数: os.cpus().length,
      内存MB: Math.round(os.totalmem() / 1024 / 1024),
      设备标识
    }
  })

  注册通道('系统:读取日志', (_事件, 行数?: number) => {
    const 限量 = Math.max(10, Math.min(500, Number(行数) || 80))
    try {
      const 目录 = 崩溃日志目录()
      const 文件 = fs.readdirSync(目录, { withFileTypes: true })
        .filter((项) => 项.isFile() && /\.log$/i.test(项.name))
        .map((项) => path.join(目录, 项.name))
        .sort((甲, 乙) => fs.statSync(乙).mtimeMs - fs.statSync(甲).mtimeMs)
      if (文件.length === 0) return '暂无崩溃日志。'
      const 内容 = fs.readFileSync(文件[0], 'utf-8').split(/\r?\n/)
      return 内容.slice(-限量).join('\n')
    } catch (错误) {
      return `读取日志失败：${错误 instanceof Error ? 错误.message : String(错误)}`
    }
  })

  注册通道('系统:测试通知', () => {
    const 设置 = 读取设置()
    if (!设置.自有网关.常规.显示通知) return { ok: false, message: '通知总开关已关闭' }
    if (!Notification.isSupported()) return { ok: false, message: '当前系统不支持桌面通知' }
    try {
      new Notification({
        title: '神识 通知测试',
        body: '通知已开启；你会在提醒到期、构建完成或后台任务结束时收到消息。',
        silent: true
      }).show()
      // 测试也要走真实提示音链路，否则用户无法判断音色是否生效
      const 声音 = 设置.自有网关.常规.通知声音
      if (声音 !== '关闭') {
        for (const 窗 of BrowserWindow.getAllWindows()) {
          try { 窗.webContents.send('通知:声音', 声音) } catch { /* 窗口销毁中 */ }
        }
      }
      return { ok: true, message: 声音 === '关闭' ? '测试通知已发送（声音已关闭）' : `测试通知已发送，提示音：${声音}` }
    } catch (错误) {
      return { ok: false, message: `通知发送失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }
  })

  注册通道('系统:网络自检', async () => {
    const 设置 = 读取设置()
    const 模式 = 设置.网络代理模式 || (String(设置.网络代理 || '').trim() ? '手动' : '直连')
    const 地址 = String(设置.网络代理 || '').trim()
    const 超时 = Math.max(1000, Number(设置.网络代理超时毫秒) || 8000)
    const 起点 = Date.now()
    // 用当前 session 的真实代理配置解析目标地址：manual 时会显示命中的代理链
    let 代理链 = ''
    try {
      代理链 = await session.defaultSession.resolveProxy('https://api.deepseek.com')
    } catch {
      代理链 = ''
    }
    const 探测 = () =>
      new Promise<{ ok: boolean; message: string }>((resolve) => {
        const 请求 = net.request({ method: 'HEAD', url: 'https://www.baidu.com', redirect: 'follow' })
        const 定时 = setTimeout(() => {
          try { 请求.abort() } catch { /* 已结束 */ }
          resolve({ ok: false, message: `连接超时（${超时 / 1000} 秒）` })
        }, 超时)
        请求.on('response', (响应) => {
          clearTimeout(定时)
          resolve({ ok: true, message: `已连通，HTTP ${响应.statusCode}` })
        })
        请求.on('error', (错误) => {
          clearTimeout(定时)
          resolve({ ok: false, message: 错误.message || '网络不可达' })
        })
        请求.end()
      })
    const 结果 = await 探测()
    const 用时 = Date.now() - 起点
    const 链文本 = 代理链 && 代理链 !== 'DIRECT' ? `经 ${代理链}` : '直连'
    return {
      ok: 结果.ok,
      message: `${结果.message}（${用时}ms，模式 ${模式}${模式 === '直连' ? '' : `，${链文本}`}${模式 === '手动' && 地址 ? `，代理 ${地址}` : ''}）`
    }
  })

  注册通道('系统:设置桌宠', (_事件, 开启: boolean, 缩放?: number, 形象?: string) => {
    try {
      应用桌宠窗口(Boolean(开启), Number(缩放) || 100, String(形象 || 桌宠形象值 || '默认'))
      return { ok: true, message: 开启 ? '灵宠已显示' : '灵宠已关闭' }
    } catch (错误) {
      return { ok: false, message: `灵宠启动失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }
  })

  注册通道('系统:伙伴形象', (_事件, 形象: string) => ({ 图: 伙伴图数据(String(形象 || '')) }))
  注册通道('系统:桌宠状态', (_事件, 状态: string, 提示?: string) => {
    设桌宠状态(状态, 提示)
    // 桌宠页面每 1.4s 轮询一次「桌宠:取状态」，无需再推事件
  })

  注册桌宠通道(注册通道)
  ipcMain.on('桌宠:拖动', (事件, dx: number, dy: number) => {
    if (!是桌宠页(事件)) return
    if (!桌宠窗口 || 桌宠窗口.isDestroyed()) return
    const [x, y] = 桌宠窗口.getPosition()
    桌宠窗口.setPosition(x + Math.round(Number(dx) || 0), y + Math.round(Number(dy) || 0))
  })
  ipcMain.on('桌宠:打开聊天', (事件) => {
    if (!是桌宠页(事件)) return
    const 主 = BrowserWindow.getAllWindows().find((窗口) => 窗口 !== 桌宠窗口 && !窗口.isDestroyed())
    if (!主) return
    if (主.isMinimized()) 主.restore()
    主.show()
    主.focus()
    void 主.webContents
      .executeJavaScript("(()=>{const t=document.querySelector('textarea');t?.focus();return !!t})()", true)
      .catch(() => {})
  })
  ipcMain.on('桌宠:打开设置', (事件) => {
    if (!是桌宠页(事件)) return
    const 主 = BrowserWindow.getAllWindows().find((窗口) => 窗口 !== 桌宠窗口 && !窗口.isDestroyed())
    if (!主) return
    if (主.isMinimized()) 主.restore()
    主.show()
    主.focus()
    void 主.webContents
      .executeJavaScript("(()=>{const b=document.querySelector('button.侧栏资源项.设置');b?.click();return !!b})()", true)
      .catch(() => {})
  })

  注册通道('系统:复制文本', (_事件, 文本: string) => {
    clipboard.writeText(String(文本 ?? ''))
  })

  注册启动通道(注册通道)
  注册自有网关通道(注册通道)

  注册通道('系统:读取剪贴板文本', () => clipboard.readText())

  注册通道('系统:设置标题栏主题', (事件, 深色: boolean) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender)
    if (窗口) 应用标题栏主题(窗口, Boolean(深色))
  })

  const 外侧窗口状态 = new Map<number, { 基准: ReturnType<BrowserWindow['getBounds']>; 左: number; 右: number; 扩: number }>()
  注册通道('系统:设置外侧面板', (事件, 左值: number, 右值: number) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender)
    if (!窗口) return { 左: 0, 右: 0 }
    const 左请求 = Math.min(560, Math.max(0, Math.round(Number(左值) || 0)))
    const 右请求 = Math.min(720, Math.max(0, Math.round(Number(右值) || 0)))
    const 已有 = 外侧窗口状态.get(窗口.id)
    if (!左请求 && !右请求) {
      if (已有) {
        const 当前 = 窗口.getBounds()
        if (窗口.isMaximized()) 窗口.unmaximize()
        if (当前.width === 已有.基准.width + 已有.扩) {
          // 面板打开期间没有手动改宽度：收回时恢复打开前的基准宽度
          窗口.setBounds({
            x: 当前.x,
            y: 当前.y,
            width: 已有.基准.width,
            height: 当前.height
          })
        } else {
          // 面板打开期间用户拉过窗口：收回后保留当前主区宽度，只减掉面板
          const [最小宽] = 窗口.getMinimumSize()
          窗口.setBounds({
            x: 当前.x,
            y: 当前.y,
            width: Math.max(最小宽, 当前.width - 已有.右),
            height: 当前.height
          })
        }
        外侧窗口状态.delete(窗口.id)
      }
      return { 左: 0, 右: 0 }
    }
    if (窗口.isMaximized()) 窗口.unmaximize()
    const 基准 = 已有?.基准 ?? 窗口.getNormalBounds()
    const 工作区 = screen.getDisplayMatching(基准).workArea
    // 只向右扩，且左沿与纵向位置固定：面板出现时窗口不得自己跳位置或左移。
    // 屏幕右侧余量不足时，窗口只扩到屏内上限；面板仍按请求宽度展开，
    // 差额由主界面壳宽自动让出，避免出现只有几十像素宽的结果区。
    const 右侧余量 = Math.max(0, 工作区.x + 工作区.width - 基准.x - 基准.width)
    const 扩 = Math.min(右请求, 右侧余量)
    const 宽 = 基准.width + 扩
    窗口.setBounds({ x: 基准.x, y: 基准.y, width: 宽, height: 基准.height })
    外侧窗口状态.set(窗口.id, { 基准, 左: 0, 右: 右请求, 扩 })
    // 窗口关闭时清理条目，避免 Map 泄漏
    窗口.once('closed', () => 外侧窗口状态.delete(窗口.id))
    return { 左: 0, 右: 右请求 }
  })

  // 拖动神识列表右沿：窗口向左扩展，面板与聊天区此消彼长，分割线跟手。
  注册通道('系统:调整左外侧宽', (事件, 左值: number) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender)
    const 已有 = 窗口 ? 外侧窗口状态.get(窗口.id) : undefined
    if (!窗口 || !已有) return { 左: 0, 右: 0 }
    const 请求 = Math.min(560, Math.max(240, Math.round(Number(左值) || 0)))
    const 旧 = 窗口.getBounds()
    // 聊天区至少留 720，左侧面板外还要容纳右侧工作区
    let 可用 = 旧.width - 720 - 已有.右
    if (请求 > 可用) {
      const 工作区 = screen.getDisplayMatching(旧).workArea
      const 可增 = Math.max(0, 旧.x - 工作区.x)
      const 增 = Math.min(请求 - 可用, 可增)
      if (增 > 0) {
        窗口.setBounds({ x: 旧.x - 增, y: 旧.y, width: 旧.width + 增, height: 旧.height })
        可用 += 增
      }
    }
    const 实际左 = Math.max(240, Math.min(请求, 可用))
    已有.左 = 实际左
    return { 左: 实际左, 右: 已有.右 }
  })

  // 拖动结果工作区左沿：窗口原地不动，面板与聊天区此消彼长，分割线跟手。
  // 窗口装不下时再往右侧扩展，仍不够就停在屏内上限。
  注册通道('系统:调整右外侧宽', (事件, 右值: number) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender)
    const 已有 = 窗口 ? 外侧窗口状态.get(窗口.id) : undefined
    if (!窗口 || !已有) return { 左: 0, 右: 0 }
    const 请求 = Math.min(720, Math.max(320, Math.round(Number(右值) || 0)))
    const 旧 = 窗口.getBounds()
    // 聊天区至少留 720，保证拖动时主界面还有可用宽度
    let 可用 = 旧.width - 720
    if (请求 > 可用) {
      const 工作区 = screen.getDisplayMatching(旧).workArea
      const 可增 = Math.max(0, 工作区.x + 工作区.width - (旧.x + 旧.width))
      const 增 = Math.min(请求 - 可用, 可增)
      if (增 > 0) {
        窗口.setBounds({ x: 旧.x, y: 旧.y, width: 旧.width + 增, height: 旧.height })
        可用 += 增
      }
    }
    const 实际右 = Math.max(320, Math.min(请求, 可用))
    已有.右 = 实际右
    已有.扩 = Math.max(0, 窗口.getBounds().width - 已有.基准.width)
    return { 左: 已有.左, 右: 实际右 }
  })

  注册通道('系统:窗口最小化', (事件) => {
    BrowserWindow.fromWebContents(事件.sender)?.minimize()
  })

  注册通道('系统:窗口切换最大化', (事件) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender)
    if (!窗口) return false
    if (窗口.isMaximized()) 窗口.unmaximize()
    else 窗口.maximize()
    return 窗口.isMaximized()
  })

  注册通道('系统:窗口关闭', (事件) => {
    BrowserWindow.fromWebContents(事件.sender)?.close()
  })

  // 无边框窗口的 `-webkit-app-region: drag` 在部分机器上不生效，
  // 浮窗标题条改成渲染层按住 → 主进程按光标每帧 setPosition
  let 拖动计时: ReturnType<typeof setInterval> | null = null
  let 拖动目标: { 窗口: BrowserWindow; 差x: number; 差y: number } | null = null
  const 结束拖动 = () => {
    if (拖动计时) clearInterval(拖动计时)
    拖动计时 = null
    拖动目标 = null
  }
  注册通道('系统:窗口开始拖动', (事件) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender)
    if (!窗口) return
    结束拖动()
    const 光标 = screen.getCursorScreenPoint()
    const [左, 上] = 窗口.getPosition()
    拖动目标 = { 窗口, 差x: 光标.x - 左, 差y: 光标.y - 上 }
    拖动计时 = setInterval(() => {
      if (!拖动目标 || 拖动目标.窗口.isDestroyed()) {
        结束拖动()
        return
      }
      const 点 = screen.getCursorScreenPoint()
      拖动目标.窗口.setPosition(Math.round(点.x - 拖动目标.差x), Math.round(点.y - 拖动目标.差y))
    }, 16)
  })
  注册通道('系统:窗口停止拖动', () => 结束拖动())

  注册通道('系统:窗口是否最大化', (事件) => Boolean(BrowserWindow.fromWebContents(事件.sender)?.isMaximized()))

  // ---------- 主窗口设置抽屉 ----------
  注册设置窗口通道(注册通道)

  注册通道('系统:健康检查', () => {
    try {
      return { ok: true, message: `本地数据库正常，当前版本 ${app.getVersion()}` }
    } catch (错误) {
      return { ok: false, message: `本地数据库异常：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }
  })

  注册通道('系统:检查程序更新', async (_事件, 更新源?: string) => {
    // 更新源必须真正落库：改读取设置的临时对象永远不会保存，渲染层下次读设置还是旧源
    if (typeof 更新源 === 'string') 保存设置({ 程序更新源: 更新源.trim() })
    return 检查程序更新(读取设置())
  })
  注册通道('系统:安装程序更新', async (_事件, 更新源?: string) => {
    if (typeof 更新源 === 'string') 保存设置({ 程序更新源: 更新源.trim() })
    const 确认 = await dialog.showMessageBox({
      type: 'warning',
      title: '安装程序更新',
      message: '将下载并运行新版本安装包，神识 会退出，安装完成后需要重新打开。',
      detail: '安装包会先做 SHA-256 校验；未签名的安装包可能触发 Windows SmartScreen 提示。',
      buttons: ['下载并安装', '取消'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    })
    if (确认.response !== 0) return { ok: false, message: '已取消安装更新' }
    return 安装程序更新(读取设置())
  })

  // ---------- 数据导出与备份 ----------
  注册数据通道(注册通道)

  注册通道('系统:打开崩溃日志', async () => {
    await shell.openPath(崩溃日志目录())
  })
}


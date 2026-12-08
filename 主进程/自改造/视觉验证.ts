import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { app, BrowserWindow } from 'electron'
import { 数据子目录 } from '../基础/数据根'

export interface 视觉验证选项 {
  /** 要打开的页面：对话 / 工作台 / 能力 / 任务域 / 知识库 / 知识 / 编码 / 浏览器 / 进化 */
  页面?: string
  /** 可选的 CSS 选择器；等待它出现后才截图 */
  选择器?: string
  超时毫秒?: number
}

export interface 视觉验证结果 {
  ok: boolean
  截图: string
  页面: string
  地址?: string
  标题: string
  选择器存在: boolean
  文本摘要: string
  控制台错误: string[]
  尺寸: { 宽: number; 高: number }
  耗时毫秒: number
  说明: string
}

const 默认超时 = 90_000

function 等就绪(窗口: BrowserWindow): Promise<void> {
  return new Promise((resolve) => {
    if (!窗口.webContents.isLoadingMainFrame()) {
      resolve()
      return
    }
    窗口.webContents.once('did-finish-load', () => resolve())
    窗口.webContents.once('did-fail-load', () => resolve())
  })
}

function 限时<T>(任务: Promise<T>, 毫秒: number, 标签: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const 定时 = setTimeout(() => reject(new Error(`${标签}超时（${毫秒}ms）`)), Math.max(1000, 毫秒))
    任务.then(
      (值) => {
        clearTimeout(定时)
        resolve(值)
      },
      (错误) => {
        clearTimeout(定时)
        reject(错误)
      }
    )
  })
}

async function 等选择器(窗口: BrowserWindow, 选择器: string, 超时: number): Promise<boolean> {
  if (!选择器) return true
  try {
    return await 窗口.webContents.executeJavaScript(
      `new Promise((resolve) => {
        const 选 = ${JSON.stringify(选择器)};
        const 开始 = Date.now();
        const 轮 = () => {
          if (document.querySelector(选)) return resolve(true);
          if (Date.now() - 开始 > ${Math.max(1000, 超时)}) return resolve(false);
          setTimeout(轮, 100);
        };
        轮();
      })`,
      true
    )
  } catch {
    return false
  }
}

/** 由 --self-verify 子进程调用：加载当前构建，导航、等选择器、截图并落结果。 */
export async function 运行视觉验证(): Promise<视觉验证结果> {
  const 开始 = Date.now()
  const 页面 = String(process.env.XM_VERIFY_PAGE || '进化').trim() || '进化'
  const 任务页 = String(process.env.XM_VERIFY_TASK_PAGE || '').trim()
  const 选择器 = String(process.env.XM_VERIFY_SELECTOR || '').trim()
  const 输出 = String(process.env.XM_VERIFY_OUT || '').trim()
  const 结果文件 = String(process.env.XM_VERIFY_RESULT || '').trim()
  const 日志文件 = String(process.env.XM_VERIFY_LOG || '').trim()
  const 超时 = Math.max(10_000, Number(process.env.XM_VERIFY_TIMEOUT) || 默认超时)
  const 控制台错误: string[] = []
  const 记 = (阶段: string) => {
    if (!日志文件) return
    try {
      fs.mkdirSync(path.dirname(日志文件), { recursive: true })
      fs.appendFileSync(日志文件, `${Date.now() - 开始}ms ${阶段}\n`, 'utf8')
    } catch {
      // 日志失败不影响验证
    }
  }
  记('开始')

  const 窗口 = new BrowserWindow({
    width: 1280,
    height: 860,
    show: false,
    frame: false,
    transparent: false,
    backgroundColor: '#ffffff',
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: false,
      webviewTag: true,
      spellcheck: false,
      webSecurity: false
    }
  })
  窗口.setMenuBarVisibility(false)
  窗口.webContents.on('console-message', (_事件, 级别, 消息, 行, 来源) => {
    const 文本 = String(消息 || '')
    // Electron 在未打包开发态会固定打印三条安全警告；它们不是页面运行错误，不能把验证判死。
    if (/^Electron Security Warning/i.test(文本)) return
    if (Number(级别) >= 2) 控制台错误.push(`${文本}${来源 ? ` (${来源}:${行})` : ''}`.slice(0, 500))
  })
  窗口.webContents.on('render-process-gone', (_事件, 详情) => {
    控制台错误.push(`渲染进程退出：${详情.reason}（exitCode ${详情.exitCode}）`)
  })

  const 入口 = path.join(app.getAppPath(), 'dist-renderer', 'index.html')
  try {
    记(`加载 ${入口}`)
    const 查询: Record<string, string> = { 页: 页面, 自验证: '1' }
    if (任务页) 查询.任务页 = 任务页
    await 窗口.loadFile(入口, { query: 查询 })
    记('loadFile 返回')
    try {
      await 限时(等就绪(窗口), 1500, '等待页面就绪')
    } catch (错误) {
      记(`就绪检查未完成，继续：${错误 instanceof Error ? 错误.message : String(错误)}`)
    }
    记('页面就绪')
    窗口.showInactive()
    let 选择器存在 = true
    if (选择器) {
      try {
        选择器存在 = await 限时(等选择器(窗口, 选择器, 超时), 超时 + 2000, '等待选择器')
      } catch (错误) {
        记(`选择器检查失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
        选择器存在 = false
      }
    }
    记(`选择器 ${选择器存在}`)
    // 等一帧布局和字体，避免截到半张空壳
    await new Promise((resolve) => setTimeout(resolve, 800))
    记('取页面信息')
    let 页面信息: { 标题?: string; 地址?: string; 文本?: string; 宽?: number; 高?: number } = {}
    try {
      页面信息 = await 限时(
        窗口.webContents.executeJavaScript(
          `({
            标题: document.title || '',
            地址: location.href,
            文本: (document.body?.innerText || '').slice(0, 20000),
            宽: window.innerWidth,
            高: window.innerHeight
          })`,
          true
        ),
        5000,
        '读取页面信息'
      )
    } catch (错误) {
      记(`页面信息读取失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
    }
    记('页面信息已取')
    const 图像 = await 限时(窗口.webContents.capturePage(), 10000, '页面截图')
    记(`截图 ${图像.isEmpty() ? '空' : 图像.getSize().width + 'x' + 图像.getSize().height}`)
    if (图像.isEmpty()) throw new Error('capturePage 返回空图')
    fs.mkdirSync(path.dirname(输出), { recursive: true })
    fs.writeFileSync(输出, 图像.toPNG())
    记(`截图已写 ${输出}`)
    const 结果: 视觉验证结果 = {
      ok: 选择器存在 && 控制台错误.length === 0,
      截图: 输出,
      页面,
      地址: String(页面信息?.地址 || ''),
      标题: String(页面信息?.标题 || ''),
      选择器存在,
      文本摘要: String(页面信息?.文本 || '').slice(0, 600),
      控制台错误,
      尺寸: { 宽: Number(页面信息?.宽) || 0, 高: Number(页面信息?.高) || 0 },
      耗时毫秒: Date.now() - 开始,
      说明: 选择器存在
        ? 控制台错误.length
          ? `页面已加载，但有 ${控制台错误.length} 条控制台错误`
          : '页面已加载，选择器存在，控制台无错误'
        : `页面已加载，但等待选择器超时：${选择器 || '（未指定）'}`
    }
    if (结果文件) {
      fs.mkdirSync(path.dirname(结果文件), { recursive: true })
      fs.writeFileSync(结果文件, JSON.stringify(结果, null, 2), 'utf8')
    }
    return 结果
  } catch (错误) {
    记(`失败 ${错误 instanceof Error ? 错误.message : String(错误)}`)
    const 结果: 视觉验证结果 = {
      ok: false,
      截图: 输出,
      页面,
      标题: '',
      选择器存在: false,
      文本摘要: '',
      控制台错误,
      尺寸: { 宽: 0, 高: 0 },
      耗时毫秒: Date.now() - 开始,
      说明: `视觉验证失败：${错误 instanceof Error ? 错误.message : String(错误)}`
    }
    if (结果文件) {
      try {
        fs.mkdirSync(path.dirname(结果文件), { recursive: true })
        fs.writeFileSync(结果文件, JSON.stringify(结果, null, 2), 'utf8')
      } catch {
        // 父进程只能看到退出码和 stderr
      }
    }
    return 结果
  } finally {
    if (!窗口.isDestroyed()) 窗口.destroy()
  }
}

/** 由主进程工具调用：启动独立 Electron 实例，使用临时数据根，避免和当前窗口/数据库抢锁。 */
export async function 启动视觉验证(选项: 视觉验证选项 = {}): Promise<视觉验证结果> {
  const 时间 = Date.now()
  const 根 = 数据子目录('自改造', '验证', `${时间}-${process.pid}`)
  const 输出 = path.join(数据子目录('自改造', '截图'), `${时间}.png`)
  const 结果文件 = path.join(根, '结果.json')
  const 数据根 = path.join(根, '设置')
  const 页面 = String(选项.页面 || '进化').trim() || '进化'
  const 选择器 = String(选项.选择器 || '').trim()
  const 超时 = Math.max(15_000, Number(选项.超时毫秒) || 默认超时)
  const 等待上限 = Math.max(30_000, 超时 + 25_000)
  fs.mkdirSync(根, { recursive: true })

  const 参数 = app.isPackaged ? ['--self-verify'] : [app.getAppPath(), '--self-verify']
  const 子进程 = spawn(process.execPath, 参数, {
    cwd: app.getAppPath(),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      XM_DATA_ROOT: 数据根,
      XM_VERIFY_PAGE: 页面,
      XM_VERIFY_SELECTOR: 选择器,
      XM_VERIFY_OUT: 输出,
      XM_VERIFY_RESULT: 结果文件,
      XM_VERIFY_TIMEOUT: String(超时)
    }
  })
  let 标准错误 = ''
  子进程.stderr?.on('data', (块) => {
    标准错误 = `${标准错误}${String(块)}`.slice(-4000)
  })

  const 退出 = await new Promise<{ code: number | null; 超时: boolean }>((resolve) => {
    let 已结束 = false
    const 定时 = setTimeout(() => {
      if (已结束) return
      已结束 = true
      try {
        子进程.kill()
      } catch {
        // 已经退出
      }
      resolve({ code: null, 超时: true })
    }, 等待上限)
    子进程.once('close', (代码) => {
      if (已结束) return
      已结束 = true
      clearTimeout(定时)
      resolve({ code: 代码, 超时: false })
    })
  })

  let 结果: 视觉验证结果 | null = null
  try {
    if (fs.existsSync(结果文件)) 结果 = JSON.parse(fs.readFileSync(结果文件, 'utf8')) as 视觉验证结果
  } catch {
    结果 = null
  }
  try {
    fs.rmSync(根, { recursive: true, force: true })
  } catch {
    // 临时数据清理失败不影响本次结果
  }

  if (!结果) {
    return {
      ok: false,
      截图: 输出,
      页面,
      标题: '',
      选择器存在: false,
      文本摘要: '',
      控制台错误: [],
      尺寸: { 宽: 0, 高: 0 },
      耗时毫秒: Date.now() - 时间,
      说明: 退出.超时
        ? `视觉验证超时（${超时}ms）`
        : `视觉验证进程退出（code ${退出.code}），没有结果文件${标准错误 ? `：${标准错误}` : ''}`
    }
  }
  if (退出.超时) 结果 = { ...结果, ok: false, 说明: `${结果.说明}；父进程等待超时` }
  return 结果
}

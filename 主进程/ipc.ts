import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, clipboard, desktopCapturer, dialog, ipcMain, Notification, powerSaveBlocker, screen, session, shell, type IpcMainEvent, type IpcMainInvokeEvent, type OpenDialogOptions } from 'electron'
import mammoth from 'mammoth'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { 读取设置, 读取设置供界面, 保存设置, 归一化设置, 默认设置, 重置推理服务令牌 } from './数据层/设置仓库'
import { 删除密钥, 密钥键 } from './数据层/密钥仓库'
import { 校验通道参数 } from './ipc校验'
import { 命令总线 } from './内核/命令总线'
import { 内核宿主 } from './内核/实例'
import { 审计统计, 读取审计, 校验审计链, 审计设置变更, 审计目录, 追加审计 } from './数据层/审计链'
import { 最近版本, 回到改动前, 回到时间点, 版本目录 } from './数据层/版本库'
import { 列出定义, 保存定义, 删除定义, 列出运行, 列出悬赏, 建编排表, 列出定义版本, 回滚版本 } from './编排/仓库'
import { 执行编排, 停止编排 } from './编排/执行'
import { 获取可用工具定义, 取工具权限清单, 取专家工具清单, 权限诊断 } from './工具/注册'
import { 立即派单, 审批悬赏, 删悬赏, 自动派单开着, 切换自动派单, 启动心跳, 取修为档案 } from './编排/悬赏'
import { 列出会话, 新建会话, 重命名会话, 删除会话, 删除多个会话, 归档会话, 设置会话标签, 搜索会话, 设置置顶, 设置会话权限, 列出项目, 新建项目, 重命名项目, 删除项目, 设置会话项目 } from './数据层/会话仓库'
import { 列出消息, 消息总数, 最后用户消息, 取消息, 删除消息, 删除消息及之后, 分叉到新会话 } from './数据层/消息仓库'
import { 触碰会话 } from './数据层/会话仓库'
import { 读取用量概览 } from './模型中枢/用量仓库'
import { 注册模型中枢通道 } from './模型中枢/ipc'
import { 读取模型根目录 } from './模型中枢/仓库'
import { 列出记忆, 检索记忆, 删除记忆, 记忆条数, 解释记忆召回 } from './数据层/记忆仓库'
import { 列表提醒, 新增提醒, 完成提醒, 删除提醒 } from './数据层/提醒仓库'
import { 任务列表, 会话任务列表, 取任务, 任务统计, 删除任务, 任务产物总览 } from './数据层/任务仓库'
import { 取任务工作区, 设任务工作区, 取任务执行模式, 设任务执行模式, 全部任务工作区目录 } from './任务/任务工作区'
import { 记录工作区基线, 列出工作区文件, 读取工作区变更, 回滚工作区, 回滚单个文件 } from './任务/工作区基线'
import { 保存任务产物到工作空间 } from './任务/保存到工作空间'
import { 任务模板清单 } from './任务/模板'
import { 炼神列表, 领取炼神, 完成炼神 } from './任务/炼神仓库'
import { 情报概览, 忽略情报, 设置自动采集 } from './任务/情报表'
import { 采集炼神情报 } from './任务/炼神情报引擎'
import { 定时列表, 保存定时任务, 删除定时任务, 读取定时运行记录 } from './定时/定时仓库'
import { 执行定时任务, 读取定时调度观测 } from './定时/定时执行器'
import { 后台执行器支持, 同步全部后台任务, 同步单条后台任务, 删除后台任务 } from './定时/Windows计划任务'
import { 停止常驻执行器 } from './定时/常驻执行器'
import { 常驻执行器状态, 确保常驻执行器 } from './定时/常驻执行器'
import { 沙箱环境快照 } from './沙箱/进程沙箱'
import { 取语音转写状态, 安装语音转写, 识别语音 } from './语音/转写'
import { 取语音合成状态, 合成语音 } from './语音/合成'
import { 取快捷键状态, 重新注册快捷键 } from './界面/快捷键'
import { 读取工具卡片 } from './工具/清单'
import { 运行工具评测, 最近评测 } from './工具/评测'
import { 打开设置窗口, 关闭设置窗口, 广播设置变更 } from './设置窗口'
import { 获取主窗口, 广播全部, 频道 } from './事件总线'
import { 列文档, 添加文档, 删除文档, 清空知识库, 检索知识库, 重建概念索引, 列集合, 新建集合, 设文档集合, 删除集合 } from './数据层/知识库仓库'
import { 索引文件夹 } from './知识/扫描'
import { 记住 } from './记忆/记忆引擎'
import { 列出规范, 新增规范, 更新规范, 删除规范, 规范提示块 } from './记忆/规范'
import { 列出技能, 读取技能, 删除技能, 保存技能, 导入技能路径, 导入技能文件夹, 导入技能压缩包, 导入技能原文, 列出技能脚本, 运行技能脚本, 技能脚本风险, 回滚技能版本, 安装技能, 卸载技能, 设置技能启用 } from './技能/技能库'
import { 搜索技能市场, 安装市场技能, 搜索专家市场, 安装市场专家, 安装市场专家团, 搜索插件市场, 安装市场插件, 列出外部市场, 保存外部市场, 删除外部市场, 测试外部市场, 接入外部市场, 开始安装进度, 结束安装进度, 设置安装进度监听 } from './市场/外部市场'
import { 资源汇聚概览, 开始资源采集, 取消资源采集, 保存资源爬取规则, 安装汇聚资源, 删除资源站点, 删除汇聚资源 } from './市场/资源整合'
import { 列出本地工具, 保存本地工具, 安装本地工具, 卸载本地工具, 设置本地工具启用, 删除本地工具 } from './工具/本地工具'
import { 列出专家个性, 保存专家个性, 设置专家个性启用, 删除专家个性, 导入专家个性路径, 导入专家个性文本 } from './专家/专家个性库'
import { 列出专家团, 保存专家团, 删除专家团 } from './专家/专家团库'
import { 列出专家团运行记录, 清空专家团运行记录, 导出专家团运行记录 } from './专家/专家团运行库'
import { 读取累计用量, 重置累计用量, 删除累计用量 } from './专家/专家团用量库'
import { 解析交互内容 } from '../共享/交互协议'
import { 增强提示词智能 } from './模型/提示词增强'
import { 取跟进推荐, 记录跟进反馈, 读取推荐统计 } from './交互/跟进推荐'
import { 列出连接器, 保存连接器, 删除连接器, 测试连接器, 同步连接器, 读取连接器条目, 发送连接器邮件, 上传连接器文件, 创建连接器日历事件 } from './连接器/服务'
import { 导入外部插件路径, 导入外部插件文本 } from './插件/导入插件'
import { 安装本机插件, 列出本机插件, 设置本机插件启用 } from './市场/插件安装'
import { 生成功法, 生成客卿, 生成法宝 } from './市场/内库创造'
import { 本地化市场条目 } from './市场/市场本地化'
import { 读取市场图标 } from './市场/市场图标'
import { 列出技能版本 } from './数据层/技能版本仓库'
import { 取回归用例 } from './进化/回归用例'
import { 取进化基线 } from './数据层/进化基线仓库'
import { 归因统计 } from './进化/失败归因仓库'
import { 列出进化记录 } from './进化/进化仓库'
import { 执行每日复盘, 执行全量迭代, 进化日志目录, 执行心跳, 读取心跳状态 } from './进化/进化引擎'
import { 优化失败技能 } from './进化/技能进化'
import { 后台心跳状态, 安装后台心跳, 卸载后台心跳 } from './进化/后台心跳'
import {
  自改造状态,
  列出改造版本,
  创建改造版本,
  回滚改造版本,
  校验改造版本
} from './自改造/版本库'
import { 检查更新, 应用更新 } from './进化/自更新'
import { 运行对话, 停止生成, 是否生成中, 重新生成回答, 编辑并重发 } from './模型/代理循环'
import { 设置对话执行器, 提交对话, 停止对话, 取消排队, 队列状态, 是否排队或运行中, 重排对话队列, 恢复对话队列 } from './任务/对话队列'
import { 建立恢复视图, 构建调用树 } from './智能体/恢复器'
import { 测试模型连接, 拉取模型列表 } from './模型/客户端'
import { 搜索网页 } from './搜索/网页搜索'
import { 回复确认 } from './确认管理'
import { 数据目录, 默认工作目录, 获取数据库, 关闭数据库, 落盘全部数据库 } from './数据层/数据库'
import { 数据根信息 as 读取数据根信息, 复制数据根到, 保存数据根位置 } from './数据层/数据根'
import { 是否允许打开 } from './安全/路径白名单'
import { 同步原生主题, 应用标题栏主题 } from './界面/原生主题'
import { 解析附件文件, 解析附件缓冲 } from './附件/解析附件'
import { 检索对话上下文, 读取上下文附件 } from './上下文检索'
import {
  打开内置浏览器,
  设置内置浏览器边界,
  设置内置浏览器可见,
  读取内置浏览器状态,
  内置浏览器后退,
  内置浏览器前进,
  刷新内置浏览器,
  停止内置浏览器,
  关闭内置浏览器,
  提取内置网页正文,
  在内置浏览器外打开,
  新建标签,
  切换标签,
  关闭标签,
  查找内置网页,
  停止查找内置网页,
  设置内置网页缩放,
  打印内置网页,
  导出内置网页PDF,
  读取浏览历史,
  清空浏览历史,
  读取书签,
  添加书签,
  删除书签,
  答复浏览器权限,
  读取浏览器权限,
  撤销浏览器权限,
  读取浏览器下载目录,
  选择浏览器下载目录,
  取消浏览器下载,
  打开下载位置,
  打开下载文件,
  清空浏览器下载
} from './浏览器/内置浏览器'
import { 打开办公窗口, 是办公文档页面, 问办公文档, 系统打开办公文件 } from './办公/办公窗口'
import { 读取编码概览, 列出编码目录, 读取编码文件, 搜索编码文件, 保存编码文件, 新建编码文件, 移动编码文件, 删除编码文件 } from './编码/工作区'
import { 读取最近编码批量变更, 撤回最近编码批量变更 } from './工具/编码工具'
import { 取符号索引, 查符号引用, 查测试映射 } from './编码/符号服务'
import { 读取编码Git状态, 读取编码Git差异, 读取编码Git历史, 读取编码Git提交详情, 读取编码Git分支列表, 暂存编码Git变更, 取消暂存编码Git变更, 提交编码Git变更, 切换编码Git分支 } from './编码/Git'
import { 导出会话, 导出全部会话, 备份数据, 自动备份目录, 默认导出文件名 } from './数据层/导出'
import { 生成诊断包, 恢复备份, 崩溃日志目录 } from './诊断/诊断'
import { 导出诊断事件, 诊断导出状态 } from './诊断/遥测'
import { 重载MCP, 读取MCP状态, 读取MCP连接日志, 清空MCP连接日志 } from './推理后端/MCP'
import { 抓取原始文本 } from './搜索/网页抓取'
import { 检查程序更新, 安装程序更新 } from './更新/程序更新'
import { 读取启动状态 } from './启动状态'
import { 启动自有网关, 停止自有网关, 刷新网关状态, 网关控制请求, 网关状态 } from './自有网关/管理'
import { 同步模型到自有网关 } from './自有网关/同步'
import type { 应用设置, 附件内容, 发送请求, 导出格式, AI权限, 技能写入, 技能脚本, 本地工具写入, 目录通道条目, 专家个性类型, 自有网关状态, 外部市场写入, 外部市场网址接入, 技能市场查询, 插件市场条目, 外部插件配置, 安装展示, 浏览器边界, 资源采集输入, 爬取规则配置 } from '../共享/类型'
const 附件数量上限 = 5
const 进程启动时间 = Date.now()
let 桌宠窗口: BrowserWindow | null = null
let 知识索引控制器: AbortController | null = null

function 规范专家类型(值: unknown): 专家个性类型 {
  if (值 === '专家' || 值 === '个性') return 值
  throw new Error('导入类型只能是「专家」或「个性」')
}

/**
 * 只接受应用自己的页面发来的 IPC。
 * 这样即使窗口被导航到外部页面，或未来新增了子页面，外部页面也拿不到文件、命令和数据接口。
 */
function IPC来源可信(事件: IpcMainInvokeEvent): boolean {
  const 地址 = 事件.senderFrame?.url ?? ''
  if (!地址) return false
  if (地址.startsWith('file://')) {
    // 正常运行时 app.getAppPath() 就是工程根；测试脚本从临时目录启动时，回退到当前工作目录
    const 应用入口 = path.join(app.getAppPath(), 'dist-renderer', 'index.html')
    const 入口文件 = fs.existsSync(应用入口)
      ? 应用入口
      : path.join(process.cwd(), 'dist-renderer', 'index.html')
    const 入口 = pathToFileURL(入口文件).href
    return 地址 === 入口 || 地址.startsWith(`${入口}#`) || 地址.startsWith(`${入口}?`)
  }
  const 开发地址 = process.env.VITE_DEV_SERVER_URL
  if (开发地址) {
    try {
      return new URL(地址).origin === new URL(开发地址).origin
    } catch {
      return false
    }
  }
  return false
}

/**
 * 所有 IPC 统一过命令总线：来源可信 → 参数校验 → 执行。
 *
 * 总线只管编排，不知道「来源可信」和「参数校验」怎么实现，具体判据仍留在本文件，
 * 这样内核层对 electron 零依赖。后续要加的权限、风险、确认、沙箱、审计、遥测，
 * 都是往这里再 push 一个中间件，不改任何 handler。
 */
const 总线 = new 命令总线()

总线.使用('来源可信', (上下文, 下一个) => {
  const 额外 = 上下文.额外可信
  if (!(额外?.(上下文.事件) || IPC来源可信(上下文.事件 as IpcMainInvokeEvent))) {
    throw new Error('拒绝来自未知页面的请求')
  }
  return 下一个()
})

总线.使用('参数校验', (上下文, 下一个) => {
  校验通道参数(上下文.通道, 上下文.参数)
  return 下一个()
})

export function 注册通道(
  通道: string,
  处理: (事件: IpcMainInvokeEvent, ...参数: any[]) => unknown,
  额外可信?: (事件: IpcMainInvokeEvent) => boolean
): void {
  总线.注册(通道, 处理, 额外可信)
  ipcMain.handle(通道, (事件, ...参数) => 总线.调用(通道, 事件, ...参数))
}

// 安装进度从市场层经事件总线推到渲染层；键与市场卡一致：市场id_条目id
设置安装进度监听((进度) => 广播全部(频道.市场安装进度, 进度))

/** 统一包一层安装进度：开始、成功/失败终态都在这里收口，避免各安装入口漏报 */
async function 带安装进度<T>(市场id: string, 条目id: string, 任务: () => Promise<T>): Promise<T> {
  const 键 = `${市场id}_${条目id}`
  开始安装进度(键)
  try {
    const 结果 = await 任务()
    结束安装进度(true)
    return 结果
  } catch (错误) {
    结束安装进度(false, 错误 instanceof Error ? 错误.message : '')
    throw 错误
  }
}

/** 桌面伙伴：可拖动、可点击进入聊天、显示任务状态与提示的悬浮伙伴 */
let 桌宠状态值 = '空闲'
let 桌宠提示值 = ''
let 桌宠缩放值 = 100
let 桌宠形象值 = '默认'

const 伙伴形象表 = ['默认', '脑波团子', '鹿角持灯', '御剑萌娘', '画符萌娘']

/** 桌宠形象图片转成 data URL；缺失或失败时回退到默认「识」字球 */
function 伙伴图数据(形象: string): string {
  if (!形象 || 形象 === '默认' || !伙伴形象表.includes(形象)) return ''
  try {
    const 文件 = path.join(app.getAppPath(), '资源', '桌宠', `${形象}.png`)
    if (!fs.existsSync(文件)) return ''
    return `data:image/png;base64,${fs.readFileSync(文件).toString('base64')}`
  } catch {
    return ''
  }
}

function 桌宠窗口尺寸(缩放: number): { 宽: number; 高: number; 球: number } {
  const 比例 = Math.min(2, Math.max(0.6, (Number(缩放) || 100) / 100))
  const 球 = Math.round(96 * 比例)
  return { 宽: Math.max(200, Math.round(220 * 比例)), 高: Math.max(132, Math.round(158 * 比例)), 球 }
}

function 应用桌宠窗口(开启: boolean, 缩放 = 100, 形象 = '默认'): void {
  if (!开启) {
    if (桌宠窗口 && !桌宠窗口.isDestroyed()) 桌宠窗口.close()
    桌宠窗口 = null
    return
  }
  桌宠缩放值 = Number(缩放) || 100
  桌宠形象值 = 形象 || '默认'
  const 尺寸 = 桌宠窗口尺寸(桌宠缩放值)
  const 形象已变 = 桌宠窗口 && !桌宠窗口.isDestroyed() && 桌宠窗口.getTitle() !== `桌宠-${桌宠形象值}`
  if (形象已变) {
    桌宠窗口?.close()
    桌宠窗口 = null
  }
  const 主屏 = screen.getPrimaryDisplay().workArea
  const 位置 = { x: 主屏.x + 主屏.width - 尺寸.宽 - 18, y: 主屏.y + 主屏.height - 尺寸.高 - 18 }
  if (桌宠窗口 && !桌宠窗口.isDestroyed()) {
    桌宠窗口.setSize(尺寸.宽, 尺寸.高)
    桌宠窗口.setPosition(位置.x, 位置.y)
    return
  }
  const 伙伴图 = 伙伴图数据(桌宠形象值)
  const 伙伴标记 = 伙伴图 ? ` data-图="是"` : ''
  const 伙伴体 = 伙伴图
    ? `<img class="pic" alt="" src="${伙伴图}" draggable="false">`
    : `<div class="logo">识</div><div class="hint">神识</div>`
  const 页面 = `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden;
      font-family:Segoe UI,Microsoft YaHei UI,sans-serif;user-select:none}
    .wrap{width:100%;height:100%;display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-end;padding:6px;gap:6px}
    .bubble{max-width:100%;background:rgba(255,255,255,.94);color:#18233a;border:1px solid rgba(24,35,58,.14);
      border-radius:12px;padding:6px 9px;font-size:12px;line-height:1.35;box-shadow:0 6px 18px rgba(18,32,58,.16);
      opacity:0;transform:translateY(4px);transition:.16s;pointer-events:none;max-height:58px;overflow:hidden}
    .bubble.show{opacity:1;transform:none}
    .bubble b{display:block;font-size:11px;color:#3457a8;font-weight:600;margin-bottom:1px}
    .pet{width:var(--ball);height:var(--ball);border-radius:50%;position:relative;display:flex;flex-direction:column;
      align-items:center;justify-content:center;background:radial-gradient(circle at 32% 24%,#5b8cff,#1f49b5 70%);
      color:#fff;border:1px solid rgba(255,255,255,.45);cursor:pointer;
      box-shadow:0 8px 22px rgba(20,40,90,.35),inset 0 1px 0 rgba(255,255,255,.25);transition:transform .12s}
    .pet[data-图="是"]{background:transparent;border:0;box-shadow:none}
    .pet .pic{width:100%;height:100%;object-fit:contain;display:block;
      filter:drop-shadow(0 6px 14px rgba(20,40,90,.3));transition:transform .16s}
    .pet:hover{transform:scale(1.04)}.pet:active{transform:scale(.97)}
    .logo{font-size:calc(var(--ball) * .42);font-weight:800;line-height:1;text-shadow:0 1px 2px rgba(0,0,0,.18)}
    .hint{font-size:calc(var(--ball) * .11);opacity:.75;margin-top:1px}
    .ring{position:absolute;inset:-3px;border-radius:50%;border:2px solid rgba(94,166,255,.7);opacity:0}
    .pet[data-图="是"] .ring{inset:-8px;border-color:rgba(120,170,255,.55)}
    .pet.busy .ring{opacity:1;animation:pulse 1.1s ease-in-out infinite}
    .pet.busy .logo{animation:bob 1.1s ease-in-out infinite}
    .pet.busy .pic{animation:bob 1.4s ease-in-out infinite}
    @keyframes pulse{0%,100%{transform:scale(1);opacity:.35}50%{transform:scale(1.06);opacity:.9}}
    @keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}
    .actions{display:flex;gap:5px;opacity:0;transition:.15s;pointer-events:none}
    .wrap:hover .actions{opacity:1;pointer-events:auto}
    .actions button{border:0;border-radius:8px;background:rgba(24,35,58,.88);color:#fff;font-size:11px;padding:4px 8px;cursor:pointer}
    .actions button:hover{background:#2c4f9e}
  </style></head><body><div class="wrap">
    <div class="bubble" id="bubble"><b id="title">神识</b><span id="text"></span></div>
    <div class="actions"><button id="chat">聊天</button><button id="settings">设置</button></div>
    <div class="pet" id="pet"${伙伴标记} style="--ball:${尺寸.球}px"><div class="ring"></div>${伙伴体}</div>
  </div><script>
    const pet=document.getElementById('pet'),bubble=document.getElementById('bubble'),text=document.getElementById('text');
    let 状态='',提示='',拖动=null;
    const 刷新=async()=>{try{const s=await window.桌宠.取状态(); 状态=s.状态||'空闲'; 提示=s.提示||'';
      const busy=/思考|生成|工作|连接/.test(状态); pet.classList.toggle('busy',busy);
      if(提示||busy){text.textContent=提示||状态;bubble.classList.add('show')}else bubble.classList.remove('show');
    }catch{}}
    刷新();setInterval(刷新,1400);
    document.getElementById('chat').onclick=()=>window.桌宠.打开聊天();
    document.getElementById('settings').onclick=()=>window.桌宠.打开设置();
    pet.addEventListener('pointerdown',e=>{拖动={x:e.screenX,y:e.screenY};pet.setPointerCapture(e.pointerId)});
    pet.addEventListener('pointermove',e=>{if(!拖动)return;const dx=e.screenX-拖动.x,dy=e.screenY-拖动.y;拖动=e.screenX,e.screenY;if(Math.abs(dx)+Math.abs(dy)>0)window.桌宠.拖动(dx,dy)});
    pet.addEventListener('pointerup',e=>{const 是拖动=拖动&&Math.abs(e.screenX-拖动.x)+Math.abs(e.screenY-拖动.y)>3;拖动=null;if(!是拖动)window.桌宠.打开聊天()});
    pet.addEventListener('dblclick',()=>window.桌宠.打开设置());
  </script></body></html>`
  桌宠窗口 = new BrowserWindow({
    width: 尺寸.宽,
    height: 尺寸.高,
    x: 位置.x,
    y: 位置.y,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: path.join(__dirname, '桌宠预加载.js')
    }
  })
  桌宠窗口.setAlwaysOnTop(true, 'floating')
  桌宠窗口.setTitle(`桌宠-${桌宠形象值}`)
  桌宠窗口.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(页面)}`).catch(() => {})
  桌宠窗口.once('ready-to-show', () => 桌宠窗口?.showInactive())
  桌宠窗口.on('closed', () => { 桌宠窗口 = null })
}

/** 让 OpenClaw 同构的常规设置真正生效：开机启动与桌面伙伴 */
let 阻止挂起id: number | null = null
let 阻止休眠id: number | null = null

/** 锁屏运行 / 防止系统休眠 / 网络代理：保存设置后即时生效 */
function 应用电源与代理(设置: 应用设置): void {
  try {
    if (设置.锁屏运行) {
      if (阻止挂起id === null) 阻止挂起id = powerSaveBlocker.start('prevent-app-suspension')
    } else if (阻止挂起id !== null) {
      if (powerSaveBlocker.isStarted(阻止挂起id)) powerSaveBlocker.stop(阻止挂起id)
      阻止挂起id = null
    }
    if (设置.防止系统休眠) {
      if (阻止休眠id === null) 阻止休眠id = powerSaveBlocker.start('prevent-display-sleep')
    } else if (阻止休眠id !== null) {
      if (powerSaveBlocker.isStarted(阻止休眠id)) powerSaveBlocker.stop(阻止休眠id)
      阻止休眠id = null
    }
  } catch {
    // 电源策略受系统权限限制时只影响节能行为，不阻断设置保存
  }

  const 代理 = String(设置.网络代理 || '').trim()
  const 模式 = 设置.网络代理模式 || (代理 ? '手动' : '直连')
  const 代理配置 =
    模式 === '跟随系统'
      ? ({ mode: 'system' } as const)
      : 模式 === '手动' && 代理
        ? ({ proxyRules: 代理 } as const)
        : ({ mode: 'direct' } as const)
  void session.defaultSession
    .setProxy(代理配置)
    .catch(() => {
      // 代理不可用时保持原网络配置，设置页会在下次保存时再试
    })
}

export function 应用开放爪设置(设置: 应用设置): void {
  if (app.isPackaged) {
    try {
      app.setLoginItemSettings({
        openAtLogin: Boolean(设置.开放爪.常规.自动启动),
        path: process.execPath,
        args: []
      })
    } catch {
      // 便携版或权限受限时不阻断设置保存
    }
  }
  应用电源与代理(设置)
  app.emit('开放爪:重设热键' as never)
  try {
    应用桌宠窗口(Boolean(设置.开放爪.常规.桌面伙伴), 设置.开放爪.常规.桌面伙伴缩放, 设置.开放爪.常规.桌面伙伴形象)
  } catch {
    // 桌宠启动失败只影响悬浮窗，不影响主设置
  }
}

// 挂起的延迟重启定时器：用户手动退出时取消，避免退出流程里又触发 relaunch
let 挂起的重启定时器: ReturnType<typeof setTimeout> | null = null
let 正在退出 = false
app.on('before-quit', () => {
  正在退出 = true
  if (挂起的重启定时器) {
    clearTimeout(挂起的重启定时器)
    挂起的重启定时器 = null
  }
})

function 取消挂起的重启(): void {
  if (挂起的重启定时器) {
    clearTimeout(挂起的重启定时器)
    挂起的重启定时器 = null
  }
}

/** 界面读取的密钥字段永远是空串；空串/占位符表示“不修改”，不能覆盖真实密钥 */
function 去空密钥(部分: Partial<应用设置> | undefined): Partial<应用设置> {
  const 补丁: Partial<应用设置> = { ...(部分 || {}) }
  for (const 键 of ['apiKey', 'searchApiKey', '图像ApiKey', '视频ApiKey'] as const) {
    if (补丁[键] === '' || 补丁[键] === '已保存') delete 补丁[键]
  }
  return 补丁
}

export function 注册IPC(): void {
  设置对话执行器(运行对话, 停止生成)
  // 统一模型中枢：供应商、模型、运行时与一键设置
  注册模型中枢通道(注册通道)
  // ---------- 设置 ----------
  注册通道('设置:读取', () => 读取设置供界面())
  注册通道('设置:默认', () => 默认设置())
  注册通道('快捷键:状态', () => 取快捷键状态())

  // ---------- 软件内核审计区（只追加 + 哈希链 + 双锚） ----------
  注册通道('审计:统计', () => 审计统计())
  注册通道('审计:最近', (_事件, 条数?: number) => 读取审计(Number(条数) || 20))
  注册通道('审计:校验', () => 校验审计链())
  注册通道('审计:打开目录', async () => {
    try {
      await shell.openPath(审计目录())
      return true
    } catch {
      return false
    }
  })

  // ---------- 文件版本与时间点回溯 ----------
  注册通道('版本:最近', (_事件, 条数?: number) => 最近版本(Number(条数) || 20))
  注册通道('版本:回到改动前', (_事件, 序号: number) => 回到改动前(Number(序号)))
  注册通道('版本:回到时间点', (_事件, 序号: number) => 回到时间点(Number(序号)))
  注册通道('版本:打开目录', async () => {
    try {
      await shell.openPath(版本目录())
      return true
    } catch {
      return false
    }
  })

  注册通道('设置:保存', async (_事件, 部分: Partial<应用设置>) => {
    const 旧设置 = 读取设置()
    const 新目录 = typeof 部分?.workingDir === 'string' ? path.resolve(部分.workingDir.trim()) : ''
    if (新目录 && 新目录 !== path.resolve(旧设置.workingDir)) {
      // 工作目录决定了文件与命令的边界，改到别处必须先经过用户显式同意
      const 确认 = await dialog.showMessageBox({
        type: 'question',
        title: '确认修改工作目录',
        message: '要把神识 的工作目录改到下面这个位置吗？',
        detail: `${新目录}\n\n改完之后，神识 只能在这个目录内读写文件、执行命令。`,
        buttons: ['改到该目录', '取消'],
        defaultId: 1,
        cancelId: 1,
        noLink: true
      })
      if (确认.response !== 0) throw new Error('已取消修改工作目录')
    }

    // 界面拿不到真实 Key：空串表示“不修改”，清除密钥必须走单独的 设置:清除密钥
    const 补丁 = 去空密钥(部分)

    const 结果 = 保存设置(补丁)
    // 落库之后的副作用各自兜底：任一抛错都不能让 handler reject，否则渲染层显示的仍是旧设置
    try {
      同步原生主题()
    } catch (错误) {
      console.warn('同步原生主题失败', 错误)
    }
    应用开放爪设置(结果)
    try {
      重排对话队列()
    } catch (错误) {
      console.warn('重排对话队列失败', 错误)
    }
    try {
      if (部分?.快捷键 || 部分?.开放爪?.常规?.全局热键 !== undefined) 重新注册快捷键(结果.快捷键)
    } catch (错误) {
      console.warn('重新注册快捷键失败', 错误)
    }
    if (
      旧设置.开放爪.权限.MCP服务器 !== 结果.开放爪.权限.MCP服务器 ||
      旧设置.推理MCP配置 !== 结果.推理MCP配置 ||
      旧设置.推理MCP启用 !== 结果.推理MCP启用
    ) {
      void 重载MCP(结果).catch(() => {})
    }
    try {
      fs.mkdirSync(结果.workingDir, { recursive: true })
    } catch {
      // 目录创建失败不阻断保存，后续文件操作会给出明确报错
    }
    try {
      const 模型目录 = 读取模型根目录()
      if (模型目录) fs.mkdirSync(模型目录, { recursive: true })
    } catch {
      // 模型目录不可写时，模型中枢页会给出明确报错
    }
    // 只保存不广播会让设置抽屉、能力页继续吃旧值；所有入口写入后统一通知。
    广播设置变更()
    // 设置变更进审计区：密钥类值一律不记；档位/目录/开关这类决定边界的值记「旧→新」，
    // 否则只留键名，事后无法回答「什么时候把门槛从按需改成了 ROOT」。
    const 变更键: string[] = []
    for (const [键, 值] of Object.entries((部分 || {}) as Record<string, unknown>)) {
      if (值 && typeof 值 === 'object' && !Array.isArray(值)) {
        for (const 子键 of Object.keys(值 as Record<string, unknown>)) 变更键.push(`${键}.${子键}`)
      } else {
        变更键.push(键)
      }
    }
    const 审计明细: Record<string, { 旧: string; 新: string }> = {}
    const 审计值 = (键: string, 值: unknown): string => {
      if (键 === 'workingDir') return String(值 || '').split(/[\\/]+/).filter(Boolean).slice(-2).join('\\') || '（空）'
      if (typeof 值 === 'boolean' || typeof 值 === 'number' || typeof 值 === 'string') return String(值)
      return JSON.stringify(值).slice(0, 60)
    }
    const 记差异 = (键: string, 旧值: unknown, 新值: unknown): void => {
      const 甲 = 审计值(键, 旧值)
      const 乙 = 审计值(键, 新值)
      if (甲 !== 乙) 审计明细[键] = { 旧: 甲.slice(0, 80), 新: 乙.slice(0, 80) }
    }
    for (const 键 of ['操作询问级别', 'defaultPermission', 'workingDir', '推理MCP启用']) {
      if (键 in (部分 || {})) {
        记差异(键, (旧设置 as unknown as Record<string, unknown>)[键], (结果 as unknown as Record<string, unknown>)[键])
      }
    }
    if (部分?.工具权限 && typeof 部分.工具权限 === 'object') {
      for (const [键, 值] of Object.entries(部分.工具权限)) {
        记差异(`工具权限.${键}`, (旧设置.工具权限 as unknown as Record<string, unknown>)[键], 值)
      }
    }
    if (部分?.开放爪 && typeof 部分.开放爪 === 'object') {
      const 新爪 = 部分.开放爪
      if (新爪.权限 && typeof 新爪.权限 === 'object') {
        const 旧权限 = (旧设置.开放爪.权限 || {}) as unknown as Record<string, unknown>
        const 新权限 = 新爪.权限 as unknown as Record<string, unknown>
        for (const 键 of Object.keys(新权限)) 记差异(`开放爪.权限.${键}`, 旧权限[键], 新权限[键])
      }
      if (新爪.沙盒 && typeof 新爪.沙盒 === 'object') {
        for (const 键 of ['操作系统沙箱', '剪贴板'] as const) {
          if (键 in 新爪.沙盒) 记差异(`开放爪.沙盒.${键}`, 旧设置.开放爪.沙盒[键], 新爪.沙盒[键])
        }
      }
    }
    审计设置变更({ 变更键, 变更明细: 审计明细 })
    return 读取设置供界面()
  })

  注册通道('设置:清除密钥', (_事件, 键: string) => {
    const 映射: Record<string, string> = {
      apiKey: 密钥键.模型,
      searchApiKey: 密钥键.搜索,
      图像ApiKey: 密钥键.图像,
      视频ApiKey: 密钥键.视频
    }
    const 目标 = 映射[String(键 || '')]
    if (!目标) throw new Error('未知的密钥字段')
    删除密钥(目标)
    审计设置变更({ 变更键: [`密钥.${键}`], 变更明细: {} })
    广播设置变更()
    return 读取设置供界面()
  })

  注册通道('设置:选择工作目录', async () => {
    const 结果 = await dialog.showOpenDialog({
      title: '选择神识的工作目录',
      defaultPath: 读取设置().workingDir || 默认工作目录(),
      properties: ['openDirectory', 'createDirectory']
    })
    if (结果.canceled || 结果.filePaths.length === 0) return null
    return 结果.filePaths[0]
  })

  注册通道('设置:测试连接', async (_事件, 部分: Partial<应用设置>) => {
    const 合并 = 归一化设置({ ...读取设置(), ...去空密钥(部分) })
    return 测试模型连接(合并)
  })

  注册通道('设置:拉取模型', async (_事件, 部分: Partial<应用设置>) => {
    const 合并 = 归一化设置({ ...读取设置(), ...去空密钥(部分) })
    return 拉取模型列表(合并)
  })

  注册通道('设置:测试搜索', async (_事件, 部分: Partial<应用设置>) => {
    const 合并 = 归一化设置({ ...读取设置(), ...去空密钥(部分) })
    if (合并.searchProvider === 'off') return { ok: false, message: '联网搜索已关闭，请先选择搜索提供方' }
    try {
      const 结果 = await 搜索网页(合并, '神识 联网测试', 3)
      if (结果.length === 0) return { ok: false, message: '测试搜索没有返回结果' }
      return {
        ok: true,
        message: `联网正常：${结果.length} 条结果，第一条「${结果[0].title}」${结果[0].url}`
      }
    } catch (错误) {
      return { ok: false, message: `联网测试失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }
  })

  // ---------- 会话 ----------
  注册通道('会话:列表', () => 列出会话())
  注册通道('会话:请求打开', (_事件, id: string) => {
    广播全部(频道.打开会话, { 会话id: String(id || '') })
    return true
  })
  注册通道('会话:新建', (_事件, 标题?: string, 项目id?: string) => 新建会话(标题, 读取设置().defaultPermission, 项目id))
  注册通道('会话:重命名', (_事件, id: string, 标题: string) => {
    重命名会话(id, 标题)
  })
  注册通道('会话:设置权限', (_事件, id: string, 权限: AI权限) => {
    设置会话权限(id, 权限)
  })
  注册通道('会话:删除', (_事件, id: string) => {
    // 先停掉该会话正在跑的生成，避免删完之后循环继续往已删除会话写消息
    停止生成(id)
    删除会话(id)
  })
  注册通道('会话:删除多个', (_事件, ids: string[]) => {
    if (!Array.isArray(ids)) return
    const 有效id = ids.filter((id): id is string => typeof id === 'string')
    for (const id of 有效id) {
      停止生成(id)
    }
    删除多个会话(有效id)
  })
  注册通道('会话:归档', (_事件, id: string, 归档: boolean) => {
    归档会话(id, Boolean(归档))
  })
  注册通道('会话:设置标签', (_事件, id: string, 标签: string) => {
    设置会话标签(id, String(标签 || ''))
  })
  注册通道('会话:搜索', (_事件, 关键词: string) => 搜索会话(关键词))
  注册通道('会话:置顶', (_事件, id: string, 置顶: boolean) => {
    设置置顶(id, Boolean(置顶))
  })
  注册通道('会话:移到项目', (_事件, id: string, 项目id: string) => {
    设置会话项目(id, String(项目id || ''))
  })

  // ---------- 项目 ----------
  注册通道('项目:列表', () => 列出项目())
  注册通道(
    '项目:新建',
    (_事件, 名称?: string, 文件夹?: string, 选项?: { color?: string; icon?: string; index?: boolean }) =>
      新建项目(名称, 文件夹, 选项)
  )
  注册通道('项目:重命名', (_事件, id: string, 名称: string) => {
    重命名项目(id, String(名称 || ''))
  })
  注册通道('项目:删除', (_事件, id: string) => {
    删除项目(id)
  })

  // ---------- 消息 ----------
  注册通道('消息:列表', (_事件, 会话id: string, 最近条数?: number) => 列出消息(会话id, 最近条数))
  注册通道('消息:总数', (_事件, 会话id: string) => 消息总数(会话id))
  注册通道('会话:分叉', (_事件, 会话id: string, 消息id: string) => {
    if (!会话id || !消息id) return { ok: false, message: '缺少会话或消息 id' }
    const 结果 = 分叉到新会话(会话id, 消息id)
    if (!结果) return { ok: false, message: '这条消息已经不存在，无法分叉' }
    return {
      ok: true,
      会话id: 结果.会话id,
      复制条数: 结果.复制条数,
      message: `已分叉到新会话，带入 ${结果.复制条数} 条历史消息`
    }
  })
  注册通道('交互:解析', (_事件, 文本: string) => 解析交互内容(String(文本 ?? '')))
  注册通道('交互:复制文本', (_事件, 文本: string) => {
    clipboard.writeText(String(文本 ?? ''))
  })
  注册通道('跟进推荐:获取', (_事件, 会话id: string, 刷新轮次?: number) => 取跟进推荐(会话id, 刷新轮次))
  注册通道('跟进推荐:反馈', (_事件, 输入: import('../共享/跟进推荐').推荐反馈输入) => 记录跟进反馈(输入))
  注册通道('跟进推荐:统计', () => 读取推荐统计())
  注册通道('提示词:增强', (_事件, 文本: string) => 增强提示词智能(文本))

  // ---------- 聊天 ----------
  注册通道('聊天:发送', (_事件, 请求: 发送请求) => {
    if (!请求 || typeof 请求.conversationId !== 'string' || 请求.conversationId.length === 0) {
      return { ok: false, message: '发送请求缺少会话 id' }
    }
    if (typeof 请求.text !== 'string') {
      return { ok: false, message: '发送请求的文本格式不正确' }
    }
    if (是否生成中(请求.conversationId)) {
      return { ok: false, message: '该会话正在生成中，请先等待完成或点停止' }
    }
    const 任务目录 = 取任务工作区(请求.conversationId)
    const 执行模式 = 取任务执行模式(请求.conversationId)
    if (任务目录) {
      try {
        记录工作区基线(请求.conversationId, 任务目录)
      } catch {
        // 基线只用于结果区对比，采集失败不能挡住本轮对话
      }
    }
    return 提交对话(请求, {
      ...(任务目录 ? { 工作目录: 任务目录, 编码根: 任务目录 } : {}),
      执行模式
    })
  })
  注册通道('聊天:是否生成中', (_事件, 会话id: string) => 是否生成中(会话id) || 是否排队或运行中(会话id))
  注册通道('队列:状态', () => 队列状态())
  注册通道('队列:恢复', () => 恢复对话队列())
  注册通道('队列:取消', (_事件, 会话id: string) => 取消排队(String(会话id || '')))
  注册通道('聊天:重新生成', (_事件, 会话id: string) => {
    if (!会话id) return { ok: false, message: '缺少会话 id' }
    return 重新生成回答(会话id)
  })
  注册通道('聊天:编辑重发', (_事件, 会话id: string, 消息id: string, 新内容: string) => {
    if (!会话id || !消息id) return { ok: false, message: '缺少会话或消息 id' }
    return 编辑并重发(会话id, 消息id, String(新内容 || ''))
  })
  注册通道('聊天:撤回本轮', (_事件, 会话id: string, 消息id: string) => {
    if (!会话id || !消息id) return { ok: false, 已删除: 0, message: '缺少会话或消息 id' }
    if (是否生成中(会话id)) {
      return { ok: false, 已删除: 0, message: '当前会话还在生成，请先停止后再撤回' }
    }
    const 最后一条 = 最后用户消息(会话id)
    if (!最后一条) return { ok: false, 已删除: 0, message: '这个对话里没有可撤回的提问' }
    if (最后一条.id !== 消息id) {
      return { ok: false, 已删除: 0, message: '只能撤回最后一轮提问，避免误删后面的对话' }
    }
    const 原消息 = 取消息(会话id, 消息id)
    if (!原消息) return { ok: false, 已删除: 0, message: '这条提问已经不存在' }
    const 已删除 = 删除消息及之后(会话id, 消息id)
    触碰会话(会话id)
    return {
      ok: 已删除 > 0,
      已删除,
      恢复消息: 原消息,
      message: 已删除 > 0 ? `已撤回这一轮提问，删除 ${已删除} 条消息` : '没有删除任何消息'
    }
  })
  注册通道('聊天:删除消息', (_事件, 会话id: string, 消息id: string) => {
    if (!会话id || !消息id) return { ok: false, message: '缺少会话或消息 id' }
    if (是否生成中(会话id) || 是否排队或运行中(会话id)) {
      return { ok: false, message: '当前会话还在生成，请先停止后再删除' }
    }
    const 原消息 = 取消息(会话id, 消息id)
    if (!原消息) return { ok: false, message: '这条回复已经不存在' }
    if (原消息.role !== 'assistant') return { ok: false, message: '这里只能删除助手回复' }
    删除消息(消息id)
    触碰会话(会话id)
    return { ok: true, message: '已删除这条回复' }
  })
  注册通道('聊天:停止', (_事件, 会话id: string) => {
    停止对话(会话id)
  })
  注册通道('用量:概览', () => {
    const 设置 = 读取设置()
    return 读取用量概览(设置, 设置.model)
  })

  // ---------- 记忆 ----------
  注册通道('记忆:列表', () => 列出记忆())
  注册通道('记忆:检索', (_事件, 关键词: string) => 检索记忆(关键词, 20))
  注册通道('记忆:解释召回', (_事件, 关键词: string) => 解释记忆召回(关键词, 12))
  注册通道('记忆:删除', (_事件, id: number) => {
    删除记忆(id)
  })
  注册通道('记忆:新增', (_事件, 内容: string, 分类?: string, 标签?: string) =>
    记住({ content: 内容, category: 分类, tags: 标签, importance: 4 })
  )

  // ---------- 用户规范 ----------
  注册通道('规范:列表', () => 列出规范())
  注册通道('规范:新增', (_事件, 内容: string) => 新增规范({ 内容: String(内容 || ''), 来源: '用户手填' }))
  注册通道('规范:更新', (_事件, id: number, 输入: { 内容?: string; 启用?: boolean }) => {
    更新规范(Number(id), 输入 || {})
  })
  注册通道('规范:删除', (_事件, id: number) => {
    删除规范(Number(id))
  })
  注册通道('规范:提示块', () => 规范提示块())

  // ---------- 待办提醒 ----------
  注册通道('提醒:列表', () => 列表提醒())
  注册通道('提醒:新增', (_事件, 标题: string, 备注: string, 到期: number) =>
    新增提醒(String(标题 || ''), String(备注 || ''), Number(到期) || Date.now())
  )
  注册通道('提醒:完成', (_事件, id: number) => 完成提醒(Number(id)))
  注册通道('提醒:删除', (_事件, id: number) => 删除提醒(Number(id)))

  // ---------- 任务记录 ----------
  注册通道('任务:列表', (_事件, 上限?: number) => 任务列表(Number(上限) || 40))
  注册通道('任务:产物总览', (_事件, 上限?: number) => 任务产物总览(Number(上限) || 200))
  注册通道('任务:取工作区', (_事件, 会话id: string) => 取任务工作区(String(会话id || '')))
  注册通道('任务:设工作区', (_事件, 会话id: string, 目录: string) => 设任务工作区(String(会话id || ''), String(目录 || '')))
  注册通道('任务:取执行模式', (_事件, 会话id: string) => 取任务执行模式(String(会话id || '')))
  注册通道('任务:设执行模式', (_事件, 会话id: string, 模式: string) => 设任务执行模式(String(会话id || ''), 模式 as '自动' | '规划' | '问答'))
  注册通道('任务:选工作区', async (事件, 会话id: string) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender) ?? 获取主窗口()
    const 选择 = 窗口
      ? await dialog.showOpenDialog(窗口, {
          title: '选择这个任务的工作目录',
          defaultPath: 读取设置().workingDir || 默认工作目录(),
          properties: ['openDirectory', 'createDirectory']
        })
      : await dialog.showOpenDialog({
          title: '选择这个任务的工作目录',
          defaultPath: 读取设置().workingDir || 默认工作目录(),
          properties: ['openDirectory', 'createDirectory']
        })
    if (选择.canceled || !选择.filePaths[0]) return { ok: false, 目录: '', message: '已取消' }
    return 设任务工作区(String(会话id || ''), 选择.filePaths[0])
  })
  注册通道('任务:按会话', (_事件, 会话id: string, 上限?: number) => 会话任务列表(String(会话id || ''), Number(上限) || 20))
  注册通道('任务:工作区文件', (_事件, 会话id: string) => 列出工作区文件(String(会话id || '')))
  注册通道('任务:工作区变更', (_事件, 会话id: string) => 读取工作区变更(String(会话id || '')))
  注册通道('任务:保存到工作空间', (_事件, 会话id: string, 目录: string) =>
    保存任务产物到工作空间(String(会话id || ''), String(目录 || ''))
  )
  注册通道('任务:回滚工作区', (_事件, 会话id: string) => 回滚工作区(String(会话id || '')))
  注册通道('任务:回滚工作区文件', (_事件, 会话id: string, 相对路径: string) =>
    回滚单个文件(String(会话id || ''), String(相对路径 || ''))
  )
  注册通道('任务:详情', (_事件, id: string) => 取任务(String(id || '')))
  注册通道('任务:统计', () => 任务统计())
  注册通道('任务:模板', () => 任务模板清单)
  注册通道('任务:删除', (_事件, id: string) => 删除任务(String(id || '')))
  注册通道('任务:调用树', (_事件, id: string) => 构建调用树(String(id || '')))
  注册通道('任务:重试', (_事件, id: string) => {
    const 任务 = 取任务(String(id || ''))
    if (!任务) return { ok: false, message: '找不到这条任务记录' }
    if (!任务.conversationId) return { ok: false, message: '这条任务没有关联对话，无法从历史重试' }
    return 重新生成回答(任务.conversationId)
  })
  注册通道('任务:继续', (_事件, id: string) => {
    const 任务 = 取任务(String(id || ''))
    if (!任务) return { ok: false, message: '找不到这条任务记录' }
    if (!任务.conversationId) return { ok: false, message: '这条任务没有关联对话，无法续跑' }
    // 阶段 3：从持久账本读恢复视图（账本游标 / 检查点步 / 已完成幂等 / 待确认副作用）
    const 视图 = 建立恢复视图(任务.id)
    // 阶段 3 遗留 B1：一次性迁移已收口——断点信息全部由恢复视图注入系统段，
    // 这里只给一句用户意图，不再把计划/步骤/产物重拼成超长提示（重拼会造成重复上下文和模型误判）
    return 提交对话(
      { conversationId: 任务.conversationId, text: '继续上次未完成的任务。', attachments: [] },
      { 恢复: 视图, 起始步: 视图.检查点步 }
    )
  })

  // ---------- 炼神训练悬赏 ----------
  注册通道('炼神:列表', () => 炼神列表())
  注册通道('炼神:领取', (_事件, id: string, 会话id: string) => 领取炼神(String(id || ''), String(会话id || '')))
  注册通道('炼神:完成', (_事件, id: string) => 完成炼神(String(id || '')))
  注册通道('炼神:情报', () => 情报概览())
  注册通道('炼神:采集情报', () => 采集炼神情报())
  注册通道('炼神:忽略情报', (_事件, id: string) => 忽略情报(String(id || '')))
  注册通道('炼神:设置自动采集', (_事件, 开启: boolean) => 设置自动采集(Boolean(开启)))

  // ---------- 独立后台定时执行器 ----------
  注册通道('定时:概览', () => {
    const 支持 = 后台执行器支持()
    const 列表 = 定时列表()
    const 常驻 = 常驻执行器状态()
    const 调度 = 读取定时调度观测()
    const 已登记 = 列表.filter((项) => 项.启用 && 项.下次运行 > 0)
    const 最近 = 已登记.slice().sort((甲, 乙) => 甲.下次运行 - 乙.下次运行)[0]
    return {
      列表,
      后台执行器: {
        ...支持,
        已就绪: Boolean(支持.支持),
        说明: 常驻.运行中
          ? `轻量常驻执行器正在后台待命；关闭应用后仍会按时间执行。已启用 ${已登记.length} 条。`
          : 支持.支持
            ? `安装版优先使用 Windows 计划任务；账户策略拒绝时会自动启用轻量常驻执行器。已启用 ${已登记.length} 条。`
            : 支持.说明,
        运行中: 常驻.运行中,
        进程号: 常驻.进程号,
        日志路径: 常驻.日志路径,
        最后活动: 常驻.最后活动,
        日志尾部: 常驻.日志尾部
      },
      调度,
      任务观测: {
        总数: 列表.length,
        启用: 已登记.length,
        到期: 列表.filter((项) => 项.启用 && 项.下次运行 > 0 && 项.下次运行 <= Date.now()).length,
        最近下次: 最近?.下次运行 ?? 0,
        最近下次标题: 最近?.标题 ?? ''
      }
    }
  })
  注册通道('定时:启动常驻', async () => {
    const 结果 = await 确保常驻执行器()
    return { ok: 结果.ok, message: 结果.message }
  })
  注册通道('定时:停止常驻', async () => {
    停止常驻执行器()
    return { ok: true, message: '常驻执行器已停止，开机登录项已关闭；启用中的任务下次保存时会重新拉起' }
  })
  注册通道('沙箱:状态', () => {
    const 沙盒 = 读取设置().开放爪.沙盒
    return {
      ...沙箱环境快照(),
      操作系统沙箱: 沙盒.操作系统沙箱,
      命令超时毫秒: 沙盒.命令超时毫秒,
      最大输出字节: 沙盒.最大输出字节
    }
  })
  注册通道('定时:保存', (_事件, 输入: Partial<import('../共享/类型').定时任务> & { id?: string }) => 保存定时任务(输入 || {}))
  注册通道('定时:删除', async (_事件, id: string) => {
    删除定时任务(String(id || ''))
    let 结果: { ok: boolean; message: string }
    try {
      结果 = await 删除后台任务(String(id || ''))
    } catch (错误) {
      // 系统计划清理抛错时走失败分支：配置已删除，但明确告知用户计划清理失败
      return {
        ok: false,
        message: `任务配置已删除，但系统计划清理失败：${错误 instanceof Error ? 错误.message : String(错误)}`
      }
    }
    return 结果.ok
      ? { ok: true, message: '已删除定时任务及其系统计划' }
      : { ok: false, message: `任务配置已删除，但系统计划清理失败：${结果.message}` }
  })
  注册通道('定时:立即运行', (_事件, id: string) => 执行定时任务(String(id || ''), { 手动: true, 来源: '前台' }))
  注册通道('定时:运行记录', (_事件, id: string, 上限?: number) => 读取定时运行记录(String(id || ''), Number(上限) || 20))
  注册通道('定时:同步', async (_事件, id?: string) => {
    if (id) return 同步单条后台任务(String(id))
    const 结果 = await 同步全部后台任务()
    return { ok: 结果.ok, message: 结果.message + (结果.失败.length ? `\n${结果.失败.join('\n')}` : '') }
  })

  // ---------- 本地语音转写 ----------
  注册通道('语音:转写状态', () => 取语音转写状态())
  注册通道('语音:合成状态', (_事件, 强制?: boolean) => 取语音合成状态(Boolean(强制)))
  注册通道('语音:合成', (_事件, 文本: string) => {
    const 设置 = 读取设置().开放爪.语音
    return 合成语音(文本, 设置.朗读音色, 设置.朗读语速, 设置.朗读音量)
  })
  注册通道('语音:安装转写', (_事件, 档位?: string) =>
    安装语音转写(
      ['tiny', 'base', 'small', 'medium', 'large'].includes(String(档位))
        ? (String(档位) as 'tiny' | 'base' | 'small' | 'medium' | 'large')
        : undefined
    )
  )
  注册通道('语音:识别', (_事件, 音频: string, mimeType?: string, 语言?: string, 时长毫秒?: number) =>
    识别语音(String(音频 || ''), mimeType ? String(mimeType) : undefined, 语言 ? String(语言) : undefined, Number(时长毫秒) || 0)
  )

  // ---------- 内置浏览器 ----------
  const 取浏览器窗口 = (事件: IpcMainInvokeEvent): BrowserWindow => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender)
    if (!窗口 || 窗口.isDestroyed()) throw new Error('浏览器所在窗口已关闭')
    return 窗口
  }
  注册通道('浏览器:打开', (事件, 地址?: string, 边界?: 浏览器边界) =>
    打开内置浏览器(取浏览器窗口(事件), String(地址 ?? ''), 边界)
  )
  注册通道('浏览器:设置边界', (事件, 边界: 浏览器边界) => {
    const 窗口 = 取浏览器窗口(事件)
    if (!边界) throw new Error('缺少浏览器显示区域')
    设置内置浏览器边界(窗口, 边界)
  })
  注册通道('浏览器:设可见', (事件, 可见: boolean) =>
    设置内置浏览器可见(Boolean(可见), BrowserWindow.fromWebContents(事件.sender) ?? undefined)
  )
  注册通道('浏览器:状态', () => 读取内置浏览器状态())
  注册通道('浏览器:后退', () => 内置浏览器后退())
  注册通道('浏览器:前进', () => 内置浏览器前进())
  注册通道('浏览器:刷新', () => 刷新内置浏览器())
  注册通道('浏览器:停止', () => 停止内置浏览器())
  注册通道('浏览器:关闭', () => 关闭内置浏览器())
  注册通道('浏览器:提取正文', () => 提取内置网页正文())
  注册通道('浏览器:打开外部', () => 在内置浏览器外打开())
  注册通道('浏览器:新建标签', (事件, 地址?: string) => 新建标签(取浏览器窗口(事件), 地址))
  注册通道('浏览器:切换标签', (_事件, id: string) => 切换标签(id))
  注册通道('浏览器:关闭标签', (_事件, id?: string) => 关闭标签(id))
  注册通道('浏览器:查找', (_事件, 关键词: string) => 查找内置网页(关键词))
  注册通道('浏览器:停止查找', () => 停止查找内置网页())
  注册通道('浏览器:设缩放', (_事件, 倍数: number) => 设置内置网页缩放(倍数))
  注册通道('浏览器:打印', () => 打印内置网页())
  注册通道('浏览器:导出PDF', () => 导出内置网页PDF())
  注册通道('浏览器:历史', () => 读取浏览历史())
  注册通道('浏览器:清空历史', () => 清空浏览历史())
  注册通道('浏览器:书签', () => 读取书签())
  注册通道('浏览器:加书签', () => 添加书签())
  注册通道('浏览器:删书签', (_事件, id: string) => 删除书签(id))
  注册通道('浏览器:答复权限', (_事件, 允许: boolean, 记住: boolean) => 答复浏览器权限(Boolean(允许), Boolean(记住)))
  注册通道('浏览器:权限们', () => 读取浏览器权限())
  注册通道('浏览器:撤销权限', (_事件, 来源: string, 键?: string) => 撤销浏览器权限(来源, 键))
  注册通道('浏览器:下载目录', () => 读取浏览器下载目录())
  注册通道('浏览器:选择下载目录', () => 选择浏览器下载目录())
  注册通道('浏览器:取消下载', (_事件, id: string) => 取消浏览器下载(id))
  注册通道('浏览器:打开下载位置', (_事件, id: string) => 打开下载位置(id))
  注册通道('浏览器:打开下载文件', (_事件, id: string) => 打开下载文件(id))
  注册通道('浏览器:清空下载', () => 清空浏览器下载())

  // ---------- 办公文档 ----------
  注册通道('办公:打开窗口', (_事件, 路径: string) => 打开办公窗口(路径))
  注册通道('办公:提问', (_事件, 路径: string, 问题: string) => 问办公文档(路径, 问题), (事件) =>
    是办公文档页面(事件.sender.id)
  )
  注册通道('办公:系统打开', (_事件, 路径: string) => 系统打开办公文件(路径), (事件) =>
    是办公文档页面(事件.sender.id)
  )

  // ---------- 编码工作区 ----------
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
  注册通道('编码:符号索引', (_事件, 上限?: number) => 取符号索引({ 上限: Number(上限) || undefined }))
  注册通道('编码:符号引用', (_事件, 名称: string) => 查符号引用(String(名称 ?? '')))
  注册通道('编码:测试映射', (_事件, 路径们: string[]) => 查测试映射(Array.isArray(路径们) ? 路径们 : []))

  // ---------- 工具清单与评测 ----------
  注册通道('工具:清单', () => 读取工具卡片())
  注册通道('工具:评测', () => 运行工具评测())
  注册通道('工具:最近评测', (_事件, 上限?: number) => 最近评测(Number(上限) || 20))

  // ---------- 知识库 ----------
  注册通道('知识库:列表', () => 列文档())
  注册通道('知识库:集合列表', () => 列集合())
  注册通道('知识库:新建集合', (_事件, 名称: string) => 新建集合(String(名称 || '')))
  注册通道('知识库:设文档集合', (_事件, 标题: string, 集合: string) =>
    设文档集合(String(标题 || ''), String(集合 || ''))
  )
  注册通道('知识库:删除集合', (_事件, 名称: string) => 删除集合(String(名称 || '')))
  注册通道('知识库:添加', (_事件, 标题: string, 来源: string, 全文: string, 集合?: string) =>
    添加文档(String(标题 || ''), String(来源 || ''), String(全文 || ''), String(集合 || '默认'))
  )
  注册通道('知识库:删除', (_事件, 标题: string) => 删除文档(String(标题 || '')))
  注册通道('知识库:清空', () => 清空知识库())
  注册通道('知识库:检索', (_事件, 查询: string, 上限?: number, 集合?: string | string[]) =>
    检索知识库(String(查询 || ''), Number(上限) || 4, Array.isArray(集合) ? 集合.map(String) : 集合 ? String(集合) : undefined)
  )
  注册通道('知识库:重建概念索引', () => 重建概念索引())
  // 文件夹索引：不传路径就弹系统选择框；传了路径直接索引（自检与批处理可用）
 注册通道('知识库:索引文件夹', async (事件, 路径?: string) => {
    if (知识索引控制器) throw new Error('已有索引任务正在运行；请先取消再开始新的索引')
    let 目录 = String(路径 || 读取设置().知识库目录 || '').trim()
    if (!目录) {
      const 选择 = await dialog.showOpenDialog({
        title: '选择要索引的文件夹',
        properties: ['openDirectory', 'createDirectory'],
        buttonLabel: '索引这个文件夹'
      })
      if (选择.canceled || !选择.filePaths.length) throw new Error('没有选择文件夹')
      目录 = 选择.filePaths[0]
    }
    const 控制器 = new AbortController()
    知识索引控制器 = 控制器
    try {
      return await 索引文件夹(目录, (状态) => {
        try {
          事件.sender.send('知识库:进度', 状态)
        } catch {
          // 窗口关了就不再汇报
        }
      }, 控制器.signal)
    } finally {
      if (知识索引控制器 === 控制器) 知识索引控制器 = null
    }
  })
  注册通道('知识库:取消索引', () => {
    if (!知识索引控制器) return { 已取消: false }
    知识索引控制器.abort()
    return { 已取消: true }
  })

  // ---------- 技能 ----------
  注册通道('技能:列表', () => 列出技能())
  注册通道('市场:列表', () => 列出外部市场())
  注册通道('市场:保存', (_事件, 输入: 外部市场写入) => {
    if (!输入 || typeof 输入 !== 'object') throw new Error('市场参数不合法')
    return 保存外部市场({
      名称: String(输入.名称 || ''),
      协议: 输入.协议,
      内容类型: 输入.内容类型,
      地址: String(输入.地址 || ''),
      令牌: String(输入.令牌 || ''),
      请求头: String(输入.请求头 || ''),
      备注: String(输入.备注 || ''),
      id: 输入.id ? String(输入.id) : undefined
    })
  })
  注册通道('市场:删除', (_事件, id: string) => 删除外部市场(String(id || '')))
  注册通道('市场:测试', (_事件, 输入: 外部市场写入) => {
    if (!输入 || typeof 输入 !== 'object') throw new Error('市场参数不合法')
    return 测试外部市场({ ...输入, 名称: String(输入.名称 || '') })
  })
  注册通道('市场:接入网址', (_事件, 输入: 外部市场网址接入) => {
    if (!输入 || typeof 输入 !== 'object') throw new Error('市场网址参数不合法')
    return 接入外部市场({
      网址: String(输入.网址 || ''),
      内容类型: 输入.内容类型,
      名称: 输入.名称 ? String(输入.名称) : undefined,
      令牌: 输入.令牌 ? String(输入.令牌) : undefined,
      请求头: 输入.请求头 ? String(输入.请求头) : undefined
    })
  })
  注册通道('市场:技能搜索', (_事件, 市场id: string, 关键词: string, 分类?: string, 选项?: 技能市场查询) =>
    搜索技能市场(
      String(市场id || ''),
      String(关键词 || ''),
      分类 ? String(分类) : undefined,
      选项 && typeof 选项 === 'object' ? 选项 : undefined
    )
  )
  注册通道('市场:技能安装', (_事件, 市场id: string, 条目id: string, 展示?: 安装展示) =>
    带安装进度(String(市场id || ''), String(条目id || ''), () => 安装市场技能(String(市场id || ''), String(条目id || ''), 展示))
  )
  注册通道('市场:专家搜索', (_事件, 市场id: string, 关键词: string, 分类?: string) =>
    搜索专家市场(String(市场id || ''), String(关键词 || ''), 分类 ? String(分类) : undefined)
  )
  注册通道('市场:专家安装', (_事件, 市场id: string, 条目id: string, 展示?: 安装展示) =>
    带安装进度(String(市场id || ''), String(条目id || ''), () => 安装市场专家(String(市场id || ''), String(条目id || ''), 展示))
  )
  注册通道('市场:专家团安装', (_事件, 市场id: string, 条目id: string, 展示?: 安装展示) =>
    带安装进度(String(市场id || ''), String(条目id || ''), () => 安装市场专家团(String(市场id || ''), String(条目id || ''), 展示))
  )
  注册通道('市场:插件搜索', (_事件, 市场id: string, 关键词: string, 筛选?: string) =>
    搜索插件市场(String(市场id || ''), String(关键词 || ''), 筛选 ? String(筛选) : undefined)
  )
  注册通道('市场:插件安装', (_事件, 市场id: string, 条目id: string, 启用?: boolean, 条目?: 插件市场条目, 展示?: 安装展示) =>
    带安装进度(String(市场id || ''), String(条目id || ''), () =>
      安装市场插件(String(市场id || ''), String(条目id || ''), Boolean(启用), 条目, 展示)
    )
  )
  注册通道('资源汇聚:概览', () => 资源汇聚概览())
  注册通道('资源汇聚:开始采集', (_事件, 输入: 资源采集输入) => {
    if (!输入 || typeof 输入 !== 'object' || !Array.isArray(输入.网址们) || 输入.网址们.some((项) => typeof 项 !== 'string')) {
      throw new Error('采集网址列表不合法')
    }
    if (输入.令牌 !== undefined && (typeof 输入.令牌 !== 'string' || /[\r\n]/.test(输入.令牌) || 输入.令牌.length > 4096)) {
      throw new Error('采集令牌不合法')
    }
    if (输入.请求头 !== undefined && (!输入.请求头 || typeof 输入.请求头 !== 'object' || Array.isArray(输入.请求头))) {
      throw new Error('自定义请求头不合法')
    }
    const 头条目 = Object.entries(输入.请求头 || {})
    if (头条目.length > 30 || 头条目.some(([键, 值]) => typeof 值 !== 'string' || 键.length > 100 || 值.length > 4096)) {
      throw new Error('自定义请求头数量或内容超出限制')
    }
    if (输入.规则 !== undefined && (!输入.规则 || typeof 输入.规则 !== 'object' || Array.isArray(输入.规则))) {
      throw new Error('爬取规则不合法')
    }
    const 允许类型 = new Set(['技能', '插件', '专家', '专家团', '连接器'])
    if (输入.限定类型们 !== undefined && (!Array.isArray(输入.限定类型们) || !输入.限定类型们.length || 输入.限定类型们.some((项) => !允许类型.has(项)))) {
      throw new Error('限定资源类型不合法')
    }
    return 开始资源采集({
      网址们: 输入.网址们,
      令牌: 输入.令牌,
      请求头: Object.fromEntries(头条目) as Record<string, string>,
      规则: 输入.规则,
      限定类型们: 输入.限定类型们
    })
  })
  注册通道('资源汇聚:取消采集', (_事件, 任务id: string) => 取消资源采集(String(任务id || '')))
  注册通道('资源汇聚:保存规则', (_事件, 站点id: string, 规则: Partial<爬取规则配置>) => {
    if (!规则 || typeof 规则 !== 'object' || Array.isArray(规则)) throw new Error('爬取规则不合法')
    return 保存资源爬取规则(String(站点id || ''), 规则)
  })
  注册通道('资源汇聚:安装', (_事件, 资源id: string, 版本?: string) =>
    安装汇聚资源(String(资源id || ''), 版本 === undefined ? undefined : String(版本))
  )
  注册通道('资源汇聚:删除站点', (_事件, 站点id: string) => 删除资源站点(String(站点id || '')))
  注册通道('资源汇聚:删除资源', (_事件, 资源id: string) => 删除汇聚资源(String(资源id || '')))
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

  // ---------- 本地工具 ----------
  注册通道('本地工具:列表', () => 列出本地工具())
  注册通道('本地工具:保存', (_事件, 输入: 本地工具写入) => 保存本地工具(输入))
  注册通道('本地工具:安装', (_事件, id: string) => 安装本地工具(String(id || '')))
  注册通道('本地工具:卸载', (_事件, id: string) => {
    卸载本地工具(String(id || ''))
  })
  注册通道('本地工具:启用', (_事件, id: string, 启用: boolean) =>
    设置本地工具启用(String(id || ''), Boolean(启用))
  )
  注册通道('本地工具:删除', (_事件, id: string) => {
    // 二次确认由渲染层的统一确认框负责，主进程不再弹原生对话框
    删除本地工具(String(id || ''))
  })

  // ---------- 插件本地导入 ----------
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
  注册通道('内库:生成功法', (_事件, 描述: string) => 生成功法(String(描述 || '')))
  注册通道('内库:生成客卿', (_事件, 描述: string) => 生成客卿(String(描述 || '')))
  注册通道('内库:生成法宝', (_事件, 描述: string) => 生成法宝(String(描述 || '')))
  注册通道('内库:本地化', (_事件, 条目们: Parameters<typeof 本地化市场条目>[0]) => 本地化市场条目(条目们 || []))
  注册通道('内库:图标', (_事件, 地址: string) => 读取市场图标(String(地址 || '')))

  // ---------- 专家与个性 ----------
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

  // ---------- 专家团 ----------
  注册通道('专家团:列表', () => 列出专家团())
  注册通道('专家团:工具清单', () => 取专家工具清单(true, true))
  注册通道('专家团:保存', (_事件, 输入: Parameters<typeof 保存专家团>[0]) => 保存专家团(输入))
  注册通道('专家团:删除', (_事件, id: string) => {
    const 结果 = 删除专家团(String(id || ''))
    try {
      删除累计用量(String(id || ''))
    } catch (错误) {
      // 用量清理失败不阻断删除结果，但留下警告便于排查孤儿用量
      console.warn('删除专家团累计用量失败', 错误)
    }
    return 结果
  })
  注册通道('专家团:运行记录', (_事件, 团队id?: string) => 列出专家团运行记录(String(团队id || '')))
  注册通道('专家团:清空运行记录', (_事件, 团队id?: string) => 清空专家团运行记录(String(团队id || '')))
  注册通道('专家团:累计用量', (_事件, 团队id?: string) => 读取累计用量(String(团队id || '')))
  注册通道('专家团:重置累计用量', (_事件, 团队id: string) => 重置累计用量(String(团队id || '')))
  注册通道(
    '专家团:导出运行记录',
    (_事件, 团队id?: string, 选项?: import('../共享/类型').专家团导出选项) =>
      导出专家团运行记录(String(团队id || ''), 选项 || {})
  )

  // ---------- 连接器 ----------
  注册通道('连接器:列表', () => 列出连接器())
  注册通道('连接器:保存', (_事件, 输入: import('../共享/类型').连接器写入) => 保存连接器(输入))
  注册通道('连接器:删除', (_事件, id: string) => 删除连接器(String(id || '')))
  注册通道('连接器:测试', (_事件, 输入: import('../共享/类型').连接器写入) => 测试连接器(输入))
  注册通道('连接器:同步', (_事件, id: string) => 同步连接器(String(id || '')))
  注册通道('连接器:条目', (_事件, id?: string) => 读取连接器条目(String(id || '')))
  注册通道('连接器:发信', (_事件, id: string, 输入: import('../共享/类型').连接器发信输入) => 发送连接器邮件(String(id || ''), 输入))
  注册通道('连接器:上传', (_事件, id: string, 输入: import('../共享/类型').连接器上传输入) => 上传连接器文件(String(id || ''), 输入))
  注册通道('连接器:建日历', (_事件, id: string, 输入: import('../共享/类型').连接器日历事件输入) => 创建连接器日历事件(String(id || ''), 输入))
  注册通道('连接器:选择上传文件', async (事件) => {
    const 窗口 = 取浏览器窗口(事件)
    const 结果 = await dialog.showOpenDialog(窗口, {
      title: '选择要上传到 WebDAV 的文件',
      properties: ['openFile']
    })
    return 结果.canceled ? null : 结果.filePaths[0] || null
  })

  // ---------- 自改造 ----------
  注册通道('自改造:状态', (_事件, 会话id?: string) => 自改造状态(String(会话id || '')))
  注册通道('自改造:列表', () => 列出改造版本())
  注册通道('自改造:创建', async (_事件, 原因: string) => 创建改造版本(原因))
  注册通道('自改造:回滚', async (_事件, id: string) => 回滚改造版本(String(id || '')))
  注册通道('自改造:校验', async (_事件, id?: string) => {
    const 版本 = String(id || 列出改造版本()[0]?.id || '')
    if (!版本) throw new Error('没有可校验的改造版本')
    return 校验改造版本(版本)
  })

  // ---------- 进化 ----------
  注册通道('进化:列表', () => 列出进化记录(100))
  注册通道('进化:立即复盘', () => 执行每日复盘('手动'))
  注册通道('进化:心跳状态', () => 读取心跳状态())
  注册通道('进化:立即心跳', () => 执行心跳('手动'))
  注册通道('进化:后台心跳状态', () => 后台心跳状态())
  注册通道('进化:安装后台心跳', () => 安装后台心跳())
  注册通道('进化:卸载后台心跳', () => 卸载后台心跳())
  注册通道('进化:检查更新', () => 检查更新())
  注册通道('进化:应用更新', () => 应用更新())
  注册通道('进化:全量迭代', () => 执行全量迭代())
  注册通道('进化:优化技能', () => 优化失败技能())
  注册通道('进化:技能版本列表', (_事件, 文件: string) => 列出技能版本(String(文件 || '')))
  注册通道('进化:技能用例列表', (_事件, 文件: string) => 取回归用例(String(文件 || '')))
  注册通道('进化:进化基线', (_事件, 文件: string) => 取进化基线(String(文件 || '')))
  注册通道('进化:归因统计', () => 归因统计())
  注册通道('进化:回滚技能版本', async (_事件, id: number) => {
    const 版本Id = Number(id)
    const 同意 = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['确认回滚', '取消'],
      defaultId: 1,
      cancelId: 1,
      title: '回滚技能版本',
      message: '确定要把该技能内容恢复到选中的历史版本吗？',
      detail: '当前内容会先另存留档，可再次回滚；描述与标签保持不变。'
    })
    if (同意.response !== 0) return { ok: false, message: '用户取消回滚' }
    return 回滚技能版本(版本Id)
  })
  注册通道('进化:打开日志目录', async () => {
    await shell.openPath(进化日志目录())
  })

  // ---------- 系统 ----------
  // 内核总线的自检入口：哪个通道最热、最慢、最近失败。只读，不含参数内容。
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

  注册通道('系统:检索上下文', (_事件, 目录: string, 查询: string, 类型: import('../共享/类型').对话上下文类型) => {
    if (!['file', 'folder', 'gitCommit'].includes(类型)) throw new Error('不支持的上下文类型')
    return 检索对话上下文(String(目录 || ''), String(查询 || ''), 类型)
  })

  注册通道('系统:读取上下文附件', (_事件, 目录: string, 条目: import('../共享/类型').对话上下文条目) => {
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
  注册通道('系统:数据根信息', () => 读取数据根信息())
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
    取消挂起的重启()
    挂起的重启定时器 = setTimeout(() => {
      挂起的重启定时器 = null
      if (正在退出) return
      app.relaunch()
      app.exit(0)
    }, 300)
    return { ok: true, message: `已切换到 ${目标}，神识 正在重启` }
  })

  // 目录通道：把所有读写/存储/加载/备份目录集中列出，供设置页统一查看与修改
  注册通道('系统:目录通道', () => {
    const 设置 = 读取设置()
    const 数据 = 数据目录()
    const 根信息 = 读取数据根信息()
    const 条目: 目录通道条目[] = [
      {
        键: '数据根目录',
        名称: '数据根目录',
        路径: 根信息.根目录,
        说明: `技能、专家/个性、对话、记忆、设置、API Key、插件、数据库、日志都集中在这里；更换后先复制校验再重启${
          根信息.使用回退目录 ? '。当前安装目录不可写，已回退到旧版用户数据目录' : ''
        }`,
        可修改: true
      },
      ...根信息.分类.map((项) => ({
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
      数据根: 读取数据根信息().根目录,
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
    if (!设置.开放爪.常规.显示通知) return { ok: false, message: '通知总开关已关闭' }
    if (!Notification.isSupported()) return { ok: false, message: '当前系统不支持桌面通知' }
    try {
      new Notification({
        title: '神识 通知测试',
        body: '通知已开启；你会在提醒到期、构建完成或后台任务结束时收到消息。',
        silent: 设置.开放爪.常规.通知声音 === '关闭'
      }).show()
      return { ok: true, message: '测试通知已发送' }
    } catch (错误) {
      return { ok: false, message: `通知发送失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }
  })

  注册通道('系统:设置桌宠', (_事件, 开启: boolean, 缩放?: number, 形象?: string) => {
    try {
      应用桌宠窗口(Boolean(开启), Number(缩放) || 100, String(形象 || 桌宠形象值 || '默认'))
      return { ok: true, message: 开启 ? '桌面伙伴已显示' : '桌面伙伴已关闭' }
    } catch (错误) {
      return { ok: false, message: `桌面伙伴启动失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }
  })

  注册通道('系统:伙伴形象', (_事件, 形象: string) => ({ 图: 伙伴图数据(String(形象 || '')) }))
  注册通道('系统:桌宠状态', (_事件, 状态: string, 提示?: string) => {
    桌宠状态值 = String(状态 || '空闲')
    桌宠提示值 = String(提示 || '')
    // 桌宠页面每 1.4s 轮询一次「桌宠:取状态」，无需再推事件
  })
  // 桌宠窗口是 data:text/html 内联页，过不了 file:// 来源校验，
  // 所以按 webContents 精确放行——只认这一个页面，不认任何别的。
  const 是桌宠页 = (事件: IpcMainEvent | IpcMainInvokeEvent): boolean =>
    Boolean(桌宠窗口 && !桌宠窗口.isDestroyed() && 事件.sender === 桌宠窗口.webContents)

  注册通道('桌宠:取状态', () => ({ 状态: 桌宠状态值, 提示: 桌宠提示值 }), 是桌宠页)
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
    if (读取设置().开放爪.沙盒.剪贴板 !== '读写') throw new Error('沙盒设置禁止写入剪贴板')
    clipboard.writeText(String(文本 ?? ''))
  })

  function 投影自有网关状态(状态: ReturnType<typeof 网关状态>): 自有网关状态 {
    return {
      运行中: 状态.running,
      启动中: 状态.starting,
      地址: 状态.baseUrl,
      进程ID: 状态.pid,
      版本: 状态.version,
      错误: 状态.error,
      配置路径: 状态.configPath,
      数据目录: 状态.dataDir,
      自动重启: 状态.autoRestart,
      重启次数: 状态.restartCount,
      下次重启: 状态.nextRestartAt,
      最近退出: 状态.lastExit
    }
  }

  注册通道('启动:状态', () => 读取启动状态())
  注册通道('自有网关:状态', async () => 投影自有网关状态(await 刷新网关状态()))
  注册通道('自有网关:启动', async () => 投影自有网关状态(await 启动自有网关()))
  注册通道('自有网关:同步', async () => 同步模型到自有网关())
  注册通道('自有网关:停止', async () => {
    await 停止自有网关()
    return 投影自有网关状态(网关状态())
  })
  注册通道('自有网关:读取', async (_事件, 路径: string) => {
    const 规范 = String(路径 ?? '').trim()
    if (!规范.startsWith('/control/') && 规范 !== '/healthz') throw new Error('只允许读取网关控制面')
    return { 路径: 规范, 数据: await 网关控制请求(规范) }
  })
  注册通道('自有网关:写入', async (_事件, 路径: string, 方法: string, 内容: unknown) => {
    const 规范 = String(路径 ?? '').trim()
    const 动词 = String(方法 ?? 'POST').toUpperCase()
    if (!规范.startsWith('/control/')) throw new Error('只允许写入网关控制面')
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(动词)) throw new Error('不支持的网关控制方法')
    return { 路径: 规范, 数据: await 网关控制请求(规范, { method: 动词, body: 内容, timeoutMs: 45000 }) }
  })



  注册通道('系统:读取剪贴板文本', () => (读取设置().开放爪.沙盒.剪贴板 === '禁止' ? '' : clipboard.readText()))

  注册通道('系统:设置标题栏主题', (事件, 深色: boolean) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender)
    if (窗口) 应用标题栏主题(窗口, Boolean(深色))
  })

  const 外侧窗口状态 = new Map<number, { 基准: ReturnType<BrowserWindow['getBounds']>; 左: number; 右: number }>()
  注册通道('系统:设置外侧面板', (事件, 左值: number, 右值: number) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender)
    if (!窗口) return { 左: 0, 右: 0 }
    const 左请求 = Math.min(560, Math.max(0, Math.round(Number(左值) || 0)))
    const 右请求 = Math.min(720, Math.max(0, Math.round(Number(右值) || 0)))
    const 已有 = 外侧窗口状态.get(窗口.id)
    if (!左请求 && !右请求) {
      if (已有) {
        if (窗口.isMaximized()) 窗口.unmaximize()
        窗口.setBounds(已有.基准)
        外侧窗口状态.delete(窗口.id)
      }
      return { 左: 0, 右: 0 }
    }
    if (窗口.isMaximized()) 窗口.unmaximize()
    const 基准 = 已有?.基准 ?? 窗口.getNormalBounds()
    const 工作区 = screen.getDisplayMatching(基准).workArea
    // 只向右扩，且左沿与纵向位置固定：面板出现时窗口不得自己跳位置或左移。
    const 右侧余量 = Math.max(0, 工作区.x + 工作区.width - 基准.x - 基准.width)
    const 请求总宽 = 左请求 + 右请求
    const 右 = Math.max(0, Math.min(请求总宽, 右侧余量))
    const 宽 = 基准.width + 右
    窗口.setBounds({ x: 基准.x, y: 基准.y, width: 宽, height: 基准.height })
    外侧窗口状态.set(窗口.id, { 基准, 左: 0, 右 })
    // 窗口关闭时清理条目，避免 Map 泄漏
    窗口.once('closed', () => 外侧窗口状态.delete(窗口.id))
    return { 左: 0, 右 }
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
  注册通道('设置窗口:打开', (_事件, 选项?: { 页?: string; 模型id?: string }) => {
    打开设置窗口(选项)
    return { ok: true }
  })

  注册通道('设置窗口:关闭', () => {
    关闭设置窗口()
  })

  注册通道('设置窗口:广播', () => {
    广播设置变更()
  })

  注册通道('设置窗口:去主页面', async (_事件, 页: string) => {
    const 原始 = String(页 || '')
    const [页名, 子页] = 原始.split(':')
    const 面映射: Record<string, string> = {
      对话: '对话',
      任务: '工作台',
      工作台: '工作台',
      能力: '能力',
      知识: '知识',
      资料库: '知识',
      成长: '知识',
      编码: '编码',
      专家团: '专家团',
      浏览器: '浏览器'
    }
    const 目标面 = 面映射[页名] || '对话'
    const 主 = 获取主窗口()
    if (!主 || 主.isDestroyed()) return false
    if (主.isMinimized()) 主.restore()
    主.show()
    主.focus()
    // 页面名/子页来自渲染进程：JSON.stringify 后再转义反引号与 ${，避免拼进脚本时被解析
    const 安全脚本字符串 = (值: string) => JSON.stringify(值).replace(/`/g, '\\`').replace(/\${/g, '\\${')
    return await 主.webContents
      .executeJavaScript(
        `(async()=>{
          const 面=${安全脚本字符串(目标面)};
          const 子=${安全脚本字符串(子页 || '')};
          let 按钮=document.querySelector('.x-导航按钮[data-面="'+面+'"]');
          if(!按钮&&面==='浏览器') 按钮=[...document.querySelectorAll('.x-导航按钮')].find((b)=>(b.textContent||'').trim()==='浏览器');
          if(!按钮) return false;
          按钮.click();
          if(面==='知识'&&子){
            await new Promise((好)=>setTimeout(好,120));
            const 签=document.querySelector('[data-知识签="'+子+'"]');
            签?.click();
          }
          if(面==='能力'&&子){
            await new Promise((好)=>setTimeout(好,120));
            const 签=document.querySelector('[data-能力签="'+子+'"]');
            签?.click();
          }
          return true;
        })()`,
        true
      )
      .catch(() => false)
  })

  注册通道('系统:健康检查', () => {
    try {
      const 条数 = 记忆条数()
      return { ok: true, message: `本地数据库正常，记忆 ${条数} 条，当前版本 ${app.getVersion()}` }
    } catch (错误) {
      return { ok: false, message: `本地数据库异常：${错误 instanceof Error ? 错误.message : String(错误)}` }
    }
  })
  注册通道('开放爪:导出诊断事件', (_事件, 名称: string, 属性?: Record<string, unknown>) =>
    导出诊断事件(String(名称 || '').slice(0, 80), 属性 && typeof 属性 === 'object' ? 属性 : {})
  )
  注册通道('开放爪:诊断导出状态', () => 诊断导出状态())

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
  注册通道('数据:导出会话', async (_事件, 会话id: string, 格式: 导出格式 = 'md') => {
    const 会话 = 列出会话().find((项) => 项.id === 会话id)
    const 结果 = await dialog.showSaveDialog({
      title: '导出这个对话',
      defaultPath: path.join(app.getPath('documents'), 默认导出文件名(会话?.title || '神识对话', 格式)),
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
      defaultPath: path.join(设.导出目录 || app.getPath('documents'), 默认导出文件名('神识全部对话', 格式)),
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

  注册通道('数据:备份数据', async () => {
    const 设 = 读取设置()
    const 结果 = await dialog.showOpenDialog({
      title: '选择备份存放位置',
      defaultPath: 设.备份目录 || app.getPath('documents'),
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
      defaultPath: path.join(设.导出目录 || app.getPath('documents'), `神识诊断-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}${String(new Date().getDate()).padStart(2, '0')}.zip`),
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
      message: '恢复会用备份里的数据覆盖当前对话、记忆与技能。',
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
      取消挂起的重启()
      挂起的重启定时器 = setTimeout(() => {
        挂起的重启定时器 = null
        if (正在退出) return
        app.relaunch()
        app.exit(0)
      }, 1600)
    }
    return { ok: 结果.ok, message: 结果.message }
  })

  注册通道('系统:打开崩溃日志', async () => {
    await shell.openPath(崩溃日志目录())
  })

  // ---------- 工具清单 ----------
  注册通道('工具权限:清单', () => 取工具权限清单())
  注册通道('权限:诊断', (_事件, 工具: string, 会话权限?: string) =>
    权限诊断(
      String(工具 || ''),
      (会话权限 === '只读' || 会话权限 === '高权限' ? 会话权限 : '标准') as '只读' | '标准' | '高权限',
      读取设置()
    )
  )

  // ---------- MCP 主机 ----------
  注册通道('MCP:状态', () => 读取MCP状态())
  注册通道('MCP:重载', () => 重载MCP(读取设置()))
  注册通道('MCP:连接日志', () => 读取MCP连接日志())
  注册通道('MCP:清空连接日志', () => 清空MCP连接日志())

  // ---------- 二次确认 ----------
  注册通道('确认:回复', (_事件, id: string, 同意: boolean, 范围?: '一次' | '本会话') => {
    回复确认(id, 同意, 范围 ?? '一次')
  })

  // ---------- 结构化提问（ask_user_question 工具） ----------
  注册通道(
    '结构化提问:回复',
    (_事件, id: string, 回答: string | string[], 自定义输入?: string) => {
      const { 处理结构化提问回答 } = require('./结构化提问') as typeof import('./结构化提问')
      处理结构化提问回答({ id, 回答, 自定义输入 })
    }
  )
  注册通道('结构化提问:取消', (_事件, id: string) => {
    const { 处理结构化提问回答 } = require('./结构化提问') as typeof import('./结构化提问')
    处理结构化提问回答({ id, 回答: [] })
  })

  // ---------- 编排与悬赏（批 A） ----------
  建编排表()
  注册通道('编排:定义列表', () => 列出定义())
  注册通道('编排:定义保存', (_事件, 定义: Parameters<typeof 保存定义>[0]) => 保存定义(定义 || {}))
  注册通道('编排:定义删除', (_事件, id: string) => 删除定义(String(id || '')))
  注册通道('编排:版本列表', (_事件, 定义id: string) => 列出定义版本(String(定义id || '')))
  注册通道('编排:版本回滚', (_事件, 版本id: string) => 回滚版本(String(版本id || '')))
  注册通道('编排:运行启动', (_事件, 定义id: string, 来源?: string, 输入?: string) =>
    执行编排(String(定义id || ''), String(来源 || '手动'), String(输入 || ''))
  )
  注册通道('编排:运行列表', (_事件, 上限?: number) => 列出运行(Number(上限) || 30))
  注册通道('编排:运行停止', (_事件, 运行id: string) => 停止编排(String(运行id || '')))
  注册通道('编排:工具清单', () =>
    获取可用工具定义('只读', 读取设置()).map((项) => ({
      名称: 项.function.name,
      说明: String(项.function.description || '')
    }))
  )
  注册通道('编排:悬赏列表', (_事件, 上限?: number) => 列出悬赏(Number(上限) || 40))
  注册通道('编排:悬赏派单', () => 立即派单('手动派单'))
  注册通道('编排:悬赏审批', (_事件, id: string, 通过: boolean, 理由?: string) =>
    审批悬赏(String(id || ''), Boolean(通过), String(理由 || ''))
  )
  注册通道('编排:悬赏删除', (_事件, id: string) => 删悬赏(String(id || '')))
 注册通道('编排:悬赏档案', () => 取修为档案())
  注册通道('编排:自动派单状态', () => ({ 开启: 自动派单开着() }))
  注册通道('编排:自动派单切换', (_事件, 开启: boolean) => 切换自动派单(Boolean(开启)))
  if (自动派单开着()) 启动心跳()
}





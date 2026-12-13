import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { 获取数据库 } from './数据库'
import { 默认工作目录, 旧默认工作目录, 数据目录 } from '../基础/路径'
import { 安装目录 } from '../基础/数据根'
import { 读取密钥, 保存密钥, 解密密钥材料, 删除密钥, 密钥键 } from './密钥仓库'
import type { 应用设置, 搜索提供方, 模型运行器, 自有网关设置, 自有网关文件夹权限, 外部市场配置, 进化设置, 认知设置, 上下文摘要策略 } from '../../共享/类型'
import { 默认自有网关设置, 默认进化设置, 默认认知设置 } from '../../共享/类型'

const 设置键 = 'settings'

/** 兼容旧版本仍在设置 JSON 里的密钥字段；新数据不再写入这些键 */
interface 存储结构 extends Partial<应用设置> {
  apiKey密文?: string
  searchApiKey密文?: string
}

/** 默认外部市场：保留原有 ClawHub 与 MCP Registry 入口，并允许用户在设置里继续添加 */
const 默认外部市场: 外部市场配置[] = [
  {
    id: 'clawhub',
    名称: 'ClawHub',
    协议: 'ClawHub',
    内容类型: '技能',
    地址: 'https://clawhub.ai',
    令牌: '',
    请求头: '',
    备注: '公开技能市场，安装后默认停用',
    创建时间: 0
  },
  {
    id: 'mcp-registry',
    名称: 'MCP Registry',
    协议: 'MCP Registry',
    内容类型: '插件',
    地址: 'https://registry.modelcontextprotocol.io',
    令牌: '',
    请求头: '',
    备注: 'MCP 官方插件目录，添加后默认停用',
    创建时间: 0
  }
]

/**
 * 默认知识库目录：软件安装目录\知识库。
 * 安装目录不可写（如 Program Files）时回退到数据根目录\知识库，保证打包后开箱可用。
 */
function 默认知识库目录(): string {
  // 生产 release 目录必须保持只读；独立发布根由启动器注入 XM_RELEASE_ROOT。
  // 此时知识库跟数据根走，避免应用一启动就往签名过的 release 里写“知识库”。
  if (String(process.env.XM_RELEASE_ROOT || '').trim()) {
    const 独立发布回退 = path.join(数据目录(), '知识库')
    fs.mkdirSync(独立发布回退, { recursive: true })
    return 独立发布回退
  }
  const 首选 = path.join(安装目录(), '知识库')
  try {
    fs.mkdirSync(首选, { recursive: true })
    return 首选
  } catch {
    const 回退 = path.join(数据目录(), '知识库')
    fs.mkdirSync(回退, { recursive: true })
    return 回退
  }
}

/** 默认设置：火山方舟（豆包）兼容接口，用户可改成 DeepSeek / 通义 / Ollama */
export function 默认设置(): 应用设置 {
  return {
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    apiKey: '',
    model: 'doubao-seed-2-1-pro-260915',
    modelHeaders: '',
    temperature: 0.6,
    contextMessages: 24,
    workingDir: 默认工作目录(),
    编码工作区目录: '',
    快捷键: {
      主窗口: 'Ctrl+Alt+Space',
      语音输入: 'Ctrl+Alt+Shift+V',
      打开设置: 'Ctrl+Alt+;',
      快速提问: 'Ctrl+Alt+Q'
    },
    当前模型配置id: '',
    运行模式: '混合',
    思考强度: '中',
    当前模型运行器: 'openai',
    本地上下文长度: 16384,
    导出目录: '',
    备份目录: '',
    推理服务令牌: '',
    推理排队上限: 16,
    对话并发上限: 3,
    对话排队上限: 20,
    推理MCP配置: '{"servers":[]}',
    外部市场配置: JSON.stringify(默认外部市场),
    推理MCP启用: false,
    自有网关端口: 18790,
    searchProvider: 'bingweb',
    searchEndpoint: '',
    searchApiKey: '',
    searchTimeoutMs: 25000,
    searchMaxResults: 6,
    searchLanguage: 'zh-CN',
    searchSafe: true,
    fetchTimeoutMs: 30000,
    fetchMaxChars: 20000,
    图像端点: '',
    图像ApiKey: '',
    图像模型: '',
    图像尺寸: '1024x1024',
    视频协议: 'ark',
    视频端点: '',
    视频ApiKey: '',
    视频模型: '',
    视频尺寸: '1280x720',
    视频秒数: 5,
    视频等待分钟: 15,
    程序更新源: 'https://github.com/xcrcxzjjsq-dotcom/xiaom-desktop/releases/latest/download',
    systemPromptExtra: '',
    selfModifySourceDir: '',
    selfModifyAllowedPaths: [
      '主进程',
      '渲染进程',
      '共享',
      '脚本',
      'package.json',
      'vite.config.ts',
      'tsconfig.json',
      'tsconfig.main.json',
      'index.html',
      'README.md',
      '.gitignore'
    ].join('\n'),
    selfModifyMaxVersions: 10,
    selfModifyAutoRollback: true,
    contextTokenBudget: 128000,
    上下文折叠: true,
    上下文摘要策略: '自动',
    上下文折叠保留轮数: 4,
    推理缓存: true,
    每日token额度: 0,
    每月token额度: 0,
    每日请求额度: 0,
    额度提醒阈值: 80,
    知识召回条数: 4,
    知识库嵌入启用: true,
    知识库嵌入模型id: '',
    知识库重排启用: true,
    知识库重排模型id: '',
    知识摘要自动生成: true,
    搜索自动抓正文: true,
    搜索自动抓正文条数: 3,
    知识库集合: '全部',
    知识库集合列表: [],
    主题: '浅色',
    界面圆角: true,
    界面动画: true,
    界面阴影: false,
    Mica效果: false,
    透明效果: false,
    锁屏运行: false,
    防止系统休眠: false,
    网络代理: '',
    网络代理模式: '直连',
    网络代理绕过: 'localhost,127.0.0.1,::1,10.*,172.16.*,192.168.*',
    网络代理超时毫秒: 8000,
    知识库目录: 默认知识库目录(),
    界面字号: '标准',
    自有网关: 归一化自有网关设置(默认自有网关设置),
    进化: { ...默认进化设置 },
    认知: { ...默认认知设置 }
  }
}

/** 本机默认文件夹：与“用户配置目录 / 文档 / 桌面 / 下载”一致 */
function 默认沙盒文件夹(): 自有网关文件夹权限[] {
  const 根 = os.homedir()
  return [
    { 路径: 根, 访问: '读写' },
    { 路径: path.join(根, 'Documents'), 访问: '读写' },
    { 路径: path.join(根, 'Desktop'), 访问: '读写' },
    { 路径: path.join(根, 'Downloads'), 访问: '读写' }
  ]
}

/** 归一化自有网关同构设置：逐层补默认值、收敛枚举与数值，不丢失用户已有项 */
export function 归一化自有网关设置(值: unknown): 自有网关设置 {
  const 源 = (值 && typeof 值 === 'object' ? 值 : {}) as Partial<自有网关设置>
  const 常规 = (源.常规 && typeof 源.常规 === 'object' ? 源.常规 : {}) as Partial<自有网关设置['常规']>
  const 网关 = (源.网关 && typeof 源.网关 === 'object' ? 源.网关 : {}) as Partial<自有网关设置['网关']>
  const 权限 = (源.权限 && typeof 源.权限 === 'object' ? 源.权限 : {}) as Partial<自有网关设置['权限']>
  const 沙盒 = (源.沙盒 && typeof 源.沙盒 === 'object' ? 源.沙盒 : {}) as Partial<自有网关设置['沙盒']>
  const 语音 = (源.语音 && typeof 源.语音 === 'object' ? 源.语音 : {}) as Partial<自有网关设置['语音']>
  const 通知 = (常规.通知分类 && typeof 常规.通知分类 === 'object' ? 常规.通知分类 : {}) as Partial<自有网关设置['常规']['通知分类']>
  const 能力 = (网关.节点能力 && typeof 网关.节点能力 === 'object' ? 网关.节点能力 : {}) as Partial<自有网关设置['网关']['节点能力']>
  const 默认 = 默认自有网关设置

  const 文件夹原始 = Array.isArray(沙盒.文件夹) ? 沙盒.文件夹 : 默认沙盒文件夹()
  const 已见 = new Set<string>()
  const 文件夹: 自有网关文件夹权限[] = []
  for (const 项 of 文件夹原始) {
    if (!项 || typeof 项 !== 'object') continue
    const 原路径 = String((项 as 自有网关文件夹权限).路径 || '').trim()
    if (!原路径) continue
    const 绝对 = path.resolve(原路径)
    const 键 = 绝对.toLowerCase()
    if (已见.has(键)) continue
    已见.add(键)
    const 访问值 = (项 as 自有网关文件夹权限).访问
    文件夹.push({
      路径: 绝对,
      访问: 访问值 === '只读' || 访问值 === '禁止' ? 访问值 : '读写'
    })
    if (文件夹.length >= 32) break
  }

  return {
    常规: {
      自动启动: 布尔(常规.自动启动, 默认.常规.自动启动),
      全局热键: 布尔(常规.全局热键, 默认.常规.全局热键),
      显示通知: 布尔(常规.显示通知, 默认.常规.显示通知),
      通知声音: ['关闭', '清脆', '沉稳', '柔和'].includes(String(常规.通知声音)) ? 常规.通知声音 as '关闭' | '清脆' | '沉稳' | '柔和' : '默认',
      通知分类: {
        健康: 布尔(通知.健康, 默认.常规.通知分类.健康),
        紧急: 布尔(通知.紧急, 默认.常规.通知分类.紧急),
        提醒: 布尔(通知.提醒, 默认.常规.通知分类.提醒),
        邮件: 布尔(通知.邮件, 默认.常规.通知分类.邮件),
        日历: 布尔(通知.日历, 默认.常规.通知分类.日历),
        构建: 布尔(通知.构建, 默认.常规.通知分类.构建),
        股票: 布尔(通知.股票, 默认.常规.通知分类.股票),
        信息: 布尔(通知.信息, 默认.常规.通知分类.信息),
        聊天回复: 布尔(通知.聊天回复, 默认.常规.通知分类.聊天回复)
      },
      桌面伙伴: 布尔(常规.桌面伙伴, 默认.常规.桌面伙伴),
      桌面伙伴缩放: 数字(常规.桌面伙伴缩放, 默认.常规.桌面伙伴缩放, 60, 200),
      桌面伙伴形象: ['默认', '脑波团子', '鹿角持灯', '御剑萌娘', '画符萌娘'].includes(String(常规.桌面伙伴形象))
        ? (常规.桌面伙伴形象 as '默认' | '脑波团子' | '鹿角持灯' | '御剑萌娘' | '画符萌娘')
        : 默认.常规.桌面伙伴形象,
      使用网关聊天: 布尔(常规.使用网关聊天, 默认.常规.使用网关聊天),
      网关自动路由: 布尔(常规.网关自动路由, 默认.常规.网关自动路由),
      聊天显示工具调用: 布尔(常规.聊天显示工具调用, 默认.常规.聊天显示工具调用),
      聊天显示思考: 布尔(常规.聊天显示思考, 默认.常规.聊天显示思考),
      聊天聚合过程: 布尔(常规.聊天聚合过程, 默认.常规.聊天聚合过程),
      聊天显示跟进推荐: 布尔(常规.聊天显示跟进推荐, 默认.常规.聊天显示跟进推荐),
      聊天每轮跟进推荐: 布尔(常规.聊天每轮跟进推荐, 默认.常规.聊天每轮跟进推荐),
      多条消息跟进: 常规.多条消息跟进 === '引导' ? '引导' : '队列',
      AI划词工具栏: 布尔(常规.AI划词工具栏, 默认.常规.AI划词工具栏),
      AI划词动作: 归一化划词动作(常规.AI划词动作, 默认.常规.AI划词动作),
      AI划词处理: 常规.AI划词处理 === '直接发送' ? '直接发送' : '填输入框',
      AI划词字数上限: 数字(常规.AI划词字数上限, 默认.常规.AI划词字数上限 || 4000, 200, 20000),
      启用诊断: 布尔(常规.启用诊断, 默认.常规.启用诊断)
    },
    网关: {
      模式: 网关.模式 === '远程' ? '远程' : '本地',
      自动启动本地网关: 布尔(网关.自动启动本地网关, 默认.网关.自动启动本地网关),
      名称: String(网关.名称 || 默认.网关.名称).trim().slice(0, 80),
      地址: String(网关.地址 || 默认.网关.地址).trim().slice(0, 300),
      令牌: String(网关.令牌 ?? '').trim().slice(0, 200),
      节点模式: 布尔(网关.节点模式, 默认.网关.节点模式),
      节点能力: {
        画布: 布尔(能力.画布, 默认.网关.节点能力.画布),
        屏幕: 布尔(能力.屏幕, 默认.网关.节点能力.屏幕),
        摄像头: 布尔(能力.摄像头, 默认.网关.节点能力.摄像头),
        位置: 布尔(能力.位置, 默认.网关.节点能力.位置),
        浏览器: 布尔(能力.浏览器, 默认.网关.节点能力.浏览器),
        系统命令: 布尔(能力.系统命令, 默认.网关.节点能力.系统命令),
        语音转文字: 布尔(能力.语音转文字, 默认.网关.节点能力.语音转文字),
        文字转语音: 布尔(能力.文字转语音, 默认.网关.节点能力.文字转语音),
        共享Ollama: 布尔(能力.共享Ollama, 默认.网关.节点能力.共享Ollama),
        MCP服务器: 布尔(能力.MCP服务器, 默认.网关.节点能力.MCP服务器)
      },
      捕获同意超时秒: 数字(网关.捕获同意超时秒, 默认.网关.捕获同意超时秒, 10, 600)
    },
    权限: {
      MCP服务器: 布尔(权限.MCP服务器, 默认.权限.MCP服务器)
    },
    沙盒: {
      操作系统沙箱: 布尔(沙盒.操作系统沙箱, 默认.沙盒.操作系统沙箱),
      文件夹,
      剪贴板: 沙盒.剪贴板 === '只读' || 沙盒.剪贴板 === '读写' ? 沙盒.剪贴板 : '禁止',
      命令超时毫秒: 数字(沙盒.命令超时毫秒, 默认.沙盒.命令超时毫秒, 5000, 300000),
      最大输出字节: 数字(沙盒.最大输出字节, 默认.沙盒.最大输出字节, 1024, 64 * 1024 * 1024),
      最大传输字节: 数字(沙盒.最大传输字节, 默认.沙盒.最大传输字节, 1024, 512 * 1024 * 1024)
    },
    语音: {
      模型大小: ['tiny', 'base', 'small', 'medium', 'large'].includes(String(语音.模型大小))
        ? (语音.模型大小 as 自有网关设置['语音']['模型大小'])
        : 默认.语音.模型大小,
      语言: String(语音.语言 || 默认.语音.语言).trim().slice(0, 20),
      静音超时秒: 数字(语音.静音超时秒, 默认.语音.静音超时秒, 0.5, 10),
      朗读响应: 布尔(语音.朗读响应, 默认.语音.朗读响应),
      音频反馈: 布尔(语音.音频反馈, 默认.语音.音频反馈),
      使用网关语音: 布尔(语音.使用网关语音, 默认.语音.使用网关语音),
      提供商: ['kokoro', 'piper', 'windows', 'minimax'].includes(String(语音.提供商))
        ? (语音.提供商 as 自有网关设置['语音']['提供商'])
        : 默认.语音.提供商,
      朗读音色: String(语音.朗读音色 || 默认.语音.朗读音色).trim().slice(0, 120),
      朗读语速: 数字(语音.朗读语速, 默认.语音.朗读语速, -10, 10),
      朗读音量: 数字(语音.朗读音量, 默认.语音.朗读音量, 0, 100),
      Kokoro语音: String(语音.Kokoro语音 || 默认.语音.Kokoro语音).trim().slice(0, 80),
      MiniMax模型: String(语音.MiniMax模型 || 默认.语音.MiniMax模型).trim().slice(0, 80),
      MiniMax区域: String(语音.MiniMax区域 || 默认.语音.MiniMax区域).trim().slice(0, 40),
      Piper语音: String(语音.Piper语音 || 默认.语音.Piper语音).trim().slice(0, 80)
    }
  }
}

/** 归一化设置：把数据库/旧版本里的缺失字段补齐到当前默认值 */
/** 长会话压缩策略归一化；旧数据没有该字段时回落到自动 */
export function 合法上下文摘要策略(值: unknown): 上下文摘要策略 {
  if (值 === '自动' || 值 === '仅本机' || 值 === '模型优先' || 值 === '关闭') return 值
  return '自动'
}

/** 运行器归一化：本地 GGUF 只认内置；外部/云端只认 OpenAI 兼容 */
export function 合法运行器(值: unknown): 模型运行器 {
  if (值 === '内置GGUF' || 值 === 'openai') return 值
  if (值 === 'llama.cpp') return '内置GGUF'
  return 'openai'
}

function 合法搜索提供方(值: unknown): 搜索提供方 {
  if (值 === 'ark' || 值 === 'bingweb' || 值 === 'duckduckgo' || 值 === 'searxng' || 值 === 'bing' || 值 === 'off') return 值
  return 'bingweb'
}

function 数字(值: unknown, 默认值: number, 最小: number, 最大: number): number {
  const n = typeof 值 === 'number' ? 值 : Number(值)
  if (!Number.isFinite(n)) return 默认值
  return Math.min(最大, Math.max(最小, n))
}

/** 布尔归一化：兼容历史数据里可能出现的字符串 "false"（Boolean("false") 会错判成 true） */
function 布尔(值: unknown, 默认值: boolean): boolean {
  if (typeof 值 === 'boolean') return 值
  if (值 === 'true') return true
  if (值 === 'false') return false
  return 默认值
}

/** 划词动作白名单与顺序：只保留已知动作，去重，空则回到默认 */
export const 划词动作全集 = ['解释', '翻译', '总结', '改写', '追问', '复制'] as const

function 归一化划词动作(值: unknown, 默认值: string[]): string[] {
  const 源 = Array.isArray(值) ? 值 : []
  const 结果: string[] = []
  for (const 项 of 源) {
    const 名 = String(项 || '').trim()
    if (!(划词动作全集 as readonly string[]).includes(名)) continue
    if (结果.includes(名)) continue
    结果.push(名)
  }
  return 结果.length ? 结果 : [...默认值]
}

/** 已下线/不可用的旧模型名 → 当前账号可用的替代模型 */
const 模型迁移: Record<string, string> = {
  'doubao-seed-1-6-250615': 'doubao-seed-2-1-pro-260915'
}

function 归一化模型(值: unknown): string {
  const 原名 = String(值 || 默认设置().model).trim()
  return 模型迁移[原名] ?? 原名
}

/** 进化设置归一化：旧设置没有这个字段时补默认，枚举收敛，避免把坏 JSON 带进主进程 */
export function 归一化进化设置(值: unknown): 进化设置 {
  const 源 = (值 && typeof 值 === 'object' ? 值 : {}) as Partial<进化设置>
  const 预算 = Math.max(1, Math.min(8, Math.trunc(Number(源.候选预算) || 默认进化设置.候选预算)))
  return {
    启用: 布尔(源.启用, 默认进化设置.启用),
    自动快照: 布尔(源.自动快照, 默认进化设置.自动快照),
    验证严格度: 源.验证严格度 === '严格' ? '严格' : '标准',
    沙箱网络: 布尔(源.沙箱网络, 默认进化设置.沙箱网络),
    候选预算: 预算,
    回写源码根: 布尔(源.回写源码根, 默认进化设置.回写源码根),
    发布自治: 源.发布自治 === '自动' || 源.发布自治 === '建议' || 源.发布自治 === '手动' ? 源.发布自治 : 默认进化设置.发布自治,
    发布观察秒: Math.max(10, Math.min(86_400, Math.trunc(Number(源.发布观察秒) || 默认进化设置.发布观察秒))),
    发布每日预算: Math.max(1, Math.min(10, Math.trunc(Number(源.发布每日预算) || 默认进化设置.发布每日预算))),
    发布自动回滚: 布尔(源.发布自动回滚, 默认进化设置.发布自动回滚),
    发布根: String(源.发布根 || '').trim().slice(0, 500),
    发布源码根: String(源.发布源码根 || '').trim().slice(0, 500)
  }
}

/** 认知设置归一化：旧设置没有该字段时补默认，容量收敛到可审计范围 */
export function 归一化认知设置(值: unknown): 认知设置 {
  const 源 = (值 && typeof 值 === 'object' ? 值 : {}) as Partial<认知设置>
  return {
    记忆启用: 布尔(源.记忆启用, 默认认知设置.记忆启用),
    自动摘要: 布尔(源.自动摘要, 默认认知设置.自动摘要),
    自动验证: 布尔(源.自动验证, 默认认知设置.自动验证),
    上下文收据: 布尔(源.上下文收据, 默认认知设置.上下文收据),
    最大记忆条数: 数字(源.最大记忆条数, 默认认知设置.最大记忆条数, 20, 200)
  }
}

/** 归一化：补齐缺省字段并做取值范围收敛 */
export function 归一化设置(原始: Partial<应用设置> | null | undefined): 应用设置 {
  const 默认 = 默认设置()
  const 合并 = { ...默认, ...(原始 || {}) }
  // 旧键兜底迁移：历史设置 JSON 仍用「开放爪/超进化」键，读取时提升到新键；下次落库后旧键随写入清除。
  const 旧 = 原始 as (Partial<应用设置> & { 开放爪?: unknown; 超进化?: unknown }) | null | undefined
  if (合并.自有网关 === undefined && 旧?.开放爪 !== undefined) 合并.自有网关 = 旧.开放爪 as 自有网关设置
  if (合并.进化 === undefined && 旧?.超进化 !== undefined) 合并.进化 = 旧.超进化 as 进化设置
  const 旧知识集合 = String(合并.知识库集合 ?? 默认.知识库集合 ?? '全部').trim()
  const 知识库集合列表 = Array.from(
    new Set(
      (Array.isArray(合并.知识库集合列表) ? 合并.知识库集合列表 : 旧知识集合 && 旧知识集合 !== '全部' ? [旧知识集合] : [])
        .map((项) => String(项 || '').trim().slice(0, 80))
        .filter(Boolean)
    )
  )
  return {
    baseUrl: String(合并.baseUrl || 默认.baseUrl).trim(),
    apiKey: String(合并.apiKey ?? '').trim(),
    model: 归一化模型(合并.model),
    modelHeaders: String(合并.modelHeaders ?? '').trim(),
    temperature: 数字(合并.temperature, 默认.temperature, 0, 2),
    contextMessages: 数字(合并.contextMessages, 默认.contextMessages, 4, 120),
    workingDir: (() => {
      const 值 = String(合并.workingDir ?? '').trim()
      if (!值) return 默认.workingDir
      const 规范 = (目录: string) => process.platform === 'win32' ? path.resolve(目录).toLowerCase() : path.resolve(目录)
      // 旧版默认落在「我的文档/神识工作区」，未改过的旧默认迁移到软件数据目录；用户自定义目录保持不动
      return 规范(值) === 规范(旧默认工作目录()) ? 默认.workingDir : 值
    })(),
    编码工作区目录: String(合并.编码工作区目录 ?? '').trim()
      ? path.resolve(String(合并.编码工作区目录).trim())
      : '',
    快捷键: {
      主窗口: String(合并.快捷键?.主窗口 || 默认.快捷键.主窗口).trim().slice(0, 80) || 默认.快捷键.主窗口,
      语音输入: String(合并.快捷键?.语音输入 || 默认.快捷键.语音输入).trim().slice(0, 80) || 默认.快捷键.语音输入,
      打开设置: String(合并.快捷键?.打开设置 || 默认.快捷键.打开设置).trim().slice(0, 80) || 默认.快捷键.打开设置,
      快速提问: String(合并.快捷键?.快速提问 || 默认.快捷键.快速提问).trim().slice(0, 80)
    },
    当前模型配置id: String(合并.当前模型配置id ?? '').trim(),
    运行模式: 合并.运行模式 === '云端' || 合并.运行模式 === '本地' || 合并.运行模式 === '混合' ? 合并.运行模式 : 默认.运行模式,
    思考强度: 合并.思考强度 === '低' || 合并.思考强度 === '中' || 合并.思考强度 === '高' ? 合并.思考强度 : 默认.思考强度,
    当前模型运行器: 合法运行器(合并.当前模型运行器),
    本地上下文长度: 数字(合并.本地上下文长度, 默认.本地上下文长度, 2048, 131072),
    导出目录: String(合并.导出目录 ?? '').trim() ? path.resolve(String(合并.导出目录).trim()) : '',
    备份目录: String(合并.备份目录 ?? '').trim() ? path.resolve(String(合并.备份目录).trim()) : '',
    推理服务令牌: String(合并.推理服务令牌 ?? '').trim().slice(0, 128),
    推理排队上限: 数字(合并.推理排队上限, 默认.推理排队上限, 0, 64),
    对话并发上限: 数字(合并.对话并发上限, 默认.对话并发上限, 1, 8),
    对话排队上限: 数字(合并.对话排队上限, 默认.对话排队上限, 0, 64),
    // MCP 配置里有环境变量和请求头，几个插件就可能超过 8KB；截断会让 JSON 直接失效
    推理MCP配置: String(合并.推理MCP配置 ?? 默认.推理MCP配置).slice(0, 200000),
    外部市场配置: String(合并.外部市场配置 ?? 默认.外部市场配置).slice(0, 262144),
    推理MCP启用: 布尔(合并.推理MCP启用, 默认.推理MCP启用),
    自有网关端口: 数字(合并.自有网关端口, 默认.自有网关端口, 1024, 65535),
    searchProvider: 合法搜索提供方(合并.searchProvider),
    searchEndpoint: String(合并.searchEndpoint ?? '').trim(),
    searchApiKey: String(合并.searchApiKey ?? '').trim(),
    searchTimeoutMs: 数字(合并.searchTimeoutMs, 默认.searchTimeoutMs, 3000, 120000),
    searchMaxResults: 数字(合并.searchMaxResults, 默认.searchMaxResults, 1, 10),
    searchLanguage: String(合并.searchLanguage || 默认.searchLanguage).trim().slice(0, 20),
    searchSafe: 布尔(合并.searchSafe, 默认.searchSafe),
    fetchTimeoutMs: 数字(合并.fetchTimeoutMs, 默认.fetchTimeoutMs, 3000, 120000),
    fetchMaxChars: 数字(合并.fetchMaxChars, 默认.fetchMaxChars, 2000, 60000),
    图像端点: String(合并.图像端点 ?? '').trim().replace(/\/+$/, ''),
    图像ApiKey: String(合并.图像ApiKey ?? '').trim(),
    图像模型: String(合并.图像模型 ?? '').trim(),
    图像尺寸: /^\d+x\d+$/.test(String(合并.图像尺寸 ?? '')) ? String(合并.图像尺寸).trim() : 默认.图像尺寸,
    视频协议: 合并.视频协议 === 'openai' ? 'openai' : 'ark',
    视频端点: String(合并.视频端点 ?? '').trim().replace(/\/+$/, ''),
    视频ApiKey: String(合并.视频ApiKey ?? '').trim(),
    视频模型: String(合并.视频模型 ?? '').trim(),
    视频尺寸: /^\d+x\d+$/.test(String(合并.视频尺寸 ?? '')) ? String(合并.视频尺寸).trim() : 默认.视频尺寸,
    视频秒数: Math.max(1, Math.min(30, Math.round(Number(合并.视频秒数) || 默认.视频秒数))),
    视频等待分钟: Math.max(1, Math.min(60, Math.round(Number(合并.视频等待分钟) || 默认.视频等待分钟))),
    程序更新源: String(合并.程序更新源 ?? '').trim(),
    systemPromptExtra: String(合并.systemPromptExtra ?? ''),
    selfModifySourceDir: String(合并.selfModifySourceDir ?? '').trim(),
    selfModifyAllowedPaths: String(合并.selfModifyAllowedPaths ?? 默认.selfModifyAllowedPaths)
      .split(/\r?\n/)
      .map((行) => 行.trim())
      .filter(Boolean)
      .slice(0, 200)
      .join('\n'),
    selfModifyMaxVersions: 数字(合并.selfModifyMaxVersions, 默认.selfModifyMaxVersions, 1, 50),
    selfModifyAutoRollback: 布尔(合并.selfModifyAutoRollback, 默认.selfModifyAutoRollback),
    contextTokenBudget: 数字(合并.contextTokenBudget, 默认.contextTokenBudget, 8000, 128000),
    上下文折叠: 布尔(合并.上下文折叠, 默认.上下文折叠),
    上下文摘要策略: 合法上下文摘要策略(合并.上下文摘要策略 ?? 默认.上下文摘要策略),
    上下文折叠保留轮数: 数字(合并.上下文折叠保留轮数, 默认.上下文折叠保留轮数, 2, 12),
    推理缓存: 布尔(合并.推理缓存, 默认.推理缓存),
    每日token额度: 数字(合并.每日token额度, 默认.每日token额度, 0, 2_000_000_000),
    每月token额度: 数字(合并.每月token额度, 默认.每月token额度, 0, 20_000_000_000),
    每日请求额度: 数字(合并.每日请求额度, 默认.每日请求额度, 0, 1_000_000),
    额度提醒阈值: 数字(合并.额度提醒阈值, 默认.额度提醒阈值, 1, 100),
    知识召回条数: 数字(合并.知识召回条数, 默认.知识召回条数 || 4, 1, 12),
    知识库嵌入启用: 布尔(合并.知识库嵌入启用, 默认.知识库嵌入启用 ?? true),
    知识库嵌入模型id: String(合并.知识库嵌入模型id ?? 默认.知识库嵌入模型id ?? '').trim().slice(0, 120),
    知识库重排启用: 布尔(合并.知识库重排启用, 默认.知识库重排启用 ?? true),
    知识库重排模型id: String(合并.知识库重排模型id ?? 默认.知识库重排模型id ?? '').trim().slice(0, 120),
    知识摘要自动生成: 布尔(合并.知识摘要自动生成, 默认.知识摘要自动生成 ?? true),
    搜索自动抓正文: 布尔(合并.搜索自动抓正文, 默认.搜索自动抓正文 ?? true),
    搜索自动抓正文条数: 数字(合并.搜索自动抓正文条数, 默认.搜索自动抓正文条数 || 3, 1, 5),
    知识库集合: 知识库集合列表.length === 1 ? 知识库集合列表[0] : '全部',
    知识库集合列表,
    主题: ['浅色', '深色', '跟随系统'].includes(String(合并.主题)) ? 合并.主题 : 默认.主题,
    界面圆角: 布尔(合并.界面圆角, 默认.界面圆角 ?? true),
    界面动画: 布尔(合并.界面动画, 默认.界面动画 ?? true),
    界面阴影: 布尔(合并.界面阴影, 默认.界面阴影 ?? false),
    Mica效果: 布尔(合并.Mica效果, 默认.Mica效果 ?? false),
    透明效果: 布尔(合并.透明效果, 默认.透明效果 ?? false),
    网络代理模式: 合并.网络代理模式 === '跟随系统' || 合并.网络代理模式 === '手动' ? 合并.网络代理模式 : 默认.网络代理模式,
    网络代理绕过: String(合并.网络代理绕过 ?? 默认.网络代理绕过 ?? '').trim().slice(0, 1000),
    网络代理超时毫秒: 数字(合并.网络代理超时毫秒, 默认.网络代理超时毫秒 || 8000, 1000, 120000),
    知识库目录: String(合并.知识库目录 ?? '').trim().slice(0, 4096) || 默认知识库目录(),
    锁屏运行: 布尔(合并.锁屏运行, 默认.锁屏运行 ?? false),
    防止系统休眠: 布尔(合并.防止系统休眠, 默认.防止系统休眠 ?? false),
    网络代理: String(合并.网络代理 ?? '').trim().slice(0, 500),
    界面字号: 合并.界面字号 === '小' || 合并.界面字号 === '标准' || 合并.界面字号 === '大' ? 合并.界面字号 : 默认.界面字号,
    自有网关: 归一化自有网关设置(合并.自有网关),
    进化: 归一化进化设置(合并.进化),
    认知: 归一化认知设置(合并.认知)
  }
}

/** 设置 JSON 损坏时先备份原文，至少让用户/诊断能看到丢失内容，而不是静默重置 */
function 备份损坏设置(原文: string): void {
  try {
    const 时间 = new Date().toISOString().replace(/[:.]/g, '-')
    const 备份 = path.join(数据目录(), `设置.损坏-${时间}.json`)
    fs.writeFileSync(备份, 原文, 'utf8')
    console.warn(`[设置] 设置 JSON 解析失败，已备份到 ${备份}`)
  } catch (错误) {
    console.warn(`[设置] 设置 JSON 解析失败，备份也失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

/**
 * 读取设置。对外统一保证兼容服务令牌已存在：
 * 令牌缺失时当场生成并落库，所以设置页与接口鉴权看到的永远是同一枚可用令牌。
 */
export function 读取设置(): 应用设置 {
  return 确保推理服务令牌(读取设置原始())
}

/** 界面专用：密钥字段只返回空串，另给“是否已配置”，避免完整 Key 进入渲染层 */
export function 读取设置供界面(): 应用设置 {
  const 设置 = 读取设置()
  return {
    ...设置,
    密钥已配置: {
      apiKey: Boolean(设置.apiKey),
      searchApiKey: Boolean(设置.searchApiKey),
      图像ApiKey: Boolean(设置.图像ApiKey),
      视频ApiKey: Boolean(设置.视频ApiKey)
    },
    apiKey: '',
    searchApiKey: '',
    图像ApiKey: '',
    视频ApiKey: ''
  }
}

/**
 * 设置读缓存。
 *
 * 读取设置是热路径：工具执行、对话、编排、界面刷新每次都要读。
 * 原先每次调用都是一次 SELECT + JSON.parse + 密钥解密 + 整对象归一化。
 *
 * 失效策略：所有写路径（保存设置、确保推理服务令牌、重置令牌、
 * 读取时的一次性迁移落库）都经过 写入设置，在写入处同步更新缓存，
 * 所以不存在「库更新了、缓存没变」的窗口。本机单进程，没有第二个进程改这张表。
 */
let 设置缓存: 应用设置 | null = null

function 读取设置原始(): 应用设置 {
  if (设置缓存) return 设置缓存
  设置缓存 = 读取设置并落库()
  return 设置缓存
}

function 读取设置并落库(): 应用设置 {
  const 行 = 获取数据库().prepare('SELECT value FROM 设置表 WHERE key = ?').get(设置键) as
    | { value: string }
    | undefined
  if (!行) {
    const 默认 = 默认设置()
    写入设置(默认)
    return 默认
  }
  let 原始: 存储结构
  try {
    原始 = JSON.parse(行.value) as 存储结构
  } catch {
    备份损坏设置(String(行.value ?? ''))
    return 默认设置()
  }

  // 密钥的唯一权威来源是 API Key 库；旧 JSON 字段只在首次升级时兜底读取
  const 模型密钥 = 读取密钥(密钥键.模型) || 解密密钥材料(String(原始.apiKey密文 ?? ''), String(原始.apiKey ?? ''))
  const 搜索密钥 =
    读取密钥(密钥键.搜索) || 解密密钥材料(String(原始.searchApiKey密文 ?? ''), String(原始.searchApiKey ?? ''))
  const 图像密钥 = 读取密钥(密钥键.图像) || String(原始.图像ApiKey ?? '').trim()
  const 视频密钥 = 读取密钥(密钥键.视频) || String(原始.视频ApiKey ?? '').trim()

  const 有旧密钥字段 = ['apiKey', 'apiKey密文', 'searchApiKey', 'searchApiKey密文', '图像ApiKey', '视频ApiKey'].some((键) => 键 in 原始)
  if (有旧密钥字段) {
    const 结果 = 归一化设置({
      ...原始,
      apiKey: 模型密钥,
      searchApiKey: 搜索密钥,
      图像ApiKey: 图像密钥,
      视频ApiKey: 视频密钥
    })
    写入设置(结果)
    return 结果
  }

  const 结果 = 归一化设置({
    ...原始,
    apiKey: 模型密钥,
    searchApiKey: 搜索密钥,
    图像ApiKey: 图像密钥,
    视频ApiKey: 视频密钥
  })
  // 已下线字段：旧聚合网关、旧四档权限、旧自改造确认开关。首次读取即落库清除。
  const 有下线字段 = [
    '默认模型运行器',
    '聚合网关启用',
    '聚合网关端口',
    '聚合网关访问令牌',
    '聚合网关每分钟请求',
    '聚合网关token上限',
    '聚合网关并发上限',
    '工具权限',
    'defaultPermission',
    '操作询问级别',
    'selfModifyRequireApproval'
  ].some((键) => 键 in 原始)
  if (
    有下线字段 ||
    原始.当前模型配置id === undefined ||
    原始.当前模型运行器 === undefined ||
    原始.运行模式 === undefined ||
    原始.思考强度 === undefined ||
    原始.本地上下文长度 === undefined ||
    原始.导出目录 === undefined ||
    原始.备份目录 === undefined ||
    原始.自有网关 === undefined ||
    原始.进化 === undefined
  ) {
    // 新增字段首次读取时立即落库，避免网关令牌在重启后悄悄变化
    写入设置(结果)
  }
  return 结果
}

/**
 * 设置 JSON 只放普通配置；密钥统一写入 API Key 库，且不保留旧字段。
 * 只有非空值才写密钥：设置里读到的空串可能来自解密失败，不能当成「用户要清空」。
 * 显式清空由 保存设置 里拿到调用方传入的空值来完成，见下方。
 */
function 写入设置(设置: 应用设置): void {
  const 库 = 获取数据库()
  const 事务 = 库.transaction(() => {
    for (const [键, 值] of [
      [密钥键.模型, 设置.apiKey],
      [密钥键.搜索, 设置.searchApiKey],
      [密钥键.图像, 设置.图像ApiKey],
      [密钥键.视频, 设置.视频ApiKey]
    ] as Array<[string, string | undefined]>) {
      const 文本 = String(值 ?? '').trim()
      if (文本) 保存密钥(键, 文本)
    }

    const 存储: 存储结构 = { ...设置, apiKey: '', searchApiKey: '', 图像ApiKey: '', 视频ApiKey: '' }
    delete 存储.apiKey密文
    delete 存储.searchApiKey密文
    delete 存储.apiKey
    delete 存储.searchApiKey
    delete 存储.图像ApiKey
    delete 存储.视频ApiKey
    for (const 键 of ['defaultPermission', '操作询问级别', 'selfModifyRequireApproval', '工具权限']) {
      delete (存储 as unknown as Record<string, unknown>)[键]
    }

    库
      .prepare('INSERT INTO 设置表 (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(设置键, JSON.stringify(存储))
  })
  事务()
  // 写库与更新缓存必须在同一处收口，避免出现「库新缓存旧」
  设置缓存 = 设置
}

/**
 * 保存设置。
 * 密钥的删除必须来自调用方显式传入空值（用户在设置页清空），
 * 不能因为解密失败读回空串就顺手删掉——那会永久丢掉有效密文。
 */
export function 保存设置(部分: Partial<应用设置>): 应用设置 {
  const 合并 = 归一化设置({ ...读取设置(), ...部分 })
  for (const [键, 字段] of [
    [密钥键.模型, 'apiKey'],
    [密钥键.搜索, 'searchApiKey'],
    [密钥键.图像, '图像ApiKey'],
    [密钥键.视频, '视频ApiKey']
  ] as Array<[string, keyof 应用设置]>) {
    if (字段 in 部分 && !String(部分[字段] ?? '').trim()) 删除密钥(键)
  }
  写入设置(合并)
  return 合并
}

/** 兼容服务令牌：缺失时生成并落库，保证兼容接口永远有鉴权 */
export function 确保推理服务令牌(设置: 应用设置): 应用设置 {
  if (String(设置.推理服务令牌 || '').trim()) return 设置
  const 新令牌 = crypto.randomBytes(24).toString('hex')
  const 合并 = { ...设置, 推理服务令牌: 新令牌 }
  写入设置(合并)
  return 合并
}

export function 读取元数据(key: string): string | null {
  const 行 = 获取数据库().prepare('SELECT value FROM 运行元数据表 WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return 行 ? 行.value : null
}

export function 写入元数据(key: string, value: string): void {
  获取数据库()
    .prepare(
      'INSERT INTO 运行元数据表 (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    .run(key, value)
}

/**
 * 主窗口内的设置抽屉。
 *
 * 不再创建独立 BrowserWindow：设置从主窗口右侧滑入，覆盖主内容但保留底层页面；
 * 左侧三组导航 + 右侧内容区，所有修改即时保存并广播。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import { 卡, 行, 开关钮, 选择框, 分段, 读设置缓存, 写设置缓存, 读设置路径, 逐项默认上下文, 数字设置, 文本设置, 写路径补丁 } from './设置/零件'
import { 本地工具卡, 自改造卡, 推理服务卡 } from './设置/服务卡'
import { 错误文本 } from './反馈'
import { 忽略全局键 } from './按键范围'
import { 确认 } from '../组件/确认框'
import { 提示 } from '../组件/提示框'
import { 加载失败, 载入占位 } from './状态块'
import type {
  应用设置,
  工具权限项,
  模型库概览,
  模型库条目,
  本地模型概览,
  应用信息,
  数据根信息,
  记忆召回解释,
  启动状态,
  自有网关状态,
  语音转写状态,
  快捷键设置,
  快捷键注册项,
  定时概览,
  沙箱可观测,
  本地工具信息,
  本地工具写入,
  自改造状态,
  改造版本,
  权限诊断结果,
  语音合成状态
} from '../../共享/类型'
import { 模型配置弹窗 } from './模型配置'
import { 供应商模型库 } from './供应商配置'
import { 对话流设置 } from './对话流页'
import type { MCP连接日志项, 推理后端状态, 兼容服务状态 } from '../../共享/推理'


type 设置页 =
  | '通用'
  | '外观'
  | '快捷键'
  | '对话流'
  | '智能体'
  | '记忆与进化'
  | '安全'
  | '模型'
  | '运行环境'
  | '数据'

/** 兼容旧页面名与旧深链（页:子） */
const 旧页映射: Record<string, 设置页> = {
  数据管理: '数据',
  '通用:外观': '外观',
  '通用:快捷键': '快捷键',
  '智能体:记忆与进化': '记忆与进化',
  '智能体:安全': '安全',
  '数据管理:数据': '数据',
  应用管理: '数据',
  安全中心: '安全',
  对话流页: '对话流'
}

function 解析设置页(名?: string | null): 设置页 | null {
  const 值 = String(名 || '').trim()
  if (!值) return null
  if (旧页映射[值]) return 旧页映射[值]
  if (导航项们.some((项) => 项.id === 值)) return 值 as 设置页
  return null
}

interface 导航项 {
  id: 设置页
  组: '基础' | '智能' | '运行与安全' | '数据'
  说明: string
  关键词: string[]
}

const 导航项们: 导航项[] = [
  { id: '通用', 组: '基础', 说明: '启动、传音与网络', 关键词: ['字体', '字号', '锁屏', '休眠', '开机', '自启', '代理', '网络', '传音', '通知', '声音'] },
  { id: '外观', 组: '基础', 说明: '主题、字号与动效', 关键词: ['外观', '主题', '深色', '浅色', '皮肤', '字号', '动效'] },
  { id: '快捷键', 组: '基础', 说明: '全局热键与窗口内快捷键', 关键词: ['快捷键', '热键', '键盘', 'Ctrl', 'Enter'] },
  { id: '对话流', 组: '智能', 说明: '发送、风格、调度与朗读', 关键词: ['对话流', '对话设置', '发送', '风格', '温度', '思考', '折叠', '并发', '朗读', '记忆'] },
  { id: '智能体', 组: '智能', 说明: '步数、预算与 MCP', 关键词: ['智能体', 'Agent', '步数', '预算', '工具', 'MCP'] },
  { id: '记忆与进化', 组: '智能', 说明: '记忆、心跳与复盘', 关键词: ['记忆', '清除', '召回', '进化', '心跳', '成长'] },
  { id: '模型', 组: '智能', 说明: '供应商、模型库与文生图', 关键词: ['模型', '接口', 'API', '供应商', '上下文', '本地', '文生图', '图像'] },
  { id: '安全', 组: '运行与安全', 说明: '权限、沙盒与自我改造', 关键词: ['安全', '权限', '沙盒', '剪贴板', '网络', '自我改造', '回滚'] },
  { id: '运行环境', 组: '运行与安全', 说明: '启动、网关、语音、定时与沙箱', 关键词: ['运行环境', '启动', '网关', 'Whisper', '语音', '定时', '沙箱', '浏览器', '后台'] },
  { id: '数据', 组: '数据', 说明: '目录、备份、版本与更新', 关键词: ['数据', '备份', '导出', '目录', '应用', '版本', '更新', '桌面伙伴'] }
]

const 组顺序: 导航项['组'][] = ['基础', '智能', '运行与安全', '数据']

function 应用字号(值: string): void {
  const 比例 = 值 === '小' ? 0.9 : 值 === '大' ? 1.1 : 1
  document.body.style.zoom = String(比例)
  document.body.style.setProperty('--x-反缩放', String(1 / 比例))
  try {
    localStorage.setItem('x-界面字号', 值)
  } catch {
    // 隐私模式或存储受限时只影响本次会话
  }
}

function 当前字号(): string {
  try {
    return localStorage.getItem('x-界面字号') || '标准'
  } catch {
    return '标准'
  }
}

type 动效偏好 = '跟随系统' | '始终开启' | '省电'

function 当前动效偏好(): 动效偏好 {
  try {
    const 值 = localStorage.getItem('x-动态效果')
    return 值 === '始终开启' || 值 === '省电' ? 值 : '跟随系统'
  } catch {
    return '跟随系统'
  }
}

function 应用动效偏好(值: 动效偏好): void {
  const 系统省 = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  const 省 = 值 === '省电' || (值 === '跟随系统' && 系统省)
  document.documentElement.dataset.动效 = 省 ? '省' : '全'
  try {
    localStorage.setItem('x-动态效果', 值)
  } catch {
    // 存储受限时本次会话仍然生效
  }
  const 通道 = new BroadcastChannel('x-动态效果')
  通道.postMessage(值)
  window.setTimeout(() => 通道.close(), 120)
}

/** 跟随系统与固定主题统一折算成实际明暗，供两套窗口共用 */
function 实际主题(主题: string, 系统深色: boolean): '浅色' | '深色' {
  if (主题 === '浅色' || 主题 === '深色') return 主题
  return 系统深色 ? '深色' : '浅色'
}

interface 页面属性 {
  设: 应用设置
  保存: (补丁: Partial<应用设置>) => Promise<void>
  提示: (类型: '成功' | '错误', 文本: string) => void
}

/**
 * 每个设置页真正展示并保存的配置路径（点号分隔，可指向嵌套对象）。
 * 只用于「恢复本页默认」：按页恢复该页上的项，其他页不受影响。
 * `开放爪.网关` / `开放爪.诊断` 没有对应的设置行，故意不列，避免恢复时误清网关与上报配置。
 */
const 页面默认键: Record<string, string[]> = {
  通用: [
    '界面字号',
    '锁屏运行',
    '防止系统休眠',
    '网络代理模式',
    '网络代理',
    '开放爪.常规.显示通知',
    '开放爪.常规.通知声音',
    '开放爪.常规.自动启动'
  ],
  外观: ['主题'],
  快捷键: ['快捷键', '开放爪.常规.全局热键'],
  对话流: [
    '开放爪.常规.多条消息跟进',
    'systemPromptExtra',
    '思考强度',
    'temperature',
    '开放爪.常规.聊天显示工具调用',
    '开放爪.常规.聊天显示思考',
    '对话并发上限',
    '对话排队上限',
    '推理排队上限',
    '上下文折叠',
    '上下文折叠保留轮数',
    '开放爪.常规.AI划词工具栏',
    'autoMemory',
    'memoryInjectLimit',
    '知识召回条数',
    '开放爪.语音.朗读响应',
    '开放爪.语音.朗读音色',
    '开放爪.语音.朗读语速',
    '开放爪.语音.朗读音量'
  ],
  记忆与进化: [
    'evolutionEnabled',
    'heartbeatEnabled',
    'heartbeatIntervalMinutes',
    'heartbeatModelReview',
    '技能进化自动',
    '技能进化失败率阈值',
    '技能进化最小样本',
    '技能进化冷却天'
  ],
  智能体: [
    '推理MCP配置',
    'maxAgentSteps',
    '智能体最大Token',
    '智能体最大分钟',
    '推理多智能体启用',
    'searchProvider',
    'searchEndpoint',
    'searchApiKey',
    'searchLanguage',
    'searchSafe',
    'searchTimeoutMs',
    'searchMaxResults',
    'fetchTimeoutMs',
    'fetchMaxChars',
    'defaultPermission',
    '操作询问级别',
    '推理并发上限',
    '推理MCP启用',
    '开放爪.权限.MCP服务器'
  ],
  模型: [
    '本地模型目录',
    '每日token额度',
    '每月token额度',
    '每日请求额度',
    '额度提醒阈值',
    '本地常驻保留',
    '本地引擎自动启动',
    '本地引擎工具调用',
    '本地上下文长度',
    '本地批大小',
    '本地GPU层数',
    '本地引擎KV缓存',
    '本地引擎并行槽',
    '本地引擎CPU专家层',
    '本地FlashAttention',
    '本地线程数',
    '本地内存映射',
    '推理自动调优',
    '本地引擎路径',
    '本地引擎附加参数',
    'contextMessages',
    'contextTokenBudget',
    '推理缓存',
    '小模型先答',
    '轻量模型id',
    '图像端点',
    '图像ApiKey',
    '图像模型',
    '图像尺寸',
    '视频协议',
    '视频端点',
    '视频ApiKey',
    '视频模型',
    '视频尺寸',
    '视频秒数',
    '视频等待分钟'
  ],
  数据: ['导出目录', '备份目录', '程序更新源', '开放爪.常规.桌面伙伴', '开放爪.常规.桌面伙伴缩放'],
  安全: [
    'selfModifyEnabled',
    'selfModifyRequireApproval',
    'selfModifyAutoRollback',
    'selfModifyMaxVersions',
    '工具权限',
    '开放爪.权限.屏幕捕获',
    '开放爪.权限.麦克风',
    '开放爪.权限.摄像头',
    '开放爪.权限.位置',
    '开放爪.沙盒.节点沙盒',
    '开放爪.沙盒.操作系统沙箱',
    '开放爪.沙盒.安全级别',
    '开放爪.沙盒.允许互联网',
    '开放爪.沙盒.剪贴板'
  ],
  运行环境: []
}

/** 按点号路径从默认设置里取值 */
function 取路径值(源: unknown, 路径: string): unknown {
  return 读设置路径(源, 路径)
}

/**
 * 逐行「恢复默认」的标题到配置路径映射。
 * 只在行标题与页面完全匹配时出现行尾 ↺；纯按钮行、只读观测行不列。
 * 一个标题对应多个键时用数组，例如「网络代理」同时含模式与地址。
 */
const 行默认键: Record<string, Record<string, string | string[]>> = {
  通用: {
    字体大小: '界面字号',
    显示传音: '开放爪.常规.显示通知',
    传音声音: '开放爪.常规.通知声音',
    锁屏运行: '锁屏运行',
    防止系统休眠: '防止系统休眠',
    开机自启: '开放爪.常规.自动启动',
    网络代理: ['网络代理模式', '网络代理']
  },
  快捷键: {
    启用全局热键: '开放爪.常规.全局热键',
    '呼出 / 隐藏主窗口': '快捷键.主窗口',
    语音输入: '快捷键.语音输入',
    打开设置: '快捷键.打开设置',
    快速提问: '快捷键.快速提问'
  },
  对话流: {
    生成中继续发消息: '开放爪.常规.多条消息跟进',
    自定义指令: 'systemPromptExtra',
    思考强度: '思考强度',
    温度: 'temperature',
    显示工具调用: '开放爪.常规.聊天显示工具调用',
    显示思考过程: '开放爪.常规.聊天显示思考',
    并发任务上限: '对话并发上限',
    排队上限: '对话排队上限',
    推理排队上限: '推理排队上限',
    自动折叠较早对话: '上下文折叠',
    折叠保留轮数: '上下文折叠保留轮数',
    'AI 划词工具栏': '开放爪.常规.AI划词工具栏',
    自动记忆: 'autoMemory',
    每轮注入记忆条数: 'memoryInjectLimit',
    知识库召回条数: '知识召回条数',
    自动朗读回复: '开放爪.语音.朗读响应',
    音色: '开放爪.语音.朗读音色',
    语速: '开放爪.语音.朗读语速',
    音量: '开放爪.语音.朗读音量'
  },
  记忆与进化: {
    启用进化: 'evolutionEnabled',
    定时心跳: 'heartbeatEnabled',
    心跳间隔: 'heartbeatIntervalMinutes',
    心跳复盘调用模型: 'heartbeatModelReview',
    技能自动进化: '技能进化自动',
    触发失败率: '技能进化失败率阈值',
    最小样本数: '技能进化最小样本',
    冷却天数: '技能进化冷却天'
  },
  智能体: {
    最大步数: 'maxAgentSteps',
    '单轮 Token 上限': '智能体最大Token',
    '单轮时间上限（分钟）': '智能体最大分钟',
    多智能体编排: '推理多智能体启用',
    搜索提供方: 'searchProvider',
    接口地址: 'searchEndpoint',
    '接口 Key': 'searchApiKey',
    搜索语言: 'searchLanguage',
    安全搜索: 'searchSafe',
    '搜索超时（秒）': 'searchTimeoutMs',
    每次返回条数: 'searchMaxResults',
    '抓取超时（秒）': 'fetchTimeoutMs',
    单页最大字数: 'fetchMaxChars',
    新会话默认权限: 'defaultPermission',
    工具操作询问级别: '操作询问级别',
    并行调用上限: '推理并发上限',
    '启用 MCP': ['推理MCP启用', '开放爪.权限.MCP服务器']
  },
  模型: {
    '每日 Token 上限': '每日token额度',
    '每月 Token 上限': '每月token额度',
    每日请求上限: '每日请求额度',
    提醒阈值: '额度提醒阈值',
    常驻保留: '本地常驻保留',
    启动时自动拉起本地引擎: '本地引擎自动启动',
    把工具定义发给本地引擎: '本地引擎工具调用',
    上下文长度: '本地上下文长度',
    批大小: '本地批大小',
    'GPU 层数': '本地GPU层数',
    'CPU 线程数': '本地线程数',
    'CPU 专家层': '本地引擎CPU专家层',
    并行槽位: '本地引擎并行槽',
    'KV 缓存类型': '本地引擎KV缓存',
    'Flash Attention': '本地FlashAttention',
    内存映射加载: '本地内存映射',
    按硬件自动调优: '推理自动调优',
    引擎路径: '本地引擎路径',
    附加启动参数: '本地引擎附加参数',
    上下文消息数: 'contextMessages',
    '上下文 Token 预算': 'contextTokenBudget',
    复用推理缓存: '推理缓存',
    短问句交给轻量模型: '小模型先答',
    轻量模型: '轻量模型id',
    图像端点: '图像端点',
    '图像接口 Key': '图像ApiKey',
    图像模型: '图像模型',
    图像默认尺寸: '图像尺寸',
    接口协议: '视频协议',
    视频端点: '视频端点',
    '视频接口 Key': '视频ApiKey',
    视频模型: '视频模型',
    视频默认尺寸: '视频尺寸',
    默认时长: '视频秒数',
    最长等待: '视频等待分钟'
  },
  数据: {
    默认导出目录: '导出目录',
    默认备份目录: '备份目录',
    更新源: '程序更新源',
    启用桌面伙伴: '开放爪.常规.桌面伙伴',
    悬浮窗缩放: '开放爪.常规.桌面伙伴缩放'
  },
  安全: {
    文件读取: '工具权限.文件读取',
    文件写入: '工具权限.文件写入',
    文件删除: '工具权限.文件删除',
    执行本机命令: '工具权限.执行命令',
    联网访问: '工具权限.联网访问',
    桌面控制: '工具权限.桌面控制',
    技能管理: '工具权限.技能管理',
    技能脚本: '工具权限.技能脚本',
    长期记忆: '工具权限.长期记忆',
    屏幕捕获: '开放爪.权限.屏幕捕获',
    麦克风: '开放爪.权限.麦克风',
    摄像头: '开放爪.权限.摄像头',
    位置: '开放爪.权限.位置',
    节点沙盒: '开放爪.沙盒.节点沙盒',
    操作系统沙箱: '开放爪.沙盒.操作系统沙箱',
    安全级别: '开放爪.沙盒.安全级别',
    允许互联网: '开放爪.沙盒.允许互联网',
    剪贴板: '开放爪.沙盒.剪贴板',
    允许自我改造: ['selfModifyEnabled', '工具权限.自我改造'],
    改源码前人工确认: 'selfModifyRequireApproval',
    校验失败自动回滚: 'selfModifyAutoRollback',
    保留改造版本数: 'selfModifyMaxVersions'
  },
  运行环境: {}
}

/* ------------------------------ 通用 ------------------------------ */

function 通用页(属性: 页面属性) {
  const 设 = 属性.设
  const [字号, 设字号] = useState(当前字号())
  const 常 = 设.开放爪.常规

  // 设置被外部改动（如「恢复本页」）时，让分段与真实配置保持一致
  useEffect(() => 设字号(设.界面字号 || '标准'), [设.界面字号])

  const 改常规 = (补丁: Partial<typeof 常>) =>
    属性.保存({ 开放爪: { ...设.开放爪, 常规: { ...常, ...补丁 } } })

  const 代理模式 = 设.网络代理模式 || (String(设.网络代理 || '').trim() ? '手动' : '直连')

  return (
    <>
      <卡 标题="界面" 说明="本机界面字号缩放，保存后即时生效。">
        <行
          标题="字体大小"
          说明="只影响本机界面缩放，不改变模型上下文。"
          控件={
            <分段
              值={字号}
              选项={[
                { 值: '小', 名: '小' },
                { 值: '标准', 名: '标准' },
                { 值: '大', 名: '大' }
              ]}
              改={(值) => {
                设字号(值)
                应用字号(值)
                void 属性.保存({ 界面字号: 值 as 应用设置['界面字号'] })
                属性.提示('成功', '字体大小已即时生效')
              }}
            />
          }
        />
      </卡>

      <卡 标题="传音" 说明="系统传音、提示音和提醒分类；与「阵法 → 传音」里的消息汇总同源。" 右={
        <button
          type="button"
          className="x-按钮 x-小钮"
          onClick={async () => {
            try {
              const 结果 = await 桥.系统.测试通知()
              属性.提示(结果.ok ? '成功' : '错误', 结果.message || (结果.ok ? '测试传音已发送' : '传音发送失败'))
            } catch (错误) {
              属性.提示('错误', 错误文本(错误))
            }
          }}
        >
          发送测试传音
        </button>
      }>
        <行
          标题="显示传音"
          说明="任务完成、失败与定时提醒会走系统传音。"
          控件={<开关钮 开={Boolean(常.显示通知)} 改={(值) => void 改常规({ 显示通知: 值 })} />}
        />
        <行
          标题="传音声音"
          说明="默认使用系统提示音；清脆、沉稳、柔和由神识播放；关闭后只保留横幅。"
          控件={
            <分段
              值={常.通知声音}
              选项={[
                { 值: '默认', 名: '默认' },
                { 值: '清脆', 名: '清脆' },
                { 值: '沉稳', 名: '沉稳' },
                { 值: '柔和', 名: '柔和' },
                { 值: '关闭', 名: '关闭' }
              ]}
              改={(值) => void 改常规({ 通知声音: 值 as 应用设置['开放爪']['常规']['通知声音'] })}
            />
          }
        />
      </卡>

      <卡 标题="后台运行" 说明="锁屏、休眠和开机启动；只影响本机运行方式，不改对话逻辑。">
        <行
          标题="锁屏运行"
          说明="锁屏后保持后台任务与定时调度运行。"
          控件={<开关钮 开={Boolean(设.锁屏运行)} 改={(值) => void 属性.保存({ 锁屏运行: 值 })} />}
        />
        <行
          标题="防止系统休眠"
          说明="运行时阻止显示器休眠，适合长任务与本地模型加载。"
          控件={<开关钮 开={Boolean(设.防止系统休眠)} 改={(值) => void 属性.保存({ 防止系统休眠: 值 })} />}
        />
        <行
          标题="开机自启"
          说明="登录 Windows 后自动拉起神识；由系统登录项管理。"
          控件={<开关钮 开={Boolean(常.自动启动)} 改={(值) => void 改常规({ 自动启动: 值 })} />}
        />
      </卡>

      <卡 标题="网络连接" 说明="代理立即应用；只有手动模式才显示地址输入。">
        <行
          标题="网络代理"
          说明="直连不走代理；跟随系统读取 Windows 的代理设置；手动填写代理地址后立即应用。"
          控件={
            <div className="x-列组">
              <分段
                值={代理模式}
                选项={[
                  { 值: '直连', 名: '直连' },
                  { 值: '跟随系统', 名: '跟随系统' },
                  { 值: '手动', 名: '手动' }
                ]}
                改={(值) => void 属性.保存({ 网络代理模式: 值 as 应用设置['网络代理模式'] })}
              />
              {代理模式 === '手动' ? (
                <文本设置
                  值={String(设.网络代理 || '')}
                  占位="http://127.0.0.1:7890"
                  宽={260}
                  保存={(值) => void 属性.保存({ 网络代理: 值.trim(), 网络代理模式: '手动' })}
                />
              ) : null}
            </div>
          }
        />
      </卡>

    </>
  )
}

/* ------------------------------ 外观 ------------------------------ */

function 外观页(属性: 页面属性 & { 系统深色: boolean }) {
  const 主题 = 属性.设.主题 === '动态' ? '跟随系统' : 属性.设.主题
  const 实际 = 实际主题(主题, 属性.系统深色)
  const [动效, 设动效] = useState<动效偏好>(当前动效偏好())
  const 动效说明: Record<动效偏好, string> = {
    跟随系统: '遵循 Windows 的减少动态设置；系统限制动效时关闭过渡。',
    始终开启: '保留界面过渡与微动效；低配设备仍会自动降级。',
    省电: '停止全部过渡与环境光，适合集显与远程桌面。'
  }
  const 选项: { 值: '浅色' | '深色' | '跟随系统'; 名: string; 说明: string }[] = [
    { 值: '浅色', 名: '浅色', 说明: '冷白画布、纯白卡片与钴蓝信号色。' },
    { 值: '深色', 名: '深色', 说明: '石墨黑画布、低对比边界与高对比文字。' },
    { 值: '跟随系统', 名: '跟随系统', 说明: '随 Windows 明暗自动切换，保持同一套版式。' }
  ]
  return (
    <>
      <卡 标题="主题与外观" 说明="两套主题共用同一套版式；跟随系统会随 Windows 明暗自动切换。">
        <div className="x-主题网格">
        {选项.map((项) => (
          <button
            key={项.值}
            type="button"
            className="x-主题卡"
            data-选={主题 === 项.值 ? '是' : '否'}
            onClick={async () => {
              await 属性.保存({ 主题: 项.值 })
              属性.提示('成功', `主题已切换为${项.名}`)
            }}
          >
            <span className={`x-主题预览 x-主题预览-${项.值}`}>
              <span className="x-预览光" aria-hidden="true" />
              <span className="x-预览侧">
                <span />
                <span />
                <span />
              </span>
              <span className="x-预览主">
                <span className="x-预览标题" />
                <span className="x-预览卡" />
                <span className="x-预览卡 x-预览卡-短" />
              </span>
            </span>
            <span className="x-主题名">{项.名}</span>
            <span className="x-主题说明">{项.说明}</span>
            {主题 === 项.值 ? <span className="x-主题选中">当前</span> : null}
          </button>
        ))}
      </div>
      <div className="x-设置注释">
        <span>当前实际显示：{实际}；跟随系统时随 Windows 明暗自动同步。</span>
      </div>
      </卡>
      <卡 标题="动态效果" 说明="选择界面过渡与环境光的强度；省电模式适合集显、远程桌面或长时间阅读。">
        <行
          标题="动画强度"
          说明={动效说明[动效]}
          控件={
            <分段
              值={动效}
              选项={[
                { 值: '跟随系统', 名: '跟随系统' },
                { 值: '始终开启', 名: '始终开启' },
                { 值: '省电', 名: '省电' }
              ]}
              改={(值) => {
                const 新值 = 值 as 动效偏好
                设动效(新值)
                应用动效偏好(新值)
                属性.提示('成功', `动态效果已切换为${新值}`)
              }}
            />
          }
        />
      </卡>
    </>
  )
}

/* ------------------------------ 快捷键 ------------------------------ */

function 快捷键页(属性: 页面属性) {
  const 常 = 属性.设.开放爪.常规
  const 快捷键 = 属性.设.快捷键
  const [注册态, 设注册态] = useState<{ 结果: 快捷键注册项[]; 说明: string } | null>(null)
  const [注册读取中, 设注册读取中] = useState(true)
  const [注册错误, 设注册错误] = useState('')
  const [录制中, 设录制中] = useState<keyof 快捷键设置 | ''>('')

  const 刷新注册态 = async () => {
    设注册错误('')
    try {
      设注册态(await 桥.快捷键.状态())
    } catch (错误) {
      设注册错误(错误文本(错误))
    } finally {
      设注册读取中(false)
    }
  }

  useEffect(() => {
    void 刷新注册态()
  }, [])

  // 页面级「恢复本页」也会改热键，保存后等主进程重注册结束再刷新状态
  useEffect(() => {
    const 刷新 = () => window.setTimeout(() => void 刷新注册态(), 500)
    window.addEventListener('神识:设置已保存', 刷新)
    return () => window.removeEventListener('神识:设置已保存', 刷新)
  }, [])

  const 改热键 = async (名称: keyof 快捷键设置, 键: string) => {
    await 属性.保存({ 快捷键: { ...快捷键, [名称]: 键 } })
    window.setTimeout(() => void 刷新注册态(), 500)
  }

  const 必填项: Array<{ 名称: keyof 快捷键设置; 标题: string; 说明: string }> = [
    { 名称: '主窗口', 标题: '呼出 / 隐藏主窗口', 说明: '主窗口隐藏时也能从系统级唤出。' },
    { 名称: '语音输入', 标题: '语音输入', 说明: '呼出主窗口并直接开始录音。' },
    { 名称: '打开设置', 标题: '打开设置', 说明: '从主窗口右侧打开设置抽屉。' },
    { 名称: '快速提问', 标题: '快速提问', 说明: '不打开主窗口，直接弹出轻量提问框；留空表示不注册。' }
  ]

  const 捕获 = (事件: React.KeyboardEvent<HTMLInputElement>, 名称: keyof 快捷键设置) => {
    事件.preventDefault()
    事件.stopPropagation()
    if (事件.key === 'Escape') {
      设录制中('')
      return
    }
    const 修饰: string[] = []
    if (事件.ctrlKey) 修饰.push('Ctrl')
    if (事件.altKey) 修饰.push('Alt')
    if (事件.shiftKey) 修饰.push('Shift')
    if (事件.metaKey) 修饰.push('Super')
    const 主键 = 键位名(事件.code)
    if (!主键) return
    if (!事件.ctrlKey && !事件.altKey && !事件.metaKey) {
      属性.提示('错误', '系统级快捷键至少需要 Ctrl、Alt 或 Win 键之一，避免占用普通打字键')
      return
    }
    const 加速键 = [...修饰, 主键].join('+')
    const 重复 = Object.entries(快捷键).find(([项, 值]) => 项 !== 名称 && String(值 || '').trim().toLowerCase() === 加速键.toLowerCase())
    if (重复) {
      属性.提示('错误', `快捷键与「${重复[0]}」重复，请换一个组合`)
      return
    }
    void 改热键(名称, 加速键)
    设录制中('')
  }

  return (
    <>
      <卡 标题="全局热键" 说明="关闭后所有系统级快捷键立即注销；窗口内 Enter / Shift+Enter 不受影响。">
        <行
          标题="启用全局热键"
          说明="由主进程注册，保存后立即生效；冲突会显示在下方状态里。"
          控件={
            <开关钮
              开={Boolean(常.全局热键)}
              改={(值) => void 属性.保存({ 开放爪: { ...属性.设.开放爪, 常规: { ...常, 全局热键: 值 } } })}
            />
          }
        />
        {必填项.map((项) => (
          <行
            key={项.名称}
            标题={项.标题}
            说明={项.说明}
            控件={
              <div className="x-热键编辑">
                <input
                  className="x-键帽 x-改键输入"
                  readOnly
                  value={String(快捷键[项.名称] || '')}
                  placeholder="点击后按组合键"
                  onFocus={() => 设录制中(项.名称)}
                  onBlur={() => 设录制中('')}
                  onKeyDown={(事件) => 捕获(事件, 项.名称)}
                />
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 改热键(项.名称, '')}>
                  清除
                </button>
              </div>
            }
          />
        ))}
        <行
          标题="恢复默认"
          说明="恢复 Ctrl+Alt+Space、Ctrl+Alt+Shift+V 与 Ctrl+Alt+;；快速提问仍留空。"
          控件={
            <button
              type="button"
              className="x-按钮 x-小钮"
              onClick={() =>
                void 属性.保存({
                  快捷键: {
                    主窗口: 'Ctrl+Alt+Space',
                    语音输入: 'Ctrl+Alt+Shift+V',
                    打开设置: 'Ctrl+Alt+;',
                    快速提问: ''
                  }
                }).then(() => window.setTimeout(() => void 刷新注册态(), 500))
              }
            >
              恢复默认
            </button>
          }
        />
      </卡>
      <卡 标题="注册状态" 说明={注册错误 ? '快捷键注册状态读取失败' : 注册态?.说明 || '保存后由主进程重新注册全部系统快捷键。'}>
        {注册读取中 ? (
          <载入占位 标题="正在读取快捷键注册状态…" 说明="正在读取全局热键的注册结果。" 紧凑 />
        ) : 注册错误 ? (
          <加载失败 标题="快捷键状态读取失败" 详情={注册错误} 重试={() => void 刷新注册态()} 紧凑 />
        ) : 注册态?.结果.length ? (
          注册态.结果.map((项) => (
            <div key={项.名称} className="x-快捷键行">
              <div>
                <span className="x-设置行标题">{必填项.find((行) => 行.名称 === 项.名称)?.标题 || 项.名称}</span>
                <span className="x-设置行说明">{项.成功 ? '已注册' : 项.错误}</span>
              </div>
              <kbd className="x-键帽">{项.键 || '未设置'}</kbd>
            </div>
          ))
        ) : (
          <div className="x-设置空">{录制中 ? `正在录制「${必填项.find((项) => 项.名称 === 录制中)?.标题 || 录制中}」…` : '全局热键关闭或尚未注册，点上方键帽修改。'}</div>
        )}
      </卡>
      <卡 标题="对话内快捷键" 说明="这些按键随所在页面生效，不注册到系统；全部与输入框焦点或对应容器绑定。">
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">发送消息</span>
            <span className="x-设置行说明">在对话输入框内发送当前消息。</span>
          </div>
          <kbd className="x-键帽">Enter</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">输入换行</span>
            <span className="x-设置行说明">不想发送时换行；Alt+Enter 与 Ctrl+J 等价。</span>
          </div>
          <kbd className="x-键帽">Shift + Enter</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">全局搜索</span>
            <span className="x-设置行说明">随时唤起搜索，可搜页面、设置、会话正文、文件与模型。</span>
          </div>
          <kbd className="x-键帽">Ctrl + K</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">调出上一条提问</span>
            <span className="x-设置行说明">光标在输入框首行时按上方向键，可回填历史提问。</span>
          </div>
          <kbd className="x-键帽">↑</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">追问加入队列</span>
            <span className="x-设置行说明">当前会话仍在生成且有草稿时，Tab 直接把追问排进队列。</span>
          </div>
          <kbd className="x-键帽">Tab</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">画布撤销 / 重做</span>
            <span className="x-设置行说明">画布打开期间生效，互不影响对话输入。</span>
          </div>
          <kbd className="x-键帽">Ctrl + Z / Ctrl + Shift + Z</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">保存编辑中的文件</span>
            <span className="x-设置行说明">编码页编辑器内保存当前文件，与工具栏保存按钮一致。</span>
          </div>
          <kbd className="x-键帽">Ctrl + S</kbd>
        </div>
      </卡>
    </>
  )
}

function 键位名(代码: string): string {
  if (/^Key[A-Z]$/.test(代码)) return 代码.slice(3)
  if (/^Digit[0-9]$/.test(代码)) return 代码.slice(5)
  if (/^F[1-9]|^F1[0-9]|^F2[0-9]$/.test(代码)) return 代码
  const 映射: Record<string, string> = {
    Space: 'Space',
    Semicolon: ';',
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backquote: '`',
    BracketLeft: '[',
    BracketRight: ']',
    Minus: '-',
    Equal: '=',
    Backslash: '\\',
    Quote: "'",
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    Insert: 'Insert',
    Delete: 'Delete',
    Tab: 'Tab'
  }
  return 映射[代码] || ''
}

/* ------------------------------ 记忆与进化 ------------------------------ */

function 记忆页(属性: 页面属性) {
  const 设 = 属性.设
  const [召回词, 设召回词] = useState('')
  const [召回果, 设召回果] = useState<记忆召回解释[] | null>(null)
  const [召回中, 设召回中] = useState(false)

  const 跑召回 = async () => {
    const 词 = 召回词.trim()
    if (!词) {
      属性.提示('错误', '先输入一句要测试的话')
      return
    }
    设召回中(true)
    try {
      设召回果(await 桥.记忆.解释召回(词))
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    } finally {
      设召回中(false)
    }
  }

  return (
    <>
      <卡 标题="长期记忆" 说明="召回解释测试只在这里；自动记忆开关与召回条数在「设置 → 对话流」，记忆内容的新增、检索和删除在「知识 → 记忆」。">
        <div className="x-知识召回">
          <div className="x-设置分节">召回解释测试</div>
          <div className="x-设置行说明">输入一句话，看看这一轮会召回哪些长期记忆、得分多少，以及命中的是哪些片段。</div>
          <div className="x-知识召回条">
            <input
              className="x-输入小 x-设置输入"
              value={召回词}
              placeholder="例如：我的写作偏好是什么"
              onChange={(事件) => 设召回词(事件.target.value)}
              onKeyDown={(事件) => {
                if (事件.key === 'Enter') void 跑召回()
              }}
            />
            <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={召回中} onClick={() => void 跑召回()}>
              {召回中 ? '召回中…' : '测试召回'}
            </button>
          </div>
          {召回果 === null ? null : 召回果.length === 0 ? (
            <div className="x-设置空">没有记忆被召回。换一句更贴近已保存记忆的话，或先开启自动记忆积累内容。</div>
          ) : (
            <div className="x-知识召回果">
              {召回果.map((项, 序) => (
                <div key={`${项.条目.id}_${序}`} className="x-知识召回项">
                  <div className="x-知识召回头">
                    <span className="x-知识召回名">{项.条目.content}</span>
                    <span className="x-知识召回分">得分 {Number(项.得分 || 0).toFixed(2)}</span>
                  </div>
                  <div className="x-知识召回文">
                    {项.理由}
                    {项.命中片段.length > 0 ? ` · 命中：${项.命中片段.join('、')}` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </卡>
      <卡 标题="进化与心跳">
        <行 标题="启用进化" 说明="允许神识按反馈迭代提示词、技能与配置。" 控件={<开关钮 开={Boolean(设.evolutionEnabled)} 改={(值) => void 属性.保存({ evolutionEnabled: 值 })} />} />
        <行 标题="定时心跳" 说明="周期性检查失败任务与待办，不主动打扰。" 控件={<开关钮 开={Boolean(设.heartbeatEnabled)} 改={(值) => void 属性.保存({ heartbeatEnabled: 值 })} />} />
        <行 标题="心跳间隔" 说明="10–120 分钟；间隔越短，后台唤醒越频繁。" 控件={<数字设置 值={Number(设.heartbeatIntervalMinutes)} 最小={10} 最大={120} 保存={(值) => void 属性.保存({ heartbeatIntervalMinutes: 值 })} />} />
        <行 标题="心跳复盘调用模型" 说明="默认关闭，避免持续产生费用。" 控件={<开关钮 开={Boolean(设.heartbeatModelReview)} 改={(值) => void 属性.保存({ heartbeatModelReview: 值 })} />} />
        <行 标题="技能自动进化" 说明="高失败率技能自动跑 best-of-N 优化。" 控件={<开关钮 开={Boolean(设.技能进化自动)} 改={(值) => void 属性.保存({ 技能进化自动: 值 })} />} />
        <行
          标题="触发失败率"
          说明="10–100%；技能失败率达到该比例才进入候选，越低越敏感。"
          控件={
            <数字设置
              值={Math.round(Number(设.技能进化失败率阈值 ?? 0.5) * 100)}
              最小={10}
              最大={100}
              步={5}
              保存={(值) => void 属性.保存({ 技能进化失败率阈值: 值 / 100 })}
            />
          }
        />
        <行
          标题="最小样本数"
          说明="至少跑过几次才判断失败率，避免偶发失败被放大。"
          控件={<数字设置 值={Number(设.技能进化最小样本)} 最小={1} 最大={50} 保存={(值) => void 属性.保存({ 技能进化最小样本: 值 })} />}
        />
        <行
          标题="冷却天数"
          说明="同一技能两次自动进化之间的最短间隔，防止反复改写。"
          控件={<数字设置 值={Number(设.技能进化冷却天)} 最小={1} 最大={90} 保存={(值) => void 属性.保存({ 技能进化冷却天: 值 })} />}
        />
        <行
          标题="恢复默认"
          说明="自动进化关闭、失败率 50%、最小样本 2 次、冷却 7 天。"
          控件={<button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.保存({
            技能进化自动: false,
            技能进化失败率阈值: 0.5,
            技能进化最小样本: 2,
            技能进化冷却天: 7
          })}>恢复默认</button>}
        />
      </卡>
    </>
  )
}

/* ------------------------------ 智能体 ------------------------------ */

interface MCP可视化项 {
  键: string
  原始: Record<string, unknown>
  名称: string
  传输: 'stdio' | 'http'
  命令: string
  参数: string
  地址: string
  启用: boolean
}

function 拆分参数(文本: string): string[] {
  const 结果: string[] = []
  const 匹配 = String(文本 || '').match(/"([^"]*)"|'([^']*)'|[^\s]+/g) ?? []
  for (const 段 of 匹配) {
    if ((段.startsWith('"') && 段.endsWith('"')) || (段.startsWith("'") && 段.endsWith("'"))) {
      结果.push(段.slice(1, -1))
    } else {
      结果.push(段)
    }
  }
  return 结果
}

function MCP日志时间文(时间: number): string {
  const 日期 = new Date(时间)
  if (Number.isNaN(日期.getTime())) return '—'
  const 两 = (数: number) => String(数).padStart(2, '0')
  return `${两(日期.getMonth() + 1)}-${两(日期.getDate())} ${两(日期.getHours())}:${两(日期.getMinutes())}:${两(日期.getSeconds())}`
}

function 解析MCP可视化(文本: string): { 项们: MCP可视化项[]; 错误: string } {  try {
    const 对象 = JSON.parse(文本 || '{}') as { servers?: unknown; mcpServers?: unknown }
    const 原始列表 = Array.isArray(对象.servers) ? 对象.servers : Array.isArray(对象.mcpServers) ? 对象.mcpServers : []
    const 项们 = 原始列表.map((原项, 序) => {
      const 记录 = 原项 && typeof 原项 === 'object' ? (原项 as Record<string, unknown>) : {}
      const 命令 = String(记录.command ?? 记录.命令 ?? '').trim()
      const 地址 = String(记录.url ?? 记录.地址 ?? '').trim()
      const 传输原始 = String(记录.transport ?? 记录.传输 ?? (地址 ? 'http' : 'stdio')).toLowerCase()
      const 传输: 'stdio' | 'http' = 传输原始 === 'http' ? 'http' : 'stdio'
      const 参数原始 = 记录.args ?? 记录.参数
      const 参数 = Array.isArray(参数原始) ? 参数原始.map(String).join(' ') : String(参数原始 ?? '')
      const 启用原始 = 记录.enabled ?? 记录.启用
      return {
        键: `mcp-${序}-${String(记录.name ?? 记录.名称 ?? 序)}`,
        原始: 记录,
        名称: String(记录.name ?? 记录.名称 ?? `mcp-${序 + 1}`).slice(0, 40),
        传输,
        命令,
        参数,
        地址,
        启用: 启用原始 === undefined ? true : Boolean(启用原始)
      }
    })
    return { 项们, 错误: '' }
  } catch {
    return { 项们: [], 错误: '当前配置不是合法 JSON，无法生成可视化列表；可在下方 JSON 里修正。' }
  }
}

function 生成MCP配置(项们: MCP可视化项[]): string {
  const servers = 项们.map((项) => {
    const 基础: Record<string, unknown> = { ...项.原始 }
    for (const 键 of ['名称', '命令', '参数', '地址', '传输', '启用', 'name', 'command', 'args', 'url', 'transport', 'enabled']) {
      delete 基础[键]
    }
    基础.name = 项.名称.trim() || '未命名服务器'
    基础.transport = 项.传输
    if (项.传输 === 'stdio') {
      基础.command = 项.命令.trim()
      基础.args = 拆分参数(项.参数)
    } else {
      基础.url = 项.地址.trim()
    }
    基础.enabled = 项.启用
    return 基础
  })
  return JSON.stringify({ servers }, null, 2)
}

function 智能体页(属性: 页面属性) {
  const 设 = 属性.设
  const [MCP提示, 设MCP提示] = useState('')
  const [MCP项们, 设MCP项们] = useState<MCP可视化项[]>([])
  const [MCP脏, 设MCP脏] = useState(false)
  const [MCP解析错误, 设MCP解析错误] = useState('')
  const [MCP保存中, 设MCP保存中] = useState(false)
  const [MCP日志, 设MCP日志] = useState<MCP连接日志项[]>([])
  const [日志载入, 设日志载入] = useState(false)
  const [测速中, 设测速中] = useState(false)
  const [测速, 设测速] = useState<{ 名: string; 文本: string } | null>(null)

  const 测速源 = async (名: string, 提供方: 应用设置['searchProvider']) => {
    if (测速中) return
    设测速中(true)
    设测速({ 名, 文本: '测速中…' })
    const 起 = performance.now()
    try {
      const 结果 = await 桥.设置.测试搜索({ searchProvider: 提供方 })
      const 耗 = Math.round(performance.now() - 起)
      设测速({ 名, 文本: 结果.ok ? `成功 · ${耗}ms` : `失败 · ${耗}ms · ${结果.message}` })
    } catch (错误) {
      设测速({ 名, 文本: `失败 · ${错误文本(错误)}` })
    } finally {
      设测速中(false)
    }
  }

  const 刷MCP日志 = async (静默 = false) => {
    if (!静默) 设日志载入(true)
    try {
      设MCP日志(await 桥.MCP.连接日志())
    } catch (错误) {
      if (!静默) 属性.提示('错误', 错误文本(错误))
    } finally {
      if (!静默) 设日志载入(false)
    }
  }

  useEffect(() => {
    void 刷MCP日志()
    return 桥.事件.MCP日志(() => void 刷MCP日志(true))
  }, [])

  useEffect(() => {
    const 结果 = 解析MCP可视化(String(设.推理MCP配置 || ''))
    设MCP项们(结果.项们)
    设MCP解析错误(结果.错误)
    设MCP脏(false)
  }, [设.推理MCP配置])

  const 改项 = (键: string, 补丁: Partial<MCP可视化项>) => {
    设MCP项们((旧) => 旧.map((项) => (项.键 === 键 ? { ...项, ...补丁 } : 项)))
    设MCP脏(true)
  }

  const 保存并测试 = async () => {
    const 无效 = MCP项们.find((项) => (项.传输 === 'stdio' ? !项.命令.trim() : !项.地址.trim()))
    if (无效) {
      属性.提示('错误', `${无效.名称 || '未命名服务器'} 缺少${无效.传输 === 'stdio' ? '启动命令' : '服务地址'}`)
      return
    }
    设MCP保存中(true)
    try {
      await 属性.保存({ 推理MCP配置: 生成MCP配置(MCP项们) })
      设MCP脏(false)
      const 结果 = await 桥.MCP.重载()
      设MCP提示(`已重载：${结果.已连接.filter((项) => 项.已连接).length} 个服务器，${结果.工具.length} 个工具${结果.最近错误 ? `；最近错误：${结果.最近错误}` : ''}`)
      属性.提示('成功', '服务器配置已保存并重载')
      void 刷MCP日志()
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    } finally {
      设MCP保存中(false)
    }
  }

  return (
    <>
      <卡 标题="运行预算">
        <行 标题="最大步数" 说明="单轮 Agent 循环最多调用多少次模型/工具。" 控件={<数字设置 值={Number(设.maxAgentSteps)} 最小={1} 最大={200} 保存={(值) => void 属性.保存({ maxAgentSteps: 值 })} />} />
        <行 标题="单轮 Token 上限" 说明="0 表示按上下文预算自动计算。" 控件={<数字设置 值={Number(设.智能体最大Token || 0)} 最小={0} 最大={1000000} 步={1000} 宽={130} 保存={(值) => void 属性.保存({ 智能体最大Token: 值 })} />} />
        <行 标题="单轮时间上限（分钟）" 说明="0 使用 30 分钟兜底。" 控件={<数字设置 值={Number(设.智能体最大分钟 || 0)} 最小={0} 最大={240} 保存={(值) => void 属性.保存({ 智能体最大分钟: 值 })} />} />
        <行 标题="多智能体编排" 说明="允许把复杂目标拆成多个步骤并行执行。" 控件={<开关钮 开={Boolean(设.推理多智能体启用)} 改={(值) => void 属性.保存({ 推理多智能体启用: 值 })} />} />
      </卡>
      <卡 标题="联网搜索" 说明="AI 调用联网工具时的搜索后端与抓取上限；沙盒内命令联网在「安全 → 沙盒」单独控制。">
        <行
          标题="搜索提供方"
          说明="必应网页与 DuckDuckGo 不需要 Key；其余需要填接口地址与 Key。"
          控件={
            <选择框
              值={String(设.searchProvider || 'bingweb')}
              选项={[
                { 值: 'off', 名: '关闭联网搜索' },
                { 值: 'bingweb', 名: '必应网页（免 Key）' },
                { 值: 'duckduckgo', 名: 'DuckDuckGo（免 Key）' },
                { 值: 'searxng', 名: 'SearXNG 自建' },
                { 值: 'bing', 名: '必应搜索 API' },
                { 值: 'ark', 名: '火山方舟联网' }
              ]}
              改={(值) => void 属性.保存({ searchProvider: 值 as 应用设置['searchProvider'] })}
            />
          }
        />
        <行
          标题="接口地址"
          说明="留空用提供方默认地址；SearXNG 填自建实例的 /search。"
          控件={<文本设置 值={String(设.searchEndpoint || '')} 占位="https://…" 宽={300} 保存={(值) => void 属性.保存({ searchEndpoint: 值.trim() })} />}
        />
        <行
          标题="接口 Key"
          说明="只保存在本机密钥仓库；免 Key 的提供方留空即可。"
          控件={<文本设置 值={String(设.searchApiKey || '')} 占位="留空则不发送鉴权" 宽={260} 保存={(值) => void 属性.保存({ searchApiKey: 值.trim() })} />}
        />
        <行
          标题="搜索语言"
          说明="例如 zh-CN、en-US；影响结果排序。"
          控件={<文本设置 值={String(设.searchLanguage || '')} 占位="zh-CN" 宽={120} 保存={(值) => void 属性.保存({ searchLanguage: 值.trim().slice(0, 20) })} />}
        />
        <行
          标题="安全搜索"
          说明="过滤成人内容；关闭后结果可能更杂。"
          控件={<开关钮 开={Boolean(设.searchSafe)} 改={(值) => void 属性.保存({ searchSafe: 值 })} />}
        />
        <行
          标题="搜索超时（秒）"
          说明="3–120 秒；超时会返回失败原因，不假装搜到结果。"
          控件={<数字设置 值={Math.round(Number(设.searchTimeoutMs) / 1000)} 最小={3} 最大={120} 宽={90} 保存={(值) => void 属性.保存({ searchTimeoutMs: 值 * 1000 })} />}
        />
        <行
          标题="每次返回条数"
          说明="1–10 条。"
          控件={<数字设置 值={Number(设.searchMaxResults)} 最小={1} 最大={10} 宽={90} 保存={(值) => void 属性.保存({ searchMaxResults: 值 })} />}
        />
        <行
          标题="抓取超时（秒）"
          说明="3–120 秒；单页打开失败只影响这一条。"
          控件={<数字设置 值={Math.round(Number(设.fetchTimeoutMs) / 1000)} 最小={3} 最大={120} 宽={90} 保存={(值) => void 属性.保存({ fetchTimeoutMs: 值 * 1000 })} />}
        />
        <行
          标题="单页最大字数"
          说明="2000–60000；越大越占上下文。"
          控件={<数字设置 值={Number(设.fetchMaxChars)} 最小={2000} 最大={60000} 步={1000} 宽={120} 保存={(值) => void 属性.保存({ fetchMaxChars: 值 })} />}
        />
        <行
          标题="搜索源测速"
          说明={测速 ? `${测速.名}：${测速.文本}` : '用「神识 联网测试」真实搜一次，比较各源在本机的耗时；首次结果会进 10 分钟缓存。'}
          控件={
            <>
              <button type="button" className="x-按钮 x-小钮" disabled={测速中} onClick={() => void 测速源('当前设置', 设.searchProvider)}>测当前</button>
              <button type="button" className="x-按钮 x-小钮" disabled={测速中} onClick={() => void 测速源('必应网页', 'bingweb')}>测必应</button>
              <button type="button" className="x-按钮 x-小钮" disabled={测速中} onClick={() => void 测速源('DuckDuckGo', 'duckduckgo')}>测 DuckDuckGo</button>
            </>
          }
        />
        <行
          标题="恢复默认"
          说明="提供方必应网页、语言 zh-CN、安全搜索开、搜索 25s / 抓取 30s、6 条、2 万字。"
          控件={<button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.保存({
            searchProvider: 'bingweb',
            searchEndpoint: '',
            searchApiKey: '',
            searchLanguage: 'zh-CN',
            searchSafe: true,
            searchTimeoutMs: 25000,
            searchMaxResults: 6,
            fetchTimeoutMs: 30000,
            fetchMaxChars: 20000
          })}>恢复默认</button>}
        />
      </卡>
      <卡 标题="权限与确认">
        <行
          标题="新会话默认权限"
          说明="标准可用日常工具；高权限可执行命令与桌面操作。"
          控件={
            <选择框
              值={String(设.defaultPermission)}
              选项={[
                { 值: '只读', 名: '只读' },
                { 值: '标准', 名: '标准' },
                { 值: '高权限', 名: '高权限' }
              ]}
              改={(值) => void 属性.保存({ defaultPermission: 值 as 应用设置['defaultPermission'] })}
            />
          }
        />
        <行
          标题="工具操作询问级别"
          说明="控制写入、删除、命令等操作的确认频率。"
          控件={
            <选择框
              值={String(设.操作询问级别)}
              选项={[
                { 值: '始终询问', 名: '始终询问' },
                { 值: '仅高风险', 名: '仅高风险' },
                { 值: '从不询问', 名: '从不询问' }
              ]}
              改={(值) => void 属性.保存({ 操作询问级别: 值 as 应用设置['操作询问级别'] })}
            />
          }
        />
        <行 标题="并行调用上限" 说明="同时运行的工具调用数量，过高会增加本机负载。" 控件={<数字设置 值={Number(设.推理并发上限)} 最小={1} 最大={16} 保存={(值) => void 属性.保存({ 推理并发上限: 值 })} />} />
      </卡>
      <卡 标题="MCP 主机" 说明="接入外部 MCP 服务器后，工具会出现在对话工具卡里。" 右={
        <button type="button" className="x-按钮 x-小钮" onClick={async () => {
          try {
            const 结果 = await 桥.MCP.重载()
            设MCP提示(`已重载：${结果.已连接.filter((项) => 项.已连接).length} 个服务器，${结果.工具.length} 个工具${结果.最近错误 ? `；最近错误：${结果.最近错误}` : ''}`)
            void 刷MCP日志()
          } catch (错误) {
            设MCP提示(错误文本(错误))
          }
        }}>
          重载 MCP
        </button>
      }>
        <行
          标题="启用 MCP"
          说明="关闭后不连接任何 MCP 服务器；此开关同时控制系统权限，不再单独配置。"
          控件={
            <开关钮
              开={Boolean(设.推理MCP启用 && 设.开放爪.权限.MCP服务器)}
              改={(值) => void 属性.保存({
                推理MCP启用: 值,
                开放爪: {
                  ...设.开放爪,
                  权限: { ...设.开放爪.权限, MCP服务器: 值 }
                }
              })}
            />
          }
        />
        <div className="x-设置块">
          <div className="x-设置块头">
            <span className="x-设置块标题">服务器（可视化）</span>
            <div className="x-设置卡按钮组">
              <button type="button" className="x-按钮 x-小钮" onClick={() => {
                设MCP项们((旧) => [
                  ...旧,
                  {
                    键: `mcp-new-${Date.now()}`,
                    原始: {},
                    名称: `mcp-${旧.length + 1}`,
                    传输: 'stdio',
                    命令: '',
                    参数: '',
                    地址: '',
                    启用: true
                  }
                ])
                设MCP脏(true)
              }}>添加服务器</button>
              <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={MCP保存中 || Boolean(MCP解析错误)} onClick={() => void 保存并测试()}>
                {MCP保存中 ? '保存中…' : '保存并测试'}
              </button>
            </div>
          </div>
          <div className="x-设置行说明">每个服务器可单独启停；stdio 填启动命令与参数，http 填服务地址。stdio 在受限令牌沙箱中运行，不再要求命令签名或完整安装授权；保存后会立即重载并显示连接结果。</div>
          {MCP解析错误 ? <div className="x-设置提示 x-设置错误">{MCP解析错误}</div> : null}
          {MCP项们.length === 0 ? (
            <div className="x-设置空">还没有 MCP 服务器。点“添加服务器”创建第一条，或直接在下方编辑 JSON。</div>
          ) : (
            <div className="x-MCP列表">
              {MCP项们.map((项) => (
                <div key={项.键} className="x-MCP卡">
                  <div className="x-MCP头">
                    <input
                      className="x-输入小 x-设置输入 x-MCP名"
                      value={项.名称}
                      placeholder="服务器名称"
                      onChange={(事件) => 改项(项.键, { 名称: 事件.target.value })}
                    />
                    <select
                      className="x-设置选择"
                      value={项.传输}
                      onChange={(事件) => 改项(项.键, { 传输: 事件.target.value === 'http' ? 'http' : 'stdio' })}
                    >
                      <option value="stdio">stdio</option>
                      <option value="http">http</option>
                    </select>
                    <开关钮 开={项.启用} 改={(值) => 改项(项.键, { 启用: 值 })} />
                    <button type="button" className="x-小钮" onClick={() => {
                      设MCP项们((旧) => 旧.filter((条) => 条.键 !== 项.键))
                      设MCP脏(true)
                    }}>删除</button>
                  </div>
                  {项.传输 === 'stdio' ? (
                    <div className="x-MCP字段">
                      <label className="x-MCP标签">
                        <span>启动命令</span>
                        <input
                          className="x-输入小 x-设置输入"
                          value={项.命令}
                          placeholder="例如 node 或 npx"
                          onChange={(事件) => 改项(项.键, { 命令: 事件.target.value })}
                        />
                      </label>
                      <label className="x-MCP标签">
                        <span>参数</span>
                        <input
                          className="x-输入小 x-设置输入"
                          value={项.参数}
                          placeholder="空格分隔；含空格的路径用双引号包住"
                          onChange={(事件) => 改项(项.键, { 参数: 事件.target.value })}
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="x-MCP字段">
                      <label className="x-MCP标签">
                        <span>服务地址</span>
                        <input
                          className="x-输入小 x-设置输入"
                          value={项.地址}
                          placeholder="例如 http://127.0.0.1:3000/mcp"
                          onChange={(事件) => 改项(项.键, { 地址: 事件.target.value })}
                        />
                      </label>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          {MCP脏 ? <div className="x-小字 x-设置提示">有未保存的修改，点“保存并测试”后生效。</div> : null}
        </div>
        <div className="x-设置块">
          <span className="x-设置块标题">服务器配置 JSON</span>
          <文本设置
            值={String(设.推理MCP配置 || '')}
            多行
            占位={'{\n  "servers": [\n    { "name": "示例", "command": "node", "args": ["server.js"] }\n  ]\n}'}
            保存={(值) => {
              try {
                JSON.parse(值 || '{}')
              } catch {
                属性.提示('错误', 'MCP 配置不是合法 JSON，未保存')
                return
              }
              void 属性.保存({ 推理MCP配置: 值 })
            }}
          />
          {MCP提示 ? <div className="x-小字 x-设置提示">{MCP提示}</div> : null}
        </div>
        <div className="x-设置块">
          <div className="x-设置块头">
            <span className="x-设置块标题">连接日志<span className="x-MCP日志实时">实时</span></span>
            <div className="x-设置卡按钮组">
              <button type="button" className="x-按钮 x-小钮" disabled={日志载入} onClick={() => void 刷MCP日志()}>
                {日志载入 ? '读取中…' : '刷新'}
              </button>
              <button
                type="button"
                className="x-小钮"
                disabled={MCP日志.length === 0}
                onClick={async () => {
                  try {
                    const 数 = await 桥.MCP.清空连接日志()
                    设MCP日志([])
                    属性.提示('成功', `已清空 ${数} 条 MCP 连接日志`)
                  } catch (错误) {
                    属性.提示('错误', 错误文本(错误))
                  }
                }}
              >
                清空
              </button>
            </div>
          </div>
          <div className="x-设置行说明">记录最近 200 条重载与工具调用结果，只记服务器、事件、状态和耗时，不记录工具参数。</div>
          {日志载入 && MCP日志.length === 0 ? (
            <div className="x-设置空">正在读取连接日志…</div>
          ) : MCP日志.length === 0 ? (
            <div className="x-设置空">还没有连接记录。点「重载 MCP」或让 Agent 调用一次 MCP 工具后会出现在这里。</div>
          ) : (
            <div className="x-MCP日志列表">
              {MCP日志.map((项, 序) => (
                <div key={`${项.时间}_${序}`} className="x-MCP日志行" data-级={项.级别}>
                  <span className="x-MCP日志标签">{项.级别}</span>
                  <div className="x-MCP日志文">
                    <span className="x-MCP日志题">
                      {项.服务器 || '全局'}
                      {项.传输 ? <span className="x-MCP日志传输">{项.传输}</span> : null}
                      <span className="x-MCP日志事件">{项.事件}</span>
                      {项.耗时ms > 0 ? <span className="x-MCP日志耗时">{项.耗时ms} ms</span> : null}
                    </span>
                    <span className="x-MCP日志详">{项.消息}</span>
                  </div>
                  <span className="x-MCP日志时">{MCP日志时间文(项.时间)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </卡>
    </>
  )
}

/* ------------------------------ 模型 ------------------------------ */

/** 推理服务：把后端与兼容接口的真实运行状态、启停入口放到模型页，避免进程卡住时无处处理 */
function 模型页(属性: 页面属性 & {
  概览: 模型库概览 | null
  模型读取中: boolean
  模型读取错误: string
  本地: 本地模型概览 | null
  本地读取中: boolean
  本地读取错误: string
  刷新模型: () => Promise<void>
  刷新本地: () => Promise<void>
  初始模型id: string
}) {
  const 设 = 属性.设
  const [弹窗开, 设弹窗开] = useState(false)
  const [编辑项, 设编辑项] = useState<模型库条目 | null>(null)
  const [导入中, 设导入中] = useState(false)
  const [登记中, 设登记中] = useState(false)
  const 概览 = 属性.概览
  useEffect(() => {
    if (!属性.初始模型id || !概览) return
    const 目标 = 概览.模型列表.find((项) => 项.id === 属性.初始模型id)
    if (目标) {
      设编辑项(目标)
      设弹窗开(true)
    }
  }, [属性.初始模型id, 概览?.模型列表.length])

  const 刷新全部 = async () => {
    await 属性.刷新模型()
    await 桥.设置窗口.广播变更()
  }

  const 导入本地 = async () => {
    if (导入中) return
    设导入中(true)
    try {
      const 选择 = await 桥.本地模型.选择文件()
      if (!选择) return
      const 结果 = await 桥.本地模型.添加路径({
        文件路径: 选择.文件路径,
        名称: 选择.名称,
        设为当前: false,
        移入仓库: false,
        启用: true
      })
      if (!结果.ok) throw new Error(结果.message)
      await 属性.刷新模型()
      await 属性.刷新本地()
      await 桥.设置窗口.广播变更()
      属性.提示('成功', `${结果.message}；可在列表里设为当前`)
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    } finally {
      设导入中(false)
    }
  }

  const 切换本地目录 = async () => {
    try {
      const 目录 = await 桥.系统.选择目录('选择本地模型根目录', 属性.本地?.根目录 || String(属性.设.本地模型目录 || ''))
      if (!目录) return
      await 属性.保存({ 本地模型目录: 目录 })
      await 桥.本地模型.扫描目录(目录)
      await 属性.刷新模型()
      await 属性.刷新本地()
      属性.提示('成功', '本地模型目录已切换并重新扫描')
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    }
  }

  const 登记全部 = async () => {
    const 待登记 = 属性.本地?.待登记 || []
    if (登记中 || 待登记.length === 0) return
    设登记中(true)
    let 成功 = 0
    const 失败: string[] = []
    for (const 文件 of 待登记) {
      try {
        const 结果 = await 桥.本地模型.添加路径({
          文件路径: 文件.主文件路径,
          名称: 文件.文件名.replace(/\.gguf$/i, ''),
          移入仓库: false,
          启用: true
        })
        if (结果.ok) 成功 += 1
        else 失败.push(`${文件.文件名}：${结果.message}`)
      } catch (错误) {
        失败.push(`${文件.文件名}：${错误文本(错误)}`)
      }
    }
    await 属性.刷新模型()
    await 属性.刷新本地()
    await 桥.设置窗口.广播变更()
    设登记中(false)
    属性.提示(失败.length ? '错误' : '成功', 失败.length ? `已登记 ${成功} 个，失败 ${失败.length} 个：${失败.slice(0, 2).join('；')}` : `已登记 ${成功} 个本地模型`)
  }

  return (
    <>
      <section className="x-设置卡 x-模型库无题卡">
        <div className="x-设置卡头">
          <div className="x-设置折叠文">
            <span className="x-设置卡题">模型库</span>
            <span className="x-设置卡说">供应商、凭据与本地模型都在这里；当前模型决定对话使用哪一个。</span>
          </div>
        </div>
        <div className="x-设置卡体">
        {!概览 ? (
          属性.模型读取中 ? (
            <载入占位 标题="正在读取模型库…" 说明="正在读取供应商、模型与当前选择。" 紧凑 />
          ) : 属性.模型读取错误 ? (
            <加载失败 标题="模型库读取失败" 详情={属性.模型读取错误} 重试={() => void 属性.刷新模型()} 紧凑 />
          ) : (
            <div className="x-设置空">模型库没有返回内容。</div>
          )
        ) : (
          <>
            {属性.模型读取错误 ? (
              <div className="x-设置读取提示" data-态="错">
                <span>刷新模型库失败：{属性.模型读取错误}</span>
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.刷新模型()}>重试</button>
              </div>
            ) : null}
            <供应商模型库
              概览={概览}
              导入中={导入中}
              本地={属性.本地}
              本地读取中={属性.本地读取中}
              本地读取错误={属性.本地读取错误}
              本地登记中={登记中}
              on导入本地={() => void 导入本地()}
              on切换本地目录={切换本地目录}
              on打开本地目录={() => void 桥.本地模型.打开根目录()}
              on全部登记={() => void 登记全部()}
              on刷新本地={() => void 属性.刷新本地()}
              on添加模型={() => { 设编辑项(null); 设弹窗开(true) }}
              on编辑模型={(项) => { 设编辑项(项); 设弹窗开(true) }}
              刷新={刷新全部}
              提示={属性.提示}
            />
          </>
        )}
        </div>
      </section>
      <推理服务卡 />
      <卡 标题="用量额度" 说明="只在本机统计与提醒，不会限速或中断请求；填 0 表示不设上限。">
        <行
          标题="每日 Token 上限"
          说明="按本机记录累加；到达提醒阈值后提示，不阻止继续使用。"
          控件={<数字设置 值={Number(设.每日token额度)} 最小={0} 最大={2_000_000_000} 步={1000} 宽={130} 保存={(值) => void 属性.保存({ 每日token额度: 值 })} />}
        />
        <行
          标题="每月 Token 上限"
          说明="自然月累计；0 表示不限。"
          控件={<数字设置 值={Number(设.每月token额度)} 最小={0} 最大={20_000_000_000} 步={10000} 宽={150} 保存={(值) => void 属性.保存({ 每月token额度: 值 })} />}
        />
        <行
          标题="每日请求上限"
          说明="按成功发起的请求数统计；0 表示不限。"
          控件={<数字设置 值={Number(设.每日请求额度)} 最小={0} 最大={1_000_000} 步={10} 宽={110} 保存={(值) => void 属性.保存({ 每日请求额度: 值 })} />}
        />
        <行
          标题="提醒阈值"
          说明="用到额度的百分之几时提醒，1–100。"
          控件={<数字设置 值={Number(设.额度提醒阈值)} 最小={1} 最大={100} 宽={90} 保存={(值) => void 属性.保存({ 额度提醒阈值: 值 })} />}
        />
        <行
          标题="恢复默认"
          说明="三项额度清零（不限），提醒阈值回到 80%。"
          控件={<button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.保存({
            每日token额度: 0,
            每月token额度: 0,
            每日请求额度: 0,
            额度提醒阈值: 80
          })}>恢复默认</button>}
        />
      </卡>
      <卡 标题="本地模型保活" 说明="只对本地模型生效；关闭常驻后空闲会释放显存，下一次提问需要重新加载。">
        <行
          标题="常驻保留"
          说明="空闲时不主动回收已加载的本地模型，首问不用再等加载。"
          控件={<开关钮 开={Boolean(设.本地常驻保留)} 改={(值) => void 属性.保存({ 本地常驻保留: 值 })} />}
        />
        <行
          标题="启动时自动拉起本地引擎"
          说明="只在本机最后一次使用的是本地模型时生效。"
          控件={<开关钮 开={Boolean(设.本地引擎自动启动)} 改={(值) => void 属性.保存({ 本地引擎自动启动: 值 })} />}
        />
        <行
          标题="把工具定义发给本地引擎"
          说明="部分 llama-server 编工具语法会长时间卡住；本地模型需要工具调用时才建议打开。"
          控件={<开关钮 开={Boolean(设.本地引擎工具调用)} 改={(值) => void 属性.保存({ 本地引擎工具调用: 值 })} />}
        />
      </卡>
      <卡 标题="本地引擎参数" 说明="只对内置 GGUF / llama.cpp 生效；「自动调优」开启时按硬件与模型规划，下面手填的值会作为上限参考。">
        <行
          标题="预设档位"
          说明="一键写入一组常用值，之后仍可逐项微调。"
          控件={
            <>
              <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.保存({
                本地上下文长度: 4096,
                本地批大小: 512,
                本地GPU层数: 0,
                本地引擎KV缓存: 'q8_0',
                本地引擎并行槽: 1,
                本地引擎CPU专家层: 0,
                本地FlashAttention: true
              })}>省显存</button>
              <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.保存({
                本地上下文长度: 8192,
                本地批大小: 1024,
                本地GPU层数: 99,
                本地引擎KV缓存: 'q8_0',
                本地引擎并行槽: 2,
                本地引擎CPU专家层: 0,
                本地FlashAttention: true
              })}>均衡</button>
              <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.保存({
                本地上下文长度: 16384,
                本地批大小: 2048,
                本地GPU层数: 99,
                本地引擎KV缓存: 'f16',
                本地引擎并行槽: 4,
                本地引擎CPU专家层: 0,
                本地FlashAttention: true
              })}>高性能</button>
              <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.保存({
                本地上下文长度: 16384,
                本地批大小: 128,
                本地GPU层数: 0,
                本地线程数: 0,
                本地引擎CPU专家层: 0,
                本地引擎KV缓存: 'f16',
                本地引擎并行槽: 1,
                本地FlashAttention: false,
                本地内存映射: true,
                推理自动调优: true
              })}>恢复默认</button>
            </>
          }
        />
        <行 标题="上下文长度" 说明="2048–131072；越长越占 KV 缓存，显存小别超过 8192。" 控件={<数字设置 值={Number(设.本地上下文长度)} 最小={2048} 最大={131072} 步={1024} 宽={130} 保存={(值) => void 属性.保存({ 本地上下文长度: 值 })} />} />
        <行 标题="批大小" 说明="128–4096；越大吞吐越高，越吃内存。" 控件={<数字设置 值={Number(设.本地批大小)} 最小={128} 最大={4096} 步={128} 宽={110} 保存={(值) => void 属性.保存({ 本地批大小: 值 })} />} />
        <行 标题="GPU 层数" 说明="0 表示纯 CPU，99 表示尽量全部卸载到显卡。" 控件={<数字设置 值={Number(设.本地GPU层数)} 最小={0} 最大={99} 宽={90} 保存={(值) => void 属性.保存({ 本地GPU层数: 值 })} />} />
        <行 标题="CPU 线程数" 说明="0 表示由运行时自动选择。" 控件={<数字设置 值={Number(设.本地线程数)} 最小={0} 最大={64} 宽={90} 保存={(值) => void 属性.保存({ 本地线程数: 值 })} />} />
        <行 标题="CPU 专家层" 说明="MoE 模型把多少专家层留给 CPU（--n-cpu-moe），显存小可调高。" 控件={<数字设置 值={Number(设.本地引擎CPU专家层)} 最小={0} 最大={60} 宽={90} 保存={(值) => void 属性.保存({ 本地引擎CPU专家层: 值 })} />} />
        <行 标题="并行槽位" 说明="1–8 个并发请求；1 最省内存。" 控件={<数字设置 值={Number(设.本地引擎并行槽)} 最小={1} 最大={8} 宽={90} 保存={(值) => void 属性.保存({ 本地引擎并行槽: 值 })} />} />
        <行
          标题="KV 缓存类型"
          说明="q8_0 约省一半缓存内存，f16 精度最高。"
          控件={
            <select className="x-设置选择" value={String(设.本地引擎KV缓存 || 'f16')} onChange={(事件) => void 属性.保存({ 本地引擎KV缓存: 事件.target.value })}>
              <option value="f16">f16（默认）</option>
              <option value="q8_0">q8_0（省内存）</option>
              <option value="q4_0">q4_0（最省）</option>
            </select>
          }
        />
        <行 标题="Flash Attention" 说明="由运行时按后端能力决定；老显卡可关掉排查异常。" 控件={<开关钮 开={Boolean(设.本地FlashAttention)} 改={(值) => void 属性.保存({ 本地FlashAttention: 值 })} />} />
        <行 标题="内存映射加载" 说明="降低启动时的内存峰值；机械硬盘或网络盘可关掉。" 控件={<开关钮 开={Boolean(设.本地内存映射)} 改={(值) => void 属性.保存({ 本地内存映射: 值 })} />} />
        <行 标题="按硬件自动调优" 说明="按显存与模型大小规划上下文、GPU 层数与并行槽。" 控件={<开关钮 开={Boolean(设.推理自动调优)} 改={(值) => void 属性.保存({ 推理自动调优: 值 })} />} />
        <行 标题="引擎路径" 说明="llama-server 可执行文件；留空则到运行器目录自动查找。" 控件={<文本设置 值={String(设.本地引擎路径 || '')} 占位="留空自动查找 llama-server.exe" 宽={320} 保存={(值) => void 属性.保存({ 本地引擎路径: 值.trim() })} />} />
        <行 标题="附加启动参数" 说明="原样追加到命令行，例如 --no-mmap。" 控件={<文本设置 值={String(设.本地引擎附加参数 || '')} 占位="--no-mmap" 宽={320} 保存={(值) => void 属性.保存({ 本地引擎附加参数: 值.trim() })} />} />
      </卡>
      <卡 标题="上下文与路由" 说明="超出预算时把较早轮次压成要点，而不是整段丢掉。">
        <行 标题="上下文消息数" 说明="每次请求携带的最近消息条数。" 控件={<数字设置 值={Number(设.contextMessages)} 最小={2} 最大={100} 保存={(值) => void 属性.保存({ contextMessages: 值 })} />} />
        <行 标题="上下文 Token 预算" 说明="8000–128000；越大越贵，也越能记住长任务。" 控件={<数字设置 值={Number(设.contextTokenBudget)} 最小={8000} 最大={128000} 步={1000} 宽={130} 保存={(值) => void 属性.保存({ contextTokenBudget: 值 })} />} />
        <行 标题="复用推理缓存" 说明="复用折叠摘要与路由判定，减少重复本机计算。" 控件={<开关钮 开={Boolean(设.推理缓存)} 改={(值) => void 属性.保存({ 推理缓存: 值 })} />} />
        <行 标题="短问句交给轻量模型" 说明="无附件、无工具意图时优先走轻量模型。" 控件={<开关钮 开={Boolean(设.小模型先答)} 改={(值) => void 属性.保存({ 小模型先答: 值 })} />} />
        <行
          标题="轻量模型"
          说明={属性.概览 ? '短问句先交给它；不指定时上面的开关不会生效。' : '模型库读取中，稍后再选。'}
          控件={
            <select
              className="x-设置选择"
              value={String(设.轻量模型id || '')}
              disabled={!属性.概览}
              onChange={(事件) => void 属性.保存({ 轻量模型id: 事件.target.value })}
            >
              <option value="">跟随当前模型</option>
              {(属性.概览?.模型列表 || []).map((项) => (
                <option key={项.id} value={项.id}>{项.名称}{项.服务商 ? ` · ${项.服务商}` : ''}</option>
              ))}
            </select>
          }
        />
        <行 标题="项目规则" 说明="编码工作区或工作目录下的 AGENTS.md、神识规则.md、.神识/规则.md 会自动注入系统提示；修改后下一轮对话生效。" 控件={<span />} />
      </卡>
      <卡 标题="文生图" 说明="OpenAI 兼容的 /images/generations 端点；配置后对话里的文生图工具才可用。">
        <行
          标题="图像端点"
          说明="例如 https://ark.cn-beijing.volces.com/api/v3；留空则文生图不可用。"
          控件={<文本设置 值={String(设.图像端点 || '')} 占位="https://…/api/v3" 宽={300} 保存={(值) => void 属性.保存({ 图像端点: 值.trim() })} />}
        />
        <行
          标题="图像接口 Key"
          说明="只保存在本机；留空则不发送鉴权头。"
          控件={<文本设置 值={String(设.图像ApiKey || '')} 占位="Bearer Key" 宽={300} 保存={(值) => void 属性.保存({ 图像ApiKey: 值.trim() })} />}
        />
        <行
          标题="图像模型"
          说明="例如 doubao-seedream-4-0 或 dall-e-3。"
          控件={<文本设置 值={String(设.图像模型 || '')} 占位="模型名" 宽={240} 保存={(值) => void 属性.保存({ 图像模型: 值.trim() })} />}
        />
        <行
          标题="图像默认尺寸"
          说明="例如 1024x1024；留空由服务端决定。"
          控件={<文本设置 值={String(设.图像尺寸 || '')} 占位="1024x1024" 宽={180} 保存={(值) => void 属性.保存({ 图像尺寸: 值.trim() })} />}
        />
      </卡>
      <卡 标题="视频生成" 说明="支持 OpenAI /videos 与火山方舟 /contents/generations/tasks；配置后对话里的视频生成工具才可用。">
        <行
          标题="接口协议"
          说明="按所接入的服务选择；不同协议的任务创建与轮询地址不同。"
          控件={
            <选择框
              值={设.视频协议 === 'openai' ? 'openai' : 'ark'}
              选项={[
                { 值: 'ark', 名: '火山方舟 Seedance' },
                { 值: 'openai', 名: 'OpenAI Videos（Sora）' }
              ]}
              改={(值) => void 属性.保存({ 视频协议: 值 === 'openai' ? 'openai' : 'ark' })}
            />
          }
        />
        <行
          标题="视频端点"
          说明="例如 https://ark.cn-beijing.volces.com/api/v3；留空则视频生成不可用。"
          控件={<文本设置 值={String(设.视频端点 || '')} 占位="https://…/api/v3" 宽={300} 保存={(值) => void 属性.保存({ 视频端点: 值.trim() })} />}
        />
        <行
          标题="视频接口 Key"
          说明="只保存在本机；留空则不发送鉴权头。"
          控件={<文本设置 值={String(设.视频ApiKey || '')} 占位="Bearer Key" 宽={300} 保存={(值) => void 属性.保存({ 视频ApiKey: 值.trim() })} />}
        />
        <行
          标题="视频模型"
          说明="例如 doubao-seedance-1-0-pro-250528 或 sora-2。"
          控件={<文本设置 值={String(设.视频模型 || '')} 占位="模型名" 宽={260} 保存={(值) => void 属性.保存({ 视频模型: 值.trim() })} />}
        />
        <行
          标题="视频默认尺寸"
          说明="例如 1280x720；方舟协议会按比例换算成画幅。"
          控件={<文本设置 值={String(设.视频尺寸 || '')} 占位="1280x720" 宽={180} 保存={(值) => void 属性.保存({ 视频尺寸: 值.trim() })} />}
        />
        <行
          标题="默认时长"
          说明="1–30 秒；实际支持范围以服务商为准。"
          控件={<数字设置 值={Number(设.视频秒数)} 最小={1} 最大={30} 保存={(值) => void 属性.保存({ 视频秒数: 值 })} />}
        />
        <行
          标题="最长等待"
          说明="任务轮询上限；超时后返回任务号，不假装完成。"
          控件={<数字设置 值={Number(设.视频等待分钟)} 最小={1} 最大={60} 宽={100} 保存={(值) => void 属性.保存({ 视频等待分钟: 值 })} />}
        />
      </卡>
      <模型配置弹窗
        open={弹窗开}
        初始={编辑项}
        on关闭={() => { 设弹窗开(false); 设编辑项(null) }}
        on保存={async (新概览) => {
          设弹窗开(false)
          设编辑项(null)
          await 属性.刷新模型()
          await 桥.设置窗口.广播变更()
          属性.提示('成功', `模型已保存；当前：${新概览.当前模型?.名称 || '未选择'}`)
        }}
      />
    </>
  )
}

/* ------------------------------ 数据管理 ------------------------------ */

function 数据页(属性: 页面属性 & { 应用: 应用信息 | null; 数据根: 数据根信息 | null; 数据根读取错误: string; 刷新数据: () => Promise<void> }) {
  const [选中目录, 设选中目录] = useState('')
  const 目录项 = 属性.数据根?.分类.find((类) => 类.名称 === (选中目录 || 属性.数据根?.分类[0]?.名称))

  return (
    <>
      <卡 标题="数据目录" 说明={属性.数据根 ? `当前数据根：${属性.数据根.根目录}` : 属性.数据根读取错误 ? '数据目录读取失败' : '读取中…'} 右={
        <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.刷新数据()}>刷新</button>
      }>
        {属性.数据根 ? (
          <>
            <行
              标题="浏览分类目录"
              说明={目录项?.路径 || '选择一个分类查看路径'}
              控件={
                <>
                  <select
                    className="x-设置选择"
                    value={选中目录 || 属性.数据根.分类[0]?.名称 || ''}
                    onChange={(事件) => 设选中目录(事件.target.value)}
                  >
                    {属性.数据根.分类.map((类) => (
                      <option key={类.名称} value={类.名称}>{类.名称}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    disabled={!目录项}
                    onClick={() => 目录项 && void 桥.系统.打开路径(目录项.路径)}
                  >
                    打开所选
                  </button>
                </>
              }
            />
            <行
              标题="数据根目录"
              说明="切换后新数据写入新目录，旧目录原样保留。"
              控件={
                <>
                  <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.数据根 && void 桥.系统.打开路径(属性.数据根.根目录)}>打开</button>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 路径 = await 桥.系统.选择目录('选择新的数据目录', 属性.数据根?.根目录 || '')
                      if (!路径) return
                      const 结果 = await 桥.系统.切换数据目录(路径)
                      属性.提示(结果.ok ? '成功' : '错误', 结果.message)
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>更改</button>
                </>
              }
            />
            <行
              标题="默认导出目录"
              说明={属性.设.导出目录 || '未设置时使用系统文档目录'}
              控件={
                <>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 路径 = await 桥.系统.选择目录('选择默认导出目录', String(属性.设.导出目录 || ''))
                      if (!路径) return
                      await 属性.保存({ 导出目录: 路径 })
                      属性.提示('成功', '默认导出目录已更新')
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>选择</button>
                  {属性.设.导出目录 ? (
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.保存({ 导出目录: '' })}>恢复默认</button>
                  ) : null}
                </>
              }
            />
            <行
              标题="默认备份目录"
              说明={属性.设.备份目录 || '未设置时使用系统文档目录'}
              控件={
                <>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 路径 = await 桥.系统.选择目录('选择默认备份目录', String(属性.设.备份目录 || ''))
                      if (!路径) return
                      await 属性.保存({ 备份目录: 路径 })
                      属性.提示('成功', '默认备份目录已更新')
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>选择</button>
                  {属性.设.备份目录 ? (
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.保存({ 备份目录: '' })}>恢复默认</button>
                  ) : null}
                </>
              }
            />
            <行
              标题="配置备份"
              说明="复制为 JSON 便于换机；从剪贴板导入只覆盖它包含的项，其余保持不变。"
              控件={
                <>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 全部 = await 桥.设置.读取()
                      await 桥.系统.复制文本(JSON.stringify(全部, null, 2))
                      属性.提示('成功', '全部配置已复制到剪贴板')
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>复制全部配置</button>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 文本 = await 桥.系统.读取剪贴板文本()
                      const 对象: unknown = JSON.parse(文本)
                      if (!对象 || typeof 对象 !== 'object' || Array.isArray(对象)) throw new Error('剪贴板里不是配置对象')
                      const 当前 = await 桥.设置.读取()
                      const 来源 = 对象 as Record<string, unknown>
                      const 补丁: Record<string, unknown> = {}
                      for (const 键 of Object.keys(当前)) {
                        if (键 in 来源) 补丁[键] = 来源[键]
                      }
                      if (Object.keys(补丁).length === 0) throw new Error('没有可识别的配置项')
                      await 属性.保存(补丁 as Partial<typeof 当前>)
                      属性.提示('成功', `已导入 ${Object.keys(补丁).length} 项配置`)
                    } catch (错误) {
                      属性.提示('错误', `导入配置失败：${错误文本(错误)}`)
                    }
                  }}>从剪贴板导入</button>
                </>
              }
            />
            <行
              标题="备份与导出"
              说明="备份完整副本、导出 Markdown 会话、生成排查用诊断包。"
              控件={
                <>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 结果 = await 桥.数据.备份数据()
                      属性.提示(结果.ok ? '成功' : '错误', 结果.message)
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>立即备份</button>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 结果 = await 桥.数据.导出全部会话('md')
                      属性.提示(结果.ok ? '成功' : '错误', 结果.message)
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>导出会话</button>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 结果 = await 桥.数据.生成诊断包()
                      属性.提示(结果.ok ? '成功' : '错误', 结果.message)
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>生成诊断包</button>
                </>
              }
            />
          </>
        ) : 属性.数据根读取错误 ? (
          <加载失败 标题="数据目录读取失败" 详情={属性.数据根读取错误} 重试={() => void 属性.刷新数据()} 紧凑 />
        ) : (
          <载入占位 标题="正在读取数据目录…" 说明="正在读取分类与路径。" 紧凑 />
        )}
      </卡>

    </>
  )
}

/* ------------------------------ 应用管理 ------------------------------ */

function 应用页(属性: 页面属性 & { 应用: 应用信息 | null; 应用读取错误: string; 刷新应用: () => Promise<void> }) {
  const 设 = 属性.设
  const 常 = 设.开放爪.常规
  const [更新结果, 设更新结果] = useState('')
  const [更新中, 设更新中] = useState(false)
  const [待装版本, 设待装版本] = useState('')

  const 检查更新 = async () => {
    if (更新中) return
    设更新中(true)
    try {
      const 结果 = await 桥.系统.检查程序更新(String(设.程序更新源 || '').trim() || undefined)
      if (结果.hasUpdate) {
        设待装版本(结果.remoteVersion)
        设更新结果(结果.message || `发现新版本 ${结果.remoteVersion}，可直接安装`)
      } else {
        设待装版本('')
        设更新结果(结果.message || `已是最新版本（${结果.currentVersion}）`)
      }
    } catch (错误) {
      设待装版本('')
      设更新结果(`检查失败：${错误文本(错误)}`)
    } finally {
      设更新中(false)
    }
  }

  const 安装更新 = async () => {
    if (更新中) return
    设更新中(true)
    try {
      const 结果 = await 桥.系统.安装程序更新(String(设.程序更新源 || '').trim() || undefined)
      设更新结果(结果.message)
      if (结果.ok) 设待装版本('')
    } catch (错误) {
      设更新结果(`安装失败：${错误文本(错误)}`)
    } finally {
      设更新中(false)
    }
  }

  return (
    <>
      <卡 标题="程序信息" 说明={属性.应用 ? `${属性.应用.名称} ${属性.应用.版本} · ${属性.应用.运行时} · ${属性.应用.安装类型}` : 属性.应用读取错误 ? '程序信息读取失败' : '读取中…'}>
        {属性.应用 ? (
          <div className="x-应用信息网格">
            <div><span>版本</span><b>{属性.应用.版本}</b></div>
            <div><span>平台</span><b>{属性.应用.平台} / {属性.应用.体系结构}</b></div>
            <div><span>主机</span><b>{属性.应用.主机名}</b></div>
            <div><span>更新通道</span><b>{属性.应用.更新通道 || '未配置'}</b></div>
            <div><span>运行时长</span><b>{Math.floor(属性.应用.运行时长秒 / 60)} 分钟</b></div>
          </div>
        ) : 属性.应用读取错误 ? (
          <加载失败 标题="程序信息读取失败" 详情={属性.应用读取错误} 重试={() => void 属性.刷新应用()} 紧凑 />
        ) : (
          <载入占位 标题="正在读取程序信息…" 说明="正在读取版本、主机与运行时长。" 紧凑 />
        )}
      </卡>
      <卡 标题="程序更新" 说明="填写远端 latest.json 地址后检查；留空只显示本地版本，不回退到隐藏的内置源。">
        <行
          标题="更新源"
          说明="远端清单的完整地址，保存后立即用于检查与安装。"
          控件={
            <文本设置
              值={String(设.程序更新源 || '')}
              占位="https://example.com/xiaom/latest.json"
              宽={280}
              保存={(值) => void 属性.保存({ 程序更新源: 值.trim() })}
            />
          }
        />
        <行
          标题="检查与安装"
          说明={更新结果 || '尚未检查；发现新版本后可直接安装。'}
          控件={
            <>
              <button
                type="button"
                className="x-按钮 x-小钮"
                data-主="是"
                disabled={更新中}
                onClick={() => void (待装版本 ? 安装更新() : 检查更新())}
              >
                {更新中 ? '处理中…' : 待装版本 ? `安装 ${待装版本}` : '检查更新'}
              </button>
              {待装版本 && !更新中 ? (
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 检查更新()}>重新检查</button>
              ) : null}
            </>
          }
        />
      </卡>
      <卡 标题="桌面伙伴" 说明="在桌面显示悬浮的小助手；缩放范围 60–160。">
        <行
          标题="启用桌面伙伴"
          说明="关闭后悬浮窗立即隐藏。"
          控件={<开关钮 开={Boolean(常.桌面伙伴)} 改={(值) => void 属性.保存({ 开放爪: { ...设.开放爪, 常规: { ...常, 桌面伙伴: 值 } } })} />}
        />
        <行
          标题="悬浮窗缩放"
          说明="百分比，影响桌宠大小。"
          控件={<数字设置 值={Number(常.桌面伙伴缩放)} 最小={60} 最大={160} 保存={(值) => void 属性.保存({ 开放爪: { ...设.开放爪, 常规: { ...常, 桌面伙伴缩放: 值 } } })} />}
        />
      </卡>
    </>
  )
}

/* ------------------------------ 安全中心 ------------------------------ */

const 能力名: Record<Exclude<keyof 应用设置['工具权限'], '自我改造'>, string> = {
  文件读取: '文件读取',
  文件写入: '文件写入',
  文件删除: '文件删除',
  执行命令: '执行本机命令',
  联网访问: '联网访问',
  桌面控制: '桌面控制',
  技能管理: '技能管理',
  技能脚本: '技能脚本',
  长期记忆: '长期记忆'
}

/** 本地工具：把后端已具备的安装/卸载/启停/资料编辑能力接到设置页，避免权限里出现"看不懂的工具名" */
/** 权限自检：把「某个工具在当前设置下到底会不会跑」逐层摊开，回答“这个开关对什么起作用” */
function 权限自检卡(属性: { 项们: 工具权限项[]; 设: 应用设置 }) {
  const [工具, 设工具] = useState('')
  const [会话权限, 设会话权限] = useState<'只读' | '标准' | '高权限'>('标准')
  const [结果, 设结果] = useState<权限诊断结果 | null>(null)
  const [错误, 设错误] = useState('')
  const 工具键 = 属性.项们.map((项) => 项.名称).join('|')

  useEffect(() => {
    if (!工具) {
      const 首选 = 属性.项们.find((项) => 项.名称 === 'write_file') || 属性.项们[0]
      if (首选) 设工具(首选.名称)
      return
    }
    let 活 = true
    设错误('')
    void 桥.工具权限.诊断(工具, 会话权限)
      .then((值) => {
        if (活) 设结果(值)
      })
      .catch((原因) => {
        if (活) 设错误(错误文本(原因))
      })
    return () => {
      活 = false
    }
  }, [工具, 会话权限, 工具键, 属性.设.工具权限, 属性.设.工具授权, 属性.设.操作询问级别, 属性.设.开放爪])

  return (
    <卡
      标题="权限自检"
      说明="选一个工具和会话权限，按真实判定顺序看到它会「直接执行 / 先问你 / 被拒绝」，以及是哪一层拦下的。"
      可折叠
      默认可={false}
    >
      <div className="x-权限自检控件">
        <选择框
          值={工具}
          选项={属性.项们.length ? 属性.项们.map((项) => ({ 值: 项.名称, 名: `${项.名称}${项.能力 ? ` · ${项.能力}` : ''}` })) : [{ 值: '', 名: '正在读取工具清单…' }]}
          改={(值) => 设工具(值)}
        />
        <分段
          值={会话权限}
          选项={[
            { 值: '只读', 名: '只读' },
            { 值: '标准', 名: '标准' },
            { 值: '高权限', 名: '高权限' }
          ]}
          改={(值) => 设会话权限(值 as '只读' | '标准' | '高权限')}
        />
      </div>
      {错误 ? <div className="x-设置空">自检失败：{错误}</div> : null}
      {结果 ? (
        <>
          <div className="x-权限结论" data-态={结果.最终}>
            <b>{结果.最终}</b>
            <span>{结果.摘要}</span>
            <em>能力：{结果.能力}</em>
          </div>
          <div className="x-权限链">
            {结果.层们.map((层, 序) => (
              <div key={`${层.层}_${序}`} className="x-权限层" data-态={层.结果}>
                <span className="x-权限层序">{序 + 1}</span>
                <span className="x-权限层名">{层.层}</span>
                <span className="x-权限层态">{层.结果}</span>
                <span className="x-权限层注">{层.说明}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </卡>
  )
}

/** 五层判定压成一条横向状态带，替代原来五行大段说明，降低首屏噪音 */
function 权限链带(属性: { 设: 应用设置 }) {
  const 设 = 属性.设
  const 开数 = Object.keys(能力名).filter((键) => 设.工具权限[键 as keyof 应用设置['工具权限']]).length
  const 拒数 = Object.values(设.工具授权 || {}).filter((值) => 值 === '拒绝').length
  const 步 = [
    { 名: '会话权限', 值: 设.defaultPermission, 注: '新会话默认' },
    { 名: '能力开关', 值: `${开数}/${Object.keys(能力名).length} 开`, 注: '按类别放行' },
    { 名: '逐工具', 值: 拒数 ? `${拒数} 个拒绝` : '无拒绝', 注: '单工具覆盖' },
    { 名: '确认策略', 值: 设.操作询问级别, 注: `默认操作 ${设.开放爪.权限.默认操作}` },
    {
      名: '执行环境',
      值: `命令${设.开放爪.沙盒.允许互联网 ? '可联网' : '断网'}`,
      注: `仅约束命令 · ${设.开放爪.沙盒.安全级别}`
    }
  ]
  return (
    <div className="x-权限带" role="list" aria-label="权限作用链">
      {步.map((项, 序) => (
        <div key={项.名} className="x-权限带项" role="listitem">
          <span className="x-权限带序">{序 + 1}</span>
          <span className="x-权限带文">
            <span className="x-权限带名">{项.名}</span>
            <em>{项.注}</em>
          </span>
          <b>{项.值}</b>
        </div>
      ))}
    </div>
  )
}

/** 安全页内的分组标题：把九张同权重卡片收成四组 */
function 设置分组(属性: { 标题: string; 说明?: string; children: ReactNode }) {
  return (
    <section className="x-设置分组">
      <div className="x-设置分组题">
        <span>{属性.标题}</span>
        {属性.说明 ? <em>{属性.说明}</em> : null}
      </div>
      {属性.children}
    </section>
  )
}

function 安全页(属性: 页面属性 & { 权限项: 工具权限项[]; 权限读取中: boolean; 权限读取错误: string; 刷新权限: () => Promise<void> }) {
  const 设 = 属性.设
  const 权限 = 设.开放爪.权限
  const 沙盒 = 设.开放爪.沙盒
  const [工具词, 设工具词] = useState('')
  const 改权限 = (补丁: Partial<typeof 权限>) =>
    属性.保存({ 开放爪: { ...设.开放爪, 权限: { ...权限, ...补丁 } } })
  const 改沙盒 = (补丁: Partial<typeof 沙盒>) =>
    属性.保存({ 开放爪: { ...设.开放爪, 沙盒: { ...沙盒, ...补丁 } } })
  const 词条 = 工具词.trim().toLocaleLowerCase('zh')
  const 工具列 = 词条
    ? 属性.权限项.filter((项) =>
        `${项.名称} ${项.类别} ${项.能力 || ''} ${项.说明}`.toLocaleLowerCase('zh').includes(词条)
      )
    : 属性.权限项
  const 已拒 = 属性.权限项.filter((项) => 项.当前 === '拒绝').length
  const 已问 = 属性.权限项.filter((项) => 项.当前 === '询问').length
  return (
    <>
      <设置分组 标题="权限总览" 说明="一次工具调用依次经过五层，任何一层拦截都生效">
        <卡 标题="作用链" 说明="数字顺序就是判定顺序，展开下方「权限自检」可试算任意工具。" 可折叠 默认可={false}>
          <权限链带 设={设} />
        </卡>
        <权限自检卡 项们={属性.权限项} 设={设} />
      </设置分组>

      <设置分组 标题="能力授权" 说明="先按类别放行，再按单个工具微调">
        <卡 标题="工具能力" 说明="关闭后该类工具不会下发给模型，逐工具授权也无法绕过。" 可折叠 默认可={false}>
          <div className="x-能力网格">
            {Object.entries(能力名).map(([键, 名称]) => {
              const 受影响 = 属性.权限项.filter((项) => 项.能力 === 键).map((项) => 项.名称)
              const 开 = Boolean(设.工具权限[键 as keyof 应用设置['工具权限']])
              return (
                <div key={键} className="x-能力项" data-开={开 ? '是' : '否'}>
                  <div className="x-能力项头">
                    <strong>{名称}</strong>
                    <开关钮 开={开} 改={(值) => void 属性.保存({ 工具权限: { ...设.工具权限, [键]: 值 } })} />
                  </div>
                  <span className="x-能力项注" title={受影响.join('、')}>
                    {受影响.length ? `${受影响.length} 个工具 · ${受影响.slice(0, 3).join('、')}${受影响.length > 3 ? ' 等' : ''}` : '当前没有工具属于这一类'}
                  </span>
                </div>
              )
            })}
          </div>
        </卡>

        <卡
          标题="逐工具授权"
          说明="未单独设置时按能力默认值生效；修改后立即用于下一次工具调用。"
          可折叠
          默认可={false}
          右={
            <div className="x-授权头钮">
              <span className="x-小字">
                {属性.权限项.length} 个工具{已拒 ? ` · ${已拒} 拒绝` : ''}{已问 ? ` · ${已问} 询问` : ''}
              </span>
              <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.刷新权限()}>刷新</button>
            </div>
          }
        >
          <div className="x-授权搜">
            <input className="x-输入小" value={工具词} onChange={(事件) => 设工具词(事件.target.value)} placeholder="搜索工具名、类别或说明" />
          </div>
              {属性.权限项.length === 0 ? (
                属性.权限读取中 ? (
                  <载入占位 标题="正在读取工具清单…" 说明="正在读取逐工具授权状态。" 紧凑 />
                ) : 属性.权限读取错误 ? (
                  <加载失败 标题="工具清单读取失败" 详情={属性.权限读取错误} 重试={() => void 属性.刷新权限()} 紧凑 />
                ) : (
                  <div className="x-设置空">没有需要单独授权的工具。</div>
                )
              ) : (
                <>
                  {属性.权限读取错误 ? (
                    <div className="x-设置读取提示" data-态="错">
                      <span>刷新工具清单失败：{属性.权限读取错误}</span>
                      <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.刷新权限()}>重试</button>
                    </div>
                  ) : null}
                  <div className="x-授权列表 x-授权列表紧">
                    {工具列.map((项) => (
                      <div key={项.名称} className="x-授权行 x-授权行紧">
                        <span className="x-授权名" title={项.说明}>{项.名称}</span>
                        <span className="x-授权类">{项.能力 || 项.类别 || '通用'}</span>
                        <选择框
                          值={项.当前}
                          选项={[
                            { 值: '允许', 名: '允许' },
                            { 值: '询问', 名: '询问' },
                            { 值: '拒绝', 名: '拒绝' }
                          ]}
                          改={async (值) => {
                            try {
                              await 桥.工具权限.保存({ [项.名称]: 值 as 工具权限项['当前'] })
                              await 属性.刷新权限()
                              属性.提示('成功', `${项.名称} 已设为${值}`)
                            } catch (错误) {
                              属性.提示('错误', 错误文本(错误))
                            }
                          }}
                        />
                      </div>
                    ))}
                    {工具列.length === 0 ? <div className="x-设置空">没有匹配「{工具词}」的工具。</div> : null}
                  </div>
                </>
              )}
        </卡>
      </设置分组>

      <设置分组 标题="系统与沙盒" 说明="硬件权限、命令隔离与本机工具">
        <卡 标题="系统权限" 说明="决定界面与 AI 能否调用硬件；MCP 开关统一在「智能体 → MCP 主机」。" 可折叠 默认可={false}>
          <行 标题="屏幕捕获" 说明="允许读取屏幕画面；桌面控制工具还需在「工具能力」单独开启。" 控件={<开关钮 开={Boolean(权限.屏幕捕获)} 改={(值) => void 改权限({ 屏幕捕获: 值 })} />} />
          <行 标题="麦克风" 说明="语音输入与录音需要。" 控件={<开关钮 开={Boolean(权限.麦克风)} 改={(值) => void 改权限({ 麦克风: 值 })} />} />
          <行 标题="摄像头" 说明="拍照与视频输入需要。" 控件={<开关钮 开={Boolean(权限.摄像头)} 改={(值) => void 改权限({ 摄像头: 值 })} />} />
          <行 标题="位置" 说明="允许读取本机定位。" 控件={<开关钮 开={Boolean(权限.位置)} 改={(值) => void 改权限({ 位置: 值 })} />} />
        </卡>
        <卡 标题="沙盒策略" 说明="约束命令执行环境；与 AI 的联网搜索工具互不影响。" 可折叠 默认可={false}>
          <行 标题="节点沙盒" 说明="工具调用在受限环境中执行。" 控件={<开关钮 开={Boolean(沙盒.节点沙盒)} 改={(值) => void 改沙盒({ 节点沙盒: 值 })} />} />
          <行 标题="操作系统沙箱" 说明="使用系统级隔离运行高风险命令。" 控件={<开关钮 开={Boolean(沙盒.操作系统沙箱)} 改={(值) => void 改沙盒({ 操作系统沙箱: 值 })} />} />
          <行
            标题="安全级别"
            说明="严格会拦截更多命令，开放会放宽限制。"
            控件={
              <选择框
                值={沙盒.安全级别}
                选项={[
                  { 值: '严格', 名: '严格' },
                  { 值: '平衡', 名: '平衡' },
                  { 值: '开放', 名: '开放' }
                ]}
                改={(值) => void 改沙盒({ 安全级别: 值 as '严格' | '平衡' | '开放' })}
              />
            }
          />
          <行 标题="允许互联网" 说明="只约束沙盒内命令；AI 的联网工具由「工具能力 → 联网访问」单独控制。" 控件={<开关钮 开={Boolean(沙盒.允许互联网)} 改={(值) => void 改沙盒({ 允许互联网: 值 })} />} />
          <行
            标题="剪贴板"
            说明="禁止、只读或读写。"
            控件={
              <选择框
                值={沙盒.剪贴板}
                选项={[
                  { 值: '禁止', 名: '禁止' },
                  { 值: '只读', 名: '只读' },
                  { 值: '读写', 名: '读写' }
                ]}
                改={(值) => void 改沙盒({ 剪贴板: 值 as '禁止' | '只读' | '读写' })}
              />
            }
          />
        </卡>
        <本地工具卡 />
      </设置分组>

      <设置分组 标题="源码改造" 说明="唯一的源码改造入口，关闭后 AI 只能改工作目录">
        <卡 标题="自我改造" 说明="同时控制自我改造工具类别与后端快照能力。" 可折叠 默认可={false}>
          <行
            标题="允许自我改造"
            说明="关闭后 AI 只能改工作目录，不能改源码，自我改造工具也会一并停用。"
            控件={
              <开关钮
                开={Boolean(设.selfModifyEnabled && 设.工具权限.自我改造)}
                改={(值) =>
                  void 属性.保存({
                    selfModifyEnabled: 值,
                    工具权限: { ...设.工具权限, 自我改造: 值 }
                  })
                }
              />
            }
          />
          <行 标题="改源码前人工确认" 说明="建议保持开启。" 控件={<开关钮 开={Boolean(设.selfModifyRequireApproval)} 改={(值) => void 属性.保存({ selfModifyRequireApproval: 值 })} />} />
          <行 标题="校验失败自动回滚" 说明="避免留下不可启动的版本。" 控件={<开关钮 开={Boolean(设.selfModifyAutoRollback)} 改={(值) => void 属性.保存({ selfModifyAutoRollback: 值 })} />} />
          <行 标题="保留改造版本数" 说明="1–50。" 控件={<数字设置 值={Number(设.selfModifyMaxVersions)} 最小={1} 最大={50} 保存={(值) => void 属性.保存({ selfModifyMaxVersions: 值 })} />} />
        </卡>
        <自改造卡 />
      </设置分组>
    </>
  )
}



/* ------------------------------ 运行环境 ------------------------------ */

function 环境态(属性: { 态: '在线' | '离线' | '警告'; 文本: string }) {
  return (
    <span className="x-环境态" data-态={属性.态}>
      <i aria-hidden="true" />
      {属性.文本}
    </span>
  )
}

function 文件大小(字节: number): string {
  if (!Number.isFinite(字节) || 字节 <= 0) return '0 B'
  if (字节 < 1024) return `${字节} B`
  if (字节 < 1024 * 1024) return `${(字节 / 1024).toFixed(1)} KB`
  if (字节 < 1024 * 1024 * 1024) return `${(字节 / 1024 / 1024).toFixed(1)} MB`
  return `${(字节 / 1024 / 1024 / 1024).toFixed(2)} GB`
}

function 运行环境页(属性: 页面属性) {
  const 活 = useRef(true)
  const 刷新号 = useRef(0)
  const [启动, 设启动] = useState<启动状态 | null>(null)
  const [网关, 设网关] = useState<自有网关状态 | null>(null)
  const [语音, 设语音] = useState<语音转写状态 | null>(null)
  const [定时, 设定时] = useState<定时概览 | null>(null)
  const [沙箱, 设沙箱] = useState<沙箱可观测 | null>(null)
  const [刷新中, 设刷新中] = useState(false)
  const [动作中, 设动作中] = useState('')

  const 刷新 = async (静默 = false) => {
    const 序号 = ++刷新号.current
    if (!静默) 设刷新中(true)
    const [启动果, 网关果, 语音果, 定时果, 沙箱果] = await Promise.allSettled([
      桥.启动.状态(),
      桥.自有网关.状态(),
      桥.开放爪.语音转写状态(),
      桥.定时.概览(),
      桥.沙箱.状态()
    ])
    if (!活.current || 序号 !== 刷新号.current) return
    设启动(启动果.status === 'fulfilled' ? 启动果.value : null)
    设网关(网关果.status === 'fulfilled' ? 网关果.value : null)
    设语音(语音果.status === 'fulfilled' ? 语音果.value : null)
    设定时(定时果.status === 'fulfilled' ? 定时果.value : null)
    设沙箱(沙箱果.status === 'fulfilled' ? 沙箱果.value : null)
    设刷新中(false)
  }

  useEffect(() => {
    活.current = true
    void 刷新()
    return () => {
      活.current = false
    }
  }, [])

  const 执行 = async (名: string, 动作: () => Promise<string>, 失败前缀: string) => {
    if (动作中) return
    设动作中(名)
    try {
      const 成功文 = await 动作()
      if (!活.current) return
      属性.提示('成功', 成功文)
      await 刷新(true)
    } catch (错误) {
      if (活.current) 属性.提示('错误', `${失败前缀}：${错误文本(错误)}`)
    } finally {
      if (活.current) 设动作中('')
    }
  }

  const 启动网关 = () => {
    const 是重启 = Boolean(网关?.运行中)
    return 执行(
      '网关启动',
      async () => {
        if (是重启) await 桥.自有网关.停止()
        const 值 = await 桥.自有网关.启动()
        设网关(值)
        if (值.运行中) return `${是重启 ? '网关已重启' : '网关已启动'} · ${值.地址}`
        return 值.错误 || '网关启动命令已发出'
      },
      是重启 ? '重启网关失败' : '启动网关失败'
    )
  }

  const 停止网关 = () =>
    执行(
      '网关停止',
      async () => {
        const 值 = await 桥.自有网关.停止()
        设网关(值)
        return '网关已手动停止，不会自动拉起'
      },
      '停止网关失败'
    )

  const 安装语音 = () =>
    执行(
      '语音安装',
      async () => {
        const 果 = await 桥.开放爪.安装语音转写()
        if (!果.ok) throw new Error(果.message || '安装失败')
        return 果.message || '语音转写组件已安装'
      },
      '安装语音组件失败'
    )

  const 启动常驻 = () =>
    执行(
      '常驻启动',
      async () => {
        const 果 = await 桥.定时.启动常驻()
        if (!果.ok) throw new Error(果.message || '启动失败')
        return 果.message || '常驻执行器已启动'
      },
      '启动常驻执行器失败'
    )

  const 停止常驻 = () =>
    执行(
      '常驻停止',
      async () => {
        const 果 = await 桥.定时.停止常驻()
        if (!果.ok) throw new Error(果.message || '停止失败')
        return 果.message || '常驻执行器已停止'
      },
      '停止常驻执行器失败'
    )

  const 语音就绪 = Boolean(语音?.二进制已就绪 && 语音?.模型已就绪)
  const 网关态: '在线' | '离线' | '警告' = 网关?.运行中 ? '在线' : 网关?.启动中 ? '警告' : '离线'
  const 启动态: '在线' | '离线' | '警告' = 启动?.阶段 === '就绪' ? '在线' : 启动?.阶段 === '部分失败' ? '警告' : '离线'
  const 最近操作 = 沙箱?.最近操作 || []
  const 常驻运行 = Boolean(定时?.后台执行器?.运行中)

  return (
    <div className="x-环境页">
      <卡
        标题="启动与自有网关"
        说明="主窗口先出现，模型同步与网关在后台推进；异常退出会退避重启，手动停止后不会偷偷拉起。"
        右={
          <button type="button" className="x-按钮 x-小钮" disabled={刷新中} onClick={() => void 刷新()}>
            {刷新中 ? '刷新中…' : '刷新'}
          </button>
        }
      >
        <行
          标题="启动阶段"
          说明={启动?.说明 || '正在读取启动进度'}
          控件={<环境态 态={启动态} 文本={启动?.阶段 || '未读取'} />}
        />
        <行
          标题="自有网关"
          说明={网关?.错误 || (网关?.运行中 ? `PID ${网关.进程ID} · ${网关.地址}` : '当前未运行；需要时可在本页启动')}
          控件={
            <div className="x-设置卡按钮组">
              <环境态 态={网关态} 文本={网关?.运行中 ? '运行中' : 网关?.启动中 ? '启动中' : '未运行'} />
              <button
                type="button"
                className="x-按钮 x-小钮"
                data-主="是"
                disabled={Boolean(动作中)}
                onClick={() => void 启动网关()}
              >
                {动作中 === '网关启动' ? '启动中…' : 网关?.运行中 ? '重启' : '启动'}
              </button>
              {网关?.运行中 || 网关?.启动中 ? (
                <button
                  type="button"
                  className="x-按钮 x-小钮"
                  data-危="是"
                  disabled={Boolean(动作中)}
                  onClick={() => void 停止网关()}
                >
                  {动作中 === '网关停止' ? '停止中…' : '停止'}
                </button>
              ) : null}
            </div>
          }
        />
        <行
          标题="自动重启"
          说明={网关?.最近退出 ? `最近退出：${网关.最近退出}` : '只针对异常退出；手动停止不会自动拉起'}
          控件={
            <环境态
              态={网关?.自动重启 ? '在线' : '离线'}
              文本={`${网关?.自动重启 ? '开启' : '关闭'} · 已排 ${网关?.重启次数 ?? 0} 次`}
            />
          }
        />
      </卡>

      <卡
        标题="语音转写"
        说明="对话输入框的语音输入只把 16k WAV 交给本机 whisper.cpp；安装或转写失败都在这里重试，不上传录音。"
        右={
          <button
            type="button"
            className="x-按钮 x-小钮"
            data-主={语音就绪 ? undefined : '是'}
            disabled={Boolean(动作中) || Boolean(语音?.安装中)}
            onClick={() => void 安装语音()}
          >
            {动作中 === '语音安装' ? '安装中…' : 语音就绪 ? '重装' : '安装 / 重试'}
          </button>
        }
      >
        <行
          标题="组件状态"
          说明={语音?.说明 || '检查 whisper-cli 与 ggml 模型是否已就绪'}
          控件={<环境态 态={语音就绪 ? '在线' : '警告'} 文本={语音 ? (语音就绪 ? '已就绪' : '未安装') : '读取中'} />}
        />
        <行
          标题="运行文件"
          说明="安装会从内置资源复制 whisper-cli，不联网下载可执行文件。"
          控件={<span className="x-设置行说明">{语音?.二进制已就绪 ? '已就绪' : '缺失'}</span>}
        />
        <行
          标题="转写模型"
          说明={语音?.模型路径 || '安装会按当前档位下载 ggml 模型'}
          控件={
            <span className="x-设置行说明">
              {语音?.模型已就绪 ? `${语音.模型档位} · ${文件大小(语音.模型字节)}` : '未就绪'}
            </span>
          }
        />
        {语音?.安装中 ? <行 标题="安装进度" 控件={<span className="x-设置行说明">{语音.进度}%</span>} /> : null}
      </卡>

      <卡 标题="定时与后台" 说明="这里只显示前台调度与常驻执行器的运行状态；新建、编辑和立即运行统一在主窗口「运行 → 定时」完成。">
        <行
          标题="前台调度"
          说明={定时?.调度?.最近错误 || (定时?.调度?.已启动 ? `已扫描 ${定时.调度.扫描次数} 次` : '前台调度尚未启动')}
          控件={<环境态 态={定时?.调度?.已启动 ? '在线' : '离线'} 文本={定时?.调度?.已启动 ? (定时.调度.运行中 ? '正在扫描' : '轮询中') : '未启动'} />}
        />
        <行
          标题="常驻执行器"
          说明={定时?.后台执行器?.说明 || '关闭应用后不会自动运行定时任务'}
          控件={
            <div className="x-设置卡按钮组">
              <环境态 态={常驻运行 ? '在线' : '离线'} 文本={常驻运行 ? '运行中' : '未运行'} />
              <button
                type="button"
                className="x-按钮 x-小钮"
                disabled={Boolean(动作中) || 常驻运行}
                onClick={() => void 启动常驻()}
              >
                {动作中 === '常驻启动' ? '启动中…' : '启动'}
              </button>
              <button
                type="button"
                className="x-按钮 x-小钮"
                disabled={Boolean(动作中) || !常驻运行}
                onClick={() => void 停止常驻()}
              >
                {动作中 === '常驻停止' ? '停止中…' : '停止'}
              </button>
            </div>
          }
        />
      </卡>

      <卡
        标题="命令沙箱"
        说明="只读本机启动器、运行时目录和最近命令；沙箱策略统一在「智能体 → 安全中心」修改。"
      >
        <行
          标题="隔离状态"
          说明={沙箱?.操作系统沙箱 ? '命令在操作系统隔离环境中执行' : '当前是直连模式；命令可能访问工作目录之外的路径'}
          控件={<环境态 态={沙箱?.操作系统沙箱 ? '在线' : '警告'} 文本={沙箱?.操作系统沙箱 ? '已开启' : '直连'} />}
        />
        <行
          标题="启动器"
          说明={沙箱?.启动器路径 || '尚未读取到启动器路径'}
          控件={<环境态 态={沙箱?.启动器已就绪 ? '在线' : '警告'} 文本={沙箱?.启动器已就绪 ? '已就绪' : '缺失'} />}
        />
        <行
          标题="最近命令"
          说明={
           沙箱?.最近运行
              ? `${沙箱.最近运行.命令} · 退出码 ${沙箱.最近运行.退出码 ?? '无'} · ${沙箱.最近运行.耗时毫秒} ms`
              : '还没有沙箱命令记录'
          }
          控件={<span className="x-设置行说明">{沙箱?.最近运行?.时间 ? new Date(沙箱.最近运行.时间).toLocaleString('zh-CN') : '—'}</span>}
        />
        {最近操作.slice(0, 3).map((项) => (
          <行
            key={项.id}
            标题={项.命令.length > 60 ? `${项.命令.slice(0, 60)}…` : 项.命令}
            说明={`${项.工作目录 || '未记录目录'} · ${项.耗时毫秒} ms ${项.超时 ? '· 已超时' : ''}`}
            控件={
              <环境态
                态={项.启动失败 || 项.超时 || (项.退出码 !== null && 项.退出码 !== 0) ? '警告' : '在线'}
                文本={项.启动失败 ? '启动失败' : 项.超时 ? '超时' : `退出 ${项.退出码 ?? '—'}`}
              />
            }
          />
        ))}
      </卡>
    </div>
  )
}

/* ------------------------------ 设置索引 ------------------------------ */

export const 设置索引: { 名: string; 页: 设置页; 关键词: string }[] = [
  { 名: '字体大小', 页: '通用', 关键词: '字号 缩放 字体' },
  { 名: '锁屏运行', 页: '通用', 关键词: '锁屏 锁定 后台' },
  { 名: '防止系统休眠', 页: '通用', 关键词: '休眠 睡眠 显示器' },
  { 名: '开机自启', 页: '通用', 关键词: '开机 登录 自启动' },
  { 名: '网络代理', 页: '通用', 关键词: '代理 proxy 网络' },
  { 名: '传音与提示音', 页: '通用', 关键词: '传音 通知 声音 提醒' },
  { 名: '主题外观', 页: '外观', 关键词: '主题 浅色 深色 跟随系统 皮肤' },
  { 名: '界面字号与动效', 页: '外观', 关键词: '字号 缩放 动效 动画' },
  { 名: '全局快捷键', 页: '快捷键', 关键词: '快捷键 热键 键盘 ctrl' },
  { 名: '生成中继续发消息', 页: '对话流', 关键词: '发送 跟进 引导 队列 多条消息 继续发' },
  { 名: '自定义指令', 页: '对话流', 关键词: '提示词 风格 指令 system prompt 自定义' },
  { 名: '思考强度', 页: '对话流', 关键词: '思考 推理 强度 低中高' },
  { 名: '温度', 页: '对话流', 关键词: 'temperature 发散 稳定 随机性' },
  { 名: '显示工具调用', 页: '对话流', 关键词: '工具调用 展开 工具结果' },
  { 名: '显示思考过程', 页: '对话流', 关键词: '思考过程 思考片段 推理过程' },
  { 名: '并发任务上限', 页: '对话流', 关键词: '并发 并发数 同时' },
  { 名: '排队上限', 页: '对话流', 关键词: '排队 队列 等待' },
  { 名: '推理排队上限', 页: '对话流', 关键词: '推理排队' },
  { 名: '自动折叠较早对话', 页: '对话流', 关键词: '折叠 上下文 摘要 较早' },
  { 名: '折叠保留轮数', 页: '对话流', 关键词: '保留轮数 折叠轮数' },
  { 名: 'AI 划词工具栏', 页: '对话流', 关键词: '划词 工具栏 选中文本 选中' },
  { 名: '自动记忆', 页: '对话流', 关键词: '记忆 自动记忆 长期记忆 偏好' },
  { 名: '每轮注入记忆条数', 页: '对话流', 关键词: '注入记忆 记忆条数 注入' },
  { 名: '知识库召回条数', 页: '对话流', 关键词: '召回 召回条数 知识库' },
  { 名: '自动朗读回复', 页: '对话流', 关键词: '朗读 语音 播报 自动朗读 朗读回复' },
  { 名: '音色', 页: '对话流', 关键词: '朗读音色 系统语音 语音' },
  { 名: '语速', 页: '对话流', 关键词: '朗读语速 快慢' },
  { 名: '音量', 页: '对话流', 关键词: '朗读音量 声音大小' },
  { 名: '记忆管理与清除', 页: '记忆与进化', 关键词: '记忆 清除 删除 召回' },
  { 名: '自动进化与心跳', 页: '记忆与进化', 关键词: '进化 心跳 复盘' },
  { 名: '智能体步数与预算', 页: '智能体', 关键词: '智能体 agent 步数 token 分钟' },
  { 名: 'MCP 主机', 页: '智能体', 关键词: 'mcp 服务器 工具' },
  { 名: '启动阶段与自有网关', 页: '运行环境', 关键词: '启动 网关 gateway 自启 自动重启' },
  { 名: '语音转写与 Whisper', 页: '运行环境', 关键词: '语音 whisper 安装 模型 录音' },
  { 名: '定时与常驻执行器', 页: '运行环境', 关键词: '定时 任务 常驻 后台 执行器 调度' },
  { 名: '命令沙箱状态', 页: '运行环境', 关键词: '沙箱 启动器 最近命令 隔离' },
  { 名: '模型库与供应商', 页: '模型', 关键词: '模型 api key 供应商 接口 模型列表 /models' },
  { 名: '文生图端点', 页: '模型', 关键词: '文生图 图像 绘图 seedream' },
  { 名: '上下文与折叠', 页: '模型', 关键词: '上下文 token 折叠 缓存' },
  { 名: '数据目录与备份', 页: '数据', 关键词: '数据 目录 备份 导出 诊断' },
  { 名: '程序版本与更新', 页: '数据', 关键词: '版本 更新 安装包' },
  { 名: '桌面伙伴', 页: '数据', 关键词: '桌宠 桌面伙伴 悬浮窗' },
  { 名: '工具权限与询问级别', 页: '安全', 关键词: '权限 确认 询问 授权' },
  { 名: '沙盒与安全策略', 页: '安全', 关键词: '沙盒 安全 剪贴板 网络 隔离' },
  { 名: '自我改造', 页: '安全', 关键词: '自我改造 源码 回滚 确认' }
]

/* ------------------------------ 窗口 ------------------------------ */

export function 设置窗口(属性: {
  初始页?: string
  初始模型id?: string
  on关闭?: () => void
}) {
  const 抽屉引用 = useRef<HTMLDivElement>(null)
  const 前焦点 = useRef<HTMLElement | null>(null)
  const 缓存页 = 解析设置页(读设置缓存('x-设置页', ''))
  const 初始页 = 解析设置页(属性.初始页) || 缓存页 || '通用'
  const [页, 设页] = useState<设置页>(初始页)
  const [设置值, 设设置值] = useState<应用设置 | null>(null)
  const [默认设置值, 设默认设置值] = useState<应用设置 | null>(null)
  const [设置读取中, 设设置读取中] = useState(true)
  const [设置读取错误, 设设置读取错误] = useState('')
  const [模型概览, 设模型概览] = useState<模型库概览 | null>(null)
  const [模型读取中, 设模型读取中] = useState(true)
  const [模型读取错误, 设模型读取错误] = useState('')
  const [本地概览, 设本地概览] = useState<本地模型概览 | null>(null)
  const [本地读取中, 设本地读取中] = useState(true)
  const [本地读取错误, 设本地读取错误] = useState('')
  const [权限项, 设权限项] = useState<工具权限项[]>([])
  const [权限读取中, 设权限读取中] = useState(true)
  const [权限读取错误, 设权限读取错误] = useState('')
  const [朗读状态, 设朗读状态] = useState<语音合成状态 | null>(null)
  const [应用信息值, 设应用信息值] = useState<应用信息 | null>(null)
  const [应用读取错误, 设应用读取错误] = useState('')
  const [数据根值, 设数据根值] = useState<数据根信息 | null>(null)
  const [数据根读取错误, 设数据根读取错误] = useState('')
  const [定位模型id, 设定位模型id] = useState(String(属性.初始模型id || ''))
  const [系统深色, 设系统深色] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
  const [提示, 设提示] = useState<{ 类型: '成功' | '错误'; 文本: string } | null>(null)

  const 刷新设置 = async () => {
    if (!设置值) 设设置读取中(true)
    try {
      const [最新, 默认] = await Promise.all([
        桥.设置.读取(),
        桥.设置.默认值().catch(() => null)
      ])
      设设置值(最新)
      if (默认) 设默认设置值(默认)
      设设置读取错误('')
    } catch (错误) {
      const 文本 = 错误文本(错误)
      if (设置值) 设提示({ 类型: '错误', 文本 })
      else 设设置读取错误(文本)
    } finally {
      设设置读取中(false)
    }
  }
  const 刷新模型 = async () => {
    if (!模型概览) 设模型读取中(true)
    设模型读取错误('')
    try {
      设模型概览(await 桥.模型库.概览())
    } catch (错误) {
      设模型读取错误(错误文本(错误))
    } finally {
      设模型读取中(false)
    }
  }
  const 刷新本地 = async () => {
    if (!本地概览) 设本地读取中(true)
    设本地读取错误('')
    try {
      设本地概览(await 桥.本地模型.概览())
    } catch (错误) {
      设本地读取错误(错误文本(错误))
    } finally {
      设本地读取中(false)
    }
  }
  const 刷新权限 = async () => {
    if (权限项.length === 0) 设权限读取中(true)
    设权限读取错误('')
    try {
      设权限项(await 桥.工具权限.清单())
    } catch (错误) {
      设权限读取错误(错误文本(错误))
    } finally {
      设权限读取中(false)
    }
  }
  const 刷新朗读 = async () => {
    try {
      设朗读状态(await 桥.开放爪.语音合成状态())
    } catch {
      // 系统语音不可用时只影响朗读卡片的状态文案
    }
  }
  const 刷新应用 = async () => {
    设应用读取错误('')
    try {
      设应用信息值(await 桥.系统.应用信息())
    } catch (错误) {
      设应用读取错误(错误文本(错误))
    }
  }
  const 刷新数据根 = async () => {
    设数据根读取错误('')
    try {
      设数据根值(await 桥.系统.数据根信息())
    } catch (错误) {
      设数据根读取错误(错误文本(错误))
    }
  }

  useEffect(() => {
    void 刷新设置()
    void 刷新模型()
    void 刷新本地()
    void 刷新权限()
    void 刷新应用()
    void 刷新数据根()
    void 刷新朗读()
    应用字号(当前字号())
  }, [])

  useEffect(() => {
    const 监听 = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!监听) return
    const 变化 = (事件: MediaQueryListEvent) => 设系统深色(事件.matches)
    监听.addEventListener('change', 变化)
    return () => 监听.removeEventListener('change', 变化)
  }, [])

  useEffect(() => {
    if (!设置值) return
    const 实际 = 实际主题(String(设置值.主题), 系统深色)
    document.documentElement.dataset.主题 = 实际
    document.documentElement.dataset.动态主题 = String(设置值.主题) === '动态' ? '是' : '否'
    document.documentElement.style.colorScheme = 实际 === '深色' ? 'dark' : 'light'
    void 桥.系统.设置标题栏主题(实际 === '深色').catch(() => {})
  }, [设置值?.主题, 系统深色])

  useEffect(() => {
    前焦点.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const 关闭 = () => 属性.on关闭?.()
    const 键盘 = (事件: KeyboardEvent) => {
      // 设置在确认框之上时（例如删除确认），Esc 与 Tab 归确认框，不能把设置窗一起关掉
      if (忽略全局键(事件)) return
      if (事件.key === 'Escape') {
        事件.preventDefault()
        事件.stopPropagation()
        关闭()
        return
      }
      if (事件.key !== 'Tab') return
      const 可焦点 = 抽屉引用.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
      if (!可焦点?.length) return
      const 首 = 可焦点[0]
      const 末 = 可焦点[可焦点.length - 1]
      if (事件.shiftKey && document.activeElement === 首) {
        事件.preventDefault()
        末.focus()
      } else if (!事件.shiftKey && document.activeElement === 末) {
        事件.preventDefault()
        首.focus()
      }
    }
    window.addEventListener('keydown', 键盘, true)
    return () => {
      window.removeEventListener('keydown', 键盘, true)
      // 点击遮罩时浏览器会在 click 之后把焦点落回 body，延后一帧再还给触发按钮
      window.requestAnimationFrame(() => {
        if (前焦点.current?.isConnected) 前焦点.current.focus()
      })
    }
  }, [])

  // 透明窗口用 CSS 圆角裁切；最大化时铺满屏幕，需要把圆角收回
  useEffect(() => {
    let 活跃 = true
    const 同步最大化 = () => {
      void 桥.系统.窗口控制.是否最大化()
        .then((最大化) => {
          if (!活跃) return
          document.documentElement.dataset.最大化 = 最大化 ? '是' : '否'
        })
        .catch(() => {})
    }
    同步最大化()
    window.addEventListener('resize', 同步最大化)
    return () => {
      活跃 = false
      window.removeEventListener('resize', 同步最大化)
    }
  }, [])

  useEffect(() => {
    if (!提示) return
    const 定时 = window.setTimeout(() => 设提示(null), 3200)
    return () => window.clearTimeout(定时)
  }, [提示])

  useEffect(() => {
    const 取消定位 = 桥.设置窗口.在定位((选项) => {
      const 目标 = 解析设置页(选项.页)
      if (目标) 设页(目标)
      if (选项.模型id) {
        // 同一个模型再次点「前往配置」也要重新打开弹窗：先清空再延迟写回
        设定位模型id('')
        window.setTimeout(() => 设定位模型id(String(选项.模型id || '')), 80)
      }
    })
    const 取消变更 = 桥.设置窗口.在变更(() => {
      void 刷新设置()
      void 刷新模型()
      void 刷新本地()
      void 刷新权限()
      applicationFocus()
    })
    return () => {
      取消定位()
      取消变更()
    }
  }, [])

  const applicationFocus = () => {
    // 跨窗口广播时扩展信息同步刷新；没有焦点变化也要拿最新值
    void 刷新应用()
    void 刷新数据根()
  }

  const 提示信息 = (类型: '成功' | '错误', 文本: string) => 设提示({ 类型, 文本 })

  const 保存 = async (补丁: Partial<应用设置>) => {
    try {
      const 新值 = await 桥.设置.保存(补丁)
      设设置值(新值)
      设提示({ 类型: '成功', 文本: '已保存并立即生效' })
      await 桥.设置窗口.广播变更()
      // 同窗口里的常驻组件（如对话头的额度胶囊）不必等轮询，立即重算
      window.dispatchEvent(new CustomEvent('神识:设置已保存'))
    } catch (错误) {
      设提示({ 类型: '错误', 文本: 错误文本(错误) })
    }
  }

  /** 只恢复当前页展示的项；默认值来自主进程默认设置，其他页与密钥仓库不动 */
  const 恢复本页 = async () => {
    const 路径们 = 页面默认键[页] || []
    if (!默认设置值) {
      设提示({ 类型: '错误', 文本: '默认值还没读到，稍后再试' })
      return
    }
    if (!路径们.length) {
      设提示({ 类型: '错误', 文本: '这一页没有可恢复的项' })
      return
    }
    const 确认恢复 = await 确认(
      `把「${页}」这一页的 ${路径们.length} 项恢复为默认？本页填写的 Key 会一并清空，其他页不受影响。`,
      { 危险: true, 确认文字: '恢复默认' }
    )
    if (!确认恢复) return
    const 补丁: Record<string, unknown> = {}
    for (const 路径 of 路径们) {
      const 默认项 = 取路径值(默认设置值, 路径)
      if (默认项 === undefined) continue
      写路径补丁(补丁, 设置值, 路径, 默认项)
    }
    await 保存(补丁 as Partial<应用设置>)
    // 界面字号同时记在 localStorage，恢复后要让缩放和分段立即跟上
    if (路径们.includes('界面字号')) 应用字号(String(默认设置值.界面字号 || '标准'))
  }

  /** 恢复单行；单值风险低，不再弹确认，保存成功沿用统一提示 */
  const 恢复单项 = (路径: string | string[]) => {
    if (!默认设置值 || !设置值) return
    const 路径们 = Array.isArray(路径) ? 路径 : [路径]
    const 补丁: Record<string, unknown> = {}
    let 有改动 = false
    for (const 项 of 路径们) {
      const 默认项 = 取路径值(默认设置值, 项)
      if (默认项 === undefined) continue
      写路径补丁(补丁, 设置值, 项, 默认项)
      有改动 = true
    }
    if (!有改动) return
    void 保存(补丁 as Partial<应用设置>)
    if (路径们.includes('界面字号')) 应用字号(String(默认设置值.界面字号 || '标准'))
  }

  const 跳页 = (名: string) => {
    const 目标 = 解析设置页(名)
    if (目标) 设页(目标)
  }

  useEffect(() => {
    写设置缓存('x-设置页', 页)
  }, [页])

  const 渲染页 = () => {
    if (!设置值) {
      if (设置读取中) return <载入占位 标题="正在读取设置…" 说明="正在读取本机配置，请稍候。" />
      if (设置读取错误) {
        return <加载失败 标题="设置读取失败" 详情={设置读取错误} 重试={() => void 刷新设置()} 重试中={设置读取中} />
      }
      return <载入占位 标题="正在读取设置…" 说明="正在读取本机配置，请稍候。" />
    }
    const 公共 = {
      设: 设置值,
      保存,
      提示: 提示信息
    }
    switch (页) {
      case '通用':
        return <通用页 {...公共} />
      case '外观':
        return <外观页 {...公共} 系统深色={系统深色} />
      case '快捷键':
        return <快捷键页 {...公共} />
      case '对话流':
        return <对话流设置 {...公共} 朗读状态={朗读状态} 刷新朗读={刷新朗读} />
      case '智能体':
        return <智能体页 {...公共} />
      case '记忆与进化':
        return <记忆页 {...公共} />
      case '安全':
        return <安全页 {...公共} 权限项={权限项} 权限读取中={权限读取中} 权限读取错误={权限读取错误} 刷新权限={刷新权限} />
      case '运行环境':
        return <运行环境页 {...公共} />
      case '模型':
        return <模型页 {...公共} 概览={模型概览} 模型读取中={模型读取中} 模型读取错误={模型读取错误} 本地={本地概览} 本地读取中={本地读取中} 本地读取错误={本地读取错误} 刷新模型={刷新模型} 刷新本地={刷新本地} 初始模型id={定位模型id} />
      case '数据':
        return (
          <>
            <数据页 {...公共} 应用={应用信息值} 数据根={数据根值} 数据根读取错误={数据根读取错误} 刷新数据={async () => { await 刷新数据根(); await 刷新应用() }} />
            <应用页 {...公共} 应用={应用信息值} 应用读取错误={应用读取错误} 刷新应用={刷新应用} />
          </>
        )
    }
  }

  return (
    <div
      className="x-设置抽屉遮罩"
      role="presentation"
      onMouseDown={(事件) => {
        if (事件.target === 事件.currentTarget) 属性.on关闭?.()
      }}
    >
      <section className="x-设置抽屉" role="dialog" aria-modal="true" aria-label="设置" ref={抽屉引用}>
        <div className="x-设置窗">
          <header className="x-设置窗头">
            <div className="x-设置窗牌">
              <span className="x-设置窗标">神识</span>
              <span className="x-设置窗题">设置</span>
            </div>
            <div className="x-设置窗钮组">
              <button
                type="button"
                className="x-设置恢复"
                disabled={!默认设置值 || !(页面默认键[页] || []).length}
                title="只恢复当前页的配置，其他页保持不变"
                onClick={() => void 恢复本页()}
              >
                恢复本页
              </button>
              <button type="button" className="x-窗口钮" aria-label="关闭设置" onClick={() => 属性.on关闭?.()}>✕</button>
            </div>
          </header>

      <div className="x-设置窗体">
        <aside className="x-设置侧">
          {组顺序.map((组) => (
            <div key={组} className="x-设置组">
              <span className="x-设置组名">{组}</span>
              {导航项们.filter((项) => 项.组 === 组).map((项) => (
                <button
                  key={项.id}
                  type="button"
                  className="x-设置导航项"
                  data-选={页 === 项.id ? '是' : '否'}
                  onClick={() => 跳页(项.id)}
                >
                  <span className="x-设置导航点" />
                  <span className="x-设置导航文案">
                    <b>{项.id}</b>
                    <small>{项.说明}</small>
                  </span>
                </button>
              ))}
            </div>
          ))}
        </aside>

        <main className="x-设置主">
          <div className="x-设置工具栏">
            <div className="x-设置位置">
              <b>{页}</b>
              <span>{导航项们.find((项) => 项.id === 页)?.说明 || ''}</span>
            </div>
          </div>
          <div className="x-设置主滚动">
            <逐项默认上下文.Provider
              value={{
                页,
                默认: 默认设置值,
                当前: 设置值,
                找路径: (标题) => 行默认键[页]?.[标题],
                恢复: 恢复单项
              }}
            >
              {渲染页()}
            </逐项默认上下文.Provider>
          </div>
        </main>
      </div>

      {提示 ? (
        <div className="x-设置提示条" data-类型={提示.类型}>
          {提示.文本}
        </div>
      ) : null}
        </div>
      </section>
    </div>
  )
}

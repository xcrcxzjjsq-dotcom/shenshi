import fs from 'node:fs'
import path from 'node:path'
import type { 应用设置, 本地模型保存输入, 模型库条目 } from '../../共享/类型'
import type { 推理计划, 推理后端名 } from '../../共享/推理'
import type {
  接入应用输入,
  接入应用结果,
  接入方案,
  接入方案输入,
  接入向导快照,
  接入环境,
  接入环境项,
  接入硬件摘要,
  接入本地候选,
  接入云端候选,
  接入最近配置
} from '../../共享/接入向导'
import { 读取设置, 保存设置 } from '../数据层/设置仓库'
import { 读取模型库, 保存模型配置, 设为当前模型, 读取模型私密, 测试模型配置 } from '../数据层/模型配置仓库'
import { 添加本地模型, 本地模型根目录, 预热本地模型 } from '../本地模型/管理器'
import { 内置后端包状态, 内置运行时可用 } from '../本地模型/后端探测'
import { 探测硬件 } from '../推理后端/硬件探测'
import { 读取模型档案, 估算参数量 } from '../推理后端/GGUF解析'
import { 计划转设置, 规划运行 } from '../推理后端/规划'

const GB = 1024 ** 3
const 快照缓存毫秒 = 20_000
const 云端缓存毫秒 = 60_000
let 快照缓存: { 时间: number; 快照: 接入向导快照 } | null = null
let 云端缓存: { 时间: number; 列表: 接入云端候选[] } | null = null
const 档案缓存 = new Map<string, { 大小: number; 修改时间: number; 档案: ReturnType<typeof 读取模型档案> }>()

function 存在文件(路径: string): boolean {
  try {
    return Boolean(路径) && fs.existsSync(路径) && fs.statSync(路径).isFile()
  } catch {
    return false
  }
}

function 存在目录(路径: string): boolean {
  try {
    return Boolean(路径) && fs.existsSync(路径) && fs.statSync(路径).isDirectory()
  } catch {
    return false
  }
}

function 读档案(文件: string): ReturnType<typeof 读取模型档案> {
  try {
    const 信息 = fs.statSync(文件)
    const 缓存 = 档案缓存.get(文件)
    if (缓存 && 缓存.大小 === 信息.size && 缓存.修改时间 === 信息.mtimeMs) return 缓存.档案
    const 档案 = 读取模型档案(文件)
    档案缓存.set(文件, { 大小: 信息.size, 修改时间: 信息.mtimeMs, 档案 })
    return 档案
  } catch {
    return 读取模型档案(文件)
  }
}

function 硬件摘要(硬件: Awaited<ReturnType<typeof 探测硬件>>): 接入硬件摘要 {
  return {
    CPU: 硬件.CPU型号,
    物理核心: 硬件.物理核心,
    逻辑核心: 硬件.逻辑核心,
    内存GB: 硬件.内存GB,
    可用内存GB: 硬件.可用内存GB,
    显卡: 硬件.显卡,
    显存GB: 硬件.显存合计GB,
    可用显存GB: 硬件.可用显存合计GB,
    CUDA: 硬件.生态.有CUDA,
    Vulkan: 硬件.生态.有Vulkan,
    llamaCpp构建: 硬件.生态.llamaCpp构建
  }
}

async function 生成环境(硬件: Awaited<ReturnType<typeof 探测硬件>>): Promise<接入环境> {
  const 包 = 内置后端包状态()
  const 内置就绪 = 内置运行时可用()
  const 检查: 接入环境项[] = [
    {
      键: '内置运行时',
      名称: '内置 GGUF 运行时',
      状态: 内置就绪 ? '就绪' : '缺少',
      详情: 内置就绪
        ? `随安装包内置：${[包.CPU ? 'CPU' : '', 包.Vulkan ? 'Vulkan' : ''].filter(Boolean).join(' / ')}`
        : '缺少 node-llama-cpp 原生后端',
      建议: 内置就绪 ? '导入 GGUF 即可直接加载，不需要外部运行工具' : '重新安装完整包'
    },
    {
      键: 'CUDA',
      名称: 'CUDA 后端',
      状态: '不适用',
      详情: '本版安装包只内置 CPU 与 Vulkan，不含 CUDA 后端',
      建议: 'NVIDIA 显卡走 Vulkan 或 CPU；不需要另装 CUDA 运行库'
    },
    {
      键: 'VULKAN',
      名称: 'Vulkan 后端',
      状态: 包.Vulkan ? '就绪' : 硬件.显卡.length > 0 ? '缺少' : '不适用',
      详情: 包.Vulkan ? '安装包已内置 Vulkan 预编译后端' : 硬件.显卡.length > 0 ? '有显卡，但安装包没有 Vulkan 后端' : '没有探测到显卡',
      建议: 包.Vulkan ? 'NVIDIA / AMD / Intel 显卡可通过 Vulkan 使用 GPU 加速' : '请重新安装完整版本'
    }
  ]

  return {
    就绪: 内置就绪,
    推荐后端: '内置GGUF',
    后端说明: 内置就绪 ? '所有本地 GGUF 统一走内置运行器，按 Vulkan → CPU 自动选择。' : '内置运行时不可用，请重新安装完整包。',
    检查,
    内置运行时: 内置就绪,
    llama可执行: '',
    CUDA可用: false,
    Vulkan可用: 包.Vulkan,
    编译工具: { cmake: false, nvcc: false, 编译器: false, git: false },
    源码目录: ''
  }
}

function 选后端(_硬件: 接入硬件摘要, _档案: ReturnType<typeof 读取模型档案>): 推理后端名 {
  return '内置GGUF'
}

function 推荐理由(计划: 推理计划, _后端: 推理后端名, 档案: ReturnType<typeof 读取模型档案>): string {
  const 全层 = 档案.层数 > 0 && 计划.参数.GPU层数 >= 档案.层数
  return 全层 ? '显存足够，内置运行时可直接全层 GPU 加载' : `内置运行器可加载，${计划.参数.GPU层数}/${档案.层数} 层走 GPU`
}

function 候选评分(计划: 推理计划, 后端: 推理后端名, 档案: ReturnType<typeof 读取模型档案>, 硬件: 接入硬件摘要, 已登记: boolean): number {
  let 分 = 0
  const 权重 = 档案.大小GB
  if (权重 > 0 && 权重 <= Math.max(0.1, 硬件.可用显存GB) * 0.75) 分 += 35
  else if (权重 > 0 && 权重 <= Math.max(0.1, 硬件.可用显存GB) * 0.95) 分 += 18
  else if (权重 > 0 && 权重 <= Math.max(0.1, 硬件.可用内存GB) * 0.65) 分 += 6
  if (计划.风险 === '安全') 分 += 35
  else if (计划.风险 === '紧张') 分 += 18
  else 分 -= 25
  if (档案.层数 > 0 && 计划.参数.GPU层数 >= 档案.层数) 分 += 20
  if (后端 === '内置GGUF' && 计划.风险 !== '溢出') 分 += 5
  分 += Math.min(10, 计划.参数.上下文长度 / 32768 * 10)
  if (已登记) 分 += 3
  return Math.round(分 * 10) / 10
}

function 本地候选条目(
  文件: string,
  名称: string,
  来源: string,
  已登记: boolean,
  模型库id: string,
  硬件: Awaited<ReturnType<typeof 探测硬件>>,
  硬件摘要值: 接入硬件摘要
): 接入本地候选 | null {
  if (!存在文件(文件) || !/\.gguf$/i.test(文件)) return null
  const 档案 = 读档案(文件)
  const 后端 = 选后端(硬件摘要值, 档案)
  const 预览设置: 应用设置 = {
    ...读取设置(),
    推理后端: 后端,
    当前本地模型路径: 文件
  }
  const 计划 = 规划运行(硬件, 档案, 预览设置, '自动')
  const 大小 = fs.statSync(文件).size
  const 分数 = 候选评分(计划, 后端, 档案, 硬件摘要值, 已登记)
  const 参数规模 = 档案.层数 > 0 ? `${估算参数量(档案)}B（估算）` : ''
  return {
    文件路径: 文件,
    名称,
    大小GB: Math.round((大小 / GB) * 100) / 100,
    量化: 档案.量化,
    架构: 档案.架构,
    参数规模,
    来源,
    已登记,
    模型库id,
    推荐: false,
    评分: 分数,
    推荐理由: 推荐理由(计划, 后端, 档案),
    预计后端: 后端,
    预计GPU层数: 计划.参数.GPU层数,
    预计上下文: 计划.参数.上下文长度,
    风险: 计划.风险
  }
}

function 收集本地(硬件: Awaited<ReturnType<typeof 探测硬件>>): 接入本地候选[] {
  const 硬件摘要值 = 硬件摘要(硬件)
  const 库 = 读取模型库()
  const 列表: 接入本地候选[] = []
  const 已见 = new Set<string>()
  const 加入 = (项: 接入本地候选 | null) => {
    if (!项) return
    const 键 = path.resolve(项.文件路径).toLowerCase()
    if (已见.has(键)) return
    已见.add(键)
    列表.push(项)
  }

  for (const 项 of 库.模型列表.filter((模型) => 模型.模型来源 === '本地' && 模型.本地文件)) {
    加入(本地候选条目(项.本地文件, 项.名称, '模型库', true, 项.id, 硬件, 硬件摘要值))
  }

  const 根 = 本地模型根目录()
  const 根候选 = fs.existsSync(根) ? 根 : ''
  void 根候选
  for (const 目录 of [根, 'D:\\AI模型']) {
    if (!存在目录(目录)) continue
    // 这里用同步遍历，避免向导打开时等一个长 Promise；只统计顶层与下一层
    const 遍历 = (当前: string, 深度: number) => {
      if (深度 > 3 || 列表.length > 30) return
      let 项列表: fs.Dirent[] = []
      try {
        项列表 = fs.readdirSync(当前, { withFileTypes: true })
      } catch {
        return
      }
      for (const 项 of 项列表) {
        if (项.name.startsWith('.')) continue
        const 完整 = path.join(当前, 项.name)
        if (项.isDirectory()) {
          遍历(完整, 深度 + 1)
          continue
        }
        if (!/\.gguf$/i.test(项.name) || /mmproj|projector|clip/i.test(项.name)) continue
        const 已登记 = 库.模型列表.find(
          (模型) => 模型.模型来源 === '本地' && path.resolve(模型.本地文件 || '').toLowerCase() === 完整.toLowerCase()
        )
        加入(本地候选条目(完整, path.basename(完整, path.extname(完整)), 目录 === 根 ? '模型仓库' : 'D:\\AI模型', Boolean(已登记), 已登记?.id || '', 硬件, 硬件摘要值))
      }
    }
    遍历(目录, 0)
  }

  列表.sort((a, b) => b.评分 - a.评分 || Number(b.已登记) - Number(a.已登记) || b.大小GB - a.大小GB)
  if (列表.length > 0) 列表[0].推荐 = true
  return 列表
}

interface 云端预设 {
  键: string
  名称: string
  服务商: string
  baseUrl: string
  环境变量: string
}

const 云端预设: 云端预设[] = [
  { 键: 'ark', 名称: '豆包 · 方舟', 服务商: '豆包 · 方舟', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', 环境变量: 'ARK_API_KEY' },
  { 键: 'openai', 名称: 'OpenAI', 服务商: 'OpenAI', baseUrl: 'https://api.openai.com/v1', 环境变量: 'OPENAI_API_KEY' },
  { 键: 'deepseek', 名称: 'DeepSeek', 服务商: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', 环境变量: 'DEEPSEEK_API_KEY' },
  { 键: 'dashscope', 名称: '通义千问', 服务商: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', 环境变量: 'DASHSCOPE_API_KEY' },
  { 键: 'zhipu', 名称: '智谱 GLM', 服务商: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', 环境变量: 'ZHIPUAI_API_KEY' },
  { 键: 'moonshot', 名称: '月之暗面 Kimi', 服务商: '月之暗面 Kimi', baseUrl: 'https://api.moonshot.cn/v1', 环境变量: 'MOONSHOT_API_KEY' },
  { 键: 'siliconflow', 名称: '硅基流动', 服务商: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', 环境变量: 'SILICONFLOW_API_KEY' }
]

async function 列云端模型(baseUrl: string, apiKey: string): Promise<string[]> {
  try {
    const 地址 = `${baseUrl.replace(/\/+$/, '')}/models`
    const 响应 = await fetch(地址, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
      signal: AbortSignal.timeout(3000)
    })
    if (!响应.ok) return []
    const 数据 = (await 响应.json()) as { data?: Array<{ id?: string }>; models?: Array<{ id?: string; name?: string }> }
    const 行 = 数据.data || 数据.models || []
    return 行.map((项) => String(项.id || '')).filter(Boolean).slice(0, 8)
  } catch {
    return []
  }
}

function 云端状态(条目: 模型库条目 | undefined): 接入云端候选['状态'] {
  if (!条目) return '未测试'
  if (条目.最后测试成功 === false) return '测试失败'
  return '已配置'
}

async function 收集云端(): Promise<接入云端候选[]> {
  if (云端缓存 && Date.now() - 云端缓存.时间 < 云端缓存毫秒) return 云端缓存.列表
  const 库 = 读取模型库()
  const 列表: 接入云端候选[] = 库.模型列表
    .filter((项) => 项.模型来源 === '云端')
    .map((项) => ({
      id: 项.id,
      名称: 项.名称,
      服务商: 项.服务商,
      baseUrl: 项.baseUrl,
      model: 项.model,
      来源: '已配置' as const,
      密钥来源: 项.apiKey掩码 && 项.apiKey掩码 !== '未设置' ? `已保存（${项.apiKey掩码}）` : '未设置',
      环境变量: '',
      状态: 云端状态(项),
      最后测试消息: 项.最后测试消息 || '',
      说明: 项.最后测试消息 || '已在模型库中，可直接测试连接并优化接口参数'
    }))

  const 环境任务 = 云端预设.map(async (预设) => {
    const 密钥 = String(process.env[预设.环境变量] || '').trim()
    if (!密钥) return
    const 模型 = await 列云端模型(预设.baseUrl, 密钥)
    if (模型.length === 0) {
      列表.push({
        id: `env-${预设.键}`,
        名称: `${预设.名称}（环境变量）`,
        服务商: 预设.服务商,
        baseUrl: 预设.baseUrl,
        model: '',
        来源: '环境变量',
        密钥来源: `环境变量 ${预设.环境变量}`,
        环境变量: 预设.环境变量,
        状态: '未测试',
        最后测试消息: '',
        说明: `发现 ${预设.环境变量}，但模型列表请求失败；可手动填写模型 ID`
      })
      return
    }
    for (const 项 of 模型) {
      列表.push({
        id: `env-${预设.键}-${项}`,
        名称: `${预设.名称} · ${项}`,
        服务商: 预设.服务商,
        baseUrl: 预设.baseUrl,
        model: 项,
        来源: '环境变量',
        密钥来源: `环境变量 ${预设.环境变量}`,
        环境变量: 预设.环境变量,
        状态: '未测试',
        最后测试消息: '',
        说明: `从 ${预设.baseUrl}/models 发现，Key 来自环境变量，不会写入模型库明文`
      })
    }
  })
  await Promise.allSettled(环境任务)

  const 去重 = new Map<string, 接入云端候选>()
  for (const 项 of 列表) {
    const 键 = `${项.baseUrl.replace(/\/+$/, '').toLowerCase()}|${项.model.toLowerCase()}`
    if (!去重.has(键)) 去重.set(键, 项)
  }
  云端缓存 = { 时间: Date.now(), 列表: [...去重.values()] }
  return 云端缓存.列表
}

function 读最近配置(): 接入最近配置 | null {
  try {
    const 文本 = String(读取设置().模型接入最近配置 || '').trim()
    if (!文本) return null
    const 对象 = JSON.parse(文本) as 接入最近配置
    if (!对象 || typeof 对象 !== 'object' || !对象.时间 || !对象.名称) return null
    return 对象
  } catch {
    return null
  }
}

/** 读取接入向导首页：硬件、环境、候选与最近一次落地结果 */
export async function 读取接入向导快照(强制 = false): Promise<接入向导快照> {
  if (!强制 && 快照缓存 && Date.now() - 快照缓存.时间 < 快照缓存毫秒) return 快照缓存.快照
  const 设置 = 读取设置()
  const 硬件 = await 探测硬件({})
  const 环境 = await 生成环境(硬件)
  const 本地候选 = 收集本地(硬件)
  const 云端候选 = await 收集云端()
  const 推荐云端 = 云端候选.find((项) => 项.id === 设置.当前模型配置id)
  const 当前库 = 读取模型库()
  const 快照: 接入向导快照 = {
    时间: Date.now(),
    硬件: 硬件摘要(硬件),
    环境,
    云端候选,
    本地候选,
    推荐本地路径: 本地候选[0]?.文件路径 || '',
    推荐云端id: 推荐云端?.id || 云端候选.find((项) => 项.model)?.id || '',
    最近配置: 读最近配置(),
    当前: {
      模型名称: 当前库.当前模型?.名称 || 设置.model || '',
      运行器: 设置.当前模型运行器,
      运行模式: 设置.运行模式,
      本地路径: 设置.当前本地模型路径,
      预加载驻留: Boolean(设置.本地常驻保留),
      自动保活: Boolean(设置.本地常驻保留)
    }
  }
  快照缓存 = { 时间: Date.now(), 快照 }
  return 快照
}

function 云端协议(baseUrl: string): { 协议: NonNullable<接入方案['云端']>['协议']; 可直连: boolean; 说明: string } {
  const 地址 = baseUrl.toLowerCase()
  if (地址.includes('anthropic') || 地址.includes('claude')) {
    return { 协议: 'Anthropic 原生', 可直连: false, 说明: '主程序直连只发送 OpenAI 兼容协议；Anthropic 原生需要经神识自有网关适配，当前不会假装已支持。' }
  }
  if (地址.includes('generativelanguage.googleapis.com')) {
    return { 协议: 'Gemini 原生', 可直连: false, 说明: 'Gemini 原生协议与 OpenAI 兼容不同；当前直连不支持，需经网关适配。' }
  }
  return { 协议: 'OpenAI 兼容', 可直连: true, 说明: '按 OpenAI 兼容的 /v1/chat/completions 调试与发请求。' }
}

function 云端候选转方案(候选: 接入云端候选, 输入: 接入方案输入): 接入方案['云端'] {
  const baseUrl = String(输入.baseUrl || 候选.baseUrl || '').trim().replace(/\/+$/, '')
  const model = String(输入.model || 候选.model || '').trim()
  const 协议 = 云端协议(baseUrl)
  return {
    baseUrl,
    model,
    服务商: String(输入.服务商 || 候选.服务商 || '自定义').trim(),
    协议: 协议.协议,
    协议可直连: 协议.可直连,
    modelPath: '',
    modelsPath: '',
    密钥来源: 候选.密钥来源,
    说明: 协议.说明
  }
}

/** 生成一份可审阅的方案：不写设置、不启动服务、不消耗云端额度 */
export async function 生成接入方案(输入: 接入方案输入): Promise<接入方案> {
  const 设置 = 读取设置()
  const 硬件 = await 探测硬件({})
  const 环境 = await 生成环境(硬件)
  const 硬件摘要值 = 硬件摘要(硬件)

  if (输入.类型 === '云端') {
    const 库 = 读取模型库()
    const 已存在 = 输入.模型库id ? 库.模型列表.find((项) => 项.id === 输入.模型库id) : undefined
    const 候选: 接入云端候选 = 已存在
      ? {
          id: 已存在.id,
          名称: 已存在.名称,
          服务商: 已存在.服务商,
          baseUrl: 已存在.baseUrl,
          model: 已存在.model,
          来源: '已配置',
          密钥来源: 已存在.apiKey掩码,
          环境变量: '',
          状态: 云端状态(已存在),
          最后测试消息: 已存在.最后测试消息,
          说明: 已存在.最后测试消息
        }
      : {
          id: '',
          名称: 输入.名称 || 输入.model || '云端模型',
          服务商: 输入.服务商 || '自定义',
          baseUrl: 输入.baseUrl || '',
          model: 输入.model || '',
          来源: '手动填写',
          密钥来源: 输入.apiKey ? '手动填写' : 输入.apiKeyEnv ? `环境变量 ${输入.apiKeyEnv}` : '未设置',
          环境变量: 输入.apiKeyEnv || '',
          状态: '未测试',
          最后测试消息: '',
          说明: ''
        }
    const 云端 = 云端候选转方案(候选, 输入) as NonNullable<接入方案['云端']>
    const 风险: 接入方案['风险'] = 云端.协议可直连 ? '紧张' : '溢出'
    return {
      类型: '云端',
      名称: String(输入.名称 || 候选.名称 || 云端.model || '云端模型').trim(),
      运行器: 'openai',
      后端: 'openai' as 推理后端名,
      来源: 候选.来源,
      硬件: 硬件摘要值,
      环境,
      本地文件: '',
      本地目录: '',
      模型库id: 候选.id,
      云端,
      计划: null,
      参数: { GPU层数: 0, 上下文长度: 0, 线程数: 0, 批大小: 0, KV缓存: '—', 并行槽: 0, FlashAttention: false },
      预加载建议: false,
      自动保活建议: false,
      风险,
      说明: [
        云端.说明,
        云端.协议可直连 ? '保存后会真实请求一次 /models 与一次短答，测试失败不会切换当前模型。' : '当前不会把不支持的协议保存成能用的配置。',
        已存在?.最后测试消息 ? `上次测试：${已存在.最后测试消息}` : '尚未测试'
      ],
      测试建议: '保存后执行一次连接测试；云端 429/401 会显示上游原文，不会伪装成功。'
    }
  }

  const 文件 = path.resolve(String(输入.本地文件 || '').trim())
  if (!文件 || !存在文件(文件)) throw new Error('选择的本地模型文件不存在')
  if (!/\.gguf$/i.test(文件)) throw new Error('本地接入只接受 .gguf 主权重文件')
  const 档案 = 读档案(文件)
  const 后端: 推理后端名 = '内置GGUF'
  const 本地运行器: '内置GGUF' = '内置GGUF'
  const 预览设置: 应用设置 = {
    ...设置,
    推理后端: 后端,
    当前本地模型路径: 文件,
    推理自动调优: true
  }
  const 计划 = 规划运行(硬件, 档案, 预览设置, '自动')
  const 名称 = String(输入.名称 || path.basename(文件, path.extname(文件))).trim()
  const 参数 = 计划.参数
  const 预加载建议 = 计划.风险 !== '溢出'
  const 说明 = [
    环境.后端说明,
    ...计划.预估.说明,
    后端 === '内置GGUF' ? '启用内置 GGUF：应用后自动预加载并驻留，模型被释放时保活巡检会重新加载。' : '',
    `模型文件 ${Math.round((fs.statSync(文件).size / GB) * 100) / 100}GB；以下参数由当前可用显存 ${硬件摘要值.可用显存GB}GB、可用内存 ${硬件摘要值.可用内存GB}GB 实时计算。`
  ]
  if (计划.风险 === '溢出') 说明.push('风险为溢出：应用时仍会保存配置，但不会自动预加载，避免把系统内存/显存挤爆。')

  return {
    类型: '本地',
    名称,
    运行器: 本地运行器,
    后端: 本地运行器,
    来源: '本地文件',
    硬件: 硬件摘要值,
    环境,
    本地文件: 文件,
    本地目录: path.dirname(文件),
    模型库id: 输入.模型库id || '',
    云端: null,
    计划,
    参数: {
      GPU层数: 参数.GPU层数,
      上下文长度: 参数.上下文长度,
      线程数: 参数.线程数,
      批大小: 参数.批大小,
      KV缓存: 参数.KV缓存,
      并行槽: 参数.并行槽,
      FlashAttention: 参数.FlashAttention
    },
    预加载建议,
    自动保活建议: 预加载建议,
    风险: 计划.风险,
    说明,
    测试建议: '应用后会在后台加载一次权重；首次加载耗时会显示在运行时状态里。'
  }
}

async function 准备环境(方案: 接入方案, _输入: 接入应用输入): Promise<{ 可执行: string; 消息: string[] }> {
  if (方案.类型 !== '本地') return { 可执行: '', 消息: [] }
  // 内置 GGUF 的原生后端随安装包分发；不编译、不下载、不启动外部进程。
  return { 可执行: '', 消息: ['内置 GGUF 运行时随安装包分发，无需外部运行工具。'] }
}

function 记录最近配置(记录: 接入最近配置): void {
  保存设置({ 模型接入最近配置: JSON.stringify(记录).slice(0, 7800) })
}

async function 应用本地(输入: 接入应用输入, 方案: 接入方案): Promise<接入应用结果> {
  const 库 = 读取模型库()
  const 已有 = 库.模型列表.find(
    (项) => 项.模型来源 === '本地' && path.resolve(项.本地文件 || '').toLowerCase() === path.resolve(方案.本地文件).toLowerCase()
  )
  let id = 已有?.id || ''
  const 本地运行器: '内置GGUF' = '内置GGUF'
  const 环境准备结果 = await 准备环境(方案, 输入)
  const 消息 = [...环境准备结果.消息]

  if (!id) {
    const 添加输入: 本地模型保存输入 = {
      文件路径: 方案.本地文件,
      名称: 方案.名称,
      运行器: '内置GGUF',
      接口地址: 'local://内置GGUF',
      模型标识: path.basename(方案.本地文件, path.extname(方案.本地文件)).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80),
      用途: 输入.用途 || '本地 GGUF 直接加载；硬件自适应参数。',
      启用: true,
      设为当前: false
    }
    const 结果 = await 添加本地模型(添加输入)
    if (!结果.ok) throw new Error(结果.message)
    const 新库 = 读取模型库()
    id = 新库.模型列表.find(
      (项) => 项.模型来源 === '本地' && path.resolve(项.本地文件 || '').toLowerCase() === path.resolve(方案.本地文件).toLowerCase()
    )?.id || ''
    if (!id) throw new Error('模型已登记但无法在模型库中找到，请重试')
    消息.push(`已登记「${方案.名称}」`)
  } else {
    消息.push(`模型库里已有该文件，直接复用「${已有?.名称 || 方案.名称}」`)
    // 用户可能从旧的简单添加方式登记过；这里把运行器与用途补齐到内置方案
    保存模型配置({
      id,
      名称: 方案.名称 || 已有?.名称 || '',
      服务商: '内置 GGUF',
      baseUrl: 'local://内置GGUF',
      model: path.basename(方案.本地文件, path.extname(方案.本地文件)),
      modelPath: '',
      modelsPath: '',
      modelHeaders: '',
      模型来源: '本地',
      本地目录: 方案.本地目录,
      本地文件: 方案.本地文件,
      用途: 输入.用途 || 已有?.用途 || '本地 GGUF；硬件自适应参数。',
      启用: true,
      每日token上限: 0,
      每日请求上限: 0,
      运行器: '内置GGUF'
    })
  }

  const 项 = 读取模型库().模型列表.find((模型) => 模型.id === id)
  if (!项) throw new Error('模型配置写入后无法读取')
  if (输入.设为当前) 设为当前模型(id)

  const 补丁: Partial<应用设置> = 输入.设为当前
    ? {
        ...(方案.计划 ? 计划转设置(方案.计划) : {}),
        推理后端: '内置GGUF',
        当前模型运行器: '内置GGUF',
        当前本地模型路径: 方案.本地文件,
        运行模式: '本地',
        推理自动调优: true,
        本地常驻保留: Boolean(输入.自动保活 || 输入.预加载),
        本地引擎自动启动: false,
        本地内存映射: true
      }
    : {}
  if (输入.设为当前) {
    补丁.baseUrl = 'local://内置GGUF'
    补丁.model = 项.model
  }
  保存设置(补丁)

  let 预加载状态 = '未预加载'
  if (输入.设为当前 && 输入.预加载 && 方案.风险 !== '溢出') {
    预加载状态 = '已安排加载权重并驻留'
    setTimeout(() => {
      void 预热本地模型().catch((错误) => {
        console.warn('[模型接入] 预加载失败：', 错误 instanceof Error ? 错误.message : String(错误))
      })
    }, 0)
  } else if (方案.风险 === '溢出') {
    预加载状态 = '风险溢出，已跳过预加载'
  }

  记录最近配置({
    时间: Date.now(),
    类型: '本地',
    名称: 方案.名称,
    模型: 项.model,
    运行器: 本地运行器,
    后端: 本地运行器,
    参数: {
      GPU层数: 方案.参数.GPU层数,
      上下文长度: 方案.参数.上下文长度,
      线程数: 方案.参数.线程数,
      KV缓存: 方案.参数.KV缓存,
      并行槽: 方案.参数.并行槽
    },
    硬件: `${方案.硬件.CPU} / ${方案.硬件.显卡.map((卡) => 卡.名称).join('、') || '无独显'} / 显存 ${方案.硬件.可用显存GB}GB / 内存 ${方案.硬件.可用内存GB}GB`,
    消息: `ctx ${方案.参数.上下文长度} · GPU ${方案.参数.GPU层数} 层 · ${预加载状态}`
  })

  消息.push(`运行参数：ctx ${方案.参数.上下文长度}、GPU ${方案.参数.GPU层数} 层、线程 ${方案.参数.线程数}、KV ${方案.参数.KV缓存}、${方案.参数.FlashAttention ? 'FlashAttention 开' : 'FlashAttention 关'}`)
  if (输入.自动保活) 消息.push('已开启常驻保活：进程退出或模型被释放后会自动恢复')
  if (预加载状态 !== '未预加载') 消息.push(预加载状态)

  快照缓存 = null
  云端缓存 = null
  const 快照 = await 读取接入向导快照(false)
  return { ok: true, message: 消息.join('；'), 方案, 快照 }
}

async function 应用云端(输入: 接入应用输入, 方案: 接入方案): Promise<接入应用结果> {
  if (!方案.云端) throw new Error('云端方案不完整')
  if (!/^https?:\/\//i.test(方案.云端.baseUrl)) throw new Error('接口地址必须以 http:// 或 https:// 开头')
  if (!方案.云端.model) throw new Error('云端模型 ID 不能为空')
  if (!方案.云端.协议可直连) throw new Error(方案.云端.说明)

  const 库 = 读取模型库()
  const 已有 = 方案.模型库id ? 库.模型列表.find((项) => 项.id === 方案.模型库id) : undefined
  const 环境密钥 = 输入.apiKeyEnv ? String(process.env[输入.apiKeyEnv] || '').trim() : ''
  const 明文密钥 = String(输入.apiKey || '').trim() || 环境密钥 || (已有 ? 读取模型私密(已有.id)?.apiKey || '' : '')
  if (!明文密钥) throw new Error('云端模型需要 API Key：手动填写，或使用已发现的环境变量')

  const 保存 = 保存模型配置({
    id: 已有?.id,
    名称: 方案.名称,
    服务商: 方案.云端.服务商,
    baseUrl: 方案.云端.baseUrl,
    model: 方案.云端.model,
    modelPath: 方案.云端.modelPath,
    modelsPath: 方案.云端.modelsPath,
    modelHeaders: '',
    模型来源: '云端',
    用途: 输入.用途 || 已有?.用途 || '云端 OpenAI 兼容模型；由接入向导按协议探测后保存。',
    启用: true,
    每日token上限: 已有?.每日token上限 ?? 2_000_000,
    每日请求上限: 已有?.每日请求上限 ?? 0,
    apiKey: 明文密钥,
    运行器: 'openai'
  })
  const id = 保存.模型列表.find((项) => 项.baseUrl === 方案.云端?.baseUrl && 项.model === 方案.云端?.model)?.id
  if (!id) throw new Error('云端模型保存后无法在模型库中找到')

  const 测试输入 = {
    id,
    名称: 方案.名称,
    服务商: 方案.云端.服务商,
    baseUrl: 方案.云端.baseUrl,
    model: 方案.云端.model,
    modelPath: 方案.云端.modelPath,
    modelsPath: 方案.云端.modelsPath,
    modelHeaders: '',
    用途: 输入.用途 || '',
    启用: true,
    每日token上限: 0,
    每日请求上限: 0,
    apiKey: 明文密钥,
    模型来源: '云端' as const,
    运行器: 'openai' as const
  }
  const 连接 = await 测试模型配置(测试输入)
  let 已切换 = false
  if (连接.ok && 输入.设为当前) {
    设为当前模型(id)
    保存设置({ 运行模式: '云端' })
    已切换 = true
  } else if (!连接.ok) {
    // 测试失败时不切断当前可用模型；只保留这条配置供修复 Key / 额度后再试
  }

  记录最近配置({
    时间: Date.now(),
    类型: '云端',
    名称: 方案.名称,
    模型: 方案.云端.model,
    运行器: 'openai',
    后端: 'openai' as 推理后端名,
    硬件: '',
    消息: `${方案.云端.协议} · ${连接.ok ? '连接测试通过' : `连接测试失败：${连接.message}`}`
  })

  快照缓存 = null
  const 快照 = await 读取接入向导快照(false)
  return {
    ok: 连接.ok,
    message: [
      `已保存「${方案.名称}」`,
      连接.ok ? '连接测试通过' : `连接测试失败：${连接.message}`,
      已切换 ? '已切换为当前模型' : 连接.ok ? '当前模型未切换' : '测试未通过，保留原有当前模型，避免聊天直接断掉',
      `${方案.云端.协议}`
    ].join('；'),
    方案,
    快照,
    连接
  }
}

/** 应用向导结果：真实落库、写运行参数、准备环境、安排预加载与保活 */
export async function 应用接入(输入: 接入应用输入): Promise<接入应用结果> {
  try {
    const 方案 = await 生成接入方案(输入)
    const 结果 = 方案.类型 === '本地' ? await 应用本地(输入, 方案) : await 应用云端(输入, 方案)
    快照缓存 = null
    云端缓存 = null
    return 结果
  } catch (错误) {
    return {
      ok: false,
      message: 错误 instanceof Error ? 错误.message : String(错误),
      快照: await 读取接入向导快照(false).catch(() => ({
        时间: Date.now(),
        硬件: {
          CPU: '读取失败',
          物理核心: 0,
          逻辑核心: 0,
          内存GB: 0,
          可用内存GB: 0,
          显卡: [],
          显存GB: 0,
          可用显存GB: 0,
          CUDA: false,
          Vulkan: false,
          llamaCpp构建: ''
        },
        环境: {
          就绪: false,
          推荐后端: '内置GGUF',
          后端说明: '硬件读取失败',
          检查: [],
          内置运行时: false,
          llama可执行: '',
          CUDA可用: false,
          Vulkan可用: false,
          编译工具: { cmake: false, nvcc: false, 编译器: false, git: false },
          源码目录: ''
        },
        云端候选: [],
        本地候选: [],
        推荐本地路径: '',
        推荐云端id: '',
        最近配置: null,
        当前: { 模型名称: '', 运行器: '内置GGUF', 运行模式: '', 本地路径: '', 预加载驻留: false, 自动保活: false }
      }))
    }
  }
}

/**
 * 设置 → 模型：统一模型中枢。
 *
 * 一个入口管理三件事：
 *  1. 一键设置（性能模式 / 上下文 / 常驻）——只暴露这三个常用开关；
 *  2. 模型注册表——云端供应商模型与本地 GGUF 同表，按用途路由；
 *  3. 运行时与硬件——本地 llama-server 的真实状态、显存、日志与高级参数。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import { 提示 } from '../组件/提示框'
import { 确认 } from '../组件/确认框'
import { 错误文本 } from './反馈'
import { 卡, 行, 开关钮, 选择框 } from './设置/零件'
import { 是对话模型标识 } from '../../共享/模型中枢'
import type {
  中枢概览,
  中枢模型,
  中枢供应商,
  中枢发现候选,
  中枢诊断,
  中枢一键设置,
  中枢供应商协议,
  中枢用途
} from '../../共享/模型中枢'

const 性能档: Array<中枢一键设置['性能模式']> = ['省内存', '均衡', '极速', '高质量']
const 上下文档: Array<中枢一键设置['上下文档']> = ['自动', '8k', '16k', '32k', '64k']
const 用途项: Array<中枢用途> = ['通用', '标题', '视觉', '嵌入', '重排']

interface 预设 {
  名称: string
  协议: 中枢供应商协议
  地址: string
}

const 预设表: 预设[] = [
  { 名称: '火山方舟', 协议: 'openai', 地址: 'https://ark.cn-beijing.volces.com/api/v3' },
  { 名称: 'DeepSeek', 协议: 'openai', 地址: 'https://api.deepseek.com/v1' },
  { 名称: '阿里云百炼', 协议: 'openai', 地址: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
  { 名称: '智谱', 协议: 'openai', 地址: 'https://open.bigmodel.cn/api/paas/v4' },
  { 名称: 'OpenAI', 协议: 'openai', 地址: 'https://api.openai.com/v1' },
  { 名称: 'Ollama', 协议: 'ollama', 地址: 'http://127.0.0.1:11434/v1' },
  { 名称: 'LM Studio', 协议: 'lmstudio', 地址: 'http://127.0.0.1:1234/v1' },
  { 名称: '自定义', 协议: 'custom', 地址: '' }
]

/** 新手最常卡住的一步：API Key 去哪儿拿。给出各家的密钥页面直达链接。 */
const 申请入口表: Record<string, { 网址: string; 说明: string }> = {
  火山方舟: { 网址: 'https://console.volcengine.com/ark', 说明: '进「API Key 管理」新建' },
  DeepSeek: { 网址: 'https://platform.deepseek.com/api_keys', 说明: '进「API keys」新建' },
  阿里云百炼: { 网址: 'https://bailian.console.aliyun.com/', 说明: '进「API-KEY 管理」新建' },
  智谱: { 网址: 'https://open.bigmodel.cn/usercenter/apikeys', 说明: '进「API Keys」新建' },
  OpenAI: { 网址: 'https://platform.openai.com/api-keys', 说明: '进「API keys」新建' }
}

function 字节文本(字节: number): string {
  if (!Number.isFinite(字节) || 字节 <= 0) return ''
  if (字节 >= 1024 ** 3) return `${(字节 / 1024 ** 3).toFixed(1)} GB`
  if (字节 >= 1024 ** 2) return `${(字节 / 1024 ** 2).toFixed(0)} MB`
  return `${Math.round(字节 / 1024)} KB`
}

function 适配色(适配: 中枢模型['适配']): string {
  if (适配 === '推荐') return '绿'
  if (适配 === '可运行') return '蓝'
  if (适配 === '吃力') return '黄'
  if (适配 === '不建议') return '红'
  return '灰'
}

function 健康色(健康: 中枢模型['健康']): string {
  if (健康 === '正常') return '绿'
  if (健康 === '异常') return '红'
  return '灰'
}

export function 模型中枢页(属性: { 视图?: '全部' | '云' | '本地' } = {}) {
  const 视图 = 属性.视图 || '全部'
  const 看云 = 视图 !== '本地'
  const 看本地 = 视图 !== '云'
  const [概览, 设概览] = useState<中枢概览 | null>(null)
  const [诊断, 设诊断] = useState<中枢诊断 | null>(null)
  const [候选, 设候选] = useState<中枢发现候选[]>([])
  const [发现提示, 设发现提示] = useState<string[]>([])
  const [错误, 设错误] = useState('')
  const [忙, 设忙] = useState('')
  const [供应商弹窗, 设供应商弹窗] = useState(false)
  const [编辑模型, 设编辑模型] = useState<中枢模型 | null>(null)
  const [凭据弹窗, 设凭据弹窗] = useState<中枢供应商 | null>(null)
  const [高级开, 设高级开] = useState(false)
  const [媒体开, 设媒体开] = useState(false)
  const [媒体, 设媒体] = useState<{
    图像端点: string
    图像ApiKey: string
    图像模型: string
    图像尺寸: string
    视频协议: 'openai' | 'ark'
    视频端点: string
    视频ApiKey: string
  } | null>(null)
  const 轮询中 = useRef(false)
  // F1：空状态引导第 ① 步的检测结果（本机 Ollama 探测）
  const [ollama检测, 设ollama检测] = useState<{ 命中: 中枢发现候选[]; 错误: string } | null>(null)

  const 刷新 = async (静默 = false, 强制硬件 = false) => {
    if (轮询中.current) return
    轮询中.current = true
    try {
      设概览(await 桥.模型中枢.概览(强制硬件))
      设错误('')
    } catch (原因) {
      if (!静默) 设错误(错误文本(原因))
    } finally {
      轮询中.current = false
    }
  }

  useEffect(() => {
    void 刷新()
    const 定时 = window.setInterval(() => void 刷新(true), 5000)
    return () => window.clearInterval(定时)
  }, [])

  useEffect(() => {
    void (async () => {
      try {
        const 设置 = await 桥.设置.读取()
        设媒体({
          图像端点: 设置.图像端点,
          图像ApiKey: 设置.图像ApiKey,
          图像模型: 设置.图像模型,
          图像尺寸: 设置.图像尺寸,
          视频协议: 设置.视频协议,
          视频端点: 设置.视频端点,
          视频ApiKey: 设置.视频ApiKey
        })
      } catch {
        // 读取失败时保持未展开，不影响模型中枢
      }
    })()
  }, [])

  const 执行 = async (键: string, 动作: () => Promise<unknown>, 成功?: string) => {
    if (忙) return
    设忙(键)
    try {
      const 结果 = await 动作()
      const 消息 = (结果 as { message?: string } | undefined)?.message
      const 失败 = (结果 as { ok?: boolean } | undefined)?.ok === false
      提示(消息 || 成功 || '已完成', 失败 ? '错' : '成')
      await 刷新(true)
    } catch (原因) {
      提示(错误文本(原因), '错')
    } finally {
      设忙('')
    }
  }

  const 一键 = 概览?.一键设置
  const 一键性能 = 一键?.性能模式 || '均衡'
  const 一键上下文档 = 一键?.上下文档 || '自动'
  // 一键设置默认收起：新用户先看「当前模型」和「怎么接入」，高级开关按需展开
  const [一键开, 设一键开] = useState(false)
  const 本地模型 = useMemo(() => (概览?.模型列表 || []).filter((项) => 项.来源 === '本地'), [概览])
  const 云端模型 = useMemo(() => (概览?.模型列表 || []).filter((项) => 项.来源 === '云端'), [概览])
  // 模型库按供应商分组；本地模型作为独立一组
  const 云端分组 = useMemo(() => {
    const 表 = new Map<string, { 名称: string; 列表: 中枢模型[] }>()
    for (const 模型 of 云端模型) {
      const 键 = 模型.供应商id || 模型.接口名 || '未分组'
      if (!表.has(键)) 表.set(键, { 名称: 模型.供应商名称 || 模型.接口名 || '未分组供应商', 列表: [] })
      表.get(键)!.列表.push(模型)
    }
    return [...表.entries()].map(([id, 值]) => ({ id, ...值 }))
  }, [云端模型])
  const [展开组, 设展开组] = useState<Record<string, boolean>>({})
  const 切组 = (键: string) => 设展开组((旧) => ({ ...旧, [键]: !(旧[键] ?? false) }))

  const 设一键 = async (部分: Partial<中枢一键设置>) => {
    await 执行('一键', async () => 桥.模型中枢.一键设置(部分))
  }

  const 回退列表 = 概览?.回退模型ids || []
  const 保存回退 = async (ids: string[]) => {
    await 执行('回退', () => 桥.模型中枢.保存回退(ids), '回退顺序已保存')
  }
  const 移动回退 = (索引: number, 方向: number) => {
    const 目标 = 索引 + 方向
    if (目标 < 0 || 目标 >= 回退列表.length) return
    const 新 = [...回退列表]
    const 暂 = 新[索引]
    新[索引] = 新[目标]
    新[目标] = 暂
    void 保存回退(新)
  }

  const 导入本地 = async () => {
    if (忙) return
    设忙('导入')
    try {
      const 文件 = await 桥.模型中枢.选择模型文件()
      if (!文件) return
      const 结果 = await 桥.模型中枢.导入本地({ 文件路径: 文件, 设为当前: false })
      提示(结果.message, 结果.ok ? '成' : '错')
      await 刷新(true)
    } catch (原因) {
      提示(错误文本(原因), '错')
    } finally {
      设忙('')
    }
  }

  const 登记目录 = async () => {
    if (忙) return
    设忙('登记')
    try {
      const 目录 = await 桥.模型中枢.选择目录()
      if (!目录) return
      const 结果 = await 桥.模型中枢.登记目录(目录)
      提示(结果.message, 结果.ok ? '成' : '错')
      await 刷新(true)
    } catch (原因) {
      提示(错误文本(原因), '错')
    } finally {
      设忙('')
    }
  }

  const 自动发现 = async () => {
    await 执行(
      '发现',
      async () => {
        const 结果 = await 桥.模型中枢.发现()
        设候选(结果.候选)
        设发现提示(结果.提示)
        return { message: `发现 ${结果.候选.length} 个候选模型` }
      },
      '发现完成'
    )
  }

  // F1：引导第 ① 步——探测本机 Ollama（复用中枢发现，真实探测 127.0.0.1:11434）
  const 检测Ollama = async () => {
    if (忙) return
    设忙('检测')
    try {
      const 结果 = await 桥.模型中枢.发现()
      设候选(结果.候选)
      设发现提示(结果.提示)
      const 命中 = 结果.候选.filter((项) => 项.来源 === 'Ollama')
      设ollama检测({
        命中,
        错误: 命中.length
          ? ''
          : (结果.提示.find((项) => 项.includes('Ollama')) || '未发现本机 Ollama（127.0.0.1:11434）')
      })
      提示(命中.length ? `检测到 Ollama ${命中.length} 个模型` : '未检测到本机 Ollama', 命中.length ? '成' : '错')
    } catch (原因) {
      设ollama检测({ 命中: [], 错误: 错误文本(原因) })
      提示(错误文本(原因), '错')
    } finally {
      设忙('')
    }
  }

  const 体检 = async () => {
    await 执行(
      '体检',
      async () => {
        const 结果 = await 桥.模型中枢.体检()
        设诊断(结果)
        return { message: 结果.问题.length ? `发现 ${结果.问题.length} 个问题` : '体检通过' }
      },
      '体检完成'
    )
  }

  const 当前 = 概览?.当前模型 || null
  const 英雄当前 = 视图 === '本地' ? (当前?.来源 === '本地' ? 当前 : null) : 视图 === '云' ? (当前?.来源 === '云端' ? 当前 : null) : 当前
  const 运行时 = 概览?.本地运行时
  const 硬件 = 概览?.硬件
  const 比例 = (总量: number, 可用: number) =>
    总量 > 0 ? Math.min(100, Math.max(0, Math.round(((总量 - 可用) / 总量) * 100))) : 0

  // 当前模型所在组自动展开；用户手动折叠后不被轮询覆盖
  useEffect(() => {
    if (!当前) return
    const 键 = 当前.来源 === '本地' ? '本地' : 当前.供应商id || 当前.接口名 || '未分组'
    设展开组((旧) => (旧[键] ? 旧 : { ...旧, [键]: true }))
  }, [当前?.id])

  const 渲染模型 = (模型: 中枢模型) => (
    <模型行
      key={模型.id}
      模型={模型}
      当前={当前?.id === 模型.id}
      忙={忙}
      on设为当前={() => void 执行(`当前:${模型.id}`, () => 桥.模型中枢.设为当前(模型.id))}
      on启停={() => void 执行(`启用:${模型.id}`, () => 桥.模型中枢.设置启用(模型.id, !模型.启用))}
      on检测={() => void 执行(`检测:${模型.id}`, async () => {
        const 结果 = await 桥.模型中枢.检测(模型.id)
        return { message: 结果.message }
      })}
      on编辑={() => 设编辑模型(模型)}
      on删除={() => void 删除模型(模型)}
    />
  )

  return (
    <div className="x-中枢" data-视图={视图}>
      {错误 ? (
        <div className="x-设置读取提示" data-态="错">
          <span>模型中枢读取失败：{错误}</span>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新()}>
            重试
          </button>
        </div>
      ) : null}

      {视图 !== '全部' ? (
        <div className="x-中枢视图说明">
          {视图 === '云'
            ? '云端供应商、凭据与模型库；密钥只在本机加密保存，界面只显示掩码。'
            : '本机运行时、GGUF 模型与硬件占用；不联网也能对话。'}
        </div>
      ) : null}

      {/* ---------- 概览 ---------- */}
      <section className="x-中枢英雄">
        <div className="x-中枢英雄主">
          <div className="x-中枢英雄标">{视图 === '本地' ? '当前本地模型' : '当前对话模型'}</div>
          {英雄当前 ? (
            <>
              <div className="x-中枢英雄名">{英雄当前.名称}</div>
              <div className="x-中枢英雄副">
                <span className="x-中枢徽章" data-色={英雄当前.来源 === '本地' ? '蓝' : '紫'}>
                  {英雄当前.来源 === '本地' ? '本地运行' : '云端'}
                </span>
                {英雄当前.来源 === '云端' && (英雄当前.供应商名称 || 英雄当前.接口名) ? (
                  <span>{英雄当前.供应商名称 || 英雄当前.接口名}</span>
                ) : null}
                <span className="x-中枢徽章" data-色={适配色(英雄当前.适配)}>{英雄当前.适配}</span>
                <span>{英雄当前.上下文输入 ? `上下文 ${Math.round(英雄当前.上下文输入 / 1024)}k` : '上下文自动'}</span>
                {英雄当前.今日tokens ? (
                  <>
                    <span className="x-中枢点">·</span>
                    <span>今日 {英雄当前.今日tokens.toLocaleString()} tokens</span>
                  </>
                ) : null}
              </div>
              <div className="x-中枢英雄说明">{英雄当前.适配说明}</div>
            </>
          ) : 视图 === '本地' ? (
            <div className="x-中枢引导">
              <div className="x-中枢英雄名">还没有本地模型</div>
              <div className="x-中枢英雄副">导入一个 GGUF 文件，或扫描本机已有的模型目录；接入后对话自动走本机，不联网也能用。</div>
              <div className="x-中枢英雄组">
                <button type="button" className="x-按钮" data-主="是" disabled={Boolean(忙)} onClick={() => void 导入本地()}>
                  {忙 === '导入' ? '导入中…' : '导入本地模型'}
                </button>
                <button type="button" className="x-按钮" disabled={Boolean(忙)} onClick={() => void 登记目录()}>
                  {忙 === '登记' ? '扫描中…' : '扫描模型目录'}
                </button>
              </div>
            </div>
          ) : (
            <div className="x-中枢引导">
              <div className="x-中枢空态图" aria-hidden="true">
                <svg width="42" height="42" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="9" y="9" width="30" height="30" rx="2" />
                  <path d="M18 18h12v12H18zM6 18h3M6 30h3M39 18h3M39 30h3M18 6v3M30 6v3M18 39v3M30 39v3" />
                </svg>
              </div>
              <div className="x-中枢英雄名">还没有可用模型</div>
              <div className="x-中枢英雄副">下面两条路任选其一，通常两分钟内可用；接入成功后这里会显示当前模型。</div>
              <div className="x-中枢引导步">
                <div className="x-中枢引导卡">
                  <span className="x-中枢引导序" aria-hidden="true">1</span>
                  <div className="x-中枢引导主">
                    <b>检测本地 Ollama</b>
                    <span>已安装 Ollama 时，一键探测 127.0.0.1:11434 并列出可用模型。</span>
                    {ollama检测 ? (
                      <span className="x-中枢引导结果" data-态={ollama检测.命中.length ? '绿' : '红'}>
                        {ollama检测.命中.length
                          ? `已连接 · ${ollama检测.命中.length} 个模型`
                          : ollama检测.错误 || '未检测到本机 Ollama'}
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    disabled={Boolean(忙)}
                    onClick={() => void 检测Ollama()}
                  >
                    {忙 === '检测' ? '检测中…' : '检测 Ollama'}
                  </button>
                </div>
                <div className="x-中枢引导卡">
                  <span className="x-中枢引导序" aria-hidden="true">2</span>
                  <div className="x-中枢引导主">
                    <b>添加云端供应商</b>
                    <span>没有本机显卡或想要更快？选一个云端供应商，粘贴 API Key 即可。</span>
                  </div>
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    disabled={Boolean(忙)}
                    onClick={() => 设供应商弹窗(true)}
                  >
                    添加供应商
                  </button>
                </div>
                <div className="x-中枢引导卡">
                  <span className="x-中枢引导序" aria-hidden="true">3</span>
                  <div className="x-中枢引导主">
                    <b>选中模型即接入</b>
                    <span>供应商读取到模型列表后，勾选并点「接入所选模型」，会自动设为当前模型。</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
        {视图 === '本地' && !英雄当前 ? null : (
        <div className="x-中枢英雄组">
          {看云 ? (
            <button type="button" className="x-按钮" data-主="是" disabled={Boolean(忙)} onClick={() => 设供应商弹窗(true)}>
              添加供应商
            </button>
          ) : null}
          {看本地 ? (
            <button type="button" className="x-按钮" disabled={Boolean(忙)} onClick={() => void 导入本地()}>
              {忙 === '导入' ? '导入中…' : '导入本地模型'}
            </button>
          ) : null}
          <button type="button" className="x-按钮" disabled={Boolean(忙)} onClick={() => void 自动发现()}>
            {忙 === '发现' ? '发现中…' : '自动发现'}
          </button>
          <button type="button" className="x-按钮" disabled={Boolean(忙)} onClick={() => void 体检()}>
            {忙 === '体检' ? '体检中…' : '一键体检'}
          </button>
        </div>
        )}
      </section>

      {/* ---------- 一键设置（只在本地 AI 视图） ---------- */}
      {看本地 ? (
      <section className="x-设置卡">
        <div className="x-设置卡头">
          <div className="x-设置折叠文">
            <span className="x-设置卡题">一键设置</span>
            <span className="x-设置卡说">只保留三个常用开关；具体参数由硬件自动规划，需要时再进高级。</span>
          </div>
          <div className="x-设置卡右">
            <button type="button" className="x-按钮 x-小钮" onClick={() => 设一键开((旧) => !旧)}>
              {一键开 ? '收起' : '展开调整'}
            </button>
            <button
              type="button"
              className="x-按钮 x-小钮"
              disabled={Boolean(忙)}
              onClick={() => void 执行('优化', () => 桥.模型中枢.一键优化(当前?.来源 === '本地' ? 当前.id : undefined))}
            >
              {忙 === '优化' ? '优化中…' : '按当前设置优化'}
            </button>
          </div>
        </div>
        {一键开 ? (
        <div className="x-设置卡体">
          <div className="x-中枢一键组">
          <div className="x-中枢一键行">
            <div className="x-中枢一键标">
              <b>性能模式</b>
              <span>省内存更稳，极速首字更快，高质量更聪明。</span>
            </div>
            <div className="x-中枢分段">
              {性能档.map((档) => (
                <button
                  key={档}
                  type="button"
                  data-选={一键性能 === 档 ? '是' : '否'}
                  onClick={() => void 设一键({ 性能模式: 档 })}
                >
                  {档}
                </button>
              ))}
            </div>
          </div>
          <div className="x-中枢一键行">
            <div className="x-中枢一键标">
              <b>上下文</b>
              <span>自动会按可用内存收敛；本地模型不会超过显存可承受的 KV。</span>
            </div>
            <div className="x-中枢分段">
              {上下文档.map((档) => (
                <button
                  key={档}
                  type="button"
                  data-选={一键上下文档 === 档 ? '是' : '否'}
                  onClick={() => void 设一键({ 上下文档: 档 })}
                >
                  {档}
                </button>
              ))}
            </div>
          </div>
          <div className="x-中枢一键行">
            <div className="x-中枢一键标">
              <b>常驻</b>
              <span>开启后空闲不回收本地模型；关闭后空闲五分钟自动释放显存。</span>
            </div>
            <开关钮 开={Boolean(一键?.常驻)} 改={(值) => void 设一键({ 常驻: 值 })} />
          </div>
          </div>
        </div>
        ) : null}
      </section>
      ) : null}

      {/* ---------- 硬件与运行时 ---------- */}
      {看本地 ? (
      <section className="x-中枢双栏">
        <div className="x-设置卡">
          <div className="x-设置卡头">
            <div className="x-设置折叠文">
              <span className="x-设置卡题">本机硬件</span>
              <span className="x-设置卡说">决定本地模型能跑多大、多快。</span>
            </div>
            <div className="x-设置卡右">
              <button
                type="button"
                className="x-按钮 x-小钮"
                disabled={Boolean(忙)}
                onClick={() => void 执行('重探', () => 桥.模型中枢.概览(true), '已重新探测硬件')}
              >
                {忙 === '重探' ? '探测中…' : '重新探测'}
              </button>
            </div>
          </div>
          <div className="x-设置卡体">
            <div className="x-中枢规格">
              <div data-宽="是"><span>处理器</span><b>{硬件?.CPU型号 || '探测中'}</b></div>
              <div data-宽="是"><span>显卡</span><b title={硬件?.显卡名称 || ''}>{硬件?.显卡名称 || '未检测到独立显卡'}</b></div>
              <div><span>核心</span><b>{硬件 ? `${硬件.物理核心} 物理 / ${硬件.逻辑核心} 逻辑` : '—'}</b></div>
              <div><span>计算后端</span><b>{硬件?.计算后端 || '未知'}</b></div>
              <div><span>磁盘剩余</span><b>{硬件 ? `${硬件.磁盘剩余GB} GB` : '—'}</b></div>
            </div>
            <div className="x-中枢计量组">
              <div className="x-中枢计量">
                <div className="x-中枢计量头">
                  <span>内存</span>
                  <b>{硬件 ? `${硬件.可用内存GB} GB 可用 / 共 ${硬件.内存GB} GB` : '—'}</b>
                </div>
                <div className="x-中枢计量槽">
                  <i style={{ width: `${硬件 ? 比例(硬件.内存GB, 硬件.可用内存GB) : 0}%` }} />
                </div>
              </div>
              <div className="x-中枢计量">
                <div className="x-中枢计量头">
                  <span>显存</span>
                  <b>{硬件 ? `${硬件.可用显存GB} GB 可用 / 共 ${硬件.显存GB} GB` : '—'}</b>
                </div>
                <div className="x-中枢计量槽" data-色="主">
                  <i style={{ width: `${硬件 ? 比例(硬件.显存GB, 硬件.可用显存GB) : 0}%` }} />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="x-设置卡">
          <div className="x-设置卡头">
            <div className="x-设置折叠文">
              <span className="x-设置卡题">本地运行时</span>
              <span className="x-设置卡说">托管 llama-server；崩溃隔离、健康检查、空闲回收。</span>
            </div>
            <div className="x-设置卡右">
              <span className="x-中枢状态" data-态={运行时?.状态 === '运行中' ? '绿' : 运行时?.状态 === '错误' ? '红' : '灰'}>
                {运行时?.状态 || '未启动'}
              </span>
            </div>
          </div>
          <div className="x-设置卡体">
            {运行时 && 运行时.状态 === '运行中' ? (
              <div className="x-中枢规格">
                <div><span>模型</span><b>{运行时.模型名称}</b></div>
                <div><span>端口</span><b>{运行时.端口}</b></div>
                <div><span>上下文</span><b>{运行时.上下文长度}</b></div>
                <div><span>GPU 层</span><b>{运行时.GPU层数}</b></div>
                <div><span>线程 / KV</span><b>{运行时.线程数} / {运行时.KV缓存}</b></div>
                <div><span>驻留</span><b>{运行时.驻留秒数} 秒</b></div>
                <div><span>内存</span><b>{字节文本(运行时.内存字节) || '—'}</b></div>
                <div><span>吞吐</span><b>{运行时.最近吞吐 ? `${运行时.最近吞吐} tok/s` : '—'}</b></div>
              </div>
            ) : (
              <div className="x-设置空">
                {运行时?.错误 || '本地运行时未启动；第一次使用本地模型时会自动拉起，也可以手动启动。'}
              </div>
            )}
            <div className="x-中枢操作行">
              <button
                type="button"
                className="x-按钮 x-小钮"
                disabled={Boolean(忙)}
                onClick={() => void 执行('启动', () => 桥.模型中枢.启动本地())}
              >
                {忙 === '启动' ? '启动中…' : '启动'}
              </button>
              <button
                type="button"
                className="x-按钮 x-小钮"
                disabled={Boolean(忙) || 运行时?.状态 !== '运行中'}
                onClick={() => void 执行('停止', () => 桥.模型中枢.停止本地())}
              >
                停止
              </button>
              <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新()}>
                刷新状态
              </button>
              {运行时?.日志路径 ? <span className="x-中枢日志" title={运行时.日志路径}>日志：{运行时.日志路径}</span> : null}
            </div>
          </div>
        </div>
      </section>
      ) : null}

      {/* ---------- 体检结果 ---------- */}
      {诊断 ? (
        <section className="x-设置卡">
          <div className="x-设置卡头">
            <div className="x-设置折叠文">
              <span className="x-设置卡题">体检结果</span>
              <span className="x-设置卡说">
                共 {诊断.模型总数} 个模型，{诊断.可用模型} 个启用；{new Date(诊断.时间).toLocaleTimeString()}
              </span>
            </div>
            <div className="x-设置卡右">
              <button type="button" className="x-按钮 x-小钮" onClick={() => 设诊断(null)}>
                收起
              </button>
            </div>
          </div>
          <div className="x-设置卡体">
            {诊断.问题.length ? (
              <div className="x-中枢体检组">
                <b>需要处理</b>
                {诊断.问题.map((项) => <span key={项} className="x-中枢体检项" data-态="红">· {项}</span>)}
              </div>
            ) : (
              <div className="x-中枢体检组"><b>没有发现问题</b></div>
            )}
            <div className="x-中枢体检组">
              <b>建议</b>
              {诊断.建议.map((项) => <span key={项} className="x-中枢体检项">· {项}</span>)}
            </div>
          </div>
        </section>
      ) : null}

      {/* ---------- 模型注册表 ---------- */}
      <section className="x-设置卡">
        <div className="x-设置卡头">
          <div className="x-设置折叠文">
            <span className="x-设置卡题">模型</span>
            <span className="x-设置卡说">按供应商分组；点开供应商查看它的模型，「设为当前」决定对话默认模型。</span>
          </div>
          <div className="x-设置卡右">
            {看云 ? (
              <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={() => 设供应商弹窗(true)}>
                添加供应商
              </button>
            ) : null}
            <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 登记目录()}>
              {忙 === '登记' ? '扫描中…' : '扫描模型目录'}
            </button>
          </div>
        </div>
        <div className="x-设置卡体">
          {概览 && 概览.模型列表.length === 0 ? (
            <div className="x-设置空">还没有模型。添加云端供应商，或把 GGUF 文件导入/扫描进来。</div>
          ) : (
            <div className="x-中枢列表">
              {看本地 && 本地模型.length ? (
                <模型分组
                  名称="本地模型"
                  数量={本地模型.length}
                  展开={展开组['本地'] ?? false}
                  含当前={当前?.来源 === '本地'}
                  on切换={() => 切组('本地')}
                >
                  {本地模型.map(渲染模型)}
                </模型分组>
              ) : null}
              {看云 ? 云端分组.map((组) => (
                <模型分组
                  key={组.id}
                  名称={组.名称}
                  数量={组.列表.length}
                  展开={展开组[组.id] ?? false}
                  含当前={Boolean(
                    当前 && 当前.来源 === '云端' && (当前.供应商id || 当前.接口名 || '未分组') === 组.id
                  )}
                  on切换={() => 切组(组.id)}
                >
                  {组.列表.map(渲染模型)}
                </模型分组>
              )) : null}
            </div>
          )}
        </div>
      </section>

      {/* ---------- 供应商与凭据（只在云模型视图） ---------- */}
      {看云 ? (
      <section className="x-设置卡">
        <div className="x-设置卡头">
          <div className="x-设置折叠文">
            <span className="x-设置卡题">供应商与凭据</span>
            <span className="x-设置卡说">同一供应商可保存多条凭据；密钥只在本机加密保存，界面只显示掩码。</span>
          </div>
        </div>
        <div className="x-设置卡体">
          {概览 && 概览.供应商列表.length === 0 ? (
            <div className="x-设置空">还没有供应商。云端模型需要先添加供应商与凭据。</div>
          ) : (
            <div className="x-中枢列表">
              {(概览?.供应商列表 || []).map((供应商) => (
              <div key={供应商.id} className="x-中枢供应商行">
                <div className="x-中枢供应商主">
                  <b>{供应商.名称}</b>
                  <span>{供应商.baseUrl}</span>
                  <span className="x-中枢小字">
                    {供应商.协议} · {供应商.模型数} 个模型 ·{' '}
                    {供应商.凭据数 ? `${供应商.凭据数} 条凭据` : '未配置凭据'}
                  </span>
                </div>
                <div className="x-中枢供应商操作">
                  <button type="button" className="x-按钮 x-小钮" onClick={() => 设凭据弹窗(供应商)}>
                    凭据
                  </button>
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    disabled={Boolean(忙)}
                    onClick={() =>
                      void 执行(
                        `拉取:${供应商.id}`,
                        async () => {
                          const 列表 = await 桥.模型中枢.拉取供应商模型(供应商.id)
                          if (列表.length === 0) return { message: '没有读取到可对话模型' }
                          const 已有 = new Set((概览?.模型列表 || []).filter((项) => 项.供应商id === 供应商.id).map((项) => 项.模型标识))
                          const 待加 = 列表.filter((标识) => !已有.has(标识))
                          for (const 标识 of 待加) {
                            await 桥.模型中枢.保存模型({ 供应商id: 供应商.id, 名称: 标识, 模型标识: 标识, 用途: '通用', 来源: '云端' })
                          }
                          return { message: 待加.length ? `已添加 ${待加.length} 个模型` : '模型都已存在' }
                        },
                        '已刷新模型'
                      )
                    }
                  >
                    同步模型
                  </button>
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    data-危="是"
                    onClick={() => void 删除供应商(供应商)}
                  >
                    删除
                  </button>
                </div>
              </div>
              ))}
            </div>
          )}
        </div>
      </section>
      ) : null}

      {/* ---------- 自动发现候选 ---------- */}
      {候选.length ? (
        <section className="x-设置卡">
          <div className="x-设置卡头">
            <div className="x-设置折叠文">
              <span className="x-设置卡题">发现的模型</span>
              <span className="x-设置卡说">{发现提示.length ? 发现提示.join('；') : '本机服务与已配置供应商中的可用模型。'}</span>
            </div>
            <div className="x-设置卡右">
              <button type="button" className="x-按钮 x-小钮" onClick={() => 设候选([])}>
                收起
              </button>
            </div>
          </div>
          <div className="x-设置卡体">
            <div className="x-中枢列表">
            {候选.map((项) => (
              <div key={项.id} className="x-中枢候选行">
                <div className="x-中枢供应商主">
                  <b>{项.名称}</b>
                  <span>{项.来源} · {项.baseUrl}</span>
                  <span className="x-中枢小字">{项.说明}{项.大小GB ? ` · ${项.大小GB} GB` : ''}</span>
                </div>
                <div className="x-中枢供应商操作">
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    disabled={项.已在库 || Boolean(忙)}
                    onClick={() =>
                      void 执行(
                        `候选:${项.id}`,
                        async () => {
                          const 供应商 = await 桥.模型中枢.保存供应商({
                            名称: 项.来源,
                            协议: 项.协议,
                            baseUrl: 项.baseUrl,
                            启用: true,
                            预设: 项.来源
                          })
                          const 命中 = 供应商.供应商列表.find((组) => 组.baseUrl === 项.baseUrl)
                          if (!命中) throw new Error('供应商创建失败')
                          await 桥.模型中枢.保存模型({
                            供应商id: 命中.id,
                            名称: 项.名称,
                            模型标识: 项.模型标识,
                            来源: 项.来源 === 'Ollama' || 项.来源 === 'LM Studio' ? '本地' : '云端',
                            用途: '通用',
                            上下文输入: 项.上下文 || 0
                          })
                          return { message: `已接入「${项.名称}」` }
                        },
                        '已接入'
                      )
                    }
                  >
                    {项.已在库 ? '已在库' : '接入'}
                  </button>
                </div>
              </div>
            ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* ---------- 高级 ---------- */}
      <section className="x-设置卡" data-折叠={高级开 ? '开' : '关'}>
        <div className="x-设置卡头">
          <div className="x-设置折叠文">
            <span className="x-设置卡题">高级</span>
            <span className="x-设置卡说">运行时路径、模型目录、诊断包；普通使用不需要改动。</span>
          </div>
          <div className="x-设置卡右">
            <button type="button" className="x-按钮 x-小钮" onClick={() => 设高级开(!高级开)}>
              {高级开 ? '收起' : '展开'}
            </button>
          </div>
        </div>
        {高级开 ? (
          <div className="x-设置卡体">
            <div className="x-中枢字段">
              <span>回退模型（按顺序尝试）</span>
              <div className="x-中枢操作行" style={{ marginTop: 0 }}>
                <select
                  value=""
                  disabled={Boolean(忙)}
                  onChange={(事件) => {
                    const id = 事件.target.value
                    事件.target.value = ''
                    if (id) void 保存回退([...回退列表, id])
                  }}
                >
                  <option value="">添加回退模型…</option>
                  {(概览?.模型列表 || [])
                    .filter((项) => 项.启用 && !回退列表.includes(项.id))
                    .map((项) => (
                      <option key={项.id} value={项.id}>
                        {项.名称}
                      </option>
                    ))}
                </select>
              </div>
              {回退列表.length === 0 ? (
                <span className="x-中枢小字">未设置。主模型连接或启动失败时不会自动切换。</span>
              ) : (
                回退列表.map((id, 索引) => {
                  const 模型 = 概览?.模型列表.find((项) => 项.id === id)
                  return (
                    <div key={id} className="x-中枢操作行" style={{ marginTop: 0 }}>
                      <span className="x-中枢小字">
                        {索引 + 1}. {模型?.名称 || '已删除的模型'}
                      </span>
                      <button
                        type="button"
                        className="x-按钮 x-小钮"
                        disabled={Boolean(忙) || 索引 === 0}
                        onClick={() => 移动回退(索引, -1)}
                      >
                        上移
                      </button>
                      <button
                        type="button"
                        className="x-按钮 x-小钮"
                        disabled={Boolean(忙) || 索引 === 回退列表.length - 1}
                        onClick={() => 移动回退(索引, 1)}
                      >
                        下移
                      </button>
                      <button
                        type="button"
                        className="x-按钮 x-小钮"
                        disabled={Boolean(忙)}
                        onClick={() => void 保存回退(回退列表.filter((项) => 项 !== id))}
                      >
                        移除
                      </button>
                    </div>
                  )
                })
              )}
            </div>
            <行
              标题="llama-server 路径"
              说明={运行时?.可执行 || '未找到；放到「资源/运行时/」或手动指定。'}
              控件={
                <button
                  type="button"
                  className="x-按钮 x-小钮"
                  disabled={Boolean(忙)}
                  onClick={() =>
                    void 执行('选择可执行', async () => {
                      const 路径 = await 桥.模型中枢.选择可执行()
                      if (!路径) return { message: '已取消' }
                      return 桥.模型中枢.设置可执行(路径)
                    })
                  }
                >
                  选择文件
                </button>
              }
            />
            <行
              标题="模型目录"
              说明="扫描已有 GGUF；也可以导入单个文件。"
              控件={
                <button
                  type="button"
                  className="x-按钮 x-小钮"
                  onClick={() =>
                    void 桥.模型中枢
                      .打开模型目录()
                      .catch((原因) => 提示(错误文本(原因), '错'))
                  }
                >
                  打开
                </button>
              }
            />
            <行
              标题="诊断包"
              说明="包含硬件、运行时、模型清单与运行日志尾部，便于排查。"
              控件={
                <button
                  type="button"
                  className="x-按钮 x-小钮"
                  disabled={Boolean(忙)}
                  onClick={() =>
                    void 执行(
                      '诊断包',
                      async () => {
                        const 文本 = await 桥.模型中枢.诊断包()
                        await 桥.交互.复制文本(文本)
                        return { message: '诊断包已复制到剪贴板' }
                      },
                      '诊断包已复制'
                    )
                  }
                >
                  {忙 === '诊断包' ? '生成中…' : '复制诊断包'}
                </button>
              }
            />
            <行
              标题="上下文与消息数"
              说明="模型每轮携带的最近消息条数，过多会变慢。"
              控件={<span className="x-中枢小字">由对话设置控制</span>}
            />
          </div>
        ) : null}
      </section>

      <section className="x-设置卡" hidden={视图 === '本地'}>
        <div className="x-设置卡头">
          <div className="x-设置折叠文">
            <span className="x-设置卡题">图像与视频生成</span>
            <span className="x-设置卡说">与对话模型分开配置；留空表示不启用该能力。</span>
          </div>
          <div className="x-设置卡右">
            <button type="button" className="x-按钮 x-小钮" onClick={() => 设媒体开(!媒体开)}>
              {媒体开 ? '收起' : '展开'}
            </button>
          </div>
        </div>
        {媒体开 && 媒体 ? (
          <div className="x-设置卡体">
            <label className="x-中枢字段">
              <span>图像接口地址</span>
              <input
                value={媒体.图像端点}
                onChange={(事件) => 设媒体({ ...媒体, 图像端点: 事件.target.value })}
                placeholder="https://ark.cn-beijing.volces.com/api/v3"
              />
            </label>
            <label className="x-中枢字段">
              <span>图像 API Key</span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={媒体.图像ApiKey}
                  onChange={(事件) => 设媒体({ ...媒体, 图像ApiKey: 事件.target.value })}
                  placeholder="已配置的 Key 不会显示；留空则不修改"
                />
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 桥.设置.清除密钥('图像ApiKey')}>
                  清除
                </button>
              </div>
            </label>
            <div className="x-中枢双栏">
              <label className="x-中枢字段">
                <span>图像模型</span>
                <input
                  value={媒体.图像模型}
                  onChange={(事件) => 设媒体({ ...媒体, 图像模型: 事件.target.value })}
                  placeholder="doubao-seedream-4-0 / dall-e-3"
                />
              </label>
              <label className="x-中枢字段">
                <span>默认尺寸</span>
                <input
                  value={媒体.图像尺寸}
                  onChange={(事件) => 设媒体({ ...媒体, 图像尺寸: 事件.target.value })}
                  placeholder="1024x1024"
                />
              </label>
            </div>
            <div className="x-中枢双栏">
              <label className="x-中枢字段">
                <span>视频协议</span>
                <select
                  value={媒体.视频协议}
                  onChange={(事件) => 设媒体({ ...媒体, 视频协议: 事件.target.value === 'ark' ? 'ark' : 'openai' })}
                >
                  <option value="openai">openai（/videos）</option>
                  <option value="ark">火山方舟（/contents/generations/tasks）</option>
                </select>
              </label>
              <label className="x-中枢字段">
                <span>视频接口地址</span>
                <input
                  value={媒体.视频端点}
                  onChange={(事件) => 设媒体({ ...媒体, 视频端点: 事件.target.value })}
                  placeholder="留空则不启用视频生成"
                />
              </label>
            </div>
            <label className="x-中枢字段">
              <span>视频 API Key</span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={媒体.视频ApiKey}
                  onChange={(事件) => 设媒体({ ...媒体, 视频ApiKey: 事件.target.value })}
                  placeholder="已配置的 Key 不会显示；留空则不修改"
                />
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 桥.设置.清除密钥('视频ApiKey')}>
                  清除
                </button>
              </div>
            </label>
            <div className="x-中枢操作行">
              <button
                type="button"
                className="x-按钮"
                data-主="是"
                onClick={() =>
                  void (async () => {
                    try {
                      await 桥.设置.保存({
                        图像端点: 媒体.图像端点,
                        图像ApiKey: 媒体.图像ApiKey,
                        图像模型: 媒体.图像模型,
                        图像尺寸: 媒体.图像尺寸,
                        视频协议: 媒体.视频协议,
                        视频端点: 媒体.视频端点,
                        视频ApiKey: 媒体.视频ApiKey
                      })
                      // 保存后立刻从内存里清掉刚输入的 Key，只有主进程保留密文
                      设媒体((旧) => (旧 ? { ...旧, 图像ApiKey: '', 视频ApiKey: '' } : 旧))
                      提示('图像与视频配置已保存', '成')
                    } catch (原因) {
                      提示(错误文本(原因), '错')
                    }
                  })()
                }
              >
                保存
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {供应商弹窗 ? (
        <供应商弹窗组件
          现有一键={一键}
          on关闭={() => 设供应商弹窗(false)}
          on完成={async () => {
            设供应商弹窗(false)
            await 刷新(true)
          }}
        />
      ) : null}

      {编辑模型 ? (
        <模型弹窗组件
          模型={编辑模型}
          供应商列表={概览?.供应商列表 || []}
          on关闭={() => 设编辑模型(null)}
          on完成={async () => {
            设编辑模型(null)
            await 刷新(true)
          }}
        />
      ) : null}

      {凭据弹窗 ? (
        <凭据弹窗组件
          供应商={凭据弹窗}
          on关闭={() => 设凭据弹窗(null)}
          on完成={async () => {
            设凭据弹窗(null)
            await 刷新(true)
          }}
        />
      ) : null}
    </div>
  )

  async function 删除模型(模型: 中枢模型) {
    const 确定 = await 确认(`删除模型「${模型.名称}」？本地文件不会被删除。`)
    if (!确定) return
    await 执行(`删除:${模型.id}`, () => 桥.模型中枢.删除模型(模型.id), '已删除')
  }

  async function 删除供应商(供应商: 中枢供应商) {
    const 确定 = await 确认(`删除供应商「${供应商.名称}」及其下的全部模型与凭据？`)
    if (!确定) return
    await 执行(`删除组:${供应商.id}`, () => 桥.模型中枢.删除供应商(供应商.id), '已删除')
  }
}

/* ---------------------------- 子组件 ---------------------------- */

/** 模型库里的供应商分组：默认折叠，点开展示该供应商的模型 */
function 模型分组(属性: {
  名称: string
  数量: number
  展开: boolean
  含当前: boolean
  on切换: () => void
  children: ReactNode
}) {
  return (
    <section className="x-中枢组" data-展开={属性.展开 ? '是' : '否'}>
      <button type="button" className="x-中枢组头" onClick={属性.on切换} aria-expanded={属性.展开}>
        <span className="x-中枢组箭" aria-hidden="true">▸</span>
        <span className="x-中枢组名">{属性.名称}</span>
        <span className="x-中枢组数">{属性.数量}</span>
        {属性.含当前 ? <span className="x-中枢组当前">含当前模型</span> : null}
      </button>
      {属性.展开 ? <div className="x-中枢组体">{属性.children}</div> : null}
    </section>
  )
}

function 模型行(属性: {
  模型: 中枢模型
  当前: boolean
  忙: string
  on设为当前: () => void
  on启停: () => void
  on检测: () => void
  on编辑: () => void
  on删除: () => void
}) {
  const 模型 = 属性.模型
  const 可对话 = 模型.来源 === '本地' || 是对话模型标识(模型.模型标识)
  return (
    <div className="x-中枢模型行" data-当前={属性.当前 ? '是' : '否'} data-停={模型.启用 ? '否' : '是'}>
      <div className="x-中枢模型徽" data-来源={模型.来源}>{模型.来源 === '本地' ? '本' : '云'}</div>
      <div className="x-中枢模型主">
        <div className="x-中枢模型名">
          {属性.当前 ? <span className="x-中枢当前标">当前</span> : null}
          {模型.名称}
          {!模型.启用 ? <span className="x-中枢小字">（已停用）</span> : null}
          {!可对话 ? <span className="x-中枢小字">（非对话端点）</span> : null}
        </div>
        <div className="x-中枢模型副">
          {模型.来源 === '本地' ? '本地' : 模型.供应商名称 || 模型.接口名}
          {模型.模型标识 && 模型.模型标识 !== 模型.名称 ? ` · ${模型.模型标识}` : ''}
          {模型.参数量 ? ` · ${模型.参数量}B` : ''}
          {模型.量化 ? ` · ${模型.量化}` : ''}
          {模型.上下文输入 ? ` · ${Math.round(模型.上下文输入 / 1024)}k` : ''}
        </div>
        <div className="x-中枢徽章行">
          <span className="x-中枢徽章" data-色={适配色(模型.适配)}>{模型.适配}</span>
          <span className="x-中枢徽章" data-色={健康色(模型.健康)}>{模型.健康}</span>
          {模型.工具调用 ? <span className="x-中枢徽章" data-色="蓝">工具</span> : null}
          {模型.图片输入 ? <span className="x-中枢徽章" data-色="紫">视觉</span> : null}
          {模型.推理模式 ? <span className="x-中枢徽章" data-色="黄">推理</span> : null}
          {模型.用途 !== '通用' ? <span className="x-中枢徽章" data-色="灰">{模型.用途}</span> : null}
          {模型.延迟ms ? <span className="x-中枢徽章" data-色="灰">{模型.延迟ms}ms</span> : null}
          {模型.今日tokens ? <span className="x-中枢徽章" data-色="灰">今日 {模型.今日tokens}</span> : null}
        </div>
        {模型.来源 === '本地' && !模型.文件存在 ? (
          <div className="x-中枢警告">模型文件已丢失：{模型.本地文件}</div>
        ) : null}
        {模型.来源 === '本地' ? <div className="x-中枢小字">{模型.适配说明}</div> : null}
      </div>
      <div className="x-中枢模型操作">
        <button type="button" className="x-按钮 x-小钮" disabled={属性.当前 || !可对话} onClick={属性.on设为当前}>
          {属性.当前 ? '当前' : 可对话 ? '设为当前' : '非对话'}
        </button>
        <button type="button" className="x-按钮 x-小钮" disabled={Boolean(属性.忙)} onClick={属性.on检测}>
          检测
        </button>
        <button type="button" className="x-按钮 x-小钮" onClick={属性.on编辑}>
          编辑
        </button>
        <button type="button" className="x-按钮 x-小钮" onClick={属性.on启停}>
          {属性.模型.启用 ? '停用' : '启用'}
        </button>
        <button type="button" className="x-按钮 x-小钮" data-危="是" onClick={属性.on删除}>
          删除
        </button>
      </div>
    </div>
  )
}

function 供应商弹窗组件(属性: {
  现有一键: 中枢一键设置 | undefined
  on关闭: () => void
  on完成: () => Promise<void>
}) {
  const [预设, 设预设] = useState<预设>(预设表[0])
  const [名称, 设名称] = useState(预设表[0].名称)
  const [协议, 设协议] = useState<中枢供应商协议>(预设表[0].协议)
  const [地址, 设地址] = useState(预设表[0].地址)
  const [密钥, 设密钥] = useState('')
  const [保存中, 设保存中] = useState(false)
  const [错误, 设错误] = useState('')
  const [模型列表, 设模型列表] = useState<string[]>([])
  const [选中, 设选中] = useState<Set<string>>(new Set())
  const [供应商id, 设供应商id] = useState('')

  const 选预设 = (项: 预设) => {
    设预设(项)
    设名称(项.名称)
    设协议(项.协议)
    设地址(项.地址)
    设模型列表([])
    设选中(new Set())
    设供应商id('')
  }

  const 保存 = async () => {
    if (保存中) return
    设保存中(true)
    设错误('')
    try {
      const 概览 = await 桥.模型中枢.保存供应商({
        名称: 名称.trim() || 预设.名称,
        协议,
        baseUrl: 地址.trim(),
        apiKey: 密钥.trim() || undefined,
        凭据名称: '默认凭据',
        预设: 预设.名称,
        启用: true
      })
      const 命中 = 概览.供应商列表.find((项) => 项.baseUrl.toLowerCase() === 地址.trim().toLowerCase())
      if (!命中) throw new Error('供应商保存后未找到')
      设供应商id(命中.id)
      if (协议 === 'openai' || 协议 === 'custom') {
        const 列表 = await 桥.模型中枢.拉取供应商模型(命中.id).catch(() => [])
        设模型列表(列表)
        设选中(new Set(列表.slice(0, 30)))
      }
    } catch (原因) {
      设错误(错误文本(原因))
    } finally {
      设保存中(false)
    }
  }

  const 完成 = async () => {
    if (保存中) return
    设保存中(true)
    设错误('')
    try {
      let 目标id = 供应商id
      if (!目标id) {
        const 概览 = await 桥.模型中枢.保存供应商({
          名称: 名称.trim() || 预设.名称,
          协议,
          baseUrl: 地址.trim(),
          apiKey: 密钥.trim() || undefined,
          凭据名称: '默认凭据',
          预设: 预设.名称,
          启用: true
        })
        目标id = 概览.供应商列表.find((项) => 项.baseUrl.toLowerCase() === 地址.trim().toLowerCase())?.id || ''
      }
      if (目标id) {
        for (const 标识 of 选中) {
          await 桥.模型中枢.保存模型({
            供应商id: 目标id,
            名称: 标识,
            模型标识: 标识,
            来源: '云端',
            用途: '通用'
          })
        }
        提示(选中.size ? `已添加 ${选中.size} 个模型` : '供应商已保存', '成')
      }
      await 属性.on完成()
    } catch (原因) {
      设错误(错误文本(原因))
    } finally {
      设保存中(false)
    }
  }

  return (
    <div className="x-中枢遮罩" onClick={属性.on关闭}>
      <div className="x-中枢弹窗" onClick={(事件) => 事件.stopPropagation()}>
        <div className="x-中枢弹窗头">
          <b>添加供应商</b>
          <button type="button" className="x-按钮 x-小钮" onClick={属性.on关闭}>关闭</button>
        </div>
        <div className="x-中枢预设组">
          {预设表.map((项) => (
            <button
              key={项.名称}
              type="button"
              className="x-中枢预设"
              data-选={预设.名称 === 项.名称 ? '是' : '否'}
              onClick={() => 选预设(项)}
            >
              {项.名称}
            </button>
          ))}
        </div>
        <label className="x-中枢字段">
          <span>名称</span>
          <input value={名称} onChange={(事件) => 设名称(事件.target.value)} placeholder="显示名称" />
        </label>
        <label className="x-中枢字段">
          <span>接口地址</span>
          <input value={地址} onChange={(事件) => 设地址(事件.target.value)} placeholder="https://…/v1" />
        </label>
        <label className="x-中枢字段">
          <span>API Key</span>
          <input
            type="password"
            value={密钥}
            onChange={(事件) => 设密钥(事件.target.value)}
            placeholder={协议 === 'ollama' || 协议 === 'lmstudio' ? '本机服务通常留空' : '只保存在本机'}
          />
        </label>
        {协议 === 'ollama' || 协议 === 'lmstudio' ? (
          <div className="x-中枢提示行">
            本机服务不需要 API Key；先在本机启动 {预设.名称} 并下载一个模型，再点下面的按钮读取。
          </div>
        ) : (
          <div className="x-中枢提示行">
            API Key 要去供应商控制台申请，不是登录密码。
            {申请入口表[预设.名称] ? (
              <>
                <a className="x-中枢外链" href={申请入口表[预设.名称].网址} target="_blank" rel="noreferrer">
                  打开{预设.名称}密钥页面 ↗
                </a>
                （{申请入口表[预设.名称].说明}，复制后粘贴到上面）
              </>
            ) : (
              '填你所用服务商控制台里生成的 Key。'
            )}
          </div>
        )}
        {错误 ? <div className="x-中枢警告">{错误}</div> : null}
        {模型列表.length ? (
          <div className="x-中枢选模型">
            <div className="x-中枢选模型头">
              <b>选择要接入的模型（{选中.size}/{模型列表.length}）</b>
              <button
                type="button"
                className="x-按钮 x-小钮"
                onClick={() => 设选中(选中.size === 模型列表.length ? new Set() : new Set(模型列表))}
              >
                {选中.size === 模型列表.length ? '全不选' : '全选'}
              </button>
            </div>
            <div className="x-中枢选模型体">
              {模型列表.map((标识) => (
                <label key={标识} className="x-中枢勾选">
                  <input
                    type="checkbox"
                    checked={选中.has(标识)}
                    onChange={(事件) => {
                      const 新集 = new Set(选中)
                      if (事件.target.checked) 新集.add(标识)
                      else 新集.delete(标识)
                      设选中(新集)
                    }}
                  />
                  {标识}
                </label>
              ))}
            </div>
          </div>
        ) : null}
        <div className="x-中枢弹窗脚">
          <button
            type="button"
            className="x-按钮"
            data-主={模型列表.length ? '否' : '是'}
            disabled={保存中 || !地址.trim()}
            onClick={() => void 保存()}
          >
            {保存中 ? '读取中…' : 模型列表.length ? '重新读取' : '保存并读取模型'}
          </button>
          {模型列表.length ? (
            <button type="button" className="x-按钮" data-主="是" disabled={保存中} onClick={() => void 完成()}>
              接入所选模型
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function 模型弹窗组件(属性: {
  模型: 中枢模型
  供应商列表: 中枢供应商[]
  on关闭: () => void
  on完成: () => Promise<void>
}) {
  const [名称, 设名称] = useState(属性.模型.名称)
  const [标识, 设标识] = useState(属性.模型.模型标识)
  const [用途, 设用途] = useState<中枢用途>(属性.模型.用途)
  const [供应商id, 设供应商id] = useState(属性.模型.供应商id)
  const [上下文, 设上下文] = useState(属性.模型.上下文输入)
  const [工具, 设工具] = useState(属性.模型.工具调用)
  const [视觉, 设视觉] = useState(属性.模型.图片输入)
  const [推理, 设推理] = useState(属性.模型.推理模式)
  const [支持JSON, 设支持JSON] = useState(属性.模型.支持JSON)
  const [支持流式, 设支持流式] = useState(属性.模型.支持流式)
  const [保存中, 设保存中] = useState(false)
  const [错误, 设错误] = useState('')

  const 保存 = async () => {
    if (保存中) return
    设保存中(true)
    设错误('')
    try {
      await 桥.模型中枢.保存模型({
        id: 属性.模型.id,
        供应商id: 属性.模型.来源 === '本地' ? 属性.模型.供应商id : 供应商id,
        名称: 名称.trim() || 标识.trim(),
        模型标识: 标识.trim(),
        来源: 属性.模型.来源,
        用途,
        启用: 属性.模型.启用,
        工具调用: 工具,
        图片输入: 视觉,
        推理模式: 推理,
        支持JSON,
        支持流式,
        上下文输入: 上下文,
        本地文件: 属性.模型.本地文件,
        投影文件: 属性.模型.投影文件,
        本地目录: 属性.模型.本地目录
      })
      await 属性.on完成()
    } catch (原因) {
      设错误(错误文本(原因))
    } finally {
      设保存中(false)
    }
  }

  return (
    <div className="x-中枢遮罩" onClick={属性.on关闭}>
      <div className="x-中枢弹窗" onClick={(事件) => 事件.stopPropagation()}>
        <div className="x-中枢弹窗头">
          <b>编辑模型</b>
          <button type="button" className="x-按钮 x-小钮" onClick={属性.on关闭}>关闭</button>
        </div>
        <label className="x-中枢字段">
          <span>显示名称</span>
          <input value={名称} onChange={(事件) => 设名称(事件.target.value)} />
        </label>
        <label className="x-中枢字段">
          <span>模型标识</span>
          <input value={标识} onChange={(事件) => 设标识(事件.target.value)} placeholder="接口里的 model 字段" />
        </label>
        {属性.模型.来源 === '云端' ? (
          <label className="x-中枢字段">
            <span>供应商</span>
            <select value={供应商id} onChange={(事件) => 设供应商id(事件.target.value)}>
              <option value="">选择供应商</option>
              {属性.供应商列表.map((项) => (
                <option key={项.id} value={项.id}>{项.名称}</option>
              ))}
            </select>
          </label>
        ) : (
          <div className="x-中枢字段只读">
            <span>本地文件</span>
            <code>{属性.模型.本地文件}</code>
          </div>
        )}
        <label className="x-中枢字段">
          <span>用途</span>
          <select value={用途} onChange={(事件) => 设用途(事件.target.value as 中枢用途)}>
            {用途项.map((项) => (
              <option key={项} value={项}>{项}</option>
            ))}
          </select>
        </label>
        <label className="x-中枢字段">
          <span>上下文</span>
          <input
            type="number"
            value={上下文}
            min={0}
            onChange={(事件) => 设上下文(Number(事件.target.value) || 0)}
            placeholder="0 表示自动"
          />
        </label>
        <div className="x-中枢开关组">
          <label><input type="checkbox" checked={工具} onChange={(事件) => 设工具(事件.target.checked)} /> 支持工具调用</label>
          <label><input type="checkbox" checked={视觉} onChange={(事件) => 设视觉(事件.target.checked)} /> 支持图片输入</label>
          <label><input type="checkbox" checked={推理} onChange={(事件) => 设推理(事件.target.checked)} /> 支持推理模式</label>
          <label><input type="checkbox" checked={支持JSON} onChange={(事件) => 设支持JSON(事件.target.checked)} /> 支持 JSON 输出</label>
          <label><input type="checkbox" checked={支持流式} onChange={(事件) => 设支持流式(事件.target.checked)} /> 支持流式输出</label>
        </div>
        {错误 ? <div className="x-中枢警告">{错误}</div> : null}
        <div className="x-中枢弹窗脚">
          <button type="button" className="x-按钮" onClick={属性.on关闭}>取消</button>
          <button type="button" className="x-按钮" data-主="是" disabled={保存中 || !标识.trim()} onClick={() => void 保存()}>
            {保存中 ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}

function 凭据弹窗组件(属性: {
  供应商: 中枢供应商
  on关闭: () => void
  on完成: () => Promise<void>
}) {
  const [凭据们, 设凭据们] = useState<Array<{ id: string; 名称: string; 掩码: string; 当前: boolean }>>([])
  const [名称, 设名称] = useState('默认凭据')
  const [密钥, 设密钥] = useState('')
  const [保存中, 设保存中] = useState(false)
  const [错误, 设错误] = useState('')

  const 读取 = async () => {
    try {
      const 列表 = await 桥.模型中枢.凭据列表(属性.供应商.id)
      设凭据们(列表.map((项) => ({ id: 项.id, 名称: 项.名称, 掩码: 项.掩码, 当前: 项.当前 })))
    } catch (原因) {
      设错误(错误文本(原因))
    }
  }

  useEffect(() => {
    void 读取()
  }, [])

  const 新增 = async () => {
    if (保存中 || !密钥.trim()) return
    设保存中(true)
    设错误('')
    try {
      await 桥.模型中枢.保存凭据({
        供应商id: 属性.供应商.id,
        名称: 名称.trim() || '默认凭据',
        apiKey: 密钥.trim(),
        设为当前: true
      })
      设密钥('')
      await 读取()
      提示('凭据已保存并设为当前', '成')
    } catch (原因) {
      设错误(错误文本(原因))
    } finally {
      设保存中(false)
    }
  }

  return (
    <div className="x-中枢遮罩" onClick={属性.on关闭}>
      <div className="x-中枢弹窗" onClick={(事件) => 事件.stopPropagation()}>
        <div className="x-中枢弹窗头">
          <b>凭据 · {属性.供应商.名称}</b>
          <button type="button" className="x-按钮 x-小钮" onClick={属性.on关闭}>关闭</button>
        </div>
        <div className="x-中枢小字">
          同一供应商可保存多条 Key；对话总是使用「当前」凭据。密钥只在本机加密保存。
        </div>
        {凭据们.length ? (
          <div className="x-中枢凭据组">
            {凭据们.map((项) => (
              <div key={项.id} className="x-中枢凭据行">
                <span>{项.名称} · {项.掩码}</span>
                <span className="x-中枢操作行" style={{ marginTop: 0 }}>
                  {项.当前 ? <span className="x-中枢徽章" data-色="绿">当前</span> : (
                    <button
                      type="button"
                      className="x-按钮 x-小钮"
                      disabled={保存中}
                      onClick={() =>
                        void (async () => {
                          try {
                            await 桥.模型中枢.切换凭据(属性.供应商.id, 项.id)
                            await 读取()
                          } catch (原因) {
                            设错误(错误文本(原因))
                          }
                        })()
                      }
                    >
                      切换
                    </button>
                  )}
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    data-危="是"
                    disabled={保存中}
                     onClick={() =>
                       void (async () => {
                         try {
                           const 确定 = await 确认(`删除凭据「${项.名称}」？`)
                            if (!确定) return
                            await 桥.模型中枢.删除凭据(属性.供应商.id, 项.id)
                            await 读取()
                          } catch (原因) {
                            设错误(错误文本(原因))
                          }
                        })()
                      }
                  >
                    删除
                  </button>
                </span>
              </div>
            ))}
          </div>
        ) : null}
        <label className="x-中枢字段">
          <span>凭据名称</span>
          <input value={名称} onChange={(事件) => 设名称(事件.target.value)} />
        </label>
        <label className="x-中枢字段">
          <span>API Key</span>
          <input type="password" value={密钥} onChange={(事件) => 设密钥(事件.target.value)} placeholder="粘贴新 Key，保存后立即生效" />
        </label>
        {错误 ? <div className="x-中枢警告">{错误}</div> : null}
        <div className="x-中枢弹窗脚">
          <button type="button" className="x-按钮" data-主="是" disabled={保存中 || !密钥.trim()} onClick={() => void 新增()}>
            {保存中 ? '保存中…' : '保存并设为当前'}
          </button>
        </div>
      </div>
    </div>
  )
}


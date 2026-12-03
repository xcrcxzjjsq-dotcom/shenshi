import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { 桥 } from '../接口/桥接'
import type { 连接测试结果, 模型库保存输入, 模型库条目, 模型库概览, 供应商信息 } from '../../共享/类型'
import { 错误文本 } from './反馈'
import { 确认 } from '../组件/确认框'
import { 模型悬停卡, 取悬停位置, type 悬停位置 } from './模型悬停卡'
import { 格式token, 格式余额 } from '../../共享/模型指标'

interface 预设 {
  id: string
  名称: string
  服务商: string
  baseUrl: string
  模型: string[]
  工具调用: boolean
  图片输入: boolean
  推理模式: boolean
  上下文输入: number
  上下文输出: number
}

/** 主流厂商预设：选提供商就带出接口地址、模型候选与能力标记，只补 Key 即可保存 */
export const 模型预设: 预设[] = [
  {
    id: 'ark',
    名称: '豆包 · 方舟',
    服务商: '豆包 · 方舟',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    模型: ['doubao-seed-2-1-pro-260915', 'doubao-seed-2-1-pro'],
    工具调用: true,
    图片输入: true,
    推理模式: true,
    上下文输入: 128000,
    上下文输出: 16384
  },
  {
    id: 'openai',
    名称: 'OpenAI',
    服务商: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    模型: ['gpt-5.1', 'gpt-4o'],
    工具调用: true,
    图片输入: true,
    推理模式: true,
    上下文输入: 128000,
    上下文输出: 16384
  },
  {
    id: 'deepseek',
    名称: 'DeepSeek',
    服务商: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    模型: ['deepseek-chat', 'deepseek-reasoner'],
    工具调用: true,
    图片输入: false,
    推理模式: true,
    上下文输入: 64000,
    上下文输出: 8192
  },
  {
    id: 'dashscope',
    名称: '通义千问',
    服务商: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    模型: ['qwen-plus', 'qwen-max'],
    工具调用: true,
    图片输入: true,
    推理模式: true,
    上下文输入: 128000,
    上下文输出: 8192
  },
  {
    id: 'zhipu',
    名称: '智谱 GLM',
    服务商: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    模型: ['glm-4.6', 'glm-4.5'],
    工具调用: true,
    图片输入: true,
    推理模式: true,
    上下文输入: 128000,
    上下文输出: 8192
  },
  {
    id: 'moonshot',
    名称: '月之暗面 Kimi',
    服务商: '月之暗面 Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    模型: ['kimi-k2-0905-preview', 'kimi-k2.5'],
    工具调用: true,
    图片输入: true,
    推理模式: true,
    上下文输入: 256000,
    上下文输出: 8192
  },
  {
    id: 'siliconflow',
    名称: '硅基流动',
    服务商: '硅基流动',
    baseUrl: 'https://api.siliconflow.cn/v1',
    模型: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen3-8B'],
    工具调用: true,
    图片输入: false,
    推理模式: false,
    上下文输入: 64000,
    上下文输出: 8192
  },
  {
    id: 'ollama',
    名称: 'Ollama（本机）',
    服务商: '本地模型',
    baseUrl: 'http://127.0.0.1:11434/v1',
    模型: ['qwen2.5:7b', 'llama3.1:8b'],
    工具调用: true,
    图片输入: false,
    推理模式: false,
    上下文输入: 32768,
    上下文输出: 4096
  }
]

export function 是本机模型地址(baseUrl: string): boolean {
  try {
    const 主机 = new URL(baseUrl).hostname.toLowerCase()
    return 主机 === 'localhost' || 主机 === '127.0.0.1' || 主机 === '::1' || 主机 === '[::1]'
  } catch {
    return false
  }
}

/** 未填接口地址、模型 ID，或云端模型没有 Key（本机服务除外）时视为未配置 */
export function 模型配置完整(模型: 模型库条目): boolean {
  const 模型id = String(模型.model || '').trim()
  if (!模型id) return false
  if (模型.模型来源 === '本地') return Boolean(模型.本地文件)
  const 地址 = String(模型.baseUrl || '').trim()
  if (!地址) return false
  if (是本机模型地址(地址)) return true
  return Boolean(模型.apiKey掩码 && 模型.apiKey掩码 !== '未设置')
}

const 未配置提示 = '当前自定义模型未配置接口地址或 API Key，请前往配置后使用'

export function 供应商标记(名称: string): { 字: string; 色: string } {
  const 原文 = String(名称 || '').toLowerCase()
  if (原文.includes('豆包') || 原文.includes('方舟')) return { 字: '豆', 色: '#2f7cf6' }
  if (原文.includes('openai')) return { 字: 'O', 色: '#111827' }
  if (原文.includes('deepseek')) return { 字: 'D', 色: '#12b76a' }
  if (原文.includes('通义') || 原文.includes('qwen')) return { 字: '通', 色: '#7c3aed' }
  if (原文.includes('智谱') || 原文.includes('glm')) return { 字: '智', 色: '#2563eb' }
  if (原文.includes('kimi') || 原文.includes('月之暗面')) return { 字: 'K', 色: '#111827' }
  if (原文.includes('硅基')) return { 字: '硅', 色: '#f59e0b' }
  if (原文.includes('ollama') || 原文.includes('本地')) return { 字: '本', 色: '#0f766e' }
  return { 字: '自', 色: '#64748b' }
}

function 供应商图标(名称: string) {
  const 标记 = 供应商标记(名称)
  return (
    <span className="x-模型供应商标" style={{ background: 标记.色 }} aria-hidden="true">
      {标记.字}
    </span>
  )
}

function 默认输入(初始?: 模型库条目 | null): 模型库保存输入 {
  return {
    id: 初始?.id,
    名称: 初始?.名称 || '',
    服务商: 初始?.服务商 || '自定义服务商',
    baseUrl: 初始?.baseUrl || '',
    model: 初始?.model || '',
    用途: 初始?.用途 || '',
    apiKey: '',
    启用: 初始?.启用 ?? true,
    模型来源: 初始?.模型来源 ?? '云端',
    运行器: 初始?.运行器 ?? '',
    modelPath: 初始?.modelPath || '',
    modelsPath: 初始?.modelsPath || '',
    modelHeaders: 初始?.modelHeaders || '',
    本地目录: 初始?.本地目录 || '',
    本地文件: 初始?.本地文件 || '',
    工具调用: 初始?.工具调用 ?? true,
    图片输入: 初始?.图片输入 ?? false,
    推理模式: 初始?.推理模式 ?? false,
    自定义协议: 初始?.自定义协议 ?? false,
    上下文输入: 初始?.上下文输入 || 0,
    上下文输出: 初始?.上下文输出 || 0,
    供应商预设: 初始?.供应商预设 || 'custom'
  }
}

export function 模型配置弹窗(属性: {
  open: boolean
  初始?: 模型库条目 | null
  on关闭: () => void
  on保存: (概览: 模型库概览) => void
}) {
  const [表单, 设表单] = useState<模型库保存输入>(() => 默认输入(属性.初始))
  const [设当前, 设设当前] = useState(false)
  const [显示Key, 设显示Key] = useState(false)
  const [错误, 设错误] = useState('')
  const [保存中, 设保存中] = useState(false)
  const [测试中, 设测试中] = useState(false)
  const [测试结果, 设测试结果] = useState<连接测试结果 | null>(null)

  useEffect(() => {
    if (!属性.open) return
    设表单(默认输入(属性.初始))
    设设当前(false)
    设显示Key(false)
    设错误('')
    设测试结果(null)
  }, [属性.open, 属性.初始?.id])

  if (!属性.open) return null

  const 选预设 = (id: string) => {
    const 预设 = 模型预设.find((项) => 项.id === id)
    if (!预设) {
      设表单((旧) => ({
        ...旧,
        供应商预设: 'custom',
        服务商: '自定义服务商',
        baseUrl: '',
        model: '',
        名称: 旧.模型来源 === '本地' ? 旧.名称 : '',
        工具调用: true,
        图片输入: false,
        推理模式: false,
        上下文输入: 0,
        上下文输出: 0
      }))
      return
    }
    设表单((旧) => ({
      ...旧,
      名称: 预设.模型[0] || '',
      供应商预设: 预设.id,
      服务商: 预设.服务商,
      baseUrl: 预设.baseUrl,
      model: 预设.模型[0] || '',
      工具调用: 预设.工具调用,
      图片输入: 预设.图片输入,
      推理模式: 预设.推理模式,
      上下文输入: 预设.上下文输入,
      上下文输出: 预设.上下文输出
    }))
  }

  const 提交 = async () => {
    if (表单.模型来源 === '本地' && !表单.名称.trim()) {
      设错误('请填写本地模型的显示名称')
      return
    }
    if (!表单.model.trim()) {
      设错误('请填写模型 ID')
      return
    }
    if (!表单.baseUrl.trim() && 表单.模型来源 !== '本地') {
      设错误('请填写接口地址')
      return
    }
    设保存中(true)
    设错误('')
    try {
      const 概览 = await 桥.模型库.保存(表单)
      const 目标 = 概览.模型列表.find(
        (项) =>
          项.id === 表单.id ||
          (项.baseUrl === 表单.baseUrl.trim() && 项.model === 表单.model.trim())
      )
      if (设当前 && 目标) {
        const 新概览 = await 桥.模型库.设为当前(目标.id)
        属性.on保存(新概览)
      } else {
        属性.on保存(概览)
      }
      属性.on关闭()
    } catch (原因) {
      设错误(错误文本(原因))
    } finally {
      设保存中(false)
    }
  }

  const 删除 = async () => {
    if (!表单.id) return
    if (!(await 确认(`确定删除「${表单.名称}」吗？删除后该模型不会再出现在对话选择器中。`, { 危险: true, 确认文字: '删除' }))) return
    设保存中(true)
    设错误('')
    try {
      const 概览 = await 桥.模型库.删除(表单.id)
      属性.on保存(概览)
      属性.on关闭()
    } catch (原因) {
      设错误(错误文本(原因))
    } finally {
      设保存中(false)
    }
  }

  const 测试连接 = async () => {
    if (测试中) return
    if (!表单.baseUrl.trim() && 表单.模型来源 !== '本地') {
      设错误('先填写接口地址再测试')
      return
    }
    if (!表单.model.trim()) {
      设错误('先填写模型 ID 再测试')
      return
    }
    设测试中(true)
    设错误('')
    设测试结果(null)
    try {
      const 结果 = await 桥.模型库.测试(表单)
      设测试结果(结果)
    } catch (原因) {
      设测试结果({ ok: false, message: 错误文本(原因) })
    } finally {
      设测试中(false)
    }
  }

  const 可选模型 = 模型预设.find((项) => 项.id === 表单.供应商预设)?.模型 || []

  return createPortal(
    <div className="x-模型弹窗遮罩" onClick={属性.on关闭}>
      <div className="x-模型弹窗" onClick={(事件) => 事件.stopPropagation()}>
        <div className="x-模型弹窗头">
          <div>
            <div className="x-模型弹窗标题">{表单.id ? '编辑模型' : '添加模型'}</div>
            <div className="x-模型弹窗副题">配置一个 OpenAI 兼容接口，保存后可在对话里直接切换。</div>
          </div>
          <button type="button" className="x-小钮" onClick={属性.on关闭} aria-label="关闭">
            ✕
          </button>
        </div>

        <div className="x-模型弹窗体">
          <div className="x-模型预设块">
            <div className="x-模型预设题">
              <span>供应商预设</span>
              <small>点一下自动填入接口地址和常用模型</small>
            </div>
            <div className="x-模型预设格">
              {模型预设.map((项) => (
                <button
                  type="button"
                  key={项.id}
                  className="x-模型预设卡"
                  data-选={表单.供应商预设 === 项.id ? '是' : '否'}
                  onClick={() => 选预设(项.id)}
                >
                  {项.名称}
                </button>
              ))}
              <button
                type="button"
                className="x-模型预设卡"
                data-选={表单.供应商预设 === 'custom' || !表单.供应商预设 ? '是' : '否'}
                onClick={() => 选预设('custom')}
              >
                自定义 API
              </button>
            </div>
          </div>

          <label className="x-模型字段">
            <span>{表单.模型来源 === '本地' ? '显示名称' : '模型名称'}</span>
            <input
              className="x-输入小"
              value={表单.名称}
              readOnly={表单.模型来源 !== '本地'}
              placeholder={表单.模型来源 === '本地' ? '例如 本地 Qwen' : '自动与供应商模型 ID 一致'}
              onChange={(事件) => 设表单((旧) => ({ ...旧, 名称: 事件.target.value }))}
            />
            {表单.模型来源 !== '本地' ? <small className="x-模型字段注">云端模型名称固定使用供应商返回的原始 ID，保留大小写。</small> : null}
          </label>

          <label className="x-模型字段">
            <span>接口地址</span>
            <input
              className="x-输入小"
              value={表单.baseUrl}
              placeholder="https://api.example.com/v1"
              onChange={(事件) => 设表单((旧) => ({ ...旧, baseUrl: 事件.target.value }))}
            />
          </label>

          <label className="x-模型字段">
            <span>API Key</span>
            <div className="x-模型密钥行">
              <input
                className="x-输入小"
                type={显示Key ? 'text' : 'password'}
                value={表单.apiKey || ''}
                placeholder={属性.初始?.apiKey掩码 && 属性.初始.apiKey掩码 !== '未设置' ? '已保存，留空保持不变' : '粘贴 API Key（本机 Ollama 可留空）'}
                onChange={(事件) => 设表单((旧) => ({ ...旧, apiKey: 事件.target.value }))}
              />
              <button type="button" className="x-小钮" onClick={() => 设显示Key((旧) => !旧)}>
                {显示Key ? '隐藏' : '显示'}
              </button>
            </div>
          </label>

          <label className="x-模型字段">
            <span>模型 ID</span>
            <input
              className="x-输入小"
              value={表单.model}
              list="神识模型候选"
              placeholder="例如 gpt-4o 或 qwen2.5:7b"
              onChange={(事件) => {
                const 值 = 事件.target.value
                设表单((旧) => ({
                  ...旧,
                  model: 值,
                  名称: 旧.模型来源 === '本地' ? 旧.名称 : 值
                }))
              }}
            />
            <datalist id="神识模型候选">
              {可选模型.map((项) => (
                <option key={项} value={项} />
              ))}
            </datalist>
          </label>

          <div className="x-模型高级标题">高级配置</div>

          <div className="x-模型能力格">
            <button
              type="button"
              className="x-模型能力"
              data-开={表单.工具调用 ? '是' : '否'}
              onClick={() => 设表单((旧) => ({ ...旧, 工具调用: !旧.工具调用 }))}
            >
              <span className="x-模型能力灯" />
              工具调用
            </button>
            <button
              type="button"
              className="x-模型能力"
              data-开={表单.图片输入 ? '是' : '否'}
              onClick={() => 设表单((旧) => ({ ...旧, 图片输入: !旧.图片输入 }))}
            >
              <span className="x-模型能力灯" />
              图片输入
            </button>
            <button
              type="button"
              className="x-模型能力"
              data-开={表单.推理模式 ? '是' : '否'}
              onClick={() => 设表单((旧) => ({ ...旧, 推理模式: !旧.推理模式 }))}
            >
              <span className="x-模型能力灯" />
              推理模式
            </button>
            <button
              type="button"
              className="x-模型能力"
              data-开={表单.自定义协议 ? '是' : '否'}
              onClick={() => 设表单((旧) => ({ ...旧, 自定义协议: !旧.自定义协议 }))}
            >
              <span className="x-模型能力灯" />
              自定义协议
            </button>
          </div>

          <div className="x-模型上下文">
            <div className="x-模型上下文行">
              <span>输入上下文</span>
              <input
                className="x-输入小"
                type="number"
                min={0}
                value={表单.上下文输入 || ''}
                placeholder="使用提供商默认值"
                onChange={(事件) => 设表单((旧) => ({ ...旧, 上下文输入: Number(事件.target.value) || 0 }))}
              />
              <div className="x-模型预设条">
                {[32768, 65536, 131072, 262144].map((值) => (
                  <button
                    type="button"
                    key={值}
                    className="x-模型预设钮"
                    data-选={表单.上下文输入 === 值 ? '是' : '否'}
                    onClick={() => 设表单((旧) => ({ ...旧, 上下文输入: 值 }))}
                  >
                    {值 / 1024}K
                  </button>
                ))}
              </div>
            </div>
            <div className="x-模型上下文行">
              <span>输出上下文</span>
              <input
                className="x-输入小"
                type="number"
                min={0}
                value={表单.上下文输出 || ''}
                placeholder="使用提供商默认值"
                onChange={(事件) => 设表单((旧) => ({ ...旧, 上下文输出: Number(事件.target.value) || 0 }))}
              />
              <div className="x-模型预设条">
                {[8192, 16384, 32768, 65536].map((值) => (
                  <button
                    type="button"
                    key={值}
                    className="x-模型预设钮"
                    data-选={表单.上下文输出 === 值 ? '是' : '否'}
                    onClick={() => 设表单((旧) => ({ ...旧, 上下文输出: 值 }))}
                  >
                    {值 / 1024}K
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="x-模型勾选组">
            <label className="x-模型勾选">
              <input type="checkbox" checked={设当前} onChange={(事件) => 设设当前(事件.target.checked)} />
              保存后设为当前对话模型
            </label>
            <label className="x-模型勾选">
              <input
                type="checkbox"
                checked={表单.启用 !== false}
                onChange={(事件) => 设表单((旧) => ({ ...旧, 启用: 事件.target.checked }))}
              />
              启用这个模型（停用后不出现在对话选择器）
            </label>
          </div>

          {测试结果 ? (
            <div className="x-模型测试果" data-ok={测试结果.ok ? '是' : '否'}>
              <b>{测试结果.ok ? '连接正常' : '连接失败'}</b>
              <span>{测试结果.message}</span>
            </div>
          ) : null}

          {错误 ? <div className="x-模型错误">{错误}</div> : null}
        </div>

        <div className="x-模型弹窗脚">
          <div className="x-模型脚左">
            {表单.id ? (
              <button type="button" className="x-小钮 x-危险" onClick={() => void 删除()} disabled={保存中 || 测试中}>
                删除
              </button>
            ) : null}
            <button type="button" className="x-小钮" onClick={() => void 测试连接()} disabled={保存中 || 测试中}>
              {测试中 ? '测试中…' : '测试连接'}
            </button>
          </div>
          <div className="x-模型脚右">
            <button type="button" className="x-小钮" onClick={属性.on关闭} disabled={保存中}>
              取消
            </button>
            <button type="button" className="x-小钮 x-主钮" onClick={() => void 提交()} disabled={保存中 || 测试中}>
              {保存中 ? '保存中…' : '保存'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.documentElement
  )
}

interface 选择供应商组 {
  key: string
  名称: string
  baseUrl: string
  模型: 模型库条目[]
  当前: boolean
  余额: 模型库条目['供应商余额'] | null
}

/** 对话选择器按供应商分组：先选供应商，再选这家供应商下的模型 */
function 选择分组(模型们: 模型库条目[], 供应商们: 供应商信息[]): 选择供应商组[] {
  const 分组 = new Map<string, 模型库条目[]>()
  const 已见 = new Map<string, string>()
  for (const 项 of 模型们
    .filter((模型) => 模型.启用 || 模型.状态 === '使用中')
    .sort((甲, 乙) => Number(乙.状态 === '使用中') - Number(甲.状态 === '使用中'))) {
    const key = 项.模型来源 === '本地' ? 'local://内置GGUF' : String(项.baseUrl || '').trim() || `未配置:${项.id}`
    if (项.模型来源 !== '本地') {
      const 型号 = `${key}::${项.model}`
      if (已见.has(型号)) continue
      已见.set(型号, 项.id)
    }
    const 列表 = 分组.get(key) || []
    列表.push(项)
    分组.set(key, 列表)
  }
  return Array.from(分组.entries()).map(([key, 列表]) => {
    const 本机 = key === 'local://内置GGUF'
    const 供应商 = 供应商们.find((项) => 项.baseUrl === key)
    return {
      key,
      名称: 本机 ? '本地 GGUF' : 供应商?.名称 || 列表[0]?.服务商 || '自定义供应商',
      baseUrl: key,
      模型: 列表.slice().sort((甲, 乙) =>
        Number(乙.状态 === '使用中') - Number(甲.状态 === '使用中') ||
        Number(乙.启用) - Number(甲.启用) ||
        甲.model.localeCompare(乙.model)
      ),
      当前: 列表.some((项) => 项.状态 === '使用中'),
      余额: 本机 ? null : 供应商?.余额 || 列表[0]?.供应商余额 || null
    }
  }).sort((甲, 乙) =>
    Number(乙.当前) - Number(甲.当前) ||
    甲.名称.localeCompare(乙.名称, 'zh-Hans-CN')
  )
}

function 余额短(组: 选择供应商组): string {
  if (!组.余额) return '本机模型'
  if (组.余额.状态 === '可用') return `余额 ${格式余额(组.余额.余额, 组.余额.币种)}`
  if (组.余额.状态 === '未查询') return '余额待查询'
  if (组.余额.状态 === '未配置') return '余额未配置'
  if (组.余额.状态 === '查询失败') return '余额查询失败'
  return '余额未提供'
}

/** 对话输入框旁的模型选择器：先选供应商，再选供应商下的模型 */
export function 模型快速选择(属性: {
  模型列表: 模型库条目[]
  供应商列表?: 供应商信息[]
  当前模型id: string
  on选择: (id: string) => void
  on去配置: (id?: string) => void
}) {
  const [开, 设开] = useState(false)
  const [实时, 设实时] = useState<模型库概览 | null>(null)
  const [选中key, 设选中key] = useState('')
  const [悬停, 设悬停] = useState<{ 项: 模型库条目; 位置: 悬停位置 } | null>(null)
  const [菜单位置, 设菜单位置] = useState<{ 左: number; 底: number; 宽: number } | null>(null)
  const 根 = useRef<HTMLDivElement>(null)
  const 钮 = useRef<HTMLButtonElement>(null)
  const 菜单 = useRef<HTMLDivElement>(null)
  const 轮询中 = useRef(false)
  const 模型们 = 实时?.模型列表 || 属性.模型列表
  const 供应商们 = 实时?.供应商列表 || 属性.供应商列表 || []
  const 组们 = 选择分组(模型们, 供应商们)
  const 当前 = 模型们.find((项) => 项.id === 属性.当前模型id) || 模型们.find((项) => 项.状态 === '使用中')
  const 当前组key = 当前 ? (当前.模型来源 === '本地' ? 'local://内置GGUF' : String(当前.baseUrl || '').trim()) : ''
  const 选中组 = 组们.find((组) => 组.key === 选中key) || 组们.find((组) => 组.key === 当前组key) || 组们[0] || null

  useEffect(() => {
    if (!开) return
    设选中key(当前组key)
    const 拉 = () => {
      if (轮询中.current) return
      轮询中.current = true
      void 桥.模型库.概览().then(设实时).catch(() => undefined).finally(() => { 轮询中.current = false })
    }
    拉()
    const 计时 = window.setInterval(() => {
      if (document.visibilityState === 'visible') 拉()
    }, 5000)
    return () => {
      window.clearInterval(计时)
      设悬停(null)
    }
  }, [开, 当前组key])

  useEffect(() => {
    if (!开 || !组们.some((组) => 组.key === 选中key)) {
      if (组们[0]) 设选中key(组们[0].key)
    }
  }, [开, 选中key, 组们.map((组) => 组.key).join('|')])

  useLayoutEffect(() => {
    if (!开) {
      设菜单位置(null)
      return
    }
    const 定位 = () => {
      const 卡 = 钮.current?.closest('.x-输入卡')?.getBoundingClientRect()
      const 视宽 = document.documentElement.clientWidth
      const 视高 = window.innerHeight
      if (!卡 || !钮.current) return
      const 宽 = Math.min(392, 卡.width - 16, 视宽 - 24)
      const 左界 = Math.max(12, 卡.left + 8)
      const 右界 = Math.min(视宽 - 12, 卡.right - 8)
      const 左 = Math.min(Math.max(钮.current.getBoundingClientRect().right - 宽, 左界), 右界 - 宽)
      设菜单位置({ 左, 底: 视高 - 卡.top + 8, 宽 })
    }
    定位()
    window.addEventListener('resize', 定位)
    window.addEventListener('scroll', 定位, true)
    return () => {
      window.removeEventListener('resize', 定位)
      window.removeEventListener('scroll', 定位, true)
    }
  }, [开])

  useEffect(() => {
    if (!开) return
    const 关 = (事件: MouseEvent) => {
      const 目标 = 事件.target as Node
      if (!根.current?.contains(目标) && !菜单.current?.contains(目标)) 设开(false)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设开(false)
    }
    window.addEventListener('mousedown', 关)
    window.addEventListener('keydown', 按键)
    return () => {
      window.removeEventListener('mousedown', 关)
      window.removeEventListener('keydown', 按键)
    }
  }, [开])

  const 显示悬停 = (项: 模型库条目, 事件: { currentTarget: HTMLElement }) => {
    设悬停({ 项, 位置: 取悬停位置(事件.currentTarget, 360, 290) })
  }

  return (
    <div className="x-模型选择器" ref={根}>
      <button type="button" className="x-模型选择钮" ref={钮} onClick={() => 设开((旧) => !旧)} aria-expanded={开} aria-haspopup="dialog">
        <span className="x-模型选择点" data-本地={当前?.模型来源 === '本地' ? '是' : '否'} />
        <span className="x-模型选择名">{当前?.名称 || '选择模型'}</span>
        <span className="x-模型选择箭头">{开 ? '▴' : '▾'}</span>
      </button>

      {开 && 菜单位置
        ? createPortal(
        <div
          ref={菜单}
          className="x-模型选择菜单 x-模型两级菜单"
          role="dialog"
          aria-label="切换模型"
          style={{ position: 'fixed', left: 菜单位置.左, bottom: 菜单位置.底, width: 菜单位置.宽 }}
        >
          <div className="x-模型选择头">
            <span>先选供应商</span>
            <button type="button" className="x-模型加入" onClick={() => 属性.on去配置()}>
              ＋ 添加
            </button>
          </div>
          {组们.length === 0 ? (
            <div className="x-模型选择空">还没有模型，先添加供应商并获取模型。</div>
          ) : (
            <>
              <div className="x-模型供应商条" role="tablist" aria-label="供应商">
                {组们.map((组) => (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={选中组?.key === 组.key}
                    key={组.key}
                    className="x-模型供应商钮"
                    data-选={选中组?.key === 组.key ? '是' : '否'}
                    data-当前={组.当前 ? '是' : '否'}
                    title={`${组.名称}：${组.模型.length} 个模型`}
                    onClick={() => { 设选中key(组.key); 设悬停(null) }}
                  >
                    <span className="x-模型供应商点名" />
                    <span className="x-模型供应商名">{组.名称}</span>
                    <span className="x-模型供应商数">{组.模型.length}</span>
                  </button>
                ))}
              </div>

              {选中组 ? (
                <div className="x-模型选择组头">
                  <div>
                    <b>{选中组.名称}</b>
                    <span>{选中组.模型.length} 个模型</span>
                  </div>
                  <small title={选中组.余额?.说明 || ''}>{余额短(选中组)}</small>
                </div>
              ) : null}

              <div className="x-模型选择列表">
                {(选中组?.模型 || []).map((项) => {
                  const 可用 = 模型配置完整(项)
                  const 当前项 = 项.id === (当前?.id || '')
                  return (
                    <div
                      key={项.id}
                      className="x-模型选择项"
                      data-当前={当前项 ? '是' : '否'}
                      data-可用={可用 ? '是' : '否'}
                      data-负载={项.实时.负载等级}
                      tabIndex={0}
                      title={可用 ? '点击切换；悬停查看用量与负载' : 未配置提示}
                      onPointerEnter={(事件) => 显示悬停(项, 事件)}
                      onPointerLeave={() => 设悬停(null)}
                      onFocus={(事件) => 显示悬停(项, 事件)}
                      onBlur={() => 设悬停(null)}
                      onClick={() => {
                        if (可用) {
                          属性.on选择(项.id)
                          设开(false)
                          设悬停(null)
                        }
                      }}
                    >
                      {供应商图标(项.服务商)}
                      <div className="x-模型选择文案">
                        <span className="x-模型选择标题">{项.名称}</span>
                        <span className="x-模型选择副题">
                          {项.实时.负载等级} · {项.额度?.剩余tokens != null
                            ? `剩 ${格式token(项.额度.剩余tokens)}`
                            : 项.额度?.剩余请求 != null
                              ? `剩 ${项.额度.剩余请求} 次`
                              : `今日 ${格式token(项.今日tokens)}`} · {项.实时.消耗速度.toFixed(1)} tok/分
                        </span>
                      </div>
                      {当前项 ? <span className="x-模型当前标">当前</span> : null}
                      {!可用 ? (
                        <>
                          <span className="x-模型异常" title={未配置提示}>!</span>
                          <button
                            type="button"
                            className="x-模型去配置"
                            onClick={(事件) => {
                              事件.stopPropagation()
                              属性.on去配置(项.id)
                              设开(false)
                            }}
                          >
                            前往配置
                          </button>
                        </>
                      ) : null}
                    </div>
                  )
                })}
              </div>
              {选中组 && 选中组.模型.length === 0 ? <div className="x-模型选择空">这个供应商下没有启用模型。</div> : null}
            </>
          )}
        </div>,
        document.body
      )
        : null}
      {悬停 ? <模型悬停卡 项={悬停.项} 位置={悬停.位置} /> : null}
    </div>
  )
}


import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'
import { 确认 } from '../组件/确认框'
import type {
  模型库概览,
  模型库条目,
  供应商信息,
  供应商模型,
  供应商模型选择,
  供应商保存输入,
  本地模型概览
} from '../../共享/类型'
import { 模型配置完整, 模型预设, 是本机模型地址, 供应商标记 } from './模型配置'
import { 模型悬停卡, 取悬停位置, type 悬停位置 } from './模型悬停卡'
import { 格式token, 格式余额 } from '../../共享/模型指标'

interface 供应商组 {
  baseUrl: string
  服务商: string
  供应商id: string
  模型: 模型库条目[]
  当前模型: 模型库条目 | null
  启用数: number
  完整数: number
  凭据们: 供应商信息['凭据们']
  当前凭据id: string
  余额: 供应商信息['余额']
  今日tokens: number
  近5分钟tokens: number
  活跃请求: number
  Key状态: '已配置' | '部分缺失' | '未配置' | '免鉴权'
}

interface 候选参数 {
  上下文输入: number
  上下文输出: number
  工具调用: boolean | null
  图片输入: boolean | null
  推理模式: boolean | null
  来源: '已保存' | '接口' | '预设' | '接口+预设' | '未返回'
}

interface 候选模型 {
  model: string
  名称: string
  已有?: 模型库条目
  启用: boolean
  参数: 候选参数
  接口命中: boolean
}

function 格式上下文(值: number): string {
  if (!值) return ''
  if (值 >= 1_000_000) return `${(值 / 1_000_000).toFixed(值 % 1_000_000 === 0 ? 0 : 1)}M`
  if (值 >= 1000) return `${Math.round(值 / 1000)}K`
  return `${值}`
}

function 解析供应商组(模型: 模型库条目[], 供应商列表: 供应商信息[] = []): 供应商组[] {
  const 分组 = new Map<string, 模型库条目[]>()
  for (const 项 of 模型) {
    if (项.模型来源 === '本地') continue
    const 地址 = String(项.baseUrl || '').trim()
    if (!地址) continue
    const 列表 = 分组.get(地址) || []
    列表.push(项)
    分组.set(地址, 列表)
  }
  return Array.from(分组.entries()).map(([baseUrl, 列表]) => {
    const 供应商 = 供应商列表.find((项) => 项.baseUrl === baseUrl)
    const 名称统计 = new Map<string, number>()
    for (const 项 of 列表) {
      const 名 = String(项.服务商 || '').trim() || '自定义供应商'
      名称统计.set(名, (名称统计.get(名) || 0) + 1)
    }
    const 服务商 = 供应商?.名称 || Array.from(名称统计.entries()).sort((甲, 乙) => 乙[1] - 甲[1])[0]?.[0] || '自定义供应商'
    const 凭据们 = 供应商?.凭据们 || []
    const 有Key数 = 凭据们.length > 0
      ? 凭据们.filter((项) => Boolean(项.密钥掩码 && 项.密钥掩码 !== '未设置')).length
      : 列表.filter((项) => Boolean(项.apiKey掩码 && 项.apiKey掩码 !== '未设置')).length
    const 本机 = 是本机模型地址(baseUrl)
    const Key状态: 供应商组['Key状态'] = 本机
      ? '免鉴权'
      : 有Key数 === 0
        ? '未配置'
        : 有Key数 < Math.max(1, 凭据们.length || 列表.length)
          ? '部分缺失'
          : '已配置'
    const 余额 = 供应商?.余额 || 列表[0]?.供应商余额 || {
      状态: '未查询' as const,
      来源: '',
      余额: null,
      币种: '',
      说明: '模型页会自动查询官方余额',
      查询时间: 0
    }
    return {
      baseUrl,
      服务商,
      供应商id: 供应商?.id || 列表[0]?.供应商id || '',
      模型: 列表,
      当前模型: 列表.find((项) => 项.状态 === '使用中') || null,
      启用数: 列表.filter((项) => 项.启用).length,
      完整数: 列表.filter((项) => 模型配置完整(项)).length,
      凭据们,
      当前凭据id: 供应商?.当前凭据id || '',
      余额,
      今日tokens: 列表.reduce((合, 项) => 合 + 项.今日tokens, 0),
      近5分钟tokens: 列表.reduce((合, 项) => 合 + 项.实时.近5分钟tokens, 0),
      活跃请求: 列表.reduce((合, 项) => 合 + 项.实时.活跃请求, 0),
      Key状态
    }
  }).sort((甲, 乙) => {
    const 甲当前 = 甲.当前模型 ? 1 : 0
    const 乙当前 = 乙.当前模型 ? 1 : 0
    return 乙当前 - 甲当前 || 乙.启用数 - 甲.启用数 || 甲.服务商.localeCompare(乙.服务商, 'zh-Hans-CN')
  })
}

function 模型缺陷(项: 模型库条目): string {
  if (项.模型来源 === '本地') {
    if (!String(项.本地文件 || '').trim()) return '缺少本地文件'
    if (!String(项.model || '').trim()) return '缺少模型 ID'
    return ''
  }
  if (!String(项.baseUrl || '').trim()) return '缺少接口地址'
  if (!String(项.model || '').trim()) return '缺少模型 ID'
  if (!是本机模型地址(项.baseUrl) && (!项.apiKey掩码 || 项.apiKey掩码 === '未设置')) return '缺少 API Key'
  return ''
}

function 能力摘要(项: 模型库条目): string {
  return [
    项.工具调用 ? '工具' : '',
    项.图片输入 ? '图片' : '',
    项.推理模式 ? '推理' : ''
  ].filter(Boolean).join('/')
}

function 默认候选(组: 供应商组 | null): 候选模型[] {
  if (!组) return []
  return 组.模型
    .map((项) => ({
      model: String(项.model || '').trim(),
      名称: 项.名称 || 项.model,
      已有: 项,
      启用: Boolean(项.启用),
      参数: {
        上下文输入: Number(项.上下文输入) || 0,
        上下文输出: Number(项.上下文输出) || 0,
        工具调用: Boolean(项.工具调用),
        图片输入: Boolean(项.图片输入),
        推理模式: Boolean(项.推理模式),
        来源: '已保存' as const
      },
      接口命中: false
    }))
    .filter((项) => Boolean(项.model))
}

function 新候选(项: 供应商模型, 预设: (typeof 模型预设)[number] | undefined, 启用 = false): 候选模型 {
  const 有接口 = 项.参数来源 === '接口'
  const 上下文输入 = 项.上下文输入 || 预设?.上下文输入 || 0
  const 上下文输出 = 项.上下文输出 || 预设?.上下文输出 || 0
  const 工具调用 = 项.工具调用 ?? 预设?.工具调用 ?? null
  const 图片输入 = 项.图片输入 ?? 预设?.图片输入 ?? null
  const 推理模式 = 项.推理模式 ?? 预设?.推理模式 ?? null
  const 来源: 候选参数['来源'] = 有接口
    ? (预设 && (项.上下文输入 === 0 || 项.上下文输出 === 0 || 项.工具调用 === null || 项.图片输入 === null || 项.推理模式 === null) ? '接口+预设' : '接口')
    : 预设 ? '预设' : '未返回'
  return {
    model: 项.model,
    名称: 项.model,
    启用,
    参数: { 上下文输入, 上下文输出, 工具调用, 图片输入, 推理模式, 来源 },
    接口命中: 有接口
  }
}

/* ------------------------------ 供应商库 ------------------------------ */

function 供应商凭据区(属性: {
  组: 供应商组
  刷新: () => Promise<void>
  提示: (类型: '成功' | '错误', 消息: string) => void
}) {
  const [名称, 设名称] = useState('')
  const [密钥, 设密钥] = useState('')
  const [添加中, 设添加中] = useState(false)
  const [切换中, 设切换中] = useState('')

  const 切换 = async (id: string) => {
    if (!属性.组.供应商id || id === 属性.组.当前凭据id || 切换中) return
    设切换中(id)
    try {
      await 桥.模型库.切换凭据({ providerId: 属性.组.供应商id, credentialId: id })
      await 属性.刷新()
      属性.提示('成功', '已切换供应商凭据')
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    } finally {
      设切换中('')
    }
  }

  const 删除 = async (id: string, 名称: string) => {
    if (!(await 确认(`确定删除凭据「${名称}」吗？使用它的模型会切到当前凭据。`, { 危险: true, 确认文字: '删除' }))) return
    try {
      await 桥.模型库.删除凭据(属性.组.供应商id, id)
      await 属性.刷新()
      属性.提示('成功', `已删除凭据「${名称}」`)
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    }
  }

  const 添加 = async () => {
    if (添加中) return
    if (!名称.trim() || !密钥.trim()) {
      属性.提示('错误', '凭据名称和 API Key 都不能为空')
      return
    }
    设添加中(true)
    try {
      await 桥.模型库.新增凭据({
        providerId: 属性.组.供应商id,
        名称: 名称.trim(),
        apiKey: 密钥.trim(),
        设为当前: true
      })
      设名称('')
      设密钥('')
      await 属性.刷新()
      属性.提示('成功', '已新增凭据并设为当前')
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    } finally {
      设添加中(false)
    }
  }

  return (
    <div className="x-供应商凭据区" onClick={(事件) => 事件.stopPropagation()}>
      <div className="x-供应商凭据头">
        <b>凭据</b>
        <span>同一供应商可保存多组 Key，切换后该供应商下所有模型立即生效。</span>
      </div>
      {属性.组.凭据们.length === 0 ? (
        <div className="x-供应商无模型">旧数据尚未迁移出凭据；保存一次供应商即可生成默认凭据。</div>
      ) : (
        <div className="x-供应商凭据列表">
          {属性.组.凭据们.map((项) => (
            <div className="x-供应商凭据条" data-当前={项.当前 ? '是' : '否'} key={项.id}>
              <span className="x-凭据单选" aria-hidden="true">{项.当前 ? '●' : '○'}</span>
              <span className="x-凭据名">{项.名称}</span>
              <span className="x-凭据掩码">{项.密钥掩码}</span>
              {项.当前 ? <span className="x-模型库当前">当前</span> : null}
              <button type="button" className="x-小钮" disabled={项.当前 || Boolean(切换中)} onClick={() => void 切换(项.id)}>
                {切换中 === 项.id ? '切换中…' : '使用'}
              </button>
              <button type="button" className="x-小钮 x-危险" disabled={属性.组.凭据们.length <= 1} onClick={() => void 删除(项.id, 项.名称)}>删除</button>
            </div>
          ))}
        </div>
      )}
      <div className="x-供应商凭据新增">
        <input value={名称} placeholder="凭据名称，例如“主账号”" onChange={(事件) => 设名称(事件.target.value)} />
        <input value={密钥} type="password" placeholder="新 API Key" onChange={(事件) => 设密钥(事件.target.value)} />
        <button type="button" className="x-按钮 x-小钮" disabled={添加中} onClick={() => void 添加()}>
          {添加中 ? '添加中…' : '新增凭据'}
        </button>
      </div>
    </div>
  )
}

export function 供应商模型库(属性: {
  概览: 模型库概览 | null
  导入中: boolean
  本地?: 本地模型概览 | null
  本地读取中: boolean
  本地读取错误: string
  本地登记中: boolean
  on导入本地: () => void
  on切换本地目录: () => Promise<void>
  on打开本地目录: () => void
  on全部登记: () => void
  on刷新本地: () => void
  on添加模型: () => void
  on编辑模型: (项: 模型库条目) => void
  刷新: () => Promise<void>
  提示: (类型: '成功' | '错误', 消息: string) => void
}) {
  const [关键词, 设关键词] = useState('')
  const [页, 设页] = useState<'云端' | '本地'>('云端')
  const [展开, 设展开] = useState<Set<string>>(() => new Set())
  const [删除确认, 设删除确认] = useState('')
  const [删除中, 设删除中] = useState('')
  const [弹窗开, 设弹窗开] = useState(false)
  const [编辑组, 设编辑组] = useState<供应商组 | null>(null)
  const [悬停, 设悬停] = useState<{ 项: 模型库条目; 位置: 悬停位置 } | null>(null)
  const 已定位 = useRef(false)
  const 刷新引用 = useRef(属性.刷新)
  刷新引用.current = 属性.刷新
  const 轮询中 = useRef(false)
  const 余额查询中 = useRef(false)

  // 模型页打开时每 5 秒刷新本机用量；余额每 60 秒查一次官方接口，页面隐藏时停止
  useEffect(() => {
    const 刷新用量 = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || 轮询中.current) return
      轮询中.current = true
      void 刷新引用.current().catch(() => undefined).finally(() => { 轮询中.current = false })
    }, 5000)
    const 刷新余额 = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || 余额查询中.current) return
      余额查询中.current = true
      void 桥.模型库.刷新余额()
        .then(() => 刷新引用.current())
        .catch(() => undefined)
        .finally(() => { 余额查询中.current = false })
    }, 60000)
    void 桥.模型库.刷新余额()
      .then(() => 刷新引用.current())
      .catch(() => undefined)
    return () => {
      window.clearInterval(刷新用量)
      window.clearInterval(刷新余额)
    }
  }, [])

  useEffect(() => {
    if (!悬停) return
    const 收起 = () => 设悬停(null)
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 收起()
    }
    window.addEventListener('scroll', 收起, true)
    window.addEventListener('resize', 收起)
    window.addEventListener('keydown', 按键)
    return () => {
      window.removeEventListener('scroll', 收起, true)
      window.removeEventListener('resize', 收起)
      window.removeEventListener('keydown', 按键)
    }
  }, [悬停])

  const 全部 = 属性.概览?.模型列表 || []
  const 云端 = 全部.filter((项) => 项.模型来源 !== '本地')
  const 本地 = 全部.filter((项) => 项.模型来源 === '本地')
  const 组们 = 解析供应商组(云端, 属性.概览?.供应商列表 || [])
  const 当前id = 属性.概览?.当前模型id || ''
  const 当前组 = 组们.find((组) => 组.当前模型?.id === 当前id)

  useEffect(() => {
    if (已定位.current || !当前组) return
    已定位.current = true
    设展开(new Set([当前组.baseUrl]))
  }, [当前组])

  const 查询 = 关键词.trim().toLowerCase()
  const 匹配组 = 组们.map((组) => {
    const 组元命中 = [组.服务商, 组.baseUrl, 组.Key状态]
      .join(' ')
      .toLowerCase()
      .includes(查询)
    const 模型 = 查询 && !组元命中
      ? 组.模型.filter((项) => [项.名称, 项.model, 项.apiKey掩码, 项.用途].join(' ').toLowerCase().includes(查询))
      : 组.模型
    return { 组, 模型, 命中: !查询 || 组元命中 || 模型.length > 0 }
  }).filter((项) => 项.命中)

  const 本地名命中 = Boolean(查询) && ['本地 GGUF', '内置运行器', '内置模型'].some((文本) => 文本.toLowerCase().includes(查询))
  const 匹配本地 = !查询 || 本地名命中
    ? 本地
    : 本地.filter((项) => [项.名称, 项.model, 项.本地文件, 项.用途].join(' ').toLowerCase().includes(查询))
  const 当前 = 全部.find((项) => 项.id === 当前id) || null

  const 刷新 = async () => {
    await 属性.刷新()
  }

  /** 剩余量只显示供应商真实返回；没有官方接口时明确写“未提供”，不拿本机额度冒充 */
  const 余额摘要 = (组: 供应商组): { 文: string; 态: string; 提: string } => {
    const 余额 = 组.余额
    if (余额.状态 === '可用') {
      return {
        文: `余额 ${格式余额(余额.余额, 余额.币种)}`,
        态: '可用',
        提: `${余额.说明} · ${余额.来源}${余额.查询时间 ? ` · ${new Date(余额.查询时间).toLocaleTimeString('zh-CN', { hour12: false })}` : ''}`
      }
    }
    if (余额.状态 === '查询失败') return { 文: '余额查询失败', 态: '失败', 提: 余额.说明 }
    if (余额.状态 === '未配置') return { 文: '余额未配置', 态: '未配置', 提: 余额.说明 }
    if (余额.状态 === '未查询') return { 文: '余额待查询', 态: '待查询', 提: 余额.说明 }
    return { 文: '余额未提供', 态: '未提供', 提: 余额.说明 || '供应商没有公开余额接口' }
  }

  const 使用项 = async (项: 模型库条目) => {
    设悬停(null)
    try {
      await 桥.模型库.设为当前(项.id)
      await 刷新()
      属性.提示('成功', `已切换到「${项.名称}」`)
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    }
  }

  const 删除供应商 = async (组: 供应商组) => {
    if (删除中) return
    设删除中(组.baseUrl)
    try {
      await 桥.模型库.删除供应商(组.baseUrl)
      await 刷新()
      设删除确认('')
      属性.提示('成功', `已删除供应商「${组.服务商}」`)
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    } finally {
      设删除中('')
    }
  }

  const 模型行 = (项: 模型库条目, 当前项: boolean) => {
    const 缺陷 = 模型缺陷(项)
    const 能力 = 能力摘要(项)
    const 上下文 = 格式上下文(Number(项.上下文输入) || 0)
    const 本机 = 项.模型来源 === '本地' || 是本机模型地址(项.baseUrl)
    const 负载 = 项.实时.负载等级
    const 速度 = 项.实时.消耗速度
    const 剩余 = 项.额度
      ? 项.额度.剩余tokens !== null
        ? `剩 ${格式token(项.额度.剩余tokens)} tokens`
        : 项.额度.剩余请求 !== null
          ? `剩 ${项.额度.剩余请求} 次请求`
          : ''
      : ''
    const 显示悬停 = (事件: { currentTarget: HTMLElement }) => {
      设悬停({ 项, 位置: 取悬停位置(事件.currentTarget) })
    }
    const 收起悬停 = () => 设悬停(null)
    return (
      <div
        key={项.id}
        className="x-模型库行"
        data-当前={当前项 ? '是' : '否'}
        data-停用={!项.启用 ? '是' : '否'}
        data-负载={负载}
        title="悬停查看用量与负载，点击编辑"
        tabIndex={0}
        onClick={() => { 设悬停(null); 属性.on编辑模型(项) }}
        onKeyDown={(事件) => {
          if (事件.key !== 'Enter' && 事件.key !== ' ') return
          事件.preventDefault()
          设悬停(null)
          属性.on编辑模型(项)
        }}
        onPointerEnter={显示悬停}
        onPointerLeave={收起悬停}
        onFocus={显示悬停}
        onBlur={收起悬停}
      >
        <span className="x-模型库图标" data-本地={项.模型来源 === '本地' ? '是' : '否'}>
          {项.模型来源 === '本地' ? '本' : 项.服务商.slice(0, 1) || '自'}
        </span>
        <div className="x-模型库文案">
          <div className="x-模型库名行">
            <span className="x-模型库名">{项.名称}</span>
            {当前项 ? <span className="x-模型库当前">当前</span> : null}
            {!项.启用 ? <span className="x-模型库停用">已停用</span> : null}
            {缺陷 ? <span className="x-模型库未配置">{缺陷}</span> : null}
            {本机 && 项.模型来源 !== '本地' ? <span className="x-模型库本机">本机</span> : null}
          </div>
          {项.模型来源 === '本地' && 项.model ? <span className="x-模型库副题">{项.model}</span> : null}
          <div className="x-模型库元行">
            {剩余 ? <span className="x-模型库元" data-额度="是" title="供应商响应头返回的剩余额度">{剩余}</span> : null}
            <span className="x-模型库元" data-主="是">今日 {格式token(项.今日tokens)}</span>
            <span className="x-模型库元">{速度.toFixed(1)} tok/分</span>
            <span className="x-模型库元" data-负载={负载}>{负载}{项.实时.活跃请求 > 0 ? ` · 进行中 ${项.实时.活跃请求}` : ''}</span>
            {上下文 ? <span className="x-模型库元" title="上下文输入预算">{上下文}</span> : null}
            {能力 ? <span className="x-模型库元" data-能="是">{能力}</span> : null}
          </div>
        </div>
        <div className="x-模型库操作" onClick={(事件) => 事件.stopPropagation()}>
          {!当前项 && !缺陷 && 项.启用 ? (
            <button type="button" className="x-小钮 x-模型用" onClick={() => void 使用项(项)}>使用</button>
          ) : null}
          <button type="button" className="x-小钮" onClick={() => { 设悬停(null); 属性.on编辑模型(项) }}>编辑</button>
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="x-模型库页">
        <div className="x-供应商搜索行 x-模型库搜索顶">
          <input
            className="x-模型搜"
            type="search"
            value={关键词}
            placeholder={页 === '云端' ? '搜供应商、接口地址或模型 ID' : '搜本地模型、文件或运行器'}
            aria-label={页 === '云端' ? '搜索云端模型' : '搜索本地模型'}
            onChange={(事件) => 设关键词(事件.target.value)}
          />
        </div>

        <div className="x-模型库页签" role="tablist" aria-label="模型来源">
          <button
            type="button"
            role="tab"
            aria-selected={页 === '云端'}
            className="x-模型库页签钮"
            data-选={页 === '云端' ? '是' : '否'}
            onClick={() => 设页('云端')}
          >
            云端模型
            <span>{组们.length} 个供应商 · {云端.length} 个模型</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={页 === '本地'}
            className="x-模型库页签钮"
            data-选={页 === '本地' ? '是' : '否'}
            onClick={() => 设页('本地')}
          >
            本地模型
            <span>{本地.length} 个模型</span>
          </button>
        </div>

        {页 === '云端' ? (
          <>
            <div className="x-供应商库工具条">
              <div className="x-供应商库统计">
                <span>当前：<b>{当前?.名称 || '未选择'}</b></span>
              </div>
              <div className="x-行组 x-供应商库按钮">
                {组们.length > 0 ? (
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    data-主="是"
                    onClick={() => { 设编辑组(null); 设弹窗开(true) }}
                  >
                    ＋ 添加供应商
                  </button>
                ) : null}
              </div>
            </div>

      {组们.length === 0 ? (
        <div className="x-设置空 x-供应商空态">
          <b>还没有云端供应商</b>
          <span>先添加供应商并填写接口地址与 Key，再获取它提供的模型列表。</span>
          <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={() => { 设编辑组(null); 设弹窗开(true) }}>添加第一个供应商</button>
        </div>
      ) : 匹配组.length === 0 ? (
        <div className="x-模型无果">
          <span>没有符合搜索的供应商或模型。</span>
          <button type="button" className="x-小钮" onClick={() => 设关键词('')}>清除搜索</button>
        </div>
      ) : (
        <div className="x-供应商列表">
          {匹配组.map(({ 组, 模型 }) => {
            const 展开本组 = Boolean(查询) || 展开.has(组.baseUrl)
            const 标记 = 供应商标记(组.服务商)
            const 余额 = 余额摘要(组)
            return (
              <div className="x-供应商卡" data-当前={组.当前模型 ? '是' : '否'} data-展开={展开本组 ? '是' : '否'} key={组.baseUrl}>
                <div
                  className="x-供应商头"
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    设展开((旧) => {
                      const 新 = new Set(旧)
                      if (新.has(组.baseUrl)) 新.delete(组.baseUrl)
                      else 新.add(组.baseUrl)
                      return 新
                    })
                  }}
                  onKeyDown={(事件) => {
                    if (事件.key !== 'Enter' && 事件.key !== ' ') return
                    事件.preventDefault()
                    事件.currentTarget.click()
                  }}
                >
                  <span className="x-供应商图标" style={{ background: 标记.色 }}>{标记.字}</span>
                  <div className="x-供应商主">
                    <div className="x-供应商名行">
                      <span className="x-供应商名">{组.服务商}</span>
                      {组.当前模型 ? <span className="x-模型库当前">当前供应商</span> : null}
                      <span className="x-供应商键" data-状态={组.Key状态}>{组.Key状态 === '免鉴权' ? '免鉴权' : `Key ${组.Key状态}`}</span>
                    </div>
                    <div className="x-供应商副行" title={组.baseUrl}>
                      <span className="x-供应商地址">{组.baseUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}</span>
                      <span>模型 {组.模型.length}</span>
                      <span className="x-供应商余额" data-态={余额.态} title={余额.提}>{余额.文}</span>
                      {组.完整数 < 组.模型.length ? <span data-警="是">缺配置 {组.模型.length - 组.完整数}</span> : null}
                    </div>
                    <div className="x-供应商副行 x-供应商实时">
                      <span>今日 {格式token(组.今日tokens)} tokens</span>
                      <span>近5分钟 {格式token(组.近5分钟tokens)}</span>
                      <span>进行中 {组.活跃请求}</span>
                    </div>
                  </div>
                  <div className="x-供应商操作" onClick={(事件) => 事件.stopPropagation()}>
                    <button type="button" className="x-小钮" onClick={() => { 设编辑组(组); 设弹窗开(true) }}>管理</button>
                    <button
                      type="button"
                      className="x-小钮 x-危险"
                      disabled={删除中 === 组.baseUrl}
                      onClick={() => 设删除确认(删除确认 === 组.baseUrl ? '' : 组.baseUrl)}
                    >
                      {删除中 === 组.baseUrl ? '删除中…' : '删除'}
                    </button>
                    <span className="x-供应商箭头" aria-hidden="true">{展开本组 ? '⌃' : '⌄'}</span>
                  </div>
                </div>
                {删除确认 === 组.baseUrl ? (
                  <div className="x-供应商删除确认">
                    <span>
                      删除「{组.服务商}」及 {组.模型.length} 个模型与 Key？
                      {组.模型.some((项) => 项.id === 当前id) ? '当前模型会被自动切换。' : ''}
                    </span>
                    <button
                      type="button"
                      className="x-小钮 x-危险"
                      disabled={删除中 === 组.baseUrl}
                      onClick={() => void 删除供应商(组)}
                    >
                      {删除中 === 组.baseUrl ? '删除中…' : '确认删除'}
                    </button>
                    <button type="button" className="x-小钮" disabled={删除中 === 组.baseUrl} onClick={() => 设删除确认('')}>取消</button>
                  </div>
                ) : null}
                {展开本组 ? (
                  <div className="x-供应商模型区">
                    {组.凭据们.length > 0 ? (
                      <供应商凭据区 组={组} 刷新={刷新} 提示={属性.提示} />
                    ) : null}
                    {模型.length === 0 ? (
                      <div className="x-供应商无模型">这个供应商下没有符合搜索的模型。</div>
                    ) : (
                      <div className="x-供应商模型列表">
                        {模型
                          .slice()
                          .sort((甲, 乙) => Number(乙.状态 === '使用中') - Number(甲.状态 === '使用中') || Number(乙.启用) - Number(甲.启用) || 甲.名称.localeCompare(乙.名称, 'zh-Hans-CN'))
                          .map((项) => 模型行(项, 项.id === 当前id))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
          </>
        ) : (
          <>
            <div className="x-供应商库工具条">
              <div className="x-供应商库统计">
                <span>已登记 <b>{本地.length}</b> 个</span>
                <span><b>{本地.filter((项) => 项.启用).length}</b> 个启用</span>
                <span>运行器 <b>{属性.本地?.运行时?.已加载名称 || 属性.本地?.运行时?.后端 || '未启动'}</b></span>
              </div>
              <div className="x-行组 x-供应商库按钮">
                <button type="button" className="x-按钮 x-小钮" onClick={属性.on添加模型}>手动添加模型</button>
                <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={属性.on导入本地} disabled={属性.导入中}>
                  {属性.导入中 ? '导入中…' : '导入 GGUF'}
                </button>
              </div>
            </div>

            <div className="x-供应商卡 x-供应商本地卡">
              <div className="x-本地模型头">
                <span className="x-供应商图标" style={{ background: '#0f766e' }}>本</span>
                <div className="x-供应商主">
                  <div className="x-供应商名行">
                    <span className="x-供应商名">本地 GGUF</span>
                    <span className="x-供应商键" data-状态="免鉴权">内置运行器</span>
                  </div>
                  <div className="x-供应商副行">
                    <span>{本地.length} 个本地模型</span>
                    <span>{本地.filter((项) => 项.启用).length} 个已启用</span>
                    {属性.本地?.待登记.length ? <span data-警="是">待登记 {属性.本地.待登记.length}</span> : null}
                  </div>
                </div>
              </div>
              <div className="x-供应商模型区">
                <div className="x-本地目录行">
                  <span>模型目录</span>
                  <b title={属性.本地?.根目录 || '未设置'}>{属性.本地?.根目录 || (属性.本地读取中 ? '读取中…' : '未设置')}</b>
                  <button type="button" className="x-小钮" onClick={() => void 属性.on切换本地目录()}>切换目录</button>
                  <button type="button" className="x-小钮" onClick={属性.on打开本地目录}>打开目录</button>
                </div>
                {属性.本地读取错误 ? (
                  <div className="x-设置读取提示" data-态="错">
                    <span>读取本地模型失败：{属性.本地读取错误}</span>
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.on刷新本地()}>重试</button>
                  </div>
                ) : null}
                {属性.本地 ? (
                  <>
                    <div className="x-本地模型摘要">
                      <div><span>已登记</span><b>{属性.本地.模型.length} 个</b></div>
                      <div><span>待登记文件</span><b>{属性.本地.待登记.length} 个</b></div>
                      <div><span>运行器</span><b>{属性.本地.运行时?.已加载名称 || 属性.本地.运行时?.后端 || '未启动'}</b></div>
                      <div><span>错误</span><b>{属性.本地.错误 || '无'}</b></div>
                    </div>
                    {属性.本地.待登记.length > 0 ? (
                      <div className="x-本地待登记">
                        <div>
                          <b>发现 {属性.本地.待登记.length} 个未登记的 GGUF</b>
                          <span>{属性.本地.待登记.slice(0, 3).map((文件) => 文件.文件名).join('、')}{属性.本地.待登记.length > 3 ? ' 等' : ''}</span>
                        </div>
                        <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={属性.本地登记中} onClick={属性.on全部登记}>
                          {属性.本地登记中 ? '登记中…' : '全部登记'}
                        </button>
                      </div>
                    ) : null}
                  </>
                ) : null}
                {匹配本地.length === 0 ? (
                  <div className="x-供应商无模型">
                    {本地.length === 0 ? '还没有导入本地 GGUF；导入后由内置运行器直接加载。' : '没有符合搜索的本地模型。'}
                    {本地.length > 0 ? <button type="button" className="x-小钮" onClick={() => 设关键词('')}>清除搜索</button> : null}
                  </div>
                ) : (
                  <div className="x-供应商模型列表">
                    {匹配本地.map((项) => 模型行(项, 项.id === 当前id))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <供应商配置弹窗
        open={弹窗开}
        初始={编辑组}
        on关闭={() => { 设弹窗开(false); 设编辑组(null) }}
        on保存={async () => {
          设弹窗开(false)
          设编辑组(null)
          await 刷新()
          属性.提示('成功', '供应商与模型已保存')
        }}
      />
      {悬停 ? <模型悬停卡 项={悬停.项} 位置={悬停.位置} /> : null}
    </>
  )
}

/* ------------------------------ 供应商弹窗 ------------------------------ */

function 供应商配置弹窗(属性: {
  open: boolean
  初始: 供应商组 | null
  on关闭: () => void
  on保存: () => Promise<void> | void
}) {
  const [服务商, 设服务商] = useState('')
  const [baseUrl, 设BaseUrl] = useState('')
  const [apiKey, 设ApiKey] = useState('')
  const [显示Key, 设显示Key] = useState(false)
  const [预设id, 设预设id] = useState('custom')
  const [modelPath, 设ModelPath] = useState('')
  const [modelsPath, 设ModelsPath] = useState('')
  const [modelHeaders, 设ModelHeaders] = useState('')
  const [高级开, 设高级开] = useState(false)
  const [候选, 设候选] = useState<候选模型[]>([])
  const [搜索, 设搜索] = useState('')
  const [只看未接入, 设只看未接入] = useState(false)
  const [拉取中, 设拉取中] = useState(false)
  const [保存中, 设保存中] = useState(false)
  const [错误, 设错误] = useState('')
  const [消息, 设消息] = useState('')
  const [已拉取, 设已拉取] = useState(false)

  useEffect(() => {
    if (!属性.open) return
    const 组 = 属性.初始
    设服务商(组?.服务商 || '')
    设BaseUrl(组?.baseUrl || '')
    设ApiKey('')
    设显示Key(false)
    设预设id(组?.模型[0]?.供应商预设 || 'custom')
    设ModelPath(组?.模型[0]?.modelPath || '')
    设ModelsPath(组?.模型[0]?.modelsPath || '')
    设ModelHeaders(组?.模型[0]?.modelHeaders || '')
    设高级开(Boolean(组?.模型[0]?.modelPath || 组?.模型[0]?.modelsPath || 组?.模型[0]?.modelHeaders))
    设候选(默认候选(组))
    设搜索('')
    设只看未接入(false)
    设错误('')
    设消息(组 ? `已载入 ${组.模型.length} 个已接入模型；可重新获取接口列表或直接调整启用状态。` : '')
    设已拉取(false)
    设拉取中(false)
    设保存中(false)
  }, [属性.open, 属性.初始?.baseUrl])

  if (!属性.open) return null

  const 预设 = 模型预设.find((项) => 项.id === 预设id)
  const 已接入 = 候选.filter((项) => 项.已有).length
  const 已启用 = 候选.filter((项) => 项.已有 ? 项.启用 : false).length
  const 新选中 = 候选.filter((项) => !项.已有 && 项.启用).length
  const 查询 = 搜索.trim().toLowerCase()
  const 展示 = 候选
    .filter((项) => !只看未接入 || (!项.已有 && !项.启用))
    .filter((项) => !查询 || [项.model, 项.名称, 项.参数.来源].join(' ').toLowerCase().includes(查询))
    .slice()
    .sort((甲, 乙) => {
      const 甲层 = 甲.已有 ? (甲.启用 ? 0 : 1) : (甲.启用 ? 2 : 3)
      const 乙层 = 乙.已有 ? (乙.启用 ? 0 : 1) : (乙.启用 ? 2 : 3)
      return 甲层 - 乙层 || 甲.model.localeCompare(乙.model)
    })

  const 选预设 = (id: string) => {
    设预设id(id)
    const 项 = 模型预设.find((预设项) => 预设项.id === id)
    if (!项) return
    if (!属性.初始) {
      设服务商(项.服务商)
      设BaseUrl(项.baseUrl)
    }
  }

  const 拉取 = async () => {
    if (拉取中) return
    const 地址 = baseUrl.trim()
    if (!/^https?:\/\//i.test(地址)) {
      设错误('接口地址必须以 http:// 或 https:// 开头')
      return
    }
    设拉取中(true)
    设错误('')
    设消息('')
    try {
      const 结果 = await 桥.模型库.拉取供应商({
        服务商: 服务商.trim(),
        baseUrl: 地址,
        apiKey: apiKey.trim(),
        modelHeaders: modelHeaders.trim(),
        modelsPath: modelsPath.trim()
      })
      if (!结果.ok) {
        设错误(错误文本(结果.message))
        return
      }
      const 条目 = 结果.条目 && 结果.条目.length > 0
        ? 结果.条目
        : 结果.models.map((model) => ({
          model,
          名称: model,
          上下文输入: 0,
          上下文输出: 0,
          工具调用: null,
          图片输入: null,
          推理模式: null,
          参数来源: '未知' as const,
          归属: '',
          创建时间: 0
        }))
      const 当前预设 = 模型预设.find((项) => 项.id === 预设id)
      设候选((旧) => {
        const 旧映射 = new Map(旧.map((项) => [项.model, 项]))
        const 已回 = new Set(条目.map((项) => 项.model))
        const 新列表 = 条目.map((项) => {
          const 已有项 = 旧映射.get(项.model)
          if (已有项) {
            const 接口有值 = 项.参数来源 === '接口'
            if (!接口有值) return { ...已有项, 接口命中: false }
            return {
              ...已有项,
              接口命中: true,
              参数: {
                ...已有项.参数,
                上下文输入: 项.上下文输入 || 已有项.参数.上下文输入,
                上下文输出: 项.上下文输出 || 已有项.参数.上下文输出,
                工具调用: typeof 项.工具调用 === 'boolean' ? 项.工具调用 : 已有项.参数.工具调用,
                图片输入: typeof 项.图片输入 === 'boolean' ? 项.图片输入 : 已有项.参数.图片输入,
                推理模式: typeof 项.推理模式 === 'boolean' ? 项.推理模式 : 已有项.参数.推理模式,
                来源: '接口' as const
              }
            }
          }
          return 新候选(项, 当前预设, false)
        })
        for (const 项 of 旧) {
          if (已回.has(项.model)) continue
          if (项.已有 || 项.启用) 新列表.push(项)
        }
        return 新列表
      })
      设消息(结果.message)
      设已拉取(true)
    } catch (错误项) {
      设错误(错误文本(错误项))
    } finally {
      设拉取中(false)
    }
  }

  const 改候选 = (model: string, 改: Partial<候选模型>) => {
    设候选((旧) => 旧.map((项) => 项.model === model ? { ...项, ...改 } : 项))
  }

  const 全选新模型 = (开: boolean) => {
    设候选((旧) => 旧.map((项) => 项.已有 ? 项 : { ...项, 启用: 开 }))
  }

  const 保存 = async () => {
    if (保存中) return
    const 地址 = baseUrl.trim()
    if (!/^https?:\/\//i.test(地址)) {
      设错误('接口地址必须以 http:// 或 https:// 开头')
      return
    }
    const 选中 = 候选.filter((项) => 项.已有 || 项.启用)
    if (选中.length === 0) {
      设错误('至少接入一个模型后再保存')
      return
    }
    const 名称 = 服务商.trim() || 预设?.服务商 || '自定义供应商'
    const 模型: 供应商模型选择[] = 选中.map((项) => {
      if (项.已有) {
        return {
          model: 项.model,
          启用: 项.启用,
          工具调用: 项.参数.工具调用 === null ? undefined : 项.参数.工具调用,
          图片输入: 项.参数.图片输入 === null ? undefined : 项.参数.图片输入,
          推理模式: 项.参数.推理模式 === null ? undefined : 项.参数.推理模式,
          上下文输入: 项.参数.上下文输入 || undefined,
          上下文输出: 项.参数.上下文输出 || undefined
        }
      }
      return {
        model: 项.model,
        名称: 项.model,
        启用: true,
        工具调用: 项.参数.工具调用 === null ? undefined : 项.参数.工具调用,
        图片输入: 项.参数.图片输入 === null ? undefined : 项.参数.图片输入,
        推理模式: 项.参数.推理模式 === null ? undefined : 项.参数.推理模式,
        上下文输入: 项.参数.上下文输入 || undefined,
        上下文输出: 项.参数.上下文输出 || undefined
      }
    })
    const 输入: 供应商保存输入 = {
      服务商: 名称,
      baseUrl: 地址,
      apiKey: apiKey.trim(),
      模型,
      modelPath: modelPath.trim(),
      modelsPath: modelsPath.trim(),
      modelHeaders: modelHeaders.trim(),
      供应商预设: 预设?.id || 'custom'
    }
    设保存中(true)
    设错误('')
    try {
      await 桥.模型库.保存供应商(输入)
      await 属性.on保存()
    } catch (错误项) {
      设错误(错误文本(错误项))
    } finally {
      设保存中(false)
    }
  }

  const 模型候选行 = (项: 候选模型) => {
    const 上下文 = 格式上下文(项.参数.上下文输入)
    const 接口有值 = 项.参数.来源 === '接口' || 项.参数.来源 === '接口+预设'
    return (
      <label className="x-供应商候选" data-接入={项.已有 || 项.启用 ? '是' : '否'} data-已有={项.已有 ? '是' : '否'}>
        <input
          type="checkbox"
          checked={项.启用}
          onChange={(事件) => 改候选(项.model, { 启用: 事件.target.checked })}
        />
        <div className="x-供应商候选主">
          <div className="x-供应商候选名行">
            <span className="x-供应商候选名">{项.model}</span>
            {项.已有 ? <span className="x-供应商候选接入">已接入</span> : 项.启用 ? <span className="x-供应商候选新">待接入</span> : null}
            {项.接口命中 ? <span className="x-供应商候选来源" data-来源="接口">接口返回</span> : null}
          </div>
          <div className="x-供应商候选元">
            <span data-来源={项.参数.来源}>{项.参数.来源}</span>
            {上下文 ? <span>{上下文} 上下文</span> : <span>上下文未返回</span>}
            {项.参数.上下文输出 ? <span>输出 {格式上下文(项.参数.上下文输出)}</span> : null}
            {项.参数.工具调用 === true ? <span data-能="是">工具</span> : 项.参数.工具调用 === false && 接口有值 ? <span data-能="否">无工具</span> : null}
            {项.参数.图片输入 === true ? <span data-能="是">图片</span> : 项.参数.图片输入 === false && 接口有值 ? <span data-能="否">无图片</span> : null}
            {项.参数.推理模式 === true ? <span data-能="是">推理</span> : 项.参数.推理模式 === false && 接口有值 ? <span data-能="否">无推理</span> : null}
          </div>
        </div>
        {项.已有 ? <span className="x-供应商候选动作">{项.启用 ? '可停用' : '已停用'}</span> : <span className="x-供应商候选动作">{项.启用 ? '将新增' : '未选择'}</span>}
      </label>
    )
  }

  return createPortal(
    <div className="x-模型弹窗遮罩" onMouseDown={(事件) => { if (事件.target === 事件.currentTarget) 属性.on关闭() }}>
      <div className="x-模型弹窗 x-供应商弹窗" role="dialog" aria-modal="true" aria-label="供应商配置">
        <div className="x-模型弹窗头">
          <div>
            <div className="x-模型弹窗标题">{属性.初始 ? '管理供应商' : '添加供应商'}</div>
            <div className="x-模型弹窗副题">
              先接入供应商，再从它的 /models 拉取模型与接口实际返回的参数。
            </div>
          </div>
          <button type="button" className="x-小钮" onClick={属性.on关闭} disabled={保存中}>关闭</button>
        </div>
        <div className="x-模型弹窗体 x-供应商弹窗体">
          {!属性.初始 ? (
            <div className="x-模型预设条" role="tablist" aria-label="供应商预设">
              {模型预设.map((项) => (
                <button
                  type="button"
                  key={项.id}
                  className="x-模型预设钮"
                  data-选={预设id === 项.id ? '是' : '否'}
                  onClick={() => 选预设(项.id)}
                >
                  {项.名称}
                </button>
              ))}
              <button type="button" className="x-模型预设钮" data-选={预设id === 'custom' ? '是' : '否'} onClick={() => 选预设('custom')}>自定义</button>
            </div>
          ) : null}

          <div className="x-供应商表单">
            <label className="x-供应商字段">
              <span>供应商名称</span>
              <input value={服务商} placeholder="例如 豆包 · 方舟" onChange={(事件) => 设服务商(事件.target.value)} />
            </label>
            <label className="x-供应商字段 x-供应商地址字段">
              <span>接口地址 Base URL</span>
              <input value={baseUrl} placeholder="https://…/v1" spellCheck={false} onChange={(事件) => 设BaseUrl(事件.target.value)} />
            </label>
            <label className="x-供应商字段 x-供应商密钥字段">
              <span>API Key</span>
              <div className="x-供应商密钥行">
                <input
                  type={显示Key ? 'text' : 'password'}
                  value={apiKey}
                  placeholder={属性.初始?.模型.some((项) => Boolean(项.apiKey掩码 && 项.apiKey掩码 !== '未设置')) ? '已保存 Key，留空保持现有 Key' : '输入 Key；本机服务可留空'}
                  spellCheck={false}
                  onChange={(事件) => 设ApiKey(事件.target.value)}
                />
                <button type="button" className="x-小钮" onClick={() => 设显示Key(!显示Key)}>{显示Key ? '隐藏' : '显示'}</button>
              </div>
            </label>
          </div>

          <button type="button" className="x-供应商高级开关" onClick={() => 设高级开(!高级开)}>
            {高级开 ? '收起高级设置' : '高级设置：接口路径与请求头'}
          </button>
          {高级开 ? (
            <div className="x-供应商高级">
              <label className="x-供应商字段">
                <span>对话接口路径</span>
                <input value={modelPath} placeholder="/chat/completions；留空自动补全" onChange={(事件) => 设ModelPath(事件.target.value)} />
              </label>
              <label className="x-供应商字段">
                <span>模型列表路径</span>
                <input value={modelsPath} placeholder="/models；留空自动补全" onChange={(事件) => 设ModelsPath(事件.target.value)} />
              </label>
              <label className="x-供应商字段 x-供应商头字段">
                <span>自定义请求头 JSON</span>
                <input value={modelHeaders} placeholder='例如 {"X-Api-Version":"2024-01-01"}' spellCheck={false} onChange={(事件) => 设ModelHeaders(事件.target.value)} />
              </label>
            </div>
          ) : null}

          <div className="x-供应商探测">
            <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={拉取中 || 保存中} onClick={() => void 拉取()}>
              {拉取中 ? '正在获取…' : '获取模型列表及参数'}
            </button>
            <span className="x-供应商探测说明">
              {消息 || '供应商不提供 /models 时无法获取列表，可先在模型库里手动添加模型，再回来统一管理。'}
            </span>
          </div>

          {候选.length > 0 ? (
            <div className="x-供应商候选区">
              <div className="x-供应商候选工具">
                <span>已接入 {已接入} · 已启用 {已启用} · 新选中 {新选中} · 列表 {候选.length}</span>
                <div className="x-行组">
                  <button type="button" className="x-小钮" onClick={() => 全选新模型(true)}>全选新模型</button>
                  <button type="button" className="x-小钮" onClick={() => 全选新模型(false)}>清空新选</button>
                  <label className="x-供应商只看">
                    <input type="checkbox" checked={只看未接入} onChange={(事件) => 设只看未接入(事件.target.checked)} />
                    只看未接入
                  </label>
                  <input
                    className="x-模型搜 x-供应商候选搜"
                    type="search"
                    value={搜索}
                    placeholder="筛选模型 ID"
                    aria-label="筛选供应商模型"
                    onChange={(事件) => 设搜索(事件.target.value)}
                  />
                </div>
              </div>
              {展示.length === 0 ? (
                <div className="x-供应商无模型">{只看未接入 ? '没有未接入的模型。' : '没有符合筛选的模型。'}</div>
              ) : (
                <div className="x-供应商候选列表">
                  {展示.map(模型候选行)}
                </div>
              )}
            </div>
          ) : (
            <div className="x-供应商空态 x-供应商探测空">
              <b>{已拉取 ? '接口没有返回可接入的模型' : '还没有获取模型列表'}</b>
              <span>填写接口地址与 Key，点击“获取模型列表及参数”；接口返回多少模型就展示多少，不做猜测。</span>
            </div>
          )}

          {错误 ? <div className="x-供应商错误">{错误}</div> : null}
        </div>
        <div className="x-模型弹窗脚">
          <span className="x-供应商脚注">取消勾选已有模型会停用；取消勾选新模型则不会接入。</span>
          <div className="x-模型脚右">
            <button type="button" className="x-小钮" onClick={属性.on关闭} disabled={保存中}>取消</button>
            <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={保存中 || 拉取中 || 候选.length === 0} onClick={() => void 保存()}>
              {保存中 ? '保存中…' : '保存供应商'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

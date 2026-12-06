/**
 * 主窗口内的设置抽屉。
 *
 * 不再创建独立 BrowserWindow：设置从主窗口右侧滑入，覆盖主内容但保留底层页面；
 * 左侧三组导航 + 右侧内容区，所有修改即时保存并广播。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import { 卡, 行, 开关钮, 选择框, 分段, 读设置缓存, 写设置缓存, 读设置路径, 逐项默认上下文, 数字设置, 文本设置, 密钥设置, 写路径补丁, 设置入口 } from './设置/零件'
import { 设置弹窗 } from './设置/弹窗'
import { 本地工具卡, 自改造卡 } from './设置/服务卡'
import { 错误文本 } from './反馈'
import { 忽略全局键 } from './按键范围'
import { 确认 } from '../组件/确认框'
import { 提示 } from '../组件/提示框'
import { 加载失败, 载入占位 } from './状态块'
import type {
  应用设置,
  工具权限项,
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
  语音合成状态,
  审计统计,
  审计条目,
  审计校验结果,
  版本事件,
  规范条目
} from '../../共享/类型'
import { 模型中枢页 } from './模型中枢页'
import { 对话流设置 } from './对话流页'
import type { MCP连接日志项 } from '../../共享/推理'


import { 页面属性 } from './设置窗口-共享'
import { 规范卡 } from './设置窗口-基础'

export function 记忆页(属性: 页面属性) {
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
      <规范卡 />
      <卡 标题="长期记忆" 说明="召回解释测试只在这里；自动记忆开关与召回条数在「设置 → 对话」，记忆内容的新增、检索和删除在「知识 → 记忆」。">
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

const 搜索提供方名: Record<string, string> = {
  off: '已关闭',
  bingweb: '必应网页',
  duckduckgo: 'DuckDuckGo',
  searxng: 'SearXNG 自建',
  bing: '必应搜索 API',
  ark: '火山方舟联网'
}

export function 智能体页(属性: 页面属性) {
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
  const [预算开, 设预算开] = useState(false)
  const [搜索开, 设搜索开] = useState(false)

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
      <卡 标题="运行预算" 说明="单轮对话内 Agent 循环的硬上限；超限会自动停止调用工具并收尾。">
        <行
          标题="单轮上限"
          说明="最大步数、Token 与时长三项放在一起设置。"
          图标="数字"
          控件={
            <设置入口
              开={() => 设预算开(true)}
              摘要={`${Number(设.maxAgentSteps) > 0 ? `${设.maxAgentSteps} 步` : '步数不限'} · ${Number(设.智能体最大Token) > 0 ? `${Number(设.智能体最大Token).toLocaleString()} Token` : 'Token 不限'} · ${Number(设.智能体最大分钟) > 0 ? `${设.智能体最大分钟} 分钟` : '时长不限'}`}
            />
          }
        />
      </卡>
      <设置弹窗
        开={预算开}
        题="运行预算"
        说="单轮对话内 Agent 循环的硬上限；超限会自动停止调用工具并收尾。填 0 表示不单独限制该项（最大步数为 0 时仍有 500 步保险丝防止死循环）。"
        关={() => 设预算开(false)}
        底右={<button type="button" className="x-设弹钮" data-主="真" onClick={() => 设预算开(false)}>完成</button>}
      >
        <卡 标题="单轮硬上限" 说明="修改即时保存并生效。">
          <行 标题="最大步数" 说明="单轮 Agent 循环最多调用多少次模型/工具。0 表示不设上限，但仍受 500 步保险丝保护。" 控件={<数字设置 值={Number(设.maxAgentSteps)} 最小={0} 最大={200} 保存={(值) => void 属性.保存({ maxAgentSteps: 值 })} />} />
          <行 标题="单轮 Token 上限" 说明="填 0 不限制；设正数会在到达时自动停止本轮。上限 2,000,000。" 控件={<数字设置 值={Number(设.智能体最大Token || 0)} 最小={0} 最大={2000000} 步={1000} 宽={130} 保存={(值) => void 属性.保存({ 智能体最大Token: 值 })} />} />
          <行 标题="单轮时间上限（分钟）" 说明="填 0 不限制；设正数到达时自动停止本轮。上限 1,440 分钟（24 小时）。" 控件={<数字设置 值={Number(设.智能体最大分钟 || 0)} 最小={0} 最大={1440} 保存={(值) => void 属性.保存({ 智能体最大分钟: 值 })} />} />
        </卡>
      </设置弹窗>
      <卡 标题="联网搜索" 说明="AI 调用联网工具时的搜索后端与抓取上限；命令联网由内核固定放行，与这里的搜索后端互不影响。">
        <行
          标题="搜索后端与上限"
          说明="提供方、接口、超时、条数与抓取上限，统一在这里设置。"
          图标="网络"
          控件={
            <设置入口
              开={() => 设搜索开(true)}
              摘要={`${搜索提供方名[String(设.searchProvider || 'bingweb')] || '必应网页'} · ${Math.round(Number(设.searchTimeoutMs) / 1000)}s · ${设.searchMaxResults} 条`}
            />
          }
        />
      </卡>
      <设置弹窗
        开={搜索开}
        题="联网搜索"
        说="搜索后端、接口凭据与抓取上限；修改即时保存。命令联网由内核固定放行，不受这里影响。"
        关={() => 设搜索开(false)}
        底右={<button type="button" className="x-设弹钮" data-主="真" onClick={() => 设搜索开(false)}>完成</button>}
      >
      <卡 标题="搜索后端" 说明="必应网页与 DuckDuckGo 不需要 Key；其余需要填接口地址与 Key。">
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
          控件={
            <密钥设置
              已配置={Boolean(设.密钥已配置?.searchApiKey)}
              占位="留空则不发送鉴权"
              宽={260}
              保存={(值) => void 属性.保存({ searchApiKey: 值.trim() })}
              清除={() => {
                void 桥.设置.清除密钥('searchApiKey')
              }}
            />
          }
        />
        <行
          标题="搜索语言"
          说明="例如 zh-CN、en-US；影响结果排序。"
          控件={<文本设置 值={String(设.searchLanguage || '')} 占位="zh-CN" 宽={120} 保存={(值) => void 属性.保存({ searchLanguage: 值.trim().slice(0, 20) })} />}
        />
      </卡>
      <卡 标题="抓取与上限" 说明="单次搜索与单页抓取的限制；填得越大越占上下文。">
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
      </设置弹窗>
      <卡 标题="权限与确认">
        <行
          标题="新会话默认权限"
          说明="只读＝只能看文件与网页，不能改动任何内容；标准＝可读写文件、使用日常工具，但不能执行命令；高权限＝可执行命令与桌面操作。"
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
          标题="工具操作门槛（四档）"
          说明="逐次确认（默认）＝每次写入或执行前都问你；自动审批＝常规写入直接放行，执行命令、删除、桌面接管仍会确认；完全访问＝不再弹窗，但仍会拦截格式化磁盘等破坏性操作；ROOT＝关闭全部拦截，仅在隔离环境中临时使用。"
          控件={
            <选择框
              值={String(设.操作询问级别)}
              选项={[
                { 值: '始终', 名: '逐次确认（默认）' },
                { 值: '按需', 名: '自动审批（仅高风险确认）' },
                { 值: '全部', 名: '完全访问' },
                { 值: 'ROOT', 名: 'ROOT（关闭拦截，调试用）' }
              ]}
              改={(值) => void 属性.保存({ 操作询问级别: 值 as 应用设置['操作询问级别'] })}
            />
          }
        />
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


/**
 * 主窗口内的全窗口设置页。
 *
 * 不再创建独立 BrowserWindow：设置覆盖主内容并保留底层页面；
 * 左侧导航 + 右侧内容区，所有修改即时保存并广播。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import { 卡, 行, 开关钮, 选择框, 分段, 读设置缓存, 写设置缓存, 读设置路径, 逐项默认上下文, 数字设置, 文本设置, 密钥设置, 写路径补丁, 设置入口 } from './设置/零件'
import { 设置弹窗 } from './设置/弹窗'
import { 本地工具卡 } from './设置/服务卡'
import { 错误文本 } from './反馈'
import { 忽略全局键 } from './按键范围'
import { 提示 } from '../组件/提示框'
import { 加载失败, 载入占位 } from './状态块'
import type {
  应用设置,
  应用信息,
  数据根信息,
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
  语音合成状态,
  审计统计,
  审计条目,
  审计校验结果,
  版本事件
} from '../../共享/类型'
import { 模型中枢页 } from './模型中枢页'
import { 对话流设置 } from './对话流页'
import type { MCP连接日志项 } from '../../共享/推理'


import { 页面属性 } from './设置窗口-共享'

/* ------------------------------ 智能体 ------------------------------ */

interface MCP可视化项 {
  键: string
  原始: Record<string, unknown>
  名称: string
  传输: 'stdio' | 'http'
  命令: string
  参数: string
  地址: string
  允许互联网: boolean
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
        允许互联网: 记录.允许互联网 === true || 记录.allowInternet === true,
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
    for (const 键 of ['名称', '命令', '参数', '地址', '传输', '启用', '允许互联网', '联网', 'name', 'command', 'args', 'url', 'transport', 'enabled', 'allowInternet']) {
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
    基础.allowInternet = 项.允许互联网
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
  const 部分 = 属性.部分
  const 是 = (名: string) => !部分 || 部分 === 名
  const 认知设 = 设.认知 || { 记忆启用: true, 自动摘要: true, 自动验证: true, 上下文收据: true, 最大记忆条数: 80 }
  const [MCP提示, 设MCP提示] = useState('')
  const [MCP项们, 设MCP项们] = useState<MCP可视化项[]>([])
  const [MCP脏, 设MCP脏] = useState(false)
  const [MCP解析错误, 设MCP解析错误] = useState('')
  const [MCP保存中, 设MCP保存中] = useState(false)
  const [MCP日志, 设MCP日志] = useState<MCP连接日志项[]>([])
  const [日志载入, 设日志载入] = useState(false)
  const [测速中, 设测速中] = useState(false)
  const [测速, 设测速] = useState<{ 名: string; 文本: string } | null>(null)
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
      {是('进化与认知') ? (
        <>
      <卡 标题="进化" 说明="主软件内部的一个域，不是独立程序。闭环、快照、验证、基因与记忆链都在主进程进化域内完成。">
        <行
          标题="启用进化"
          说明="关闭后进化通道直接拒绝；任务/定时/编排仍可读取租约。"
          控件={
            <开关钮
              开={Boolean(设.进化?.启用)}
              改={(值) => void 属性.保存({ 进化: { ...设.进化, 启用: 值 } })}
            />
          }
        />
        <行
          标题="自动快照"
          说明="安全红线：闭环始终强制快照；这个开关只影响后续定时巡检是否自动开跑。"
          控件={
            <开关钮
              开={Boolean(设.进化?.自动快照)}
              改={(值) => void 属性.保存({ 进化: { ...设.进化, 自动快照: 值 } })}
            />
          }
        />
        <行
          标题="验证严格度"
          说明="标准：六段确定性门；严格：额外调用自改造.版本库做真实类型检查、构建与测试，耗时更长。"
          控件={
            <选择框
              值={设.进化?.验证严格度 || '标准'}
              选项={[
                { 值: '标准', 名: '标准（六段确定性门）' },
                { 值: '严格', 名: '严格（真实类型/构建/测试）' }
              ]}
              改={(值) => void 属性.保存({ 进化: { ...设.进化, 验证严格度: 值 === '严格' ? '严格' : '标准' } })}
            />
          }
        />
        <行
          标题="沙箱网络授权"
          说明="默认关闭；进化域不直接发网络请求，沙箱默认禁网、禁进程。"
          控件={
            <开关钮
              开={Boolean(设.进化?.沙箱网络)}
              改={(值) => void 属性.保存({ 进化: { ...设.进化, 沙箱网络: 值 } })}
            />
          }
        />
        <行
          标题="进化场候选预算"
          说明="一次并行生成并预检多少个候选；默认 3，最多 8。只让首个通过预检的候选进入完整闭环。"
          控件={
            <数字设置
              值={Number(设.进化?.候选预算) || 3}
              最小={1}
              最大={8}
              保存={(值) => void 属性.保存({ 进化: { ...设.进化, 候选预算: Math.max(1, Math.min(8, Math.trunc(值))) } })}
            />
          }
        />
        <行
          标题="闭环后回写源码根"
          说明="默认关闭：源码副本跑通就停在副本，保留人工复核；开启后闭环成功只把胜者候选的单个目标文件回写原始源码根，不做整树合并。"
          控件={
            <开关钮
              开={Boolean(设.进化?.回写源码根)}
              改={(值) => void 属性.保存({ 进化: { ...设.进化, 回写源码根: 值 } })}
            />
          }
        />
      </卡>
      <卡 标题="发布与回滚" 说明="进化成功后如何进入真实 release。构建、金丝雀、切换和回滚都在本机完成；默认建议模式只构建候选，等你确认后再切换。">
        <行
          标题="发布自治等级"
          说明="手动：只写发布队列不构建；建议：自动构建并跑金丝雀，停在待确认；自动：金丝雀通过后直接切换并观察，变差自动回滚。"
          控件={
            <选择框
              值={设.进化?.发布自治 || '建议'}
              选项={[
                { 值: '手动', 名: '手动（只入队）' },
                { 值: '建议', 名: '建议（构建后等确认）' },
                { 值: '自动', 名: '自动（通过即切换）' }
              ]}
              改={(值) =>
                void 属性.保存({
                  进化: {
                    ...设.进化,
                    发布自治: 值 === '自动' ? '自动' : 值 === '手动' ? '手动' : '建议'
                  }
                })
              }
            />
          }
        />
        <行
          标题="观察窗口"
          说明="切换后观察多少秒再采集任务指标；观察期内进程崩溃或指标变差会触发自动回滚（自动回滚开启时）。"
          控件={
            <数字设置
              值={Number(设.进化?.发布观察秒) || 600}
              最小={30}
              最大={86400}
              步={30}
              宽={100}
              保存={(值) =>
                void 属性.保存({ 进化: { ...设.进化, 发布观察秒: Math.max(30, Math.min(86400, Math.trunc(值))) } })
              }
            />
          }
        />
        <行
          标题="每日发布预算"
          说明="本机每天最多自动构建/发布多少次；手动触发和回滚不计入，防止自治循环反复构建。"
          控件={
            <数字设置
              值={Number(设.进化?.发布每日预算) || 3}
              最小={1}
              最大={20}
              宽={90}
              保存={(值) =>
                void 属性.保存({ 进化: { ...设.进化, 发布每日预算: Math.max(1, Math.min(20, Math.trunc(值))) } })
              }
            />
          }
        />
        <行
          标题="指标变差自动回滚"
          说明="只在观察期结束、新样本不少于 5 且成功率下降达到 5 个百分点时回滚；样本不足只记录，不伪造改善或变差。"
          控件={
            <开关钮
              开={设.进化?.发布自动回滚 !== false}
              改={(值) => void 属性.保存({ 进化: { ...设.进化, 发布自动回滚: 值 } })}
            />
          }
        />
        <行
          标题="发布根"
          说明="存放 releases、当前/上一个指针和启动器的目录；留空自动探测应用根下的 发布包/自治。"
          控件={
            <文本设置
              值={String(设.进化?.发布根 || '')}
              占位="留空自动探测，例如 D:\\软件建设\\神识\\原始软件\\发布包\\自治"
              宽={360}
              保存={(值) => void 属性.保存({ 进化: { ...设.进化, 发布根: 值.trim() } })}
            />
          }
        />
        <行
          标题="发布源码根"
          说明="构建候选使用的源码副本；留空使用 设置/数据/进化/源码副本/当前。该目录必须已有 package.json 和 node_modules，构建不会覆盖主项目。"
          控件={
            <文本设置
              值={String(设.进化?.发布源码根 || '')}
              占位="留空使用进化源码副本/当前"
              宽={360}
              保存={(值) => void 属性.保存({ 进化: { ...设.进化, 发布源码根: 值.trim() } })}
            />
          }
        />
      </卡>
      <卡 标题="认知运行时" 说明="任务完成前的证据核验、上下文收据与跨任务记忆。全部在本机 SQLite 中，可随时停用或删除。">
        <行
          标题="长期记忆"
          说明="成功任务提炼的可复用事实/流程；关闭后不再写入，也不会注入系统提示。"
          控件={
            <开关钮
              开={认知设.记忆启用 !== false}
              改={(值) => void 属性.保存({ 认知: { ...认知设, 记忆启用: 值 } })}
            />
          }
        />
        <行
          标题="模型摘要"
          说明="用当前模型把任务压缩成一条记忆；失败或超时会退回确定性摘要，不阻断任务。"
          控件={
            <开关钮
              开={认知设.自动摘要 !== false}
              改={(值) => void 属性.保存({ 认知: { ...认知设, 自动摘要: 值 } })}
            />
          }
        />
        <行
          标题="自动验证"
          说明="交付前检查工具证据、失败步骤、计划收束与验收项；未通过会给出提示，不伪造成功。"
          控件={
            <开关钮
              开={认知设.自动验证 !== false}
              改={(值) => void 属性.保存({ 认知: { ...认知设, 自动验证: 值 } })}
            />
          }
        />
        <行
          标题="上下文收据"
          说明="记录每次模型调用实际看到的系统提示段落与估算 token，用于解释上下文为什么这样组装。"
          控件={
            <开关钮
              开={认知设.上下文收据 !== false}
              改={(值) => void 属性.保存({ 认知: { ...认知设, 上下文收据: 值 } })}
            />
          }
        />
        <行
          标题="记忆容量"
          说明="最多保留多少条启用记忆；20–200 条，超出后按重要度和更新时间清理候选。"
          控件={
            <数字设置
              值={Number(认知设.最大记忆条数) || 80}
              最小={20}
              最大={200}
              宽={90}
              保存={(值) => void 属性.保存({ 认知: { ...认知设, 最大记忆条数: Math.max(20, Math.min(200, Math.trunc(值))) } })}
            />
          }
        />
      </卡>
        </>
      ) : null}

      {是('联网搜索') ? (
        <>
      <卡 标题="联网搜索" 说明="AI 调用联网工具时的搜索后端与抓取上限；命令是否联网由行为规则沙箱按命令类型判定，与这里的搜索后端互不影响。">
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
          标题="搜索后自动抓正文"
          说明="命中前几条时并行抓取正文，省掉一次 fetch_url；失败只影响该条。"
          控件={<开关钮 开={设.搜索自动抓正文 !== false} 改={(值) => void 属性.保存({ 搜索自动抓正文: 值 })} />}
        />
        <行
          标题="自动抓取条数"
          说明="1–5 条；越多越慢、越占上下文。"
          控件={<数字设置 值={Number(设.搜索自动抓正文条数 || 3)} 最小={1} 最大={5} 宽={90} 保存={(值) => void 属性.保存({ 搜索自动抓正文条数: 值 })} />}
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
        </>
      ) : null}

      {是('MCP 与沙盒') ? (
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
          说明="关闭后不连接任何 MCP 服务器；此开关只控制是否连接，不再联动其他权限。"
          控件={
            <开关钮
              开={Boolean(设.推理MCP启用 && 设.自有网关.权限.MCP服务器)}
              改={(值) => void 属性.保存({
                推理MCP启用: 值,
                自有网关: {
                  ...设.自有网关,
                  权限: { ...设.自有网关.权限, MCP服务器: 值 }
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
                    允许互联网: false,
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
          <div className="x-设置行说明">每个服务器可单独启停；stdio 填启动命令与参数，http 填服务地址。stdio 强制经 AppContainer/Job 执行沙箱启动，默认禁止联网，只有逐条打开“联网”才放行外联；启动器缺失直接拒绝，不会退回当前用户直跑；保存后会立即重载并显示连接结果。</div>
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
                    {项.传输 === 'stdio' ? (
                      <label className="x-MCP联网" title="默认禁止联网；仅在你确认该服务器需要访问外部 API 时开启">
                        <span>联网</span>
                        <开关钮 开={项.允许互联网} 改={(值) => 改项(项.键, { 允许互联网: 值 })} />
                      </label>
                    ) : null}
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
      ) : null}
    </>
  )
}

/* ------------------------------ 模型 ------------------------------ */



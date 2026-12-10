import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode
} from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { 消息, 任务模板, 工具调用请求, 推理行, 对话渲染项, 过程组数据, 过程步骤, 执行轨迹, 执行轨迹步骤, 会话分叉信息 } from '../../共享/类型'
import { 过程工具数, 过程耗时毫秒, 美化过程文本, 构建对话渲染项 } from '../../共享/过程聚合'
import {
  轨迹工具数,
  轨迹模型数,
  轨迹耗时毫秒,
  轨迹token文字,
  轨迹运行状态,
  分组轨迹阶段,
  索引轨迹工具,
  构建轨迹回放,
  构建轨迹泳道
} from '../../共享/执行轨迹'
import { 本地键, 写本地 } from './壳工具'
import { 代码块, 安全链接, 补齐流式围栏 } from './Markdown内容'
import { 加载失败 } from './状态块'
import { 交互内容 } from './交互内容'
import { 跟进推荐条 } from './跟进推荐'
import { 对话面空态 } from './对话面-空态'
import { 神识标识 } from './神识标识'

export interface 工具项 {
  id: string
  名: string
  状态: '运行' | '完成' | '失败'
  参数: string
  结果: string
  开始: number
  结束?: number
}

/** 工具英文名 → 中文显示名，列表外的直接原样 */
const 工具中文名映射: Record<string, string> = {
  read_file: '读取文件',
  write_file: '写入文件',
  append_file: '追加内容',
  delete_file: '删除文件',
  create_directory: '新建目录',
  list_directory: '列出目录',
  move_file: '移动文件',
  copy_file: '复制文件',
  run_command: '运行命令',
  coding_run: '运行代码',
  coding_write: '代码写入',
  coding_patch: '代码补丁',
  coding_patch_many: '批量补丁',
  coding_move: '代码移动',
  coding_delete: '代码删除',
  coding_search_replace: '搜索替换',
  web_search: '网络搜索',
  fetch_url: '抓取网页',
  grep_search: '搜索内容',
  glob_search: '匹配文件',
  knowledge_index: '索引知识',
  knowledge_search: '知识检索',
  task_create: '创建任务',
  task_step: '任务步骤',
  self_改造: '自我改造',
  desktop_click: '桌面点击',
  desktop_type: '桌面输入',
  desktop_screen: '桌面截图',
  browser_navigate: '浏览器导航',
  browser_click: '浏览器点击',
  browser_type: '浏览器输入',
  browser_screenshot: '浏览器截图',
}

function 取工具中文名(英文名: string): string {
  return 工具中文名映射[英文名] || 英文名
}

/** 英文状态 → 中文 */
function 取中文状态(状态: string): string {
  switch (状态) {
    case '运行中':
    case '运行':
      return '执行中'
    case '完成':
    case '已完成':
      return '完成'
    case '失败':
      return '失败'
    case '未执行':
      return '未执行'
    default:
      return 状态
  }
}

type 历史渲染项 =
  | 对话渲染项
  | { 类型: '工具组'; id: string; 调用: 工具调用请求[]; 结果: Record<string, 消息> }

export type 消息渲染项 = 历史渲染项 | { 类型: '工具'; id: string; 工具: 工具项 }

type 编辑状态 = { id: string; 值: string } | null

type 步骤分叉结果 = { ok: boolean; message?: string }
type 步骤分叉回调 = (运行id: string, 步骤id: string) => Promise<步骤分叉结果>

interface 消息操作属性 {
  忙: boolean
  显示思考过程: boolean
  编辑消息: 编辑状态
  on编辑消息: (值: 编辑状态) => void
  on提交编辑: () => void
  on填入: (文本: string) => void
  on发送: (文本: string) => void
  朗读中: boolean
  on朗读: (文本: string) => void
  on停止朗读: () => void
  复制了: string
  on复制消息: (id: string, 文本: string) => void
  on重新生成: () => void
  on去设置模型: () => void
  on撤回提问: (消息id: string) => void
  on删除回复: (消息id: string) => void
  on从这里分叉: (消息id: string) => void
  /** 从过程卡回放里的某一步创建分支；未接入时不显示入口 */
  on从步骤分叉?: 步骤分叉回调
  on导出会话: () => void
  on复制工具输出: (项: 工具项) => void
  on引用工具输出: (项: 工具项) => void
}

export type 消息状态 = 'pending' | 'streaming' | 'done' | 'error'

export interface MessageItemProps extends 消息操作属性 {
  项: 消息渲染项
  status?: 消息状态
  /** 该轮持久化执行轨迹；旧会话没有时自动回退到消息级聚合 */
  轨迹?: 执行轨迹
  可重新生成: boolean
  可撤回: boolean
  回退提问id: string
  思考展开: boolean
  on思考展开切换: (id: string) => void
  展开工具: string
  on展开工具切换: (id: string) => void
  工具全文: string
  on工具全文切换: (id: string) => void
  工具复制: string
  /** 同一轮的过程卡已经带有助手签名时，不再重复渲染最终回答的头像与时间 */
  隐藏签?: boolean
}

export interface ChatPanelProps extends 消息操作属性 {
  当前: string
  已载会话: string
  消息们: 消息[]
  消息读取错误: string
  on重试载入: () => void
  /** 库里还有比已加载更早的消息（首屏只取最近一段，更早的按需再取） */
  库里还有更早?: boolean
  on取更早?: () => void
  任务模板们: 任务模板[]
  显示工具调用: boolean
  显示聚合过程: boolean
  流: { 文本: string; 思考?: string; 推理: 推理行[] }
  工具记录: 工具项[]
  工具复制: string
  显示跟进推荐: boolean
  显示区块导航: boolean
  草稿为空: boolean
  任务总览数: number
  划词开: boolean
  on划词变化: (值: { x: number; y: number; 文本: string } | null) => void
  跟随底: MutableRefObject<boolean>
  恢复锁: MutableRefObject<boolean>
  /** 分支会话的来源提示；普通会话为空 */
  分叉信息?: 会话分叉信息 | null
}

function 消息时刻(时间?: number | null): string {
  if (!时间) return ''
  const 日 = new Date(时间)
  if (Number.isNaN(日.getTime())) return ''
  return `${String(日.getHours()).padStart(2, '0')}:${String(日.getMinutes()).padStart(2, '0')}`
}

/** 文本不变时不重新解析 Markdown，避免流式增量带动所有历史正文重算。 */
const 富文本 = memo(function 富文本(属性: { 文本: string; on引用?: (文本: string) => void }) {
  return (
    <div className="x-富文本">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: 安全链接,
          pre: ({ children }) => <代码块 on引用={属性.on引用}>{children}</代码块>
        }}
      >
        {属性.文本}
      </ReactMarkdown>
    </div>
  )
})

function 当前工具卡(属性: {
  项: 工具项
  展开工具: string
  on展开工具切换: (id: string) => void
  工具全文: string
  on工具全文切换: (id: string) => void
  工具复制: string
  on复制工具输出: (项: 工具项) => void
  on引用工具输出: (项: 工具项) => void
}) {
  const 项 = 属性.项
  const 展开 = 属性.展开工具 === 项.id
  const 中文名 = 取工具中文名(项.名)
  const 中文状态 = 取中文状态(项.状态)
  const 耗时 = 项.结束 ? `${((项.结束 - 项.开始) / 1000).toFixed(1)}s` : '进行中'
  return (
    <div className="x-工具行" data-状态={项.状态} data-区块id={项.id}>
      <button type="button" className="x-工具行头" onClick={() => 属性.on展开工具切换(项.id)}>
        <span className="x-导航点" />
        <span className="x-工具行名">{中文名}</span>
        <span className="x-工具行态">{中文状态} · {耗时}</span>
        <span className="x-工具行箭" aria-hidden="true">{展开 ? '><' : '<>'}</span>
      </button>
      {展开 ? (
        <div className="x-工具行体">
          <div className="x-工具体头">
            <span className="x-小字">参数</span>
          </div>
          <pre className="x-代码块">{项.参数}</pre>
          {项.结果 ? (
            <>
              <div className="x-工具体头">
                <span className="x-小字">
                  结果{项.结果.length > 600 ? `（共 ${项.结果.length} 字）` : ''}
                </span>
                <div className="x-工具作">
                  <button type="button" onClick={() => 属性.on复制工具输出(项)}>
                    {属性.工具复制 === 项.id ? '已复制' : '复制'}
                  </button>
                  <button type="button" onClick={() => 属性.on引用工具输出(项)}>
                    引用到对话
                  </button>
                  {项.结果.length > 600 ? (
                    <button type="button" onClick={() => 属性.on工具全文切换(项.id)}>
                      {属性.工具全文 === 项.id ? '收起' : '展开全文'}
                    </button>
                  ) : null}
                </div>
              </div>
              <pre className="x-代码块">{属性.工具全文 === 项.id ? 项.结果 : 项.结果.slice(0, 600)}</pre>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function 过程耗时文字(毫秒: number): string {
  if (!毫秒 || 毫秒 < 0) return ''
  if (毫秒 < 1000) return `${Math.max(1, Math.round(毫秒))}ms`
  const 秒 = 毫秒 / 1000
  if (秒 < 60) return `${秒.toFixed(1)}s`
  return `${Math.floor(秒 / 60)}分${Math.round(秒 % 60)}秒`
}

function 回放时刻文字(毫秒: number): string {
  if (!毫秒 || 毫秒 < 0) return '起点'
  if (毫秒 < 1000) return `+${Math.round(毫秒)}ms`
  const 秒 = 毫秒 / 1000
  if (秒 < 60) return `+${秒.toFixed(1)}s`
  return `+${Math.floor(秒 / 60)}分${Math.round(秒 % 60)}秒`
}

function 回放状态文字(状态: string): string {
  return 状态 === '运行' ? '执行中' : 状态 === '失败' ? '失败' : '完成'
}

/** P1 轨迹回放：按真实步骤前后走，详情只读，不重新执行任何工具 */
function 轨迹回放面板(属性: {
  轨迹: 执行轨迹
  可见: boolean
  on从步骤分叉?: 步骤分叉回调
}) {
  const 帧们 = useMemo(() => 构建轨迹回放(属性.轨迹), [属性.轨迹])
  const 并发图 = useMemo(() => 构建轨迹泳道(属性.轨迹), [属性.轨迹])
  const [当前, 设当前] = useState(0)
  const [播放, 设播放] = useState(false)
  const [分叉确认, 设分叉确认] = useState(false)
  const [分叉中, 设分叉中] = useState(false)
  const [分叉错误, 设分叉错误] = useState('')
  const 轨 = useRef<HTMLDivElement>(null)
  const 帧数 = 帧们.length
  const 序号 = Math.min(当前, Math.max(0, 帧数 - 1))
  const 当前帧 = 帧们[序号]

  useEffect(() => {
    设当前(0)
    设播放(false)
  }, [属性.轨迹.id])

  useEffect(() => {
    设分叉确认(false)
    设分叉错误('')
  }, [属性.轨迹.id, 序号])

  useEffect(() => {
    if (!属性.可见) 设播放(false)
  }, [属性.可见])

  useEffect(() => {
    if (!播放) return
    if (帧数 <= 1 || 序号 >= 帧数 - 1) {
      设播放(false)
      return
    }
    const 计时 = window.setTimeout(() => 设当前((值) => Math.min(值 + 1, 帧数 - 1)), 900)
    return () => window.clearTimeout(计时)
  }, [播放, 序号, 帧数])

  useEffect(() => {
    const 容器 = 轨.current
    if (!容器) return
    const 钮 = 容器.querySelector<HTMLElement>(`[data-回放序="${序号 + 1}"]`)
    if (!钮) return
    const 左 = 钮.offsetLeft
    const 右 = 左 + 钮.offsetWidth
    if (左 < 容器.scrollLeft) 容器.scrollTo({ left: Math.max(0, 左 - 8) })
    else if (右 > 容器.scrollLeft + 容器.clientWidth) 容器.scrollTo({ left: 右 - 容器.clientWidth + 8 })
  }, [序号])

  if (!帧数 || !当前帧) return null

  const 步骤 = 当前帧.步骤
  const 标题 = 当前帧.类型 === '模型' ? '模型推理' : 取工具中文名(步骤.工具 || 步骤.标题)
  const 参数题 = 当前帧.类型 === '模型' ? '输入' : '参数'
  const 结果题 = 当前帧.类型 === '模型' ? '输出' : '结果'
  const 截 = (文: string) => (文.length > 1800 ? `${文.slice(0, 1800)}\n…（共 ${文.length} 字）` : 文)
  const 参数文本 = 步骤.参数 ? 截(美化过程文本(步骤.参数)) : ''
  const 结果文本 = 步骤.结果 ? 截(美化过程文本(步骤.结果)) : ''

  const 上一步 = () => {
    设播放(false)
    设当前(Math.max(0, 序号 - 1))
  }
  const 下一步 = () => {
    设播放(false)
    设当前(Math.min(帧数 - 1, 序号 + 1))
  }
  const 切播放 = () => {
    if (播放) {
      设播放(false)
      return
    }
    if (序号 >= 帧数 - 1) 设当前(0)
    设播放(true)
  }
  const 可分叉 = Boolean(属性.on从步骤分叉) && 步骤.状态 !== '运行'
  const 打开分叉确认 = () => {
    设播放(false)
    设分叉错误('')
    设分叉确认(true)
  }
  const 创建分支 = async () => {
    if (!属性.on从步骤分叉 || !可分叉 || 分叉中) return
    设播放(false)
    设分叉中(true)
    设分叉错误('')
    try {
      const 结果 = await 属性.on从步骤分叉(属性.轨迹.id, 步骤.id)
      设分叉中(false)
      if (!结果.ok) {
        设分叉错误(结果.message || '创建分支失败')
        return
      }
      设分叉确认(false)
    } catch (错误) {
      设分叉中(false)
      设分叉错误(错误 instanceof Error ? 错误.message : String(错误))
    }
  }

  return (
    <div className="x-回放" data-轨迹id={属性.轨迹.id}>
      <div className="x-回放头">
        <span className="x-回放题">轨迹回放</span>
        <span className="x-回放计数">{序号 + 1} / {帧数}</span>
        {并发图.有并行 ? (
          <span className="x-回放并发" title="只读工具在同一批并发执行">并发 {并发图.并发数} 路</span>
        ) : null}
        <div className="x-回放控">
          <button type="button" onClick={上一步} disabled={分叉中 || 序号 === 0} aria-label="上一步">‹</button>
          <button type="button" onClick={切播放} disabled={分叉中} aria-pressed={播放} aria-label={播放 ? '暂停回放' : '播放回放'}>
            {播放 ? '暂停' : '播放'}
          </button>
          <button type="button" onClick={下一步} disabled={分叉中 || 序号 >= 帧数 - 1} aria-label="下一步">›</button>
        </div>
      </div>
      {并发图.有并行 ? (
        <div className="x-泳道" role="group" aria-label="并发执行时间线">
          <div className="x-泳道头">
            <span className="x-泳道题">并发时间线</span>
            <span className="x-泳道数">{并发图.并发数} 路 · {过程耗时文字(并发图.总时长)}</span>
          </div>
          <div className="x-泳道体">
            {并发图.泳道.map((道) => (
              <div className="x-泳道行" key={`泳道-${道.序号}`}>
                <span className="x-泳道标" aria-hidden="true">{道.序号}</span>
                <div className="x-泳道槽">
                  {道.片段.map((片) => {
                    const 名 = 片.类型 === '模型' ? '模型' : 取工具中文名(片.步骤.工具 || 片.步骤.标题)
                    const 时刻 = `${回放时刻文字(片.起)} → ${回放时刻文字(片.止)}`
                    return (
                      <button
                        key={`${片.步骤.id}_${片.帧序号}`}
                        type="button"
                        className="x-泳道片"
                        data-类型={片.类型}
                        data-当前={片.帧序号 === 序号 + 1 ? '是' : '否'}
                        style={{ left: `${片.左}%`, width: `${片.宽}%` }}
                        disabled={分叉中}
                        title={`第 ${片.帧序号} 帧 · ${名} · ${时刻}`}
                        aria-label={`第 ${片.帧序号} 帧，${名}，${时刻}`}
                        onClick={() => {
                          设播放(false)
                          设当前(片.帧序号 - 1)
                        }}
                      >
                        <span className="x-泳道片名">{片.帧序号} {名}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      <div className="x-回放轨" role="tablist" aria-label="轨迹步骤" ref={轨}>
        {帧们.map((帧) => (
          <button
            key={`${帧.步骤.id}_${帧.序号}`}
            type="button"
            role="tab"
            aria-selected={帧.序号 === 序号 + 1}
            className="x-回放帧"
            data-回放序={帧.序号}
            data-状态={帧.步骤.状态}
            disabled={分叉中}
            onClick={() => {
              设播放(false)
              设当前(帧.序号 - 1)
            }}
          >
            <span className="x-回放序">{帧.序号}</span>
            <span className="x-回放名">{帧.类型 === '模型' ? '模型' : 取工具中文名(帧.步骤.工具 || 帧.步骤.标题)}</span>
            <span className="x-回放点" aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="x-回放详">
        <div className="x-回放详头">
          <span className="x-回放详题">{标题}</span>
          <span className="x-回放详态" data-状态={步骤.状态}>{回放状态文字(步骤.状态)}</span>
          <span className="x-回放详时">
            {回放时刻文字(当前帧.距开始)}{当前帧.耗时 ? ` · ${过程耗时文字(当前帧.耗时)}` : ''}
          </span>
          {属性.on从步骤分叉 ? (
            <button
              type="button"
              className="x-回放分叉钮"
              onClick={打开分叉确认}
              disabled={!可分叉}
              title={可分叉 ? '复制到这一步的历史，创建新分支' : '这一步还在运行，完成后才能分叉'}
            >
              分叉
            </button>
          ) : null}
        </div>
        {分叉确认 ? (
          <div className="x-分支确认" role="group" aria-label="确认从当前步骤分叉">
            <div className="x-分支题">从第 {序号 + 1} 步创建分支</div>
            <div className="x-分支说">
              复制本轮提问到这一步的历史，工具不会重新执行。创建后直接接着输入即可。
            </div>
            <div className="x-分支作">
              <button
                type="button"
                onClick={() => {
                  设分叉确认(false)
                  设分叉错误('')
                }}
                disabled={分叉中}
              >
                取消
              </button>
              <button type="button" data-主="是" onClick={创建分支} disabled={分叉中 || !可分叉}>
                {分叉中 ? '创建中…' : '创建分支'}
              </button>
            </div>
            {分叉错误 ? <div className="x-分支错" role="alert">{分叉错误}</div> : null}
          </div>
        ) : null}
        {参数文本 ? (
          <>
            <div className="x-回放标">{参数题}</div>
            <pre className="x-回放码">{参数文本}</pre>
          </>
        ) : null}
        {结果文本 ? (
          <>
            <div className="x-回放标">{结果题}</div>
            <pre className="x-回放码">{结果文本}</pre>
          </>
        ) : null}
        {步骤.错误 ? (
          <>
            <div className="x-回放标">错误</div>
            <pre className="x-回放码">{截(步骤.错误)}</pre>
          </>
        ) : null}
        {!参数文本 && !结果文本 && !步骤.错误 ? (
          <div className="x-回放空">这一步没有留下参数或结果。</div>
        ) : null}
      </div>
    </div>
  )
}

function 建展示工具项(步: Extract<过程步骤, { 类型: '工具' }>): 工具项 {
  return {
    id: 步.id,
    名: 步.调用.name,
    状态: 步.状态 === '运行' ? '运行' : 步.状态 === '未执行' || 步.状态 === '失败' ? '失败' : '完成',
    参数: 步.调用.arguments,
    结果: 步.结果,
    开始: 步.开始 || 0,
    结束: 步.结束
  }
}

/** 工具行标题旁的一行摘要：优先取命令/路径/查询，避免十次调用都只写“运行命令”。 */
function 过程工具摘要(步: Extract<过程步骤, { 类型: '工具' }>): string {
  const 收 = (文: string) => 文.replace(/\s+/g, ' ').trim().slice(0, 48)
  const 原 = String(步.调用.arguments || '').trim()
  if (!原) return ''
  try {
    const 对象 = JSON.parse(原) as Record<string, unknown>
    for (const 键 of ['command', 'cmd', 'script', 'path', 'file_path', 'query', 'url', 'pattern', 'name']) {
      const 值 = 对象[键]
      if (typeof 值 === 'string' && 值.trim()) return 收(值)
    }
    for (const 值 of Object.values(对象)) {
      if (typeof 值 === 'string' && 值.trim()) return 收(值)
    }
  } catch {
    // 非 JSON 参数按原文截断
  }
  return 收(原)
}

function 过程步骤行(属性: {
  步: 过程步骤
  轨迹步骤?: 执行轨迹步骤
  展开工具: string
  on展开工具切换: (id: string) => void
  工具全文: string
  on工具全文切换: (id: string) => void
  工具复制: string
  on复制工具输出: (项: 工具项) => void
  on引用工具输出: (项: 工具项) => void
}) {
  const { 步 } = 属性

  if (步.类型 === '提示') {
    return (
      <div className="x-过程步" data-类型="提示">
        <span className="x-过程步点" aria-hidden="true" />
        <div className="x-过程步身">
          <div className="x-过程提示">
            <span className="x-过程提示标">{步.标签}</span>
            <span className="x-过程提示文" title={步.说明}>{步.说明}</span>
            {步.详情 ? <span className="x-过程提示详">{步.详情}</span> : null}
          </div>
        </div>
      </div>
    )
  }

  if (步.类型 === '工具') {
    const 展开 = 属性.展开工具 === 步.id
    const 工具 = 建展示工具项(步)
    const 开始 = 属性.轨迹步骤?.开始 ?? 步.开始
    const 结束 = 属性.轨迹步骤?.结束 ?? 步.结束
    const 耗时 = 过程耗时文字((结束 || 0) - (开始 || 0))
    const 摘要 = 过程工具摘要(步)
    const 状态 = 步.状态 === '未执行'
      ? '未执行'
      : 属性.轨迹步骤?.状态 === '失败'
        ? '失败'
        : 属性.轨迹步骤?.状态 === '运行'
          ? '运行'
          : 步.状态
    const 状态文字 = 状态 === '运行' ? '执行中' : 状态 === '未执行' ? '未执行' : 状态 === '失败' ? '失败' : '完成'
    const 结果文本 = 属性.工具全文 === 步.id ? 步.结果 : 步.结果.slice(0, 600)
    return (
      <div className="x-过程步" data-类型="工具" data-状态={状态} data-轨迹={属性.轨迹步骤 ? '是' : '否'}>
        <span className="x-过程步点" aria-hidden="true" />
        <div className="x-过程步身">
          <div className="x-过程工具">
            <button
              type="button"
              className="x-过程工具头"
              aria-expanded={展开}
              title={开始 ? `开始 ${new Date(开始).toLocaleTimeString('zh-CN', { hour12: false })}` : undefined}
              onClick={() => 属性.on展开工具切换(步.id)}
            >
              <span className="x-过程工具名">{取工具中文名(步.调用.name)}</span>
              {摘要 ? <span className="x-过程工具摘">{摘要}</span> : null}
              <span className="x-过程工具态">{状态文字}{耗时 ? ` · ${耗时}` : ''}</span>
              <span className="x-过程工具箭" data-展开={展开 ? '是' : '否'} aria-hidden="true">▾</span>
            </button>
            {展开 ? (
              <div className="x-过程工具体">
                <div className="x-过程代码题">参数</div>
                <pre className="x-过程代码">{美化过程文本(步.调用.arguments)}</pre>
                {步.结果 ? (
                  <>
                    <div className="x-过程代码题">
                      <span>结果{步.结果.length > 600 ? `（共 ${步.结果.length} 字）` : ''}</span>
                      <span className="x-过程工具作">
                        <button type="button" onClick={() => 属性.on复制工具输出(工具)}>
                          {属性.工具复制 === 步.id ? '已复制' : '复制结果'}
                        </button>
                        <button type="button" onClick={() => 属性.on引用工具输出(工具)}>
                          引用到对话
                        </button>
                        {步.结果.length > 600 ? (
                          <button type="button" onClick={() => 属性.on工具全文切换(步.id)}>
                            {属性.工具全文 === 步.id ? '收起' : '展开全文'}
                          </button>
                        ) : null}
                      </span>
                    </div>
                    <pre className="x-过程代码">{美化过程文本(结果文本)}</pre>
                  </>
                ) : (
                  <div className="x-过程空">这次调用没有留下结果</div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="x-过程步" data-类型={步.类型}>
      <span className="x-过程步点" aria-hidden="true" />
      <div className="x-过程步身">
        <div className="x-过程步题">{步.类型 === '思考' ? '思考' : '说明'}</div>
        <div className="x-过程说明">
          <富文本 文本={步.文本} />
        </div>
      </div>
    </div>
  )
}

function 过程卡(属性: {
  过程: 过程组数据
  轨迹?: 执行轨迹
  /** 这一轮助手的头像与时间；有值时过程卡就是本轮助手的开头 */
  签时间?: number
  展开工具: string
  on展开工具切换: (id: string) => void
  工具全文: string
  on工具全文切换: (id: string) => void
  工具复制: string
  on复制工具输出: (项: 工具项) => void
  on引用工具输出: (项: 工具项) => void
  on从步骤分叉?: 步骤分叉回调
}) {
  const 运行中 = 属性.过程.状态 === '运行'
  const [展开, 设展开] = useState(运行中)
  const 上一态 = useRef(运行中)
  const 体 = useRef<HTMLDivElement>(null)
  const 轨迹 = 属性.轨迹
  const 使用轨迹 = Boolean(轨迹?.步骤.length)
  const 轨迹索引 = useMemo(() => 索引轨迹工具(轨迹), [轨迹])
  const 轨迹阶段 = useMemo(() => 分组轨迹阶段(轨迹), [轨迹])
  const [回放开, 设回放开] = useState(false)

  useEffect(() => {
    设回放开(false)
  }, [轨迹?.id])

  useEffect(() => {
    if (运行中 && !上一态.current) 设展开(true)
    if (!运行中 && 上一态.current) 设展开(false)
    上一态.current = 运行中
  }, [运行中])

  const 步数 = 使用轨迹 ? 轨迹工具数(轨迹) : 过程工具数(属性.过程)
  const 模型数 = 使用轨迹 ? 轨迹模型数(轨迹) : 0
  const 总步数 = 使用轨迹 ? 轨迹!.步骤.length : 属性.过程.步骤.length
  const 耗时 = 过程耗时文字(使用轨迹 ? 轨迹耗时毫秒(轨迹) : 过程耗时毫秒(属性.过程))
  const token数 = 使用轨迹 ? 轨迹!.用量.总tokens : 0
  const 未执行数 = 属性.过程.步骤.filter((项) => 项.类型 === '工具' && 项.状态 === '未执行').length
  const 失败步骤数 = 使用轨迹 ? 轨迹!.步骤.filter((项) => 项.状态 === '失败').length : 0
  const 轨迹状态 = 使用轨迹 ? 轨迹运行状态(轨迹) : null
  const 状态文字 = 运行中
    ? '正在执行'
    : 失败步骤数
      ? `${失败步骤数} 项失败`
      : 轨迹状态 === '失败'
        ? '失败'
        : 轨迹状态 === '已停止'
          ? '已停止'
          : 未执行数
            ? `${未执行数} 项未执行`
            : '完成'
  const 末步 = 属性.过程.步骤[属性.过程.步骤.length - 1]
  const 末步长度 = 末步 && (末步.类型 === '思考' || 末步.类型 === '说明')
    ? 末步.文本.length
    : 末步?.类型 === '工具'
      ? 末步.结果.length
      : 0

  useEffect(() => {
    if (!运行中 || !展开) return
    const 帧 = window.requestAnimationFrame(() => {
      const 元素 = 体.current
      if (元素) 元素.scrollTop = 元素.scrollHeight
    })
    return () => window.cancelAnimationFrame(帧)
  }, [运行中, 展开, 属性.过程.步骤.length, 末步长度])

  if (!属性.过程.步骤.length) return null

  return (
    <div className="x-过程轮">
      {属性.签时间 ? (
        <div className="x-消息签 x-过程签">
          <span className="x-消息徽" aria-hidden="true"><神识标识 尺寸={18} /></span>
          <time className="x-消息时">{消息时刻(属性.签时间)}</time>
        </div>
      ) : null}
      <section className="x-过程卡" data-状态={属性.过程.状态} data-轨迹={使用轨迹 ? '是' : '否'} data-运行id={属性.过程.运行id || ''} data-区块id={属性.过程.id}>
      <button
        type="button"
        className="x-过程头"
        aria-expanded={展开}
        aria-label={`${展开 ? '收起' : '展开'}执行过程，共 ${总步数} 步`}
        onClick={() => 设展开((旧) => !旧)}
      >
        <span className="x-过程点" aria-hidden="true" />
        <span className="x-过程题">执行过程</span>
        <span className="x-过程数">
          {使用轨迹
            ? `${步数} 次工具 · ${模型数} 次模型`
            : 步数
              ? `${步数} 次工具 · ${总步数} 步`
              : `${总步数} 步思考`}
        </span>
        <span className="x-过程态">
          {状态文字}{耗时 ? ` · ${耗时}` : ''}{token数 ? ` · ${轨迹token文字(token数)} tokens` : ''}
        </span>
        <span className="x-过程箭" data-展开={展开 ? '是' : '否'} aria-hidden="true">▾</span>
      </button>
      <div className="x-过程体" data-展开={展开 ? '是' : '否'} ref={体}>
        <div className="x-过程列">
          {使用轨迹 ? (
            <div className="x-轨迹条" title={`运行 ${轨迹!.id}`}>
              <span className="x-轨迹标">TRACE</span>
              <span className="x-轨迹号">{轨迹!.id.slice(0, 8)}</span>
              <span className="x-轨迹模型">{轨迹!.模型 || '模型未记录'}</span>
              {轨迹!.产物数 ? <span>{轨迹!.产物数} 个产物</span> : null}
              <span className="x-轨迹时刻">
                {消息时刻(轨迹!.开始)}{轨迹!.结束 && 轨迹!.开始 ? ` → ${消息时刻(轨迹!.结束)}` : ''}
              </span>
              <button
                type="button"
                className="x-轨迹回放钮"
                aria-expanded={回放开}
                onClick={() => 设回放开((旧) => !旧)}
              >
                {回放开 ? '收起回放' : '回放'}
              </button>
            </div>
          ) : null}
          {回放开 && 轨迹 ? (
            <轨迹回放面板 轨迹={轨迹} 可见={展开} on从步骤分叉={属性.on从步骤分叉} />
          ) : null}
          {属性.过程.步骤.map((步) => (
            <过程步骤行
              key={步.id}
              步={步}
              轨迹步骤={步.类型 === '工具' ? 轨迹索引.get(步.调用.id) : undefined}
              展开工具={属性.展开工具}
              on展开工具切换={属性.on展开工具切换}
              工具全文={属性.工具全文}
              on工具全文切换={属性.on工具全文切换}
              工具复制={属性.工具复制}
              on复制工具输出={属性.on复制工具输出}
              on引用工具输出={属性.on引用工具输出}
            />
          ))}
          {使用轨迹 ? (
            <details className="x-轨迹树">
              <summary>
                底层轨迹 · {轨迹阶段.length} 个模型阶段 · {轨迹工具数(轨迹)} 个工具步骤
              </summary>
              <div className="x-轨迹树体">
                {轨迹阶段.map((阶段, 序) => (
                  <div className="x-轨迹阶段" key={`${阶段.模型?.id || '工具'}_${序}`}>
                    <div className="x-轨迹阶段头">
                      <span className="x-轨迹阶段号">阶段 {序 + 1}</span>
                      <span className="x-轨迹阶段题">
                        {阶段.模型 ? 阶段.模型.标题 || '模型推理' : '工具阶段'}
                      </span>
                      <span className="x-轨迹阶段态" data-状态={阶段.模型?.状态 || '完成'}>
                        {阶段.模型?.状态 || '完成'}
                        {阶段.模型 ? ` · ${过程耗时文字((阶段.模型.结束 || 0) - (阶段.模型.开始 || 0))}` : ''}
                      </span>
                    </div>
                    {阶段.工具.map((步骤) => (
                      <div className="x-轨迹工具" key={步骤.id} data-状态={步骤.状态}>
                        <span className="x-轨迹工具点" aria-hidden="true" />
                        <span className="x-轨迹工具名">{取工具中文名(步骤.工具 || 步骤.标题)}</span>
                        <span className="x-轨迹工具态">
                          {步骤.状态}
                          {步骤.开始 && 步骤.结束 ? ` · ${过程耗时文字(步骤.结束 - 步骤.开始)}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </div>
      </div>
    </section>
    </div>
  )
}

export function MessageItem(属性: MessageItemProps) {
  const 项 = 属性.项
  if (项.类型 === '过程组') {
    return (
      <过程卡
        过程={项.过程}
        轨迹={属性.轨迹}
        签时间={项.过程.开始}
        展开工具={属性.展开工具}
        on展开工具切换={属性.on展开工具切换}
        工具全文={属性.工具全文}
        on工具全文切换={属性.on工具全文切换}
        工具复制={属性.工具复制}
        on复制工具输出={属性.on复制工具输出}
        on引用工具输出={属性.on引用工具输出}
        on从步骤分叉={属性.on从步骤分叉}
      />
    )
  }
  if (项.类型 === '工具') {
    return (
      <当前工具卡
        项={项.工具}
        展开工具={属性.展开工具}
        on展开工具切换={属性.on展开工具切换}
        工具全文={属性.工具全文}
        on工具全文切换={属性.on工具全文切换}
        工具复制={属性.工具复制}
        on复制工具输出={属性.on复制工具输出}
        on引用工具输出={属性.on引用工具输出}
      />
    )
  }
  if (项.类型 === '工具组') {
    return (
      <div className="x-工具组" data-区块id={项.id}>
        {项.调用.map((调用) => {
          const 记录 = 项.结果[调用.id]
          const 未执行 = !记录 || String(记录.content || '').startsWith('⛔')
          const 键 = `史_${调用.id}`
          const 展开 = 属性.展开工具 === 键
          const 中文名 = 取工具中文名(调用.name)
          const 中文状态 = 未执行 ? '未执行' : '完成'
          return (
            <div key={调用.id} className="x-工具行" data-状态={未执行 ? '失败' : '完成'}>
              <button type="button" className="x-工具行头" onClick={() => 属性.on展开工具切换(键)}>
                <span className="x-导航点" />
                <span className="x-工具行名">{中文名}</span>
                <span className="x-工具行态">{中文状态} · 历史</span>
                <span className="x-工具行箭" aria-hidden="true">{展开 ? '><' : '<>'}</span>
              </button>
              {展开 ? (
                <div className="x-工具行体">
                  <span className="x-小字">参数</span>
                  <pre className="x-代码块">{调用.arguments}</pre>
                  {记录 ? (
                    <>
                      <span className="x-小字">结果（前 600 字）</span>
                      <pre className="x-代码块">{String(记录.content || '').slice(0, 600)}</pre>
                    </>
                  ) : (
                    <span className="x-小字">这次调用没有留下结果记录</span>
                  )}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    )
  }

  const 消息 = 项.消息
  if (消息.role === 'user') {
    return (
      <div className="x-消息" data-角色="user" data-status={属性.status || 'done'} data-区块id={项.id}>
        {消息.content ? (
          <div className="x-气泡">
            {属性.编辑消息?.id === 消息.id ? (
              <div className="x-消息编辑">
                <textarea
                  value={属性.编辑消息.值}
                  aria-label="编辑这条提问"
                  onChange={(事件) => 属性.on编辑消息({ id: 消息.id, 值: 事件.target.value })}
                  onKeyDown={(事件) => {
                    const 原生 = 事件.nativeEvent as globalThis.KeyboardEvent & { isComposing?: boolean; keyCode?: number }
                    if (原生.isComposing || 原生.keyCode === 229) return
                    if (事件.key === 'Escape') {
                      属性.on编辑消息(null)
                    } else if (事件.key === 'Enter' && !事件.shiftKey) {
                      事件.preventDefault()
                      属性.on提交编辑()
                    }
                  }}
                  autoFocus
                />
                <div className="x-消息编辑脚">
                  <button type="button" className="x-消息编辑取消" onClick={() => 属性.on编辑消息(null)}>
                    取消
                  </button>
                  <button
                    type="button"
                    className="x-消息编辑提交"
                    disabled={属性.忙 || !属性.编辑消息.值.trim()}
                    onClick={属性.on提交编辑}
                  >
                    保存并重发
                  </button>
                </div>
              </div>
            ) : (
              <span className="x-用户原文">{消息.content}</span>
            )}
          </div>
        ) : null}
        <div className="x-用户操作">
          {属性.编辑消息?.id === 消息.id ? null : (
            <>
              <button
                type="button"
                className="x-用户操作钮 x-消息操作"
                title="复制这条提问"
                aria-label={属性.复制了 === 项.id ? '已复制' : '复制这条提问'}
                onClick={() => 属性.on复制消息(项.id, String(消息.content || ''))}
              >
                {属性.复制了 === 项.id ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>
                )}
              </button>
              {!属性.忙 ? (
                <button
                  type="button"
                  className="x-用户操作钮 x-消息操作"
                  title="编辑这条提问并重新发送"
                  aria-label="编辑这条提问"
                  onClick={() => 属性.on编辑消息({ id: 消息.id, 值: String(消息.content || '') })}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                </button>
              ) : null}
              {!属性.忙 ? (
                <button
                  type="button"
                  className="x-用户操作钮 x-消息操作"
                  title="从这条提问分叉出一个新会话"
                  aria-label="从这条提问分叉"
                  onClick={() => 属性.on从这里分叉(消息.id)}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="6" cy="18" r="2.5"/><circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="8" r="2.5"/><path d="M6 8.5v7"/><path d="M18 10.5c0 4-4 3.5-6.5 5.5"/></svg>
                </button>
              ) : null}
              {!属性.忙 && 属性.可撤回 ? (
                <button
                  type="button"
                  className="x-用户操作钮 x-消息操作"
                  title="撤回最后一轮提问"
                  aria-label="撤回最后一轮提问"
                  onClick={() => 属性.on撤回提问(消息.id)}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/></svg>
                </button>
              ) : null}
            </>
          )}
          <time className="x-用户时刻">{消息时刻(消息.createdAt)}</time>
        </div>
      </div>
    )
  }

  return (
    <div className="x-消息" data-角色="assistant" data-status={属性.status || 'done'} data-区块id={项.id}>
      {属性.隐藏签 ? null : (
        <div className="x-消息签">
          <span className="x-消息徽" aria-hidden="true"><神识标识 尺寸={18} /></span>
          <time className="x-消息时">{消息时刻(消息.createdAt)}</time>
        </div>
      )}
      {属性.显示思考过程 && 消息.reasoning ? (
        <div className="x-思考行" data-展开={属性.思考展开 ? '是' : '否'} onClick={() => 属性.on思考展开切换(项.id)}>
          {属性.思考展开 ? 消息.reasoning : 消息.reasoning.slice(0, 400)}
        </div>
      ) : null}
      {消息.content ? (
        <div className="x-气泡">
          <交互内容 文本={String(消息.content)} 渲染正文={(文本) => <富文本 文本={文本} on引用={属性.on填入} />} on填入={属性.on填入} on发送={属性.on发送} />
          <div className="x-气泡脚" aria-label="回复操作">
            <button
              type="button"
              className="x-气泡朗读 x-消息动作 x-消息操作"
              title={属性.朗读中 ? '停止朗读' : '朗读'}
              aria-label={属性.朗读中 ? '停止朗读' : '朗读'}
              onClick={() => {
                if (属性.朗读中) 属性.on停止朗读()
                else 属性.on朗读(String(消息.content || ''))
              }}
            >
              {属性.朗读中 ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/></svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
              )}
            </button>
            <button
              type="button"
              className="x-气泡复制 x-消息动作 x-消息操作"
              title="复制全部"
              aria-label={属性.复制了 === 项.id ? '已复制' : '复制全部'}
              onClick={() => 属性.on复制消息(项.id, String(消息.content || ''))}
            >
              {属性.复制了 === 项.id ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>
              )}
            </button>
            <button
              type="button"
              className="x-气泡分叉 x-消息动作 x-消息操作"
              title="从这里分叉出一个新会话"
              aria-label="从这里分叉"
              onClick={() => 属性.on从这里分叉(消息.id)}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="6" cy="18" r="2.5"/><circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="8" r="2.5"/><path d="M6 8.5v7"/><path d="M18 10.5c0 4-4 3.5-6.5 5.5"/></svg>
            </button>
            <button
              type="button"
              className="x-气泡导出 x-消息动作 x-消息操作"
              title="导出整个会话为 Markdown"
              aria-label="导出会话"
              onClick={属性.on导出会话}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>
            </button>
            {属性.可重新生成 ? (
              <button type="button" className="x-气泡重生成 x-消息动作 x-消息操作" title="重试" aria-label="重试" disabled={属性.忙} onClick={属性.on重新生成}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/></svg>
              </button>
            ) : null}
            {属性.回退提问id ? (
              <button type="button" className="x-气泡回退 x-消息动作 x-消息操作" title="回退" aria-label="回退" disabled={属性.忙} onClick={() => 属性.on撤回提问(属性.回退提问id)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v5"/></svg>
              </button>
            ) : null}
            <button type="button" className="x-气泡删除 x-消息动作 x-消息操作" title="删除" aria-label="删除" disabled={属性.忙} onClick={() => 属性.on删除回复(消息.id)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 10v6M14 10v6"/></svg>
            </button>
            {String(消息.content).includes('4100') ? (
              <button type="button" className="x-气泡配置 x-消息动作 x-消息操作" title="前往模型配置" aria-label="前往配置" onClick={属性.on去设置模型}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
              </button>
            ) : null}
            <span className="x-气泡时刻">{消息时刻(消息.createdAt)}</span>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export const ChatPanel = forwardRef<HTMLDivElement, ChatPanelProps>(function ChatPanel(属性, ref) {
  const 体 = useRef<HTMLDivElement | null>(null)
  const [可见条数, 设可见条数] = useState(80)
  const [回底, 设回底] = useState(false)
  const [思考展开集, 设思考展开集] = useState<Set<string>>(new Set())
  const [展开工具, 设展开工具] = useState('')
  const [工具全文, 设工具全文] = useState('')
  const [当前区块, 设当前区块] = useState('')
  const [轨迹映射, 设轨迹映射] = useState<Record<string, 执行轨迹>>({})
  const 轨迹缓存 = useRef(new Map<string, 执行轨迹>())
  const 轨迹请求 = useRef(0)
  const 轨迹尝试 = useRef(new Map<string, number>())
  const 轨迹重试计时 = useRef<number | null>(null)
  const [轨迹重试, 设轨迹重试] = useState(0)
  const 滚动保存器 = useRef<number | null>(null)
  const 区块帧 = useRef<number | null>(null)
  const 区块导航 = useRef<HTMLElement | null>(null)
  useImperativeHandle(ref, () => 体.current as HTMLDivElement)

  useEffect(() => {
    设可见条数(80)
    设回底(false)
  }, [属性.当前])

  const 轨迹id们 = useMemo(
    () => Array.from(new Set(属性.消息们.map((项) => 项.runId).filter((id): id is string => Boolean(id)))).slice(-40),
    [属性.消息们]
  )

  useEffect(() => {
    if (轨迹id们.length === 0) return
    if (轨迹重试计时.current !== null) {
      window.clearTimeout(轨迹重试计时.current)
      轨迹重试计时.current = null
    }
    const 缺 = 轨迹id们.filter((id) => !轨迹缓存.current.has(id))
    if (缺.length === 0) {
      设轨迹映射((旧) => {
        let 变化 = false
        const 新 = { ...旧 }
        for (const id of 轨迹id们) {
          const 轨迹 = 轨迹缓存.current.get(id)
          if (轨迹 && 新[id] !== 轨迹) {
            新[id] = 轨迹
            变化 = true
          }
        }
        return 变化 ? 新 : 旧
      })
      return
    }
    for (const id of 缺) 轨迹尝试.current.set(id, (轨迹尝试.current.get(id) || 0) + 1)
    const 本次 = ++轨迹请求.current
    void window.神识.任务
      .轨迹(缺)
      .then((列表) => {
        if (本次 !== 轨迹请求.current) return
        for (const 轨迹 of 列表) {
          if (轨迹?.id) 轨迹缓存.current.set(轨迹.id, 轨迹)
        }
        设轨迹映射((旧) => {
          const 新 = { ...旧 }
          for (const id of 轨迹id们) {
            const 轨迹 = 轨迹缓存.current.get(id)
            if (轨迹) 新[id] = 轨迹
          }
          return 新
        })
        const 未回 = 缺.filter((id) => !轨迹缓存.current.has(id) && (轨迹尝试.current.get(id) || 0) < 3)
        if (未回.length > 0 && 本次 === 轨迹请求.current) {
          轨迹重试计时.current = window.setTimeout(() => {
            轨迹重试计时.current = null
            设轨迹重试((值) => 值 + 1)
          }, 700)
        }
      })
      .catch(() => {
        // 轨迹读取失败不能阻断聊天；过程卡继续使用消息级聚合
      })
    // 运行刚收尾时，主进程可能还没把本轮运行写入可读快照；等忙状态落回后补拉一次，
    // 避免过程卡先显示消息级统计、直到刷新页面才出现 TRACE。
  }, [属性.当前, 轨迹id们, 属性.忙, 轨迹重试])

  useEffect(() => {
    轨迹尝试.current.clear()
  }, [属性.当前])

  useEffect(
    () => () => {
      if (轨迹重试计时.current !== null) {
        window.clearTimeout(轨迹重试计时.current)
        轨迹重试计时.current = null
      }
    },
    []
  )

  useEffect(() => {
    const 元素 = 体.current
    if (!元素) return
    const 帧 = window.requestAnimationFrame(() => {
      const 范围 = 元素.scrollHeight - 元素.clientHeight
      if (范围 <= 120) {
        设回底(false)
        return
      }
      设回底(元素.scrollTop < 范围 - 120)
    })
    return () => window.cancelAnimationFrame(帧)
  }, [属性.当前, 属性.消息们.length, 属性.流.文本])

  const 显示思考 = 属性.显示思考过程
  const 显示工具 = 属性.显示工具调用
  const 显示聚合 = 属性.显示聚合过程
  const 历史显示思考 = 显示思考 && !显示聚合

  const 过程带签 = (项: 历史渲染项 | undefined): boolean =>
    项?.类型 === '过程组' && Boolean(项.过程.开始)

  const 渲染项们 = useMemo<历史渲染项[]>(() => {
    const 可见 = 属性.消息们.length > 可见条数 ? 属性.消息们.slice(-可见条数) : 属性.消息们
    if (显示聚合) return 构建对话渲染项(可见, { 显示工具, 显示思考 }) as 历史渲染项[]

    const 结果索引 = new Map<string, 消息>()
    for (const 项 of 属性.消息们) {
      if (项.role === 'tool' && 项.toolCallId) 结果索引.set(项.toolCallId, 项)
    }
    const 列表: 历史渲染项[] = []
    for (const 项 of 可见) {
      if (项.role === 'tool') continue
      if (项.role === 'assistant' && 项.toolCalls && 项.toolCalls.length > 0) {
        if (项.content || 项.reasoning) 列表.push({ 类型: '消息', id: 项.id, 消息: 项 })
        const 结果: Record<string, 消息> = {}
        for (const 调用 of 项.toolCalls) {
          const 记录 = 结果索引.get(调用.id)
          if (记录) 结果[调用.id] = 记录
        }
        列表.push({ 类型: '工具组', id: `组_${项.id}`, 调用: 项.toolCalls, 结果 })
        continue
      }
      列表.push({ 类型: '消息', id: 项.id, 消息: 项 })
    }
    return 列表
  }, [属性.消息们, 可见条数, 显示聚合, 显示工具, 显示思考])

  const 可见渲染项们 = useMemo(
    () => 渲染项们.filter((项) => {
      if (项.类型 === '工具组') return 显示工具
      if (项.类型 === '过程组') return 项.过程.步骤.length > 0
      return true
    }),
    [渲染项们, 显示工具]
  )
  const 有实时文本 = Boolean(属性.流.文本)
  const 有实时区块 = 属性.忙 || 有实时文本
  const 区块们 = useMemo(() => {
    const 列表 = 可见渲染项们.map((项) => {
      if (项.类型 === '过程组') {
        const 步数 = 过程工具数(项.过程)
        return { id: 项.id, 名: 步数 ? `执行过程 · ${步数} 次工具` : '执行过程 · 思考' }
      }
      if (项.类型 === '工具组') {
        const 名称 = 项.调用.map((调用) => 调用.name).filter(Boolean).slice(0, 2).join('、')
        return { id: 项.id, 名: `工具调用${名称 ? ` · ${名称}` : ''}` }
      }
      const 摘要 = String(项.消息.content || 项.消息.reasoning || '').replace(/\s+/g, ' ').trim().slice(0, 36)
      return {
        id: 项.id,
        名: `${项.消息.role === 'user' ? '提问' : '回复'}${摘要 ? ` · ${摘要}` : ''}`
      }
    })
    if (显示工具 && !显示聚合) {
      for (const 项 of 属性.工具记录) 列表.push({ id: 项.id, 名: `工具调用 · ${项.名}` })
    }
    if (有实时区块) 列表.push({ id: 'live-assistant', 名: 有实时文本 ? '实时回复 · 正在生成' : '实时回复 · 正在思考' })
    return 列表
  }, [可见渲染项们, 显示工具, 属性.工具记录, 有实时区块, 有实时文本])

  const 时间线节点 = useMemo(() => {
    type 时间线节点 = {
      id: string
      角色: 'user' | 'assistant'
      名: string
      摘要: string
      回复id?: string
    }
    const 列表: 时间线节点[] = []
    let 当前用户节点 = -1
    for (const 项 of 可见渲染项们) {
      if (项.类型 === '过程组') {
        const 步数 = 过程工具数(项.过程)
        const 摘要 = 步数 ? `执行过程 ${步数} 步` : '执行过程 思考'
        if (当前用户节点 >= 0) {
          列表[当前用户节点] = {
            ...列表[当前用户节点],
            回复id: 项.id,
            摘要
          }
        } else {
          列表.push({ id: 项.id, 角色: 'assistant', 名: 摘要, 摘要, 回复id: 项.id })
        }
        continue
      }
      if (项.类型 !== '消息') continue
      const 角色 = 项.消息.role
      if (角色 !== 'user' && 角色 !== 'assistant') continue
      const 摘要 = String(项.消息.content || 项.消息.reasoning || '').replace(/\s+/g, ' ').trim().slice(0, 64)
      if (角色 === 'user') {
        列表.push({
          id: 项.id,
          角色: 'user',
          名: 摘要 || '提问',
          摘要
        })
        当前用户节点 = 列表.length - 1
        continue
      }
      if (当前用户节点 >= 0) {
        // 一轮里的多段助手消息归到同一个进度圆点，避免工具循环把圆点撑满
        列表[当前用户节点] = {
          ...列表[当前用户节点],
          回复id: 项.id,
          摘要: 摘要 || 列表[当前用户节点].摘要
        }
        continue
      }
      列表.push({
        id: 项.id,
        角色: 'assistant',
        名: '回复',
        摘要,
        回复id: 项.id
      })
    }
    if (有实时区块) {
      const 实时摘要 = 有实时文本 ? '正在生成回复' : '正在准备回复'
      if (列表.length && 列表[列表.length - 1].角色 === 'user') {
        列表[列表.length - 1] = {
          ...列表[列表.length - 1],
          回复id: 'live-assistant',
          摘要: 实时摘要
        }
      } else if (列表.length) {
        列表[列表.length - 1] = {
          ...列表[列表.length - 1],
          回复id: 'live-assistant'
        }
      } else {
        列表.push({
          id: 'live-assistant',
          角色: 'assistant',
          名: '回复',
          摘要: 实时摘要,
          回复id: 'live-assistant'
        })
      }
    }
    return 列表
  }, [可见渲染项们, 有实时区块, 有实时文本])

  const 归属区块id = 当前区块.startsWith('组_') ? 当前区块.slice(2) : 当前区块
  const 当前区块位置 = 区块们.findIndex(
    (项) => 项.id === 归属区块id || 项.id === `组_${归属区块id}`
  )
  const 时间线索引们 = 时间线节点.map((项) => 区块们.findIndex((块) => 块.id === 项.id))
  let 时间线当前索引 = -1
  if (当前区块位置 >= 0) {
    for (let 序 = 0; 序 < 时间线节点.length; 序 += 1) {
      if (时间线索引们[序] <= 当前区块位置) 时间线当前索引 = 序
      else break
    }
  }
  if (时间线当前索引 < 0 && 时间线节点.length) 时间线当前索引 = 时间线节点.length - 1
  const 时间线当前id = 时间线当前索引 >= 0
    ? 时间线节点[时间线当前索引].id
    : ''
  const 时间线当前序 = 时间线当前索引 + 1
  const 当前阶段 = 属性.流.文本 ? '生成中' : 属性.忙 ? (属性.流.推理.length ? '思考中' : '处理中') : '已完成'

  const 最后用户消息id = useMemo(() => {
    for (let 序 = 属性.消息们.length - 1; 序 >= 0; 序 -= 1) {
      if (属性.消息们[序].role === 'user') return 属性.消息们[序].id
    }
    return ''
  }, [属性.消息们])

  const 最后助手消息id = useMemo(() => {
    for (let 序 = 属性.消息们.length - 1; 序 >= 0; 序 -= 1) {
      if (属性.消息们[序].role === 'assistant') return 属性.消息们[序].id
    }
    return ''
  }, [属性.消息们])

  const 实时过程 = useMemo<过程组数据 | null>(() => {
    if (!显示聚合) return null

    const 历史调用id = new Set<string>()
    for (const 项 of 属性.消息们) {
      for (const 调用 of 项.toolCalls || []) 历史调用id.add(调用.id)
      if (项.toolCallId) 历史调用id.add(项.toolCallId)
    }

    const 步骤: 过程步骤[] = []
    if (显示工具) {
      for (const 项 of 属性.工具记录) {
        if (历史调用id.has(项.id)) continue
        步骤.push({
          类型: '工具',
          id: 项.id,
          调用: { id: 项.id, name: 项.名, arguments: 项.参数 },
          结果: 项.结果,
          状态: 项.状态 === '运行' ? '运行' : 项.状态 === '失败' ? '失败' : '完成',
          开始: 项.开始,
          结束: 项.结束
        })
      }
    }
    if (显示思考) {
      for (const [序, 行] of 属性.流.推理.entries()) {
        步骤.push({
          类型: '提示',
          id: `实时提示_${序}_${行.标签}`,
          标签: 行.标签,
          说明: 行.说明,
          详情: 行.详情
        })
      }
      const 思考 = String(属性.流.思考 || '').trim()
      if (思考) 步骤.push({ 类型: '思考', id: '实时思考', 文本: 思考 })
    }
    if (!步骤.length) return null

    const 开始们 = 步骤.map((项) => 项.类型 === '工具' ? 项.开始 : undefined).filter((项): 项 is number => typeof 项 === 'number' && 项 > 0)
    const 结束们 = 步骤.map((项) => 项.类型 === '工具' ? 项.结束 : undefined).filter((项): 项 is number => typeof 项 === 'number' && 项 > 0)
    return {
      id: '实时执行过程',
      步骤,
      状态: '运行',
      开始: 开始们.length ? Math.min(...开始们) : undefined,
      结束: 结束们.length ? Math.max(...结束们) : undefined
    }
  }, [显示聚合, 显示工具, 显示思考, 属性.工具记录, 属性.流.推理, 属性.流.思考, 属性.消息们])

  const 载入更早 = () => {
    // 本地已取的这一段已经全显示了，说明更早的内容还在库里：先扩大取数范围
    if (可见条数 >= 属性.消息们.length) {
      设可见条数((旧) => 旧 + 60)
      属性.on取更早?.()
      return
    }
    const 元素 = 体.current
    const 旧高 = 元素?.scrollHeight ?? 0
    const 旧顶 = 元素?.scrollTop ?? 0
    属性.恢复锁.current = true
    属性.跟随底.current = false
    设可见条数((旧) => 旧 + 60)
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const 新体 = 体.current
        if (新体) 新体.scrollTop = 旧顶 + (新体.scrollHeight - 旧高)
        属性.恢复锁.current = false
      })
    })
  }

  const 载入会话中 = Boolean(属性.当前) && 属性.已载会话 !== 属性.当前
  const 空态 = 属性.消息们.length === 0 && !属性.流.文本 && 属性.流.推理.length === 0 && 属性.工具记录.length === 0
  const 显示时间线 = 属性.显示区块导航 && !载入会话中 && !属性.消息读取错误 && !空态 && 时间线节点.length > 0

  const 更新当前区块 = useCallback(() => {
    const 元素 = 体.current
    if (!元素) return
    const 节点们 = Array.from(元素.querySelectorAll<HTMLElement>('[data-区块id]'))
    if (!节点们.length) {
      设当前区块('')
      return
    }
    const 范围 = 元素.getBoundingClientRect()
    const 阅读线 = 范围.top + Math.min(160, 元素.clientHeight * 0.3)
    let 选中 = 节点们[0]
    let 最近距离 = Number.POSITIVE_INFINITY
    for (const 节点 of 节点们) {
      const 矩形 = 节点.getBoundingClientRect()
      if (矩形.top <= 阅读线 && 矩形.bottom >= 阅读线) {
        选中 = 节点
        最近距离 = 0
        break
      }
      const 距离 = Math.min(Math.abs(矩形.top - 阅读线), Math.abs(矩形.bottom - 阅读线))
      if (距离 < 最近距离) {
        选中 = 节点
        最近距离 = 距离
      }
    }
    const id = 选中.dataset.区块id || ''
    设当前区块((旧) => (旧 === id ? 旧 : id))
  }, [])

  const 调度区块更新 = useCallback(() => {
    if (区块帧.current !== null) return
    区块帧.current = window.requestAnimationFrame(() => {
      区块帧.current = null
      更新当前区块()
    })
  }, [更新当前区块])

  useEffect(() => {
    if (!显示时间线) return
    const 元素 = 体.current
    if (!元素) return
    const 观察器 = new ResizeObserver(调度区块更新)
    观察器.observe(元素)
    const 消息列 = 元素.querySelector('.x-消息列')
    if (消息列) 观察器.observe(消息列)
    调度区块更新()
    return () => 观察器.disconnect()
  }, [显示时间线, 属性.当前, 调度区块更新])

  useEffect(() => {
    if (显示时间线) 调度区块更新()
    else 设当前区块('')
  }, [显示时间线, 区块们, 调度区块更新])

  useEffect(() => {
    const 栏 = 区块导航.current
    if (!栏 || !当前区块) return
    const 按钮 = Array.from(栏.querySelectorAll<HTMLButtonElement>('button')).find((项) => 项.dataset.区块钮 === 当前区块)
    if (!按钮) return
    const 左 = 按钮.offsetLeft
    const 右 = 左 + 按钮.offsetWidth
    if (左 < 栏.scrollLeft) 栏.scrollLeft = Math.max(0, 左 - 8)
    else if (右 > 栏.scrollLeft + 栏.clientWidth) 栏.scrollLeft = 右 - 栏.clientWidth + 8
  }, [当前区块])

  useEffect(() => () => {
    if (区块帧.current !== null) window.cancelAnimationFrame(区块帧.current)
  }, [])

  const 定位区块 = (id: string) => {
    const 元素 = 体.current
    if (!元素) return
    const 节点 = Array.from(元素.querySelectorAll<HTMLElement>('[data-区块id]')).find((项) => 项.dataset.区块id === id)
    if (!节点) return
    属性.跟随底.current = false
    设当前区块(id)
    const 顶部 = 元素.scrollTop + 节点.getBoundingClientRect().top - 元素.getBoundingClientRect().top - 24
    const 减弱动态 = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    元素.scrollTo({ top: Math.max(0, 顶部), behavior: 减弱动态 ? 'auto' : 'smooth' })
  }

  const 工具操作 = {
    展开工具,
    on展开工具切换: (id: string) => 设展开工具((旧) => (旧 === id ? '' : id)),
    工具全文,
    on工具全文切换: (id: string) => 设工具全文((旧) => (旧 === id ? '' : id)),
    工具复制: 属性.工具复制
  }

  return (
    <div className="x-对话流">
      {显示时间线 ? (
        <nav ref={区块导航} className="x-对话时间线" aria-label="消息时间线与对话进度">
          <span className="x-时间线数" aria-live="polite">{时间线当前序}/{时间线节点.length} · {当前阶段}</span>
          <div className="x-时间线轨">
            {时间线节点.map((项, 序) => {
              const 选中 = 项.id === 时间线当前id
              const 说明 = `第 ${序 + 1} 段 · ${项.角色 === 'user' ? '提问' : '回复'}${项.摘要 ? ` · ${项.摘要}` : ''}`
              return (
                <button
                  key={项.id}
                  type="button"
                  className="x-时间线钮"
                  data-区块钮={项.id}
                  data-角色={项.角色}
                  data-当前={选中 ? '是' : '否'}
                  data-过={序 + 1 < 时间线当前序 ? '是' : '否'}
                  data-实时={项.回复id === 'live-assistant' ? '是' : '否'}
                  aria-current={选中 ? 'step' : undefined}
                  aria-label={`定位到${说明}`}
                  title={说明}
                  onClick={() => 定位区块(项.id)}
                >
                  <span className="x-时间线点" aria-hidden="true" />
                  <span className="x-时间线气泡" aria-hidden="true">
                    <b>{String(序 + 1).padStart(2, '0')}</b>
                    <span>{项.名}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </nav>
      ) : null}
      <div
        className="x-对话体 x-滚动"
        ref={体}
      onContextMenu={(事件) => {
        if (!属性.划词开) return
        const 选 = window.getSelection()
        const 文本 = String(选?.toString() || '').trim()
        // 上限交给设置页的「划词字数上限」，这里只挡空选与一两个字的手误
        if (!文本 || 文本.length < 2 || !选?.rangeCount) return
        事件.preventDefault()
        属性.on划词变化({
          x: Math.min(window.innerWidth - 220, Math.max(12, 事件.clientX)),
          y: Math.min(window.innerHeight - 52, Math.max(54, 事件.clientY)),
          文本
        })
      }}
      onMouseDown={(事件) => {
        if (事件.button === 0) 属性.on划词变化(null)
      }}
      onScroll={(事件) => {
        const 元素 = 事件.currentTarget
        const 范围 = Math.max(1, 元素.scrollHeight - 元素.clientHeight)
        const 离底 = 元素.scrollTop < 范围 - 160
        设回底((旧) => (旧 === 离底 ? 旧 : 离底))
        if (显示时间线) 调度区块更新()
        if (属性.恢复锁.current) return
        属性.跟随底.current = 元素.scrollTop >= 范围 - 80
        document.documentElement.style.setProperty('--x-滚动', (元素.scrollTop / 范围).toFixed(3))
        if (属性.当前) {
          const 当前 = 属性.当前
          if (滚动保存器.current === null) {
            滚动保存器.current = window.setTimeout(() => {
              写本地(`${本地键.滚动}${当前}`, String(元素.scrollTop))
              滚动保存器.current = null
            }, 180)
          }
        }
      }}
    >
      {属性.分叉信息 ? (
        <div className="x-分叉条" role="note">
          <span className="x-分叉标">分叉</span>
          <span className="x-分叉文">
            {属性.分叉信息.步骤序号 > 0
              ? `本会话从「${属性.分叉信息.源标题}」第 ${属性.分叉信息.步骤序号} 步分支。分叉点之前的工具结果已原样保留，没有重新执行；可以直接接着输入。`
              : `本会话从「${属性.分叉信息.源标题}」分叉，历史消息已复制，可以直接接着输入。`}
          </span>
        </div>
      ) : null}
      {载入会话中 ? (
        <div className="x-会话载入" role="status" aria-live="polite">
          <span>正在载入会话…</span>
        </div>
      ) : 属性.消息读取错误 ? (
        <加载失败 标题="会话内容读取失败" 详情={属性.消息读取错误} 重试={属性.on重试载入} />
      ) : 空态 ? (
        <对话面空态 on写草稿={属性.on填入} 模板们={属性.任务模板们} />
      ) : (
        <div className="x-消息列">
          {属性.消息们.length > 可见条数 || 属性.库里还有更早 ? (
            <button type="button" className="x-载入更早" onClick={载入更早}>
              {属性.消息们.length > 可见条数
                ? `载入更早的消息（还有 ${属性.消息们.length - 可见条数} 条）`
                : '载入更早的消息'}
            </button>
          ) : null}
          {可见渲染项们.map((项, 序) => (
            <MessageItem
              key={项.id}
              项={项}
              轨迹={项.类型 === '过程组' && 项.过程.运行id ? 轨迹映射[项.过程.运行id] : undefined}
              隐藏签={项.类型 === '消息' && 项.消息.role === 'assistant' && 过程带签(可见渲染项们[序 - 1])}
              status={项.类型 === '消息'
                ? 项.消息.id.startsWith('本地_') && 属性.忙
                  ? 'pending'
                  : 项.消息.role === 'assistant' && /^(?:生成失败|请求失败|发送失败|错误)/.test(String(项.消息.content || ''))
                    ? 'error'
                    : 'done'
                : 'done'}
              忙={属性.忙}
              显示思考过程={历史显示思考}
              编辑消息={属性.编辑消息}
              on编辑消息={属性.on编辑消息}
              on提交编辑={属性.on提交编辑}
              on填入={属性.on填入}
              on发送={属性.on发送}
              朗读中={属性.朗读中}
              on朗读={属性.on朗读}
              on停止朗读={属性.on停止朗读}
              复制了={属性.复制了}
              on复制消息={属性.on复制消息}
              on重新生成={属性.on重新生成}
              on去设置模型={属性.on去设置模型}
              on撤回提问={属性.on撤回提问}
              on删除回复={属性.on删除回复}
              on从这里分叉={属性.on从这里分叉}
              on从步骤分叉={属性.on从步骤分叉}
              on导出会话={属性.on导出会话}
              on复制工具输出={属性.on复制工具输出}
              on引用工具输出={属性.on引用工具输出}
              可重新生成={项.类型 === '消息' && 项.消息.id === 最后助手消息id}
              可撤回={项.类型 === '消息' && 项.消息.id === 最后用户消息id}
              回退提问id={项.类型 === '消息' && 项.消息.id === 最后助手消息id ? 最后用户消息id : ''}
              思考展开={项.类型 === '消息' && 思考展开集.has(项.id)}
              on思考展开切换={(id) => 设思考展开集((旧) => {
                const 新 = new Set(旧)
                if (新.has(id)) 新.delete(id); else 新.add(id)
                return 新
              })}
              {...工具操作}
            />
          ))}
          {!显示聚合 && (显示工具 ? 属性.工具记录 : []).map((项) => (
            <MessageItem
              key={项.id}
              项={{ 类型: '工具', id: 项.id, 工具: 项 }}
              status={项.状态 === '运行' ? 'streaming' : 项.状态 === '失败' ? 'error' : 'done'}
              忙={属性.忙}
              显示思考过程={历史显示思考}
              编辑消息={属性.编辑消息}
              on编辑消息={属性.on编辑消息}
              on提交编辑={属性.on提交编辑}
              on填入={属性.on填入}
              on发送={属性.on发送}
              朗读中={属性.朗读中}
              on朗读={属性.on朗读}
              on停止朗读={属性.on停止朗读}
              复制了={属性.复制了}
              on复制消息={属性.on复制消息}
              on重新生成={属性.on重新生成}
              on去设置模型={属性.on去设置模型}
              on撤回提问={属性.on撤回提问}
              on删除回复={属性.on删除回复}
              on从这里分叉={属性.on从这里分叉}
              on从步骤分叉={属性.on从步骤分叉}
              on导出会话={属性.on导出会话}
              on复制工具输出={属性.on复制工具输出}
              on引用工具输出={属性.on引用工具输出}
              可重新生成={false}
              可撤回={false}
              回退提问id=""
              思考展开={false}
              on思考展开切换={() => {}}
              {...工具操作}
            />
          ))}
          {!显示聚合 && 显示思考 && 属性.流.推理.length > 0 ? (
            <div className="x-推理卡" aria-label="推理过程">
              {属性.流.推理.map((行, 序) => (
                <div key={`${序}_${行.标签}_${行.说明.slice(0, 18)}`} className="x-推理行" data-类型={行.标签}>
                  <span className="x-推理标签">{行.标签}</span>
                  <span className="x-推理说明">{行.说明}</span>
                  {行.详情 ? <span className="x-推理详情">{行.详情}</span> : null}
                </div>
              ))}
            </div>
          ) : null}
          {显示聚合 && 有实时区块 && 实时过程 ? (
            <过程卡
              过程={实时过程}
              签时间={实时过程.开始}
              展开工具={展开工具}
              on展开工具切换={工具操作.on展开工具切换}
              工具全文={工具全文}
              on工具全文切换={工具操作.on工具全文切换}
              工具复制={工具操作.工具复制}
              on复制工具输出={属性.on复制工具输出}
              on引用工具输出={属性.on引用工具输出}
            />
          ) : null}
          {/* 流式助手气泡：一个气泡覆盖"思考中"和"生成中"两种状态，消除闪烁 */}
          {有实时区块 && (!显示聚合 || 属性.流.文本 || !实时过程) ? (
            <div
              className="x-消息"
              data-角色="assistant"
              data-流="是"
              data-status={属性.流.文本 ? 'streaming' : 'pending'}
              data-区块id="live-assistant"
            >
              {实时过程?.开始 ? null : (
                <div className="x-消息签">
                  <span className="x-消息徽" aria-hidden="true"><神识标识 尺寸={18} /></span>
                  <span className="x-流态" role="status">{属性.流.文本 ? '正在生成' : '正在思考'}</span>
                  <span className="x-流点" aria-hidden="true" />
                </div>
              )}
              {属性.流.文本 ? (
                <div className="x-气泡"><富文本 文本={补齐流式围栏(属性.流.文本)} on引用={属性.on填入} /></div>
              ) : !显示聚合 && 显示思考 && 属性.流.思考 ? (
                <div className="x-思考直播" role="status" aria-live="polite" title={属性.流.思考}>{属性.流.思考.slice(-200)}</div>
              ) : (
                <div className="x-思考占位">正在准备回复…</div>
              )}
            </div>
          ) : null}
          {属性.显示跟进推荐 &&
          属性.当前 &&
          属性.已载会话 === 属性.当前 &&
          !属性.忙 &&
          !属性.流.文本 &&
          属性.草稿为空 &&
          属性.消息们[属性.消息们.length - 1]?.role === 'assistant' &&
          !/本轮生成失败|没有可用的模型|还没有可用的模型/.test(
            String(属性.消息们[属性.消息们.length - 1]?.content || '')
          ) ? (
            <跟进推荐条
              会话id={属性.当前}
              刷新键={`${属性.已载会话}:${属性.消息们.length}:${属性.任务总览数}:${属性.忙 ? 1 : 0}`}
              on填入={属性.on填入}
            />
          ) : null}
        </div>
      )}
      </div>
      {回底 && 属性.消息们.length ? (
        <div className="x-回底条">
          <button
            type="button"
            className="x-回底"
            aria-label="回到最新"
            title="回到最新"
            onClick={() => {
              属性.跟随底.current = true
              设回底(false)
              const 元素 = 体.current
              元素?.scrollTo({ top: 元素.scrollHeight, behavior: 'smooth' })
              window.setTimeout(() => {
                const 框 = 体.current
                if (!框) return
                const 范围 = Math.max(1, 框.scrollHeight - 框.clientHeight)
                设回底(框.scrollTop < 范围 - 120)
              }, 760)
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 4v14M6 12l6 6 6-6" />
            </svg>
            <span>回到最新</span>
          </button>
        </div>
      ) : null}
    </div>
  )
})

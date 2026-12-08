import {
  forwardRef,
  isValidElement,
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
import type { 消息, 任务模板, 工具调用请求, 推理行 } from '../../共享/类型'
import { 复制到剪贴板, 本地键, 写本地 } from './壳工具'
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
  | { 类型: '消息'; id: string; 消息: 消息 }
  | { 类型: '工具组'; id: string; 调用: 工具调用请求[]; 结果: Record<string, 消息> }

export type 消息渲染项 = 历史渲染项 | { 类型: '工具'; id: string; 工具: 工具项 }

type 编辑状态 = { id: string; 值: string } | null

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
  on导出会话: () => void
  on复制工具输出: (项: 工具项) => void
  on引用工具输出: (项: 工具项) => void
}

export type 消息状态 = 'pending' | 'streaming' | 'done' | 'error'

export interface MessageItemProps extends 消息操作属性 {
  项: 消息渲染项
  status?: 消息状态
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
  /** 四卡模式：主聊天只保留最终对话，思考与工具过程交给独立卡片 */
  精简流程?: boolean
}

function 消息时刻(时间?: number | null): string {
  if (!时间) return ''
  const 日 = new Date(时间)
  if (Number.isNaN(日.getTime())) return ''
  return `${String(日.getHours()).padStart(2, '0')}:${String(日.getMinutes()).padStart(2, '0')}`
}

/** 代码块：保留语言标签、一键复制、引用到对话。 */
function 代码块(属性: { children?: ReactNode; on引用?: (文本: string) => void }) {
  const [已复制, 设已复制] = useState(false)
  const 子 = 属性.children
  let 原文 = ''
  let 语言 = ''
  if (isValidElement<{ children?: ReactNode; className?: string }>(子)) {
    原文 = String(子.props.children ?? '').replace(/\n$/, '')
    语言 = String(子.props.className || '').replace(/^language-/, '')
  }
  const 复制 = async () => {
    if (!原文) return
    const 成 = await 复制到剪贴板(原文)
    if (!成) return
    设已复制(true)
    window.setTimeout(() => 设已复制(false), 1600)
  }
  return (
    <div className="x-码块">
      <div className="x-码头">
        <span className="x-码语言">{语言 || '代码'}</span>
        <div className="x-码头作">
          {属性.on引用 ? (
            <button type="button" className="x-码引用" onClick={() => 属性.on引用?.(原文)} aria-label="引用到对话">引用</button>
          ) : null}
          <button type="button" className="x-码复制" onClick={() => void 复制()} aria-label="复制代码块">
            {已复制 ? '已复制' : '复制'}
          </button>
        </div>
      </div>
      <pre>{子}</pre>
    </div>
  )
}

/** 流式输出时代码围栏可能还没闭合，显示前临时补齐，避免半截代码闪成普通文本。 */
function 补齐流式围栏(文本: string): string {
  const 围栏数 = (文本.match(/```/g) || []).length
  return 围栏数 % 2 === 1 ? `${文本}\n\`\`\`` : 文本
}

/** 文本不变时不重新解析 Markdown，避免流式增量带动所有历史正文重算。 */
const 富文本 = memo(function 富文本(属性: { 文本: string; on引用?: (文本: string) => void }) {
  return (
    <div className="x-富文本">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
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

export function MessageItem(属性: MessageItemProps) {
  const 项 = 属性.项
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
      <div className="x-消息签">
        <span className="x-消息徽" aria-hidden="true"><神识标识 尺寸={18} /></span>
        <span className="x-消息名">神识</span>
        <time className="x-消息时">{消息时刻(消息.createdAt)}</time>
      </div>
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
  const 滚动保存器 = useRef<number | null>(null)
  const 区块帧 = useRef<number | null>(null)
  const 区块导航 = useRef<HTMLElement | null>(null)
  useImperativeHandle(ref, () => 体.current as HTMLDivElement)

  useEffect(() => {
    设可见条数(80)
    设回底(false)
  }, [属性.当前])

  const 显示思考 = 属性.显示思考过程 && !属性.精简流程
  const 显示工具 = 属性.显示工具调用 && !属性.精简流程

  const 渲染项们 = useMemo<历史渲染项[]>(() => {
    const 结果索引 = new Map<string, 消息>()
    for (const 项 of 属性.消息们) {
      if (项.role === 'tool' && 项.toolCallId) 结果索引.set(项.toolCallId, 项)
    }
    const 列表: 历史渲染项[] = []
    const 可见 = 属性.消息们.length > 可见条数 ? 属性.消息们.slice(-可见条数) : 属性.消息们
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
  }, [属性.消息们, 可见条数])

  const 可见渲染项们 = useMemo(
    () => 渲染项们.filter((项) => 显示工具 || 项.类型 !== '工具组'),
    [渲染项们, 显示工具]
  )
  const 有实时文本 = Boolean(属性.流.文本)
  const 有实时区块 = 属性.忙 || 有实时文本
  const 区块们 = useMemo(() => {
    const 列表 = 可见渲染项们.map((项) => {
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
    if (显示工具) {
      for (const 项 of 属性.工具记录) 列表.push({ id: 项.id, 名: `工具调用 · ${项.名}` })
    }
    if (有实时区块) 列表.push({ id: 'live-assistant', 名: 有实时文本 ? '实时回复 · 正在生成' : '实时回复 · 正在思考' })
    return 列表
  }, [可见渲染项们, 显示工具, 属性.工具记录, 有实时区块, 有实时文本])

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
  const 显示圆点 = 属性.显示区块导航 && !载入会话中 && !属性.消息读取错误 && !空态 && 区块们.length > 0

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
    if (!显示圆点) return
    const 元素 = 体.current
    if (!元素) return
    const 观察器 = new ResizeObserver(调度区块更新)
    观察器.observe(元素)
    const 消息列 = 元素.querySelector('.x-消息列')
    if (消息列) 观察器.observe(消息列)
    调度区块更新()
    return () => 观察器.disconnect()
  }, [显示圆点, 属性.当前, 调度区块更新])

  useEffect(() => {
    if (显示圆点) 调度区块更新()
    else 设当前区块('')
  }, [显示圆点, 区块们, 调度区块更新])

  useEffect(() => {
    const 栏 = 区块导航.current
    if (!栏 || !当前区块) return
    const 按钮 = Array.from(栏.querySelectorAll<HTMLButtonElement>('button')).find((项) => 项.dataset.区块钮 === 当前区块)
    if (!按钮) return
    const 上 = 按钮.offsetTop
    const 下 = 上 + 按钮.offsetHeight
    if (上 < 栏.scrollTop) 栏.scrollTop = 上
    else if (下 > 栏.scrollTop + 栏.clientHeight) 栏.scrollTop = 下 - 栏.clientHeight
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
        if (显示圆点) 调度区块更新()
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
          {可见渲染项们.map((项) => (
            <MessageItem
              key={项.id}
              项={项}
              status={项.类型 === '消息'
                ? 项.消息.id.startsWith('本地_') && 属性.忙
                  ? 'pending'
                  : 项.消息.role === 'assistant' && /^(?:生成失败|请求失败|发送失败|错误)/.test(String(项.消息.content || ''))
                    ? 'error'
                    : 'done'
                : 'done'}
              忙={属性.忙}
              显示思考过程={显示思考}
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
          {(显示工具 ? 属性.工具记录 : []).map((项) => (
            <MessageItem
              key={项.id}
              项={{ 类型: '工具', id: 项.id, 工具: 项 }}
              status={项.状态 === '运行' ? 'streaming' : 项.状态 === '失败' ? 'error' : 'done'}
              忙={属性.忙}
              显示思考过程={显示思考}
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
          {!属性.精简流程 && 属性.流.推理.length > 0 ? (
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
          {/* 流式助手气泡：一个气泡覆盖"思考中"和"生成中"两种状态，消除闪烁 */}
          {(属性.忙 || 属性.流.文本) ? (
            <div
              className="x-消息"
              data-角色="assistant"
              data-流="是"
              data-status={属性.流.文本 ? 'streaming' : 'pending'}
              data-区块id="live-assistant"
            >
              <div className="x-消息签">
                <span className="x-消息徽" aria-hidden="true"><神识标识 尺寸={18} /></span>
                <span className="x-消息名">神识</span>
                <span className="x-流态" role="status">{属性.流.文本 ? '正在生成' : '正在思考'}</span>
                <span className="x-流点" aria-hidden="true" />
              </div>
              {属性.流.文本 ? (
                <div className="x-气泡"><富文本 文本={补齐流式围栏(属性.流.文本)} on引用={属性.on填入} /></div>
              ) : !属性.精简流程 && 属性.流.思考 ? (
                <div className="x-思考直播" role="status" aria-live="polite" title={属性.流.思考}>{属性.流.思考.slice(-200)}</div>
              ) : (
                <div className="x-思考占位">{属性.精简流程 ? '正在组织回复…' : '正在准备回复…'}</div>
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
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 4v14M6 12l6 6 6-6" />
              </svg>
            </button>
          </div>
        ) : null}
      </div>
      {显示圆点 ? (
        <nav ref={区块导航} className="x-区块导航" aria-label="对话区块导航">
          {区块们.map((项, 序) => {
            const 选中 = 当前区块 === 项.id
            const 说明 = `第 ${序 + 1} 块 · ${项.名}`
            return (
              <button
                key={项.id}
                type="button"
                className="x-区块导航钮"
                data-区块钮={项.id}
                data-当前={选中 ? '是' : '否'}
                aria-current={选中 ? 'step' : undefined}
                aria-label={`定位到${说明}`}
                title={说明}
                onClick={() => 定位区块(项.id)}
              >
                <span className="x-区块导航点" aria-hidden="true" />
              </button>
            )
          })}
        </nav>
      ) : null}
    </div>
  )
})

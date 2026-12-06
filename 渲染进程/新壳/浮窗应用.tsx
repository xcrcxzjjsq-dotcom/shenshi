import { useEffect, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { 桥 } from '../接口/桥接'
import type { 消息 } from '../../共享/类型'
import { 交互内容 } from './交互内容'
import './浮窗.css'
import './新壳-交互.css'

function 渲染正文(文本: string): ReactNode {
  return <ReactMarkdown remarkPlugins={[remarkGfm]}>{文本}</ReactMarkdown>
}

function 取查询(名: string): string {
  try {
    return new URLSearchParams(window.location.search).get(名) || ''
  } catch {
    return ''
  }
}

export function 浮窗应用() {
  const 会话id = useRef(取查询('会话')).current
  const [消息们, 设消息们] = useState<消息[]>([])
  const [流, 设流] = useState('')
  const [输入, 设输入] = useState('')
  const [忙, 设忙] = useState(false)
  const [错, 设错] = useState('')
  const [置顶, 设置顶] = useState(true)
  const 滚动 = useRef<HTMLDivElement>(null)
  const 文本区 = useRef<HTMLTextAreaElement>(null)

  const 滚到底 = () => {
    const 区 = 滚动.current
    if (区) 区.scrollTop = 区.scrollHeight
  }

  const 载入 = async () => {
    if (!会话id) return
    try {
      // 浮窗是精简视图：只取最近一段，避免长会话把整表读进内存
      const 列表 = await 桥.消息.列表(会话id, 200)
      设消息们(列表)
      window.setTimeout(滚到底, 40)
    } catch (异常) {
      设错(异常 instanceof Error ? 异常.message : String(异常))
    }
  }

  useEffect(() => {
    // 标题条自绘拖动，松手 / 失焦都要停，避免窗口一直跟着光标
    const 停拖 = () => void 桥.系统.窗口控制.停止拖动().catch(() => undefined)
    window.addEventListener('pointerup', 停拖)
    window.addEventListener('pointercancel', 停拖)
    window.addEventListener('blur', 停拖)
    return () => {
      window.removeEventListener('pointerup', 停拖)
      window.removeEventListener('pointercancel', 停拖)
      window.removeEventListener('blur', 停拖)
    }
  }, [])

  useEffect(() => {
    void 载入()
    void 桥.浮窗.状态().then((态) => 设置顶(态.置顶)).catch(() => undefined)
    const 停 = 桥.事件.聊天((事件) => {
      const 事件会话 = 'conversationId' in 事件 ? String(事件.conversationId || '') : ''
      if (事件会话 && 事件会话 !== 会话id) return
      if (事件.type === '用户消息') {
        设消息们((旧) => {
          if (旧.some((项) => 项.id === 事件.消息.id)) return 旧
          const 清掉本地 = 旧.filter(
            (项) => !(项.id.startsWith('本地-') && 项.conversationId === 事件.conversationId && 项.role === 'user')
          )
          return [...清掉本地, 事件.消息]
        })
        window.setTimeout(滚到底, 20)
      } else if (事件.type === '增量') {
        设流((旧) => 旧 + 事件.text)
        window.setTimeout(滚到底, 20)
      } else if (事件.type === '完成' || 事件.type === '错误' || 事件.type === '排队取消') {
        设忙(false)
        if (事件.type === '错误') 设错(事件.message || '本轮出错')
        设流('')
        void 载入()
      }
    })
    return 停
  }, [会话id])

  const 发送内容 = async (文本: string) => {
    文本 = 文本.trim()
    if (!文本 || 忙 || !会话id) return
    设输入('')
    设错('')
    设忙(true)
    try {
      const 结果 = await 桥.聊天.发送({ conversationId: 会话id, text: 文本, attachments: [] })
      if (!结果.ok) {
        设错(结果.message || '发送失败')
        设输入(文本)
        设忙(false)
      } else {
        设消息们((旧) => [...旧, {
          id: `本地-${Date.now()}`,
          conversationId: 会话id,
          role: 'user',
          content: 文本,
          reasoning: null,
          toolCalls: null,
          toolCallId: null,
          toolName: null,
          createdAt: Date.now()
        }])
        window.setTimeout(滚到底, 30)
      }
    } catch (异常) {
      设错(异常 instanceof Error ? 异常.message : String(异常))
      设输入(文本)
      设忙(false)
    }
  }

  const 发送 = () => 发送内容(输入)

  const 顶栏按钮 = (标签: string, 动作: () => void, 类 = '') => (
    <button type="button" className={`x-浮窗钮 ${类}`} aria-label={标签} title={标签} onClick={动作}>
      {标签}
    </button>
  )

  if (!会话id) {
    return (
      <div className="x-浮窗根 x-浮窗缺">
        <strong>浮窗缺少会话参数</strong>
        <span>请从主窗口重新打开对话浮窗。</span>
        <button type="button" onClick={() => void 桥.浮窗.打开主窗口()}>返回主窗口</button>
      </div>
    )
  }

  return (
    <div className="x-浮窗根">
      <header
        className="x-浮窗头"
        onDoubleClick={() => void 桥.浮窗.打开主窗口()}
        onPointerDown={(事件) => {
          if (事件.button !== 0) return
          if ((事件.target as HTMLElement).closest('button')) return
          void 桥.系统.窗口控制.开始拖动().catch(() => undefined)
        }}
      >
        <div className="x-浮窗标">
          <span className="x-浮窗纹" aria-hidden="true" />
          <span>神识 · 浮窗对话</span>
        </div>
        <div className="x-浮窗钮组">
          {顶栏按钮(置顶 ? '取消置顶' : '置顶', () => {
            void 桥.浮窗.置顶(!置顶).then((响应) => 设置顶(响应.置顶)).catch(() => {})
          }, '顶')}
          {顶栏按钮('主窗口', () => void 桥.浮窗.打开主窗口(), '主')}
          {顶栏按钮('最小化', () => void 桥.浮窗.最小化(), '小')}
          {顶栏按钮('关闭', () => void 桥.浮窗.关闭(), '关')}
        </div>
      </header>

      <main className="x-浮窗滚" ref={滚动} aria-label="浮窗对话记录">
        {消息们.length === 0 && !流 ? (
          <div className="x-浮窗空">
            <span className="x-浮窗空纹" aria-hidden="true" />
            <p>从主窗口带过来的对话会实时出现在这里。</p>
          </div>
        ) : null}
        {消息们.map((项) => (
          <div key={项.id} className="x-浮窗条" data-角色={项.role}>
            <div className="x-浮窗气泡">
              {项.role === 'assistant' ? (
                <交互内容
                  文本={项.content}
                  渲染正文={渲染正文}
                  on填入={设输入}
                  on发送={(文本) => void 发送内容(文本)}
                />
              ) : (
                <div className="x-浮窗纯文">{项.content}</div>
              )}
            </div>
          </div>
        ))}
        {流 ? (
          <div className="x-浮窗条" data-角色="assistant">
            <div className="x-浮窗气泡 x-浮窗流">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{流}</ReactMarkdown>
              <span className="x-浮窗光标" aria-hidden="true" />
            </div>
          </div>
        ) : null}
        {忙 && !流 ? <div className="x-浮窗思考" role="status">神识正在思考…</div> : null}
      </main>

      {错 ? <div className="x-浮窗错" role="alert">{错}</div> : null}

      <footer className="x-浮窗脚">
        <textarea
          ref={文本区}
          className="x-浮窗输入"
          value={输入}
          rows={2}
          placeholder={忙 ? '本轮进行中，可继续输入下一句…' : '输入消息，Enter 发送'}
          aria-label="浮窗输入框"
          onChange={(事件) => 设输入(事件.target.value)}
          onKeyDown={(事件) => {
            if (事件.key === 'Enter' && !事件.shiftKey && !事件.nativeEvent.isComposing) {
              事件.preventDefault()
              void 发送()
            }
          }}
        />
        <div className="x-浮窗脚行">
          <span className="x-浮窗提示">与主窗口共享同一会话 · 关闭不丢进度</span>
          {忙 ? (
            <button type="button" className="x-浮窗停" onClick={() => void 桥.聊天.停止(会话id).then(() => 设忙(false)).catch(() => { 设忙(false); 设错('停止失败') })}>
              停止
            </button>
          ) : null}
          <button type="button" className="x-浮窗发" disabled={!输入.trim() || 忙} onClick={() => void 发送()}>
            发送
          </button>
        </div>
      </footer>
    </div>
  )
}

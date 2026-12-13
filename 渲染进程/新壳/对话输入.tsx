import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type MutableRefObject
} from 'react'
import { createPortal } from 'react-dom'
import { 桥 } from '../接口/桥接'
import type {
  附件内容,
  对话上下文条目,
  对话上下文类型,
  技能信息,
  连接器信息,
  专家团信息,
  项目
} from '../../共享/类型'
import type { 中枢概览 } from '../../共享/模型中枢'
import { 模型快速选择 } from './模型快速选择'
import { 工作模式项们, type 工作模式 } from './工作模式'
import { 字节大小, 取末段, 复制到剪贴板 } from './壳工具'

type 浮层类型 = '' | '添加' | '工作台' | '工作模式' | '专家' | '触发' | '项目'
type 触发符 = '#' | '@' | '/'
interface 已选上下文 extends 对话上下文条目 { 附件名: string }

/** 输入框最小高度；高度上限跟随样式里的 max-height，最多长到六行。 */
const 输入最小高 = 56

function 取输入最大高(框: HTMLTextAreaElement): number {
  const 样式上限 = Number.parseFloat(window.getComputedStyle(框).maxHeight)
  if (Number.isFinite(样式上限) && 样式上限 > 0) return Math.max(输入最小高, 样式上限)
  return Math.max(160, Math.min(520, window.innerHeight - 260))
}

function 取内容高(框: HTMLTextAreaElement, 最大高: number): number {
  // 先把高度归零，再读 scrollHeight，才能拿到内容的真实高度而不是上一次的框高。
  框.style.height = '0px'
  return Math.min(最大高, Math.max(输入最小高, 框.scrollHeight))
}

interface 输入状态 {
  草稿: string
  上下文: 已选上下文[]
  浮层: 浮层类型
  触发符: 触发符
  查询: string
  类型: 对话上下文类型
  结果: 对话上下文条目[]
  检索中: boolean
  高亮: number
  起点: number
  终点: number
  提示: string
}
type 输入动作 =
  | { type: '草稿'; 值: string }
  | { type: '浮层'; 值: 浮层类型; 触发符?: 触发符; 查询?: string; 起点?: number; 终点?: number }
  | { type: '查询'; 值: string; 终点: number }
  | { type: '类型'; 值: 对话上下文类型 }
  | { type: '结果'; 值: 对话上下文条目[]; 检索中: boolean }
  | { type: '高亮'; 值: number }
  | { type: '添加'; 值: 已选上下文 }
  | { type: '删除'; id: string }
  | { type: '排序'; 从: number; 到: number }
  | { type: '清空上下文' }
  | { type: '提示'; 值: string }

const 初始状态 = (草稿: string): 输入状态 => ({
  草稿,
  上下文: [],
  浮层: '',
  触发符: '#',
  查询: '',
  类型: 'file',
  结果: [],
  检索中: false,
  高亮: 0,
  起点: -1,
  终点: -1,
  提示: ''
})

function 输入归约(状态: 输入状态, 动作: 输入动作): 输入状态 {
  switch (动作.type) {
    case '草稿': return { ...状态, 草稿: 动作.值 }
    case '浮层':
      return {
        ...状态,
        浮层: 动作.值,
        触发符: 动作.触发符 ?? 状态.触发符,
        查询: 动作.查询 ?? '',
        高亮: 0,
        起点: 动作.起点 ?? -1,
        终点: 动作.终点 ?? -1,
        结果: 动作.值 === '触发' ? 状态.结果 : [],
        提示: ''
      }
    case '查询': return { ...状态, 查询: 动作.值, 终点: 动作.终点, 高亮: 0 }
    case '类型': return { ...状态, 类型: 动作.值, 高亮: 0, 结果: [] }
    case '结果': return { ...状态, 结果: 动作.值, 检索中: 动作.检索中 }
    case '高亮': return { ...状态, 高亮: 动作.值 }
    case '添加': return { ...状态, 上下文: 状态.上下文.some((项) => 项.id === 动作.值.id) ? 状态.上下文 : [...状态.上下文, 动作.值], 查询: '', 起点: -1, 终点: -1, 提示: '' }
    case '删除': return { ...状态, 上下文: 状态.上下文.filter((项) => 项.id !== 动作.id) }
    case '排序': {
      if (动作.从 === 动作.到 || 动作.从 < 0 || 动作.到 < 0 || 动作.从 >= 状态.上下文.length || 动作.到 >= 状态.上下文.length) return 状态
      const 上下文 = [...状态.上下文]
      const [项] = 上下文.splice(动作.从, 1)
      上下文.splice(动作.到, 0, 项)
      return { ...状态, 上下文 }
    }
    case '清空上下文': return { ...状态, 上下文: [], 浮层: '', 查询: '', 结果: [] }
    case '提示': return { ...状态, 提示: 动作.值, 检索中: false }
    default: return 状态
  }
}

function 类型名(类型: 对话上下文类型): string {
  return 类型 === 'file' ? '#file' : 类型 === 'folder' ? '#folder' : '#gitCommit'
}

/** 已选上下文：支持删除和拖拽排序，图片直接显示缩略图 */
export function ContextChips(属性: {
  上下文: 已选上下文[]
  附件: 附件内容[]
  on删除上下文: (项: 已选上下文) => void
  on删除附件: (序: number) => void
  on排序: (从: number, 到: number) => void
}) {
  if (!属性.上下文.length && !属性.附件.length) return null
  return (
    <div className="x-上下文片组" aria-label="已选上下文">
      {属性.上下文.map((项, 序) => {
        const 附件 = 属性.附件.find((附件项) => 附件项.name === 项.附件名)
        return (
          <span
            key={项.id}
            className="x-上下文片"
            data-已选="是"
            draggable
            onDragStart={(事件) => {
              事件.dataTransfer.setData('application/x-shenshi-context', String(序))
              事件.dataTransfer.effectAllowed = 'move'
            }}
            onDragOver={(事件) => {
              if (事件.dataTransfer.types.includes('application/x-shenshi-context')) 事件.preventDefault()
            }}
            onDrop={(事件) => {
              const 从 = Number(事件.dataTransfer.getData('application/x-shenshi-context'))
              if (Number.isInteger(从)) {
                事件.preventDefault()
                事件.stopPropagation()
                属性.on排序(从, 序)
              }
            }}
            title={项.说明 || 项.路径}
          >
            {附件?.图片数据 ? <img src={附件.图片数据} alt="" /> : <span className="x-上下文片型">{类型名(项.类型)}</span>}
            <span className="x-上下文片名">{项.名称}</span>
            <button type="button" aria-label={`移除 ${项.名称}`} onClick={() => 属性.on删除上下文(项)}>×</button>
          </span>
        )
      })}
      {属性.附件.filter((附件) => !属性.上下文.some((项) => 项.附件名 === 附件.name)).map((附件) => {
        const 序 = 属性.附件.indexOf(附件)
        return (
          <span key={`${附件.name}_${序}`} className="x-上下文片" title={`${附件.name} · ${字节大小(附件.size)}`}>
            {附件.图片数据 ? <img src={附件.图片数据} alt="" /> : <span className="x-上下文片型">附件</span>}
            <span className="x-上下文片名">{附件.name}</span>
            <small>{字节大小(附件.size)}</small>
            <button type="button" aria-label={`移除 ${附件.name}`} onClick={() => 属性.on删除附件(序)}>×</button>
          </span>
        )
      })}
    </div>
  )
}

interface 检索动作 {
  id: string
  名称: string
  说明: string
  类型?: 对话上下文类型
  on选择: () => void
}

/** #/@// 共用的检索浮层；文件类型可多选，技能与命令选择后关闭 */
type 提及命令 = { 键: '@browser' | '@model'; 名称: string; 说明: string }

function 匹配提及命令(查询: string): 提及命令[] {
  const 词 = 查询.trim().toLowerCase()
  const 结果: 提及命令[] = []
  if (!词 || 'browser'.startsWith(词) || '浏览器'.includes(词) || '网页'.includes(词) || '当前页'.includes(词)) {
    结果.push({ 键: '@browser', 名称: '@browser', 说明: '引用当前浏览器页面正文' })
  }
  if (!词 || 'model'.startsWith(词) || '模型'.includes(词) || '切换'.includes(词)) {
    结果.push({ 键: '@model', 名称: '@model', 说明: '打开模型快选，切换本轮模型' })
  }
  return 结果
}

export function MentionPopover(属性: {
  触发符: 触发符
  查询: string
  类型: 对话上下文类型
  结果: 对话上下文条目[]
  检索中: boolean
  高亮: number
  技能: 技能信息[]
  连接器: 连接器信息[]
  工作目录: string
  动作: 检索动作[]
  已选: Set<string>
  on类型: (类型: 对话上下文类型) => void
  on高亮: (序: number) => void
  on选择上下文: (项: 对话上下文条目) => void
  on选择技能: (名称: string) => void
  on选择连接器: (名称: string) => void
  on选择目录: () => void
  on引用浏览器: () => void
  on切换模型: () => void
}) {
  const 词 = 属性.查询.trim().toLowerCase()
  const 命令 = 匹配提及命令(属性.查询)
  const 技能 = 属性.技能.filter((项) => !词 || `${项.name} ${项.description || ''}`.toLowerCase().includes(词)).slice(0, 8)
  const 连接器 = 属性.连接器.filter((项) => !词 || `${项.名称} ${项.类型}`.toLowerCase().includes(词)).slice(0, 6)
  return (
    <div className="x-输入浮层 x-提及浮层" role="dialog" aria-label="添加上下文" onMouseDown={(事件) => 事件.preventDefault()}>
      {属性.触发符 === '#' ? (
        <div className="x-提及类型" role="tablist">
          {(['file', 'folder', 'gitCommit'] as 对话上下文类型[]).map((类型) => (
            <button key={类型} type="button" role="tab" aria-selected={属性.类型 === 类型} onClick={() => 属性.on类型(类型)}>
              {类型名(类型)}
            </button>
          ))}
          <span>可多选</span>
        </div>
      ) : null}
      <div className="x-提及查询">{属性.触发符}{属性.查询}<i /></div>
      <div className="x-提及列表" role="listbox">
        {属性.触发符 === '/' ? 属性.动作.map((动作, 序) => (
          <button key={动作.id} type="button" role="option" aria-selected={属性.高亮 === 序} onMouseEnter={() => 属性.on高亮(序)} onClick={动作.on选择}>
            <span>{动作.名称}</span><small>{动作.说明}</small>
          </button>
        )) : null}
        {属性.触发符 === '@' ? (
          <>
            {命令.length ? <div className="x-提及组名">快捷引用</div> : null}
            {命令.map((项, 序) => (
              <button
                key={项.键}
                type="button"
                role="option"
                aria-selected={属性.高亮 === 序}
                onMouseEnter={() => 属性.on高亮(序)}
                onClick={() => {
                  if (项.键 === '@browser') 属性.on引用浏览器()
                  else 属性.on切换模型()
                }}
              >
                <span>{项.名称}</span><small>{项.说明}</small>
              </button>
            ))}
            {技能.length ? <div className="x-提及组名">技能</div> : null}
            {技能.map((项, 序) => (
              <button
                key={项.file}
                type="button"
                role="option"
                aria-selected={属性.高亮 === 命令.length + 序}
                onMouseEnter={() => 属性.on高亮(命令.length + 序)}
                onClick={() => 属性.on选择技能(项.name)}
              >
                <span>@{项.name}</span><small>{项.description || '已启用技能'}</small>
              </button>
            ))}
            {连接器.length ? <div className="x-提及组名">灵脉</div> : null}
            {连接器.map((项, 序) => (
              <button
                key={项.id}
                type="button"
                role="option"
                aria-selected={属性.高亮 === 命令.length + 技能.length + 序}
                onMouseEnter={() => 属性.on高亮(命令.length + 技能.length + 序)}
                onClick={() => 属性.on选择连接器(项.名称)}
              >
                <span>@{项.名称}</span><small>{项.类型} · {项.条目数} 条</small>
              </button>
            ))}
            {!命令.length && !技能.length && !连接器.length ? <div className="x-提及空">没有匹配的技能或灵脉</div> : null}
          </>
        ) : null}
        {属性.触发符 === '#' ? (
          !属性.工作目录 ? (
            <div className="x-提及空">
              <span>选择工作文件夹后即可检索文件、文件夹和 Git 提交</span>
              <button type="button" onClick={属性.on选择目录}>选择工作文件夹</button>
            </div>
          ) : (
            <>
              {属性.检索中 ? <div className="x-提及空">正在检索…</div> : null}
              {!属性.检索中 && !属性.结果.length ? <div className="x-提及空">没有匹配结果</div> : null}
              {属性.结果.map((项, 序) => (
                <button key={项.id} type="button" role="option" aria-selected={属性.高亮 === 序} data-已选={属性.已选.has(项.id) ? '是' : '否'} onMouseEnter={() => 属性.on高亮(序)} onClick={() => 属性.on选择上下文(项)}>
                  <span>{项.名称}{属性.已选.has(项.id) ? <b>已添加</b> : null}</span>
                  <small>{项.说明 || 项.路径}</small>
                </button>
              ))}
            </>
          )
        ) : null}
      </div>
      <div className="x-提及脚">↑↓ 选择 · Enter 添加 · Esc 关闭</div>
    </div>
  )
}

/** 输入区工作文件夹菜单：当前文件夹、已有项目、退出项目与创建项目 */
function 工作文件夹菜单(属性: {
  工作目录: string
  默认工作目录: string
  项目们: 项目[]
  当前项目id: string
  on选择目录: () => void
  on管理工作目录: () => void
  on选择项目: (id: string) => void
  on移出项目: () => void
  on创建项目: () => void
}) {
  const 当前项目 = 属性.项目们.find((项) => 项.id === 属性.当前项目id)
  const 任务路径 = 属性.工作目录 || 当前项目?.folder || ''
  const 全局路径 = 属性.默认工作目录.trim()
  const 用全局 = !任务路径 && Boolean(全局路径)
  const 名称 = 当前项目?.name || (任务路径 ? 取末段(任务路径) : '选择工作文件夹')
  const 其他项目 = 属性.项目们.filter((项) => 项.id !== 属性.当前项目id)
  return (
    <div className="x-输入浮层 x-项目菜单" role="menu" aria-label="工作文件夹">
      <button
        type="button"
        className="x-项目当前"
        role="menuitem"
        title={任务路径 ? `更换工作文件夹：${任务路径}` : 用全局 ? `当前会话未绑定文件夹，使用全局默认：${全局路径}` : '选择工作文件夹'}
        onClick={属性.on选择目录}
      >
        <span className="x-项目当前图标" aria-hidden="true">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 7.2A1.8 1.8 0 0 1 4.8 5.4h4.5l1.9 2h8A1.8 1.8 0 0 1 21 9.2v7.6a1.8 1.8 0 0 1-1.8 1.8H4.8A1.8 1.8 0 0 1 3 16.8V7.2Z" />
          </svg>
        </span>
        <span className="x-项目当前名">{名称}</span>
        <span className="x-项目编辑" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
        </span>
      </button>

      {用全局 ? (
        <button
          type="button"
          className="x-项目默认"
          role="menuitem"
          title={`全局默认工作区：${全局路径}；点击管理`}
          onClick={属性.on管理工作目录}
        >
          <span className="x-项目默认图标" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 7.2A1.8 1.8 0 0 1 4.8 5.4h4.5l1.9 2h8A1.8 1.8 0 0 1 21 9.2v7.6a1.8 1.8 0 0 1-1.8 1.8H4.8A1.8 1.8 0 0 1 3 16.8V7.2Z" />
            </svg>
          </span>
          <span className="x-项目默认文">
            <span className="x-项目默认名">默认工作区</span>
            <span className="x-项目默认路" title={全局路径}>{全局路径}</span>
          </span>
          <span className="x-项目默认改">管理</span>
        </button>
      ) : null}

      {其他项目.length ? (
        <>
          <div className="x-项目组名">项目</div>
          {其他项目.map((项) => (
            <button
              key={项.id}
              type="button"
              className="x-项目行"
              role="menuitem"
              disabled={!项.folder}
              title={项.folder || '这个项目还没有绑定文件夹'}
              onClick={() => 属性.on选择项目(项.id)}
            >
              <span className="x-项目行图标" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 7.2A1.8 1.8 0 0 1 4.8 5.4h4.5l1.9 2h8A1.8 1.8 0 0 1 21 9.2v7.6a1.8 1.8 0 0 1-1.8 1.8H4.8A1.8 1.8 0 0 1 3 16.8V7.2Z" />
                </svg>
              </span>
              <span className="x-项目行文">
                <span className="x-项目行名">{项.name}</span>
                {!项.folder ? <span className="x-项目行注">未绑定文件夹</span> : null}
              </span>
            </button>
          ))}
        </>
      ) : null}

      <div className="x-添加分隔" role="separator" />
      <button
        type="button"
        className="x-项目动作"
        role="menuitem"
        disabled={!任务路径 && !属性.当前项目id}
        onClick={属性.on移出项目}
      >
        <span className="x-项目动作符" aria-hidden="true">×</span>
        <span>不在项目中工作</span>
      </button>
      <button type="button" className="x-项目动作" role="menuitem" onClick={属性.on创建项目}>
        <span className="x-项目动作符" aria-hidden="true">＋</span>
        <span>创建项目</span>
      </button>
    </div>
  )
}

function 工作模式图标(模式: 工作模式) {
  if (模式 === '工作') {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3.5 8.5h17v10h-17zM9 8.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v2.5M3.5 12.5h17" />
      </svg>
    )
  }
  if (模式 === '编码') {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 4.5l-3 15" />
      </svg>
    )
  }
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4v-4H6a2 2 0 0 1-2-2V5Z" />
    </svg>
  )
}

export function Composer(属性: {
  会话id: string
  草稿: string
  on草稿: (值: string) => void
  附件: 附件内容[]
  on添加附件: (列表: 附件内容[]) => void
  on删除附件: (序: number) => void
  on删除附件名: (名称: string) => void
  on选择附件: () => void
  on选择文件夹附件: () => void
  on拖入: (事件: DragEvent) => void
  on粘贴: (事件: ClipboardEvent) => void
  on按键: (事件: ReactKeyboardEvent<HTMLTextAreaElement>) => void
  输入引用: MutableRefObject<HTMLTextAreaElement | null>
  模型库: 中枢概览 | null
  on选择模型: (id: string) => void
  on去设置模型: (id?: string) => void
  自动路由: boolean
  自动路由可用: boolean
  自动路由原因: string
  on选择自动路由: () => void
  录音中: boolean
  on语音: () => void
  忙: boolean
  可发送: boolean
  on发送: () => void
  on停止: () => void
  工作目录: string
  on选择目录: () => void
  默认工作目录: string
  on管理工作目录: () => void
  项目们: 项目[]
  当前项目id: string
  on选择项目: (id: string) => void
  on移出项目: () => void
  on创建项目: () => void
  执行模式: '自动' | '规划' | '问答'
  on执行模式: (模式: '自动' | '规划' | '问答') => void
  工作模式: 工作模式
  on工作模式: (模式: 工作模式) => void
  团队id: string
  团队: 专家团信息[]
  技能: 技能信息[]
  连接器: 连接器信息[]
  on团队: (id: string) => void
  任务队列数?: number
  任务队列开?: boolean
  on打开任务队列?: () => void
  状态区?: ReactNode
  辅助信息?: ReactNode
}) {
  const [状态, 派发] = useReducer(输入归约, 属性.草稿, 初始状态)
  const [拖拽中, 设拖拽中] = useState(false)
  const [优化中, 设优化中] = useState(false)
  const [右键菜单, 设右键菜单] = useState<{ x: number; y: number; 有选区: boolean } | null>(null)
  const [模型开, 设模型开] = useState(false)
  const 根 = useRef<HTMLDivElement | null>(null)
  /** 任务文件夹优先；没有任务文件夹时，文件检索跟随设置里的全局工作目录 */
  const 有效工作目录 = 属性.工作目录 || 属性.默认工作目录.trim()
  const 当前工作模式项 = 工作模式项们.find((项) => 项.键 === 属性.工作模式) || 工作模式项们[0]

  useEffect(() => {
    if (状态.草稿 !== 属性.草稿) 派发({ type: '草稿', 值: 属性.草稿 })
  }, [属性.草稿])
  useEffect(() => {
    派发({ type: '清空上下文' })
  }, [属性.会话id])

  useLayoutEffect(() => {
    const 框 = 属性.输入引用.current
    if (!框) return
    const 应用高度 = () => {
      const 最大高 = 取输入最大高(框)
      const 高 = 取内容高(框, 最大高)
      框.style.height = `${高}px`
      框.style.overflowY = 框.scrollHeight > 高 + 1 ? 'auto' : 'hidden'
    }
    应用高度()
    // 窗口高度变化会改变最大高度；容器宽度变化会让占位文字重新折行，二者都要重算。
    window.addEventListener('resize', 应用高度)
    let 上次宽 = 根.current ? Math.round(根.current.getBoundingClientRect().width) : 0
    const 观察宽度 = new ResizeObserver(() => {
      const 宽 = 根.current ? Math.round(根.current.getBoundingClientRect().width) : 0
      if (宽 === 上次宽) return
      上次宽 = 宽
      应用高度()
    })
    if (根.current) 观察宽度.observe(根.current)
    return () => {
      观察宽度.disconnect()
      window.removeEventListener('resize', 应用高度)
    }
  }, [状态.草稿, 属性.输入引用])

  useEffect(() => {
    if (!状态.浮层) return
    const 点外 = (事件: MouseEvent) => {
      if (根.current && !根.current.contains(事件.target as Node)) 派发({ type: '浮层', 值: '' })
    }
    window.addEventListener('mousedown', 点外)
    return () => window.removeEventListener('mousedown', 点外)
  }, [状态.浮层])

  // 工作文件夹是贴在胶囊上的下拉，点输入区其他位置也应收起，而不是只在整张作曲卡外才关闭
  useEffect(() => {
    if (状态.浮层 !== '项目') return
    const 点外 = (事件: MouseEvent) => {
      const 包 = 根.current?.querySelector('.x-作曲目录包')
      if (包 && !包.contains(事件.target as Node)) 派发({ type: '浮层', 值: '' })
    }
    const 按Esc = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 派发({ type: '浮层', 值: '' })
    }
    document.addEventListener('mousedown', 点外)
    document.addEventListener('keydown', 按Esc)
    return () => {
      document.removeEventListener('mousedown', 点外)
      document.removeEventListener('keydown', 按Esc)
    }
  }, [状态.浮层])

  useEffect(() => {
    if (!状态.浮层) return
    设模型开(false)
  }, [状态.浮层])

  useEffect(() => {
    if (状态.浮层 !== '触发' || 状态.触发符 !== '#' || !有效工作目录) return
    let 有效 = true
    派发({ type: '结果', 值: 状态.结果, 检索中: true })
    const 计时 = window.setTimeout(() => {
      void 桥.系统.检索上下文(有效工作目录, 状态.查询, 状态.类型).then((结果) => {
        if (有效) 派发({ type: '结果', 值: 结果, 检索中: false })
      }).catch((错误) => {
        if (有效) 派发({ type: '提示', 值: 错误 instanceof Error ? 错误.message : String(错误) })
      })
    }, 180)
    return () => {
      有效 = false
      window.clearTimeout(计时)
    }
  }, [状态.浮层, 状态.触发符, 状态.查询, 状态.类型, 有效工作目录])

  const 写草稿 = (值: string) => {
    派发({ type: '草稿', 值 })
    属性.on草稿(值)
  }

  const 插入表情 = (表情: string) => {
    const 框 = 属性.输入引用.current
    const 起 = 框?.selectionStart ?? 状态.草稿.length
    const 止 = 框?.selectionEnd ?? 状态.草稿.length
    const 新值 = `${状态.草稿.slice(0, 起)}${表情}${状态.草稿.slice(止)}`
    写草稿(新值)
    window.requestAnimationFrame(() => {
      if (!框) return
      框.focus()
      const 位 = 起 + 表情.length
      框.setSelectionRange(位, 位)
    })
  }

  const 切模型 = (开: boolean) => {
    设模型开(开)
    if (开) {
      派发({ type: '浮层', 值: '' })
    }
  }

  /** 输入框右键只保留文字菜单：复制、剪切、粘贴、全选，和划词菜单一样不塞图标 */
  useEffect(() => {
    if (!右键菜单) return
    const 关 = () => 设右键菜单(null)
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 关()
    }
    window.addEventListener('pointerdown', 关)
    window.addEventListener('keydown', 按键)
    return () => {
      window.removeEventListener('pointerdown', 关)
      window.removeEventListener('keydown', 按键)
    }
  }, [右键菜单])

  const 选中文本 = () => {
    const 框 = 属性.输入引用.current
    if (!框) return ''
    return 框.value.slice(框.selectionStart ?? 0, 框.selectionEnd ?? 0)
  }

  const 复制选区 = async () => {
    const 文本 = 选中文本()
    if (!文本) return
    const 成 = await 复制到剪贴板(文本)
    设右键菜单(null)
    if (!成) 派发({ type: '提示', 值: '复制失败：剪贴板不可用' })
  }

  const 剪切选区 = async () => {
    const 框 = 属性.输入引用.current
    if (!框) return
    const 起 = 框.selectionStart ?? 0
    const 终 = 框.selectionEnd ?? 起
    const 文本 = 框.value.slice(起, 终)
    if (!文本) return
    const 成 = await 复制到剪贴板(文本)
    设右键菜单(null)
    if (!成) {
      派发({ type: '提示', 值: '剪切失败：剪贴板不可用' })
      return
    }
    const 新 = `${框.value.slice(0, 起)}${框.value.slice(终)}`
    写草稿(新)
    window.setTimeout(() => {
      框.focus()
      框.setSelectionRange(起, 起)
    }, 0)
  }

  const 粘贴到选区 = async () => {
    const 框 = 属性.输入引用.current
    if (!框) return
    try {
      const 文本 = await navigator.clipboard.readText()
      设右键菜单(null)
      if (!文本) return
      const 起 = 框.selectionStart ?? 框.value.length
      const 终 = 框.selectionEnd ?? 起
      const 新 = `${框.value.slice(0, 起)}${文本}${框.value.slice(终)}`
      写草稿(新)
      window.setTimeout(() => {
        const 位 = 起 + 文本.length
        框.focus()
        框.setSelectionRange(位, 位)
        检测触发(新, 位)
      }, 0)
    } catch {
      派发({ type: '提示', 值: '无法读取剪贴板，请用 Ctrl+V 粘贴' })
    }
  }

  const 全选输入 = () => {
    const 框 = 属性.输入引用.current
    if (!框) return
    设右键菜单(null)
    框.focus()
    框.select()
  }
  const 检测触发 = (值: string, 光标: number) => {
    const 匹配 = 值.slice(0, 光标).match(/(?:^|\s)([#@/])([^\s#@/]*)$/)
    if (!匹配) {
      if (状态.浮层 === '触发') 派发({ type: '浮层', 值: '' })
      return
    }
    const 符 = 匹配[1] as 触发符
    const 查询 = 匹配[2] || ''
    const 起点 = 光标 - 查询.length - 1
    if (状态.浮层 === '触发' && 状态.触发符 === 符) 派发({ type: '查询', 值: 查询, 终点: 光标 })
    else 派发({ type: '浮层', 值: '触发', 触发符: 符, 查询, 起点, 终点: 光标 })
  }
  const 移除触发文本 = (): string => {
    if (状态.起点 < 0 || 状态.终点 < 状态.起点) return 状态.草稿
    return `${状态.草稿.slice(0, 状态.起点)}${状态.草稿.slice(状态.终点)}`
  }
  const 关闭并聚焦 = () => {
    派发({ type: '浮层', 值: '' })
    window.setTimeout(() => 属性.输入引用.current?.focus(), 0)
  }
  const 插入文本 = (文本: string) => {
    const 基 = 移除触发文本()
    写草稿(`${基}${基 && !基.endsWith(' ') ? ' ' : ''}${文本} `)
    关闭并聚焦()
  }
  const 选择上下文 = async (项: 对话上下文条目) => {
    if (状态.上下文.some((上下文) => 上下文.id === 项.id)) {
      派发({ type: '提示', 值: '这个上下文已经添加，可直接继续选择其他项' })
      return
    }
    try {
      const 附件 = await 桥.系统.读取上下文附件(属性.工作目录, 项)
      属性.on添加附件([附件])
      派发({ type: '添加', 值: { ...项, 附件名: 附件.name } })
      // await 后从 DOM 读取最新草稿，避免闭包旧值覆盖用户在等待期间的新输入
      const ta = 属性.输入引用.current
      if (ta && 状态.起点 >= 0 && 状态.终点 > 状态.起点) {
        const 最新 = ta.value
        // 仅当触发文本仍在原位时才移除，否则保留用户新输入
        if (最新.slice(状态.起点, 状态.终点) === 状态.查询 && 最新.slice(状态.起点 - 1, 状态.起点) === 状态.触发符) {
          写草稿(`${最新.slice(0, 状态.起点)}${最新.slice(状态.终点)}`)
        }
      }
      ta?.focus()
    } catch (错误) {
      派发({ type: '提示', 值: 错误 instanceof Error ? 错误.message : String(错误) })
    }
  }
  const 提交 = () => {
    if (!属性.可发送) return
    属性.on发送()
    派发({ type: '清空上下文' })
  }
  const 优化输入 = async () => {
    const 原文 = 状态.草稿.trim()
    if (!原文 || 优化中) return
    设优化中(true)
    派发({ type: '提示', 值: '正在优化输入…' })
    try {
      const 结果 = await 桥.提示词.增强(原文)
      const 优化文 = String(结果.优化文 || '').trim()
      if (!结果.ok || !优化文) throw new Error(结果.message || '没有生成可用的优化结果')
      // 请求期间用户可能继续输入：只覆盖仍是原文的草稿，别把新写的内容冲掉
      const 当前文本 = (属性.输入引用.current?.value ?? 状态.草稿).trim()
      if (当前文本 !== 原文) {
        派发({ type: '提示', 值: '输入已变化，已保留你刚写的内容；需要时再点一次优化' })
        return
      }
      写草稿(优化文)
      派发({ type: '提示', 值: 结果.来源 === '本机' ? '已用本机规则优化输入' : '已优化输入' })
      属性.输入引用.current?.focus()
    } catch (错误) {
      派发({ type: '提示', 值: `优化失败：${错误 instanceof Error ? 错误.message : String(错误)}` })
    } finally {
      设优化中(false)
    }
  }

  const 斜杠动作 = ([
    { id: 'file', 名称: '引用文件', 说明: '#file · 支持多选', 类型: 'file', on选择: () => 派发({ type: '浮层', 值: '触发', 触发符: '#' }) },
    { id: 'folder', 名称: '引用文件夹', 说明: '#folder · 打包目录内容', 类型: 'folder', on选择: () => 派发({ type: '浮层', 值: '触发', 触发符: '#', 查询: '' }) },
    { id: 'git', 名称: '引用 Git 提交', 说明: '#gitCommit · 附上提交补丁', 类型: 'gitCommit', on选择: () => 派发({ type: '浮层', 值: '触发', 触发符: '#' }) },
    { id: 'skill', 名称: '引用技能或灵脉', 说明: '@ · 检索已启用能力', on选择: () => 派发({ type: '浮层', 值: '触发', 触发符: '@' }) },
    { id: 'upload', 名称: '添加文件或图片', 说明: '也可以直接拖入或粘贴', on选择: () => { 属性.on选择附件(); 关闭并聚焦() } },
    { id: 'dir', 名称: '绑定工作目录', 说明: 属性.工作目录 || '尚未选择', on选择: () => { 属性.on选择目录(); 关闭并聚焦() } }
  ] as 检索动作[]).map((动作) => ({
    ...动作,
    on选择: () => {
      if (动作.类型) 派发({ type: '类型', 值: 动作.类型 })
      动作.on选择()
    }
  })).filter((动作) => !状态.查询 || `${动作.名称} ${动作.说明}`.toLowerCase().includes(状态.查询.toLowerCase()))

  const 能力查询 = 状态.查询.trim().toLowerCase()
  const 提及命令 = 匹配提及命令(状态.查询)
  const 技能结果 = 属性.技能.filter((项) => !能力查询 || `${项.name} ${项.description || ''}`.toLowerCase().includes(能力查询)).slice(0, 8)
  const 连接器结果 = 属性.连接器.filter((项) => !能力查询 || `${项.名称} ${项.类型}`.toLowerCase().includes(能力查询)).slice(0, 6)

  const 引用浏览器 = async () => {
    try {
      const 内容 = await 桥.浏览器.提取正文()
      if (!内容.正文.trim()) throw new Error('当前网页没有可提取的正文')
      const 名 = `网页-${(内容.标题 || '当前页面').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}.txt`
      const 正文 = `${内容.标题 || '未命名页面'}\n${内容.地址}\n\n${内容.正文}`
      属性.on添加附件([{ name: 名, content: 正文, size: 正文.length }])
      派发({
        type: '添加',
        值: {
          id: `网页:${内容.地址 || 内容.标题}`,
          类型: 'file',
          名称: `网页 · ${内容.标题 || '当前页面'}`,
          路径: 内容.地址,
          说明: `已提取 ${内容.正文.length} 字`,
          附件名: 名
        }
      })
      const 基 = 移除触发文本()
      写草稿(`${基}${基.trim() ? ' ' : ''}请阅读我引用的网页。 `)
      关闭并聚焦()
    } catch (错误) {
      派发({ type: '提示', 值: `引用网页失败：${错误 instanceof Error ? 错误.message : String(错误)}` })
    }
  }

  const 切换模型 = () => {
    写草稿(移除触发文本())
    关闭并聚焦()
    window.setTimeout(() => {
      document.querySelector<HTMLButtonElement>('.x-模型快选钮')?.click()
    }, 60)
  }

  const 键盘 = (事件: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    const 原生 = 事件.nativeEvent as globalThis.KeyboardEvent & { isComposing?: boolean; keyCode?: number }
    if (原生.isComposing || 原生.keyCode === 229) return
    // Esc 关闭任意打开的浮层（添加/工作台/专家/触发）
    if (事件.key === 'Escape' && 状态.浮层 && 状态.浮层 !== '触发') {
      事件.preventDefault()
      派发({ type: '浮层', 值: '' })
      return
    }
    // 添加/工作台/专家浮层打开时，Enter 用来收起浮层，不能把草稿直接发出去
    if (事件.key === 'Enter' && !事件.shiftKey && 状态.浮层 && 状态.浮层 !== '触发') {
      事件.preventDefault()
      派发({ type: '浮层', 值: '' })
      return
    }
    if (状态.浮层 === '触发') {
      const 数量 = 状态.触发符 === '#' ? 状态.结果.length : 状态.触发符 === '/' ? 斜杠动作.length : 提及命令.length + 技能结果.length + 连接器结果.length
      if (事件.key === 'Escape') {
        事件.preventDefault()
        关闭并聚焦()
        return
      }
      if (数量 && (事件.key === 'ArrowDown' || 事件.key === 'ArrowUp')) {
        事件.preventDefault()
        派发({ type: '高亮', 值: (状态.高亮 + (事件.key === 'ArrowDown' ? 1 : -1) + 数量) % 数量 })
        return
      }
      // Tab 选中高亮项（与 Enter 一致），阻止焦点跳出输入框
      if (事件.key === 'Tab' && 数量) {
        事件.preventDefault()
        if (状态.触发符 === '#' && 状态.结果[状态.高亮]) {
          void 选择上下文(状态.结果[状态.高亮])
        } else if (状态.触发符 === '/' && 斜杠动作[状态.高亮]) {
          斜杠动作[状态.高亮].on选择()
        } else if (状态.触发符 === '@') {
          if (提及命令[状态.高亮]) {
            if (提及命令[状态.高亮].键 === '@browser') void 引用浏览器()
            else 切换模型()
          } else if (技能结果[状态.高亮 - 提及命令.length]) 插入文本(`@${技能结果[状态.高亮 - 提及命令.length].name}`)
          else if (连接器结果[状态.高亮 - 提及命令.length - 技能结果.length]) 插入文本(`请优先用 search_connectors 检索连接器「${连接器结果[状态.高亮 - 提及命令.length - 技能结果.length].名称}」的条目。`)
        }
        return
      }
      if (事件.key === 'Enter' && !事件.shiftKey) {
        if (状态.触发符 === '#' && 状态.结果[状态.高亮]) {
          事件.preventDefault()
          void 选择上下文(状态.结果[状态.高亮])
          return
        }
        if (状态.触发符 === '/' && 斜杠动作[状态.高亮]) {
          事件.preventDefault()
          斜杠动作[状态.高亮].on选择()
          return
        }
        if (状态.触发符 === '@') {
          事件.preventDefault()
          if (提及命令[状态.高亮]) {
            if (提及命令[状态.高亮].键 === '@browser') void 引用浏览器()
            else 切换模型()
          } else if (技能结果[状态.高亮 - 提及命令.length]) 插入文本(`@${技能结果[状态.高亮 - 提及命令.length].name}`)
          else if (连接器结果[状态.高亮 - 提及命令.length - 技能结果.length]) 插入文本(`请优先用 search_connectors 检索连接器「${连接器结果[状态.高亮 - 提及命令.length - 技能结果.length].名称}」的条目。`)
          return
        }
        // 浮层仍开着但没有可选项时，放行默认换行（不 preventDefault）
        return
      }
    }
    if (事件.key === 'Enter' && !事件.shiftKey && !事件.altKey && !事件.ctrlKey && !事件.metaKey && !状态.浮层) {
      事件.preventDefault()
      提交()
      return
    }
    属性.on按键(事件)
    if (事件.key === 'Tab' && 事件.defaultPrevented) 派发({ type: '清空上下文' })
  }

  const 当前项目 = 属性.项目们.find((项) => 项.id === 属性.当前项目id)
  const 任务目录路径 = 属性.工作目录 || 当前项目?.folder || ''
  const 全局目录 = 属性.默认工作目录.trim()
  const 目录路径 = 任务目录路径 || 全局目录
  const 目录名 = 当前项目?.name || (任务目录路径 ? 取末段(任务目录路径) : 全局目录 ? 取末段(全局目录) : '')
  const 有任务目录 = Boolean(任务目录路径)
  const 用全局 = !有任务目录 && Boolean(全局目录)
  const 有目录 = Boolean(目录路径)
  const 项目菜单开 = 状态.浮层 === '项目'

  return (
    <div className="x-作曲器" ref={根}>
      {属性.状态区}
      <div
        className="x-作曲卡"
        data-拖拽={拖拽中 ? '是' : '否'}
        onDragEnter={(事件) => {
          if (Array.from(事件.dataTransfer?.types || []).includes('Files')) 设拖拽中(true)
        }}
        onDragOver={(事件) => {
          if (事件.dataTransfer.types.includes('application/x-shenshi-context')) return
          事件.preventDefault()
          事件.dataTransfer.dropEffect = 'copy'
        }}
        onDragLeave={(事件) => {
          const 下个 = 事件.relatedTarget as Node | null
          if (!下个 || !事件.currentTarget.contains(下个)) 设拖拽中(false)
        }}
        onDrop={(事件) => {
          设拖拽中(false)
          if (!事件.dataTransfer.types.includes('application/x-shenshi-context')) 属性.on拖入(事件)
        }}
      >
        <div className="x-作曲上下文行">
          <ContextChips
            上下文={状态.上下文}
            附件={属性.附件}
            on删除上下文={(项) => {
              派发({ type: '删除', id: 项.id })
              属性.on删除附件名(项.附件名)
            }}
            on删除附件={属性.on删除附件}
            on排序={(从, 到) => 派发({ type: '排序', 从, 到 })}
          />
          <div className="x-作曲目录包 x-作曲目录片包" data-开={项目菜单开 ? '是' : '否'}>
            <button
              type="button"
              className="x-作曲目录片"
              data-空={有目录 ? '否' : '是'}
              data-默认={用全局 ? '是' : '否'}
              aria-haspopup="menu"
              aria-expanded={项目菜单开}
              aria-label={用全局 ? `工作文件夹：未绑定，使用全局默认 ${目录路径}` : `工作文件夹：${目录名 || '未选择'}${目录路径 ? `，${目录路径}` : ''}`}
              onClick={() => 派发({ type: '浮层', 值: 项目菜单开 ? '' : '项目' })}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
              <span className="x-作曲目录名">{有目录 ? 目录名 : '工作文件夹'}</span>
              {用全局 ? <span className="x-作曲目录默认标">默认</span> : null}
              <svg className="x-作曲目录雪" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
            </button>
            {项目菜单开 ? (
              <工作文件夹菜单
                工作目录={属性.工作目录}
                默认工作目录={属性.默认工作目录}
                项目们={属性.项目们}
                当前项目id={属性.当前项目id}
                on选择目录={() => {
                  派发({ type: '浮层', 值: '' })
                  属性.on选择目录()
                }}
                on管理工作目录={() => {
                  派发({ type: '浮层', 值: '' })
                  属性.on管理工作目录()
                }}
                on选择项目={(id) => {
                  派发({ type: '浮层', 值: '' })
                  属性.on选择项目(id)
                }}
                on移出项目={() => {
                  派发({ type: '浮层', 值: '' })
                  属性.on移出项目()
                }}
                on创建项目={() => {
                  派发({ type: '浮层', 值: '' })
                  属性.on创建项目()
                }}
              />
            ) : null}
          </div>
        </div>
        <div className="x-作曲输入包">
          <textarea
            ref={(节点) => {
              属性.输入引用.current = 节点
            }}
            className="x-作曲文本"
            rows={1}
            value={状态.草稿}
            aria-label="输入任务"
            placeholder={当前工作模式项.输入提示}
            autoComplete="off"
            spellCheck={false}
            onChange={(事件) => {
              写草稿(事件.target.value)
              检测触发(事件.target.value, 事件.target.selectionStart)
            }}
            onKeyDown={键盘}
            onPaste={属性.on粘贴}
            onContextMenu={(事件) => {
              事件.preventDefault()
              const 框 = 事件.currentTarget
              const 有选区 = (框.selectionEnd ?? 0) > (框.selectionStart ?? 0)
              设右键菜单({
                x: Math.min(window.innerWidth - 132, Math.max(12, 事件.clientX)),
                y: Math.min(window.innerHeight - 140, Math.max(54, 事件.clientY)),
                有选区
              })
            }}
          />
        </div>
        {状态.提示 ? <div className="x-作曲提示" role="status">{状态.提示}</div> : null}
        <div className="x-作曲工具条">
          <div className="x-作曲工具左">
            <button type="button" className="x-作曲图标" aria-label="添加及更多" aria-expanded={状态.浮层 === '添加'} title="添加及更多" onClick={() => 派发({ type: '浮层', 值: 状态.浮层 === '添加' ? '' : '添加' })}>＋</button>
            <button
              type="button"
              className="x-作曲模式 x-作曲工作模式"
              data-模式={属性.工作模式}
              aria-label={`工作模式：${属性.工作模式}`}
              title={`工作模式：${属性.工作模式}。${当前工作模式项.说明}`}
              aria-expanded={状态.浮层 === '工作模式'}
              onClick={() => 派发({ type: '浮层', 值: 状态.浮层 === '工作模式' ? '' : '工作模式' })}
            >
              {工作模式图标(属性.工作模式)}
              <span>{属性.工作模式}</span>
            </button>
          </div>
          <div className="x-作曲工具右">
            {属性.工作模式 !== '对话' ? (
              <button
                type="button"
                className="x-作曲图标 x-作曲模式"
                aria-label={`执行方式：${属性.执行模式}`}
                title={`执行方式：${属性.执行模式}。工作与编码可在这里先出计划。`}
                aria-expanded={状态.浮层 === '工作台'}
                onClick={() => 派发({ type: '浮层', 值: 状态.浮层 === '工作台' ? '' : '工作台' })}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6"/></svg>
                <span>{属性.执行模式}</span>
              </button>
            ) : null}
            <模型快速选择
              模型列表={属性.模型库?.模型列表 || []}
              供应商列表={属性.模型库?.供应商列表 || []}
              当前模型id={属性.模型库?.当前模型id || ''}
              on选择={属性.on选择模型}
              on去配置={属性.on去设置模型}
              自动路由={属性.自动路由}
              自动路由可用={属性.自动路由可用}
              自动路由原因={属性.自动路由原因}
              on选择自动路由={属性.on选择自动路由}
              开={模型开}
              on开={切模型}
            />
            {属性.忙 ? (
              <button type="button" className="x-作曲发送 x-发送多态" data-态="发送中" aria-label="停止生成" title="正在处理，点击停止" onClick={属性.on停止}>
                <span className="x-发送转" aria-hidden="true" />
                <span className="x-发送文">发送中…</span>
                <span className="x-发送止">
                  <span className="x-发送停" aria-hidden="true"><i /><i /></span>
                  <span>停止</span>
                </span>
              </button>
            ) : (
              <button type="button" className="x-作曲发送 x-发送多态" data-态="待发送" disabled={!属性.可发送} aria-label="发送消息" title="发送 · Enter" onClick={提交}>
                <span className="x-发送文">发送</span>
                <svg className="x-发送图" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z" /></svg>
              </button>
            )}
          </div>
        </div>
        {拖拽中 ? <div className="x-作曲拖入"><span>松开以添加代码、图片或文档</span></div> : null}

        {状态.浮层 === '添加' ? (
          <div className="x-输入浮层 x-添加浮层" role="group" aria-label="添加及更多">
            <button type="button" onClick={() => { 属性.on选择附件(); 关闭并聚焦() }}>
              <span className="x-添加项名">文件或图片</span><span className="x-添加项注">多选</span>
            </button>
            <button type="button" onClick={() => { 属性.on选择文件夹附件(); 关闭并聚焦() }}>
              <span className="x-添加项名">文件夹</span><span className="x-添加项注">目录</span>
            </button>
            <div className="x-添加分隔" role="separator" />
            <button type="button" onClick={() => 派发({ type: '浮层', 值: '触发', 触发符: '#' })}>
              <span className="x-添加项名">检索工作目录</span><span className="x-添加项注">#</span>
            </button>
            <button type="button" onClick={() => 派发({ type: '浮层', 值: '触发', 触发符: '@' })}>
              <span className="x-添加项名">技能与灵脉</span><span className="x-添加项注">@</span>
            </button>
            <div className="x-添加分隔" role="separator" />
            <button type="button" onClick={() => 派发({ type: '浮层', 值: '专家' })}>
              <span className="x-添加项名">专家</span><span className="x-添加项注">{属性.团队id ? '已加入' : '独立处理'}</span>
            </button>
            <button type="button" onClick={() => { 派发({ type: '浮层', 值: '' }); 属性.on打开任务队列?.() }}>
              <span className="x-添加项名">任务队列</span><span className="x-添加项注">{属性.任务队列数 ?? 0}</span>
            </button>
            <button type="button" disabled={!状态.草稿.trim() || 属性.忙 || 优化中} onClick={() => { 派发({ type: '浮层', 值: '' }); void 优化输入() }}>
              <span className="x-添加项名">{优化中 ? '优化中' : '优化输入'}</span><span className="x-添加项注">草稿</span>
            </button>
            <button type="button" disabled={属性.忙} onClick={() => { 派发({ type: '浮层', 值: '' }); 属性.on语音() }}>
              <span className="x-添加项名">{属性.录音中 ? '停止语音' : '语音输入'}</span><span className="x-添加项注">麦克风</span>
            </button>
            <div className="x-添加分隔" role="separator" />
            <div className="x-添加表情行" role="group" aria-label="插入表情">
              {['🙂', '😊', '👍', '🎉', '🤔', '✅'].map((表情) => (
                <button
                  key={表情}
                  type="button"
                  className="x-添加表情"
                  aria-label={`插入${表情}`}
                  onClick={() => { 派发({ type: '浮层', 值: '' }); 插入表情(表情) }}
                >
                  {表情}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {状态.浮层 === '工作模式' ? (
          <div className="x-输入浮层 x-选择菜单 x-工作模式浮层" role="group" aria-label="工作模式">
            {工作模式项们.map((项) => (
              <button
                key={项.键}
                type="button"
                className="x-选择项"
                data-选={属性.工作模式 === 项.键 ? '是' : '否'}
                onClick={() => { 属性.on工作模式(项.键); 关闭并聚焦() }}
              >
                <span className="x-选择名">{项.名}</span>
                <span className="x-选择注">{项.说明}</span>
                {属性.工作模式 === 项.键 ? <span className="x-选择钩" aria-hidden="true">✓</span> : null}
              </button>
            ))}
          </div>
        ) : null}
        {状态.浮层 === '工作台' && 属性.工作模式 !== '对话' ? (
          <div className="x-输入浮层 x-选择菜单 x-工作台浮层" role="group" aria-label="执行方式">
            {([
              ['自动', '按当前工作模式直接推进'],
              ['规划', '先出计划，确认后再执行']
            ] as const).map(([模式, 说明]) => (
              <button key={模式} type="button" className="x-选择项" data-选={属性.执行模式 === 模式 ? '是' : '否'} onClick={() => { 属性.on执行模式(模式); 关闭并聚焦() }}>
                <span className="x-选择名">{模式}</span>
                <span className="x-选择注">{说明}</span>
                {属性.执行模式 === 模式 ? <span className="x-选择钩" aria-hidden="true">✓</span> : null}
              </button>
            ))}
          </div>
        ) : null}
        {状态.浮层 === '专家' ? (
          <div className="x-输入浮层 x-选择菜单 x-专家浮层" role="group" aria-label="选择专家">
            <button type="button" className="x-选择项" data-选={!属性.团队id ? '是' : '否'} onClick={() => { 属性.on团队(''); 关闭并聚焦() }}>
              <span className="x-选择名">不加入专家</span>
              <span className="x-选择注">独立处理</span>
              {!属性.团队id ? <span className="x-选择钩" aria-hidden="true">✓</span> : null}
            </button>
            {属性.团队.map((项) => (
              <button key={项.id} type="button" className="x-选择项" data-选={属性.团队id === 项.id ? '是' : '否'} onClick={() => { 属性.on团队(项.id); 关闭并聚焦() }}>
                <span className="x-选择名">{项.名称}</span>
                {项.编排 ? <span className="x-选择注">{项.编排}编排</span> : null}
                {属性.团队id === 项.id ? <span className="x-选择钩" aria-hidden="true">✓</span> : null}
              </button>
            ))}
            {!属性.团队.length ? (
              <div className="x-选择空">
                还没有可选专家。到「能力市场 → 专家」导入或新建，完成后会出现在这里。
              </div>
            ) : null}
          </div>
        ) : null}
        {状态.浮层 === '触发' ? (
          <MentionPopover
            触发符={状态.触发符}
            查询={状态.查询}
            类型={状态.类型}
            结果={状态.结果}
            检索中={状态.检索中}
            高亮={状态.高亮}
            技能={属性.技能}
            连接器={属性.连接器}
            工作目录={有效工作目录}
            动作={斜杠动作}
            已选={new Set(状态.上下文.map((项) => 项.id))}
            on类型={(类型) => 派发({ type: '类型', 值: 类型 })}
            on高亮={(值) => 派发({ type: '高亮', 值 })}
            on选择上下文={(项) => void 选择上下文(项)}
            on选择技能={(名) => 插入文本(`@${名}`)}
            on选择连接器={(名) => 插入文本(`请优先用 search_connectors 检索连接器「${名}」的条目。`)}
            on选择目录={属性.on选择目录}
            on引用浏览器={() => void 引用浏览器()}
            on切换模型={切换模型}
          />
        ) : null}
      </div>
      {属性.辅助信息 ? (
        <div className="x-作曲目录行">
          <div className="x-作曲辅助">{属性.辅助信息}</div>
        </div>
      ) : null}
      {右键菜单 ? createPortal(
        <div
          className="x-输入右键"
          role="menu"
          aria-label="输入框操作"
          style={{ left: 右键菜单.x, top: 右键菜单.y }}
          onPointerDown={(事件) => 事件.stopPropagation()}
        >
          {右键菜单.有选区 ? (
            <>
              <button type="button" role="menuitem" onClick={() => void 复制选区()}>复制</button>
              <button type="button" role="menuitem" onClick={() => void 剪切选区()}>剪切</button>
            </>
          ) : null}
          <button type="button" role="menuitem" onClick={() => void 粘贴到选区()}>粘贴</button>
          <button type="button" role="menuitem" onClick={全选输入}>全选</button>
        </div>,
        document.body
      ) : null}
    </div>
  )
}



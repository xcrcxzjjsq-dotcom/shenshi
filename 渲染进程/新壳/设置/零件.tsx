import { createContext, Fragment, isValidElement, useContext, useEffect, useState, type ReactElement, type ReactNode } from 'react'
import type { 应用设置 } from '../../../共享/类型'
import { 设置图标, type 设置图标名 } from './图标'

/** 设置抽屉共用的卡片、行、开关与选择控件；卡片始终展开，不再提供折叠。 */

/** 按点号路径读取设置值；供逐行恢复比较当前值与默认值 */
export function 读设置路径(源: unknown, 路径: string): unknown {
  let 当前 = 源
  for (const 段 of 路径.split('.')) {
    if (!当前 || typeof 当前 !== 'object') return undefined
    当前 = (当前 as Record<string, unknown>)[段]
  }
  return 当前
}

/** 逐行恢复所需的页面上下文：当前页名、现值、默认值与保存入口 */
export interface 逐项默认环境 {
  页: string
  默认: 应用设置 | null
  当前: 应用设置 | null
  找路径: (标题: string) => string | string[] | undefined
  恢复: (路径: string | string[]) => void
}

export const 逐项默认上下文 = createContext<逐项默认环境 | null>(null)

export function 读设置缓存(键: string, 默认: string): string {
  try {
    return localStorage.getItem(键) ?? 默认
  } catch {
    return 默认
  }
}

export function 写设置缓存(键: string, 值: string): void {
  try {
    localStorage.setItem(键, 值)
  } catch {
    // 隐私模式或存储受限时只影响本次会话
  }
}

function 读折叠(键: string, 默认: string = '开'): boolean {
  return 读设置缓存(键, 默认) !== '关'
}

export function 开关钮(属性: { 开: boolean; 改: (值: boolean) => void; 禁用?: boolean }) {
  return (
    <span className="x-开关组">
      <span className="x-开关字" aria-hidden="true">{属性.开 ? '开' : '关'}</span>
      <button
        type="button"
        className="x-开关 x-设置开关"
        data-开={属性.开 ? '是' : '否'}
        aria-label={属性.开 ? '已开启' : '已关闭'}
        aria-pressed={属性.开}
        disabled={属性.禁用}
        onClick={() => 属性.改(!属性.开)}
      />
    </span>
  )
}

/** 从控件里找到第一个真正的元素，跳过 Fragment 与字符串 */
function 首元素(节: ReactNode): ReactElement | null {
  if (Array.isArray(节)) {
    for (const 项 of 节) {
      const 找 = 首元素(项)
      if (找) return 找
    }
    return null
  }
  if (!isValidElement(节)) return null
  if (节.type === Fragment) {
    return 首元素((节.props as { children?: ReactNode }).children)
  }
  return 节
}

/** 按右侧控件的类型自动挑图标；开关行不再画成胶囊开关，避免整页重复同一个图标 */
function 猜图标(控件: ReactNode): 设置图标名 {
  const 元素 = 首元素(控件)
  if (!元素) return '点'
  const 类型 = 元素.type
  if (类型 === 开关钮) return '点'
  if (类型 === 选择框) return '选择'
  if (类型 === 分段) return '分段'
  if (类型 === 数字设置) return '数字'
  if (类型 === 文本设置) return '文本'
  if (类型 === 密钥设置) return '密钥'
  if (类型 === 'button') return '工具'
  if (类型 === 'span' || 类型 === 'label' || 类型 === 'div') return '文本'
  return '工具'
}

/** Windows 11 的行图标表达“设置主题”，不表达控件类型；先按标题归类，再退回控件类型 */
function 猜行图标(标题: string, 控件: ReactNode): 设置图标名 {
  if (/传音|语音|转写|朗读|声音/.test(标题)) return '语音'
  if (/快捷键|热键/.test(标题)) return '快捷键'
  if (/网络|代理|网关|连接|接口地址|路由|级联|MCP/.test(标题)) return '网络'
  if (/模型|向量|嵌入|精排|重排/.test(标题)) return '模型'
  if (/搜索|检索|召回|抓取|索引|语义/.test(标题)) return '搜索'
  if (/目录|存放|路径/.test(标题)) return '目录'
  if (/数据|备份|导出|缓存|数据库|记忆|版本|快照/.test(标题)) return '数据'
  if (/圆角/.test(标题)) return '圆角'
  if (/动画|过渡/.test(标题)) return '动画'
  if (/阴影|投影/.test(标题)) return '阴影'
  if (/透明/.test(标题)) return '透明'
  if (/Mica|材质/.test(标题)) return '窗口'
  if (/窗口|标题栏/.test(标题)) return '窗口'
  if (/主题|界面|字体|显示|外观|效果|色彩/.test(标题)) return '个性化'
  if (/安全|沙箱|沙盒|校验|验证|核对|审计|规则|威胁|回滚/.test(标题)) return '安全'
  if (/运行|启动|后台|执行|进程|调度|休眠|自启|重启|常驻/.test(标题)) return '运行环境'
  if (/智能|进化|自动|摘要|分类/.test(标题)) return '智能体'
  if (/条数|上限|字数|容量|数量|大小|预算|间隔|时间|超时|端口/.test(标题)) return '数字'
  if (/密钥|Key|令牌|口令/.test(标题)) return '密钥'
  return 猜图标(控件)
}

export function 行(属性: { 标题: string; 说明?: string; 控件: ReactNode; 图标?: 设置图标名 }) {
  const 环境 = useContext(逐项默认上下文)
  const 路径 = 环境 ? 环境.找路径(属性.标题) : undefined
  const 路径们 = 路径 ? (Array.isArray(路径) ? 路径 : [路径]) : []
  const 可恢复 =
    环境 && 环境.默认 && 环境.当前 && 路径们.some((项) => 读设置路径(环境.默认, 项) !== 读设置路径(环境.当前, 项))
  return (
    <div className="x-行">
      <span className="x-行图标" aria-hidden="true">
        <设置图标 名={属性.图标 || 猜行图标(属性.标题, 属性.控件)} 尺寸={18} />
      </span>
      <div className="x-行文案">
        <span className="x-行标题">{属性.标题}</span>
        {属性.说明 ? <span className="x-行说明">{属性.说明}</span> : null}
      </div>
      <div className="x-行控件">
        <button
          type="button"
          className="x-行恢复"
          data-显={可恢复 ? '是' : '否'}
          disabled={!可恢复}
          title="恢复默认"
          aria-label={`恢复「${属性.标题}」为默认`}
          onClick={() => 环境?.恢复(路径!)}
        >
          ↺
        </button>
        {属性.控件}
      </div>
    </div>
  )
}

/** 右侧「设置 ›」，用于把多字段组合收进弹窗 */
export function 设置入口(属性: { 文案?: string; 开: () => void; 摘要?: string }) {
  return (
    <button type="button" className="x-行设置钮" onClick={属性.开} title={属性.摘要 || '打开设置'}>
      <span>{属性.摘要 || 属性.文案 || '设置'}</span>
      <span className="x-行设置角" aria-hidden="true">›</span>
    </button>
  )
}

export function 卡(属性: {
  标题: string
  说明?: string
  右?: ReactNode
  children?: ReactNode
  /** 可折叠：组标题右侧出现收起箭头，默认展开 */
  可折叠?: boolean
  /** 折叠卡首次打开时的默认状态；之后记住用户上次选择 */
  默认可?: boolean
}) {
  const [开, 设开] = useState(() => 读折叠(`x-设置卡-${属性.标题}`, 属性.默认可 === false ? '关' : '开'))
  const 切 = () => {
    const 新 = !开
    设开(新)
    写设置缓存(`x-设置卡-${属性.标题}`, 新 ? '开' : '关')
  }
  return (
    <section className="x-组" data-折叠={属性.可折叠 ? (开 ? '开' : '关') : '无'}>
      <header className="x-组题">
        <div className="x-组题文">
          <h3 className="x-组题名">{属性.标题}</h3>
          {属性.说明 ? <p className="x-组题说">{属性.说明}</p> : null}
        </div>
        {属性.右 ? <div className="x-组题右">{属性.右}</div> : null}
        {属性.可折叠 ? (
          <button type="button" className="x-组折叠" aria-expanded={开} aria-label={开 ? '收起' : '展开'} onClick={切}>
            <span aria-hidden="true">›</span>
          </button>
        ) : null}
      </header>
      {!属性.可折叠 || 开 ? <div className="x-组卡">{属性.children}</div> : null}
    </section>
  )
}

export function 选择框(属性: {
  值: string
  选项: { 值: string; 名: string }[]
  改: (值: string) => void
  禁用?: boolean
}) {
  return (
    <select
      className="x-设置选择"
      value={属性.值}
      disabled={属性.禁用}
      onChange={(事件) => 属性.改(事件.target.value)}
    >
      {属性.选项.map((项) => (
        <option key={项.值} value={项.值}>
          {项.名}
        </option>
      ))}
    </select>
  )
}

export function 分段(属性: { 值: string; 选项: { 值: string; 名: string }[]; 改: (值: string) => void }) {
  return (
    <div className="x-设置分段">
      {属性.选项.map((项) => (
        <button
          key={项.值}
          type="button"
          data-选={属性.值 === 项.值 ? '是' : '否'}
          onClick={() => 属性.改(项.值)}
        >
          {项.名}
        </button>
      ))}
    </div>
  )
}

export function 文本设置(属性: {
  值: string
  占位?: string
  多行?: boolean
  保存: (值: string) => void
  宽?: number
  禁用?: boolean
}) {
  const [草稿, 设草稿] = useState(属性.值)
  useEffect(() => 设草稿(属性.值), [属性.值])
  const 提交 = () => {
    if (草稿 !== 属性.值) 属性.保存(草稿)
  }
  return 属性.多行 ? (
    <textarea
      className="x-文本域 x-设置文本域"
      value={草稿}
      placeholder={属性.占位}
      disabled={属性.禁用}
      onChange={(事件) => 设草稿(事件.target.value)}
      onBlur={提交}
    />
  ) : (
    <input
      className="x-输入小 x-设置输入"
      style={属性.宽 ? { width: 属性.宽 } : undefined}
      value={草稿}
      placeholder={属性.占位}
      disabled={属性.禁用}
      onChange={(事件) => 设草稿(事件.target.value)}
      onBlur={提交}
    />
  )
}

export function 密钥设置(属性: {
  已配置: boolean
  保存: (值: string) => void
  清除: () => void
  占位?: string
  宽?: number
}) {
  const [草稿, 设草稿] = useState('')
  const [已配置, 设已配置] = useState(属性.已配置)
  useEffect(() => 设已配置(属性.已配置), [属性.已配置])
  const 提交 = () => {
    const 值 = 草稿.trim()
    if (!值) return
    属性.保存(值)
    设草稿('')
    设已配置(true)
  }
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <input
        className="x-输入小 x-设置输入"
        type="password"
        autoComplete="new-password"
        value={草稿}
        placeholder={属性.占位 || (已配置 ? '已配置，留空则不修改' : '未配置')}
        style={属性.宽 ? { width: 属性.宽 } : undefined}
        onChange={(事件) => 设草稿(事件.target.value)}
        onBlur={提交}
        onKeyDown={(事件) => {
          if (事件.key === 'Enter') 提交()
        }}
      />
      <button
        type="button"
        className="x-按钮 x-小钮"
        disabled={!已配置}
        onClick={() => {
          属性.清除()
          设草稿('')
          设已配置(false)
        }}
      >
        清除
      </button>
    </div>
  )
}

export function 数字设置(属性: {
  值: number
  保存: (值: number) => void
  最小?: number
  最大?: number
  步?: number
  宽?: number
}) {
  const [草稿, 设草稿] = useState(String(属性.值))
  useEffect(() => 设草稿(String(属性.值)), [属性.值])
  const 提交 = () => {
    const 数字 = Number(草稿)
    const 下限 = 属性.最小 ?? 0
    const 上限 = 属性.最大 ?? 999999
    const 合法 = Number.isFinite(数字) ? Math.min(上限, Math.max(下限, 数字)) : 属性.值
    设草稿(String(合法))
    if (合法 !== 属性.值) 属性.保存(合法)
  }
  return (
    <input
      type="number"
      className="x-输入小 x-设置输入"
      style={{ width: 属性.宽 ?? 96 }}
      value={草稿}
      min={属性.最小}
      max={属性.最大}
      step={属性.步 ?? 1}
      onChange={(事件) => 设草稿(事件.target.value)}
      onBlur={提交}
      onKeyDown={(事件) => {
        if (事件.key === 'Enter') 提交()
      }}
    />
  )
}

/** 把点号路径写进补丁；中间层先铺当前值，保证同一页的多个嵌套项互不覆盖 */
export function 写路径补丁(补丁: Record<string, unknown>, 当前: unknown, 路径: string, 值: unknown): void {
  const 段们 = 路径.split('.')
  let 目标 = 补丁
  let 源 = 当前 as Record<string, unknown> | undefined
  for (let 序 = 0; 序 < 段们.length - 1; 序++) {
    const 段 = 段们[序]
    const 源子 = 源 && typeof 源 === 'object' ? (源[段] as Record<string, unknown> | undefined) : undefined
    const 已有 = 目标[段]
    目标[段] = 已有 && typeof 已有 === 'object' ? { ...(已有 as Record<string, unknown>) } : { ...(源子 || {}) }
    目标 = 目标[段] as Record<string, unknown>
    源 = 源子
  }
  目标[段们[段们.length - 1]] = 值
}


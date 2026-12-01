/**
 * 主窗口内的设置抽屉。
 *
 * 不再创建独立 BrowserWindow：设置从主窗口右侧滑入，覆盖主内容但保留底层页面；
 * 左侧三组导航 + 右侧内容区，所有修改即时保存并广播。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'
import { 加载失败, 载入占位 } from './状态块'
import type {
  应用设置,
  工具权限项,
  模型库概览,
  模型库条目,
  本地模型概览,
  应用信息,
  数据根信息,
  记忆召回解释,
  启动状态,
  自有网关状态,
  语音转写状态,
  语音合成状态,
  快捷键设置,
  快捷键注册项,
  定时概览,
  沙箱可观测
} from '../../共享/类型'
import { 模型配置弹窗 } from './模型配置'
import { 供应商模型库 } from './供应商配置'
import type { MCP连接日志项 } from '../../共享/推理'
import { 定时任务面板 } from './定时任务面板'

function 音频对象地址(基64: string, 类型: string): string {
  const 原始 = atob(String(基64 || ''))
  const 字节 = new Uint8Array(原始.length)
  for (let i = 0; i < 原始.length; i += 1) 字节[i] = 原始.charCodeAt(i)
  return URL.createObjectURL(new Blob([字节], { type: 类型 || 'audio/wav' }))
}

type 设置页 =
  | '通用'
  | '快捷键'
  | '个性化'
  | '记忆与进化'
  | '智能体'
  | '运行环境'
  | '模型'
  | '数据管理'

type 设置子页 = '通用' | '外观' | '快捷键' | '智能体' | '个性化' | '记忆与进化' | '安全' | '数据' | '应用'

const 合并子页: Partial<Record<设置页, { 键: 设置子页; 名: string }[]>> = {
  通用: [{ 键: '通用', 名: '基础' }, { 键: '外观', 名: '外观' }, { 键: '快捷键', 名: '快捷键' }],
  智能体: [
    { 键: '智能体', 名: '智能体' },
    { 键: '个性化', 名: '对话偏好' },
    { 键: '记忆与进化', 名: '记忆与进化' },
    { 键: '安全', 名: '安全中心' }
  ],
  数据管理: [{ 键: '数据', 名: '数据' }, { 键: '应用', 名: '应用' }]
}

const 旧页映射: Record<string, { 页: 设置页; 子?: 设置子页 }> = {
  外观: { 页: '通用', 子: '外观' },
  快捷键: { 页: '通用', 子: '快捷键' },
  个性化: { 页: '智能体', 子: '个性化' },
  记忆与进化: { 页: '智能体', 子: '记忆与进化' },
  应用管理: { 页: '数据管理', 子: '应用' },
  安全中心: { 页: '智能体', 子: '安全' }
}

function 解析设置页(名?: string | null): { 页: 设置页; 子?: 设置子页 } | null {
  const 值 = String(名 || '')
  if (!值) return null
  if (旧页映射[值]) return 旧页映射[值]
  const [主页, 子名] = 值.split(':')
  const 合法子 = 合并子页[主页 as 设置页]?.some((项) => 项.键 === 子名)
  if (合法子) return { 页: 主页 as 设置页, 子: 子名 as 设置子页 }
  if (导航项们.some((项) => 项.id === 值)) return { 页: 值 as 设置页 }
  return null
}

interface 导航项 {
  id: 设置页
  组: '基础' | '智能' | '运行' | '数据与安全'
  说明: string
  关键词: string[]
}

const 导航项们: 导航项[] = [
  { id: '通用', 组: '基础', 说明: '基础、外观与快捷键', 关键词: ['字体', '字号', '主题', '深色', '浅色', '锁屏', '休眠', '开机', '自启', '代理', '网络', '通知', '热键', '快捷键', '键盘', 'Ctrl'] },
  { id: '智能体', 组: '智能', 说明: '智能体、对话偏好、记忆与安全', 关键词: ['智能体', 'Agent', '步数', '预算', 'MCP', '权限', '安全', '沙盒', '自我改造', '对话偏好', '风格', '提示词', '思考', '工具调用', '温度', '记忆', '清除', '进化', '心跳', '成长'] },
  { id: '模型', 组: '智能', 说明: '内置模型、供应商与文生图', 关键词: ['模型', '接口', 'API', '供应商', '上下文', '本地', '文生图', '图像', '生图'] },
  { id: '运行环境', 组: '运行', 说明: '启动、网关、语音、定时与沙箱', 关键词: ['运行环境', '启动', '网关', 'Whisper', '语音', '定时', '沙箱', '浏览器', '常驻', '后台'] },
  { id: '数据管理', 组: '数据与安全', 说明: '数据目录、备份、应用与更新', 关键词: ['数据', '备份', '导出', '目录', '应用', '版本', '更新', '桌面伙伴', '桌宠'] }
]

const 组顺序: 导航项['组'][] = ['基础', '智能', '运行', '数据与安全']

function 应用字号(值: string): void {
  const 比例 = 值 === '小' ? 0.9 : 值 === '大' ? 1.1 : 1
  document.body.style.zoom = String(比例)
  document.body.style.setProperty('--x-反缩放', String(1 / 比例))
  try {
    localStorage.setItem('x-界面字号', 值)
  } catch {
    // 隐私模式或存储受限时只影响本次会话
  }
}

function 当前字号(): string {
  try {
    return localStorage.getItem('x-界面字号') || '标准'
  } catch {
    return '标准'
  }
}

type 动效偏好 = '跟随系统' | '始终开启' | '省电'

function 当前动效偏好(): 动效偏好 {
  try {
    const 值 = localStorage.getItem('x-动态效果')
    return 值 === '始终开启' || 值 === '省电' ? 值 : '跟随系统'
  } catch {
    return '跟随系统'
  }
}

function 应用动效偏好(值: 动效偏好): void {
  const 系统省 = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  const 省 = 值 === '省电' || (值 === '跟随系统' && 系统省)
  document.documentElement.dataset.动效 = 省 ? '省' : '全'
  try {
    localStorage.setItem('x-动态效果', 值)
  } catch {
    // 存储受限时本次会话仍然生效
  }
  const 通道 = new BroadcastChannel('x-动态效果')
  通道.postMessage(值)
  window.setTimeout(() => 通道.close(), 120)
}

/** 跟随系统与固定主题统一折算成实际明暗，供两套窗口共用 */
function 实际主题(主题: string, 系统深色: boolean): '浅色' | '深色' {
  if (主题 === '浅色' || 主题 === '深色') return 主题
  return 系统深色 ? '深色' : '浅色'
}

function 开关钮(属性: { 开: boolean; 改: (值: boolean) => void; 禁用?: boolean }) {
  return (
    <button
      type="button"
      className="x-开关 x-设置开关"
      data-开={属性.开 ? '是' : '否'}
      aria-label={属性.开 ? '已开启' : '已关闭'}
      aria-pressed={属性.开}
      disabled={属性.禁用}
      onClick={() => 属性.改(!属性.开)}
    />
  )
}

function 行(属性: { 标题: string; 说明?: string; 控件: ReactNode }) {
  return (
    <div className="x-设置行">
      <div className="x-设置行文案">
        <span className="x-设置行标题">{属性.标题}</span>
        {属性.说明 ? <span className="x-设置行说明">{属性.说明}</span> : null}
      </div>
      <div className="x-设置行控件">{属性.控件}</div>
    </div>
  )
}

function 卡(属性: { 标题: string; 说明?: string; 右?: ReactNode; children?: ReactNode }) {
  return (
    <section className="x-设置卡">
      <div className="x-设置卡头">
        <div>
          <h3>{属性.标题}</h3>
          {属性.说明 ? <p>{属性.说明}</p> : null}
        </div>
        {属性.右 ? <div className="x-设置卡右">{属性.右}</div> : null}
      </div>
      <div className="x-设置卡体">{属性.children}</div>
    </section>
  )
}

function 选择框(属性: {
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

function 分段(属性: { 值: string; 选项: { 值: string; 名: string }[]; 改: (值: string) => void }) {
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

function 文本设置(属性: {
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

function 数字设置(属性: {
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

interface 页面属性 {
  设: 应用设置
  保存: (补丁: Partial<应用设置>) => Promise<void>
  提示: (类型: '成功' | '错误', 文本: string) => void
  去页: (页: string) => void
  去主页面: (页: string) => void
}

/* ------------------------------ 通用 ------------------------------ */

function 通用页(属性: 页面属性) {
  const 设 = 属性.设
  const [字号, 设字号] = useState(当前字号())
  const 常 = 设.开放爪.常规

  const 改常规 = (补丁: Partial<typeof 常>) =>
    属性.保存({ 开放爪: { ...设.开放爪, 常规: { ...常, ...补丁 } } })

  const 代理模式 = 设.网络代理模式 || (String(设.网络代理 || '').trim() ? '手动' : '直连')

  return (
    <>
      <卡 标题="基础" 说明="这些设置即时生效，不需要重启神识。">
        <行
          标题="生成中继续发消息"
          说明="引导会先停下本轮再按新方向继续；队列会等本轮结束后依次处理。"
          控件={
            <分段
              值={常.多条消息跟进}
              选项={[
                { 值: '引导', 名: '引导' },
                { 值: '队列', 名: '队列' }
              ]}
              改={(值) => void 改常规({ 多条消息跟进: 值 as '引导' | '队列' })}
            />
          }
        />
        <行
          标题="字体大小"
          说明="只影响本机界面缩放，不改变模型上下文。"
          控件={
            <分段
              值={字号}
              选项={[
                { 值: '小', 名: '小' },
                { 值: '标准', 名: '标准' },
                { 值: '大', 名: '大' }
              ]}
              改={(值) => {
                设字号(值)
                应用字号(值)
                void 属性.保存({ 界面字号: 值 as 应用设置['界面字号'] })
                属性.提示('成功', '字体大小已即时生效')
              }}
            />
          }
        />
        <行
          标题="锁屏运行"
          说明="锁屏后保持后台任务与定时调度运行。"
          控件={<开关钮 开={Boolean(设.锁屏运行)} 改={(值) => void 属性.保存({ 锁屏运行: 值 })} />}
        />
        <行
          标题="防止系统休眠"
          说明="运行时阻止显示器休眠，适合长任务与本地模型加载。"
          控件={<开关钮 开={Boolean(设.防止系统休眠)} 改={(值) => void 属性.保存({ 防止系统休眠: 值 })} />}
        />
        <行
          标题="开机自启"
          说明="登录 Windows 后自动拉起神识；由系统登录项管理。"
          控件={<开关钮 开={Boolean(常.自动启动)} 改={(值) => void 改常规({ 自动启动: 值 })} />}
        />
        <行
          标题="网络代理"
          说明="直连不走代理；跟随系统读取 Windows 的代理设置；手动填写代理地址后立即应用。"
          控件={
            <div className="x-列组">
              <分段
                值={代理模式}
                选项={[
                  { 值: '直连', 名: '直连' },
                  { 值: '跟随系统', 名: '跟随系统' },
                  { 值: '手动', 名: '手动' }
                ]}
                改={(值) => void 属性.保存({ 网络代理模式: 值 as 应用设置['网络代理模式'] })}
              />
              {代理模式 === '手动' ? (
                <文本设置
                  值={String(设.网络代理 || '')}
                  占位="http://127.0.0.1:7890"
                  宽={260}
                  保存={(值) => void 属性.保存({ 网络代理: 值.trim(), 网络代理模式: '手动' })}
                />
              ) : null}
            </div>
          }
        />
      </卡>

      <卡 标题="通知" 说明="系统通知、提示音和提醒分类。" 右={
        <button
          type="button"
          className="x-按钮 x-小钮"
          onClick={async () => {
            try {
              const 结果 = await 桥.系统.测试通知()
              属性.提示(结果.ok ? '成功' : '错误', 结果.message || (结果.ok ? '测试通知已发送' : '通知发送失败'))
            } catch (错误) {
              属性.提示('错误', 错误文本(错误))
            }
          }}
        >
          发送测试通知
        </button>
      }>
        <行
          标题="显示通知"
          说明="任务完成、失败与定时提醒会走系统通知。"
          控件={<开关钮 开={Boolean(常.显示通知)} 改={(值) => void 改常规({ 显示通知: 值 })} />}
        />
        <行
          标题="通知声音"
          说明="默认使用系统提示音；清脆、沉稳、柔和由神识播放；关闭后只保留横幅。"
          控件={
            <分段
              值={常.通知声音}
              选项={[
                { 值: '默认', 名: '默认' },
                { 值: '清脆', 名: '清脆' },
                { 值: '沉稳', 名: '沉稳' },
                { 值: '柔和', 名: '柔和' },
                { 值: '关闭', 名: '关闭' }
              ]}
              改={(值) => void 改常规({ 通知声音: 值 as 应用设置['开放爪']['常规']['通知声音'] })}
            />
          }
        />
      </卡>
    </>
  )
}

/* ------------------------------ 外观 ------------------------------ */

function 外观页(属性: 页面属性 & { 系统深色: boolean }) {
  const 主题 = 属性.设.主题 === '动态' ? '跟随系统' : 属性.设.主题
  const 实际 = 实际主题(主题, 属性.系统深色)
  const [动效, 设动效] = useState<动效偏好>(当前动效偏好())
  const 动效说明: Record<动效偏好, string> = {
    跟随系统: '遵循 Windows 的减少动态设置；系统限制动效时关闭过渡。',
    始终开启: '保留界面过渡与微动效；低配设备仍会自动降级。',
    省电: '停止全部过渡与环境光，适合集显与远程桌面。'
  }
  const 选项: { 值: '浅色' | '深色' | '跟随系统'; 名: string; 说明: string }[] = [
    { 值: '浅色', 名: '浅色', 说明: '冷白画布、纯白卡片与钴蓝信号色。' },
    { 值: '深色', 名: '深色', 说明: '石墨黑画布、低对比边界与高对比文字。' },
    { 值: '跟随系统', 名: '跟随系统', 说明: '随 Windows 明暗自动切换，保持同一套版式。' }
  ]
  const 动效开 = 动效 !== '省电'
  return (
    <>
      <div className="x-主题网格">
        {选项.map((项) => (
          <button
            key={项.值}
            type="button"
            className="x-主题卡"
            data-选={主题 === 项.值 ? '是' : '否'}
            onClick={async () => {
              await 属性.保存({ 主题: 项.值 })
              属性.提示('成功', `主题已切换为${项.名}`)
            }}
          >
            <span className={`x-主题预览 x-主题预览-${项.值}`}>
              <span className="x-预览光" aria-hidden="true" />
              <span className="x-预览侧">
                <span />
                <span />
                <span />
              </span>
              <span className="x-预览主">
                <span className="x-预览标题" />
                <span className="x-预览卡" />
                <span className="x-预览卡 x-预览卡-短" />
              </span>
            </span>
            <span className="x-主题名">{项.名}</span>
            <span className="x-主题说明">{项.说明}</span>
            {主题 === 项.值 ? <span className="x-主题选中">当前</span> : null}
          </button>
        ))}
      </div>
      <div className="x-设置注释">
        <span>当前实际显示：{实际}</span>
        <span>跟随系统时，Windows 切到深色会自动同步。</span>
      </div>
      <卡 标题="动态效果" 说明="独立于主题开关；关闭后停止界面过渡与环境光，版式不变。">
        <行
          标题="启用动态效果"
          说明="关闭等同省电模式，适合集显、远程桌面或长时间阅读。"
          控件={
            <开关钮
              开={动效开}
              改={(值) => {
                const 新值: 动效偏好 = 值 ? '始终开启' : '省电'
                设动效(新值)
                应用动效偏好(新值)
                属性.提示('成功', 值 ? '动态效果已开启' : '动态效果已关闭')
              }}
            />
          }
        />
        {动效开 ? (
          <行
            标题="动态强度"
            说明={动效说明[动效]}
            控件={
              <分段
                值={动效}
                选项={[
                  { 值: '跟随系统', 名: '跟随系统' },
                  { 值: '始终开启', 名: '始终开启' },
                  { 值: '省电', 名: '省电' }
                ]}
                改={(值) => {
                  const 新值 = 值 as 动效偏好
                  设动效(新值)
                  应用动效偏好(新值)
                  属性.提示('成功', `动态效果已切换为${新值}`)
                }}
              />
            }
          />
        ) : null}
      </卡>
    </>
  )
}

/* ------------------------------ 快捷键 ------------------------------ */

function 快捷键页(属性: 页面属性) {
  const 常 = 属性.设.开放爪.常规
  const 快捷键 = 属性.设.快捷键
  const [注册态, 设注册态] = useState<{ 结果: 快捷键注册项[]; 说明: string } | null>(null)
  const [注册读取中, 设注册读取中] = useState(true)
  const [注册错误, 设注册错误] = useState('')
  const [录制中, 设录制中] = useState<keyof 快捷键设置 | ''>('')

  const 刷新注册态 = async () => {
    设注册错误('')
    try {
      设注册态(await 桥.快捷键.状态())
    } catch (错误) {
      设注册错误(错误文本(错误))
    } finally {
      设注册读取中(false)
    }
  }

  useEffect(() => {
    void 刷新注册态()
  }, [])

  const 改热键 = async (名称: keyof 快捷键设置, 键: string) => {
    await 属性.保存({ 快捷键: { ...快捷键, [名称]: 键 } })
    window.setTimeout(() => void 刷新注册态(), 500)
  }

  const 必填项: Array<{ 名称: keyof 快捷键设置; 标题: string; 说明: string }> = [
    { 名称: '主窗口', 标题: '呼出 / 隐藏主窗口', 说明: '主窗口隐藏时也能从系统级唤出。' },
    { 名称: '语音输入', 标题: '语音输入', 说明: '呼出主窗口并直接开始录音。' },
    { 名称: '打开设置', 标题: '打开设置', 说明: '从主窗口右侧打开设置抽屉。' },
    { 名称: '快速提问', 标题: '快速提问', 说明: '不打开主窗口，直接弹出轻量提问框；留空表示不注册。' }
  ]

  const 捕获 = (事件: React.KeyboardEvent<HTMLInputElement>, 名称: keyof 快捷键设置) => {
    事件.preventDefault()
    事件.stopPropagation()
    if (事件.key === 'Escape') {
      设录制中('')
      return
    }
    const 修饰: string[] = []
    if (事件.ctrlKey) 修饰.push('Ctrl')
    if (事件.altKey) 修饰.push('Alt')
    if (事件.shiftKey) 修饰.push('Shift')
    if (事件.metaKey) 修饰.push('Super')
    const 主键 = 键位名(事件.code)
    if (!主键) return
    if (!事件.ctrlKey && !事件.altKey && !事件.metaKey) {
      属性.提示('错误', '系统级快捷键至少需要 Ctrl、Alt 或 Win 键之一，避免占用普通打字键')
      return
    }
    const 加速键 = [...修饰, 主键].join('+')
    const 重复 = Object.entries(快捷键).find(([项, 值]) => 项 !== 名称 && String(值 || '').trim().toLowerCase() === 加速键.toLowerCase())
    if (重复) {
      属性.提示('错误', `快捷键与「${重复[0]}」重复，请换一个组合`)
      return
    }
    void 改热键(名称, 加速键)
    设录制中('')
  }

  return (
    <>
      <卡 标题="全局热键" 说明="关闭后所有系统级快捷键立即注销；窗口内 Enter / Shift+Enter 不受影响。">
        <行
          标题="启用全局热键"
          说明="由主进程注册，保存后立即生效；冲突会显示在下方状态里。"
          控件={
            <开关钮
              开={Boolean(常.全局热键)}
              改={(值) => void 属性.保存({ 开放爪: { ...属性.设.开放爪, 常规: { ...常, 全局热键: 值 } } })}
            />
          }
        />
        {必填项.map((项) => (
          <行
            key={项.名称}
            标题={项.标题}
            说明={项.说明}
            控件={
              <div className="x-热键编辑">
                <input
                  className="x-键帽 x-改键输入"
                  readOnly
                  value={String(快捷键[项.名称] || '')}
                  placeholder="点击后按组合键"
                  onFocus={() => 设录制中(项.名称)}
                  onBlur={() => 设录制中('')}
                  onKeyDown={(事件) => 捕获(事件, 项.名称)}
                />
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 改热键(项.名称, '')}>
                  清除
                </button>
              </div>
            }
          />
        ))}
        <行
          标题="恢复默认"
          说明="恢复 Ctrl+Alt+Space、Ctrl+Alt+Shift+V 与 Ctrl+Alt+;；快速提问仍留空。"
          控件={
            <button
              type="button"
              className="x-按钮 x-小钮"
              onClick={() =>
                void 属性.保存({
                  快捷键: {
                    主窗口: 'Ctrl+Alt+Space',
                    语音输入: 'Ctrl+Alt+Shift+V',
                    打开设置: 'Ctrl+Alt+;',
                    快速提问: ''
                  }
                }).then(() => window.setTimeout(() => void 刷新注册态(), 500))
              }
            >
              恢复默认
            </button>
          }
        />
      </卡>
      <卡 标题="注册状态" 说明={注册错误 ? '快捷键注册状态读取失败' : 注册态?.说明 || '保存后由主进程重新注册全部系统快捷键。'}>
        {注册读取中 ? (
          <载入占位 标题="正在读取快捷键注册状态…" 说明="正在读取全局热键的注册结果。" 紧凑 />
        ) : 注册错误 ? (
          <加载失败 标题="快捷键状态读取失败" 详情={注册错误} 重试={() => void 刷新注册态()} 紧凑 />
        ) : 注册态?.结果.length ? (
          注册态.结果.map((项) => (
            <div key={项.名称} className="x-快捷键行">
              <div>
                <span className="x-设置行标题">{必填项.find((行) => 行.名称 === 项.名称)?.标题 || 项.名称}</span>
                <span className="x-设置行说明">{项.成功 ? '已注册' : 项.错误}</span>
              </div>
              <kbd className="x-键帽">{项.键 || '未设置'}</kbd>
            </div>
          ))
        ) : (
          <div className="x-设置空">{录制中 ? `正在录制「${必填项.find((项) => 项.名称 === 录制中)?.标题 || 录制中}」…` : '全局热键关闭或尚未注册，点上方键帽修改。'}</div>
        )}
      </卡>
      <卡 标题="对话内快捷键" 说明="这些按键随输入框焦点生效，不注册到系统。">
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">发送消息</span>
            <span className="x-设置行说明">在对话输入框内发送当前消息。</span>
          </div>
          <kbd className="x-键帽">Enter</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">输入换行</span>
            <span className="x-设置行说明">在对话输入框内换行，不发送。</span>
          </div>
          <kbd className="x-键帽">Shift + Enter</kbd>
        </div>
      </卡>
    </>
  )
}

function 键位名(代码: string): string {
  if (/^Key[A-Z]$/.test(代码)) return 代码.slice(3)
  if (/^Digit[0-9]$/.test(代码)) return 代码.slice(5)
  if (/^F[1-9]|^F1[0-9]|^F2[0-9]$/.test(代码)) return 代码
  const 映射: Record<string, string> = {
    Space: 'Space',
    Semicolon: ';',
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backquote: '`',
    BracketLeft: '[',
    BracketRight: ']',
    Minus: '-',
    Equal: '=',
    Backslash: '\\',
    Quote: "'",
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    Insert: 'Insert',
    Delete: 'Delete',
    Tab: 'Tab'
  }
  return 映射[代码] || ''
}

/* ------------------------------ 个性化 ------------------------------ */

function 个性化页(属性: 页面属性) {
  const 设 = 属性.设
  const 常 = 设.开放爪.常规
  const 改常规 = (补丁: Partial<typeof 常>) =>
    属性.保存({ 开放爪: { ...设.开放爪, 常规: { ...常, ...补丁 } } })
  return (
    <>
      <卡 标题="对话风格" 说明="追加到系统提示词末尾；写清楚语气、格式和禁区，比写“更聪明”有效。">
        <div className="x-设置块">
          <span className="x-设置块标题">自定义指令</span>
          <文本设置
            值={String(设.systemPromptExtra || '')}
            多行
            占位="例如：回答先给结论，再给三条证据；不要使用夸张语气；代码只给可运行的最小片段。"
            保存={(值) => void 属性.保存({ systemPromptExtra: 值 })}
          />
        </div>
      </卡>
      <卡 标题="思考与输出">
        <行
          标题="思考强度"
          说明="低为关闭思考，中为模型默认，高会要求更详尽的推理。"
          控件={
            <选择框
              值={String(设.思考强度)}
              选项={[
                { 值: '低', 名: '低' },
                { 值: '中', 名: '中' },
                { 值: '高', 名: '高' }
              ]}
              改={(值) => void 属性.保存({ 思考强度: 值 as 应用设置['思考强度'] })}
            />
          }
        />
        <行
          标题="温度"
          说明="越低越稳定，越高越发散；日常问答建议 0.3–0.7。"
          控件={<数字设置 值={Number(设.temperature)} 最小={0} 最大={2} 步={0.1} 保存={(值) => void 属性.保存({ temperature: 值 })} />}
        />
      </卡>
      <卡 标题="对话显示">
        <行 标题="显示工具调用" 说明="在对话里展开每次工具调用和结果。" 控件={<开关钮 开={Boolean(常.聊天显示工具调用)} 改={(值) => void 改常规({ 聊天显示工具调用: 值 })} />} />
        <行 标题="显示思考过程" 说明="展示模型返回的思考片段。" 控件={<开关钮 开={Boolean(常.聊天显示思考)} 改={(值) => void 改常规({ 聊天显示思考: 值 })} />} />
        <行
          标题="AI 划词工具栏"
          说明="在对话正文里选中文字后，显示轻量的 AI 操作条。"
          控件={<开关钮 开={Boolean(常.AI划词工具栏)} 改={(值) => void 改常规({ AI划词工具栏: 值 })} />}
        />
      </卡>
    </>
  )
}

/* ------------------------------ 记忆与进化 ------------------------------ */

function 记忆页(属性: 页面属性) {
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
      <卡 标题="长期记忆" 说明="每次对话会自动召回相关记忆；新增、检索和删除都在知识页完成。" 右={
        <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.去主页面('知识:记忆')}>
          打开知识页
        </button>
      }>
        <行
          标题="自动记忆"
          说明="从对话中提取稳定偏好与事实，写入本机长期记忆。"
          控件={<开关钮 开={Boolean(设.autoMemory)} 改={(值) => void 属性.保存({ autoMemory: 值 })} />}
        />
        <行
          标题="每轮注入记忆条数"
          说明="1–20 条；条数越多越占上下文。"
          控件={<数字设置 值={Number(设.memoryInjectLimit)} 最小={1} 最大={20} 保存={(值) => void 属性.保存({ memoryInjectLimit: 值 })} />}
        />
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
        <行 标题="30 分钟心跳" 说明="周期性检查失败任务与待办，不主动打扰。" 控件={<开关钮 开={Boolean(设.heartbeatEnabled)} 改={(值) => void 属性.保存({ heartbeatEnabled: 值 })} />} />
        <行 标题="心跳间隔" 说明="10–120 分钟；间隔越短，后台唤醒越频繁。" 控件={<数字设置 值={Number(设.heartbeatIntervalMinutes)} 最小={10} 最大={120} 保存={(值) => void 属性.保存({ heartbeatIntervalMinutes: 值 })} />} />
        <行 标题="心跳复盘调用模型" 说明="默认关闭，避免持续产生费用。" 控件={<开关钮 开={Boolean(设.heartbeatModelReview)} 改={(值) => void 属性.保存({ heartbeatModelReview: 值 })} />} />
        <行 标题="技能自动进化" 说明="高失败率技能自动跑 best-of-N 优化。" 控件={<开关钮 开={Boolean(设.技能进化自动)} 改={(值) => void 属性.保存({ 技能进化自动: 值 })} />} />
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

function 智能体页(属性: 页面属性) {
  const 设 = 属性.设
  const [MCP提示, 设MCP提示] = useState('')
  const [MCP项们, 设MCP项们] = useState<MCP可视化项[]>([])
  const [MCP脏, 设MCP脏] = useState(false)
  const [MCP解析错误, 设MCP解析错误] = useState('')
  const [MCP保存中, 设MCP保存中] = useState(false)
  const [MCP日志, 设MCP日志] = useState<MCP连接日志项[]>([])
  const [日志载入, 设日志载入] = useState(false)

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
      <卡 标题="运行预算">
        <行 标题="最大步数" 说明="单轮 Agent 循环最多调用多少次模型/工具。" 控件={<数字设置 值={Number(设.maxAgentSteps)} 最小={1} 最大={200} 保存={(值) => void 属性.保存({ maxAgentSteps: 值 })} />} />
        <行 标题="单轮 Token 上限" 说明="0 表示按上下文预算自动计算。" 控件={<数字设置 值={Number(设.智能体最大Token || 0)} 最小={0} 最大={1000000} 步={1000} 宽={130} 保存={(值) => void 属性.保存({ 智能体最大Token: 值 })} />} />
        <行 标题="单轮时间上限（分钟）" 说明="0 使用 30 分钟兜底。" 控件={<数字设置 值={Number(设.智能体最大分钟 || 0)} 最小={0} 最大={240} 保存={(值) => void 属性.保存({ 智能体最大分钟: 值 })} />} />
        <行 标题="多智能体编排" 说明="允许把复杂目标拆成多个步骤并行执行。" 控件={<开关钮 开={Boolean(设.推理多智能体启用)} 改={(值) => void 属性.保存({ 推理多智能体启用: 值 })} />} />
      </卡>
      <卡 标题="对话调度" 说明="只限制你手动发起的会话任务；子 Agent 与定时任务不占这个队列，避免父子任务互等。排队项会存到本机任务目录，重启后自动恢复；已在运行的任务不重放。">
        <行 标题="并发任务上限" 说明="同时推进多少个会话任务；超过后进入全局队列。" 控件={<数字设置 值={Number(设.对话并发上限)} 最小={1} 最大={8} 保存={(值) => void 属性.保存({ 对话并发上限: 值 })} />} />
        <行 标题="排队上限" 说明="并发已满时最多等待多少个任务；0 表示不排队，直接提示并发已满。" 控件={<数字设置 值={Number(设.对话排队上限)} 最小={0} 最大={64} 保存={(值) => void 属性.保存({ 对话排队上限: 值 })} />} />
      </卡>
      <卡 标题="权限与确认">
        <行
          标题="新会话默认权限"
          说明="标准可用日常工具；高权限可执行命令与桌面操作。"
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
          标题="工具操作询问级别"
          说明="控制写入、删除、命令等操作的确认频率。"
          控件={
            <选择框
              值={String(设.操作询问级别)}
              选项={[
                { 值: '始终询问', 名: '始终询问' },
                { 值: '仅高风险', 名: '仅高风险' },
                { 值: '从不询问', 名: '从不询问' }
              ]}
              改={(值) => void 属性.保存({ 操作询问级别: 值 as 应用设置['操作询问级别'] })}
            />
          }
        />
        <行 标题="并行调用上限" 说明="同时运行的工具调用数量，过高会增加本机负载。" 控件={<数字设置 值={Number(设.推理并发上限)} 最小={1} 最大={16} 保存={(值) => void 属性.保存({ 推理并发上限: 值 })} />} />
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
        <行 标题="启用 MCP" 说明="关闭后不连接任何 MCP 服务器。" 控件={<开关钮 开={Boolean(设.推理MCP启用)} 改={(值) => void 属性.保存({ 推理MCP启用: 值 })} />} />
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

function 模型页(属性: 页面属性 & {
  概览: 模型库概览 | null
  模型读取中: boolean
  模型读取错误: string
  本地: 本地模型概览 | null
  本地读取中: boolean
  本地读取错误: string
  刷新模型: () => Promise<void>
  刷新本地: () => Promise<void>
  初始模型id: string
}) {
  const 设 = 属性.设
  const [弹窗开, 设弹窗开] = useState(false)
  const [编辑项, 设编辑项] = useState<模型库条目 | null>(null)
  const [导入中, 设导入中] = useState(false)
  const [登记中, 设登记中] = useState(false)
  const 概览 = 属性.概览
  useEffect(() => {
    if (!属性.初始模型id || !概览) return
    const 目标 = 概览.模型列表.find((项) => 项.id === 属性.初始模型id)
    if (目标) {
      设编辑项(目标)
      设弹窗开(true)
    }
  }, [属性.初始模型id, 概览?.模型列表.length])

  const 刷新全部 = async () => {
    await 属性.刷新模型()
    await 桥.设置窗口.广播变更()
  }

  const 导入本地 = async () => {
    if (导入中) return
    设导入中(true)
    try {
      const 选择 = await 桥.本地模型.选择文件()
      if (!选择) return
      const 结果 = await 桥.本地模型.添加路径({
        文件路径: 选择.文件路径,
        名称: 选择.名称,
        设为当前: false,
        移入仓库: false,
        启用: true
      })
      if (!结果.ok) throw new Error(结果.message)
      await 属性.刷新模型()
      await 属性.刷新本地()
      await 桥.设置窗口.广播变更()
      属性.提示('成功', `${结果.message}；可在列表里设为当前`)
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    } finally {
      设导入中(false)
    }
  }

  const 登记全部 = async () => {
    const 待登记 = 属性.本地?.待登记 || []
    if (登记中 || 待登记.length === 0) return
    设登记中(true)
    let 成功 = 0
    const 失败: string[] = []
    for (const 文件 of 待登记) {
      try {
        const 结果 = await 桥.本地模型.添加路径({
          文件路径: 文件.主文件路径,
          名称: 文件.文件名.replace(/\.gguf$/i, ''),
          移入仓库: false,
          启用: true
        })
        if (结果.ok) 成功 += 1
        else 失败.push(`${文件.文件名}：${结果.message}`)
      } catch (错误) {
        失败.push(`${文件.文件名}：${错误文本(错误)}`)
      }
    }
    await 属性.刷新模型()
    await 属性.刷新本地()
    await 桥.设置窗口.广播变更()
    设登记中(false)
    属性.提示(失败.length ? '错误' : '成功', 失败.length ? `已登记 ${成功} 个，失败 ${失败.length} 个：${失败.slice(0, 2).join('；')}` : `已登记 ${成功} 个本地模型`)
  }

  return (
    <>
      <卡
        标题="模型库"
        说明="以供应商为单位接入；先配置接口地址与 Key，再从供应商获取模型列表及参数。"
      >
        {!概览 ? (
          属性.模型读取中 ? (
            <载入占位 标题="正在读取模型库…" 说明="正在读取供应商、模型与当前选择。" 紧凑 />
          ) : 属性.模型读取错误 ? (
            <加载失败 标题="模型库读取失败" 详情={属性.模型读取错误} 重试={() => void 属性.刷新模型()} 紧凑 />
          ) : (
            <div className="x-设置空">模型库没有返回内容。</div>
          )
        ) : (
          <>
            {属性.模型读取错误 ? (
              <div className="x-设置读取提示" data-态="错">
                <span>刷新模型库失败：{属性.模型读取错误}</span>
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.刷新模型()}>重试</button>
              </div>
            ) : null}
            <供应商模型库
              概览={概览}
              导入中={导入中}
              on导入本地={() => void 导入本地()}
              on添加模型={() => { 设编辑项(null); 设弹窗开(true) }}
              on编辑模型={(项) => { 设编辑项(项); 设弹窗开(true) }}
              刷新={刷新全部}
              提示={属性.提示}
            />
          </>
        )}
      </卡>
      <卡 标题="本地模型仓库" 说明="管理本机 GGUF 权重；这里只记录路径，不搬动你的文件。" 右={
        <div className="x-行组">
          <button
            type="button"
            className="x-按钮 x-小钮"
            onClick={async () => {
              try {
                const 目录 = await 桥.系统.选择目录('选择本地模型根目录', 属性.本地?.根目录 || String(属性.设.本地模型目录 || ''))
                if (!目录) return
                await 属性.保存({ 本地模型目录: 目录 })
                await 桥.本地模型.扫描目录(目录)
                await 属性.刷新模型()
                await 属性.刷新本地()
                属性.提示('成功', '本地模型目录已切换并重新扫描')
              } catch (错误) {
                属性.提示('错误', 错误文本(错误))
              }
            }}
          >
            切换目录
          </button>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 桥.本地模型.打开根目录()}>打开模型目录</button>
        </div>
      }>
        {属性.本地读取错误 && 属性.本地 ? (
          <div className="x-设置读取提示" data-态="错">
            <span>刷新本地模型失败：{属性.本地读取错误}</span>
            <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.刷新本地()}>重试</button>
          </div>
        ) : null}
        {属性.本地 ? (
          <>
            <div className="x-本地目录行">
              <span>模型目录</span>
              <b title={属性.本地.根目录}>{属性.本地.根目录}</b>
            </div>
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
                <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={登记中} onClick={() => void 登记全部()}>
                  {登记中 ? '登记中…' : '全部登记'}
                </button>
              </div>
            ) : null}
          </>
        ) : 属性.本地读取中 ? (
          <载入占位 标题="正在读取本地模型仓库…" 说明="正在扫描已登记的 GGUF 与运行器状态。" 紧凑 />
        ) : 属性.本地读取错误 ? (
          <加载失败 标题="本地模型仓库读取失败" 详情={属性.本地读取错误} 重试={() => void 属性.刷新本地()} 紧凑 />
        ) : (
          <div className="x-设置空">还没有导入本地 GGUF。点击上方“导入本地 GGUF”或切换模型目录。</div>
        )}
      </卡>
      <卡 标题="上下文与路由" 说明="超出预算时把较早轮次压成要点，而不是整段丢掉。">
        <行 标题="上下文消息数" 说明="每次请求携带的最近消息条数。" 控件={<数字设置 值={Number(设.contextMessages)} 最小={2} 最大={100} 保存={(值) => void 属性.保存({ contextMessages: 值 })} />} />
        <行 标题="上下文 Token 预算" 说明="8000–128000；越大越贵，也越能记住长任务。" 控件={<数字设置 值={Number(设.contextTokenBudget)} 最小={8000} 最大={128000} 步={1000} 宽={130} 保存={(值) => void 属性.保存({ contextTokenBudget: 值 })} />} />
        <行 标题="自动折叠较早对话" 说明="超出预算时摘要旧轮次，保留最近几轮原文。" 控件={<开关钮 开={Boolean(设.上下文折叠)} 改={(值) => void 属性.保存({ 上下文折叠: 值 })} />} />
        <行 标题="折叠保留轮数" 说明="2–12 轮。" 控件={<数字设置 值={Number(设.上下文折叠保留轮数)} 最小={2} 最大={12} 保存={(值) => void 属性.保存({ 上下文折叠保留轮数: 值 })} />} />
        <行 标题="复用推理缓存" 说明="复用折叠摘要与路由判定，减少重复本机计算。" 控件={<开关钮 开={Boolean(设.推理缓存)} 改={(值) => void 属性.保存({ 推理缓存: 值 })} />} />
        <行 标题="短问句交给轻量模型" 说明="无附件、无工具意图时优先走轻量模型。" 控件={<开关钮 开={Boolean(设.小模型先答)} 改={(值) => void 属性.保存({ 小模型先答: 值 })} />} />
      </卡>
      <卡 标题="文生图" 说明="OpenAI 兼容的 /images/generations 端点；配置后对话里的文生图工具才可用。">
        <行
          标题="图像端点"
          说明="例如 https://ark.cn-beijing.volces.com/api/v3；留空则文生图不可用。"
          控件={<文本设置 值={String(设.图像端点 || '')} 占位="https://…/api/v3" 宽={300} 保存={(值) => void 属性.保存({ 图像端点: 值.trim() })} />}
        />
        <行
          标题="接口 Key"
          说明="只保存在本机；留空则不发送鉴权头。"
          控件={<文本设置 值={String(设.图像ApiKey || '')} 占位="Bearer Key" 宽={300} 保存={(值) => void 属性.保存({ 图像ApiKey: 值.trim() })} />}
        />
        <行
          标题="图像模型"
          说明="例如 doubao-seedream-4-0 或 dall-e-3。"
          控件={<文本设置 值={String(设.图像模型 || '')} 占位="模型名" 宽={240} 保存={(值) => void 属性.保存({ 图像模型: 值.trim() })} />}
        />
        <行
          标题="默认尺寸"
          说明="例如 1024x1024；留空由服务端决定。"
          控件={<文本设置 值={String(设.图像尺寸 || '')} 占位="1024x1024" 宽={180} 保存={(值) => void 属性.保存({ 图像尺寸: 值.trim() })} />}
        />
      </卡>
      <卡 标题="视频生成" 说明="支持 OpenAI /videos 与火山方舟 /contents/generations/tasks；配置后对话里的视频生成工具才可用。">
        <行
          标题="接口协议"
          说明="按所接入的服务选择；不同协议的任务创建与轮询地址不同。"
          控件={
            <选择框
              值={设.视频协议 === 'openai' ? 'openai' : 'ark'}
              选项={[
                { 值: 'ark', 名: '火山方舟 Seedance' },
                { 值: 'openai', 名: 'OpenAI Videos（Sora）' }
              ]}
              改={(值) => void 属性.保存({ 视频协议: 值 === 'openai' ? 'openai' : 'ark' })}
            />
          }
        />
        <行
          标题="视频端点"
          说明="例如 https://ark.cn-beijing.volces.com/api/v3；留空则视频生成不可用。"
          控件={<文本设置 值={String(设.视频端点 || '')} 占位="https://…/api/v3" 宽={300} 保存={(值) => void 属性.保存({ 视频端点: 值.trim() })} />}
        />
        <行
          标题="接口 Key"
          说明="只保存在本机；留空则不发送鉴权头。"
          控件={<文本设置 值={String(设.视频ApiKey || '')} 占位="Bearer Key" 宽={300} 保存={(值) => void 属性.保存({ 视频ApiKey: 值.trim() })} />}
        />
        <行
          标题="视频模型"
          说明="例如 doubao-seedance-1-0-pro-250528 或 sora-2。"
          控件={<文本设置 值={String(设.视频模型 || '')} 占位="模型名" 宽={260} 保存={(值) => void 属性.保存({ 视频模型: 值.trim() })} />}
        />
        <行
          标题="默认尺寸"
          说明="例如 1280x720；方舟协议会按比例换算成画幅。"
          控件={<文本设置 值={String(设.视频尺寸 || '')} 占位="1280x720" 宽={180} 保存={(值) => void 属性.保存({ 视频尺寸: 值.trim() })} />}
        />
        <行
          标题="默认时长"
          说明="1–30 秒；实际支持范围以服务商为准。"
          控件={<数字设置 值={Number(设.视频秒数)} 最小={1} 最大={30} 保存={(值) => void 属性.保存({ 视频秒数: 值 })} />}
        />
        <行
          标题="最长等待"
          说明="任务轮询上限；超时后返回任务号，不假装完成。"
          控件={<数字设置 值={Number(设.视频等待分钟)} 最小={1} 最大={60} 宽={100} 保存={(值) => void 属性.保存({ 视频等待分钟: 值 })} />}
        />
      </卡>
      <模型配置弹窗
        open={弹窗开}
        初始={编辑项}
        on关闭={() => { 设弹窗开(false); 设编辑项(null) }}
        on保存={async (新概览) => {
          设弹窗开(false)
          设编辑项(null)
          await 属性.刷新模型()
          await 桥.设置窗口.广播变更()
          属性.提示('成功', `模型已保存；当前：${新概览.当前模型?.名称 || '未选择'}`)
        }}
      />
    </>
  )
}

/* ------------------------------ 数据管理 ------------------------------ */

function 数据页(属性: 页面属性 & { 应用: 应用信息 | null; 数据根: 数据根信息 | null; 数据根读取错误: string; 刷新数据: () => Promise<void> }) {
  const [选中目录, 设选中目录] = useState('')
  const 目录项 = 属性.数据根?.分类.find((类) => 类.名称 === (选中目录 || 属性.数据根?.分类[0]?.名称))

  return (
    <>
      <卡 标题="数据目录" 说明={属性.数据根 ? `当前数据根：${属性.数据根.根目录}` : 属性.数据根读取错误 ? '数据目录读取失败' : '读取中…'} 右={
        <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.刷新数据()}>刷新</button>
      }>
        {属性.数据根 ? (
          <>
            <div className="x-设置目录">
              <div className="x-目录行">
                <div>
                  <span className="x-设置行标题">目录位置</span>
                  <span className="x-设置行说明" title={目录项?.路径}>{目录项?.路径 || '选择一个分类查看路径'}</span>
                </div>
                <select
                  className="x-输入小 x-知识召回选择"
                  value={选中目录 || 属性.数据根.分类[0]?.名称 || ''}
                  onChange={(事件) => 设选中目录(事件.target.value)}
                >
                  {属性.数据根.分类.map((类) => (
                    <option key={类.名称} value={类.名称}>{类.名称}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="x-小钮"
                  disabled={!目录项}
                  onClick={() => 目录项 && void 桥.系统.打开路径(目录项.路径)}
                >
                  打开
                </button>
              </div>
            </div>
            <div className="x-设置卡按钮组 x-设置底部按钮">
              <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.数据根 && void 桥.系统.打开路径(属性.数据根.根目录)}>打开数据根</button>
              <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                try {
                  const 路径 = await 桥.系统.选择目录('选择新的数据目录', 属性.数据根?.根目录 || '')
                  if (!路径) return
                  const 结果 = await 桥.系统.切换数据目录(路径)
                  属性.提示(结果.ok ? '成功' : '错误', 结果.message)
                } catch (错误) {
                  属性.提示('错误', 错误文本(错误))
                }
              }}>更改数据目录</button>
              <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                try {
                  const 结果 = await 桥.数据.备份数据()
                  属性.提示(结果.ok ? '成功' : '错误', 结果.message)
                } catch (错误) {
                  属性.提示('错误', 错误文本(错误))
                }
              }}>立即备份</button>
              <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                try {
                  const 结果 = await 桥.数据.导出全部会话('md')
                  属性.提示(结果.ok ? '成功' : '错误', 结果.message)
                } catch (错误) {
                  属性.提示('错误', 错误文本(错误))
                }
              }}>导出全部会话</button>
              <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                try {
                  const 结果 = await 桥.数据.生成诊断包()
                  属性.提示(结果.ok ? '成功' : '错误', 结果.message)
                } catch (错误) {
                  属性.提示('错误', 错误文本(错误))
                }
              }}>生成诊断包</button>
            </div>
          </>
        ) : 属性.数据根读取错误 ? (
          <加载失败 标题="数据目录读取失败" 详情={属性.数据根读取错误} 重试={() => void 属性.刷新数据()} 紧凑 />
        ) : (
          <载入占位 标题="正在读取数据目录…" 说明="正在读取分类与路径。" 紧凑 />
        )}
      </卡>

    </>
  )
}

/* ------------------------------ 应用管理 ------------------------------ */

function 应用页(属性: 页面属性 & { 应用: 应用信息 | null; 应用读取错误: string; 刷新应用: () => Promise<void> }) {
  const 设 = 属性.设
  const 常 = 设.开放爪.常规
  const [更新结果, 设更新结果] = useState('')
  const [更新中, 设更新中] = useState(false)
  const [待装版本, 设待装版本] = useState('')

  const 检查更新 = async () => {
    if (更新中) return
    设更新中(true)
    try {
      const 结果 = await 桥.系统.检查程序更新(String(设.程序更新源 || '').trim() || undefined)
      if (结果.hasUpdate) {
        设待装版本(结果.remoteVersion)
        设更新结果(结果.message || `发现新版本 ${结果.remoteVersion}，可直接安装`)
      } else {
        设待装版本('')
        设更新结果(结果.message || `已是最新版本（${结果.currentVersion}）`)
      }
    } catch (错误) {
      设待装版本('')
      设更新结果(`检查失败：${错误文本(错误)}`)
    } finally {
      设更新中(false)
    }
  }

  const 安装更新 = async () => {
    if (更新中) return
    设更新中(true)
    try {
      const 结果 = await 桥.系统.安装程序更新(String(设.程序更新源 || '').trim() || undefined)
      设更新结果(结果.message)
      if (结果.ok) 设待装版本('')
    } catch (错误) {
      设更新结果(`安装失败：${错误文本(错误)}`)
    } finally {
      设更新中(false)
    }
  }

  return (
    <>
      <卡 标题="程序信息" 说明={属性.应用 ? `${属性.应用.名称} ${属性.应用.版本} · ${属性.应用.运行时} · ${属性.应用.安装类型}` : 属性.应用读取错误 ? '程序信息读取失败' : '读取中…'} 右={
        <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.刷新应用()}>刷新</button>
      }>
        {属性.应用 ? (
          <div className="x-应用信息网格">
            <div><span>版本</span><b>{属性.应用.版本}</b></div>
            <div><span>平台</span><b>{属性.应用.平台} / {属性.应用.体系结构}</b></div>
            <div><span>主机</span><b>{属性.应用.主机名}</b></div>
            <div><span>更新通道</span><b>{属性.应用.更新通道 || '未配置'}</b></div>
            <div><span>数据根</span><b title={属性.应用.数据根}>{属性.应用.数据根}</b></div>
            <div><span>运行时长</span><b>{Math.floor(属性.应用.运行时长秒 / 60)} 分钟</b></div>
          </div>
        ) : 属性.应用读取错误 ? (
          <加载失败 标题="程序信息读取失败" 详情={属性.应用读取错误} 重试={() => void 属性.刷新应用()} 紧凑 />
        ) : (
          <载入占位 标题="正在读取程序信息…" 说明="正在读取版本、主机与数据根。" 紧凑 />
        )}
        <div className="x-设置块">
          <span className="x-设置块标题">程序更新源</span>
          <文本设置
            值={String(设.程序更新源 || '')}
            占位="https://example.com/xiaom/latest.json"
            保存={(值) => void 属性.保存({ 程序更新源: 值.trim() })}
          />
        </div>
        <div className="x-设置卡按钮组 x-设置底部按钮">
          <button
            type="button"
            className="x-按钮 x-小钮"
            data-主="是"
            disabled={更新中}
            onClick={() => void (待装版本 ? 安装更新() : 检查更新())}
          >
            {更新中 ? '处理中…' : 待装版本 ? `安装 ${待装版本}` : '检查更新'}
          </button>
          {待装版本 && !更新中 ? (
            <button type="button" className="x-按钮 x-小钮" onClick={() => void 检查更新()}>重新检查</button>
          ) : null}
          {更新结果 ? <span className="x-小字">{更新结果}</span> : <span className="x-小字">更新检查使用上方清单地址；留空则不检查，不会回退到隐藏的内置源。</span>}
        </div>
      </卡>
      <卡 标题="桌面伙伴" 说明="在桌面显示悬浮的小助手；缩放范围 60–160。">
        <行
          标题="启用桌面伙伴"
          说明="关闭后悬浮窗立即隐藏。"
          控件={<开关钮 开={Boolean(常.桌面伙伴)} 改={(值) => void 属性.保存({ 开放爪: { ...设.开放爪, 常规: { ...常, 桌面伙伴: 值 } } })} />}
        />
        <行
          标题="悬浮窗缩放"
          说明="百分比，影响桌宠大小。"
          控件={<数字设置 值={Number(常.桌面伙伴缩放)} 最小={60} 最大={160} 保存={(值) => void 属性.保存({ 开放爪: { ...设.开放爪, 常规: { ...常, 桌面伙伴缩放: 值 } } })} />}
        />
      </卡>
    </>
  )
}

/* ------------------------------ 安全中心 ------------------------------ */

const 能力名: Record<keyof 应用设置['工具权限'], string> = {
  文件读取: '文件读取',
  文件写入: '文件写入',
  文件删除: '文件删除',
  执行命令: '执行本机命令',
  联网访问: '联网访问',
  桌面控制: '桌面控制',
  技能管理: '技能管理',
  技能脚本: '技能脚本',
  自我改造: '自我改造',
  长期记忆: '长期记忆'
}

function 安全页(属性: 页面属性 & { 权限项: 工具权限项[]; 权限读取中: boolean; 权限读取错误: string; 刷新权限: () => Promise<void> }) {
  const 设 = 属性.设
  const 权限 = 设.开放爪.权限
  const 沙盒 = 设.开放爪.沙盒
  const 改权限 = (补丁: Partial<typeof 权限>) =>
    属性.保存({ 开放爪: { ...设.开放爪, 权限: { ...权限, ...补丁 } } })
  const 改沙盒 = (补丁: Partial<typeof 沙盒>) =>
    属性.保存({ 开放爪: { ...设.开放爪, 沙盒: { ...沙盒, ...补丁 } } })
  return (
    <>
      <卡 标题="工具能力" 说明="类别开关是底线；逐工具授权可以覆盖单个工具。">
        {Object.entries(能力名).map(([键, 名称]) => (
          <行
            key={键}
            标题={名称}
            说明={键 === '桌面控制' ? '截屏、点击、输入和窗口操作；默认关闭。' : 键 === '技能脚本' ? '运行技能自带脚本；默认关闭。' : undefined}
            控件={<开关钮 开={Boolean(设.工具权限[键 as keyof 应用设置['工具权限']])} 改={(值) => void 属性.保存({ 工具权限: { ...设.工具权限, [键]: 值 } })} />}
          />
        ))}
      </卡>
      <卡 标题="逐工具授权" 说明="未单独设置时按类别默认值生效；修改后立即用于下一次工具调用。" 右={
        <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.刷新权限()}>刷新</button>
      }>
        {属性.权限项.length === 0 ? (
          属性.权限读取中 ? (
            <载入占位 标题="正在读取工具清单…" 说明="正在读取逐工具授权状态。" 紧凑 />
          ) : 属性.权限读取错误 ? (
            <加载失败 标题="工具清单读取失败" 详情={属性.权限读取错误} 重试={() => void 属性.刷新权限()} 紧凑 />
          ) : (
            <div className="x-设置空">没有需要单独授权的工具。</div>
          )
        ) : (
          <>
            {属性.权限读取错误 ? (
              <div className="x-设置读取提示" data-态="错">
                <span>刷新工具清单失败：{属性.权限读取错误}</span>
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.刷新权限()}>重试</button>
              </div>
            ) : null}
            <div className="x-授权列表">
            {属性.权限项.map((项) => (
              <div key={项.名称} className="x-授权行">
                <div>
                  <span className="x-设置行标题">{项.名称}</span>
                  <span className="x-设置行说明">{项.类别 || '通用'} · {项.说明}</span>
                </div>
                <选择框
                  值={项.当前}
                  选项={[
                    { 值: '允许', 名: '允许' },
                    { 值: '询问', 名: '询问' },
                    { 值: '拒绝', 名: '拒绝' }
                  ]}
                  改={async (值) => {
                    try {
                      const 新 = await 桥.工具权限.保存({ [项.名称]: 值 as 工具权限项['当前'] })
                      await 属性.刷新权限()
                      属性.提示('成功', `${项.名称} 已设为${值}`)
                      if (新) void 新
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}
                />
              </div>
            ))}
            </div>
          </>
        )}
      </卡>
      <卡 标题="系统权限" 说明="决定 AI 与界面能否调用摄像头、麦克风、位置、屏幕捕获和 MCP。">
        <行 标题="屏幕捕获" 说明="允许截屏与读取屏幕画面。" 控件={<开关钮 开={Boolean(权限.屏幕捕获)} 改={(值) => void 改权限({ 屏幕捕获: 值 })} />} />
        <行 标题="麦克风" 说明="语音输入与录音需要。" 控件={<开关钮 开={Boolean(权限.麦克风)} 改={(值) => void 改权限({ 麦克风: 值 })} />} />
        <行 标题="摄像头" 说明="拍照与视频输入需要。" 控件={<开关钮 开={Boolean(权限.摄像头)} 改={(值) => void 改权限({ 摄像头: 值 })} />} />
        <行 标题="位置" 说明="允许读取本机定位。" 控件={<开关钮 开={Boolean(权限.位置)} 改={(值) => void 改权限({ 位置: 值 })} />} />
        <行 标题="MCP 服务器" 说明="允许连接外部 MCP 服务器。" 控件={<开关钮 开={Boolean(权限.MCP服务器)} 改={(值) => void 改权限({ MCP服务器: 值 })} />} />
      </卡>
      <卡 标题="沙盒策略">
        <行 标题="节点沙盒" 说明="工具调用在受限环境中执行。" 控件={<开关钮 开={Boolean(沙盒.节点沙盒)} 改={(值) => void 改沙盒({ 节点沙盒: 值 })} />} />
        <行 标题="操作系统沙箱" 说明="使用系统级隔离运行高风险命令。" 控件={<开关钮 开={Boolean(沙盒.操作系统沙箱)} 改={(值) => void 改沙盒({ 操作系统沙箱: 值 })} />} />
        <行
          标题="安全级别"
          说明="严格会拦截更多命令，开放会放宽限制。"
          控件={
            <选择框
              值={沙盒.安全级别}
              选项={[
                { 值: '严格', 名: '严格' },
                { 值: '平衡', 名: '平衡' },
                { 值: '开放', 名: '开放' }
              ]}
              改={(值) => void 改沙盒({ 安全级别: 值 as '严格' | '平衡' | '开放' })}
            />
          }
        />
        <行 标题="允许互联网" 说明="沙盒内命令是否可以访问网络。" 控件={<开关钮 开={Boolean(沙盒.允许互联网)} 改={(值) => void 改沙盒({ 允许互联网: 值 })} />} />
        <行
          标题="剪贴板"
          说明="禁止、只读或读写。"
          控件={
            <选择框
              值={沙盒.剪贴板}
              选项={[
                { 值: '禁止', 名: '禁止' },
                { 值: '只读', 名: '只读' },
                { 值: '读写', 名: '读写' }
              ]}
              改={(值) => void 改沙盒({ 剪贴板: 值 as '禁止' | '只读' | '读写' })}
            />
          }
        />
      </卡>
      <卡 标题="自我改造" 说明="允许 AI 修改源码时必须保留人工确认和回滚路径。">
        <行 标题="允许自我改造" 说明="关闭后 AI 只能改工作目录，不能改源码。" 控件={<开关钮 开={Boolean(设.selfModifyEnabled)} 改={(值) => void 属性.保存({ selfModifyEnabled: 值 })} />} />
        <行 标题="改源码前人工确认" 说明="建议保持开启。" 控件={<开关钮 开={Boolean(设.selfModifyRequireApproval)} 改={(值) => void 属性.保存({ selfModifyRequireApproval: 值 })} />} />
        <行 标题="校验失败自动回滚" 说明="避免留下不可启动的版本。" 控件={<开关钮 开={Boolean(设.selfModifyAutoRollback)} 改={(值) => void 属性.保存({ selfModifyAutoRollback: 值 })} />} />
        <行 标题="保留改造版本数" 说明="1–50。" 控件={<数字设置 值={Number(设.selfModifyMaxVersions)} 最小={1} 最大={50} 保存={(值) => void 属性.保存({ selfModifyMaxVersions: 值 })} />} />
      </卡>
    </>
  )
}

/* ------------------------------ 运行环境 ------------------------------ */

function 环境态(属性: { 态: '在线' | '离线' | '警告'; 文本: string }) {
  return (
    <span className="x-环境态" data-态={属性.态}>
      <i aria-hidden="true" />
      {属性.文本}
    </span>
  )
}

function 文件大小(字节: number): string {
  if (!Number.isFinite(字节) || 字节 <= 0) return '0 B'
  if (字节 < 1024) return `${字节} B`
  if (字节 < 1024 * 1024) return `${(字节 / 1024).toFixed(1)} KB`
  if (字节 < 1024 * 1024 * 1024) return `${(字节 / 1024 / 1024).toFixed(1)} MB`
  return `${(字节 / 1024 / 1024 / 1024).toFixed(2)} GB`
}

function 运行环境页(属性: 页面属性) {
  const 活 = useRef(true)
  const 刷新号 = useRef(0)
  const [启动, 设启动] = useState<启动状态 | null>(null)
  const [网关, 设网关] = useState<自有网关状态 | null>(null)
  const [语音, 设语音] = useState<语音转写状态 | null>(null)
  const [朗读状态, 设朗读状态] = useState<语音合成状态 | null>(null)
  const [朗读中, 设朗读中] = useState(false)
  const 朗读音频 = useRef<HTMLAudioElement | null>(null)
  const [定时, 设定时] = useState<定时概览 | null>(null)
  const [沙箱, 设沙箱] = useState<沙箱可观测 | null>(null)
  const [刷新中, 设刷新中] = useState(false)
  const [动作中, 设动作中] = useState('')
  const [定时开, 设定时开] = useState(false)

  const 刷新 = async (静默 = false) => {
    const 序号 = ++刷新号.current
    if (!静默) 设刷新中(true)
    const [启动果, 网关果, 语音果, 朗读果, 定时果, 沙箱果] = await Promise.allSettled([
      桥.启动.状态(),
      桥.自有网关.状态(),
      桥.开放爪.语音转写状态(),
      桥.开放爪.语音合成状态(),
      桥.定时.概览(),
      桥.沙箱.状态()
    ])
    if (!活.current || 序号 !== 刷新号.current) return
    设启动(启动果.status === 'fulfilled' ? 启动果.value : null)
    设网关(网关果.status === 'fulfilled' ? 网关果.value : null)
    设语音(语音果.status === 'fulfilled' ? 语音果.value : null)
    设朗读状态(朗读果.status === 'fulfilled' ? 朗读果.value : null)
    设定时(定时果.status === 'fulfilled' ? 定时果.value : null)
    设沙箱(沙箱果.status === 'fulfilled' ? 沙箱果.value : null)
    设刷新中(false)
  }

  useEffect(() => {
    活.current = true
    void 刷新()
    return () => {
      活.current = false
      const 音频 = 朗读音频.current
      朗读音频.current = null
      if (音频) {
        音频.pause()
        if (音频.src.startsWith('blob:')) URL.revokeObjectURL(音频.src)
      }
    }
  }, [])

  const 执行 = async (名: string, 动作: () => Promise<string>, 失败前缀: string) => {
    if (动作中) return
    设动作中(名)
    try {
      const 成功文 = await 动作()
      if (!活.current) return
      属性.提示('成功', 成功文)
      await 刷新(true)
    } catch (错误) {
      if (活.current) 属性.提示('错误', `${失败前缀}：${错误文本(错误)}`)
    } finally {
      if (活.current) 设动作中('')
    }
  }

  const 启动网关 = () =>
    执行(
      '网关启动',
      async () => {
        const 值 = await 桥.自有网关.启动()
        设网关(值)
        return 值.运行中 ? `网关已启动 · ${值.地址}` : 值.错误 || '网关启动命令已发出'
      },
      '启动网关失败'
    )

  const 停止网关 = () =>
    执行(
      '网关停止',
      async () => {
        const 值 = await 桥.自有网关.停止()
        设网关(值)
        return '网关已手动停止，不会自动拉起'
      },
      '停止网关失败'
    )

  const 安装语音 = () =>
    执行(
      '语音安装',
      async () => {
        const 果 = await 桥.开放爪.安装语音转写()
        if (!果.ok) throw new Error(果.message || '安装失败')
        return 果.message || '语音转写组件已安装'
      },
      '安装语音组件失败'
    )

  const 启动常驻 = () =>
    执行(
      '常驻启动',
      async () => {
        const 果 = await 桥.定时.启动常驻()
        if (!果.ok) throw new Error(果.message || '启动失败')
        return 果.message || '常驻执行器已启动'
      },
      '启动常驻执行器失败'
    )

  const 停止常驻 = () =>
    执行(
      '常驻停止',
      async () => {
        const 果 = await 桥.定时.停止常驻()
        if (!果.ok) throw new Error(果.message || '停止失败')
        return 果.message || '常驻执行器已停止'
      },
      '停止常驻执行器失败'
    )

  const 改语音设置 = (补丁: Partial<应用设置['开放爪']['语音']>) =>
    属性.保存({
      开放爪: {
        ...属性.设.开放爪,
        语音: { ...属性.设.开放爪.语音, ...补丁 }
      }
    })

  const 试听朗读 = async () => {
    if (朗读中) {
      const 音频 = 朗读音频.current
      朗读音频.current = null
      if (音频) {
        音频.pause()
        if (音频.src.startsWith('blob:')) URL.revokeObjectURL(音频.src)
      }
      设朗读中(false)
      return
    }
    设朗读中(true)
    属性.提示('成功', '正在合成试听音频…')
    try {
      const 结果 = await 桥.开放爪.语音合成('这是神识的本机朗读试听。朗读只使用 Windows 系统语音，不会上传文本。')
      if (!结果.ok || !结果.音频) throw new Error(结果.message || '没有生成试听音频')
      const 地址 = 结果.音频地址 || 音频对象地址(结果.音频, 结果.mimeType || 'audio/wav')
      const 音频 = new Audio(地址)
      const 收尾 = () => {
        if (地址.startsWith('blob:')) URL.revokeObjectURL(地址)
        if (朗读音频.current === 音频) {
          朗读音频.current = null
          设朗读中(false)
        }
      }
      音频.onended = 收尾
      音频.onerror = () => {
        收尾()
        属性.提示('错误', '试听音频播放失败')
      }
      朗读音频.current = 音频
      await 音频.play()
      属性.提示('成功', 结果.message)
      设朗读状态(await 桥.开放爪.语音合成状态())
    } catch (错误) {
      朗读音频.current = null
      设朗读中(false)
      属性.提示('错误', `试听失败：${错误文本(错误)}`)
    }
  }

  const 语音就绪 = Boolean(语音?.二进制已就绪 && 语音?.模型已就绪)
  const 网关态: '在线' | '离线' | '警告' = 网关?.运行中 ? '在线' : 网关?.启动中 ? '警告' : '离线'
  const 启动态: '在线' | '离线' | '警告' = 启动?.阶段 === '就绪' ? '在线' : 启动?.阶段 === '部分失败' ? '警告' : '离线'
  const 最近操作 = 沙箱?.最近操作 || []
  const 常驻运行 = Boolean(定时?.后台执行器?.运行中)

  return (
    <div className="x-环境页">
      <卡
        标题="启动与自有网关"
        说明="主窗口先出现，模型同步与网关在后台推进；异常退出会退避重启，手动停止后不会偷偷拉起。"
        右={
          <button type="button" className="x-按钮 x-小钮" disabled={刷新中} onClick={() => void 刷新()}>
            {刷新中 ? '刷新中…' : '刷新'}
          </button>
        }
      >
        <行
          标题="启动阶段"
          说明={启动?.说明 || '正在读取启动进度'}
          控件={<环境态 态={启动态} 文本={启动?.阶段 || '未读取'} />}
        />
        <行
          标题="自有网关"
          说明={网关?.错误 || (网关?.运行中 ? `PID ${网关.进程ID} · ${网关.地址}` : '当前未运行；需要时可在本页启动')}
          控件={
            <div className="x-设置卡按钮组">
              <环境态 态={网关态} 文本={网关?.运行中 ? '运行中' : 网关?.启动中 ? '启动中' : '未运行'} />
              <button
                type="button"
                className="x-按钮 x-小钮"
                data-主="是"
                disabled={Boolean(动作中)}
                onClick={() => void 启动网关()}
              >
                {动作中 === '网关启动' ? '启动中…' : 网关?.运行中 ? '重启' : '启动'}
              </button>
              {网关?.运行中 || 网关?.启动中 ? (
                <button
                  type="button"
                  className="x-按钮 x-小钮"
                  data-危="是"
                  disabled={Boolean(动作中)}
                  onClick={() => void 停止网关()}
                >
                  {动作中 === '网关停止' ? '停止中…' : '停止'}
                </button>
              ) : null}
            </div>
          }
        />
        <行
          标题="自动重启"
          说明={网关?.最近退出 ? `最近退出：${网关.最近退出}` : '只针对异常退出；手动停止不会自动拉起'}
          控件={
            <环境态
              态={网关?.自动重启 ? '在线' : '离线'}
              文本={`${网关?.自动重启 ? '开启' : '关闭'} · 已排 ${网关?.重启次数 ?? 0} 次`}
            />
          }
        />
      </卡>

      <卡
        标题="语音转写"
        说明="对话输入框的语音输入只把 16k WAV 交给本机 whisper.cpp；安装或转写失败都在这里重试，不上传录音。"
        右={
          <div className="x-设置卡按钮组">
            <button
              type="button"
              className="x-按钮 x-小钮"
              data-主={语音就绪 ? undefined : '是'}
              disabled={Boolean(动作中) || Boolean(语音?.安装中)}
              onClick={() => void 安装语音()}
            >
              {动作中 === '语音安装' ? '安装中…' : 语音就绪 ? '重装' : '安装 / 重试'}
            </button>
            <button type="button" className="x-按钮 x-小钮" disabled={刷新中} onClick={() => void 刷新()}>
              刷新
            </button>
          </div>
        }
      >
        <行
          标题="组件状态"
          说明={语音?.说明 || '检查 whisper-cli 与 ggml 模型是否已就绪'}
          控件={<环境态 态={语音就绪 ? '在线' : '警告'} 文本={语音 ? (语音就绪 ? '已就绪' : '未安装') : '读取中'} />}
        />
        <行
          标题="运行文件"
          说明="安装会从内置资源复制 whisper-cli，不联网下载可执行文件。"
          控件={<span className="x-设置行说明">{语音?.二进制已就绪 ? '已就绪' : '缺失'}</span>}
        />
        <行
          标题="模型"
          说明={语音?.模型路径 || '安装会按当前档位下载 ggml 模型'}
          控件={
            <span className="x-设置行说明">
              {语音?.模型已就绪 ? `${语音.模型档位} · ${文件大小(语音.模型字节)}` : '未就绪'}
            </span>
          }
        />
        {语音?.安装中 ? <行 标题="安装进度" 控件={<span className="x-设置行说明">{语音.进度}%</span>} /> : null}
      </卡>

      <卡
        标题="朗读响应"
        说明="回复完成后用 Windows 本机语音朗读；音色、语速和音量都在本机生效，不上传文本。"
        右={
          <button type="button" className="x-按钮 x-小钮" disabled={!朗读状态?.可用} onClick={() => void 试听朗读()}>
            {朗读中 ? '停止试听' : '试听'}
          </button>
        }
      >
        <行
          标题="系统语音"
          说明={朗读状态?.说明 || '正在检查 Windows 系统语音'}
          控件={<环境态 态={朗读状态?.可用 ? '在线' : '警告'} 文本={朗读状态?.可用 ? `可用 · ${朗读状态.音色.length} 个音色` : '不可用'} />}
        />
        <行
          标题="自动朗读回复"
          说明="开启后每轮回答结束自动朗读正文；代码块、链接和 Markdown 标记会被跳过。"
          控件={
            <开关钮
              开={Boolean(属性.设.开放爪.语音.朗读响应)}
              改={(值) => void 改语音设置({ 朗读响应: 值 })}
            />
          }
        />
        <行
          标题="音色"
          说明="选择 Windows 已安装的系统音色；下拉为空时会回退到系统默认中文音色。"
          控件={
            <select
              className="x-输入小"
              value={属性.设.开放爪.语音.朗读音色}
              onChange={(事件) => void 改语音设置({ 朗读音色: 事件.target.value })}
            >
              <option value="">系统默认</option>
              {(朗读状态?.音色 || []).map((音色) => (
                <option key={音色} value={音色}>{音色}</option>
              ))}
            </select>
          }
        />
        <行
          标题="语速"
          说明="-10 最慢，0 为系统默认，10 最快。"
          控件={
            <input
              className="x-输入小 x-朗读数值"
              type="number"
              min={-10}
              max={10}
              step={1}
              value={属性.设.开放爪.语音.朗读语速}
              onChange={(事件) => void 改语音设置({ 朗读语速: Math.max(-10, Math.min(10, Math.round(Number(事件.target.value) || 0))) })}
            />
          }
        />
        <行
          标题="音量"
          说明="0 到 100；只影响朗读，不改系统音量。"
          控件={
            <input
              className="x-输入小 x-朗读数值"
              type="number"
              min={0}
              max={100}
              step={5}
              value={属性.设.开放爪.语音.朗读音量}
              onChange={(事件) => void 改语音设置({ 朗读音量: Math.max(0, Math.min(100, Math.round(Number(事件.target.value) || 0))) })}
            />
          }
        />
      </卡>

      <卡
        标题="定时与后台"
        说明="前台调度、轻量常驻执行器和任务下次运行都来自本机；这里只管运行环境，新建与编辑任务在定时面板。"
        右={
          <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={() => 设定时开(true)}>
            管理定时任务
          </button>
        }
      >
        <行
          标题="前台调度"
          说明={定时?.调度?.最近错误 || (定时?.调度?.已启动 ? `已扫描 ${定时.调度.扫描次数} 次` : '前台调度尚未启动')}
          控件={<环境态 态={定时?.调度?.已启动 ? '在线' : '离线'} 文本={定时?.调度?.已启动 ? (定时.调度.运行中 ? '正在扫描' : '轮询中') : '未启动'} />}
        />
        <行
          标题="常驻执行器"
          说明={定时?.后台执行器?.说明 || '关闭应用后不会自动运行定时任务'}
          控件={
            <div className="x-设置卡按钮组">
              <环境态 态={常驻运行 ? '在线' : '离线'} 文本={常驻运行 ? '运行中' : '未运行'} />
              <button
                type="button"
                className="x-按钮 x-小钮"
                disabled={Boolean(动作中) || 常驻运行}
                onClick={() => void 启动常驻()}
              >
                {动作中 === '常驻启动' ? '启动中…' : '启动'}
              </button>
              <button
                type="button"
                className="x-按钮 x-小钮"
                disabled={Boolean(动作中) || !常驻运行}
                onClick={() => void 停止常驻()}
              >
                {动作中 === '常驻停止' ? '停止中…' : '停止'}
              </button>
            </div>
          }
        />
        <行
          标题="任务概况"
          说明={
            定时?.任务观测
               ? `${定时.任务观测.启用} / ${定时.任务观测.总数} 条启用 · 到期 ${定时.任务观测.到期} 条`
               : '还没有读取到任务统计'
          }
          控件={
            <span className="x-设置行说明">
              {定时?.任务观测?.最近下次
                ? `${定时.任务观测.最近下次标题} · ${new Date(定时.任务观测.最近下次).toLocaleString('zh-CN')}`
                : '没有待运行任务'}
            </span>
          }
        />
      </卡>

      <卡
        标题="命令沙箱"
        说明="只读本机启动器、运行时目录和最近命令；沙箱策略在安全中心修改。"
        右={
          <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.去页('智能体:安全')}>
            安全策略
          </button>
        }
      >
        <行
          标题="隔离状态"
          说明={沙箱?.操作系统沙箱 ? '命令在操作系统隔离环境中执行' : '当前是直连模式；命令可能访问工作目录之外的路径'}
          控件={<环境态 态={沙箱?.操作系统沙箱 ? '在线' : '警告'} 文本={沙箱?.操作系统沙箱 ? '已开启' : '直连'} />}
        />
        <行
          标题="启动器"
          说明={沙箱?.启动器路径 || '尚未读取到启动器路径'}
          控件={<环境态 态={沙箱?.启动器已就绪 ? '在线' : '警告'} 文本={沙箱?.启动器已就绪 ? '已就绪' : '缺失'} />}
        />
        <行
          标题="最近命令"
          说明={
           沙箱?.最近运行
              ? `${沙箱.最近运行.命令} · 退出码 ${沙箱.最近运行.退出码 ?? '无'} · ${沙箱.最近运行.耗时毫秒} ms`
              : '还没有沙箱命令记录'
          }
          控件={<span className="x-设置行说明">{沙箱?.最近运行?.时间 ? new Date(沙箱.最近运行.时间).toLocaleString('zh-CN') : '—'}</span>}
        />
        {最近操作.slice(0, 3).map((项) => (
          <行
            key={项.id}
            标题={项.命令.length > 60 ? `${项.命令.slice(0, 60)}…` : 项.命令}
            说明={`${项.工作目录 || '未记录目录'} · ${项.耗时毫秒} ms ${项.超时 ? '· 已超时' : ''}`}
            控件={
              <环境态
                态={项.启动失败 || 项.超时 || (项.退出码 !== null && 项.退出码 !== 0) ? '警告' : '在线'}
                文本={项.启动失败 ? '启动失败' : 项.超时 ? '超时' : `退出 ${项.退出码 ?? '—'}`}
              />
            }
          />
        ))}
      </卡>

      <卡 标题="内置浏览器" 说明="浏览器运行在主窗口的独立会话里，不继承桌面权限；从设置打开时会切回主窗口。">
        <行
          标题="打开浏览器"
          说明="适合临时查资料、登录网页；关闭后会话仍留在本机。"
          控件={
            <button
              type="button"
              className="x-按钮 x-小钮"
              data-主="是"
              onClick={() => 属性.去主页面('浏览器')}
            >
              在主窗口打开
            </button>
          }
        />
      </卡>

      {定时开 ? (
        <定时任务面板
          打开={定时开}
          on关闭={() => 设定时开(false)}
          on变更={async () => {
            await 刷新(true)
          }}
          常驻运行中={常驻运行}
        />
      ) : null}
    </div>
  )
}

/* ------------------------------ 设置索引 ------------------------------ */

export const 设置索引: { 名: string; 页: 设置页; 子?: 设置子页; 关键词: string }[] = [
  { 名: '字体大小', 页: '通用', 关键词: '字号 缩放 字体' },
  { 名: '锁屏运行', 页: '通用', 关键词: '锁屏 锁定 后台' },
  { 名: '防止系统休眠', 页: '通用', 关键词: '休眠 睡眠 显示器' },
  { 名: '开机自启', 页: '通用', 关键词: '开机 登录 自启动' },
  { 名: '网络代理', 页: '通用', 关键词: '代理 proxy 网络' },
  { 名: '通知与提示音', 页: '通用', 关键词: '通知 声音 提醒' },
  { 名: '主题外观', 页: '通用', 子: '外观', 关键词: '主题 浅色 深色 跟随系统 皮肤' },
  { 名: '全局快捷键', 页: '快捷键', 关键词: '快捷键 热键 键盘 ctrl' },
  { 名: '对话风格与自定义指令', 页: '个性化', 关键词: '风格 提示词 指令 system prompt' },
  { 名: '思考强度与温度', 页: '个性化', 关键词: '思考 推理 温度 temperature' },
  { 名: '记忆管理与清除', 页: '记忆与进化', 关键词: '记忆 清除 删除 召回' },
  { 名: '自动进化与心跳', 页: '记忆与进化', 关键词: '进化 心跳 复盘' },
  { 名: '智能体步数与预算', 页: '智能体', 关键词: '智能体 agent 步数 token 分钟' },
  { 名: '工具权限与询问级别', 页: '智能体', 关键词: '权限 确认 询问 授权' },
  { 名: 'MCP 主机', 页: '智能体', 关键词: 'mcp 服务器 工具' },
  { 名: '启动阶段与自有网关', 页: '运行环境', 关键词: '启动 网关 gateway 自启 自动重启' },
  { 名: '语音转写与 Whisper', 页: '运行环境', 关键词: '语音 whisper 安装 模型 录音' },
  { 名: '定时与常驻执行器', 页: '运行环境', 关键词: '定时 任务 常驻 后台 执行器 调度' },
  { 名: '命令沙箱状态', 页: '运行环境', 关键词: '沙箱 启动器 最近命令 隔离' },
  { 名: '内置浏览器', 页: '运行环境', 关键词: '浏览器 网页 独立会话' },
  { 名: '模型库与供应商', 页: '模型', 关键词: '模型 api key 供应商 接口 模型列表 /models' },
  { 名: '文生图端点', 页: '模型', 关键词: '文生图 图像 绘图 seedream' },
  { 名: '上下文与折叠', 页: '模型', 关键词: '上下文 token 折叠 缓存' },
  { 名: '数据目录与备份', 页: '数据管理', 关键词: '数据 目录 备份 导出 诊断' },
  { 名: '程序版本与更新', 页: '数据管理', 子: '应用', 关键词: '版本 更新 安装包' },
  { 名: '桌面伙伴', 页: '数据管理', 子: '应用', 关键词: '桌宠 桌面伙伴 悬浮窗' },
  { 名: '沙盒与安全策略', 页: '智能体', 子: '安全', 关键词: '沙盒 安全 剪贴板 网络 隔离' },
  { 名: '自我改造', 页: '智能体', 子: '安全', 关键词: '自我改造 源码 回滚 确认' }
]

/* ------------------------------ 窗口 ------------------------------ */

export function 设置窗口(属性: {
  初始页?: string
  初始模型id?: string
  on关闭?: () => void
  on去主页面?: (页: string) => void
}) {
  const 抽屉引用 = useRef<HTMLDivElement>(null)
  const 前焦点 = useRef<HTMLElement | null>(null)
  const 初始 = 解析设置页(属性.初始页) || { 页: '通用' as 设置页 }
  const [页, 设页] = useState<设置页>(初始.页)
  const [子页们, 设子页们] = useState<Partial<Record<设置页, 设置子页>>>(初始.子 ? { [初始.页]: 初始.子 } : {})
  const [设置值, 设设置值] = useState<应用设置 | null>(null)
  const [设置读取中, 设设置读取中] = useState(true)
  const [设置读取错误, 设设置读取错误] = useState('')
  const [模型概览, 设模型概览] = useState<模型库概览 | null>(null)
  const [模型读取中, 设模型读取中] = useState(true)
  const [模型读取错误, 设模型读取错误] = useState('')
  const [本地概览, 设本地概览] = useState<本地模型概览 | null>(null)
  const [本地读取中, 设本地读取中] = useState(true)
  const [本地读取错误, 设本地读取错误] = useState('')
  const [权限项, 设权限项] = useState<工具权限项[]>([])
  const [权限读取中, 设权限读取中] = useState(true)
  const [权限读取错误, 设权限读取错误] = useState('')
  const [应用信息值, 设应用信息值] = useState<应用信息 | null>(null)
  const [应用读取错误, 设应用读取错误] = useState('')
  const [数据根值, 设数据根值] = useState<数据根信息 | null>(null)
  const [数据根读取错误, 设数据根读取错误] = useState('')
  const [定位模型id, 设定位模型id] = useState(String(属性.初始模型id || ''))
  const [系统深色, 设系统深色] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
  const [提示, 设提示] = useState<{ 类型: '成功' | '错误'; 文本: string } | null>(null)

  const 刷新设置 = async () => {
    if (!设置值) 设设置读取中(true)
    try {
      设设置值(await 桥.设置.读取())
      设设置读取错误('')
    } catch (错误) {
      const 文本 = 错误文本(错误)
      if (设置值) 设提示({ 类型: '错误', 文本 })
      else 设设置读取错误(文本)
    } finally {
      设设置读取中(false)
    }
  }
  const 刷新模型 = async () => {
    if (!模型概览) 设模型读取中(true)
    设模型读取错误('')
    try {
      设模型概览(await 桥.模型库.概览())
    } catch (错误) {
      设模型读取错误(错误文本(错误))
    } finally {
      设模型读取中(false)
    }
  }
  const 刷新本地 = async () => {
    if (!本地概览) 设本地读取中(true)
    设本地读取错误('')
    try {
      设本地概览(await 桥.本地模型.概览())
    } catch (错误) {
      设本地读取错误(错误文本(错误))
    } finally {
      设本地读取中(false)
    }
  }
  const 刷新权限 = async () => {
    if (权限项.length === 0) 设权限读取中(true)
    设权限读取错误('')
    try {
      设权限项(await 桥.工具权限.清单())
    } catch (错误) {
      设权限读取错误(错误文本(错误))
    } finally {
      设权限读取中(false)
    }
  }
  const 刷新应用 = async () => {
    设应用读取错误('')
    try {
      设应用信息值(await 桥.系统.应用信息())
    } catch (错误) {
      设应用读取错误(错误文本(错误))
    }
  }
  const 刷新数据根 = async () => {
    设数据根读取错误('')
    try {
      设数据根值(await 桥.系统.数据根信息())
    } catch (错误) {
      设数据根读取错误(错误文本(错误))
    }
  }

  useEffect(() => {
    void 刷新设置()
    void 刷新模型()
    void 刷新本地()
    void 刷新权限()
    void 刷新应用()
    void 刷新数据根()
    应用字号(当前字号())
  }, [])

  useEffect(() => {
    const 监听 = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!监听) return
    const 变化 = (事件: MediaQueryListEvent) => 设系统深色(事件.matches)
    监听.addEventListener('change', 变化)
    return () => 监听.removeEventListener('change', 变化)
  }, [])

  useEffect(() => {
    if (!设置值) return
    const 实际 = 实际主题(String(设置值.主题), 系统深色)
    document.documentElement.dataset.主题 = 实际
    document.documentElement.dataset.动态主题 = String(设置值.主题) === '动态' ? '是' : '否'
    document.documentElement.style.colorScheme = 实际 === '深色' ? 'dark' : 'light'
    void 桥.系统.设置标题栏主题(实际 === '深色').catch(() => {})
  }, [设置值?.主题, 系统深色])

  useEffect(() => {
    前焦点.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const 关闭 = () => 属性.on关闭?.()
    const 键盘 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') {
        事件.preventDefault()
        事件.stopPropagation()
        关闭()
        return
      }
      if (事件.key !== 'Tab') return
      const 可焦点 = 抽屉引用.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
      if (!可焦点?.length) return
      const 首 = 可焦点[0]
      const 末 = 可焦点[可焦点.length - 1]
      if (事件.shiftKey && document.activeElement === 首) {
        事件.preventDefault()
        末.focus()
      } else if (!事件.shiftKey && document.activeElement === 末) {
        事件.preventDefault()
        首.focus()
      }
    }
    window.addEventListener('keydown', 键盘, true)
    return () => {
      window.removeEventListener('keydown', 键盘, true)
      // 点击遮罩时浏览器会在 click 之后把焦点落回 body，延后一帧再还给触发按钮
      window.requestAnimationFrame(() => {
        if (前焦点.current?.isConnected) 前焦点.current.focus()
      })
    }
  }, [])

  // 透明窗口用 CSS 圆角裁切；最大化时铺满屏幕，需要把圆角收回
  useEffect(() => {
    let 活跃 = true
    const 同步最大化 = () => {
      void 桥.系统.窗口控制.是否最大化()
        .then((最大化) => {
          if (!活跃) return
          document.documentElement.dataset.最大化 = 最大化 ? '是' : '否'
        })
        .catch(() => {})
    }
    同步最大化()
    window.addEventListener('resize', 同步最大化)
    return () => {
      活跃 = false
      window.removeEventListener('resize', 同步最大化)
    }
  }, [])

  useEffect(() => {
    if (!提示) return
    const 定时 = window.setTimeout(() => 设提示(null), 3200)
    return () => window.clearTimeout(定时)
  }, [提示])

  useEffect(() => {
    const 取消定位 = 桥.设置窗口.在定位((选项) => {
      const 目标 = 解析设置页(选项.页)
      if (目标) {
        设页(目标.页)
        const 默认子 = 合并子页[目标.页]?.[0]?.键
        const 目标子 = 目标.子 || 默认子
        if (目标子) 设子页们((旧) => ({ ...旧, [目标.页]: 目标子 }))
      }
      if (选项.模型id) {
        // 同一个模型再次点「前往配置」也要重新打开弹窗：先清空再延迟写回
        设定位模型id('')
        window.setTimeout(() => 设定位模型id(String(选项.模型id || '')), 80)
      }
    })
    const 取消变更 = 桥.设置窗口.在变更(() => {
      void 刷新设置()
      void 刷新模型()
      void 刷新本地()
      void 刷新权限()
      applicationFocus()
    })
    return () => {
      取消定位()
      取消变更()
    }
  }, [])

  const applicationFocus = () => {
    // 跨窗口广播时扩展信息同步刷新；没有焦点变化也要拿最新值
    void 刷新应用()
    void 刷新数据根()
  }

  const 提示信息 = (类型: '成功' | '错误', 文本: string) => 设提示({ 类型, 文本 })

  const 保存 = async (补丁: Partial<应用设置>) => {
    try {
      const 新值 = await 桥.设置.保存(补丁)
      设设置值(新值)
      设提示({ 类型: '成功', 文本: '已保存并立即生效' })
      await 桥.设置窗口.广播变更()
    } catch (错误) {
      设提示({ 类型: '错误', 文本: 错误文本(错误) })
    }
  }

  const 跳页 = (名: string) => {
    const 目标 = 解析设置页(名)
    if (!目标) return
    设页(目标.页)
    const 默认子 = 合并子页[目标.页]?.[0]?.键
    const 目标子 = 目标.子 || 默认子
    if (目标子) 设子页们((旧) => ({ ...旧, [目标.页]: 目标子 }))
  }

  const 当前子 = () => {
    const 签们 = 合并子页[页]
    const 记录 = 子页们[页]
    return 签们?.some((项) => 项.键 === 记录) ? 记录 : 签们?.[0]?.键
  }

  const 设当前子 = (子: 设置子页) => {
    设子页们((旧) => ({ ...旧, [页]: 子 }))
  }

  const 带子签 = (内容: ReactNode) => {
    const 签们 = 合并子页[页]
    if (!签们) return 内容
    const 当前 = 当前子()
    return (
      <div className="x-设置合并页">
        <nav className="x-设置子签">
          {签们.map((项) => (
            <button
              key={项.键}
              type="button"
              data-选={当前 === 项.键 ? '是' : '否'}
              onClick={() => 设当前子(项.键)}
            >
              {项.名}
            </button>
          ))}
        </nav>
        <div className="x-设置合并体">{内容}</div>
      </div>
    )
  }

  const 渲染页 = () => {
    if (!设置值) {
      if (设置读取中) return <载入占位 标题="正在读取设置…" 说明="正在读取本机配置，请稍候。" />
      if (设置读取错误) {
        return <加载失败 标题="设置读取失败" 详情={设置读取错误} 重试={() => void 刷新设置()} 重试中={设置读取中} />
      }
      return <载入占位 标题="正在读取设置…" 说明="正在读取本机配置，请稍候。" />
    }
    const 公共 = {
      设: 设置值,
      保存,
      提示: 提示信息,
      去页: 跳页,
      去主页面: 属性.on去主页面 || ((目标: string) => void 桥.设置窗口.去主页面(目标))
    }
    switch (页) {
      case '通用': {
        const 子 = 当前子()
        return 带子签(
          子 === '外观' ? <外观页 {...公共} 系统深色={系统深色} /> :
          子 === '快捷键' ? <快捷键页 {...公共} /> :
          <通用页 {...公共} />
        )
      }
      case '快捷键':
        return <快捷键页 {...公共} />
      case '个性化':
        return <个性化页 {...公共} />
      case '记忆与进化':
        return <记忆页 {...公共} />
      case '智能体': {
        const 子 = 当前子()
        return 带子签(
          子 === '安全' ? <安全页 {...公共} 权限项={权限项} 权限读取中={权限读取中} 权限读取错误={权限读取错误} 刷新权限={刷新权限} /> :
          子 === '个性化' ? <个性化页 {...公共} /> :
          子 === '记忆与进化' ? <记忆页 {...公共} /> :
          <智能体页 {...公共} />
        )
      }
      case '运行环境':
        return <运行环境页 {...公共} />
      case '模型':
        return <模型页 {...公共} 概览={模型概览} 模型读取中={模型读取中} 模型读取错误={模型读取错误} 本地={本地概览} 本地读取中={本地读取中} 本地读取错误={本地读取错误} 刷新模型={刷新模型} 刷新本地={刷新本地} 初始模型id={定位模型id} />
      case '数据管理':
        return 带子签(
          当前子() === '应用'
            ? <应用页 {...公共} 应用={应用信息值} 应用读取错误={应用读取错误} 刷新应用={刷新应用} />
            : <数据页 {...公共} 应用={应用信息值} 数据根={数据根值} 数据根读取错误={数据根读取错误} 刷新数据={async () => { await 刷新数据根(); await 刷新应用() }} />
        )
    }
  }

  return (
    <div
      className="x-设置抽屉遮罩"
      role="presentation"
      onMouseDown={(事件) => {
        if (事件.target === 事件.currentTarget) 属性.on关闭?.()
      }}
    >
      <section className="x-设置抽屉" role="dialog" aria-modal="true" aria-label="设置" ref={抽屉引用}>
        <div className="x-设置窗">
          <header className="x-设置窗头">
            <div className="x-设置窗牌">
              <span className="x-设置窗标">神识</span>
              <span className="x-设置窗题">设置</span>
            </div>
            <div className="x-设置窗钮组">
              <button type="button" className="x-窗口钮" aria-label="关闭设置" onClick={() => 属性.on关闭?.()}>✕</button>
            </div>
          </header>

      <div className="x-设置窗体">
        <aside className="x-设置侧">
          {组顺序.map((组) => (
            <div key={组} className="x-设置组">
              <span className="x-设置组名">{组}</span>
              {导航项们.filter((项) => 项.组 === 组).map((项) => (
                <button
                  key={项.id}
                  type="button"
                  className="x-设置导航项"
                  data-选={页 === 项.id ? '是' : '否'}
                  onClick={() => 跳页(项.id)}
                >
                  <span className="x-设置导航点" />
                  <span className="x-设置导航文案">
                    <b>{项.id}</b>
                    <small>{项.说明}</small>
                  </span>
                </button>
              ))}
            </div>
          ))}
        </aside>

        <main className="x-设置主">
          <div className="x-设置主滚动">{渲染页()}</div>
        </main>
      </div>

      {提示 ? (
        <div className="x-设置提示条" data-类型={提示.类型}>
          {提示.文本}
        </div>
      ) : null}
        </div>
      </section>
    </div>
  )
}

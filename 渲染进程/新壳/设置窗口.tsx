/**
 * 独立设置窗口。
 *
 * 与主窗口共用同一个渲染进程入口，通过 ?设置=1 区分；主进程保证单实例，
 * 再次点「设置」只聚焦已开窗口。左侧三组导航 + 右侧内容区，所有修改即时保存并广播。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import type {
  应用设置,
  工具权限项,
  模型库概览,
  模型库条目,
  本地模型概览,
  应用信息,
  数据根信息,
  知识文档摘要,
  知识集合摘要,
  知识片段,
  记忆召回解释,
  技能信息,
  技能市场条目,
  外部市场配置,
  专家个性信息,
  专家团信息,
  专家团写入,
  专家团运行记录,
  专家团导出格式,
  专家工具项,
  记忆条目,
  启动状态,
  自有网关状态,
  语音转写状态,
  定时概览,
  沙箱可观测
} from '../../共享/类型'
import { 模型配置弹窗, 是本机模型地址 } from './模型配置'
import type { MCP连接日志项 } from '../../共享/推理'
import { 定时任务面板 } from './定时任务面板'
import { 液态光景, 启用液态光景 } from './液态玻璃'

type 设置页 =
  | '通用'
  | '外观'
  | '快捷键'
  | '个性化'
  | '记忆与进化'
  | '智能体'
  | '能力中心'
  | '运行环境'
  | '模型'
  | '数据管理'
  | '应用管理'
  | '安全中心'

interface 导航项 {
  id: 设置页
  组: '设置' | '功能' | '数据与安全'
  说明: string
  关键词: string[]
}

const 导航项们: 导航项[] = [
  { id: '通用', 组: '设置', 说明: '语言、通知、启动、节能与网络', 关键词: ['语言', '字体', '锁屏', '休眠', '开机', '自启', '代理', '网络', '通知'] },
  { id: '外观', 组: '设置', 说明: '浅色、深色或跟随系统', 关键词: ['主题', '深色', '浅色', '皮肤', '外观'] },
  { id: '快捷键', 组: '设置', 说明: '查看与配置键盘快捷键', 关键词: ['热键', '快捷键', '键盘', 'Ctrl'] },
  { id: '个性化', 组: '功能', 说明: 'AI 对话风格与交互偏好', 关键词: ['风格', '提示词', '思考', '工具调用', '温度'] },
  { id: '记忆与进化', 组: '功能', 说明: '记忆管理与自动进化', 关键词: ['记忆', '清除', '进化', '心跳', '成长'] },
  { id: '智能体', 组: '功能', 说明: 'Agent 运行、权限与 MCP', 关键词: ['智能体', 'Agent', '步数', '预算', 'MCP', '沙盒'] },
  { id: '能力中心', 组: '功能', 说明: '文生图、专家与技能市场', 关键词: ['文生图', '图像', '专家', '个性', '技能市场', 'ClawHub', 'MCP'] },
  { id: '运行环境', 组: '功能', 说明: '启动、网关、语音、定时与沙箱', 关键词: ['运行环境', '启动', '网关', 'Whisper', '语音', '定时', '沙箱', '浏览器', '常驻', '后台'] },
  { id: '模型', 组: '功能', 说明: '内置模型与自定义模型', 关键词: ['模型', '接口', 'API', '供应商', '上下文', '本地'] },
  { id: '数据管理', 组: '数据与安全', 说明: '数据目录、备份与知识库', 关键词: ['数据', '备份', '导出', '知识库', '索引', '目录'] },
  { id: '应用管理', 组: '数据与安全', 说明: '版本、更新与第三方能力', 关键词: ['应用', '版本', '更新', '技能', '插件', '第三方'] },
  { id: '安全中心', 组: '数据与安全', 说明: '权限与安全策略', 关键词: ['安全', '权限', '工具', '授权', '沙盒', '自我改造'] }
]

const 组顺序: 导航项['组'][] = ['设置', '功能', '数据与安全']

function 错误文本(错误: unknown): string {
  const 原文 = 错误 instanceof Error ? 错误.message : String(错误 ?? '')
  if (!原文) return '操作失败，请稍后重试'
  if (/ECONNREFUSED/i.test(原文)) return '连接被拒绝：请确认服务已启动、端口正确'
  if (/ENOTFOUND|EAI_AGAIN/i.test(原文)) return '域名解析失败：请检查网络或代理设置'
  if (/401|Unauthorized/i.test(原文)) return '鉴权失败：请检查 API Key 是否有效'
  if (/403|Forbidden/i.test(原文)) return '没有访问权限：请检查账号或模型权限'
  if (/404|Not Found/i.test(原文)) return '接口不存在：请检查接口地址与模型路径'
  if (/4100/i.test(原文)) return '模型请求被拒绝：模型可能未开通，或 Key 与接口不匹配'
  if (/timeout|超时/i.test(原文)) return '请求超时：请检查网络或稍后重试'
  return 原文
}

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

function 页面头(属性: { 标题: string; 副题: string }) {
  return (
    <div className="x-设置页头">
      <h1>{属性.标题}</h1>
      <p>{属性.副题}</p>
    </div>
  )
}

interface 页面属性 {
  设: 应用设置
  保存: (补丁: Partial<应用设置>) => Promise<void>
  提示: (类型: '成功' | '错误', 文本: string) => void
  去页: (页: 设置页) => void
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
      <页面头 标题="通用" 副题="语言、字号、锁屏运行、开机自启、网络代理与通知。" />
      <卡 标题="基础" 说明="这些设置即时生效，不需要重启神识。">
        <行
          标题="界面语言"
          说明="英语语言包不随安装包内置；选择 English 后需要先下载语言包。"
          控件={
            <div className="x-行组">
              <选择框
                值={String(设.界面语言 || '简体中文')}
                选项={[
                  { 值: '简体中文', 名: '简体中文' },
                  { 值: 'English', 名: 'English（需下载）' }
                ]}
                改={(值) => void 属性.保存({ 界面语言: 值 as 应用设置['界面语言'] })}
              />
              <button
                type="button"
                className="x-按钮 x-小钮"
                onClick={() => 属性.提示('错误', '英语语言包下载源尚未配置；当前版本不会把语言包内置进安装包。')}
              >
                下载语言包
              </button>
            </div>
          }
        />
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
  const 主题 = 属性.设.主题
  const 实际 = 实际主题(主题, 属性.系统深色)
  const [动效, 设动效] = useState<动效偏好>(当前动效偏好())
  const 动效说明: Record<动效偏好, string> = {
    跟随系统: '遵循 Windows 的减少动态设置；系统限制动效时只保留缓慢色彩呼吸。',
    始终开启: '启用完整光雾流动、鼠标视差与滚动空间动效；低配设备仍会自动降级。',
    省电: '停止环境光动画，只保留静态玻璃层次，适合集显与远程桌面。'
  }
  const 选项: { 值: '浅色' | '深色' | '跟随系统' | '动态'; 名: string; 说明: string }[] = [
    { 值: '浅色', 名: '浅色', 说明: '暖白底与墨绿强调色，白天阅读舒适。' },
    { 值: '深色', 名: '深色', 说明: '深灰底与低亮度线条，夜间不刺眼。' },
    { 值: '动态', 名: '动态', 说明: '液态玻璃随指针与滚动缓慢流动，明暗跟随系统。' },
    { 值: '跟随系统', 名: '跟随系统', 说明: '随 Windows 明暗模式自动切换，保持静态玻璃。' }
  ]
  const 动效开 = 动效 !== '省电'
  return (
    <>
      <页面头 标题="外观" 副题="切换软件主题，修改后立即应用到主窗口和设置窗口。" />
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
            <span className={`x-主题预览 x-主题预览-${项.值 === '浅色' || 项.值 === '深色' ? 项.值 : 实际}`} data-动态={项.值 === '动态' ? '是' : '否'}>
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
      <卡 标题="动态效果" 说明="独立于主题开关；关闭后保留玻璃层次，但停止环境光、视差与滚动动效。">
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
  const 快捷键们 = [
    { 名称: '呼出 / 隐藏主窗口', 键: 'Ctrl + Alt + Space', 说明: '系统级热键，主窗口隐藏时也能唤出。' },
    { 名称: '语音输入', 键: 'Ctrl + Alt + Shift + V', 说明: '呼出主窗口并进入语音输入。' },
    { 名称: '打开设置', 键: 'Ctrl + Alt + ;', 说明: '直接打开这个独立设置窗口。' },
    { 名称: '发送消息', 键: 'Enter', 说明: '对话输入框内发送当前消息。' },
    { 名称: '输入换行', 键: 'Shift + Enter', 说明: '在对话输入框内换行，不发送。' }
  ]
  return (
    <>
      <页面头 标题="快捷键" 副题="查看系统级与对话内快捷键；系统热键可在这里统一开关。" />
      <卡 标题="全局热键" 说明="关闭后 Ctrl+Alt+Space、Ctrl+Alt+Shift+V 与 Ctrl+Alt+; 都不再响应。">
        <行
          标题="启用全局热键"
          说明="由主进程注册，关闭后立即注销，不影响窗口内快捷键。"
          控件={
            <开关钮
              开={Boolean(常.全局热键)}
              改={(值) => void 属性.保存({ 开放爪: { ...属性.设.开放爪, 常规: { ...常, 全局热键: 值 } } })}
            />
          }
        />
      </卡>
      <卡 标题="快捷键一览" 说明="系统级热键固定注册；对话内快捷键随输入框焦点生效。">
        {快捷键们.map((项) => (
          <div key={项.名称} className="x-快捷键行">
            <div>
              <span className="x-设置行标题">{项.名称}</span>
              <span className="x-设置行说明">{项.说明}</span>
            </div>
            <kbd className="x-键帽">{项.键}</kbd>
          </div>
        ))}
      </卡>
      <div className="x-设置注释">自定义改键暂未开放；当前只支持系统热键总开关，避免与全局软件冲突。</div>
    </>
  )
}

/* ------------------------------ 个性化 ------------------------------ */

function 个性化页(属性: 页面属性) {
  const 设 = 属性.设
  const 常 = 设.开放爪.常规
  const 改常规 = (补丁: Partial<typeof 常>) =>
    属性.保存({ 开放爪: { ...设.开放爪, 常规: { ...常, ...补丁 } } })
  return (
    <>
      <页面头 标题="个性化" 副题="配置 AI 的对话风格、思考方式与交互细节。" />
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
  const [记忆, 设记忆] = useState<记忆条目[]>([])
  const [载入中, 设载入中] = useState(true)
  const [清除中, 设清除中] = useState(false)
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

  const 刷新 = async () => {
    设载入中(true)
    try {
      设记忆(await 桥.记忆.列表())
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    } finally {
      设载入中(false)
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  return (
    <>
      <页面头 标题="记忆与进化" 副题="查看、删除长期记忆，并配置心跳复盘与自动进化。" />
      <卡 标题="长期记忆" 说明="每次对话会自动召回相关记忆；删除后无法恢复。" 右={
        <div className="x-设置卡按钮组">
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新()}>
            刷新
          </button>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 桥.设置窗口.去主页面('成长')}>
            打开成长中心
          </button>
        </div>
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
        <div className="x-设置块">
          <div className="x-设置块头">
            <span className="x-设置块标题">已保存的记忆</span>
            <span className="x-小字">{载入中 ? '读取中…' : `${记忆.length} 条`}</span>
          </div>
          {记忆.length === 0 && !载入中 ? (
            <div className="x-设置空">还没有长期记忆。开启自动记忆后，稳定偏好会出现在这里。</div>
          ) : (
            <div className="x-记忆列表">
              {记忆.slice(0, 12).map((项) => (
                <div key={项.id} className="x-记忆行">
                  <div>
                    <span className="x-记忆内容">{项.content}</span>
                    <span className="x-记忆元">
                      {项.category || '未分类'} · {new Date(项.updatedAt || 项.createdAt || 0).toLocaleString('zh-CN')}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="x-小钮"
                    disabled={清除中}
                    onClick={async () => {
                      设清除中(true)
                      try {
                        await 桥.记忆.删除(项.id)
                        设记忆((旧) => 旧.filter((条) => 条.id !== 项.id))
                        属性.提示('成功', '已删除该条记忆')
                      } catch (错误) {
                        属性.提示('错误', 错误文本(错误))
                      } finally {
                        设清除中(false)
                      }
                    }}
                  >
                    删除
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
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
      <页面头 标题="智能体" 副题="控制 Agent 的运行步数、预算、权限与 MCP 工具主机。" />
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
          <div className="x-设置行说明">每个服务器可单独启停；stdio 填启动命令与参数，http 填服务地址。stdio 以受限令牌运行（不进入 AppContainer），保存后会立即重载并显示连接结果。</div>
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

/* ------------------------------ 能力中心 ------------------------------ */

function 能力页(属性: 页面属性) {
  const 设 = 属性.设
  const [专家们, 设专家们] = useState<专家个性信息[]>([])
  const [团队们, 设团队们] = useState<专家团信息[]>([])
  const [团队编辑, 设团队编辑] = useState<专家团写入 | null>(null)
  const [团队记录, 设团队记录] = useState<专家团运行记录[]>([])
  const [专家工具, 设专家工具] = useState<专家工具项[]>([])
  const [记录团队, 设记录团队] = useState('')
  const [导出中, 设导出中] = useState(false)
  const [导出路径, 设导出路径] = useState('')
  const [记录状态, 设记录状态] = useState<'全部' | '完成' | '部分失败' | '失败' | '中止'>('全部')
  const [记录搜索, 设记录搜索] = useState('')
  const [导出格式, 设导出格式] = useState<专家团导出格式>('md')
  const [导出隐藏请求, 设导出隐藏请求] = useState(false)
  const 记录请求号 = useRef(0)
  const 记录团队引用 = useRef('')
  const [市场们, 设市场们] = useState<外部市场配置[]>([])
  const [条目们, 设条目们] = useState<技能市场条目[]>([])
  const [关键词, 设关键词] = useState('')
  const [搜索中, 设搜索中] = useState(false)
  const [载入中, 设载入中] = useState(true)

  const 显示团队记录 = useMemo(() => {
    const 词 = 记录搜索.trim().toLowerCase()
    return 团队记录.filter((项) => {
      if (记录状态 !== '全部' && 项.状态 !== 记录状态) return false
      if (!词) return true
      const 文本 = [
        项.状态,
        项.编排,
        项.会话id,
        项.说明,
        项.请求 || '',
        ...项.参与者.flatMap((人) => [人.名称, 人.角色, 人.摘要, 人.错误 || ''])
      ]
        .join('\n')
        .toLowerCase()
      return 文本.includes(词)
    })
  }, [团队记录, 记录状态, 记录搜索])

  const 刷新专家 = async () => {
    try {
      设专家们(await 桥.专家个性.列表())
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    }
  }

  const 刷新团队 = async () => {
    try {
      设团队们(await 桥.专家团.列表())
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    }
  }

  const 载入团队记录 = async (团队id: string, 提示错误 = true) => {
    const 请求号 = ++记录请求号.current
    try {
      const 记录 = await 桥.专家团.运行记录(团队id)
      if (请求号 !== 记录请求号.current || 记录团队引用.current !== 团队id) return
      设团队记录(记录)
      设导出路径('')
    } catch (错误) {
      if (提示错误 && 请求号 === 记录请求号.current && 记录团队引用.current === 团队id) {
        属性.提示('错误', 错误文本(错误))
      }
    }
  }

  const 打开团队记录 = async (团队id: string) => {
    设团队编辑(null)
    设导出路径('')
    记录团队引用.current = 团队id
    设记录团队(团队id)
    await 载入团队记录(团队id)
  }

  const 关闭团队记录 = () => {
    记录请求号.current += 1
    记录团队引用.current = ''
    设记录团队('')
    设团队记录([])
    设导出路径('')
  }

  const 清空团队记录 = async (团队id: string) => {
    if (!window.confirm('清空这个专家团的所有运行记录？')) return
    const 请求号 = ++记录请求号.current
    try {
      const 剩余 = await 桥.专家团.清空运行记录(团队id)
      if (请求号 === 记录请求号.current && 记录团队引用.current === 团队id) {
        设团队记录(剩余)
        设导出路径('')
      }
      属性.提示('成功', '该团运行记录已清空')
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    }
  }

  const 导出团队记录 = async (团队id: string, 格式: 专家团导出格式, 记录ids: string[], 隐藏请求: boolean) => {
    if (导出中 || 记录ids.length === 0) return
    设导出中(true)
    try {
      const 结果 = await 桥.专家团.导出运行记录(团队id, { 格式, 记录ids, 隐藏请求 })
      if (!结果.ok) throw new Error(结果.message)
      if (记录团队引用.current === 团队id) 设导出路径(结果.路径 || '')
      属性.提示('成功', 结果.message)
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    } finally {
      设导出中(false)
    }
  }

  useEffect(() => {
    const 取消 = 桥.事件.专家团记录((事件) => {
      const 当前 = 记录团队引用.current
      if (!当前 || 事件.团队id !== 当前) return
      void 载入团队记录(当前, false)
    })
    return 取消
  }, [])

  useEffect(() => {
    void (async () => {
      try {
        const [专家列表, 团队列表, 市场列表, 记录列表, 工具列表] = await Promise.all([
          桥.专家个性.列表(),
          桥.专家团.列表(),
          桥.市场.列表(),
          桥.专家团.运行记录(),
          桥.专家团.工具清单()
        ])
        设专家们(专家列表)
        设团队们(团队列表)
        设市场们(市场列表)
        设团队记录(记录列表)
        设专家工具(工具列表)
      } catch (错误) {
        属性.提示('错误', 错误文本(错误))
      } finally {
        设载入中(false)
      }
    })()
  }, [])

  const 技能市场 = 市场们.find((项) => 项.内容类型 === '技能')

  const 搜索技能 = async () => {
    if (!技能市场) {
      属性.提示('错误', '没有可用的技能市场；请先在「应用管理」里添加 ClawHub 或标准 JSON 市场。')
      return
    }
    设搜索中(true)
    try {
      const 结果 = await 桥.市场.技能搜索(技能市场.id, 关键词.trim())
      设条目们(结果.条目)
      if (结果.说明) 属性.提示('成功', 结果.说明)
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    } finally {
      设搜索中(false)
    }
  }

  const 专家候选 = 专家们.filter((项) => 项.类型 === '专家')
  const 团队里的专家 = (id: string) => 专家们.find((项) => 项.id === id)
  const 团队工具候选 = (编辑: 专家团写入): string[] =>
    [编辑.团长id || '', ...(编辑.成员ids ?? []), ...(编辑.替补ids ?? [])].filter(
      (id, 位置, 全部) => Boolean(id) && 全部.indexOf(id) === 位置
    )
  const 团队工具分配 = (编辑: 专家团写入): Record<string, string[]> | undefined => {
    const 分配 = 编辑.工具分配
    return 分配 && Object.keys(分配).length > 0 ? 分配 : undefined
  }
  const 团队工具白名单 = (编辑: 专家团写入, id: string): string[] => {
    const 分配 = 团队工具分配(编辑)
    if (分配) return (分配[id] ?? []).filter((名称) => 工具总名.includes(名称))
    if (编辑.工具成员ids !== undefined && !编辑.工具成员ids.includes(id)) return []
    if (编辑.允许工具ids === undefined) return [...工具总名]
    return 编辑.允许工具ids.filter((名称) => 工具总名.includes(名称))
  }
  const 填充工具分配 = (编辑: 专家团写入, 覆盖: Record<string, string[]> = {}): Record<string, string[]> => {
    const 现有 = 团队工具分配(编辑)
    const 基础 =
      现有 ??
      Object.fromEntries(团队工具候选(编辑).map((id) => [id, 团队工具白名单(编辑, id)]))
    return { ...基础, ...覆盖 }
  }
  const 设成员工具 = (id: string, 名称: string) => {
    设团队编辑((旧) => {
      if (!旧) return 旧
      const 分配 = 填充工具分配(旧)
      const 已选 = 分配[id] ?? []
      const 新名单 = 已选.includes(名称) ? 已选.filter((项) => 项 !== 名称) : [...已选, 名称]
      return { ...旧, 工具分配: { ...分配, [id]: 新名单 }, 工具成员ids: [], 允许工具ids: [] }
    })
  }
  const 设单人工具 = (id: string, 全选: boolean) => {
    设团队编辑((旧) => {
      if (!旧) return 旧
      return {
        ...旧,
        工具分配: 填充工具分配(旧, { [id]: 全选 ? [...工具总名] : [] }),
        工具成员ids: [],
        允许工具ids: []
      }
    })
  }
  const 设全员工具 = (全选: boolean) => {
    设团队编辑((旧) => {
      if (!旧) return 旧
      const 分配 = Object.fromEntries(团队工具候选(旧).map((id) => [id, 全选 ? [...工具总名] : []]))
      return { ...旧, 工具分配: 分配, 工具成员ids: [], 允许工具ids: [] }
    })
  }
  const 设单人Token = (id: string, 原值: string) => {
    const 数 = Math.max(0, Math.min(2000000, Math.round(Number(原值) || 0)))
    设团队编辑((旧) => {
      if (!旧) return 旧
      const 映射 = { ...(旧.成员Token预算 ?? {}) }
      if (数 > 0) 映射[id] = 数
      else delete 映射[id]
      return { ...旧, 成员Token预算: Object.keys(映射).length > 0 ? 映射 : undefined }
    })
  }
  const 成员Token数 = (编辑: 专家团写入): number =>
    Object.values(编辑.成员Token预算 ?? {}).filter((值) => Number(值) > 0).length
  const 专家名单 = (ids?: string[]): string =>
    ids === undefined ? '全部' : ids.length === 0 ? '未指定' : ids.map((id) => 团队里的专家(id)?.名称 || id).join('、')
  const 工具总名 = 专家工具.map((项) => 项.名称)
  const 工具标签 = (名称: string): string => 专家工具.find((项) => 项.名称 === 名称)?.标签 || 名称
  const 工具短名: Record<string, string> = {
    read_file: '读文件',
    list_directory: '列目录',
    search_files: '搜文件',
    coding_list: '编码列',
    coding_read: '编码读',
    coding_search: '编码搜',
    coding_git: 'Git',
    web_search: '联网',
    fetch_url: '抓网页',
    list_skills: '列技能',
    use_skill: '用技能',
    search_memory: '查记忆'
  }
  const 工具短标签 = (名称: string): string => 工具短名[名称] || 工具标签(名称).slice(0, 4)
  const 团队角色 = (编辑: 专家团写入, id: string): string =>
    id === 编辑.团长id ? '团长' : (编辑.替补ids ?? []).includes(id) ? '替补' : '成员'
  const 工具摘要 = (
    项: {
      允许只读工具?: boolean
      允许工具ids?: string[]
      工具成员ids?: string[]
      工具分配?: Record<string, string[]>
    },
    带名字 = false
  ): string => {
    if (!项.允许只读工具) return '不调用'
    if (项.工具分配) {
      const 有工具 = Object.entries(项.工具分配).filter(([, 名单]) => 名单.length > 0)
      if (!带名字) return `逐成员 ${有工具.length} 位有工具`
      if (有工具.length === 0) return '逐成员 全部无工具'
      return `逐成员 ${有工具.map(([id, 名单]) => `${团队里的专家(id)?.名称 || id} ${名单.length === 1 ? 工具标签(名单[0]) : `${名单.length}项`}`).join('、')}`
    }
    const 数量 = 项.允许工具ids === undefined ? 工具总名.length : 项.允许工具ids.length
    return `只读 ${数量} 项（${专家名单(项.工具成员ids)}）`
  }
  const 团队工具统计 = (编辑: 专家团写入): { 人数: number; 项数: number; 候选: number } => {
    const 候选 = 团队工具候选(编辑)
    let 人数 = 0
    let 项数 = 0
    for (const id of 候选) {
      const 名单 = 团队工具白名单(编辑, id)
      if (名单.length > 0) 人数 += 1
      项数 += 名单.length
    }
    return { 人数, 项数, 候选: 候选.length }
  }
  const Token文本 = (值?: number): string => {
    const 数 = Math.max(0, Math.round(Number(值) || 0))
    return 数 > 0 ? 数.toLocaleString('zh-CN') : '不限制'
  }
  const Token用量文本 = (值?: number, 估算?: boolean): string => {
    const 数 = Math.max(0, Math.round(Number(值) || 0))
    return `${估算 ? '约 ' : ''}${数.toLocaleString('zh-CN')}`
  }
  const 耗时文本 = (耗时ms: number): string => {
    const 毫秒 = Math.max(0, Math.round(Number(耗时ms) || 0))
    if (毫秒 <= 0) return '0ms'
    if (毫秒 < 1000) return `${毫秒}ms`
    const 秒 = 毫秒 / 1000
    return 秒 < 10 ? `${秒.toFixed(1)}s` : `${Math.round(秒)}s`
  }

  const 新建团队 = () => {
    设团队编辑({ 名称: '', 描述: '', 团长id: '', 成员ids: [], 替补ids: [], 成员超时秒: 45, 团队预算秒: 180, 团队Token预算: 120000, 成员Token预算: undefined, 允许只读工具: false, 允许工具ids: undefined, 工具分配: undefined, 编排: '并行', 启用: true })
  }

  const 编辑团队 = (项: 专家团信息) => {
    设团队编辑({
      id: 项.id,
      名称: 项.名称,
      描述: 项.描述,
      团长id: 项.团长id,
      成员ids: [...项.成员ids],
      替补ids: [...(项.替补ids ?? [])],
      成员超时秒: 项.成员超时秒 ?? 45,
      团队预算秒: 项.团队预算秒 ?? 180,
      团队Token预算: 项.团队Token预算 ?? 0,
      成员Token预算: 项.成员Token预算
        ? Object.fromEntries(Object.entries(项.成员Token预算).map(([id, 值]) => [id, Number(值) || 0]))
        : undefined,
      允许只读工具: Boolean(项.允许只读工具),
      工具成员ids: 项.工具成员ids === undefined ? undefined : [...项.工具成员ids],
      允许工具ids: 项.允许工具ids === undefined ? undefined : [...项.允许工具ids],
      工具分配: 项.工具分配
        ? Object.fromEntries(Object.entries(项.工具分配).map(([id, 名单]) => [id, [...名单]]))
        : undefined,
      编排: 项.编排,
      启用: 项.启用
    })
  }

  const 保存团队 = async () => {
    if (!团队编辑) return
    try {
      await 桥.专家团.保存(
        团队编辑.工具分配 ? { ...团队编辑, 工具成员ids: [], 允许工具ids: [] } : 团队编辑
      )
      设团队编辑(null)
      await 刷新团队()
      属性.提示('成功', '专家团已保存；在对话输入区选择后，本轮会先跑成员意见再汇总')
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    }
  }

  const 删除团队 = async (项: 专家团信息) => {
    if (!window.confirm(`删除专家团「${项.名称}」？成员和团长配置会一起删除。`)) return
    try {
      const 剩余 = await 桥.专家团.删除(项.id)
      设团队们(剩余)
      if (记录团队 === 项.id) {
        关闭团队记录()
      }
      属性.提示('成功', `已删除「${项.名称}」`)
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    }
  }

  const 切换成员 = (id: string) => {
    设团队编辑((旧) => {
      if (!旧) return 旧
      const 现有 = 旧.成员ids ?? []
      const 下一个 = 现有.includes(id) ? 现有.filter((值) => 值 !== id) : [...现有, id].slice(0, 8)
      return { ...旧, 成员ids: 下一个, 替补ids: (旧.替补ids ?? []).filter((值) => 值 !== id) }
    })
  }

  const 切换替补 = (id: string) => {
    设团队编辑((旧) => {
      if (!旧) return 旧
      const 现有 = 旧.替补ids ?? []
      const 下一个 = 现有.includes(id) ? 现有.filter((值) => 值 !== id) : [...现有, id].slice(0, 6)
      return { ...旧, 替补ids: 下一个 }
    })
  }

  return (
    <>
      <页面头 标题="能力中心" 副题="文生图、专家个性、专家团（含运行记录与替补）与外部技能市场；所有下载都先停用，确认后再启用。" />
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
      <卡 标题="专家与个性" 说明="启用后会写入系统提示，作为补充视角或表达风格。" 右={
        <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新专家()}>刷新</button>
      }>
        {载入中 ? <div className="x-设置空">正在读取专家库…</div> : 专家们.length === 0 ? (
          <div className="x-设置空">还没有专家或个性。可以从「应用管理」导入 JSON，或稍后在专家中心添加。</div>
        ) : (
          <div className="x-知识列表">
            {专家们.map((项) => (
              <div key={项.id} className="x-能力行">
                <div className="x-能力文">
                  <span className="x-设置行标题">{项.名称} <span className="x-小字">· {项.类型}</span></span>
                  <span className="x-设置行说明">{项.描述 || 项.标签 || '未填写描述'}</span>
                </div>
                <开关钮
                  开={Boolean(项.启用)}
                  改={(值) => {
                    void 桥.专家个性.启用(项.id, 值)
                      .then(() => void 刷新专家())
                      .catch((错误) => 属性.提示('错误', 错误文本(错误)))
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </卡>
      <卡 标题="专家团" 说明="团长带成员：串行逐位审，或并行独立看；可设总时长与 Token 预算，到线即停；还可指定哪些专家能用哪些只读工具，其余只给意见。" 右={
        <div className="x-行组">
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新团队()}>刷新</button>
          <button type="button" className="x-按钮 x-小钮" onClick={新建团队}>新建专家团</button>
        </div>
      }>
        {记录团队 ? (
          <div className="x-团队记录">
            <div className="x-团队记录头">
              <div>
                <span className="x-设置行标题">{团队们.find((项) => 项.id === 记录团队)?.名称 || 记录团队} · 运行记录</span>
                <span className="x-团队记录数">最近 {团队记录.length} 次</span>
                <span className="x-团队记录实时">自动刷新</span>
              </div>
              <div className="x-行组">
                <label className="x-团队记录脱敏" title="导出时隐藏请求、说明、成员摘要与错误原文，只保留原文长度">
                  <input
                    type="checkbox"
                    checked={导出隐藏请求}
                    onChange={(事件) => 设导出隐藏请求(事件.target.checked)}
                  />
                  <span>导出脱敏</span>
                </label>
                <select
                  className="x-输入小 x-团队记录格式"
                  value={导出格式}
                  title="导出格式"
                  onChange={(事件) => 设导出格式(事件.target.value as 专家团导出格式)}
                >
                  <option value="md">Markdown</option>
                  <option value="csv">CSV（Excel）</option>
                  <option value="json">JSON（完整记录）</option>
                </select>
                <button
                  type="button"
                  className="x-按钮 x-小钮"
                  disabled={导出中 || 显示团队记录.length === 0}
                  onClick={() =>
                    void 导出团队记录(记录团队, 导出格式, 显示团队记录.map((项) => 项.id), 导出隐藏请求)
                  }
                >
                  {导出中 ? '导出中…' : 记录状态 !== '全部' || 记录搜索.trim() ? '导出筛选' : '导出'}
                </button>
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 清空团队记录(记录团队)}>清空</button>
                <button type="button" className="x-按钮 x-小钮" onClick={关闭团队记录}>关闭</button>
              </div>
            </div>
            {导出路径 ? (
              <div className="x-团队记录导出">
                <span className="x-团队记录导出路径" title={导出路径}>{导出路径}</span>
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 桥.系统.打开路径(导出路径)}>打开</button>
              </div>
            ) : null}
            <div className="x-团队记录筛选">
              <select
                className="x-输入小 x-团队记录筛选状态"
                value={记录状态}
                title="按状态筛选"
                onChange={(事件) => 设记录状态(事件.target.value as typeof 记录状态)}
              >
                <option value="全部">全部状态</option>
                <option value="完成">完成</option>
                <option value="部分失败">部分失败</option>
                <option value="失败">失败</option>
                <option value="中止">中止</option>
              </select>
              <input
                className="x-输入小 x-团队记录搜索"
                value={记录搜索}
                placeholder="搜索会话、请求、成员、说明、错误…"
                onChange={(事件) => 设记录搜索(事件.target.value)}
              />
              <span className="x-团队记录筛选数">
                显示 {显示团队记录.length} / 共 {团队记录.length} 次
              </span>
              {记录状态 !== '全部' || 记录搜索.trim() ? (
                <button
                  type="button"
                  className="x-小钮"
                  onClick={() => {
                    设记录状态('全部')
                    设记录搜索('')
                  }}
                >
                  清除筛选
                </button>
              ) : null}
            </div>
            {团队记录.length === 0 ? (
              <div className="x-设置空">这个团还没有运行记录。去对话输入区召唤一次，完成或失败都会留档。</div>
            ) : 显示团队记录.length === 0 ? (
              <div className="x-设置空">没有符合当前筛选的运行记录。清除筛选后可查看全部。</div>
            ) : (
              <div className="x-团队记录列">
                {显示团队记录.map((项) => (
                  <div key={项.id} className="x-团队记录行" data-状态={项.状态}>
                    <div className="x-团队记录头2">
                      <span className="x-团队记录状态" data-状态={项.状态}>{项.状态}</span>
                      <span>{new Date(项.开始时间).toLocaleString('zh-CN', { hour12: false })}</span>
                      <span className="x-团队记录耗">{Math.max(0, 项.结束时间 - 项.开始时间) / 1000 < 10 ? (Math.max(0, 项.结束时间 - 项.开始时间) / 1000).toFixed(1) : Math.round((项.结束时间 - 项.开始时间) / 1000)}s</span>
                      {项.会话id ? (
                        <button
                          type="button"
                          className="x-团队记录跳"
                          title={`打开这次运行所在的会话：${项.会话id}`}
                          onClick={() => {
                            void 桥.会话.请求打开(项.会话id).catch((错误) => 属性.提示('错误', 错误文本(错误)))
                          }}
                        >
                          打开会话
                        </button>
                      ) : null}
                    </div>
                    {(项.预算秒 || 项.允许只读工具 || 项.团队Token预算 || 项.token用量) ? (
                      <div className="x-团队记录说明">
                        预算 {项.预算秒 ?? 180}s
                        {(项.团队Token预算 || 项.token用量) ? (
                          <>
                            {' · '}
                            Token {Token用量文本(项.token用量, 项.token估算)}/{Token文本(项.团队Token预算)}
                          </>
                        ) : null}
                        {项.成员Token预算 && Object.keys(项.成员Token预算).length > 0 ? (
                          <>
                            {' · '}
                            个人上限 {Object.keys(项.成员Token预算).length} 位
                          </>
                        ) : null}
                        {' · '}
                        工具 {工具摘要(项, true)}
                      </div>
                    ) : null}
                    {项.请求 ? (
                      <div className="x-团队记录请求" title={项.请求}>
                        <b>请求</b>
                        {项.请求}
                      </div>
                    ) : null}
                    <div className="x-团队记录说明">{项.说明 || '已结束'}</div>
                    <div className="x-团队记录成员">
                      {项.参与者.length === 0 ? (
                        <span className="x-团队记录空">没有参与者记录</span>
                      ) : (
                        项.参与者.map((人, 序) => (
                          <span
                            key={`${项.id}_${人.专家id}_${序}`}
                            className="x-团队记录人"
                            data-ok={人.成功 ? '1' : '0'}
                            title={`${人.摘要 || 人.错误 || ''}${人.工具列表?.length ? `\n工具：${人.工具列表.join('、')}` : ''}`}
                          >
                            {人.名称} · {人.角色} · {人.成功 ? '成功' : '失败'} · {耗时文本(人.耗时ms)}
                            {人.工具列表?.length
                              ? ` · 工具 ${人.工具列表.length === 1 ? 工具标签(人.工具列表[0]) : `${人.工具列表.length} 项`}`
                              : 人.工具数
                                ? ` · 工具 ${人.工具数}`
                                : ''}
                            {人.tokens || 人.token预算
                              ? ` · Token ${Token用量文本(人.tokens)}${人.token预算 ? `/${Token文本(人.token预算)}` : ''}`
                              : ''}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
        {团队编辑 ? (
          <div className="x-团队编辑">
            <div className="x-团队网格">
              <label className="x-团队字段">
                <span className="x-设置行标题">名称</span>
                <input
                  className="x-输入小"
                  value={团队编辑.名称}
                  placeholder="例如 上线前评审组"
                  onChange={(事件) => 设团队编辑({ ...团队编辑, 名称: 事件.target.value })}
                />
              </label>
              <label className="x-团队字段">
                <span className="x-设置行标题">编排</span>
                <select
                  className="x-输入小"
                  value={团队编辑.编排 || '并行'}
                  onChange={(事件) => 设团队编辑({ ...团队编辑, 编排: 事件.target.value === '串行' ? '串行' : '并行' })}
                >
                  <option value="并行">并行：成员同时看，适合独立视角</option>
                  <option value="串行">串行：逐位接力，后一位能看到前一位意见</option>
                </select>
              </label>
              <label className="x-团队字段">
                <span className="x-设置行标题">团长</span>
                <select
                  className="x-输入小"
                  value={团队编辑.团长id || ''}
                  onChange={(事件) => {
                    const 新团长 = 事件.target.value
                    设团队编辑((旧) =>
                      旧
                        ? {
                            ...旧,
                            团长id: 新团长,
                            成员ids: (旧.成员ids ?? []).filter((id) => id !== 新团长),
                            替补ids: (旧.替补ids ?? []).filter((id) => id !== 新团长)
                          }
                        : 旧
                    )
                  }}
                >
                  <option value="">不设团长，由主 Agent 汇总</option>
                  {专家候选.map((项) => (
                    <option key={项.id} value={项.id}>{项.名称}</option>
                  ))}
                </select>
              </label>
              <label className="x-团队字段">
                <span className="x-设置行标题">状态</span>
                <label className="x-团队开关">
                  <input
                    type="checkbox"
                    checked={Boolean(团队编辑.启用)}
                    onChange={(事件) => 设团队编辑({ ...团队编辑, 启用: 事件.target.checked })}
                  />
                  <span>启用（启用后才能出现在对话输入区）</span>
                </label>
              </label>
              <label className="x-团队字段">
                <span className="x-设置行标题">单人超时（秒）</span>
                <input
                  className="x-输入小"
                  type="number"
                  min={10}
                  max={120}
                  value={团队编辑.成员超时秒 ?? 45}
                  onChange={(事件) =>
                    设团队编辑((旧) => (旧 ? { ...旧, 成员超时秒: Number(事件.target.value) || 45 } : 旧))
                  }
                />
                <span className="x-设置行说明">范围 10–120 秒；到点中止该专家并记失败。</span>
              </label>
              <label className="x-团队字段">
                <span className="x-设置行标题">团队总预算（秒）</span>
                <input
                  className="x-输入小"
                  type="number"
                  min={30}
                  max={600}
                  value={团队编辑.团队预算秒 ?? 180}
                  onChange={(事件) =>
                    设团队编辑((旧) => (旧 ? { ...旧, 团队预算秒: Number(事件.target.value) || 180 } : 旧))
                  }
                />
                <span className="x-设置行说明">范围 30–600 秒；整轮到点后不再启动新成员，已开始的调用会被中止。</span>
              </label>
              <label className="x-团队字段">
                <span className="x-设置行标题">团队总 Token 预算</span>
                <input
                  className="x-输入小"
                  type="number"
                  min={0}
                  max={2000000}
                  step={1000}
                  value={团队编辑.团队Token预算 ?? 0}
                  onChange={(事件) =>
                    设团队编辑((旧) => (旧 ? { ...旧, 团队Token预算: Math.max(0, Number(事件.target.value) || 0) } : 旧))
                  }
                />
                <span className="x-设置行说明">0 表示不限制；优先按精确用量累计，缺失时用估算并标“约”；到线后不再启动新成员，并尝试中止正在输出的成员。</span>
              </label>
              <div className="x-团队字段">
                <div className="x-团队工具头">
                  <span className="x-设置行标题">逐成员 Token 上限</span>
                  {成员Token数(团队编辑) > 0 ? (
                    <button
                      type="button"
                      className="x-按钮 x-小钮"
                      onClick={() => 设团队编辑((旧) => (旧 ? { ...旧, 成员Token预算: undefined } : 旧))}
                    >
                      全部跟随团队
                    </button>
                  ) : null}
                </div>
                <span className="x-设置行说明">0 表示跟随团队总预算；填写后只限制这一位专家，到线只中止该成员并记失败，其他成员继续。团队总预算仍然生效，谁先到线谁截断。</span>
                {团队工具候选(团队编辑).length === 0 ? (
                  <div className="x-设置行说明">先选团长、成员或替补，再给单个专家设上限。</div>
                ) : (
                  <div className="x-团队Token矩阵">
                    {团队工具候选(团队编辑).map((id) => {
                      const 专家 = 团队里的专家(id)
                      return (
                        <label key={`token_${id}`} className="x-团队Token行">
                          <span className="x-团队Token名" title={专家?.名称 || id}>
                            <span>{专家?.名称 || id}</span>
                            <small>{团队角色(团队编辑, id)}</small>
                          </span>
                          <input
                            className="x-输入小 x-团队Token输入"
                            type="number"
                            min={0}
                            max={2000000}
                            step={1000}
                            value={团队编辑.成员Token预算?.[id] ?? 0}
                            aria-label={`${专家?.名称 || id} 的 Token 上限`}
                            onChange={(事件) => 设单人Token(id, 事件.target.value)}
                          />
                          <span className="x-团队Token单位">tokens</span>
                        </label>
                      )
                    })}
                  </div>
                )}
              </div>
              <label className="x-团队字段">
                <span className="x-设置行标题">成员工具</span>
                <label className="x-团队开关">
                  <input
                    type="checkbox"
                    checked={Boolean(团队编辑.允许只读工具)}
                    onChange={(事件) => 设团队编辑({ ...团队编辑, 允许只读工具: 事件.target.checked })}
                  />
                  <span>允许只读工具查证</span>
                </label>
                <span className="x-设置行说明">只读查证，不能写文件或执行命令；勾选后可在下方按团长、成员、替补分别分配工具。</span>
              </label>
            </div>
            {团队编辑.允许只读工具 ? (
              <>
                <div className="x-团队字段">
                  <div className="x-团队工具头">
                    <span className="x-设置行标题">逐成员工具白名单</span>
                    <button type="button" className="x-按钮 x-小钮" onClick={() => 设全员工具(true)}>
                      全员全选
                    </button>
                    <button type="button" className="x-按钮 x-小钮" onClick={() => 设全员工具(false)}>
                      全员清空
                    </button>
                  </div>
                  {团队工具候选(团队编辑).length === 0 ? (
                    <div className="x-设置行说明">还没有可分配的专家；先选团长、成员或替补。</div>
                  ) : 专家工具.length === 0 ? (
                    <div className="x-设置行说明">工具清单未取到，请点「刷新」后重试。</div>
                  ) : (
                    <div className="x-团队工具矩阵">
                      <div className="x-团队工具头行">
                        <span className="x-团队工具姓名">专家</span>
                        {专家工具.map((工具) => (
                          <span key={工具.名称} className="x-团队工具格" title={`${工具.标签}：${工具.说明}`}>
                            {工具短标签(工具.名称)}
                          </span>
                        ))}
                      </div>
                      {团队工具候选(团队编辑).map((id) => {
                        const 专家 = 团队里的专家(id)
                        return (
                          <div key={id} className="x-团队工具行">
                            <div className="x-团队工具姓名">
                              <span title={专家?.名称 || id}>{专家?.名称 || id}</span>
                              <small>{团队角色(团队编辑, id)}</small>
                              <button type="button" className="x-团队工具微钮" onClick={() => 设单人工具(id, true)} title="这位专家全选">
                                全
                              </button>
                              <button type="button" className="x-团队工具微钮" onClick={() => 设单人工具(id, false)} title="这位专家清空">
                                空
                              </button>
                            </div>
                            {专家工具.map((工具) => {
                              const 已选 = 团队工具白名单(团队编辑, id).includes(工具.名称)
                              return (
                                <label
                                  key={`${id}_${工具.名称}`}
                                  className="x-团队工具格 x-团队工具勾"
                                  title={`${专家?.名称 || id} / ${工具.标签}：${工具.说明}`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={已选}
                                    aria-label={`${专家?.名称 || id} 允许 ${工具.标签}`}
                                    onChange={() => 设成员工具(id, 工具.名称)}
                                  />
                                </label>
                              )
                            })}
                          </div>
                        )
                      })}
                    </div>
                  )}
                  <span className="x-设置行说明">
                    {(() => {
                      const 统计 = 团队工具统计(团队编辑)
                      return 统计.候选 === 0
                        ? '当前没有可分配的专家：本轮不会给任何人下发只读工具。'
                        : 统计.项数 === 0
                          ? `${统计.候选} 位专家都没有工具：本轮只给意见，不调用工具。`
                          : `${统计.人数}/${统计.候选} 位专家有工具，共 ${统计.项数} 项授权；每格可单独勾选，未勾选的专家只给意见。`
                    })()}
                  </span>
                </div>
              </>
            ) : null}
            <label className="x-团队字段">
              <span className="x-设置行标题">描述</span>
              <input
                className="x-输入小"
                value={团队编辑.描述 || ''}
                placeholder="这个团负责什么，给用户看的说明"
                onChange={(事件) => 设团队编辑({ ...团队编辑, 描述: 事件.target.value })}
              />
            </label>
            <div className="x-团队字段">
              <span className="x-设置行标题">成员（最多 8 位，团长不重复计入）</span>
              {专家候选.length === 0 ? (
                <div className="x-设置空">还没有「专家」类型条目；先导入或新建专家，再组队。</div>
              ) : (
                <div className="x-团队成员">
                  {专家候选.map((项) => (
                    <label key={项.id} className="x-团队成员项">
                      <input
                        type="checkbox"
                        checked={(团队编辑.成员ids ?? []).includes(项.id)}
                        disabled={团队编辑.团长id === 项.id}
                        onChange={() => 切换成员(项.id)}
                      />
                      <span>{项.名称}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <div className="x-团队字段">
              <span className="x-设置行标题">替补专家（可选，成员失败时按顺序顶上，最多 6 位）</span>
              {专家候选.filter((项) => 项.id !== 团队编辑.团长id && !(团队编辑.成员ids ?? []).includes(项.id)).length === 0 ? (
                <div className="x-设置行说明">没有可选替补；先把替补从成员或团长位置空出来。</div>
              ) : (
                <div className="x-团队成员">
                  {专家候选
                    .filter((项) => 项.id !== 团队编辑.团长id && !(团队编辑.成员ids ?? []).includes(项.id))
                    .map((项) => (
                      <label key={项.id} className="x-团队成员项">
                        <input
                          type="checkbox"
                          checked={(团队编辑.替补ids ?? []).includes(项.id)}
                          onChange={() => 切换替补(项.id)}
                        />
                        <span>{项.名称}</span>
                      </label>
                    ))}
                </div>
              )}
            </div>
            <div className="x-行组">
              <button type="button" className="x-按钮 x-小钮" onClick={() => void 保存团队()}>保存</button>
              <button type="button" className="x-按钮 x-小钮" onClick={() => 设团队编辑(null)}>取消</button>
            </div>
          </div>
        ) : 团队们.length === 0 ? (
          <div className="x-设置空">还没有专家团。点「新建专家团」，选团长和成员；对话输入区会出现召唤入口。</div>
        ) : (
          <div className="x-知识列表">
            {团队们.map((项) => (
              <div key={项.id} className="x-团队行">
                <div className="x-团队文">
                  <div className="x-团队标题">
                    <span className="x-能力名">{项.名称}</span>
                    <span className="x-团队标签">{项.编排}</span>
                    {!项.启用 ? <span className="x-团队标签 x-团队停用">已停用</span> : null}
                  </div>
                  <div className="x-设置行说明">{项.描述 || '未填写描述'}</div>
                  <div className="x-团队元">
                    团长：{项.团长id ? 团队里的专家(项.团长id)?.名称 || '已删除的专家' : '主 Agent'}
                    {' · '}
                    成员：{项.成员ids.length ? 项.成员ids.map((id) => 团队里的专家(id)?.名称 || id).join('、') : '无'}
                    {' · '}
                    替补：{项.替补ids?.length ? 项.替补ids.map((id) => 团队里的专家(id)?.名称 || id).join('、') : '无'}
                  </div>
                  <div className="x-团队元">
                    单人超时：{项.成员超时秒 ?? 45}s
                    {' · '}
                    总时长：{项.团队预算秒 ?? 180}s
                    {' · '}
                    Token：{Token文本(项.团队Token预算)}
                    {成员Token数(项) > 0 ? ` · 逐成员 ${成员Token数(项)} 位` : ''}
                  </div>
                  <div className="x-团队元">
                    工具：{工具摘要(项, true)}
                  </div>
                </div>
                <div className="x-行组">
                  <开关钮
                    开={Boolean(项.启用)}
                    改={(值) => {
                      void 桥.专家团.保存({ ...项, 启用: 值 })
                        .then(() => void 刷新团队())
                        .catch((错误) => 属性.提示('错误', 错误文本(错误)))
                    }}
                  />
                  <button type="button" className="x-按钮 x-小钮" onClick={() => void 打开团队记录(项.id)}>运行记录</button>
                  <button type="button" className="x-按钮 x-小钮" onClick={() => 编辑团队(项)}>编辑</button>
                  <button type="button" className="x-按钮 x-小钮" onClick={() => void 删除团队(项)}>删除</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </卡>
      <卡 标题="技能市场" 说明={技能市场 ? `当前市场：${技能市场.名称}；安装后默认停用。` : '还没有技能市场。'} 右={
        <div className="x-行组">
          <input
            className="x-输入小"
            placeholder="搜索技能，留空看热门"
            value={关键词}
            onChange={(事件) => 设关键词(事件.target.value)}
            onKeyDown={(事件) => { if (事件.key === 'Enter') void 搜索技能() }}
          />
          <button type="button" className="x-按钮 x-小钮" disabled={搜索中} onClick={() => void 搜索技能()}>
            {搜索中 ? '搜索中…' : '搜索'}
          </button>
        </div>
      }>
        {条目们.length === 0 ? (
          <div className="x-设置空">输入关键词后搜索；安装的技能会出现在「应用管理」的技能列表里，默认不启用。</div>
        ) : (
          <div className="x-知识列表">
            {条目们.map((项) => (
              <div key={`${项.市场id}_${项.id}`} className="x-能力行">
                <div className="x-能力文">
                  <span className="x-设置行标题">{项.名称} <span className="x-小字">· {项.作者} · v{项.版本}</span></span>
                  <span className="x-设置行说明">{项.简介 || '没有简介'}</span>
                </div>
                <button
                  type="button"
                  className="x-按钮 x-小钮"
                  onClick={async () => {
                    try {
                      await 桥.市场.技能安装(项.市场id, 项.id)
                      属性.提示('成功', `已安装「${项.名称}」，默认停用，请到应用管理确认后启用`)
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}
                >
                  安装
                </button>
              </div>
            ))}
          </div>
        )}
      </卡>
    </>
  )
}

/* ------------------------------ 模型 ------------------------------ */

function 模型页(属性: 页面属性 & { 概览: 模型库概览 | null; 本地: 本地模型概览 | null; 刷新模型: () => Promise<void>; 刷新本地: () => Promise<void>; 初始模型id: string }) {
  const 设 = 属性.设
  const [弹窗开, 设弹窗开] = useState(false)
  const [编辑项, 设编辑项] = useState<模型库条目 | null>(null)
  const 概览 = 属性.概览
  useEffect(() => {
    if (!属性.初始模型id || !概览) return
    const 目标 = 概览.模型列表.find((项) => 项.id === 属性.初始模型id)
    if (目标) {
      设编辑项(目标)
      设弹窗开(true)
    }
  }, [属性.初始模型id, 概览?.模型列表.length])
  return (
    <>
      <页面头 标题="模型" 副题="内置模型与自定义模型统一在这里管理；保存后对话输入框即时可切换。" />
      <卡
        标题="模型库"
        说明="接入 OpenAI 兼容接口，或管理已导入的本地 GGUF。"
        右={<button type="button" className="x-按钮 x-小钮" data-主="是" onClick={() => { 设编辑项(null); 设弹窗开(true) }}>＋ 添加模型</button>}
      >
        {!概览 ? (
          <div className="x-设置空">正在读取模型库…</div>
        ) : 概览.模型列表.length === 0 ? (
          <div className="x-设置空">
            <span>还没有模型。添加一个后，对话页就能切换使用。</span>
            <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={() => 设弹窗开(true)}>添加第一个模型</button>
          </div>
        ) : (
          <div className="x-模型库列表">
            {概览.模型列表.map((项) => {
              const 完整 = 项.模型来源 === '本地'
                ? Boolean(项.本地文件)
                : Boolean(项.baseUrl.trim()) && (项.apiKey掩码 !== '未设置' || 是本机模型地址(项.baseUrl))
              const 当前 = 项.id === 概览.当前模型id
              return (
                <div key={项.id} className="x-模型库行" data-当前={当前 ? '是' : '否'}>
                  <span className="x-模型库图标" data-本地={项.模型来源 === '本地' ? '是' : '否'}>
                    {项.模型来源 === '本地' ? '本' : 项.服务商.slice(0, 1) || '自'}
                  </span>
                  <div className="x-模型库文案">
                    <div className="x-模型库名行">
                      <span className="x-模型库名">{项.名称}</span>
                      {当前 ? <span className="x-模型库当前">当前</span> : null}
                      {!完整 ? <span className="x-模型库未配置">未配置</span> : null}
                    </div>
                    <span className="x-模型库副题">{项.服务商} · {项.model || '未填写模型 ID'}</span>
                  </div>
                  <div className="x-模型库操作">
                    {!当前 ? (
                      <button type="button" className="x-小钮" disabled={!完整} onClick={async () => {
                        try {
                          const 新概览 = await 桥.模型库.设为当前(项.id)
                          属性.提示('成功', `已切换到 ${项.名称}`)
                          await 桥.设置窗口.广播变更()
                        } catch (错误) {
                          属性.提示('错误', 错误文本(错误))
                        }
                      }}>
                        设为当前
                      </button>
                    ) : null}
                    <button type="button" className="x-小钮" onClick={() => { 设编辑项(项); 设弹窗开(true) }}>编辑</button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </卡>
      <卡 标题="本地模型" 说明={属性.本地 ? `模型目录：${属性.本地.根目录}` : '正在读取本地模型…'} 右={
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
        {属性.本地 ? (
          <div className="x-本地模型摘要">
            <div><span>已登记</span><b>{属性.本地.模型.length} 个</b></div>
            <div><span>待登记文件</span><b>{属性.本地.待登记.length} 个</b></div>
            <div><span>运行器</span><b>{属性.本地.运行时?.已加载名称 || 属性.本地.运行时?.后端 || '未启动'}</b></div>
            <div><span>错误</span><b>{属性.本地.错误 || '无'}</b></div>
          </div>
        ) : (
          <div className="x-设置空">还没有导入本地 GGUF。到“模型”页添加本地模型后会显示在这里。</div>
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

function 数据页(属性: 页面属性 & { 应用: 应用信息 | null; 数据根: 数据根信息 | null; 刷新数据: () => Promise<void> }) {
  const 设 = 属性.设
  const [知识库, 设知识库] = useState<知识文档摘要[]>([])
  const [集合们, 设集合们] = useState<知识集合摘要[]>([])
  const [集合筛选, 设集合筛选] = useState('全部')
  const [新集合名, 设新集合名] = useState('')
  const [知识载入, 设知识载入] = useState(false)
  const [召回词, 设召回词] = useState('')
  const [召回果, 设召回果] = useState<知识片段[] | null>(null)
  const [召回中, 设召回中] = useState(false)
  const [重建中, 设重建中] = useState(false)
  const 显示知识 = 集合筛选 === '全部' ? 知识库 : 知识库.filter((项) => 项.collection === 集合筛选)

  const 建集合 = async () => {
    const 名 = 新集合名.trim()
    if (!名) {
      属性.提示('错误', '先输入集合名称')
      return
    }
    try {
      await 桥.知识库.新建集合(名)
      设新集合名('')
      设集合筛选(名)
      await 刷新知识库()
      属性.提示('成功', `已创建集合「${名}」`)
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    }
  }

  const 跑召回 = async () => {
    const 词 = 召回词.trim()
    if (!词) {
      属性.提示('错误', '先输入一个要测试的问题或关键词')
      return
    }
    设召回中(true)
    try {
      const 集合 = String(设.知识库集合 || '').trim()
      const 果 = await 桥.知识库.检索(词, 8, 集合 === '全部' ? undefined : 集合)
      设召回果(果)
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    } finally {
      设召回中(false)
    }
  }

  const 刷新知识库 = async () => {
    设知识载入(true)
    try {
      const [文档们, 集们] = await Promise.all([桥.知识库.列表(), 桥.知识库.集合列表()])
      设知识库(文档们)
      设集合们(集们)
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    } finally {
      设知识载入(false)
    }
  }

  useEffect(() => {
    void 刷新知识库()
  }, [])

  return (
    <>
      <页面头 标题="数据管理" 副题="数据目录、备份、导入导出与本地知识库。" />
      <卡 标题="数据目录" 说明={属性.数据根 ? `当前数据根：${属性.数据根.根目录}` : '读取中…'} 右={
        <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.刷新数据()}>刷新</button>
      }>
        {属性.数据根 ? (
          <>
            <div className="x-设置目录">
              {属性.数据根.分类.map((类) => (
                <div key={类.名称} className="x-目录行">
                  <div>
                    <span className="x-设置行标题">{类.名称}</span>
                    <span className="x-设置行说明" title={类.路径}>{类.路径}</span>
                  </div>
                  <button type="button" className="x-小钮" onClick={() => void 桥.系统.打开路径(类.路径)}>打开</button>
                </div>
              ))}
            </div>
            <div className="x-设置卡按钮组 x-设置底部按钮">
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
        ) : (
          <div className="x-设置空">正在读取数据目录…</div>
        )}
      </卡>
      <卡 标题="本地知识库" 说明={`索引文件夹后，对话会按问题召回片段；原文只保存在本机。默认目录：${设.知识库目录 || '每次索引时选择'}`} 右={
        <div className="x-设置卡按钮组">
          <button type="button" className="x-按钮 x-小钮" onClick={async () => {
            try {
              const 目录 = await 桥.系统.选择目录('选择本地知识库目录', String(设.知识库目录 || ''))
              if (!目录) return
              await 属性.保存({ 知识库目录: 目录 })
              属性.提示('成功', '知识库目录已更改；下次索引会直接使用该目录')
            } catch (错误) {
              属性.提示('错误', 错误文本(错误))
            }
          }}>更改目录</button>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新知识库()}>刷新</button>
          <button type="button" className="x-按钮 x-小钮" disabled={重建中} onClick={async () => {
            设重建中(true)
            try {
              const 片段数 = await 桥.知识库.重建概念索引()
              属性.提示('成功', `概念索引已重建，写入 ${片段数} 个片段`)
              void 刷新知识库()
            } catch (错误) {
              属性.提示('错误', 错误文本(错误))
            } finally {
              设重建中(false)
            }
          }}>{重建中 ? '重建中…' : '重建索引'}</button>
          <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={async () => {
            try {
              const 结果 = await 桥.知识库.索引文件夹(设.知识库目录 || undefined)
              属性.提示('成功', `已索引 ${结果.入库} 篇，跳过 ${结果.跳过.length} 个文件`)
              void 刷新知识库()
            } catch (错误) {
              属性.提示('错误', 错误文本(错误))
            }
          }}>索引文件夹</button>
        </div>
      }>
        {知识载入 ? (
          <div className="x-设置空">正在读取知识库…</div>
        ) : (
          <div className="x-知识集合管理">
            <div className="x-知识召回">
              <div className="x-知识召回说明">
                <span className="x-设置行标题">对话召回范围</span>
                <span className="x-设置行说明">只限定对话自动召回的知识片段，不改变下方文档列表和索引。</span>
              </div>
              <select
                className="x-输入小 x-知识召回选择"
                value={设.知识库集合 || '全部'}
                onChange={async (事件) => {
                  const 值 = 事件.target.value
                  try {
                    await 属性.保存({ 知识库集合: 值 })
                    属性.提示('成功', 值 === '全部' ? '对话将跨全部集合召回资料' : `对话只召回「${值}」集合的资料`)
                  } catch (错误) {
                    属性.提示('错误', 错误文本(错误))
                  }
                }}
              >
                <option value="全部">全部集合</option>
                {集合们.map((项) => (
                  <option key={项.name} value={项.name}>
                    {项.name}（{项.文档数} 篇）
                  </option>
                ))}
                {设.知识库集合 && 设.知识库集合 !== '全部' && !集合们.some((项) => 项.name === 设.知识库集合) ? (
                  <option value={设.知识库集合}>{设.知识库集合}（已删除，暂不召回）</option>
                ) : null}
              </select>
            </div>
            <div className="x-知识集合条">
              <button
                type="button"
                className="x-知识集合片"
                data-选={集合筛选 === '全部' ? '是' : '否'}
                onClick={() => 设集合筛选('全部')}
              >
                全部 <span>{知识库.length}</span>
              </button>
              {集合们.map((项) => (
                <button
                  key={项.name}
                  type="button"
                  className="x-知识集合片"
                  data-选={集合筛选 === 项.name ? '是' : '否'}
                  onClick={() => 设集合筛选(项.name)}
                >
                  {项.name} <span>{项.文档数}</span>
                </button>
              ))}
            </div>
            <div className="x-知识集合新建">
              <input
                className="x-输入小 x-设置输入"
                value={新集合名}
                placeholder="新建集合名称"
                maxLength={80}
                onChange={(事件) => 设新集合名(事件.target.value)}
                onKeyDown={(事件) => {
                  if (事件.key === 'Enter') void 建集合()
                }}
              />
              <button type="button" className="x-按钮 x-小钮" onClick={() => void 建集合()}>
                ＋ 新建集合
              </button>
              {集合筛选 !== '全部' && 集合筛选 !== '默认' ? (
                <button
                  type="button"
                  className="x-小钮"
                  onClick={async () => {
                    if (!window.confirm(`删除集合「${集合筛选}」？其中的文档会移动到「默认」集合。`)) return
                    try {
                      const 移动 = await 桥.知识库.删除集合(集合筛选)
                      if (设.知识库集合 === 集合筛选) await 属性.保存({ 知识库集合: '全部' })
                      设集合筛选('全部')
                      await 刷新知识库()
                      属性.提示('成功', `已删除集合；${移动} 个片段移回默认集合`)
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}
                >
                  删除集合
                </button>
              ) : null}
            </div>
          </div>
        )}
        {知识载入 ? null : 显示知识.length === 0 ? (
          <div className="x-设置空">
            {知识库.length === 0
              ? '还没有索引文档。支持 Markdown、TXT、PDF 等文本文件。'
              : `集合「${集合筛选}」里还没有文档。切换集合，或把文档移动到该集合。`}
          </div>
        ) : (
          <div className="x-知识列表">
            {显示知识.map((项) => (
              <div key={项.title} className="x-知识行">
                <div>
                  <span className="x-设置行标题">{项.title}</span>
                  <span className="x-设置行说明">
                    {项.source || '本机文件'} · {项.块数 ?? 0} 个片段
                    <span className="x-知识集合徽">{项.collection}</span>
                  </span>
                </div>
                <div className="x-知识行操作">
                  <select
                    className="x-输入小"
                    value={项.collection}
                    title="移动到其他集合"
                    onChange={async (事件) => {
                      try {
                        await 桥.知识库.设文档集合(项.title, 事件.target.value)
                        await 刷新知识库()
                        属性.提示('成功', `已移动到「${事件.target.value}」`)
                      } catch (错误) {
                        属性.提示('错误', 错误文本(错误))
                      }
                    }}
                  >
                    {集合们.map((集) => (
                      <option key={集.name} value={集.name}>{集.name}</option>
                    ))}
                  </select>
                  <button type="button" className="x-小钮" onClick={async () => {
                    try {
                      await 桥.知识库.删除(项.title)
                      await 刷新知识库()
                      属性.提示('成功', '已删除该知识文档')
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>删除</button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="x-知识召回">
          <div className="x-设置分节">召回测试</div>
          <div className="x-设置行说明">按当前“对话召回范围”输入一个问题，检查该范围会召回哪些片段，以及排在最前的是否真的是你要的内容。</div>
          <div className="x-知识召回条">
            <input
              className="x-输入小 x-设置输入"
              value={召回词}
              placeholder="例如：项目验收标准"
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
            <div className="x-设置空">没有召回片段。检查索引是否为空，或换一个更贴近原文的关键词。</div>
          ) : (
            <div className="x-知识召回果">
              {召回果.map((项, 序) => (
                <div key={`${项.id}_${序}`} className="x-知识召回项">
                  <div className="x-知识召回头">
                    <span className="x-知识召回名">{项.title || '未命名文档'}</span>
                    <span className="x-知识召回分">相关度 {Number(项.score || 0).toFixed(2)}</span>
                  </div>
                  <div className="x-知识召回文">{项.content.slice(0, 220)}{项.content.length > 220 ? '…' : ''}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </卡>
    </>
  )
}

/* ------------------------------ 应用管理 ------------------------------ */

function 应用页(属性: 页面属性 & { 应用: 应用信息 | null; 刷新应用: () => Promise<void> }) {
  const 设 = 属性.设
  const 常 = 设.开放爪.常规
  const [技能们, 设技能们] = useState<技能信息[]>([])
  const [更新结果, 设更新结果] = useState('')
  const [更新中, 设更新中] = useState(false)

  const 刷新技能 = async () => {
    try {
      设技能们(await 桥.技能.列表())
    } catch (错误) {
      属性.提示('错误', 错误文本(错误))
    }
  }

  useEffect(() => {
    void 刷新技能()
  }, [])

  return (
    <>
      <页面头 标题="应用管理" 副题="程序版本、更新、桌面伙伴与第三方技能。" />
      <卡 标题="程序信息" 说明={属性.应用 ? `${属性.应用.名称} ${属性.应用.版本} · ${属性.应用.运行时} · ${属性.应用.安装类型}` : '读取中…'} 右={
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
        ) : (
          <div className="x-设置空">正在读取程序信息…</div>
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
          <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={更新中} onClick={async () => {
            设更新中(true)
            try {
              const 结果 = await 桥.系统.检查程序更新(String(设.程序更新源 || '').trim() || undefined)
              设更新结果(结果.message || (结果.hasUpdate ? `发现新版本 ${结果.remoteVersion}` : '已是最新版本'))
            } catch (错误) {
              设更新结果(错误文本(错误))
            } finally {
              设更新中(false)
            }
          }}>检查更新</button>
          <button type="button" className="x-按钮 x-小钮" disabled={更新中} onClick={async () => {
            设更新中(true)
            try {
              const 结果 = await 桥.系统.安装程序更新(String(设.程序更新源 || '').trim() || undefined)
              设更新结果(结果.message)
            } catch (错误) {
              设更新结果(错误文本(错误))
            } finally {
              设更新中(false)
            }
          }}>安装更新</button>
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
      <卡 标题="第三方技能" 说明="已安装的技能可以单独启用或卸载；禁用后不会挂载给模型。" 右={
        <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新技能()}>刷新</button>
      }>
        {技能们.length === 0 ? (
          <div className="x-设置空">还没有安装第三方技能。</div>
        ) : (
          <div className="x-技能列表">
            {技能们.slice(0, 20).map((项) => (
              <div key={项.file} className="x-技能行">
                <div>
                  <span className="x-设置行标题">{项.name}</span>
                  <span className="x-设置行说明">{项.description || '未填写说明'} · 使用 {项.useCount ?? 0} 次</span>
                </div>
                <开关钮
                  开={Boolean(项.enabled)}
                  改={async (值) => {
                    try {
                      const 新 = await 桥.技能.启用(项.file, 值)
                      设技能们((旧) => 旧.map((条) => (条.file === 项.file ? 新 : 条)))
                      属性.提示('成功', `${项.name} 已${值 ? '启用' : '停用'}`)
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}
                />
              </div>
            ))}
          </div>
        )}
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

function 安全页(属性: 页面属性 & { 权限项: 工具权限项[]; 刷新权限: () => Promise<void> }) {
  const 设 = 属性.设
  const 权限 = 设.开放爪.权限
  const 沙盒 = 设.开放爪.沙盒
  const 改权限 = (补丁: Partial<typeof 权限>) =>
    属性.保存({ 开放爪: { ...设.开放爪, 权限: { ...权限, ...补丁 } } })
  const 改沙盒 = (补丁: Partial<typeof 沙盒>) =>
    属性.保存({ 开放爪: { ...设.开放爪, 沙盒: { ...沙盒, ...补丁 } } })
  return (
    <>
      <页面头 标题="安全中心" 副题="工具能力、逐工具授权、系统权限、沙盒与自我改造边界。" />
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
          <div className="x-设置空">正在读取工具清单…</div>
        ) : (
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
  const [定时, 设定时] = useState<定时概览 | null>(null)
  const [沙箱, 设沙箱] = useState<沙箱可观测 | null>(null)
  const [刷新中, 设刷新中] = useState(false)
  const [动作中, 设动作中] = useState('')
  const [定时开, 设定时开] = useState(false)

  const 刷新 = async (静默 = false) => {
    const 序号 = ++刷新号.current
    if (!静默) 设刷新中(true)
    const [启动果, 网关果, 语音果, 定时果, 沙箱果] = await Promise.allSettled([
      桥.启动.状态(),
      桥.自有网关.状态(),
      桥.开放爪.语音转写状态(),
      桥.定时.概览(),
      桥.沙箱.状态()
    ])
    if (!活.current || 序号 !== 刷新号.current) return
    设启动(启动果.status === 'fulfilled' ? 启动果.value : null)
    设网关(网关果.status === 'fulfilled' ? 网关果.value : null)
    设语音(语音果.status === 'fulfilled' ? 语音果.value : null)
    设定时(定时果.status === 'fulfilled' ? 定时果.value : null)
    设沙箱(沙箱果.status === 'fulfilled' ? 沙箱果.value : null)
    设刷新中(false)
  }

  useEffect(() => {
    活.current = true
    void 刷新()
    return () => {
      活.current = false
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

  const 语音就绪 = Boolean(语音?.二进制已就绪 && 语音?.模型已就绪)
  const 网关态: '在线' | '离线' | '警告' = 网关?.运行中 ? '在线' : 网关?.启动中 ? '警告' : '离线'
  const 启动态: '在线' | '离线' | '警告' = 启动?.阶段 === '就绪' ? '在线' : 启动?.阶段 === '部分失败' ? '警告' : '离线'
  const 最近操作 = 沙箱?.最近操作 || []
  const 常驻运行 = Boolean(定时?.后台执行器?.运行中)

  return (
    <div className="x-环境页">
      <页面头 标题="运行环境" 副题="启动、自有网关、本机语音、定时执行器与命令沙箱的真实状态；都在这一页处理。" />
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
          <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.去页('安全中心')}>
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
              onClick={() => void 桥.设置窗口.去主页面('浏览器')}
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

const 设置索引: { 名: string; 页: 设置页; 关键词: string }[] = [
  { 名: '界面语言', 页: '通用', 关键词: '语言 中文 english' },
  { 名: '字体大小', 页: '通用', 关键词: '字号 缩放 字体' },
  { 名: '锁屏运行', 页: '通用', 关键词: '锁屏 锁定 后台' },
  { 名: '防止系统休眠', 页: '通用', 关键词: '休眠 睡眠 显示器' },
  { 名: '开机自启', 页: '通用', 关键词: '开机 登录 自启动' },
  { 名: '网络代理', 页: '通用', 关键词: '代理 proxy 网络' },
  { 名: '通知与提示音', 页: '通用', 关键词: '通知 声音 提醒' },
  { 名: '主题外观', 页: '外观', 关键词: '主题 浅色 深色 跟随系统 皮肤' },
  { 名: '全局快捷键', 页: '快捷键', 关键词: '快捷键 热键 键盘 ctrl' },
  { 名: '对话风格与自定义指令', 页: '个性化', 关键词: '风格 提示词 指令 system prompt' },
  { 名: '思考强度与温度', 页: '个性化', 关键词: '思考 推理 温度 temperature' },
  { 名: '记忆管理与清除', 页: '记忆与进化', 关键词: '记忆 清除 删除 召回' },
  { 名: '自动进化与心跳', 页: '记忆与进化', 关键词: '进化 心跳 复盘' },
  { 名: '智能体步数与预算', 页: '智能体', 关键词: '智能体 agent 步数 token 分钟' },
  { 名: '工具权限与询问级别', 页: '安全中心', 关键词: '权限 确认 询问 授权' },
  { 名: 'MCP 主机', 页: '智能体', 关键词: 'mcp 服务器 工具' },
  { 名: '文生图', 页: '能力中心', 关键词: '文生图 图像 绘图 seedream' },
  { 名: '专家与个性', 页: '能力中心', 关键词: '专家 个性 提示词 角色' },
  { 名: '专家团', 页: '能力中心', 关键词: '专家团 团长 成员 串行 并行 召唤 替补 超时 预算 token 运行记录 工具 白名单 逐工具' },
  { 名: '技能市场', 页: '能力中心', 关键词: '技能市场 clawhub 安装 下载' },
  { 名: '启动阶段与自有网关', 页: '运行环境', 关键词: '启动 网关 gateway 自启 自动重启' },
  { 名: '语音转写与 Whisper', 页: '运行环境', 关键词: '语音 whisper 安装 模型 录音' },
  { 名: '定时与常驻执行器', 页: '运行环境', 关键词: '定时 任务 常驻 后台 执行器 调度' },
  { 名: '命令沙箱状态', 页: '运行环境', 关键词: '沙箱 启动器 最近命令 隔离' },
  { 名: '内置浏览器', 页: '运行环境', 关键词: '浏览器 网页 独立会话' },
  { 名: '模型库与自定义模型', 页: '模型', 关键词: '模型 api key 供应商 接口' },
  { 名: '上下文与折叠', 页: '模型', 关键词: '上下文 token 折叠 缓存' },
  { 名: '数据目录与备份', 页: '数据管理', 关键词: '数据 目录 备份 导出 诊断' },
  { 名: '本地知识库', 页: '数据管理', 关键词: '知识库 索引 文档' },
  { 名: '程序版本与更新', 页: '应用管理', 关键词: '版本 更新 安装包' },
  { 名: '桌面伙伴', 页: '应用管理', 关键词: '桌宠 桌面伙伴 悬浮窗' },
  { 名: '第三方技能', 页: '应用管理', 关键词: '技能 插件 第三方' },
  { 名: '沙盒与安全策略', 页: '安全中心', 关键词: '沙盒 安全 剪贴板 网络 隔离' },
  { 名: '自我改造', 页: '安全中心', 关键词: '自我改造 源码 回滚 确认' }
]

/* ------------------------------ 窗口 ------------------------------ */

export function 设置窗口(属性: { 初始页?: string; 初始模型id?: string }) {
  启用液态光景()
  const 参数 = useMemo(() => new URLSearchParams(location.search), [])
  const 初始页 = 导航项们.some((项) => 项.id === 属性.初始页)
    ? (属性.初始页 as 设置页)
    : 导航项们.some((项) => 项.id === 参数.get('页'))
      ? (参数.get('页') as 设置页)
      : '通用'
  const [页, 设页] = useState<设置页>(初始页)
  const [搜索, 设搜索] = useState('')
  const [设置值, 设设置值] = useState<应用设置 | null>(null)
  const [模型概览, 设模型概览] = useState<模型库概览 | null>(null)
  const [本地概览, 设本地概览] = useState<本地模型概览 | null>(null)
  const [权限项, 设权限项] = useState<工具权限项[]>([])
  const [应用信息值, 设应用信息值] = useState<应用信息 | null>(null)
  const [数据根值, 设数据根值] = useState<数据根信息 | null>(null)
  const [定位模型id, 设定位模型id] = useState(String(属性.初始模型id || 参数.get('模型id') || ''))
  const [系统深色, 设系统深色] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
  const [提示, 设提示] = useState<{ 类型: '成功' | '错误'; 文本: string } | null>(null)

  const 刷新设置 = async () => {
    try {
      设设置值(await 桥.设置.读取())
    } catch (错误) {
      设提示({ 类型: '错误', 文本: 错误文本(错误) })
    }
  }
  const 刷新模型 = async () => {
    try {
      设模型概览(await 桥.模型库.概览())
    } catch {
      设模型概览(null)
    }
  }
  const 刷新本地 = async () => {
    try {
      设本地概览(await 桥.本地模型.概览())
    } catch {
      设本地概览(null)
    }
  }
  const 刷新权限 = async () => {
    try {
      设权限项(await 桥.工具权限.清单())
    } catch {
      设权限项([])
    }
  }
  const 刷新应用 = async () => {
    try {
      设应用信息值(await 桥.系统.应用信息())
    } catch {
      设应用信息值(null)
    }
  }
  const 刷新数据根 = async () => {
    try {
      设数据根值(await 桥.系统.数据根信息())
    } catch {
      设数据根值(null)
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
      if (选项.页 && 导航项们.some((项) => 项.id === 选项.页)) 设页(选项.页 as 设置页)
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

  const 搜索词 = 搜索.trim().toLowerCase()
  const 搜索结果 = 搜索词
    ? 设置索引.filter((项) => `${项.名} ${项.页} ${项.关键词}`.toLowerCase().includes(搜索词))
    : []

  const 渲染页 = () => {
    if (!设置值) return <div className="x-设置空">正在读取设置…</div>
    const 公共 = { 设: 设置值, 保存, 提示: 提示信息, 去页: 设页 }
    switch (页) {
      case '通用':
        return <通用页 {...公共} />
      case '外观':
        return <外观页 {...公共} 系统深色={系统深色} />
      case '快捷键':
        return <快捷键页 {...公共} />
      case '个性化':
        return <个性化页 {...公共} />
      case '记忆与进化':
        return <记忆页 {...公共} />
      case '智能体':
        return <智能体页 {...公共} />
      case '能力中心':
        return <能力页 {...公共} />
      case '运行环境':
        return <运行环境页 {...公共} />
      case '模型':
        return <模型页 {...公共} 概览={模型概览} 本地={本地概览} 刷新模型={刷新模型} 刷新本地={刷新本地} 初始模型id={定位模型id} />
      case '数据管理':
        return <数据页 {...公共} 应用={应用信息值} 数据根={数据根值} 刷新数据={async () => { await 刷新数据根(); await 刷新应用() }} />
      case '应用管理':
        return <应用页 {...公共} 应用={应用信息值} 刷新应用={刷新应用} />
      case '安全中心':
        return <安全页 {...公共} 权限项={权限项} 刷新权限={刷新权限} />
    }
  }

  return (
    <div className="x-设置窗">
      <液态光景 />
      <header className="x-设置窗头">
        <div className="x-设置窗牌">
          <span className="x-设置窗标">神识</span>
          <span className="x-设置窗题">设置</span>
        </div>
        <div className="x-设置窗钮组">
          <button type="button" className="x-窗口钮" aria-label="最小化" onClick={() => void 桥.系统.窗口控制.最小化()}>─</button>
          <button type="button" className="x-窗口钮" aria-label="关闭设置" onClick={() => void 桥.设置窗口.关闭()}>✕</button>
        </div>
      </header>

      <div className="x-设置窗体">
        <aside className="x-设置侧">
          <div className="x-设置侧头">
            <span className="x-设置侧标">设置</span>
          </div>
          <div className="x-设置搜索">
            <span className="x-设置搜索图" aria-hidden="true">⌕</span>
            <input
              value={搜索}
              placeholder="搜索设置项"
              aria-label="搜索设置项"
              onChange={(事件) => 设搜索(事件.target.value)}
            />
            {搜索 ? <button type="button" className="x-设置搜索清" onClick={() => 设搜索('')}>✕</button> : null}
          </div>

          {搜索词 ? (
            <div className="x-设置搜索结果">
              <span className="x-设置搜索标">找到 {搜索结果.length} 项</span>
              {搜索结果.length === 0 ? (
                <div className="x-设置空">没有匹配的设置项</div>
              ) : (
                搜索结果.map((项) => (
                  <button
                    key={`${项.页}-${项.名}`}
                    type="button"
                    className="x-设置搜索项"
                    onClick={() => {
                      设页(项.页)
                      设搜索('')
                    }}
                  >
                    <span>{项.名}</span>
                    <span>{项.页}</span>
                  </button>
                ))
              )}
            </div>
          ) : (
            <>
              {组顺序.map((组) => (
                <div key={组} className="x-设置组">
                  <span className="x-设置组名">{组}</span>
                  {导航项们.filter((项) => 项.组 === 组).map((项) => (
                    <button
                      key={项.id}
                      type="button"
                      className="x-设置导航项"
                      data-选={页 === 项.id ? '是' : '否'}
                      onClick={() => 设页(项.id)}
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
            </>
          )}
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
  )
}



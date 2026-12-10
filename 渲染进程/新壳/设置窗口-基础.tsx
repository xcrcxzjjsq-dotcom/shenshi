/**
 * 主窗口内的全窗口设置页。
 *
 * 不再创建独立 BrowserWindow：设置覆盖主内容并保留底层页面；
 * 左侧导航 + 右侧内容区，所有修改即时保存并广播。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import { 卡, 行, 开关钮, 选择框, 分段, 读设置缓存, 写设置缓存, 读设置路径, 逐项默认上下文, 文本设置, 数字设置, 密钥设置, 写路径补丁 } from './设置/零件'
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
  版本事件,
  界面主题
} from '../../共享/类型'
import { 模型中枢页 } from './模型中枢页'
import { 对话流设置 } from './对话流页'
import type { MCP连接日志项 } from '../../共享/推理'


import { 页面属性, 应用字号, 当前字号, 实际主题 } from './设置窗口-共享'

export function 通用页(属性: 页面属性) {
  const 设 = 属性.设
  const [字号, 设字号] = useState(当前字号())
  const 常 = 设.自有网关.常规
  const 部分 = 属性.部分
  const 是 = (名: string) => !部分 || 部分 === 名

  // 设置被外部改动（如「恢复本页」）时，让分段与真实配置保持一致
  useEffect(() => 设字号(设.界面字号 || '标准'), [设.界面字号])

  const 改常规 = (补丁: Partial<typeof 常>) =>
    属性.保存({ 自有网关: { ...设.自有网关, 常规: { ...常, ...补丁 } } })

  const 代理模式 = 设.网络代理模式 || (String(设.网络代理 || '').trim() ? '手动' : '直连')

  return (
    <>
      {是('界面与传音') ? (
        <>
      <卡 标题="界面" 说明="本机界面字号缩放，保存后即时生效。">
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
                void (async () => {
                  设字号(值)
                  应用字号(值)
                  await 属性.保存({ 界面字号: 值 as 应用设置['界面字号'] }, '字体大小已即时生效')
                })()
              }}
            />
          }
        />
      </卡>

      <卡 标题="传音" 说明="系统传音、提示音和提醒分类；与对话侧栏「收件箱」里的消息汇总同源。" 右={
        <button
          type="button"
          className="x-按钮 x-小钮"
          onClick={async () => {
            try {
              const 结果 = await 桥.系统.测试通知()
              属性.提示(结果.ok ? '成功' : '错误', 结果.message || (结果.ok ? '测试传音已发送' : '传音发送失败'))
            } catch (错误) {
              属性.提示('错误', 错误文本(错误))
            }
          }}
        >
          发送测试传音
        </button>
      }>
        <行
          标题="显示传音"
          说明="任务完成、失败与定时提醒会走系统传音。"
          控件={<开关钮 开={Boolean(常.显示通知)} 改={(值) => void 改常规({ 显示通知: 值 })} />}
        />
        <行
          标题="传音声音"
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
              改={(值) => void 改常规({ 通知声音: 值 as 应用设置['自有网关']['常规']['通知声音'] })}
            />
          }
        />
      </卡>
        </>
      ) : null}

      {是('后台与网络') ? (
        <>
      <卡 标题="后台运行" 说明="锁屏、休眠和开机启动；只影响本机运行方式，不改对话逻辑。">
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
      </卡>

      <卡
        标题="网络连接"
        说明="代理立即应用到所有窗口与内嵌浏览器；本机与内网默认绕过，不会把网关流量送进代理。"
        右={
          <button
            type="button"
            className="x-按钮 x-小钮"
            onClick={async () => {
              try {
                const 结果 = await 桥.系统.网络自检()
                属性.提示(结果.ok ? '成功' : '错误', 结果.message)
              } catch (错误) {
                属性.提示('错误', 错误文本(错误))
              }
            }}
          >
            连接自检
          </button>
        }
      >
        <行
          标题="网络代理"
          说明="直连不走代理；系统代理读取 Windows 设置；手动可填 http://、https:// 或 socks5:// 地址。"
          控件={
            <div className="x-列组">
              <分段
                值={代理模式}
                选项={[
                  { 值: '直连', 名: '直连' },
                  { 值: '跟随系统', 名: '系统代理' },
                  { 值: '手动', 名: '手动' }
                ]}
                改={(值) => void 属性.保存({ 网络代理模式: 值 as 应用设置['网络代理模式'] })}
              />
              {代理模式 === '手动' ? (
                <文本设置
                  值={String(设.网络代理 || '')}
                  占位="http://127.0.0.1:7890 或 socks5://127.0.0.1:1080"
                  宽={300}
                  保存={(值) => void 属性.保存({ 网络代理: 值.trim(), 网络代理模式: '手动' })}
                />
              ) : null}
            </div>
          }
        />
        {代理模式 !== '直连' ? (
          <>
            <行
              标题="代理绕过"
              说明="逗号分隔；支持 localhost、127.0.0.1、10.*、192.168.* 这类通配写法。"
              控件={
                <文本设置
                  值={String(设.网络代理绕过 || '')}
                  占位="localhost,127.0.0.1,192.168.*"
                  宽={320}
                  保存={(值) => void 属性.保存({ 网络代理绕过: 值.trim() })}
                />
              }
            />
            <行
              标题="连接超时（秒）"
              说明="代理握手与请求的最长等待；超时后本轮按失败处理，不会静默改走直连。"
              控件={
                <数字设置
                  值={Math.round(Number(设.网络代理超时毫秒 || 8000) / 1000)}
                  最小={1}
                  最大={120}
                  宽={76}
                  保存={(值) => void 属性.保存({ 网络代理超时毫秒: Math.round(值 * 1000) })}
                />
              }
            />
          </>
        ) : null}
      </卡>
        </>
      ) : null}

    </>
  )
}

/* ------------------------------ 个性化 ------------------------------ */

export function 个性化页(属性: 页面属性 & { 系统深色: boolean }) {
  const 主题 = 属性.设.主题 === '深色' ? '深色' : '浅色'
  const 部分 = 属性.部分
  const 是 = (名: string) => !部分 || 部分 === 名
  const 实际 = 实际主题(主题, 属性.系统深色)
  const 选项: { 值: 界面主题; 名: string; 说明: string }[] = [
    { 值: '浅色', 名: '浅色', 说明: '纯白画布与白色面板，靛蓝信号色；参照 OpenClaw Companion 的克制配色。' },
    { 值: '深色', 名: '深色', 说明: '石墨黑画布、低对比边界，夜间几乎不发光。' }
  ]
  const 开关 = (
    标题: string,
    说明: string,
    键: '界面圆角' | '界面动画' | '界面阴影' | 'Mica效果' | '透明效果',
    风险?: string
  ) => (
    <行
      标题={标题}
      说明={说明}
      控件={
        <开关钮
          开={Boolean(属性.设[键])}
          改={(值) => {
            void (async () => {
              const 补丁: Partial<应用设置> = { [键]: 值 }
              let 附加 = ''
              if (键 === '透明效果' && 值) {
                补丁.Mica效果 = false
                if (属性.设.Mica效果) 附加 = '，已关闭 Mica，重启后透明生效'
              }
              if (键 === 'Mica效果' && 值) {
                补丁.透明效果 = false
                if (属性.设.透明效果) 附加 = '，已关闭透明效果'
              }
              await 属性.保存(补丁, `${标题}已${值 ? '开启' : '关闭'}${附加}${风险 && 值 ? `，${风险}` : ''}`)
            })()
          }}
        />
      }
    />
  )
  return (
    <>
      {是('主题') ? (
      <卡 标题="主题" 说明="只保留浅色与深色两套；浅色底色为纯白，深色为石墨黑。">
        <div className="x-主题网格 x-个性主题">
          {选项.map((项) => (
            <button
              key={项.值}
              type="button"
              className="x-主题卡 x-个性主题卡"
              data-选={主题 === 项.值 ? '是' : '否'}
              data-明暗={项.值 === '深色' ? '深' : '浅'}
              title={项.说明}
              onClick={async () => {
                await 属性.保存({ 主题: 项.值 }, `主题已切换为${项.名}`)
              }}
            >
              <span className={`x-主题预览 x-个性预览 x-主题预览-${项.值}`}>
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
              {主题 === 项.值 ? <span className="x-主题选中">当前</span> : null}
            </button>
          ))}
        </div>
        <div className="x-设置注释">
          <span>当前实际显示：{实际}；主题与下面的开关都会立即写入本机设置并同步到所有窗口。</span>
        </div>
      </卡>
      ) : null}

      {是('界面效果') ? (
      <卡 标题="界面效果" 说明="五项独立开关，按机器性能与偏好取舍；透明与 Mica 互斥，开启一项会自动关闭另一项。">
        {开关('界面圆角', '面板、卡片、输入框与浮层使用圆角；关闭后全部改为直角。', '界面圆角')}
        {开关('界面动画', '过渡、呼吸点与悬停微动效；关闭后立即切换，不再有动画。', '界面动画')}
        {开关('界面阴影', '卡片与浮层的投影；关闭后只保留一像素分隔线，界面更平。', '界面阴影')}
        {开关('透明效果', '窗口与主要面板显示半透明，透出桌面；立即生效，可与深色或浅色主题叠加。', '透明效果')}
        {开关('Mica 效果', '为焦点窗口启用 Windows 11 Mica 背景材质；窗口会改为不透明，需重启神识。', 'Mica效果', '重启后生效')}
      </卡>
      ) : null}
    </>
  )
}

/* ------------------------------ 快捷键 ------------------------------ */

export function 快捷键页(属性: 页面属性) {
  const 常 = 属性.设.自有网关.常规
  const 快捷键 = 属性.设.快捷键
  const 部分 = 属性.部分
  const 是 = (名: string) => !部分 || 部分 === 名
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

  // 页面级「恢复本页」也会改热键，保存后等主进程重注册结束再刷新状态
  useEffect(() => {
    const 刷新 = () => window.setTimeout(() => void 刷新注册态(), 500)
    window.addEventListener('神识:设置已保存', 刷新)
    return () => window.removeEventListener('神识:设置已保存', 刷新)
  }, [])

  const 改热键 = async (名称: keyof 快捷键设置, 键: string) => {
    await 属性.保存({ 快捷键: { ...快捷键, [名称]: 键 } })
    window.setTimeout(() => void 刷新注册态(), 500)
  }

  const 必填项: Array<{ 名称: keyof 快捷键设置; 标题: string; 说明: string }> = [
    { 名称: '主窗口', 标题: '呼出 / 隐藏主窗口', 说明: '主窗口隐藏时也能从系统级唤出。' },
    { 名称: '语音输入', 标题: '语音输入', 说明: '呼出主窗口并直接开始录音。' },
    { 名称: '打开设置', 标题: '打开设置', 说明: '从主窗口打开设置页。' },
    { 名称: '快速提问', 标题: '快速提问', 说明: '不打开主窗口，直接弹出轻量提问框；默认 Ctrl+Alt+Q，点「清除」置空即不注册。' }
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
      {是('全局热键') ? (
        <>
      <卡 标题="全局热键" 说明="关闭后所有系统级快捷键立即注销；窗口内 Enter / Shift+Enter 不受影响。">
        <行
          标题="启用全局热键"
          说明="由主进程注册，保存后立即生效；冲突会显示在下方状态里。"
          控件={
            <开关钮
              开={Boolean(常.全局热键)}
              改={(值) => void 属性.保存({ 自有网关: { ...属性.设.自有网关, 常规: { ...常, 全局热键: 值 } } })}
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
          说明="恢复 Ctrl+Alt+Space、Ctrl+Alt+Shift+V、Ctrl+Alt+; 与 Ctrl+Alt+Q。"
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
                    快速提问: 'Ctrl+Alt+Q'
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
        </>
      ) : null}
      {是('对话内快捷键') ? (
      <卡 标题="对话内快捷键" 说明="这些按键随所在页面生效，不注册到系统；全部与输入框焦点或对应容器绑定。">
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
            <span className="x-设置行说明">不想发送时换行；Alt+Enter 与 Ctrl+J 等价。</span>
          </div>
          <kbd className="x-键帽">Shift + Enter</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">全局搜索</span>
            <span className="x-设置行说明">随时唤起搜索，可搜页面、设置、会话正文、文件与模型。</span>
          </div>
          <kbd className="x-键帽">Ctrl + K</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">调出上一条提问</span>
            <span className="x-设置行说明">光标在输入框首行时按上方向键，可回填历史提问。</span>
          </div>
          <kbd className="x-键帽">↑</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">浮层上下选择</span>
            <span className="x-设置行说明">输入 # 选上下文、/ 选动作、@ 选技能或连接器时，用方向键移动高亮，Enter 确认。</span>
          </div>
          <kbd className="x-键帽">↑ ↓ + Enter</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">追问加入队列</span>
            <span className="x-设置行说明">当前会话仍在生成且有草稿时，Tab 直接把追问排进队列。</span>
          </div>
          <kbd className="x-键帽">Tab</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">清空 @ 浮层</span>
            <span className="x-设置行说明">@ 提及浮层打开时，Tab 清空已输入的上下文并重新聚焦输入框。</span>
          </div>
          <kbd className="x-键帽">Tab</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">画布撤销 / 重做</span>
            <span className="x-设置行说明">画布打开期间生效，互不影响对话输入。</span>
          </div>
          <kbd className="x-键帽">Ctrl + Z / Ctrl + Shift + Z</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">保存编辑中的文件</span>
            <span className="x-设置行说明">编码页编辑器内保存当前文件，与工具栏保存按钮一致。</span>
          </div>
          <kbd className="x-键帽">Ctrl + S</kbd>
        </div>
        <div className="x-快捷键行">
          <div>
            <span className="x-设置行标题">关闭弹层 / 菜单</span>
            <span className="x-设置行说明">对话浮层、菜单、弹窗与全局搜索框的通用退出键。</span>
          </div>
          <kbd className="x-键帽">Esc</kbd>
        </div>
      </卡>
      ) : null}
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



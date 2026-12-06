/**
 * 主窗口内的设置抽屉。
 *
 * 不再创建独立 BrowserWindow：设置从主窗口右侧滑入，覆盖主内容但保留底层页面；
 * 左侧三组导航 + 右侧内容区，所有修改即时保存并广播。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import { 卡, 行, 开关钮, 选择框, 分段, 读设置缓存, 写设置缓存, 读设置路径, 逐项默认上下文, 数字设置, 文本设置, 密钥设置, 写路径补丁 } from './设置/零件'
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
  规范条目,
  界面主题
} from '../../共享/类型'
import { 模型中枢页 } from './模型中枢页'
import { 对话流设置 } from './对话流页'
import type { MCP连接日志项 } from '../../共享/推理'


import { 页面属性, 应用字号, 当前字号, 动效偏好, 当前动效偏好, 应用动效偏好, 实际主题 } from './设置窗口-共享'

export function 通用页(属性: 页面属性) {
  const 设 = 属性.设
  const [字号, 设字号] = useState(当前字号())
  const 常 = 设.开放爪.常规

  // 设置被外部改动（如「恢复本页」）时，让分段与真实配置保持一致
  useEffect(() => 设字号(设.界面字号 || '标准'), [设.界面字号])

  const 改常规 = (补丁: Partial<typeof 常>) =>
    属性.保存({ 开放爪: { ...设.开放爪, 常规: { ...常, ...补丁 } } })

  const 代理模式 = 设.网络代理模式 || (String(设.网络代理 || '').trim() ? '手动' : '直连')

  return (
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
                设字号(值)
                应用字号(值)
                void 属性.保存({ 界面字号: 值 as 应用设置['界面字号'] })
                属性.提示('成功', '字体大小已即时生效')
              }}
            />
          }
        />
      </卡>

      <卡 标题="传音" 说明="系统传音、提示音和提醒分类；与「编排 → 传音」里的消息汇总同源。" 右={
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
              改={(值) => void 改常规({ 通知声音: 值 as 应用设置['开放爪']['常规']['通知声音'] })}
            />
          }
        />
      </卡>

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

      <卡 标题="网络连接" 说明="代理立即应用；只有手动模式才显示地址输入。">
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

    </>
  )
}

/* ------------------------------ 外观 ------------------------------ */

export function 外观页(属性: 页面属性 & { 系统深色: boolean }) {
  const 主题 = 属性.设.主题 === '动态' ? '跟随系统' : 属性.设.主题
  const 实际 = 实际主题(主题, 属性.系统深色)
  const [动效, 设动效] = useState<动效偏好>(当前动效偏好())
  const 动效说明: Record<动效偏好, string> = {
    跟随系统: '遵循 Windows 的减少动态设置；系统限制动效时关闭过渡。',
    始终开启: '保留界面过渡与微动效；低配设备仍会自动降级。',
    省电: '停止全部过渡与环境光，适合集显与远程桌面。'
  }
  const 常 = 属性.设.开放爪.常规
  const [图库, 设图库] = useState<Record<string, string>>({})
  useEffect(() => {
    let 作废 = false
    const 名们 = ['脑波团子', '鹿角持灯', '御剑萌娘', '画符萌娘']
    void Promise.all(名们.map(async (名) => [名, (await 桥.系统.伙伴形象(名)).图] as const))
      .then((对) => {
        if (!作废) 设图库(Object.fromEntries(对))
      })
      .catch(() => {})
    return () => { 作废 = true }
  }, [])
  const 选项: { 值: 界面主题; 名: string; 说明: string }[] = [
    { 值: '浅色', 名: '浅色', 说明: '冷白画布、纯白卡片与钴蓝信号色。' },
    { 值: '深色', 名: '深色', 说明: '石墨黑画布、低对比边界与高对比文字。' },
    { 值: '跟随系统', 名: '跟随系统', 说明: '随 Windows 明暗自动切换，保持同一套版式。' },
    { 值: '青竹', 名: '青竹', 说明: '雾绿底、竹青强调，久看不累。' },
    { 值: '暖砂', 名: '暖砂', 说明: '米杏底色、赭石强调，偏纸感阅读。' },
    { 值: '雾蓝', 名: '雾蓝', 说明: '灰蓝冷调，适合长时间写代码。' },
    { 值: '墨玉', 名: '墨玉', 说明: '深墨绿暗色，夜里几乎不发光。' },
    { 值: '夜昙', 名: '夜昙', 说明: '深紫黑暗色，只剩文字与线条。' }
  ]
  return (
    <>
      <卡 标题="主题与外观" 说明="八套配色共用同一套版式；跟随系统会随 Windows 明暗自动切换。">
        <div className="x-主题网格">
        {选项.map((项) => (
          <button
            key={项.值}
            type="button"
            className="x-主题卡"
            data-选={主题 === 项.值 ? '是' : '否'}
            title={项.说明}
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
            {主题 === 项.值 ? <span className="x-主题选中">当前</span> : null}
          </button>
        ))}
      </div>
      <div className="x-设置注释">
        <span>当前实际显示：{实际}；跟随系统时随 Windows 明暗自动同步。</span>
      </div>
      </卡>
      <卡 标题="动态效果" 说明="选择界面过渡与环境光的强度；省电模式适合集显、远程桌面或长时间阅读。">
        <行
          标题="动画强度"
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
      </卡>
      <卡 标题="桌面伙伴" 说明="在桌面显示悬浮的小助手，可拖动、单击进入对话；缩放范围 60–160。">
        <行
          标题="启用桌面伙伴"
          说明={常.桌面伙伴 ? '已开启，关闭后悬浮窗立即隐藏。' : '关闭状态；开启后出现在屏幕右下角。'}
          控件={
            <开关钮
              开={Boolean(常.桌面伙伴)}
              改={(值) => {
                void 属性.保存({ 开放爪: { ...属性.设.开放爪, 常规: { ...常, 桌面伙伴: 值 } } })
                void 桥.系统.设置桌宠(值, Number(常.桌面伙伴缩放) || 100, 常.桌面伙伴形象)
              }}
            />
          }
        />
        <行
          标题="伙伴形象"
          说明="五个形象随时可换，切换后悬浮窗立刻重绘。"
          控件={
            <div className="x-伙伴挑选">
              {(['默认', '脑波团子', '鹿角持灯', '御剑萌娘', '画符萌娘'] as const).map((名) => (
                <button
                  key={名}
                  type="button"
                  className="x-伙伴项"
                  data-选={常.桌面伙伴形象 === 名 ? '是' : '否'}
                  title={名 === '默认' ? '默认：识字号灵球' : 名}
                  onClick={() => {
                    void 属性.保存({ 开放爪: { ...属性.设.开放爪, 常规: { ...常, 桌面伙伴形象: 名 } } })
                    void 桥.系统.设置桌宠(Boolean(常.桌面伙伴), Number(常.桌面伙伴缩放) || 100, 名)
                  }}
                >
                  {名 === '默认' || !图库[名] ? (
                    <span className="x-伙伴球" data-默认={名 === '默认' ? '是' : '否'}>{名 === '默认' ? '识' : ''}</span>
                  ) : (
                    <img className="x-伙伴图" src={图库[名]} alt={名} draggable={false} />
                  )}
                  <span className="x-伙伴名">{名}</span>
                </button>
              ))}
            </div>
          }
        />
        <行
          标题="悬浮窗缩放"
          说明="百分比，影响桌宠大小；100 为标准尺寸。"
          控件={
            <数字设置
              值={Number(常.桌面伙伴缩放)}
              最小={60}
              最大={160}
              保存={(值) => {
                void 属性.保存({ 开放爪: { ...属性.设.开放爪, 常规: { ...常, 桌面伙伴缩放: 值 } } })
                void 桥.系统.设置桌宠(Boolean(常.桌面伙伴), 值, 常.桌面伙伴形象)
              }}
            />
          }
        />
      </卡>
    </>
  )
}

/* ------------------------------ 快捷键 ------------------------------ */

export function 快捷键页(属性: 页面属性) {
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
    { 名称: '打开设置', 标题: '打开设置', 说明: '从主窗口右侧打开设置抽屉。' },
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

/* ------------------------------ 记忆与进化 ------------------------------ */

/* ------------------------------ 专属规范 ------------------------------ */

export function 规范卡() {
  const [列表, 设列表] = useState<规范条目[]>([])
  const [草稿, 设草稿] = useState('')
  const [忙, 设忙] = useState(false)
  const [消息, 设消息] = useState('')
  const [错误, 设错误] = useState('')

  const 刷新 = async () => {
    try {
      设列表(await 桥.规范.列表())
    } catch (错) {
      设错误(错误文本(错))
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  const 添加 = async () => {
    const 内容 = 草稿.trim()
    if (!内容) {
      设错误('先写一条规范再点加入')
      return
    }
    设忙(true)
    设错误('')
    设消息('')
    try {
      const 结果 = await 桥.规范.新增(内容)
      设消息(
        结果.变更 === '新增' ? '已加入规范，下一轮对话起生效' : 结果.变更 === '合并' ? '已有近似规范，已合并成一条' : '这条规范已经存在'
      )
      if (结果.变更 !== '重复') 设草稿('')
      await 刷新()
    } catch (错) {
      设错误(错误文本(错))
    } finally {
      设忙(false)
    }
  }

  const 切启用 = async (项: 规范条目, 开: boolean) => {
    try {
      await 桥.规范.更新(项.id, { 启用: 开 })
      await 刷新()
    } catch (错) {
      设错误(错误文本(错))
    }
  }

  const 删一条 = async (项: 规范条目) => {
    const 同意 = await 确认(`删除这条规范？删除后它不再影响 AI 的默认做法。\n\n${项.content}`, {
      危险: true,
      确认文字: '删除'
    })
    if (!同意) return
    try {
      await 桥.规范.删除(项.id)
      设消息('已删除')
      await 刷新()
    } catch (错) {
      设错误(错误文本(错))
    }
  }

  const 启用数 = 列表.filter((项) => 项.enabled).length

  return (
    <卡
      标题="专属规范"
      说明="你定下的长期做事规则。启用中的规范会作为常驻规则写进每一轮提示词，AI 默认照做；与安全、权限、项目规则冲突时以后者为准。"
      右={
        <div className="x-授权头钮">
          <span className="x-小字">{列表.length ? `启用 ${启用数} / 共 ${列表.length}` : '暂无规范'}</span>
          <button type="button" className="x-按钮 x-小钮" disabled={忙} onClick={() => void 刷新()}>
            刷新
          </button>
        </div>
      }
    >
      {消息 ? (
        <div className="x-设置读取提示" data-态="成">
          <span>{消息}</span>
        </div>
      ) : null}
      {错误 ? (
        <div className="x-设置读取提示" data-态="错">
          <span>{错误}</span>
        </div>
      ) : null}
      <div className="x-规范新增">
        <input
          className="x-设置输入"
          value={草稿}
          maxLength={80}
          placeholder="例如：回答先给结论；所有代码注释用中文；不要复述我的原话"
          onChange={(事件) => 设草稿(事件.target.value)}
          onKeyDown={(事件) => {
            if (事件.key === 'Enter') void 添加()
          }}
        />
        <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={忙} onClick={() => void 添加()}>
          加进规范
        </button>
      </div>
      <div className="x-审计列表">
        {列表.length === 0 ? (
          <div className="x-设置空">
            还没有规范。你可以手动加，也可以直接用平常的语气提要求（“以后…”“一律…”“不要…”“叫我…”），命中后会由模型压成一条规范自动进这里。
          </div>
        ) : (
          列表.map((项) => (
            <div key={项.id} className="x-规范行" data-停={项.enabled ? '否' : '是'}>
              <span className="x-规范文" title={项.content}>
                {项.content}
                <em>
                  {项.source || '用户'} · 已下发 {项.hitCount} 次
                </em>
              </span>
              <span className="x-版本钮">
                <开关钮 开={项.enabled} 改={(值) => void 切启用(项, 值)} />
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 删一条(项)}>
                  删除
                </button>
              </span>
            </div>
          ))
        )}
      </div>
    </卡>
  )
}


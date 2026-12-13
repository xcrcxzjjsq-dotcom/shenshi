/**
 * 主窗口内的 Windows 11 设置式全窗口。
 *
 * 不创建独立 BrowserWindow：设置覆盖主窗口全部内容，顶部是返回/标题/居中搜索，
 * 左侧账户与扁平导航，右侧页面标题 + 卡内标题的白色分组卡；所有修改即时保存并广播。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import { 卡, 行, 开关钮, 选择框, 分段, 读设置缓存, 写设置缓存, 读设置路径, 逐项默认上下文, 数字设置, 文本设置, 密钥设置, 写路径补丁 } from './设置/零件'
import { 设置图标, type 设置图标名 } from './设置/图标'
import { 本地工具卡, 自改造卡 } from './设置/服务卡'
import { 错误文本 } from './反馈'
import { 忽略全局键 } from './按键范围'
import { 确认 } from '../组件/确认框'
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
} from '../../共享/类型'
import { 对话流设置 } from './对话流页'
import type { MCP连接日志项 } from '../../共享/推理'


import { 通用页, 个性化页, 快捷键页 } from './设置窗口-基础'
import { 智能体页 } from './设置窗口-智能'
import { 数据页, 应用页 } from './设置窗口-数据'
import { 知识库设置页 } from './设置窗口-知识库'
import { 模型组件页 } from './设置窗口-模型组件'
import { 运行环境页, 安全页 } from './设置窗口-安全环境'
import { 路由页 } from './设置窗口-路由'
import { 设置主页 } from './设置窗口-主页'
import { 模型中枢页 } from './模型中枢页'
import { 二级页列表 } from './设置/二级页'
import { 神识标识 } from './神识标识'
import { 设置索引 as 内置设置索引 } from './设置索引'
import { 设置页, 解析设置位置, 二级页表, 导航项们, 组顺序, 页显示名, 页说明, 页所属组, 应用字号, 当前字号, 实际主题, 取皮肤, 页面默认键, 行默认键, 取路径值, 设置位置串, type 设置位置 } from './设置窗口-共享'
export { 设置索引 } from './设置窗口-安全环境'

/** 左侧导航图标：与页面语义一一对应，取不到名字时退回圆点 */
const 导航图标: Record<string, 设置图标名> = {
  主页: '主页',
  通用: '通用',
  个性化: '个性化',
  快捷键: '快捷键',
  对话: '对话',
  智能体: '智能体',
  权限: '运行环境',
  云模型: '模型',
  本地AI: '模型',
  模型组件: '模型',
  网关: '模型',
  知识库: '数据',
  运行环境: '运行环境',
  数据: '数据'
}

export function 设置窗口(属性: {
  初始页?: string
  初始模型id?: string
  on关闭?: () => void
}) {
  const 抽屉引用 = useRef<HTMLDivElement>(null)
  const 设置滚动引用 = useRef<HTMLDivElement>(null)
  const 主引用 = useRef<HTMLElement>(null)
  const 窄钮引用 = useRef<HTMLButtonElement>(null)
  const 前焦点 = useRef<HTMLElement | null>(null)
  /** 设置页的返回栈与滚动记忆：按路径键保存，返回时恢复原位置。 */
  const 历史栈 = useRef<设置位置[]>([])
  const 滚动记忆 = useRef<Record<string, number>>({})
  const 缓存位置 = 解析设置位置(读设置缓存('x-设置页-W11', ''))
  const 初始位置 = 解析设置位置(属性.初始页) || 缓存位置 || { 页: '主页', 子页: '' }
  const [页, 设页] = useState<设置页>(初始位置.页)
  const [子页, 设子页] = useState(初始位置.子页)
  const [窄屏, 设窄屏] = useState(() => window.matchMedia?.('(max-width: 900px)').matches ?? false)
  const [窄导航开, 设窄导航开] = useState(false)
  const 窄导航开引用 = useRef(false)
  窄导航开引用.current = 窄导航开
  const [设置值, 设设置值] = useState<应用设置 | null>(null)
  const [默认设置值, 设默认设置值] = useState<应用设置 | null>(null)
  const [设置读取中, 设设置读取中] = useState(true)
  const [设置读取错误, 设设置读取错误] = useState('')
  const [朗读状态, 设朗读状态] = useState<语音合成状态 | null>(null)
  const [应用信息值, 设应用信息值] = useState<应用信息 | null>(null)
  const [应用读取错误, 设应用读取错误] = useState('')
  const [数据根值, 设数据根值] = useState<数据根信息 | null>(null)
  const [数据根读取错误, 设数据根读取错误] = useState('')
  const [定位模型id, 设定位模型id] = useState(String(属性.初始模型id || ''))
  const [系统深色, 设系统深色] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
  const [提示, 设提示] = useState<{ 类型: '成功' | '错误'; 文本: string } | null>(null)
  const [搜索, 设搜索] = useState('')
  const 当前子页 = 二级页表[页].find((项) => 项.id === 子页) || null
  /** 给事件回调和异步深链读取的当前值，避免空依赖 effect 捕获初始页。 */
  const 当前位置引用 = useRef<设置位置>(初始位置)
  当前位置引用.current = { 页, 子页 }
  const 位置键 = (位置: 设置位置): string => 设置位置串(位置)
  const 记当前滚动 = () => {
    if (!设置滚动引用.current) return
    滚动记忆.current[位置键(当前位置引用.current)] = 设置滚动引用.current.scrollTop
  }
  const 开窄导航 = () => {
    设窄导航开(true)
    window.setTimeout(() => {
      抽屉引用.current?.querySelector<HTMLElement>('.x-设置导航项[data-选="是"]')?.focus()
    }, 0)
  }
  const 关窄导航 = (还焦 = true) => {
    设窄导航开(false)
    if (还焦) window.setTimeout(() => 窄钮引用.current?.focus(), 0)
  }
  const 跳转位置 = (目标: 设置位置) => {
    const 当前 = 当前位置引用.current
    if (当前.页 === 目标.页 && 当前.子页 === 目标.子页) return
    记当前滚动()
    历史栈.current.push(当前)
    if (历史栈.current.length > 50) 历史栈.current.shift()
    设页(目标.页)
    设子页(目标.子页)
  }
  const 搜索词 = 搜索.trim().toLowerCase()
  const 搜索条 = new Map<string, { 页: 设置页; 子页: string; 名: string; 说明: string; 池: string; 命中?: string }>()
  const 记搜索条 = (条: { 页: 设置页; 子页: string; 名: string; 说明: string; 池: string; 命中?: string }) => {
    const 键 = `${条.页}:${条.子页}:${条.名}`
    if (!搜索条.has(键)) 搜索条.set(键, 条)
  }
  for (const 项 of 导航项们) {
    const 组 = 页所属组(项.id)
    const 页名 = 项.显示名 || 项.id
    记搜索条({
      页: 项.id,
      子页: '',
      名: 页名,
      说明: `${组} · ${项.说明}`,
      池: [项.id, 页名, 项.说明, 组, ...项.关键词].join(' ').toLowerCase()
    })
    for (const 子 of 二级页表[项.id]) {
      记搜索条({
        页: 项.id,
        子页: 子.id,
        名: 子.名,
        说明: `${组} · ${页名} · ${子.说明}`,
        池: `${项.id} ${页名} ${子.名} ${子.说明} ${组} ${(子.关键词 || []).join(' ')} ${项.关键词.join(' ')}`.toLowerCase()
      })
    }
  }
  for (const 项 of 内置设置索引) {
    const 子 = 项.子页 ? 二级页表[项.页].find((候选) => 候选.id === 项.子页 || 候选.名 === 项.子页) : null
    记搜索条({
      页: 项.页,
      子页: 子?.id || '',
      名: 项.名,
      说明: `设置 · ${页显示名(项.页)}${子 ? ` · ${子.名}` : ''}`,
      池: `${项.名} ${项.页} ${项.子页 || ''} ${项.关键词} ${页所属组(项.页)}`.toLowerCase(),
      命中: 项.名
    })
  }
  const 搜索评分 = (条: { 名: string }) => {
    const 名 = 条.名.toLowerCase()
    if (名 === 搜索词) return 0
    if (名.startsWith(搜索词)) return 1
    if (名.includes(搜索词)) return 2
    return 3
  }
  const 搜索结果 = 搜索词
    ? Array.from(搜索条.values())
        .filter((条) => 条.池.includes(搜索词))
        .sort((甲, 乙) => 搜索评分(甲) - 搜索评分(乙) || 甲.名.length - 乙.名.length)
        .slice(0, 8)
    : []

  /** 搜索结果落到三级行后，滚动到最近的同名文本并短暂高亮。 */
  const 定位搜索行 = (词: string, 剩余重试 = 10) => {
    const 目标 = 词.trim()
    const 容器 = 设置滚动引用.current
    if (!目标 || !容器) return
    const 候选 = Array.from(容器.querySelectorAll<HTMLElement>('*')).filter(
      (节点) => !节点.children.length && (节点.textContent || '').trim() === 目标
    )
    if (!候选.length) {
      if (剩余重试 > 0) window.setTimeout(() => 定位搜索行(词, 剩余重试 - 1), 120)
      return
    }
    const 最近 = 候选.sort((甲, 乙) => (甲.textContent || '').length - (乙.textContent || '').length)[0]
    const 行 = 最近.closest<HTMLElement>('.x-行, .x-设置行, .x-设置卡, button, article, .x-组') || 最近
    const 容器边 = 容器.getBoundingClientRect()
    const 行边 = 行.getBoundingClientRect()
    容器.scrollTop += 行边.top - 容器边.top - 容器.clientHeight / 2 + 行边.height / 2
    行.classList.remove('x-定位高亮')
    void 行.offsetWidth
    行.classList.add('x-定位高亮')
    window.setTimeout(() => 行.classList.remove('x-定位高亮'), 2400)
  }
  const 选中搜索结果 = (条: { 页: 设置页; 子页: string; 命中?: string }) => {
    设搜索('')
    跳页(条.页, 条.子页)
    if (窄屏) 关窄导航(false)
    if (条.命中) window.setTimeout(() => 定位搜索行(条.命中!), 120)
  }

  /** 把主题与四项外观开关写到根节点，所有窗口共用同一套 data 属性 */
  const 应用界面外观 = (设置值: 应用设置, 深色: boolean) => {
    const 根 = document.documentElement
    const 实际 = 实际主题(String(设置值.主题), 深色)
    根.dataset.主题 = 实际
    const 皮肤 = 取皮肤(String(设置值.主题))
    if (皮肤) 根.dataset.皮肤 = 皮肤
    else delete 根.dataset.皮肤
    delete 根.dataset.动态主题
    根.dataset.圆角 = 设置值.界面圆角 === false ? '关' : '开'
    根.dataset.动画 = 设置值.界面动画 === false ? '关' : '开'
    根.dataset.阴影 = 设置值.界面阴影 ? '开' : '关'
    根.dataset.mica = 设置值.Mica效果 ? '开' : '关'
    根.dataset.透明 = 设置值.透明效果 && !设置值.Mica效果 ? '开' : '关'
    根.style.colorScheme = 实际 === '深色' ? 'dark' : 'light'
    // 浅色主题的窗口底色必须是纯白，避免透明窗口露出桌面造成四角发灰
    根.style.setProperty('--x-窗体底', 实际 === '深色' ? '#16181d' : '#ffffff')
    void 桥.系统.设置标题栏主题(实际 === '深色').catch(() => {})
  }

  const 刷新设置 = async () => {
    if (!设置值) 设设置读取中(true)
    try {
      const [最新, 默认] = await Promise.all([
        桥.设置.读取(),
        桥.设置.默认值().catch(() => null)
      ])
      设设置值(最新)
      if (默认) 设默认设置值(默认)
      设设置读取错误('')
    } catch (错误) {
      const 文本 = 错误文本(错误)
      if (设置值) 设提示({ 类型: '错误', 文本 })
      else 设设置读取错误(文本)
    } finally {
      设设置读取中(false)
    }
  }
  const 刷新朗读 = async () => {
    try {
      设朗读状态(await 桥.语音.合成状态())
    } catch {
      // 系统语音不可用时只影响朗读卡片的状态文案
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
    void 刷新应用()
    void 刷新数据根()
    void 刷新朗读()
    应用字号(当前字号())
  }, [])

  useEffect(() => {
    const 媒体 = window.matchMedia?.('(max-width: 900px)')
    if (!媒体) return
    const 同步 = () => {
      设窄屏(媒体.matches)
      if (!媒体.matches) 设窄导航开(false)
    }
    同步()
    媒体.addEventListener('change', 同步)
    return () => 媒体.removeEventListener('change', 同步)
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
    应用界面外观(设置值, 系统深色)
  }, [设置值?.主题, 设置值?.界面圆角, 设置值?.界面动画, 设置值?.界面阴影, 设置值?.Mica效果, 设置值?.透明效果, 系统深色])

  useEffect(() => {
    前焦点.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const 关闭 = () => 属性.on关闭?.()
    const 键盘 = (事件: KeyboardEvent) => {
      // 设置在确认框之上时（例如删除确认），Esc 与 Tab 归确认框，不能把设置窗一起关掉
      if (忽略全局键(事件)) return
      if (事件.key === 'Escape') {
        // 窄窗分类抽屉打开时，Esc 只关抽屉，不把整个设置窗一起关掉
        if (窄导航开引用.current) {
          事件.preventDefault()
          事件.stopPropagation()
          关窄导航()
          return
        }
        // 二级设置弹窗打开时，Esc 只关弹窗，不把整个设置窗一起关掉
        if (document.querySelector('.x-设弹遮罩')) return
        // 设置搜索框里的 Esc 只清空搜索词，由输入框自己的 onKeyDown 处理
        if (document.activeElement instanceof HTMLInputElement && document.activeElement.closest('.x-W11搜索')) return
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
      const 目标 = 解析设置位置(选项.页)
      if (目标) 跳转位置(目标)
      if (选项.模型id) {
        // 同一个模型再次点「前往配置」也要重新打开弹窗：先清空再延迟写回
        设定位模型id('')
        window.setTimeout(() => 设定位模型id(String(选项.模型id || '')), 80)
      }
    })
    const 取消变更 = 桥.设置窗口.在变更(() => {
      void 刷新设置()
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

  const 保存 = async (补丁: Partial<应用设置>, 成功文本 = '已保存并立即生效') => {
    try {
      const 新值 = await 桥.设置.保存(补丁)
      设设置值(新值)
      设提示({ 类型: '成功', 文本: 成功文本 })
      await 桥.设置窗口.广播变更()
      // 同窗口里的常驻组件（如对话头的额度胶囊）不必等轮询，立即重算
      window.dispatchEvent(new CustomEvent('神识:设置已保存'))
    } catch (错误) {
      设提示({ 类型: '错误', 文本: 错误文本(错误) })
    }
  }

  /** 只恢复当前页展示的项；默认值来自主进程默认设置，其他页与密钥仓库不动 */
  const 恢复本页 = async () => {
    const 路径们 = 页面默认键[页] || []
    if (!默认设置值) {
      设提示({ 类型: '错误', 文本: '默认值还没读到，稍后再试' })
      return
    }
    if (!路径们.length) {
      设提示({ 类型: '错误', 文本: '这一页没有可恢复的项' })
      return
    }
    const 确认恢复 = await 确认(
      `把「${页显示名(页)}」分类下的 ${路径们.length} 项恢复为默认？本页填写的 Key 会一并清空，其他分类不受影响。`,
      { 危险: true, 确认文字: '恢复默认' }
    )
    if (!确认恢复) return
    const 补丁: Record<string, unknown> = {}
    for (const 路径 of 路径们) {
      const 默认项 = 取路径值(默认设置值, 路径)
      if (默认项 === undefined) continue
      写路径补丁(补丁, 设置值, 路径, 默认项)
    }
    await 保存(补丁 as Partial<应用设置>)
    // 界面字号同时记在 localStorage，恢复后要让缩放和分段立即跟上
    if (路径们.includes('界面字号')) 应用字号(String(默认设置值.界面字号 || '标准'))
  }

  /** 恢复单行；单值风险低，不再弹确认，保存成功沿用统一提示 */
  const 恢复单项 = (路径: string | string[]) => {
    if (!默认设置值 || !设置值) return
    const 路径们 = Array.isArray(路径) ? 路径 : [路径]
    const 补丁: Record<string, unknown> = {}
    let 有改动 = false
    for (const 项 of 路径们) {
      const 默认项 = 取路径值(默认设置值, 项)
      if (默认项 === undefined) continue
      写路径补丁(补丁, 设置值, 项, 默认项)
      有改动 = true
    }
    if (!有改动) return
    void 保存(补丁 as Partial<应用设置>)
    if (路径们.includes('界面字号')) 应用字号(String(默认设置值.界面字号 || '标准'))
  }

  const 跳页 = (名: string, 目标子页?: string) => {
    const 位置 = 解析设置位置(名)
    if (!位置) return
    设搜索('')
    跳转位置({ 页: 位置.页, 子页: 目标子页 ?? 位置.子页 })
  }

  const 返回 = () => {
    if (窄屏 && 窄导航开) {
      关窄导航()
      return
    }
    记当前滚动()
    const 上一步 = 历史栈.current.pop()
    if (上一步 && (上一步.页 !== 页 || 上一步.子页 !== 子页)) {
      设页(上一步.页)
      设子页(上一步.子页)
      return
    }
    if (子页) {
      设子页('')
      return
    }
    if (页 !== '主页') {
      设页('主页')
      return
    }
    属性.on关闭?.()
  }

  const 已载入 = Boolean(设置值)
  useEffect(() => {
    const 键 = 位置键({ 页, 子页 })
    写设置缓存('x-设置页-W11', 键)
    if (!已载入) return
    const 目标 = 滚动记忆.current[键] || 0
    let 计时 = 0
    let 取消 = false
    // 新页内容可能比旧页晚一帧撑开；滚动高度还不够时短暂重试，避免被浏览器夹回 0。
    const 恢复 = (试 = 0) => {
      const 容器 = 设置滚动引用.current
      if (取消 || !容器) return
      const 可滚 = Math.max(0, 容器.scrollHeight - 容器.clientHeight)
      if (目标 > 可滚 && 试 < 4) {
        计时 = window.setTimeout(() => 恢复(试 + 1), 80)
        return
      }
      容器.scrollTop = 目标
    }
    const 帧 = window.setTimeout(() => 恢复(), 0)
    return () => {
      取消 = true
      window.clearTimeout(帧)
      if (计时) window.clearTimeout(计时)
    }
  }, [页, 子页, 已载入])

  useEffect(() => {
    const 当前 = document.activeElement
    if (!当前 || 当前 === document.body || !当前.isConnected) {
      主引用.current?.focus({ preventScroll: true })
    }
  }, [页, 子页, 已载入])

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
      部分: 当前子页?.id
    }

    if (页 === '主页') {
      return (
        <设置主页
          {...公共}
          应用={应用信息值}
          数据根={数据根值}
          去页={(目标) => 跳页(目标)}
        />
      )
    }

    const 子页们 = 二级页表[页]
    if (子页们.length > 0 && !当前子页) {
      return <二级页列表 项们={子页们} 组名={页所属组(页)} 去={(id) => 跳页(页, id)} />
    }

    switch (页) {
      case '通用':
        return <通用页 {...公共} />
      case '个性化':
        return <个性化页 {...公共} 系统深色={系统深色} />
      case '快捷键':
        return <快捷键页 {...公共} />
      case '对话':
        return <对话流设置 {...公共} 朗读状态={朗读状态} 刷新朗读={刷新朗读} />
      case '知识库':
        return <知识库设置页 {...公共} />
      case '智能体':
        return (
          <>
            <智能体页 {...公共} />
            {当前子页?.id === 'MCP 与沙盒' ? <安全页 {...公共} /> : null}
          </>
        )
      case '运行环境':
        return <运行环境页 {...公共} />
      case '云模型':
        return <模型中枢页 视图="云" />
      case '本地AI':
        return <模型中枢页 视图="本地" />
      case '模型组件':
        return <模型组件页 {...公共} />
      case '网关':
        return <路由页 {...公共} />
      case '数据':
        return (
          <>
            {当前子页?.id !== '程序信息' ? (
              <数据页
                {...公共}
                应用={应用信息值}
                数据根={数据根值}
                数据根读取错误={数据根读取错误}
                刷新数据={async () => {
                  await 刷新数据根()
                  await 刷新应用()
                }}
              />
            ) : null}
            {当前子页?.id === '数据库与更新' || 当前子页?.id === '程序信息' ? (
              <应用页
                {...公共}
                部分={当前子页?.id === '数据库与更新' ? '更新' : '程序信息'}
                应用={应用信息值}
                应用读取错误={应用读取错误}
                刷新应用={刷新应用}
              />
            ) : null}
          </>
        )
    }
  }

  const 当前页名 = 页显示名(页)
  const 页标题 = 当前子页?.名 || 当前页名
  const 页描述 = 当前子页?.说明 || 页说明(页)

  return (
    <div
      className="x-设置抽屉遮罩 x-W11全窗遮罩"
      role="presentation"
      onMouseDown={(事件) => {
        if (事件.target === 事件.currentTarget) 属性.on关闭?.()
      }}
    >
      <section className="x-设置抽屉 x-W11全窗" data-页={页} role="dialog" aria-modal="true" aria-label="设置" ref={抽屉引用}>
        <div className="x-设置窗">
          <div className="x-W11标题栏">
            <button
              type="button"
              className="x-W11返回"
              aria-label="返回上一级"
              title="返回上一级"
              onClick={返回}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M12.25 4.25 6.5 10l5.75 5.75" />
              </svg>
            </button>
            <span className="x-W11标题">设置</span>
            <div className="x-W11搜索" data-开={搜索词 ? '是' : '否'}>
              <span className="x-W11搜索图" aria-hidden="true"><设置图标 名="搜索" 尺寸={14} /></span>
              <input
                type="search"
                value={搜索}
                placeholder="查找设置"
                aria-label="查找设置"
                onChange={(事件) => 设搜索(事件.target.value)}
                onKeyDown={(事件) => {
                  if (事件.key === 'Enter' && 搜索结果[0]) {
                    事件.preventDefault()
                    选中搜索结果(搜索结果[0])
                  }
                  if (事件.key === 'Escape' && 搜索) {
                    事件.preventDefault()
                    事件.stopPropagation()
                    设搜索('')
                  }
                }}
              />
              {搜索 ? (
                <button type="button" className="x-W11搜索清" aria-label="清空搜索" onClick={() => 设搜索('')}>✕</button>
              ) : null}
              {搜索词 ? (
                <div className="x-W11搜索面板" role="listbox" aria-label="设置搜索结果">
                  {搜索结果.length ? 搜索结果.map((项) => (
                    <button
                      key={`${项.页}:${项.子页}:${项.名}`}
                      type="button"
                      className="x-W11搜索项"
                      role="option"
                      onClick={() => {
                        选中搜索结果(项)
                      }}
                    >
                      <span className="x-W11搜索项图" aria-hidden="true">
                        <设置图标 名={导航图标[项.页] || '点'} 尺寸={16} />
                      </span>
                      <span className="x-W11搜索项文">
                        <b>{项.名}</b>
                        <small>{项.说明}</small>
                      </span>
                    </button>
                  )) : <div className="x-W11搜索空">没有匹配的设置</div>}
                </div>
              ) : null}
            </div>
          </div>
          <div className="x-设置窗体">
            {窄屏 && 窄导航开 ? (
              <div className="x-设置侧遮罩" role="presentation" onMouseDown={() => 关窄导航()} />
            ) : null}
            <aside
              className="x-设置侧"
              id="x-设置分类"
              data-开={窄导航开 ? '是' : '否'}
              aria-hidden={窄屏 && !窄导航开 ? true : undefined}
            >
              <div className="x-设置账户" aria-label="当前应用">
                <span className="x-设置账户徽" aria-hidden="true">
                  <神识标识 尺寸={40} />
                </span>
                <span className="x-设置账户文">
                  <b>神识</b>
                  <span>{应用信息值?.版本 ? `版本 ${应用信息值.版本}` : '本机设置'}</span>
                </span>
              </div>
              <div className="x-设置侧滚">
                {组顺序.map((组) => {
                  const 项们 = 导航项们.filter((项) => 项.组 === 组)
                  if (!项们.length) return null
                  return (
                    <div className="x-设置组" role="group" aria-label={组} key={组}>
                      <div className="x-设置组名">{组}</div>
                      {项们.map((项) => (
                        <button
                          key={项.id}
                          type="button"
                          className="x-设置导航项"
                          data-选={页 === 项.id ? '是' : '否'}
                          data-图标={项.id}
                          aria-current={页 === 项.id ? 'page' : undefined}
                          onClick={() => {
                            跳页(项.id)
                            if (窄屏) 关窄导航(false)
                          }}
                        >
                          <span className="x-设置导航点" aria-hidden="true">
                            <设置图标 名={导航图标[项.id] || '点'} />
                          </span>
                          <b className="x-设置导航名">{项.显示名 || 项.id}</b>
                        </button>
                      ))}
                    </div>
                  )
                })}
              </div>
            </aside>

            <main className="x-设置主" ref={主引用} tabIndex={-1}>
              <div className="x-设置工具栏">
                <div className="x-设置位置">
                  <div className="x-设置路径行">
                    <button
                      type="button"
                      ref={窄钮引用}
                      className="x-W11窄钮"
                      aria-label={窄导航开 ? '关闭设置分类' : '打开设置分类'}
                      aria-expanded={窄导航开}
                      aria-controls="x-设置分类"
                      onClick={() => (窄导航开 ? 关窄导航() : 开窄导航())}
                    >
                      <svg viewBox="0 0 20 20" aria-hidden="true">
                        <path d="M3.5 5.5h13M3.5 10h9M3.5 14.5h13" />
                      </svg>
                    </button>
                    <nav className="x-W11面包屑" aria-label="设置路径">
                      <button
                        type="button"
                        onClick={() => 跳页('主页')}
                        aria-current={页 === '主页' && !当前子页 ? 'page' : undefined}
                      >
                        设置
                      </button>
                      {页 !== '主页' ? (
                        <>
                          <span aria-hidden="true">›</span>
                          {当前子页 ? (
                            <button type="button" onClick={() => 跳页(页)}>{当前页名}</button>
                          ) : (
                            <span className="x-W11面包屑当前" aria-current="page">{当前页名}</span>
                          )}
                        </>
                      ) : null}
                      {当前子页 ? (
                        <>
                          <span aria-hidden="true">›</span>
                          <span className="x-W11面包屑当前" aria-current="page">{当前子页.名}</span>
                        </>
                      ) : null}
                    </nav>
                  </div>
                  <div className="x-设置题">
                    <h1>{页标题}</h1>
                    {页描述 ? <p>{页描述}</p> : null}
                  </div>
                </div>
              </div>
              <div ref={设置滚动引用} className="x-设置主滚动">
                <div className="x-设置页身">
                  <逐项默认上下文.Provider
                    value={{
                      页,
                      默认: 默认设置值,
                      当前: 设置值,
                      找路径: (标题) => 行默认键[页]?.[标题],
                      恢复: 恢复单项
                    }}
                  >
                    {渲染页()}
                  </逐项默认上下文.Provider>
                  {(!二级页表[页]?.length || 当前子页) && (页面默认键[页] || []).length > 0 ? (
                    <div className="x-W11页脚">
                      <button
                        type="button"
                        className="x-W11重置"
                        disabled={!默认设置值}
                        title={`恢复整个「${页显示名(页)}」分类的配置，其他分类保持不变`}
                        onClick={() => void 恢复本页()}
                      >
                        恢复「{页显示名(页)}」默认值
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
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




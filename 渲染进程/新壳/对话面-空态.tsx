import { useEffect, useMemo, useState } from 'react'
import type { 任务模板 } from '../../共享/类型'
import { 神识标识 } from './神识标识'

/**
 * 空会话起步区：只保留场景与模板，任务统一在底部 Composer 中编辑和发送。
 * 智能点：按真实使用次数与最近使用时间排序、按时间段换问候、数字键直选。
 */

type 对话面空态Props = {
  /** 模板卡点击时调，对话面写入草稿并 focus 输入框 */
  on写草稿: (文本: string) => void
  /** 可用模板列表（从桥接取的任务模板们），空则用内置 fallback */
  模板们: 任务模板[]
}

/** 起步场景标签，和对话面原空态保持一致 */
const 场景们 = ['全部', '办公', '研究', '代码', '生活'] as const

/** 一屏显示 4 张卡：两行铺满，不把首屏挤出滚动条 */
const 每批 = 4

/** 模板数量硬上限 */
const 模板上限 = 每批

/** 使用记录存储键：{ 模板id: { 次: number, 时: number } } */
const 使用键 = 'x-模板使用'

type 使用记录 = Record<string, { 次: number; 时: number }>

function 读使用记录(): 使用记录 {
  try {
    const 原 = localStorage.getItem(使用键)
    if (!原) return {}
    const 解析 = JSON.parse(原) as 使用记录
    return 解析 && typeof 解析 === 'object' ? 解析 : {}
  } catch {
    return {}
  }
}

function 写使用记录(记录: 使用记录): void {
  try {
    localStorage.setItem(使用键, JSON.stringify(记录))
  } catch {
    // 存储受限时本次排序不生效，不影响使用
  }
}

function 问候语(): string {
  const 时 = new Date().getHours()
  if (时 >= 5 && 时 < 11) return '早上好'
  if (时 >= 11 && 时 < 13) return '中午好'
  if (时 >= 13 && 时 < 18) return '下午好'
  if (时 >= 18 && 时 < 23) return '晚上好'
  return '夜深了'
}

/** 无桥接数据时的 fallback 模板（6 个） */
const fallback模板: 任务模板[] = [
  {
    id: 'fb-1',
    标题: '整理下载文件夹',
    说明: '按类型自动归档下载目录里的文件，并生成一份清理建议清单。',
    提示词: '帮我把下载文件夹按类型整理，同时列出大文件和重复文件。',
    标签: ['办公'],
    建议权限: '标准',
    工具: []
  },
  {
    id: 'fb-2',
    标题: '批量重命名图片',
    说明: '扫描目标文件夹里的截图/照片，统一改成有含义的文件名。',
    提示词: '把这个文件夹里的图片整理成 "日期_序号_说明" 的命名格式。',
    标签: ['生活'],
    建议权限: '标准',
    工具: []
  },
  {
    id: 'fb-3',
    标题: '会议录音转纪要',
    说明: '把音频/转写稿整理成结构化纪要：要点、决议、待办分配。',
    提示词: '根据下面的会议内容整理成纪要：要点、决议、待办人和截止时间。',
    标签: ['办公'],
    建议权限: '只读',
    工具: []
  },
  {
    id: 'fb-4',
    标题: '检查项目并跑测试',
    说明: '扫描项目目录，找出构建/测试/类型检查问题，汇总后逐项修复。',
    提示词: '先检查这个项目的构建和测试，列出问题清单，然后从第一个开始修。',
    标签: ['代码'],
    建议权限: '标准',
    工具: []
  },
  {
    id: 'fb-5',
    标题: '梳理一份调研提纲',
    说明: '把一个模糊主题拆成可检索的问题清单，标注每条要找什么证据。',
    提示词: '围绕这个主题，帮我拆一份调研提纲：核心问题、子问题、每条要找的证据来源。',
    标签: ['研究'],
    建议权限: '只读',
    工具: []
  },
  {
    id: 'fb-6',
    标题: '写一份周报草稿',
    说明: '把本周零散的事整理成有结构的周报：产出、问题、下周计划。',
    提示词: '把这周做的事整理成周报：本周产出、遇到的问题、下周计划，语气克制。',
    标签: ['办公'],
    建议权限: '只读',
    工具: []
  }
]

/** 起步模板的线稿图标：按标题语义取一个，避免一排空心方块 */
function 起步图标({ 题 }: { 题: string }) {
  const 图形 =
    题.includes('下载') || 题.includes('文件') ? <><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></> :
    题.includes('会议') || 题.includes('录音') ? <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" /></> :
    题.includes('图片') || 题.includes('照片') ? <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="9" r="1.5" /><path d="m21 15-5-5L5 20" /></> :
    题.includes('项目') || 题.includes('测试') || 题.includes('代码') ? <><path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" /></> :
    题.includes('调研') || 题.includes('提纲') ? <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></> :
    题.includes('周报') || 题.includes('纪要') ? <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></> :
    <><path d="m12 3 1.5 5L18 9.5 13.5 11 12 16l-1.5-5L6 9.5 10.5 8 12 3Z" /></>
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {图形}
    </svg>
  )
}

export function 对话面空态(props: 对话面空态Props) {
  const { on写草稿, 模板们 } = props

  const [场景, 设场景] = useState<(typeof 场景们)[number]>('全部')
  const [使用, 设使用] = useState<使用记录>(() => 读使用记录())
  const [批次, 设批次] = useState(0)

  const 源模板 = 模板们.length > 0 ? 模板们 : fallback模板

  /** 场景过滤后按「用得多、最近用」排在前面；没用过的保持原顺序 */
  const 排序模板 = useMemo<任务模板[]>(() => {
    const 过滤 =
      场景 === '全部'
        ? 源模板
        : 源模板.filter((项) => `${项.标签.join(' ')} ${项.标题} ${项.说明}`.includes(场景))
    const 序号 = new Map(过滤.map((项, 序) => [项.id, 序]))
    return [...过滤]
      .sort((甲, 乙) => {
        const 甲记 = 使用[甲.id]
        const 乙记 = 使用[乙.id]
        const 甲分 = (甲记?.次 || 0) * 1e12 + (甲记?.时 || 0)
        const 乙分 = (乙记?.次 || 0) * 1e12 + (乙记?.时 || 0)
        if (甲分 !== 乙分) return 乙分 - 甲分
        return (序号.get(甲.id) || 0) - (序号.get(乙.id) || 0)
      })
      .slice(0, 模板上限 * 2)
  }, [源模板, 场景, 使用])

  /** 当前一批：超过 4 张时按批次循环取，保证每张都能翻到 */
  const 显示模板 = useMemo<任务模板[]>(() => {
    if (排序模板.length <= 每批) return 排序模板
    const 起 = (批次 * 每批) % 排序模板.length
    return Array.from({ length: 每批 }, (_, 序) => 排序模板[(起 + 序) % 排序模板.length])
  }, [排序模板, 批次])

  const 可换批 = 排序模板.length > 每批

  const 记使用 = (项: 任务模板) => {
    const 新记: 使用记录 = {
      ...使用,
      [项.id]: { 次: (使用[项.id]?.次 || 0) + 1, 时: Date.now() }
    }
    设使用(新记)
    写使用记录(新记)
  }

  /** 数字键 1–6 直选模板；焦点在输入框里时不抢键 */
  useEffect(() => {
    const 处理 = (事件: KeyboardEvent) => {
      if (事件.ctrlKey || 事件.altKey || 事件.metaKey) return
      const 目标 = 事件.target as HTMLElement | null
      const 标签 = 目标?.tagName
      if (标签 === 'INPUT' || 标签 === 'TEXTAREA' || 目标?.isContentEditable) return
      const 号 = Number(事件.key)
      if (!Number.isInteger(号) || 号 < 1 || 号 > 显示模板.length) return
      事件.preventDefault()
      const 项 = 显示模板[号 - 1]
      记使用(项)
      on写草稿(项.提示词)
    }
    window.addEventListener('keydown', 处理)
    return () => window.removeEventListener('keydown', 处理)
  }, [显示模板, on写草稿, 使用])

  return (
    <div className="x-起步">
      <div className="x-起步头">
        <div className="x-起步题行">
          <span className="x-起步徽"><神识标识 尺寸={17} /> 神识 · 本地智能体</span>
          <h1 className="x-起步题">{问候语()}，今天想做什么？</h1>
        </div>
        <p className="x-起步副">说清目标，我来拆解、执行，并把结果留在这台机器上。</p>
      </div>

      <div className="x-起步签行" role="tablist" aria-label="场景分类">
        {场景们.map((项) => (
          <button
            key={项}
            type="button"
            role="tab"
            aria-selected={场景 === 项}
            className="x-起步签"
            data-选={场景 === 项 ? '是' : '否'}
            onClick={() => {
              设场景(项)
              设批次(0)
            }}
          >
            {项}
          </button>
        ))}
        {可换批 ? (
          <button
            type="button"
            className="x-起步换"
            title="再换一批模板"
            onClick={() => 设批次((旧) => 旧 + 1)}
          >
            换一批
          </button>
        ) : null}
      </div>

      <div className="x-起步网格">
        {显示模板.map((项) => (
          <button
            key={项.id}
            type="button"
            className="x-起步卡"
            title={项.说明}
            onClick={() => {
              记使用(项)
              on写草稿(项.提示词)
            }}
          >
            <span className="x-起步图标"><起步图标 题={项.标题} /></span>
            <span className="x-起步卡文">
              <span className="x-起步卡题">{项.标题}</span>
              <span className="x-起步卡说明">{项.说明}</span>
            </span>
            <span className="x-起步标签">{项.标签[0] || '任务'}</span>
            <span className="x-起步箭头" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6" /></svg>
            </span>
          </button>
        ))}
        {显示模板.length === 0 ? (
          <div className="x-起步空">这个场景还没有模板，换个标签，或直接在下方输入需求。</div>
        ) : null}
      </div>
    </div>
  )
}

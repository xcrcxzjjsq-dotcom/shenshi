import { useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { 任务模板 } from '../../共享/类型'

/**
 * TRAE 风格首屏空态：巨大居中输入框 + 起步建议区（场景标签 + 模板卡）。
 *
 * 不持有业务状态——输入框内容和场景选择完全在组件内部用 useState 管理；
 * 真正的发送 / 写草稿通过 props 回调交给父组件（对话面.tsx）。
 * 样式类名统一用 x-空态* 前缀，Phase 2 再进 CSS 文件。
 */

type 对话面空态Props = {
  /** 输入框发送（Enter / Ctrl+Enter）时调用，对话面负责调发送函数 */
  on发送: (文本: string) => void
  /** 模板卡点击时调，对话面写入草稿并 focus 输入框 */
  on写草稿: (文本: string) => void
  /** 可用模板列表（从桥接取的任务模板们），空则用内置 fallback */
  模板们: 任务模板[]
}

/** 起步场景标签，和对话面原空态保持一致 */
const 场景们 = ['全部', '办公', '研究', '代码', '生活'] as const

/** 模板数量硬上限：空态区域不超过 4 张卡片 */
const 模板上限 = 4

/** 无桥接数据时的 fallback 模板（4 个） */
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
  }
]

export function 对话面空态(props: 对话面空态Props) {
  const { on发送, on写草稿, 模板们 } = props

  const [草稿, 设草稿] = useState('')
  const [场景, 设场景] = useState<(typeof 场景们)[number]>('全部')

  /** 根据场景过滤模板（最多 4 条），bridge 数据为空则走 fallback */
  const 显示模板 = useMemo<任务模板[]>(() => {
    const 源 = 模板们.length > 0 ? 模板们 : fallback模板
    if (场景 === '全部') return 源.slice(0, 模板上限)
    return 源
      .filter((项) => `${项.标签.join(' ')} ${项.标题} ${项.说明}`.includes(场景))
      .slice(0, 模板上限)
  }, [模板们, 场景])

  const 可发 = Boolean(草稿.trim())

  /** 输入框键盘：Enter 发 / Shift+Enter 换行 / Ctrl+Enter 发 */
  const on按键 = (事件: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    const 原生 = 事件.nativeEvent as globalThis.KeyboardEvent & { isComposing?: boolean; keyCode?: number }
    if (原生.isComposing || 原生.keyCode === 229) return
    const 是回车 = 事件.key === 'Enter'
    const Ctrl = 事件.ctrlKey || 事件.metaKey
    if (是回车 && Ctrl) {
      事件.preventDefault()
      if (可发) on发送(草稿.trim())
    } else if (是回车 && !事件.shiftKey) {
      事件.preventDefault()
      if (可发) on发送(草稿.trim())
    }
  }

  return (
    <div
      className="x-空态大输入"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100%',
        padding: '48px 24px',
        gap: '32px'
      }}
    >
      {/* —— 标题 —— */}
      <div style={{ textAlign: 'center', maxWidth: 720 }}>
        <h1
          style={{
            fontSize: '28px',
            fontWeight: 600,
            margin: 0,
            lineHeight: 1.35
          }}
        >
          今天想交付什么？
        </h1>
      </div>

      {/* —— 输入框 —— */}
      <div
        className="x-空态输入壳"
        style={{
          width: '100%',
          maxWidth: 720,
          background: 'var(--x-输入底, #ffffff)',
          border: '1px solid var(--x-边框, #e0e0e0)',
          borderRadius: 14,
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.04)',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px'
        }}
      >
        <textarea
          className="x-空态大输入-框"
          value={草稿}
          onChange={(事件) => 设草稿(事件.target.value)}
          onKeyDown={on按键}
          placeholder="描述你想做什么…"
          style={{
            width: '100%',
            minHeight: 200,
            maxHeight: 360,
            resize: 'vertical',
            border: 'none',
            outline: 'none',
            background: 'transparent',
            fontSize: '15px',
            lineHeight: 1.6,
            fontFamily: 'inherit',
            color: 'var(--x-文字, #333)',
            padding: 0
          }}
        />
        <div
          className="x-空态输入底"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '12px',
            opacity: 0.55
          }}
        >
          <span>Enter 发送 · Shift+Enter 换行</span>
          <button
            type="button"
            className="x-空态发送"
            disabled={!可发}
            onClick={() => {
              if (可发) on发送(草稿.trim())
            }}
            style={{
              padding: '6px 16px',
              borderRadius: 8,
              border: 'none',
              background:可发 ? 'var(--x-主色, #1a73e8)' : 'var(--x-灰, #ddd)',
              color: 可发 ? '#fff' : '#999',
              cursor: 可发 ? 'pointer' : 'not-allowed',
              fontSize: '13px',
              fontWeight: 500
            }}
          >
            发送
          </button>
        </div>
      </div>

      {/* —— 起步建议区 —— */}
      <div
        className="x-空态建议"
        style={{ width: '100%', maxWidth: 720, display: 'flex', flexDirection: 'column', gap: '16px' }}
      >
        {/* 场景标签 */}
        <div
          className="x-空态场景区"
          role="tablist"
          aria-label="场景分类"
          style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}
        >
          {场景们.map((项) => {
            const 选中 = 场景 === 项
            return (
              <button
                key={项}
                type="button"
                role="tab"
                aria-selected={选中}
                className="x-空态场景签"
                onClick={() => 设场景(项)}
                style={{
                  padding: '6px 14px',
                  borderRadius: 999,
                  border: 选中 ? '1px solid var(--x-主色, #1a73e8)' : '1px solid var(--x-边框, #e0e0e0)',
                  background: 选中 ? 'var(--x-主色, #1a73e8)' : 'transparent',
                  color: 选中 ? '#fff' : 'var(--x-文字, #555)',
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: 选中 ? 500 : 400
                }}
              >
                {项}
              </button>
            )
          })}
        </div>

        {/* 模板卡片（2×2 grid） */}
        <div
          className="x-空态模板组"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, 1fr)',
            gap: '12px'
          }}
        >
          {显示模板.map((项) => (
            <button
              key={项.id}
              type="button"
              className="x-空态模板卡"
              onClick={() => on写草稿(项.提示词)}
              style={{
                textAlign: 'left',
                padding: '14px 16px',
                borderRadius: 12,
                border: '1px solid var(--x-边框, #e0e0e0)',
                background: 'var(--x-输入底, #ffffff)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                transition: 'border-color 0.15s, box-shadow 0.15s'
              }}
            >
              <span
                className="x-空态模板标"
                style={{
                  fontSize: '11px',
                  color: 'var(--x-主色, #1a73e8)',
                  fontWeight: 500,
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase'
                }}
              >
                {项.标签[0] || '任务'}
              </span>
              <span
                className="x-空态模板题"
                style={{ fontSize: '14px', fontWeight: 600, color: 'var(--x-文字, #333)' }}
              >
                {项.标题}
              </span>
              <span
                className="x-空态模板文"
                style={{ fontSize: '12px', opacity: 0.65, lineHeight: 1.5 }}
              >
                {项.说明}
              </span>
            </button>
          ))}
          {显示模板.length === 0 ? (
            <div
              style={{
                gridColumn: '1 / -1',
                textAlign: 'center',
                padding: '24px',
                opacity: 0.55,
                fontSize: '13px'
              }}
            >
              这个场景还没有模板，试试别的标签或者直接在上面输入你的需求。
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/**
 * 灵宠：底部工作区栏内的独立内核工具。
 *
 * 原先「桌面伙伴」是设置外观页里的一张卡；这里把它拆成常驻工具，
 * 入口作为底栏普通按钮，展开后直接启用、换形象、调大小。
 * 真正的悬浮窗仍由主进程「桌宠」模块负责，这里只通过既有桥接调用。
 */
import { useCallback, useEffect, useId, useState } from 'react'
import type { 应用设置 } from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 开关钮, 数字设置 } from './设置/零件'

const 形象们 = ['默认', '脑波团子', '鹿角持灯', '御剑萌娘', '画符萌娘'] as const
type 灵宠形象 = (typeof 形象们)[number]

const 错误文本 = (错误: unknown): string => (错误 instanceof Error ? 错误.message : String(错误))

function 灵宠图形({ 尺寸 = 20 }: { 尺寸?: number }) {
  return (
    <svg
      className="x-灵宠图形"
      width={尺寸}
      height={尺寸}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <ellipse cx="12" cy="16.2" rx="5.4" ry="4.2" />
      <circle cx="6.4" cy="9.2" r="2.1" />
      <circle cx="11" cy="6.4" r="2.1" />
      <circle cx="16.2" cy="7.2" r="2.1" />
      <circle cx="19.4" cy="11.4" r="2" />
    </svg>
  )
}

export function 灵宠工具() {
  const [开, 设开] = useState(false)
  const [设置, 设设置] = useState<应用设置 | null>(null)
  const [图库, 设图库] = useState<Record<string, string>>({})
  const [读取错, 设读取错] = useState('')
  const [保存错, 设保存错] = useState('')
  const [保存中, 设保存中] = useState(false)
  const 面板id = useId()

  const 刷新 = useCallback(async () => {
    try {
      const 最新 = await 桥.设置.读取()
      设设置(最新)
      设读取错('')
    } catch (错误) {
      设读取错(错误文本(错误))
    }
  }, [])

  useEffect(() => {
    void 刷新()
    return 桥.设置窗口.在变更(() => {
      void 刷新()
    })
  }, [刷新])

  useEffect(() => {
    let 作废 = false
    const 名们 = 形象们.filter((名) => 名 !== '默认')
    void Promise.all(名们.map(async (名) => [名, (await 桥.系统.伙伴形象(名)).图] as const))
      .then((对) => {
        if (!作废) 设图库(Object.fromEntries(对))
      })
      .catch(() => {})
    return () => {
      作废 = true
    }
  }, [])

  useEffect(() => {
    if (!开) return
    const 按外 = (事件: PointerEvent) => {
      const 目标 = 事件.target
      if (!(目标 instanceof Element)) return
      if (!目标.closest('.x-内核工具组')) 设开(false)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') 设开(false)
    }
    document.addEventListener('pointerdown', 按外, true)
    document.addEventListener('keydown', 按键)
    return () => {
      document.removeEventListener('pointerdown', 按外, true)
      document.removeEventListener('keydown', 按键)
    }
  }, [开])

  const 常 = 设置?.自有网关.常规
  const 启用 = Boolean(常?.桌面伙伴)
  const 当前形象 = (常?.桌面伙伴形象 || '默认') as 灵宠形象

  const 保存常规 = async (补丁: Partial<NonNullable<typeof 常>>) => {
    if (!设置?.自有网关?.常规 || 保存中) return
    设保存中(true)
    设保存错('')
    try {
      const 旧常 = 设置.自有网关.常规
      const 新常 = { ...旧常, ...补丁 }
      const 新设置 = await 桥.设置.保存({
        自有网关: { ...设置.自有网关, 常规: 新常 }
      })
      设设置(新设置)
      const 结果 = await 桥.系统.设置桌宠(
        Boolean(新常.桌面伙伴),
        Number(新常.桌面伙伴缩放) || 100,
        新常.桌面伙伴形象
      )
      if (!结果.ok) throw new Error(结果.message || '灵宠窗口更新失败')
      void 桥.设置窗口.广播变更().catch(() => undefined)
    } catch (错误) {
      设保存错(错误文本(错误))
    } finally {
      设保存中(false)
    }
  }

  return (
    <div className="x-内核工具组" data-不拖窗口="是" aria-label="内核工具">
      <button
        type="button"
        className="x-灵宠工具钮"
        data-开={启用 ? '是' : '否'}
        aria-label={`灵宠内核工具，${启用 ? '已启用' : '已停用'}`}
        aria-expanded={开}
        aria-controls={面板id}
        title="灵宠：启用、换形象、调大小"
        onClick={() => 设开((旧) => !旧)}
      >
        <span className="x-灵宠工具图">
          <灵宠图形 />
        </span>
        <span className="x-灵宠工具名">灵宠</span>
        <span className="x-灵宠工具点" data-开={启用 ? '是' : '否'} aria-hidden="true" />
      </button>

      {开 ? (
        <div
          id={面板id}
          className="x-灵宠面板"
          role="dialog"
          aria-label="灵宠设置"
          data-不拖窗口="是"
        >
          <div className="x-灵宠面板头">
            <span className="x-灵宠面板徽">
              <灵宠图形 尺寸={18} />
            </span>
            <div className="x-灵宠面板题">
              <span className="x-灵宠面板眼">内核工具</span>
              <b>灵宠</b>
            </div>
            <button
              type="button"
              className="x-灵宠面板关"
              aria-label="关闭灵宠设置"
              onClick={() => 设开(false)}
            >
              ×
            </button>
          </div>

          {读取错 ? (
            <div className="x-灵宠错" role="alert">
              设置读取失败：{读取错}
              <button type="button" className="x-灵宠重试" onClick={() => void 刷新()}>
                重试
              </button>
            </div>
          ) : null}

          {保存错 ? (
            <div className="x-灵宠错" role="alert">
              {保存错}
            </div>
          ) : null}

          {设置 && 常 ? (
            <>
              <div className="x-灵宠开关行">
                <div className="x-灵宠开关文">
                  <b>启用灵宠</b>
                  <span>{启用 ? '已显示在桌面右下角，可拖动。' : '关闭状态；开启后出现在桌面右下角。'}</span>
                </div>
                <开关钮
                  开={启用}
                  禁用={保存中}
                  改={(值) => void 保存常规({ 桌面伙伴: 值 })}
                />
              </div>

              <div className="x-灵宠段">
                <span>形象</span>
                <em>{当前形象}</em>
              </div>
              <div className="x-伙伴挑选">
                {形象们.map((名) => (
                  <button
                    key={名}
                    type="button"
                    className="x-伙伴项"
                    data-选={当前形象 === 名 ? '是' : '否'}
                    aria-pressed={当前形象 === 名}
                    title={名 === '默认' ? '默认：识字号灵球' : 名}
                    disabled={保存中}
                    onClick={() => void 保存常规({ 桌面伙伴形象: 名 })}
                  >
                    {名 === '默认' || !图库[名] ? (
                      <span className="x-伙伴球" data-默认={名 === '默认' ? '是' : '否'}>
                        {名 === '默认' ? '识' : ''}
                      </span>
                    ) : (
                      <img className="x-伙伴图" src={图库[名]} alt={名} draggable={false} />
                    )}
                    <span className="x-伙伴名">{名}</span>
                  </button>
                ))}
              </div>

              <div className="x-灵宠尺寸行">
                <span>大小</span>
                <数字设置
                  值={Number(常.桌面伙伴缩放) || 100}
                  最小={60}
                  最大={160}
                  宽={76}
                  保存={(值) => void 保存常规({ 桌面伙伴缩放: 值 })}
                />
                <span className="x-灵宠单位">%</span>
              </div>

              <p className="x-灵宠注">单击灵宠进入对话，双击打开设置；按住灵宠可拖到任意位置。</p>
            </>
          ) : 读取错 ? null : (
            <div className="x-灵宠载入">正在读取灵宠设置…</div>
          )}
        </div>
      ) : null}
    </div>
  )
}

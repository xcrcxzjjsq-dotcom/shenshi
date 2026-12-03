/**
 * 对话头部的额度胶囊。
 *
 * 只做提示：显示最接近上限的那一项，悬停看三项明细；没有设置任何额度时整颗不渲染，
 * 不占标题栏位置。额度每 60 秒拉一次，失败静默（额度不是核心链路）。
 */
import { useEffect, useState } from 'react'
import type { 额度状态 } from '../../共享/类型'
import { 桥 } from '../接口/桥接'

export function 额度胶囊() {
  const [额度, 设额度] = useState<额度状态 | null>(null)

  useEffect(() => {
    let 活 = true
    const 拉 = async () => {
      try {
        const 概览 = await 桥.用量.概览()
        if (活) 设额度(概览.额度)
      } catch {
        // 额度指标失败不影响对话，保留上一轮数值即可
      }
    }
    void 拉()
    const 计时 = window.setInterval(() => void 拉(), 60_000)
    // 设置里改完额度立刻重算，不用等下一次轮询
    window.addEventListener('神识:设置已保存', 拉)
    return () => {
      活 = false
      window.clearInterval(计时)
      window.removeEventListener('神识:设置已保存', 拉)
    }
  }, [])

  if (!额度) return null
  const 候选 = [
    { 名: '今日 Token', 百分比: 额度.今日token百分比, 上限: 额度.每日token额度 },
    { 名: '本月 Token', 百分比: 额度.本月token百分比, 上限: 额度.每月token额度 },
    { 名: '今日请求', 百分比: 额度.今日请求百分比, 上限: 额度.每日请求额度 }
  ].filter((项) => 项.上限 > 0 && 项.百分比 !== null)
  if (候选.length === 0) return null

  const 最高 = 候选.reduce((甲, 乙) => ((乙.百分比 ?? 0) > (甲.百分比 ?? 0) ? 乙 : 甲))
  const 百分比 = Math.min(100, Math.round(最高.百分比 ?? 0))
  const 提醒 = (最高.百分比 ?? 0) >= (额度.提醒阈值 || 80)

  return (
    <span
      className="x-额度胶囊"
      data-紧={提醒 ? '是' : '否'}
      title={候选.map((项) => `${项.名}：已用 ${Math.round(项.百分比 ?? 0)}%`).join('\n')}
      aria-label={`用量额度，最高一项已用 ${百分比}%`}
    >
      <span className="x-额度条" aria-hidden="true">
        <i style={{ width: `${百分比}%` }} />
      </span>
      {最高.名} {百分比}%
    </span>
  )
}

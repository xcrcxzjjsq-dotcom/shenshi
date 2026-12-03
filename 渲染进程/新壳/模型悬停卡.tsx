import { createPortal } from 'react-dom'
import type { 模型库条目 } from '../../共享/类型'
import { 格式token, 格式余额 } from '../../共享/模型指标'

export interface 悬停位置 {
  x: number
  y: number
}

/** 根据触发元素计算固定定位坐标，避免被供应商卡的 overflow 裁掉 */
export function 取悬停位置(元素: HTMLElement, 宽 = 340, 高 = 250): 悬停位置 {
  const 框 = 元素.getBoundingClientRect()
  const 边 = 12
  const x = Math.min(Math.max(边, 框.left), Math.max(边, window.innerWidth - 宽 - 边))
  const 上 = 框.top - 高 - 10
  const y = 上 >= 边 ? 上 : Math.min(window.innerHeight - 高 - 边, 框.bottom + 10)
  return { x, y }
}

function 功能们(项: 模型库条目): string[] {
  const 列表: string[] = []
  if (项.工具调用) 列表.push('工具调用')
  if (项.图片输入) 列表.push('图片输入')
  if (项.推理模式) 列表.push('推理模式')
  if (项.上下文输入 > 0) 列表.push(`上下文 ${格式token(项.上下文输入)}`)
  return 列表.length > 0 ? 列表 : ['基础对话']
}

function 速度(值: number): string {
  if (!Number.isFinite(值) || 值 <= 0) return '0'
  return 值 >= 100 ? String(Math.round(值)) : 值.toFixed(1)
}

function 剩余用量(项: 模型库条目): { 主: string; 副: string } {
  if (项.模型来源 === '本地') return { 主: '本机模型', 副: '没有账户余额' }
  const 额度 = 项.额度
  if (额度 && (额度.剩余tokens !== null || 额度.剩余请求 !== null)) {
    const 主 = 额度.剩余tokens !== null
      ? `剩余 ${格式token(额度.剩余tokens)} tokens`
      : `剩余 ${额度.剩余请求} 次请求`
    const 副 = 额度.总tokens !== null
      ? `本窗口上限 ${格式token(额度.总tokens)} tokens · 供应商响应头`
      : '供应商响应头返回'
    return { 主, 副 }
  }
  const 余额 = 项.供应商余额
  if (余额.状态 === '可用') return { 主: 格式余额(余额.余额, 余额.币种), 副: `供应商账户余额 · ${余额.来源}` }
  if (余额.状态 === '查询失败') return { 主: '账户余额查询失败', 副: 余额.说明 }
  if (余额.状态 === '未配置') return { 主: '账户余额未配置', 副: 余额.说明 }
  if (余额.状态 === '未查询') return { 主: '账户余额待查询', 副: '打开模型页后自动查询官方接口' }
  return { 主: '供应商未提供余额', 副: 余额.说明 || '没有公开余额接口，不显示推测数值' }
}

/** 鼠标悬停/键盘聚焦时展示；只呈现本机真实观测和供应商真实返回 */
export function 模型悬停卡(属性: { 项: 模型库条目; 位置: 悬停位置 }) {
  const 项 = 属性.项
  const 剩余 = 剩余用量(项)
  const 成功率 = 项.实时.成功率 === null ? '暂无请求' : `${项.实时.成功率}%`
  return createPortal(
    <div
      className="x-模型悬停"
      role="tooltip"
      style={{ left: 属性.位置.x, top: 属性.位置.y }}
      onClick={(事件) => 事件.stopPropagation()}
    >
      <div className="x-模型悬停头">
        <b>{项.名称}</b>
        <span>{项.服务商}</span>
      </div>
      <div className="x-模型悬停行">
        <span>消耗速度</span>
        <b>{速度(项.实时.消耗速度)} tokens/分钟</b>
        <i>近 5 分钟本机实测</i>
      </div>
      <div className="x-模型悬停行">
        <span>模型负载</span>
        <b>{项.实时.负载等级}</b>
        <i>进行中 {项.实时.活跃请求} · 近 5 分钟 {项.实时.近5分钟请求} 次 · 成功率 {成功率}</i>
      </div>
      <div className="x-模型悬停行">
        <span>剩余用量</span>
        <b>{剩余.主}</b>
        <i>{剩余.副}</i>
      </div>
      <div className="x-模型悬停行">
        <span>今日用量</span>
        <b>{格式token(项.今日tokens)} tokens</b>
        <i>{项.今日请求} 次请求{项.本机日剩余 !== null ? ` · 本机日剩余 ${格式token(项.本机日剩余)}` : ''}</i>
      </div>
      <div className="x-模型悬停行">
        <span>可用功能</span>
        <b className="x-模型悬停能">{功能们(项).join(' · ')}</b>
      </div>
      {项.实时.平均耗时 > 0 ? <div className="x-模型悬停脚">近 5 分钟平均耗时 {项.实时.平均耗时} ms</div> : null}
    </div>,
    document.body
  )
}

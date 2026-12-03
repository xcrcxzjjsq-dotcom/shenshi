/**
 * 内库「从网站导入」抽屉。
 *
 * 复用既有资源汇聚链路：站点识别、接口探测、robots 网页采集、去重、校验与安装。
 * 每个页签只允许自己的类型入库，由主进程的限定类型参数强制拦截混合站点内容。
 */
import { useEffect, useRef, useState } from 'react'
import type {
  汇聚资源类型,
  资源采集任务,
  资源汇聚概览,
  资源站点信息
} from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'
import { 反馈提示 } from '../组件/提示框'

export type 导入类型 = '技能' | '专家' | '专家团' | '插件' | '连接器'

interface 属性 {
  类型: 导入类型
  on完成: () => void
}

const 类型文案: Record<导入类型, { 接受: 汇聚资源类型[]; 只收: string; 说明: string }> = {
  技能: {
    接受: ['技能'],
    只收: '功法（技能）',
    说明: '只收技能资源；站点上的插件、专家和连接器会被拦截。'
  },
  专家: {
    接受: ['专家'],
    只收: '客卿（专家）',
    说明: '只收专家资源，导入后进入客卿库，默认停用。'
  },
  专家团: {
    接受: ['专家团'],
    只收: '客卿团（专家团）',
    说明: '只收专家团资源；站点上的单个专家、技能、插件和连接器会被拦截。'
  },
  插件: {
    接受: ['插件'],
    只收: '法宝（插件）',
    说明: '只收插件资源，导入后进入本机 MCP 配置，默认停用。'
  },
  连接器: {
    接受: ['连接器'],
    只收: '灵脉（数据外联）',
    说明: '只收数据外联资源，必须包含类型与服务地址，默认停用。'
  }
}

function 分网址(原文: string): string[] {
  return [...new Set(原文.split(/\r?\n/).map((项) => 项.trim()).filter(Boolean))].slice(0, 100)
}

function 站点状态文案(站点: 资源采集任务['站点们'][number]): string {
  if (站点.状态 === '完成') return `${站点.资源数} 条`
  if (站点.状态 === '失败') return 站点.说明 || '失败'
  return 站点.说明 || 站点.状态
}

export function 网站导入({ 类型, on完成 }: 属性) {
  const [网址原文, 设网址原文] = useState('')
  const [任务, 设任务] = useState<资源采集任务 | null>(null)
  const [概览, 设概览] = useState<资源汇聚概览 | null>(null)
  const [错误, 设错误] = useState('')
  const [开始中, 设开始中] = useState(false)
  const [安装中, 设安装中] = useState('')
  const [自动安装, 设自动安装] = useState(true)
  const [高级开, 设高级开] = useState(false)
  const [令牌, 设令牌] = useState('')
  const [请求头, 设请求头] = useState('')
  const 轮询 = useRef<number | null>(null)
  const 已自动安装 = useRef('')
  const 类型规则 = 类型文案[类型]

  useEffect(() => {
    return () => {
      if (轮询.current !== null) window.clearInterval(轮询.current)
    }
  }, [])

  const 拉概览 = async (): Promise<资源汇聚概览> => {
    const 结果 = await 桥.资源汇聚.概览()
    设概览(结果)
    return 结果
  }

  const 停止轮询 = () => {
    if (轮询.current !== null) {
      window.clearInterval(轮询.current)
      轮询.current = null
    }
  }

  const 开始轮询 = (任务id: string) => {
    停止轮询()
    轮询.current = window.setInterval(async () => {
      try {
        const 结果 = await 拉概览()
        const 最新 = 结果.任务.find((项) => 项.id === 任务id)
        if (!最新) return
        设任务(最新)
        if (最新.状态 === '完成' || 最新.状态 === '失败' || 最新.状态 === '已取消') 停止轮询()
      } catch {
        // 单次轮询失败不打断任务；下一轮继续。
      }
    }, 900)
  }

  const 开始 = async () => {
    if (开始中) return
    const 网址们 = 分网址(网址原文)
    if (!网址们.length) {
      设错误('先输入至少一个完整站点网址。')
      return
    }
    设错误('')
    设开始中(true)
    设任务(null)
    已自动安装.current = ''
    // SkillHub 的专家包/插件页是市场目录，不是可采集的资源站点；先给出正确的接入入口
    const SkillHub目录 = 网址们
      .map((址) => {
        try {
          const 地址 = new URL(址)
          if (!/(^|\.)skillhub\.cn$/i.test(地址.hostname)) return ''
          if (/^\/skillspackage(?:\/|$)/i.test(地址.pathname)) return '专家包'
          if (/^\/plugins(?:\/|$)/i.test(地址.pathname)) return '插件'
        } catch {
          // 非法网址交给主进程统一报错
        }
        return ''
      })
      .find(Boolean)
    if (SkillHub目录) {
      设错误(
        SkillHub目录 === '专家包'
          ? 'SkillHub 专家包请在「客卿」页用「添加市场」接入，可逐个安装成客卿；这里只导入站点资源。'
          : 'SkillHub 插件广场请在「法宝」页用「添加市场」接入；这里只导入站点资源。'
      )
      return
    }
    try {
      let 头部: Record<string, string> | undefined
      if (请求头.trim()) {
        try {
          const 值 = JSON.parse(请求头) as unknown
          if (!值 || typeof 值 !== 'object' || Array.isArray(值)) throw new Error('必须是 JSON 对象')
          头部 = Object.fromEntries(Object.entries(值 as Record<string, unknown>).map(([键, 内容]) => [键, String(内容 ?? '')]))
        } catch {
          设错误('自定义请求头必须是 JSON 对象，例如 {"X-Api-Key":"…"}。')
          return
        }
      }
      const 新任务 = await 桥.资源汇聚.开始采集({
        网址们,
        令牌: 令牌.trim() || undefined,
        请求头: 头部,
        限定类型们: 类型规则.接受
      })
      设任务(新任务)
      await 拉概览()
      开始轮询(新任务.id)
    } catch (错误值) {
      设错误(`开始拉取市场失败：${错误文本(错误值)}`)
    } finally {
      设开始中(false)
    }
  }

  const 取消 = async () => {
    if (!任务 || 任务.状态 === '完成' || 任务.状态 === '失败') return
    try {
      await 桥.资源汇聚.取消采集(任务.id)
      停止轮询()
      const 结果 = await 拉概览()
      设任务(结果.任务.find((项) => 项.id === 任务.id) || 任务)
    } catch (错误值) {
      设错误(`取消失败：${错误文本(错误值)}`)
    }
  }

  const 本次资源 = (() => {
    if (!概览 || !任务) return []
    const ids = new Set(任务.资源id们 || [])
    return 概览.资源.filter((项) => ids.has(项.id) && 类型规则.接受.includes(项.类型))
  })()

  const 安装 = async (资源id: string, 名称: string) => {
    if (安装中) return
    设安装中(资源id)
    设错误('')
    try {
      const 结果 = await 桥.资源汇聚.安装(资源id)
      反馈提示(结果.message || `已安装「${名称}」。`)
      await 拉概览()
      on完成()
    } catch (错误值) {
      设错误(`安装「${名称}」失败：${错误文本(错误值)}`)
    } finally {
      设安装中('')
    }
  }

  const 安装全部 = async () => {
    if (安装中 || !本次资源.length) return
    for (const 项 of 本次资源) {
      if (项.安装) continue
      await 安装(项.id, 项.名称)
    }
  }

  useEffect(() => {
    if (!自动安装 || !任务 || 任务.状态 !== '完成') return
    if (已自动安装.current === 任务.id) return
    已自动安装.current = 任务.id
    if (!本次资源.some((项) => !项.安装)) return
    void 安装全部()
  }, [任务?.id, 任务?.状态, 自动安装, 本次资源.length])

  const 运行中 = Boolean(任务 && !['完成', '失败', '取消'].includes(任务.状态))
  const 站点们: 资源站点信息[] = 概览?.站点 || []

  return (
    <div className="x-网站导入">
      <div className="x-网站导入型">
        <span>只收 {类型规则.只收}</span>
        <em>{类型规则.说明}</em>
      </div>

      <label className="x-网站导入址">
        <span>站点网址</span>
        <textarea
          rows={4}
          value={网址原文}
          disabled={运行中 || 开始中}
          onChange={(事件) => 设网址原文(事件.target.value)}
          placeholder={'每行一个完整网址，例如：\nhttps://example.com\nhttps://example.com/market'}
        />
      </label>

      <div className="x-网站导入辅助">
        <button type="button" className="x-轻钮" onClick={() => 设高级开((旧) => !旧)} aria-expanded={高级开}>
          {高级开 ? '收起鉴权' : '鉴权与请求头（可选）'}
        </button>
        <span>自动识别站点类型、开放接口与分页；无接口时按 robots 规则做网页结构化采集。</span>
      </div>

      {高级开 ? (
        <div className="x-网站导入鉴权">
          <label>访问令牌<input type="password" value={令牌} disabled={运行中} onChange={(事件) => 设令牌(事件.target.value)} placeholder="可选，作为 Bearer Token 发送" /></label>
          <label>自定义请求头<input value={请求头} disabled={运行中} onChange={(事件) => 设请求头(事件.target.value)} placeholder='例如 {"X-Api-Key":"…"}' /></label>
        </div>
      ) : null}

      {错误 ? <div className="x-资源提示" data-态="错" role="alert">{错误}</div> : null}

      <label className="x-网站导入自装">
        <input type="checkbox" checked={自动安装} disabled={运行中 || 开始中} onChange={(事件) => 设自动安装(事件.target.checked)} />
        <span>拉取完成后把本市场全部{类型规则.只收}安装到本机（默认停用，可稍后逐项启用）</span>
      </label>

      <div className="x-网站导入动作">
        <button type="button" className="x-内库添加" disabled={运行中 || 开始中 || !网址原文.trim()} onClick={() => void 开始()}>
          {开始中 ? '正在建立采集…' : 运行中 ? '正在拉取市场…' : '开始拉取市场'}
        </button>
        {运行中 ? <button type="button" className="x-轻钮" onClick={() => void 取消()}>取消任务</button> : null}
      </div>

      {任务 ? (
        <section className="x-网站导入进度" aria-live="polite">
          <header>
            <strong>{任务.状态 === '完成' ? '市场拉取完成' : 任务.状态 === '失败' ? '市场拉取失败' : 任务.阶段}</strong>
            <span>
              发现 {任务.发现数} · 新增 {任务.入库数} · 去重 {任务.重复数}
            </span>
          </header>
          <div className="x-网站导入站点">
            {任务.站点们.map((站点) => (
              <div key={站点.网址} data-态={站点.状态}>
                <span title={站点.网址}>{站点.网址}</span>
                <em>{站点状态文案(站点)}</em>
              </div>
            ))}
          </div>
          {任务.错误们.length ? <p className="x-网站导入错误">{任务.错误们.slice(0, 4).join('；')}</p> : null}
        </section>
      ) : null}

      {任务 && !运行中 ? (
        <section className="x-网站导入结果">
          <header>
            <strong>本次拉取</strong>
            <span>{本次资源.length} 条 {类型规则.只收}</span>
          </header>
          {本次资源.length ? (
            <>
              <div className="x-网站导入列">
                {本次资源.map((项) => (
                  <div key={项.id} className="x-网站导入项">
                    <div>
                      <strong>{项.名称}</strong>
                      <span>{项.类型} · {项.站点名称 || 项.站点id} · {项.版本 || '最新'}</span>
                    </div>
                    <button
                      type="button"
                      className="x-轻钮"
                      disabled={Boolean(安装中) || Boolean(项.安装)}
                      onClick={() => void 安装(项.id, 项.名称)}
                    >
                      {项.安装 ? '已安装' : 安装中 === 项.id ? '安装中…' : '安装'}
                    </button>
                  </div>
                ))}
              </div>
              {本次资源.some((项) => !项.安装) ? (
                <button type="button" className="x-轻钮" disabled={Boolean(安装中)} onClick={() => void 安装全部()}>
                  全部安装
                </button>
              ) : null}
            </>
          ) : (
            <p className="x-网站导入空">
              本次没有新增{类型规则.只收}。可能站点只有其他类型，或资源全部已在库中；换一个站点或先在对应页签导入。
            </p>
          )}
          {站点们.length ? <small className="x-网站导入站点数">资源库已有 {站点们.length} 个采集站点。</small> : null}
        </section>
      ) : null}
    </div>
  )
}

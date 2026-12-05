import { useEffect, useState } from 'react'
import type { 外部市场配置, 外部市场写入, 插件市场条目, 插件市场结果 } from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'
import { 确认 } from '../组件/确认框'
import { 搜索框 } from '../组件/搜索框'
import { 加载失败, 载入占位 } from './状态块'

const 空市场: 外部市场写入 = {
  名称: '',
  协议: '标准 JSON',
  内容类型: '插件',
  地址: '',
  令牌: '',
  请求头: '',
  备注: ''
}

const 协议们: 外部市场写入['协议'][] = ['MCP Registry', '标准 JSON', 'ClawHub']
const 类型们: 外部市场写入['内容类型'][] = ['插件', '工具', '技能']

/**
 * 插件市场：搜索、安装、启停入口和市场配置管理。
 * 安装走 市场:插件安装 → 统一重载 MCP + 广播设置变更，不再要求重启应用。
 */
export function 插件市场面(属性: {
  市场们: 外部市场配置[]
  on市场变更: () => void | Promise<void>
  on安装完成: () => void | Promise<void>
  on提示: (文本: string, 态?: '成' | '信' | '错') => void
}) {
  const 插件市场们 = 属性.市场们.filter((项) => 项.内容类型 === '插件' || 项.内容类型 === '工具')
  const [市场id, 设市场id] = useState('')
  const [关键词, 设关键词] = useState('')
  const [结果, 设结果] = useState<插件市场结果 | null>(null)
  const [载入, 设载入] = useState(false)
  const [错误, 设错误] = useState('')
  const [安装中, 设安装中] = useState('')
  const [管理开, 设管理开] = useState(false)
  const [草稿, 设草稿] = useState<外部市场写入>({ ...空市场 })
  const [保存中, 设保存中] = useState(false)
  const [测试中, 设测试中] = useState(false)

  const 当前市场 = 插件市场们.find((项) => 项.id === 市场id) || 插件市场们[0]

  useEffect(() => {
    if (当前市场 && 当前市场.id !== 市场id) 设市场id(当前市场.id)
  }, [当前市场?.id, 市场id])

  useEffect(() => {
    if (当前市场) void 搜索('')
  }, [当前市场?.id])

  const 搜索 = async (词 = 关键词) => {
    if (!当前市场) {
      设错误('还没有插件市场；请在下方市场管理里新增一个 MCP Registry 或标准 JSON 市场。')
      设结果(null)
      return
    }
    设载入(true)
    设错误('')
    try {
      const 值 = await 桥.市场.插件搜索(当前市场.id, 词.trim())
      设结果(值)
      if (!值.条目.length) 属性.on提示(值.说明 || '市场暂时没有返回插件条目。', '信')
    } catch (问题) {
      设错误(错误文本(问题))
      设结果(null)
    } finally {
      设载入(false)
    }
  }

  const 安装 = async (项: 插件市场条目, 启用: boolean) => {
    if (安装中) return
    if (!项.可添加) {
      属性.on提示(项.不可添加原因 || '这个插件在当前平台不可直接添加。', '错')
      return
    }
    设安装中(`${项.id}:${启用 ? '启用' : '停用'}`)
    try {
      const 值 = await 桥.市场.插件安装(项.市场id || 当前市场?.id || '', 项.id, 启用, 项)
      await 属性.on安装完成()
      属性.on提示(`${值.message}${启用 ? '；插件条目已启用，全局 MCP 开关以设置为准' : '；插件条目默认停用，可在设置 → MCP 中启用'}`, '成')
    } catch (问题) {
      属性.on提示(`安装插件失败：${错误文本(问题)}`, '错')
    } finally {
      设安装中('')
    }
  }

  const 编辑市场 = (项?: 外部市场配置) => {
    设管理开(true)
    设草稿(
      项
        ? {
            id: 项.id,
            名称: 项.名称,
            协议: 项.协议,
            内容类型: 项.内容类型,
            地址: 项.地址,
            令牌: 项.令牌,
            请求头: 项.请求头,
            备注: 项.备注
          }
        : { ...空市场 }
    )
  }

  const 保存市场 = async () => {
    if (保存中) return
    设保存中(true)
    try {
      await 桥.市场.保存(草稿)
      await 属性.on市场变更()
      属性.on提示(草稿.id ? '市场配置已更新。' : '市场已新增。', '成')
      设草稿({ ...空市场 })
    } catch (问题) {
      属性.on提示(`保存市场失败：${错误文本(问题)}`, '错')
    } finally {
      设保存中(false)
    }
  }

  const 删除市场 = async (项: 外部市场配置) => {
    if (!(await 确认(`确定删除市场「${项.名称}」？已安装的插件不会删除。`, { 危险: true, 确认文字: '删除' }))) return
    try {
      await 桥.市场.删除(项.id)
      await 属性.on市场变更()
      属性.on提示(`已删除市场「${项.名称}」。`, '成')
      if (草稿.id === 项.id) 设草稿({ ...空市场 })
    } catch (问题) {
      属性.on提示(`删除市场失败：${错误文本(问题)}`, '错')
    }
  }

  const 测试市场 = async () => {
    if (测试中) return
    设测试中(true)
    try {
      const 值 = await 桥.市场.测试(草稿)
      属性.on提示(`${值.ok ? '连接正常' : '连接失败'}：${值.说明}${值.条数 ? `（${值.条数} 条）` : ''}`, 值.ok ? '成' : '错')
    } catch (问题) {
      属性.on提示(`测试市场失败：${错误文本(问题)}`, '错')
    } finally {
      设测试中(false)
    }
  }

  return (
    <div className="x-插件市场">
      <div className="x-能力市场头">
        <div>
          <strong>插件市场</strong>
          <span>{当前市场 ? `${当前市场.名称} · ${当前市场.协议}` : '还没有插件市场，可在下方新增 MCP Registry 或标准 JSON 市场'}</span>
        </div>
        <div className="x-能力市场搜">
          {插件市场们.length > 1 ? (
            <select value={当前市场?.id || ''} onChange={(事件) => 设市场id(事件.target.value)} aria-label="选择插件市场">
              {插件市场们.map((项) => <option key={项.id} value={项.id}>{项.名称}</option>)}
            </select>
          ) : null}
          <搜索框
            值={关键词}
            改值={设关键词}
            占位="搜索插件、包名或作者"
            标签="搜索插件市场"
            提交={() => void 搜索()}
          />
          <button type="button" className="x-资源次钮" disabled={载入} aria-busy={载入} onClick={() => void 搜索()}>
            {载入 ? '搜索中…' : '搜索'}
          </button>
          <button type="button" className="x-资源次钮" onClick={() => 设管理开((旧) => !旧)}>
            {管理开 ? '收起市场管理' : '市场管理'}
          </button>
        </div>
      </div>

      {错误 ? (
        <加载失败 标题="插件市场读取失败" 详情={错误} 重试={() => void 搜索()} 重试中={载入} 紧凑 />
      ) : 载入 ? (
        <载入占位 标题="正在读取插件市场…" 紧凑 />
      ) : !当前市场 ? (
        <div className="x-能力市场空">还没有插件市场。展开「市场管理」新增一个，或使用下方的标准 JSON 示例。</div>
      ) : !结果 ? null : 结果.条目.length === 0 ? (
        <div className="x-能力市场空">{结果.说明 || '没有匹配的插件；换一个关键词再试。'}</div>
      ) : (
        <div className="x-插件卡列">
          {结果.条目.map((项) => (
            <article key={`${项.市场id}_${项.id}`} className="x-插件卡" data-可添加={项.可添加 ? '是' : '否'}>
              <div className="x-插件卡头">
                <div>
                  <strong>{项.名称}</strong>
                  <span>{项.作者 || '未知作者'} · {项.版本 || '未标版本'} · {项.传输 === 'http' ? '远程 HTTP' : '本地进程'}</span>
                </div>
                <span className="x-资源标" data-态={项.可添加 ? '启用' : '停用'}>{项.可添加 ? '可安装' : '不可用'}</span>
              </div>
              <p>{项.简介 || '没有简介'}</p>
              <div className="x-插件元">
                <span>{项.包类型 || 'mcp'} · {项.来源}</span>
                <span>数据来源：市场</span>
                {项.环境变量.length ? <span title="安装后需在设置 → MCP 中补充">需配置 {项.环境变量.join('、')}</span> : null}
                {项.官网 ? <a href={项.官网} target="_blank" rel="noreferrer">官网</a> : null}
              </div>
              <div className="x-插件卡脚">
                <button type="button" className="x-资源次钮" disabled={Boolean(安装中) || !项.可添加} onClick={() => void 安装(项, false)}>
                  {安装中 === `${项.id}:停用` ? '安装中…' : '安装'}
                </button>
                <button type="button" className="x-资源主钮" disabled={Boolean(安装中) || !项.可添加} onClick={() => void 安装(项, true)}>
                  {安装中 === `${项.id}:启用` ? '安装并启用中…' : '安装并启用'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {管理开 ? (
        <section className="x-插件管理">
          <div className="x-插件管理列">
            {属性.市场们.map((项) => (
              <div key={项.id} className="x-插件管理行">
                <div>
                  <strong>{项.名称}</strong>
                  <span>{项.协议} · {项.内容类型} · {项.地址}</span>
                </div>
                <div>
                  <button type="button" className="x-资源次钮" onClick={() => 编辑市场(项)}>编辑</button>
                  <button type="button" className="x-资源次钮" onClick={() => void 删除市场(项)}>删除</button>
                </div>
              </div>
            ))}
          </div>
          <div className="x-插件管理表单">
            <div className="x-插件管理表单头">
              <strong>{草稿.id ? '编辑市场' : '新增市场'}</strong>
              {草稿.id ? <button type="button" className="x-资源次钮" onClick={() => 设草稿({ ...空市场 })}>取消编辑</button> : null}
            </div>
            <label>名称<input value={草稿.名称} onChange={(事件) => 设草稿((旧) => ({ ...旧, 名称: 事件.target.value }))} placeholder="例如 MCP Registry" /></label>
            <label>协议
              <select value={草稿.协议} onChange={(事件) => 设草稿((旧) => ({ ...旧, 协议: 事件.target.value as 外部市场写入['协议'] }))}>
                {协议们.map((项) => <option key={项} value={项}>{项}</option>)}
              </select>
            </label>
            <label>内容类型
              <select value={草稿.内容类型} onChange={(事件) => 设草稿((旧) => ({ ...旧, 内容类型: 事件.target.value as 外部市场写入['内容类型'] }))}>
                {类型们.map((项) => <option key={项} value={项}>{项}</option>)}
              </select>
            </label>
            <label>地址<input value={草稿.地址} onChange={(事件) => 设草稿((旧) => ({ ...旧, 地址: 事件.target.value }))} placeholder="https://…" /></label>
            <label>访问令牌<input type="password" value={草稿.令牌 || ''} onChange={(事件) => 设草稿((旧) => ({ ...旧, 令牌: 事件.target.value }))} placeholder="可选，Authorization: Bearer" /></label>
            <label>自定义请求头<input value={草稿.请求头 || ''} onChange={(事件) => 设草稿((旧) => ({ ...旧, 请求头: 事件.target.value }))} placeholder='{"X-Api-Key":"…"}' /></label>
            <label>备注<input value={草稿.备注 || ''} onChange={(事件) => 设草稿((旧) => ({ ...旧, 备注: 事件.target.value }))} placeholder="可选" /></label>
            <div className="x-插件管理动作">
              <button type="button" className="x-资源主钮" disabled={保存中} onClick={() => void 保存市场()}>{保存中 ? '保存中…' : '保存市场'}</button>
              <button type="button" className="x-资源次钮" disabled={测试中} onClick={() => void 测试市场()}>{测试中 ? '测试中…' : '测试连接'}</button>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  )
}

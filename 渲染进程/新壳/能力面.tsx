/**
 * 能力面。
 *
 * 专家团、专家个性、技能和连接器的全部管理都在这里完成；
 * 设置只保留全局偏好，不再作为能力管理的跳板。
 */
import { useEffect, useRef, useState } from 'react'
import type {
  专家团信息,
  专家个性信息,
  技能信息,
  连接器信息,
  技能市场条目,
  外部市场配置
} from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 连接器面 } from './连接器面'

function 错误文本(错误: unknown): string {
  return 错误 instanceof Error ? 错误.message : String(错误 || '未知错误')
}

function 短时间(时间: number): string {
  if (!时间) return '未记录'
  const 值 = new Date(时间)
  return `${值.getMonth() + 1}-${String(值.getDate()).padStart(2, '0')} ${String(值.getHours()).padStart(2, '0')}:${String(
    值.getMinutes()
  ).padStart(2, '0')}`
}

export type 能力页签 = '专家团' | '专家个性' | '技能' | '连接器'

export function 能力面(属性: {
  on进入专家团: () => void
  初始页签?: 能力页签
}) {
  const [页签, 设页签] = useState<能力页签>(属性.初始页签 || '专家团')
  const [团队们, 设团队们] = useState<专家团信息[]>([])
  const [个性们, 设个性们] = useState<专家个性信息[]>([])
  const [技能们, 设技能们] = useState<技能信息[]>([])
  const [连接器们, 设连接器们] = useState<连接器信息[]>([])
  const [市场们, 设市场们] = useState<外部市场配置[]>([])
  const [市场条目, 设市场条目] = useState<技能市场条目[]>([])
  const [关键词, 设关键词] = useState('')
  const [载入, 设载入] = useState(true)
  const [提示, 设提示] = useState('')
  const [切换中, 设切换中] = useState('')
  const [搜索中, 设搜索中] = useState(false)
  const 市场输入 = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    设页签(属性.初始页签 || '专家团')
  }, [属性.初始页签])

  const 刷新 = async () => {
    设载入(true)
    设提示('')
    try {
      const [团队, 个性, 技能, 连接器, 市场] = await Promise.all([
        桥.专家团.列表(),
        桥.专家个性.列表(),
        桥.技能.列表(),
        桥.连接器.列表(),
        桥.市场.列表()
      ])
      设团队们(团队)
      设个性们(个性)
      设技能们(技能)
      设连接器们(连接器)
      设市场们(市场)
    } catch (错误) {
      设提示(`读取能力目录失败：${错误文本(错误)}`)
    } finally {
      设载入(false)
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  const 切换技能 = async (技能: 技能信息) => {
    if (切换中) return
    设切换中(技能.file)
    设提示('')
    try {
      await 桥.技能.启用(技能.file, !技能.enabled)
      设技能们((旧) => 旧.map((项) => 项.file === 技能.file ? { ...项, enabled: !技能.enabled } : 项))
      设提示(`已${技能.enabled ? '停用' : '启用'}「${技能.name}」`)
    } catch (错误) {
      设提示(`切换技能失败：${错误文本(错误)}`)
    } finally {
      设切换中('')
    }
  }

  const 切换个性 = async (项: 专家个性信息) => {
    设提示('')
    try {
      const 新 = await 桥.专家个性.启用(项.id, !项.启用)
      设个性们((旧) => 旧.map((条) => 条.id === 项.id ? 新 : 条))
      设提示(`已${新.启用 ? '启用' : '停用'}「${项.名称}」`)
    } catch (错误) {
      设提示(`切换专家个性失败：${错误文本(错误)}`)
    }
  }

  const 技能市场 = 市场们.find((项) => 项.内容类型 === '技能')
  const 搜索技能 = async () => {
    if (!技能市场) {
      设提示('还没有技能市场，暂时只能使用本机已安装技能。')
      return
    }
    设搜索中(true)
    设提示('')
    try {
      const 结果 = await 桥.市场.技能搜索(技能市场.id, 关键词.trim())
      设市场条目(结果.条目)
      if (结果.说明) 设提示(结果.说明)
      if (结果.条目.length === 0) 设提示('没有找到匹配的技能。')
    } catch (错误) {
      设提示(`搜索技能失败：${错误文本(错误)}`)
    } finally {
      设搜索中(false)
    }
  }

  const 安装技能 = async (项: 技能市场条目) => {
    设提示('')
    try {
      await 桥.市场.技能安装(项.市场id, 项.id)
      await 刷新()
      设提示(`已安装「${项.名称}」；默认停用，可在上方技能卡片里启用。`)
    } catch (错误) {
      设提示(`安装技能失败：${错误文本(错误)}`)
    }
  }

  const 已启用技能 = 技能们.filter((项) => 项.enabled).length
  const 已启用个性 = 个性们.filter((项) => 项.启用).length
  const 启用连接器 = 连接器们.filter((项) => 项.启用).length
  const 主操作 = 页签 === '专家团' ? '新建/管理团队' : 页签 === '技能' ? '安装技能' : ''
  const 执行主操作 = () => {
    if (页签 === '专家团') {
      属性.on进入专家团()
      return
    }
    if (页签 === '技能') {
      市场输入.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      市场输入.current?.focus()
    }
  }

  return (
    <section className="x-资源页">
      <header className="x-资源头">
        <div>
          <span className="x-资源眉">能力目录</span>
          <h1>专家、技能与连接器</h1>
          <p>把可复用的能力集中在这里：专家团负责分工，专家个性负责视角，技能负责方法，连接器负责外部数据。</p>
        </div>
        <div className="x-资源统计">
          <span><b>{团队们.length}</b> 专家团</span>
          <span><b>{已启用个性}</b> 专家个性</span>
          <span><b>{已启用技能}</b> 启用技能</span>
          <span><b>{启用连接器}</b> 启用连接器</span>
        </div>
      </header>

      <div className="x-资源工具条">
        <nav className="x-资源签">
          {(['专家团', '专家个性', '技能', '连接器'] as 能力页签[]).map((项) => (
            <button
              key={项}
              type="button"
              data-能力签={项}
              data-选={页签 === 项 ? '是' : '否'}
              onClick={() => 设页签(项)}
            >
              {项}
              <i>{项 === '专家团' ? 团队们.length : 项 === '专家个性' ? 个性们.length : 项 === '技能' ? 技能们.length : 连接器们.length}</i>
            </button>
          ))}
        </nav>
        <div className="x-资源动作">
          <button type="button" className="x-资源次钮" onClick={() => void 刷新()}>刷新</button>
          {主操作 ? (
            <button type="button" className="x-资源主钮" onClick={执行主操作}>
              {主操作}
            </button>
          ) : null}
        </div>
      </div>

      {提示 ? <div className="x-资源提示">{提示}</div> : null}
      {载入 ? <div className="x-资源空">正在读取能力目录…</div> : null}

      {!载入 && 页签 === '专家团' ? (
        <div className="x-资源网格">
          {团队们.length === 0 ? (
            <div className="x-资源空">
              <strong>还没有专家团</strong>
              <span>在这里直接新建团队，给每个成员分配预算和只读工具白名单。</span>
              <button type="button" className="x-资源主钮" onClick={() => 属性.on进入专家团()}>新建团队</button>
            </div>
          ) : (
            团队们.map((团队) => (
              <article key={团队.id} className="x-资源卡">
                <div className="x-资源卡头">
                  <span className="x-资源标">{团队.启用 ? '启用' : '停用'}</span>
                  <strong>{团队.名称}</strong>
                </div>
                <p>{团队.描述 || '没有填写团队说明。'}</p>
                <div className="x-资源卡脚">
                  <span>{团队.成员ids.length} 成员 · {团队.替补ids.length} 替补</span>
                  <span>{团队.团队Token预算 ? `${团队.团队Token预算} Token 预算` : '不限额'}</span>
                  <button type="button" onClick={属性.on进入专家团}>打开专家团</button>
                </div>
              </article>
            ))
          )}
        </div>
      ) : null}

      {!载入 && 页签 === '专家个性' ? (
        <div className="x-资源网格">
          {个性们.length === 0 ? (
            <div className="x-资源空">
              <strong>还没有专家个性</strong>
              <span>专家个性启用后会写入系统提示，作为补充视角或表达风格。</span>
            </div>
          ) : (
            个性们.map((项) => (
              <article key={项.id} className="x-资源卡" data-态={项.启用 ? '启用' : '停用'}>
                <div className="x-资源卡头">
                  <span className="x-资源标" data-态={项.启用 ? '启用' : '停用'}>{项.启用 ? '已启用' : '未启用'}</span>
                  <strong>{项.名称}</strong>
                </div>
                <p>{项.描述 || 项.标签 || '未填写描述'}</p>
                <div className="x-资源卡脚">
                  <span>{项.类型}</span>
                  <button type="button" onClick={() => void 切换个性(项)}>
                    {项.启用 ? '停用' : '启用'}
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      ) : null}

      {!载入 && 页签 === '技能' ? (
        <>
          <div className="x-资源网格">
            {技能们.length === 0 ? (
              <div className="x-资源空">
                <strong>还没有技能</strong>
                <span>技能是可以被模型按需载入的方法包；安装后会直接出现在这里，可随时开关。</span>
                <button type="button" className="x-资源主钮" onClick={() => { 市场输入.current?.focus(); 市场输入.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }}>去安装</button>
              </div>
            ) : (
              技能们.map((技能) => (
                <article key={技能.name} className="x-资源卡" data-态={技能.enabled ? '启用' : '停用'}>
                  <div className="x-资源卡头">
                    <span className="x-资源标" data-态={技能.enabled ? '启用' : '停用'}>{技能.enabled ? '已启用' : 技能.installed ? '已停用' : '未安装'}</span>
                    <strong>{技能.name}</strong>
                  </div>
                  <p>{技能.description || '没有技能说明。'}</p>
                  <div className="x-资源卡脚">
                    <span>{技能.tags || '无标签'}</span>
                    <span>使用 {技能.useCount} · 成 {技能.successCount} / 败 {技能.failCount}</span>
                    <button
                      type="button"
                      disabled={Boolean(切换中)}
                      onClick={() => void 切换技能(技能)}
                    >
                      {切换中 === 技能.file ? '切换中…' : 技能.enabled ? '停用' : '启用'}
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
          <section className="x-能力市场">
            <div className="x-能力市场头">
              <div>
                <strong>技能市场</strong>
                <span>{技能市场 ? `${技能市场.名称} · 安装后默认停用，可在上方卡片启用` : '还没有配置技能市场，本机技能仍可直接使用'}</span>
              </div>
              <div className="x-能力市场搜">
                <input
                  ref={市场输入}
                  value={关键词}
                  placeholder="搜索技能，留空看热门"
                  onChange={(事件) => 设关键词(事件.target.value)}
                  onKeyDown={(事件) => { if (事件.key === 'Enter') void 搜索技能() }}
                />
                <button type="button" className="x-资源次钮" disabled={搜索中} onClick={() => void 搜索技能()}>
                  {搜索中 ? '搜索中…' : '搜索'}
                </button>
              </div>
            </div>
            {市场条目.length === 0 ? (
              <div className="x-能力市场空">输入关键词后搜索，安装的技能会出现在上方技能卡片里。</div>
            ) : (
              <div className="x-能力市场列">
                {市场条目.map((项) => (
                  <div key={`${项.市场id}_${项.id}`} className="x-能力市场项">
                    <div>
                      <strong>{项.名称}</strong>
                      <span>{项.作者} · v{项.版本} · {项.简介 || '没有简介'}</span>
                    </div>
                    <button type="button" className="x-资源次钮" onClick={() => void 安装技能(项)}>安装</button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}

      {!载入 && 页签 === '连接器' ? (
        <div className="x-能力连接器">
          <连接器面 嵌入 on列表变化={设连接器们} />
        </div>
      ) : null}
    </section>
  )
}

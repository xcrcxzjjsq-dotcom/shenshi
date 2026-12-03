import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import type {
  爬取规则配置,
  汇聚资源条目,
  汇聚资源类型,
  资源采集任务,
  资源汇聚概览,
  资源站点信息
} from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'
import { 反馈提示 } from '../组件/提示框'
import { 搜索框 } from '../组件/搜索框'
import { 加载失败, 载入占位 } from './状态块'

const 空概览: 资源汇聚概览 = { 资源: [], 站点: [], 任务: [] }
const 空规则: 爬取规则配置 = {
  条目选择器: '',
  名称选择器: '',
  简介选择器: '',
  作者选择器: '',
  版本选择器: '',
  类型选择器: '',
  分类选择器: '',
  下载选择器: '',
  链接选择器: '',
  下一页选择器: ''
}

const 规则字段: Array<{ 键: keyof 爬取规则配置; 名称: string; 提示: string }> = [
  { 键: '条目选择器', 名称: '资源卡片', 提示: '.resource-card' },
  { 键: '名称选择器', 名称: '名称', 提示: 'h2, [itemprop="name"]' },
  { 键: '简介选择器', 名称: '简介', 提示: '.description' },
  { 键: '作者选择器', 名称: '作者', 提示: '.author' },
  { 键: '版本选择器', 名称: '版本', 提示: '.version' },
  { 键: '类型选择器', 名称: '资源类型', 提示: '[data-type]' },
  { 键: '分类选择器', 名称: '分类', 提示: '.category' },
  { 键: '下载选择器', 名称: '下载链接', 提示: 'a.download' },
  { 键: '链接选择器', 名称: '详情链接', 提示: 'a[href]' },
  { 键: '下一页选择器', 名称: '下一页', 提示: 'a[rel="next"]' }
]

function 解析请求头(原文: string): Record<string, string> {
  const 结果: Record<string, string> = {}
  for (const 行 of 原文.split(/\r?\n/)) {
    if (!行.trim()) continue
    const 匹配 = /^([^:]+):\s*(.*)$/.exec(行)
    if (!匹配 || !匹配[1].trim()) throw new Error(`请求头格式不正确：${行}；请使用“名称: 内容”`)
    结果[匹配[1].trim()] = 匹配[2]
  }
  return 结果
}

function 是活动任务(任务: 资源采集任务): boolean {
  return 任务.状态 === '等待' || 任务.状态 === '运行中'
}

function 任务已处理数(任务: 资源采集任务): number {
  return 任务.站点们.filter((项) => ['完成', '失败', '已取消'].includes(项.状态)).length
}

export function 资源汇聚面(属性: {
  on资源数变化: (数量: number) => void
  on安装完成?: () => void
  /** 嵌入能力页时由外层分区头承担标题，页内刷新也交给顶部工具条 */
  嵌入?: boolean
  刷新信号?: number
}) {
  const [概览, 设概览] = useState<资源汇聚概览>(空概览)
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  // 反馈统一走全局提示条：保留原“设提示 + 设提示态”写法，级别按文案推断
  const 设提示 = (文本: string) => 反馈提示(文本)
  const 设提示态 = (_态: '成' | '信' | '错') => {}
  const [网址文本, 设网址文本] = useState('')
  const [令牌, 设令牌] = useState('')
  const [请求头文本, 设请求头文本] = useState('')
  const [提交中, 设提交中] = useState(false)
  const [视图, 设视图] = useState<'资源' | '站点' | '任务'>('资源')
  const [查询, 设查询] = useState('')
  const [类型, 设类型] = useState<'' | 汇聚资源类型>('')
  const [站点筛选, 设站点筛选] = useState('')
  const [版本选择, 设版本选择] = useState<Record<string, string>>({})
  const [安装中, 设安装中] = useState('')
  const [规则站点id, 设规则站点id] = useState('')
  const [规则草稿, 设规则草稿] = useState<爬取规则配置>({ ...空规则 })
  const [保存规则中, 设保存规则中] = useState(false)
  const [待删资源id, 设待删资源id] = useState('')
  const [待删站点id, 设待删站点id] = useState('')
  const 文件输入 = useRef<HTMLInputElement | null>(null)

  const 刷新 = useCallback(async (静默 = false) => {
    if (!静默) {
      设载入(true)
      设载入错误('')
    }
    try {
      const 结果 = await 桥.资源汇聚.概览()
      设概览(结果)
      属性.on资源数变化(结果.资源.length)
      设载入错误('')
    } catch (错误) {
      设载入错误(错误文本(错误))
    } finally {
      if (!静默) 设载入(false)
    }
  }, [属性.on资源数变化])

  useEffect(() => {
    void 刷新()
  }, [刷新])

  useEffect(() => {
    if (!属性.刷新信号) return
    void 刷新(true)
    // 只在外部刷新信号变化时静默重拉，避免把 刷新 的回调身份当成触发条件
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [属性.刷新信号])

  const 当前任务 = 概览.任务.find(是活动任务) || 概览.任务[0]
  const 活动任务id = 概览.任务.find(是活动任务)?.id || ''

  useEffect(() => {
    if (!活动任务id) return
    // 2 秒一次，避免大库时每 900ms 拉全量概览造成不必要的磁盘/渲染开销。
    const 计时 = window.setInterval(() => void 刷新(true), 2000)
    return () => window.clearInterval(计时)
  }, [活动任务id, 刷新])

  const 开始采集 = async (覆盖?: { 网址们: string[]; 规则: 爬取规则配置 }) => {
    if (提交中 || 活动任务id) return
    const 网址们 = 覆盖?.网址们 || 网址文本.split(/\r?\n/).map((项) => 项.trim()).filter(Boolean)
    if (!网址们.length) {
      设提示('请至少输入一个完整的 http:// 或 https:// 站点网址。')
      设提示态('错')
      return
    }
    设提交中(true)
    设提示('')
    try {
      const 请求头 = 覆盖 ? {} : 解析请求头(请求头文本)
      await 桥.资源汇聚.开始采集({ 网址们, 令牌: 覆盖 ? '' : 令牌.trim(), 请求头, 规则: 覆盖?.规则 })
      设令牌('')
      设提示(`已创建采集任务，共 ${网址们.length} 个站点；可离开此页，任务会继续运行。`)
      设提示态('信')
      await 刷新(true)
    } catch (错误) {
      设提示(`采集任务未能启动：${错误文本(错误)}`)
      设提示态('错')
    } finally {
      设提交中(false)
    }
  }

  const 导入清单 = async (事件: ChangeEvent<HTMLInputElement>) => {
    const 文件 = 事件.target.files?.[0]
    事件.target.value = ''
    if (!文件) return
    try {
      const 原文 = await 文件.text()
      const 网址们 = 原文.match(/https?:\/\/[^\s,"'<>\\]+/gi) || []
      if (!网址们.length) throw new Error('清单中没有识别到完整网址')
      设网址文本([...new Set(网址们)].join('\n'))
      设提示(`已从「${文件.name}」读取 ${new Set(网址们).size} 个网址，请确认后开始采集。`)
      设提示态('信')
    } catch (错误) {
      设提示(`网址清单导入失败：${错误文本(错误)}`)
      设提示态('错')
    }
  }

  const 取消采集 = async () => {
    if (!当前任务 || !是活动任务(当前任务)) return
    try {
      await 桥.资源汇聚.取消采集(当前任务.id)
      await 刷新(true)
    } catch (错误) {
      设提示(`取消失败：${错误文本(错误)}`)
      设提示态('错')
    }
  }

  const 筛选资源 = useMemo(() => {
    const 词 = 查询.trim().toLocaleLowerCase('zh-CN')
    return 概览.资源.filter((项) => {
      if (类型 && 项.类型 !== 类型) return false
      if (站点筛选 && 项.站点id !== 站点筛选) {
        const 站点 = 概览.站点.find((站) => 站.id === 站点筛选)
        const 来自此站 = 项.来源们.some((来源) => {
          try {
            return Boolean(站点) && new URL(来源).origin === new URL(站点!.网址).origin
          } catch {
            return false
          }
        })
        if (!来自此站) return false
      }
      if (!词) return true
      return `${项.名称} ${项.简介} ${项.作者} ${项.站点名称} ${项.分类.join(' ')} ${项.标签.join(' ')}`.toLocaleLowerCase('zh-CN').includes(词)
    })
  }, [概览.资源, 概览.站点, 查询, 类型, 站点筛选])

  const 安装资源 = async (资源: 汇聚资源条目) => {
    if (安装中) return
    const 版本 = 版本选择[资源.id] ?? 资源.版本 ?? 资源.版本们[0]?.版本 ?? ''
    设安装中(资源.id)
    设提示('')
    try {
      const 结果 = await 桥.资源汇聚.安装(资源.id, 版本)
      设概览((旧) => ({ ...旧, 资源: 旧.资源.map((项) => 项.id === 资源.id ? 结果.资源 : 项) }))
      设提示(结果.message)
      设提示态('成')
      // 安装后会新增技能/专家/插件，父级能力页必须重新拉列表，不能只靠这里改概览。
      属性.on安装完成?.()
    } catch (错误) {
      设提示(`安装「${资源.名称}」失败：${错误文本(错误)}`)
      设提示态('错')
    } finally {
      设安装中('')
    }
  }

  const 删除资源 = async (资源: 汇聚资源条目) => {
    if (待删资源id !== 资源.id || 安装中) return
    设提示('')
    try {
      const 结果 = await 桥.资源汇聚.删除资源(资源.id)
      设概览(结果)
      属性.on资源数变化(结果.资源.length)
      设待删资源id('')
      设提示(`已从资源库删除「${资源.名称}」；已安装副本不会被改动。`)
      设提示态('成')
    } catch (错误) {
      设提示(`删除「${资源.名称}」失败：${错误文本(错误)}`)
      设提示态('错')
    }
  }

  const 删除站点 = async (站点: 资源站点信息) => {
    if (待删站点id !== 站点.id || Boolean(活动任务id)) return
    设提示('')
    try {
      const 结果 = await 桥.资源汇聚.删除站点(站点.id)
      设概览(结果)
      属性.on资源数变化(结果.资源.length)
      设待删站点id('')
      if (规则站点id === 站点.id) 设规则站点id('')
      设提示(`已移除站点「${站点.名称}」及其本机凭据；已入库资源仍保留在资源库。`)
      设提示态('成')
    } catch (错误) {
      设提示(`移除站点「${站点.名称}」失败：${错误文本(错误)}`)
      设提示态('错')
    }
  }

  const 选择规则站点 = (站点: 资源站点信息) => {
    设规则站点id(站点.id)
    设规则草稿({ ...空规则, ...站点.规则 })
  }

  const 保存规则 = async (重新采集: boolean) => {
    const 站点 = 概览.站点.find((项) => 项.id === 规则站点id)
    if (!站点 || 保存规则中) return
    设保存规则中(true)
    设提示('')
    try {
      await 桥.资源汇聚.保存规则(站点.id, 规则草稿)
      await 刷新(true)
      if (重新采集) await 开始采集({ 网址们: [站点.网址], 规则: 规则草稿 })
      else {
        设提示(`已保存「${站点.名称}」的网页采集规则。`)
        设提示态('成')
      }
    } catch (错误) {
      设提示(`规则保存失败：${错误文本(错误)}`)
      设提示态('错')
    } finally {
      设保存规则中(false)
    }
  }

  const 已处理 = 当前任务 ? 任务已处理数(当前任务) : 0
  const 进度 = 当前任务?.站点们.length ? Math.round(已处理 / 当前任务.站点们.length * 100) : 0

  if (载入 && !概览.资源.length && !概览.站点.length) {
    return <载入占位 标题="正在读取资源汇聚库…" 说明="统一资源、站点和采集记录会一起载入。" />
  }
  if (载入错误 && !概览.资源.length && !概览.站点.length) {
    return <加载失败 标题="资源汇聚库读取失败" 详情={载入错误} 重试={() => void 刷新()} 重试中={载入} />
  }

  return (
    <div className="x-汇聚">
      <header className="x-汇聚头" data-嵌入={属性.嵌入 ? '是' : '否'}>
        {属性.嵌入 ? null : (
          <div>
            <h2>多源资源汇聚</h2>
            <p>输入站点网址，自动识别开放接口；无接口时按 robots 规则采集网页，统一入库后再校验安装。</p>
          </div>
        )}
        <dl className="x-汇聚统计" aria-label="资源汇聚统计">
          <div><dt>统一资源</dt><dd>{概览.资源.length}</dd></div>
          <div><dt>接入站点</dt><dd>{概览.站点.length}</dd></div>
          <div><dt>元数据完整</dt><dd>{概览.资源.filter((项) => 项.完整性.完整).length}</dd></div>
        </dl>
      </header>

      <section className="x-汇聚接入" aria-labelledby="汇聚接入标题">
        <div className="x-汇聚网址">
          <label id="汇聚接入标题" htmlFor="汇聚网址">站点网址 <span>每行一个，单批最多 100 个</span></label>
          <textarea
            id="汇聚网址"
            value={网址文本}
            onChange={(事件) => 设网址文本(事件.target.value)}
            placeholder={'https://market.example.com\nhttps://skills.example.org'}
            rows={3}
            spellCheck={false}
          />
          <div className="x-汇聚接入动作">
            <input ref={文件输入} className="x-汇聚隐藏输入" type="file" accept=".txt,.csv,.json,text/plain,text/csv,application/json" onChange={(事件) => void 导入清单(事件)} />
            <button type="button" className="x-资源次钮" onClick={() => 文件输入.current?.click()}>导入网址清单</button>
            <span>支持 TXT、CSV、JSON</span>
            <button type="button" className="x-资源主钮" disabled={提交中 || Boolean(活动任务id)} onClick={() => void 开始采集()}>
              {提交中 ? '正在创建…' : 活动任务id ? '采集进行中' : '识别并采集'}
            </button>
          </div>
        </div>
        <details className="x-汇聚鉴权">
          <summary>鉴权与请求头 <span>仅私有站点需要</span></summary>
          <label htmlFor="汇聚令牌">访问令牌</label>
          <input id="汇聚令牌" type="password" value={令牌} onChange={(事件) => 设令牌(事件.target.value)} placeholder="Bearer 令牌，不会在界面回显" autoComplete="off" />
          <label htmlFor="汇聚请求头">自定义请求头</label>
          <textarea id="汇聚请求头" value={请求头文本} onChange={(事件) => 设请求头文本(事件.target.value)} placeholder={'X-API-Key: your-key\nAccept: application/json'} rows={2} spellCheck={false} />
          <p>同名站点会复用已保存凭据；凭据只发往来源站，跨源分页会被拦截。</p>
        </details>
      </section>

      {载入错误 ? <div className="x-资源提示" data-态="错" role="alert">后台刷新失败：{载入错误} <button type="button" onClick={() => void 刷新()}>重试</button></div> : null}

      {当前任务 ? (
        <section className="x-汇聚进度" aria-live="polite">
          <div className="x-汇聚进度头">
            <div>
              <span className="x-汇聚状态" data-态={当前任务.状态}>{当前任务.状态}</span>
              <strong>{当前任务.阶段}</strong>
            </div>
            <span>{已处理}/{当前任务.站点们.length} 站点 · 发现 {当前任务.发现数} · 去重 {当前任务.重复数}</span>
            {是活动任务(当前任务) ? <button type="button" className="x-资源次钮" onClick={() => void 取消采集()}>取消任务</button> : null}
          </div>
          <progress max={100} value={是活动任务(当前任务) && !已处理 ? 5 : 进度} aria-label={`采集进度 ${进度}%`} />
          <div className="x-汇聚站点任务">
            {当前任务.站点们.map((项) => (
              <div key={项.网址} data-态={项.状态}>
                <span>{项.状态}</span><strong title={项.网址}>{项.网址}</strong><small>{项.说明 || '等待处理'}{项.资源数 ? ` · ${项.资源数} 项` : ''}</small>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <nav className="x-汇聚视图签" aria-label="资源汇聚视图">
        {([['资源', `统一资源库 ${筛选资源.length}`], ['站点', `站点与规则 ${概览.站点.length}`], ['任务', `采集记录 ${概览.任务.length}`]] as const).map(([键, 名称]) => (
          <button key={键} type="button" data-选={视图 === 键 ? '是' : '否'} onClick={() => 设视图(键)}>{名称}</button>
        ))}
        {属性.嵌入 ? null : (
          <button type="button" className="x-汇聚刷新" disabled={载入} onClick={() => void 刷新()}>{载入 ? '刷新中…' : '刷新'}</button>
        )}
      </nav>

      {视图 === '资源' ? (
        <section className="x-汇聚资源区">
          <div className="x-汇聚筛选">
            <搜索框 值={查询} 改值={设查询} 占位="搜索名称、作者、分类或标签" 标签="搜索汇聚资源" />
            <select value={类型} onChange={(事件) => 设类型(事件.target.value as '' | 汇聚资源类型)} aria-label="按资源类型筛选">
              <option value="">全部类型</option><option value="技能">技能</option><option value="插件">插件</option><option value="专家">专家</option><option value="连接器">连接器</option>
            </select>
            <select value={站点筛选} onChange={(事件) => 设站点筛选(事件.target.value)} aria-label="按来源站点筛选">
              <option value="">全部来源</option>
              {概览.站点.map((项) => <option key={项.id} value={项.id}>{项.名称}</option>)}
            </select>
          </div>
          {!筛选资源.length ? (
            <div className="x-资源空 x-汇聚空">
              <strong>{概览.资源.length ? '没有符合筛选条件的资源' : '从第一个站点开始汇聚'}</strong>
              <span>{概览.资源.length ? '调整关键词、类型或来源筛选后再看。' : '在上方粘贴站点网址。工具会先探测开放接口，再进行合规网页采集；发现的技能、插件、专家与连接器会统一显示在这里。'}</span>
            </div>
          ) : (
            <div className="x-汇聚资源列">
              {筛选资源.map((资源) => {
                const 所选 = 版本选择[资源.id] ?? 资源.版本 ?? 资源.版本们[0]?.版本 ?? ''
                const 版本 = 资源.版本们.find((项) => 项.版本 === 所选) || 资源.版本们[0]
                const 可安装 = Boolean(版本 && (版本.内容 || 版本.下载地址 || 版本.配置))
                const 有新版本 = Boolean(
                  资源.安装?.版本 && 资源.版本 && 资源.安装.版本 !== 资源.版本
                )
                return (
                  <article className="x-汇聚资源" key={资源.id}>
                    <div className="x-汇聚资源正文">
                      <div className="x-汇聚资源标行">
                        <span data-类型={资源.类型}>{资源.类型}</span>
                        {!资源.完整性.完整 ? <span data-态="缺" title={资源.完整性.缺失字段.join('、')}>缺少 {资源.完整性.缺失字段.join('、')}</span> : <span data-态="全">字段完整</span>}
                        {资源.来源们.length > 1 ? <span>已合并 {资源.来源们.length} 个来源</span> : null}
                        {有新版本 ? <span data-态="新" title={`已装 ${资源.安装?.版本}，来源最新 ${资源.版本}`}>可更新</span> : null}
                      </div>
                      <h3>{资源.名称}</h3>
                      <p>{资源.简介 || '来源站未提供简介。'}</p>
                      <div className="x-汇聚标签">{[...资源.分类, ...资源.标签].slice(0, 8).map((项) => <span key={项}>{项}</span>)}</div>
                      <footer>
                        <span>{资源.作者 || '未知作者'} · {资源.站点名称}</span>
                        <span>下载 {资源.下载量.toLocaleString('zh-CN')} · 星标 {资源.星标.toLocaleString('zh-CN')}</span>
                        {资源.安装 ? <span>已安装副本</span> : (
                          <button
                            type="button"
                            className="x-资源次钮"
                            data-险={待删资源id === 资源.id ? '是' : undefined}
                            disabled={Boolean(安装中)}
                            onClick={() => (待删资源id === 资源.id ? void 删除资源(资源) : 设待删资源id(资源.id))}
                          >
                            {待删资源id === 资源.id ? '确认删除' : '删除'}
                          </button>
                        )}
                      </footer>
                    </div>
                    <div className="x-汇聚安装">
                      <label>版本
                        <select value={所选} disabled={!资源.版本们.length || Boolean(安装中)} onChange={(事件) => 设版本选择((旧) => ({ ...旧, [资源.id]: 事件.target.value }))}>
                          {资源.版本们.map((项, 序) => <option key={`${项.版本}_${项.站点id}_${序}`} value={项.版本}>{项.版本 || '未标版本'}{项.下载地址 ? ' · 下载包' : 项.配置 ? ' · 配置' : ' · 正文'}</option>)}
                        </select>
                      </label>
                      <button type="button" className="x-资源主钮" disabled={!可安装 || Boolean(安装中)} title={可安装 ? '下载并校验后安装，安装后默认停用' : '此版本没有正文、下载地址或插件配置'} onClick={() => void 安装资源(资源)}>
                        {安装中 === 资源.id ? '校验安装中…' : 资源.安装 ? (有新版本 ? `更新到 ${资源.版本}` : '安装所选版本') : '下载并安装'}
                      </button>
                      <small>{资源.安装 ? `已装 ${资源.安装.版本 || '未标版本'}${有新版本 ? ` · 最新 ${资源.版本}` : ''} · SHA-256 已记录` : 版本?.校验值 ? '来源已提供 SHA-256' : '安装后记录 SHA-256'}</small>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      ) : null}

      {视图 === '站点' ? (
        <section className="x-汇聚站点区">
          <div className="x-汇聚站点列">
            {!概览.站点.length ? <div className="x-资源空"><strong>还没有接入站点</strong><span>成功采集后，站点类型、接入协议和网页规则会保存在这里。</span></div> : null}
            {概览.站点.map((站点) => (
              <article key={站点.id} className="x-汇聚站点卡" data-选={规则站点id === 站点.id ? '是' : '否'}>
                <div><span>{站点.采集方式}</span><span>{站点.协议}</span><span>{站点.内容类型}</span></div>
                <h3>{站点.名称}</h3>
                <p title={站点.网址}>{站点.网址}</p>
                <footer>
                  <span>{概览.资源.filter((资源) => 资源.站点id === 站点.id).length} 项主来源资源</span>
                  <button type="button" className="x-资源次钮" onClick={() => 选择规则站点(站点)}>配置规则</button>
                  <button type="button" className="x-资源次钮" disabled={Boolean(活动任务id) || 提交中} onClick={() => void 开始采集({ 网址们: [站点.网址], 规则: 站点.规则 })}>重新采集</button>
                  <button
                    type="button"
                    className="x-资源次钮"
                    data-险={待删站点id === 站点.id ? '是' : undefined}
                    disabled={Boolean(活动任务id) || 提交中}
                    onClick={() => (待删站点id === 站点.id ? void 删除站点(站点) : 设待删站点id(站点.id))}
                  >
                    {待删站点id === 站点.id ? '确认移除' : '移除站点'}
                  </button>
                </footer>
              </article>
            ))}
          </div>
          {规则站点id ? (
            <section className="x-汇聚规则" aria-labelledby="规则编辑标题">
              <div className="x-汇聚规则头">
                <div><h3 id="规则编辑标题">网页采集规则</h3><p>{概览.站点.find((项) => 项.id === 规则站点id)?.名称} · 留空字段使用自动识别</p></div>
                <button type="button" className="x-资源次钮" onClick={() => 设规则站点id('')}>关闭</button>
              </div>
              <div className="x-汇聚规则网格">
                {规则字段.map((字段) => (
                  <label key={字段.键}>{字段.名称}
                    <input value={规则草稿[字段.键]} onChange={(事件) => 设规则草稿((旧) => ({ ...旧, [字段.键]: 事件.target.value }))} placeholder={字段.提示} spellCheck={false} />
                  </label>
                ))}
              </div>
              <p className="x-汇聚规则说明">支持标签、class、id、属性与后代选择器，可用逗号分隔多组规则。复杂伪类和子代组合符请简化为后代选择器。</p>
              <div className="x-汇聚规则动作">
                <button type="button" className="x-资源次钮" disabled={保存规则中} onClick={() => void 保存规则(false)}>保存规则</button>
                <button type="button" className="x-资源主钮" disabled={保存规则中 || Boolean(活动任务id)} onClick={() => void 保存规则(true)}>{保存规则中 ? '保存中…' : '保存并重新采集'}</button>
              </div>
            </section>
          ) : null}
        </section>
      ) : null}

      {视图 === '任务' ? (
        <section className="x-汇聚历史">
          {!概览.任务.length ? <div className="x-资源空"><strong>还没有采集记录</strong><span>每次单站点或批量采集的进度、错误和去重数量都会保留。</span></div> : null}
          {概览.任务.map((任务) => (
            <details key={任务.id} className="x-汇聚历史项" open={任务.id === 当前任务?.id}>
              <summary><span className="x-汇聚状态" data-态={任务.状态}>{任务.状态}</span><strong>{任务.阶段}</strong><time>{new Date(任务.开始时间).toLocaleString('zh-CN')}</time></summary>
              <div className="x-汇聚历史统计">站点 {任务.站点们.length} · 成功 {任务.完成站点数} · 发现 {任务.发现数} · 入库 {任务.入库数} · 重复 {任务.重复数}</div>
              {任务.站点们.map((项) => <div className="x-汇聚历史站" key={项.网址} data-态={项.状态}><span>{项.状态}</span><strong>{项.网址}</strong><p>{项.说明}</p></div>)}
              {任务.错误们.length ? <div className="x-汇聚历史错" role="alert">{任务.错误们.map((项) => <p key={项}>{项}</p>)}</div> : null}
            </details>
          ))}
        </section>
      ) : null}
    </div>
  )
}

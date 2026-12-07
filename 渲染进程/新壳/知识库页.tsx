/**
 * 知识库独立首页。
 *
 * 与「知识」页分开：这里只处理本地资料的导入、索引、语义状态、文档预览和召回测试；
 * 产物与待办仍留在「知识」页，避免一个页面同时承担资料库和任务归档。
 */
import { useEffect, useMemo, useState } from 'react'
import type {
  索引进度,
  知识库统计,
  知识库嵌入状态,
  知识文档摘要,
  知识集合摘要,
  知识片段
} from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 确认 } from '../组件/确认框'
import { 反馈提示 } from '../组件/提示框'
import { 错误文本 } from './反馈'
import { 加载失败, 载入占位 } from './状态块'

type 文档类型 = 'markdown' | 'pdf' | 'docx' | 'xlsx' | 'code' | 'text' | 'other'

function 类型标签(类型?: string): { 文: string; 类: 文档类型 } {
  const 规范 = (类型 || 'other') as 文档类型
  const 文案: Record<文档类型, string> = {
    markdown: 'MD',
    pdf: 'PDF',
    docx: 'DOC',
    xlsx: 'XLS',
    code: 'CODE',
    text: 'TXT',
    other: '文件'
  }
  return { 文: 文案[规范] || '文件', 类: 规范 }
}

function 大小文本(字节?: number): string {
  const 值 = Number(字节 || 0)
  if (!值) return ''
  if (值 < 1024) return `${值} B`
  if (值 < 1024 * 1024) return `${(值 / 1024).toFixed(1)} KB`
  return `${(值 / 1024 / 1024).toFixed(1)} MB`
}

function 日期文本(时间?: number): string {
  if (!时间) return ''
  const 值 = new Date(时间)
  return `${值.getFullYear()}-${String(值.getMonth() + 1).padStart(2, '0')}-${String(值.getDate()).padStart(2, '0')}`
}

export function 知识库面(属性: { on去设置页?: (页: string) => void }) {
  const [统计, 设统计] = useState<知识库统计 | null>(null)
  const [文档们, 设文档们] = useState<知识文档摘要[]>([])
  const [集合们, 设集合们] = useState<知识集合摘要[]>([])
  const [嵌入, 设嵌入] = useState<知识库嵌入状态 | null>(null)
  const [知识目录, 设知识目录] = useState('')
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const [刷新中, 设刷新中] = useState(false)
  const [导入中, 设导入中] = useState(false)
  const [重建中, 设重建中] = useState(false)
  const [进度, 设进度] = useState<索引进度 | null>(null)
  const [集合筛选, 设集合筛选] = useState('全部')
  const [词, 设词] = useState('')
  const [展开表, 设展开表] = useState<Record<string, 知识片段[] | null>>({})
  const [召回词, 设召回词] = useState('')
  const [召回果, 设召回果] = useState<知识片段[] | null>(null)
  const [召回中, 设召回中] = useState(false)

  const 提示 = (文本: string) => 反馈提示(文本)

  const 读取 = async (显示载入 = false) => {
    if (显示载入) 设载入(true)
    设刷新中(true)
    设载入错误('')
    try {
      const [统计值, 文档值, 集合值, 嵌入值, 设置] = await Promise.all([
        桥.知识库.统计(),
        桥.知识库.列表(),
        桥.知识库.集合列表(),
        桥.知识库.嵌入状态(),
        桥.设置.读取()
      ])
      设统计(统计值)
      设文档们(文档值)
      设集合们(集合值)
      设嵌入(嵌入值)
      设知识目录(String(设置.知识库目录 || ''))
    } catch (错误) {
      设载入错误(错误文本(错误))
    } finally {
      设载入(false)
      设刷新中(false)
    }
  }

  useEffect(() => {
    void 读取(true)
  }, [])

  useEffect(() => {
    return 桥.知识库.进度((状态) => {
      设进度(状态)
      if (状态.阶段 === '完成') {
        window.setTimeout(() => 设进度(null), 1500)
      }
    })
  }, [])

  const 过滤文档 = useMemo(() => {
    const 键 = 词.trim().toLowerCase()
    return 文档们.filter((项) => {
      if (集合筛选 !== '全部' && 项.collection !== 集合筛选) return false
      if (!键) return true
      return `${项.title}${项.source}${项.collection}${(项.标签 || []).join(' ')}${项.摘要 || ''}`.toLowerCase().includes(键)
    })
  }, [文档们, 词, 集合筛选])

  const 导入 = async () => {
    if (导入中) return
    let 目录 = ''
    try {
      目录 = (await 桥.系统.选择目录('选择要导入知识库的文件夹', 知识目录)) || ''
    } catch (错误) {
      提示(`选择目录失败：${错误文本(错误)}`)
      return
    }
    if (!目录) return
    await 索引(目录)
  }

  const 索引 = async (目录?: string) => {
    if (导入中) return
    设导入中(true)
    设进度(null)
    try {
      const 结果 = await 桥.知识库.索引文件夹(目录 || undefined)
      const 未变 = 结果.未变 || 0
      提示(`索引完成：入库 ${结果.入库} 篇${未变 ? `，其中 ${未变} 篇内容未变已跳过` : ''}，跳过 ${结果.跳过.length} 个文件`)
      await 读取()
    } catch (错误) {
      提示(`索引失败：${错误文本(错误)}`)
    } finally {
      设导入中(false)
      设进度(null)
    }
  }

  const 重建 = async () => {
    if (重建中) return
    设重建中(true)
    try {
      const 概念数 = await 桥.知识库.重建概念索引()
      let 向量说明 = ''
      if (嵌入?.可用) {
        const 向量 = await 桥.知识库.重建向量索引()
        向量说明 = `，向量 ${向量.成功}/${向量.总数} 块`
      }
      提示(`索引已重建：概念 ${概念数} 块${向量说明}`)
      await 读取()
    } catch (错误) {
      提示(`重建失败：${错误文本(错误)}`)
    } finally {
      设重建中(false)
    }
  }

  const 删除文档 = async (标题: string) => {
    if (!(await 确认(`删除知识文档「${标题}」？`, { 危险: true, 确认文字: '删除' }))) return
    try {
      await 桥.知识库.删除(标题)
      提示('已删除该知识文档。')
      await 读取()
    } catch (错误) {
      提示(`删除失败：${错误文本(错误)}`)
    }
  }

  const 移动文档 = async (标题: string, 集合: string) => {
    try {
      await 桥.知识库.设文档集合(标题, 集合)
      提示(`已移动到「${集合}」`)
      await 读取()
    } catch (错误) {
      提示(`移动失败：${错误文本(错误)}`)
    }
  }

  const 切换预览 = async (标题: string) => {
    if (展开表[标题] !== undefined) {
      设展开表((旧) => {
        const 新 = { ...旧 }
        delete 新[标题]
        return 新
      })
      return
    }
    设展开表((旧) => ({ ...旧, [标题]: null }))
    try {
      const 片段们 = await 桥.知识库.文档片段(标题, 3)
      设展开表((旧) => ({ ...旧, [标题]: 片段们 }))
    } catch (错误) {
      提示(`读取片段失败：${错误文本(错误)}`)
      设展开表((旧) => ({ ...旧, [标题]: [] }))
    }
  }

  const 跑召回 = async () => {
    const 查询 = 召回词.trim()
    if (!查询) {
      提示('先输入一个要测试的问题或关键词。')
      return
    }
    设召回中(true)
    try {
      const 集合 = 集合筛选 === '全部' ? undefined : 集合筛选
      设召回果(await 桥.知识库.检索(查询, 8, 集合))
    } catch (错误) {
      提示(`召回测试失败：${错误文本(错误)}`)
    } finally {
      设召回中(false)
    }
  }

  const 通道标签 = (项: 知识片段) => {
    const 通道 = 项.命中通道
    if (!通道) return []
    const 标签: Array<{ 名: string; 分: number; 类: string }> = []
    if (通道.语义) 标签.push({ 名: '语义', 分: Number(项.通道分?.语义 || 0), 类: '语义' })
    if (通道.FTS) 标签.push({ 名: 'FTS', 分: Number(项.通道分?.FTS || 0), 类: 'FTS' })
    if (通道.概念) 标签.push({ 名: '概念', 分: Number(项.通道分?.概念 || 0), 类: '概念' })
    if (通道.字面) 标签.push({ 名: '字面', 分: Number(项.通道分?.字面 || 0), 类: '字面' })
    return 标签
  }

  if (载入 && !统计) {
    return (
      <section className="x-知识库页">
        <载入占位 标题="正在读取本地知识库…" 说明="文档、集合、向量状态与召回配置会一起回来。" />
      </section>
    )
  }

  if (载入错误 && !统计) {
    return (
      <section className="x-知识库页">
        <加载失败 标题="知识库读取失败" 详情={载入错误} 重试={() => void 读取(true)} 重试中={载入} />
      </section>
    )
  }

  return (
    <section className="x-知识库页">
      <header className="x-知识库头">
        <div className="x-知识库头文">
          <span className="x-知识库眉">知识库</span>
          <h1>本地知识，先查这里</h1>
          <p>导入自己的文档，在本机做语义检索；查不到再联网。原文只保存在本机，不会上传。</p>
        </div>
        <div className="x-知识库头钮">
          <button type="button" className="x-资源次钮" disabled={刷新中} onClick={() => void 读取()}>
            {刷新中 ? '刷新中…' : '刷新'}
          </button>
          <button type="button" className="x-资源次钮" disabled={导入中} onClick={() => void 索引()}>
            {导入中 ? '索引中…' : '索引默认目录'}
          </button>
          <button type="button" className="x-资源主钮" disabled={导入中} onClick={() => void 导入()}>
            {导入中 ? '导入中…' : '导入资料'}
          </button>
        </div>
      </header>

      <div className="x-知识库统计" aria-label="知识库统计">
        {[
          ['文档', 统计?.文档数 || 0],
          ['片段', 统计?.块数 || 0],
          ['集合', 统计?.集合数 || 0],
          ['标签', 统计?.标签数 || 0],
          ['已向量化', 统计?.已向量化 || 0]
        ].map(([名, 值]) => (
          <div key={String(名)} className="x-知识库统计项">
            <strong>{值}</strong>
            <span>{名}</span>
          </div>
        ))}
      </div>

      <div className="x-知识库嵌入" data-可用={嵌入?.可用 ? '是' : '否'} data-运行={嵌入?.运行中 ? '是' : '否'}>
        <span className="x-知识库嵌入标" aria-hidden="true">{嵌入?.可用 ? '✓' : '○'}</span>
        <div className="x-知识库嵌入文">
          <strong>语义检索</strong>
          <span>
            {嵌入?.可用
              ? `${嵌入.模型名 || '本地嵌入模型'}${嵌入.维度 ? ` · ${嵌入.维度} 维` : ''}${嵌入.运行中 ? ' · 运行中' : ' · 待加载'}${嵌入.缓存数 ? ` · 缓存 ${嵌入.缓存数}` : ''}`
              : 嵌入?.说明 || '未安装本地嵌入模型，当前退回 FTS5 + 概念检索'}
          </span>
        </div>
        <div className="x-知识库嵌入钮">
          {嵌入?.可用 ? (
            <span className="x-知识库小字">{统计?.向量模型 || '向量索引可用'}</span>
          ) : (
            <button type="button" className="x-资源次钮" onClick={() => 属性.on去设置页?.('模型')}>
              去安装嵌入模型
            </button>
          )}
        </div>
      </div>

      {进度 ? (
        <div className="x-知识库进度" role="status">
          <div>
            <strong>{进度.阶段}</strong>
            <span>{进度.总数 ? `${进度.已处理}/${进度.总数}` : ''}{进度.当前 ? ` · ${进度.当前}` : ''}</span>
          </div>
        </div>
      ) : null}

      <div className="x-知识库布局">
        <div className="x-知识库主列">
          <div className="x-知识库工具条">
            <div className="x-知识库筛选" role="group" aria-label="按集合筛选文档">
              <button type="button" data-选={集合筛选 === '全部' ? '是' : '否'} onClick={() => 设集合筛选('全部')}>
                全部 <span>{文档们.length}</span>
              </button>
              {集合们.map((项) => (
                <button
                  key={项.name}
                  type="button"
                  data-选={集合筛选 === 项.name ? '是' : '否'}
                  onClick={() => 设集合筛选(项.name)}
                >
                  {项.name} <span>{项.文档数}</span>
                </button>
              ))}
            </div>
            <input
              className="x-输入小 x-知识库搜索"
              value={词}
              placeholder="搜标题、摘要、标签或来源"
              onChange={(事件) => 设词(事件.target.value)}
            />
          </div>

          {过滤文档.length === 0 ? (
            <div className="x-知识库空">
              <strong>{文档们.length === 0 ? '还没有知识文档' : '没有匹配的文档'}</strong>
              <span>{文档们.length === 0 ? '导入一个文件夹，Markdown、TXT、PDF、Word、Excel 都可以。' : '换一个关键词或集合筛选。'}</span>
              {文档们.length === 0 ? (
                <button type="button" className="x-资源主钮" disabled={导入中} onClick={() => void 导入()}>
                  导入资料
                </button>
              ) : null}
            </div>
          ) : (
            <div className="x-知识库文档列">
              {过滤文档.map((项) => {
                const 类型 = 类型标签(项.文档类型)
                const 展开 = 展开表[项.title] !== undefined
                return (
                  <article key={项.title} className="x-知识库文档" data-展开={展开 ? '是' : '否'}>
                    <div className="x-知识库文档头">
                      <span className="x-知识库类型" data-类型={类型.类}>{类型.文}</span>
                      <strong className="x-知识库文档题">{项.title}</strong>
                      {项.导入时间 ? <span className="x-知识库日期">{日期文本(项.导入时间)}</span> : null}
                    </div>
                    <p className="x-知识库文档摘要">{项.摘要 || '暂无摘要；重新导入该文档后会生成。'}</p>
                    {项.标签?.length ? (
                      <div className="x-知识库标签行">
                        {项.标签.map((标签) => <span key={标签} className="x-知识库标签">{标签}</span>)}
                      </div>
                    ) : null}
                    <div className="x-知识库文档元">
                      <span>{项.source || '本机导入'}</span>
                      <span>集合：{项.collection || '默认'}</span>
                      <span>{项.块数} 块 · {项.字数} 字</span>
                      {项.文件大小 ? <span>{大小文本(项.文件大小)}</span> : null}
                    </div>
                    <div className="x-知识库文档钮">
                      <button type="button" onClick={() => void 切换预览(项.title)}>{展开 ? '收起片段' : '展开片段'}</button>
                      <select
                        value={项.collection}
                        title="移动到其他集合"
                        onChange={(事件) => void 移动文档(项.title, 事件.target.value)}
                      >
                        {集合们.map((集) => <option key={集.name} value={集.name}>{集.name}</option>)}
                      </select>
                      <button type="button" className="x-知识库危险" onClick={() => void 删除文档(项.title)}>删除</button>
                    </div>
                    {展开 ? (
                      <div className="x-知识库片段">
                        {展开表[项.title] === null ? (
                          <span className="x-知识库小字">正在读取片段…</span>
                        ) : (展开表[项.title] || []).length === 0 ? (
                          <span className="x-知识库小字">没有可预览的片段。</span>
                        ) : (
                          (展开表[项.title] || []).map((片) => (
                            <div key={片.id} className="x-知识库片段项">
                              <span className="x-知识库片段序">#{片.id}</span>
                              <span className="x-知识库片段文">{片.content.slice(0, 260)}{片.content.length > 260 ? '…' : ''}</span>
                            </div>
                          ))
                        )}
                      </div>
                    ) : null}
                  </article>
                )
              })}
            </div>
          )}
        </div>

        <aside className="x-知识库侧列">
          <section className="x-知识库卡">
            <div className="x-知识库卡头">
              <strong>索引与维护</strong>
              <span>{统计?.文档数 || 0} 篇 · {统计?.块数 || 0} 块</span>
            </div>
            <div className="x-知识库目录" title={知识目录}>
              <span>默认目录</span>
              <strong>{知识目录 || '未设置'}</strong>
            </div>
            <div className="x-知识库卡钮">
              <button type="button" className="x-资源次钮" onClick={() => 属性.on去设置页?.('知识库')}>检索设置</button>
              <button type="button" className="x-资源次钮" disabled={重建中 || 导入中} onClick={() => void 重建()}>
                {重建中 ? '重建中…' : '重建索引'}
              </button>
            </div>
            <p className="x-知识库小字">
              重建会重算概念倒排；嵌入模型可用时同时重算向量。文档内容未变化时，导入会自动跳过。
            </p>
          </section>

          <section className="x-知识库卡 x-知识库召回卡">
            <div className="x-知识库卡头">
              <strong>召回测试</strong>
              <span>看命中通道</span>
            </div>
            <p className="x-知识库小字">输入一个真实问题，检查会召回哪些片段，以及命中的是语义、FTS、概念还是字面。</p>
            <div className="x-知识库召回条">
              <input
                className="x-输入小 x-知识库搜索"
                value={召回词}
                placeholder="例如：容器怎么配置"
                onChange={(事件) => 设召回词(事件.target.value)}
                onKeyDown={(事件) => { if (事件.key === 'Enter') void 跑召回() }}
              />
              <button type="button" className="x-资源主钮" disabled={召回中} onClick={() => void 跑召回()}>
                {召回中 ? '检索中…' : '测试'}
              </button>
            </div>
            {召回果 === null ? null : 召回果.length === 0 ? (
              <div className="x-知识库空小">没有召回片段。换一个更接近原文的说法，或先导入资料。</div>
            ) : (
              <div className="x-知识库召回果">
                {召回果.map((项, 序) => (
                  <div key={`${项.id}_${序}`} className="x-知识库召回项">
                    <div className="x-知识库召回通道">
                      {通道标签(项).map((标) => (
                        <span key={标.名} className="x-知识库通道" data-通道={标.类}>
                          {标.名}{标.分 ? ` ${标.分.toFixed(2)}` : ''}
                        </span>
                      ))}
                    </div>
                    <div className="x-知识库召回头">
                      <strong>{项.title || '未命名文档'}</strong>
                      <span>{Number(项.score || 0).toFixed(2)}</span>
                    </div>
                    <p>{项.content.slice(0, 180)}{项.content.length > 180 ? '…' : ''}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>
    </section>
  )
}

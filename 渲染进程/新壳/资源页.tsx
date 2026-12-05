import { useEffect, useMemo, useState } from 'react'
import type {
  任务产物总览项,
  知识文档摘要,
  知识集合摘要,
  知识片段,
  定时概览,
  定时任务,
  文件预览结果,
  索引进度
} from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 确认 } from '../组件/确认框'
import { 反馈提示 } from '../组件/提示框'
import { 搜索框 } from '../组件/搜索框'
import { 定时任务面板 } from './定时任务面板'
import { 预览面板 } from './预览面板'
import { 成长面 } from './成长'
import { 能力面 } from './能力面'
import { 错误文本 } from './反馈'
import { 加载失败, 载入占位 } from './状态块'

export { 能力面 }

function 短时间(时间: number): string {
  if (!时间) return '未记录'
  const 值 = new Date(时间)
  return `${值.getMonth() + 1}-${String(值.getDate()).padStart(2, '0')} ${String(值.getHours()).padStart(2, '0')}:${String(
    值.getMinutes()
  ).padStart(2, '0')}`
}

function 文件名(路径: string): string {
  return 路径.replace(/\\/g, '/').split('/').filter(Boolean).pop() || 路径
}

/* ============================== 资料库 ============================== */

export function 资料库面(属性: {
  on打开会话: (会话id: string) => void
  视图?: '产物' | '知识库'
  嵌入?: boolean
  初始词?: string
  搜索词?: string
  on搜索词?: (值: string) => void
}) {
  const [产物们, 设产物们] = useState<任务产物总览项[]>([])
  const [知识们, 设知识们] = useState<知识文档摘要[]>([])
  const [集合们, 设集合们] = useState<知识集合摘要[]>([])
  const 筛 = 属性.视图 || '全部'
  const 词 = 属性.搜索词 ?? 属性.初始词 ?? ''
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const [导入中, 设导入中] = useState(false)
  const [索引进度, 设索引进度] = useState<索引进度 | null>(null)
  // 反馈统一走全局提示条
  const 设提示 = (文本: string) => 反馈提示(文本)
  const [预览, 设预览] = useState<文件预览结果 | null>(null)
  const [预览开, 设预览开] = useState(false)
  const [预览路径, 设预览路径] = useState('')
  const [集合筛选, 设集合筛选] = useState('全部')
  const [新集合名, 设新集合名] = useState('')
  const [召回集合们, 设召回集合们] = useState<string[]>([])
  const [知识目录, 设知识目录] = useState('')
  const [召回词, 设召回词] = useState('')
  const [召回果, 设召回果] = useState<知识片段[] | null>(null)
  const [召回中, 设召回中] = useState(false)
  const [重建中, 设重建中] = useState(false)
  const 显示筛 = 属性.视图 || 筛

  const 读取资料库 = async () => {
    设载入(true)
    设载入错误('')
    try {
      const [产物, 知识, 集合, 设置] = await Promise.all([
        桥.任务.产物总览(200),
        桥.知识库.列表(),
        桥.知识库.集合列表(),
        桥.设置.读取()
      ])
      设产物们(产物)
      设知识们(知识)
      设集合们(集合)
      设召回集合们(
        Array.isArray(设置.知识库集合列表)
          ? 设置.知识库集合列表
          : String(设置.知识库集合 || '').trim() && String(设置.知识库集合 || '').trim() !== '全部'
            ? [String(设置.知识库集合 || '').trim()]
            : []
      )
      设知识目录(String(设置.知识库目录 || ''))
    } catch (错误) {
      设载入错误(错误文本(错误))
    } finally {
      设载入(false)
    }
  }

  useEffect(() => {
    void 读取资料库()
  }, [])

  useEffect(() => {
    return 桥.知识库.进度((状态) => {
      设索引进度(状态)
      if (状态.阶段 === '完成') {
        设提示(`索引完成：${状态.已处理}/${状态.总数} 个文件`)
        window.setTimeout(() => 设索引进度(null), 1200)
      }
    })
  }, [])

  const 产物过滤 = useMemo(() => {
    const 键 = 词.trim().toLowerCase()
    if (!键) return 产物们
    return 产物们.filter((项) => `${项.goal}${项.conversationTitle}${项.path}${项.kind}`.toLowerCase().includes(键))
  }, [产物们, 词])

  const 知识过滤 = useMemo(() => {
    const 键 = 词.trim().toLowerCase()
    return 知识们.filter((项) => {
      if (集合筛选 !== '全部' && 项.collection !== 集合筛选) return false
      if (!键) return true
      return `${项.title}${项.source}${项.collection}`.toLowerCase().includes(键)
    })
  }, [知识们, 词, 集合筛选])

  const 打开文件 = async (路径: string) => {
    try {
      await 桥.系统.打开路径(路径)
    } catch (错误) {
      设提示(`打开失败：${错误文本(错误)}`)
    }
  }

  const 打开预览 = async (路径: string) => {
    设预览路径(路径)
    设预览开(true)
    设预览({ 成功: false, 类型: '不支持', 说明: '正在读取…' })
    try {
      设预览(await 桥.系统.读取预览(路径))
    } catch (错误) {
      设预览({ 成功: false, 类型: '不支持', 说明: `读取预览失败：${错误文本(错误)}` })
    }
  }

  const 导入资料 = async () => {
    if (导入中) return
    let 目录: string | null = ''
    try {
      目录 = await 桥.系统.选择目录('选择要导入知识库的文件夹', '')
    } catch (错误) {
      设提示(`选择目录失败：${错误文本(错误)}`)
      return
    }
    if (!目录) return
    设导入中(true)
    设索引进度(null)
    设提示(`正在导入 ${文件名(目录)}…`)
    try {
      const 结果 = await 桥.知识库.索引文件夹(目录)
      const [产物, 知识, 集合] = await Promise.all([
        桥.任务.产物总览(200),
        桥.知识库.列表(),
        桥.知识库.集合列表()
      ])
      设产物们(产物)
      设知识们(知识)
      设集合们(集合)
      设提示(`已导入 ${结果.入库} 篇，跳过 ${结果.跳过.length} 个文件`)
    } catch (错误) {
      设提示(`导入失败：${错误文本(错误)}`)
    } finally {
      设导入中(false)
      设索引进度(null)
    }
  }

  const 取消索引 = async () => {
    try {
      const 结果 = await 桥.知识库.取消索引()
      设提示(结果.已取消 ? '正在取消索引；已完成的文档会保留。' : '当前没有正在运行的索引任务。')
    } catch (错误) {
      设提示(`取消索引失败：${错误文本(错误)}`)
    }
  }

  const 刷新知识 = async () => {
    const [知识, 集合] = await Promise.all([桥.知识库.列表(), 桥.知识库.集合列表()])
    设知识们(知识)
    设集合们(集合)
  }

  const 建集合 = async () => {
    const 名 = 新集合名.trim()
    if (!名) {
      设提示('先输入集合名称。')
      return
    }
    try {
      await 桥.知识库.新建集合(名)
      设新集合名('')
      设集合筛选(名)
      await 刷新知识()
      设提示(`已创建集合「${名}」`)
    } catch (错误) {
      设提示(`创建集合失败：${错误文本(错误)}`)
    }
  }

  const 删除集合 = async () => {
    if (集合筛选 === '全部' || 集合筛选 === '默认') return
    if (!(await 确认(`删除集合「${集合筛选}」？其中的文档会移动到「默认」集合。`, { 危险: true, 确认文字: '删除' }))) return
    try {
      const 移动 = await 桥.知识库.删除集合(集合筛选)
      if (召回集合们.includes(集合筛选)) {
        await 保存召回集合们(召回集合们.filter((项) => 项 !== 集合筛选))
      }
      设集合筛选('全部')
      await 刷新知识()
      设提示(`已删除集合；${移动} 个片段移回默认集合`)
    } catch (错误) {
      设提示(`删除集合失败：${错误文本(错误)}`)
    }
  }

  const 保存召回集合们 = async (列表: string[]) => {
    try {
      const 去重 = Array.from(new Set(列表.map((项) => String(项 || '').trim()).filter(Boolean)))
      await 桥.设置.保存({
        知识库集合列表: 去重,
        知识库集合: 去重.length === 1 ? 去重[0] : '全部'
      })
      // 设置抽屉读取的是主窗口里的设置状态，不广播会继续显示旧值
      await 桥.设置窗口.广播变更()
      设召回集合们(去重)
      设提示(去重.length === 0 ? '对话将跨全部集合召回资料。' : `对话只召回 ${去重.map((项) => `「${项}」`).join('、')} 的资料。`)
    } catch (错误) {
      设提示(`保存召回范围失败：${错误文本(错误)}`)
    }
  }

  const 切换召回集合 = (名: string) => {
    const 已选 = 召回集合们.includes(名)
    void 保存召回集合们(已选 ? 召回集合们.filter((项) => 项 !== 名) : [...召回集合们, 名])
  }

  const 改知识目录 = async () => {
    try {
      const 目录 = await 桥.系统.选择目录('选择本地知识库默认目录', 知识目录)
      if (!目录) return
      await 桥.设置.保存({ 知识库目录: 目录 })
      await 桥.设置窗口.广播变更()
      设知识目录(目录)
      设提示('默认知识库目录已更改；下次索引会直接使用该目录。')
    } catch (错误) {
      设提示(`更改知识库目录失败：${错误文本(错误)}`)
    }
  }

  const 重建索引 = async () => {
    设重建中(true)
    try {
      const 片段数 = await 桥.知识库.重建概念索引()
      设提示(`概念索引已重建，写入 ${片段数} 个片段。`)
      await 刷新知识()
    } catch (错误) {
      设提示(`重建索引失败：${错误文本(错误)}`)
    } finally {
      设重建中(false)
    }
  }

  const 索引默认目录 = async () => {
    设导入中(true)
    设索引进度(null)
    设提示(知识目录 ? `正在索引 ${文件名(知识目录)}…` : '请选择要索引的文件夹…')
    try {
      const 结果 = await 桥.知识库.索引文件夹(知识目录 || undefined)
      await 刷新知识()
      设提示(`已索引 ${结果.入库} 篇，跳过 ${结果.跳过.length} 个文件`)
    } catch (错误) {
      设提示(`索引失败：${错误文本(错误)}`)
    } finally {
      设导入中(false)
      设索引进度(null)
    }
  }

  const 跑召回 = async () => {
    const 词 = 召回词.trim()
    if (!词) {
      设提示('先输入一个要测试的问题或关键词。')
      return
    }
    设召回中(true)
    try {
      const 集合 = 召回集合们.length ? 召回集合们 : undefined
      设召回果(await 桥.知识库.检索(词, 8, 集合))
    } catch (错误) {
      设提示(`召回测试失败：${错误文本(错误)}`)
    } finally {
      设召回中(false)
    }
  }

  const 移动文档 = async (标题: string, 集合: string) => {
    try {
      await 桥.知识库.设文档集合(标题, 集合)
      await 刷新知识()
      设提示(`已移动到「${集合}」`)
    } catch (错误) {
      设提示(`移动文档失败：${错误文本(错误)}`)
    }
  }

  const 删除文档 = async (标题: string) => {
    if (!(await 确认(`删除知识文档「${标题}」？`, { 危险: true, 确认文字: '删除' }))) return
    try {
      await 桥.知识库.删除(标题)
      await 刷新知识()
      设提示('已删除该知识文档。')
    } catch (错误) {
      设提示(`删除文档失败：${错误文本(错误)}`)
    }
  }

  return (
    <section className={属性.嵌入 ? 'x-资源页 x-嵌入' : 'x-资源页'}>
      {属性.嵌入 ? null : (
        <header className="x-资源头">
          <div>
            <span className="x-资源眉">资料库</span>
            <h1>任务产物与本机知识</h1>
            <p>所有生成的文档、表格、图片，以及已入库的知识，都在这里按最近时间收口；可直接打开文件或回到原任务。</p>
          </div>
          <div className="x-资源统计">
            <span><b>{产物们.length}</b> 产物</span>
            <span><b>{知识们.length}</b> 知识</span>
            <span><b>{集合们.length}</b> 集合</span>
          </div>
        </header>
      )}

      {索引进度 ? (
        <div className="x-资源进度" role="status">
          <div>
            <strong>{索引进度.阶段}</strong>
            <span>{索引进度.总数 ? `${索引进度.已处理}/${索引进度.总数}` : ''}{索引进度.当前 ? ` · ${索引进度.当前}` : ''}</span>
          </div>
          {导入中 ? <button type="button" className="x-资源次钮" onClick={() => void 取消索引()}>取消索引</button> : null}
        </div>
      ) : null}

      {显示筛 === '知识库' ? (
        <div className="x-资源工具条 x-知识导入行">
          <button type="button" className="x-资源次钮" disabled={导入中} onClick={() => void 导入资料()}>
            {导入中 ? '导入中…' : '导入资料'}
          </button>
          <span className="x-小字">支持 Markdown、TXT、PDF、Word；导入后可在对话里被检索。</span>
        </div>
      ) : null}

      {载入 && !载入错误 ? <载入占位 标题="正在读取资料库…" 说明="最近产物、知识文档与集合会一起回来。" /> : null}
      {!载入 && 载入错误 ? (
        <加载失败
          标题="资料库读取失败"
          详情={载入错误}
          重试={() => void 读取资料库()}
          重试中={载入}
        />
      ) : null}

      {!载入 && !载入错误 && 显示筛 !== '知识库' ? (
        <>
          <div className="x-资源段题">最近产物</div>
          {产物过滤.length === 0 ? (
            <div className="x-资源空">
              <span className="x-资源空标" aria-hidden="true">🗂️</span>
              <strong>还没有产物</strong>
              <span>在对话中让神识生成文档、表格或图片，完成后会落到这里，并保留来源任务。</span>
              <span>在下方输入框描述任务，神识会生成文档、表格或图片到此处。</span>
            </div>
          ) : (
            <div className="x-资料产物列">
              {产物过滤.map((项) => (
                <article key={项.id} className="x-资料产物">
                  <span className="x-资料图">{项.kind || '文件'}</span>
                  <div className="x-资料文">
                    <strong>{项.goal || 文件名(项.path)}</strong>
                    <span>{文件名(项.path)} · {项.conversationTitle || '未命名任务'} · {短时间(项.createdAt)}</span>
                  </div>
                  <span className="x-资料态" data-态={项.status}>{项.status}</span>
                  <div className="x-资料钮">
                    <button type="button" onClick={() => void 打开预览(项.path)}>预览</button>
                    <button type="button" onClick={() => void 打开文件(项.path)}>打开文件</button>
                    <button type="button" onClick={() => 属性.on打开会话(项.conversationId)}>回到任务</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : null}

      {!载入 && !载入错误 && 显示筛 !== '产物' ? (
        <>
          <div className="x-资源段题">知识库 · {集合们.length} 个集合 · {知识们.length} 篇文档</div>
          <div className="x-知识集合管理">
            <div className="x-知识召回">
              <div className="x-知识召回说明">
                <span className="x-设置行标题">对话召回范围</span>
                <span className="x-设置行说明">{召回集合们.length ? `只召回 ${召回集合们.map((项) => `「${项}」`).join('、')}；支持多选。` : '跨全部集合召回；点下方集合可多选限定。'}</span>
              </div>
              <div className="x-知识召回范围">
                <button
                  type="button"
                  className="x-知识集合片"
                  data-选={召回集合们.length === 0 ? '是' : '否'}
                  onClick={() => void 保存召回集合们([])}
                >
                  全部集合
                </button>
                {集合们.map((项) => (
                  <button
                    key={`召回_${项.name}`}
                    type="button"
                    className="x-知识集合片"
                    data-选={召回集合们.includes(项.name) ? '是' : '否'}
                    onClick={() => 切换召回集合(项.name)}
                  >
                    {项.name} <span>{项.文档数}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="x-知识集合条">
              <span className="x-知识集合标签">筛选文档</span>
              <button
                type="button"
                className="x-知识集合片"
                data-选={集合筛选 === '全部' ? '是' : '否'}
                onClick={() => 设集合筛选('全部')}
              >
                全部 <span>{知识们.length}</span>
              </button>
              {集合们.map((项) => (
                <button
                  key={项.name}
                  type="button"
                  className="x-知识集合片"
                  data-选={集合筛选 === 项.name ? '是' : '否'}
                  onClick={() => 设集合筛选(项.name)}
                >
                  {项.name} <span>{项.文档数}</span>
                </button>
              ))}
            </div>
            <div className="x-知识集合新建">
              <input
                className="x-输入小 x-设置输入"
                value={新集合名}
                placeholder="新建集合名称"
                maxLength={80}
                onChange={(事件) => 设新集合名(事件.target.value)}
                onKeyDown={(事件) => { if (事件.key === 'Enter') void 建集合() }}
              />
              <button type="button" className="x-资源次钮" onClick={() => void 建集合()}>＋ 新建集合</button>
              {集合筛选 !== '全部' && 集合筛选 !== '默认' ? (
                <button type="button" className="x-资源次钮" onClick={() => void 删除集合()}>删除集合</button>
              ) : null}
            </div>
            <div className="x-知识索引条">
              <span className="x-设置行说明" title={知识目录}>
                {知识目录 ? `默认目录：${知识目录}` : '默认目录：每次索引时选择'}
              </span>
              <button type="button" className="x-资源次钮" onClick={() => void 改知识目录()}>更改目录</button>
              <button type="button" className="x-资源次钮" disabled={重建中} onClick={() => void 重建索引()}>
                {重建中 ? '重建中…' : '重建索引'}
              </button>
              <button type="button" className="x-资源主钮" disabled={导入中} onClick={() => void 索引默认目录()}>
                {导入中 ? '索引中…' : '索引文件夹'}
              </button>
            </div>
          </div>
          {知识过滤.length === 0 ? (
            <div className="x-资源空">
              <strong>{知识们.length === 0 ? '还没有知识文档' : `集合「${集合筛选}」里还没有文档`}</strong>
              <span>{知识们.length === 0 ? '直接选择一个文件夹导入 Markdown、TXT、PDF 等资料；原文只保存在本机，检索时按相关度取片段。' : '切换集合，或把文档移动到该集合。'}</span>
              <button type="button" className="x-资源主钮" disabled={导入中} onClick={() => void 导入资料()}>
                {导入中 ? '导入中…' : '导入资料'}
              </button>
            </div>
          ) : (
            <div className="x-资料知识列">
              {知识过滤.map((项) => (
                <article key={`${项.collection}_${项.title}`} className="x-资料知识">
                  <span className="x-资料标">{项.collection || '默认'}</span>
                  <strong>{项.title}</strong>
                  <span>{项.source || '本机导入'}</span>
                  <span>{项.块数} 块 · {项.字数} 字</span>
                  <div className="x-资料知识钮">
                    <select value={项.collection} title="移动到其他集合" onChange={(事件) => void 移动文档(项.title, 事件.target.value)}>
                      {集合们.map((集) => (
                        <option key={集.name} value={集.name}>{集.name}</option>
                      ))}
                    </select>
                    <button type="button" onClick={() => void 删除文档(项.title)}>删除</button>
                  </div>
                </article>
              ))}
            </div>
          )}
          <div className="x-知识召回 x-知识召回测试">
            <div className="x-设置分节">召回测试</div>
            <div className="x-设置行说明">按当前“对话召回范围”输入一个问题，检查会召回哪些片段，以及排在最前的是否真的是你要的内容。</div>
            <div className="x-知识召回条">
              <input
                className="x-输入小 x-设置输入"
                value={召回词}
                placeholder="例如：项目验收标准"
                onChange={(事件) => 设召回词(事件.target.value)}
                onKeyDown={(事件) => { if (事件.key === 'Enter') void 跑召回() }}
              />
              <button type="button" className="x-资源主钮" disabled={召回中} onClick={() => void 跑召回()}>
                {召回中 ? '召回中…' : '测试召回'}
              </button>
            </div>
            {召回果 === null ? null : 召回果.length === 0 ? (
              <div className="x-设置空">没有召回片段。检查索引是否为空，或换一个更贴近原文的关键词。</div>
            ) : (
              <div className="x-知识召回果">
                {召回果.map((项, 序) => (
                  <div key={`${项.id}_${序}`} className="x-知识召回项">
                    <div className="x-知识召回头">
                      <span className="x-知识召回名">{项.title || '未命名文档'}</span>
                      <span className="x-知识召回分">相关度 {Number(项.score || 0).toFixed(2)}</span>
                    </div>
                    <div className="x-知识召回文">{项.content.slice(0, 220)}{项.content.length > 220 ? '…' : ''}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}
      <预览面板
        开={预览开}
        数据={预览}
        on关闭={() => 设预览开(false)}
        on系统打开={() => { if (预览路径) void 桥.系统.打开路径(预览路径) }}
      />
    </section>
  )
}

/* ============================== 知识 ============================== */

export type 知识页签 = '产物' | '知识库' | '记忆' | '进化' | '待办'

export function 知识面(属性: {
  on打开会话: (会话id: string) => void
  定位?: { 页签: 知识页签; 词?: string; 键: number }
}) {
  const [页, 设页] = useState<知识页签>(属性.定位?.页签 || '产物')

  useEffect(() => {
    if (属性.定位) 设页(属性.定位.页签)
  }, [属性.定位?.键, 属性.定位?.页签])

  const 定位键 = 属性.定位?.键 || 0
  const [词, 设词] = useState('')
  useEffect(() => {
    if (属性.定位?.页签 === 页) 设词(属性.定位.词 || '')
  }, [定位键])
  const 可搜 = 页 === '产物' || 页 === '知识库'

  return (
    <section className="x-资源页 x-知识页">
      <div className="x-资源工具条 x-知识签行">
        <nav className="x-资源签">
          {(['产物', '知识库', '记忆', '进化', '待办'] as 知识页签[]).map((项) => (
            <button key={项} type="button" data-知识签={项} data-选={页 === 项 ? '是' : '否'} onClick={() => 设页(项)}>
              {项}
            </button>
          ))}
        </nav>
        {可搜 ? (
          <搜索框
            类名="x-资源搜 x-知识搜"
            值={词}
            改值={设词}
            占位={页 === '产物' ? '搜任务目标或文件名' : '搜知识标题、文件名或标签'}
            标签="搜索任务产物与知识"
          />
        ) : null}
      </div>
      {页 === '产物' ? <资料库面 key={`产物_${定位键}`} 嵌入 视图="产物" 搜索词={词} on搜索词={设词} on打开会话={属性.on打开会话} /> : null}
      {页 === '知识库' ? <资料库面 key={`知识库_${定位键}`} 嵌入 视图="知识库" 搜索词={词} on搜索词={设词} on打开会话={属性.on打开会话} /> : null}
      {页 === '记忆' ? <成长面 嵌入 固定页="记忆" /> : null}
      {页 === '进化' ? <成长面 嵌入 固定页="进化" /> : null}
      {页 === '待办' ? <成长面 嵌入 固定页="待办" /> : null}
    </section>
  )
}

/* ============================== 自动化 ============================== */

export function 自动化面(属性: { on打开会话: (会话id: string) => void; 嵌入?: boolean }) {
  const [概览, 设概览] = useState<定时概览 | null>(null)
  const [面板开, 设面板开] = useState(false)
  // 反馈统一走全局提示条
  const 设提示 = (文本: string) => 反馈提示(文本)
  // 反馈统一走全局提示条：保留“设提示 + 设提示态”写法，级别按文案推断
  const 设提示态 = (_态: '成' | '信' | '错') => {}
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const [刷新中, 设刷新中] = useState(false)

  const 刷新 = async () => {
    if (刷新中) return
    设刷新中(true)
    设载入错误('')
    try {
      设概览(await 桥.定时.概览())
    } catch (错误) {
      设载入错误(错误文本(错误))
    } finally {
      设载入(false)
      设刷新中(false)
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  const 任务们 = 概览?.列表 || []
  const 执行器 = 概览?.后台执行器
  const 观测 = 概览?.任务观测

  const 立即运行 = async (任务: 定时任务) => {
    设提示(`正在运行「${任务.标题}」…`)
    设提示态('信')
    try {
      const 结果 = await 桥.定时.立即运行(任务.id)
      设提示(结果.message || (结果.ok ? '已启动' : '启动失败'))
      设提示态(结果.ok ? '成' : '错')
    } catch (错误) {
      设提示(`立即运行失败：${错误文本(错误)}`)
      设提示态('错')
    }
    await 刷新()
  }

  return (
    <section className={属性.嵌入 ? 'x-资源页 x-自动化页 x-嵌入' : 'x-资源页 x-自动化页'}>
      {属性.嵌入 ? null : (
        <header className="x-资源头">
          <div>
            <span className="x-资源眉">自动化</span>
            <h1>定时与无人值守任务</h1>
            <p>把重复的晨报、巡检、整理交给本机调度；到点后用当前模型和权限执行，结果仍会回到任务与结果区。</p>
          </div>
          <div className="x-资源统计">
            <span><b>{观测?.总数 ?? 任务们.length}</b> 任务</span>
            <span><b>{观测?.启用 ?? 任务们.filter((项) => 项.启用).length}</b> 启用</span>
            <span><b>{观测?.到期 ?? 0}</b> 到期</span>
          </div>
        </header>
      )}

      <div className="x-资源工具条">
        <div className="x-自动化态">
          <span className="x-状态点" data-态={执行器?.运行中 ? 'run' : 'stop'} />
          后台执行器：{执行器?.运行中 ? '运行中' : 执行器?.已就绪 ? '已就绪，等待到点' : '未运行'}
          {执行器?.运行中 && 执行器?.进程号 ? ` · PID ${执行器.进程号}` : ''}
        </div>
        <div className="x-资源动作">
          <button type="button" className="x-资源次钮" disabled={刷新中} aria-busy={刷新中} onClick={() => void 刷新()}>
            {刷新中 ? '刷新中…' : '刷新'}
          </button>
          {任务们.length > 0 ? (
            <button type="button" className="x-资源主钮" onClick={() => 设面板开(true)}>新建 / 管理</button>
          ) : null}
        </div>
      </div>

      {载入 && !载入错误 ? <载入占位 标题="正在读取定时任务…" 说明="后台执行器状态与任务列表会一起回来。" /> : null}
      {!载入 && 载入错误 ? (
        <加载失败
          标题="定时任务读取失败"
          详情={载入错误}
          重试={() => {
            设载入(true)
            void 刷新()
          }}
          重试中={刷新中}
        />
      ) : null}

      {!载入 && !载入错误 && 任务们.length === 0 ? (
        <div className="x-资源空">
          <strong>还没有自动化任务</strong>
          <span>点下方按钮开始：每天 09:00 生成晨间简报，或每周一整理上周记录。</span>
          <button type="button" className="x-资源主钮" onClick={() => 设面板开(true)}>创建第一个任务</button>
        </div>
      ) : null}

      {!载入 && !载入错误 && 任务们.length > 0 ? (
        <div className="x-自动化网格">
          {任务们.map((任务) => (
            <article key={任务.id} className="x-自动化卡" data-态={任务.上次状态}>
              <div className="x-自动化卡头">
                <span className="x-资源标" data-态={任务.启用 ? '启用' : '停用'}>{任务.启用 ? '启用' : '停用'}</span>
                <strong>{任务.标题}</strong>
              </div>
              <p>{任务.提示词}</p>
              <div className="x-自动化规则">
                <span>{任务.重复 === '一次' ? '一次' : 任务.重复}{任务.重复 === '一次' ? ` · ${短时间(任务.一次时间)}` : ` · ${任务.时间}`}</span>
                <span>{任务.启用 ? `下次 ${短时间(任务.下次运行)}` : '已停用'}</span>
              </div>
              <div className="x-自动化卡脚">
                <span className="x-资料态" data-态={任务.上次状态}>{任务.上次状态}</span>
                <span>{任务.运行次数} 次 · 失败 {任务.失败次数}</span>
                <div className="x-资料钮">
                  <button type="button" disabled={任务.上次状态 === '运行中'} onClick={() => void 立即运行(任务)}>立即运行</button>
                  {任务.会话id ? <button type="button" onClick={() => 属性.on打开会话(任务.会话id)}>打开任务</button> : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      <定时任务面板
        打开={面板开}
        on关闭={() => 设面板开(false)}
        on变更={刷新}
        常驻运行中={Boolean(执行器?.运行中)}
      />
    </section>
  )
}

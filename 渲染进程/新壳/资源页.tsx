import { useEffect, useMemo, useState } from 'react'
import type {
  专家团信息,
  技能信息,
  连接器信息,
  任务产物总览项,
  知识文档摘要,
  知识集合摘要,
  定时概览,
  定时任务,
  文件预览结果
} from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 定时任务面板 } from './定时任务面板'
import { 预览面板 } from './预览面板'
import { 成长面 } from './成长'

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

function 文件名(路径: string): string {
  return 路径.replace(/\\/g, '/').split('/').filter(Boolean).pop() || 路径
}

/* ============================== 能力目录 ============================== */

type 能力页签 = '专家团' | '技能' | '连接器'

export function 能力面(属性: {
  on进入专家团: () => void
  on打开设置: (页: '能力中心' | '连接器') => void
}) {
  const [页签, 设页签] = useState<能力页签>('专家团')
  const [团队们, 设团队们] = useState<专家团信息[]>([])
  const [技能们, 设技能们] = useState<技能信息[]>([])
  const [连接器们, 设连接器们] = useState<连接器信息[]>([])
  const [载入, 设载入] = useState(true)
  const [提示, 设提示] = useState('')
  const [切换中, 设切换中] = useState('')

  const 刷新 = async () => {
    设载入(true)
    设提示('')
    try {
      const [团队, 技能, 连接器] = await Promise.all([
        桥.专家团.列表(),
        桥.技能.列表(),
        桥.连接器.列表()
      ])
      设团队们(团队)
      设技能们(技能)
      设连接器们(连接器)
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

  const 已启用技能 = 技能们.filter((项) => 项.enabled).length
  const 启用连接器 = 连接器们.filter((项) => 项.启用).length
  const 主操作 = 页签 === '专家团' ? '新建/管理团队' : 页签 === '技能' ? '安装技能' : '新增连接器'
  const 执行主操作 = () => {
    if (页签 === '专家团') {
      属性.on进入专家团()
      return
    }
    属性.on打开设置(页签 === '技能' ? '能力中心' : '连接器')
  }

  return (
    <section className="x-资源页">
      <header className="x-资源头">
        <div>
          <span className="x-资源眉">能力目录</span>
          <h1>专家、技能与连接器</h1>
          <p>把可复用的能力集中在这里：专家团负责分工，技能负责方法，连接器负责外部数据。</p>
        </div>
        <div className="x-资源统计">
          <span><b>{团队们.length}</b> 专家团</span>
          <span><b>{已启用技能}</b> 启用技能</span>
          <span><b>{启用连接器}</b> 启用连接器</span>
        </div>
      </header>

      <div className="x-资源工具条">
        <nav className="x-资源签">
          {(['专家团', '技能', '连接器'] as 能力页签[]).map((项) => (
            <button key={项} type="button" data-选={页签 === 项 ? '是' : '否'} onClick={() => 设页签(项)}>
              {项}
              <i>{项 === '专家团' ? 团队们.length : 项 === '技能' ? 技能们.length : 连接器们.length}</i>
            </button>
          ))}
        </nav>
        <div className="x-资源动作">
          <button type="button" className="x-资源次钮" onClick={() => void 刷新()}>刷新</button>
          <button type="button" className="x-资源主钮" onClick={执行主操作}>
            {主操作}
          </button>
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

      {!载入 && 页签 === '技能' ? (
        <div className="x-资源网格">
          {技能们.length === 0 ? (
            <div className="x-资源空">
              <strong>还没有技能</strong>
              <span>技能是可以被模型按需载入的方法包；安装后会直接出现在这里，可随时开关。</span>
              <button type="button" className="x-资源主钮" onClick={() => 属性.on打开设置('能力中心')}>去安装</button>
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
      ) : null}

      {!载入 && 页签 === '连接器' ? (
        <div className="x-资源网格">
          {连接器们.length === 0 ? (
            <div className="x-资源空">
              <strong>还没有连接器</strong>
              <span>连接器把 RSS、网盘、日历、邮箱或 HTTP 数据缓存在本机，模型用 search_connectors 检索。</span>
              <button type="button" className="x-资源主钮" onClick={() => 属性.on打开设置('连接器')}>去添加</button>
            </div>
          ) : (
            连接器们.map((连接器) => (
              <article key={连接器.id} className="x-资源卡" data-态={连接器.启用 ? '启用' : '停用'}>
                <div className="x-资源卡头">
                  <span className="x-资源标">{连接器.启用 ? '启用' : '停用'}</span>
                  <strong>{连接器.名称}</strong>
                </div>
                <p>{连接器.类型} · {连接器.地址}</p>
                <div className="x-资源卡脚">
                  <span>{连接器.条目数} 条目</span>
                  <span>{连接器.最近同步 ? `同步 ${短时间(连接器.最近同步)}` : '尚未同步'}</span>
                </div>
              </article>
            ))
          )}
        </div>
      ) : null}
    </section>
  )
}

/* ============================== 资料库 ============================== */

type 资料筛 = '全部' | '产物' | '知识库'

export function 资料库面(属性: {
  on打开会话: (会话id: string) => void
  视图?: '产物' | '知识库'
  嵌入?: boolean
}) {
  const [产物们, 设产物们] = useState<任务产物总览项[]>([])
  const [知识们, 设知识们] = useState<知识文档摘要[]>([])
  const [集合们, 设集合们] = useState<知识集合摘要[]>([])
  const [筛, 设筛] = useState<资料筛>(属性.视图 || '全部')
  const [词, 设词] = useState('')
  const [载入, 设载入] = useState(true)
  const [导入中, 设导入中] = useState(false)
  const [提示, 设提示] = useState('')
  const [预览, 设预览] = useState<文件预览结果 | null>(null)
  const [预览开, 设预览开] = useState(false)
  const [预览路径, 设预览路径] = useState('')
  const 显示筛 = 属性.视图 || 筛

  useEffect(() => {
    let 有效 = true
    void (async () => {
      try {
        const [产物, 知识, 集合] = await Promise.all([
          桥.任务.产物总览(200),
          桥.知识库.列表(),
          桥.知识库.集合列表()
        ])
        if (!有效) return
        设产物们(产物)
        设知识们(知识)
        设集合们(集合)
      } catch (错误) {
        if (有效) 设提示(`读取资料库失败：${错误文本(错误)}`)
      } finally {
        if (有效) 设载入(false)
      }
    })()
    return () => {
      有效 = false
    }
  }, [])

  const 产物过滤 = useMemo(() => {
    const 键 = 词.trim().toLowerCase()
    if (!键) return 产物们
    return 产物们.filter((项) => `${项.goal}${项.conversationTitle}${项.path}${项.kind}`.toLowerCase().includes(键))
  }, [产物们, 词])

  const 知识过滤 = useMemo(() => {
    const 键 = 词.trim().toLowerCase()
    if (!键) return 知识们
    return 知识们.filter((项) => `${项.title}${项.source}${项.collection}`.toLowerCase().includes(键))
  }, [知识们, 词])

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

      <div className="x-资源工具条">
        {属性.视图 ? null : (
          <nav className="x-资源签">
            {(['全部', '产物', '知识库'] as 资料筛[]).map((项) => (
              <button key={项} type="button" data-选={筛 === 项 ? '是' : '否'} onClick={() => 设筛(项)}>
                {项}
                <i>{项 === '全部' ? 产物们.length + 知识们.length : 项 === '产物' ? 产物们.length : 知识们.length}</i>
              </button>
            ))}
          </nav>
        )}
        <input
          className="x-资源搜"
          value={词}
          onChange={(事件) => 设词(事件.target.value)}
          placeholder="搜文件名、任务目标或知识标题"
        />
        {显示筛 !== '产物' ? (
          <button type="button" className="x-资源次钮" disabled={导入中} onClick={() => void 导入资料()}>
            {导入中 ? '导入中…' : '导入资料'}
          </button>
        ) : null}
      </div>

      {提示 ? <div className="x-资源提示">{提示}</div> : null}
      {载入 ? <div className="x-资源空">正在读取资料库…</div> : null}

      {!载入 && 显示筛 !== '知识库' ? (
        <>
          <div className="x-资源段题">最近产物</div>
          {产物过滤.length === 0 ? (
            <div className="x-资源空">
              <strong>还没有产物</strong>
              <span>在对话里让神识生成文档、表格或图片，完成后会落到这里，并保留来源任务。</span>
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

      {!载入 && 显示筛 !== '产物' ? (
        <>
          <div className="x-资源段题">知识库 · {集合们.length} 个集合</div>
          {集合们.length ? (
            <div className="x-资料集合行">
              {集合们.map((项) => (
                <span key={项.name}>{项.name} · {项.文档数} 文档</span>
              ))}
            </div>
          ) : null}
          {知识过滤.length === 0 ? (
            <div className="x-资源空">
              <strong>还没有知识文档</strong>
              <span>直接选择一个文件夹导入 Markdown、TXT、PDF 等资料；原文只保存在本机，检索时按相关度取片段。</span>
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
                </article>
              ))}
            </div>
          )}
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

type 知识页签 = '产物' | '知识库' | '记忆' | '进化' | '待办'

export function 知识面(属性: { on打开会话: (会话id: string) => void }) {
  const [页, 设页] = useState<知识页签>('产物')

  return (
    <section className="x-资源页 x-知识页">
      <header className="x-资源头">
        <div>
          <span className="x-资源眉">知识</span>
          <h1>产物、知识与长期记忆</h1>
          <p>任务产物、本机知识、长期记忆、进化记录和待办都在这里；任务运行记录统一在「任务」页。</p>
        </div>
      </header>
      <div className="x-资源工具条">
        <nav className="x-资源签">
          {(['产物', '知识库', '记忆', '进化', '待办'] as 知识页签[]).map((项) => (
            <button key={项} type="button" data-知识签={项} data-选={页 === 项 ? '是' : '否'} onClick={() => 设页(项)}>
              {项}
            </button>
          ))}
        </nav>
      </div>
      {页 === '产物' ? <资料库面 嵌入 视图="产物" on打开会话={属性.on打开会话} /> : null}
      {页 === '知识库' ? <资料库面 嵌入 视图="知识库" on打开会话={属性.on打开会话} /> : null}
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
  const [提示, 设提示] = useState('')
  const [载入, 设载入] = useState(true)

  const 刷新 = async () => {
    try {
      设概览(await 桥.定时.概览())
    } catch (错误) {
      设提示(`读取自动化任务失败：${错误文本(错误)}`)
    } finally {
      设载入(false)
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
    try {
      const 结果 = await 桥.定时.立即运行(任务.id)
      设提示(结果.message || (结果.ok ? '已启动' : '启动失败'))
    } catch (错误) {
      设提示(`立即运行失败：${错误文本(错误)}`)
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
          <button type="button" className="x-资源次钮" onClick={() => void 刷新()}>刷新</button>
          <button type="button" className="x-资源主钮" onClick={() => 设面板开(true)}>新建 / 管理</button>
        </div>
      </div>

      {提示 ? <div className="x-资源提示">{提示}</div> : null}
      {载入 ? <div className="x-资源空">正在读取定时任务…</div> : null}

      {!载入 && 任务们.length === 0 ? (
        <div className="x-资源空">
          <strong>还没有自动化任务</strong>
          <span>例如每天 09:00 生成晨间简报，或每周一整理上周的工作记录。点右上角「新建 / 管理」开始。</span>
          <button type="button" className="x-资源主钮" onClick={() => 设面板开(true)}>创建第一个任务</button>
        </div>
      ) : null}

      {!载入 && 任务们.length > 0 ? (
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

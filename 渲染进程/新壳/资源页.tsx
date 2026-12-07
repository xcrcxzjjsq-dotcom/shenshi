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
  嵌入?: boolean
  初始词?: string
  搜索词?: string
  on搜索词?: (值: string) => void
}) {
  const [产物们, 设产物们] = useState<任务产物总览项[]>([])
  const 词 = 属性.搜索词 ?? 属性.初始词 ?? ''
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  // 反馈统一走全局提示条
  const 设提示 = (文本: string) => 反馈提示(文本)
  const [预览, 设预览] = useState<文件预览结果 | null>(null)
  const [预览开, 设预览开] = useState(false)
  const [预览路径, 设预览路径] = useState('')

  const 读取资料库 = async () => {
    设载入(true)
    设载入错误('')
    try {
      设产物们(await 桥.任务.产物总览(200))
    } catch (错误) {
      设载入错误(错误文本(错误))
    } finally {
      设载入(false)
    }
  }

  useEffect(() => {
    void 读取资料库()
  }, [])

  const 产物过滤 = useMemo(() => {
    const 键 = 词.trim().toLowerCase()
    if (!键) return 产物们
    return 产物们.filter((项) => `${项.goal}${项.conversationTitle}${项.path}${项.kind}`.toLowerCase().includes(键))
  }, [产物们, 词])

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

  return (
    <section className={属性.嵌入 ? 'x-资源页 x-嵌入' : 'x-资源页'}>
      {属性.嵌入 ? null : (
        <header className="x-资源头">
          <div>
            <span className="x-资源眉">资料库</span>
            <h1>任务产物</h1>
            <p>所有生成的文档、表格、图片，都在这里按最近时间收口；可直接打开文件或回到原任务。</p>
          </div>
          <div className="x-资源统计">
            <span><b>{产物们.length}</b> 产物</span>
          </div>
        </header>
      )}

      {载入 && !载入错误 ? <载入占位 标题="正在读取资料库…" 说明="最近产物会一起回来。" /> : null}
      {!载入 && 载入错误 ? (
        <加载失败
          标题="资料库读取失败"
          详情={载入错误}
          重试={() => void 读取资料库()}
          重试中={载入}
        />
      ) : null}

      {!载入 && !载入错误 ? (
        <>
          <div className="x-资源段题">最近产物</div>
          {产物过滤.length === 0 ? (
            <div className="x-资源空">
              <span className="x-资源空标" aria-hidden="true">🗂️</span>
              <strong>还没有产物</strong>
              <span>这里没有输入框：回到左侧「神识」对话页描述任务，生成的文档、表格或图片会自动归档到这里，并保留来源任务。</span>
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

export type 知识页签 = '产物' | '待办'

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
  const 可搜 = 页 === '产物'

  return (
    <section className="x-资源页 x-知识页">
      <div className="x-资源工具条 x-知识签行">
        <nav className="x-资源签">
          {(['产物', '待办'] as 知识页签[]).map((项) => (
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
            占位="搜任务目标或文件名"
            标签="搜索任务产物"
          />
        ) : null}
      </div>
      {页 === '产物' ? <资料库面 key={`产物_${定位键}`} 嵌入 搜索词={词} on搜索词={设词} on打开会话={属性.on打开会话} /> : null}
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
